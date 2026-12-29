// Module témoin (module d'exemple, drapeau `gabarit`) : ses écrans sur le faux réseau des actions `temoin_*`. Un test nommé par le numéro du critère (C2.2 écrans, C2.3 verrou).
// Ne prouve que l'écran et la coque : le serveur et la base du témoin ne sont pas dans cette PR. Données inventées.
// Captures dans CAPTURES_TEMOIN, sinon tests/e2e/captures/temoin/ (jamais commitées).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTemoin, appels, uid, fiche } from './_faux-temoin.js';

const DOSSIER = process.env.CAPTURES_TEMOIN || fileURLToPath(new URL('./captures/temoin/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; }); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const SMOKE = { tag: '@smoke' };
test.use({ viewport: { width: 1280, height: 800 } });

/** `sansEssai` : ferme le mode d'essai pour ce test (le crochet ne sait que le FERMER ; les parcours tournent toujours sur les émulateurs, où il est ouvert). */
async function ouvrir(page, { route = 'temoin/liste', modules = ['temoin'], sansEssai = false, ...faux } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxTemoin(page, faux);
  if (sansEssai) {
    // L'ordre des scripts de départ n'est pas garanti : le crochet est posé que `window.__emulateurs` existe déjà ou qu'il arrive après.
    await page.addInitScript(() => {
      if (window.__emulateurs) { window.__emulateurs.sansEssaiGabarit = true; return; }
      let valeur;
      Object.defineProperty(window, '__emulateurs', { configurable: true, get: () => valeur, set: (v) => { valeur = { ...v, sansEssaiGabarit: true }; } });
    });
  }
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
}
const lignes = (page) => page.locator('.tableau-temoin tbody tr');
const noms = (page) => page.locator('.tableau-temoin tbody td[data-colonne="nom"]').allTextContents();
const fenetre = (page) => page.getByRole('dialog').last();
const entrees = (page) => page.locator('.menu .menu-entree[data-chemin^="temoin"]');
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true });
/** « + Nouveau » : le témoin n'a qu'une chose à créer, le bouton ouvre donc sa fenêtre tout de suite (règle de la coque), sans petit menu. */
async function ouvrirAjout(page) {
  await expect(page.locator('[data-role="ligne-plus"]')).toHaveText('Fiche témoin');
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await expect(fenetre(page)).toContainText('Ajouter une fiche témoin');
}

test('C2.2 liste : les fiches, leurs quatre colonnes, la date la plus récente en premier, aucun bouton de création en haut', SMOKE, async ({ page }) => {
  await ouvrir(page);
  await expect(entrees(page)).toHaveCount(1);
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('[data-role="nombre-fiches"]')).toHaveText('4 fiches');
  expect(await noms(page)).toEqual(['Bureau X.Y.Z. Négoce', 'Dépôt nord', 'Atelier du bois', 'Chantier de la gare']);
  const premiere = lignes(page).first();
  await expect(premiere.locator('td[data-colonne="jour"]')).toHaveText('20/12/2026');
  await expect(premiere.locator('td[data-colonne="montant"]')).toHaveText(/480,00\s€/);
  await expect(premiere.locator('[data-role="etat"]')).toHaveText('Fait');
  await expect(lignes(page).nth(2).locator('[data-role="etat"]')).toHaveText('À faire');
  await expect(page.locator('[data-role="pied-liste"]')).toHaveText('1 à 4 sur 4 éléments');
  // « + Nouveau » est la seule porte pour créer : aucun bouton d'action dans la page elle-même.
  await expect(page.locator('.page-temoin .bouton-principal')).toHaveCount(0);
  await capturer(page, 'C2.2-liste');
});

test('C2.2 tri : un clic sur « Nom » trie de A à Z, un second de Z à A ; l’adresse le retient après un rechargement', SMOKE, async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-tri="nom"]').click();
  expect(await noms(page)).toEqual(['Atelier du bois', 'Bureau X.Y.Z. Négoce', 'Chantier de la gare', 'Dépôt nord']);
  await expect(page.locator('th[data-colonne="nom"]')).toHaveAttribute('aria-sort', 'ascending');
  await page.locator('button[data-tri="nom"]').click();
  expect(await noms(page)).toEqual(['Dépôt nord', 'Chantier de la gare', 'Bureau X.Y.Z. Négoce', 'Atelier du bois']);
  await page.locator('button[data-tri="montant"]').click();
  expect(await noms(page)).toEqual(['Chantier de la gare', 'Bureau X.Y.Z. Négoce', 'Atelier du bois', 'Dépôt nord']);
  await expect(page).toHaveURL(/tri=montant/);
  await page.reload();
  await expect(lignes(page)).toHaveCount(4);
  expect(await noms(page)).toEqual(['Chantier de la gare', 'Bureau X.Y.Z. Négoce', 'Atelier du bois', 'Dépôt nord']);
});

