// Module Trésorerie, PR 5 : l'écran « Sociétés » et l'écran « Dépenses qui reviennent ». Un test par critère du brief (T-PR5.<n>) et une capture par critère visible. Ordinateur seulement.
// Aucun réseau réel : la porte est un faux réseau (tests/e2e/_tresorerie-faux.js) qui NOTE chaque écriture dans window.__ecritures. Captures dans tests/e2e/captures/tresorerie-societes/ (jamais commitées).
// Données inventées (« Société A », 100 / 1 000 €).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-societes/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const fenetre = (page) => page.locator('.dialogue-tresorerie');

const SOCIETES = () => [
  { id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: 'f1', fournisseur_nom: 'Fournisseur A', nb_lignes: 3, nb_repetitions: 1, derniere_activite: '2026-12-02' },
  { id: 's2', nom: 'Société B', sens: 'client', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0, derniere_activite: '2026-11-20' },
  { id: 's3', nom: 'Société C', sens: 'fournisseur', famille: 'cotisations', salaires: true, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 0, nb_repetitions: 0, derniere_activite: null },
  { id: 's4', nom: 'Société A bis', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 2, nb_repetitions: 1, derniere_activite: '2026-12-05' },
];
const FOURNISSEURS = () => [{ id: 'f2', nom: 'Fournisseur B' }];
const REPETITIONS = () => [
  { id: 'r1', societe_id: 's1', societe_nom: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: 10000, moyen: 'prelevement', avoir: false, prochaine_le: '2027-03-15', arretee: false, montant_prochain: null, nb_lignes: 3, prochaine_ligne: '2026-12-15' },
  { id: 'r2', societe_id: 's4', societe_nom: 'Société A bis', sens: 'fournisseur', periodicite: 'trimestre', jour: 31, montant: 100000, moyen: null, avoir: false, prochaine_le: '2027-03-31', arretee: false, montant_prochain: null, nb_lignes: 1, prochaine_ligne: null },
  { id: 'r3', societe_id: 's2', societe_nom: 'Société B', sens: 'client', periodicite: 'annee', jour: 1, montant: 50000, moyen: 'virement', avoir: false, prochaine_le: null, arretee: true, montant_prochain: null, nb_lignes: 2, prochaine_ligne: null },
];

