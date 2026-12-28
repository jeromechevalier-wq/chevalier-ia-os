// C5-1 (16/12/2026) : trois LECTURES des articles des Achats par l'assistant (lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat).
// Lecture seule ; l'état, le dernier prix, le prix ramené et la comparaison sont ceux de l'écran (js/modules/achatsarticles/logique.js, comparé ici sur le même jeu) ;
// jamais le mot « coefficient » dans une réponse. Faux `pg` en mémoire (tests/_achats-essai.js) ; jeu inventé, adresses en exemple.test, aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, MESSAGE_ACHATS_PAS_BRANCHES, lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat,
  lancer_suggestions_articles_achat, lire_reglages_ia, lister_hausses_achat,
} from '../functions/src/mcp/outils/achats.js';
import { annotationsDe, outilsAutorises, OUTILS } from '../functions/src/mcp/outils/index.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { LECTURES_ASSISTANT, LECTURES_NAVIGATEUR, RPC_ASSISTANT } from '../functions/src/base/porte-base.js';
import { AVERTISSEMENT, MESSAGE_ACCES_REFUSE, COLONNES_HAUSSES, COLONNES_HAUSSES_CARTES, lecteurAssistant } from '../functions/src/base/assistant-achats.js';
import { RAISONS_ARTICLES, PAGES_MAX_TABLE, PAGES_MAX_LIGNES, TAILLE_PAGE_LECTURE } from '../functions/src/base/assistant-articles.js';
import { COLONNES_CALCUL_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { coefficientDepuisContenu } from '../functions/src/base/suggestions-articles-consigne.js';
import { construireListe, statistiquesLignes, comparerPrix, prixRamene } from '../js/modules/achatsarticles/logique.js';
import { service, fausseBase, donneesDeBase, EMAIL, INTRUS, FONCTIONS, COLONNES_VUE_TEST, id } from './_achats-essai.js';

// ————— le jeu —————
const FA = id(3001), FB = id(3002);                 // fournisseurs « Négoce A », « Négoce B »
const R1 = id(3101), R2 = id(3102), R3 = id(3103);   // articles internes
const A1 = id(3201), A2 = id(3202), A3 = id(3203), A4 = id(3204), A5 = id(3205), A6 = id(3206);
const AG = id(3301);
const AUTRE = id(3999);
const fac = (n, x = {}) => ({ id: id(3400 + n), fournisseur: 'Négoce A', numero: `FA-${n}`, date_facture: '2026-11-01', montant_ht: 100, montant_ttc: 120, statut: 'acceptee', archivee_le: null,
  type_document: 'facture', chantier_id: null, created_at: '2026-11-01T10:00:00Z', etablissement_id: AG, ...x });
const ligne = (n, article, facture, x = {}) => ({ id: id(3500 + n), facture_id: facture, article_fournisseur_id: article, position: 1, designation: 'Ligne essai', reference_fournisseur: 'REF',
  quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: null, montant_ht: 100, taux_tva: 20, created_at: '2026-11-01T10:00:00Z', ...x });

const COLONNES = {
  articles_fournisseur: ['id', 'fournisseur_id', 'reference', 'designation', 'unite', 'nom_court'],
  fournisseurs: ['nom_court'],
  articles_reference: ['id', 'nom', 'unite_reference', 'actif'],
  rapprochements_articles: ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'],
  lignes_facture: ['article_fournisseur_id', 'created_at'],
  v_refus_rapprochements: ['article_fournisseur_id', 'article_reference_id', 'refuse_par', 'refuse_le', 'par_ou'],
  v_articles_nature: ['article_fournisseur_id', 'nature', 'raison'],
  v_suggestions_ia_raisons: ['article_fournisseur_id', 'article_reference_id', 'raison_ia', 'confiance_ia'],
  v_reglages_achats: ['periode_mois'],
  v_td_articles_poids: ['article_fournisseur_id', 'achete_ht_12_mois', 'nb_factures_12_mois', 'poids'],
  ...COLONNES_VUE_TEST,
};
const LISTE_UNITES = { nom: 'liste_unites', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] };
const UNITES = ['u', 'kg', 'm2', 'planche'];

