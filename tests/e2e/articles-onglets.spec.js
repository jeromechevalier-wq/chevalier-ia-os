// PR « Articles sur les onglets à deux niveaux » (rang 3 sur 4, 05/12/2026) : un clic sur une ligne d'article GROUPÉ ouvre l'onglet de l'article interne, avec la fiche (conclusion, UN tableau de
// comparaison, Résumé, courbe en euros) dans le sous-onglet « Fiche de l'article » ; un article lu (la ligne d'un fournisseur) et une facture s'ouvrent en sous-onglets. Un test par critère (le nom commence
// par son numéro B1 à B9), ordinateur seulement, UNE capture par critère dans captures/articles-onglets/. Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js) + les tables des articles servies ici.
// Noms inventés ; aucun prénom, aucune vraie donnée. Exemple chiffré à 100 € : le moins cher à 100 €, les autres à 105 € (écart 5 %, rouge) et 110 € (10 %).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, montrerEntree, masquerMenu } from './outils.js';
import { AN, AVANT, coutArticle, libelleCout, texteCase } from './_couts-hausses.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { premiereLigneVisible, premiereLigneSousLesOnglets } from './_premiere-ligne.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/articles-onglets/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });
const capturerHaut = (page, nom, hauteur = 800) => capture(page, nom, { clip: { x: 0, y: 0, width: 1280, height: hauteur } });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const hash = (page) => page.evaluate(() => location.hash);
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu, son état est gardé dans la mémoire de page.
const ongletListe = (page) => page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]');
const ongletArticle = (page) => onglets(page).filter({ hasText: /^Ciment gris/ });
const lectures = (page, nom) => page.evaluate((n) => window.__appelsArticles.filter((a) => a === n).length, nom);

const ARTICLE = 'Ciment gris 35 kg';
// Les titres d'onglet sont raccourcis à 12 caractères (le nom entier est dans le title). La liste « Articles » est une PAGE, sans onglet (06/12/2026).
const TA = 'Ciment gris …';
const FICHE_AR = '[data-role="onglet-article"]';
const LU_AR = '[data-role="onglet-article-lu"]';
const FERMER_ARTICLE = `${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${ARTICLE}"]`;

