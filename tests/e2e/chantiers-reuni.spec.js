// Module « Chantier » réuni (L6, 25/12/2026) : une liste à deux vues, une fiche à deux volets, le vendu dans la fenêtre et au stylo, la ligne « Heures de la semaine ».
// Trois jeux d'interrupteurs (les deux modules, Chantiers seuls, Rentabilité seule). Aucun réseau réel : le faux de la Rentabilité, complété par les lectures des Chantiers.
// Captures dans CAPTURES_L6, sinon tests/e2e/captures/chantiers-reuni/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, ouvrirSectionReglages, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, creer } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, venduLe, ID } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_L6 || fileURLToPath(new URL('./captures/chantiers-reuni/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const LES_DEUX = ['achatsfactures', 'achatschantiers', 'rentabilite'];
const CHANTIERS_SEULS = ['achatsfactures', 'achatschantiers'];
const RENTA_SEULE = ['achatsfactures', 'rentabilite'];
test.use({ viewport: { width: 1400, height: 900 } });

const CHANTIER = { id: ID, nom: 'Chantier A', code: 'CH-0012', client: 'Client 1', statut: 'en_cours', archive: false, adresse: null, budget_ht: 20000, date_debut: null, date_fin_prevue: null, date_fin_reelle: null };
const CHIFFRES = { chantier_id: ID, budget_ht: 20000, budget_renseigne: true, accepte_ht: 1000, en_attente_ht: 300, reste_ht: 19000, pct_budget_consomme: 5, niveau: 'ok' };
const fid = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
/** Trois dates mêlées, dont une ancienne « à valider » ; une part de 1 100 € d'une facture de 3 200 € ; un avoir. */
const PARTS = [
  { facture_id: fid(1), numero: 'F-1', fournisseur_affiche: 'Fournisseur A', date_facture: '2026-12-10', date_ref: '2026-12-10', type_document: 'facture', montant_ht: 1100, montant_facture_ht: 3200, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, partagee: true },
  { facture_id: fid(2), numero: 'F-2', fournisseur_affiche: 'Fournisseur B', date_facture: '2026-09-02', date_ref: '2026-09-02', type_document: 'facture', montant_ht: 300, montant_facture_ht: null, compte: false, categories: [], sous_traitance_ht: 0, partagee: false },
  { facture_id: fid(3), numero: 'AV-3', fournisseur_affiche: 'Fournisseur A', date_facture: '2026-11-04', date_ref: '2026-11-04', type_document: 'avoir', montant_ht: -100, montant_facture_ht: -100, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, partagee: false },
];
const suivi = (p) => ({ facture_id: p.facture_id, numero: p.numero, fournisseur_affiche: p.fournisseur_affiche, statut: p.compte ? 'acceptee' : 'a_valider', montant_ht: p.montant_ht, montant_facture_ht: p.montant_facture_ht, date_facture: p.date_facture, date_ref: p.date_ref, mois: `${p.date_ref.slice(0, 7)}-01` });

async function ouvrir(page, { modules = LES_DEUX, route = 'achatschantiers/liste', theme = 'clair', mode = 'autonome', statuts = [], parts = PARTS, sansVueParts = false, sansFonctionParts = false, chantiers = [CHANTIER], vueStatut = null, nomsRecus = null, recus = null, ...faux } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxRentabilite(page, { mode, factures: parts, vendus: [venduLe(1, 12500)], ...faux });
  await page.addInitScript(({ chantiers: liste, chiffres, parts: p, vues, statuts: st, sansVueParts: sv, sansFonctionParts: sf, vueStatut: vs, nomsRecus: nr, recus: rc }) => {
    const avant = window.__accesBase.fetchImpl;
    window.__chantiers = structuredClone(liste);
    window.__favoris = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...(Array.isArray(corps) ? { 'Content-Range': `0-${Math.max(0, corps.length - 1)}/${corps.length}` } : {}) } });
    const absent = () => rep({ code: 'relation_inconnue', message: 'Relation inconnue.' }, 404);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      const noter = () => window.__appels.push({ methode: init.method, chemin: u.pathname, requete: u.search, corps });
      if (u.pathname === '/rest/v1/chantiers') {
        noter();
        if (window.__attente) await window.__attente;
        return window.__panneChantiers ? rep({ message: 'panne' }, 500) : rep(window.__chantiers);
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') { noter(); return rep(window.__favoris); }
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        noter();
        const i = window.__favoris.findIndex((f) => f.cle === corps.p_cle);
        if (i < 0) window.__favoris.push({ genre: corps.p_genre, cle: corps.p_cle }); else window.__favoris.splice(i, 1);
        return rep(i < 0);
      }
      if (u.pathname === '/action/modifier_chantier') {
        noter();
        if (window.__refusModif) return rep(window.__refusModif.corps, window.__refusModif.statut);
        const c = window.__chantiers.find((x) => x.id === corps.id);
        Object.assign(c, corps.champs);
        for (const cle of ['nom', 'archive']) if (cle in corps.champs) window.__faux.chantier[cle === 'nom' ? 'chantier' : cle] = corps.champs[cle];
        return rep({ ok: true });
      }
      if (u.pathname === '/action/creer_chantier') {
        const reponse = await avant(url, init);
        const r = await reponse.clone().json();
        if (r.ok) window.__chantiers.push({ ...window.__chantiers[0], id: r.chantier_id, nom: corps.nom, code: 'CH-0099', client: null, statut: corps.statut ?? 'en_preparation', archive: false, budget_ht: null });
        return reponse;
      }
      if (u.pathname === '/rest/v1/v_td_chantiers') { noter(); return rep([chiffres]); }
      if (u.pathname === '/rest/v1/v_td_factures_chantiers') { noter(); return sv ? absent() : rep(vues); }
      if (u.pathname === '/rest/v1/v_td_factures') { noter(); return rep(vues.map(({ montant_facture_ht, ...l }) => l)); }
      if (u.pathname === '/rest/v1/v_chantiers_statut') { noter(); return vs ? rep({ code: vs.code, message: 'Pas disponible.' }, vs.statut) : rep(st); }
      if (u.pathname === '/rest/v1/v_chantiers_recus') { noter(); return rc ? rep(rc) : absent(); }
      if (u.pathname === '/rest/v1/v_chantiers_nom_recu') { noter(); return nr ? rep(nr) : absent(); }
      if (u.pathname === '/rest/v1/rpc/rentabilite_parts_chantier') { noter(); return sf ? rep({ code: 'fonction_inconnue', message: 'Fonction inconnue.' }, 404) : rep(p); }
      return avant(url, init);
    };
  }, { chantiers, chiffres: CHIFFRES, parts, vues: parts.map(suivi), statuts, sansVueParts, sansFonctionParts, vueStatut, nomsRecus, recus });
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}

