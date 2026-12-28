// Rendez-vous : une nouvelle série créée ailleurs pendant que « Saisir sa réponse » est ouverte. Données fictives, serveur SMS simulé : aucun SMS.
import { test, expect, attendreCalme, connecter, ecrireDocument, lireDocument } from './outils.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
test.beforeEach(async ({ context }) => {
  await context.route('https://apis.google.com/**', (route) => route.fulfill({ status: 200, body: '', headers: { 'Content-Type': 'text/javascript' } }));
  await context.route(/cloudfunctions\.net\/rdvEtat$/, (route) => (route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ result: { branche: false } }) })));
});

test('une réponse cochée sur les anciennes dates n’est pas appliquée à la nouvelle série', async ({ page }) => {
  const rdv = { client: 'M. Durand', objet: '', adresse: '12 rue des Lilas', commune: 'Lyon', creneaux: ['2031-02-18T09:00:00.000Z'], etat: 'en_attente', creneauChoisi: null, archive: false, tour: 1, relancesFaites: 0, envoiDemandeLe: '2030-01-01T09:00:00.000Z', confirmeLe: null, annule: false };
  const participant = { rendezVousId: 'r1', personneId: null, nom: 'M. Durand', role: 'Client', telephone: '+33600000001', reponse: '', etatReponse: 'attente', creneauxOk: [] };
  await ecrireDocument('rdv_rendezvous/r1', rdv);
  await ecrireDocument('rdv_participants/p1', participant);
  await connecter(page, undefined, { route: 'rdv/liste/r1', attendreAccueil: false });
  await expect(page.locator('[data-action="saisir-reponse"]')).toBeVisible();
  await attendreCalme(page);
  await page.locator('[data-action="saisir-reponse"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('checkbox', { name: /18/ }).check();

  // Ailleurs : une nouvelle série remplace les dates.
  await ecrireDocument('rdv_rendezvous/r1', { ...rdv, creneaux: ['2031-03-25T09:00:00.000Z'], tour: 2, envoiDemandeLe: null });
  await expect(page.locator('.rdv-col-date')).toContainText('25');

  await fenetre.getByRole('button', { name: 'Enregistrer sa réponse' }).click();
  await expect(fenetre).toHaveCount(0);
  expect(await lireDocument('rdv_participants/p1')).toMatchObject({ etatReponse: 'attente', creneauxOk: [] });
  expect((await lireDocument('rdv_rendezvous/r1')).etat).toBe('en_attente');
  await expect(page.locator('.toast-erreur')).toContainText('Le créneau a changé, choisis à nouveau.');
});
