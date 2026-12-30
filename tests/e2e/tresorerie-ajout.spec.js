// Module Trésorerie, D2b (19/12/2026) : les fenêtres « Ajouter un décaissement » et « Ajouter un encaissement » (case Bénéficiaire / Payeur, « + Créer », échéance obligatoire, nom déjà pris) et
// « Modifier une facture » sur un mouvement saisi à la main. Un test par état dessiné (16 dessins validés par le fondateur le 19/12/2026) et une capture `d2b-<n>-<sujet>.png` par état.
// Aucun réseau réel : la Trésorerie et le répertoire sont des faux (tests/e2e/_tresorerie-faux.js). Données inventées. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, creer } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES, ligne, REPONSE_CHOIX, entreeHistorique, quandParis } from './_tresorerie-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/tresorerie-fenetres/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux répertoire répond une erreur 500' } };
const fenetre = (page) => page.locator('.dialogue-tresorerie');
const FICHE_EXISTANTE = '00000000-0000-4000-8000-000000000001';

async function ouvrir(page, options = {}, { sombre = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
}
const ecritures = (page) => page.evaluate(() => window.__ecritures ?? []);
const mouvements = async (page) => (await ecritures(page)).filter((x) => x.nom === 'tresorerie_ajouter_mouvement');
async function ouvrirAjouter(page, sens = 'décaissement') {
  await creer(page, sens === 'décaissement' ? 'Décaissement' : 'Encaissement');
  await expect(fenetre(page)).toBeVisible();
}
const caseQui = (page) => fenetre(page).locator('[data-role="saisie-avec-qui"]');
const option = (page, texte) => fenetre(page).locator('[data-role="option-avec-qui"]', { hasText: texte });
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer' });
async function remplir(page, { montant = '1 234,56', echeance = '2026-12-31' } = {}) {
  await fenetre(page).locator('[data-role="saisie-montant"]').fill(montant);
  await fenetre(page).locator('[data-role="saisie-echeance"]').fill(echeance);
}
const choisirType = (page, nom) => fenetre(page).locator('[data-role="creation-type"] label', { hasText: nom }).click();
const filtre = (page, nom) => fenetre(page).locator('[data-role="filtre-type"]', { hasText: nom });
async function creerNom(page, nom) {
  await caseQui(page).fill(nom);
  await fenetre(page).locator('[data-role="creer"]').click();
  await expect(fenetre(page).locator('[data-role="creation"]')).toBeVisible();
}

test('D2b.1 ouverture (dessins 1 et 2) : Bénéficiaire *, Montant *, Échéance * ; rien d\'autre ; « Enregistrer » éteint', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  const f = fenetre(page);
  await expect(f.getByRole('heading', { name: 'Ajouter un décaissement' })).toBeVisible();
  await expect(f.getByRole('heading', { name: /Bénéficiaire/ })).toBeVisible();
  await expect(caseQui(page)).toHaveAttribute('aria-label', 'Bénéficiaire'); // pilotabilité : la case a un nom
  await expect(f.getByText('Montant', { exact: false }).first()).toBeVisible();
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'Échéance' })).toContainText('*');
  await expect(f.locator('[data-role="obligatoire"]')).toHaveText('* obligatoire');
  // (spec 2, 30/12/2026) N° et date de facture : là, facultatifs (sans étoile).
  for (const role of ['saisie-numero', 'saisie-date-piece']) await expect(f.locator(`[data-role="${role}"]`)).toHaveValue('');
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: /N° de facture|Date de la facture/ }).locator('[data-role="etoile"]')).toHaveCount(0);
  for (const role of ['choix-societe', 'phrase-sens', 'saisie-avoir', 'revient', 'zone-revient', 'saisie-delegation', 'saisie-moyen', 'zone-delegation']) await expect(f.locator(`[data-role="${role}"]`)).toHaveCount(0);
  await expect(f.getByText(/revient \?/)).toHaveCount(0);
  await expect(f.getByText(/délégation/i)).toHaveCount(0);
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, 'd2b-1-ouverture-decaissement');
});

