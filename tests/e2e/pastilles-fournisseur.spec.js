// PR « pastilles par fournisseur » (06/12/2026, dessins validés pastilles-diapo-1 à 4 du second cerveau, specs/pastilles-fournisseur) : sur la fiche d'un article interne, le tableau « Comparaison des fournisseurs »
// montre sous le nom de chaque fournisseur UNE pastille : l'état de cet article dans Prix et hausses (même règle, mêmes mots, mêmes couleurs que la colonne « État »). Un test par critère (le nom
// commence par son numéro P1 à P13), ordinateur seulement, UNE capture par critère dans captures/pastilles-fournisseur/ (jamais commitée). Faux réseau : celui des onglets des articles (Factures) + les vues
// d'état (v_hausses_etat, v_negociations, v_discussions). Exemple des dessins : A (105 €, à décider), B (110 €, à négocier), C (100 €, le moins cher, aucun état). Noms inventés, aucun prénom.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { poserBase, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/pastilles-fournisseur/', import.meta.url));
const BARRE = '[data-role="barre-postes"]';
const FICHE_AR = '[data-role="onglet-article"]';
const LU_AR = '[data-role="onglet-article-lu"]';
const BLOC = `${FICHE_AR} [data-role="bloc-comparaison"]`;
const etatsLus = (page) => expect(page.locator(BLOC)).toHaveAttribute('data-etats', 'lus'); // la fiche a reçu (ou n'a pas pu recevoir) l'état : alors seulement on contrôle une absence
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const rang = (page, membre) => page.locator(`${BLOC} tr[data-membre="${membre}"]`);
const pastilleDe = (page, membre) => rang(page, membre).locator('[data-role="etat-fournisseur"]');
const ARTICLE = 'Ciment gris 35 kg';
const sp = (t) => String(t).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
/** La capture du bloc de comparaison, clair OU sombre (le thème se pose sur la page ; le mot de la pastille est écrit : la couleur n'est jamais seule). */
async function capture(page, nom, theme = null) {
  if (theme) { await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme); await expect(page.locator('html')).toHaveAttribute('data-theme', theme); }
  await page.locator(BLOC).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
}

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
  v_hausses_etat: [], v_negociations: [], v_discussions: [], v_discussions_suivi: [],
});

/**
 * Connecte la personne avec le faux réseau de Factures + les tables des articles. `ancienne` : le crochet des émulateurs qui rejoue l'ancienne façon (un clic de ligne ouvre la fenêtre « Groupe », B8).
 * `pannes` : tables qui répondent une erreur. `route` : l'adresse de départ.
 */
async function demarrer(page, { ancienne = false, route = 'achatsarticles/liste', pannes = [], etats = {}, absentes = [] } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ tables, ancienne: a, pannes: p, absentes: abs }) => {
    if (a) window.__articlesAncienne = true;
    window.__tablesArticles = structuredClone(tables);
    window.__appelsEtats = [];
    window.__appelsArticles = [];
    window.__pannesArticles = new Set(p);
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const PROPRES = new Set(['articles_fournisseur', 'articles_reference', 'rapprochements_articles', 'lignes_facture', 'v_td_prix_lignes', 'v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_td_articles_poids', 'v_hausses_etat', 'v_negociations', 'v_discussions', 'v_discussions_suivi', 'v_hausses_a_verifier', 'v_refus_rapprochements', 'v_reglages_achats']);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const nom = u.pathname.replace('/rest/v1/', '');
      if (!u.pathname.startsWith('/rest/v1/')) return f(url, init);
      if (nom === 'fournisseurs') { // ceux de Factures (la page Examiner) + ceux des articles
        const r = await f(url, init);
        const base = await r.clone().json();
        return liste([...base, ...window.__tablesArticles.fournisseurs]);
      }
      if (['v_hausses_etat', 'v_negociations', 'v_discussions'].includes(nom)) window.__appelsEtats.push(nom);
      for (const x of abs) PROPRES.delete(x); // vue absente : la porte répond 404 (base sans la migration)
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
  }, { tables: { ...TABLES(), ...etats }, ancienne, pannes, absentes });
  await connecter(page, undefined, { route });
}

