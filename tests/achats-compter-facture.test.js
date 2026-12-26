// 145 (« Plus de validation », PR 1 « Compter sans valider : base et porte », 22/12/2026), côté serveur et fonctions partagées. La base fait foi pour C1 à C14
// (outils/base/tests/145_compter_sans_valider.sql) ; ici les critères C15 à C21 du brief : `passeLesControles` et `pourquoiPasEncore` (pastilles.js), `essayerDeCompter` et
// `compterEssai` (compter-facture.js), les actions `choisir_agence_facture` et `compter_essai` de la porte, `accepter_facture` devenue inconnue (T29), le refus de `rouvrir_facture` quand
// l'interrupteur est allumé, le journal du serveur. Faux pg, données inventées (exemple.test, factures de 100 €) ; aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_AFFECTATION, ligneDeJournalAchatsBase, NOMBRES_JOURNAL, traduireErreurAchats } from '../functions/src/base/achats-base.js';
import {
  SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES, MESSAGES_PAS_COMPTEE, MESSAGE_COMPTAGE_PAS_INSTALLE, MESSAGE_COMPTAGE_PAS_BRANCHE,
  MESSAGE_REOUVERTURE_RETIREE, MESSAGE_ESSAI_LECTURE_PARTIELLE, MESSAGE_CONTROLE_NON_FAIT, reponseComptage, reponseEssaiComptage, regleAgence, POINT_INTERRUPTEUR, SQL_FOURNISSEUR_DE_L_AGENCE, SQL_SIREN_AFFICHE } from '../functions/src/base/compter-facture.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS as FONCTIONS_ASSISTANT, CONFIG as CONFIG_ASSISTANT, EMAIL, F1, F2, AG_ACTIVE, id as idEssai } from './_achats-essai.js';
import { MESSAGES_CASES } from '../functions/src/base/regles-ia-cases.js';
import { ErreurLecturePartielle } from '../functions/partage/modules/achatsfactures/statut-controles.js';
import { niveauPastille, passeLesControles, pourquoiPasEncore, PHRASES_PAS_ENCORE, calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { controlerFacture, sirenDe, pointsAffiches } from '../js/modules/achatsfactures/controles.js';
import { MARQUE_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';
import { IDENT, listeCompleteIbanConnu, nombreLignes } from './_donnees-achatsfactures.js';
import { SQL_DEPOT_MESURABLE, SQL_CODE_POSTAL_AGENCE, SQL_CANDIDATS_ESSAI, SQL_DEPOTS_PAR_SIRET, sqlAgences, CLES_ESSAI_DEPOT } from '../functions/src/base/agence-depot.js';

// AD3 : les nombres de la règle du dépôt quand la base ne sait pas les mesurer (fausse base sans les fonctions de 074 et 104).
const DEPOT_ZEROS = Object.freeze(Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, 0])));

