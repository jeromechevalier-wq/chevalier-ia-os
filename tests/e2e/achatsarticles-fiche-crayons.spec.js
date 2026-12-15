// PR C3-2a (15/12/2026) : la fiche de l'article interne avec ses crayons (nom, unité de référence, notes) et « Gérer les articles du groupe » à la place de « Modifier ».
// Un test par critère (le nom commence par son numéro C3a.1 à C3a.6 ; C3a.7 est dans achatsfactures-appli.spec.js et achatsarticles-fiche-crayons.test.js), ordinateur seulement,
// UNE capture par point d'écran dans captures/achatsarticles-fiche-crayons/ (non commitées). Fausse base : _faux-base-articles.js (`ancienne: false` = les onglets ; `c3` = la 097).
// Noms inventés ; aucun prénom. Exemple chiffré à 100 € : 100 €, 104 € et 108 €.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { DONNEES, FICHE, T0, installerFausseBase } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-fiche-crayons/', import.meta.url));
const capture = (page, nom, hauteur = 800) => page.screenshot({ path: `${DOSSIER}${nom}-ordinateur.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: hauteur } });

const FICHE_AR = '[data-role="onglet-article"]';
const appels = (page) => page.evaluate(() => window.__appels.filter((a) => a.voie === 'porte').map(({ voie, ...a }) => a));
const lectures = (page) => page.evaluate(() => window.__base.etat.lectures);
const table = (page, nom) => page.evaluate((n) => window.__base.tables[n], nom);
const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const prix = (ligneId, articleId, montant) => ({ ligne_id: ligneId, article_fournisseur_id: articleId, date_prix: jour(10), fournisseur: 'Fournisseur', nom_agence: null, ville: null, unite: 'u', quantite: 1, montant_ht: montant, unite_reference: 'u', prix_unite_reference: montant });

/** r3 « Colle à bois » (unité u) : a8, a9, a10 validés (100 €, 104 €, 108 €) et a6 suggéré par l'IA ; r1 « Ciment gris 35 kg » sert au nom déjà pris. */
const TABLES = () => {
  const t = DONNEES();
  const art = (id, f, designation) => ({ id, fournisseur_id: f, reference: null, designation, unite: 'u', created_at: T0 });
  t.articles_fournisseur = [art('a6', 'f1', 'Colle bois rapide 750 g'), art('a8', 'f1', 'Colle bois 750 g'), art('a9', 'f3', 'Colle à bois 750 g'), art('a10', 'f2', 'Colle bois pro 750 g')];
  t.articles_reference = [{ id: 'r1', nom: 'Ciment gris 35 kg', unite_reference: 'u', actif: true }, { id: 'r3', nom: 'Colle à bois', unite_reference: 'u', actif: true }];
  const ok = (id) => ({ article_fournisseur_id: id, article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.rapprochements_articles = [ok('a8'), ok('a9'), ok('a10'), { article_fournisseur_id: 'a6', article_reference_id: 'r3', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true }];
  t.suggestions_refusees = [];
  t.lignes_facture = [];
  t.v_td_prix_lignes = [prix('p8', 'a8', 100), prix('p9', 'a9', 104), prix('p10', 'a10', 108)];
  for (const v of ['v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_td_articles_poids']) t[v] = [];
  t.v_reglages_achats = [{ periode_mois: 12 }];
  t.notes_articles_reference = [
    { id: 'n1', article_reference_id: 'r3', texte: 'Même colle, conditionnement différent', cree_le: '2026-12-10T09:00:00Z', cree_par: 'lea@exemple.test', archive_le: null },
    { id: 'n0', article_reference_id: 'r3', texte: 'Ancienne note archivée', cree_le: '2026-12-01T09:00:00Z', cree_par: 'lea@exemple.test', archive_le: '2026-12-02T09:00:00Z' },
  ];
  return t;
};

async function demarrer(page, { route = 'achatsarticles/article/r3', tables = TABLES(), attendre = true, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, { ancienne: false, tables, ...options });
  await connecter(page, undefined, { route });
  if (attendre) await expect(page.locator(`${FICHE_AR} [data-role="fiche-titre"]`)).toHaveText('Colle à bois');
}
const fiche = (page) => page.locator(FICHE_AR);
const notes = (page) => fiche(page).locator('[data-role="notes-article"]');
/** Les deux lectures C3-2a sont faites (notes et impact) : le crayon de l'unité sait s'il est grisé. */
async function lecturesFaites(page) {
  await expect.poll(async () => (await lectures(page)).includes('rpc:unite_reference_impact')).toBe(true);
  await expect(notes(page)).not.toHaveAttribute('data-etat', 'chargement');
}

test('C3a.1 nom : ✎ à droite du titre, vide refusé, nom pris refusé (la saisie reste), Entrée sans changement n’envoie rien, Échap annule, Entrée enregistre et le titre et l’onglet changent', async ({ page }) => {
  await demarrer(page);
  const crayon = fiche(page).locator('[data-action="renommer-article"]');
  const champ = fiche(page).locator('[data-champ="nom-article"]');
  await crayon.click();
  await expect(champ).toHaveValue('Colle à bois');
  await champ.press('Enter'); // sans changement : aucun appel
  await expect(champ).toHaveCount(0);
  await crayon.click();
  await champ.fill('Autre nom');
  await champ.press('Escape');
  await expect(champ).toHaveCount(0);
  await expect(fiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Colle à bois');
  expect(await appels(page)).toEqual([]);
  await crayon.click();
  await champ.fill('   ');
  await champ.press('Enter');
  await expect(fiche(page).locator('[data-erreur="nom-article"]')).toHaveText('Indique un nom.');
  await champ.fill('Ciment gris 35 kg');
  await champ.press('Enter');
  await expect(fiche(page).locator('[data-erreur="nom-article"]')).toHaveText('Ce nom existe déjà. Choisis un autre nom.');
  await expect(champ).toHaveValue('Ciment gris 35 kg'); // la saisie reste
  await capture(page, 'C3a-1-nom-crayon');
  await champ.fill('Colle à bois vinylique');
  await champ.press('Enter');
  await expect(fiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Colle à bois vinylique');
  await expect(page.locator('[data-role="barre-postes"] [role="tab"][aria-selected="true"]')).toHaveAttribute('title', 'Colle à bois vinylique');
  expect((await appels(page)).filter((a) => a.action === 'renommer_reference').at(-1)).toEqual({ action: 'renommer_reference', article_reference_id: 'r3', nom: 'Colle à bois vinylique' });
});

test('C3a.2 unité de référence : sous le titre et dans le Résumé, aide, confirmation avec le nombre d’articles, de suggestions et de décisions, puis « m² » partout ; l’unité lue des articles ne change pas', async ({ page }) => {
  await demarrer(page, { c3: { decisions: { r3: 1 } } });
  await lecturesFaites(page);
  await expect(fiche(page).locator('[data-role="unite-ligne"] [data-role="unite-valeur"]')).toHaveText('unité'); // le mot du menu des unités (C2)
  await expect(fiche(page).locator('[data-ligne="unite"]')).toContainText('Unité de référence');
  await fiche(page).locator('[data-role="unite-ligne"] [data-action="modifier-unite"]').click();
  await expect(fiche(page).locator('[data-role="aide-unite"]')).toHaveText('L’unité dans laquelle on compare les prix. Elle ne change pas l’unité écrite sur les factures.');
  const menu = fiche(page).locator('[data-champ="unite-reference"]');
  await expect(menu).toHaveValue('u');
  await menu.selectOption('m2');
  await fiche(page).locator('[data-action="enregistrer-unite"]').click();
  const conf = page.locator('[data-role="confirmation-unite"]');
  // 097 : 4 liens en cours = 3 validés + 1 suggestion ; la suggestion n'est comptée qu'une fois (relecture Fable, point 6).
  await expect(conf).toContainText('Changer l’unité de référence de l’unité « unité » à « m² » ? Les prix ramenés de cet article s’afficheront par m² : vérifie le coefficient de chacun des 3 articles validés.');
  await expect(conf).toContainText('1 suggestion de l’IA en attente garde son coefficient : vérifie-le avant de l’accepter.');
  await expect(conf).toContainText('1 décision de prix en cours garde son prix décidé dans l’unité d’avant (« unité »).');
  await capture(page, 'C3a-2-unite-confirmation');
  expect((await appels(page)).filter((a) => a.action === 'changer_unite_reference')).toEqual([]);
  await page.getByRole('button', { name: 'Oui, changer l’unité' }).click();
  await expect(fiche(page).locator('[data-role="unite-ligne"] [data-role="unite-valeur"]')).toHaveText('m²');
  await expect(fiche(page).locator('[data-ligne="unite"] [data-role="unite-valeur"]')).toHaveText('m²');
  expect(await appels(page)).toEqual([{ action: 'changer_unite_reference', id: 'r3', unite_reference: 'm2' }]); // UN appel, rien d'autre (aucun article, aucun lien touché)
  // Les liens validés avant le changement sont marqués « Coefficient d’avant le changement d’unité ».
  await expect(fiche(page).locator('[data-role="coef-avant-changement"]')).toHaveCount(3);
  await capture(page, 'C3a-2-unite-changee');
  // L'unité LUE des articles fournisseurs ne change pas.
  expect((await table(page, 'articles_fournisseur')).map((a) => a.unite)).toEqual(['u', 'u', 'u', 'u']);
});

test('C3a.2 (suite) article relié au catalogue de vente : le refus est dit d’avance, aucune confirmation, aucun appel ; Échap ferme sans rien écrire', async ({ page }) => {
  await demarrer(page, { c3: { ventes: { r3: 1 } } });
  await lecturesFaites(page);
  await fiche(page).locator('[data-role="unite-ligne"] [data-action="modifier-unite"]').click();
  await expect(fiche(page).locator('[data-erreur="unite"]')).toHaveText('Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.');
  await expect(fiche(page).locator('[data-action="enregistrer-unite"]')).toBeDisabled();
  await fiche(page).locator('[data-champ="unite-reference"]').press('Escape');
  await expect(fiche(page).locator('[data-role="unite-edition"]')).toHaveCount(0);
  await expect(page.locator('[data-role="confirmation-unite"]')).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
});

test('C3a.2 (suite) panne de la base à l’enregistrement : « Pas enregistré. Réessaie dans un instant. », le menu reste ouvert avec le choix', async ({ page }) => {
  await demarrer(page, { c3: { pannesActions: ['changer_unite_reference'] } });
  await lecturesFaites(page);
  await fiche(page).locator('[data-role="unite-ligne"] [data-action="modifier-unite"]').click();
  await fiche(page).locator('[data-champ="unite-reference"]').selectOption('kg');
  await fiche(page).locator('[data-action="enregistrer-unite"]').click();
  await page.getByRole('button', { name: 'Oui, changer l’unité' }).click();
  await expect(fiche(page).locator('[data-erreur="unite"]')).toHaveText('Pas enregistré. Réessaie dans un instant.');
  await expect(fiche(page).locator('[data-champ="unite-reference"]')).toHaveValue('kg');
});

test('C3a.3 notes de la fiche : sous la comparaison, la plus récente en haut avec jj/mm et « par toi » ; Échap n’enregistre rien ; une note s’AJOUTE ; sans note : « – ⓘ »', async ({ page }) => {
  await demarrer(page);
  await expect(notes(page).locator('.fa-note')).toHaveCount(1); // la note archivée n'est pas montrée
  await expect(notes(page).locator('.fa-note').first()).toHaveText('Même colle, conditionnement différent · 10/12 · par toi');
  await notes(page).locator('[data-action="ajouter-note"]').click();
  const zone = notes(page).locator('[data-champ="note"]');
  await zone.fill('Brouillon jeté');
  await expect(notes(page).locator('[data-role="compteur-note"]')).toHaveText('14 / 2 000');
  await zone.press('Escape');
  await expect(zone).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
  await notes(page).locator('[data-action="ajouter-note"]').click();
  await zone.fill('Dimension à confirmer avec le fournisseur');
  await zone.press('Control+Enter');
  await expect(notes(page).locator('.fa-note')).toHaveCount(2);
  await expect(notes(page).locator('.fa-note').first()).toHaveText(/^Dimension à confirmer avec le fournisseur · \d\d\/\d\d · par toi$/);
  expect(await appels(page)).toEqual([{ action: 'ajouter_note_article_reference', article_reference_id: 'r3', texte: 'Dimension à confirmer avec le fournisseur' }]);
  await notes(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${DOSSIER}C3a-3-notes-ordinateur.png`, animations: 'disabled' });
});

