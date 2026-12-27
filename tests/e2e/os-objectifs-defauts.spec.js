// Indicateurs de l'Accueil (js/os/objectifs.js) : écriture perdue, doublée, refusée en silence, et mois resté en arrière après minuit. Données fictives.
import { test, expect, connecter, ecrireDocument, listerDocuments, allerA, allerAuxReglagesCrm, JEROME } from './outils.js';

const FLYERS = { id: 'flyers', libelle: 'Flyers distribués', type: 'manuel', calcul: null, cible: 100, unite: '', couleur: '#ffe56c', ordre: 1, actif: true };
const LIVRETS = { id: 'livrets', libelle: 'Livrets remis', type: 'manuel', calcul: null, cible: 20, unite: '', couleur: '#b98ee0', ordre: 2, actif: true };
const moisDe = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);

async function ouvrir(page) {
  await ecrireDocument('os_kpi/flyers', FLYERS);
  await ecrireDocument('os_kpi/livrets', LIVRETS);
  await connecter(page, JEROME, { attendreAccueil: false });
  await expect(page.locator('.grille-objectifs .objectif')).toHaveCount(2);
}
/** Le serveur ne répond plus aux écritures : elles restent en attente (les erreurs réseau de la console sont alors attendues). */
const sansReponse = (page) => page.route(/google\.firestore\.v1\.Firestore\/Write/, (r) => r.abort());
const plusUn = (page) => page.getByRole('button', { name: 'Ajouter 1 à Flyers distribués' });

test('OD1 l’appli restée ouverte au changement de mois : de retour sur l’Accueil, « +1 » compte dans le nouveau mois', async ({ page }) => {
  const depart = new Date();
  const suivant = new Date(Date.UTC(depart.getUTCFullYear(), depart.getUTCMonth() + 1, 1, 12));
  await page.clock.setFixedTime(depart);
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await expect(page.locator('.grille-objectifs')).toHaveCount(0);
  await page.clock.setFixedTime(suivant);
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await plusUn(page).click();
  await expect.poll(async () => (await listerDocuments('os_kpi_saisies')).map((s) => s.mois)).toEqual([moisDe(suivant)]);
});

test('OD1b resté sur l’Accueil pendant minuit : « +1 » compte dans le nouveau mois, et l’écran le montre', async ({ page }) => {
  const depart = new Date();
  const suivant = new Date(Date.UTC(depart.getUTCFullYear(), depart.getUTCMonth() + 1, 1, 12));
  await page.clock.setFixedTime(depart);
  await ouvrir(page);
  const libelle = page.locator('.mois-libelle');
  const avant = await libelle.textContent();
  await page.clock.setFixedTime(suivant);
  await plusUn(page).click();
  await expect.poll(async () => (await listerDocuments('os_kpi_saisies')).map((s) => s.mois)).toEqual([moisDe(suivant)]);
  await expect(libelle).not.toHaveText(avant);
  await expect(page.locator('.objectif[data-objectif="flyers"]')).toHaveAttribute('data-valeur', '1');
});

test('OD1c un mois passé choisi aux flèches : « +1 » y reste, même après minuit', async ({ page }) => {
  const depart = new Date();
  const precedent = new Date(Date.UTC(depart.getUTCFullYear(), depart.getUTCMonth() - 1, 1, 12));
  await page.clock.setFixedTime(depart);
  await ouvrir(page);
  await page.getByRole('button', { name: 'Mois précédent' }).click();
  await page.clock.setFixedTime(new Date(Date.UTC(depart.getUTCFullYear(), depart.getUTCMonth() + 1, 1, 12)));
  await plusUn(page).click();
  await expect.poll(async () => (await listerDocuments('os_kpi_saisies')).map((s) => s.mois)).toEqual([moisDe(precedent)]);
});

test('OD2 « +1 » refusé par la base : un message le dit', async ({ page, erreursConsole }) => {
  await ouvrir(page);
  await ecrireDocument('reglages_maison/maison', { comptes_autorises: [] });
  await plusUn(page).click();
  await expect(page.locator('#toasts')).toContainText('Enregistrement impossible');
  erreursConsole.length = 0; // le refus (403) est voulu
});

test('OD3 « Ajouter un objectif manuel » validé deux fois avant la réponse du serveur : un seul objectif', async ({ page, erreursConsole }) => {
  await ouvrir(page);
  await allerAuxReglagesCrm(page);
  const lignes = page.locator('#reglages-objectifs .ligne-objectif');
  await expect(lignes).toHaveCount(2);
  const champ = page.getByRole('textbox', { name: 'Libellé du nouvel objectif' });
  await champ.fill('Appels passés');
  await sansReponse(page);
  await champ.evaluate(async (e) => { e.blur(); e.form.requestSubmit(); await new Promise((r) => { setTimeout(r, 100); }); e.form.requestSubmit(); });
  await page.waitForTimeout(500);
  await expect(lignes).toHaveCount(3);
  erreursConsole.length = 0; // le réseau coupé est voulu
});

test('OD4 « Ajouter un objectif manuel » refusé par la base : un message le dit et le libellé reste', async ({ page, erreursConsole }) => {
  await ouvrir(page);
  await allerAuxReglagesCrm(page);
  await expect(page.locator('#reglages-objectifs .ligne-objectif')).toHaveCount(2);
  await ecrireDocument('reglages_maison/maison', { comptes_autorises: [] });
  const champ = page.getByRole('textbox', { name: 'Libellé du nouvel objectif' });
  await champ.fill('Appels passés');
  await champ.press('Enter');
  await expect(page.locator('#toasts')).toContainText('Ajout impossible');
  await expect(champ).toHaveValue('Appels passés');
  erreursConsole.length = 0; // le refus (403) est voulu
});

test('OD5 « Descendre » sans réponse du serveur : les deux places sont échangées d’un coup', async ({ page, erreursConsole }) => {
  await ouvrir(page);
  await allerAuxReglagesCrm(page);
  const lignes = page.locator('#reglages-objectifs .ligne-objectif');
  await expect(lignes).toHaveCount(2);
  await sansReponse(page);
  await lignes.first().getByRole('button', { name: 'Descendre' }).click();
  await expect(lignes.first()).toHaveAttribute('data-objectif', 'livrets');
  await expect(lignes.last()).toHaveAttribute('data-objectif', 'flyers');
  erreursConsole.length = 0; // le réseau coupé est voulu
});
