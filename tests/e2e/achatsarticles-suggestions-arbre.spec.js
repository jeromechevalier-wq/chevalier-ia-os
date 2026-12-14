// Les suggestions de l'IA dans l'arbre « Tous les articles » (brief du 14/12/2026) : un article interne PROPOSÉ (aucun article validé) est une ligne parent dépliable, ses articles
// fournisseurs dessous (texte atténué, « À valider », Accepter / Refuser) ; une suggestion d'un article interne déjà validé est rangée DANS son groupe (dessin du 06/12/2026).
// Un test par point (le nom commence par son numéro), une capture par point. Base simulée, articles et montants inventés ; ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-suggestions-arbre/', import.meta.url));
const capturer = (page, nom) => page.locator('.page-rapprochements').screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

/**
 * r1 « Planche sapin 27 » : a1 (10 €) et a2 (12 €) validés + a8 (9 €, suggestion de l'IA) ; r2 « Colle à bois » : a5 et a6, deux suggestions ;
 * r5 « Peinture façade » : a9 (40 €), a10 (44 €), a11 (38 €, le moins cher), trois suggestions, aucun article validé.
 */
const TABLES = ({ nomR5 = 'Peinture façade' } = {}) => {
  const t = DONNEES();
  const f = (id, fournisseur_id, designation, reference = null) => ({ id, fournisseur_id, reference, designation, unite: 'u', created_at: T0 });
  t.articles_fournisseur.push(f('a8', 'f3', 'Planche sapin brut 27 mm', 'MP27B'), f('a9', 'f1', 'Peinture façade blanche 10 L', 'PF10'), f('a10', 'f2', 'Peinture façade mate 10 L'), f('a11', 'f3', 'Peinture extérieure 10 L', 'PE10'));
  t.articles_reference.push({ id: 'r5', nom: nomR5, unite_reference: 'u', actif: true });
  const sugg = (a, r, c = 1) => ({ article_fournisseur_id: a, article_reference_id: r, coefficient: c, valide_le: null, valide_par: null, suggere_par_ia: true });
  t.rapprochements_articles.push(sugg('a8', 'r1'), sugg('a9', 'r5'), sugg('a10', 'r5'), sugg('a11', 'r5'));
  const ligne = (id, a, ht) => ({ id, article_fournisseur_id: a, quantite: 1, montant_ht: ht, facture_id: 'fa1' });
  t.lignes_facture.push(ligne('l8', 'a8', 9), ligne('l9', 'a9', 40), ligne('l10', 'a10', 44), ligne('l11', 'a11', 38));
  const carte = (id, ref, prix, moins = null, surcout = null) => ({ article_fournisseur_id: id, periode_mois: 12, article_reference_id: ref, article_moins_cher_id: moins, surcout_an: surcout, prix_dernier: prix });
  t.v_hausses_cartes = [carte('a1', 'r1', 10), carte('a2', 'r1', 12, 'a1', 247)];
  const poids = (id, ht, p) => ({ article_fournisseur_id: id, achete_ht_12_mois: ht, nb_factures_12_mois: ht ? 1 : 0, poids: p });
  t.v_td_articles_poids = [poids('a1', 1000, 'A'), poids('a2', 600, 'A'), poids('a5', 150, 'A'), poids('a6', 100, 'A'), poids('a8', 90, 'A'), poids('a9', 400, 'A'), poids('a10', 440, 'A'), poids('a11', 380, 'A')];
  return t;
};