async function attendreListe(page) { await deplierTout(page); await expect(ligne(page, 'a1')).toBeVisible(); }
async function attendreFiche(page) { await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toBeVisible(); }
/** Ouvre la fiche depuis la liste (clic sur la ligne de l'article a1, groupé). */
async function ouvrirFiche(page) {
  await attendreListe(page);
  await ligne(page, 'a1').locator('td').nth(2).click();
  await attendreFiche(page);
  await expect(page.locator(`${BLOC} tr[data-membre]`)).toHaveCount(3);
}

// ------------------------------------------------------------------ les jeux d'états (vues lues APRÈS le dessin de la fiche)
const hausse = (id, o = {}) => ({ article_fournisseur_id: id, nb_dates: 2, date_premier: jour(120), date_dernier: jour(20), prix_premier: 90, prix_dernier: 100, variation_pct: 11.1, article_reference_id: 'r1', coefficient: 1,
  en_hausse: false, a_traiter: false, decision_id: null, decision: null, prix_decision: null, date_prix_decision: null, reference_decision: null, coefficient_decision: null, decide_par: null, decide_le: null, ...o });
const neg = (id, decision, etat, o = {}) => ({ decision_id: decision, article_fournisseur_id: id, fournisseur_id: 'f1', fournisseur: 'Fournisseur de test', designation: 'Ciment', etat, decide_le: '2026-12-01T09:00:00Z', decision_archivee_le: null, ...o });
const disc = (id, decision, etat, o = {}) => ({ decision_id: decision, article_fournisseur_id: id, etat, decision_archivee_le: null, decide_le: '2026-12-01T09:00:00Z', ...o });
/** Le scénario des dessins : A en hausse sans décision (À décider), B décidé « à négocier », C sans hausse ni décision (aucune pastille). */
const DESSIN = () => ({ v_hausses_etat: [hausse('a1', { en_hausse: true, a_traiter: true }), hausse('a2', { en_hausse: true, a_traiter: false, decision_id: 'd2', decision: 'a_negocier', decide_le: '2026-12-01T09:00:00Z' }), hausse('a3')] });

test('P1 une ligne en hausse sans décision porte « À décider » (neutre), sur une ligne sous le nom', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  const p = pastilleDe(page, 'a1');
  await expect(p).toHaveText('À décider');
  await expect(p).toHaveAttribute('data-etat', 'a_traiter');
  await expect(p).toHaveClass(/ta-etat-neutre/);
  const nom = await rang(page, 'a1').locator('.fa-fournisseur > span').nth(1).boundingBox();
  const pb = await p.boundingBox();
  expect(pb.y).toBeGreaterThanOrEqual(nom.y + nom.height - 1); // le haut de la pastille est sous le bas du nom
  await expect(page.locator(`${BLOC} [data-role="etat-fournisseur"]`)).toHaveCount(2); // A et B seulement
  await capture(page, 'P1-a-traiter');
});

test('P2 une ligne décidée « à négocier » porte « À négocier » ORANGE (plus violet)', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  const p = pastilleDe(page, 'a2');
  await expect(p).toHaveText('À négocier');
  await expect(p).toHaveClass(/ta-hausse-negocier/);
  const attention = await page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--attention)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
  expect(await p.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(attention); // le trait est la couleur « attention » (orange) du thème
  await capture(page, 'P2-a-negocier');
});

test('P3 une ligne sans hausse ni décision n’a AUCUNE pastille ; « Le moins cher » est toujours là', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toBeVisible(); // l'arrivée de l'état est faite
  await etatsLus(page);
  await expect(rang(page, 'a3').locator('[data-role="etat-fournisseur"], [data-role="etat-fournisseur-manquant"]')).toHaveCount(0);
  await expect(rang(page, 'a3').locator('[data-role="moins-cher"]')).toHaveText('Le moins cher');
  await capture(page, 'P3-sans-etat');
});

