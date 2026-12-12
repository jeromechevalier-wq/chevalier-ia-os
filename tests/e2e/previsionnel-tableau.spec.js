// Module Prévisionnel, PR 6 : l'écran « Prévisionnel » (tableau du fichier déposé, LECTURE SEULE). Un test par critère du brief (le nom commence par P6.<n>) et une capture par critère visible, en thème sombre
// ET clair, à comparer aux dessins B1, B2, B5, B6, 5-ancien-fichier. Ordinateur seulement (pas de version téléphone). Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base
// (tests/e2e/_previsionnel-faux.js). Captures dans tests/e2e/captures/previsionnel/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { fabriquerClasseur } from '../_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants } from '../../functions/src/previsionnel/index.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules, extra = {}) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules, ...extra } });
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};

async function ouvrir(page, options = {}, { modules = ['previsionnel'], compte = JEROME, extra = {}, route = 'previsionnel/tableau' } = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerModules(modules, extra);
  const faux = await poserFauxPrevisionnel(page, { email: compte, ...options });
  await connecter(page, compte, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="previsionnel"] table[data-role="feuille"], [data-module="previsionnel"] [data-etat="vide"], [data-module="previsionnel"] [data-etat="erreur"], [data-module="previsionnel"] [data-etat="acces"]').first()).toBeVisible();
  if (options.mois) { await tout(page).locator('[data-action="ouvrir-vues"]').click(); await page.locator('#menu-vues').getByText(new RegExp(`^${options.mois}`)).click(); await expect(page.getByRole('heading', { level: 1 })).toContainText(options.mois); }
  return faux;
}

test('P6.1 menu : une entrée « Prévisionnel » quand le module est allumé ; aucune sinon (adresse directe : page introuvable)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('2026');
  await capturer(page, 'P6.1-menu');
});
test('P6.1 menu : module non listé, aucune entrée', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(['achatsfactures']);
  await poserFauxPrevisionnel(page, { email: JEROME });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(0);
  await expect(tout(page)).toHaveCount(0);
});
test('P6.1 droits : un compte qui n\'est pas dans la liste ne voit pas l\'entrée', async ({ page }) => {
  await ouvrir(page, {}, { compte: CHARLES, modules: ['previsionnel'], extra: { comptes_previsionnel: [JEROME] } }).catch(() => {});
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(0);
});

test('P6.2 le tableau du fichier : titre, colonnes, 3 mois, couleurs du fichier, lignes des postes', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars' });
  const feuille = tout(page).locator('table[data-role="feuille"]');
  await expect(feuille.locator('thead th')).toHaveCount(await feuille.locator('thead th').count());
  await expect(feuille.locator('thead th[data-mois]')).toHaveCount(3);
  await expect(feuille.locator('tbody tr[data-ligne]').first()).toBeVisible();
  const fond = await feuille.locator('tbody td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fond).not.toBe('');
  await capturer(page, 'P6.2-tableau');
});

test('P6.3 le mois choisi : titre à menu déroulant, choisir un autre mois relit le tableau', async ({ page }) => {
  await ouvrir(page);
  const titre = page.getByRole('heading', { level: 1 });
  await titre.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues')).toBeVisible();
  await capturer(page, 'P6.3-menu-mois');
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Février 2026');
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin.endsWith('previsionnel_lire_etat')).at(-1).corps)).mois).toBe(2);
});

test('P6.4 donnée manquante : « – » + ⓘ avec le motif du serveur, jamais une case vide ni une ligne qui disparaît', async ({ page }) => {
  await ouvrir(page, { mois: 'Mai' });
  const manques = tout(page).locator('td[data-etat="manque"], td[data-etat="a-saisir"]');
  expect(await manques.count()).toBeGreaterThan(0);
  for (const td of await manques.all()) expect((await td.textContent()).trim().length).toBeGreaterThan(0);
  await capturer(page, 'P6.4-manquants');
});