test('D2c.1 la liste : UNE seule liste (fournisseurs des Achats et fiches mêlés), une pastille de type par ligne, « – ⓘ » sans type, rangée « Je cherche un : » ; le texte filtre', async ({ page }) => {
  const choix = REPONSE_CHOIX();
  choix.personnes.push({ id: 'p3', nom: 'Personne Essai C', organisation: null, etiquettes: [], type: null });
  await ouvrir(page, { crmsql: { choix } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  const f = fenetre(page);
  await expect(f.locator('.suggestion-groupe')).toHaveCount(0);   // plus de groupes « Fournisseurs » / « Fiches » : une seule liste
  await expect(f.locator('[data-role="filtre-type"]')).toHaveText(['✓ Tous', 'Fournisseur', 'Organisme', 'Client particulier', 'Client entreprise', 'Salarié']);
  await expect(f.locator('[data-role="filtre-types"]')).toHaveAttribute('role', 'radiogroup');
  await expect(option(page, 'Fournisseur Essai A').locator('[data-role="pastille"]')).toHaveText('Fournisseur');
  await expect(option(page, 'Organisation Essai B').locator('[data-role="pastille"]')).toHaveText('Client entreprise');
  await expect(option(page, 'Organisation Essai B').locator('[data-role="pastille"]')).toHaveCount(1);   // UN seul type par fiche
  await expect(option(page, 'Personne Essai C').locator('[data-role="donnee-manquante"]')).toBeVisible();   // sans type : « – ⓘ », la ligne reste
  await expect(option(page, 'Personne Essai A')).toHaveAttribute('title', 'Rattachée à Organisation Essai A');
  await expect(f.getByText(/Personne de|Organisation$/)).toHaveCount(0);   // le genre n'apparaît nulle part
  const noms = await f.locator('[data-role="option-avec-qui"] .case-fiche-nom').allTextContents();
  expect(noms).toEqual([...noms].sort((a, b) => a.localeCompare(b, 'fr')));   // un seul classement alphabétique
  await caseQui(page).fill('Essai');
  const creer = f.locator('[data-role="creer"]');
  await expect(creer).toContainText('Essai');
  expect(await f.locator('[data-role="liste-avec-qui"] > li').last().getAttribute('data-role')).toBe('creer');
  await capturer(page, 'd2c-1-liste');
  await caseQui(page).fill('Personne');
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(3);
  await expect(f.locator('[data-role="creer"]')).toContainText('+ Créer « Personne »');
});

test('D2c.2 le filtre par type : un clic relit la liste avec le type (le texte tapé est gardé), « Tous » remet tout, flèches au clavier, phrase sous la liste', async ({ page }) => {
  const faux = {};
  await ouvrir(page, { crmsql: faux });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  const f = fenetre(page);
  await filtre(page, 'Organisme').click();
  await expect(filtre(page, 'Organisme')).toHaveAttribute('aria-checked', 'true');
  await expect(filtre(page, 'Organisme')).toContainText('✓');
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(1);
  await expect(option(page, 'Organisation Essai A')).toBeVisible();
  await expect(f.locator('[data-role="phrase-filtre"]')).toHaveText('1 organisme. Taper un nom affine ensuite dans cette liste. Un clic sur « Tous » remet tout.');
  await capturer(page, 'd2c-2-filtre-organisme');
  await filtre(page, 'Organisme').focus();
  await page.keyboard.press('ArrowLeft');   // flèches : le choix voisin DU CHOIX ACTIF dans le groupe (ordre : Tous, Fournisseur, Organisme…)
  await expect(filtre(page, 'Fournisseur')).toHaveAttribute('aria-checked', 'true');
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(2);
  await filtre(page, 'Tous').click();
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(6);
  await caseQui(page).fill('Personne');
  await filtre(page, 'Salarié').click();
  await expect(caseQui(page)).toHaveValue('Personne');   // le texte est gardé
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(1);
});

test('D2c.3 un filtre sans résultat le dit, et « + Créer » préchoisit le type du filtre', async ({ page }) => {
  await ouvrir(page, { crmsql: { vide: true } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  const f = fenetre(page);
  await filtre(page, 'Salarié').click();
  await expect(f.locator('[data-role="phrase-filtre"]')).toHaveText('Aucun résultat pour « Salarié ». Tape un nom pour créer une fiche de ce type.');
  await caseQui(page).fill('Fiche Neuve');
  await f.locator('[data-role="creer"]').click();
  await expect(f.locator('[data-role="creation-type"] input[value="salarie"]')).toBeChecked();
  await capturer(page, 'd2c-3-creer-type-du-filtre');
});

test('D2b.3 fiche choisie (dessin 5) : le nom et sa pastille ; UN appel avec la fiche, des centimes entiers et l\'échéance ; rien de l\'ancienne fenêtre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await expect(caseQui(page)).toHaveValue('Organisation Essai A');
  await expect(fenetre(page).locator('[data-role="choisi"] [data-role="pastille"]')).toHaveText('Organisme');
  await expect(enregistrer(page)).toBeDisabled();
  await remplir(page);
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, 'd2b-5-fiche-choisie');
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const m = await mouvements(page);
  expect(m).toHaveLength(1);
  expect(m[0].corps).toEqual({ sens: 'sortie', avec_qui: { genre: 'organisation', id: 'o1' }, montant: 123456, echeance: '2026-12-31' });
});

test('D2b.4 un fournisseur des Achats se choisit comme une fiche (genre « fournisseur »)', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Fournisseur Essai B').click();
  await expect(fenetre(page).locator('[data-role="choisi"] [data-role="pastille"]')).toHaveText('Fournisseur');   // le mot dit d'où vient la fiche (dessin 5)
  await remplir(page, { montant: '50' });
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page))[0].corps).toMatchObject({ avec_qui: { genre: 'fournisseur', id: 'f2' }, montant: 5000 });
});