test('P4 les quatre autres états : En négociation (bleu), Terminé (vert ou orange), Hausse acceptée (neutre)', async ({ page }) => {
  await demarrer(page, { etats: {
    v_hausses_etat: [hausse('a1'), hausse('a2'), hausse('a3')],
    v_negociations: [neg('a1', 'n1', 'a_negocier'), neg('a2', 'n2', 'negociee'), neg('a3', 'n3', 'refusee')],
    v_discussions: [disc('a1', 'n1', 'en_discussion', { contacte_le: '2026-12-05T09:00:00Z' }), disc('a2', 'n2', 'accord', { resultat: 'obtenu', prix_obtenu: 95 }), disc('a3', 'n3', 'refusee', { resultat: 'refuse' })],
  } });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toHaveText('En négociation');
  await expect(pastilleDe(page, 'a1')).toHaveClass(/ct-pastille-discussion/);
  await expect(pastilleDe(page, 'a2')).toHaveText('Terminé');
  await expect(pastilleDe(page, 'a2')).toHaveClass(/ta-hausse-acceptee/);
  await expect(pastilleDe(page, 'a3')).toHaveText('Terminé');
  await expect(pastilleDe(page, 'a3')).toHaveClass(/ta-hausse-acceptee/);
  await capture(page, 'P4-etats-complets');
});

test('P4 (suite) « Hausse acceptée » : une hausse dont le nouveau prix est accepté', async ({ page }) => {
  await demarrer(page, { etats: { v_hausses_etat: [hausse('a1', { en_hausse: true, decision_id: 'd1', decision: 'acceptee' }), hausse('a2'), hausse('a3')] } });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toHaveText('Hausse acceptée');
  await expect(pastilleDe(page, 'a1')).toHaveClass(/ac-mention-etat/); // « Hausse acceptée » : une simple mention (07/12/2026)
  await capture(page, 'P4-prix-accepte');
});

test('P5 un état « +N » avec son ⓘ cliquable : le plus urgent, les autres comptés, la bulle détaille (composant commun, sur la fiche)', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toBeVisible();
  // Le composant reçoit le résultat d'etatLigne d'une ligne de quatre articles : ciment à décider, sable et chaux en négociation, brique sans état (diapo 3).
  await page.evaluate(async () => {
    const { etatLigne } = await import('/js/modules/achatscommun/etat-articles.js');
    const { pastilleEtat } = await import('/js/modules/achatscommun/pastille-etat.js');
    const h = [{ article_fournisseur_id: 'ciment', en_hausse: true, a_traiter: true }, { article_fournisseur_id: 'brique' }];
    const n = [{ article_fournisseur_id: 'sable', decision_id: 's', etat_discussion: 'en_discussion' }, { article_fournisseur_id: 'chaux', decision_id: 'c', etat_discussion: 'en_discussion' }];
    const boite = document.createElement('div');
    boite.dataset.role = 'essai-plus-n';
    boite.className = 'fa-fournisseur';
    boite.style.cssText = 'padding:12px;width:260px;background:var(--panneau)';
    boite.append(pastilleEtat(etatLigne(['ciment', 'sable', 'chaux', 'brique'], h, n)));
    document.querySelector('[data-role="onglet-article"]').prepend(boite);
  });
  const boite = page.locator('[data-role="essai-plus-n"]');
  await expect(boite.locator('[data-role="etat-fournisseur"]')).toHaveText('À décider +2');
  await expect(boite.locator('[data-role="etat-fournisseur"]')).toHaveAttribute('data-plus', '2');
  await boite.locator('button.bouton-info').hover();
  await expect(boite.locator('.bulle-info')).toHaveText('1 à décider · 2 en négociation');
  await expect(boite.locator('.bulle-info')).toBeVisible();
  await boite.screenshot({ path: `${DOSSIER}P5-plus-n.png`, animations: 'disabled' });
});

test('P7 lecture de l’état des hausses en panne, sans négociation : « – ⓘ » avec sa raison, la ligne reste', async ({ page }) => {
  await demarrer(page, { etats: { v_negociations: [], v_discussions: [] }, pannes: ['v_hausses_etat'] });
  await ouvrirFiche(page);
  const manque = rang(page, 'a1').locator('[data-role="etat-fournisseur-manquant"]');
  await expect(manque).toBeVisible();
  await expect(manque).toContainText('–');
  await manque.locator('button.bouton-info').hover();
  await expect(manque.locator('.bulle-info')).toHaveText('L’état de cet article n’a pas pu être lu pour l’instant. Recharge la fiche.');
  await expect(page.locator(`${BLOC} tr[data-membre]`)).toHaveCount(3); // aucune ligne ne disparaît
  await expect(page.locator(`${BLOC} [data-role="etat-fournisseur"]`)).toHaveCount(0);
  await capture(page, 'P7-etat-illisible');
});

