// Créer un chantier chez le logiciel de chantier (écran 7 validé). Aucun réseau réel : tests/e2e/_faux-rentabilite.js, données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, CHANTIERS } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
test.use({ viewport: { width: 1400, height: 900 } });

const RELIE = () => ({ mode: 'relie', chantiers: CHANTIERS().map((c) => ({ ...c, mode: 'relie' })) });
const role = (page, r) => page.locator(`[data-role="${r}"]`);
const bouton = (page, a) => page.locator(`[data-action="${a}"]`);
const envois = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/creations_envoyer').length);

async function ouvrir(page, creation, { route = 'rentabilite/liste' } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'achatschantiers', 'rentabilite'] } });
  await poserFauxRentabilite(page, { ...RELIE(), creation });
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
async function saisir(page) {
  await bouton(page, 'nouveau-chantier-tiers').click();
  const f = role(page, 'formulaire-creation-tiers');
  const envoyer = page.getByRole('button', { name: 'Envoyer au logiciel de chantier' });
  await expect(envoyer).toBeDisabled();
  await f.locator('[data-champ="nom"]').fill('Extension garage, Les Tilleuls');
  await f.locator('[data-champ="client"]').fill('Famille Exemple');
  await f.locator('[data-champ="date_debut"]').fill('2027-01-11');
  await f.locator('[data-champ="date_fin"]').fill('2027-02-26');
  await f.locator('[data-champ="vendu"]').fill('18400');
  await f.locator('[data-champ="budget"]').fill('11000');
  await capturer(page, 'creation-1-saisie');
  await envoyer.click();
}

test('C1 à C3 saisie, récapitulatif, « Oui », ça a marché', async ({ page }) => {
  await ouvrir(page, { possible: true, logiciel: 'Outil Exemple', homonymes: [{ cote: 'ici', nom: 'x' }] });
  await saisir(page);
  await expect(role(page, 'creation-recap')).toBeVisible();
  expect(await envois(page)).toBe(0);
  await capturer(page, 'creation-2-recapitulatif');
  await page.getByRole('button', { name: 'Oui, créer dans Outil Exemple' }).click();
  await expect(role(page, 'creation-reponse')).toContainText('Ça a marché');
  await expect(role(page, 'creation-reponse')).toContainText('CH-0042');
  expect(await envois(page)).toBe(1);
  await capturer(page, 'creation-3-marche');
});

test('B1 récapitulatif : le focus n’est jamais sur « Oui », Entrée répétée n’envoie rien', async ({ page }) => {
  await ouvrir(page, { possible: true });
  await saisir(page);
  await expect(role(page, 'creation-recap')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Corriger' })).toBeFocused();
  for (let i = 0; i < 8; i += 1) { await page.keyboard.press('Enter'); await page.waitForTimeout(150); }
  expect(await envois(page)).toBe(0);
});

test('C4 refus : la saisie est gardée', async ({ page }) => {
  await ouvrir(page, { possible: true, envoi: 'refuse' });
  await saisir(page);
  await page.getByRole('button', { name: 'Oui, créer dans le logiciel de chantier' }).click();
  await expect(role(page, 'creation-reponse')).toContainText('Refusé');
  await capturer(page, 'creation-4-refuse');
  await page.getByRole('button', { name: 'Corriger' }).click();
  await expect(role(page, 'formulaire-creation-tiers').locator('[data-champ="nom"]')).toHaveValue('Extension garage, Les Tilleuls');
});

test('C5 pas de réponse : à vérifier, jamais un second envoi', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
  await ouvrir(page, { possible: true, envoi: 'coupure', verification: 'absent' });
  await saisir(page);
  await page.getByRole('button', { name: 'Oui, créer dans le logiciel de chantier' }).click();
  await expect(role(page, 'creation-reponse')).toContainText('Ne le ressaisis pas');
  await capturer(page, 'creation-5-a-verifier');
  await page.getByRole('button', { name: 'Vérifier là-bas' }).click();
  await expect(role(page, 'creation-reponse')).toContainText('n’y est pas');
  expect(await envois(page)).toBe(1);
});

test('bandeau « à vérifier » : « Renvoyer » et « Abandonner » éteints', async ({ page }) => {
  await ouvrir(page, { possible: true, demandes: [{ id: '11111111-2222-4333-8444-555555555555', nom: 'Extension garage', client: 'Famille Exemple', vides: 2, renvoi_possible: false }] });
  await expect(role(page, 'creation-bandeau')).toContainText('1 chantier à vérifier');
  await expect(bouton(page, 'creations_renvoyer')).toBeDisabled();
  await expect(bouton(page, 'creations_abandonner')).toBeDisabled();
  await capturer(page, 'creation-6-bandeau');
  await bouton(page, 'creations_fermer').click();
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeFocused();
  await page.getByRole('button', { name: 'J’ai vérifié, fermer' }).click();
  await expect(role(page, 'creation-reponse')).toContainText('Demande fermée');
  expect(await envois(page)).toBe(0);
});

test('C15 pas possible : rien ne change à l’écran', async ({ page }) => {
  await ouvrir(page, undefined);
  await expect(role(page, 'chantiers')).toBeVisible();
  await expect(bouton(page, 'nouveau-chantier-tiers')).toHaveCount(0);
  await expect(role(page, 'creation-bandeau')).toHaveCount(0);
});