const F = '00000000-0000-4000-8000-000000000001';
const AG = '00000000-0000-4000-8000-0000000000a1';
const DECISION = '00000000-0000-4000-8000-0000000000d1';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const fonction = (nom, noms = [], types = []) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONCTIONS_145 = [
  fonction('factures_compter', ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid']),
  fonction('sans_validation_actif'), fonction('assignations_ouvertes', ['p_facture_id'], ['uuid']),
];
const FONCTIONS_AVANT = [
  fonction('decider_facture', ['p_facture_id', 'p_decision', 'p_etablissement_id', 'p_chantier_id', 'p_motif', 'p_alertes', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid', 'uuid', 'text', 'jsonb', 'text', 'uuid']),
  fonction('rouvrir_facture', ['p_facture_id', 'p_motif', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'uuid']),
];
const colonnes = (relation, noms) => noms.map((colonne) => ({ relation, colonne, type: 'text' }));
const RELATIONS = [
  ...colonnes('v_factures_points_acquittes', ['facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id']),
  ...colonnes('etablissements_fournisseur', ['id', 'fournisseur_id', 'siret', 'ville', 'actif', 'fusionne_dans']),
  ...colonnes('fournisseurs', ['id', 'siren']),
];

/** Un faux pg : `installe` (145 dans le catalogue), `allume` (l'interrupteur), `rendu` (ce que rend factures_compter), `agences` / `fournisseurs` (lus par l'essai). */
function base({ installe = true, sans142 = false, allume = true, rendu = { comptee: true, deja: false, raison: null, decision_id: DECISION }, agences = [], fournisseurs = [], acquittes = [],
  interrupteurEnPanne = null, reponsesDepot = null } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        // AD3 : les lectures de la règle du dépôt (agence-depot.js), seulement quand le test les donne ; sinon la base ne sait pas mesurer (depot_mesure faux).
        if (reponsesDepot && Object.hasOwn(reponsesDepot, sql)) return { rows: typeof reponsesDepot[sql] === 'function' ? reponsesDepot[sql](valeurs) : reponsesDepot[sql] };
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: sans142 ? RELATIONS.filter((r) => r.relation !== 'v_factures_points_acquittes') : RELATIONS };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [...FONCTIONS_AVANT, ...(installe ? FONCTIONS_145 : [])] };
        // `interrupteurEnPanne` : le catalogue (gardé en mémoire) dit que la fonction existe, la base répond l'erreur de ce code (42883 = fonction inconnue, après le retour arrière).
        if (sql === SQL_INTERRUPTEUR && interrupteurEnPanne) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: interrupteurEnPanne });
        if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: allume }] };
        if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
        if (sql === SQL_FOURNISSEUR_DE_L_AGENCE || sql === SQL_SIREN_AFFICHE) return { rows: [] };
        if (sql === SQL_POINTS_ACQUITTES) return { rows: acquittes };
        if (/"factures_compter"/.test(sql)) return { rows: [{ valeur: rendu }] };
        if (/"(decider_facture|rouvrir_facture)"/.test(sql)) return { rows: [{ valeur: null }] };
        if (/etablissements_fournisseur/.test(sql)) return { rows: agences };
        if (/"?fournisseurs"?/.test(sql) && /select/i.test(sql) && !/set_config/.test(sql)) return { rows: fournisseurs };
        return { rows: [] };
      },
      liberer() {},
    };
  };
  const sqls = () => journal.map((j) => j.sql);
  return { ouvrir, journal, ouvertures, sqls, comptages: () => journal.filter((j) => /"factures_compter"/.test(j.sql)), anciens: () => journal.filter((j) => /"(decider_facture|rouvrir_facture)"/.test(j.sql)) };
}
const TITULAIRE = 'titulaire@exemple.test';
const service = (b, { contexte, notes = [], calculer, lireIdentite = async () => ({ fiche: null, ancien: null, incomplet: false }), sansControles = false } = {}) => creerServiceAchatsBase({
  lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, comptesEssai: [TITULAIRE], journal: (n) => notes.push(n),
  ...(sansControles ? {} : { controlesFacture: { contexte: contexte ?? (async () => { throw new Error('contexte non prévu'); }), lireIdentite, ...(calculer ? { calculer } : {}) } }),
});
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const CLAUDE = { voie: 'assistant_claude', email: 'personne@exemple.test' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const CHOISIR = { action: 'choisir_agence_facture', facture_id: F, agence_id: AG };

// Les fausses factures de la liste (tests/_donnees-achatsfactures.js) : a12 est verte, a3 et a14 rouges, a4 sans analyse, a5 illisible.
const LISTE = listeCompleteIbanConnu();
const parId = (id) => LISTE.find((x) => x.id === id);
const voisinesDe = (f) => { const siren = f.fournisseur_siren ?? sirenDe(f.extraction); return siren ? LISTE.filter((a) => a.fournisseur_siren === siren && a.id !== f.id) : []; };
const lignesDe = (f) => Array.from({ length: nombreLignes()[f.id] ?? 0 }, (_, i) => ({ position: i + 1 }));
/** Ce que rend `contexteComptage` (assistant-achats.js) pour une fausse facture : lu comme la fiche. */
const contexteDe = (id, { plus = {}, agence = { id: AG, fournisseur: { nom: null } }, ctx = {} } = {}) => async () => {
  const f = { ...parId(id), ...plus };
  const lignes = lignesDe(f);
  return { facture: f, agence, test: false, identite: IDENT,
    ctx: { meme: voisinesDe(f), lignes, ibansReconnus: [], contenu: { voisines: [], lignesVoisines: new Map(), lignes }, ...ctx } };
};
const c = (etat, o = {}) => ({ id: `x${Math.random()}`, titre: 'T', etat, phrase: 'phrase', ...o });
const six = (etat = 'ok') => Array.from({ length: 6 }, () => c(etat));
const AV = { statut: 'a_valider', extraction: {}, extraction_erreur: null };

describe('C15 passeLesControles et pourquoiPasEncore (pastilles.js)', () => {
  test('C15 vrai seulement si la pastille est verte ; faux pour tout le reste', () => {
    assert.equal(passeLesControles(six(), AV), true);
    assert.equal(niveauPastille(six(), AV).niveau, 'ok');
    const cas = {
      'ne semble pas être une facture': [[c('indisponible', { nonFacture: true })], AV],
      'facture pas encore lue': [six('indisponible'), { statut: 'a_valider', extraction: null, extraction_erreur: null }],
      'lecture différée': [six('indisponible'), { statut: 'a_valider', extraction: null, extraction_erreur: MARQUE_LECTURE_DIFFEREE }],
      'un contrôle non fait': [[...six().slice(1), c('indisponible', { nonFait: 'panne' })], AV], // Contrôles 1 : un gris sans marque (pas obligatoire) n'empêche plus le vert
      'un point orange': [[...six().slice(1), c('alerte')], AV],
      'un point rouge': [[...six().slice(1), c('anomalie')], AV],
      'une information obligatoire qui manque': [[...six().slice(1), c('alerte', { manque: true })], AV], // remplace l'ancien « à confirmer » (Contrôles 1)
      'un réglage vide': [[...six().slice(1), c('indisponible', { nonFait: 'reglage' })], AV],
      'même contenu qu’une autre facture': [[...six(), c('alerte', { id: 'doublon_contenu', sansBlocage: true })], AV],
      'un avertissement « IBAN différent »': [[...six().slice(1), c('alerte', { id: 'iban', sansMotif: true })], AV],
      'facture déjà décidée': [six(), { ...AV, statut: 'acceptee' }],
      'facture rejetée': [six(), { ...AV, statut: 'refusee' }],
    };
    for (const [nom, [controles, facture]] of Object.entries(cas)) {
      assert.equal(passeLesControles(controles, facture), false, nom);
      assert.notEqual(niveauPastille(controles, facture).niveau, 'ok', nom);
    }
    // Jamais vert par défaut : une liste absente, une facture absente, un calcul qui échoue.
    const quiCasse = [...six().slice(1), { id: 'x', titre: 'T', phrase: 'p', get etat() { throw new Error('boum'); } }];
    for (const [controles, facture] of [[null, AV], [undefined, AV], [six(), null], ['x', AV], [quiCasse, AV]]) {
      assert.equal(passeLesControles(controles, facture), false);
    }
    // Sept contrôles verts (avec « même contenu ») : vert.
    assert.equal(passeLesControles([...six(), c('ok', { id: 'doublon_contenu' })], AV), true);
    // Contrôles 1 (22/12/2026) : plus de compte « 6 ou 7 contrôles » ; un gris sans marque (pas obligatoire) ou « même cause » n'empêche pas le vert.
    assert.equal(passeLesControles([...six().slice(1), c('indisponible')], AV), true);
    assert.equal(passeLesControles([...six().slice(1), c('indisponible', { suit: 'siret' })], AV), true);
  });

  test('C15 la MÊME règle que la pastille, jamais une seconde : parité sur chaque fausse facture (calcul de la liste = calcul d’une facture)', () => {
    const pastilles = calculerPastilles(LISTE, nombreLignes(), true, true, IDENT);
    let vertes = 0;
    let n = 0;
    for (const f of LISTE.filter((x) => x.statut === 'a_valider')) {
      const controles = controlerFacture(f, voisinesDe(f), lignesDe(f), IDENT);
      assert.equal(passeLesControles(controles, f), pastilles[f.id].niveau === 'ok', f.id);
      assert.equal(passeLesControles(controles, f), niveauPastille(controles, f).niveau === 'ok', f.id);
      if (pastilles[f.id].niveau === 'ok') vertes += 1;
      n += 1;
    }
    assert.ok(n > 5 && vertes >= 1, 'les fausses données ont au moins une facture verte');
    // Un point ACQUITTÉ et une information non obligatoire absente (IBAN absent, SIRET absent avec SIREN lu) deviennent verts par les PR « Acquitter » et « Contrôles 1 », qui
    // changent `niveauPastille` : `passeLesControles` les suit sans rien changer ici (elle ne lit que la pastille). Aujourd'hui : la pastille n'est pas verte, la facture ne passe pas.
    const sansIban = LISTE.find((x) => x.statut === 'a_valider' && pastilles[x.id].niveau !== 'ok' && !x.iban_normalise);
    if (sansIban) assert.equal(passeLesControles(controlerFacture(sansIban, voisinesDe(sansIban), lignesDe(sansIban), IDENT), sansIban), false);
  });

  test('C15 pourquoiPasEncore : une phrase par cas, null quand la facture passe ou est décidée', () => {
    assert.equal(pourquoiPasEncore(AV, six()), null);
    assert.equal(pourquoiPasEncore({ ...AV, statut: 'acceptee' }, [c('anomalie')]), null);
    assert.equal(pourquoiPasEncore(null, six()), null);
    assert.deepEqual(pourquoiPasEncore(AV, [...six().slice(1), c('alerte')]), { code: 'points', phrase: PHRASES_PAS_ENCORE.points(1), points: 1 });
    assert.deepEqual(pourquoiPasEncore(AV, [...six().slice(2), c('alerte'), c('anomalie')]), { code: 'points', phrase: PHRASES_PAS_ENCORE.points(2), points: 2 });
    // A4 (22/12/2026, FS-3) : la carte « Nos contrôles » vit dans l'étape « Contrôles » : les phrases nomment l'étape.
    assert.match(PHRASES_PAS_ENCORE.points(1), /1 point à vérifier dans l’étape « Contrôles »/);
    assert.match(PHRASES_PAS_ENCORE.points(2), /2 points à vérifier dans l’étape « Contrôles »/);
    assert.match(PHRASES_PAS_ENCORE.non_facture, /dans l’étape « Contrôles »/);
    for (const p of Object.values(PHRASES_PAS_ENCORE)) assert.doesNotMatch(typeof p === 'function' ? p(2) : p, /dans « Nos contrôles »/);
    assert.equal(pourquoiPasEncore(AV, [...six().slice(1), c('indisponible', { nonFait: 'panne' })]).code, 'controle_non_fait');
    assert.equal(pourquoiPasEncore(AV, null).code, 'controle_non_fait');
    assert.equal(pourquoiPasEncore({ statut: 'a_valider', extraction: null, extraction_erreur: null }, six('indisponible')).code, 'pas_lue');
    assert.equal(pourquoiPasEncore(AV, [c('indisponible', { nonFacture: true })]).code, 'non_facture');
    for (const p of [PHRASES_PAS_ENCORE.points(1), PHRASES_PAS_ENCORE.points(3), PHRASES_PAS_ENCORE.controle_non_fait, PHRASES_PAS_ENCORE.pas_lue, PHRASES_PAS_ENCORE.non_facture]) {
      assert.doesNotMatch(p, /valid/i, 'plus aucun mot de validation');
    }
  });
});

describe('C16 essayerDeCompter ne compte JAMAIS une facture pas lue ni un contrôle non fait', () => {
  const essayer = async (contexte, options = {}) => {
    const b = base(options);
    const r = await service(b, { contexte }).executer(ECRAN, CHOISIR);
    return { b, r };
  };
  test('C16 la fausse facture verte compte (le témoin : sans lui, les refus ci-dessous ne prouveraient rien)', async () => {
    const { b, r } = await essayer(contexteDe('a12'));
    assert.equal(r.comptee, true);
    assert.equal(b.comptages().length, 1);
  });
  test('R13-C4 une saisie à la main dont le PDF joint n’est pas encore lu : refus « pas encore lue », factures_compter jamais appelée', async () => {
    // Après « Joindre le PDF » : la saisie n'est plus à réclamer (sansPdf faux), ses montants tapés sont là, le scan porte le repère « lecture non branchée », sans analyse.
    const { b, r } = await essayer(contexteDe('a12', { plus: { extraction: null, extraction_erreur: MARQUE_LECTURE_DIFFEREE, numero: null, numero_normalise: null, fichier_path: 'courrier/essai/essai' }, ctx: { sansPdf: false } }));
    assert.deepEqual([r.comptee, r.raison, r.message, b.comptages().length], [false, 'pas_lue', MESSAGES_PAS_COMPTEE.pas_lue, 0]);
  });
  test('C16 lecture pas finie : aucun scan lu, lecture différée, lecture en échec : jamais comptée, factures_compter jamais appelée', async () => {
    for (const [nom, plus] of [['aucun scan lu', { extraction: null, extraction_erreur: null }], ['lecture différée', { extraction: null, extraction_erreur: MARQUE_LECTURE_DIFFEREE }],
      ['lecture en échec', { extraction: null, extraction_erreur: 'erreur de lecture' }]]) {
      const { b, r } = await essayer(contexteDe('a12', { plus }));
      assert.equal(r.comptee, false, nom);
      assert.equal(r.raison, 'pas_lue', nom);
      assert.equal(r.message, MESSAGES_PAS_COMPTEE.pas_lue, nom);
      assert.equal(b.comptages().length, 0, nom);
    }
    for (const id of ['a4', 'a5']) {
      const { b, r } = await essayer(contexteDe(id));
      assert.equal(r.comptee, false, id);
      assert.equal(b.comptages().length, 0, id);
    }
  });
  test('C16 un contrôle qui n’a pas pu être fait : voisines illisibles (500 factures ou plus), lecture en échec, contexte absent : jamais comptée', async () => {
    // Voisines illisibles : `meme` null et la lecture ciblée du doublon en échec (null) : Contrôles 1, le doublon est un contrôle NON FAIT (gris, panne), jamais vert, plus un point.
    let x = await essayer(contexteDe('a12', { ctx: { meme: null, memesDoublon: null } }));
    assert.deepEqual([x.r.comptee, x.r.raison, x.b.comptages().length], [false, 'controle_non_fait', 0]);
    assert.ok(!(x.r.points ?? []).some((p) => p.code === 'doublon'));
    // « Même contenu » non comparé (lignes des voisines illisibles) : Contrôles 1, ligne 9 (décision D9 du 22/12) : ce contrôle ne fait qu'avertir, la facture est verte quand même.
    x = await essayer(contexteDe('a12', { ctx: { contenu: { voisines: null, lignesVoisines: null, lignes: [], raison: 'illisible' } } }));
    assert.deepEqual([x.r.comptee, x.b.comptages().length], [true, 1]);
    // La lecture lève : point de reprise annulé, rien de compté, jamais d'erreur brute.
    x = await essayer(async () => { throw Object.assign(new Error('texte interne de pg'), { code: '57014' }); });
    assert.deepEqual([x.r.comptee, x.r.raison, x.b.comptages().length], [false, 'controle_non_fait', 0]);
    assert.ok(x.b.sqls().includes('rollback to savepoint comptage_lectures'));
    assert.doesNotMatch(JSON.stringify(x.r), /texte interne/);
    // Contexte sans les lectures des contrôles.
    x = await essayer(async () => ({ facture: parId('a12') }));
    assert.deepEqual([x.r.comptee, x.r.raison, x.b.comptages().length], [false, 'controle_non_fait', 0]);
    // Identité de l'espace illisible (absente du contexte) : le contrôle « Destinataire » n'est jamais vert.
    x = await essayer(async () => { const k = await contexteDe('a12')(); delete k.identite; return k; });
    assert.deepEqual([x.r.comptee, x.b.comptages().length], [false, 0]);
    // Facture introuvable.
    x = await essayer(async () => ({ facture: null }));
    assert.deepEqual([x.r.comptee, x.r.raison, x.b.comptages().length], [false, 'facture_introuvable', 0]);
  });
  test('C16 une facture déjà décidée : la base répond (déjà comptée, ou rejetée), aucun contrôle recalculé', async () => {
    let x = await essayer(async () => ({ facture: { ...parId('a12'), statut: 'acceptee' } }), { rendu: { comptee: true, deja: true, raison: null } });
    assert.deepEqual([x.r.comptee, x.r.deja, x.b.comptages().length], [true, true, 1]);
    x = await essayer(async () => ({ facture: { ...parId('a12'), statut: 'refusee' } }), { rendu: { comptee: false, deja: false, raison: 'facture_rejetee' } });
    assert.deepEqual([x.r.comptee, x.r.raison, x.r.message], [false, 'facture_rejetee', MESSAGES_PAS_COMPTEE.facture_rejetee]);
  });
});

describe('C16 la VRAIE lecture de la fiche (contexteComptage de assistant-achats.js), jouée contre le faux pg de l’assistant', () => {
  // Le service de l'assistant et la porte des Achats partagent la même fausse base (les données de tests/_achats-essai.js, lues par les vraies requêtes de la fiche) ; la porte
  // reçoit la vraie `contexteComptage`, comme dans functions/src/index.js. Les fonctions de 145 et la vue de 142 sont ajoutées au catalogue.
  const monter = ({ donnees = donneesDeBase(), rendu = { comptee: true, deja: false, raison: null } } = {}) => {
    const b = fausseBase({
      donnees, fonctions: [...FONCTIONS_ASSISTANT, ...FONCTIONS_145],
      colonnesEnPlus: { v_factures_points_acquittes: ['facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id'] },
      panne: (sql) => {
        if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
        if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
        if (sql === SQL_FOURNISSEUR_DE_L_AGENCE || sql === SQL_SIREN_AFFICHE) return { rows: [] };
        if (sql === SQL_POINTS_ACQUITTES) return { rows: [] };
        if (/"factures_compter"/.test(sql)) return { rows: [{ valeur: rendu }] };
        return null;
      },
    });
    const assistant = serviceAssistant({ base: b });
    const vus = [];
    const porte = creerServiceAchatsBase({
      lireConfiguration: async () => CONFIG_ASSISTANT, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true,
      controlesFacture: { contexte: async (...a) => { const k = await assistant.s.contexteComptage(...a); vus.push(k); return k; }, lireIdentite: async () => ({}) },
    });
    const choisir = (factureId, agenceId = AG_ACTIVE) => porte.executer({ voie: 'navigateur', email: EMAIL }, { action: 'choisir_agence_facture', facture_id: factureId, agence_id: agenceId });
    return { b, assistant, vus, choisir, comptages: () => b.journal.filter((j) => /"factures_compter"/.test(j.sql)) };
  };

  test('C16 la fiche « à traiter » est lue pour de bon : la facture, ses lignes, ses voisines, l’agence demandée, la case « test » ; le verdict est celui de la fiche de l’assistant', async () => {
    const m = monter();
    const r = await m.choisir(F1);
    assert.equal(m.vus.length, 1);
    const k = m.vus[0];
    // La forme réelle rendue par les lectures de la fiche (lireUneFacture, lireContexteControles, lireUneAgence, lireTests).
    assert.deepEqual([k.facture.id, k.facture.statut, k.facture.fournisseur, k.facture.numero], [F1, 'a_valider', 'Matériaux Essai', 'FA-1']);
    assert.equal(k.ctx.lignes.length, 1, 'la ligne de la facture est lue');
    assert.ok(k.ctx.meme === null || Array.isArray(k.ctx.meme));
    assert.ok(k.ctx.contenu && typeof k.ctx.contenu === 'object', 'le contexte de « même contenu » est lu (avecContenu)');
    assert.deepEqual([k.agence.id, k.agence.fournisseur.nom], [AG_ACTIVE, 'Matériaux Essai']);
    assert.equal(k.test, false);
    assert.ok('identite' in k);
    // Le verdict : jamais « un contrôle n'a pas pu être fait » ni « introuvable » (ce que donnerait une lecture cassée) ; le MÊME que celui de la fiche lue par l'assistant.
    assert.ok(!['controle_non_fait', 'facture_introuvable', 'pas_allume'].includes(r.raison), `raison ${r.raison}`);
    const controles = controlerFacture(k.facture, k.ctx.meme, k.ctx.lignes, k.identite, { contenu: { ...k.ctx.contenu, test: k.test }, ibansReconnus: k.ctx.ibansReconnus,
      ...(k.ctx.memesDoublon !== undefined ? { memesDoublon: k.ctx.memesDoublon } : {}) });
    assert.equal(r.comptee, passeLesControles(controles, k.facture));
    assert.equal(m.comptages().length, r.comptee ? 1 : 0);
    if (!r.comptee) {
      assert.equal(r.raison, pourquoiPasEncore(k.facture, controles).code === 'points' ? 'controles' : pourquoiPasEncore(k.facture, controles).code);
      if (r.raison === 'controles') {
        assert.deepEqual(r.points.map((p) => p.code), pointsAffiches(controles).map((p) => p.code), 'les points rendus sont ceux des contrôles de la fiche lue');
        assert.ok(r.points.length > 0);
      }
    }
    // Les lectures passent par les vraies requêtes de la fiche, dans la transaction de la porte, après le verrou.
    const s = m.b.sqls();
    assert.ok(s.indexOf(SQL_VERROU_FICHE) < s.findIndex((q) => /from public\."factures"/.test(q)));
    assert.ok(s.some((q) => /from public\."lignes_facture"/.test(q)) && s.some((q) => /from public\."etablissements_fournisseur"/.test(q)));
  });

  test('C16 facture déjà décidée : seule la facture est lue, la base répond ; facture inconnue : « introuvable », rien de compté', async () => {
    let m = monter({ rendu: { comptee: true, deja: true, raison: null } });
    let r = await m.choisir(F2);
    assert.deepEqual(Object.keys(m.vus[0]), ['facture']);
    assert.equal(m.vus[0].facture.statut, 'acceptee');
    assert.deepEqual([r.comptee, r.deja, m.comptages().length], [true, true, 1]);
    m = monter();
    r = await m.choisir(idEssai(999));
    assert.deepEqual(m.vus[0], { facture: null });
    assert.deepEqual([r.comptee, r.raison, m.comptages().length], [false, 'facture_introuvable', 0]);
  });

  test('C16 une lecture de la fiche en panne (table des lignes illisible) : jamais comptée, « un contrôle n’a pas pu être fait », aucun texte interne', async () => {
    const d = donneesDeBase();
    const b = fausseBase({
      donnees: d, fonctions: [...FONCTIONS_ASSISTANT, ...FONCTIONS_145], colonnesEnPlus: { v_factures_points_acquittes: ['facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id'] },
      panne: (sql) => {
        if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
        if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
        if (sql === SQL_FOURNISSEUR_DE_L_AGENCE || sql === SQL_SIREN_AFFICHE) return { rows: [] };
        if (/from public\."factures"/.test(sql) && !/count\(\*\)/.test(sql)) throw Object.assign(new Error('texte interne de pg'), { code: '57014' });
        return null;
      },
    });
    const assistant = serviceAssistant({ base: b });
    const porte = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG_ASSISTANT, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true,
      controlesFacture: { contexte: (...a) => assistant.s.contexteComptage(...a), lireIdentite: async () => ({}) } });
    const r = await porte.executer({ voie: 'navigateur', email: EMAIL }, { action: 'choisir_agence_facture', facture_id: F1, agence_id: AG_ACTIVE });
    assert.deepEqual([r.comptee, r.raison, r.message], [false, 'controle_non_fait', MESSAGE_CONTROLE_NON_FAIT]);
    assert.ok(!b.journal.some((j) => /"factures_compter"/.test(j.sql)));
    assert.doesNotMatch(JSON.stringify(r), /texte interne/);
  });
});

