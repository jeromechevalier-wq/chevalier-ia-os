// « Bouton unique » (25/12/2026) : « + Nouveau » à gauche est la seule porte pour créer. Un test par critère de la spec (le numéro commence le nom), captures dans
// DOSSIER_CAPTURES (sinon tests/e2e/captures/bouton-unique/, jamais commitées). Données fictives, ordinateur seulement.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie } from './_tresorerie-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/bouton-unique/', import.meta.url));
const capture = async (page, nom) => { await mkdir(DOSSIER, { recursive: true }); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const HOTE = new URL(FIRESTORE).host;
const MODULES = ['affaires', 'projets', 'achatsfactures', 'achatsfournisseurs', 'achatschantiers', 'devis', 'tresorerie', 'reseauxsociaux'];

const plus = (page) => page.locator('[data-role="bouton-plus"]');
const ligne = (page) => page.locator('[data-role="ligne-plus"]');
const mini = (page) => page.locator('[data-role="bouton-plus-mini"]');
const entrees = (page) => page.locator('.menu-pop [role="menuitem"]');
const moduleDe = (page, id) => page.locator(`.menu-module[data-colonne-module="${id}"]`);

async function ouvrir(page, { modules = MODULES, route = '' } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxTresorerie(page, {});
  await connecter(page, JEROME, route ? { route } : {});
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}

const PAR_BLOC = {
  crm: ['Personne', 'Organisation', 'Affaire', 'Projet'],
  achats: ['Facture', 'Bon de livraison (bientôt disponible)', 'Chantier', 'Fournisseur'],
  devis: ['Devis', 'Article'],
  comptabilite: ['Décaissement', 'Encaissement', 'Société', 'Dépense récurrente'],
  reseauxsociaux: ['Idée', 'Source d’inspiration', 'Relation LinkedIn'],
};

test('2 chaque bloc montre exactement ses entrées ; la ligne grise et la description lue disent la même chose ; sur l’Accueil la liste complète', async ({ page }) => {
  // L'accueil des réseaux sociaux appelle Buffer : ici un faux, sans réseau.
  await page.route('**/reseauxsociauxBuffer', (route) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"result":{}}' }));
  await ouvrir(page, { route: 'crm/personnes' });
  for (const [bloc, noms] of Object.entries(PAR_BLOC)) {
    await moduleDe(page, bloc).click();
    if (bloc === 'crm') await page.evaluate(() => { location.hash = '#/crm/personnes'; }); // le module Prospection ouvre l'Accueil, qui garde la liste complète
    await expect(page.locator(`.menu-groupe[data-bloc="${bloc}"]`)).toBeVisible();
    const utilisables = noms.filter((n) => !n.includes('bientôt')).join(', ');
    await expect(ligne(page)).toHaveText(utilisables);
    await expect(plus(page)).toHaveAccessibleDescription(`Créer : ${utilisables}`);
    await plus(page).click();
    await expect(entrees(page)).toHaveText(noms);
    await capture(page, `apres-menu-${bloc}`);
    await page.keyboard.press('Escape');
    await expect(entrees(page)).toHaveCount(0);
  }
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await expect(ligne(page)).toContainText('Devis');
});

test('4 le bon de livraison est grisé et ne fait rien ; 5 module éteint : son entrée est absente', async ({ page }) => {
  await ouvrir(page, { modules: ['affaires', 'achatsfactures'], route: 'achatsfactures/toutes' });
  await moduleDe(page, 'achats').click();
  await plus(page).click();
  await expect(entrees(page)).toHaveText(['Facture', 'Bon de livraison (bientôt disponible)']);
  await expect(entrees(page).nth(1)).toBeDisabled();
});

test('1 plus aucun bouton de création en haut à droite ; 6 liste vide : le bouton du milieu reste', async ({ page }) => {
  await ouvrir(page, { route: 'crm/personnes' });
  for (const [route, action] of [['crm/personnes', 'nouvelle-personne'], ['crm/organisations', 'nouvelle-organisation'], ['crm/affaires', 'nouvelle-affaire'], ['projets/projets', 'nouveau-projet']]) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await expect(page.locator('.page-tete')).toBeVisible();
    await expect(page.locator(`.page-tete [data-action="${action}"]`)).toHaveCount(0);
    await expect(page.locator('.page-tete .bouton-principal')).toHaveCount(0);
  }
  await page.evaluate(() => { location.hash = '#/crm/personnes'; });
  await expect(page.locator('.etat-vide .bouton-principal')).toHaveText(/Personne/);
  await capture(page, 'apres-liste-vide-personnes');
  await page.evaluate(() => { location.hash = '#/tresorerie/tableau'; });
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  await expect(page.locator('.page-tete [data-role="ajouter"]')).toHaveCount(0);
  await capture(page, 'apres-echeancier');
});

