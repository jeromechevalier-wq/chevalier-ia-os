// Menu « Prix en hausse » (08/12/2026) : la liste des articles au gabarit à vues, lignes à déplier, un clic ouvre l'article en onglet (courbe, factures, décision).
// Un test par critère (PH1…), ordinateur seulement. Données inventées (dépôt public).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, jour, montrerEntree } from './outils.js';
import { poserBase, modesDeLaPageAVues, ARTICLE_UNE_DATE } from './_faux-reseau-hausses-vues.js';
import { ligneNeg, discussionDe } from './_faux-reseau-negociations.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';

const DOSSIER = fileURLToPath(new URL('./captures/prix-en-hausse/', import.meta.url));
// Captures de recette : toujours à 900 px de large (la taille de l'écran du test est rendue ensuite).
const capture = async (page, nom, options = {}) => {
  const avant = page.viewportSize();
  await page.setViewportSize({ width: 900, height: avant.height });
  await page.screenshot({ path: `${DOSSIER}${nom.replace(/-(900|1280)$/, '')}.png`, animations: 'disabled', ...options });
  await page.setViewportSize(avant);
};
const MENU = 'tableauachats/prix-en-hausse';
const entree = (page) => page.locator(`.menu a.menu-entree[data-chemin="${MENU}"]`);
const hash = (page) => page.evaluate(() => location.hash);
const liste = (page) => page.locator('.ta-liste-prix');
const lignes = (page) => liste(page).locator('tr[data-groupe]');
const ROND = 'tr[data-groupe="ref:ref-rond"]';
const entetes = (page) => liste(page).locator('table[data-role="articles"] thead th > button').allInnerTexts().then((t) => t.map((x) => x.replace(/[▲▼]/g, '').trim()).filter(Boolean));
const fiche = (page) => page.locator('[data-role="onglet-article"]');

function tables() {
  const art = (id, f, designation) => ({ id, fournisseur_id: f, reference: id.toUpperCase(), designation, unite: 'barre', created_at: `${jour(-300)}T00:00:00Z` });
  const rap = (id) => ({ article_fournisseur_id: id, article_reference_id: 'ref-rond', coefficient: 0.62, valide_le: `${jour(-30)}T09:00:00Z`, valide_par: 'achats@exemple.test', suggere_par_ia: false });
  return {
    articles_fournisseur: [art('art-rond', 'f-a', 'Rond HA 10 barre 6 m'), art('art-rond-negoce', 'f-n', 'Rond béton 10')],
    fournisseurs: [{ id: 'f-a', nom: 'Aciers Fictifs' }, { id: 'f-n', nom: 'Négoce Inventé' }],
    articles_reference: [{ id: 'ref-rond', nom: 'Rond à béton 10 mm', unite_reference: 'kg', actif: true }],
    rapprochements_articles: [rap('art-rond'), rap('art-rond-negoce')],
    lignes_facture: [], factures: [],
  };
}