describe('C17 choisir_agence_facture (la porte)', () => {
  test('C17 FS-9 les listes : une personne, faisable à blanc, fermée à n8n ; la vue du comptage : l’écran la lit ; n8n jamais ; porte seulement côté écran', () => {
    for (const a of ['choisir_agence_facture', 'compter_essai']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    for (const f of ['factures_compter', 'assignations_ouvertes', 'sans_validation_actif']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    assert.ok(LECTURES_INTERDITES_N8N.includes('v_factures_comptage'));
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_comptage'), 'A4 : la fiche lit « compte depuis le … »');
    assert.ok(LECTURES_ASSISTANT.includes('v_factures_comptage'), 'PR B2 : lue par l’assistant, interrupteur allumé seulement');
    assert.equal(ACTIONS_PAR_LA_PORTE.choisir_agence, 'choisir_agence_facture');
    assert.equal(ACTIONS_PAR_LA_PORTE.compter_essai, 'compter_essai');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('choisir_agence') && ACTIONS_PORTE_SEULEMENT.includes('compter_essai'));
    // La phrase de la règle d'ordre : la même pour affecter et pour une case.
    assert.deepEqual(REFUS_AFFECTATION.controles_d_abord, [409, MESSAGES_CASES.controles_d_abord]);
    assert.match(MESSAGES_CASES.controles_d_abord, /^D’abord les contrôles/);
    const e = traduireErreurAchats(Object.assign(new Error('pg'), { code: 'P0001', detail: 'controles_d_abord' }), 'affecter_facture');
    assert.deepEqual([e.statut, e.code, e.message], [409, 'controles_d_abord', MESSAGES_CASES.controles_d_abord]);
  });

  test('C17 contrôles pas verts : refus avec la liste des points, rien d’écrit', async () => {
    for (const id of ['a3', 'a14']) {
      const b = base();
      const r = await service(b, { contexte: contexteDe(id) }).executer(ECRAN, CHOISIR);
      assert.equal(r.ok, true);
      assert.deepEqual([r.comptee, r.deja, r.raison], [false, false, 'controles'], id);
      assert.ok(r.points.length >= 1 && r.points.every((p) => ['orange', 'rouge'].includes(p.niveau) && typeof p.message === 'string' && p.message), id);
      assert.match(r.message, /D’abord les contrôles : \d+ points? à vérifier/, id);
      assert.deepEqual(r.avertissements, []);
      assert.equal(b.comptages().length, 0, id);
    }
  });

  test('C17 contrôles verts : comptée avec l’agence choisie ; l’identité vient du jeton (en minuscules) ; la fiche est verrouillée AVANT le recalcul', async () => {
    for (const appelant of [ECRAN, CLAUDE]) {
      const b = base();
      const r = await service(b, { contexte: contexteDe('a12') }).executer(appelant, CHOISIR);
      assert.deepEqual(r, { ok: true, comptee: true, deja: false, raison: null, points: [], avertissements: [] });
      const [appel] = b.comptages();
      assert.match(appel.sql, /"p_facture_id" => \$1::uuid, "p_etablissement_id" => \$2::uuid, "p_qui" => \$3::text/);
      assert.deepEqual(appel.valeurs, [F, AG, 'personne@exemple.test']);
      const s = b.sqls();
      assert.ok(s.indexOf(SQL_INTERRUPTEUR) < s.indexOf(SQL_VERROU_FICHE) && s.indexOf(SQL_VERROU_FICHE) < s.indexOf(SQL_POINTS_ACQUITTES) && s.indexOf(SQL_POINTS_ACQUITTES) < s.indexOf(appel.sql));
      assert.equal(s[0], 'begin');
      assert.equal(s.at(-1), 'commit');
    }
  });

  test('C17 une personne glissée dans la demande est refusée (400) sans ouvrir la base ; sans e-mail : refusé ; n8n refusé AVANT la base', async () => {
    for (const intrus of [{ p_qui: 'autre@exemple.test' }, { qui: 'autre@exemple.test' }, { decide_par: 'autre@exemple.test' }, { par_ou: 'ecran' }, { etablissement_id: AG }]) {
      const b = base();
      const e = await refus(service(b, { contexte: contexteDe('a12') }).executer(ECRAN, { ...CHOISIR, ...intrus }));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(intrus));
      assert.equal(b.ouvertures.n, 0);
    }
    for (const mauvais of [{ ...CHOISIR, agence_id: null }, { ...CHOISIR, agence_id: 'x' }, { action: 'choisir_agence_facture', facture_id: F }, { ...CHOISIR, facture_id: 'x' }]) {
      const b = base();
      const e = await refus(service(b, { contexte: contexteDe('a12') }).executer(ECRAN, mauvais));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [400, 'demande_invalide', 0]);
    }
    let b = base();
    let e = await refus(service(b, { contexte: contexteDe('a12') }).executer({ voie: 'navigateur' }, CHOISIR));
    assert.deepEqual([e.statut, e.code, b.ouvertures.n], [403, 'acces_refuse', 0]);
    b = base();
    e = await refus(service(b, { contexte: contexteDe('a12') }).executer(N8N, CHOISIR));
    assert.deepEqual([e.statut, e.code, b.ouvertures.n], [403, 'personne_obligatoire', 0]);
  });

  test('C17 base sans 145 (ou sans 142) : « pas encore installé » ; serveur sans le recalcul branché : « pas encore branché », avant la base', async () => {
    for (const options of [{ installe: false }, { sans142: true }]) {
      const b = base(options);
      const e = await refus(service(b, { contexte: contexteDe('a12') }).executer(ECRAN, CHOISIR));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_COMPTAGE_PAS_INSTALLE]);
      assert.equal(b.comptages().length, 0);
      assert.ok(!b.sqls().includes(SQL_INTERRUPTEUR), 'aucune requête sur une base sans 145');
    }
    for (const action of [CHOISIR, { action: 'compter_essai' }]) {
      const b = base();
      const e = await refus(service(b, { sansControles: true }).executer({ voie: 'navigateur', email: TITULAIRE }, action));
      assert.deepEqual([e.statut, e.code, e.message, b.ouvertures.n], [503, 'pas_branche', MESSAGE_COMPTAGE_PAS_BRANCHE, 0]);
    }
  });

  test('C17 interrupteur éteint : « pas en service », rien n’est lu ni écrit ; refus nommés de la base : une phrase chacun, jamais un code inconnu brut', async () => {
    const b = base({ allume: false });
    let appele = 0;
    const r = await service(b, { contexte: async () => { appele += 1; return contexteDe('a12')(); } }).executer(ECRAN, CHOISIR);
    assert.deepEqual([r.comptee, r.raison, r.message, appele, b.comptages().length], [false, 'pas_allume', MESSAGES_PAS_COMPTEE.pas_allume, 0, 0]);
    assert.ok(!b.sqls().includes(SQL_VERROU_FICHE));
    for (const raison of ['agence_introuvable', 'agence_inactive', 'agence_a_choisir', 'doublon_meme_numero', 'iban_faux_ailleurs_non_acquitte', 'ligne_sans_designation', 'voie_refusee', 'personne_obligatoire']) {
      const bb = base({ rendu: { comptee: false, deja: false, raison } });
      const rr = await service(bb, { contexte: contexteDe('a12') }).executer(ECRAN, CHOISIR);
      assert.deepEqual([rr.comptee, rr.raison, rr.message], [false, raison, MESSAGES_PAS_COMPTEE[raison]], raison);
      assert.ok(rr.message && !rr.message.includes(raison), raison);
    }
    // Une réponse inattendue de la base : jamais « comptée », jamais une valeur inconnue rendue.
    assert.deepEqual(reponseComptage(null), { ok: true, comptee: false, deja: false, raison: 'controle_non_fait', points: [], avertissements: [], message: MESSAGE_CONTROLE_NON_FAIT });
    const etrange = reponseComptage({ comptee: 'oui', raison: 'DROP TABLE', points: [{ code: 'x y', message: 'm' }, { code: 'totaux', niveau: 'violet', message: ' un point ' }], secret: 'x' });
    assert.deepEqual(etrange, { ok: true, comptee: false, deja: false, raison: 'controle_non_fait', points: [{ code: 'totaux', niveau: 'orange', message: 'un point' }], avertissements: [], message: MESSAGE_CONTROLE_NON_FAIT });
  });

  test('C17 à blanc : la même réponse, marquée, et la transaction annulée', async () => {
    const config = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
      bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'], essai_a_blanc: true }));
    const b = base();
    const s = creerServiceAchatsBase({ lireConfiguration: async () => config, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, comptesEssai: [TITULAIRE],
      controlesFacture: { contexte: contexteDe('a12'), lireIdentite: async () => ({}) } });
    const r = await s.executer({ voie: 'navigateur', email: TITULAIRE, aBlanc: true }, CHOISIR);
    assert.deepEqual([r.comptee, r.a_blanc], [true, true]);
    assert.equal(b.sqls().at(-1), 'rollback');
  });
});