async function ouvrir(page, route, options = {}, { sombre = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  if (sombre) await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { societes: SOCIETES(), fournisseursLibres: FOURNISSEURS(), repetitions: REPETITIONS(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
}
const poserTheme = (page, theme) => page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
const ecritures = (page) => page.evaluate(() => window.__ecritures ?? []);
const ligneS = (page, nom) => page.locator('tr[data-societe]', { hasText: nom });

test('T-PR5.11 la liste des sociétés : colonnes, marque Salaires, « – ⓘ » pour un lien fournisseur absent, compteur', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await expect(page.locator('[data-ecran="societes"] h1')).toHaveText('Sociétés');
  await expect(page.locator('tr[data-societe]')).toHaveCount(4);
  await expect(page.locator('[data-role="compteur"]')).toHaveText('4');
  await expect(ligneS(page, 'Société A').first().locator('[data-role="fournisseur"]')).toHaveText('Fournisseur A');
  await expect(ligneS(page, 'Société B').locator('[data-role="fournisseur"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(ligneS(page, 'Société C').locator('[data-role="marque-salaires"]')).toHaveText('Salaires');
  await expect(ligneS(page, 'Société C').locator('[data-role="activite"] [data-role="donnee-manquante"]')).toBeVisible();
  const sortie = await page.evaluate(() => { const t = document.querySelector('.tableau-tresorerie').getBoundingClientRect(); return [...document.querySelectorAll('[data-role="reunir"]')].every((b) => b.getBoundingClientRect().right <= t.right + 1); });
  expect(sortie, 'les boutons « Réunir… » restent dans le cadre du tableau').toBe(true);
  await expect(page.locator('th', { hasText: 'FOURNISSEUR' })).toHaveText(/^FOURNISSEUR$/i);
  await capturer(page, 'S1-liste-societes-ordinateur');
});

test('T-PR5.11 (sombre) la liste lisible aussi en thème sombre', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes', {}, { sombre: true });
  await expect(page.locator('tr[data-societe]')).toHaveCount(4);
  await capturer(page, 'S1-liste-societes-sombre');
});

for (const sombre of [false, true]) {
  const theme = sombre ? 'sombre' : 'clair';
  test(`SF-1 (${theme}) la fiche, nouvelle ou existante, n’a plus le bloc « Famille » ; enregistrer n’envoie pas la famille`, async ({ page }) => {
    await ouvrir(page, 'tresorerie/societes', {}, { sombre });
    await poserTheme(page, theme);
    await page.locator('[data-role="ajouter-societe"]').click();
    await expect(fenetre(page).locator('[data-role="saisie-salaires"]')).toBeVisible();
    await expect(fenetre(page)).not.toContainText(/famille|cotisations/i);
    await capturer(page, `SF1-nouvelle-societe-${theme}`);
    await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
    await ligneS(page, 'Société C').locator('[data-role="nom"] button').click();   // en base : famille « cotisations »
    await expect(fenetre(page)).not.toContainText(/famille|cotisations/i);
    await expect(fenetre(page).locator('[data-role="famille"]')).toHaveCount(0);
    await capturer(page, `SF1-fiche-societe-${theme}`);
    await fenetre(page).locator('[data-role="saisie-salaires"]').uncheck();
    await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fenetre(page)).toBeHidden();
    expect((await ecritures(page)).at(-1).corps).toEqual({ societe_id: 's3', champs: { salaires: false } });
  });
  test(`SF-2 (${theme}) la liste n’a plus la colonne FAMILLE`, async ({ page }) => {
    await ouvrir(page, 'tresorerie/societes', {}, { sombre });
    await poserTheme(page, theme);
    await expect(page.locator('tr[data-societe]')).toHaveCount(4);
    await expect(page.locator('.tableau-tresorerie th', { hasText: /famille/i })).toHaveCount(0);
    await expect(page.locator('[data-role="famille"]')).toHaveCount(0);
    await expect(page.locator('tr[data-societe]').first().locator('td')).toHaveCount(7);
    await capturer(page, `SF2-liste-${theme}`);
  });
}

test('T-PR5.12 filtres et recherche ; cas vide ; aucune société ne correspond', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await page.locator('[data-role="filtres-sens"] [data-sens="client"]').click();
  await expect(page.locator('tr[data-societe]')).toHaveCount(1);
  await page.locator('[data-role="filtres-sens"] [data-sens="tous"]').click();
  await page.getByRole('searchbox').fill('societe a bis');
  await expect(page.locator('tr[data-societe]')).toHaveCount(1);
  await page.getByRole('searchbox').fill('zzz');
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune société ne correspond');
});

test('T-PR5.12 cas vide : aucune société du tout', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes', { societes: [], fournisseursLibres: [] });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune société pour l’instant');
  await capturer(page, 'S2-aucune-societe-ordinateur');
});

test('T-PR5.13 fiche : renommer prévient d’un nom proche sans bloquer, puis écrit les seuls champs changés', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await ligneS(page, 'Société C').locator('[data-role="nom"] button').click();
  await expect(fenetre(page)).toBeVisible();
  const nom = fenetre(page).locator('[data-role="saisie-nom"]');
  await nom.fill('Societe  a');
  await expect(fenetre(page).locator('[data-role="nom-proche"]')).toBeVisible();
  await capturer(page, 'S3-fiche-nom-proche-ordinateur');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toBeHidden();
  const e = await ecritures(page);
  expect(e.at(-1).nom).toBe('tresorerie_modifier_societe');
  expect(e.at(-1).corps).toEqual({ societe_id: 's3', champs: { nom: 'Societe  a' } });
});

test('T-PR5.13 fiche : le lien fournisseur se pose et se retire', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await ligneS(page, 'Société B').locator('[data-role="nom"] button').click();
  await fenetre(page).locator('[data-role="saisie-fournisseur"]').selectOption('f2');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toBeHidden();
  expect((await ecritures(page)).at(-1).corps).toEqual({ societe_id: 's2', champs: { fournisseur_id: 'f2' } });
  await ligneS(page, 'Société A').first().locator('[data-role="nom"] button').click();
  await fenetre(page).locator('[data-role="saisie-fournisseur"]').selectOption('');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toBeHidden();
  expect((await ecritures(page)).at(-1).corps).toEqual({ societe_id: 's1', champs: { fournisseur_id: null } });
});

test('T-PR5.14 nouvelle société : le bouton reste grisé sans nom, puis écrit la société', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await page.locator('[data-role="ajouter-societe"]').click();
  const creer = fenetre(page).getByRole('button', { name: 'Créer la société' });
  await expect(creer).toBeDisabled();
  await fenetre(page).locator('[data-role="saisie-nom"]').fill('Société D');
  await fenetre(page).locator('[data-role="saisie-salaires"]').check();
  await capturer(page, 'S4-nouvelle-societe-ordinateur');
  await creer.click();
  await expect(fenetre(page)).toBeHidden();
  expect((await ecritures(page)).at(-1)).toEqual({ nom: 'tresorerie_creer_societe', corps: { nom: 'Société D', sens: 'fournisseur', salaires: true, fournisseur_id: null } });
});

