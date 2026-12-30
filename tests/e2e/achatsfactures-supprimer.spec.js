// 206 (25/12/2026) : « Supprimer » une facture d'achat avec une trace, puis la remettre. Faux réseau (données inventées) ; base sans 206 = aucun bouton.
// 251 (29/12/2026) : la poubelle n'est que sur une facture rejetée ; la base refuse les autres.
// 29/12/2026 (validé) : plus de bouton « Supprimés » sur la liste ; la récupération se fait dans l'écran « Historique », bouton « Remettre » au bout de la ligne.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { poserFauxReseau, FICHE, appelsPorte, avecRejetees } from './_faux-reseau-factures.js';
import { quandParis, jourParis } from './_tresorerie-faux.js';
import { construireHistoriqueAchats } from '../../functions/src/base/historique-achats.js';

/** La réponse de la porte, faite par la VRAIE fonction du serveur à partir des gestes reçus par le faux réseau (le plus récent en premier). */
const historique = (trace) => construireHistoriqueAchats({ aujourdhui: jourParis(0), rows: trace.map((x, i) => {
  const encore = x.geste === 'supprimer' && !trace.slice(i + 1).some((y) => y.facture_id === x.facture_id);
  return { cle: `suppression:s${i}`, source: 'suppression', quand: quandParis(0, `09:0${i}`), quand_us: String(i), rang: String(i), facture_id: x.facture_id, qui: 'alice@exemple.test', par_ou: 'ecran', action: x.geste, motif: x.raison,
    piece: 'facture', piece_fournisseur: x.fournisseur, piece_numero: x.numero, piece_montant: String(x.montant_ttc), piece_type: 'facture', encore_supprimee: encore, facture_trouvee: !encore };
}).reverse() });

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures/', import.meta.url));
async function ouvrir(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.exposeFunction('__historiqueSuppressions', historique);
  await poserFauxReseau(page, { factures: avecRejetees('a1', 'h1'), ...options });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const poubelles = (page) => page.locator('[data-action="supprimer-facture"]');

const lignesHistorique = (page) => page.locator('tr.historique-ligne');
const allerAHistorique = async (page) => { await page.evaluate(() => { location.hash = '#/achatsfactures/historique'; }); await expect(page.locator('table.tableau-historique')).toBeVisible(); };

test('SUP-ecran-1 « Supprimer » avec une raison : la ligne part ; l’Historique dit qui, quand, la raison, et « Remettre » la rend', async ({ page }, info) => {
  await ouvrir(page, { supprimes: [] });
  await expect(poubelles(page).first()).toBeVisible(); // toujours visible, sans survol
  await expect(poubelles(page).first()).toHaveAttribute('aria-label', /^Supprimer « .+ n° .+ du \d{2}\/\d{2}\/\d{4} »$/);
  await expect(poubelles(page).first()).toHaveAttribute('title', 'Supprimer');
  await expect(page.locator('[data-action="menu-facture"]')).toHaveCount(0);
  const avant = await poubelles(page).count();
  expect(avant).toBe(await page.evaluate(() => window.__faux.factures.filter((f) => f.statut === 'refusee').length));
  await poubelles(page).first().click();
  await expect(page.getByRole('dialog', { name: 'Supprimer la facture ?' })).toBeVisible();
  await page.locator('[data-champ="raison-suppression"]').fill('Essai');
  await page.screenshot({ path: `${DOSSIER}supprimer-confirmation-${info.project.name}.png`, animations: 'disabled' });
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(poubelles(page)).toHaveCount(avant - 1);
  await expect(page.getByRole('button', { name: 'Supprimés' })).toHaveCount(0);
  await page.screenshot({ path: `${DOSSIER}supprimer-liste-sans-bouton-${info.project.name}.png`, animations: 'disabled' });
  await allerAHistorique(page);
  await expect(lignesHistorique(page)).toHaveCount(1);
  await expect(lignesHistorique(page)).toContainText('Facture supprimée : Essai');
  await expect(lignesHistorique(page)).toContainText('alice@exemple.test');
  await expect(lignesHistorique(page).locator('[data-role="quand"]')).toHaveText('09:00');
  await page.screenshot({ path: `${DOSSIER}supprimer-historique-${info.project.name}.png`, animations: 'disabled' });
  await lignesHistorique(page).locator('[data-action="remettre"]').click();
  await expect(lignesHistorique(page)).toHaveCount(2);
  await expect(lignesHistorique(page).first()).toContainText('Facture remise');
  await expect(lignesHistorique(page).last().locator('[data-role="defait"]')).toHaveText('défait');
  await expect(page.locator('[data-action="remettre"]')).toHaveCount(0);
  await page.screenshot({ path: `${DOSSIER}supprimer-historique-remise-${info.project.name}.png`, animations: 'disabled' });
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(poubelles(page)).toHaveCount(avant);
  const noms = (await appelsPorte(page)).map((a) => a.nom).filter((n) => /supprimer|remettre/.test(n));
  expect(noms).toEqual(['supprimer_facture', 'remettre_facture']);
});

test('SUP-ecran-2 base sans 206 : ni poubelle ni « Supprimés »', async ({ page }) => {
  await ouvrir(page, {});
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  await expect(poubelles(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Supprimés' })).toHaveCount(0);
});

test('SUP-ecran-3 compte lecteur : aucune poubelle', async ({ page }) => {
  await ouvrir(page, { supprimes: [] });
  await expect(poubelles(page).first()).toBeVisible();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await page.getByLabel('Rechercher une facture').fill('a'); // la liste se redessine avec le rôle
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  await expect(poubelles(page)).toHaveCount(0);
});

test('SUP-ecran-4 compte lecteur : la ligne « Facture supprimée » se lit dans l’Historique, sans « Remettre »', async ({ page }) => {
  await ouvrir(page, { supprimes: [] });
  await poubelles(page).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.locator('.toast').first()).toContainText('Facture supprimée');
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  // Le rôle est noté à l'ouverture de chaque écran : on le repose après la navigation, puis « Actualiser » redessine les lignes.
  await allerAHistorique(page);
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await page.locator('[data-action="actualiser-historique"]').click();
  await expect(lignesHistorique(page)).toContainText('Facture supprimée');
  await expect(page.locator('[data-action="remettre"]')).toHaveCount(0);
});

test('SUP-ecran-5 (251) la poubelle seulement sur une facture rejetée ; une page pas à jour : la phrase de la base est dite, rien ne part', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur refuse exprès' });
  await ouvrir(page, { supprimes: [] });
  const ids = await page.locator('tr[data-facture]').evaluateAll((l) => l.map((x) => [x.dataset.facture, x.querySelector('[data-action="supprimer-facture"]') !== null]));
  expect(ids.filter(([, p]) => p).map(([id]) => id).sort()).toEqual(await page.evaluate(() => window.__faux.factures.filter((f) => f.statut === 'refusee').map((f) => f.id).sort()));
  expect(ids.filter(([, p]) => !p).length).toBeGreaterThan(2);
  await page.screenshot({ path: `${DOSSIER}supprimer-seulement-rejetee-${info.project.name}.png`, animations: 'disabled' });
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'a1').statut = 'a_valider'; }); // rejet annulé ailleurs
  await page.locator('tr[data-facture="a1"] [data-action="supprimer-facture"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByText('Rejette d’abord cette facture, puis supprime-la.')).toBeVisible();
  await expect(page.locator('tr[data-facture="a1"]')).toBeVisible();
  await expect(page.locator('tr[data-facture="a1"] [data-action="supprimer-facture"]')).toHaveCount(0); // la liste est relue
});
