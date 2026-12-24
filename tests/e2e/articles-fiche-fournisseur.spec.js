// A14 (07/12/2026) : la fiche de l'article du fournisseur (« Résumé et détails », courbe, factures) et l'article jamais rapproché ouvert en onglet. Un test par critère (le nom commence par son numéro),
// ordinateur seulement. Faux réseau : celui des Articles (_faux-base-articles.js). Données inventées. Captures dans captures/articles-fiche-fournisseur/ (non commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, montrerEntree } from './outils.js';
import { https, FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/articles-fiche-fournisseur/', import.meta.url));
const capture = (page, nom, hauteur = 900) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: hauteur } });
const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const SEUL = '[data-role="onglet-article-seul"]';
const LU = '[data-role="onglet-article-lu"]';
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const champ = (page, zone, cle) => page.locator(`${zone} [data-ligne="${cle}"] dd`);
const hash = (page) => page.evaluate(() => location.hash);

const achat = (id, article, il_y_a, quantite, montant_ht, ville) => ({ ligne_id: id, article_fournisseur_id: article, date_prix: jour(il_y_a), fournisseur: 'x', nom_agence: null, ville, unite: 'u', quantite, montant_ht, unite_reference: 'u', prix_unite_reference: null, facture_id: 'fa1', numero: `FA-${id}`, chantier_id: null, chantier: null });
/** a1 (groupé, A) et a7 (jamais rapproché) : 100 € puis 110 € l'unité ; a3 libre sans achat ; a4 « Sans équivalent ». */
function tables({ refus = false, achats = true } = {}) {
  const t = DONNEES();
  t.v_td_prix_lignes = achats ? [
    achat('p1', 'a7', 100, 2, 200, 'Manosque'), achat('p2', 'a7', 20, 3, 330, 'Gap'),
    achat('p3', 'a1', 90, 2, 200, 'Gap'), achat('p4', 'a1', 30, 3, 330, 'Gap'),
    achat('p5', 'a4', 60, 4, 400, 'Gap'), achat('p6', 'a4', 10, 1, 105, 'Gap'),
  ] : [];
  t.articles_reference.push({ id: 'r9', nom: 'Vis inox seule', unite_reference: 'u', actif: true });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a4', article_reference_id: 'r9', coefficient: 1, valide_le: '2026-03-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false });
  if (refus) t.v_refus_rapprochements = [{ article_fournisseur_id: 'a7', article_reference_id: 'r2', refuse_par: 'lea@exemple.test', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' }];
  return t;
}
async function demarrer(page, { route = 'achatsarticles/liste', adresseBase, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE(adresseBase));
  await installerFausseBase(page, { ancienne: false, tables: tables(), ...options });
  await connecter(page, undefined, { route });
}
const attendre = (page, zone) => expect(page.locator(`${zone} [data-role="bloc-reperes"]`)).toBeVisible();
const aucunBoutonDeRapprochement = async (page, zone) => {
  await expect(page.locator(`${zone} button`).filter({ hasText: /Rapprocher|Sans équivalent|Modifier|Enregistrer/ })).toHaveCount(0);
};

test('1 SIMPLIF-FICHE : plus de « Résumé et détails » ; l’identité (six lignes d’avant) sous le titre, puis les quatre lignes de prix dans « Repères »', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1' });
  await attendre(page, LU);
  await expect(page.locator(`${LU} [data-role="bloc-resume-lu"]`)).toHaveCount(0);
  await expect(page.locator(`${LU} [data-role="bloc-reperes"]`)).toContainText('Repères');
  expect(await page.locator(`${LU} [data-role="identite-lu"] [data-ligne]`).evaluateAll((els) => els.map((e) => e.dataset.ligne)))
    .toEqual(['designation', 'nom-court', 'reference', 'unite', 'fournisseur', 'article-interne']);
  expect(await page.locator(`${LU} [data-role="reperes"] [data-ligne]`).evaluateAll((els) => els.map((e) => e.dataset.ligne)))
    .toEqual(['prix-moyen', 'plus-bas', 'dernier', 'achete']);
  // même ordre que la fiche de l'article interne : [décision | évolution des prix], les factures, puis les Repères
  const y = async (sel) => (await page.locator(`${LU} ${sel}`).first().boundingBox()).y;
  expect(await y('[data-role="bloc-courbe"]')).toBeLessThan(await y('[data-role="bloc-factures-lu"]'));
  expect(await y('[data-role="bloc-factures-lu"]')).toBeLessThan(await y('[data-role="bloc-reperes"]'));
  await expect(champ(page, LU, 'prix-moyen')).toHaveText(/106,00\s€/);
  await expect(champ(page, LU, 'plus-bas')).toHaveText(/100,00\s€/);
  await expect(champ(page, LU, 'achete')).toHaveText(/530\s€ · 5 u/);
  await capture(page, '1-article-lu');
});

