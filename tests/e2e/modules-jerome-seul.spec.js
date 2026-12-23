// Modules réservés au titulaire, ÉCRAN (PR B, 16/12/2026) : champ facultatif `modules_jerome_seul` de reglages_maison/ecran (js/main.js, js/os/comptes-maison.js,
// js/os/comptes-maison.js ; logique pure : js/os/maison-modules.js, PR A). Un compte NON titulaire ne voit pas les modules réservés (menu, accueil, adresses, Réglages, recherche,
// village, compteurs, liens depuis la Trésorerie et le Courrier) ; le titulaire voit tout comme avant. Un test par critère du brief (le nom commence par son numéro).
// Comptes des parcours (outils.js) : JEROME est le titulaire (comptes_jerome_seul) ; CHARLES est un autre compte autorisé de la maison. Format ordinateur seulement.
// Faux réseau : tests/e2e/_courrier-faux.js et _tresorerie-faux.js (aucune vraie base). Captures dans tests/e2e/captures/modules-jerome-seul/ (jamais commitées). Données inventées.
// Logique sans navigateur : tests/modules-jerome-seul.test.js.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, attendreCalme, villageParDefaut, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier } from './_courrier-faux.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/modules-jerome-seul/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const MAISON = { modules: ['courrier', ...ACHATS], modules_jerome_seul: ACHATS };
const semer = (champs) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, ...champs } });

/** Capture de 900 px de large : `menu` = le menu à gauche compris ; sinon la barre latérale est rognée (le contenu seul). */
async function capturer(page, nom, { menu = false } = {}) {
  const v = page.viewportSize();
  const bord = menu ? 0 : Math.round(await page.locator('.menu').first().evaluate((el) => el.getBoundingClientRect().right).catch(() => 0));
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: bord, y: 0, width: Math.min(900, v.width - bord), height: v.height } });
}
const blocs = (page) => page.locator('.menu .menu-groupe').evaluateAll((els) => els.map((e) => e.dataset.bloc));
const entreesMenu = (page) => page.locator('.menu .menu-entree').allTextContents();
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);

/**
 * Espion : toutes les lectures et écritures vers la base de l'espace (le faux réseau `window.__accesBase`) et vers le réseau. Une requête « Achats » : une table ou une vue
 * de la base qui n'est pas celle du Courrier, ou un appel qui nomme une clé ou une action des Achats (fichiers de code et de style exclus : ce ne sont pas des données).
 */
async function espionner(page) {
  await page.addInitScript(() => {
    window.__requetes = [];
    const f = window.__accesBase?.fetchImpl;
    if (!f) return;
    window.__accesBase.fetchImpl = (url, init = {}) => { window.__requetes.push(`${new URL(url).pathname} ${init.body ?? ''}`); return f(url, init); };
  });
  const reseau = [];
  page.on('request', (r) => reseau.push(`${r.url()} ${r.postData() ?? ''}`));
  return async () => [...(await page.evaluate(() => window.__requetes ?? [])), ...reseau]
    .filter((x) => /\/rest\/v1\/(?!v_courrier)/.test(x) || /achats|achatsfactures|tableauachats|factures-a-examiner/.test(x.replace(/\/(js|css)\/[^ ]*/g, '')));
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1180, height: 800 }); });

test('MJ1 maison Achats + Courrier, Achats réservés, compte NON titulaire : aucun bloc ni entrée Achats, aucun « Factures en cours », accueil = Courrier', async ({ page }) => {
  await semer(MAISON);
  await poserFauxCourrier(page);
  const achats = await espionner(page);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page).toHaveURL(/#\/courrier\/liste$/);
  expect(await blocs(page)).not.toContain('achats');
  await expect(page.locator('.menu .menu-entree[data-chemin^="courrier"]')).toHaveCount(1);
  for (const prefixe of ACHATS) await expect(page.locator(`.menu .menu-entree[data-chemin^="${prefixe}"]`)).toHaveCount(0);
  await expect(page.locator('.menu .menu-entree[data-nom="Factures en cours"]')).toHaveCount(0);
  await attendreCalme(page);
  expect(await achats()).toEqual([]); // un module retiré n'est ni monté ni démarré : aucune lecture de ses tables, aucun compteur
  await capturer(page, 'MJ1-menu-non-titulaire', { menu: true });
});

test('MJ1 bis tous les modules de la maison réservés, compte non titulaire : arrivée sur « Réglages », jamais un écran blanc', async ({ page }) => {
  await semer({ modules: ACHATS, modules_jerome_seul: ACHATS });
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/reglages$/);
  await expect(page.getByRole('heading', { name: 'Réglages', level: 1 })).toBeVisible();
  expect(await blocs(page)).not.toContain('achats');
});