test('P7 (suite) hausses en panne mais une négociation lisible : la pastille de la négociation, pas de « – »', async ({ page }) => {
  await demarrer(page, { etats: { v_negociations: [neg('a2', 'n2', 'a_negocier')], v_discussions: [disc('a2', 'n2', 'en_discussion')] }, pannes: ['v_hausses_etat'] });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a2')).toHaveText('En négociation');
  await expect(rang(page, 'a2').locator('[data-role="etat-fournisseur-manquant"]')).toHaveCount(0);
});

test('P7b négociations illisibles, hausses lues : la pastille se déduit des hausses ; la bulle du bloc dit que les négociations n’ont pas pu être lues', async ({ page }) => {
  await demarrer(page, { etats: DESSIN(), pannes: ['v_negociations'] });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toHaveText('À décider');
  await expect(pastilleDe(page, 'a2')).toHaveText('À négocier');
  await page.locator(`${BLOC} button.bouton-info`).first().hover();
  const bulle = page.locator(`${BLOC} [data-role="info-comparaison"]`);
  await expect(bulle).toContainText('Les négociations n’ont pas pu être lues');
  await expect(bulle).toContainText('Sous chaque fournisseur, l’état de la hausse');
  await capture(page, 'P7b-negociations-illisibles');
});

test('P7c vues absentes (base sans les migrations) : aucune pastille, aucun « – »', async ({ page }) => {
  await demarrer(page, { absentes: ['v_hausses_etat', 'v_negociations', 'v_discussions'] });
  await ouvrirFiche(page);
  await expect.poll(() => page.evaluate(() => window.__appelsEtats.length)).toBeGreaterThanOrEqual(2);
  await etatsLus(page); // sans cette attente le contrôle négatif passerait avant l'arrivée des états
  await expect(page.locator(`${BLOC} [data-role="etat-fournisseur"], ${BLOC} [data-role="etat-fournisseur-manquant"]`)).toHaveCount(0);
  await expect(page.locator(`${BLOC} tr[data-membre]`)).toHaveCount(3);
});

test('P11 la fenêtre « Groupe » n’a PAS de pastille d’état et son info n’a pas la phrase des états', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  await page.locator(`${FICHE_AR} [data-action="gerer-groupe"]`).click(); // C3-2a : « Gérer les articles du groupe » remplace « Modifier »
  const fenetre = page.locator('dialog:has(tr.dg-ligne), [role="dialog"]:has(tr.dg-ligne)').first();
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('tr.dg-ligne').first()).toBeVisible(); // la fenêtre est remplie avant les contrôles négatifs
  await expect(fenetre.locator('[data-role="etat-fournisseur"], [data-role="etat-fournisseur-manquant"]')).toHaveCount(0);
  expect(await fenetre.evaluate((f) => f.textContent.includes('Sous chaque fournisseur, l’état de la hausse'))).toBe(false);
});

test('P13 un clic sur une ligne ouvre toujours l’article lu ; un clic sur le ⓘ ne l’ouvre pas', async ({ page }) => {
  await demarrer(page, { etats: { v_hausses_etat: [hausse('a1', { en_hausse: true, a_traiter: true }), hausse('a2'), hausse('a3')], v_negociations: [], v_discussions: [] } });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toBeVisible();
  // le ⓘ du bloc (en-tête) ne change rien ; le clic sur la pastille elle-même ouvre la ligne (comme le reste de la ligne)
  await pastilleDe(page, 'a1').click();
  await expect(page.locator(LU_AR)).toBeVisible();
});

test('P13 (suite) le ⓘ d’un « +N » est un bouton : un clic dessus n’ouvre pas la ligne (la ligne ignore les boutons)', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toBeVisible();
  await page.evaluate(async () => {
    const { etatLigne } = await import('/js/modules/achatscommun/etat-articles.js');
    const { pastilleEtat } = await import('/js/modules/achatscommun/pastille-etat.js');
    const e = etatLigne(['x', 'y'], [{ article_fournisseur_id: 'x', en_hausse: true, a_traiter: true }], [{ article_fournisseur_id: 'y', decision_id: 'y', etat_discussion: 'en_discussion' }]);
    document.querySelector('tr[data-membre="a1"] .fa-fournisseur').append(pastilleEtat(e, { role: 'etat-plus' }));
  });
  await page.locator('tr[data-membre="a1"] [data-role="etat-plus-groupe"] button.bouton-info').click();
  await expect(page.locator(LU_AR)).toHaveCount(0);
  await expect(page.locator(`${FICHE_AR} [data-role="tableau-comparaison"]`)).toBeVisible();
});