async function ouvrir(page, { route = 'achatsarticles/liste', tables = TABLES(), ...options } = {}) {
  await page.setViewportSize({ width: 1180, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables, ...options });
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await expect(page.locator('.tableau-arbre, .etat-vide:not([hidden])').first()).toBeVisible();
}
const groupe = (page, id) => page.locator(`tr.ligne-association[data-association="${id}"]`);
const article = (page, id) => page.locator(`tr[data-article="${id}"]`);
const triangle = (page, id) => page.locator(`[data-deplier="${id}"]`);
const ordre = (page) => page.locator('.tableau-arbre tbody tr').evaluateAll((l) => l.map((t) => (t.classList.contains('ligne-association') ? `g:${t.dataset.association}` : `${t.dataset.parent ? 'e' : 'a'}:${t.dataset.article}`)));
const espaces = (t) => t.replace(/\s+/g, ' ').trim();

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('S1 le filtre « Suggestions IA à valider » montre les articles internes proposés en lignes parents, repliées, dépliables (pas une ligne à plat par article)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  expect((await ordre(page)).sort()).toEqual(['g:r1', 'g:r2', 'g:r5']); // 3 parents, pas 6 lignes à plat
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('6'); // le compteur compte toujours les articles fournisseurs
  await expect(triangle(page, 'r5')).toHaveAttribute('aria-expanded', 'false');
  await expect(groupe(page, 'r5').locator('td[data-libelle="Fournisseurs"]')).toHaveText('3 fournisseurs');
  // Aucun article validé : la seule pastille est « ✨ 3 suggestions » (pas de « Article interne · N » : rien n'est validé).
  await expect(groupe(page, 'r5').locator('.pastilles-ligne > button')).toHaveText(['3 suggestions']);
  await expect(article(page, 'a9')).toHaveCount(0);
  await triangle(page, 'r5').click();
  expect((await ordre(page)).filter((l) => l.startsWith('e:')).sort()).toEqual(['e:a10', 'e:a11', 'e:a9']);
  for (const id of ['a9', 'a10', 'a11']) {
    await expect(article(page, id)).toHaveClass(/ligne-suggestion/);
    await expect(article(page, id).locator('td[data-libelle="Rapprochement"]')).toContainText('À valider');
  }
  await capturer(page, 'S1-parent-deplie');
});

test('S2 le moins cher d’un article interne proposé est marqué « à valider » ; l’écart et le prix comptent la suggestion', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  expect(espaces(await groupe(page, 'r5').locator('[data-role="prix-association"]').innerText())).toBe('38,00 € – 44,00 € / unité');
  expect(espaces(await groupe(page, 'r5').locator('.texte-achete').innerText())).toBe('1 220,00 €');
  await triangle(page, 'r5').click();
  await expect(article(page, 'a11').locator('[data-role="moins-cher"]')).toHaveText('le moins cher');
  await expect(article(page, 'a11').locator('[data-role="moins-cher-a-valider"]')).toHaveText('à valider');
  await expect(article(page, 'a9').locator('[data-role="moins-cher"]')).toHaveCount(0);
  // Le surcoût n'est calculé par la base que pour les articles validés : « – ⓘ » avec la raison, jamais une case vide ni un faux chiffre.
  await expect(groupe(page, 'r5').locator('td.col-surcout [data-role="info"]')).toHaveAttribute('aria-label', /ne compare que les articles validés/);
  await expect(article(page, 'a9').locator('td.col-surcout [data-role="info"]')).toHaveAttribute('aria-label', /ne compare que les articles validés/);
  await capturer(page, 'S2-moins-cher-a-valider');
});

test('S3 un article interne validé garde ses articles et reçoit sa suggestion DANS son groupe : texte atténué, « À valider », Accepter / Refuser, prix et moins cher comptés', async ({ page }) => {
  await ouvrir(page);
  const r1 = groupe(page, 'r1');
  await expect(r1.locator('td[data-libelle="Fournisseurs"]')).toHaveText('3 fournisseurs');
  await expect(r1.locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(r1.locator('.pastille-suggestions')).toHaveText('1 suggestion');
  expect(espaces(await r1.locator('[data-role="prix-association"]').innerText())).toBe('9,00 € – 12,00 € / unité');
  await triangle(page, 'r1').click();
  const sousR1 = async () => { const o = await ordre(page); const i = o.indexOf('g:r1'); return o.slice(i + 1, i + 4).sort(); };
  expect(await sousR1()).toEqual(['e:a1', 'e:a2', 'e:a8']);
  await expect(article(page, 'a8')).toHaveClass(/ligne-suggestion/);
  await expect(article(page, 'a1')).not.toHaveClass(/ligne-suggestion/);
  await expect(article(page, 'a8').locator('[data-role="moins-cher-a-valider"]')).toHaveText('à valider');
  await expect(article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ })).toBeVisible();
  await expect(article(page, 'a8').getByRole('button', { name: /Refuser la suggestion/ })).toBeVisible();
  await expect(article(page, 'a1').getByRole('button', { name: /Accepter/ })).toHaveCount(0);
  // Les articles validés gardent le surcoût de la base (ce qui existait ne disparaît pas).
  await expect(article(page, 'a2').locator('[data-role="surcout-montant"]')).toContainText('250');
  await capturer(page, 'S3-groupe-mixte');
});