const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
/** Les articles : r1 « Ciment gris 35 kg » (unité : sac), groupé chez trois fournisseurs (A, B, C, classés par dépense) ; a9 est un article libre (aucun article interne). */
const TABLES = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Matériaux Vallon' }, { id: 'f2', nom: 'Négoce Orvaline' }, { id: 'f3', nom: 'Dépôt des Pins' }],
  articles_fournisseur: [
    { id: 'a1', fournisseur_id: 'f1', reference: 'CIM-35', designation: 'Ciment gris sac 35 kg', unite: 'sac', created_at: '2026-01-10T10:00:00Z' },
    { id: 'a2', fournisseur_id: 'f2', reference: null, designation: 'Ciment CEM II 35 kg', unite: 'sac', created_at: '2026-01-10T10:00:00Z' },
    { id: 'a3', fournisseur_id: 'f3', reference: 'C35', designation: 'Ciment gris 35 kg palette', unite: 'sac', created_at: '2026-01-10T10:00:00Z' },
    { id: 'a9', fournisseur_id: 'f1', reference: null, designation: 'Pointe tête plate', unite: 'kg', created_at: '2026-01-10T10:00:00Z' },
  ],
  articles_reference: [{ id: 'r1', nom: ARTICLE, unite_reference: 'sac', actif: true }],
  rapprochements_articles: ['a1', 'a2', 'a3'].map((id) => ({ article_fournisseur_id: id, article_reference_id: 'r1', coefficient: 1, valide_le: '2026-02-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false })),
  // Les lignes lues par la liste : quantité et montant (l'exemple à 100 € : A 105, B 110, C 100 le sac).
  lignes_facture: [
    { id: 'l1', article_fournisseur_id: 'a1', quantite: 4, montant_ht: 420, facture_id: 'h9' },
    { id: 'l2', article_fournisseur_id: 'a1', quantite: 2, montant_ht: 210, facture_id: 'h1' },
    { id: 'l3', article_fournisseur_id: 'a2', quantite: 3, montant_ht: 330, facture_id: 'h9' },
    { id: 'l4', article_fournisseur_id: 'a3', quantite: 1, montant_ht: 100, facture_id: 'h1' },
  ],
  // Les lignes d'achat de la fiche (vue v_td_prix_lignes) : date, facture, numéro, chantier (l2 sans chantier : « – »).
  v_td_prix_lignes: [
    { ligne_id: 'l1', article_fournisseur_id: 'a1', date_prix: jour(40), fournisseur: 'Matériaux Vallon', nom_agence: null, ville: null, unite: 'sac', quantite: 4, montant_ht: 420, unite_reference: 'sac', prix_unite_reference: 105, facture_id: 'h9', numero: 'FA-2026-0300', chantier_id: 'c1', chantier: 'Villa Orvaline' },
    { ligne_id: 'l2', article_fournisseur_id: 'a1', date_prix: jour(90), fournisseur: 'Matériaux Vallon', nom_agence: null, ville: null, unite: 'sac', quantite: 2, montant_ht: 210, unite_reference: 'sac', prix_unite_reference: 105, facture_id: 'h1', numero: 'BD-55102', chantier_id: null, chantier: null },
    { ligne_id: 'l3', article_fournisseur_id: 'a2', date_prix: jour(60), fournisseur: 'Négoce Orvaline', nom_agence: null, ville: null, unite: 'sac', quantite: 3, montant_ht: 330, unite_reference: 'sac', prix_unite_reference: 110, facture_id: 'h9', numero: 'FA-2026-0300', chantier_id: 'c1', chantier: 'Villa Orvaline' },
    { ligne_id: 'l4', article_fournisseur_id: 'a3', date_prix: jour(20), fournisseur: 'Dépôt des Pins', nom_agence: null, ville: null, unite: 'sac', quantite: 1, montant_ht: 100, unite_reference: 'sac', prix_unite_reference: 100, facture_id: 'h1', numero: 'BD-55102', chantier_id: null, chantier: null },
  ],
  // Le coût de la hausse (carnets, 137) : depuis l'an dernier A 40 € (+4 % de 1 000 €) et B 100 € (+10 % de 1 000 €), C sans calcul ; depuis cette année A −10 €, les deux autres sans calcul.
  v_carnets_hausses: [['a1', AVANT, 40, 4], ['a2', AVANT, 100, 10], ['a3', AVANT, null, null], ['a1', AN, -10, -1], ['a2', AN, null, null], ['a3', AN, null, null]]
    .map(([id, annee, total, pct]) => ({ ...coutArticle(id, annee, total, pct, { unite_normalisee: 'sac' }), carnet_id: `k-${id}-${annee}`, designation: { a1: 'Ciment gris sac 35 kg', a2: 'Ciment CEM II 35 kg', a3: 'Ciment gris 35 kg palette' }[id], reference: null })),
  carnets_hausses_lignes: [['a1', AVANT, 104, 40], ['a2', AVANT, 110, 100], ['a1', AN, 99, -10]].map(([id, annee, prix, montant]) => ({ ligne_id: `kl-${id}-${annee}`, carnet_id: `k-${id}-${annee}`, facture_id: 'h9', date_achat: `${annee}-01-01`, quantite: 10, unite_normalisee: 'sac', prix_paye: prix, compte: true, montant })),
  // Le surcoût sur un an calculé par la base : A 100 €, B 50 € de trop par rapport à C, le moins cher.
  v_hausses_cartes: [
    { article_fournisseur_id: 'a1', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a3', surcout_an: 100 },
    { article_fournisseur_id: 'a2', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a3', surcout_an: 50 },
  ],
  // Les deux montants (migration 047) : A et B plus chers que C, le moins cher (au dernier prix comme au prix moyen). A : 100 € et 90 € ; B : 50 € et 40 € ; C : aucun montant (« le moins cher »).
  v_hausses_calcul_surcout: [
    { article_fournisseur_id: 'a1', article_reference_id: 'r1', fournisseur_id: 'f1', fournisseur: 'Matériaux Vallon', quantite_periode: 6, montant_periode: 630, nb_achats_periode: 2, periode_mois: 12, mois_couverts: 9,
      article_moins_cher_id: 'a3', fournisseur_moins_cher: 'Dépôt des Pins', prix_dernier: 105, date_dernier: jour(40), prix_moins_cher: 100, date_moins_cher: jour(20), ecart_unitaire: 5, surcout_periode: 30, surcout_an: 100,
      prix_moyen: 105, article_moins_cher_moyen_id: 'a3', fournisseur_moins_cher_moyen: 'Dépôt des Pins', montant_periode_moins_cher_moyen: 600, quantite_periode_moins_cher_moyen: 6, prix_moyen_moins_cher: 100,
      ecart_unitaire_moyen: 5, surcout_periode_moyen: 30, surcout_an_moyen: 90, unite: 'sac' },
    { article_fournisseur_id: 'a2', article_reference_id: 'r1', fournisseur_id: 'f2', fournisseur: 'Négoce Orvaline', quantite_periode: 3, montant_periode: 330, nb_achats_periode: 1, periode_mois: 12, mois_couverts: 9,
      article_moins_cher_id: 'a3', fournisseur_moins_cher: 'Dépôt des Pins', prix_dernier: 110, date_dernier: jour(60), prix_moins_cher: 100, date_moins_cher: jour(20), ecart_unitaire: 10, surcout_periode: 30, surcout_an: 50,
      prix_moyen: 110, article_moins_cher_moyen_id: 'a3', fournisseur_moins_cher_moyen: 'Dépôt des Pins', montant_periode_moins_cher_moyen: 300, quantite_periode_moins_cher_moyen: 3, prix_moyen_moins_cher: 100,
      ecart_unitaire_moyen: 10, surcout_periode_moyen: 30, surcout_an_moyen: 40, unite: 'sac' },
    { article_fournisseur_id: 'a3', article_reference_id: 'r1', fournisseur_id: 'f3', fournisseur: 'Dépôt des Pins', quantite_periode: 1, montant_periode: 100, nb_achats_periode: 1, periode_mois: 12, mois_couverts: 9,
      article_moins_cher_id: null, fournisseur_moins_cher: null, prix_dernier: 100, date_dernier: jour(20), prix_moins_cher: null, date_moins_cher: null, ecart_unitaire: null, surcout_periode: null, surcout_an: null,
      prix_moyen: 100, article_moins_cher_moyen_id: null, fournisseur_moins_cher_moyen: null, montant_periode_moins_cher_moyen: null, quantite_periode_moins_cher_moyen: null, prix_moyen_moins_cher: null,
      ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null, unite: 'sac' },
  ],
  v_hausses_surcout_lignes: [
    { article_fournisseur_id: 'a1', article_reference_id: 'r1', fournisseur_id: 'f1', fournisseur: 'Matériaux Vallon', ligne_id: 'l1', facture_id: 'h9', numero: 'FA-2026-0300', date_prix: jour(40), quantite: 4, montant_ht: 420, unite: 'sac',
      ecart_unitaire: 5, surcout_ligne: 20, ecart_unitaire_moyen: 5, surcout_ligne_moyen: 20, article_moins_cher_id: 'a3', article_moins_cher_moyen_id: 'a3', mois_couverts: 9 },
  ],
  v_td_articles_poids: [], v_refus_rapprochements: [], v_reglages_achats: [{ periode_mois: 12 }],
});

/**
 * Connecte la personne avec le faux réseau de Factures + les tables des articles. `ancienne` : le crochet des émulateurs qui rejoue l'ancienne façon (un clic de ligne ouvre la fenêtre « Groupe », B8).
 * `pannes` : tables qui répondent une erreur. `route` : l'adresse de départ.
 */
async function demarrer(page, { ancienne = false, route = 'achatsarticles/liste', pannes = [] } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ tables, ancienne: a, pannes: p }) => {
    if (a) window.__articlesAncienne = true;
    window.__tablesArticles = structuredClone(tables);
    window.__appelsArticles = [];
    window.__pannesArticles = new Set(p);
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const PROPRES = new Set(['articles_fournisseur', 'articles_reference', 'rapprochements_articles', 'lignes_facture', 'v_td_prix_lignes', 'v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_carnets_hausses', 'carnets_hausses_lignes', 'v_td_articles_poids', 'v_refus_rapprochements', 'v_reglages_achats']);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const nom = u.pathname.replace('/rest/v1/', '');
      if (!u.pathname.startsWith('/rest/v1/')) return f(url, init);
      if (nom === 'fournisseurs') { // ceux de Factures (la page Examiner) + ceux des articles
        const r = await f(url, init);
        const base = await r.clone().json();
        return liste([...base, ...window.__tablesArticles.fournisseurs]);
      }
      if (!PROPRES.has(nom) || (nom === 'lignes_facture' && u.searchParams.get('facture_id'))) return f(url, init);
      window.__appelsArticles.push(nom);
      if (window.__pannesArticles.has(nom)) return rep({ message: 'panne' }, 500);
      let lignes = window.__tablesArticles[nom];
      for (const [cle, val] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
        const [op, ...reste] = val.split('.');
        const v = reste.join('.');
        if (op === 'eq') lignes = lignes.filter((l) => String(l[cle]) === v);
        else if (op === 'gt') lignes = lignes.filter((l) => Number(l[cle]) > Number(v));
        else if (op === 'in') { const ids = JSON.parse(`[${v.slice(1, -1)}]`); lignes = lignes.filter((l) => ids.includes(l[cle])); }
      }
      return liste(lignes);
    };
  }, { tables: TABLES(), ancienne, pannes });
  await connecter(page, undefined, { route });
}
async function attendreListe(page) {
  await deplierTout(page); await expect(ligne(page, 'a1')).toBeVisible();
}
async function attendreFiche(page) {
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toBeVisible();
}
/** Ouvre la fiche depuis la liste (clic sur la ligne de l'article a1, groupé). */
async function ouvrirFiche(page) {
  await attendreListe(page);
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
}