describe('C18 écran périmé ou appel fabriqué : accepter n’existe plus, rouvrir est refusé quand l’interrupteur est allumé', () => {
  const ACCEPTER = { action: 'accepter_facture', facture_id: F, etablissement_id: AG, alertes: [] };
  const ROUVRIR = { action: 'rouvrir_facture', facture_id: F, motif: 'Erreur de saisie' };
  test('C18 allumé : rouvrir_facture → reouverture_retiree ; rien d’écrit', async () => {
    for (const appelant of [ECRAN, CLAUDE]) {
      const b = base({ allume: true });
      const notes = [];
      const e = await refus(service(b, { notes }).executer(appelant, ROUVRIR));
      assert.deepEqual([e?.statut, e?.code, e?.message], [409, 'reouverture_retiree', MESSAGE_REOUVERTURE_RETIREE]);
      assert.equal(b.anciens().length, 0, 'la fonction de la base n’est jamais appelée');
      assert.equal(b.sqls().at(-1), 'rollback');
      assert.deepEqual([notes.at(-1).statut, notes.at(-1).code], ['refus', 'reouverture_retiree']);
    }
  });
  test('T29-1 (ancien C18) : accepter_facture → 404 action_inconnue, allumé, éteint, sans 145 : aucune requête, noté au journal', async () => {
    for (const etat of [{ allume: true }, { allume: false }, { installe: false }, { interrupteurEnPanne: '42883' }]) {
      for (const appelant of [ECRAN, CLAUDE]) {
        const b = base(etat);
        const notes = [];
        const e = await refus(service(b, { notes }).executer(appelant, ACCEPTER));
        assert.deepEqual([e?.statut, e?.code], [404, 'action_inconnue']);
        assert.deepEqual(b.sqls(), []);
        assert.deepEqual([notes.at(-1).statut, notes.at(-1).code], ['refus', 'action_inconnue']);
      }
    }
  });
  test('C18 éteint : rouvrir marche comme aujourd’hui ; base sans 145 : aucune requête de plus', async () => {
    for (const demande of [ROUVRIR]) {
      let b = base({ allume: false });
      assert.deepEqual(await service(b).executer(ECRAN, demande), { ok: true });
      assert.equal(b.anciens().length, 1);
      assert.ok(b.sqls().includes(SQL_INTERRUPTEUR));
      b = base({ installe: false });
      assert.deepEqual(await service(b).executer(ECRAN, demande), { ok: true });
      assert.equal(b.anciens().length, 1);
      assert.ok(!b.sqls().includes(SQL_INTERRUPTEUR), 'base sans 145 : l’interrupteur n’est pas interrogé');
    }
  });
  test('C18 juste après le retour arrière (fonction encore dans le catalogue gardé en mémoire, absente de la base) : éteint, sans erreur ; rouvrir marche', async () => {
    for (const demande of [ROUVRIR]) {
      const b = base({ interrupteurEnPanne: '42883' });
      assert.deepEqual(await service(b).executer(ECRAN, demande), { ok: true });
      assert.equal(b.anciens().length, 1, 'l’ancien geste est bien fait');
      const s = b.sqls();
      const i = s.indexOf(SQL_INTERRUPTEUR);
      // La lecture est sous un point de reprise, annulé AVANT l'ancien geste : la transaction n'est pas cassée.
      assert.deepEqual(s.slice(i - 1, i + 3), [`savepoint ${POINT_INTERRUPTEUR}`, SQL_INTERRUPTEUR, `rollback to savepoint ${POINT_INTERRUPTEUR}`, `release savepoint ${POINT_INTERRUPTEUR}`]);
      assert.ok(s.indexOf(`rollback to savepoint ${POINT_INTERRUPTEUR}`) < s.indexOf(b.anciens()[0].sql));
      assert.equal(s.at(-1), 'commit');
    }
    // « Choisir l'agence » dans le même état : « pas en service », rien d'écrit, aucune erreur.
    const b = base({ interrupteurEnPanne: '42883' });
    const r = await service(b, { contexte: contexteDe('a12') }).executer(ECRAN, CHOISIR);
    assert.deepEqual([r.comptee, r.raison, b.comptages().length], [false, 'pas_allume', 0]);
    // Une AUTRE erreur (délai dépassé) n'est pas prise pour « éteint » : elle remonte, rien n'est accepté à l'aveugle, aucun texte interne ne sort.
    const p = base({ interrupteurEnPanne: '57014' });
    const e = await refus(service(p).executer(ECRAN, ROUVRIR));
    assert.ok(e && e.statut >= 500, 'une erreur de la base, pas un succès');
    assert.doesNotMatch(`${e.message} ${JSON.stringify(e.details ?? null)}`, /texte interne/);
    assert.equal(p.anciens().length, 0);
    assert.equal(p.sqls().at(-1), 'rollback');
    // Éteint ou allumé sans panne : le point de reprise est relâché.
    const n = base({ allume: false });
    await service(n).executer(ECRAN, ROUVRIR);
    const sn = n.sqls();
    assert.deepEqual(sn.slice(sn.indexOf(SQL_INTERRUPTEUR) - 1, sn.indexOf(SQL_INTERRUPTEUR) + 2), [`savepoint ${POINT_INTERRUPTEUR}`, SQL_INTERRUPTEUR, `release savepoint ${POINT_INTERRUPTEUR}`]);
  });
  test('C18 les autres gestes ne lisent jamais l’interrupteur', async () => {
    const b = base({ allume: true });
    await refus(service(b).executer(ECRAN, { action: 'refuser_facture', facture_id: F, motif: 'Pas pour nous' }));
    assert.ok(!b.sqls().includes(SQL_INTERRUPTEUR));
  });
});