test('3 chaque entrée ouvre la fenêtre de l’ancien bouton, là où l’on est', async ({ page }) => {
  await ouvrir(page, { route: 'crm/personnes' });
  const attendu = { Personne: 'Ajouter une personne', Organisation: 'Ajouter une organisation', Affaire: 'Ajouter une affaire', Projet: 'Ajouter un projet' };
  for (const [nom, titre] of Object.entries(attendu)) {
    await plus(page).click();
    await entrees(page).filter({ hasText: nom }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: titre })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await moduleDe(page, 'comptabilite').click();
  for (const [nom, titre] of [['Décaissement', /décaissement/i], ['Encaissement', /encaissement/i], ['Société', /société/i], ['Dépense récurrente', /dépense récurrente/i]]) {
    await plus(page).click();
    await entrees(page).filter({ hasText: nom }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: titre }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('7 menu replié : un petit « + » ouvre le menu du module de la page, à la souris et au clavier ; menu ouvert : pas de doublon ; 8 la touche « n » ne change pas', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/toutes' });
  await expect(mini(page)).toBeHidden();
  await page.locator('[data-role="bascule-menu"]').click();
  await expect(mini(page)).toBeVisible();
  await expect(mini(page)).toHaveAccessibleName('Nouveau');
  await expect(mini(page)).toHaveAccessibleDescription('Créer : Facture, Chantier, Fournisseur');
  await capture(page, 'apres-menu-replie');
  await mini(page).click();
  await expect(entrees(page).first()).toHaveText('Facture');
  await page.keyboard.press('Escape');
  await mini(page).focus();
  await page.keyboard.press('Enter');
  await expect(entrees(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Ajouter une personne' })).toBeVisible();
});

test('9 plus aucun « qui revient » à l’écran pour une dépense', async ({ page }) => {
  await ouvrir(page, { route: 'tresorerie/repetitions' });
  const mot = /d[ée]penses? qui revi(ent|ennent)/i;
  for (const route of ['tresorerie/repetitions', 'tresorerie/societes', 'tresorerie/historique', 'tresorerie/tableau']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await expect(page.locator('[data-module="tresorerie"] h1, [data-module="tresorerie"] [data-action="ouvrir-vues"]').first()).toBeVisible();
    await expect(page.locator('body')).not.toContainText(mot);
  }
  await plus(page).click();
  await entrees(page).filter({ hasText: 'Dépense récurrente' }).click();
  await expect(page.getByRole('dialog')).toContainText(/dépense récurrente/i);
  await expect(page.locator('body')).not.toContainText(mot);
});

test('10 une fiche créée depuis un autre écran est dans sa liste quand on y va', async ({ page }) => {
  await ouvrir(page, { route: 'crm/personnes' });
  await expect(page.locator('.etat-vide')).toBeVisible(); // la liste a déjà été vue, vide
  await page.evaluate(() => { location.hash = '#/crm/organisations'; });
  await plus(page).click();
  await entrees(page).filter({ hasText: 'Personne' }).click();
  await page.getByRole('dialog').locator('#creation-nom').fill('Camille Exemple');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/crm/personnes'; });
  await expect(page.locator('#contenu')).toContainText('Camille Exemple');
});
