// Module Trésorerie, D2b (19/12/2026) : les fenêtres « Ajouter un décaissement » et « Ajouter un encaissement » (case Bénéficiaire / Payeur, « + Créer », échéance obligatoire, nom déjà pris) et
// « Modifier une facture » sur un mouvement saisi à la main. Un test par état dessiné (16 dessins validés par le fondateur le 19/12/2026) et une capture `d2b-<n>-<sujet>.png` par état.
// Aucun réseau réel : la Trésorerie et le répertoire sont des faux (tests/e2e/_tresorerie-faux.js). Données inventées. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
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
  await page.locator('[data-role="ajouter"]').click();
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: sens }).click();
  await expect(fenetre(page)).toBeVisible();
}
const caseQui = (page) => fenetre(page).locator('[data-role="saisie-avec-qui"]');
const option = (page, texte) => fenetre(page).locator('[data-role="option-avec-qui"]', { hasText: texte });
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer' });
async function remplir(page, { montant = '1 234,56', echeance = '2026-12-31' } = {}) {
  await fenetre(page).locator('[data-role="saisie-montant"]').fill(montant);
  await fenetre(page).locator('[data-role="saisie-echeance"]').fill(echeance);
}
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
  await expect(f.getByText('Montant', { exact: false }).first()).toBeVisible();
  await expect(f.locator('.tresorerie-champ-libelle', { hasText: 'Échéance' })).toContainText('*');
  await expect(f.locator('[data-role="obligatoire"]')).toHaveText('* obligatoire');
  for (const role of ['choix-societe', 'phrase-sens', 'saisie-avoir', 'saisie-numero', 'saisie-date-piece', 'revient', 'zone-revient', 'saisie-delegation', 'saisie-moyen', 'zone-delegation']) await expect(f.locator(`[data-role="${role}"]`)).toHaveCount(0);
  await expect(f.getByText(/revient \?/)).toHaveCount(0);
  await expect(f.getByText(/délégation/i)).toHaveCount(0);
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, 'd2b-1-ouverture-decaissement');
});

test('D2b.2 la liste (dessin 4) : fournisseurs puis fiches, pastilles (deux au plus puis « +N »), « – ⓘ » sans étiquette, « Fournisseur » ; le texte filtre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  const f = fenetre(page);
  await expect(f.locator('.suggestion-groupe')).toHaveText(['Fournisseurs', 'Fiches']);
  await expect(option(page, 'Fournisseur Essai A').locator('[data-role="pastille"]')).toHaveCount(0);   // dans la liste, le groupe « Fournisseurs » le dit déjà
  const org = option(page, 'Organisation Essai B');
  await expect(org.locator('[data-role="pastille"]')).toHaveCount(2);
  await expect(org.locator('[data-role="pastille-plus"]')).toHaveText('+1');
  await expect(option(page, 'Personne Essai B').locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(option(page, 'Personne Essai A')).toHaveAttribute('title', 'Personne de Organisation Essai A');
  const noms = await f.locator('[data-role="option-avec-qui"] .tresorerie-avec-qui-nom').allTextContents();
  expect(noms.slice(2)).toEqual([...noms.slice(2)].sort((a, b) => a.localeCompare(b, 'fr')));   // les fiches, personnes et organisations mêlées, par ordre alphabétique
  // Dessin 4 : avec un texte tapé, « + Créer « … » » est la DERNIÈRE ligne, et le survol dit « Personne de … ».
  await caseQui(page).fill('Essai');
  const creer = f.locator('[data-role="creer"]');
  await expect(creer).toBeVisible();
  await expect(creer).toContainText('Essai');
  expect(await f.locator('[data-role="liste-avec-qui"] > li').last().getAttribute('data-role')).toBe('creer');
  await option(page, 'Personne Essai A').hover();
  await capturer(page, 'd2b-4-liste');
  await caseQui(page).fill('Personne');
  await expect(f.locator('[data-role="option-avec-qui"]')).toHaveCount(2);
  await expect(f.locator('[data-role="creer"]')).toContainText('+ Créer « Personne »');
});

