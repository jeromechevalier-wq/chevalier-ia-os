// Module Trésorerie, PR 7 : « Excel », « Imprimer » et la section « Sauvegarde » de Réglages > Trésorerie. Un test par critère du brief 07 (nom : T-PR7.E<n>) et une capture par état visible, en
// thème clair ET sombre. Ordinateur seulement (1280 px, pas de version téléphone). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js, dont le fichier Excel est fabriqué
// par le VRAI fabricant du serveur ; le fichier téléchargé est rouvert ici avec le lecteur de classeur du serveur. Aucun dessin n'existe pour ces boutons (écarts : aucun dessin à comparer).
// Captures dans tests/e2e/captures/tresorerie-excel/ (jamais commitées). « Aujourd'hui » = 15/12/2026. Données inventées.
import { PRENOMS } from '../_prenoms-communs.js';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES, previsionDe } from './_tresorerie-faux.js';
import { ouvrirClasseur } from '../../functions/src/excel-commun/classeur.js';
import { cellule } from '../../functions/src/excel-commun/feuille.js';
import { colVersNum } from '../../functions/src/excel-commun/formules.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-excel/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const tout = (page) => page.locator('[data-module="tresorerie"]');
const SAISIE = { montant: 10000000, date: '2026-12-08', saisi_jour: '2026-12-08' };
const espaces = (t) => String(t).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

async function ouvrir(page, { sombre = false, route = 'tresorerie/tableau', ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  if (route === 'tresorerie/tableau') await expect(tout(page).locator('[data-role="corps"] table, [data-etat="vide"], [data-etat="erreur"]').first()).toBeVisible();
}
/** PR C : la liste « <vue> ▾ » remplace les 8 boutons de filtre. */
async function choisirVue(page, nom) {
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first().click();
  await expect(tout(page).locator('[data-action="ouvrir-vues"]')).toContainText(nom);
}
const exports = (page) => page.evaluate(() => window.__exports ?? 0);
const toast = (page) => page.locator('.toast');

/** Lit le fichier téléchargé avec le lecteur de classeur du serveur : { noms, feuille(nom) → { texte(ref), nombre(ref), derniere } }. */
async function lireFichier(download) {
  const octets = await readFile(await download.path());
  const cl = ouvrirClasseur(octets);
  const feuille = (nom) => {
    const f = cl.feuilles.find((x) => x.nom === nom);
    if (!f) throw new Error(`onglet « ${nom} » absent`);
    const modele = cl.modeleDe(f);
    const lire = (ref) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return cellule(modele, colVersNum(m[1]), Number(m[2])); };
    return {
      texte: (ref) => { const c = lire(ref); return c?.t === 'inlineStr' ? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c.is ?? '')?.[1] ?? null : null; },
      nombre: (ref) => { const c = lire(ref); return c && c.v !== null && c.v !== undefined ? Number(c.v) : null; },
      derniere: Number(/<dimension ref="A1:[A-Z]+(\d+)"/.exec(cl.texte(f.chemin))?.[1] ?? 0),
    };
  };
  return { octets, noms: cl.feuilles.map((f) => f.nom), feuille };
}

