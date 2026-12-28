// Fiche d'un rendez-vous archivé : aucune action SMS que le serveur refuserait (functions/src/coeur/rdv-envoi.js : « Ce rendez-vous est archivé. »). Données fictives.
import { test, expect, connecter, ecrireDocument, lireDocument } from './outils.js';

test.beforeEach(async ({ context }) => {
  await context.route('https://apis.google.com/**', (route) => route.fulfill({ status: 200, body: '', headers: { 'Content-Type': 'text/javascript' } }));
  // Envoi BRANCHÉ : sans cela « Envoyer » serait grisé pour tout le monde et le test ne prouverait rien.
  await context.route(/cloudfunctions\.net\/rdvEtat$/, (route) => {
    const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ result: { branche: true } }) });
  });
});

async function ouvrirFicheArchivee(page) {
  await ecrireDocument('rdv_rendezvous/r1', {
    client: 'M. Durand', objet: '', adresse: '12 rue des Lilas', commune: 'Lyon', creneaux: ['2031-02-18T09:00:00.000Z'], etat: 'confirme', creneauChoisi: '2031-02-18T09:00:00.000Z',
    archive: true, tour: 1, relancesFaites: 0, envoiDemandeLe: '2031-01-01T08:00:00.000Z', confirmeLe: '2031-01-02T08:00:00.000Z', annule: false,
  });
  await ecrireDocument('rdv_participants/p1', { rendezVousId: 'r1', personneId: null, nom: 'M. Durand', role: 'Client', telephone: '+33600000001', reponse: '1', etatReponse: 'comprise', creneauxOk: [1] });
  await connecter(page, undefined, { route: 'rdv/liste/r1', attendreAccueil: false });
  await expect(page.locator('[data-role="bandeau-confirme"]')).toBeVisible();
}

test('rendez-vous archivé : pas de « Prévenir de la pluie »', async ({ page }) => {
  await ouvrirFicheArchivee(page);
  await expect(page.locator('[data-action="annuler-rdv"]')).toBeVisible();
  await expect(page.locator('[data-action="prevenir-pluie"]')).toHaveCount(0);
});

test('rendez-vous archivé : à l’annulation « Envoyer » est grisé avec la raison ; « Annuler sans prévenir » marche toujours', async ({ page }) => {
  await ouvrirFicheArchivee(page);
  await page.locator('[data-action="annuler-rdv"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('[data-role="envoi-non-branche"]')).toHaveText('Ce rendez-vous est archivé.');
  await expect(fenetre.getByRole('button', { name: 'Envoyer', exact: true })).toBeDisabled();
  await fenetre.getByRole('button', { name: 'Annuler sans prévenir' }).click();
  await expect.poll(async () => (await lireDocument('rdv_rendezvous/r1'))?.annule).toBe(true);
});