test('B1 un clic sur une ligne d’article groupé ouvre l’onglet de l’article, un seul par article ; la liste garde sa recherche', async ({ page }) => {
  await demarrer(page);
  await attendreListe(page);
  expect(await noms(page)).toEqual([]);
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('ciment');
  await expect(ligne(page, 'a9')).toHaveCount(0);
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TA]);
  await expect(actif(page)).toHaveAttribute('title', ARTICLE);
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne']);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
  await expect(page.locator('table.tableau tr[data-article]')).toHaveCount(0); // la liste n'est plus montée derrière
  await capturerHaut(page, 'B1-onglet-article-ordinateur', 900);
  // l'onglet de la liste : la recherche est gardée ; le clic sur un AUTRE article du même groupe rouvre le MÊME onglet
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await attendreListe(page);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un article' })).toHaveValue('ciment');
  await expect(ligne(page, 'a9')).toHaveCount(0);
  await ligne(page, 'a2').locator('td').nth(2).click();
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TA]);
  // un article libre (aucun article interne) ouvre SON onglet, sans fenêtre (07/12/2026)
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('');
  await ligne(page, 'a9').locator('td').nth(2).click();
  await expect(page.locator('[data-role="onglet-article-seul"] [data-role="fiche-titre"]')).toBeVisible();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await expect(onglets(page)).toHaveCount(2);
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet Pointe tête plate"]`).click();
  await expect(onglets(page)).toHaveCount(1);
  // la croix de l'onglet de l'article le ferme vraiment
  await onglets(page).filter({ hasText: /^Ciment gris/ }).click();
  await attendreFiche(page);
  await page.locator(FERMER_ARTICLE).click();
  await expect(actif(page)).toHaveCount(0); // plus d'onglet : la dernière page affichée (la liste)
  await page.waitForTimeout(500);
  expect(await noms(page)).toEqual([]);
});