describe('C19 l’alerte « nom différent » ne bloque pas', () => {
  test('C19 nom du fournisseur lu différent de celui de l’agence : rendu dans avertissements, la facture compte quand même', async () => {
    const f = parId('a12');
    const b = base();
    const r = await service(b, { contexte: contexteDe('a12', { agence: { id: AG, fournisseur: { nom: 'Un tout autre fournisseur inventé' } } }) }).executer(ECRAN, CHOISIR);
    assert.equal(r.comptee, true);
    assert.equal(b.comptages().length, 1);
    assert.equal(r.avertissements.length, 1);
    assert.equal(r.avertissements[0].code, 'nom-fournisseur');
    assert.match(r.avertissements[0].message, /^Nom différent : /);
    // Même nom : aucun avertissement.
    const meme = await service(base(), { contexte: contexteDe('a12', { agence: { id: AG, fournisseur: { nom: f.fournisseur } } }) }).executer(ECRAN, CHOISIR);
    assert.deepEqual([meme.comptee, meme.avertissements], [true, []]);
    // Pas comptée (refus de la base) : aucun avertissement rendu.
    const non = await service(base({ rendu: { comptee: false, deja: false, raison: 'agence_inactive' } }),
      { contexte: contexteDe('a12', { agence: { id: AG, fournisseur: { nom: 'Un tout autre fournisseur inventé' } } }) }).executer(ECRAN, CHOISIR);
    assert.deepEqual([non.comptee, non.avertissements], [false, []]);
  });
});

