// Module Devis, sélecteur du catalogue : une sous-famille dont la famille de premier niveau est désactivée ne compte plus (arbre et recherche : « Sans famille »).
// La puce d'un article choisi doit dire la même chose que l'arbre. Article INVENTÉ.
import { test, expect, connecter, attendreCalme, ecrireDocument } from './outils.js';

const maintenant = new Date();
const dialogue = (page) => page.getByRole('dialog');

test('la puce d’un article rangé sous une famille désactivée dit « Sans famille », comme l’arbre', async ({ page }) => {
  await ecrireDocument('devis_parametres/familles', { liste: [{ id: 'famille-1', nom: 'Fournitures', actif: false }] });
  await ecrireDocument('devis_articles/a02', {
    code: '', libelle: 'Prise double 16 A', unite: 'u', prixAchat: 10, tauxTva: null, actif: true, type: 'fourniture', familleId: 'famille-1-8',
    proprietaire: 'jerome.chevalier@gmail.com', creeLe: maintenant, modifieLe: maintenant, creePar: 'jerome.chevalier@gmail.com', modifiePar: 'jerome.chevalier@gmail.com',
  });
  await connecter(page, undefined, { route: 'devis/vocabulaire' });
  await expect(page.locator('.page-vocabulaire')).toBeVisible();
  await attendreCalme(page);
  await page.locator('[data-action="ajouter-mot"]').click();
  await dialogue(page).locator('[data-arbre-famille="sans_famille"]').click(); // l'arbre range déjà l'article ici
  await dialogue(page).locator('[data-arbre-article="a02"]').click();
  await expect(dialogue(page).locator('[data-puce="a02"] [data-role="chemin"]')).toHaveText('Sans famille › ');
});