test('P12 la fiche d’un article sans achats, introuvable ou sans accès reste comme avant (aucune lecture d’état)', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/article/zzz-inconnu', etats: DESSIN() });
  await expect(page.locator('[data-role="article-introuvable"]')).toBeVisible();
  expect(await page.evaluate(() => window.__appelsEtats.filter((n) => n === 'v_hausses_etat').length)).toBe(0); // le chiffre « Négociations » du menu lit v_negociations et v_discussions (07/12/2026) // pas de tableau, pas de lecture d'état
});

test('P10 six pastilles lisibles en clair ET en sombre : le mot est écrit, le fond et le texte contrastent', async ({ page }) => {
  await demarrer(page, { etats: {
    v_hausses_etat: [hausse('a1', { en_hausse: true, a_traiter: true }), hausse('a2', { en_hausse: true, decision_id: 'd2', decision: 'acceptee' }), hausse('a3')],
    v_negociations: [], v_discussions: [],
  } });
  await ouvrirFiche(page);
  await expect(pastilleDe(page, 'a1')).toBeVisible();
  // Les six états posés à la main sur la même rangée (le composant commun) pour les regarder ensemble.
  await page.evaluate(async () => {
    const { pastilleEtat } = await import('/js/modules/achatscommun/pastille-etat.js');
    const { ORDRE_ETATS, MOTS_ETATS, CLASSES_ETATS } = await import('/js/modules/achatscommun/etat-articles.js');
    const boite = document.createElement('div');
    boite.dataset.role = 'essai-six';
    boite.className = 'fa-fournisseur';
    boite.style.cssText = 'padding:12px;gap:8px;width:640px;background:var(--panneau)';
    for (const cle of ORDRE_ETATS) boite.append(pastilleEtat({ cle, libelle: MOTS_ETATS[cle], classe: CLASSES_ETATS[cle], plus: 0, bulle: '' }, { role: 'etat-essai' }));
    document.querySelector('[data-role="onglet-article"]').prepend(boite);
  });
  const six = page.locator('[data-role="essai-six"]');
  await expect(six.locator('[data-role="etat-essai"]')).toHaveText(['À décider', 'À négocier', 'En négociation', 'Terminé', 'Terminé', 'Hausse acceptée']);
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const contrastes = await six.locator('[data-role="etat-essai"]:not(.ac-mention-etat)').evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return { texte: c.color, fond: c.backgroundColor, trait: c.borderTopColor }; }));
    for (const c of contrastes) { expect(c.texte).not.toBe(c.fond); expect(c.fond).not.toBe('rgba(0, 0, 0, 0)'); } // un fond propre à la pastille : jamais un texte sur le fond de la page
    await six.screenshot({ path: `${DOSSIER}P10-${theme}.png`, animations: 'disabled' });
  }
});