// ————— T-PR7.E1 le bouton « Excel » du tableau —————
for (const sombre of [false, true]) {
  test(`T-PR7.E1 « Excel » (${sombre ? 'sombre' : 'clair'}) : un clic, un seul appel à la porte, un fichier « 2026-12-15 tresorerie.xlsx » qui est un vrai classeur de janvier à décembre + Prévision`, async ({ page }) => {
    await ouvrir(page, { sombre });
    const bouton = page.locator('[data-role="excel"]');
    await expect(bouton).toBeEnabled();
    await expect(bouton).toContainText('2026-12-15 tresorerie.xlsx');   // PR C : le bouton porte le nom du fichier
    await capturer(page, `T-PR7.E1-bouton-excel-${sombre ? 'sombre' : 'clair'}`);
    const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
    expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
    const f = await lireFichier(fichier);
    expect(f.octets.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(f.noms).toEqual(['Janvier 2026', 'Février 2026', 'Mars 2026', 'Avril 2026', 'Mai 2026', 'Juin 2026', 'Juillet 2026', 'Août 2026', 'Septembre 2026', 'Octobre 2026', 'Novembre 2026', 'Décembre 2026', 'Solde à venir']);
    expect(await exports(page)).toBe(1);
    await expect(toast(page).filter({ hasText: 'Fichier Excel téléchargé' })).toBeVisible();
    await expect(bouton).toBeEnabled();
    await expect(bouton).toContainText('2026-12-15 tresorerie.xlsx');   // PR C : le bouton porte le nom du fichier
    await capturer(page, `T-PR7.E1-fichier-telecharge-${sombre ? 'sombre' : 'clair'}`);
    // La porte appelée est la bonne, en POST, sans aucun paramètre ; aucune écriture.
    const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter_excel')));
    expect(appels).toEqual([{ methode: 'POST', chemin: '/action/tresorerie_exporter_excel', corps: {} }]);
    expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  });
}

test('T-PR7.E2 le bouton est occupé pendant la préparation (libellé inchangé, désactivé, rond : AM2) et un second clic ne lance pas un second fichier', async ({ page }) => {
  await ouvrir(page, { excelEnAttente: true });
  const bouton = page.locator('[data-role="excel"]');
  await bouton.click();
  await expect(bouton).toBeDisabled();
  await expect(bouton).toHaveAttribute('aria-busy', 'true');
  await expect(bouton).not.toContainText('Excel en préparation…');   // AM2 : le libellé ne change pas
  await capturer(page, 'T-PR7.E2-bouton-occupe-clair');
  // Un second geste pendant le premier : le bouton des RÉGLAGES (autre écran, même verrou) ne lance pas un second fichier.
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  await page.locator('#reglages-export-tresorerie [data-action="exporter-excel"]').click();
  await page.waitForTimeout(300);
  expect(await exports(page)).toBe(1);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__libererExcel())]);
  expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
  await expect.poll(() => exports(page)).toBe(1);   // le clic des Réglages n'a rien lancé
  await expect(toast(page).filter({ hasText: 'Fichier Excel téléchargé' })).toHaveCount(1);
});

// ————— T-PR7.E3 le fichier dit la même chose que l'écran —————
test('T-PR7.E3 cohérence : les trois totaux de décembre dans le fichier sont ceux du pied du tableau ; une ligne de l\'écran se retrouve dans l\'onglet avec son état et son montant', async ({ page }) => {
  await ouvrir(page);
  const ecran = {
    aPayer: espaces(await tout(page).locator('[data-role="total-a-payer"] strong').textContent()),
    aRecevoir: espaces(await tout(page).locator('[data-role="total-a-recevoir"] strong').textContent()),
    delegation: espaces(await tout(page).locator('[data-role="total-delegation"] strong').textContent()),
  };
  const nbLignes = await tout(page).locator('tr[data-echeance]').count();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-role="excel"]').click()]);
  const f = await lireFichier(fichier);
  const dec = f.feuille('Décembre 2026');
  const euros = (c) => espaces((c).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
  const bas = 4 + nbLignes + 2;   // 3 lignes de titre + l'en-tête, les lignes, une ligne vide, puis les trois totaux
  expect(dec.texte(`A${bas}`)).toBe('À payer');
  expect(euros(dec.nombre(`D${bas}`))).toBe(ecran.aPayer);
  expect(euros(dec.nombre(`D${bas + 1}`))).toBe(ecran.aRecevoir);
  expect(euros(dec.nombre(`D${bas + 2}`))).toBe(ecran.delegation);
  expect(dec.derniere).toBe(bas + 2);
  // La ligne de la facture « FA-202 » (1 000 €, urgente) : même état, même montant.
  const mot = espaces(await tout(page).locator('tr[data-echeance]', { hasText: 'FA-202' }).locator('[data-role="mot-etat"]').textContent());
  let trouvee = false;
  for (let r = 5; r < 5 + nbLignes; r += 1) if (dec.texte(`B${r}`) === 'FA-202') { trouvee = true; expect(dec.texte(`F${r}`)).toBe(mot); expect(dec.nombre(`D${r}`)).toBe(-1000); }
  expect(trouvee).toBe(true);
});

