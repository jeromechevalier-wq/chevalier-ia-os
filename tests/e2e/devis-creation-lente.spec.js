// Création lente d'un devis (depuis une affaire, sans affaire, copie, nouvelle version) : la personne partie sur une autre page avant la réponse y reste, un message dit le succès.
// La fonction du serveur devisNouvelleVersion n'existe pas dans l'émulateur du navigateur : elle est SIMULÉE par page.route.
import { test, expect, connecter, attendreCalme, ecrireDocument, listerDocuments, creerOrganisation, creerAffaire, JEROME } from './outils.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const menu = (page) => page.locator('.menu-pop');

async function devis(id, valeurs = {}) {
  const maintenant = new Date();
  await ecrireDocument(`devis_devis/${id}`, {
    racineId: id, version: 1, numero: null, statut: 'brouillon', affaireId: 'a1', personneId: null, organisationId: 'o1', modeMarge: 'majoration', marge: 25, tauxTvaDefaut: 20,
    regimeTva: 'assujetti', autoliquidation: false, archive: false, dureeValiditeJours: 90, expireLe: '2099-12-31', objet: 'Rénovation', destinataires: [],
    sections: [{ id: 's1', titre: 'Cuisine', lignes: [{ id: 'l1', libelle: 'Carrelage', type: 'fourniture', quantite: 10, unite: 'm²', prixAchat: 40, prixVente: 60, tauxTva: 20 }] }],
    creePar: JEROME, modifiePar: JEROME, proprietaire: JEROME, creeLe: maintenant, modifieLe: new Date(Date.now() - 5 * 3600000), ...valeurs,
  });
}
async function donnees() {
  await creerOrganisation('o1', { nom: 'M. Paul Exemple' });
  await creerAffaire('a1', { titre: 'Rénovation cuisine', organisationId: 'o1' });
  await devis('d1');
}
/** Connexion lente : la première écriture d'un devis est retenue tant qu'on ne la relâche pas. */
async function retenirCreation(page) {
  const r = { retenues: 0 };
  const retenue = new Promise((ok) => { r.relacher = ok; });
  await page.route(/Firestore\/Write/, async (route) => {
    if (decodeURIComponent(route.request().postData() || '').includes('devis_devis/')) { r.retenues += 1; await retenue; }
    await route.continue();
  });
  return r;
}
async function ouvrir(page, route, selecteur) {
  await connecter(page, undefined, { route });
  await expect(page.locator(selecteur)).toBeVisible();
  await attendreCalme(page);
}
/** La personne part sur une autre page, puis la réponse arrive : l'adresse ne bouge plus et le message mène au devis. */
async function partirPuisRecevoir(page, r, message, { quitter = false } = {}) {
  await expect.poll(() => r.retenues).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/crm/organisations'; });
  if (quitter) await page.getByRole('dialog').getByRole('button', { name: 'Quitter', exact: true }).click(); // saisie pas encore enregistrée : l'éditeur demande avant de laisser partir
  await expect(page).toHaveURL(/#\/crm\/organisations$/);
  r.relacher();
  const toast = page.locator('.toast').filter({ hasText: message });
  await expect(toast).toBeVisible();
  await expect(page).toHaveURL(/#\/crm\/organisations$/);
  await expect(toast.getByRole('link', { name: 'Ouvrir le devis' })).toHaveAttribute('href', /#\/devis\/editeur\/[^/]+$/);
}
/** Le devis créé (autre que ceux semés) a bien reçu les lignes de l'original. */
const copieComplete = () => expect.poll(async () => (await listerDocuments('devis_devis')).filter((d) => d.id !== 'd1').map((d) => d.sections?.[0]?.lignes?.length)).toEqual([1]);

test('depuis une affaire : parti pendant la création, on n’est pas ramené sur le devis', async ({ page }) => {
  await donnees();
  const r = await retenirCreation(page);
  await ouvrir(page, 'crm/affaires/a1', '.compositeur [data-onglet="devis"]');
  await page.locator('.compositeur [data-onglet="devis"]').click();
  await page.locator('[data-action="ajouter-devis"]').click();
  await partirPuisRecevoir(page, r, 'Devis créé');
});

test('« Nouveau devis » sans affaire : parti pendant la création, on n’est pas ramené sur le devis', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'M. Paul Exemple' });
  const r = await retenirCreation(page);
  await ouvrir(page, 'devis/liste', '.page-liste-devis');
  await page.locator('[data-action="nouveau-devis-vide"]').click();
  await partirPuisRecevoir(page, r, 'Devis créé');
});

test('copie depuis la liste : parti pendant la copie, on n’est pas ramené sur le devis, et la copie est complète', async ({ page }) => {
  await donnees();
  const r = await retenirCreation(page);
  await ouvrir(page, 'devis/liste', '.page-liste-devis');
  await page.locator('tr.ligne-devis[data-id="d1"] [data-action="menu-devis"]').click();
  await menu(page).getByRole('menuitem', { name: 'Dupliquer', exact: true }).click();
  await partirPuisRecevoir(page, r, 'Devis dupliqué');
  await copieComplete();
});

test('copie depuis l’éditeur, saisie encore en cours d’enregistrement : parti avant la fin, on n’est pas ramené', async ({ page }) => {
  await donnees();
  await ouvrir(page, 'devis/editeur/d1', '.page-editeur-devis[data-devis="d1"]');
  const r = await retenirCreation(page);
  await page.locator('[data-champ="nom"]').fill('Variante');
  await page.locator('[data-action="plus-actions"]').click();
  await menu(page).getByRole('menuitem', { name: 'Dupliquer', exact: true }).click();
  await partirPuisRecevoir(page, r, 'Devis dupliqué', { quitter: true });
});

test('nouvelle version : parti pendant que le serveur répond, on n’est pas ramené sur le devis', async ({ page }) => {
  await donnees();
  await devis('dFinalise', { numero: 'DEV-2026-10-02-001', statut: 'en_attente_envoi', finaliseLe: new Date() });
  const r = { retenues: 0 };
  const retenue = new Promise((ok) => { r.relacher = ok; });
  await page.route('**/devisNouvelleVersion', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    r.retenues += 1;
    await retenue;
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ result: { ok: true, devisId: 'dV2' } }) });
  });
  await ouvrir(page, 'devis/liste', '.page-liste-devis');
  await page.locator('tr.ligne-devis[data-id="dFinalise"] [data-action="menu-devis"]').click();
  await menu(page).getByRole('menuitem', { name: 'Créer une nouvelle version' }).click();
  await partirPuisRecevoir(page, r, 'Nouvelle version créée');
});
