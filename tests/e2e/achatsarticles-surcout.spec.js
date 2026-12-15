// Colonne « Surcoût sur un an » de « Tous les articles » (#/achatsarticles/liste). Un test par point (le nom commence par son numéro), une capture par point.
//  SU1 la colonne : « … » pendant la lecture, « 0 € » pour le moins cher, « ≈ 250 € » pour l'article en trop ; la liste s'affiche avant ; l'ordre d'avant ne change pas tant qu'on ne clique pas ;
//  SU2 tri par l'en-tête (plus grand d'abord, puis l'inverse), les valeurs absentes toujours en dernier ; SU3 donnée manquante : « – ⓘ » et sa raison (article non rapproché, article groupé sans chiffre), aucune ligne ne disparaît ;
//  SU4 lecture en échec : « – ⓘ » partout, bouton « Réessayer » qui relit ; SU5 vue « Rapprochés » : le total du groupe, l'ordre réel de deux groupes ; SU6 le fichier exporté ;
//  SU7 prix égaux : « 0 € » pour les deux articles et pour le groupe ; SU8 rapprocher puis enregistrer : les surcoûts sont relus sans recharger, sans « … » partout.
// Réseau SIMULÉ (fausse base du dossier e2e), aucun appel réel. Articles et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles/', import.meta.url));
async function capturer(page, info, nom) { await page.screenshot({ path: `${DOSSIER}SU-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); }
const ROUTE = 'achatsarticles/liste';
const espaces = (t) => t.replace(/[\s ]/g, ' ');

/**
 * Groupe r1 : a1 (Bois du Sud, 10 €) est le moins cher, a2 (Fer et Fils, 12 €) coûte 247 € de trop par an. Groupe r3 (« Vis inox ») : a3 et a4 au MÊME prix (30 €) : 0 € pour les deux.
 * Les autres articles n'ont pas de chiffre (non groupés, ou groupe seulement suggéré). `sansA2` : la base n'a pas de carte pour a2 (groupé sans chiffre).
 */
const CARTES = ({ sansA2 = false } = {}) => {
  const t = DONNEES();
  t.articles_reference.push({ id: 'r3', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a3', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a4', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.lignes_facture.find((l) => l.id === 'l4').montant_ht = 60; // a4 : 60 € pour 2 = 30 €, comme a3
  const carte = (id, ref, prix, moins = null, surcout = null) => ({ article_fournisseur_id: id, periode_mois: 12, article_reference_id: ref, article_moins_cher_id: moins, surcout_an: surcout, prix_dernier: prix });
  t.v_hausses_cartes = [carte('a1', 'r1', 10), ...(sansA2 ? [] : [carte('a2', 'r1', 12, 'a1', 247)]), carte('a3', 'r3', 30), carte('a4', 'r3', 30)];
  return t;
};

async function ouvrir(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
}
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const caseSurcout = (page, id) => ligne(page, id).locator('td.col-surcout');
const ordre = (page) => page.locator('tr[data-article]').evaluateAll((trs) => trs.map((t) => t.dataset.article));
const cliquerEntete = (page) => page.locator('th[data-colonne="surcout"] button.tri').click();
const montantVisible = (page, id) => expect(caseSurcout(page, id).locator('[data-role="surcout-montant"]')).toBeVisible();
const lecturesDe = (page, nom) => page.evaluate((n) => window.__base.etat.lectures.filter((x) => x === n).length, nom);

test('SU1 la colonne « Surcoût sur un an » : « … » pendant la lecture, puis « 0 € » (le moins cher) et « ≈ 250 € » ; la liste et son ordre sont ceux d’avant', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES(), retardsLecture: { v_hausses_cartes: 'tenue' } });
  await expect(page.locator('th[data-colonne="surcout"] button.tri')).toHaveText('Surcoût sur un an');
  await expect(caseSurcout(page, 'a2').locator('[data-role="surcout-lecture"]')).toBeVisible(); // la liste est déjà là, le surcoût se lit à part
  await expect(page.locator('[role="status"][data-role="surcout-statut"]')).toHaveCount(1); // un seul message d'état pour toute la colonne (pas un par ligne)
  const avant = await ordre(page);
  await page.evaluate(() => window.__liberer('v_hausses_cartes'));
  await montantVisible(page, 'a2');
  expect(espaces(await caseSurcout(page, 'a2').innerText())).toBe('≈ 250 €');
  expect(await caseSurcout(page, 'a2').innerText()).toContain('≈ '); // espace insécable après « ≈ »
  expect(espaces(await caseSurcout(page, 'a1').innerText())).toBe('0 €'); // le moins cher de l’article interne ne coûte rien en trop
  expect(await ordre(page)).toEqual(avant); // lire le surcoût ne bouge aucune ligne
  await capturer(page, info, '1-colonne');
});

test('SU2 tri : un clic = du plus grand au plus petit, un second clic = l’inverse ; les valeurs absentes restent en dernier', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a2');
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'descending');
  const desc = await ordre(page);
  expect(desc[0]).toBe('a2'); // 250 €
  expect(desc.slice(1, 4).sort()).toEqual(['a1', 'a3', 'a4']); // les trois à 0 €
  await capturer(page, info, '2-tri-decroissant');
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'ascending');
  const asc = await ordre(page);
  expect(asc).toHaveLength(7); // aucune ligne perdue
  expect(asc[3]).toBe('a2'); // les trois « 0 € » d'abord, puis 250 €
  for (const id of asc.slice(4)) await expect(caseSurcout(page, id).locator('[data-role="donnee-manquante"]')).toHaveCount(1); // les trois sans chiffre suivent
});

test('SU3 donnée manquante : « – ⓘ » avec sa raison (article non rapproché, article groupé sans chiffre) ; aucune ligne ne disparaît', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES({ sansA2: true }) });
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  const libre = caseSurcout(page, 'a5').locator('[data-role="donnee-manquante"]');
  await expect(libre).toHaveText('–', { useInnerText: true });
  await expect(libre.locator('button[data-role="info"] [role="tooltip"]')).toContainText('Surcoût pas encore calculé : la base ne compare que les articles validés.'); // a5 : suggestion de l’IA rangée sous son article interne
  // Un article « À rapprocher » (a7) : la bulle d'avant, « pas rapproché d'un autre article » (elle reste vérifiée à l'écran, à côté de celle de la suggestion).
  await expect(caseSurcout(page, 'a7').locator('[data-role="donnee-manquante"] button[data-role="info"] [role="tooltip"]')).toContainText('Pas de comparaison : cet article n’est pas rapproché');
  // Article groupé (a2, groupe r1) sans carte dans la base : « – ⓘ » et la même phrase que la fiche
  const groupe = caseSurcout(page, 'a2').locator('[data-role="donnee-manquante"]');
  await expect(groupe).toHaveText('–', { useInnerText: true });
  await expect(groupe.locator('button[data-role="info"] [role="tooltip"]')).toContainText('Pas assez de données pour le calculer');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await groupe.locator('button[data-role="info"]').click();
  await capturer(page, info, '3-donnee-manquante');
});

test('SU4 lecture en échec : « – ⓘ » partout, la liste reste, « Réessayer » relit seulement le surcoût', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue des surcoûts répond une erreur exprès' });
  await ouvrir(page, { tables: CARTES(), pannes: ['v_hausses_cartes'] });
  await expect(page.locator('[data-role="surcout-panne"]')).toContainText('Les surcoûts n’ont pas pu être lus.');
  await expect(page.locator('td.col-surcout [data-role="donnee-manquante"]')).toHaveCount(10); // 7 articles + les 3 articles internes (la suggestion de l’IA a le sien)
  await expect(caseSurcout(page, 'a1').locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Surcoût non lu : réessaie.');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await capturer(page, info, '4-surcouts-non-lus');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-action="reessayer-surcout"]').click();
  await montantVisible(page, 'a2');
  await expect(page.locator('[data-role="surcout-panne"]')).toBeHidden();
});

test('SU5 vue « Rapprochés » : la ligne du groupe porte le total, deux groupes se trient dans l’ordre réel du tri', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await page.locator('[data-filtre="valide"]').click();
  const groupe = page.locator('tr[data-association="r1"]');
  await expect(groupe).toHaveCount(1);
  await expect(groupe.locator('[data-role="surcout-association"] [data-role="surcout-montant"]')).toBeVisible();
  expect(espaces(await groupe.locator('[data-role="surcout-association"]').innerText())).toBe('≈ 250 €'); // 247 arrondi à la dizaine, comme la fiche
  expect(espaces(await page.locator('tr[data-association="r3"] [data-role="surcout-association"]').innerText())).toBe('0 €'); // prix égaux
  const groupes = () => page.locator('tr[data-association]').evaluateAll((trs) => trs.map((t) => t.dataset.association));
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'descending');
  expect(await groupes()).toEqual(['r1', 'r3']); // 250 € avant 0 €
  await capturer(page, info, '5-groupe-total');
  await cliquerEntete(page);
  expect(await groupes()).toEqual(['r3', 'r1']); // l'inverse
});

test('SU6 le fichier exporté porte la colonne « Surcoût sur un an » (chiffre exact) et la raison quand elle manque', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a2');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu).toContain(';Surcoût sur un an;Remarque surcoût');
  expect(contenu).toMatch(/Planche sapin 27x200;[^\r\n]*;247;;;[^\r\n]*\r?\n/); // exact, pas arrondi à la dizaine (puis les deux colonnes « Avoir envisageable »)
  expect(contenu).toMatch(/Colle bois;[^\r\n]*;;Surcoût pas encore calculé/);
});

test('SU7 prix égaux (A = B = 30 €) : « 0 € » pour chaque article et pour le groupe, jamais « – »', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a3');
  expect(espaces(await caseSurcout(page, 'a3').innerText())).toBe('0 €');
  expect(espaces(await caseSurcout(page, 'a4').innerText())).toBe('0 €');
  await page.locator('[data-filtre="valide"]').click();
  expect(espaces(await page.locator('tr[data-association="r3"] [data-role="surcout-association"]').innerText())).toBe('0 €');
});

test('SU8 rapprocher puis enregistrer : les surcoûts sont relus sans recharger la page, les anciens chiffres restent pendant la lecture', async ({ page }) => {
  await ouvrir(page, { tables: { ...DONNEES(), v_hausses_cartes: [{ article_fournisseur_id: 'a1', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: null, surcout_an: null, prix_dernier: 10 },
    { article_fournisseur_id: 'a2', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a1', surcout_an: 247, prix_dernier: 12 }] } });
  await montantVisible(page, 'a2');
  expect(await lecturesDe(page, 'v_hausses_cartes')).toBe(1);
  expect(espaces(await caseSurcout(page, 'a4').innerText())).toContain('–'); // a4 : pas encore rapproché
  // Aucun « … » ne doit réapparaître pendant la relecture : on surveille la page.
  await page.evaluate(() => {
    window.__vuLecture = false;
    new MutationObserver(() => { if (document.querySelector('[data-role="surcout-lecture"]')) window.__vuLecture = true; }).observe(document.body, { childList: true, subtree: true });
  });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
  // La base calculera ce groupe à l'enregistrement (article interne créé par l'écran : r101) : on lui donne ses cartes.
  await page.evaluate(() => {
    // coefficient 0,5 pour a4 : ramené à l'unité de l'article interne, a4 (25 €) devient le moins cher et a3 (30 €) coûte 300 € de trop.
    window.__base.tables.v_hausses_cartes.push(
      { article_fournisseur_id: 'a3', periode_mois: 12, article_reference_id: 'r101', article_moins_cher_id: 'a4', surcout_an: 300, prix_dernier: 30 },
      { article_fournisseur_id: 'a4', periode_mois: 12, article_reference_id: 'r101', article_moins_cher_id: null, surcout_an: null, prix_dernier: 25 });
  });
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('2'); // C3-2b : contenu 2 → coefficient 0,5
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await expect.poll(() => lecturesDe(page, 'v_hausses_cartes')).toBe(2); // les cartes ont été relues après l'écriture
  await deplierTout(page); // le nouvel article interne arrive replié
  await montantVisible(page, 'a3');
  expect(espaces(await caseSurcout(page, 'a3').innerText())).toBe('≈ 300 €');
  expect(espaces(await caseSurcout(page, 'a4').innerText())).toBe('0 €');
  expect(espaces(await caseSurcout(page, 'a2').innerText())).toBe('≈ 250 €'); // les autres chiffres n'ont pas bougé
  expect(await page.evaluate(() => window.__vuLecture)).toBe(false);
});