test('B1 (suite) avec un bandeau fixé en haut, la première ligne reste visible : liste des articles (sans puis avec un onglet ouvert) « Comparaison des fournisseurs » « Factures où il apparaît » et fenêtre « Article fournisseur »', async ({ page }) => {
  await demarrer(page);
  await attendreListe(page);
  const liste = page.locator('table.tableau-liste-unique:visible').first();
  await premiereLigneVisible(page, liste, 'liste des articles sans onglet');
  await ouvrirFiche(page);
  await premiereLigneVisible(page, page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`), 'fiche article interne, Comparaison des fournisseurs');
  await page.locator(`${FICHE_AR} tr[data-membre="a1"] td`).nth(1).click();
  const facturesLu = page.locator('[data-role="factures-lu"]');
  await expect(facturesLu.locator('tbody tr[data-ligne]')).toHaveCount(2);
  await premiereLigneVisible(page, facturesLu, 'fiche article fournisseur, Factures où il apparaît');
  await page.evaluate(() => { window.__articlesAncienne = true; }); // la fenêtre « Article fournisseur » reste le repli sans onglets : on la rejoue
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await attendreListe(page);
  await expect(onglets(page)).toHaveCount(1);
  await premiereLigneVisible(page, liste, 'liste des articles avec un onglet ouvert');
  await ligne(page, 'a9').locator('td').nth(2).click(); // un article libre : la fenêtre « Article fournisseur »
  const dialogue = page.locator('.dialogue-association');
  await expect(dialogue).toBeVisible();
  await premiereLigneVisible(page, dialogue.locator('table.tableau').first(), 'fenêtre « Article fournisseur »');
});

test('B2 plus de phrase de conclusion : le moins cher se lit dans le tableau (étiquette) et le total du coût de la hausse dans les Repères', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  const fiche = page.locator(FICHE_AR);
  await expect(fiche.locator('[data-role="conclusion"]')).toHaveCount(0);
  await expect(fiche).not.toContainText('est le moins cher');
  await expect(fiche.locator('tr[data-membre="a3"] [data-role="moins-cher"]')).toHaveText('Le moins cher'); // C, 100 € le sac
  await expect(fiche.locator('[data-role="bloc-reperes"]')).toContainText(/140\s€/); // le total (A + B) est là
  await capturerHaut(page, 'B2-comparaison-ordinateur', 420);
});

test('B3 UN seul tableau de comparaison : lettres, « Le moins cher », écart rouge dès 5 %', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toHaveCount(1);
  const lignes = page.locator(`${FICHE_AR} [data-role="tableau-comparaison"] tbody tr[data-membre]`);
  await expect(lignes).toHaveCount(3);
  // trié A, B, C (SIMPLIF-FICHE, 19/12/2026) : A (105 €), B (110 €), C (100 €, le moins cher, sa ligne mise en valeur) ; plus de « moins cher en premier »
  await expect(lignes.nth(0)).toHaveAttribute('data-membre', 'a1');
  await expect(lignes.nth(1)).toHaveAttribute('data-membre', 'a2');
  await expect(lignes.nth(2)).toHaveAttribute('data-membre', 'a3');
  await expect(lignes.nth(2)).toHaveClass(/fa-ligne-moins-cher/);
  await expect(page.locator(`${FICHE_AR} .fa-ligne-moins-cher`)).toHaveCount(1);
  // les lettres restent celles de la dépense : A = 630 € (a1), B = 330 € (a2), C = 100 € (a3)
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a1"]`)).toHaveAttribute('data-lettre', 'A');
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a2"]`)).toHaveAttribute('data-lettre', 'B');
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a3"]`)).toHaveAttribute('data-lettre', 'C');
  await expect(page.locator(`${FICHE_AR} [data-role="moins-cher"]`)).toHaveCount(1);
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a3"] [data-role="moins-cher"]`)).toHaveText('Le moins cher');
  const a = page.locator(`${FICHE_AR} tr[data-membre="a1"] [data-role="ecart"]`);
  await expect(a).toHaveAttribute('data-fort', '1'); // 105 € contre 100 € : 5,0 %, rouge dès 5 %
  await expect(a).toHaveAttribute('data-pct', '5');
  await expect(a).toContainText(/\+5,00\s€/);
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a2"] [data-role="ecart"]`)).toHaveAttribute('data-pct', '10');
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a3"] [data-role="ecart"]`)).toHaveText('–'); // le moins cher n'a pas d'écart
  const fond = (id) => page.locator(`${FICHE_AR} tr[data-membre="${id}"] [data-role="ecart"]`).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('a1')).not.toBe('rgba(0, 0, 0, 0)'); // l'écart fort est coloré (rouge) ; le sens est aussi dit en mots (title)
  await expect(page.locator(`${FICHE_AR} tr[data-membre="a1"] [data-role="ecart"]`)).toHaveAttribute('title', /5 ?% ou plus/);
  await capture(page, 'B3-comparaison-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 640 } });
});

