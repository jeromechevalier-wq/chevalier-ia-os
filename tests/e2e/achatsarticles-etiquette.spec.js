// LF-c (16/12/2026) : le crayon ✎ « Article » sur les lignes de la liste Articles. Un test par critère (C-1 à C-6 du brief LF), le nom commence par son numéro.
// La fenêtre reprend la rangée « Étiquette » du crayon d'une ligne de facture (LF-a) : case + pilule « Article », mêmes phrases. « Pas un article » s'écrit en base
// avec la valeur de stockage existante (jamais affichée). Réseau et porte SIMULÉS (_faux-base-articles.js) : jamais la vraie base. Ordinateur seulement.
// Captures dans tests/e2e/captures/achatsarticles-etiquette/ (non commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-etiquette/', import.meta.url));
async function capturer(page, info, nom) { await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); }
const ROUTE = 'achatsarticles/liste';
// Mots de stockage jamais montrés (mots entiers, lettres accentuées comprises).
const MOTS_CACHES = /(?<!\p{L})(frais|charges?)(?!\p{L})/iu;

async function ouvrirEcran(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
}
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const crayon = (page, id) => ligne(page, id).locator('[data-action="etiquette-article"]');
const fenetre = (page) => page.locator('.dialogue-etiquette-article');
const caseArticle = (page) => fenetre(page).locator('[data-role="saisie-etiquette"]');
const enregistrer = (page) => fenetre(page).locator('[data-action="enregistrer-etiquette"]');
const appelsNature = (page) => page.evaluate(() => window.__appels.filter((a) => a.action === 'suggestions_articles:choisir_nature').map((a) => `${a.article_id}:${a.nature}`));

test('C-1 chaque ligne d’article de fournisseur (simple ou dépliée) porte un crayon « Article » ; jamais sur un article interne, jamais de pilule dans la liste ; un clic n’ouvre pas la fiche et ne coche pas la ligne', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await expect(page.locator('tr[data-article] [data-action="etiquette-article"]')).toHaveCount(7);
  for (const id of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']) await expect(crayon(page, id)).toHaveCount(1);
  // Ligne dépliée sous un article interne (a1) et ligne simple (a3) : le crayon est dans la case « Article fournisseur ».
  await expect(ligne(page, 'a1').locator('td[data-libelle="Article fournisseur"] [data-action="etiquette-article"]')).toHaveCount(1);
  await expect(crayon(page, 'a3')).toHaveAttribute('aria-label', 'Étiquette « Article » : Vis inox 4x40 boîte');
  await expect(page.locator('tr.ligne-association [data-action="etiquette-article"]')).toHaveCount(0);
  await expect(page.locator('.tableau-articles [data-role="etiquette-article"], .tableau-articles .etiquette-article')).toHaveCount(0); // décision n° 3 du 16/12 : pas de pilule dans la liste
  await capturer(page, info, 'C1-liste-crayons');
  await crayon(page, 'a3').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(page.locator('.dialogue-association')).toHaveCount(0); // la fiche ne s'ouvre pas
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(ligne(page, 'a3').locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(ligne(page, 'a3')).not.toHaveClass(/ligne-cochee/);
  expect(await appelsNature(page)).toEqual([]); // rien n'est envoyé
});

test('C-2 la fenêtre « Étiquette de l’article » : désignation, vrai nom du fournisseur (complet au survol), case cochée + pilule « Article », phrase commune, « Annuler » et « Enregistrer » (grisé tant que rien ne change)', async ({ page }) => {
  await ouvrirEcran(page);
  await crayon(page, 'a3').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Étiquette de l’article' })).toBeVisible();
  await expect(fenetre(page).locator('[data-role="designation-etiquette"]')).toHaveText('Vis inox 4x40 boîte');
  await expect(fenetre(page).locator('[data-role="fournisseur-etiquette"]')).toHaveText('Bois du Sud');
  await expect(fenetre(page).locator('[data-role="fournisseur-etiquette"]')).toHaveAttribute('title', 'Bois du Sud');
  await expect(caseArticle(page)).toBeChecked();
  await expect(caseArticle(page)).toBeEnabled();
  await expect(fenetre(page).locator('.corr-etiquette-case .etiquette-article')).toHaveText('Article');
  await expect(fenetre(page).locator('[data-role="etiquette-portee"]')).toHaveText('Le choix vaut pour cette ligne sur toutes les factures de ce fournisseur.');
  await expect(fenetre(page).getByRole('button', { name: 'Annuler' })).toBeVisible();
  await expect(enregistrer(page)).toHaveText('Enregistrer');
  await expect(enregistrer(page)).toBeDisabled();
});

test('C-3 décochée + « Enregistrer » : UN appel, la ligne quitte la liste et le compteur ; « Annuler » du message remet l’étiquette et la ligne ; case inchangée : rien n’est envoyé', async ({ page }, info) => {
  await ouvrirEcran(page);
  const aRapprocher = page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre');
  const menu = page.locator('.menu-entree[data-chemin="achatsarticles/liste/suggestions"]');
  await expect(page.locator('.compteur-liste')).toContainText('7 articles');
  await expect(aRapprocher).toHaveText('3');
  await expect(menu).toHaveAttribute('data-compteur', '2');
  await crayon(page, 'a3').click();
  await caseArticle(page).uncheck();
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, info, 'C3-fenetre-decochee');
  // Recochée : retour à l'état d'avant, rien à enregistrer.
  await caseArticle(page).check();
  await expect(enregistrer(page)).toBeDisabled();
  await caseArticle(page).uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsNature(page)).toEqual(['a3:frais']);
  await expect(ligne(page, 'a3')).toHaveCount(0);
  await expect(page.locator('.compteur-liste')).toContainText('6 articles');
  await expect(aRapprocher).toHaveText('2');
  await expect(menu).toHaveAttribute('data-compteur', '2'); // le compteur du menu compte les suggestions : un article libre retiré ne le change pas
  await expect(page.locator('#toasts')).toContainText('Étiquette « Article » retirée : cet article quitte la liste. Il reste sur ses factures.');
  expect(await page.locator('#toasts').innerText()).not.toMatch(MOTS_CACHES);
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(ligne(page, 'a3')).toHaveCount(1);
  await expect(page.locator('.compteur-liste')).toContainText('7 articles');
  await expect(aRapprocher).toHaveText('3');
  await expect(menu).toHaveAttribute('data-compteur', '2');
  expect(await appelsNature(page)).toEqual(['a3:frais', 'a3:article']);
  // Entrée dans la fenêtre sans rien changer : rien n'est envoyé.
  await crayon(page, 'a4').click();
  await caseArticle(page).press('Enter');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  expect(await appelsNature(page)).toEqual(['a3:frais', 'a3:article']);
});