const r = (page, role) => page.locator(`[data-role="${role}"]`);
const visible = (page, sel) => page.locator(`${sel}:visible`);
const titreVue = (page) => page.locator('.chantiers-titre');
const entreesMenu = (page) => page.locator('.menu a.menu-entree:visible').evaluateAll((els) => els.map((e) => e.dataset.chemin));
const volet = (page, nom) => page.locator('[data-role="barre-sous-postes"] [role="tab"]:visible', { hasText: nom });
const styloNom = (page) => visible(page, '[data-action="modifier-champ"][data-champ="nom"]').first();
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
  await creer(page, 'Chantier');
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
  await expect(page.locator('[data-role="bouton-plus"]')).toBeHidden(); // « + Nouveau » : relié, pas de « Chantier »
  await capturer(page, 'mu10-relie-suivi');
  await modifierDepuisLaListe(page);
  await expect(page.locator('[data-champ="statut"]')).toBeDisabled();
  await expect(r(page, 'aide-statut')).toBeVisible();
  await expect(page.locator('[data-champ="vendu_ht"]')).toBeDisabled(); // B-D6
  await capturer(page, 'b-s3-fenetre-reliee');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/rentabilite/liste'; });
  await expect(visible(page, '[data-role="chantiers-relie"]')).toBeVisible();
  await expect(visible(page, '[data-action="nouveau-chantier"]')).toHaveCount(0);
});

test('221-12 nom venu du logiciel de chantier : stylo et case grisés avec la phrase', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', nomsRecus: [{ chantier_id: ID }] });
  await ouvrirChantier(page);
  const grise = visible(page, '[data-role="crayon-grise"][data-champ="nom"]').first();
  await expect(grise).toBeVisible();
  await expect(styloNom(page)).toHaveCount(0);
  await grise.click();
  await expect(page.getByText('Le nom vient du logiciel de chantier : il se change là-bas.').first()).toBeVisible();
  await capturer(page, '221-fiche-nom-grise');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/achatschantiers/liste'; });
  await modifierDepuisLaListe(page);
  await expect(page.locator('[data-champ="nom"]')).toBeDisabled();
  await expect(r(page, 'aide-nom')).toBeVisible();
  await capturer(page, '221-fenetre-nom-grise');
});

test('223-8 client, dates et adresse venus du logiciel de chantier : grisés, datés', async ({ page }) => {
  const leurs = { client: 'Client de là-bas', adresse: '9 chemin Inventé', date_debut: '2026-03-02', date_fin_prevue: '2026-04-02' };
  await ouvrir(page, { mode: 'relie', chantiers: [{ ...CHANTIER, ...leurs }],
    recus: [{ chantier_id: ID, nom: 'Chantier A', client: leurs.client, adresse: leurs.adresse, date_debut: leurs.date_debut, date_fin: leurs.date_fin_prevue, a_jour_au: '2026-12-26T01:10:00Z' }] });
  await ouvrirChantier(page);
  await expect(visible(page, '[data-role="a-jour-au"]').first()).toHaveText('Du logiciel de chantier (nom, client, dates et adresse) : à jour au 26/12 à 02:10');
  for (const champ of ['nom', 'adresse', 'date_debut', 'date_fin_prevue']) {
    const cle = { date_debut: 'debut', date_fin_prevue: 'fin-prevue' }[champ] ?? champ;
    await expect(visible(page, `[data-role="crayon-grise"][data-champ="${cle}"]`).first()).toBeVisible();
  }
  await expect(visible(page, '[data-action="modifier-champ"][data-champ="budget"]').first()).toBeVisible();
  await capturer(page, '223-fiche-grisee');
  await page.evaluate(() => { location.hash = '#/achatschantiers/liste'; });
  await modifierDepuisLaListe(page);
  for (const champ of ['nom', 'adresse', 'date_debut', 'date_fin_prevue']) await expect(page.locator(`[data-champ="${champ}"]`)).toBeDisabled();
  await expect(page.locator('[data-champ="budget_ht"]')).toBeEnabled();
  await capturer(page, '223-fenetre-grisee');
});