test('C3a.3 (suite) aucune note : « – » et ⓘ qui dit quoi écrire ; note vide refusée sous le champ', async ({ page }) => {
  const t = TABLES(); t.notes_articles_reference = [];
  await demarrer(page, { tables: t });
  await expect(notes(page).locator('[data-role="notes-vides"]')).toContainText('–');
  await expect(notes(page).locator('[data-role="notes-vides"] .bouton-info')).toHaveAttribute('aria-label', /Aucune note : clique sur ✎ pour écrire ce qui a été fait sur ce regroupement/);
  await notes(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${DOSSIER}C3a-3-notes-vides-ordinateur.png`, animations: 'disabled' });
  await notes(page).locator('[data-action="ajouter-note"]').click();
  await notes(page).locator('[data-action="enregistrer-note"]').click();
  await expect(notes(page).locator('[data-erreur="note"]')).toHaveText('La note est vide.');
  expect(await appels(page)).toEqual([]);
});

test('C3a.4 « Ranger dans » d’un article interne existant montre ses notes (fenêtre « Groupe » et sous-onglet « Rapprochement ») ; un nouvel article n’en a pas', async ({ page }) => {
  await demarrer(page);
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  const fenetre = page.locator('.dialogue-association');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-role="notes-ranger-dans"] .fa-note')).toHaveText(['Même colle, conditionnement différent · 10/12 · par toi']);
  await page.screenshot({ path: `${DOSSIER}C3a-4-ranger-dans-notes-ordinateur.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(fenetre).toHaveCount(0);
});

test('C3a.4 (suite) sous-onglet « Rapprochement » d’un article interne existant : ses notes sous « Ranger dans »', async ({ page }) => {
  const t = TABLES(); t.rapprochements_articles = t.rapprochements_articles.filter((r) => r.article_fournisseur_id !== 'a10');
  await demarrer(page, { tables: t, route: 'achatsarticles/rapprochement/r3/a10.a8.a9', attendre: false });
  await expect(page.locator('[data-role="onglet-rapprochement"] [data-role="notes-ranger-dans"] .fa-note')).toHaveText(['Même colle, conditionnement différent · 10/12 · par toi']);
});

test('C3a.4 (suite) nouvel article interne (pas encore créé) : pas de bloc « Notes »', async ({ page }) => {
  const t2 = TABLES(); t2.rapprochements_articles = [];
  await demarrer(page, { tables: t2, route: 'achatsarticles/rapprochement/a8.a9', attendre: false });
  await expect(page.locator('[data-role="onglet-rapprochement"] [data-role="rapprochement-titre"]')).toHaveText('Nouvel article interne');
  await expect(page.locator('[data-role="notes-ranger-dans"]')).toHaveCount(0);
});

test('C3a.5 base sans la 097 : Notes « – ⓘ » et crayon grisé, crayon de l’unité grisé (même raison) ; le nom reste modifiable ; panne passagère : crayon actif', async ({ page }) => {
  await demarrer(page, { c3: { sans097: true } });
  await expect(notes(page)).toHaveAttribute('data-etat', 'definitif');
  await expect(notes(page).locator('[data-role="notes-indisponibles"] .bouton-info')).toHaveAttribute('aria-label', /Pas disponible sur cette base pour l’instant\./);
  await expect(notes(page).locator('[data-action="ajouter-note"]')).toHaveAttribute('data-role', 'crayon-grise');
  for (const place of ['unite-ligne', 'fiche-bloc-resume']) {
    await expect(fiche(page).locator(`[data-role="${place}"] [data-action="modifier-unite"]`)).toHaveAttribute('data-role', 'crayon-grise');
  }
  await expect(fiche(page).locator('[data-action="renommer-article"]')).toBeEnabled();
  await page.screenshot({ path: `${DOSSIER}C3a-5-sans-097-ordinateur.png`, animations: 'disabled' });
});

test('C3a.5 (suite) lecture des notes en panne passagère : « – ⓘ » « Les notes n’ont pas pu être lues », crayon actif', async ({ page }) => {
  await demarrer(page, { pannes: ['notes_articles_reference'] });
  await expect(notes(page).locator('[data-role="notes-non-lues"] .bouton-info')).toHaveAttribute('aria-label', /Les notes n’ont pas pu être lues\. Réessaie plus tard\./);
  await expect(notes(page).locator('[data-action="ajouter-note"]')).toBeEnabled();
});

test('C3a.6 « Gérer les articles du groupe » (bouton secondaire, plus de « Modifier ») ouvre la fenêtre « Groupe » ; décocher « Garder » retire toujours l’article', async ({ page }) => {
  await demarrer(page);
  await expect(fiche(page).locator('[data-action="modifier-groupe"]')).toHaveCount(0);
  const gerer = fiche(page).locator('[data-action="gerer-groupe"]');
  await expect(gerer).toHaveText('Gérer les articles du groupe');
  await expect(gerer).toHaveClass(/bouton-secondaire/);
  await capture(page, 'C3a-6-fiche-apres');
  await gerer.click();
  const fenetre = page.locator('.dialogue-association');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('tr[data-article="a10"] input[type=checkbox]').uncheck();
  await page.screenshot({ path: `${DOSSIER}C3a-6-gerer-groupe-ordinateur.png`, animations: 'disabled' });
  await page.locator('[data-action="assoc-enregistrer"]').click();
  // La confirmation « Tu confirmes ? » s'affiche ; son bouton n'agit qu'après un court délai (anti double-clic) : on reclique jusqu'à ce que la fenêtre se ferme.
  await expect(fenetre.locator('.avertissement-fort')).toBeVisible();
  await expect(async () => {
    if (await fenetre.count()) await page.locator('[data-action="assoc-enregistrer"]').click();
    await expect(fenetre).toHaveCount(0, { timeout: 300 });
  }).toPass({ timeout: 5000 });
  expect((await page.evaluate(() => window.__appels.map((a) => [a.action, a.article_fournisseur_id])))).toContainEqual(['dissocier_rapprochement', 'a10']);
});

/** r3 après un changement d'unité (le 15/12) : ses trois liens validés le sont d'avant (T0). */
const TABLES_CHANGEE = () => { const t = TABLES(); t.articles_reference.find((r) => r.id === 'r3').unite_changee_le = '2026-12-15T09:00:00Z'; return t; };

test('C3a.6 (suite) fenêtre « Groupe » : les coefficients d’avant le changement d’unité sont renvoyés tels quels par « Enregistrer », et le badge de la fiche disparaît', async ({ page }) => {
  await demarrer(page, { tables: TABLES_CHANGEE() });
  await expect(fiche(page).locator('[data-role="coef-avant-changement"]')).toHaveCount(3);
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  const fenetre = page.locator('.dialogue-association');
  await expect(fenetre).toContainText('3 coefficients datent d’avant le changement d’unité : « Enregistrer » les confirme.');
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(fenetre).toHaveCount(0);
  const valides = (await appels(page)).filter((a) => a.action === 'valider_rapprochement' && ['a8', 'a9', 'a10'].includes(a.article_fournisseur_id)).map((a) => [a.article_fournisseur_id, a.coefficient]).sort();
  expect(valides).toEqual([['a10', 1], ['a8', 1], ['a9', 1]]);
  await page.evaluate(() => { location.hash = '#/achatsarticles/article/r3'; });
  await expect(fiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Colle à bois');
  await expect(fiche(page).locator('[data-role="coef-avant-changement"]')).toHaveCount(0);
});

test('C3a.6 (suite) fenêtre « Groupe » : l’unité de référence change pendant que la fenêtre est ouverte : rien n’est écrit, le message le dit', async ({ page }) => {
  await demarrer(page);
  await fiche(page).locator('[data-action="gerer-groupe"]').click();
  const fenetre = page.locator('.dialogue-association');
  await expect(fenetre).toBeVisible();
  await fenetre.locator('tr[data-article="a10"] input[type=checkbox]').uncheck();
  await page.evaluate(() => { window.__base.tables.articles_reference.find((r) => r.id === 'r3').unite_reference = 'kg'; });
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(fenetre.locator('.avertissement-fort')).toBeVisible();
  await expect(async () => {
    if (await fenetre.count()) await page.locator('[data-action="assoc-enregistrer"]').click({ timeout: 300 });
    await expect(fenetre).toContainText('L’unité de référence de cet article interne a changé depuis que tu as ouvert cette fenêtre. Rien n’a été enregistré', { timeout: 300 });
  }).toPass({ timeout: 5000 });
  const ecritures = (await appels(page)).filter((a) => ['valider_rapprochement', 'dissocier_rapprochement', 'refuser_suggestion'].includes(a.action));
  expect(ecritures).toEqual([]);
});
