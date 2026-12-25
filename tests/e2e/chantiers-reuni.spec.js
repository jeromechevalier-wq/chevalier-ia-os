// Module « Chantier » réuni (L6, 25/12/2026) : une liste à deux vues, une fiche à deux volets, le vendu dans la fenêtre et au stylo, la ligne « Heures de la semaine ».
// Trois jeux d'interrupteurs (les deux modules, Chantiers seuls, Rentabilité seule). Aucun réseau réel : le faux de la Rentabilité, complété par les lectures des Chantiers.
// Captures dans CAPTURES_L6, sinon tests/e2e/captures/chantiers-reuni/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, ID } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_L6 || fileURLToPath(new URL('./captures/chantiers-reuni/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const LES_DEUX = ['achatsfactures', 'achatschantiers', 'rentabilite'];
const CHANTIERS_SEULS = ['achatsfactures', 'achatschantiers'];
const RENTA_SEULE = ['achatsfactures', 'rentabilite'];
test.use({ viewport: { width: 1400, height: 900 } });

const CHANTIER = { id: ID, nom: 'Chantier A', code: 'CH-0012', client: 'Client 1', statut: 'en_cours', archive: false, adresse: null, budget_ht: 20000, date_debut: null, date_fin_prevue: null, date_fin_reelle: null };
const CHIFFRES = { chantier_id: ID, budget_ht: 20000, budget_renseigne: true, accepte_ht: 1100, en_attente_ht: 300, reste_ht: 18900, pct_budget_consomme: 5.5, niveau: 'ok' };
const fid = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
/** Trois dates mêlées, dont une ancienne « à valider » ; une part de 1 100 € d'une facture de 3 200 € ; un avoir. */
const PARTS = [
  { facture_id: fid(1), numero: 'F-1', fournisseur_affiche: 'Fournisseur A', date_facture: '2026-12-10', date_ref: '2026-12-10', type_document: 'facture', montant_ht: 1100, montant_facture_ht: 3200, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, partagee: true },
  { facture_id: fid(2), numero: 'F-2', fournisseur_affiche: 'Fournisseur B', date_facture: '2026-09-02', date_ref: '2026-09-02', type_document: 'facture', montant_ht: 300, montant_facture_ht: null, compte: false, categories: [], sous_traitance_ht: 0, partagee: false },
  { facture_id: fid(3), numero: 'AV-3', fournisseur_affiche: 'Fournisseur A', date_facture: '2026-11-04', date_ref: '2026-11-04', type_document: 'avoir', montant_ht: -100, montant_facture_ht: -100, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, partagee: false },
];
const suivi = (p) => ({ facture_id: p.facture_id, numero: p.numero, fournisseur_affiche: p.fournisseur_affiche, statut: p.compte ? 'acceptee' : 'a_valider', montant_ht: p.montant_ht, montant_facture_ht: p.montant_facture_ht, date_facture: p.date_facture, date_ref: p.date_ref, mois: `${p.date_ref.slice(0, 7)}-01` });

async function ouvrir(page, { modules = LES_DEUX, route = 'achatschantiers/liste', theme = 'clair', mode = 'autonome', statuts = [], parts = PARTS, sansVueParts = false, sansFonctionParts = false, chantiers = [CHANTIER], ...faux } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxRentabilite(page, { mode, factures: parts, ...faux });
  await page.addInitScript(({ chantiers: liste, chiffres, parts: p, vues, statuts: st, sansVueParts: sv, sansFonctionParts: sf }) => {
    const avant = window.__accesBase.fetchImpl;
    window.__chantiers = structuredClone(liste);
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...(Array.isArray(corps) ? { 'Content-Range': `0-${Math.max(0, corps.length - 1)}/${corps.length}` } : {}) } });
    const absent = () => rep({ code: 'relation_inconnue', message: 'Relation inconnue.' }, 404);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      const noter = () => window.__appels.push({ methode: init.method, chemin: u.pathname, requete: u.search, corps });
      if (u.pathname === '/rest/v1/chantiers') { noter(); return rep(window.__chantiers); }
      if (u.pathname === '/rest/v1/v_td_chantiers') { noter(); return rep([chiffres]); }
      if (u.pathname === '/rest/v1/v_td_factures_chantiers') { noter(); return sv ? absent() : rep(vues); }
      if (u.pathname === '/rest/v1/v_td_factures') { noter(); return rep(vues.map(({ montant_facture_ht, ...l }) => l)); }
      if (u.pathname === '/rest/v1/v_chantiers_statut') { noter(); return rep(st); }
      if (u.pathname === '/rest/v1/rpc/rentabilite_parts_chantier') { noter(); return sf ? rep({ code: 'fonction_inconnue', message: 'Fonction inconnue.' }, 404) : rep(p); }
      return avant(url, init);
    };
  }, { chantiers, chiffres: CHIFFRES, parts, vues: parts.map(suivi), statuts, sansVueParts, sansFonctionParts });
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}