describe('F1 (26/12/2026) une agence d’un autre fournisseur est refusée par le serveur', () => {
  test('F1 SIREN de la facture et de l’agence différents, noms différents : rien n’est compté', async () => {
    const b = base();
    const ouvrir = b.ouvrir;
    const ligne = { fournisseur: 'Fournisseur inventé A', fournisseur_siren: '987654324', etablissement_id: null, extraction: null, nom: 'Un tout autre fournisseur inventé', siren: '987654332', siret: null };
    b.ouvrir = async () => { const cx = await ouvrir(); return { ...cx, interroger: (sql, v) => (sql === SQL_FOURNISSEUR_DE_L_AGENCE ? { rows: [ligne] } : cx.interroger(sql, v)) }; };
    const r = await service(b, { contexte: contexteDe('a12') }).executer(ECRAN, CHOISIR);
    assert.deepEqual([r.comptee, r.raison, r.message], [false, 'agence_autre_fournisseur', MESSAGES_PAS_COMPTEE.agence_autre_fournisseur]);
    assert.equal(b.comptages().length, 0);
  });
});

describe('C20 compter_essai : des nombres, rien d’écrit, compte titulaire seul', () => {
  const ESSAI = { action: 'compter_essai' };
  const TIT = { voie: 'navigateur', email: TITULAIRE };
  const SIREN_A = '987654324'; // SIREN et SIRET inventés (suite 98765432…), à clé de contrôle valide : sans elle, le SIREN lu est ignoré
  const SIREN_B = '987654332';
  const SIRET_A = `${SIREN_A}00019`;
  const agence = (id, o = {}) => ({ id, fournisseur_id: 'fo-a', siret: null, ville: '', actif: true, fusionne_dans: null, ...o });
  test('C20 compte titulaire seul, écran seul, demande sans rien d’autre ; refus avant la base', async () => {
    for (const [appelant, statut] of [[ECRAN, 403], [CLAUDE, 403], [N8N, 403]]) {
      const b = base();
      const e = await refus(service(b, { calculer: async () => ({ liste: [], pastilles: {}, complete: true }) }).executer(appelant, ESSAI));
      assert.equal(e?.statut, statut, appelant.voie);
      assert.equal(b.ouvertures.n, 0);
    }
    const b = base();
    const e = await refus(service(b, { calculer: async () => ({}) }).executer(TIT, { ...ESSAI, essai: true }));
    assert.deepEqual([e.statut, e.code, b.ouvertures.n], [400, 'demande_invalide', 0]);
  });
  test('C20 cas vide : aucune facture « à traiter » : des zéros ; transaction en LECTURE SEULE ; aucune fonction d’écriture appelée', async () => {
    const b = base();
    const r = await service(b, { calculer: async () => ({ liste: [], pastilles: {}, complete: true }) }).executer(TIT, ESSAI);
    const zeros = { regle_1: 0, regle_2: 0, regle_3: 0, regle_4: 0, aucune: 0 };
    assert.deepEqual(r, { ok: true, essai: true, a_traiter: 0, passent: 0, agence: zeros, agence_parmi_passent: zeros, liste_complete: true, depot: DEPOT_ZEROS, depot_mesure: false });
    assert.equal(b.sqls()[0], 'begin read only');
    assert.equal(b.comptages().length + b.anciens().length, 0);
    assert.ok(!b.sqls().some((s) => /\b(insert|update|delete)\b/i.test(s)));
  });
  test('C20 les nombres : à traiter, combien passent, agence par chacune des règles 1 à 4, aucune', async () => {
    const siretA = SIRET_A;
    const fo = [{ id: 'fo-a', siren: SIREN_A }, { id: 'fo-b', siren: SIREN_B }];
    const agences = [agence('ag-siret', { siret: siretA, ville: 'Villeneuve' }), agence('ag-ville', { ville: 'Bourgneuf' }), agence('ag-seule', { fournisseur_id: 'fo-b' })];
    const x = (siret, adresse, siren = SIREN_A) => ({ fournisseur: { siren, siret, adresse } });
    const liste = [
      { id: 'f1', statut: 'a_valider', fournisseur_siren: SIREN_A, extraction: x(siretA, null) }, // règle 1 : le SIRET lu
      { id: 'f2', statut: 'a_valider', fournisseur_siren: SIREN_A, extraction: x(null, '1 rue Inventée, 00000 Bourgneuf') }, // règle 2 : la ville
      { id: 'f3', statut: 'a_valider', fournisseur_siren: SIREN_B, extraction: x(null, null, SIREN_B) }, // règle 3 : une seule agence
      { id: 'f4', statut: 'a_valider', fournisseur_siren: SIREN_A, extraction: x(null, null) }, // règle 4 : la dernière agence utilisée
      { id: 'f5', statut: 'a_valider', fournisseur_siren: null, extraction: { fournisseur: {} } }, // aucune
      { id: 'h1', statut: 'acceptee', fournisseur_siren: SIREN_A, etablissement_id: 'ag-ville', date_decision: '2026-12-01T10:00:00Z' },
      { id: 'r1', statut: 'refusee', fournisseur_siren: SIREN_A },
    ];
    const pastilles = { f1: { niveau: 'ok' }, f2: { niveau: 'danger' }, f3: { niveau: 'ok' }, f4: { niveau: 'neutre' }, f5: { niveau: 'ok' } };
    const b = base({ agences, fournisseurs: fo });
    const notes = [];
    const r = await service(b, { notes, calculer: async () => ({ liste, pastilles, complete: true }) }).executer(TIT, ESSAI);
    assert.deepEqual(r, { ok: true, essai: true, a_traiter: 5, passent: 3,
      agence: { regle_1: 1, regle_2: 1, regle_3: 1, regle_4: 1, aucune: 1 }, agence_parmi_passent: { regle_1: 1, regle_2: 0, regle_3: 1, regle_4: 0, aucune: 1 }, liste_complete: true, depot: DEPOT_ZEROS, depot_mesure: false });
    // Des nombres seulement : aucun identifiant, aucun nom, aucun SIREN dans la réponse.
    assert.doesNotMatch(JSON.stringify(r), /f1|ag-|fo-|9876|Bourgneuf/);
    // Liste incomplète : la règle 4 n'est pas devinée.
    const r2 = await service(base({ agences, fournisseurs: fo }), { calculer: async () => ({ liste, pastilles, complete: false }) }).executer(TIT, ESSAI);
    assert.deepEqual([r2.agence.regle_4, r2.agence.aucune, r2.liste_complete], [0, 2, false]);
    // C21 : le journal de l'essai : action, statut, code, durée et nombres.
    const n = notes.at(-1);
    assert.deepEqual([n.action, n.statut, n.code, n.a_traiter, n.passent, n.agence_regle_1, n.agence_aucune], ['compter_essai', 'ok', 'essai', 5, 3, 1, 1]);
  });
  test('AD3-11 essai chiffré avec la règle dépôt : des nombres par raison, rien d’écrit, les nombres d’avant inchangés, agences lues sans code postal avant 149', async () => {
    const UUID = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
    const FO = '00000000-0000-4000-8000-0000000000fa';
    const ag = [{ id: UUID(101), fournisseur_id: FO, siret: SIRET_A, ville: 'Ville A', code_postal: null, actif: true, fusionne_dans: null, fournisseur_siren: SIREN_A },
      { id: UUID(102), fournisseur_id: FO, siret: null, ville: 'Ville B', code_postal: null, actif: true, fusionne_dans: null, fournisseur_siren: SIREN_A }];
    const ex = (depot, fournisseur = {}) => ({ ...(depot === undefined ? {} : { depot }), fournisseur: { siret: null, siren: null, adresse: null, ...fournisseur } });
    const candidats = [
      { facture_id: UUID(1), fournisseur_id: FO, depot_cherche: true, extraction: ex({ code_postal: '04000', ville: 'VILLE A', adresse: null }) },
      { facture_id: UUID(2), fournisseur_id: FO, depot_cherche: true, extraction: ex({ code_postal: '04999', ville: 'Ville E', adresse: null }) },
      { facture_id: UUID(3), fournisseur_id: FO, depot_cherche: true, extraction: ex(null, { siret: SIRET_A }) },
      { facture_id: UUID(4), fournisseur_id: null, depot_cherche: true, extraction: ex(null) },
      { facture_id: UUID(5), fournisseur_id: FO, depot_cherche: false, extraction: ex(undefined) },
    ];
    const reponsesDepot = { [SQL_DEPOT_MESURABLE]: [{ ok: true }], [SQL_CODE_POSTAL_AGENCE]: [{ oui: false }], [SQL_CANDIDATS_ESSAI]: candidats, [sqlAgences(false)]: ag, [SQL_DEPOTS_PAR_SIRET]: [] };
    const b = base({ reponsesDepot });
    const notes = [];
    const r = await service(b, { notes, calculer: async () => ({ liste: [], pastilles: {}, complete: true }) }).executer(TIT, ESSAI);
    assert.deepEqual(r.depot, { ...DEPOT_ZEROS, depot_une_agence: 1, depot_sans_agence: 1, siret_secours: 1, fournisseur_sans_agence: 1, sans_depot_lu: 1 });
    assert.equal(r.depot_mesure, true);
    // Les nombres d'avant ne changent pas ; rien d'écrit, transaction en lecture seule ; la lecture des agences sans la colonne code_postal (149 absente).
    assert.deepEqual([r.a_traiter, r.passent, r.agence.aucune], [0, 0, 0]);
    assert.equal(b.sqls()[0], 'begin read only');
    assert.ok(!b.sqls().some((s) => /\b(insert|update|delete)\b/i.test(s) || /proposer_agence_facture/.test(s)));
    assert.ok(b.sqls().includes(sqlAgences(false)) && !b.sqls().includes(sqlAgences(true)));
    assert.doesNotMatch(JSON.stringify(r), /Ville|0000-4000/);
    // Le journal : les nombres par raison, des entiers seulement.
    const n = notes.at(-1);
    assert.deepEqual([n.depot_depot_une_agence, n.depot_sans_depot_lu, n.depot_siret_plusieurs_villes], [1, 1, 0]);
    for (const k of CLES_ESSAI_DEPOT) assert.ok(NOMBRES_JOURNAL.includes(`depot_${k}`), k);
    const ligne = JSON.parse(ligneDeJournalAchatsBase(n));
    assert.equal(ligne.depot_depot_une_agence, 1);
    // Une réponse mal formée ne sort jamais telle quelle (liste blanche d'entiers).
    assert.deepEqual(reponseEssaiComptage({ depot: { depot_une_agence: 2, intrus: 3, siret_secours: -1 }, depot_mesure: 'oui' }).depot, { ...DEPOT_ZEROS, depot_une_agence: 2 });
    // Relecture du 22/12 : une lecture du dépôt en échec (ou plus de 10 s) ne fait pas tomber l'essai : depot_mesure faux, zéros, les autres nombres restent.
    const casse = base({ reponsesDepot: { ...reponsesDepot, [SQL_CANDIDATS_ESSAI]: () => { throw new Error('texte interne'); } } });
    const r2 = await service(casse, { calculer: async () => ({ liste: [], pastilles: {}, complete: true }) }).executer(TIT, ESSAI);
    assert.deepEqual([r2.ok, r2.depot_mesure, r2.depot, r2.a_traiter, r2.liste_complete], [true, false, DEPOT_ZEROS, 0, true]);
    assert.ok(casse.sqls().includes('rollback to savepoint ad3_essai_depot'));
  });
  test('C20 regleAgence : la règle de l’écran (preselectionAgence), jamais recopiée', () => {
    const siret = SIRET_A;
    const a1 = { id: 'a1', siret, ville: 'Villeneuve', actif: true, fusionne_dans: null, fournisseur: { siren: SIREN_A } };
    const a2 = { id: 'a2', siret: null, ville: 'Bourgneuf', actif: true, fusionne_dans: null, fournisseur: { siren: SIREN_A } };
    const x = (s, adresse) => ({ fournisseur: { siren: SIREN_A, siret: s, adresse } });
    assert.equal(regleAgence(x(siret, null), [a1, a2], null), 'regle_1');
    assert.equal(regleAgence(x(null, '1 rue Inventée, 00000 Bourgneuf'), [a1, a2], null), 'regle_2');
    assert.equal(regleAgence(x(null, '1 rue Inventée, 00000 Bourgneuf'), [a2], null), 'regle_2', 'la ville passe avant « une seule agence »');
    assert.equal(regleAgence(x(null, null), [a2], null), 'regle_3');
    assert.equal(regleAgence(x(null, null), [a1, a2], [{ statut: 'acceptee', etablissement_id: 'a2', date_decision: '2026-12-01' }]), 'regle_4');
    assert.equal(regleAgence(x(null, null), [a1, a2], null), 'aucune');
    assert.equal(regleAgence(x(null, null), [a1, a2], []), 'aucune');
    // AG1a AG-11 : un SIRET lu à la clé fausse (dernier chiffre décalé), une seule agence au SIRET différent : règle 3, et non « aucune ».
    const faux = siret.slice(0, 13) + String((+siret[13] + 1) % 10);
    assert.equal(regleAgence({ fournisseur: { siret: faux, siren: null, adresse: null } }, [a1], null), 'regle_3');
    // AG-C : le dépôt lu dans une autre ville que l'agence trouvée : « aucune », comme à l'écran ; dans sa ville : la règle.
    const depot = (ville) => ({ ...x(siret, null), depot: { adresse: null, code_postal: '99200', ville } });
    assert.equal(regleAgence(depot('Val-des-Essais'), [a1], null), 'aucune');
    assert.equal(regleAgence(depot('Villeneuve'), [a1], null), 'regle_1');
    assert.equal(regleAgence({ fournisseur: {} }, [a1, a2], []), 'aucune');
    assert.equal(regleAgence(null, [], null), 'aucune');
  });
  test('C20 cas d’erreur : une lecture en échec arrête tout (aucun nombre d’après des données partielles) ; base sans 145 : « pas encore installé »', async () => {
    let b = base();
    let e = await refus(service(b, { calculer: async () => { throw new ErreurLecturePartielle('analyses'); } }).executer(TIT, ESSAI));
    assert.deepEqual([e.statut, e.code, e.message], [503, 'lecture_partielle', MESSAGE_ESSAI_LECTURE_PARTIELLE]);
    b = base();
    e = await refus(service(b, { calculer: async () => { throw new Error('texte interne'); } }).executer(TIT, ESSAI));
    assert.deepEqual([e.statut, e.code], [503, 'lecture_partielle']);
    b = base({ installe: false });
    e = await refus(service(b, { calculer: async () => ({ liste: [], pastilles: {}, complete: true }) }).executer(TIT, ESSAI));
    assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_COMPTAGE_PAS_INSTALLE]);
    // Une réponse mal formée ne sort jamais telle quelle.
    assert.deepEqual(reponseEssaiComptage({ a_traiter: -1, passent: 'x', agence: { regle_1: 2.5, intrus: 9 }, liste_complete: 'oui', nom: 'x' }),
      { ok: true, essai: true, a_traiter: 0, passent: 0, agence: { regle_1: 0, regle_2: 0, regle_3: 0, regle_4: 0, aucune: 0 },
        agence_parmi_passent: { regle_1: 0, regle_2: 0, regle_3: 0, regle_4: 0, aucune: 0 }, liste_complete: false, depot: DEPOT_ZEROS, depot_mesure: false });
  });
});