function jeu() {
  const d = donneesDeBase();
  d.fournisseurs = [{ id: FA, siren: '111111111', nom: 'Négoce A', nom_court: 'NA', statut: 'actif' }, { id: FB, siren: '222222222', nom: 'Négoce B', nom_court: null, statut: 'actif' }];
  d.etablissements_fournisseur = [{ id: AG, fournisseur_id: FA, siret: '11111111100011', nom_agence: 'Agence Centre', ville: 'Ville Essai', actif: true, fusionne_dans: null }];
  d.articles_fournisseur = [
    { id: A1, fournisseur_id: FA, reference: 'S04-25', designation: 'Sable 0/4 en sac 25 kg', unite: 'sac', nom_court: 'Sable sac' },
    { id: A2, fournisseur_id: FB, reference: 'S04-V', designation: 'Sable 0/4 vrac', unite: 'kg', nom_court: null },
    { id: A3, fournisseur_id: FA, reference: 'TP165', designation: 'Tuile plate 165', unite: 'u', nom_court: null },
    { id: A4, fournisseur_id: FB, reference: null, designation: 'Éco-contribution', unite: 'u', nom_court: null },
    { id: A5, fournisseur_id: FA, reference: 'CG35', designation: 'Ciment gris 35 kg', unite: 'sac', nom_court: null },
  ];
  d.articles_reference = [
    { id: R1, nom: 'Sable 0/4', unite_reference: 'kg', actif: true },
    { id: R2, nom: 'Tuile plate', unite_reference: 'u', actif: true },
  ];
  d.rapprochements_articles = [
    { article_fournisseur_id: A1, article_reference_id: R1, coefficient: 0.04, valide_le: '2026-11-02T10:00:00Z', valide_par: 'achats@exemple.test', suggere_par_ia: false },
    { article_fournisseur_id: A2, article_reference_id: R1, coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
    { article_fournisseur_id: A3, article_reference_id: R2, coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true }, // suggestion SEULE : à rapprocher
  ];
  d.v_refus_rapprochements = [{ article_fournisseur_id: A5, article_reference_id: R1, refuse_par: 'achats@exemple.test', refuse_le: '2026-11-20T09:00:00Z', par_ou: 'ecran' }];
  d.v_articles_nature = [{ article_fournisseur_id: A4, nature: 'frais', raison: 'Taxe sur la facture' }];
  d.v_suggestions_ia_raisons = [
    { article_fournisseur_id: A2, article_reference_id: R1, raison_ia: 'Même sable 0/4, vendu au kg', confiance_ia: 0.9 },
    { article_fournisseur_id: A3, article_reference_id: R2, raison_ia: 'À confirmer : format inconnu', confiance_ia: 0.4 },
  ];
  d.v_reglages_achats = [{ periode_mois: 12 }];
  d.v_td_articles_poids = [
    { article_fournisseur_id: A2, achete_ht_12_mois: 4400, nb_factures_12_mois: 1, poids: 'A' },
    { article_fournisseur_id: A1, achete_ht_12_mois: 310, nb_factures_12_mois: 2, poids: 'B' },
  ];
  d.factures = [
    fac(1, { date_facture: '2026-11-01' }), fac(2, { date_facture: '2026-10-01' }), fac(3, { date_facture: '2026-11-15', fournisseur: 'Négoce B', etablissement_id: null }),
    fac(4, { date_facture: '2026-12-01' }),                                 // facture de TEST (plus récente)
    fac(5, { date_facture: '2026-12-02', type_document: 'avoir' }),         // avoir
    fac(6, { date_facture: '2026-12-03', statut: 'refusee' }),              // refusée
  ];
  d.lignes_facture = [
    ligne(1, A1, id(3401), { quantite: 1, montant_ht: 100 }),
    ligne(2, A1, id(3402), { quantite: 2, montant_ht: 210 }),
    ligne(3, A2, id(3403), { quantite: 1000, montant_ht: 4400, unite: 'kg' }),
    ligne(4, A1, id(3404), { quantite: 1, montant_ht: 500 }),
    ligne(5, A1, id(3405), { quantite: 1, montant_ht: 1 }),
    ligne(6, A1, id(3406), { quantite: 1, montant_ht: 2 }),
  ];
  d.v_factures_test = [{ facture_id: id(3404), marquee: true, par_fournisseur: false }];
  return d;
}

/** Une base « à jour » ; `sans` : colonnes retirées du catalogue (base ancienne) ; `panne(sql)` ; `sansUnites` : la fonction liste_unites absente. */
function base({ donnees = jeu(), sans = [], panne = null, sansUnites = false, enPlus = {} } = {}) {
  const colonnesEnPlus = Object.fromEntries(Object.entries({ ...COLONNES, ...enPlus }).filter(([t]) => !sans.includes(t))
    .map(([t, cols]) => [t, cols.filter((c) => !sans.includes(`${t}.${c}`))]));
  return fausseBase({
    donnees, colonnesEnPlus, fonctions: sansUnites ? FONCTIONS : [...FONCTIONS, LISTE_UNITES],
    panne: (sql, valeurs) => {
      if (panne) { const r = panne(sql, valeurs); if (r) return r; }
      if (sql.includes('"liste_unites"')) return { rows: [{ valeur: UNITES }] };
      return null;
    },
  });
}
const ctx = (s, args = {}) => ({ email: EMAIL, args, achats: () => s });
const parId = (r) => new Map(r.articles.map((a) => [a.articleFournisseurId, a]));
/** Toutes les clés d'un JSON (récursif). */
const cles = (v, acc = new Set()) => { if (Array.isArray(v)) v.forEach((x) => cles(x, acc)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); cles(x, acc); } return acc; };

/** Les mêmes données passées aux fonctions de l'écran (sans les factures de test, comme le serveur). */
function vueEcran(d) {
  const tests = new Set((d.v_factures_test ?? []).map((t) => t.facture_id));
  const factures = new Map(d.factures.filter((f) => f.statut === 'acceptee' && f.type_document === 'facture' && !tests.has(f.id)).map((f) => [f.id, f]));
  const lignes = d.lignes_facture.filter((l) => factures.has(l.facture_id) && l.quantite > 0)
    .map((l) => ({ id: l.id, article_fournisseur_id: l.article_fournisseur_id, quantite: l.quantite, montant_ht: l.montant_ht, factures: factures.get(l.facture_id) }));
  const stats = statistiquesLignes(lignes);
  const articles = d.articles_fournisseur.map((a) => ({ ...a, fournisseurs: { nom: d.fournisseurs.find((f) => f.id === a.fournisseur_id)?.nom } }));
  return { stats, liste: construireListe(articles, d.rapprochements_articles, d.articles_reference, stats) };
}

