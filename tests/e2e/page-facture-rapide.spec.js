// PERF1 · P5 (16/12/2026) : la page d'une facture, vite (js/modules/achatsfactures/page-rapide.js, lectures-page.js ; action `page_facture` de la porte).
// V1 un appel au lieu de N ; V2 rien ne change à l'écran ; V4 repli ; V6 retour immédiat ; V7 relecture en arrière-plan ; V8 relecture ratée ; V9 jamais un ancien état après une
// écriture ; V11 la page montée ailleurs (onglet d'un fournisseur) ; V12 une facture finit de charger même si on ne la regarde plus.
// Faux réseau : _faux-reseau-factures-onglets.js, option `pageFacture` (true : la porte connaît l'action et joue le même plan sur ses fausses tables ; false : 404 ; 'panne' ; 'lent').
// Ordinateur seulement, sans chronomètre. Captures : DOSSIER_CAPTURES s'il est donné (jamais commitées), sinon captures/page-facture-rapide/. Noms inventés, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument, EMULATEURS_APPLI } from './outils.js';
import { readFile } from 'node:fs/promises';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { rejeter } from './_rejet.js';
import { poserComptage, validerLAgence } from './_compter.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/page-facture-rapide/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: 900 } });

/** Prépare le faux réseau (option `pageFacture`), un mouchard des « chargement » et un interrupteur du réseau (`window.__mode` : 'bloque' | 'panne' | 'lent' | null). */
const DOSSIER_FIREBASE = fileURLToPath(new URL('../node_modules/firebase/', import.meta.url));
/** Une page dans un AUTRE navigateur (contexte neuf : ni connexion, ni mémoire partagée), réglée comme celles des parcours (émulateurs, SDK servi en local). */
async function nouvellePage(browser) {
  const contexte = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  await contexte.addInitScript((e) => { window.__emulateurs = e; }, EMULATEURS_APPLI);
  await contexte.route('https://www.gstatic.com/firebasejs/12.19.0/**', async (route) => {
    const nom = new URL(route.request().url()).pathname.split('/').pop();
    try { await route.fulfill({ status: 200, body: await readFile(`${DOSSIER_FIREBASE}${nom}`), headers: { 'Content-Type': nom.endsWith('.map') ? 'application/json' : 'text/javascript', 'Access-Control-Allow-Origin': '*' } }); } catch { await route.fulfill({ status: 404, body: '' }); }
  });
  await contexte.route(/https:\/\/(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (route) => route.fulfill({ status: 200, body: '', headers: { 'Content-Type': 'text/css' } }));
  return contexte.newPage();
}

async function demarrer(page, { pageFacture, route = 'achatsfactures/examiner/a1', options = {} } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, affectation: true, ...(pageFacture === undefined ? {} : { pageFacture }), ...options });
  if (options.comptage) await poserComptage(page);
  await page.addInitScript(() => {
    // Base avec 198 installée : la vue des « même facture » existe (vide), l'action la rend comme les autres lectures.
    if (window.__faux) window.__faux.memeConfirmees ??= [];
    // Base avec 206 installée : la vue des pièces supprimées existe (vide), l'action la rend aussi.
    if (window.__faux) window.__faux.supprimes ??= [];
    window.__mode = null;
    window.__enVol = 0;
    window.__maxEnVol = 0;
    const vrai = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const lecture = (init.method ?? 'GET') === 'GET' && u.pathname.startsWith('/rest/v1/') && !init.interne;
      if (!init.interne && (lecture || u.pathname === '/action/page_facture')) {
        if (window.__mode === 'bloque') return new Promise(() => {});
        if (window.__mode === 'panne') return new Response(JSON.stringify({ message: 'panne' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        if (window.__mode === 'lent') await new Promise((ok) => { setTimeout(ok, 150); });
        if (window.__mode === 'retenu') await window.__retenue;
      }
      if (lecture) { window.__enVol += 1; window.__maxEnVol = Math.max(window.__maxEnVol, window.__enVol); }
      try { return await vrai(url, init); } finally { if (lecture) window.__enVol -= 1; }
    };
    window.__rondVu = false;
    new MutationObserver(() => { if (document.querySelector('.contenu [data-etat="chargement"], main [data-etat="chargement"]')) window.__rondVu = true; })
      .observe(document, { childList: true, subtree: true });
  });
  await connecter(page, undefined, { route });
}
const appels = (page) => page.evaluate(() => window.__appels.map((a) => ({ methode: a.methode ?? 'GET', chemin: a.chemin })));
const gets = async (page) => (await appels(page)).filter((a) => a.methode === 'GET' && a.chemin.startsWith('/rest/v1/'));
const posts = async (page) => (await appels(page)).filter((a) => a.chemin === '/action/page_facture');
/** La page est complète : titre, grille, aucun « chargement », contrôle du prix fini, et plus aucune requête pendant un moment. */
async function attendreComplete(page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
  let avant = -1;
  await expect.poll(async () => { const n = (await appels(page)).length; const stable = n === avant; avant = n; return stable; }, { intervals: [400, 400, 400, 400, 400, 400, 400, 400, 400, 400] }).toBe(true);
}
/** Le texte complet de la page (blocs repliables ouverts). */
async function texte(page, { sansNavigateur = false } = {}) {
  await page.evaluate(() => { for (const d of document.querySelectorAll('.page-examiner details:not([open])')) d.open = true; });
  const t = (await page.locator('.page-examiner').innerText()).replace(/\s+/g, ' ').trim();
  if (!sansNavigateur) return t;
  // Le navigateur « ‹ N sur M › » (Courrier V1, critère 8.9) est lu APRÈS l'affichage de la facture, par sa propre lecture de la liste : il n'est pas dans l'instantané de la page.
  const nav = await page.locator('.page-examiner [data-role="de-navigation"]').allInnerTexts();
  return nav.reduce((acc, n) => acc.replace(n.replace(/\s+/g, ' ').trim(), ''), t).replace(/\s+/g, ' ').trim();
}
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
const remiseAZero = (page) => page.evaluate(() => { window.__appels.length = 0; window.__rondVu = false; window.__maxEnVol = 0; });
/** Les factures dont l'instantané est rangé dans la mémoire du module (clé : base visée + « facture/<id> »). */
const instantanes = (page, ids) => page.evaluate(async (liste) => { const { memoireFactures } = await import('/js/modules/achatsfactures/memoire.js');
  return liste.filter((id) => memoireFactures.retrouver(`${'https'}://base.exemple.test|espace-essai#facture/${id}`)).length; }, ids);

test('V1 un appel au lieu de N : sans l’action, chaque lecture part ; avec l’action, 1 POST page_facture et presque plus de GET', async ({ page, browser }) => {
  await demarrer(page);
  await attendreComplete(page);
  const sans = (await gets(page)).length;
  expect((await posts(page)).length).toBe(0);
  await page.close();
  const p2 = await nouvellePage(browser);
  await demarrer(p2, { pageFacture: true });
  await attendreComplete(p2);
  const avec = await gets(p2);
  expect((await posts(p2)).length).toBe(1);
  // Le nombre exact est écrit dans la PR (console du test) avec les lectures restantes et leur raison.
  const compte = `V1 a1 : sans l’action ${sans} GET ; avec l’action 1 POST et ${avec.length} GET : ${avec.map((a) => a.chemin.replace('/rest/v1/', '')).join(', ')}`;
  console.log(compte);
  if (process.env.DOSSIER_CAPTURES) writeFileSync(`${DOSSIER}V1-comptes.txt`, `${compte}\n`);
  expect(sans).toBeGreaterThanOrEqual(25);
  expect(avec.length).toBeLessThanOrEqual(25);
  expect(avec.length).toBeLessThan(sans);
  // Aucun GET restant ne redemande une lecture que l'action a rendue (même table, mêmes colonnes, filtres et tri).
  const rendues = await p2.evaluate(async () => {
    const { cleDeLecture } = await import('/js/os/supabase.js');
    return (window.__faux.pageFactureLectures ?? []).map((l) => { const [table, requete] = JSON.parse(cleDeLecture(l.table, l.options)); return `/rest/v1/${table}?${requete.map(([k, v]) => `${k}=${v}`).join('&')}`; });
  });
  expect(rendues.length).toBeGreaterThan(10);
  const sansPage = (a) => `${a.chemin}${decodeURIComponent(a.q ?? '').replace(/&(limit|offset)=\d+/g, '')}`;
  expect(avec.map(sansPage).filter((g) => rendues.includes(g))).toEqual([]);
  await capturer(p2, 'V1-avec-action');
});

test('V13 sans l’action : la liste des factures de test est lue UNE fois par chargement, et demandée avant l’étape « Chantiers » (que la page n’attend pas)', async ({ page }) => {
  await demarrer(page);
  await attendreComplete(page);
  const ordre = (await gets(page)).map((a) => a.chemin.replace('/rest/v1/', ''));
  const etape = ordre.indexOf('v_affectation_endroits');
  const fin = ordre.indexOf('v_bl_rapprochement'); // au-delà : la liste relue par « ‹ N sur M › », qui a ses propres lectures
  expect(etape).toBeGreaterThan(0);
  expect(fin).toBeGreaterThan(etape);
  const combien = (l) => l.filter((x) => x === 'v_factures_test').length;
  expect(combien(ordre.slice(0, etape)), 'avant l’étape : « cette facture est-elle de test ? », puis la liste de l’espace').toBe(2);
  expect(combien(ordre.slice(etape, fin)), 'la liste n’est pas redemandée').toBe(0);
});

for (const [id, quoi] of [['a1', 'à valider, fournisseur reconnu'], ['h1', 'acceptée'], ['a4', 'fournisseur sans SIREN (nom seul)']]) {
  test(`V2 ${quoi} (${id}) : le texte complet de la page est IDENTIQUE avec l’action (réserve) et sans l’action (404, lectures d’avant)`, async ({ page, browser }) => {
    await demarrer(page, { pageFacture: true, route: `achatsfactures/examiner/${id}` });
    await attendreComplete(page);
    expect((await posts(page)).length).toBe(1);
    const avec = await texte(page);
    if (id === 'a1') await capturer(page, 'V2-avec-action');
    await page.close();
    const p2 = await nouvellePage(browser);
    await demarrer(p2, { pageFacture: false, route: `achatsfactures/examiner/${id}` });
    await attendreComplete(p2);
    const sans = await texte(p2);
    if (id === 'a1') await capturer(p2, 'V2-sans-action');
    expect(sans).toBe(avec);
  });
}

test('V4 repli : porte sans l’action (404) : la page s’affiche comme avant, l’action n’est plus redemandée ; panne (500) : redemandée à la facture suivante ; trop lente : lectures d’avant', async ({ page }) => {
  await demarrer(page, { pageFacture: false });
  await attendreComplete(page);
  expect((await posts(page)).length).toBe(1);
  await aller(page, 'achatsfactures/examiner/a14');
  await attendreComplete(page);
  expect((await posts(page)).length).toBe(1); // retenu pour cette base jusqu'au rechargement
});

test('V4 action en panne (500) : la page s’affiche par les lectures d’avant, sans message nouveau, et l’action est redemandée à la facture suivante', async ({ page }) => {
  await demarrer(page, { pageFacture: 'panne' });
  await attendreComplete(page);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await aller(page, 'achatsfactures/examiner/a12');
  await attendreComplete(page);
  expect((await posts(page)).length).toBe(2); // 500 : redemandée
  await expect(page.locator('.toast')).toHaveCount(0); // aucun message nouveau
});

test('V4 action plus lente que 5 s : la page s’affiche par les lectures d’avant, sans message nouveau', async ({ page }) => {
  test.setTimeout(60_000);
  await demarrer(page, { pageFacture: 'lent' });
  await attendreComplete(page);
  expect((await gets(page)).length).toBeGreaterThan(5);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
});

for (const pageFacture of [true, false]) {
  const avecQuoi = pageFacture ? 'avec l’action' : 'sans l’action (espace pilote)';
  test(`V6 retour immédiat ${avecQuoi} : la page complète est là alors que TOUT le réseau est retenu, sans état « chargement »`, async ({ page }) => {
    await demarrer(page, { pageFacture });
    await attendreComplete(page);
    const avant = await texte(page, { sansNavigateur: true });
    await aller(page, 'achatsfactures/liste');
    await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
    await page.evaluate(() => { window.__mode = 'bloque'; window.__rondVu = false; });
    await aller(page, 'achatsfactures/examiner/a1');
    await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
    await expect(page.locator('[data-role="examiner-grille"] tbody tr').first()).toBeVisible();
    // Le PDF se redemande à chaque retour (lien signé, hors de la réserve) : on attend l'état « page complète », jamais un délai.
    await expect.poll(() => texte(page, { sansNavigateur: true }), { timeout: 15_000 }).toBe(avant);
    expect(await page.evaluate(() => window.__rondVu)).toBe(false);
    if (pageFacture) await capturer(page, 'V6-retour-immediat-reseau-retenu');
  });
}

test('V7 relecture en arrière-plan : données identiques, un champ en cours de saisie garde son texte ; données changées ailleurs, la page se met à jour sans rond', async ({ page }) => {
  await demarrer(page, { pageFacture: true });
  await attendreComplete(page);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await remiseAZero(page);
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await expect.poll(async () => (await posts(page)).length).toBe(1); // relecture silencieuse par l'action
  expect(await page.evaluate(() => window.__rondVu)).toBe(false);
  // Changé par quelqu'un d'autre : le numéro de la facture.
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'a1').numero = 'FA-2026-0999'; window.__rondVu = false; window.__retenue = new Promise((ok) => { window.__lacher = ok; }); window.__mode = 'retenu'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('.page-examiner')).toContainText('FA-2026-0412'); // d'abord l'instantané (le réseau est retenu)
  await page.evaluate(() => { window.__mode = null; window.__lacher(); });
  await expect(page.locator('.page-examiner')).toContainText('FA-2026-0999'); // puis la relecture
  expect(await page.evaluate(() => window.__rondVu)).toBe(false);
  await capturer(page, 'V7-mise-a-jour-apres-changement');
});