test('D2c.4 « + Créer » : Nom et Type seulement ; aucun type préchoisi sans filtre ; « Enregistrer » éteint tant qu\'aucun type n\'est choisi ; « Annuler » ne crée rien ; l\'envoi porte le type, jamais le genre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await creerNom(page, 'Fiche Neuve');
  const f = fenetre(page);
  await expect(f.locator('[data-role="creation-nom"]')).toHaveValue('Fiche Neuve');
  await expect(f.locator('[data-role="creation-type"] label')).toHaveText(['Client particulier', 'Client entreprise', 'Fournisseur', 'Salarié', 'Organisme']);
  await expect(f.locator('[data-role="creation-type"] input:checked')).toHaveCount(0);   // aucun type préchoisi
  await expect(f.getByText(/Étiquette|Personne|Organisation\b/)).toHaveCount(0);   // ni étiquette ni genre dans le bloc
  await expect(f.getByText('Le type range la fiche : il sert à filtrer la liste.')).toBeVisible();
  await remplir(page);
  await expect(enregistrer(page)).toBeDisabled();   // sans type
  await capturer(page, 'd2c-4-creer-bloc');
  await choisirType(page, 'Salarié');
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, 'd2c-5-creer-type-choisi');
  await f.locator('[data-role="creation-annuler"]').click();
  await expect(f.locator('[data-role="creation"]')).toHaveCount(0);
  await expect(caseQui(page)).toHaveValue('Fiche Neuve');
  expect(await ecritures(page)).toEqual([]);   // « Annuler » ne crée rien
  await caseQui(page).click();
  await f.locator('[data-role="creer"]').click();
  await choisirType(page, 'Client particulier');
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page))[0].corps).toEqual({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche Neuve', etiquette_id: 'et-client_particulier' }, montant: 123456, echeance: '2026-12-31' });
});