const r = (page, role) => page.locator(`[data-role="${role}"]`);
const visible = (page, sel) => page.locator(`${sel}:visible`);
const titreVue = (page) => page.locator('.chantiers-titre');
const entreesMenu = (page) => page.locator('.menu a.menu-entree:visible').evaluateAll((els) => els.map((e) => e.dataset.chemin));
const volet = (page, nom) => page.locator('[data-role="barre-sous-postes"] [role="tab"]:visible', { hasText: nom });
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
const ouvrirChantier = async (page) => { await visible(page, `[data-chantier="${ID}"]`).first().click(); };
const lignes = (page) => visible(page, 'tbody tr[data-facture]');

test('MU1 MU2 B-G2 les deux modules : menu « Chantier » à deux lignes, le titre ouvre les deux vues', async ({ page }) => {
  await ouvrir(page);
  await expect(titreVue(page)).toContainText('Suivi des chantiers');
  await expect(page.locator('.menu-groupe[data-bloc="chantier"]')).toBeVisible();
  await expect.poll(async () => (await entreesMenu(page)).filter((c) => c.startsWith('achatschantiers') || c.startsWith('rentabilite'))).toEqual(['achatschantiers/liste', 'rentabilite/heures']);
  await capturer(page, 'mu1-liste-suivi');
  await titreVue(page).locator('button').first().click();
  await page.getByRole('menuitem', { name: /Rentabilité des chantiers/ }).or(page.getByRole('menuitemradio', { name: /Rentabilité des chantiers/ })).click();
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await expect(titreVue(page)).toContainText('Rentabilité des chantiers');
  await capturer(page, 'mu2-liste-rentabilite');
});

test('MU4 MU6 MU16 B-P2 B-P3 B-P4 la fiche : deux volets, même en-tête, même part et même total des deux côtés, même ordre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  await expect(volet(page, 'Rentabilité')).toBeVisible();
  await expect(r(page, 'fiche-titre').first()).toContainText('Chantier A');
  const numeros = () => lignes(page).evaluateAll((els) => els.map((e) => e.dataset.facture));
  await expect(lignes(page)).toHaveCount(3);
  const duSuivi = await numeros();
  await expect(lignes(page).filter({ hasText: 'F-1' })).toContainText('1 100,00 €');
  await expect(lignes(page).filter({ hasText: 'F-1' })).toContainText('sur 3 200,00 €');
  await expect(visible(page, 'th').filter({ hasText: 'Part sur ce chantier' })).toHaveCount(1);
  await capturer(page, 'mu4-volet-suivi');
  await volet(page, 'Rentabilité').click();
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  await expect(visible(page, '[data-role="factures"] thead th')).toHaveText(['Date', 'Fournisseur', 'Catégorie', 'Part sur ce chantier', 'Total de la facture', 'Remarque']);
  expect(await numeros()).toEqual(duSuivi);
  expect(duSuivi).toEqual([fid(2), fid(1), fid(3)]);
  await expect(lignes(page).filter({ hasText: 'Fournisseur A' }).first()).toContainText('3 200,00 €');
  await expect(lignes(page).filter({ hasText: '-100,00 €' })).toHaveCount(1);
  await expect(lignes(page).filter({ hasText: 'Fournisseur B' }).locator('[data-role="donnee-manquante"]').first()).toBeVisible(); // B-P7
  await expect(visible(page, '[data-action="stylo-vendu"]')).toBeVisible();
  await expect(visible(page, '[data-action="modifier-vendu"]')).toBeVisible(); // B-D8 : le bouton du bas reste
  await expect(visible(page, '[data-action="retour-liste"]')).toHaveCount(0);
  await capturer(page, 'mu4-volet-rentabilite');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'mu4-volet-rentabilite-sombre');
  await volet(page, 'Fiche').click();
  await capturer(page, 'mu4-volet-suivi-sombre');
});