async function demarrer(page, { modes = {}, largeur = 1280, route } = {}) {
  await page.setViewportSize({ width: largeur, height: 800 });
  await poserBase(page, modes);
  await connecter(page, undefined, route ? { route } : undefined);
  if (!route) { await montrerEntree(page, MENU); await entree(page).click(); }
  await expect(liste(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const sansDebordement = (page) => page.locator('.ta-liste-prix .ta-prix-table .ta-defile').evaluate((e) => e.scrollWidth - e.clientWidth);

test('PH1 le menu « Prix en hausse » ouvre la liste des articles, sans onglets du tableau de bord ; mêmes colonnes, filtres et export ; le chiffre du menu ne change pas', async ({ page }) => {
  await demarrer(page);
  expect(await hash(page)).toBe(`#/${MENU}`);
  await expect(entree(page)).toContainText('Prix en hausse');
  await expect(entree(page).locator('[data-role="compteur-menu"]')).toHaveText(/^22 /);
  await expect(entree(page)).toHaveAttribute('aria-current', 'page');
  await expect(liste(page).locator('.ta-onglets')).toHaveCount(0);
  await expect(liste(page).getByRole('heading', { level: 1 })).toContainText('À décider');
  expect(await entetes(page)).toEqual(['Article', 'Dépense', 'Moins cher', 'Plus cher', 'Écart', 'Var.', 'État']);
  for (const nom of ['Période', 'Chantier', 'Fournisseur']) await expect(liste(page).getByRole('button', { name: new RegExp(`^${nom}`) }).first()).toBeVisible();
  await expect(liste(page).locator('[data-filtre="hausses"]')).toBeVisible();
  await expect(liste(page).locator('[data-action="exporter"]')).toBeEnabled();
  await expect(liste(page).locator('[data-action="actualiser"]')).toBeVisible();
  await capture(page, 'PH1-liste-1280');
});

test('PH2 lettres avec légende, ▸ déplie les articles fournisseurs ; à 900 px la colonne « Article » n’est pas écrasée', async ({ page }) => {
  await demarrer(page, { largeur: 900 });
  const l = page.locator(ROND);
  await expect(l.locator('[data-role="legende"]')).toContainText(/A = .+ · B = /);
  await expect(l.locator('[data-role="lettre"]')).toHaveCount(2);
  await l.locator('[data-deplier]').click();
  await expect(liste(page).locator('tr[data-parent="ref:ref-rond"]')).toHaveCount(3);
  expect((await l.locator('td').first().boundingBox()).width).toBeGreaterThanOrEqual(180);
  expect(await hash(page)).toBe(`#/${MENU}`);
  await capture(page, 'PH2-depliee-900');
});

test('PH3 un clic ouvre l’article en onglet : courbe en euros, détail des achats, « À négocier », « Accepter la hausse du prix », la négociation n’est plus sur la fiche (SIMPLIF-FICHE lot 2)', async ({ page }) => {
  await demarrer(page, { modes: { tables: tables() } });
  await page.locator(ROND).locator('td').nth(1).click();
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/article/ref-rond');
  await expect(fiche(page).locator('[data-role="bloc-courbe"]')).toBeVisible();
  await expect(fiche(page).locator('table[data-role="achats-article-interne"] tbody tr').first()).toBeVisible();
  const zone = fiche(page).locator('[data-role="decision-prix"] section[data-article="art-rond"]');
  await expect(zone.locator('[data-decision="acceptee"]')).toBeEnabled();
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeEnabled();
  await expect(zone.getByRole('button', { name: /Contacter le fournisseur/ })).toHaveCount(0); // lot 2 : contacter vit sur l’écran Négociations
  await expect(zone.getByRole('button', { name: /Noter le résultat/ })).toHaveCount(0);
  await expect(zone.locator('[data-role="voir-negociation"]')).toHaveCount(0); // pas encore « À négocier » : pas de lien
  await zone.scrollIntoViewIfNeeded();
  await capture(page, 'PH3-fiche-decision-1280');
  // 39-1 (20/12/2026) : « À négocier » toujours à gauche, puis « Accepter la hausse du prix » (prix en hausse)
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveText(['À négocier', 'Accepter la hausse du prix']);
  // 39-5 : plus aucune étiquette dans le cadre (ni « Rapprochement validé », ni « Peu de données », ni « Agences différentes »)
  const cadre = fiche(page).locator('[data-role="decision-prix"]');
  await expect(cadre.locator('.ta-badges, .ta-badge')).toHaveCount(0);
  for (const mot of ['Rapprochement validé', 'Peu de données', 'Agences différentes']) await expect(cadre).not.toContainText(mot);
  // 39-3 : plus de phrase grise
  await expect(cadre.locator('[data-role="hausse-avertissement"], [data-role="carte-raison"]')).toHaveCount(0);
  for (const phrase of ['classé en hausse', 'n’est possible que sur un prix en hausse']) await expect(cadre).not.toContainText(phrase);
  // 41-2 (20/12/2026) : ouverte depuis « Prix en hausse », la fiche d'un article allume « Articles » au menu, plus « Prix en hausse »
  await expect(page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page)).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
  await fiche(page).locator('[data-role="bloc-achats"]').scrollIntoViewIfNeeded();
  await capture(page, 'PH3-fiche-achats-1280');
});

test('PH3b SIMPLIF-FICHE : le tableau en haut, « Décision sur le prix » à gauche et « Évolution des prix » à droite, puis Détail des achats, Repères et Notes tout en bas ; « Voir dans Prix et hausses » en pied de la décision', async ({ page }) => {
  await demarrer(page, { modes: { tables: tables() } });
  await page.locator(ROND).locator('td').nth(1).click();
  const f = fiche(page);
  await expect(f.locator('[data-role="decision-prix"]')).toBeVisible();
  await expect(f.locator('[data-role="bloc-courbe"]')).toBeVisible();
  const boite = (sel) => f.locator(sel).first().boundingBox();
  const [cmp, dec, cou, ach, rep, notes] = await Promise.all(['[data-role="bloc-comparaison"]', '[data-role="bloc-decision"]', '[data-role="bloc-courbe"]', '[data-role="bloc-achats"]', '[data-role="bloc-reperes"]', '[data-role="notes-article"]'].map(boite));
  expect(dec.x).toBeLessThan(cou.x); // la décision à gauche, l'évolution des prix à droite
  expect(Math.abs(dec.y - cou.y)).toBeLessThan(4); // côte à côte, en haut des deux colonnes
  expect(cmp.y + cmp.height).toBeLessThanOrEqual(dec.y + 1); // le tableau est au-dessus des deux colonnes
  expect(ach.y).toBeGreaterThanOrEqual(Math.max(dec.y + dec.height, cou.y + cou.height) - 1); // le détail des achats sous les colonnes
  expect(rep.y).toBeGreaterThanOrEqual(ach.y + ach.height - 1); // puis les Repères
  expect(notes.y).toBeGreaterThanOrEqual(rep.y + rep.height - 1); // les Notes tout en bas
  await expect(f.locator('[data-role="bloc-decision"] [data-action="voir-prix-hausses"]')).toHaveText('Voir dans Prix et hausses →');
  await expect(f.locator('[data-role="fiche-bloc-resume"]')).toHaveCount(0);
  await page.screenshot({ path: `${DOSSIER}PH3b-fiche-finale-1280.png`, animations: 'disabled', fullPage: true });
});

const creation = () => {
  const negociation = ligneNeg({ article_fournisseur_id: 'art-rond', designation: 'Rond HA 10 barre 6 m', fournisseur_id: 'f-a', fournisseur: 'Aciers Fictifs', depuis: jour(0), jours_depuis: 0 });
  return { negociation, discussion: { ...discussionDe(negociation), etat: 'a_negocier', contacte_le: null, contacte_par: null } };
};
async function aNegocier(page, modes) {
  await demarrer(page, { modes: { tables: tables(), creerNegociation: creation(), ...modes } });
  await page.locator(ROND).locator('td').nth(1).click();
  const zone = fiche(page).locator('[data-role="decision-prix"] section[data-article="art-rond"]');
  await zone.locator('[data-decision="a_negocier"]').click();
  return zone;
}

test('PH4 « À négocier » sur la fiche passe par decider_hausse ; puis le lien « Voir la négociation → » mène à l’écran Négociations', async ({ page }) => {
  const zone = await aNegocier(page, {});
  await expect.poll(() => page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['decider_hausse']);
  expect(await page.evaluate(() => window.__actions[0].corps)).toMatchObject({ article_fournisseur_id: 'art-rond', decision: 'a_negocier' });
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  await expect(zone.getByRole('button', { name: /Contacter le fournisseur/ })).toHaveCount(0);
  await expect(zone.locator('[data-role="voir-negociation"]')).toHaveText('Voir la négociation →');
  await expect(zone.locator('[data-role="voir-negociation"]')).toHaveAttribute('href', /^#\/achatsfournisseurs\/liste\/negociations\/[^/]+\/en-cours$/);
  await expect(zone).not.toContainText('pas encore lue');
  await zone.scrollIntoViewIfNeeded();
  await capture(page, 'PH4-a-negocier-1280');
});

test('PH8 relecture de la négociation en panne : message et « Réessayer », qui répare', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'les négociations répondent une panne exprès' });
  const zone = await aNegocier(page, { panneNegociations: true });
  const avis = fiche(page).locator('[data-role="negociations-non-lues"]');
  await expect(avis).toContainText('La négociation n’a pas pu être relue.');
  await page.waitForTimeout(1500); // la relecture lancée par la décision est finie avant de réparer
  await expect(avis).toBeVisible();
  await page.evaluate(() => { window.__mode.panneNegociations = false; });
  await avis.locator('[data-action="reessayer-negociations"]').click();
  await expect(avis).toHaveCount(0);
  await expect(zone.locator('[data-role="voir-negociation"]')).toBeVisible();
});