test('C-4 article rangé dans un article interne (validé) : case cochée grisée avec la phrase commune', async ({ page }, info) => {
  await ouvrirEcran(page);
  await crayon(page, 'a1').click();
  await expect(caseArticle(page)).toBeChecked();
  await expect(caseArticle(page)).toBeDisabled();
  await expect(fenetre(page).locator('[data-role="etiquette-rapprochee"]')).toHaveText('Cet article est rapproché de « Planche sapin 27 » : défais d’abord ce rapprochement, puis retire l’étiquette.');
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, info, 'C4-fenetre-grisee-rapproche');
});

test('C-4 article en suggestion de l’IA : case cochée grisée avec la même phrase ; un article rapproché SANS l’étiquette reste cochable et dit pourquoi', async ({ page }) => {
  const t = DONNEES();
  t.v_articles_nature = [{ article_fournisseur_id: 'a2', nature: 'frais', origine: 'regle', raison: 'libellé de frais : « port »' }];
  await ouvrirEcran(page, { tables: t });
  await crayon(page, 'a5').click();
  await expect(caseArticle(page)).toBeDisabled();
  await expect(fenetre(page).locator('[data-role="etiquette-rapprochee"]')).toHaveText('Cet article est rapproché de « Colle à bois » : défais d’abord ce rapprochement, puis retire l’étiquette.');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  // a2 est rapproché (validé) mais sans l'étiquette : il reste listé, la case est décochée et cochable, la raison de la règle se lit sans les mots de stockage.
  await crayon(page, 'a2').click();
  await expect(caseArticle(page)).not.toBeChecked();
  await expect(caseArticle(page)).toBeEnabled();
  await expect(fenetre(page).locator('[data-role="raison-sans-etiquette"]')).toHaveText('Pas un article d’après le tri automatique : la désignation commence par « port ».');
  expect(await fenetre(page).innerText()).not.toMatch(MOTS_CACHES);
  await caseArticle(page).check();
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsNature(page)).toEqual(['a2:article']);
  await expect(page.locator('#toasts')).toContainText('Étiquette « Article » posée.');
  await expect(ligne(page, 'a2')).toHaveCount(1);
});