test('2 « Dernier prix » montre le prix et la date', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1' });
  await attendre(page, LU);
  const date = jour(30).split('-').reverse().join('/');
  await expect(page.locator(`${LU} [data-role="dernier-prix-lu"]`)).toHaveText(new RegExp(`^110,00\\s€ / unité · le ${date}$`));
  await page.locator(`${LU} [data-role="bloc-reperes"]`).screenshot({ path: `${DOSSIER}2-resume.png`, animations: 'disabled' });
});

test('3 aucun bloc « Prix », aucun « moins cher », aucun « Surcoût »', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1' });
  await attendre(page, LU);
  await expect(page.locator(`${LU} [data-role="bloc-prix-lu"], ${LU} [data-role="ecart-lu"]`)).toHaveCount(0);
  expect(await page.locator(LU).innerText()).not.toMatch(/moins cher|Surcoût/i);
  await capture(page, '3-sans-comparaison');
});

test('4 « Évolution des prix » : une seule courbe, celle de l’article ; repliable', async ({ page }) => {
  const t = tables();
  t.v_td_prix_lignes.push(achat('p7', 'a2', 80, 1, 150, 'Gap'), achat('p8', 'a2', 15, 1, 160, 'Gap')); // l'autre fournisseur de l'article interne, bien plus cher
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1', tables: t });
  await attendre(page, LU);
  const bloc = page.locator(`${LU} [data-role="bloc-courbe"]`);
  await expect(bloc.locator('[data-mode="euros"]')).toHaveCount(1);
  await expect(bloc.locator('[data-mode="euros"] canvas, [data-mode="euros"] svg').first()).toBeVisible();
  await expect(bloc.locator('[data-mode="euros"]')).toHaveAttribute('data-courbes', 'A');
  await expect(bloc.getByRole('img', { name: /Bois du Sud/ })).toHaveCount(1);
  await expect(bloc.getByRole('img', { name: /Fer et Fils/ })).toHaveCount(0);
  await bloc.screenshot({ path: `${DOSSIER}4-courbe.png`, animations: 'disabled' });
  await bloc.locator('[data-action="basculer-bloc"]').click();
  await expect(bloc.locator('[data-mode="euros"]')).toBeHidden();
});

test('5 aucun achat sur la période : quatre « – ⓘ »', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1', tables: tables({ achats: false }) });
  await attendre(page, LU);
  for (const [cle, bulle] of [['prix-moyen', 'Prix moyen non calculable : aucun achat sur la période.'], ['plus-bas', 'Aucun achat de cet article sur la période.'], ['dernier', 'Pas encore de prix : aucune ligne de facture qui compte pour cet article.'], ['achete', 'Aucun achat de cet article sur la période.']]) {
    await expect(champ(page, LU, cle)).toContainText('–');
    expect(await champ(page, LU, cle).innerHTML()).toContain(bulle);
  }
  await expect(page.locator(`${LU} [data-role="courbe-vide"]`)).toContainText('Aucun achat sur les');
  await capture(page, '5-sans-achat');
});