test('223-4 vide dans le logiciel de chantier : montré vide, non modifiable ; enregistrer le reste n’envoie rien de ces champs', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', chantiers: [{ ...CHANTIER, client: null, adresse: null, date_debut: null, date_fin_prevue: null }],
    recus: [{ chantier_id: ID, nom: 'Chantier A', client: '', adresse: '', date_debut: null, date_fin: null, a_jour_au: '2026-12-26T01:10:00Z' }] });
  await ouvrirChantier(page);
  for (const cle of ['adresse', 'debut', 'fin-prevue']) await expect(visible(page, `[data-role="crayon-grise"][data-champ="${cle}"]`).first()).toBeVisible();
  await expect(visible(page, '[data-action="modifier-champ"][data-champ="adresse"]')).toHaveCount(0);
  await capturer(page, '223-fiche-vide');
  await page.evaluate(() => { location.hash = '#/achatschantiers/liste'; });
  await modifierDepuisLaListe(page);
  for (const champ of ['adresse', 'date_debut', 'date_fin_prevue']) {
    await expect(page.locator(`[data-champ="${champ}"]`)).toBeDisabled();
    await expect(page.locator(`[data-champ="${champ}"]`)).toHaveValue('');
  }
  await capturer(page, '223-fenetre-vide');
  await page.locator('[data-champ="budget_ht"]').fill('21000');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/modifier_chantier').map((a) => Object.keys(a.corps.champs)))).toEqual([['budget_ht']]);
});

test('MU11 un lecteur : aucun bouton qui écrit', async ({ page }) => {
  // Le rôle vient de la coque (`ctx.compte.role`) : ici on remplace le petit fichier qui le garde, pour que chaque écran se croie chez un lecteur.
  await page.route('**/modules/achatschantiers/index.js', async (route) => { // le même rôle, gardé à part par ce module pour « + Nouveau »
    const reponse = await route.fetch();
    await route.fulfill({ response: reponse, body: (await reponse.text()).replace("compte?.role === 'lecteur'", 'true') });
  });
  await page.route('**/modules/achatscommun/compte-lecteur.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'export function noterCompte() {} export const compteLecteur = () => true;' }));
  await ouvrir(page);
  await expect(visible(page, `[data-chantier="${ID}"]`).first()).toBeVisible();
  await expect(visible(page, `[data-chantier="${ID}"] button[aria-haspopup="menu"]`)).toHaveCount(0);
  await expect(visible(page, '[data-action="nouveau-chantier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="bouton-plus"]')).toBeHidden(); // « + Nouveau » : un lecteur ne crée pas
  await ouvrirChantier(page);
  await expect(lignes(page)).toHaveCount(3);
  await expect(visible(page, '[aria-label^="Plus d’actions"]')).toHaveCount(0);
  await volet(page, 'Rentabilité').click();
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  for (const action of ['stylo-vendu', 'modifier-vendu']) await expect(visible(page, `[data-action="${action}"]`)).toHaveCount(0);
  await expect(visible(page, '[aria-label^="Plus d’actions"]')).toHaveCount(0);
  await capturer(page, 'mu11-lecteur');
});

test('B-D1 B-D2 B-D7 la fenêtre : « Vendu HT » sous le budget, montant invalide bloqué, création avec 48 000', async ({ page }) => {
  await ouvrir(page);
  await creer(page, 'Chantier');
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
  await creer(page, 'Chantier');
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

const NOUVEAU = '00000000-0000-4000-8000-000000000299';
const bouton = (page, action) => visible(page, `[data-action="${action}"]`).first();
const dialogue = (page) => page.getByRole('dialog');
// 29/12/2026 : plus de « Modifier » sur la liste. La fenêtre ne s'ouvre par un clic que là où l'onglet du chantier ne peut pas s'ouvrir (repli rejoué par le crochet de test).
const modifierDepuisLaListe = async (page) => {
  await page.evaluate(() => { window.__chantiersAncienne = true; location.hash = '#/reglages'; });
  await page.evaluate(() => { location.hash = '#/achatschantiers/liste'; });
  await visible(page, `[data-chantier="${ID}"] .carte-titre, [data-chantier="${ID}"] .cellule-nom`).first().click();
  await expect(dialogue(page)).toBeVisible();
};
const enregistrer = (page) => page.locator('[data-action="enregistrer-chantier"]');
const aller = (page, adresse) => page.evaluate((a) => { location.hash = `#/${a}`; }, adresse);
const sansToastVide = async (page) => { expect((await page.locator('.toast').allInnerTexts()).filter((t) => !t.trim())).toEqual([]); };
const creerAvecVendu = async (page) => {
  await page.locator('[data-champ="nom"]').fill('Chantier B');
  await page.locator('[data-champ="vendu_ht"]').fill('500');
  await page.getByRole('button', { name: 'Créer le chantier' }).click();
};
const REFUS_VENDU = { statut: 400, code: 'vendu_refuse', message: 'Vendu refusé.' };

test('B-D4 depuis « Suivi », au bouton et au menu : le chantier créé s’ouvre sur son volet « Rentabilité »', async ({ page }) => {
  await ouvrir(page, { refus: REFUS_VENDU });
  await creer(page, 'Chantier');
  await creerAvecVendu(page);
  await expect(page).toHaveURL(new RegExp(`#/rentabilite/chantier/${NOUVEAU}$`));
  await expect(page.getByText('Le vendu n’a pas pu être enregistré : Vendu refusé.', { exact: false })).toBeVisible();
  await expect(volet(page, 'Rentabilité')).toHaveAttribute('aria-selected', 'true');
  expect(await appels(page, '/action/creer_chantier')).toHaveLength(1);
});

test('annuler une fenêtre ne grise aucun bouton, même après un refus qui fait relire', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__refusModif = { statut: 409, corps: { code: 'chantier_archive', message: 'Chantier archivé.' } }; });
  const refusPuisAnnuler = async () => {
    await page.locator('[data-champ="nom"]').fill('Chantier A bis');
    await enregistrer(page).click();
    await expect(dialogue(page)).toContainText('Chantier archivé.');
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(dialogue(page)).toHaveCount(0);
  };
  await modifierDepuisLaListe(page);
  await refusPuisAnnuler();
  await expect(visible(page, `[data-chantier="${ID}"] [data-action="archiver-chantier"]`).first()).toBeEnabled();
  // le crochet de test est levé, la liste remontée : le clic ouvre de nouveau l'onglet du chantier
  await page.evaluate(() => { window.__chantiersAncienne = false; location.hash = '#/reglages'; });
  await page.evaluate(() => { location.hash = '#/achatschantiers/liste'; });
  await ouvrirChantier(page);
  for (const nom of [/Fiche/, /Rentabilité/]) {
    await volet(page, nom).click();
    await styloNom(page).click();
    await visible(page, 'input[data-champ="nom"]').fill('Chantier A ter');
    await visible(page, '[data-action="enregistrer-fiche"]').click();
    await expect(visible(page, '[data-erreur="action"]')).toContainText('Chantier archivé.'); // « changé ailleurs » : l'écran se relit et le dit
    await expect(styloNom(page)).toBeEnabled();
    await expect(bouton(page, 'menu-fiche')).toBeEnabled();
  }
  await sansToastVide(page);
});

