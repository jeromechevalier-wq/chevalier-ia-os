// PR P8 (vues, listes et onglets) : bouton « Colonnes » et « Enregistrer comme nouvelle vue » sur la page à vues de « Prix et hausses ». L'interrupteur livré reste éteint : la page à vues
// s'essaie par #/tableauachats/tableau/hausses/dev/<vue> (aucun crochet posé ici). Un test par critère (P8.19 et P8.20), ordinateur seulement, UNE capture par critère dans
// captures/hausses-colonnes/ (non commitées). Faux réseau : _faux-reseau-hausses-vues.js et la fausse porte des préférences. Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase } from './_faux-reseau-hausses-vues.js';
import { appelsPreferences, lignesPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/hausses-colonnes/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const lignes = (page) => prix(page).locator('tr[data-groupe]');
const entetes = (page) => prix(page).locator('table.ta-prix-tableau thead th > button:not(.bouton-info)').evaluateAll((ths) => ths.map((th) => th.textContent.replace(/[ ▲▼]/g, '').trim()));
const boutonVue = (page) => prix(page).locator('[data-action="ouvrir-vues"]');
const boutonColonnes = (page) => prix(page).locator('[data-action="colonnes"]');
const fenetre = (page) => page.getByRole('dialog');
const menuVues = (page) => page.locator('#menu-vues');
const phrase = (page) => prix(page).locator('[data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const pastilleHausses = (page) => prix(page).locator('button.filtre-rapide[data-filtre="hausses"]');
const TOUTES = ['Articleinterne', 'Dépense', 'Moinscher', 'Pluscher', 'Écart', 'Var.', 'État'];

async function ouvrir(page, route, modes = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, modes);
  await connecter(page, undefined, { route });
  await expect(prix(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('P8.19 Prix et hausses (page à vues) : « Colonnes » cache et déplace les colonnes du tableau ; une vue enregistrée garde la pastille allumée, le tri et les colonnes et se rouvre par « Mes vues »', { tag: '@smoke' }, async ({ page }) => {
  await ouvrir(page, 'tableauachats/tableau/hausses/dev/tous');
  await expect(phrase(page)).toBeVisible();
  expect(await entetes(page)).toEqual(TOUTES);
  const total = await lignes(page).count();
  await boutonColonnes(page).click();
  await expect(fenetre(page).getByRole('checkbox')).toHaveCount(7);
  await expect(fenetre(page).locator('li[data-colonne="nom"] input')).toBeDisabled(); // « Article interne », le nom de la chose
  await fenetre(page).locator('li[data-colonne="variation_pct"] input').uncheck();
  await fenetre(page).locator('li[data-colonne="etat_rang"]').getByRole('button', { name: 'Monter la colonne : État' }).click();
  await fenetre(page).locator('li[data-colonne="etat_rang"]').getByRole('button', { name: 'Monter la colonne : État' }).click();
  await capture(page, 'P8.19-fenetre-colonnes');
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  const choisies = ['Articleinterne', 'Dépense', 'Moinscher', 'Pluscher', 'État', 'Écart'];
  await expect.poll(() => entetes(page)).toEqual(choisies);
  await expect(lignes(page)).toHaveCount(total);
  await expect(lignes(page).first().locator('td')).toHaveCount(6);
  await expect.poll(async () => (await appelsPreferences(page)).filter((a) => a.fonction === 'enregistrer_preference_personne').length).toBe(1);
  const ids = ['nom', 'depense', 'prix_min', 'prix_max', 'etat_rang', 'ecart_pct'];
  expect((await lignesPreferences(page))[0]).toMatchObject({ genre: 'colonnes', type_liste: 'hausse', cle: 'defaut', contenu: { parVue: { tous: { colonnes: ids } } } });
  // la pastille « Hausses seulement » et un tri, puis « + Enregistrer comme nouvelle vue… »
  await pastilleHausses(page).click();
  await expect(pastilleHausses(page)).toHaveAttribute('aria-pressed', 'true');
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click();
  const phraseVoulue = await texteDe(phrase(page));
  expect(phraseVoulue).toContain('+ ton filtre : Hausses seulement');
  expect(phraseVoulue).toContain('trié par Écart');
  const nombre = await lignes(page).count();
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await fenetre(page).getByLabel('Nom de la vue').fill('Mes hausses');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(boutonVue(page)).toContainText('Mes hausses');
  const vue = (await lignesPreferences(page)).find((l) => l.genre === 'vue');
  expect(vue).toMatchObject({ type_liste: 'hausse', cle: 'Mes hausses', contenu: { etat: { vue: 'tous', recherche: '', page: 0, ligneOuverte: null, tri: { critere: 'ecart_pct' }, filtresAjoutes: { hausses: true } }, colonnes: ids } });
  // une vue fournie éteint la pastille ; la vue de la personne la rallume, avec son tri et ses colonnes
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Tous les prix', exact: true }).click();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  await expect(pastilleHausses(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(lignes(page)).toHaveCount(total);
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies', 'Mes vues']);
  await capture(page, 'P8.19-mes-vues');
  await menuVues(page).getByRole('menuitem', { name: 'Mes hausses', exact: true }).click();
  await expect(boutonVue(page)).toContainText('Mes hausses');
  await expect(pastilleHausses(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await texteDe(phrase(page))).toBe(phraseVoulue);
  await expect(lignes(page)).toHaveCount(nombre);
  expect(await entetes(page)).toEqual(choisies);
  expect(await page.evaluate(() => location.hash)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=desc&hausses=oui'); // la vue fournie de départ (adresse canonique : « dev/ » est remplacé, interrupteur allumé) ; depuis AM3b, le tri et la pastille sont dans l'adresse
});

test('P8.20 Prix et hausses, interrupteur éteint : l’ancienne page ne change pas (ni « Colonnes », ni « Vue ▾ », aucun appel aux préférences) ; préférences en panne sur la page à vues = ⓘ et tableau utilisable', async ({ page }) => {
  await page.addInitScript(() => { window.__haussesAncienne = true; }); // interrupteur allumé (05/12) : le crochet rejoue l'ancienne page
  await ouvrir(page, 'tableauachats/tableau/hausses');
  await expect(prix(page).locator('[data-role="resume"]')).toContainText('lignes sur la sélection');
  await expect(boutonColonnes(page)).toHaveCount(0);
  await expect(boutonVue(page)).toHaveCount(0);
  expect(await entetes(page)).toEqual(TOUTES);
  expect(await appelsPreferences(page)).toEqual([]);
  await capture(page, 'P8.20-ancienne-page');
  // la page à vues, porte des préférences en panne : colonnes par défaut, ⓘ à côté du bouton, le tableau marche
  await page.evaluate(() => { window.__haussesAncienne = false; window.__fauxPreferences.panne = 'tout'; location.hash = '#/tableauachats/tableau/hausses/dev/tous'; });
  await expect(boutonVue(page)).toContainText('Tous les prix');
  await expect(lignes(page).first()).toBeVisible();
  expect(await entetes(page)).toEqual(TOUTES);
  await expect(prix(page).locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveText('Tes colonnes n’ont pas pu être lues : voici les colonnes par défaut.');
});

// ── Correctif de la relecture de la PR 950 ──
test('P8.25 Prix et hausses : cacher la colonne du tri en cours affiche un avertissement dans la fenêtre « Colonnes » ; la recocher l’enlève ; le tri continue de s’appliquer', async ({ page }) => {
  await ouvrir(page, 'tableauachats/tableau/hausses/dev/tous');
  await prix(page).locator('thead th button', { hasText: 'Var.' }).click();
  await expect(phrase(page)).toContainText('trié par Var.');
  const ordre = await lignes(page).evaluateAll((els) => els.map((e) => e.dataset.groupe));
  await boutonColonnes(page).click();
  const avis = fenetre(page).locator('[data-role="colonnes-avis"]');
  await expect(avis).toBeHidden(); // rien tant que la colonne du tri est affichée
  await fenetre(page).locator('li[data-colonne="depense"] input').uncheck();
  await expect(avis).toBeHidden(); // une autre colonne cachée : pas d'avertissement
  await fenetre(page).locator('li[data-colonne="variation_pct"] input').uncheck();
  await expect(avis).toHaveText('Le tri porte sur une colonne cachée (« Var. ») : il continue de s’appliquer.');
  await capture(page, 'P8.25-tri-colonne-cachee');
  await fenetre(page).locator('li[data-colonne="variation_pct"] input').check();
  await expect(avis).toBeHidden();
  await fenetre(page).locator('li[data-colonne="variation_pct"] input').uncheck();
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Moinscher', 'Pluscher', 'Écart', 'État']);
  await expect(phrase(page)).toContainText('trié par Var.'); // la phrase le dit toujours
  expect(await lignes(page).evaluateAll((els) => els.map((e) => e.dataset.groupe))).toEqual(ordre);
});