test('MU7 les adresses tapées à la main mènent à leur écran', async ({ page }) => {
  await ouvrir(page, { route: `rentabilite/chantier/${ID}` });
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  for (const [adresse, role] of [['rentabilite/liste', 'rentabilite-liste'], ['rentabilite/heures', null], ['achatschantiers/liste', null]]) {
    await page.evaluate((a) => { location.hash = `#/${a}`; }, adresse);
    await expect(page).toHaveURL(new RegExp(`#/${adresse}$`));
    if (role) await expect(visible(page, `[data-role="${role}"]`)).toBeVisible();
  }
});

test('MU8 Chantiers seuls : l’écran d’avant, sans vue ni volet ni vendu', async ({ page }) => {
  await ouvrir(page, { modules: CHANTIERS_SEULS });
  await expect(page.getByRole('heading', { name: 'Chantiers', level: 1 })).toBeVisible();
  await expect(titreVue(page)).toHaveCount(0);
  await expect.poll(async () => (await entreesMenu(page)).filter((c) => c.startsWith('achatschantiers') || c.startsWith('rentabilite'))).toEqual(['achatschantiers/liste']);
  await capturer(page, 'mu8-chantiers-seuls-liste');
  await visible(page, '[data-action="nouveau-chantier"]').click();
  await expect(r(page, 'formulaire-chantier')).toBeVisible();
  await expect(r(page, 'chantier-vendu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await ouvrirChantier(page);
  await expect(lignes(page)).toHaveCount(3);
  await expect(volet(page, 'Rentabilité')).toHaveCount(0);
  await capturer(page, 'mu8-chantiers-seuls-fiche');
  expect(await appels(page, '/rest/v1/v_chantiers_statut')).toEqual([]);
});

test('MU9 B-H1 Rentabilité seule : sa liste et sa page avec le retour, sous le module « Chantier »', async ({ page }) => {
  await ouvrir(page, { modules: RENTA_SEULE, route: 'rentabilite/liste' });
  await expect(page.getByRole('heading', { name: 'Chantier', level: 1 })).toBeVisible();
  await expect(titreVue(page)).toHaveCount(0);
  await expect.poll(async () => (await entreesMenu(page)).filter((c) => c.startsWith('rentabilite'))).toEqual(['rentabilite/liste', 'rentabilite/heures']);
  await capturer(page, 'mu9-rentabilite-seule-liste');
  await ouvrirChantier(page);
  await expect(visible(page, '[data-action="retour-liste"]')).toBeVisible();
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  await capturer(page, 'mu9-rentabilite-seule-page');
});

test('MU10 B-S3 B-H2 relié : « + Chantier » caché sur les deux vues, la phrase, pas de ligne « Heures »', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', statuts: [{ chantier_id: ID, statut: 'termine', statut_fr: 'Terminé', vient_de: 'logiciel', archive_la_bas: false }] });
  await expect(r(page, 'chantiers-relie')).toBeVisible();
  await expect(visible(page, '[data-action="nouveau-chantier"]')).toHaveCount(0);
  await expect(page.locator(`[data-colonne="termine"] [data-chantier="${ID}"]`)).toBeVisible(); // B-S1
  await expect.poll(async () => (await entreesMenu(page)).includes('rentabilite/heures')).toBe(false);
  await capturer(page, 'mu10-relie-suivi');
  await visible(page, `[data-chantier="${ID}"] button[aria-haspopup="menu"]`).first().click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(page.locator('[data-champ="statut"]')).toBeDisabled();
  await expect(r(page, 'aide-statut')).toBeVisible();
  await expect(page.locator('[data-champ="vendu_ht"]')).toBeDisabled(); // B-D6
  await capturer(page, 'b-s3-fenetre-reliee');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/rentabilite/liste'; });
  await expect(visible(page, '[data-role="chantiers-relie"]')).toBeVisible();
  await expect(visible(page, '[data-action="nouveau-chantier"]')).toHaveCount(0);
});

test('MU11 un lecteur : aucun bouton qui écrit', async ({ page }) => {
  // Le rôle vient de la coque (`ctx.compte.role`) : ici on remplace le petit fichier qui le garde, pour que chaque écran se croie chez un lecteur.
  await page.route('**/modules/achatscommun/compte-lecteur.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'export function noterCompte() {} export const compteLecteur = () => true;' }));
  await ouvrir(page);
  await expect(visible(page, `[data-chantier="${ID}"]`).first()).toBeVisible();
  await expect(visible(page, `[data-chantier="${ID}"] button[aria-haspopup="menu"]`)).toHaveCount(0);
  await expect(visible(page, '[data-action="nouveau-chantier"]')).toHaveCount(0);
  await ouvrirChantier(page);
  await expect(lignes(page)).toHaveCount(3);
  await expect(visible(page, '[aria-label="Plus d’actions"]')).toHaveCount(0);
  await volet(page, 'Rentabilité').click();
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  for (const action of ['stylo-vendu', 'modifier-vendu']) await expect(visible(page, `[data-action="${action}"]`)).toHaveCount(0);
  await expect(visible(page, '[aria-label="Plus d’actions"]')).toHaveCount(0);
  await capturer(page, 'mu11-lecteur');
});

test('B-D1 B-D2 B-D7 la fenêtre : « Vendu HT » sous le budget, montant invalide bloqué, création avec 48 000', async ({ page }) => {
  await ouvrir(page);
  await visible(page, '[data-action="nouveau-chantier"]').click();
  await expect(r(page, 'chantier-vendu')).toBeVisible();
  await page.locator('[data-champ="nom"]').fill('Chantier B');
  await page.locator('[data-champ="vendu_ht"]').fill('douze');
  await expect(page.getByRole('dialog')).toContainText('Écris un montant, par exemple 12 500,00.');
  await expect(page.getByRole('button', { name: 'Créer le chantier' })).toBeDisabled();
  await page.locator('[data-champ="vendu_ht"]').fill('48 000,00');
  await capturer(page, 'b-d1-fenetre-vendu');
  await page.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await appels(page, '/action/creer_chantier')).toHaveLength(1);
  expect((await appels(page, '/action/changer_vendu_chantier')).map((c) => c.montant_ht)).toEqual([48000]);
});

test('B-D4 la création passe mais le vendu est refusé : le chantier existe, le message le dit', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 400, code: 'vendu_refuse', message: 'Vendu refusé.' } });
  await visible(page, '[data-action="nouveau-chantier"]').click();
  await page.locator('[data-champ="nom"]').fill('Chantier B');
  await page.locator('[data-champ="vendu_ht"]').fill('500');
  await page.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(page.getByText('Le vendu n’a pas pu être enregistré', { exact: false })).toBeVisible();
  expect(await appels(page, '/action/creer_chantier')).toHaveLength(1);
});

