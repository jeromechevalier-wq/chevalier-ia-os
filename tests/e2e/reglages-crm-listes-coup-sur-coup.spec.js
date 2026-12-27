// Réglages > Affaires et projets : on renomme une ligne puis on clique dans la case suivante. La liste est redessinée quand l'enregistrement revient :
// le curseur et ce qu'on tape dans la case suivante doivent y rester. Données fictives.
import { test, expect, connecter, allerAuxReglagesCrm, attendreCalme, ecrireDocument, lireDocument } from './outils.js';

async function ouvrir(page) {
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await attendreCalme(page);
}

/** Renomme `premier`, clique dans `second` (ce qui enregistre), puis tape au clavier, comme une personne qui enchaîne. */
async function enchainer(page, premier, valeur, second, suite) {
  await premier.fill(valeur);
  await second.click();
  await attendreCalme(page);
  await page.keyboard.press('End');
  await page.keyboard.type(suite);
  await page.keyboard.press('Tab');
}

test('1 secteurs : la case suivante garde le curseur et ce qu’on y tape, puis les deux noms sont enregistrés', async ({ page }) => {
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Alpha', 'Bravo', 'Charlie'], sources: ['Salon'] });
  await ouvrir(page);
  const lire = async () => (await lireDocument('crm_parametres/listes'))?.secteurs;
  const liste = page.locator('#reglages-secteurs');
  await enchainer(page, liste.getByLabel('Renommer Alpha'), 'Alpha bis', liste.getByLabel('Renommer Bravo'), ' bis');
  await expect.poll(lire).toEqual(['Alpha bis', 'Bravo bis', 'Charlie']);
});

test('2 secteurs : Entrée garde le curseur dans la case, et la retoucher l’enregistre encore', async ({ page }) => {
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Alpha', 'Bravo'], sources: ['Salon'] });
  await ouvrir(page);
  const lire = async () => (await lireDocument('crm_parametres/listes'))?.secteurs;
  const champ = page.locator('#reglages-secteurs .ligne-reglage input').first();
  await champ.fill('Alpha bis');
  await champ.press('Enter');
  await attendreCalme(page);
  await expect(champ).toBeFocused();
  await page.keyboard.type(' ter');
  await page.keyboard.press('Tab');
  await expect.poll(lire).toEqual(['Alpha bis ter', 'Bravo']);
});

test('3 offres : la case suivante garde le curseur et les deux noms sont enregistrés', async ({ page }) => {
  await ecrireDocument('crm_parametres/offres', { items: [{ id: 'a', nom: 'Offre A', actif: true }, { id: 'b', nom: 'Offre B', actif: true }] });
  await ouvrir(page);
  const liste = page.locator('#reglages-offres');
  await enchainer(page, liste.locator('[data-offre="a"] input'), 'Offre A bis', liste.locator('[data-offre="b"] input'), ' bis');
  await expect.poll(async () => (await lireDocument('crm_parametres/offres'))?.items?.map((o) => o.nom)).toEqual(['Offre A bis', 'Offre B bis']);
});

test('4 étiquettes et sous-dossiers : la case suivante garde le curseur', async ({ page }) => {
  await ecrireDocument('crm_parametres/etiquettes', { items: [{ id: 'a', nom: 'Rouge', couleur: '#aa0000' }, { id: 'b', nom: 'Bleu', couleur: '#0000aa' }] });
  await ecrireDocument('crm_parametres/reglages', { boutonsDepot: true, sousDossiersDrive: ['Contrat', 'Livrables'] });
  await ouvrir(page);
  const etiquettes = page.locator('#reglages-etiquettes');
  await enchainer(page, etiquettes.locator('[data-etiquette="a"] input[type=text]'), 'Rouge bis', etiquettes.locator('[data-etiquette="b"] input[type=text]'), ' bis');
  await expect.poll(async () => (await lireDocument('crm_parametres/etiquettes'))?.items?.map((e) => e.nom)).toEqual(['Rouge bis', 'Bleu bis']);
  const dossiers = page.locator('#reglages-projets');
  await enchainer(page, dossiers.getByLabel('Renommer le sous-dossier Contrat'), 'Contrats', dossiers.getByLabel('Renommer le sous-dossier Livrables'), ' rendus');
  await expect.poll(async () => (await lireDocument('crm_parametres/reglages'))?.sousDossiersDrive).toEqual(['Contrats', 'Livrables rendus']);
});

test('5 une liste changée ailleurs pendant qu’on tape : la frappe reste et s’enregistre en quittant la case', async ({ page }) => {
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Alpha', 'Bravo'], sources: ['Salon'] });
  await ouvrir(page);
  const champ = page.locator('#reglages-secteurs').getByLabel('Renommer Bravo');
  await champ.fill('Bravo bis');
  await ecrireDocument('crm_parametres/listes', { secteurs: ['Alpha', 'Bravo', 'Charlie'], sources: ['Salon'] });
  await expect(page.locator('#reglages-secteurs .ligne-reglage')).toHaveCount(3);
  await expect(champ).toHaveValue('Bravo bis');
  await expect(champ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await lireDocument('crm_parametres/listes'))?.secteurs).toEqual(['Alpha', 'Bravo bis', 'Charlie']);
});
