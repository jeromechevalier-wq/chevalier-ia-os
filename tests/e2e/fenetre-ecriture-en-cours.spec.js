// Fenêtre commune (js/os/ui.js, `dialogue`) : tant qu'un bouton enregistre, ni Échap, ni la croix, ni un clic à côté ne la ferment :
// sinon l'écran croit à un abandon alors que l'écriture a lieu. Sur les vrais écrans, l'écriture est retenue en coupant le réseau.
import { test, expect, connecter, attendreCalme, creer, listerDocuments, ecrireDocument } from './outils.js';

const fenetre = (page) => page.getByRole('dialog');

/** Les trois façons d'abandonner : Échap, la croix, un clic à côté. */
async function tenterDAbandonner(page) {
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(1);
  await fenetre(page).getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(fenetre(page)).toHaveCount(1);
  await page.mouse.click(5, 5);
  await expect(fenetre(page)).toHaveCount(1);
}

async function poser(page) {
  await connecter(page); await attendreCalme(page);
  await page.evaluate(async () => {
    const { dialogue } = await import('/js/os/ui.js');
    window.__rendu = 'ouverte';
    void dialogue({
      titre: 'Essai lent', contenu: 'Essai',
      boutons: [{ libelle: 'Enregistrer', valeur: 'ok', style: 'principal',
        avantFermeture: () => new Promise((finir, echouer) => { window.__finir = finir; window.__echouer = () => echouer(new Error('panne voulue')); }) }],
    }).then((v) => { window.__rendu = v; });
  });
}
const rendu = (page) => page.evaluate(() => window.__rendu);
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();

test('1 pendant l’enregistrement, la fenêtre reste ; réussi, elle se ferme avec la valeur du bouton', async ({ page }) => {
  await poser(page);
  await enregistrer(page);
  await tenterDAbandonner(page);
  expect(await rendu(page)).toBe('ouverte');
  await page.evaluate(() => window.__finir(true));
  await expect(fenetre(page)).toHaveCount(0);
  expect(await rendu(page)).toBe('ok');
});

test('2 refusé : la fenêtre reste, puis se ferme de nouveau avec Échap', async ({ page }) => {
  await poser(page);
  await enregistrer(page);
  await page.evaluate(() => window.__finir(false));
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
});

test('3 en panne (l’enregistrement lève) : la fenêtre n’est pas bloquée', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // la panne voulue remonte en erreur de page, parfois après la fin du test
  await poser(page);
  await enregistrer(page);
  await page.evaluate(() => window.__echouer());
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
});

test('4 « Ajouter une organisation » : impossible d’abandonner pendant l’écriture', async ({ page, context }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // réseau coupé exprès
  await connecter(page, undefined, { route: 'crm/organisations' }); await attendreCalme(page);
  await creer(page, 'Organisation');
  await fenetre(page).getByRole('textbox', { name: 'Nom', exact: true }).fill('Maison Essai');
  await context.setOffline(true);
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await tenterDAbandonner(page);
  await context.setOffline(false);
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Organisation ajoutée');
  expect(await listerDocuments('crm_organisations')).toHaveLength(1);
});

test('5 « Ajouter un article » validé par Entrée : impossible d’abandonner pendant l’écriture', async ({ page, context }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // réseau coupé exprès
  await connecter(page, undefined, { route: 'devis/bordereau' }); await attendreCalme(page);
  await creer(page, 'Article');
  const libelle = fenetre(page).getByRole('textbox', { name: 'Libellé' });
  await libelle.fill('Article Essai');
  await fenetre(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('12,5');
  await context.setOffline(true);
  await libelle.press('Enter');
  await tenterDAbandonner(page);
  await context.setOffline(false);
  await expect(fenetre(page)).toHaveCount(0);
  await expect.poll(async () => (await listerDocuments('devis_articles')).length).toBe(1);
});

test('6 « Ajouter un mot appris » validé par Entrée : impossible d’abandonner pendant l’écriture', async ({ page, context }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // réseau coupé exprès
  const maintenant = new Date();
  await ecrireDocument('devis_articles/a08', { code: '', libelle: 'Gaine ICTA 20 mm', unite: 'm', prixAchat: 1, tauxTva: null, actif: true, proprietaire: 'jerome.chevalier@gmail.com', creeLe: maintenant, modifieLe: maintenant });
  await connecter(page, undefined, { route: 'devis/vocabulaire' }); await attendreCalme(page);
  await page.locator('[data-action="ajouter-mot"]').click();
  const expression = fenetre(page).getByRole('textbox', { name: 'Expression' });
  await expression.fill('gaine annelee');
  await fenetre(page).getByRole('searchbox', { name: 'Chercher un article du catalogue' }).fill('gaine');
  await fenetre(page).locator('[data-article-id="a08"]').click();
  await context.setOffline(true);
  await expression.press('Enter');
  await tenterDAbandonner(page);
  await context.setOffline(false);
  await expect(fenetre(page)).toHaveCount(0);
  await expect.poll(async () => (await listerDocuments('devis_vocabulaire')).length).toBe(1);
});