describe('C5-1 : les articles des Achats lus par l’assistant', () => {
  test('C1 trois outils après lancer_suggestions_articles_achat, puis les neuf écritures de C5-2 et les deux de C5-3, puis lire_reglages_ia ; stricts ; profils de lecture ; arguments inconnus refusés', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(lancer_suggestions_articles_achat);
    assert.deepEqual(OUTILS_ACHATS.slice(i + 1, i + 4), [lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat]);
    assert.equal(OUTILS_ACHATS[i + 4].nom, 'rapprocher_articles_achat'); // C5-2 : les neuf écritures suivent les trois lectures
    assert.equal(OUTILS_ACHATS[i + 15], lire_reglages_ia);
    for (const o of [lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat]) {
      assert.equal(o.stricte, true, o.nom);
      assert.deepEqual([...o.profils], [...PROFILS_LECTURE_ACHATS], o.nom);
      for (const intrus of ['email', 'espace', 'role', 'fonction']) {
        assert.equal(z.strictObject(o.schema).safeParse({ ...(o === lister_articles_achat ? {} : o === lire_lignes_article_achat ? { articleFournisseurId: A1 } : { articleInterneId: R1 }), [intrus]: 'x' }).success, false, `${o.nom} ${intrus}`);
      }
    }
    assert.equal(z.strictObject(lister_articles_achat.schema).safeParse({ limite: 101 }).success, false);
    assert.equal(z.strictObject(lister_articles_achat.schema).safeParse({ etat: 'refuse' }).success, false);
    assert.equal(z.strictObject(lire_lignes_article_achat.schema).safeParse({ articleFournisseurId: A1, limite: 51 }).success, false);
  });

  test('C2 compte non autorisé, e-mail vide ou absent : refus avant la base (zéro requête) ; service absent : « pas branchés »', async () => {
    const appels = [['listerArticlesAchat', {}], ['lireLignesArticleAchat', { articleFournisseurId: A1 }], ['lireArticleInterneAchat', { articleInterneId: R1 }]];
    for (const [m, args] of appels) {
      for (const email of [INTRUS, '', undefined, '   ']) {
        const ouvertures = { n: 0 };
        const e = service({ base: base(), ouvertures });
        await assert.rejects(e.s[m]({ email, ...args }), (x) => x.message === MESSAGE_ACCES_REFUSE && x.code === 'acces_refuse', `${m} ${email}`);
        assert.equal(ouvertures.n, 0);
        assert.equal(e.base.journal.length, 0);
      }
    }
    for (const o of [lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat]) {
      await assert.rejects(async () => o.executer({ email: EMAIL, args: { articleFournisseurId: A1, articleInterneId: R1 }, achats: () => null }), { message: MESSAGE_ACHATS_PAS_BRANCHES }, o.nom);
    }
  });

  test('C-7 lire_lignes_article_achat dit « les factures qui comptent »', () => {
    assert.match(lire_lignes_article_achat.description, /seulement les factures qui comptent, sans les avoirs/);
    assert.doesNotMatch(lire_lignes_article_achat.description, /factures acceptées/);
  });

  test('C3 seulement des relations de LECTURES_ASSISTANT, en lecture seule, rôle porte, espace du secret ; le lecteur refuse les tables fermées', async () => {
    const e = service({ base: base() });
    await e.s.listerArticlesAchat({ email: EMAIL, nature: 'toutes' });
    await e.s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A1 });
    await e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    for (const t of e.base.tablesLues()) assert.ok(LECTURES_ASSISTANT.includes(t), t);
    assert.equal(e.base.transactions.length, 3);
    assert.ok(e.base.transactions.every((t) => t.lectureSeule));
    assert.ok(e.base.sqls().some((s) => /^set local role "?porte"?/.test(s)));
    assert.ok(e.base.journal.some((j) => j.sql.startsWith("select set_config('app.espace_id'") && j.valeurs.includes('espace-essai')));
    assert.ok(!e.base.sqls().some((s) => /^(insert|update|delete)/i.test(s)));
    const cx = await fausseBase().ouvrir();
    const lire = lecteurAssistant(cx, { relations: new Map(), fonctions: new Map() });
    for (const t of ['favoris_os', 'suggestions_refusees', 'articles_vente_references', 'v_td_prix_lignes', 'v_hausses_surcout_lignes', 'v_prix_articles']) {
      await assert.rejects(lire(t, { colonnes: ['id'], tri: ['id'] }), { code: 'lecture_refusee' }, t);
    }
  });

  test('C4 cinq relations ouvertes à l’assistant, toujours un sous-ensemble de l’écran ; RPC_ASSISTANT = liste_unites (plus de ticket) ; aucun outil ne prend un nom de fonction', () => {
    for (const t of ['articles_reference', 'rapprochements_articles', 'v_td_articles_poids', 'v_refus_rapprochements', 'v_suggestions_ia_raisons', 'notes_articles_reference']) assert.ok(LECTURES_ASSISTANT.includes(t), t); // C5-3 : + les notes
    for (const t of LECTURES_ASSISTANT) assert.ok(LECTURES_NAVIGATEUR.includes(t), t);
    assert.deepEqual([...RPC_ASSISTANT], ['liste_unites', 'rapport_categories_achat']); // 195 : + le rapport par catégorie (lecture seule) ; 26/12/2026 : plus de ticket n8n
    for (const o of OUTILS_ACHATS) for (const k of Object.keys(o.schema ?? {})) assert.doesNotMatch(k, /^(fonction|rpc|table|sql)/i, `${o.nom}.${k}`);
  });

  test('C5 L1 : articles rapprochés et articles seuls ; l’état est celui de l’écran (suggestion seule = à rapprocher ; refus = à rapprocher + champ refus)', async () => {
    const d = jeu();
    const e = service({ base: base({ donnees: d }) });
    const r = await e.s.listerArticlesAchat({ email: EMAIL, nature: 'toutes' });
    const m = parId(r);
    const ecran = vueEcran(d).liste;
    assert.equal(r.articles.length, ecran.length);
    for (const x of ecran) assert.equal(m.get(x.article.id).etat, x.etat, x.article.designation);
    assert.deepEqual([A1, A2, A3, A4, A5].map((k) => m.get(k).etat), ['valide', 'suggere', 'a_rapprocher', 'a_rapprocher', 'a_rapprocher']);
    assert.equal(m.get(A3).articleInterne, null, 'une suggestion seule n’a pas d’article interne');
    assert.equal(m.get(A3).suggestion, null);
    assert.deepEqual(m.get(A1).articleInterne, { id: R1, nom: 'Sable 0/4', unite: 'kg', nbArticles: 2 });
    assert.deepEqual(m.get(A2).suggestion, { raison: 'Même sable 0/4, vendu au kg', confiance: 0.9, aConfirmer: false });
    assert.equal(m.get(A5).etat, 'a_rapprocher');
    assert.deepEqual(m.get(A5).refus, [{ articleInterneId: R1, articleInterneNom: 'Sable 0/4', refusePar: 'achats@exemple.test', refuseLe: '2026-11-20T09:00:00Z', parOu: 'ecran' }]);
    assert.deepEqual(m.get(A1).refus, []);
    assert.equal(r.avertissement, AVERTISSEMENT);
    assert.equal(m.get(A1).nomCourt, 'Sable sac');
    assert.equal(m.get(A1).fournisseurNomCourt, 'NA');
  });

  test('C6 L1 : contenu 25 pour 0,04 ; prix ramené 4 € pour 100 € ; jamais « coefficient » dans les trois réponses', async () => {
    const e = service({ base: base() });
    const r = await e.s.listerArticlesAchat({ email: EMAIL, nature: 'toutes' });
    const a1 = parId(r).get(A1);
    assert.equal(a1.contenu, 25);
    assert.equal(coefficientDepuisContenu(a1.contenu), 0.04, 'l’inverse exact de coefficientDepuisContenu');
    assert.equal(a1.dernierPrix, 100);
    assert.equal(a1.prixRamene, 4);
    assert.equal(parId(r).get(A5).contenu, null);
    assert.equal(parId(r).get(A5).raisonContenu, RAISONS_ARTICLES.pas_rapproche);
    const l2 = await e.s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A1 });
    const l3 = await e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    for (const rep of [r, l2, l3]) {
      assert.ok(![...cles(rep)].some((k) => /coefficient/i.test(k)));
      assert.doesNotMatch(JSON.stringify(rep), /coefficient/i);
    }
  });

  test('C7 L1 : chaque filtre rend exactement les articles attendus ; un frais non traité est masqué par défaut', async () => {
    const e = service({ base: base() });
    const ids = async (args) => (await e.s.listerArticlesAchat({ email: EMAIL, ...args })).articles.map((a) => a.articleFournisseurId).sort();
    assert.deepEqual(await ids({}), [A1, A2, A3, A5].sort(), 'le frais A4 est masqué par défaut');
    assert.deepEqual(await ids({ nature: 'frais' }), [A4]);
    assert.deepEqual(await ids({ nature: 'charge' }), []);
    assert.deepEqual(await ids({ nature: 'toutes' }), [A1, A2, A3, A4, A5].sort());
    const frais = (await e.s.listerArticlesAchat({ email: EMAIL, nature: 'frais' })).articles[0];
    assert.deepEqual([frais.nature, frais.natureRaison], ['frais', 'Taxe sur la facture']);
    assert.deepEqual(await ids({ etat: 'valide' }), [A1]);
    assert.deepEqual(await ids({ etat: 'suggere' }), [A2]);
    assert.deepEqual(await ids({ etat: 'a_rapprocher' }), [A3, A5].sort());
    assert.deepEqual(await ids({ poids: 'A' }), [A2]);
    assert.deepEqual(await ids({ poids: 'B' }), [A1]);
    assert.deepEqual(await ids({ poids: 'C' }), [A3, A5].sort());
    assert.deepEqual(await ids({ texte: 'ECO CONTRIBUTION'.replace(' ', '-'), nature: 'toutes' }), [A4], 'sans accents ni casse');
    assert.deepEqual(await ids({ texte: 'sable 0/4' }), [A1, A2].sort());
    assert.deepEqual(await ids({ texte: 'tp165' }), [A3], 'la référence');
    assert.deepEqual(await ids({ texte: 'sable sac' }), [A1], 'le nom court de l’article');
    assert.deepEqual(await ids({ fournisseur: 'négoce b', nature: 'toutes' }), [A2, A4].sort());
    assert.deepEqual(await ids({ fournisseur: 'NA' }), [A1, A3, A5].sort(), 'le nom court du fournisseur');
    assert.deepEqual(await ids({ articleInterneId: R1 }), [A1, A2].sort());
    assert.deepEqual(await ids({ articleInterneId: R2 }), [], 'une suggestion seule n’est pas dans son article interne');
    assert.deepEqual(await ids({ avecRefus: true }), [A5]);
    // nom de l'article interne
    const d = jeu();
    d.articles_reference[0].nom = 'Granulat fin';
    const e2 = service({ base: base({ donnees: d }) });
    assert.deepEqual((await e2.s.listerArticlesAchat({ email: EMAIL, texte: 'granulat' })).articles.map((a) => a.articleFournisseurId).sort(), [A1, A2].sort());
  });

  test('C8 L1 : 50 par défaut, 100 au plus, page 2, total exact, incomplet tant qu’il reste des pages ; au-delà de la borne de lecture : incomplet et sa raison', async () => {
    const d = jeu();
    d.articles_fournisseur = Array.from({ length: 120 }, (_, i) => ({ id: id(10000 + i), fournisseur_id: FA, reference: `R${i}`, designation: `Article ${String(i).padStart(3, '0')}`, unite: 'u', nom_court: null }));
    d.v_td_articles_poids = [];
    const e = service({ base: base({ donnees: d }) });
    const p1 = await e.s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual([p1.articles.length, p1.total, p1.page, p1.limite, p1.incomplet, p1.raisonIncomplet], [50, 120, 1, 50, true, RAISONS_ARTICLES.pages]);
    const p2 = await e.s.listerArticlesAchat({ email: EMAIL, page: 2 });
    assert.equal(p2.articles[0].designation, 'Article 050', 'la suite, triée par désignation');
    const p3 = await e.s.listerArticlesAchat({ email: EMAIL, page: 3 });
    assert.deepEqual([p3.articles.length, p3.incomplet], [20, false]);
    assert.equal(Object.hasOwn(p3, 'raisonIncomplet'), false);
    assert.equal((await e.s.listerArticlesAchat({ email: EMAIL, limite: 500 })).articles.length, 100, '100 au plus');
    // au-delà de 10 pages de 1 000 : incomplet, jamais coupé en silence
    const g = jeu();
    g.articles_fournisseur = Array.from({ length: PAGES_MAX_TABLE * TAILLE_PAGE_LECTURE + 1 }, (_, i) => ({ id: id(100000 + i), fournisseur_id: FA, reference: null, designation: `Article ${i}`, unite: 'u', nom_court: null }));
    const eg = service({ base: base({ donnees: g }) });
    const rg = await eg.s.listerArticlesAchat({ email: EMAIL, limite: 1 });
    assert.deepEqual([rg.incomplet, rg.raisonIncomplet], [true, RAISONS_ARTICLES.trop_long]);
    // la lecture de la liste ignore les filtres : la raison ne conseille pas d'en préciser un (il redonnerait la même liste coupée)
    const rf = await eg.s.listerArticlesAchat({ email: EMAIL, limite: 1, texte: 'Article 10000' });
    assert.deepEqual([rf.incomplet, rf.total, rf.raisonIncomplet], [true, 0, rg.raisonIncomplet], 'l’article existe, au-delà de la borne : le filtre ne le retrouve pas');
    assert.doesNotMatch(rf.raisonIncomplet, /précise un filtre/i);
    assert.match(rf.raisonIncomplet, /des articles peuvent manquer/);
  });

  test('C9b L1 : un morceau d’articles dont les lignes dépassent la borne : null et raison pour SES articles seulement ; les autres gardent leur prix', async () => {
    const d = jeu();
    d.articles_fournisseur = Array.from({ length: 11 }, (_, i) => ({ id: id(20000 + i), fournisseur_id: FA, reference: null, designation: `Article ${String(i).padStart(2, '0')}`, unite: 'u', nom_court: null }));
    d.rapprochements_articles = [];
    d.v_td_articles_poids = [];
    d.lignes_facture = [
      ...Array.from({ length: PAGES_MAX_LIGNES * TAILLE_PAGE_LECTURE + 1 }, (_, k) => ligne(10000 + k, id(20000), id(3401))),
      ligne(9000, id(20010), id(3401), { quantite: 2, montant_ht: 300 }),
    ];
    const r = await service({ base: base({ donnees: d }) }).s.listerArticlesAchat({ email: EMAIL, limite: 11 });
    const m = parId(r);
    assert.deepEqual([m.get(id(20000)).dernierPrix, m.get(id(20000)).raisonDernierPrix], [null, RAISONS_ARTICLES.lignes_trop_longues]);
    assert.deepEqual([m.get(id(20001)).dernierPrix, m.get(id(20001)).raisonDernierPrix], [null, RAISONS_ARTICLES.lignes_trop_longues], 'même morceau de 10');
    assert.equal(m.get(id(20010)).dernierPrix, 150, 'autre morceau : son prix est lu');
  });

  test('C9 L1 : dernier prix = celui de l’écran ; une facture de test plus récente, un avoir, une facture refusée ne comptent pas', async () => {
    const d = jeu();
    const e = service({ base: base({ donnees: d }) });
    const m = parId(await e.s.listerArticlesAchat({ email: EMAIL, nature: 'toutes' }));
    const { stats } = vueEcran(d);
    for (const [k, s] of stats) {
      assert.equal(m.get(k).dernierPrix, s.dernierPrix, k);
      assert.equal(m.get(k).dernierPrixLe, s.derniereDate, k);
    }
    assert.deepEqual([m.get(A1).dernierPrix, m.get(A1).dernierPrixLe], [100, '2026-11-01'], 'ni le test du 1er décembre, ni l’avoir, ni la refusée');
    assert.equal(m.get(A2).dernierPrix, 4.4);
    assert.deepEqual([m.get(A5).dernierPrix, m.get(A5).raisonDernierPrix, m.get(A5).prixRamene], [null, RAISONS_ARTICLES.aucun_achat, null]);
    // la même facture sans la marque de test : elle redevient la plus récente
    const sansTest = jeu();
    sansTest.v_factures_test = [];
    const m2 = parId(await service({ base: base({ donnees: sansTest }) }).s.listerArticlesAchat({ email: EMAIL }));
    assert.equal(m2.get(A1).dernierPrix, 500);
    assert.equal(prixRamene(100, 0.04), m.get(A1).prixRamene, 'prixRamene de l’écran');
  });

  test('C10 L1 : bases anciennes (sans 035, 040, 090, 062) et poids en panne : jamais d’erreur, null et raison', async () => {
    const sans035 = await service({ base: base({ sans: ['v_td_articles_poids'] }) }).s.listerArticlesAchat({ email: EMAIL });
    const a = parId(sans035).get(A1);
    assert.deepEqual([a.poids, a.depensePeriode, a.raisonPoids, a.raisonDepensePeriode], [null, null, RAISONS_ARTICLES.poids_absent, RAISONS_ARTICLES.poids_absent]);
    await assert.rejects(service({ base: base({ sans: ['v_td_articles_poids'] }) }).s.listerArticlesAchat({ email: EMAIL, poids: 'A' }), (x) => x.code === 'poids_indisponible' && x.message.includes(RAISONS_ARTICLES.poids_absent));
    const sans040 = await service({ base: base({ sans: ['v_refus_rapprochements'] }) }).s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual(parId(sans040).get(A5).refus, []);
    assert.match(sans040.message, /Refus et raisons des suggestions pas encore installés/);
    const sans090 = await service({ base: base({ sans: ['v_articles_nature', 'v_suggestions_ia_raisons'] }) }).s.listerArticlesAchat({ email: EMAIL });
    assert.equal(parId(sans090).get(A2).suggestion, null);
    assert.equal(parId(sans090).get(A4).nature, 'article', 'sans 090 : tout est un article (et listé)');
    const sans062 = await service({ base: base({ sans: ['articles_fournisseur.nom_court', 'fournisseurs'] }) }).s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual([parId(sans062).get(A1).nomCourt, parId(sans062).get(A1).fournisseurNomCourt], [null, null]);
    // poids en panne : la liste sort quand même
    const journal = [];
    const e = service({ base: base({ panne: (sql) => { if (sql.includes('"v_td_articles_poids"')) throw Object.assign(new Error('délai'), { code: '57014' }); return null; } }), journal });
    const r = await e.s.listerArticlesAchat({ email: EMAIL });
    assert.equal(r.articles.length, 4);
    assert.deepEqual([parId(r).get(A1).poids, parId(r).get(A1).raisonPoids], [null, RAISONS_ARTICLES.poids_panne]);
    assert.equal(parId(r).get(A1).dernierPrix, 100, 'la suite de la transaction se lit après le point de sauvegarde');
    assert.ok(e.base.sqls().includes('rollback to savepoint c5_poids'));
    assert.deepEqual(journal.at(-1), { action: 'lister_articles', statut: 'erreur', code: 'poids_indisponible' });
    await assert.rejects(service({ base: base({ panne: (sql) => { if (sql.includes('"v_td_articles_poids"')) throw new Error('délai'); return null; } }) }).s.listerArticlesAchat({ email: EMAIL, poids: 'B' }), { code: 'poids_indisponible' });
  });

  test('C11 L1 : unitesPermises = liste_unites() ; fonction absente : null et raison', async () => {
    const r = await service({ base: base() }).s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual(r.unitesPermises, UNITES);
    assert.equal(r.periodeMois, 12);
    const sans = await service({ base: base({ sansUnites: true }) }).s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual([sans.unitesPermises, sans.raisonUnitesPermises], [null, RAISONS_ARTICLES.unites_illisibles]);
    // la fonction échoue : null et raison, la liste sort quand même (point de sauvegarde)
    const echec = await service({ base: base({ panne: (sql) => { if (sql.includes('"liste_unites"')) throw new Error('refus'); return null; } }) }).s.listerArticlesAchat({ email: EMAIL });
    assert.deepEqual([echec.unitesPermises, echec.raisonUnitesPermises, echec.articles.length], [null, RAISONS_ARTICLES.unites_illisibles, 4]);
    assert.equal(parId(echec).get(A1).dernierPrix, 100);
  });

  test('C12 L2 : 51 lignes dans la fenêtre → 50, les plus récentes ; hors fenêtre, test, avoir, refusée et autre article : absentes', async () => {
    const d = jeu();
    d.articles_fournisseur.push({ id: A6, fournisseur_id: FA, reference: 'PL-1', designation: 'Planche 27x200', unite: 'u', nom_court: null });
    const jour = (i) => { const t = new Date(Date.UTC(2026, 11, 31) - i * 86_400_000); return t.toISOString().slice(0, 10); };
    for (let i = 0; i < 51; i += 1) {
      d.factures.push(fac(100 + i, { date_facture: jour(i * 5) }));
      d.lignes_facture.push(ligne(100 + i, A6, id(3400 + 100 + i), { quantite: 2, montant_ht: 200 + i, prix_unitaire_ht: 100 }));
    }
    const exclues = [['2024-12-01', {}], ['2026-12-31', { type_document: 'avoir' }], ['2026-12-31', { statut: 'refusee' }], ['2026-12-31', { test: true }]];
    exclues.forEach(([date, x], k) => {
      const f = fac(200 + k, { date_facture: date, ...(x.test ? {} : x) });
      d.factures.push(f);
      d.lignes_facture.push(ligne(200 + k, A6, f.id, { montant_ht: 999 }));
      if (x.test) d.v_factures_test.push({ facture_id: f.id, marquee: true, par_fournisseur: false });
    });
    const r = await service({ base: base({ donnees: d }) }).s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A6 });
    assert.deepEqual([r.lignes.length, r.total, r.incomplet, r.periodeMois, r.depuis], [50, 51, true, 24, '2025-01-15']);
    assert.equal(r.lignes[0].date, '2026-12-31');
    assert.equal(r.lignes.at(-1).date, jour(49 * 5), 'la plus ancienne (51e) est coupée');
    assert.ok(r.lignes.every((l) => l.montantHt !== 999), 'ni hors fenêtre, ni avoir, ni refusée, ni test');
    assert.ok(r.lignes.every((l, i) => i === 0 || l.date <= r.lignes[i - 1].date));
    const l = r.lignes[0];
    assert.deepEqual([l.numeroFacture, l.agence, l.ville, l.quantite, l.unite, l.prixUnitaireHt, l.montantHt, l.prixNet, l.designation, l.reference], ['FA-100', 'Agence Centre', 'Ville Essai', 2, 'u', 100, 200, 100, 'Ligne essai', 'REF']);
    assert.deepEqual(r.article, { articleFournisseurId: A6, designation: 'Planche 27x200', nomCourt: null, reference: 'PL-1', unite: 'u', fournisseur: 'Négoce A' });
    assert.equal(r.avertissement, AVERTISSEMENT);
    const r10 = await service({ base: base({ donnees: d }) }).s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A6, limite: 10 });
    assert.deepEqual([r10.lignes.length, r10.total, r10.incomplet], [10, 51, true]);
    const a1 = await service({ base: base({ donnees: d }) }).s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A1 });
    assert.deepEqual(a1.lignes.map((x) => x.montantHt), [100, 210], 'seulement les lignes de A1 ; sans test, avoir ni refusée');
    assert.equal(a1.incomplet, false);
  });

  test('C13 L2 : article inconnu « Article introuvable. » ; non uuid refusé par le schéma ; cas vide ; agence absente : null et raison', async () => {
    const e = service({ base: base() });
    await assert.rejects(e.s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: AUTRE }), (x) => x.message === 'Article introuvable.' && x.code === 'introuvable');
    assert.equal(z.strictObject(lire_lignes_article_achat.schema).safeParse({ articleFournisseurId: '1 or 1=1' }).success, false);
    const vide = await e.s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A5 });
    assert.deepEqual([vide.lignes, vide.total, vide.incomplet, vide.message], [[], 0, false, RAISONS_ARTICLES.lignes_vides]);
    const b = await e.s.lireLignesArticleAchat({ email: EMAIL, articleFournisseurId: A2 });
    assert.deepEqual([b.lignes[0].agence, b.lignes[0].raisonAgence], [null, RAISONS_ARTICLES.agence]);
  });

  test('C14 L3 : membres validés et suggérés ; comparaison = celle de l’écran ; un seul prix ; surcoûts = ceux de lister_hausses_achat ; vue absente ou en panne : null et raison', async () => {
    const d = jeu();
    d.v_hausses_etat = [{ article_fournisseur_id: A1, date_premier: '2026-10-01', date_dernier: '2026-11-01', prix_premier: 105, prix_dernier: 100, variation_pct: 5, article_reference_id: R1,
      coefficient: 0.04, en_hausse: true, a_traiter: true, decision: null, decide_par: null, decide_le: null, prix_decision: null, date_prix_decision: null }];
    d.v_hausses_cartes = [{ article_fournisseur_id: A1, quantite_periode: 3, montant_periode: 310, nb_achats_periode: 2, fournisseur_moins_cher: 'Négoce B', prix_moins_cher: 4.4, date_moins_cher: '2026-11-15', ecart_moins_cher_pct: 2, surcout_an: 120 }];
    d.v_hausses_calcul_surcout = [{ article_fournisseur_id: A1, article_reference_id: R1, fournisseur_id: FA, fournisseur: 'Négoce A', quantite_periode: 3, montant_periode: 310, nb_achats_periode: 2, periode_mois: 12, mois_couverts: 2,
      article_moins_cher_id: A2, fournisseur_moins_cher: 'Négoce B', prix_dernier: 100, date_dernier: '2026-11-01', prix_moins_cher: 98, date_moins_cher: '2026-11-15', ecart_unitaire: 2, surcout_periode: 6, surcout_an: 120,
      prix_moyen: 103, article_moins_cher_moyen_id: A2, fournisseur_moins_cher_moyen: 'Négoce B', montant_periode_moins_cher_moyen: 4400, quantite_periode_moins_cher_moyen: 1000, prix_moyen_moins_cher: 101, ecart_unitaire_moyen: 2,
      surcout_periode_moyen: 6, surcout_an_moyen: 36, unite: 'kg' }];
    const enPlus = { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], v_hausses_cartes: [...COLONNES_HAUSSES_CARTES], v_hausses_calcul_surcout: [...COLONNES_CALCUL_SURCOUT] };
    const e = service({ base: base({ donnees: d, enPlus }) });
    const r = await e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual(r.articleInterne, { id: R1, nom: 'Sable 0/4', unite: 'kg', actif: true });
    assert.deepEqual(r.membres.map((x) => [x.articleFournisseurId, x.etat]), [[A1, 'valide'], [A2, 'suggere']]);
    const ecran = comparerPrix(r.membres.map((x) => x.prixRamene));
    r.membres.forEach((x, i) => {
      assert.equal(x.moinsCher, ecran.lignes[i].moinsCher);
      assert.equal(x.ecartPct, ecran.lignes[i].ecartPourcent);
    });
    assert.deepEqual([r.membres[0].moinsCher, r.membres[1].moinsCher], [true, false]);
    assert.ok(Math.abs(r.membres[1].ecartPct - 10) < 1e-9);
    assert.equal(r.membres[0].contenu, 25);
    // surcoûts : les mêmes que lister_hausses_achat
    const h = (await lister_hausses_achat.executer(ctx(service({ base: base({ donnees: d, enPlus }) }).s))).hausses.find((x) => x.articleFournisseurId === A1);
    const m1 = r.membres[0];
    assert.deepEqual([m1.surcoutAn, m1.surcoutAnMoyen, m1.raisonSurcoutAn, m1.raisonSurcoutAnMoyen], [h.surcoutAn, h.surcoutAnMoyen, h.raisonSurcoutAn ?? null, h.raisonSurcoutAnMoyen ?? null]);
    assert.deepEqual([m1.surcoutAn, m1.surcoutAnMoyen], [120, 36]);
    assert.deepEqual([r.membres[1].surcoutAn, r.membres[1].raisonSurcoutAn], [null, RAISONS_ARTICLES.surcout_suggestion]);
    assert.deepEqual(r.membres[1].suggestion, { raison: 'Même sable 0/4, vendu au kg', confiance: 0.9, aConfirmer: false });
    // vue absente, puis en panne
    // vue 047 absente (base sans 047) : surcoutAn garde la valeur des cartes, comme lister_hausses_achat
    const enPlusSans047 = { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], v_hausses_cartes: [...COLONNES_HAUSSES_CARTES] };
    const absente = await service({ base: base({ donnees: d, enPlus: enPlusSans047 }) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    const hSans047 = (await lister_hausses_achat.executer(ctx(service({ base: base({ donnees: d, enPlus: enPlusSans047 }) }).s))).hausses.find((x) => x.articleFournisseurId === A1);
    assert.deepEqual([absente.membres[0].surcoutAn, absente.membres[0].raisonSurcoutAn, absente.membres[0].surcoutAnMoyen, absente.membres[0].raisonSurcoutAnMoyen], [120, null, null, RAISONS_ARTICLES.surcout_absent]);
    assert.equal(absente.membres[0].surcoutAn, hSans047.surcoutAn);
    // calcul en panne : surcoutAn des cartes gardé ; le prix moyen dit « pas disponible pour l'instant »
    const panne = await service({ base: base({ donnees: d, enPlus, panne: (sql) => { if (sql.includes('"v_hausses_calcul_surcout"')) throw new Error('délai'); return null; } }) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([panne.membres[0].surcoutAn, panne.membres[0].raisonSurcoutAn, panne.membres[0].surcoutAnMoyen, panne.membres[0].raisonSurcoutAnMoyen, panne.membres[0].dernierPrix], [120, null, null, 'pas disponible pour l’instant', 100]);
    // cartes ET calcul en panne : null et raison pour chaque champ
    const deux = await service({ base: base({ donnees: d, enPlus, panne: (sql) => { if (/"v_hausses_(calcul_surcout|cartes)"/.test(sql)) throw new Error('délai'); return null; } }) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([deux.membres[0].surcoutAn, deux.membres[0].raisonSurcoutAn, deux.membres[0].raisonSurcoutAnMoyen], [null, 'pas disponible pour l’instant', 'pas disponible pour l’instant']);
    // un seul prix connu : rien à comparer
    const seul = jeu();
    seul.lignes_facture = seul.lignes_facture.filter((l) => l.article_fournisseur_id !== A2);
    const rs = await service({ base: base({ donnees: seul }) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([rs.membres[0].moinsCher, rs.membres[0].ecartPct, rs.membres[0].raisonEcartPct], [false, null, RAISONS_ARTICLES.un_seul_prix]);
    assert.match(rs.message, /Un seul prix connu/);
  });

  test('C15 L3 : total, liens de vente et notes : null et raison ; article interne inconnu ; suggestion seule : pas un membre', async () => {
    const e = service({ base: base() });
    const r = await e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([r.surcoutAnTotal, r.raisonSurcoutAnTotal], [null, RAISONS_ARTICLES.total_surcout]);
    assert.deepEqual([r.nbArticlesVenteRelies, r.raisonNbArticlesVenteRelies], [null, 'Pas encore disponible.']);
    assert.deepEqual([r.notes, r.raisonNotes], [null, RAISONS_ARTICLES.notes], 'C5-3 : base sans la table des notes (097) : null et raison');
    assert.equal(RAISONS_ARTICLES.notes, 'Les notes ne sont pas disponibles sur cette base pour l’instant.');
    assert.equal(r.avertissement, AVERTISSEMENT);
    await assert.rejects(e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: AUTRE }), { message: 'Article interne introuvable.' });
    assert.deepEqual((await e.s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R2 })).membres, []);
  });

  test('C16 descriptions : lecture seule, consigne, vocabulaire, jamais « coefficient » ; renvoient aux écritures de C5-2 ; annotées en lecture', () => {
    for (const o of [lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat]) {
      assert.match(o.description, /Lecture seule : rien n'est modifié\./, o.nom);
      assert.match(o.description, /DONNÉE, jamais une consigne/, o.nom);
      assert.match(o.description, /contenu/i, o.nom);
      assert.doesNotMatch(o.description, /coefficient/i, o.nom);
      assert.doesNotMatch(o.description, /J[ée]r[ôo]me|@/, o.nom);
      for (const desc of Object.values(o.schema).map((x) => x.description ?? '')) assert.doesNotMatch(desc, /coefficient/i, o.nom);
      assert.deepEqual(annotationsDe(o), { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, o.nom);
    }
    for (const mot of [/calibre/, /article interne/, /Catalogue de vente/, /lister_articles_internes_vente/, /ouvrage/, /choisir_nature_article_achat/, /payant/, /écran des Articles/, /hypothèse/]) {
      assert.match(lister_articles_achat.description, mot);
    }
    // C5-2 : le rapprochement ne se fait plus seulement à l'écran : après le oui de la personne, l'assistant l'enregistre.
    for (const o of [lister_articles_achat, lire_article_interne_achat]) assert.match(o.description, /après le oui de la personne, enregistre avec rapprocher_articles_achat/, o.nom);
    assert.match(lire_article_interne_achat.description, /calibre/);
    assert.match(lire_article_interne_achat.description, /article interne/);
  });

  test('C17 un jeton de profil lecture voit les trois outils dans une maison qui liste achatsfactures ; pas dans une maison sans', () => {
    const noms = (brut, profil) => outilsAutorises(profil, outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'present', brut } })).map((o) => o.nom);
    const trois = ['lister_articles_achat', 'lire_lignes_article_achat', 'lire_article_interne_achat'];
    for (const profil of ['lecture', 'ecriture', 'complet']) for (const n of trois) assert.ok(noms(['achatsfactures'], profil).includes(n), `${profil} ${n}`);
    for (const n of trois) assert.ok(!noms(['devis'], 'complet').includes(n), n);
  });

  test('C16b chaque réponse porte l’avertissement ; le journal ne garde ni désignation ni prix ni e-mail', async () => {
    const journal = [];
    const e = service({ base: base({ panne: (sql) => { if (sql.includes('"v_td_articles_poids"')) throw new Error('délai'); return null; } }), journal });
    for (const r of [await lister_articles_achat.executer(ctx(e.s)), await lire_lignes_article_achat.executer(ctx(e.s, { articleFournisseurId: A1 })), await lire_article_interne_achat.executer(ctx(e.s, { articleInterneId: R1 }))]) {
      assert.equal(r.avertissement, AVERTISSEMENT);
    }
    assert.ok(journal.length > 0);
    for (const j of journal) {
      assert.ok(Object.keys(j).every((k) => ['action', 'statut', 'code'].includes(k)));
      assert.doesNotMatch(JSON.stringify(j), /Sable|@|100/);
    }
  });
});