// ————— T-PR7.E4 erreurs —————
test('T-PR7.E4 un 403 de la porte dit sa phrase en français (jamais « Réessaie »), sans téléchargement, et le bouton redevient prêt', async ({ page }) => {
  await ouvrir(page, { refusExcel: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  const message = toast(page).filter({ hasText: 'Cet écran est réservé aux personnes autorisées.' });
  await expect(message).toBeVisible();
  await expect(toast(page).filter({ hasText: 'Réessaie' })).toHaveCount(0);
  await expect(page.locator('[data-role="excel"]')).toBeEnabled();
  await capturer(page, 'T-PR7.E4-refus-403-clair');
  expect(telecharge).toBe(false);
}, ATTENDUES);

test('T-PR7.E4 une panne du serveur dit une phrase simple (sans détail), sans téléchargement ; « trop gros » parle du fichier', async ({ page }) => {
  await ouvrir(page, { refusExcel: { statut: 500, code: 'erreur_base', message: 'detail interne 100,00 € Société A' } });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  await expect(toast(page).filter({ hasText: 'Le fichier Excel n’a pas pu être préparé. Réessaie dans un instant.' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('detail interne');
  await capturer(page, 'T-PR7.E4-panne-clair');
  expect(telecharge).toBe(false);
}, ATTENDUES);

test('T-PR7.E4 une réponse qui n\'est pas un classeur (ni zip, ni bon type) n\'est jamais téléchargée', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => {
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (u, i) => (String(u).endsWith('tresorerie_exporter_excel')
      ? new Response(JSON.stringify({ ok: true, nom: 'x.xlsx', mime: 'text/html', contenu: btoa('<html>erreur</html>'.padEnd(40, ' ')) }), { status: 200, headers: { 'Content-Type': 'application/json' } }) : f(u, i));
  });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('[data-role="excel"]').click();
  await expect(toast(page).filter({ hasText: 'Le fichier reçu est incomplet. Réessaie dans un instant.' })).toBeVisible();
  expect(telecharge).toBe(false);
});

// ————— T-PR7.E5 imprimer —————
test('T-PR7.E5 « Imprimer » : l\'impression ne garde que le tableau du mois (titre « Trésorerie : DÉCEMBRE 26 », paysage) : ni menu, ni boutons, ni filtres, ni onglets', async ({ page }) => {
  await ouvrir(page);
  await expect(tout(page).locator('[data-role="titre-impression"]')).toBeHidden();   // à l'écran, le titre d'impression n'existe pas
  await page.evaluate(() => {   // le même état que celui que « Imprimer » pose pendant l'impression (le bouton lui-même est essayé dans le test suivant)
    document.body.classList.add('impression-tresorerie');
    const r = document.createElement('style'); r.textContent = '@page { size: A4 landscape; margin: 10mm; }'; document.head.append(r);
  });
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  const titre = tout(page).locator('[data-role="titre-impression"]');
  await expect(titre).toBeVisible();
  await expect(titre).toHaveText('Trésorerie : DÉCEMBRE 26, le 15/12/26');
  await expect(tout(page).locator('table.tableau-tresorerie')).toBeVisible();
  await expect(tout(page).locator('th[data-colonne="par"]')).toContainText('PAR');   // le mot reste, l'entonnoir (un outil) disparaît
  await expect(tout(page).locator('th[data-colonne="par"] .icone')).toBeHidden();
  await expect(tout(page).locator('th[data-colonne="par"]')).toContainText('RÉGLÉ PAR');
  // 16/12 : à l'écran ÉTAT et RÉGLÉ LE sont réunis ; l'impression garde les deux colonnes séparées, sans les numéros de ligne (comme Excel) ni la légende.
  await expect(tout(page).locator('th[data-colonne="etat"]')).toBeVisible();
  await expect(tout(page).locator('th[data-colonne="regleLe"]')).toBeVisible();
  await expect(tout(page).locator('th[data-colonne="etatRegle"]')).toBeHidden();
  await expect(tout(page).locator('[data-role="numero-ligne"]').first()).toBeHidden();
  await expect(tout(page).locator('[data-role="retard-impression"]')).toBeVisible();   // ce que disait le bandeau rouge reste imprimé
  for (const role of ['excel', 'ajouter', 'sous-titre', 'onglets', 'legende', 'onglets-barre', 'nb-lignes']) await expect(tout(page).locator(`[data-role="${role}"]`)).toBeHidden();
  await expect(page.locator('[data-role="copie"]')).toBeHidden();
  await expect(page.locator('[data-action="ouvrir-vues"], [data-action="filtres"]').first()).toBeHidden();   // PR C : la barre (titre de vue, recherche, Filtres) ne s'imprime pas
  await expect(page.locator('.menu-nav')).toBeHidden();
  await expect(tout(page).locator('[data-role="pied"]')).toBeVisible();   // les totaux de l'onglet restent
  await expect(tout(page).locator('[data-role="pied-entier"]')).toHaveCount(0);   // aucun filtre : rien à préciser
  await capturer(page, 'T-PR7.E5-impression-clair');
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const boite = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf.toString('latin1'));
  expect(boite, 'le PDF a une taille de page').not.toBeNull();
  expect(Number(boite[1])).toBeGreaterThan(Number(boite[2]));   // paysage : plus large que haute
  expect(Number(boite[1])).toBeCloseTo(842, -1);                // A4 : 842 × 595 points
});

const POSE = () => ({ theme: document.documentElement.dataset.theme, classe: document.body.classList.contains('impression-tresorerie'), regles: [...document.querySelectorAll('style[data-impression]')].map((x) => x.textContent) });
const REMIS = { theme: 'sombre', classe: false, regles: [] };
const brancherImpression = (page, comportement = 'rien') => page.evaluate(([c, pose]) => {
  window.__impressions = [];
  window.__etat = new Function(`return (${pose})()`);
  window.print = () => { window.__impressions.push(window.__etat()); if (c === 'plante') throw new Error('impression impossible'); };
}, [comportement, POSE.toString()]);
const etat = (page) => page.evaluate(() => window.__etat());
// PR C (16/12/2026) : le bouton « Imprimer » du titre est retiré (Ctrl+P reste) ; la fonction `imprimer()` qu'il appelait est essayée directement, pour garder ce que ces tests prouvaient.
const lancerImprimer = (page) => page.evaluate(() => import('/js/modules/tresorerie/export-excel.js').then((m) => { m.imprimer().catch(() => {}); }));

test('T-PR7.E5 l\'impression (fonction du bouton d\'avant) pose l\'état d\'impression (thème clair même en sombre, classe, A4 paysage), attend le dessin, lance l\'impression, et ne remet rien avant `afterprint`', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await brancherImpression(page);
  await page.evaluate(() => { window.__images = 0; const t = () => { window.__images += 1; window.__suite = requestAnimationFrame(t); }; t(); });
  await lancerImprimer(page);
  await expect.poll(() => page.evaluate(() => window.__impressions.length)).toBe(1);
  expect(await page.evaluate(() => window.__impressions)).toEqual([{ theme: 'clair', classe: true, regles: ['@page { size: A4 landscape; margin: 10mm; }'] }]);
  expect(await page.evaluate(() => window.__images)).toBeGreaterThanOrEqual(2);   // au moins deux images dessinées entre le clic et l'impression
  expect(await etat(page)).toEqual({ theme: 'clair', classe: true, regles: ['@page { size: A4 landscape; margin: 10mm; }'] });   // print() est revenu, mais rien n'est remis : c'est `afterprint` qui le fait
  await capturer(page, 'T-PR7.E5-bouton-imprimer-sombre');
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter')).length)).toBe(0);   // imprimer n'appelle aucune porte
});

test('T-PR7.E5 `afterprint` (impression faite OU annulée) remet le thème, la classe et la règle de page ; et une seule impression par clic', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await brancherImpression(page);
  await lancerImprimer(page);
  await expect.poll(() => page.evaluate(() => window.__impressions.length)).toBe(1);
  expect(await etat(page)).toMatchObject({ theme: 'clair', classe: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));   // la personne a annulé (ou imprimé) : le navigateur le dit
  expect(await etat(page)).toEqual(REMIS);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));   // un second afterprint ne casse rien
  expect(await etat(page)).toEqual(REMIS);
  expect(await page.evaluate(() => window.__impressions.length)).toBe(1);
});