test('MJ2 même maison, compte TITULAIRE : menu et accueil identiques à une maison sans le champ', async ({ page }) => {
  await semer({ modules: MAISON.modules });
  await poserFauxCourrier(page);
  const achats = await espionner(page);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  expect((await achats()).length).toBeGreaterThan(0); // l'espion attrape bien une lecture des Achats (il ne reste pas muet dans MJ1, MJ3 et MJ4)
  const avant = { url: page.url(), blocs: await blocs(page), entrees: await entreesMenu(page) };
  expect(avant.blocs).toContain('achats');
  await semer(MAISON);
  await aller(page, '');
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  expect(page.url()).toBe(avant.url);
  expect(await blocs(page)).toEqual(avant.blocs);
  expect(await entreesMenu(page)).toEqual(avant.entrees);
  await expect(page.locator('.menu .menu-entree[data-nom="Factures en cours"]')).toHaveCount(1);
  await capturer(page, 'MJ2-menu-titulaire', { menu: true });
});

test('MJ3 compte non titulaire, adresse d’un module réservé tapée à la main : « Page introuvable » et « Retour à l’accueil », aucune requête Achats, aucune boucle', async ({ page }) => {
  await semer(MAISON);
  await poserFauxCourrier(page);
  const achats = await espionner(page);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/courrier\/liste$/);
  await page.goto(`${new URL(page.url()).pathname}${new URL(page.url()).search}#/achatsfactures/liste`);
  await expect(page.locator('[data-role="page-introuvable"] h1')).toHaveText('Page introuvable');
  await expect(page.locator('[data-role="page-introuvable"]')).toContainText("Cette page n'existe pas ou n'est pas disponible dans cet espace.");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/); // aucune redirection en boucle : l'adresse reste, le bloc s'affiche
  await capturer(page, 'MJ3-page-introuvable');
  for (const route of ['tableauachats/tableau', 'achatsarticles/liste', 'achatsfactures/examiner/f-rg']) {
    await aller(page, route);
    await expect(page.locator('[data-role="page-introuvable"]')).toBeVisible();
  }
  await page.locator('[data-role="page-introuvable"] a', { hasText: 'Retour à l' }).click();
  await expect(page).toHaveURL(/#\/courrier\/liste$/);
  await attendreCalme(page);
  expect(await achats()).toEqual([]);
});