test('B-S4 refus « statut relié » : la phrase reste dans la fenêtre, la saisie aussi', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__refusModif = { statut: 409, corps: { code: 'chantier_statut_relie', message: 'Le statut vient du logiciel de chantier.' } }; });
  await modifierDepuisLaListe(page);
  await page.locator('[data-champ="nom"]').fill('Chantier A bis');
  await page.locator('[data-champ="statut"]').selectOption('termine');
  await enregistrer(page).click();
  await expect(r(page, 'chantier-erreur')).toHaveText('Le statut vient du logiciel de chantier.');
  await expect(page.locator('[data-champ="nom"]')).toHaveValue('Chantier A bis');
  await expect(page.locator('[data-champ="statut"]')).toHaveValue('termine');
});

test('B-D5 le chantier passe, le vendu est refusé : la fenêtre le dit et ne renvoie que le vendu', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate((refus) => { window.__faux.refus = refus; }, REFUS_VENDU);
  await modifierDepuisLaListe(page);
  await page.locator('[data-champ="nom"]').fill('Chantier A bis');
  await page.locator('[data-champ="vendu_ht"]').fill('2 000');
  await enregistrer(page).click();
  await expect(r(page, 'chantier-erreur')).toHaveText('Le chantier est enregistré. Le vendu n’a pas pu l’être : Vendu refusé.');
  await page.evaluate(() => { window.__faux.refus = null; });
  await enregistrer(page).click();
  await expect(dialogue(page)).toHaveCount(0);
  expect(await appels(page, '/action/modifier_chantier')).toHaveLength(1);
  expect((await appels(page, '/action/changer_vendu_chantier')).map((c) => c.montant_ht)).toEqual([2000, 2000]);
});

test('B-D5 fermer après un refus partiel : pas de message vide, la liste est relue', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate((refus) => { window.__faux.refus = refus; }, REFUS_VENDU);
  await modifierDepuisLaListe(page);
  await page.locator('[data-champ="nom"]').fill('Chantier A bis');
  await page.locator('[data-champ="vendu_ht"]').fill('2 000');
  await enregistrer(page).click();
  await expect(r(page, 'chantier-erreur')).toBeVisible();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(visible(page, `[data-chantier="${ID}"]`).first()).toContainText('Chantier A bis');
  await sansToastVide(page);
});