test('C2.2 filtre : la fenêtre « Filtres » (état, dates), la recherche par sigle, « Tout effacer »', SMOKE, async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: /Filtres/ }).first().click();
  await fenetre(page).getByRole('radio', { name: 'Fait', exact: true }).check();
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  expect(await noms(page)).toEqual(['Bureau X.Y.Z. Négoce', 'Dépôt nord']);
  await expect(page.locator('[data-role="nombre-fiches"]')).toHaveText('2 fiches');
  await expect(page).toHaveURL(/etat=fait/);
  // La recherche compare comme partout dans l'appli : « xyz » trouve « X.Y.Z. ».
  await page.locator('.page-temoin input[type="search"]').fill('xyz');
  expect(await (async () => { await expect(lignes(page)).toHaveCount(1); return noms(page); })()).toEqual(['Bureau X.Y.Z. Négoce']);
  await page.locator('.page-temoin input[type="search"]').fill('introuvable');
  await expect(page.locator('.page-temoin .etat-vide')).toContainText('Aucune fiche ne correspond à ta recherche.');
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(4);
  // Filtre de dates : du 01/12/2026 au 15/12/2026.
  await page.locator('th[data-colonne="jour"] .entonnoir-colonne').first().click();
  const champs = fenetre(page).locator('[data-groupe="jour"] input');
  await champs.nth(0).fill('01/12/2026');
  await champs.nth(1).fill('15/12/2026');
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2);
  expect(await noms(page)).toEqual(['Dépôt nord', 'Atelier du bois']);
});

test('C2.2 fiche : un clic sur une ligne ouvre la fiche (nom, date, montant, état) ; « Retirer » la sort de la liste, après confirmation', SMOKE, async ({ page }) => {
  await ouvrir(page);
  await lignes(page).filter({ hasText: 'Atelier du bois' }).locator('td[data-colonne="jour"]').click();
  await expect(page).toHaveURL(new RegExp(`temoin/fiche/${uid(1)}`));
  const page_ = page.locator('.page-fiche-temoin');
  await expect(page_.locator('[data-role="fiche-titre"]')).toHaveText('Atelier du bois');
  await expect(page_).toContainText('03/12/2026');
  await expect(page_).toContainText(/1\s250,50\s€/);
  await expect(page_.locator('[data-role="etat"]')).toHaveText('À faire');
  await capturer(page, 'C2.2-fiche');
  await page_.locator('[data-action="retirer"]').click();
  await expect(fenetre(page)).toContainText('rien n’est supprimé');
  await fenetre(page).getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(lignes(page)).toHaveCount(3);
  expect(await noms(page)).not.toContain('Atelier du bois');
  expect(await appels(page, 'retirer')).toEqual([{ fiche_id: uid(1), confirme: true }]);
});

