// PR P8 (vues, listes et onglets) : bouton « Colonnes » et « Enregistrer comme nouvelle vue » sur la page à vues des Négociations. L'interrupteur livré reste éteint : la page à vues
// s'essaie par #/tableauachats/negociations/dev/<vue> (aucun crochet posé ici). Un test par critère (P8.17 et P8.18), ordinateur seulement, UNE capture par critère dans
// captures/negociations-colonnes/ (non commitées). Faux réseau : _faux-reseau-negociations.js et la fausse porte des préférences. Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, cocherFiltre } from './outils.js';
import { poserBase } from './_faux-reseau-negociations.js';
import { appelsPreferences, lignesPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/negociations-colonnes/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const ecran = (page) => page.locator('.page-negociations');
const lignes = (page) => ecran(page).locator('tr.neg-ligne');
const colonnes = (page) => ecran(page).locator('table.tableau-negociations thead th[data-colonne]').evaluateAll((ths) => ths.map((th) => th.dataset.colonne));
const titre = (page) => ecran(page).getByRole('heading', { level: 1 });
const boutonVue = (page) => ecran(page).locator('[data-action="ouvrir-vues"]');
const boutonColonnes = (page) => ecran(page).locator('[data-action="colonnes"]');
const fenetre = (page) => page.getByRole('dialog');
const menuVues = (page) => page.locator('#menu-vues');
const phrase = (page) => ecran(page).locator('[data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const TOUTES = ['article', 'fournisseur', 'prix_reference', 'prix_avant', 'prix_obtenu', 'somme_remboursee', 'en_jeu', 'en_jeu_moyen', 'depuis', 'etat', 'action'];

async function ouvrir(page, route) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page);
  await connecter(page, undefined, { route });
  await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('P8.17 Négociations (page à vues) : « Colonnes » cache et déplace les colonnes, « Action » reste toujours en dernier ; une vue enregistrée garde filtre, tri et colonnes et se rouvre par « Mes vues »', { tag: '@smoke' }, async ({ page }) => {
  await ouvrir(page, 'tableauachats/negociations/dev/toutes');
  expect(await colonnes(page)).toEqual(TOUTES);
  const total = await lignes(page).count();
  await boutonColonnes(page).click();
  await expect(fenetre(page).getByRole('checkbox')).toHaveCount(10); // « Action » n'est pas au choix : ses boutons restent toujours là
  await expect(fenetre(page).locator('li[data-colonne="action"]')).toHaveCount(0);
  await expect(fenetre(page).getByRole('checkbox').first()).toBeDisabled(); // « Article », le nom de la chose
  await fenetre(page).locator('li[data-colonne="depuis"] input').uncheck();
  await fenetre(page).locator('li[data-colonne="somme_remboursee"] input').uncheck();
  await fenetre(page).locator('li[data-colonne="etat"]').getByRole('button', { name: 'Monter la colonne : État' }).click(); // au-dessus de « Depuis » (décochée)
  await fenetre(page).locator('li[data-colonne="etat"]').getByRole('button', { name: 'Monter la colonne : État' }).click(); // puis au-dessus de « Surcoût sur un an (prix moyen) »
  await capture(page, 'P8.17-fenetre-colonnes');
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  const choisies = ['article', 'fournisseur', 'prix_reference', 'prix_avant', 'prix_obtenu', 'en_jeu', 'etat', 'en_jeu_moyen'];
  expect(await colonnes(page)).toEqual([...choisies, 'action']);
  await expect(lignes(page).first().locator('td').last()).toHaveAttribute('data-role', 'action');
  await expect(lignes(page).first().locator('td')).toHaveCount(9);
  await expect(lignes(page)).toHaveCount(total);
  await expect.poll(async () => (await appelsPreferences(page)).filter((a) => a.fonction === 'enregistrer_preference_personne').length).toBe(1);
  expect((await lignesPreferences(page))[0]).toMatchObject({ genre: 'colonnes', type_liste: 'negociation', cle: 'defaut', contenu: { parVue: { toutes: { colonnes: choisies } } } });
  // un filtre ajouté (État = Négociation terminée) et un tri, puis « + Enregistrer comme nouvelle vue… »
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="etat"] .liste-a-cases-bouton').click();
  await cocherFiltre(page.locator('.dialogue-filtres input[data-cle="etats"][data-valeur="refusee"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await ecran(page).locator('th[data-colonne="prix_avant"] button.tri').click();
  const phraseVoulue = await texteDe(phrase(page));
  expect(phraseVoulue).toContain('+ ton filtre : État = Négociation terminée');
  expect(phraseVoulue).toContain('trié par Prix facturé');
  const nombre = await lignes(page).count();
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await fenetre(page).getByLabel('Nom de la vue').fill('Refus à relancer');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(titre(page)).toContainText('Refus à relancer');
  await expect(ecran(page).locator('.zone-titre-vue [data-role="info"]')).toBeVisible(); // le ⓘ d'explication reste à côté du titre
  const vue = (await lignesPreferences(page)).find((l) => l.genre === 'vue');
  expect(vue).toMatchObject({ type_liste: 'negociation', cle: 'Refus à relancer', contenu: { etat: { vue: 'toutes', recherche: '', tri: { critere: 'prix_avant' }, filtresAjoutes: { etats: ['refusee'] } }, colonnes: choisies } });
  // une vue fournie retire le filtre ; la vue de la personne le remet, avec son tri et ses colonnes
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'En cours', exact: true }).click();
  await expect(titre(page)).toContainText('En cours');
  expect(await texteDe(phrase(page))).not.toContain('ton filtre');
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies', 'Mes vues']);
  await capture(page, 'P8.17-mes-vues');
  await menuVues(page).getByRole('menuitem', { name: 'Refus à relancer', exact: true }).click();
  await expect(titre(page)).toContainText('Refus à relancer');
  expect(await texteDe(phrase(page))).toBe(phraseVoulue);
  await expect(lignes(page)).toHaveCount(nombre);
  expect(await colonnes(page)).toEqual([...choisies, 'action']);
  expect(await page.evaluate(() => location.hash)).toBe('#/tableauachats/negociations/toutes'); // l'adresse de la vue fournie de départ (adresse canonique : « dev/ » est remplacé, interrupteur allumé)
});

test('P8.18 Négociations, interrupteur éteint : l’ancienne page ne change pas (ni « Colonnes », ni « Vue ▾ », aucun appel aux préférences) ; préférences en panne sur la page à vues = ⓘ et liste utilisable', async ({ page }) => {
  await page.addInitScript(() => { window.__negociationsAncienne = true; }); // interrupteur allumé (05/12) : le crochet rejoue l'ancienne page
  await ouvrir(page, 'tableauachats/negociations');
  await expect(ecran(page).getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(boutonColonnes(page)).toHaveCount(0);
  await expect(boutonVue(page)).toHaveCount(0);
  expect(await colonnes(page)).toEqual(TOUTES);
  expect(await appelsPreferences(page)).toEqual([]);
  await capture(page, 'P8.18-ancienne-page');
  // la page à vues, porte des préférences en panne : colonnes par défaut, ⓘ à côté du bouton, la liste marche
  await page.evaluate(() => { window.__negociationsAncienne = false; window.__fauxPreferences.panne = 'tout'; location.hash = '#/tableauachats/negociations/dev/en-cours'; });
  await expect(titre(page)).toContainText('En cours');
  await expect(lignes(page).first()).toBeVisible();
  expect(await colonnes(page)).toEqual(TOUTES);
  await expect(ecran(page).locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveText('Tes colonnes n’ont pas pu être lues : voici les colonnes par défaut.');
});
