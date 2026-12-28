// Visites : « Télécharger le PDF » juste après une adresse validée attend son enregistrement. Faux serveur `visitesBase`, données inventées.
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxVisites, visite, uid, NOM_PDF } from './_faux-visites.js';

test.use({ viewport: { width: 1280, height: 900 } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };

async function ouvrir(page, faux = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['visites'] } });
  const serveur = await poserFauxVisites(page, { visites: [visite(1, { adresse: '12 rue des Lilas, Paris' })], ...faux });
  await connecter(page, JEROME, { route: `visites/visite/${uid(1)}`, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  return serveur;
}

async function validerAdressePuisPdf(page) {
  await page.locator('[data-action="modifier-adresse"]').click();
  const champ = page.getByRole('textbox', { name: 'Adresse de la visite' });
  await champ.fill('3 rue des Acacias, Ville');
  await champ.press('Enter');
  await page.locator('[data-action="pdf"]').click();
}

test('VB-14 PDF demandé juste après une adresse validée : l’enregistrement passe d’abord', async ({ page }) => {
  const ordre = [];
  page.on('requestfinished', (r) => { if (r.url().endsWith('/visitesBase') && r.postDataJSON()?.data?.action === 'modifier_demande') ordre.push('adresse enregistrée'); });
  page.on('request', (r) => { if (r.url().endsWith('/visitesPdf') && r.method() === 'POST') ordre.push('pdf demandé'); });
  await ouvrir(page, { retard: { modifier_demande: 1500 } });
  const attendu = page.waitForEvent('download');
  await validerAdressePuisPdf(page);
  expect((await attendu).suggestedFilename()).toBe(NOM_PDF);
  expect(ordre).toEqual(['adresse enregistrée', 'pdf demandé']);
});

test('VB-E5 adresse refusée : pas de PDF avec l’ancienne adresse, le refus est dit', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { retard: { modifier_demande: 1500 }, panne: { modifier_demande: { code: 'refus_essai', message: 'Adresse refusée pour l’essai.' } } });
  await validerAdressePuisPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Adresse refusée pour l’essai.' })).toBeVisible();
  await expect(page.locator('[data-action="pdf"]')).toBeEnabled();
  expect(etat.pdf).toEqual([]);
});