test('C2.2 fiche : une adresse de fiche inconnue dit « n’existe pas », sans bouton « Réessayer »', { ...SMOKE, ...ATTENDUES }, async ({ page }) => {
  await ouvrir(page, { route: `temoin/fiche/${uid(77)}` });
  await expect(page.locator('.page-fiche-temoin')).toContainText('Cette fiche témoin n’existe pas.');
  await expect(page.locator('.page-fiche-temoin').getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
});

test('C2.2 fenêtre : « + Nouveau › Fiche témoin » ; une saisie refusée garde la fenêtre ouverte et dit pourquoi ; une fiche enregistrée arrive dans la liste', { ...SMOKE, ...ATTENDUES }, async ({ page }) => {
  await ouvrir(page, { refus: { ajouter: { statut: 409, code: 'nom_deja_pris', message: 'Une fiche témoin porte déjà ce nom.' } } });
  await ouvrirAjout(page);
  await expect(enregistrer(page)).toBeDisabled();
  await fenetre(page).locator('input[data-cle="nom"]').fill('Essai de fenêtre');
  await fenetre(page).locator('input[data-cle="montant"]').fill('150,50');
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, 'C2.2-fenetre');
  // 1. une date qui n'existe pas : refusée par l'écran, rien n'est envoyé.
  await fenetre(page).locator('input[data-cle="jour"]').fill('31/02/2026');
  await enregistrer(page).click();
  await expect(fenetre(page)).toContainText('Cette date n’est pas valide');
  expect(await appels(page, 'ajouter')).toEqual([]);
  // 2. un refus du serveur : SA phrase, la fenêtre reste ouverte, la saisie est gardée.
  await fenetre(page).locator('input[data-cle="jour"]').fill('27/12/2026');
  await enregistrer(page).click();
  await expect(fenetre(page)).toContainText('Une fiche témoin porte déjà ce nom.');
  await expect(fenetre(page).locator('input[data-cle="nom"]')).toHaveValue('Essai de fenêtre');
  // 3. le serveur accepte : la fenêtre se ferme, la liste est relue.
  await page.evaluate(() => { window.__faux.refus = {}; });
  await enregistrer(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(lignes(page)).toHaveCount(5);
  const neuve = lignes(page).first();
  await expect(neuve.locator('td[data-colonne="nom"]')).toHaveText('Essai de fenêtre');
  await expect(neuve.locator('td[data-colonne="montant"]')).toHaveText(/150,50\s€/);
  expect((await appels(page, 'ajouter')).at(-1)).toEqual({ nom: 'Essai de fenêtre', jour: '2026-12-27', montant: 150.5, confirme: true });
});

test('C2.2 export : Réglages › Fiches témoin › « Exporter » télécharge toutes les fiches, sans celles qui ont été retirées', SMOKE, async ({ page }) => {
  await ouvrir(page, { route: 'reglages/temoin', fiches: [fiche(1, { nom: 'Atelier du bois', montant: 1250.5 }), fiche(2, { nom: 'Retirée', retiree: true })] });
  const bouton = page.locator('[data-action="exporter-temoin"]');
  await expect(bouton).toBeVisible();
  const [telechargement] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(telechargement.suggestedFilename()).toBe('fiches-temoin.json');
  const contenu = JSON.parse(await readFile(await telechargement.path(), 'utf8'));
  expect(contenu.fiches).toEqual([{ id: uid(1), nom: 'Atelier du bois', jour: '2026-12-01', montant: 1250.5, etat: 'a_faire' }]);
  expect(contenu.exporte_le).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

test('C2.2 cas vide : aucune fiche, une phrase qui dit par où commencer, aucun tableau', SMOKE, async ({ page }) => {
  await ouvrir(page, { fiches: [] });
  await expect(page.locator('.page-temoin .etat-vide')).toContainText('Aucune fiche témoin pour l’instant. Crée la première avec « + Nouveau ».');
  await expect(page.locator('.tableau-temoin')).toHaveCount(0);
  await expect(page.locator('[data-role="nombre-fiches"]')).toHaveText('0 fiche');
  await capturer(page, 'C2.2-cas-vide');
});

test('C2.2 cas d’erreur : la lecture échoue, une phrase en rouge et « Réessayer », qui relit la liste', { ...SMOKE, ...ATTENDUES }, async ({ page }) => {
  await ouvrir(page, { panne: ['lire_liste'] });
  const carte = page.locator('.page-temoin [data-etat="erreur"]');
  await expect(carte).toContainText('Les fiches témoin n’ont pas pu être lues.');
  await expect(page.locator('.tableau-temoin')).toHaveCount(0);
  await expect(page.locator('.page-temoin')).not.toContainText(/\b500\b|Panne\./); // ni code ni message technique à l'écran
  await capturer(page, 'C2.2-cas-erreur');
  await page.evaluate(() => { window.__faux.panne = []; });
  await carte.getByRole('button', { name: 'Réessayer' }).click();
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('.page-temoin [data-etat="erreur"]')).toHaveCount(0);
});

// gabarit:verrou-debut
test('C2.3 sans le mode d’essai : un réglage d’espace qui nomme « temoin » n’allume rien (ni menu, ni route, ni réglages, aucun appel)', SMOKE, async ({ page }) => {
  await ouvrir(page, { sansEssai: true, modules: ['temoin', 'echeances'] });
  await expect(page.locator('.menu .menu-entree[data-chemin^="echeances"]').first()).toBeVisible(); // l'autre module du réglage est bien là
  await expect(entrees(page)).toHaveCount(0);
  await expect(page.locator('.page-temoin')).toHaveCount(0);
  await expect(page.locator('.coquille')).toContainText('Page introuvable');
  for (const route of [`temoin/fiche/${uid(1)}`, 'reglages/temoin']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await attendreCalme(page);
    await expect(page.locator('.page-temoin, .page-fiche-temoin, [data-action="exporter-temoin"]')).toHaveCount(0);
  }
  await expect(page.locator('[data-role="ligne-plus"]')).not.toContainText('témoin'); // « + Nouveau » ne propose aucune fiche témoin
  expect(await appels(page)).toEqual([]);
});
// gabarit:verrou-fin
