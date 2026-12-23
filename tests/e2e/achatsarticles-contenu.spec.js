// PR C3-2b (15/12/2026) : le CONTENU remplace le coefficient à l'écran ; « Prix payé » et « Prix au … » côte à côte dès qu'un contenu n'est pas 1.
// Un test par critère (le nom commence par son numéro C3b.x ; C3b.4, C3b.6 et C3b.11 sont dans tests/achatsarticles-contenu.test.js), ordinateur seulement,
// UNE capture par point d'écran dans captures/achatsarticles-contenu/ (non commitées). Fausse base : _faux-base-articles.js. Noms inventés, aucun prénom ; exemples à 100 €.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { AVANT, libelleCout } from './_couts-hausses.js';
import { DONNEES, FICHE, T0, installerFausseBase } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-contenu/', import.meta.url));
const capture = (page, nom, hauteur = 800) => page.screenshot({ path: `${DOSSIER}${nom}-ordinateur.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: hauteur } });

const FICHE_AR = '[data-role="onglet-article"]';
const appels = (page) => page.evaluate(() => window.__appels.filter((a) => a.voie === 'porte').map(({ voie, ...a }) => a));
const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const prix = (ligneId, articleId, montant, coef) => ({ ligne_id: ligneId, article_fournisseur_id: articleId, date_prix: jour(10), fournisseur: 'Fournisseur', nom_agence: null, ville: null, unite: 'u', quantite: 1, montant_ht: montant, unite_reference: 'm2', prix_unite_reference: coef > 0 ? montant * coef : null });

/** r3 « Plaque de toit » (unité m²) : a8, a9, a10 validés, payés 100 €, 104 € et 108 € la plaque ; `coefs` : le coefficient de chaque lien (1 par défaut). */
const TABLES = (coefs = {}) => {
  const t = DONNEES();
  const art = (id, f, designation) => ({ id, fournisseur_id: f, reference: null, designation, unite: 'u', created_at: T0 });
  t.articles_fournisseur = [art('a8', 'f1', 'Plaque ondulée 1'), art('a9', 'f3', 'Plaque ondulée 2'), art('a10', 'f2', 'Plaque ondulée 3')];
  t.articles_reference = [{ id: 'r3', nom: 'Plaque de toit', unite_reference: 'm2', actif: true }];
  const k = (id) => (Object.hasOwn(coefs, id) ? coefs[id] : 1);
  t.rapprochements_articles = ['a8', 'a9', 'a10'].map((id) => ({ article_fournisseur_id: id, article_reference_id: 'r3', coefficient: k(id), valide_le: T0, valide_par: 'Essai', suggere_par_ia: false }));
  t.suggestions_refusees = [];
  t.lignes_facture = [];
  t.v_td_prix_lignes = [prix('p8', 'a8', 100, k('a8')), prix('p9', 'a9', 104, k('a9')), prix('p10', 'a10', 108, k('a10'))];
  for (const v of ['v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_td_articles_poids']) t[v] = [];
  t.v_reglages_achats = [{ periode_mois: 12 }];
  t.notes_articles_reference = [];
  return t;
};

async function demarrer(page, { route = 'achatsarticles/article/r3', tables = TABLES(), ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, { ancienne: false, tables, ...options });
  await connecter(page, undefined, { route });
}
const fiche = (page) => page.locator(FICHE_AR);
const entetes = (page) => fiche(page).locator('[data-role="tableau-comparaison"] thead th').allInnerTexts();
const rangee = (page, id) => fiche(page).locator(`[data-role="tableau-comparaison"] tr[data-membre="${id}"]`);
const fenetre = (page) => page.locator('.dialogue-association');
const entetesVisibles = (page) => fenetre(page).locator('thead th:visible').allInnerTexts();

test('C3b.1 contenu 1 partout : une seule colonne « Dernier prix », la colonne Contenu « 1 m² » avec son ✎, le reste comme avant', async ({ page }) => {
  await demarrer(page);
  await expect(rangee(page, 'a8').locator('[data-role="contenu-valeur"]')).toHaveText('1 m²');
  expect(await entetes(page)).toEqual(['Fournisseur', 'Désignation', 'Dernier prix', 'Contenu', 'Écart', 'Dépensé 12 mois', libelleCout(AVANT)]);
  await expect(fiche(page).locator('[data-action="modifier-contenu"]')).toHaveCount(3);
  await expect(fiche(page).locator('[data-role="prix-paye"]')).toHaveCount(0);
  await expect(rangee(page, 'a8')).toContainText('100,00 € / m²');
  await capture(page, 'C3b-1-un-prix');
});

test('C3b.2 contenu tapé 1,59 : la confirmation (deux phrases exactes), coefficient 0.628931 envoyé ; après relecture « Prix payé », « 1,59 m² », « Prix au m² » en gras', async ({ page }) => {
  await demarrer(page);
  await rangee(page, 'a8').locator('[data-action="modifier-contenu"]').click();
  const champ = fiche(page).locator('[data-champ="contenu"]');
  await expect(champ).toHaveValue('1');
  await champ.fill('1,59');
  await champ.press('Enter');
  const conf = page.locator('[data-role="confirmation-contenu"]');
  await expect(conf.locator('p')).toHaveText(['Ça change les prix de tout l’historique de cet article.', 'La décision de hausse de cet article sera à reprendre.']);
  await page.getByRole('button', { name: 'Oui, changer le contenu' }).click();
  await expect(conf).toHaveCount(0);
  await expect.poll(async () => (await appels(page)).filter((a) => a.action === 'valider_rapprochement')).toEqual([{ action: 'valider_rapprochement', article_fournisseur_id: 'a8', article_reference_id: 'r3', coefficient: 0.628931 }]);
  await expect(rangee(page, 'a8').locator('[data-role="contenu-valeur"]')).toHaveText('1,59 m²');
  await expect(fiche(page).locator('[data-role="tableau-comparaison"] thead th')).toHaveText(['Fournisseur', 'Désignation', 'Prix payé', 'Contenu', 'Prix au m²', 'Écart', 'Dépensé 12 mois', libelleCout(AVANT)]); // après la relecture
  await expect(rangee(page, 'a8').locator('[data-role="prix-paye"]')).toContainText('100,00 € / unité');
  await expect(rangee(page, 'a8').locator('[data-role="prix-ramene"]')).toContainText('62,89 €'); // 100 € × 0,628931
  await expect(rangee(page, 'a8')).toHaveAttribute('data-moins-cher', '1'); // l'écart se calcule sur le prix ramené
  await expect(fiche(page).locator('[data-role="bloc-comparaison"] .bouton-info').first()).toHaveAttribute('aria-label', /Prix payé : le prix écrit sur la facture\. Prix au m² : le prix payé divisé par le contenu\./);
  await capture(page, 'C3b-2-deux-prix');
});

test('C3b.3 ouvrir le crayon et enregistrer sans rien toucher : aucun appel (fiche ET fenêtre « Groupe »)', async ({ page }) => {
  await demarrer(page, { tables: TABLES({ a9: 0.472 }) });
  await rangee(page, 'a9').locator('[data-action="modifier-contenu"]').click();
  await expect(fiche(page).locator('[data-champ="contenu"]')).toHaveValue('2,1186');
  await fiche(page).locator('[data-action="enregistrer-contenu"]').click();
  await expect(fiche(page).locator('[data-champ="contenu"]')).toHaveCount(0);
  await rangee(page, 'a9').locator('[data-action="modifier-contenu"]').click();
  await fiche(page).locator('[data-champ="contenu"]').press('Enter');
  await expect(fiche(page).locator('[data-champ="contenu"]')).toHaveCount(0);
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  const champ = fenetre(page).locator('tr[data-article="a9"] [data-role="assoc-coef"]');
  await expect(champ).toHaveValue('2,1186');
  await champ.fill('2,1186'); // retapé tel quel : le coefficient d'origine, rien à enregistrer
  await expect(fenetre(page).locator('[data-role="assoc-rien"]')).toBeVisible();
  await expect(page.locator('[data-action="assoc-enregistrer"]')).toBeDisabled();
  expect(await appels(page)).toEqual([]);
});

test('C3b.12 crayon du contenu : le lien a changé ailleurs avant l’écriture : rien n’est écrit, le message le dit, la fiche se relit ; une fraction « 35/25 » est acceptée', async ({ page }) => {
  await demarrer(page);
  await rangee(page, 'a8').locator('[data-action="modifier-contenu"]').click();
  const champ = fiche(page).locator('[data-champ="contenu"]');
  await champ.fill('35/25');
  await champ.press('Enter');
  await expect(page.locator('[data-role="confirmation-contenu"]')).toBeVisible();
  await page.evaluate(() => { window.__base.tables.rapprochements_articles.find((x) => x.article_fournisseur_id === 'a8').coefficient = 0.5; }); // quelqu'un d'autre l'a changé
  await page.getByRole('button', { name: 'Oui, changer le contenu' }).click();
  await expect(fiche(page).locator('[data-erreur="contenu"]')).toHaveText('Cet article a changé depuis l’ouverture de la fiche (quelqu’un d’autre l’a modifié). Rien n’a été enregistré : la fiche se relit, vérifie le contenu puis recommence.');
  expect((await appels(page)).filter((a) => a.action === 'valider_rapprochement')).toEqual([]);
  await fiche(page).locator('[data-action="annuler-contenu"]').click();
  await expect(rangee(page, 'a8').locator('[data-role="contenu-valeur"]')).toHaveText('2 m²'); // la fiche relue montre le contenu d'ailleurs
});

test('C3b.5 saisie invalide (0, -2, « abc », vide, 1e7) : le message exact, rien n’est envoyé', async ({ page }) => {
  await demarrer(page);
  await rangee(page, 'a8').locator('[data-action="modifier-contenu"]').click();
  const champ = fiche(page).locator('[data-champ="contenu"]');
  for (const t of ['0', '-2', 'abc', '', '1e7']) {
    await champ.fill(t);
    await champ.press('Enter');
    await expect(fiche(page).locator('[data-erreur="contenu"]')).toHaveText('Indique un nombre plus grand que 0 (par exemple 1,59).');
  }
  await capture(page, 'C3b-5-saisie-invalide');
  await champ.press('Escape');
  await expect(champ).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
  // La fenêtre « Groupe » : la même phrase sous le champ, « Enregistrer » grisé.
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  await fenetre(page).locator('tr[data-article="a8"] [data-role="assoc-coef"]').fill('abc');
  await expect(fenetre(page).locator('tr[data-article="a8"] .dg-erreur-coef')).toHaveText('Indique un nombre plus grand que 0 (par exemple 1,59).');
  await expect(page.locator('[data-action="assoc-enregistrer"]')).toBeDisabled();
});

test('C3b.7 contenu inconnu (faux membre) : « – ⓘ » dans le contenu, et le prix ramené de la ligne, bulle exacte, ligne gardée ; les autres se comparent', async ({ page }) => {
  await demarrer(page, { tables: TABLES({ a10: null }) });
  const r = rangee(page, 'a10');
  await expect(r).toBeVisible();
  await expect(r.locator('[data-role="contenu"] [data-role="info"]')).toHaveAttribute('aria-label', /Contenu inconnu : indique-le avec le crayon\./);
  const inconnus = await r.locator('[data-role="info"]').evaluateAll((els) => els.filter((e) => /Contenu inconnu : indique-le avec le crayon\./.test(e.getAttribute('aria-label') ?? '')).length);
  expect(inconnus).toBe(2); // le coût de la hausse compare l'article à son propre prix : il ne dépend pas du contenu (23/12/2026)
  await expect(r.locator('td').last()).toHaveText(/–/);
  await expect(rangee(page, 'a8')).toHaveAttribute('data-moins-cher', '1');
  await expect(rangee(page, 'a9').locator('[data-role="ecart"]')).toContainText('+4,0 %');
  await capture(page, 'C3b-7-contenu-inconnu');
});

test('C3b.8 fenêtre « Groupe » : colonne « Contenu » (mêmes attributs de test), contenu du lien en cours, envoi juste ; un contenu non touché n’est pas renvoyé', async ({ page }) => {
  await demarrer(page, { tables: TABLES({ a8: 0.628 }) });
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  await expect(fenetre(page).locator('th.dg-col-coef')).toHaveText('Contenu');
  await expect(fenetre(page).locator('tr[data-article="a8"] [data-role="assoc-coef"]')).toHaveValue('1,5924');
  await expect(fenetre(page).locator('tr[data-article="a9"] [data-role="assoc-coef"]')).toHaveValue('1');
  expect(await entetesVisibles(page)).toEqual(['Garder', 'Fournisseur', 'Désignation', 'Prix payé', 'Prix au m²', 'Écart', 'Dépensé 12 mois', 'Surcoût sur un an', 'Contenu']);
  await fenetre(page).locator('tr[data-article="a9"] [data-role="assoc-coef"]').fill('2');
  expect(await fenetre(page).locator('table').first().evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth + 1)).toBe(true); // la colonne « Contenu » se voit sans défiler
  await capture(page, 'C3b-8-fenetre-contenu');
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(fenetre(page).locator('.avertissement-fort')).toBeVisible();
  await page.waitForTimeout(500);
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  const valides = (await appels(page)).filter((a) => a.action === 'valider_rapprochement').map((a) => [a.article_fournisseur_id, a.coefficient]);
  expect(valides).toEqual([['a9', 0.5]]);
});

test('C3b.9 colonnes exactes : fenêtre « Groupe » avec un seul prix', async ({ page }) => {
  await demarrer(page);
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  await expect(fenetre(page).locator('th.dg-col-coef')).toHaveText('Contenu');
  expect(await entetesVisibles(page)).toEqual(['Garder', 'Fournisseur', 'Désignation', 'Dernier prix', 'Écart', 'Dépensé 12 mois', 'Surcoût sur un an', 'Contenu']);
  const largeur = await fenetre(page).locator('table').first().evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth + 1);
  expect(largeur).toBe(true);
});

test('C3b.10 article lu : « <nom> · contient 1,5924 m² » (plus de « coef »)', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r3/a8', tables: TABLES({ a8: 0.628 }) });
  const ligneInterne = page.locator('[data-role="onglet-article-lu"] [data-ligne="article-interne"]');
  await expect(ligneInterne).toContainText('Plaque de toit · contient 1,5924 m²');
  await expect(ligneInterne).not.toContainText('coef');
  await capture(page, 'C3b-10-article-lu');
});