test('MU6 le même en-tête sur les deux volets : « Favori », le stylo du nom, « Archiver » depuis les deux', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  const titre = () => visible(page, '[data-role="fiche-titre"]').first();
  await bouton(page, 'basculer-favori').click();
  await expect(bouton(page, 'basculer-favori')).toHaveAttribute('aria-pressed', 'true');
  await volet(page, 'Rentabilité').click();
  await expect(bouton(page, 'basculer-favori')).toHaveAttribute('aria-pressed', 'true');
  await bouton(page, 'basculer-favori').click();
  await expect(bouton(page, 'basculer-favori')).toHaveAttribute('aria-pressed', 'false');
  await volet(page, 'Fiche').click();
  await expect(bouton(page, 'basculer-favori')).toHaveAttribute('aria-pressed', 'false');
  for (const [depuis, autre, nom] of [[/Fiche/, /Rentabilité/, 'Chantier C'], [/Rentabilité/, /Fiche/, 'Chantier D']]) {
    await volet(page, depuis).click();
    await styloNom(page).click();
    await visible(page, 'input[data-champ="nom"]').fill(nom);
    await visible(page, '[data-action="enregistrer-fiche"]').click();
    await expect(titre()).toContainText(nom);
    await volet(page, autre).click();
    await expect(titre()).toContainText(nom);
  }
  const archiverPuisVoir = async (depuis, autre) => {
    await volet(page, depuis).click();
    await bouton(page, 'menu-fiche').click();
    await page.getByRole('menuitem', { name: 'Archiver' }).click();
    await dialogue(page).getByRole('button', { name: /Archiver/ }).click();
    await expect(visible(page, '[data-role="chantier-archive"]')).toBeVisible();
    await volet(page, autre).click();
    await expect(visible(page, '[data-role="chantier-archive"]')).toBeVisible();
    await expect(visible(page, '[data-action="modifier-champ"]')).toHaveCount(0);
    await bouton(page, 'menu-fiche').click();
    await page.getByRole('menuitem', { name: 'Désarchiver' }).click();
    await expect(styloNom(page)).toBeEnabled();
    await volet(page, depuis).click();
    await expect(visible(page, '[data-role="chantier-archive"]')).toHaveCount(0);
  };
  await archiverPuisVoir(/Fiche/, /Rentabilité/);
  await archiverPuisVoir(/Rentabilité/, /Fiche/);
});

test('CL1 CL2 CL3 un stylo par information : plus de « Modifier », chaque champ se change seul, Échap annule, fin avant début refusée', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  const stylo = (champ) => visible(page, `[data-action="modifier-champ"][data-champ="${champ}"]`).first();
  const saisie = (champ) => visible(page, `input[data-champ="${champ}"], select[data-champ="${champ}"]`).first();
  const envois = async () => (await appels(page, '/action/modifier_chantier')).map((c) => c.champs);
  await expect(visible(page, '[data-action="modifier-chantier"], [data-action="modifier-fiche"]')).toHaveCount(0);
  for (const champ of ['nom', 'statut', 'budget', 'client', 'adresse', 'debut', 'fin-prevue']) await expect(stylo(champ)).toBeEnabled();
  await expect(visible(page, '[data-action="modifier-champ"][data-champ="code"], [data-action="modifier-champ"][data-champ="fin-reelle"], [data-action="modifier-champ"][data-champ="reste"]')).toHaveCount(0);
  await expect(bouton(page, 'basculer-favori')).toBeVisible();
  await expect(bouton(page, 'menu-fiche')).toBeVisible();
  await capturer(page, 'cl1-fiche-stylos');

  for (const champ of ['nom', 'statut', 'adresse', 'client']) {
    await stylo(champ).click();
    await saisie(champ).press('Escape');
    if (champ === 'client' && await saisie(champ).count()) await saisie(champ).press('Escape'); // le premier Échap ferme d'abord la liste proposée
    await expect(saisie(champ)).toHaveCount(0);
  }
  expect(await envois()).toEqual([]);

  await stylo('adresse').click();
  await saisie('adresse').fill('3 rue des Essais, 04100 Manosque');
  await capturer(page, 'cl2-stylo-adresse');
  await saisie('adresse').press('Enter');
  await expect(visible(page, '[data-valeur="adresse"]')).toContainText('3 rue des Essais');
  await stylo('statut').click();
  await saisie('statut').selectOption('termine');
  await capturer(page, 'cl2-stylo-statut');
  await visible(page, '[data-action="enregistrer-fiche"]').click();
  await expect(visible(page, '[data-role="statut-chantier"]').first()).toHaveText('Terminé');
  await stylo('budget').click();
  await saisie('budget').fill('25 000');
  await saisie('budget').press('Enter');
  await expect.poll(async () => (await envois()).length).toBe(3);
  await stylo('debut').click();
  await saisie('debut').fill('2026-12-10');
  await saisie('debut').press('Enter');
  await expect(visible(page, '[data-valeur="debut"]')).toHaveText('10/12/2026');
  await stylo('fin-prevue').click();
  await saisie('fin-prevue').fill('2026-12-01');
  await saisie('fin-prevue').press('Enter');
  await expect(page.getByText('La date de fin prévue est avant la date de début.')).toBeVisible();
  await capturer(page, 'cl3-fin-avant-debut');
  expect(await envois()).toEqual([{ adresse: '3 rue des Essais, 04100 Manosque' }, { statut: 'termine' }, { budget_ht: 25000 }, { date_debut: '2026-12-10' }]);

  await volet(page, 'Rentabilité').click();
  await expect(styloNom(page)).toBeEnabled();
  await expect(visible(page, '[data-action="modifier-chantier"]')).toHaveCount(0);
  await stylo('nom').click();
  await capturer(page, 'cl1-rentabilite-stylo-nom');
});