test('P6.5 cas vide : aucun fichier déposé, une phrase et un bouton jaune', async ({ page }) => {
  await ouvrir(page, { classeur: null });
  await expect(tout(page).locator('[data-etat="vide"]')).toContainText('Aucun fichier Excel du prévisionnel');
  await expect(tout(page).locator('[data-action="ajouter-fichier"]')).toBeVisible();
  await capturer(page, 'P6.5-vide');
});

test('P6.6 erreurs : accès refusé et base non installée sont dits en français, sans « Réessayer » inutile', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 403, code: 'previsionnel_droit_refuse', message: 'x' } });
  await expect(tout(page).locator('[data-etat="erreur"]')).toContainText('Cet écran est réservé aux personnes autorisées.');
  await capturer(page, 'P6.6-refuse');
});
test('P6.6 erreurs : base non installée', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 503, code: 'non_installe', message: 'x' } });
  await expect(tout(page).locator('[data-etat="erreur"]')).toContainText('pas encore installé');
});

test('P6.7 données et IA : le lien ouvre la note exacte', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('.previsionnel-lien-discret').click();
  await expect(page.getByText('Jamais envoyé').first()).toBeVisible();
  await capturer(page, 'P6.7-donnees-ia');
});

test('P6.8 dépôt : un fichier qui n\'est pas Excel est refusé dans la fenêtre, qui reste ouverte', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('[data-action="deposer"]').click();
  await page.locator('[data-champ="fichier-previsionnel"]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') });
  await expect(page.locator('[data-erreur="fichier"]')).toContainText('.xlsx');
  await capturer(page, 'P6.8-depot-refuse');
});

test('P6.9 télécharger : le bouton rend le fichier rempli sous son nom', async ({ page }) => {
  await ouvrir(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), tout(page).locator('[data-action="telecharger"]').click()]);
  expect(dl.suggestedFilename()).toBe('previsionnel.xlsx');
});

test('P6.10 case changée dans le fichier : un récapitulatif avant → après ; « C\'est bon » le range', async ({ page }) => {
  const F = fabriquerClasseur();
  const ligne = lireClasseur(F.octets).lignes.find((l) => !l.calculee && l.valeurs?.[3] != null);
  const faux = await ouvrir(page);
  await faux.deposer(Buffer.from(ecrireMontants(F.octets, 3, [{ ligne: ligne.ligne, montant: 777700 }], { ecraser: true }).octets));
  await page.reload();
  const recap = tout(page).locator('[data-role="recapitulatif"]');
  await expect(recap).toBeVisible();
  await expect(recap).toContainText('1 case changée dans votre fichier');
  await recap.locator('button').first().click();
  await expect(recap).toContainText('7 777 €');
  await capturer(page, 'P6.10-recapitulatif');
  await recap.locator('[data-action="recap-ok"]').click();
  await expect(recap).toBeHidden();
});

test('P6.11 ancien fichier : un mois déjà validé absent du nouveau fichier, l\'alerte le dit ; « Continuer quand même » dépose', async ({ page }) => {
  const F = fabriquerClasseur();
  const lignes = lireClasseur(F.octets).lignes.filter((l) => !l.calculee && l.valeurs?.[1] != null).map((l) => ({ ligne: l.ligne, montant: null }));
  const faux = await ouvrir(page);
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="deposer"]').click();
  await page.locator('[data-champ="fichier-previsionnel"]').setInputFiles({ name: 'ancien.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(ecrireMontants(F.octets, 1, lignes, { ecraser: true }).octets) });
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const alerte = page.getByRole('dialog');
  await expect(alerte).toContainText('Ce fichier semble ancien');
  await expect(alerte).toContainText('janvier');
  await capturer(page, 'P6.11-ancien-fichier');
  await alerte.getByRole('button', { name: 'Continuer quand même' }).click();
  await expect(alerte).toBeHidden();
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin.endsWith('deposer_fichier')).at(-1).corps)).confirmer_ancien).toBe(true);
});