test('T-PR7.E5 filet : sans `afterprint`, le premier retour dans la page (clic) remet l\'état ; et un `print()` qui plante remet tout de suite', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await brancherImpression(page);
  await lancerImprimer(page);
  await expect.poll(() => page.evaluate(() => window.__impressions.length)).toBe(1);
  expect(await etat(page)).toMatchObject({ classe: true });
  await page.locator('[data-role="titre-impression"]').dispatchEvent('pointerdown');
  expect(await etat(page)).toEqual(REMIS);
  await brancherImpression(page, 'plante');
  await lancerImprimer(page);
  await expect.poll(() => page.evaluate(() => window.__impressions.length)).toBe(1);
  await expect.poll(() => etat(page)).toEqual(REMIS);
});

test('T-PR7.E5 Ctrl+P : `beforeprint` pose le même état que le bouton, `afterprint` le remet ; une fois l\'écran quitté, plus rien n\'est posé', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await brancherImpression(page);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  expect(await etat(page)).toEqual({ theme: 'clair', classe: true, regles: ['@page { size: A4 landscape; margin: 10mm; }'] });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));   // un second beforeprint ne double rien
  expect((await etat(page)).regles).toHaveLength(1);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  expect(await etat(page)).toEqual(REMIS);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  expect(await etat(page)).toEqual(REMIS);   // l'écran du tableau n'est plus monté : il ne touche plus à la page
});

