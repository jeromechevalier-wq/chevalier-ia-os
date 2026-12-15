// PERF1 · P1 (15/12/2026) : revenir à un écran déjà vu = affichage immédiat. La mémoire du module garde le dernier état lu ; au retour, la liste s'affiche tout de suite
// (aucun rond de chargement), puis elle est relue en arrière-plan ; une relecture ratée garde le dernier état, avec « Données de HH:MM, relecture impossible. ».
// Relecture Fable (PR 1158) : le même trio de tests sur les cinq écrans (retour immédiat, relecture ratée, relecture qui apporte un changement visible),
// plus « écriture, départ, retour : donnée à jour » (P1.3) sur Articles et Factures, et la relecture en silence du « Poids € » au retour (point 1).
// Ordinateur seulement, sans chronomètre : au retour, le faux réseau est BLOQUÉ, en PANNE ou CHANGÉ ; la liste affichée d'abord ne peut venir que de la mémoire.
// Captures : dans DOSSIER_CAPTURES s'il est donné (jamais commitées), sinon captures/instantanes/. Noms inventés, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE as FICHE_ARTICLES, installerFausseBase } from './_faux-base-articles.js';
import { FICHE as FICHE_FACTURES, poserFauxReseau as poserFactures } from './_faux-reseau-factures.js';
import { poserBase as poserPrix } from './_faux-reseau-hausses-vues.js';
import { jeuDemo } from '../fixtures/achats/fournisseurs.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/instantanes/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: 900 } });
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE_SIMPLE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });

/** Faux réseau minimal de Fournisseurs (les fiches et les factures d'où viennent les IBAN) ; le reste répond 404 (lectures « à part » sans donnée). */
async function poserFournisseurs(page) {
  await ecrireDocument('base_parametres/connexion', FICHE_SIMPLE());
  await page.addInitScript((jeu) => {
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(200, l, { 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : '*/0' });
    const factures = (jeu.file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le })));
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, fetchImpl: async (url) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket');
      if (u.pathname === '/rest/v1/factures') return liste(factures);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(jeu.fournisseurs);
      return rep(404, { message: 'inconnu' });
    } };
  }, jeuDemo());
}

/** Faux réseau minimal de Chantiers (la liste, les chiffres du budget, les favoris). */
async function poserChantiers(page) {
  await ecrireDocument('base_parametres/connexion', FICHE_SIMPLE());
  await page.addInitScript(() => {
    const chantiers = [
      { id: 'c1', nom: 'Villa Orme', code: 'CH-0001', client: 'Client Fictif', statut: 'en_cours', archive: false, adresse: null, budget_ht: 100000, date_debut: '2026-03-01', date_fin_prevue: '2026-09-30', date_fin_reelle: null },
      { id: 'c2', nom: 'Atelier Saule', code: 'CH-0002', client: null, statut: 'en_preparation', archive: false, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
    ];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : '*/0' });
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, fetchImpl: async (url) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/chantiers') return liste(chantiers);
      if (u.pathname === '/rest/v1/v_td_chantiers') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket');
      return rep({ message: 'inconnu' }, 404);
    } };
  });
}

/** Les cinq écrans : comment les ouvrir, leurs lignes, et un texte visible que la relecture « changée » remplace (`de` → `vers`). */
const ECRANS = [
  { nom: 'articles', route: 'achatsarticles/liste', zone: '.page-rapprochements', lignes: 'tr[data-article]', de: 'Fer et Fils', vers: 'Fer et Compagnie',
    preparer: async (page) => { await ecrireDocument('base_parametres/connexion', FICHE_ARTICLES()); await installerFausseBase(page); }, apres: deplierTout },
  { nom: 'factures', route: 'achatsfactures/liste', lignes: 'article[data-facture]', de: 'FA-2026-0412', vers: 'FA-2026-9412',
    preparer: async (page) => { await ecrireDocument('base_parametres/connexion', FICHE_FACTURES()); await poserFactures(page); } },
  { nom: 'prix-en-hausse', route: 'tableauachats/prix-en-hausse', lignes: '.ta-liste-prix tr[data-groupe]', de: 'Rond à béton 10 mm', vers: 'Rond à béton 12 mm', preparer: (page) => poserPrix(page) },
  { nom: 'fournisseurs', route: 'achatsfournisseurs/liste', lignes: 'tr.ligne-liste', de: 'Aciers Exemple', vers: 'Aciers Renommés', preparer: poserFournisseurs },
  { nom: 'chantiers', route: 'achatschantiers/liste', lignes: '[data-chantier]', de: 'Villa Orme', vers: 'Villa Frêne', preparer: poserChantiers },
];