test('CL2b une seule saisie à la fois : ligne en saisie = stylos du titre et « … » grisés, et inversement', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  const stylo = (champ) => visible(page, `[data-action="modifier-champ"][data-champ="${champ}"]`).first();
  await stylo('adresse').click();
  for (const b of [stylo('nom'), stylo('statut'), bouton(page, 'menu-fiche')]) await expect(b).toBeDisabled();
  await capturer(page, 'cl2b-ligne-en-saisie');
  await visible(page, '[data-action="annuler-fiche"]').click();
  for (const b of [stylo('nom'), stylo('statut'), bouton(page, 'menu-fiche'), stylo('adresse')]) await expect(b).toBeEnabled();
  await stylo('nom').click();
  for (const b of [stylo('adresse'), stylo('budget'), stylo('debut'), stylo('statut'), bouton(page, 'menu-fiche')]) await expect(b).toBeDisabled();
  await visible(page, '[data-action="annuler-fiche"]').click();
  for (const b of [stylo('adresse'), stylo('budget'), stylo('statut'), bouton(page, 'menu-fiche')]) await expect(b).toBeEnabled();
});

test('CL12 statut venu du logiciel : stylo grisé ; compte relié : les autres stylos restent', async ({ page }) => {
  await ouvrir(page, { statuts: [{ chantier_id: ID, statut: 'termine', statut_fr: 'Terminé', vient_de: 'logiciel', archive_la_bas: false }] });
  await ouvrirChantier(page);
  await expect(visible(page, '[data-role="crayon-grise"][data-champ="statut"]')).toHaveCount(1);
  await expect(styloNom(page)).toBeEnabled();
  await capturer(page, 'cl12-statut-logiciel');
});

test('MU14 « Compté » et « Achats » : le même montant', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  await expect(visible(page, '[data-chiffre="accepte"]').first()).toContainText('1 000,00 €');
  await volet(page, 'Rentabilité').click();
  await expect(visible(page, '[data-role="cartes"] [data-chiffre="achats"]')).toContainText('1 000,00 €');
});

test('MU2 la vue change : « Retour » revient, recherche et filtres repartent à zéro, le tri reste', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-vue="liste"]:visible').click();
  await visible(page, '[data-tri="nom"]').click();
  const sens = await visible(page, 'th[data-colonne="nom"]').getAttribute('aria-sort');
  const recherche = () => visible(page, 'input[aria-label="Rechercher un chantier"]').first();
  await recherche().fill('Chantier A');
  const changer = async (nom) => {
    await titreVue(page).locator('button').first().click();
    await page.getByRole('menuitem', { name: nom }).or(page.getByRole('menuitemradio', { name: nom })).click();
  };
  await changer(/Rentabilité des chantiers/);
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await changer(/Suivi des chantiers/);
  await expect(recherche()).toHaveValue('');
  await expect(visible(page, 'th[data-colonne="nom"]')).toHaveAttribute('aria-sort', sens);
  await page.goBack();
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await expect(titreVue(page)).toContainText('Rentabilité des chantiers');
});

