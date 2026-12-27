// Rendez-vous : deux gestes rapprochés et une panne. Données fictives, serveur SMS simulé : aucun SMS.
import { test, expect, attendreCalme, connecter, allerA, ouvrirSectionReglages, ecrireDocument, lireDocument } from './outils.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const repondre = (route, statut, corps) => (route.request().method() === 'OPTIONS'
  ? route.fulfill({ status: 204, headers: CORS })
  : route.fulfill({ status: statut, headers: CORS, contentType: 'application/json', body: JSON.stringify(corps) }));

test.beforeEach(async ({ context }) => {
  await context.route('https://apis.google.com/**', (route) => route.fulfill({ status: 200, body: '', headers: { 'Content-Type': 'text/javascript' } }));
  await context.route(/cloudfunctions\.net\/rdvEtat$/, (route) => repondre(route, 200, { result: { branche: true } }));
  await context.route(/cloudfunctions\.net\/rdvEnvoyer$/, (route) => repondre(route, 200, { result: { branche: true, solde: 25 } }));
});

test('réglages : deux numéros d’alerte coupés coup sur coup restent coupés tous les deux', async ({ page }) => {
  await connecter(page);
  await ecrireDocument('rdv_parametres/reglages', { numerosAlerte: [
    { id: 'n1', libelle: 'Mon mobile', numero: '+33600000001', actif: true },
    { id: 'n2', libelle: 'Collègue', numero: '+33600000002', actif: true },
  ] });
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Rendez-vous');
  const carte = page.locator('#reglages-rdv-alertes');
  await expect(carte.getByRole('switch')).toHaveCount(2);
  await carte.evaluate((el) => el.querySelectorAll('[role="switch"]').forEach((b) => b.click()));
  await expect.poll(async () => (await lireDocument('rdv_parametres/reglages')).numerosAlerte.map((n) => n.actif)).toEqual([false, false]);
});

test('fiche : « Envoyer les propositions » refusé par une panne redevient cliquable', { annotation: { type: 'erreurs-reseau-attendues', description: 'Le serveur simulé répond 400.' } }, async ({ page }) => {
  await page.route(/cloudfunctions\.net\/rdvEnvoyer$/, (route) => repondre(route, 400, { error: { status: 'FAILED_PRECONDITION', message: 'Envoi refusé pour le test.' } }));
  await ecrireDocument('rdv_rendezvous/r1', { client: 'M. Durand', objet: '', adresse: '12 rue des Lilas', commune: 'Lyon', creneaux: ['2031-02-18T09:00:00.000Z'], etat: 'en_attente', creneauChoisi: null, archive: false, tour: 1, relancesFaites: 0, envoiDemandeLe: null, confirmeLe: null, annule: false });
  await ecrireDocument('rdv_participants/p1', { rendezVousId: 'r1', personneId: null, nom: 'M. Durand', role: 'Client', telephone: '+33600000001', reponse: '', etatReponse: 'attente', creneauxOk: [] });
  await connecter(page, undefined, { route: 'rdv/liste/r1', attendreAccueil: false });
  const envoyer = page.locator('[data-action="envoyer-propositions"]');
  await expect(envoyer).toBeEnabled();
  await attendreCalme(page);
  await envoyer.click();
  await expect(page.locator('.toast-erreur')).toContainText('Envoi refusé pour le test.');
  await expect(envoyer).toBeEnabled();
});
