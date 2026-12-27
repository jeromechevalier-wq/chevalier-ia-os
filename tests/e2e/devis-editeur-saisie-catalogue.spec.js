// Module Devis, éditeur : aucune ligne choisie au Catalogue n'est perdue, et « Autre… » sans texte ne change pas l'unité.
import {
  test, expect, connecter, attendreCalme, ecrireDocument, lireDocument, creerOrganisation, creerAffaire, JEROME } from './outils.js';

const lignes = (page) => page.locator('tr.ligne-devis-edition');
const libelles = (page) => lignes(page).locator('[data-champ="libelle"]').evaluateAll((els) => els.map((e) => e.value));
const enregistre = (page) => expect(page.locator('[data-valeur="enregistrement"]')).toHaveText('Enregistré');
const ligne = (id, libelle) => ({ id, libelle, quantite: 1, unite: 'u', prixAchat: 10, marge: 0 });

async function ouvrirDevis(page) {
  const maintenant = new Date();
  const commun = { proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME };
  await creerOrganisation('o1', { nom: 'Société Exemple' });
  await creerAffaire('a1', { titre: 'Rénovation restaurant', organisationId: 'o1' });
  for (const [id, libelle] of [['a1', 'Carrelage'], ['a2', 'Pose']]) await ecrireDocument(`devis_articles/${id}`, { code: '', libelle, unite: 'u', prixAchat: 10, tauxTva: null, actif: true, ...commun });
  await ecrireDocument('devis_devis/d1', {
    racineId: 'd1', version: 1, numero: null, statut: 'brouillon', affaireId: 'a1', organisationId: 'o1', personneId: null, modeMarge: 'majoration', marge: 0, tauxTvaDefaut: 20,
    regimeTva: 'assujetti', autoliquidation: false, archive: false, expireLe: '2027-11-23', destinataires: [], sections: [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'À remplacer'), ligne('l2', 'Autre ligne')] }], ...commun,
  });
  await connecter(page, undefined, { route: 'devis/editeur/d1' });
  await expect(page.locator('.page-editeur-devis[data-devis]')).toBeVisible();
  await attendreCalme(page);
}
async function catalogueDeLaLigne(page) {
  await page.locator('tr[data-id="l1"]').hover();
  await page.locator('tr[data-id="l1"] [data-action="catalogue-ligne"]').click();
  const panneau = page.locator('[data-zone="bibliotheque"]');
  await panneau.locator('input[aria-label="Choisir Carrelage"]').check();
  await panneau.locator('input[aria-label="Choisir Pose"]').check();
  return panneau;
}

test('Catalogue d’une ligne, deux articles cochés : le premier prend sa place, le second suit', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'l’appli est faite pour l’ordinateur');
  await ouvrirDevis(page);
  const panneau = await catalogueDeLaLigne(page);
  await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  await expect.poll(() => libelles(page)).toEqual(['Carrelage', 'Pose', 'Autre ligne']);
  await enregistre(page);
});

test('Catalogue d’une ligne : la quantité déjà tapée est gardée, les articles ajoutés en plus arrivent à 1', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'l’appli est faite pour l’ordinateur');
  await ouvrirDevis(page);
  const quantite = page.locator('tr[data-id="l1"] [data-champ="quantite"]');
  await quantite.fill('12,5');
  await quantite.press('Tab');
  await enregistre(page);
  const panneau = await catalogueDeLaLigne(page);
  await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  await expect.poll(() => libelles(page)).toEqual(['Carrelage', 'Pose', 'Autre ligne']);
  await expect(quantite).toHaveValue('12,5');
  await expect.poll(async () => (await lireDocument('devis_devis/d1')).sections[0].lignes.map((l) => l.quantite)).toEqual([12.5, 1, 1]);
});

test('Catalogue d’une ligne supprimée entre-temps : les articles cochés sont quand même ajoutés', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'l’appli est faite pour l’ordinateur');
  await ouvrirDevis(page);
  const panneau = await catalogueDeLaLigne(page);
  await page.locator('tr[data-id="l1"] [data-action="menu-ligne"]').click();
  await page.locator('.menu-devis-ligne').getByRole('menuitem', { name: 'Supprimer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  await expect.poll(() => libelles(page)).toEqual(['Autre ligne', 'Carrelage', 'Pose']);
});

test('Unité : « Autre… » sans rien écrire garde la dernière unité choisie, pas celle de l’ouverture', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'l’appli est faite pour l’ordinateur');
  await ouvrirDevis(page);
  const unite = page.locator('tr[data-id="l1"] select[data-champ="unite"]');
  await unite.selectOption('m²');
  await enregistre(page);
  await unite.selectOption('__autre__');
  await expect(page.locator('tr[data-id="l1"] [data-champ="unite-libre"]')).toBeVisible();
  await page.waitForTimeout(1500); // au-delà du délai d'enregistrement automatique
  await enregistre(page);
  expect((await lireDocument('devis_devis/d1')).sections[0].lignes[0].unite).toBe('m²');
});