test('V7 relecture en arrière-plan avec des données changées ailleurs : un champ en cours de saisie garde son texte et son focus (la page n’est pas redessinée sous les doigts)', async ({ page }) => {
  await demarrer(page, { pageFacture: true });
  await attendreComplete(page);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'a1').numero = 'FA-2026-0999'; window.__retenue = new Promise((ok) => { window.__lacher = ok; }); window.__mode = 'retenu'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('.page-examiner')).toContainText('FA-2026-0412'); // l'instantané, réseau retenu
  await page.locator('[data-role="case-agence"]').click(); // liste de choix unique : le champ de recherche de l'agence est dans la liste ouverte
  const champ = page.locator('.page-examiner input:not([type="checkbox"]):not([type="radio"]):visible').first();
  await champ.click();
  await champ.fill('Saisie en cours');
  await page.evaluate(() => { window.__mode = null; window.__lacher(); });
  await expect.poll(async () => (await posts(page)).length).toBeGreaterThanOrEqual(2); // la relecture est passée
  await page.waitForTimeout(800);
  await expect(champ).toHaveValue('Saisie en cours');
  await expect(champ).toBeFocused();
});

test('V8 relecture ratée : la page garde ce qu’elle montre, avec l’avis qui existe déjà', async ({ page }) => {
  await demarrer(page, { pageFacture: true });
  await attendreComplete(page);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.evaluate(() => { window.__mode = 'panne'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await expect(page.getByText('La page n’a pas pu être relue : elle n’est peut-être pas à jour. Recharge-la pour la rafraîchir.')).toBeVisible();
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await capturer(page, 'V8-relecture-ratee');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capturer(page, 'V8-relecture-ratee-sombre');
});

test('V9 jamais un ancien état après une écriture : rejeter (spec 10), partir, revenir = l’état nouveau', async ({ page }) => {
  await demarrer(page, { pageFacture: true });
  await attendreComplete(page);
  await rejeter(page, { motif: 'erreur', phrase: 'Motif de rejet pour le test.' });
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('refusee');
  await expect(page).not.toHaveURL(/examiner\/a1$/); // spec 10 : après le rejet, la facture suivante s'ouvre d'elle-même ; on attend qu'elle soit ouverte avant de partir
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreComplete(page);
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
  await expect(page.locator('.page-examiner [data-role="statut"]')).toHaveText('Rejetée');
});

test('V9 bis une écriture PENDANT la relecture d’arrière-plan : réseau retenu, Rejeter (spec 10), puis le réseau est relâché : revenue sur la facture, l’état rejeté est affiché', async ({ page }) => {
  await demarrer(page, { pageFacture: true });
  await attendreComplete(page);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.evaluate(() => { window.__retenue = new Promise((ok) => { window.__lacher = ok; }); window.__mode = 'retenu'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible(); // l'instantané ; sa relecture est retenue
  await rejeter(page, { motif: 'erreur', phrase: 'Motif de rejet pour le test.' });
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('refusee');
  await page.evaluate(() => { window.__mode = null; window.__lacher(); });
  await expect(page).not.toHaveURL(/examiner\/a1$/); // la facture suivante s'ouvre
  await aller(page, 'achatsfactures/examiner/a1'); // revenue : jamais l'instantané d'avant le rejet
  await expect(page.locator('.page-examiner [data-role="statut"]')).toHaveText('Rejetée');
  await page.waitForTimeout(1500); // la relecture partie avant l'écriture a fini : elle ne remet jamais l'état d'avant
  await expect(page.locator('.page-examiner [data-role="statut"]')).toHaveText('Rejetée');
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
  // Relecture Fable (9) : une fois la relecture retenue finie, quitter et rouvrir encore : toujours l'état rejeté (aucun instantané d'avant rangé entre-temps).
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreComplete(page);
  await expect(page.locator('.page-examiner [data-role="statut"]')).toHaveText('Rejetée');
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
});

test('V9 ter une écriture PENDANT la relecture d’arrière-plan, avec un geste qui reste sur la page (l’agence validée, la facture compte) : réseau relâché, l’état nouveau reste affiché', async ({ page }) => {
  await demarrer(page, { pageFacture: true, options: { comptage: true } });
  await attendreComplete(page);
  await aller(page, 'achatsfactures/liste');
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.evaluate(() => { window.__retenue = new Promise((ok) => { window.__lacher = ok; }); window.__mode = 'retenu'; });
  await aller(page, 'achatsfactures/examiner/a1');
  await expect(page.locator('[data-action="rejeter"]')).toBeEnabled(); // l'instantané (agence proposée) ; sa relecture est retenue
  await validerLAgence(page);
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('acceptee');
  await page.evaluate(() => { window.__mode = null; window.__lacher(); });
  await expect(page).toHaveURL(/examiner\/a1$/); // on reste sur la facture
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0); // A4 : plus d'étiquette « Traitée » ; aucun bouton de validation
  await expect(page.locator('[data-bloc="champs"] [data-role="agence-facture"]')).toBeVisible(); // la case « Agence » en lecture (crayon), signe de l'état nouveau
  await page.waitForTimeout(1500); // la relecture partie avant l'écriture a fini : elle ne remet jamais l'état d'avant
  await expect(page.locator('[data-bloc="champs"] [data-role="agence-facture"]')).toBeVisible();
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
});

test('V11 la page montée dans l’onglet d’un fournisseur s’affiche à l’identique avec et sans l’action', async ({ page, browser }) => {
  await demarrer(page, { pageFacture: true, route: 'achatsfactures/fournisseur/fo1/a1' });
  await attendreComplete(page);
  const avec = await texte(page);
  expect((await posts(page)).length).toBe(1);
  await page.close();
  const p2 = await nouvellePage(browser);
  await demarrer(p2, { pageFacture: false, route: 'achatsfactures/fournisseur/fo1/a1' }); // porte sans l'action (404) : mêmes fausses tables, lectures d'avant
  await attendreComplete(p2);
  expect(await texte(p2)).toBe(avec);
});

for (const pageFacture of [true, false]) {
  const avecQuoi = pageFacture ? 'avec l’action' : 'sans l’action';
  test(`V12 ${avecQuoi} : partir AVANT la fin du chargement, revenir après : la page complète tout de suite, sans « chargement » ni nouvelle requête avant l’affichage`, async ({ page }) => {
    await demarrer(page, { pageFacture, route: 'achatsfactures/liste' });
    await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
    await page.evaluate(() => { window.__mode = 'lent'; });
    await aller(page, 'achatsfactures/examiner/a1');
    await expect.poll(async () => (await appels(page)).length).toBeGreaterThan(0);
    await aller(page, 'achatsfactures/liste'); // la page est quittée en plein chargement
    await expect.poll(() => instantanes(page, ['a1']), { timeout: 15_000 }).toBe(1); // le chargement est allé au bout, sans l'écran
    await page.evaluate(() => { window.__mode = 'bloque'; window.__rondVu = false; });
    await aller(page, 'achatsfactures/examiner/a1');
    await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
    expect(await page.evaluate(() => window.__rondVu)).toBe(false);
  });

  test(`V12 ${avecQuoi} : trois factures ouvertes à la suite sans attendre : trois chargements menés au bout, jamais plus de 3 lectures en vol`, async ({ page }) => {
    await demarrer(page, { pageFacture, route: 'achatsfactures/liste' });
    await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
    await remiseAZero(page);
    for (const id of ['a1', 'a14', 'a12']) await aller(page, `achatsfactures/examiner/${id}`);
    await expect.poll(() => instantanes(page, ['a1', 'a14', 'a12']), { timeout: 20_000 }).toBe(3);
    expect(await page.evaluate(() => window.__maxEnVol)).toBeLessThanOrEqual(3);
    if (pageFacture) expect((await posts(page)).length).toBe(3);
  });
}