test('MJ4 compte non titulaire : Réglages sans section ni ligne Achats, recherche sans résultat Achats, village sans besoin « Factures »', async ({ page }) => {
  await villageParDefaut(page);
  const FACTURES = { nom: 'Factures', phrase: 'Valider mes factures fournisseurs', batiment: 'banque', cible: '#/achatsfactures/liste' };
  const COURRIER = { nom: 'Courrier', phrase: 'Trier mon courrier', cible: '#/courrier/liste' };
  await semer({ ...MAISON, configuration_crm: 'neutre', besoins: [FACTURES, COURRIER] });
  await poserFauxCourrier(page);
  const achats = await espionner(page);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  // Village : la maison « Factures » n'existe pas (son module est retiré à ce compte) ; « Courrier » oui.
  await expect(page.locator('[data-role="village"]')).toBeVisible();
  const batiment = (nom) => page.locator(`[data-role="village"] [data-role="batiment"][aria-label^="${nom} :"], [data-role="village"] [data-role="batiment"][aria-label="${nom}"]`);
  await expect(batiment('Courrier')).toHaveCount(1);
  await expect(batiment('Factures')).toHaveCount(0);
  // Réglages : ni section Achats dans le menu des Réglages, ni ligne Achats dans « Modules actifs ».
  await aller(page, 'reglages/modules');
  await expect(page.locator('[data-reglages="espace:modules"]')).toBeVisible();
  await expect(page.locator('.reglages-menu-lien[data-reglage="achats"]')).toHaveCount(0);
  await expect(page.locator('.reglages-module-ligne[data-module="achats"]')).toHaveCount(0);
  await expect(page.locator('.reglages-module-ligne[data-module="courrier"]')).toHaveCount(1);
  await page.locator('#reglages-modules').scrollIntoViewIfNeeded();
  await capturer(page, 'MJ4-reglages-modules-actifs');
  // Recherche globale : aucun résultat ni aucune lecture des Achats.
  // Liste déroulante de la barre de recherche, puis la page « Résultats » (la même recherche dans tous les modules de la coque, ouverte par son adresse).
  const recherche = page.locator('input[data-role="recherche-globale"]');
  await recherche.fill('FA-2026');
  await attendreCalme(page);
  await expect(page.locator('a[href*="achats"]', { hasText: 'FA-2026' })).toHaveCount(0);
  await aller(page, 'recherche/resultats/FA-2026');
  await expect(page).toHaveURL(/#\/recherche\/resultats\/FA-2026$/);
  await expect(page.locator('[data-role="page-resultats"] [data-role="titre-resultats"]')).toContainText('FA-2026');
  await attendreCalme(page);
  await expect(page.locator('[data-role="resultat"][href*="achats"]')).toHaveCount(0);
  expect(await achats()).toEqual([]);
});

/** Trésorerie (modèle tests/e2e/tresorerie-fenetres.spec.js, T-PR4.36) : une ligne venue des Achats, fenêtre « Modifier », panneau « Corriger ». */
async function ouvrirCorrigerTresorerie(page, email) {
  await semer({ modules: ['tresorerie'], comptes_tresorerie: [CHARLES], modules_jerome_seul: ACHATS });
  const lignes = LIGNES();
  lignes[0].origine = 'achats';
  await poserFauxTresorerie(page, { lignes });
  await connecter(page, email, { route: 'tresorerie/tableau' });
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  await page.locator('tr[data-echeance]', { hasText: 'FA-101' }).first().click({ position: { x: 5, y: 5 } });
  await page.locator('.dialogue-tresorerie [data-action="corriger"]').click();
  await expect(page.locator('.dialogue-tresorerie [data-role="aide-achats"]')).toBeVisible();
}

test('MJ5 Trésorerie, compte non titulaire : l’aide « se corrigent là-bas » reste, sans lien vers les Achats', async ({ page }) => {
  await ouvrirCorrigerTresorerie(page, CHARLES);
  await expect(page.locator('.dialogue-tresorerie [data-role="aide-achats"]')).toContainText('Cette facture vient des Achats');
  await expect(page.locator('.dialogue-tresorerie [data-role="lien-achats"]')).toHaveCount(0);
  await expect(page.locator('.dialogue-tresorerie [data-role="aide-achats"] a')).toHaveCount(0);
  await expect(page.locator('.dialogue-tresorerie [data-role="saisie-montant"]')).toBeDisabled(); // cases grisées inchangées (question ouverte 9)
  await capturer(page, 'MJ5-tresorerie-non-titulaire');
});

test('MJ5 Trésorerie, compte titulaire : l’aide et le lien « Corriger dans les Achats », comme avant', async ({ page }) => {
  await ouvrirCorrigerTresorerie(page, JEROME);
  await expect(page.locator('.dialogue-tresorerie [data-role="lien-achats"]')).toHaveText('Corriger dans les Achats');
  await capturer(page, 'MJ5-tresorerie-titulaire');
});

const resultat = (page) => page.locator('[data-role="de-resultat"]');
const lienFacture = (page) => page.locator('[data-role="de-resultat-lien"]');
async function ouvrirTri(page, email, id) {
  await semer(MAISON);
  await poserFauxCourrier(page, { examinerAchats: true });
  await connecter(page, email, { attendreAccueil: false, route: `courrier/tri/${id}` });
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
}

test('MJ5 bis Courrier, pièce rangée dans les Achats, compte non titulaire : le texte de rangement reste, sans « Voir la facture → » (aussi juste après « Valider »)', async ({ page }) => {
  await ouvrirTri(page, CHARLES, 'p7');
  await expect(resultat(page)).toContainText('Rangé dans Factures');
  await expect(lienFacture(page)).toHaveCount(0);
  await expect(resultat(page).locator('a')).toHaveCount(0);
  expect((await resultat(page).innerText()).includes('→')).toBe(false);
  await capturer(page, 'MJ5bis-courrier-non-titulaire');
  await aller(page, 'courrier/tri/p1');
  await expect(page.locator('[data-action="valider"]')).toBeEnabled();
  await page.locator('[data-action="valider"]').click();
  await expect(resultat(page)).toContainText('Rangé dans Factures');
  await expect(lienFacture(page)).toHaveCount(0);
});

test('MJ5 bis Courrier, pièce rangée dans les Achats, compte titulaire : « Voir la facture → » comme avant', async ({ page }) => {
  await ouvrirTri(page, JEROME, 'p7');
  await expect(lienFacture(page)).toContainText('Voir la facture');
  await expect(lienFacture(page)).toHaveAttribute('href', /achatsfactures\/examiner\/f-rg$/);
  await capturer(page, 'MJ5bis-courrier-titulaire');
});

test('MJ5 ter Courrier, compte non titulaire : les étiquettes Facture et BL restent actives dans l’écran de tri (elles lisent le champ `modules`)', async ({ page }) => {
  await ouvrirTri(page, CHARLES, 'p1');
  await expect(page.locator('[data-role="de-etiquette"]')).toHaveText('Facture');
  await page.locator('[data-action="corriger"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Facture', 'BL', 'Sans suite']);
});

test('MJ15 champ `modules` absent + `modules_jerome_seul` présent : rien ne change à l’écran, avertissement dans la console', async ({ page }) => {
  const avertissements = [];
  page.on('console', (m) => { if (m.type() === 'warning') avertissements.push(m.text()); });
  await semer({ modules_jerome_seul: ['affaires'] });
  await connecter(page, CHARLES, { attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page).toHaveURL(/#\/crm\/accueil$/);
  expect(await blocs(page)).toContain('crm'); // Affaires n'est pas retiré : le réglage est ignoré sans `modules`
  await attendreCalme(page);
  expect(avertissements.some((t) => t.includes('« modules_jerome_seul » est ignoré'))).toBe(true);
});