test('B-D3 B-D8 le stylo change le vendu seul', async ({ page }) => {
  await ouvrir(page, { route: `rentabilite/chantier/${ID}` });
  await visible(page, '[data-action="stylo-vendu"]').click();
  await capturer(page, 'b-d8-stylo');
  await page.locator('[data-champ="vendu"]').fill('1 500');
  await page.locator('[data-action="enregistrer-vendu"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await appels(page, '/action/changer_vendu_chantier')).map((c) => c.montant_ht)).toEqual([1500]);
  expect(await appels(page, '/action/modifier_chantier')).toEqual([]);
});

test('B-P5 sans la migration 103 : le total est le montant', async ({ page }) => {
  await ouvrir(page, { sansVueParts: true });
  await ouvrirChantier(page);
  await expect(lignes(page).filter({ hasText: 'F-1' })).toContainText('sur 1 100,00 €');
});

test('B-P6 la fonction des parts absente : ancienne fonction, total « – », aucune erreur', async ({ page }) => {
  await ouvrir(page, { route: `rentabilite/chantier/${ID}`, sansFonctionParts: true });
  await expect(lignes(page)).toHaveCount(3);
  await expect(lignes(page).first().locator('[data-role="donnee-manquante"]').first()).toBeVisible();
  await expect(visible(page, '.erreur')).toHaveCount(0);
  await capturer(page, 'b-p6-repli');
});

test('B-G5 le menu et la liste en sombre', async ({ page }) => {
  await ouvrir(page, { theme: 'sombre' });
  await expect(titreVue(page)).toBeVisible();
  await capturer(page, 'b-g5-liste-sombre');
});