test('6 achats illisibles : quatre « – ⓘ », « Réessayer » sur la courbe et les factures', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'les achats répondent une panne exprès' });
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1', pannes: ['v_td_prix_lignes'] });
  await attendre(page, LU);
  for (const cle of ['prix-moyen', 'plus-bas', 'dernier', 'achete']) expect(await champ(page, LU, cle).innerHTML()).toContain('les achats n’ont pas pu être lus');
  await expect(page.locator(`${LU} [data-role="bloc-courbe"] [data-action="reessayer-prix"]`)).toBeVisible();
  await expect(page.locator(`${LU} [data-role="achats-non-lus"] [data-action="reessayer"]`)).toBeVisible();
  await capture(page, '6-achats-illisibles');
});

test('6 (suite) unités différentes sur les factures : prix et courbe en « – ⓘ » ; achats hors période : « Aucun achat »', async ({ page }) => {
  const t = tables();
  t.v_td_prix_lignes = [achat('p1', 'a7', 100, 2, 200, 'Gap'), { ...achat('p2', 'a7', 20, 3, 330, 'Gap'), unite: 'boîte' }, achat('p9', 'a3', 900, 1, 100, 'Gap')];
  await demarrer(page, { route: 'achatsarticles/seul/a7', tables: t });
  await attendre(page, SEUL);
  for (const cle of ['prix-moyen', 'plus-bas', 'dernier', 'achete']) expect(await champ(page, SEUL, cle).innerHTML()).toContain('n’emploient pas la même unité');
  expect(await page.locator(`${SEUL} [data-role="courbe-unites-melangees"]`).innerHTML()).toContain('n’emploient pas la même unité');
  await expect(page.locator(`${SEUL} [data-role="premier-dernier"]`)).toHaveCount(0); // la ligne « Premier → dernier prix » est supprimée
  await page.evaluate(() => { location.hash = '#/achatsarticles/seul/a3'; });
  await expect(page.locator(`${SEUL} [data-role="fiche-titre"]`)).toContainText('Vis inox');
  expect(await champ(page, SEUL, 'dernier').innerHTML()).toContain('Aucun achat de cet article sur la période.');
});

test('7 article « Sans équivalent » : la fiche s’ouvre avec courbe et prix', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r9/a4' });
  await attendre(page, LU);
  await expect(champ(page, LU, 'prix-moyen')).toHaveText(/101,00\s€/);
  await expect(page.locator(`${LU} [data-role="bloc-courbe"] [data-mode="euros"] canvas, ${LU} [data-role="bloc-courbe"] [data-mode="euros"] svg`).first()).toBeVisible();
  await capture(page, '7-sans-equivalent');
});

test('8 factures et total inchangés, en pleine largeur sous les deux colonnes', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1' });
  await attendre(page, LU);
  await expect(page.locator(`${LU} [data-role="factures-lu"] tbody tr[data-ligne]`)).toHaveCount(2);
  await expect(page.locator(`${LU} [data-role="total-quantites"]`)).toContainText('5 u en tout');
  const largeur = (s) => page.locator(`${LU} ${s}`).evaluate((e) => e.getBoundingClientRect().width);
  expect(await largeur('[data-role="bloc-factures-lu"]')).toBeGreaterThan(await largeur('.ff-gauche') * 1.5);
  await page.setViewportSize({ width: 1280, height: 1150 });
  await capture(page, '8-factures', 1150);
});