test('PH9 (39-1) un article en rapprochement automatique a sa zone de décision (sans étiquette, décision du 20/12/2026), ses achats, et la même lettre que dans la liste', async ({ page }) => {
  const x = ARTICLE_UNE_DATE();
  const auto = { origine_rapprochement: 'automatique' };
  const jeu = jeuTableauAchats(jour);
  const t = { ...tables(), v_td_prix_lignes: [...jeu.v_td_prix_lignes, { ...x.ligne, ...auto }] };
  await demarrer(page, { modes: { tables: t, evolutionEnPlus: [{ ...x.fiche, ...auto }], lignesEnPlus: [{ ...x.ligne, ...auto }], hausses: modesDeLaPageAVues().hausses } });
  const legende = await page.locator(ROND).locator('[data-role="legende"]').innerText();
  await page.locator(ROND).locator('td').nth(1).click();
  const zone = fiche(page).locator('[data-role="decision-prix"] section[data-article="art-rond-x"]');
  await expect(zone).toBeVisible();
  await expect(zone.locator('.ta-badges, .ta-badge')).toHaveCount(0); // 20/12/2026 : plus aucune étiquette dans le cadre de décision (« Rapprochement automatique » comprise)
  await expect(zone.locator('[data-role="hausse"]')).toBeVisible();
  await expect(fiche(page).locator('table[data-role="achats-article-interne"] tbody tr[data-ligne="li-x-001"]')).toBeVisible();
  const lettre = (await zone.locator('h4 > :first-child').innerText()).trim();
  expect(legende).toContain(`${lettre} = Quincaillerie Fictive`);
  await zone.scrollIntoViewIfNeeded();
  await capture(page, 'PH9-rapprochement-automatique');
});

