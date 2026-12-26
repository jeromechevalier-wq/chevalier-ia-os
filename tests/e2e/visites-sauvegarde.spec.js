// Module « Visites » : Réglages › Visites › Sauvegarde, sur le faux serveur `visitesBase` (données inventées).
import { readFileSync } from 'node:fs';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxVisites, visite } from './_faux-visites.js';

const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };

async function ouvrir(page, faux = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['visites'] } });
  const serveur = await poserFauxVisites(page, { visites: [visite(1), visite(2, { jour: '2020-01-05' })], ...faux });
  await connecter(page, JEROME, { route: 'reglages/visites', attendreAccueil: false });
  await expect(page.locator('#reglages-visites-sauvegarde')).toBeVisible();
  await attendreCalme(page);
  return serveur;
}

test('VS-3 « Exporter » télécharge toutes les visites, anciennes comprises, sans les photos', async ({ page }) => {
  const { appels } = await ouvrir(page);
  if (process.env.CAPTURES_VISITES) await page.screenshot({ path: `${process.env.CAPTURES_VISITES}/VS-3-sauvegarde.png`, animations: 'disabled' });
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-visites"]').click()]);
  expect(fichier.suggestedFilename()).toBe('visites.json');
  const texte = readFileSync(await fichier.path(), 'utf8');
  // Ni chemin de rangement d'une photo, ni lien signé vers elle.
  // (la clé entière : « client » contient les lettres « lien »)
  expect(texte).not.toMatch(/"(chemin|lien)[^"]*":/);
  const sortie = JSON.parse(texte);
  expect(sortie.visites).toHaveLength(2);
  expect(sortie.visites[0].elements.length).toBeGreaterThan(0);
  expect(appels.map((a) => a.action)).toEqual(['lister_visites', 'lire_visite', 'lire_visite']);
});

test('VS-4 une lecture en panne : message, aucun fichier, le bouton reste utilisable', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: { lire_visite: true } });
  let telecharges = 0;
  page.on('download', () => { telecharges += 1; });
  await page.locator('[data-action="exporter-visites"]').click();
  await expect(page.getByText('La demande n’a pas abouti.')).toBeVisible();
  await expect(page.locator('[data-action="exporter-visites"]')).toBeEnabled();
  expect(telecharges).toBe(0);
});