test('MU7 MU13 les sept adresses tapées à la main, et le lien « factures sans chantier »', async ({ page }) => {
  await ouvrir(page, { route: `achatschantiers/liste/${ID}` });
  await expect(r(page, 'pastille-chantier-seul')).toContainText('Chantier A');
  await aller(page, 'achatschantiers/liste');
  await expect(titreVue(page)).toContainText('Suivi des chantiers');
  await aller(page, `achatschantiers/chantier/${ID}`);
  await expect(visible(page, '[data-role="factures-reliees"]')).toBeVisible();
  await aller(page, `achatsfactures/chantier/${ID}/${fid(1)}`);
  await expect(page.locator('[data-role="barre-sous-postes"] [role="tab"]:visible')).toHaveCount(3);
  await aller(page, `rentabilite/chantier/${ID}`);
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  await aller(page, 'rentabilite/liste');
  await expect(titreVue(page)).toContainText('Rentabilité des chantiers');
  await aller(page, 'rentabilite/heures');
  await expect(page).toHaveURL(/#\/rentabilite\/heures$/);
  await expect(visible(page, '[data-role="rentabilite-heures"]')).toBeVisible();
});

test('MU13 Chantiers seuls : « Voir les factures sans chantier » ouvre la liste filtrée', async ({ page }) => {
  await ouvrir(page, { modules: CHANTIERS_SEULS, parts: [] });
  await ouvrirChantier(page);
  await bouton(page, 'factures-sans-chantier').click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
});

test('MU1b les Réglages : mêmes sections, et les deux noms dans « Modules actifs »', async ({ page }) => {
  await ouvrir(page, { route: 'reglages/rentabilite' });
  for (const id of ['mode', 'taux', 'connexion', 'relier', 'historique']) await expect(page.locator(`#reglages-rentabilite-${id}`)).toHaveCount(1);
  await aller(page, 'reglages');
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-sauvegarde-achats')).toHaveCount(1);
  await page.locator('[data-role="sauvegardes-separees"]').click();
  await expect(page.locator('#reglages-export-achatschantiers')).toBeVisible();
  await expect(page.locator('#reglages-export-achatschantiers h2')).toHaveText('Sauvegarde des chantiers');
  await aller(page, 'reglages/modules');
  await expect(page.getByText('Chantier : rentabilité', { exact: false }).first()).toBeVisible();
  await capturer(page, 'mu1b-modules-actifs');
});

for (const [jeu, modules, route] of [['les deux', LES_DEUX, 'achatschantiers/liste'], ['Chantiers seuls', CHANTIERS_SEULS, 'achatschantiers/liste'], ['Rentabilité seule', RENTA_SEULE, 'rentabilite/liste']]) {
  test(`B-G1 ${jeu} : plus de bouton « + Chantier » ni « Exporter » en haut (« Suivi » et « Rentabilité » : les exports sont dans les Réglages)`, async ({ page }) => {
    await ouvrir(page, { modules, route });
    const verifier = async (liste) => {
      // L'écran est monté avant de constater une absence.
      if (liste.startsWith('rentabilite')) await expect(page.locator('[data-role="chantiers"]').first()).toBeVisible();
      else await expect(visible(page, `[data-chantier="${ID}"]`).first()).toBeVisible();
      await expect(visible(page, '.page-actions button').filter({ hasText: 'Exporter' })).toHaveCount(0);
      await expect(page.locator('[data-action="exporter-chantiers"]:visible')).toHaveCount(0);
      await expect(visible(page, '.page-actions [data-action="nouveau-chantier"]')).toHaveCount(0);
    };
    await verifier(route);
    if (jeu === 'les deux') { await aller(page, 'rentabilite/liste'); await expect(titreVue(page)).toContainText('Rentabilité'); await verifier('rentabilite/liste'); }
  });
}

test('B-G3 un ⓘ suit le bouton de vue, avec sa bulle, sur les deux vues', async ({ page }) => {
  await ouvrir(page);
  for (const [route, debut] of [['achatschantiers/liste', 'Suivi :'], ['rentabilite/liste', 'Rentabilité :']]) {
    await aller(page, route);
    const info = titreVue(page).locator('.bouton-info');
    await expect(info).toBeVisible();
    await info.hover();
    await expect(info.locator('.bulle-info')).toContainText(debut);
    await expect(info.locator('.bulle-info')).toBeVisible();
  }
});

test('B-G4 « + Chantier » : la même fenêtre depuis « Rentabilité », le refus y reste, puis le volet « Rentabilité » s’ouvre', async ({ page }) => {
  await ouvrir(page, { route: 'rentabilite/liste' });
  await page.evaluate(() => { window.__faux.refusCreation = { statut: 409, code: 'code_pris', message: 'Ce code est déjà pris.' }; });
  await creer(page, 'Chantier');
  await expect(r(page, 'formulaire-chantier')).toBeVisible();
  await expect(r(page, 'chantier-vendu')).toBeVisible();
  await page.locator('[data-champ="nom"]').fill('Chantier B');
  await page.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(r(page, 'chantier-erreur')).toHaveText('Ce code est déjà pris.');
  await page.evaluate(() => { window.__faux.refusCreation = null; });
  await page.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(page).toHaveURL(new RegExp(`#/rentabilite/chantier/${NOUVEAU}$`));
  await expect(volet(page, 'Rentabilité')).toHaveAttribute('aria-selected', 'true');
});

test('B-P3 « À valider » et « Comptée » sur les deux volets, l’explication dans le ⓘ', async ({ page }) => {
  await ouvrir(page);
  await ouvrirChantier(page);
  const verifier = async () => {
    await expect(lignes(page).filter({ hasText: 'F-1' })).toContainText('Comptée');
    await expect(lignes(page).filter({ hasText: 'F-2' })).toContainText('À valider');
  };
  await verifier();
  await expect(visible(page, '[data-role="bloc-factures-reliees"] .bouton-info').first()).toHaveAttribute('aria-label', /à valider/);
  await volet(page, 'Rentabilité').click();
  await expect(visible(page, '[data-role="factures"]')).toBeVisible();
  await verifier();
  await expect(lignes(page).filter({ hasText: 'F-2' }).locator('[data-role="remarque"] .bouton-info')).toHaveAttribute('aria-label', /ne compte pas/);
});

test('B-S2 « Archivé » là-bas : « Terminé » avec sa bulle, pas dans nos Archives', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', statuts: [{ chantier_id: ID, statut: 'termine', statut_fr: 'Terminé', vient_de: 'logiciel', archive_la_bas: true }] });
  const carte = page.locator(`[data-colonne="termine"] [data-chantier="${ID}"]`);
  await expect(carte.locator('.bouton-info[aria-label^="Explication : Statut"]')).toHaveAttribute('aria-label', /Archivé dans le logiciel de chantier : lu comme terminé\./);
  await page.locator('[data-vue="archives"]:visible').click();
  await expect(visible(page, `[data-chantier="${ID}"]`)).toHaveCount(0);
});

const TERMINE = [{ chantier_id: ID, statut: 'termine', statut_fr: 'Terminé', vient_de: 'logiciel', archive_la_bas: false }];
for (const [cas, options] of [
  ['base sans la vue (404)', { mode: 'relie', vueStatut: { statut: 404, code: 'relation_inconnue' } }],
  ['serveur qui ne l’ouvre pas (403)', { mode: 'relie', vueStatut: { statut: 403, code: 'lecture_refusee' } }],
  ['Rentabilité éteinte', { modules: CHANTIERS_SEULS, statuts: TERMINE }],
  ['mode autonome', {}],
]) {
  test(`B-S5 ${cas} : notre statut, case « Statut » active, aucun message`, async ({ page }) => {
    await ouvrir(page, options);
    await expect(page.locator(`[data-colonne="en_cours"] [data-chantier="${ID}"]`)).toBeVisible();
    await expect(visible(page, '[data-role="relecture-impossible"]')).toHaveCount(0);
    await expect(visible(page, '.erreur')).toHaveCount(0);
    await modifierDepuisLaListe(page);
    await expect(page.locator('[data-champ="statut"]')).toBeEnabled();
    await expect(r(page, 'aide-statut')).toHaveCount(0);
  });
}