test('C-5 refus de la porte : phrase rouge dans la fenêtre, qui reste ouverte, la ligne reste listée ; base sans les étiquettes : crayon grisé avec sa bulle', async ({ page }) => {
  await ouvrirEcran(page, { refus: { choisir_nature: 'Seule une personne peut faire ce choix.' } });
  await crayon(page, 'a3').click();
  await caseArticle(page).uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[role="alert"][data-erreur="etiquette"]')).toHaveText('Seule une personne peut faire ce choix.');
  await expect(fenetre(page)).toBeVisible();
  await expect(caseArticle(page)).not.toBeChecked(); // la saisie est gardée
  await expect(enregistrer(page)).toBeEnabled();
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(ligne(page, 'a3')).toHaveCount(1);
  await expect(page.locator('.compteur-liste')).toContainText('7 articles');
});

test('C-5 base dont les étiquettes ne se lisent pas : crayon grisé, bulle « Pas encore possible avec cette base. », aucune fenêtre', async ({ page }) => {
  const t = DONNEES();
  delete t.v_articles_nature; // la vue n'existe pas (base sans 090, ou Supabase)
  await ouvrirEcran(page, { tables: t });
  await expect(crayon(page, 'a3')).toHaveAttribute('data-role', 'crayon-grise');
  await crayon(page, 'a3').click();
  await expect(crayon(page, 'a3').locator('.bulle-info')).toHaveText('Pas encore possible avec cette base.');
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
});

test('C-6 rien d’autre ne bouge : case à cocher, clic de ligne, le nom ne déborde pas de sa case, aucun mot de stockage', async ({ page }) => {
  await ouvrirEcran(page);
  await ligne(page, 'a3').locator('input[type="checkbox"]').check();
  await expect(ligne(page, 'a3')).toHaveClass(/ligne-cochee/);
  await ligne(page, 'a3').locator('input[type="checkbox"]').uncheck();
  // La désignation ne passe pas sous le crayon : la case du nom ne déborde pas.
  for (const id of ['a1', 'a3', 'a6']) {
    const deborde = await ligne(page, id).locator('td[data-libelle="Article fournisseur"]').evaluate((td) => td.scrollWidth > td.clientWidth + 1);
    expect(deborde).toBe(false);
  }
  expect(await page.locator('main').innerText()).not.toMatch(MOTS_CACHES);
  await ligne(page, 'a3').locator('td[data-libelle="Fournisseur"]').click();
  await expect(page.locator('.dialogue-association')).toBeVisible(); // le clic de ligne ouvre toujours la fiche
  await expect(fenetre(page)).toHaveCount(0);
});

test('C-4 « sans équivalent » (un seul article validé) et suggestion SEULE de l’IA (non validée, sur un article interne) : case cochée grisée, avec le nom de l’article interne', async ({ page }) => {
  const t = DONNEES();
  t.articles_reference.push({ id: 'r3', nom: 'Pointe interne', unite_reference: 'kg', actif: true }, { id: 'r4', nom: 'Vis interne', unite_reference: 'u', actif: true });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a7', article_reference_id: 'r3', coefficient: 1, valide_le: '2026-03-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a4', article_reference_id: 'r4', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
  await ouvrirEcran(page, { tables: t });
  for (const [id, nom] of [['a7', 'Pointe interne'], ['a4', 'Vis interne']]) {
    await crayon(page, id).click();
    await expect(caseArticle(page)).toBeChecked();
    await expect(caseArticle(page)).toBeDisabled();
    await expect(fenetre(page).locator('[data-role="etiquette-rapprochee"]')).toHaveText(`Cet article est rapproché de « ${nom} » : défais d’abord ce rapprochement, puis retire l’étiquette.`);
    await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  }
  expect(await appelsNature(page)).toEqual([]);
});

test('C-3 « Annuler » refusé après un retrait : l’erreur est dite ET « Annuler » est reproposé ; le second essai remet la ligne', async ({ page }) => {
  await ouvrirEcran(page);
  await crayon(page, 'a3').click();
  await caseArticle(page).uncheck();
  await enregistrer(page).click();
  await expect(ligne(page, 'a3')).toHaveCount(0);
  await page.evaluate(() => { window.__base.etat.refus.choisir_nature = 'Seule une personne peut faire ce choix.'; });
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(page.locator('p.erreur[role="alert"]', { hasText: 'n’a pas pu être remise' })).toHaveText('L’étiquette « Article » n’a pas pu être remise. Seule une personne peut faire ce choix.');
  await expect(page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' })).toHaveCount(1);
  await expect(ligne(page, 'a3')).toHaveCount(0);
  await page.evaluate(() => { delete window.__base.etat.refus.choisir_nature; });
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(ligne(page, 'a3')).toHaveCount(1);
  expect(await appelsNature(page)).toEqual(['a3:frais', 'a3:article', 'a3:article']);
});
