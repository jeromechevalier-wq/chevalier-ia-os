// « Retiré · Annuler » : « Annuler » remet SEULEMENT ce qui a été retiré. Ce qui a changé pendant les 8 secondes est gardé.
import { test, expect, attendreCalme, connecter, creerProjet, lireDocument, ecrireDocument, listerDocuments, ouvrirDocuments, jour } from './outils.js';

const dialogue = (page) => page.getByRole('dialog');
async function aller(page, hash) { await page.evaluate((h) => { location.hash = h; }, hash); await attendreCalme(page); }
const annuler = async (page) => {
  await page.locator('.toast').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.toast', { hasText: 'Remis en place' })).toBeVisible();
};

test('A1 facture supprimée puis « Annuler » : un paiement noté entre-temps reste noté', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Projet A', factures: [
    { id: 'f1', libelle: 'Acompte', montant: 100, dateEnvoi: null, datePaiement: null, statut: 'a_payer' },
    { id: 'f2', libelle: 'Solde', montant: 200, dateEnvoi: jour(0), datePaiement: null, statut: 'a_payer' },
  ] });
  await connecter(page);
  await aller(page, '#/projets/projets/pr1');
  await page.locator('[data-facture="f1"] [data-action="menu-facture"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Supprimer…' }).click();
  await dialogue(page).getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.locator('[data-facture="f1"]')).toHaveCount(0);
  await page.locator('[data-facture="f2"] [data-action="payer-facture"]').click();
  await dialogue(page).getByRole('button', { name: 'Encaisser' }).click();
  await expect(page.locator('[data-facture="f2"]')).toHaveAttribute('data-statut', 'payee');
  await annuler(page);
  await expect(page.locator('[data-facture]')).toHaveCount(2);
  const factures = (await lireDocument('projets_projets/pr1')).factures;
  expect(factures.map((f) => [f.id, f.statut])).toEqual([['f1', 'a_payer'], ['f2', 'payee']]);
});

test('A2 document retiré puis « Annuler » : une étoile posée entre-temps reste posée', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Projet A', documents: [
    { libelle: 'Premier', url: 'https://example.com/1' }, { libelle: 'Second', url: 'https://example.com/2' },
  ] });
  await connecter(page);
  await aller(page, '#/projets/projets/pr1');
  await ouvrirDocuments(page);
  const ligne = (nom) => page.locator('.ligne-lien', { hasText: nom });
  await ligne('Premier').locator('[data-action="retirer-lien"]').click();
  await dialogue(page).getByRole('button', { name: 'Retirer' }).click();
  await expect(ligne('Premier')).toHaveCount(0);
  await ligne('Second').getByRole('button', { name: /favori/i }).click();
  await expect.poll(async () => (await lireDocument('projets_projets/pr1')).documents[0]?.favori).toBe(true);
  await annuler(page);
  await expect(page.locator('.ligne-lien')).toHaveCount(2);
  const documents = (await lireDocument('projets_projets/pr1')).documents;
  expect(documents.map((d) => [d.libelle, d.favori === true])).toEqual([['Premier', false], ['Second', true]]);
});

test('A3 livrable type supprimé puis « Annuler » : un autre livrable modifié entre-temps le reste', async ({ page }) => {
  await connecter(page);
  await expect.poll(async () => (await listerDocuments('projets_modeles')).length, { timeout: 15_000 }).toBe(2);
  const modele = await lireDocument('projets_modeles/audit');
  await ecrireDocument('projets_modeles/audit', { ...modele, taches: [
    { id: 't1', titre: 'Un', phase: 'lancement', ordre: 1 }, { id: 't2', titre: 'Deux', phase: 'lancement', ordre: 2 },
  ] });
  await aller(page, '#/projets/modeles/audit');
  const menu = async (id, entree) => {
    await page.locator(`[data-tache-modele="${id}"] [data-action="menu-tache-modele"]`).click();
    await page.locator('.menu-pop').getByRole('menuitem', { name: entree, exact: true }).click();
  };
  await menu('t1', 'Supprimer');
  await dialogue(page).getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.locator('[data-tache-modele="t1"]')).toHaveCount(0);
  await menu('t2', 'Modifier…');
  await dialogue(page).getByLabel('Titre du livrable type').fill('Deux corrigé');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await lireDocument('projets_modeles/audit')).taches.find((t) => t.id === 't2').titre).toBe('Deux corrigé');
  await annuler(page);
  await expect(page.locator('[data-tache-modele]')).toHaveCount(2);
  const taches = (await lireDocument('projets_modeles/audit')).taches;
  expect(taches.map((t) => [t.id, t.titre])).toEqual([['t1', 'Un'], ['t2', 'Deux corrigé']]);
});