test('T-PR5.15 réunir deux sociétés : phrases (déplacé, archivé, sens différent), nom gardé au choix, puis écrit', async ({ page }) => {
  await ouvrir(page, 'tresorerie/societes');
  await expect(ligneS(page, 'Société B').locator('[data-role="reunir"]')).toHaveAttribute('aria-label', 'Réunir… : Société B'); // pilotabilité : un nom par ligne
  await ligneS(page, 'Société B').locator('[data-role="reunir"]').click();
  const fen = fenetre(page);
  const reunir = fen.getByRole('button', { name: 'Réunir les deux' });
  await expect(reunir).toBeDisabled();
  await fen.locator('[data-role="choix-autre-societe"]').selectOption('s1');
  await expect(fen.locator('[data-role="phrases-fusion"]')).toContainText('passent à « Société B »');
  await expect(fen.locator('[data-role="phrases-fusion"]')).toContainText('l’une est un client et l’autre un fournisseur');
  await expect(fen.locator('[data-role="phrases-fusion"]')).not.toContainText(/famille/i);
  await capturer(page, 'S5-reunir-ordinateur');
  await fen.locator('[data-role="garde"] label', { hasText: 'Société A' }).click();
  await expect(fen.locator('[data-role="phrases-fusion"]')).toContainText('passent à « Société A »');
  await reunir.click();
  await expect(fen).toBeHidden();
  expect((await ecritures(page)).at(-1)).toEqual({ nom: 'tresorerie_fusionner_societes', corps: { garder_id: 's1', absorber_id: 's2' } });
});

test('T-PR5.16 un refus du serveur : la fenêtre reste ouverte avec la raison, la saisie est gardée', async ({ page }) => {
  test.info().annotations.push(ATTENDUES.annotation);
  await ouvrir(page, 'tresorerie/societes', { refusEcriture: { statut: 409, code: 'societe_existe', message: 'Cette société existe déjà.' } });
  await page.locator('[data-role="ajouter-societe"]').click();
  await fenetre(page).locator('[data-role="saisie-nom"]').fill('Société A');
  await fenetre(page).getByRole('button', { name: 'Créer la société' }).click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toContainText('Cette société existe déjà');
  await expect(fenetre(page).locator('[data-role="saisie-nom"]')).toHaveValue('Société A');
  await capturer(page, 'S6-refus-serveur-ordinateur');
});

test('T-PR5.17 erreur de lecture : le message et « Réessayer », jamais un écran vide', async ({ page }) => {
  test.info().annotations.push(ATTENDUES.annotation);
  await ouvrir(page, 'tresorerie/societes', { refusLecture: { statut: 503, code: 'base_injoignable', message: 'La base a un souci.' } });
  await expect(page.locator('[data-etat="erreur"]')).toBeVisible();
  await expect(page.locator('[data-etat="erreur"] [data-action="reessayer"]')).toBeVisible();
  await capturer(page, 'S7-erreur-lecture-ordinateur');
});

test('T-PR5.18 les dépenses qui reviennent : liste, rythme, « – ⓘ » sans prochaine ligne ou sans moyen, arrêtée grisée', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions');
  await expect(page.locator('[data-ecran="repetitions"] h1')).toHaveText('Dépenses qui reviennent');
  await expect(page.locator('tr[data-repetition]')).toHaveCount(2);   // « En cours » par défaut
  const r1 = page.locator('tr[data-repetition="r1"]');
  await expect(r1.locator('[data-role="rythme"]')).toHaveText('le 15 de chaque mois');
  await expect(r1.locator('[data-role="montant"]')).toHaveText('-100,00');
  await expect(r1.locator('[data-role="prochaine"]')).toHaveText('15/12/26');
  const r2 = page.locator('tr[data-repetition="r2"]');
  await expect(r2.locator('[data-role="rythme"]')).toHaveText('le 31 (ou le dernier jour du mois) de chaque trimestre');
  await expect(r2.locator('[data-role="moyen"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(r2.locator('[data-role="prochaine"] [data-role="donnee-manquante"]')).toBeVisible();
  await capturer(page, 'R1-liste-repetitions-ordinateur');
  await page.locator('[data-role="filtres-etat"] [data-etat="arretees"]').click();
  await expect(page.locator('tr[data-repetition]')).toHaveCount(1);
  await expect(page.locator('tr[data-repetition="r3"] [data-role="etat"]')).toHaveText('arrêtée');
  await expect(page.locator('tr[data-repetition="r3"] [data-role="prochaine"] [data-role="donnee-manquante"]')).toBeVisible();   // « – ⓘ » : cette dépense ne revient plus
  await page.locator('[data-role="filtres-etat"] [data-etat="toutes"]').click();
  await expect(page.locator('tr[data-repetition]')).toHaveCount(3);
});

test('T-PR5.18 (sombre) la liste lisible aussi en thème sombre', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions', {}, { sombre: true });
  await expect(page.locator('tr[data-repetition]')).toHaveCount(2);
  await capturer(page, 'R1-liste-repetitions-sombre');
});