describe('C21 le journal du serveur', () => {
  test('C21 action, statut, code, durée, nombres ; jamais un nom, un montant, un numéro ni un e-mail', async () => {
    const notes = [];
    const f = parId('a12');
    await service(base(), { notes, contexte: contexteDe('a12', { agence: { id: AG, fournisseur: { nom: 'Un tout autre fournisseur inventé' } } }) }).executer(ECRAN, CHOISIR);
    await service(base(), { notes, contexte: contexteDe('a3') }).executer(ECRAN, CHOISIR);
    await service(base({ rendu: { comptee: true, deja: true, raison: null } }), { notes, contexte: async () => ({ facture: { ...f, statut: 'acceptee' } }) }).executer(ECRAN, CHOISIR);
    await refus(service(base(), { notes, contexte: contexteDe('a12') }).executer(N8N, CHOISIR));
    assert.deepEqual(notes.map((n) => [n.statut, n.code]), [['ok', 'comptee'], ['refus', 'controles'], ['ok', 'deja_comptee'], ['refus', 'personne_obligatoire']]);
    assert.equal(notes[0].avertissements, 1);
    assert.ok(notes[1].points >= 1);
    for (const n of notes) {
      assert.equal(n.action, 'choisir_agence_facture');
      assert.ok(Object.keys(n).every((k) => ['action', 'statut', 'code', 'dureeMs', ...NOMBRES_JOURNAL].includes(k)), JSON.stringify(Object.keys(n)));
      assert.ok(Object.entries(n).every(([k, v]) => ['action', 'statut', 'code'].includes(k) ? typeof v === 'string' : Number.isSafeInteger(v)), JSON.stringify(n));
      const ligne = ligneDeJournalAchatsBase(n);
      for (const interdit of [f.fournisseur, String(f.numero), 'exemple.test', F, AG, 'inventé', String(f.montant_ttc)]) assert.ok(!ligne.includes(interdit), `${interdit} dans ${ligne}`);
    }
    // La ligne du journal : liste blanche (un champ inconnu, un nombre hors liste ou un texte à la place d'un nombre ne sortent pas).
    const ligne = JSON.parse(ligneDeJournalAchatsBase({ action: 'compter_essai', statut: 'ok', code: 'essai', dureeMs: 12, a_traiter: 5, passent: 3, agence_regle_1: 1, fournisseur: 'x', montant: 100, points: 'deux' }));
    assert.deepEqual(ligne, { severity: 'INFO', message: 'achatsbase', action: 'compter_essai', statut: 'ok', code: 'essai', dureeMs: 12, a_traiter: 5, passent: 3, agence_regle_1: 1 });
  });
});