test('D2b.6 un nom déjà pris (dessin 8) : « Une fiche porte déjà ce nom. » ; « Utiliser celle-ci » choisit la fiche existante, rien n\'est créé', async ({ page }) => {
  await ouvrir(page, { crmsql: {}, refusEcriture: { unefois: true, statut: 409, code: 'doublon_nom', message: 'Une fiche porte déjà ce nom.', details: { fiche_existante: { genre: 'organisation', id: FICHE_EXISTANTE } } } });
  await ouvrirAjouter(page);
  await creerNom(page, 'Nom Pris');
  await choisirType(page, 'Organisme');
  await remplir(page);
  await enregistrer(page).click();
  const f = fenetre(page);
  await expect(f.locator('[data-role="doublon"]')).toContainText('Une fiche porte déjà ce nom.');
  await expect(f.locator('[data-role="doublon"]').getByRole('button')).toHaveText(['Utiliser celle-ci', 'Créer quand même']);
  await expect(f.getByText('Rien n’a été enregistré')).toHaveCount(0);
  await capturer(page, 'd2b-8-nom-deja-pris');
  await f.locator('[data-role="utiliser-celle-ci"]').click();
  await expect(f.locator('[data-role="creation"]')).toHaveCount(0);
  await expect(caseQui(page)).toHaveValue('Organisation Essai A');
  await expect(enregistrer(page)).toBeEnabled();
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page)).at(-1).corps).toMatchObject({ avec_qui: { genre: 'organisation', id: FICHE_EXISTANTE } });
});

test('D2b.7 « Créer quand même » renvoie la demande avec la confirmation (et le type, jamais le genre)', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { unefois: true, statut: 409, code: 'doublon_nom', message: 'Une fiche porte déjà ce nom.', details: { fiche_existante: { genre: 'organisation', id: FICHE_EXISTANTE } } } });
  await ouvrirAjouter(page);
  await creerNom(page, 'Nom Pris');
  await choisirType(page, 'Organisme');
  await remplir(page);
  await enregistrer(page).click();
  await fenetre(page).locator('[data-role="creer-quand-meme"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const m = await mouvements(page);
  expect(m.at(-1).corps.nouvelle_fiche).toEqual({ nom: 'Nom Pris', etiquette_id: 'et-organisme', confirmer_doublon: true });
});

test('D2b.7b la confirmation de « Créer quand même » ne vaut que pour le nom refusé : un autre nom part sans elle', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { unefois: true, statut: 409, code: 'doublon_nom', message: 'Une fiche porte déjà ce nom.', details: { fiche_existante: { genre: 'organisation', id: FICHE_EXISTANTE } } } });
  await ouvrirAjouter(page);
  await creerNom(page, 'Nom Pris');
  await choisirType(page, 'Organisme');
  await remplir(page);
  await enregistrer(page).click();
  const f = fenetre(page);
  await expect(f.locator('[data-role="doublon"]')).toBeVisible();
  await f.locator('[data-role="saisie-montant"]').fill('');   // « Enregistrer » est éteint : « Créer quand même » ne peut rien envoyer
  await f.locator('[data-role="creer-quand-meme"]').click();
  await creerNom(page, 'Autre Nom');
  await choisirType(page, 'Organisme');
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page)).at(-1).corps.nouvelle_fiche).toEqual({ nom: 'Autre Nom', etiquette_id: 'et-organisme' });
});