test('B4 la quantité est à côté de « Acheté 12 mois » ; le coût de la hausse de l’article est dans les Repères, une ligne par date de départ', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  const fiche = page.locator(FICHE_AR);
  await expect(fiche.locator('[data-ligne="achete"], [data-champ="achete"], [data-cle="achete"]').first()).toContainText(/Acheté/);
  await expect(fiche.locator('[data-role="quantite"]')).toHaveText('10 sac'); // 6 + 3 + 1 sacs
  const texte = await fiche.innerText();
  expect(texte).toMatch(/Acheté[^\n]*\n?[^\n]*1\s?060\s€\s·\s10 sac/); // 630 + 330 + 100 €, à côté de la quantité
  expect(texte).toMatch(/Prix moyen 12 mois/); // gardé
  const repere = (annee) => fiche.locator(`[data-ligne="cout${annee}"]`);
  await expect(repere(AVANT).locator('dt')).toHaveText(libelleCout(AVANT));
  expect(await texteCase(repere(AVANT).locator('[data-role="cout-montant"]'))).toBe('140 € · +7 % · 1 sans calcul'); // 40 + 100 ; (4 % × 1 000 + 10 % × 1 000) / 2 000
  expect(await texteCase(repere(AN).locator('[data-role="cout-montant"]'))).toBe('−10 € · −1 % (baisse) · 2 sans calcul');
  // L'ⓘ : la même bulle que sur la fiche du fournisseur, lue au clic seulement.
  expect(await lectures(page, 'carnets_hausses_lignes')).toBe(0);
  await repere(AVANT).locator('[data-role="voir-calcul-cout"] summary').click();
  await expect(repere(AVANT).locator('[data-role="detail-cout"] tbody tr')).toHaveCount(2);
  await expect(repere(AVANT).locator('[data-role="total-cout"]')).toHaveText(/Total\s*140\s€/);
  expect(await lectures(page, 'carnets_hausses_lignes')).toBe(1);
  await repere(AVANT).scrollIntoViewIfNeeded();
  await capture(page, 'B4-bulle-cout-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await repere(AVANT).locator('[data-role="voir-calcul-cout"] summary').click();
  await expect(fiche.locator('[data-role="fiche-bloc-resume"]')).toHaveCount(0); // « Résumé et détails » est supprimé
  const resume = fiche.locator('[data-role="bloc-reperes"]');
  await resume.scrollIntoViewIfNeeded();
  await resume.screenshot({ path: `${DOSSIER}B4-quantite-cout-ordinateur.png`, animations: 'disabled' });
});