test('B-D6 mode illisible : « Vendu HT » grisé avec sa raison, rien d’envoyé', async ({ page }) => {
  await ouvrir(page, { panne: ['mode'] });
  await modifierDepuisLaListe(page);
  await expect(page.locator('[data-champ="vendu_ht"]')).toBeDisabled();
  await expect(r(page, 'aide-vendu')).toHaveText('Le mode n’a pas pu être lu : réessaie dans un instant.');
  await page.locator('[data-champ="nom"]').fill('Chantier A bis');
  await enregistrer(page).click();
  await expect(dialogue(page)).toHaveCount(0);
  expect(await appels(page, '/action/changer_vendu_chantier')).toEqual([]);
});

test('B-H3 l’onglet « Heures de la semaine » de la vue « Rentabilité » mène au même écran', async ({ page }) => {
  await ouvrir(page, { route: 'rentabilite/liste' });
  await visible(page, '[data-onglet="heures"]').click();
  await expect(page).toHaveURL(/#\/rentabilite\/heures$/);
});

const ADRESSES = { suivi: 'achatschantiers/liste', rentabilite: 'rentabilite/liste', fiche: `achatschantiers/chantier/${ID}`, volet: `rentabilite/chantier/${ID}` };

test('MU15 chargement : les deux vues et les deux volets le disent', async ({ page }) => {
  await ouvrir(page);
  for (const adresse of Object.values(ADRESSES)) {
    await aller(page, 'reglages');
    await page.evaluate(() => { window.__attente = new Promise((fin) => { window.__finir = fin; }); });
    await aller(page, adresse);
    // La liste « Suivi » montre son dernier état pendant la relecture ; la vue « Rentabilité » et son volet ne passent pas par cette table pour leurs chiffres.
    if (adresse.startsWith('achatschantiers/chantier')) await expect(visible(page, '.page .rond-chargement, .page [data-etat="chargement"]').first()).toBeVisible();
    await page.evaluate(() => { window.__finir(); window.__attente = null; });
    await expect(visible(page, '[data-etat="chargement"]')).toHaveCount(0);
  }
});

test('MU15 cas vide et chantier introuvable', async ({ page }) => {
  await ouvrir(page, { chantiers: [], factures: [], route: ADRESSES.suivi });
  await expect(visible(page, '[data-etat="vide"]')).toBeVisible();
  await aller(page, ADRESSES.fiche.replace(ID, NOUVEAU));
  await expect(visible(page, '[data-role="chantier-introuvable"]')).toBeVisible();
  await aller(page, ADRESSES.volet.replace(ID, NOUVEAU));
  await expect(visible(page, '[data-etat="introuvable"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.chantiers = []; });
  await aller(page, ADRESSES.rentabilite);
  await expect(visible(page, '[data-etat="vide"]')).toContainText('Aucun chantier');
});

test('MU15 lecture impossible : « Réessayer » sur les deux vues et les deux volets', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
  await ouvrir(page, { route: ADRESSES.suivi });
  await expect(visible(page, `[data-chantier="${ID}"]`).first()).toBeVisible();
  for (const adresse of Object.values(ADRESSES)) {
    await aller(page, 'reglages');
    await page.evaluate(() => { window.__panneChantiers = true; window.__faux.panne = ['chiffres']; });
    await aller(page, adresse);
    const reessayer = visible(page, '.page button, [data-etat="erreur"] button').filter({ hasText: 'Réessayer' }).first();
    // La liste « Suivi » garde son dernier état quand une relecture de fond échoue : elle le dit au lieu de proposer « Réessayer ».
    await expect(reessayer.or(visible(page, '[data-role="relecture-impossible"]')).first()).toBeVisible();
    await page.evaluate(() => { window.__panneChantiers = false; window.__faux.panne = []; });
    if (await reessayer.isVisible()) await reessayer.click();
    await expect(visible(page, '[data-etat="erreur"]')).toHaveCount(0);
  }
});

for (const [adresse] of Object.entries(ADRESSES)) {
  test(`MU15 accès à renouveler : ${adresse}`, async ({ page }) => {
    await ouvrir(page, { route: ADRESSES[adresse], sansAcces: true });
    await expect(page.getByText('Reconnecte-toi', { exact: false }).locator('visible=true').first()).toBeVisible();
  });
}

test('MU15 rentabilité pas installée et mode illisible : chaque écran le dit ou reste comme avant', async ({ page }) => {
  await ouvrir(page, { route: ADRESSES.volet, sansMigration: true });
  await expect(visible(page, '[data-etat="pas-installe"]')).toBeVisible();
  await aller(page, ADRESSES.rentabilite);
  await expect(visible(page, '[data-etat="pas-installe"]')).toBeVisible();
  await aller(page, ADRESSES.suivi);
  await expect(visible(page, `[data-chantier="${ID}"]`).first()).toBeVisible();
  await aller(page, ADRESSES.fiche);
  await expect(visible(page, '[data-role="factures-reliees"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.sansMigration = false; window.__faux.panne = ['mode']; });
  await aller(page, ADRESSES.rentabilite);
  await expect(visible(page, `[data-chantier="${ID}"], [data-role="rentabilite-liste"]`).first()).toBeVisible();
  await expect(visible(page, '.erreur')).toHaveCount(0);
});