test('PH10 données partielles : l’avertissement ; état des hausses illisible : « Réessayer » ; après une modification d’articles la décision est relue', async ({ page }) => {
  await demarrer(page, { modes: { tables: tables(), sansHausses: true } });
  await page.locator(ROND).locator('td').nth(1).click();
  const zone = fiche(page).locator('[data-role="decision-prix"]');
  await expect(zone.locator('[data-role="decision-absente"]').first()).toContainText('Décision indisponible');
  await page.evaluate(() => { window.__mode.sansHausses = false; });
  await zone.locator('[data-action="reessayer-decision"]').first().click();
  await expect(zone.locator('[data-role="decision-absente"]')).toHaveCount(0);
  const lectures = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_hausses_etat')).length);
  const avant = await lectures();
  await page.evaluate(async () => { (await import('/js/modules/achatsarticles/articles-modifies.js')).annoncerArticlesModifies(); });
  await expect.poll(lectures).toBeGreaterThan(avant);
});

test('PH5 donnée manquante « – ⓘ » (un article sans article interne : pas de « Plus cher ») ; il s’ouvre dans son onglet d’article seul', async ({ page }) => {
  await demarrer(page, { route: `${MENU}/tous` });
  const l = liste(page).locator('tr[data-groupe^="art:"]').first();
  await expect(l.locator('[data-role="plus-cher"] [data-role="info-aide"], [data-role="plus-cher"] button, [data-role="plus-cher"] summary').first()).toBeVisible();
  await capture(page, 'PH5-tous-les-prix-1280');
  const id = (await l.getAttribute('data-groupe')).slice(4);
  await l.locator('td').nth(1).click();
  await expect.poll(() => hash(page)).toBe(`#/achatsarticles/seul/${id}`);
});

test('PH6 cas vide : aucun achat, la page reste avec sa phrase et son titre de vue', async ({ page }) => {
  await demarrer(page, { modes: { vide: true }, largeur: 900 });
  await expect(liste(page).locator('[data-role="phrase-liste"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(0);
  await expect(liste(page).locator('h1')).toBeVisible();
  await expect(liste(page)).toContainText('Période');
  await capture(page, 'PH6-vide-900');
});

test('PH7 l’ancienne adresse tableau/hausses ouvre toujours « Prix et hausses » (sans barre d’onglets depuis le 23/12/2026) avec son détail sous le tableau', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'tableauachats/tableau/hausses' });
  await expect(page.locator('.ta-grille[data-onglet="prix"]')).toBeVisible();
  await expect(page.locator('.ta-onglets')).toHaveCount(0);
  await page.locator(ROND).click();
  await expect(page.locator('[data-role="detail-groupe"]')).toBeVisible();
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
});