test('T-PR7.E5 la feuille dit ses filtres : titre « (À payer en décembre 26, PAR : VIR) », date du jour, et « Totaux de l\'onglet entier » dans le pied', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'À payer en décembre 26');
  await page.locator('[data-role="entonnoir"]').click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await page.evaluate(() => { document.body.classList.add('impression-tresorerie'); });
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  await expect(tout(page).locator('[data-role="titre-impression"]')).toHaveText('Trésorerie : DÉCEMBRE 26 (À payer en décembre 26, Réglé par : VIR), le 15/12/26');
  await expect(tout(page).locator('[data-role="pied-entier"]')).toBeVisible();
  await expect(tout(page).locator('[data-role="pied-entier"]')).toHaveText('Totaux de l’onglet entier :');
  await capturer(page, 'T-PR7.E5-impression-filtres-clair');
  await page.emulateMedia({ media: 'screen' });
  await expect(tout(page).locator('[data-role="pied-entier"]')).toBeHidden();   // à l'écran, rien de plus
});

test('T-PR7.E5 la Prévision imprimée (thème sombre) : thème clair attendu avant `print()` (le graphique est dessiné en clair, pareil que le graphique clair), ni boutons, ni pastilles, ni ⓘ, cases à écrire en texte simple', async ({ page }) => {
  const lignes = LIGNES();
  await ouvrir(page, { sombre: true, lignes, prevision: previsionDe(lignes, { saisie: SAISIE }), saisieExcel: SAISIE });
  await page.evaluate(() => { location.hash = '#/tresorerie/prevision'; });   // PR C : la prévision est la page « Solde à venir » (plus un onglet de l'Échéancier)
  await expect(page.locator('[data-ecran="solde"]')).toBeVisible();
  const canvas = tout(page).locator('[data-role="corps"] canvas').first();
  await expect(canvas).toBeVisible();
  await tout(page).locator('[data-role="ouvrir-saisie"]').click();   // 16/12/2026 : la saisie est repliée dans la bande ; ouverte, ses cases s'impriment en texte simple
  await expect(tout(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();   // le graphique est redessiné avec la bande ouverte
  await page.evaluate(() => {
    window.__impressions = [];
    window.print = () => { const c = document.querySelector('[data-module="tresorerie"] canvas'); window.__impressions.push({ theme: document.documentElement.dataset.theme, image: c ? c.toDataURL() : null }); };
  });
  await lancerImprimer(page);
  await expect.poll(() => page.evaluate(() => window.__impressions.length)).toBe(1);
  const imprime = await page.evaluate(() => window.__impressions[0]);
  expect(imprime.theme).toBe('clair');
  expect(imprime.image).toBeTruthy();
  // Le même graphique dessiné en thème clair « à la main », laissé deux images : mêmes pixels.
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
  const clair = await page.evaluate(() => document.querySelector('[data-module="tresorerie"] canvas').toDataURL());
  expect(imprime.image).toBe(clair);
  // Mise en page imprimée de la Prévision.
  await page.evaluate(() => document.body.classList.add('impression-tresorerie'));
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  const prev = tout(page).locator('.tresorerie-prevision');
  await expect(prev).toBeVisible();
  await expect(tout(page).locator('[data-role="titre-impression"]')).toHaveText(/^Trésorerie : Solde à venir, le 15\/12\/26$/);   // le titre de la page « Solde à venir » (PR A)
  for (const sel of ['.bouton', '.tresorerie-semaines', '.tresorerie-aide', '.bouton-info']) {
    if (sel !== '.bouton-info') expect(await prev.locator(sel).count(), `${sel} existe à l'écran`).toBeGreaterThan(0);   // (les ⓘ n'existent que s'il manque une donnée)
    for (const el of await prev.locator(sel).all()) await expect(el, sel).toBeHidden();
  }
  const champs = prev.locator('input');
  expect(await champs.count()).toBeGreaterThan(0);
  for (const champ of await champs.all()) {
    expect(await champ.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('0px');
    expect(await champ.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  }
  await capturer(page, 'T-PR7.E5-prevision-impression-clair');
});

test('T-PR7.E5 le titre d\'impression suit ce qui est affiché : un autre mois, la vue « À payer en retard », la vue du mois', async ({ page }) => {
  await ouvrir(page);
  const titre = tout(page).locator('[data-role="titre-impression"]');
  await tout(page).locator('.tresorerie-onglet', { hasText: /SEPTEMBRE/i }).click();
  await expect(titre).toHaveText('Trésorerie : SEPTEMBRE 26, le 15/12/26');
  await tout(page).locator('.tresorerie-onglet.courant').click();
  await choisirVue(page, 'À payer en décembre 26');
  await expect(titre).toHaveText('Trésorerie : DÉCEMBRE 26 (À payer en décembre 26), le 15/12/26');
  await choisirVue(page, 'À payer en retard');
  await expect(titre).toHaveText('Trésorerie : À payer en retard : tous les mois, le 15/12/26');
  // PR C : plus d'onglet PRÉVISION dans le tableau ; la page « Solde à venir » (PR A) a son propre titre d'impression (tests/e2e/tresorerie-solde-a-venir.spec.js).
});

// ————— T-PR7.E6 la section « Sauvegarde » —————
for (const sombre of [false, true]) {
  test(`T-PR7.E6 Réglages > Trésorerie > Sauvegarde (${sombre ? 'sombre' : 'clair'}) : le bouton télécharge la sauvegarde complète (T1a) ; « Copie de secours : jamais faite » est dit avec sa raison`, async ({ page }) => {
    await ouvrir(page, { sombre, route: 'reglages' });
    await attendreCalme(page);
    await ouvrirSectionReglages(page, 'Trésorerie');
    const section = page.locator('#reglages-export-tresorerie');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Sauvegarde' })).toBeVisible();
    await expect(section).toContainText('Copie de secours : jamais faite');
    await expect(section).toContainText('Cette copie n’est pas encore en service.');
    await expect(section).toContainText('Ce sont des valeurs, sans formule');
    await expect(section).toContainText('puis les lignes retirées, l’historique des modifications, les sociétés, les dépenses qui reviennent et les soldes saisis.');   // T1a : la sauvegarde contient tout
    await expect(section).toContainText('Le fichier Excel de l’Échéancier, lui, contient seulement les mois et le Solde à venir.');
    await expect(section).not.toContainText(/CRM/);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR7.E6-sauvegarde-${sombre ? 'sombre' : 'clair'}`);
    const bouton = section.locator('[data-action="exporter-excel"]');
    const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
    expect(fichier.suggestedFilename()).toBe('2026-12-15 tresorerie (sauvegarde complète).xlsx');
    const f = await lireFichier(fichier);
    expect(f.noms.slice(-6)).toEqual(['Solde à venir', 'Retirées', 'Historique', 'Sociétés', 'Dépenses qui reviennent', 'Soldes saisis']);
    expect(f.noms).toHaveLength(18);
    await expect(toast(page).filter({ hasText: 'Fichier Excel téléchargé' })).toBeVisible();
    expect(await exports(page)).toBe(1);
  });
}

test('T-PR7.E6 un refus du serveur dans la section « Sauvegarde » se dit en français, sans téléchargement', async ({ page }) => {
  await ouvrir(page, { route: 'reglages', refusExcel: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await page.locator('#reglages-export-tresorerie [data-action="exporter-excel"]').click();
  await expect(toast(page).filter({ hasText: 'Cet écran est réservé aux personnes autorisées.' })).toBeVisible();
  expect(telecharge).toBe(false);
  await capturer(page, 'T-PR7.E6-sauvegarde-refus-clair');
}, ATTENDUES);

// ————— T-PR7.E7 cas vide —————
test('T-PR7.E7 aucune facture : le fichier se télécharge quand même (mois en cours « Aucune facture ce mois-ci. », Prévision « Tape le solde lu à la banque. »)', async ({ page }) => {
  await ouvrir(page, { lignes: [] });
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-role="excel"]').click()]);
  const f = await lireFichier(fichier);
  expect(f.noms.at(-2)).toBe('Décembre 2026');
  expect(f.feuille('Décembre 2026').texte('A5')).toBe('Aucune facture ce mois-ci.');
  expect(f.feuille('Solde à venir').texte('B5')).toBe('–');
  expect(f.feuille('Solde à venir').texte('D5')).toBe('Tape le solde lu à la banque.');
  await capturer(page, 'T-PR7.E7-cas-vide-clair');
});

// ————— T-PR7.E8 ordinateur, prénom, mots —————
test('T-PR7.E8 à 1280 px la barre du titre tient (aucun défilement horizontal) et aucun texte de la PR ne contient de prénom ni « CRM » ; aucun appel d\'écriture n\'est parti', async ({ page }) => {
  await ouvrir(page);
  const largeur = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: window.innerWidth }));
  expect(largeur.page).toBeLessThanOrEqual(largeur.fenetre);
  const barre = await tout(page).locator('.page-tete .page-actions').boundingBox();   // PR C : les boutons « ⬇ <fichier> » et « + Ajouter ▾ »
  expect(barre.x + barre.width).toBeLessThanOrEqual(1280);
  await expect(tout(page).locator('.page-tete')).not.toContainText(/CRM/);
  await expect(tout(page)).not.toContainText(PRENOMS);
  for (const role of ['excel', 'ajouter']) await expect(page.locator(`[data-role="${role}"]`)).toBeVisible();   // PR C : Sociétés et Dépenses sont dans le menu de gauche (PR A), « Modifier » = clic sur une ligne, Imprimer = Ctrl+P
  await capturer(page, 'T-PR7.E8-barre-1280-clair');
  const appels = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(appels.length).toBeGreaterThan(0);
  expect(appels.every((c) => c === '/action/tresorerie_lire_tableau' || c === '/action/tresorerie_lire_doublons' || c === '/rest/v1/rpc/lister_preferences_personnes')).toBe(true);   // PR C : « Mes vues » est une lecture   // T2 : le bandeau des doublons est une lecture   // charger l'écran ne fabrique aucun fichier
});