test('D2b.8 encaissement (dessins 9 et 10) : « Payeur », « Ajouter un encaissement », aucun type préchoisi, sens « entree »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page, 'encaissement');
  const f = fenetre(page);
  await expect(f.getByRole('heading', { name: 'Ajouter un encaissement' })).toBeVisible();
  await expect(f.getByRole('heading', { name: /Payeur/ })).toBeVisible();
  await expect(f.getByRole('heading', { name: /Bénéficiaire/ })).toHaveCount(0);
  await capturer(page, 'd2b-9-encaissement');
  await creerNom(page, 'Payeur Neuf');
  await expect(f.locator('[data-role="creation-type"] input:checked')).toHaveCount(0);   // la même liste de types qu'au décaissement, aucun préchoisi
  await choisirType(page, 'Client entreprise');
  await capturer(page, 'd2b-10-encaissement-creer');
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page))[0].corps).toMatchObject({ sens: 'entree', nouvelle_fiche: { nom: 'Payeur Neuf', etiquette_id: 'et-client_entreprise' } });
});

test('D2b.9 l\'échéance est obligatoire (décision 64) ; une date impossible ne passe pas ; montant nul refusé', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('100');
  await expect(enregistrer(page)).toBeDisabled();   // sans échéance
  await fenetre(page).locator('[data-role="saisie-echeance"]').fill('2026-12-31');
  await expect(enregistrer(page)).toBeEnabled();
  await fenetre(page).locator('[data-role="saisie-montant"]').fill('0');
  await expect(enregistrer(page)).toBeDisabled();
});

test('D2b.10 retaper oublie la fiche choisie ; on peut choisir au clavier (flèches, Entrée) ; Échap ferme la liste sans fermer la fenêtre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await expect(option(page, 'Fournisseur Essai A')).toBeVisible();
  await caseQui(page).press('ArrowDown');
  await caseQui(page).press('Enter');
  await expect(caseQui(page)).toHaveValue('Fournisseur Essai A');
  await caseQui(page).fill('Fournisseur Essai A2');
  await expect(fenetre(page).locator('[data-role="choisi"]')).toBeHidden();
  await remplir(page);
  await expect(enregistrer(page)).toBeDisabled();   // la fiche est oubliée : plus personne en face
  await caseQui(page).click();
  await expect(fenetre(page).locator('[data-role="liste-avec-qui"]')).toBeVisible();
  await caseQui(page).press('Escape');
  await expect(fenetre(page).locator('[data-role="liste-avec-qui"]')).toBeHidden();
  await expect(fenetre(page)).toBeVisible();
});