test('9 un article jamais rapproché ouvre un onglet, sans fenêtre ; la liste garde sa recherche ; l’adresse marche à froid', async ({ page }) => {
  await demarrer(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un article' });
  await recherche.fill('pointe');
  await ligne(page, 'a7').locator('td').nth(2).click();
  await attendre(page, SEUL);
  expect(await hash(page)).toBe('#/achatsarticles/seul/a7');
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
  await montrerEntree(page, 'achatsarticles/liste'); await page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]').click();
  await expect(recherche).toHaveValue('pointe');
  await page.reload();
  await page.evaluate(() => { location.hash = '#/achatsarticles/seul/a7'; });
  await attendre(page, SEUL);
  await capture(page, '9-article-seul');
});

test('10 même présentation, « Article interne » en « – ⓘ », aucun bouton de rapprochement', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/seul/a7' });
  await attendre(page, SEUL);
  await expect(champ(page, SEUL, 'article-interne')).toContainText('–');
  expect(await champ(page, SEUL, 'article-interne').innerHTML()).toContain('Pas encore rapproché : coche cet article dans la liste des articles.');
  await expect(champ(page, SEUL, 'prix-moyen')).toHaveText(/106,00\s€/);
  await expect(page.locator(`${SEUL} [data-role="bloc-courbe"]`)).toBeVisible();
  await expect(page.locator(`${SEUL} [data-role="bloc-factures-lu"]`)).toBeVisible();
  await aucunBoutonDeRapprochement(page, SEUL);
  await page.locator(`${SEUL} [data-role="bloc-reperes"]`).screenshot({ path: `${DOSSIER}10-resume-seul.png`, animations: 'disabled' });
});

test('11 villes d’achat (sous le titre) ; sans achat, « – ⓘ » ; plus de « Premier → dernier prix »', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/seul/a7' });
  await attendre(page, SEUL);
  await expect(champ(page, SEUL, 'villes')).toHaveText('Gap, Manosque');
  await expect(page.locator(`${SEUL} [data-role="premier-dernier"]`)).toHaveCount(0);
  await capture(page, '11-villes');
  await page.evaluate(() => { location.hash = '#/achatsarticles/seul/a3'; });
  await expect(page.locator(`${SEUL} [data-role="fiche-titre"]`)).toContainText('Vis inox');
  await expect(champ(page, SEUL, 'villes')).toContainText('–');
});

test('12 refus : la ligne et « Autoriser l’IA à le reproposer » ; un seul appel ; la ligne et la pastille disparaissent', async ({ page }) => {
  await demarrer(page, { tables: tables({ refus: true }) });
  await ligne(page, 'a7').locator('.pastille-refus').click();
  await attendre(page, SEUL);
  const l = page.locator(`${SEUL} .dg-refus-ligne`);
  await expect(l).toContainText('Refusé par toi le 30/11/2026 : « Colle à bois »');
  await expect(l.locator('[data-action="oublier-refus"]')).toHaveText('Autoriser l’IA à le reproposer');
  await capture(page, '12-refus', 600);
  await l.locator('[data-action="oublier-refus"]').click();
  await expect(l).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.action === 'oublier_refus_suggestion').length)).toBe(1);
  await montrerEntree(page, 'achatsarticles/liste'); await page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]').click();
  await expect(ligne(page, 'a7')).toBeVisible();
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveCount(0);
});

test('12 (suite) refus du serveur : le message sur la ligne', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le serveur simulé refuse exprès' });
  await demarrer(page, { route: 'achatsarticles/seul/a7', tables: tables({ refus: true }), refus: { oublier_refus_suggestion: 'Refus gardé (essai).' } });
  const l = page.locator(`${SEUL} .dg-refus-ligne`);
  await l.locator('[data-action="oublier-refus"]').click();
  await expect(l.locator('[role="alert"]')).toContainText('Refus gardé (essai).');
  await expect(l.locator('[data-action="oublier-refus"]')).toBeEnabled();
});