test('B5 la courbe est en euros à l’unité (plus en base 100) ; la fiche reste lisible sans les achats', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  const bloc = page.locator(`${FICHE_AR} [data-role="bloc-courbe"]`);
  await expect(bloc).toContainText('Évolution des prix'); // un seul titre : celui du bloc (Q3 du 06/12)
  await expect(bloc.locator('[data-mode="euros"]')).toHaveCount(1);
  expect(await bloc.innerText()).not.toMatch(/base 100/i);
  await expect(bloc.locator('canvas, svg').first()).toBeVisible();
  await bloc.scrollIntoViewIfNeeded();
  await bloc.screenshot({ path: `${DOSSIER}B5-courbe-ordinateur.png`, animations: 'disabled' });
});

test('B5 (suite) achats illisibles : la fiche s’ouvre quand même, la courbe dit « Réessayer », les cases manquantes affichent « – » et ⓘ', async ({ page }) => {
  await demarrer(page, { pannes: ['v_td_prix_lignes', 'v_hausses_cartes'] });
  await ouvrirFiche(page);
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"] tbody tr[data-membre]`)).toHaveCount(3);
  await expect(page.locator(`${FICHE_AR} [data-role="bloc-courbe"] [data-action="reessayer-prix"]`)).toBeVisible();
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"] tbody`)).toContainText('–'); // « – » dans les cases sans valeur (avec leur ⓘ)
});

test('B6 un clic sur une ligne du tableau ouvre l’article lu en sous-onglet « A · désignation » ; une facture s’ouvre en sous-onglet partagé', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  await page.locator(`${FICHE_AR} tr[data-membre="a1"] td`).nth(1).click();
  await expect(page.locator(`${LU_AR} [data-role="fiche-titre"]`)).toBeVisible();
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne', 'A · Ciment gris sac 35 kg']);
  expect(await noms(page)).toEqual([TA]); // pas de second onglet
  expect(await hash(page)).toBe('#/achatsarticles/lu/r1/a1');
  const lu = page.locator(LU_AR);
  await expect(lu.locator('[data-ligne="designation"]')).toContainText('Ciment gris sac 35 kg');
  await expect(lu.locator('[data-ligne="reference"]')).toContainText('CIM-35');
  await expect(lu.locator('[data-ligne="designation"] [data-cadenas], [data-ligne="designation"] .cadenas, [data-ligne="designation"] button').first()).toBeVisible(); // le cadenas : lu sur la facture
  await expect(lu.locator('[data-role="dernier-prix-lu"]')).toContainText(/105,00\s€/);
  await expect(lu.locator('[data-role="ecart-lu"]')).toHaveCount(0); // l'article lu ne compare plus (07/12/2026)
  await expect(lu).not.toContainText('moins cher');
  const lignes = lu.locator('[data-role="factures-lu"] tbody tr[data-ligne]');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.first()).toContainText('FA-2026-0300');
  await expect(lignes.first()).toContainText(/4 sac/); // la quantité de la ligne
  await expect(lignes.first().locator('[data-role="chantier-ligne"]')).toHaveText('Villa Orvaline');
  await expect(lignes.nth(1).locator('[data-role="chantier-ligne"]')).not.toHaveText('Villa Orvaline'); // facture sans chantier : « – » et ⓘ
  await expect(lu.locator('[data-role="total-quantites"]')).toContainText(/6 sac en tout/);
  await capturerHaut(page, 'B6-article-lu-ordinateur', 900);
  // une facture : sous-onglet (la page Examiner du module Factures), un seul par facture
  await lignes.first().locator('td').nth(1).click();
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche de l’article interne', 'A · Ciment gris sac 35 kg', 'FA-2026-0300']);
  expect(await hash(page)).toBe('#/achatsfactures/article/r1/h9');
  expect(await noms(page)).toEqual([TA]);
  // retour à la fiche par le premier sous-onglet ; la croix de la facture ramène à l'article lu
  await page.locator(`${SOUS} [role="tab"]`).first().click();
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
});