test('D2b.11 états de la liste (dessin 11) : vide, chargement, erreur, « tape pour affiner »', async ({ page }) => {
  await ouvrir(page, { crmsql: { vide: true } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await expect(fenetre(page).locator('[data-role="liste-vide"]')).toHaveText('Aucun fournisseur ni fiche pour l’instant : tape un nom pour en créer une.');
  await capturer(page, 'd2b-11-liste-vide');
  await caseQui(page).fill('Nom');
  await expect(fenetre(page).locator('[data-role="creer"]')).toBeVisible();
});
test('D2b.11b la liste charge (dessin 11)', async ({ page }) => {
  await ouvrir(page, { crmsql: { retardChoix: () => 2500 } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await expect(fenetre(page).locator('[data-role="chargement"]')).toHaveText('Chargement…');
  await capturer(page, 'd2b-11-liste-chargement');
});
test('D2b.11c la liste ne se lit pas (dessin 11) : le message le dit, on peut réessayer', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { crmsql: { erreur: true } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await expect(fenetre(page).locator('[data-role="erreur-liste"]')).toHaveText('Impossible de lire la liste. Réessaie dans un instant.');
  await capturer(page, 'd2b-11-liste-erreur');
});
test('D2b.11d la liste coupée dit « Tape pour affiner »', async ({ page }) => {
  const choix = { ...REPONSE_CHOIX(), plus: { fournisseurs: false, organisations: true, personnes: false } };
  await ouvrir(page, { crmsql: { choix } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await expect(fenetre(page).locator('[data-role="affiner"]')).toHaveText('Tape pour affiner : d’autres fiches correspondent');
});
test('D2b.11e une réponse plus ancienne ne remplace jamais la plus récente', async ({ page }) => {
  await ouvrir(page, { crmsql: { retardChoix: (t) => (t === 'Pers' ? 1500 : 0) } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await caseQui(page).fill('Pers');
  await page.waitForTimeout(350);   // la demande « Pers » part (lente)
  await caseQui(page).fill('Organisation');
  await expect(option(page, 'Organisation Essai A')).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(option(page, 'Organisation Essai A')).toBeVisible();   // « Pers » est arrivée après, sans rien écraser
  await expect(option(page, 'Personne Essai A')).toHaveCount(0);
});

test('D2b.12 refus du serveur (dessin 12) : la fenêtre reste ouverte, la saisie est gardée, le message du serveur est dit ; réponse perdue : « on ne sait pas si c\'est enregistré »', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { statut: 409, code: 'fiche_archivee', message: 'Cette fiche est archivée.' } });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toContainText('Rien n’a été enregistré. Cette fiche est archivée.');
  await expect(fenetre(page).locator('[data-role="saisie-montant"]')).toHaveValue('1 234,56');
  await expect(caseQui(page)).toHaveValue('Organisation Essai A');
  await capturer(page, 'd2b-12-refus');
});
test('D2b.12b une réponse perdue (réseau) : message « On ne sait pas si c\'est enregistré », fenêtre ouverte, tableau relu', async ({ page }) => {
  await ouvrir(page, { reseauEcriture: true });
  const lectures = () => page.evaluate(() => (window.__appels ?? []).length);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toContainText('On ne sait pas si c’est enregistré : regarde le tableau avant de recommencer.');
  await expect(fenetre(page)).toBeVisible();
  await capturer(page, 'd2b-12-reponse-perdue');
  expect(await lectures()).toBeGreaterThan(0);
});
test('D2b.12c un double clic n\'envoie qu\'UNE demande (« Enregistrer » éteint pendant l\'envoi)', async ({ page }) => {
  await ouvrir(page, { delaiEcriture: 700 });
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await remplir(page);
  await enregistrer(page).dblclick();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await mouvements(page)).toHaveLength(1);
});

for (const [theme, n] of [['sombre', 13]]) {
  test(`D2b.13 thème sombre (dessins 13 et 14) : la liste et le bloc « + Créer » se lisent`, async ({ page }) => {
    await ouvrir(page, {}, { sombre: true });
    await ouvrirAjouter(page);
    await caseQui(page).click();
    await expect(option(page, 'Organisation Essai B')).toBeVisible();
    await capturer(page, `d2b-${n}-${theme}-liste`);
    await caseQui(page).fill('Fiche Sombre');
    await fenetre(page).locator('[data-role="creer"]').click();
    await expect(fenetre(page).locator('[data-role="creation"]')).toBeVisible();
    await capturer(page, `d2b-${n + 1}-${theme}-creer`);
  });
}

test('D2b.14 « Modifier une facture » sur un mouvement saisi à la main (dessin 15) : bénéficiaire verrouillé, N° et date en « – ⓘ », quatre gestes barrés, correction du montant seulement', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: null, date_piece: null, montant_signe: -25000, type: { code: 'fournisseur', nom: 'Fournisseur', couleur: '#fd6455' } })] });
  await page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' }).locator('td[data-role="montant"]').click();
  const f = fenetre(page);
  await expect(f.getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
  await expect(f.locator('[data-role="en-face-verrouille"]')).toContainText('Fiche Saisie');
  await expect(f.getByRole('heading', { name: 'Bénéficiaire' })).toBeVisible();
  await expect(f.getByText('Pour changer la personne : retire ce mouvement, puis crée-en un autre.')).toBeVisible();
  await expect(f.locator('[data-role="type-fiche"]')).toHaveAttribute('title', 'Type de la fiche');
  await expect(f.locator('[data-role="type-fiche"] [data-role="pastille"]')).toHaveText('Fournisseur');   // le type, en lecture seule (il se change dans la fiche)
  await expect(f.locator('[data-role="numero-verrouille"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(f.locator('[data-role="date-verrouillee"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(f.locator('[data-role="choix-societe"]')).toHaveCount(0);
  await expect(f.locator('[data-role="gestes-barres"] li')).toHaveText(['Changer de bénéficiaire', 'Avoir', 'Dépense récurrente', 'Relier']);
  await expect(f.locator('[data-role="actions"]')).toContainText('Corriger une erreur');
  await capturer(page, 'd2b-15-modifier-mouvement');
  await f.locator('[data-role="actions"] [data-action="corriger"]').click();
  await expect(f.locator('[data-role="saisie-numero"]')).toHaveValue('');
  await expect(f.locator('[data-role="saisie-date-piece"]')).toHaveValue('');
  await expect(f.locator('[data-role="saisie-avoir"]')).toHaveCount(0);
  await f.locator('[data-role="saisie-montant"]').fill('300');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const w = (await ecritures(page)).find((x) => x.nom === 'tresorerie_corriger_ligne');
  expect(Object.keys(w.corps)).not.toContain('numero');
  expect(JSON.stringify(w.corps)).not.toMatch(/numero|date_piece|avoir/);
});

test('D2c.5 « Modifier une facture » : une fiche sans type montre « – ⓘ » avec sa raison ; le type ne se change pas ici', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ligne({ nom: 'Fiche Sans Type', societe_id: null, origine: 'saisie', numero: null, date_piece: null, montant_signe: -25000 })] });
  await page.locator('tr[data-echeance]', { hasText: 'Fiche Sans Type' }).locator('td[data-role="montant"]').click();
  const t = fenetre(page).locator('[data-role="type-fiche"]');
  await expect(t.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await t.locator('.bouton-info').click();
  await expect(t.locator('.bulle-info')).toContainText('Type à choisir : cette fiche n’a pas encore de type.');
  await expect(fenetre(page).locator('[data-role="type-fiche"] input, [data-role="type-fiche"] select, [data-role="type-fiche"] button:not(.bouton-info)')).toHaveCount(0);
  await capturer(page, 'd2c-6-modifier-sans-type');
});