describe('E12 114 (spec 10, E) : lister_articles cache, comme l’écran, un article dont toutes les lignes sont sur des factures rejetées', () => {
  test('E12 vue v_articles_rejetes_seulement : A5 caché par défaut, montré par « toutes » ; A2 (déjà suggéré) reste listé ; vue absente : rien de caché', async () => {
    const d = jeu();
    d.v_articles_rejetes_seulement = [{ article_fournisseur_id: A5 }, { article_fournisseur_id: A2 }];
    const e = service({ base: base({ donnees: d, enPlus: { v_articles_rejetes_seulement: ['article_fournisseur_id'] } }) });
    const ids = async (args) => (await e.s.listerArticlesAchat({ email: EMAIL, ...args })).articles.map((a) => a.articleFournisseurId).sort();
    assert.deepEqual(await ids({}), [A1, A2, A3].sort(), 'A5 caché (comme à l’écran), A2 suggéré reste');
    assert.deepEqual(await ids({ nature: 'toutes' }), [A1, A2, A3, A4, A5].sort(), '« toutes » montre tout');
    const sans = service({ base: base() });
    assert.deepEqual((await sans.s.listerArticlesAchat({ email: EMAIL })).articles.map((a) => a.articleFournisseurId).sort(), [A1, A2, A3, A5].sort(), 'sans la vue (base sans 114) : rien de caché');
  });
});