test('T-PR5.19 cas vide : aucune dépense qui revient', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions', { repetitions: [] });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune dépense qui revient pour l’instant');
  await capturer(page, 'R2-aucune-depense-ordinateur');
});

test('T-PR5.20 créer une dépense qui revient : le bouton attend la société, le jour et le montant ; les lignes sont dites', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions', { creees: 3 });
  await page.locator('[data-role="ajouter-repetition"]').click();
  const creer = fenetre(page).getByRole('button', { name: 'Créer' });
  await expect(creer).toBeDisabled();
  await fenetre(page).locator('[data-role="choix-societe"]').selectOption('s1');
  await fenetre(page).locator('[data-role="saisie-jour"]').fill('5');
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('1 000');
  await fenetre(page).locator('[data-role="saisie-moyen"]').selectOption('virement');
  await capturer(page, 'R3-nouvelle-depense-ordinateur');
  await creer.click();
  await expect(fenetre(page)).toBeHidden();
  expect((await ecritures(page)).at(-1)).toEqual({ nom: 'tresorerie_creer_repetition', corps: { societe_id: 's1', periodicite: 'mois', jour: 5, montant: 100000, moyen: 'virement', avoir: false } });
  await expect(page.locator('.toast, [data-role="toast"]').filter({ hasText: '3 lignes créées' })).toBeVisible();
});

test('T-PR5.21 modifier une dépense qui revient : seuls les champs changés partent ; « Elle ne revient plus » l’arrête', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions');
  await page.locator('tr[data-repetition="r1"] [data-role="nom"] button').click();
  const fen = fenetre(page);
  await expect(fen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await fen.locator('[data-role="saisie-montant"]').fill('120,50');
  await expect(fen.locator('[data-role="avant-arret"]')).toContainText('restent dans le tableau et dans le solde à venir');
  await capturer(page, 'R4-fiche-depense-ordinateur');
  await fen.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fen).toBeHidden();
  expect((await ecritures(page)).at(-1)).toEqual({ nom: 'tresorerie_modifier_repetition', corps: { repetition_id: 'r1', champs: { montant: 12050 } } });
  await page.locator('tr[data-repetition="r1"] [data-role="nom"] button').click();
  await fenetre(page).getByRole('button', { name: 'Elle ne revient plus' }).click();
  await expect(fenetre(page)).toBeHidden();
  expect((await ecritures(page)).at(-1)).toEqual({ nom: 'tresorerie_arreter_repetition', corps: { repetition_id: 'r1' } });
});

test('T-PR5.22 une dépense arrêtée se lit seulement ; le menu et le tableau mènent aux deux écrans', async ({ page }) => {
  await ouvrir(page, 'tresorerie/repetitions');
  await page.locator('[data-role="filtres-etat"] [data-etat="arretees"]').click();
  await page.locator('tr[data-repetition="r3"] [data-role="nom"] button').click();
  await expect(fenetre(page)).toContainText('Cette dépense ne revient plus');
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);
  await fenetre(page).getByRole('button', { name: 'Fermer' }).first().click();
  await page.locator('[data-role="retour"]').click();
  // PR C : le retour mène au tableau ; les liens « Sociétés » et « Répétitions » du titre sont retirés (ils sont dans le menu de gauche, PR A) : on passe par l'adresse.
  await expect(page.locator('.page-tresorerie [data-action="ouvrir-vues"]')).toBeVisible();
  await expect(page.locator('[data-role="lien-societes"], [data-role="lien-repetitions"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/tresorerie/societes'; });
  await expect(page.locator('[data-ecran="societes"]')).toBeVisible();
});