test('(spec 2) « + Nouveau » : N° et date de facture facultatifs, envoyés avec la demande', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await creerNom(page, 'Fiche Neuve');
  await choisirType(page, 'Organisme');
  await remplir(page);
  await fenetre(page).locator('[data-role="saisie-numero"]').fill('F-900');
  await fenetre(page).locator('[data-role="saisie-date-piece"]').fill('2026-12-01');
  await capturer(page, 'numero-date-1-nouveau');
  await enregistrer(page).click();
  await expect.poll(async () => (await mouvements(page)).map((x) => [x.corps.numero, x.corps.date_piece])).toEqual([['F-900', '2026-12-01']]);
});

test('(spec 1, 3, 5) une ligne saisie : la fenêtre montre N° et date ; « Corriger une erreur » les change et les vide', async ({ page }) => {
  const saisie = () => ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: 'F-900', date_piece: '2026-12-01', montant_signe: -25000 });
  await ouvrir(page, { lignes: [saisie(), ...LIGNES()] });
  const rangee = page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' });
  await expect(rangee.locator('td[data-role="numero"]')).toContainText('F-900');
  await rangee.locator('td[data-role="montant"]').click();
  const f = fenetre(page);
  await expect(f.locator('[data-role="numero-verrouille"]')).toHaveText('F-900');
  await expect(f.locator('[data-role="date-verrouillee"]')).toHaveText('01/12/26');
  await f.locator('[data-role="actions"] [data-action="corriger"]').click();
  await f.locator('[data-role="saisie-numero"]').fill('F-901');
  await f.locator('[data-role="saisie-date-piece"]').fill('');
  await expect(f.locator('[data-role="phrase"]')).toContainText('facture F-900');
  await expect(f.locator('[data-role="phrase"]')).toContainText('numéro F-901 ; date de la facture effacée');
  await f.locator('[data-role="phrase"]').scrollIntoViewIfNeeded();
  await capturer(page, 'numero-date-2-corriger');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await ecritures(page)).find((x) => x.nom === 'tresorerie_corriger_ligne')?.corps.champs).toEqual({ numero: 'F-901', date_piece: null });
});