test('12 (suite) base Supabase : pas de bouton ; article introuvable : la phrase et le lien', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/seul/a7', adresseBase: https('abcd.supabase.co'), tables: tables({ refus: true }) });
  await expect(page.locator(`${SEUL} .dg-refus-ligne`)).toHaveCount(1);
  await expect(page.locator(`${SEUL} [data-action="oublier-refus"]`)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsarticles/seul/inconnu'; });
  await expect(page.locator(`${SEUL} [data-role="article-introuvable"]`)).toContainText('Cet article fournisseur est introuvable.');
  await expect(page.locator(`${SEUL} [data-action="vers-liste"]`)).toBeVisible();
});

test('13 une facture s’ouvre en sous-onglet du même onglet ; la case cochée propose toujours « Sans équivalent » ; rapproché, l’onglet devient celui de l’article interne', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la page de la facture n’a pas de fausses données complètes' });
  await demarrer(page);
  await ligne(page, 'a7').locator('td').nth(2).click();
  await attendre(page, SEUL);
  await page.locator(`${SEUL} [data-role="factures-lu"] tbody tr`).first().locator('td').nth(1).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/article-seul/a7/fa1');
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
  await expect(page.locator(`${SOUS} [role="tab"]:visible`)).toHaveCount(2);
  await capture(page, '13-facture-sous-onglet', 500);
  await montrerEntree(page, 'achatsarticles/liste'); await page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]').click();
  await ligne(page, 'a7').locator('input[type="checkbox"]').check();
  await page.locator('[data-action="sans-equivalent"]').click();
  await page.locator(`${BARRE} [role="tab"]`).first().click();
  await page.locator(`${SOUS} [role="tab"]`).first().click();
  await expect.poll(() => hash(page)).toMatch(/^#\/achatsarticles\/lu\/r\d+\/a7$/);
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
  // « Retour » : l'ancienne adresse de l'article seul a été remplacée, rien ne renvoie vers l'avant.
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/article-seul/a7/fa1');
  await page.waitForTimeout(500);
  expect(await hash(page)).toBe('#/achatsfactures/article-seul/a7/fa1');
});

test('9 (suite) depuis la liste (négociation en cours sur l’article), un article jamais rapproché ouvre aussi son onglet ; au retour la vue est gardée', async ({ page }) => {
  const t = tables();
  t.v_negociations = [{ decision_id: 'd1', article_fournisseur_id: 'a7', fournisseur_id: 'f3', etat: 'a_negocier', depuis: `${jour(-20)}T10:00:00Z`, decide_le: `${jour(-20)}T10:00:00Z`, decision_archivee_le: null, terminee_sans_resultat: false }];
  t.v_discussions = [{ decision_id: 'd1', article_fournisseur_id: 'a7', etat: 'a_negocier', decision_archivee_le: null }];
  t.v_hausses_a_traiter = [];
  t.v_hausses_etat = [];
  t.v_journal_negociation = [];
  await demarrer(page, { tables: t });
  await expect(ligne(page, 'a7')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible(); // N5 : la vue « Négociations » est retirée ; la vue « Articles » est gardée au retour
  await ligne(page, 'a7').locator('td').nth(2).click();
  await attendre(page, SEUL);
  expect(await hash(page)).toBe('#/achatsarticles/seul/a7');
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await montrerEntree(page, 'achatsarticles/liste'); await page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]').click();
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
});

test('SIA-8 (relecture B1) un article classé « frais » reste ouvrable depuis les autres écrans (Prix et hausses, recherche) : sa fiche et son résumé s’ouvrent, il n’est pas « introuvable »', async ({ page }) => {
  const t = tables();
  t.v_articles_nature = [{ article_fournisseur_id: 'a3', nature: 'frais', origine: 'regle', raison: 'frais de port' }];
  await demarrer(page, { route: 'achatsarticles/seul/a3', tables: t });
  await expect(page.locator(`${SEUL} [data-role="fiche-titre"]`)).toContainText('Vis inox');
  await expect(page.getByText('Cet article fournisseur est introuvable.')).toHaveCount(0);
});