async function ouvrir(page, e) {
  await e.preparer(page);
  await connecter(page, undefined, { route: e.route });
  await expect(page.locator(e.lignes).first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  if (e.apres) await e.apres(page);
}

/**
 * Quitte l'écran (l'accueil), puis remplace le faux réseau pour les LECTURES (GET /rest/v1/<table>) : `mode` = 'bloque' (aucune réponse), 'panne' (500),
 * 'change' (la vraie réponse, où `de` devient `vers`) ou 'compte' (la vraie réponse, chaque chemin compté). Les écritures et fonctions restent servies.
 * Un observateur note tout rond de chargement et tout texte `guetter` qui apparaîtrait, même un instant.
 */
async function quitterPuisRegler(page, mode, { de = '', vers = '', guetter = null } = {}) {
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await expect(page.locator('.grille-objectifs').first()).toBeVisible();
  await page.evaluate(({ m, de: d, vers: v, guetter: g }) => {
    const vrai = window.__accesBase.fetchImpl;
    window.__lectures = [];
    window.__accesBase.fetchImpl = async (url, init) => {
      const u = new URL(url);
      const lecture = u.pathname.startsWith('/rest/v1/') && !u.pathname.startsWith('/rest/v1/rpc/') && (!init?.method || init.method === 'GET');
      if (!lecture) return vrai(url, init);
      window.__lectures.push(u.pathname);
      if (m === 'bloque') return new Promise(() => {});
      if (m === 'panne') return new Response(JSON.stringify({ message: 'panne' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      const r = await vrai(url, init);
      if (m !== 'change') return r;
      // Les faux réseaux rendent soit une vraie Response, soit un objet { ok, status, headers.get, json } : les deux sont pris en charge.
      const corps = JSON.parse(JSON.stringify(await r.json()).split(d).join(v));
      return { ok: r.ok, status: r.status, headers: { get: (n) => r.headers.get(n) }, json: async () => corps, text: async () => JSON.stringify(corps) };
    };
    window.__rondVu = false;
    window.__guetteVu = false;
    new MutationObserver(() => {
      if (document.querySelector('.contenu [data-etat="chargement"], main [data-etat="chargement"]')) window.__rondVu = true;
      if (g && document.querySelector(g)) window.__guetteVu = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, { m: mode, de, vers, guetter });
}
const revenir = async (page, e) => { await page.evaluate((r) => { location.hash = `#/${r}`; }, e.route); if (e.apres) { await expect(page.locator(e.lignes).first()).toBeVisible(); await e.apres(page); } };

for (const e of ECRANS) {
  test(`P1.1 ${e.nom} : retour à l’écran déjà vu, les lignes s’affichent tout de suite, sans rond de chargement, même si le réseau ne répond plus`, async ({ page }) => {
    await ouvrir(page, e);
    const avant = await page.locator(e.lignes).count();
    expect(avant).toBeGreaterThan(0);
    await quitterPuisRegler(page, 'bloque');
    await revenir(page, e);
    await expect(page.locator(e.lignes)).toHaveCount(avant);
    await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__rondVu)).toBe(false);
    await expect.poll(() => page.evaluate(() => window.__lectures.length)).toBeGreaterThan(0); // la relecture d'arrière-plan est partie (et reste bloquée)
    await capturer(page, `P1.1-retour-immediat-${e.nom}`);
  });

  test(`P1.2 ${e.nom} : relecture d’arrière-plan en échec, le dernier état reste, avec « Données de HH:MM, relecture impossible. »`, async ({ page }) => {
    await ouvrir(page, e);
    const avant = await page.locator(e.lignes).count();
    await quitterPuisRegler(page, 'panne');
    await revenir(page, e);
    const message = page.locator('[data-role="relecture-impossible"]');
    await expect(message).toBeVisible({ timeout: 10000 });
    await expect(message).toHaveText(/^Données de \d\d:\d\d, relecture impossible\.$/);
    await expect(page.locator(e.lignes)).toHaveCount(avant);
    expect(await page.evaluate(() => window.__rondVu)).toBe(false);
    await capturer(page, `P1.2-relecture-impossible-${e.nom}`);
  });

  test(`P1.1 ${e.nom} : une relecture d’arrière-plan qui apporte un changement le montre, sans rond de chargement`, async ({ page }) => {
    await ouvrir(page, e);
    await expect(page.getByText(e.de).first()).toBeVisible();
    await quitterPuisRegler(page, 'change', { de: e.de, vers: e.vers });
    await revenir(page, e);
    await expect(page.getByText(e.vers).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(e.de, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__rondVu)).toBe(false);
    await capturer(page, `P1.1-relecture-changee-${e.nom}`);
  });
}

test('P1.1 (point 1) articles : au retour, le « Poids € » est relu aussi, en silence (aucun rond, la liste reste)', async ({ page }) => {
  const e = ECRANS[0];
  await ouvrir(page, e);
  await quitterPuisRegler(page, 'compte');
  await revenir(page, e);
  await expect.poll(() => page.evaluate(() => window.__lectures.filter((c) => c.endsWith('/v_td_articles_poids')).length)).toBeGreaterThan(0);
  await expect(page.locator(e.lignes).first()).toBeVisible();
  expect(await page.evaluate(() => window.__rondVu)).toBe(false);
});

test('P1.3 articles : écriture (accepter une suggestion), départ, retour : la donnée est à jour (jamais l’ancien état)', async ({ page }) => {
  const e = ECRANS[0];
  await ouvrir(page, e);
  const bouton = page.locator('[data-action="accepter-suggestion"]').first();
  const id = await bouton.evaluate((b) => b.closest('tr[data-article]')?.dataset.article);
  expect(id).toBeTruthy();
  await bouton.click();
  const garde = `tr[data-article="${id}"] [data-action="accepter-suggestion"]`;
  await expect(page.locator(garde)).toHaveCount(0, { timeout: 10000 });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await quitterPuisRegler(page, 'compte', { guetter: garde });
  await revenir(page, e);
  await expect(page.locator(`tr[data-article="${id}"]`)).toBeVisible();
  await expect(page.locator(garde)).toHaveCount(0);
  expect(await page.evaluate(() => window.__guetteVu)).toBe(false);
});

test('P1.3 factures : écriture (archiver), départ, retour : la facture archivée ne réapparaît jamais', async ({ page }) => {
  const e = ECRANS[1];
  await ouvrir(page, e);
  const carte = 'article[data-facture="h1"]';
  await page.locator(carte).locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('.toast')).toContainText('Facture archivée');
  await expect(page.locator(carte)).toHaveCount(0);
  await quitterPuisRegler(page, 'compte', { guetter: carte });
  await revenir(page, e);
  await expect(page.locator(e.lignes).first()).toBeVisible();
  await expect(page.locator(carte)).toHaveCount(0);
  expect(await page.evaluate(() => window.__guetteVu)).toBe(false);
});