test('(spec 1) la fenêtre d\'une ligne saisie avec N° et date, avant tout geste', async ({ page }) => {
  await ouvrir(page, { lignes: [ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: 'F-900', date_piece: '2026-12-01', montant_signe: -25000 }), ...LIGNES()] });
  await capturer(page, 'numero-date-3-tableau');
  await page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' }).locator('td[data-role="montant"]').click();
  await expect(fenetre(page).locator('[data-role="numero-verrouille"]')).toHaveText('F-900');
  await capturer(page, 'numero-date-4-fenetre');
});

test('D2b.15 une ligne de l\'ancienne fenêtre (société) garde son « Modifier une facture » d\'avant', async ({ page }) => {
  await ouvrir(page);
  await page.locator('tr[data-echeance]', { hasText: 'FA-202' }).locator('td[data-role="montant"]').click();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="gestes-barres"]')).toHaveCount(0);
});

test('D2b.16 le tableau (dessin 16) : sur une ligne saisie à la main, N° et date de facture vides montrent « – ⓘ » avec la bulle ordinaire', async ({ page }) => {
  await ouvrir(page, { lignes: [ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: null, date_piece: null, montant_signe: -25000 }), ...LIGNES()] });
  const l = page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' });
  const cellule = l.locator('td[data-role="numero"] [data-role="donnee-manquante"]');
  await expect(cellule).toBeVisible();
  await cellule.locator('.bouton-info').click();
  await expect(cellule.locator('.bulle-info')).toContainText('Numéro de facture non renseigné.');
  await expect(l.locator('td[data-role="date"] .bulle-info')).toContainText('Date de la facture non renseignée.');
  await capturer(page, 'd2b-16-tableau-ligne-main');
});

test('D2b.17 (mineur M5 de la relecture de D2a) l\'écran « Historique » ne montre AUCUN identifiant brut pour un mouvement créé avec le nouveau modèle', async ({ page }) => {
  // Ce que la base journalise pour un mouvement du nouveau modèle : l'action « creer_ligne » et, dans `apres`, le sens et les identifiants des fiches (jamais faits pour être lus).
  const creee = entreeHistorique({ societe: null, numero: null, montant: '250.00', ligne_id: 'L9', quand: quandParis(0, '16:05'),
    apres: { sens: 'sortie', fournisseur_id: null, personne_id: '11111111-1111-4111-8111-111111111111', organisation_id: null, montant_ttc: '250.00', date_echeance: '2026-12-31' } });
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { historiqueGlobal: [creee] });
  await connecter(page, JEROME, { route: 'tresorerie/historique' });
  const ecran = page.locator('[data-module="tresorerie"][data-ecran="historique"]');
  await expect(ecran.locator('tr.historique-ligne').first()).toBeVisible();
  await expect(ecran.locator('tr.historique-ligne').first().locator('[data-role="phrase"]')).toHaveText('Ligne créée');
  const texte = (await ecran.innerText()) + (await ecran.evaluate((el) => el.innerHTML.replace(/<[^>]*>/g, ' ')));
  for (const brut of ['fournisseur_id', 'personne_id', 'organisation_id', 'montant_ttc', '11111111-1111-4111-8111-111111111111', /\bsens\b/, /\b(sortie|entree)\b/]) {
    if (brut instanceof RegExp) expect(texte).not.toMatch(brut); else expect(texte).not.toContain(brut);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'd2b-17-historique-creation');
});