test('S4 le filtre « Suggestions IA à valider » montre le groupe mixte entier (articles validés grisés « hors filtre ») ; les compteurs restent ceux des articles fournisseurs', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  await expect(page.locator('[data-filtre="suggere"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-filtre="valide"] .filtre-rapide-nombre')).toHaveText('2');
  await triangle(page, 'r1').click();
  const o4 = await ordre(page); const i4 = o4.indexOf('g:r1');
  expect(o4.slice(i4 + 1, i4 + 4).sort()).toEqual(['e:a1', 'e:a2', 'e:a8']);
  await expect(article(page, 'a1').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a8').locator('[data-role="hors-filtre"]')).toHaveCount(0);
  await capturer(page, 'S4-filtre-suggestions');
});

test('S5 un clic sur l’article interne proposé ou sur sa pastille ouvre le rapprochement ; un clic sur une sous-ligne suggestion ouvre le même rapprochement (comme avant)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', ancienne: true });
  await groupe(page, 'r5').locator('.lien-ligne').click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
  await expect(page.locator('.dialogue-association')).toContainText('Peinture façade');
  await capturer(page, 'S5-clic-parent');
  await page.keyboard.press('Escape');
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await groupe(page, 'r5').locator('.pastilles-ligne > button').click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
  await page.keyboard.press('Escape');
  await triangle(page, 'r5').click();
  await article(page, 'a9').locator('.lien-ligne').click();
  await expect(page.locator('.dialogue-association')).toContainText('Peinture façade');
});

test('S6 cas vide : aucune suggestion, le filtre « Suggestions IA à valider » ne montre aucun parent et dit la phrase habituelle', async ({ page }) => {
  const tables = DONNEES();
  tables.rapprochements_articles = tables.rapprochements_articles.filter((r) => r.valide_le);
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', tables });
  await expect(page.locator('tr.ligne-association')).toHaveCount(0);
  await expect(page.locator('.page-rapprochements')).toContainText('Aucun article ne correspond à ta recherche ou à tes filtres.');
  await capturer(page, 'S6-cas-vide');
});

test('S7 nom proposé absent : « – ⓘ » avec la raison, la ligne reste là', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', tables: TABLES({ nomR5: '' }) });
  const nom = groupe(page, 'r5').locator('td[data-libelle="Article interne"]');
  await expect(nom).toContainText('–');
  await expect(nom.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Nom non renseigné/);
  await expect(triangle(page, 'r5')).toBeVisible();
  await capturer(page, 'S7-nom-absent');
});

test('S8 la recherche trouve un article interne proposé par un de ses articles et le garde entier ; le tri garde le groupe en un morceau', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('mate');
  await expect(triangle(page, 'r5')).toHaveAttribute('aria-expanded', 'true');
  const enfants = async () => { const o = await ordre(page); return { tete: o[0], suite: o.slice(1).sort() }; };
  expect(await enfants()).toEqual({ tete: 'g:r5', suite: ['e:a10', 'e:a11', 'e:a9'] });
  await expect(article(page, 'a9').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a10').locator('[data-role="hors-filtre"]')).toHaveCount(0);
  await page.locator('th[data-colonne="prix"] button.tri').click();
  expect(await enfants()).toEqual({ tete: 'g:r5', suite: ['e:a10', 'e:a11', 'e:a9'] }); // le groupe reste en un morceau
  await capturer(page, 'S8-recherche-et-tri');
});

test('Accepter une suggestion sur sa ligne : l’article devient validé, le groupe se met à jour (« Article interne · 3 »)', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ }).click();
  await expect(groupe(page, 'r1').locator('.pastille-rapprochement')).toHaveText('Article interne · 3');
  await expect(groupe(page, 'r1').locator('.pastille-suggestions')).toHaveCount(0);
  await expect(article(page, 'a8')).not.toHaveClass(/ligne-suggestion/);
});

test('Refuser une suggestion sur sa ligne : elle sort du groupe et redevient libre, avec le bandeau « Annuler »', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Refuser la suggestion/ }).click();
  await expect(groupe(page, 'r1').locator('td[data-libelle="Fournisseurs"]')).toHaveText('2 fournisseurs');
  await expect(groupe(page, 'r1').locator('.pastille-suggestions')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeVisible();
});

test('cas d’erreur : le serveur refuse « Accepter » : le message est dit, la ligne reste une suggestion', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée refuse la validation exprès' });
  await ouvrir(page, { refus: { valider_rapprochement: 'La base a refusé la demande.' } });
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ }).click();
  await expect(page.locator('p.erreur[role="alert"]:not([hidden])')).toContainText('refusé');
  await expect(article(page, 'a8')).toHaveClass(/ligne-suggestion/);
  await capturer(page, 'E-accepter-refuse');
});