test('D2b.3 fiche choisie (dessin 5) : le nom et sa pastille ; UN appel avec la fiche, des centimes entiers et l\'échéance ; rien de l\'ancienne fenêtre', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await caseQui(page).click();
  await option(page, 'Organisation Essai A').click();
  await expect(caseQui(page)).toHaveValue('Organisation Essai A');
  await expect(fenetre(page).locator('[data-role="choisi"] [data-role="pastille"]')).toHaveText('Tiers');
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

test('D2b.5 « + Créer » (dessins 6 et 7) : le bloc s\'ouvre sous la case ; Nom, Type, Étiquette « Tiers » proposée ; « Annuler » ne crée rien ; l\'envoi porte la nouvelle fiche', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page);
  await creerNom(page, 'Fiche Neuve');
  const f = fenetre(page);
  await expect(f.locator('[data-role="creation-nom"]')).toHaveValue('Fiche Neuve');
  await expect(f.locator('[data-role="creation-type"] input[value="organisation"]')).toBeChecked();
  await expect(f.locator('[data-role="creation-etiquette"]')).toHaveValue('et-tiers');
  await expect(f.getByText('L’étiquette range le mouvement : Cotisations et TVA ont leur onglet.')).toBeVisible();
  await capturer(page, 'd2b-6-creer-bloc');
  await f.locator('[data-role="creation-type"] label', { hasText: 'Personne' }).click();
  await f.locator('[data-role="creation-etiquette"]').selectOption('et-cotis');
  await capturer(page, 'd2b-7-creer-etiquette');
  await f.locator('[data-role="creation-annuler"]').click();
  await expect(f.locator('[data-role="creation"]')).toHaveCount(0);
  await expect(caseQui(page)).toHaveValue('Fiche Neuve');
  expect(await ecritures(page)).toEqual([]);   // « Annuler » ne crée rien
  await caseQui(page).click();   // la liste se rouvre au clic
  await f.locator('[data-role="creer"]').click();
  await f.locator('[data-role="creation-type"] label', { hasText: 'Personne' }).click();
  await f.locator('[data-role="creation-etiquette"]').selectOption('et-cotis');
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page))[0].corps).toEqual({ sens: 'sortie', nouvelle_fiche: { genre: 'personne', nom: 'Fiche Neuve', etiquette_id: 'et-cotis' }, montant: 123456, echeance: '2026-12-31' });
});

test('D2b.6 un nom déjà pris (dessin 8) : « Une fiche porte déjà ce nom. » ; « Utiliser celle-ci » choisit la fiche existante, rien n\'est créé', async ({ page }) => {
  await ouvrir(page, { crmsql: {}, refusEcriture: { unefois: true, statut: 409, code: 'doublon_nom', message: 'Une fiche porte déjà ce nom.', details: { fiche_existante: { genre: 'organisation', id: FICHE_EXISTANTE } } } });
  await ouvrirAjouter(page);
  await creerNom(page, 'Nom Pris');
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

test('D2b.7 « Créer quand même » renvoie la demande avec la confirmation', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { unefois: true, statut: 409, code: 'doublon_nom', message: 'Une fiche porte déjà ce nom.', details: { fiche_existante: { genre: 'organisation', id: FICHE_EXISTANTE } } } });
  await ouvrirAjouter(page);
  await creerNom(page, 'Nom Pris');
  await remplir(page);
  await enregistrer(page).click();
  await fenetre(page).locator('[data-role="creer-quand-meme"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const m = await mouvements(page);
  expect(m.at(-1).corps.nouvelle_fiche).toEqual({ genre: 'organisation', nom: 'Nom Pris', etiquette_id: 'et-tiers', confirmer_doublon: true });
});