test('B7 « Gérer les articles du groupe » ouvre la même fenêtre « Groupe » qu’avant, sans onglet piégé sur une adresse de passage', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  await page.locator(`${FICHE_AR} [data-action="gerer-groupe"]`).click(); // C3-2a : « Gérer les articles du groupe » remplace « Modifier »
  await expect(page.locator('.dialogue-association')).toBeVisible();
  await expect(page.locator('.dialogue-association')).toContainText(ARTICLE);
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste'); // l'adresse de passage (liste/groupe/<id>) est remplacée
  expect(await noms(page)).toEqual([TA]);
  await capture(page, 'B7-gerer-groupe-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await page.keyboard.press('Escape');
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  // Fable 5 : à la fermeture de la fenêtre (Annuler, Échap, Enregistrer), la personne revient à l'onglet de l'article, relu par sa fiche
  await attendreFiche(page);
  await expect(actif(page)).toHaveAttribute('title', ARTICLE);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
  // le clic sur l'onglet de la liste montre la liste (pas la fenêtre qui se rouvre) ; celui de l'article, sa fiche
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await attendreListe(page);
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await onglets(page).filter({ hasText: /^Ciment gris/ }).click();
  await attendreFiche(page);
});

test('B7 (suite) « Gérer les articles du groupe » d’un groupe qui n’existe plus : « Groupe introuvable » (jamais un clic sans réponse), retour à l’article', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste/groupe/inconnu' });
  await expect(page.getByText(/Article interne introuvable/)).toBeVisible();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await attendreListe(page);
});

test('B7 (suite) « Gérer les articles du groupe » quand la liste est illisible : « Groupe introuvable » aussi', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste/groupe/r1', pannes: ['rapprochements_articles'] });
  await expect(page.getByText(/Article interne introuvable/)).toBeVisible();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
});

test('B8 repli sans la coque d’onglets : un clic de ligne ouvre la fenêtre « Groupe » comme avant', async ({ page }) => {
  await demarrer(page, { ancienne: true });
  await attendreListe(page);
  await ligne(page, 'a1').locator('td').nth(2).click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
  expect(await noms(page)).toEqual([]); // aucun onglet d'article ; `poste` reste donné (le crochet ne coupe que la décision du clic)
  await capture(page, 'B8-repli-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await page.keyboard.press('Escape');
});

test('B9 adresses ouvertes à froid : fiche, article lu, facture ; la croix ferme pour de bon ; article introuvable', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/article/r1' });
  await attendreFiche(page);
  await expect(actif(page)).toHaveAttribute('title', ARTICLE); // nommé d'après l'article lu
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne']);
  await page.locator(FERMER_ARTICLE).click();
  await page.waitForTimeout(500);
  expect((await noms(page)).filter((n) => n.startsWith('Ciment'))).toHaveLength(0); // il ne se rouvre pas
});

test('B9 (suite) article lu ouvert à froid : sous-onglets Fiche + « A · … », la fiche s’ouvre par le premier', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1' });
  await expect(page.locator(`${LU_AR} [data-role="fiche-titre"]`)).toBeVisible();
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche de l’article interne', 'A · Ciment gris sac 35 kg']);
  await expect(actif(page)).toHaveAttribute('title', ARTICLE);
  await page.locator(`${SOUS} [role="tab"]`).first().click();
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
});

test('B9 (suite) facture ouverte à froid depuis un article : sous-onglets Fiche + facture ; sans facture, la fiche', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/article/r1/a1' });
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche de l’article interne', 'FA-2026-0412']);
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  await expect(actif(page)).toHaveAttribute('title', ARTICLE); // Fable 1 : le nom de l'article interne est lu AVANT tout clic (pas « Article » en attendant d'ouvrir la fiche)
  expect(await noms(page)).toEqual([TA]);
  await page.locator(`${SOUS} [role="tab"]`).first().click(); // « Fiche de l'article » : la fiche, pas un onglet piégé
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
  await expect(actif(page)).toHaveAttribute('title', ARTICLE);
});

test('B9 (suite) l’adresse achatsfactures/article/<id> sans facture mène à la fiche', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/article/r1' });
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
});

test('B9 (suite) un article inconnu dit qu’il est introuvable', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/article/inconnu' });
  await expect(page.locator('[data-role="article-introuvable"]')).toBeVisible();
  await expect(page.locator('[data-role="article-introuvable"]')).toContainText('introuvable');
});

test('B9 (suite) l’adresse de la liste ouverte à froid ne piège pas d’onglet : liste, puis article, puis retour', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste/a1' });
  await expect(ligne(page, 'a1')).toBeVisible();
  expect(await hash(page)).toBe('#/achatsarticles/liste/a1');
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await deplierTout(page); await expect(ligne(page, 'a1')).toBeVisible();
  expect(await hash(page)).toMatch(/^#\/achatsarticles\/liste/);
  await onglets(page).filter({ hasText: /^Ciment gris/ }).click();
  await attendreFiche(page);
  await page.locator(FERMER_ARTICLE).click();
  await expect(actif(page)).toHaveCount(0); // plus d'onglet : la dernière page affichée (la liste)
  await page.waitForTimeout(500);
  expect(await noms(page)).toEqual([]);
});

