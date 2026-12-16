// Critère M23 de « Mon espace modifiable » (2.10.0) : le CRM de Jérôme (racine, règles du CRM) ne change pas. Capture dans ~/chantiers-crm/captures-mon-espace/.
// Changé le 30/11/2026 (A7, décision de Jérôme du 30/11) : la page de Jérôme reçoit une carte de plus, « Identité légale » (#reglages-identite-legale), modifiable.
// Tout le reste est vérifié à l'identique : hors de cette carte, aucun champ, aucun bouton « Enregistrer » ; « Identité de l'espace » sans champ ni bouton.
// (Dans un fichier à part : les autres critères tournent avec les règles de la plateforme, celui-ci avec celles du CRM.)
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test, expect, connecter, allerA, ouvrirSectionReglages, estTelephone, JEROME } from './outils.js';
import { brancherServeurEspace } from './espace-faux-serveur.js';


/** Nombre d'éléments qui répondent à `selecteur` HORS de la carte « Identité légale » (A7, 30/11/2026), sur toute la page. */
const horsIdentiteLegale = (page, selecteur) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => !el.closest('#reglages-identite-legale')).length, selecteur);

test('M23 les pages de Jérôme (racine, #/reglages) ne changent pas : Mon espace reste en lecture seule hors de la carte « Identité légale » (A7), aucun autre formulaire, aucun appel à la fonction', async ({ page }) => {
  const serveur = await brancherServeurEspace(page);
  await connecter(page, JEROME);
  await allerA(page, 'Réglages');
  await expect(page).toHaveURL(/#\/reglages$/);
  await expect(page.locator('.reglages-menu-lien')).toHaveText(['Mon espace', 'Modules actifs', 'Déploiement', 'Mes tests', 'Connexion à la base', 'Lecture IA toi seul', 'Affaires et projets', 'Devis', 'Veille', 'Réseaux sociaux', 'Rendez-vous', 'Automatisations', 'Tableau de bord', 'Maintenance', 'Achats', 'Connecter mon ChatGPT', 'Console']);
  await expect(page.locator('[data-info="nom"]')).toContainText('Chevalier IA OS');
  await expect(page.locator('#reglages-identite')).toContainText('L’identité de cet espace est celle de la coque de l’application : elle ne se règle pas ici.');
  await expect(page.locator('#reglages-identite-legale [data-champ="siren"]')).toBeVisible(); // A7 : la carte « Identité légale » est là (chargée)
  await expect(page.locator('#reglages-identite input, #reglages-identite button')).toHaveCount(0);
  expect(await horsIdentiteLegale(page, '[data-role="mon-espace"], [data-champ], [data-role="fichier-logo"]')).toBe(0);
  expect(await page.getByRole('button', { name: 'Enregistrer' }).evaluateAll((els) => els.filter((el) => !el.closest('#reglages-identite-legale')).length)).toBe(0);
  await expect(page.locator('#reglages-identite-legale').getByRole('button', { name: 'Enregistrer' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Choisir un logo' })).toHaveCount(0);
  await expect(page).toHaveTitle('Chevalier IA OS');
  await mkdir(join(homedir(), 'chantiers-crm', 'captures-mon-espace'), { recursive: true });
  await page.screenshot({ path: join(homedir(), 'chantiers-crm', 'captures-mon-espace', `M23${estTelephone(page) ? '-tel' : ''}.png`), fullPage: true }); // la page « Mon espace » de Jérôme, en lecture seule
  await ouvrirSectionReglages(page, 'Modules actifs');
  await expect(page.locator('#reglages-modules')).not.toContainText('contacte ton administrateur');
  await expect(page.locator('[data-interrupteur="crm"]')).toBeChecked();
  expect(serveur.appels).toEqual([]);
});