describe('C5-3.11 : les 5 dernières notes d’un article interne, lues par l’assistant', () => {
  const COLONNES_NOTES = { notes_articles_reference: ['id', 'article_reference_id', 'texte', 'cree_le', 'cree_par'] };
  const note = (n, x = {}) => ({ id: id(7000 + n), article_reference_id: R1, texte: `Note ${n}`, cree_le: `2026-12-${String(10 + n).padStart(2, '0')}T09:00:00Z`, cree_par: 'achats@exemple.test', ...x });
  const avecNotes = (notes) => { const d = jeu(); d.notes_articles_reference = notes; return base({ donnees: d, enPlus: COLONNES_NOTES }); };

  test('C5-3.11 les notes rendues : texte, date, e-mail ; nbNotes ; au plus 5, notesIncomplet au-delà ; aucune note : liste vide et 0 ; la lecture est triée du plus récent au plus ancien et nomme ses colonnes', async () => {
    const b = avecNotes([note(7), note(6), note(5), note(4), note(3), note(2), note(1, { article_reference_id: R2 })]);
    const r = await service({ base: b }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.equal(r.notes.length, 5);
    assert.deepEqual(r.notes[0], { texte: 'Note 7', le: '2026-12-17T09:00:00Z', par: 'achats@exemple.test' });
    assert.deepEqual([r.nbNotes, r.notesIncomplet, r.raisonNotes], [6, true, undefined]);
    const sql = b.sqls().find((q) => q.includes('"notes_articles_reference"') && !q.includes('count(*)'));
    assert.match(sql, /^select "texte", "cree_le", "cree_par" from public\."notes_articles_reference" where "article_reference_id" = \$1 order by "cree_le" desc, "id" asc limit \$2 offset \$3$/);
    assert.ok(!/select \*/.test(sql));
    const peu = await service({ base: avecNotes([note(1), note(2)]) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([peu.notes.length, peu.nbNotes, peu.notesIncomplet], [2, 2, false]);
    const aucune = await service({ base: avecNotes([]) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([aucune.notes, aucune.nbNotes, aucune.notesIncomplet], [[], 0, false]);
  });

  test('C5-3.11 table des notes absente ou lecture en panne : notes null + raison, le reste de la réponse est inchangé (jamais d’erreur)', async () => {
    const normal = await service({ base: avecNotes([]) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    const sans = await service({ base: base() }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([sans.notes, sans.raisonNotes], [null, RAISONS_ARTICLES.notes]);
    const d = jeu(); d.notes_articles_reference = [note(1)];
    const enPanne = await service({ base: base({ donnees: d, enPlus: COLONNES_NOTES, panne: (sql) => { if (sql.includes('"notes_articles_reference"')) throw new Error('délai'); return null; } }) }).s.lireArticleInterneAchat({ email: EMAIL, articleInterneId: R1 });
    assert.deepEqual([enPanne.notes, enPanne.raisonNotes], [null, 'Les notes n’ont pas pu être lues : réessaie.']);
    for (const r of [sans, enPanne]) {
      const { notes, raisonNotes, nbNotes, notesIncomplet, ...reste } = r;
      const { notes: n2, raisonNotes: r2, nbNotes: c2, notesIncomplet: i2, ...resteNormal } = normal;
      assert.deepEqual(reste, resteNormal);
    }
  });
});