test('D2b.8 encaissement (dessins 9 et 10) : « Payeur », « Ajouter un encaissement », étiquette « Client » proposée, sens « entree »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjouter(page, 'encaissement');
  const f = fenetre(page);
  await expect(f.getByRole('heading', { name: 'Ajouter un encaissement' })).toBeVisible();
  await expect(f.getByRole('heading', { name: /Payeur/ })).toBeVisible();
  await expect(f.getByRole('heading', { name: /Bénéficiaire/ })).toHaveCount(0);
  await capturer(page, 'd2b-9-encaissement');
  await creerNom(page, 'Payeur Neuf');
  await expect(f.locator('[data-role="creation-etiquette"]')).toHaveValue('et-client');
  await capturer(page, 'd2b-10-encaissement-creer');
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await mouvements(page))[0].corps).toMatchObject({ sens: 'entree', nouvelle_fiche: { genre: 'organisation', nom: 'Payeur Neuf', etiquette_id: 'et-client' } });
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

test('D2b.14 « Modifier une facture » sur un mouvement saisi à la main (dessin 15) : bénéficiaire verrouillé, N° et date en « – ⓘ », cinq gestes barrés, correction du montant seulement', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES(), ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: null, date_piece: null, montant_signe: -25000 })] });
  await page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' }).locator('td[data-role="montant"]').click();
  const f = fenetre(page);
  await expect(f.getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
  await expect(f.locator('[data-role="en-face-verrouille"]')).toContainText('Fiche Saisie');
  await expect(f.getByRole('heading', { name: 'Bénéficiaire' })).toBeVisible();
  await expect(f.getByText('Pour changer la personne : retire ce mouvement, puis crée-en un autre.')).toBeVisible();
  await expect(f.locator('[data-role="numero-verrouille"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(f.locator('[data-role="date-verrouillee"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(f.locator('[data-role="choix-societe"]')).toHaveCount(0);
  await expect(f.locator('[data-role="gestes-barres"] li')).toHaveText(['Changer de bénéficiaire', 'Avoir', 'N° / date de facture', 'Dépense qui revient', 'Relier']);
  await expect(f.locator('[data-role="actions"]')).toContainText('Corriger le montant, l’échéance ou le moyen');
  await capturer(page, 'd2b-15-modifier-mouvement');
  await f.locator('[data-role="actions"] [data-action="corriger"]').click();
  await expect(f.locator('[data-role="saisie-numero"]')).toHaveCount(0);
  await expect(f.locator('[data-role="saisie-date-piece"]')).toHaveCount(0);
  await expect(f.locator('[data-role="saisie-avoir"]')).toHaveCount(0);
  await f.locator('[data-role="saisie-montant"]').fill('300');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  const w = (await ecritures(page)).find((x) => x.nom === 'tresorerie_corriger_ligne');
  expect(Object.keys(w.corps)).not.toContain('numero');
  expect(JSON.stringify(w.corps)).not.toMatch(/numero|date_piece|avoir/);
});

test('D2b.15 une ligne de l\'ancienne fenêtre (société) garde son « Modifier une facture » d\'avant', async ({ page }) => {
  await ouvrir(page);
  await page.locator('tr[data-echeance]', { hasText: 'FA-202' }).locator('td[data-role="montant"]').click();
  await expect(fenetre(page).locator('[data-role="choix-societe"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="gestes-barres"]')).toHaveCount(0);
});

test('D2b.16 le tableau (dessin 16) : sur une ligne saisie à la main, N° et date de facture montrent « – ⓘ » et la bulle dit « saisi à la main, sans facture »', async ({ page }) => {
  await ouvrir(page, { lignes: [ligne({ nom: 'Fiche Saisie', societe_id: null, origine: 'saisie', numero: null, date_piece: null, montant_signe: -25000 }), ...LIGNES()] });
  const l = page.locator('tr[data-echeance]', { hasText: 'Fiche Saisie' });
  const cellule = l.locator('td[data-role="numero"] [data-role="donnee-manquante"]');
  await expect(cellule).toBeVisible();
  await cellule.locator('.bouton-info').click();
  await expect(cellule.locator('.bulle-info')).toContainText('saisi à la main, sans facture');
  await expect(l.locator('td[data-role="date"] .bulle-info')).toContainText('saisi à la main, sans facture');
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
