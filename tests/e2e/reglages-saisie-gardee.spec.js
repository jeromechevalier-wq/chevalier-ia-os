// Réglages (hors Achats) : un refus à l'enregistrement laisse la fenêtre ouverte avec la saisie. Données fictives.
import { test, expect, connecter, allerA, allerAuxReglagesCrm, ouvrirSectionReglages, attendreCalme, ecrireDocument, lireDocument } from './outils.js';

const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'la base refuse les écritures' } };
const refuserLesEcritures = () => ecrireDocument('reglages_maison/maison', { comptes_autorises: [] });
const fenetre = (page) => page.getByRole('dialog');

async function toujoursLa(page, libelle, valeur, message = 'Enregistrement impossible') {
  await expect(page.locator('.toast-erreur')).toContainText(message);
  await expect(fenetre(page).getByLabel(libelle)).toHaveValue(valeur);
}

async function reglagesAffaires(page) {
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await attendreCalme(page);
}

test('modèle d’affaire ajouté : la saisie reste, puis s’enregistre une seule fois', ATTENDUES, async ({ page }) => {
  await reglagesAffaires(page);
  const acces = await lireDocument('reglages_maison/maison');
  await refuserLesEcritures();
  await page.locator('[data-action="nouveau-modele-affaire"]').click();
  await fenetre(page).getByLabel('Nom du modèle').fill('Modèle C');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Nom du modèle', 'Modèle C');
  await ecrireDocument('reglages_maison/maison', acces);
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect.poll(async () => (await lireDocument('crm_parametres/modeles_affaire')).items.map((m) => m.nom)).toEqual(['Modèle C']);
});

test('modèle d’affaire modifié : la saisie reste', ATTENDUES, async ({ page }) => {
  await ecrireDocument('crm_parametres/modeles_affaire', { items: [{ id: 'a', nom: 'Modèle A', actif: true, activites: [] }] });
  await reglagesAffaires(page);
  await refuserLesEcritures();
  await page.locator('[data-modele-affaire="a"] [data-action="modifier-modele-affaire"]').click();
  await fenetre(page).getByLabel('Besoin').fill('Un long besoin');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Besoin', 'Un long besoin');
});

test('filtre renommé : le nouveau nom reste', ATTENDUES, async ({ page }) => {
  await ecrireDocument('crm_parametres/filtres', { items: [{ id: 'f1', nom: 'Mon filtre', liste: 'affaires', criteres: {} }], version: 2 });
  await reglagesAffaires(page);
  await refuserLesEcritures();
  await page.locator('[data-filtre="f1"] [data-action="renommer-filtre"]').click();
  await fenetre(page).getByLabel('Nom du filtre').fill('Nouveau nom');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Nom du filtre', 'Nouveau nom');
});

test('modèle de projet ajouté : le nom reste', ATTENDUES, async ({ page }) => {
  await reglagesAffaires(page);
  await refuserLesEcritures();
  await page.locator('[data-action="nouveau-modele"]').click();
  await fenetre(page).getByLabel('Nom du modèle').fill('Chantier type');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Nom du modèle', 'Chantier type', 'Création impossible');
});

// Rendez-vous relit la fiche avant d'écrire : le refus affiché est celui de la base, tel que ce module le dit déjà.
const REFUS_RDV = 'evaluation error';

async function reglagesRdv(page) {
  await connecter(page);
  await ecrireDocument('rdv_parametres/reglages', { roles: ['Client'], numerosAlerte: [] });
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Rendez-vous');
  await attendreCalme(page);
  await refuserLesEcritures();
}

test('rôle de participant ajouté : le nom reste', ATTENDUES, async ({ page }) => {
  await reglagesRdv(page);
  await page.locator('[data-action="ajouter-role"]').click();
  await fenetre(page).getByLabel('Nom du rôle').fill('Architecte');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Nom du rôle', 'Architecte', REFUS_RDV);
});

test('numéro d’alerte ajouté : le nom et le numéro restent', ATTENDUES, async ({ page }) => {
  await reglagesRdv(page);
  await page.locator('[data-action="ajouter-numero"]').click();
  await fenetre(page).getByLabel('Nom (ex.').fill('Collègue');
  await fenetre(page).getByLabel('Numéro de mobile', { exact: true }).fill('06 00 00 00 02');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await toujoursLa(page, 'Numéro de mobile', '06 00 00 00 02', REFUS_RDV);
});

test('modèle de SMS modifié : le texte reste', ATTENDUES, async ({ page }) => {
  await reglagesRdv(page);
  await page.locator('#reglages-rdv-modeles [data-action^="modifier-modele-"]').first().click();
  const champ = fenetre(page).locator('textarea');
  const texte = `${await champ.inputValue()} Bien à toi.`;
  await champ.fill(texte);
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.toast-erreur')).toContainText(REFUS_RDV);
  await expect(champ).toHaveValue(texte);
});