test('B9 (suite) la liste relit ses données au retour de l’onglet', async ({ page }) => {
  await demarrer(page);
  await attendreListe(page);
  const avant = await lectures(page, 'rapprochements_articles');
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await attendreListe(page);
  expect(await lectures(page, 'rapprochements_articles')).toBeGreaterThan(avant);
});

test('B9 (suite) liste illisible : « Réessayer » relit la liste', async ({ page }) => {
  await demarrer(page, { pannes: ['rapprochements_articles'] });
  const reessayer = page.locator('[data-action="reessayer"]').first();
  await expect(reessayer).toBeVisible();
  await expect(reessayer).toHaveText(/Réessayer/);
  await page.evaluate(() => window.__pannesArticles.clear());
  await reessayer.click();
  await attendreListe(page);
});

test('B5 (suite) achats illisibles sur l’article lu : « Les achats n’ont pas pu être lus » avec « Réessayer » (jamais « Réessaie »)', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/lu/r1/a1', pannes: ['v_td_prix_lignes'] });
  const bloc = page.locator(`${LU_AR} [data-role="bloc-factures-lu"]`);
  await expect(bloc).toContainText('Les achats n’ont pas pu être lus');
  await expect(bloc.locator('[data-action="reessayer"]')).toHaveText('Réessayer');
  await expect(page.locator(`${LU_AR} [data-ligne="designation"]`)).toContainText('Ciment gris sac 35 kg'); // le reste de l'article lu reste lisible
});

test('B10 lisible en sombre et en clair, sans défilement horizontal', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  const theme = (nom) => page.evaluate((t) => { document.documentElement.dataset.theme = t; }, nom);
  const fonds = [];
  for (const nom of ['sombre', 'clair']) {
    await theme(nom);
    await expect(page.locator('html')).toHaveAttribute('data-theme', nom);
    await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toBeVisible();
    fonds.push(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await capturerHaut(page, `B9-${nom}-ordinateur`, 700);
  }
  expect(fonds[0]).not.toBe(fonds[1]);
});

// Menu de gauche allumé sur la chose parente (décision de Jérôme du 06/12/2026, Q4).
test('M3 l’onglet d’un article allume « Articles » au menu', async ({ page }) => {
  await demarrer(page);
  await attendreListe(page);
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
  await expect(page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
});

test('N33 fiche de l’article : les Repères et le tableau de comparaison disent « Coût de la hausse depuis le 01/01/.. », plus de « Surcoût sur un an »', async ({ page }) => {
  await demarrer(page);
  await ouvrirFiche(page);
  const fiche = page.locator(FICHE_AR);
  await expect(fiche.locator('[data-role="tableau-comparaison"] thead th').last()).toHaveText(libelleCout(AVANT));
  const cout = (id) => texteCase(fiche.locator(`tr[data-membre="${id}"] td`).last());
  expect([await cout('a1'), await cout('a2')]).toEqual(['40 € · +4 %', '100 € · +10 %']);
  await expect(fiche.locator('tr[data-membre="a3"] td').last().locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(fiche.locator('[data-role="bloc-reperes"]')).toContainText(libelleCout(AN));
  await expect(fiche).not.toContainText(/Surcoût|En trop/);
  await capture(page, '../vue-negociations/N33-cout-fiche-article', { clip: { x: 0, y: 0, width: 1280, height: 720 } });
});

test('9 (A13) après défilement, liste des articles et fiche de l’article interne : la première ligne reste entièrement visible sous les onglets collés', async ({ page }) => {
  await demarrer(page);
  await page.setViewportSize({ width: 1400, height: 360 }); // menu affiché (au premier lancement) : le tableau tient en largeur dès 1400 px
  await ouvrirFiche(page);
  await premiereLigneSousLesOnglets(page, page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`), 'fiche article interne');
  await capture(page, 'A13-9-fiche-article', { clip: { x: 0, y: 0, width: 900, height: 700 } });
  await montrerEntree(page, 'achatsarticles/liste'); await ongletListe(page).click();
  await attendreListe(page);
  await premiereLigneSousLesOnglets(page, page.locator('table.tableau-liste-unique:visible').first(), 'liste des articles, onglet ouvert');
  await capture(page, 'A13-9-liste-articles', { clip: { x: 0, y: 0, width: 900, height: 700 } });
  await masquerMenu(page);
  await page.setViewportSize({ width: 1280, height: 360 });
  await premiereLigneSousLesOnglets(page, page.locator('table.tableau-liste-unique:visible').first(), 'liste des articles, menu masqué');
  await ouvrirFiche(page);
  await premiereLigneSousLesOnglets(page, page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`), 'fiche article interne, menu masqué');
});