// ------------------------------------------------------------------ Prix et hausses inchangée
test('P8 Prix et hausses garde sa colonne « État » (mots, classes, title, data-role) et ses cartes ; les couleurs existent sur une PAGE NEUVE, en clair et en sombre', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Le jeu de la page à vues, avec le rond du Négoce décidé « à négocier » : le groupe « Rond à béton » a un article à décider et un à négocier : « À décider +1 ».
  const m = modesDeLaPageAVues();
  m.hausses = m.hausses.map((x) => (x.article_fournisseur_id === 'art-rond-negoce' ? { ...x, a_traiter: false, decision_id: 'dec-rn', decision: 'a_negocier', decide_le: '2026-12-02T09:00:00Z' } : x));
  await poserBase(page, m);
  await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page, undefined, { route: 'tableauachats/tableau/hausses' });
  const prix = page.locator('.ta-grille[data-onglet="prix"]');
  await expect(prix).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await prix.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByRole('menuitem', { name: /^Tous les prix/ }).click();
  const pastilles = prix.locator('td[data-role="etat"] [data-role="etat-pastille"]');
  await expect(pastilles.first()).toBeVisible();
  const lues = await pastilles.evaluateAll((els) => els.map((e) => ({ mot: e.textContent.trim(), cle: e.dataset.etat, classe: e.className, plus: e.dataset.plus, title: e.getAttribute('title'), info: e.querySelectorAll('button').length, ligne: e.closest('tr').dataset.groupe })));
  for (const l of lues) { expect(l.classe).toMatch(/^ta-hausse-pastille (ta-etat-neutre|ta-hausse-negocier|ct-pastille-discussion|ta-hausse-acceptee)$/); expect(l.info).toBe(0); } // aucun ⓘ ajouté
  expect(lues.map((l) => l.mot)).toEqual(expect.arrayContaining(['À négocier', 'En discussion'])); // « Prix et hausses » garde ses mots
  const groupe = lues.find((l) => l.plus === '1');
  expect(groupe).toBeTruthy();
  expect([groupe.mot, groupe.cle, groupe.title]).toEqual(['À décider +1', 'a_traiter', '1 à décider · 1 à négocier']); // la bulle (title) détaille, comme avant
  for (const l of lues.filter((x) => x.plus === '0')) expect(l.title).toBeNull(); // sans « +N » : pas de bulle
  // Une CARTE (zone de décision du treillis, « À négocier » décidé) : sa pastille a ses couleurs aussi (ligne ouverte par un clic).
  await prix.locator('tr[data-groupe="art:art-treillis"]').click();
  const carte = prix.locator('[data-role="hausse-pastille"]').first();
  await expect(carte).toBeVisible();
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Page neuve : la feuille commune n'était chargée par aucun autre composant ; la pastille l'appelle elle-même (sans elle : fond transparent, sans trait).
    await expect.poll(() => pastilles.first().evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('1px');
    const couleurs = await pastilles.evaluateAll((els) => els.map((e) => ({ cle: e.dataset.etat, fond: getComputedStyle(e).backgroundColor })));
    for (const c of couleurs) expect(c.fond).not.toBe('rgba(0, 0, 0, 0)');
    expect(await carte.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('1px');
    expect(await carte.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    await prix.screenshot({ path: `${DOSSIER}P8-prix-hausses-etat-inchange-${theme}.png`, animations: 'disabled' });
  }
});

// PR « pastilles sans Prix et hausses » (06/12/2026) : sans ce module dans le menu de l'espace, la fiche garde son tableau (prix, écarts, surcoût) mais n'a ni pastille ni lecture de hausses.
test('S1 module Prix et hausses absent : aucune pastille, aucune « – ⓘ » d’état, aucune lecture de hausses, le reste du tableau est là', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await attendreListe(page);
  await page.evaluate(() => document.querySelectorAll('.menu a.menu-entree[data-chemin^="tableauachats/"]').forEach((a) => a.remove()));
  await ouvrirFiche(page);
  await expect(page.locator(BLOC)).toHaveAttribute('data-etats', 'absent');
  await expect(page.locator(`${BLOC} [data-role="etat-fournisseur"]`)).toHaveCount(0);
  await expect(page.locator(`${BLOC} [data-role="etat-fournisseur-manquant"]`)).toHaveCount(0);
  expect(await page.evaluate(() => window.__appelsEtats.filter((n) => n === 'v_hausses_etat').length)).toBe(0); // le chiffre « Négociations » du menu lit v_negociations et v_discussions (07/12/2026)
  await expect(page.locator(`${BLOC} tr[data-membre]`)).toHaveCount(3);
  await expect(page.locator(`${BLOC} [data-role="info-comparaison"]`)).toHaveCount(0); // la phrase sur les pastilles n'est plus offerte
  await capture(page, 'S1-module-absent');
});

test('S2 module Prix et hausses présent : les pastilles sont inchangées', async ({ page }) => {
  await demarrer(page, { etats: DESSIN() });
  await ouvrirFiche(page);
  await etatsLus(page);
  await expect(pastilleDe(page, 'a1')).toHaveText('À décider');
  expect(await page.evaluate(() => window.__appelsEtats.length)).toBeGreaterThan(0);
});
