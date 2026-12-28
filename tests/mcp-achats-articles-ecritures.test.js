// C5-2 (16/12/2026) : neuf ÉCRITURES des articles des Achats par l'assistant (rapprocher, changer un contenu, accepter ou refuser une suggestion, oublier un refus, sortir,
// défaire, renommer, sans équivalent). Une porte par action (les mêmes que l'écran des Articles), voie de l'assistant ; garde-fou des prix ×5 ; jamais « coefficient ».
// Faux `pg` en mémoire (tests/_achats-essai.js) : les fonctions de la base des articles sont SERVIES par ce fichier (lignes de catalogue de tests/base-porte-action.test.js).
// Jeu inventé, adresses en exemple.test, aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS, MESSAGE_ACHATS_PAS_BRANCHES, lire_article_interne_achat, lire_reglages_ia, lister_articles_achat, lancer_suggestions_articles_achat,
  rapprocher_articles_achat, changer_contenu_article_achat, accepter_suggestion_achat, refuser_suggestion_achat, oublier_refus_achat, sortir_article_achat,
  defaire_article_interne_achat, renommer_article_interne_achat, marquer_sans_equivalent_achat, noter_article_interne_achat, changer_unite_article_interne_achat,
} from '../functions/src/mcp/outils/achats.js';
import { annotationsDe, outilsAutorises, OUTILS } from '../functions/src/mcp/outils/index.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import { ACTIONS_ACHATSBASE, MESSAGE_UNITE_LIEE_VENTE, MESSAGE_NOTES_PAS_INSTALLE, MESSAGE_PERSONNE } from '../functions/src/base/achats-base.js';
import { AVERTISSEMENT, MESSAGE_ACCES_REFUSE } from '../functions/src/base/assistant-achats.js';
import { MESSAGES_ECRITURES, NOTE_VOCABULAIRE_PORTE } from '../functions/src/base/assistant-articles-ecritures.js';
import { normaliserTexte } from '../functions/src/base/devis-base.js';
import { normaliserNom } from '../js/modules/achatsarticles/logique.js';
import { service, fausseBase, donneesDeBase, EMAIL, INTRUS, FONCTIONS, COLONNES_VUE_TEST, id } from './_achats-essai.js';

// ————— le jeu —————
const FA = id(5001), FB = id(5002);
const R1 = id(5101), R2 = id(5102), R3 = id(5103), R4 = id(5104), R_NEUF = id(5199);
const A1 = id(5201), A2 = id(5202), A3 = id(5203), A4 = id(5204), A5 = id(5205), A6 = id(5206), A7 = id(5207), A8 = id(5208), A9 = id(5209);
const INCONNU = id(5998);
const NOTE_ID = id(5197);
const fac = (n, x = {}) => ({ id: id(5400 + n), fournisseur: 'Négoce A', numero: `FA-${n}`, date_facture: '2026-11-01', montant_ht: 100, montant_ttc: 120, statut: 'acceptee', archivee_le: null,
  type_document: 'facture', chantier_id: null, created_at: '2026-11-01T10:00:00Z', ...x });
const ligne = (n, article, x = {}) => ({ id: id(5500 + n), facture_id: id(5400 + n), article_fournisseur_id: article, position: 1, designation: 'Ligne essai', quantite: 1, unite: 'u',
  prix_unitaire_ht: 100, montant_ht: 100, taux_tva: 20, created_at: '2026-11-01T10:00:00Z', ...x });

const COLONNES = {
  articles_fournisseur: ['id', 'fournisseur_id', 'reference', 'designation', 'unite'],
  articles_reference: ['id', 'nom', 'unite_reference', 'actif'],
  rapprochements_articles: ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'],
  lignes_facture: ['article_fournisseur_id', 'created_at'],
  ...COLONNES_VUE_TEST,
};
const LISTE_UNITES = { nom: 'liste_unites', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] };
// Lignes de catalogue exactes (tests/base-porte-action.test.js) : une ligne incomplète donnerait « Demande invalide. ».
const FONCTIONS_ARTICLES = [
  { nom: 'creer_article_reference', ensemble: false, composite: false, vide: false, noms: ['p_nom', 'p_unite_reference', 'p_qui', 'p_qui_id'], modes: [], types: ['text', 'text', 'text', 'uuid'] },
  { nom: 'renommer_reference', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_nom', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  { nom: 'valider_rapprochement', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_article_reference_id', 'p_coefficient', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'refuser_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'dissocier_rapprochement', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'oublier_refus_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_article_reference_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'text', 'uuid'] },
  { nom: 'marquer_sans_equivalent', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'ajouter_note_article_reference', ensemble: false, composite: false, vide: false, noms: ['p_article_reference_id', 'p_texte', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  { nom: 'changer_unite_reference', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_unite', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  { nom: 'defaire_groupe', ensemble: false, composite: false, vide: true, noms: ['p_article_reference_id', 'p_article_fournisseur_ids', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid[]', 'text', 'uuid'] },
];
const NOMS_PORTES = FONCTIONS_ARTICLES.map((f) => f.nom);
const UNITES = ['u', 'kg', 'm2', 'planche'];
const lien = (article, ref, coefficient, valide = true) => ({ article_fournisseur_id: article, article_reference_id: ref, coefficient, valide_le: valide ? '2026-11-02T10:00:00Z' : null,
  valide_par: valide ? 'achats@exemple.test' : null, suggere_par_ia: !valide });

function jeu() {
  const d = donneesDeBase();
  d.fournisseurs = [{ id: FA, siren: '111111111', nom: 'Négoce A', statut: 'actif' }, { id: FB, siren: '222222222', nom: 'Négoce B', statut: 'actif' }];
  d.articles_fournisseur = [
    { id: A1, fournisseur_id: FA, reference: 'S04-25', designation: 'Sable 0/4 en sac 25 kg', unite: 'sac' },
    { id: A2, fournisseur_id: FB, reference: 'S04-V', designation: 'Sable 0/4 vrac', unite: 'kg' },
    { id: A3, fournisseur_id: FA, reference: 'S04-BB', designation: 'Sable 0/4 big bag 1 t', unite: 'u' },
    { id: A4, fournisseur_id: FA, reference: 'TP165', designation: 'Tuile plate 165', unite: 'u' },
    { id: A5, fournisseur_id: FB, reference: 'TP165R', designation: 'Tuile plate 165 rouge', unite: 'u' },
    { id: A6, fournisseur_id: FA, reference: 'CG35', designation: 'Ciment gris 35 kg', unite: 'sac' },
    { id: A7, fournisseur_id: FB, reference: 'G016', designation: 'Gravier 0/16', unite: 't' },
    { id: A8, fournisseur_id: FB, reference: null, designation: 'Chaux en sac', unite: 'sac' },
    { id: A9, fournisseur_id: FB, reference: 'CG25', designation: 'Ciment gris 25 kg', unite: 'sac' },
  ];
  d.articles_reference = [
    { id: R1, nom: 'Sable 0/4', unite_reference: 'kg', actif: true },
    { id: R2, nom: 'Tuile plate', unite_reference: 'u', actif: true },
    { id: R3, nom: 'Ciment gris', unite_reference: 'kg', actif: true },
    { id: R4, nom: 'Gravier', unite_reference: 'kg', actif: true },
  ];
  // pg rend un numeric en TEXTE : les coefficients du jeu sont des chaînes, comme en vrai.
  d.rapprochements_articles = [
    lien(A1, R1, '0.040000'),                       // validé : 100 € le sac de 25 kg → 4 € le kg
    lien(A4, R2, '1.000000', false), lien(A5, R2, '1.000000', false), // 2 suggestions, 0 validé
    lien(A6, R3, '0.028571'), lien(A9, R3, '0.040000'),
    lien(A7, R4, '0.001000', false),                // suggestion SEULE : à rapprocher
  ];
  d.factures = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => fac(n));
  d.lignes_facture = [
    ligne(1, A1, { quantite: 1, montant_ht: 100 }),     // 100 € le sac
    ligne(2, A2, { quantite: 1000, montant_ht: 4000 }),  // 4 € le kg
    ligne(3, A3, { quantite: 1, montant_ht: 3000 }),     // 3 000 € le big bag d'une tonne → 3 € le kg
    ligne(4, A4, { quantite: 10, montant_ht: 10 }),      // 1 € la tuile
    ligne(5, A5, { quantite: 10, montant_ht: 12 }),
    ligne(6, A6, { quantite: 1, montant_ht: 7 }),
    ligne(7, A9, { quantite: 1, montant_ht: 5 }),
  ];
  return d;
}

/** Une base : `rpc(nom, args)` sert les portes (rend des lignes ou lève un refus) ; `appels` garde chaque porte appelée, dans l'ordre. */
function base({ donnees = jeu(), rpc = null, unites = UNITES, sans097 = false } = {}) {
  const appels = [];
  const b = fausseBase({
    donnees, colonnesEnPlus: COLONNES, fonctions: [...FONCTIONS, LISTE_UNITES, ...FONCTIONS_ARTICLES.filter((f) => !sans097 || !['ajouter_note_article_reference', 'changer_unite_reference'].includes(f.nom))],
    panne: (sql, valeurs) => {
      if (sql.includes('"liste_unites"')) { if (unites instanceof Error) throw unites; return { rows: [{ valeur: unites }] }; }
      const m = sql.match(/^select (?:\* from )?public\."(\w+)"\((.*)\)/s);
      if (!m || !NOMS_PORTES.includes(m[1])) return null;
      const args = Object.fromEntries([...m[2].matchAll(/"(\w+)" => \$(\d+)/g)].map(([, k, n]) => [k, valeurs[Number(n) - 1]]));
      appels.push({ nom: m[1], args });
      if (rpc) { const r = rpc(m[1], args); if (r) return r; }
      if (m[1] === 'creer_article_reference') return { rows: [{ valeur: R_NEUF }] };
      if (m[1] === 'marquer_sans_equivalent') return { rows: [{ valeur: id(5198) }] };
      if (m[1] === 'ajouter_note_article_reference') return { rows: [{ valeur: NOTE_ID }] };
      return { rows: [] };
    },
  });
  b.appels = appels;
  return b;
}
const refusBase = (detail) => Object.assign(new Error(`refus (${detail})`), { code: 'P0001', detail });
const ctx = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const neuf = () => { const b = base(); return { b, ...service({ base: b }) }; };

const ONZE = [rapprocher_articles_achat, changer_contenu_article_achat, accepter_suggestion_achat, refuser_suggestion_achat, oublier_refus_achat, sortir_article_achat,
  defaire_article_interne_achat, renommer_article_interne_achat, marquer_sans_equivalent_achat, noter_article_interne_achat, changer_unite_article_interne_achat];
/** Des arguments qui réussissent, et la ou les portes attendues (E5). */
const CAS = {
  rapprocher_articles_achat: [{ articles: [{ articleFournisseurId: A2, contenu: 1 }], articleInterneId: R1 }, ['valider_rapprochement']],
  changer_contenu_article_achat: [{ articleFournisseurId: A1, contenu: 25 }, ['valider_rapprochement']],
  accepter_suggestion_achat: [{ articleFournisseurId: A4 }, ['valider_rapprochement']],
  refuser_suggestion_achat: [{ articleFournisseurId: A4, confirmeLesDeux: true }, ['refuser_suggestion', 'refuser_suggestion']],
  oublier_refus_achat: [{ articleFournisseurId: A8, articleInterneId: R1 }, ['oublier_refus_suggestion']],
  sortir_article_achat: [{ articleFournisseurId: A6 }, ['dissocier_rapprochement']],
  defaire_article_interne_achat: [{ articleInterneId: R3, articleFournisseurIds: [A6, A9] }, ['defaire_groupe']],
  renommer_article_interne_achat: [{ articleInterneId: R1, nom: 'Sable 0/4 lavé' }, ['renommer_reference']],
  marquer_sans_equivalent_achat: [{ articleFournisseurId: A8 }, ['marquer_sans_equivalent']],
  noter_article_interne_achat: [{ articleInterneId: R1, texte: '0,6 = 60 blocs (hypothèse)' }, ['ajouter_note_article_reference']],
  changer_unite_article_interne_achat: [{ articleInterneId: R1, unite: 'm2' }, ['changer_unite_reference']],
};
const METHODES = {
  rapprocher_articles_achat: 'rapprocherArticlesAchat', changer_contenu_article_achat: 'changerContenuArticleAchat', accepter_suggestion_achat: 'accepterSuggestionAchat',
  refuser_suggestion_achat: 'refuserSuggestionAchat', oublier_refus_achat: 'oublierRefusAchat', sortir_article_achat: 'sortirArticleAchat',
  defaire_article_interne_achat: 'defaireArticleInterneAchat', renommer_article_interne_achat: 'renommerArticleInterneAchat', marquer_sans_equivalent_achat: 'marquerSansEquivalentAchat',
  noter_article_interne_achat: 'noterArticleInterneAchat', changer_unite_article_interne_achat: 'changerUniteArticleInterneAchat',
};
/** Réglages de la transaction qui a appelé `fonction` : [espace, utilisateur, …, par où]. */
const reglagesDe = (b, fonction) => {
  const i = b.journal.findIndex((j) => j.sql.includes(`"${fonction}"`));
  return b.journal.slice(0, i).reverse().find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs;
};
/** Toutes les clés et tous les textes d'un JSON (récursif). */
const textes = (v, acc = []) => { if (Array.isArray(v)) v.forEach((x) => textes(x, acc)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.push(k); textes(x, acc); } else if (typeof v === 'string') acc.push(v); return acc; };
const valides = (b) => b.appels.filter((a) => a.nom === 'valider_rapprochement');

describe('C5-2 : l’assistant enregistre les rapprochements d’articles', () => {
  test('E1 onze outils après lire_article_interne_achat, avant lire_reglages_ia ; stricts ; profils d’écriture ; annotés en écriture', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(lire_article_interne_achat);
    assert.equal(OUTILS_ACHATS[i - 3], lancer_suggestions_articles_achat);
    assert.deepEqual(OUTILS_ACHATS.slice(i + 1, i + 12), ONZE);
    assert.equal(OUTILS_ACHATS[i + 12], lire_reglages_ia);
    assert.equal(OUTILS_ACHATS[i + 10], noter_article_interne_achat, 'C5-3 : juste après marquer_sans_equivalent_achat');
    assert.equal(OUTILS_ACHATS[i + 9], marquer_sans_equivalent_achat);
    for (const o of ONZE) {
      assert.equal(o.stricte, true, o.nom);
      assert.deepEqual([...o.profils], [...PROFILS_ECRITURE_ACHATS], o.nom);
      assert.equal(annotationsDe(o).readOnlyHint, false, o.nom);
      const [bons] = CAS[o.nom];
      assert.equal(z.strictObject(o.schema).safeParse(bons).success, true, o.nom);
      for (const intrus of ['email', 'voie', 'espace', 'coefficient']) assert.equal(z.strictObject(o.schema).safeParse({ ...bons, [intrus]: 'x' }).success, false, `${o.nom} ${intrus}`);
    }
    const schema = z.strictObject(rapprocher_articles_achat.schema);
    assert.equal(schema.safeParse({ articles: [{ articleFournisseurId: A2, contenu: 1, coefficient: 0.5 }], articleInterneId: R1 }).success, false, 'un élément strict lui aussi');
    assert.equal(schema.safeParse({ articles: [], articleInterneId: R1 }).success, false, 'au moins 1');
    assert.equal(schema.safeParse({ articles: Array.from({ length: 21 }, (_, k) => ({ articleFournisseurId: id(6000 + k), contenu: 1 })), articleInterneId: R1 }).success, false, '21 articles');
    assert.equal(schema.safeParse({ articles: [{ articleFournisseurId: A2, contenu: 0 }], articleInterneId: R1 }).success, false, 'contenu 0');
    assert.equal(schema.safeParse({ articles: [{ articleFournisseurId: A2, contenu: 2_000_000 }], articleInterneId: R1 }).success, false, 'contenu 2 000 000');
    assert.equal(schema.safeParse({ articles: [{ articleFournisseurId: A2, contenu: 1 }], nom: 'x'.repeat(121), unite: 'kg' }).success, false, 'nom de 121');
    assert.equal(z.strictObject(defaire_article_interne_achat.schema).safeParse({ articleInterneId: R3, articleFournisseurIds: [] }).success, false);
    assert.equal(z.strictObject(sortir_article_achat.schema).safeParse({ articleFournisseurId: 'pas-un-uuid' }).success, false);
  });

  test('E2 droits : un jeton de profil lecture ne voit aucun des onze ; une maison sans achatsfactures non plus ; ecriture et complet les voient', () => {
    const noms = (brut, profil) => outilsAutorises(profil, outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'present', brut } })).map((o) => o.nom);
    for (const o of ONZE) {
      assert.ok(!noms(['achatsfactures'], 'lecture').includes(o.nom), `lecture ${o.nom}`);
      assert.ok(!noms(['devis'], 'complet').includes(o.nom), `sans achats ${o.nom}`);
      for (const p of ['ecriture', 'complet']) assert.ok(noms(['achatsfactures'], p).includes(o.nom), `${p} ${o.nom}`);
    }
  });

  test('E3 compte non autorisé, e-mail vide ou absent : « Accès à la base refusé. » sans aucune requête ; service absent : « pas branchés »', async () => {
    for (const o of ONZE) {
      const [args] = CAS[o.nom];
      for (const email of [INTRUS, '', undefined, '   ']) {
        const ouvertures = { n: 0 };
        const e = service({ base: base(), ouvertures });
        await assert.rejects(o.executer({ ...ctx(e.s, args), email }), (x) => x.message === MESSAGE_ACCES_REFUSE, `${o.nom} ${email}`);
        assert.equal(ouvertures.n, 0, o.nom);
        assert.equal(e.base.journal.length, 0, o.nom);
      }
      await assert.rejects(async () => o.executer(ctx(null, args, { achats: () => null })), { message: MESSAGE_ACHATS_PAS_BRANCHES }, o.nom);
    }
  });

  test('E4 la personne = l’e-mail de la connexion ; par où selon l’acteur ; rôle porte ; jamais la voie n8n', async () => {
    for (const [acteur, parOu] of [['claude-ai-essai', 'assistant:claude'], ['chatgpt-essai', 'assistant:chatgpt'], ['cia_essai', 'assistant'], [undefined, 'assistant']]) {
      for (const o of ONZE) {
        const [args, portes] = CAS[o.nom];
        const { b, s } = neuf();
        const r = await o.executer(ctx(s, args, { acteur }));
        assert.equal(r.ok, true, o.nom);
        const reg = reglagesDe(b, portes[0]);
        assert.deepEqual([reg[1], reg[4]], [EMAIL, parOu], `${o.nom} ${acteur}`);
        assert.ok(b.appels.every((a) => a.args.p_qui === EMAIL), o.nom);
        const i = b.journal.findIndex((j) => j.sql.includes(`"${portes[0]}"`));
        assert.equal(b.journal.slice(0, i).reverse().find((j) => j.sql.startsWith('set local role')).sql, 'set local role porte');
        assert.ok(!b.journal.some((j) => (j.valeurs ?? []).includes('n8n')), o.nom);
      }
    }
  });

  test('E5 une porte par action : la liste exacte des fonctions appelées, toutes dans ACTIONS_ACHATSBASE ; lectures préalables en lecture seule sur LECTURES_ASSISTANT', async () => {
    for (const o of ONZE) {
      const [args, portes] = CAS[o.nom];
      const { b, s } = neuf();
      await o.executer(ctx(s, args));
      assert.deepEqual(b.appels.map((a) => a.nom), portes, o.nom);
      for (const p of portes) assert.ok(ACTIONS_ACHATSBASE.includes(p), p); // chaque fonction appelée est une action de la porte, du même nom
      assert.ok(!b.sqls().some((q) => /^(insert|update|delete)/i.test(q)), o.nom);
      for (const t of b.tablesLues()) assert.ok(LECTURES_ASSISTANT.includes(t), `${o.nom} ${t}`);
      // Chaque transaction qui lit (sans écrire) est en lecture seule ; chaque porte a sa propre transaction.
      assert.equal(b.transactions.filter((t) => !t.lectureSeule).length, portes.length, o.nom);
    }
    const { b, s } = neuf();
    await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: 'Sable 0/4 lavé', unite: 'kg' }));
    assert.deepEqual(b.appels.map((a) => a.nom), ['creer_article_reference', 'valider_rapprochement', 'valider_rapprochement']);
    // E4 (refus des suggestions) ne lit que les liens, les articles et les fournisseurs.
    const r = neuf();
    await refuser_suggestion_achat.executer(ctx(r.s, { articleFournisseurId: A4 }));
    assert.deepEqual(r.b.tablesLues().sort(), ['articles_fournisseur', 'fournisseurs', 'rapprochements_articles']);
  });

  test('E6 article interne existant : contenu 25 → la base reçoit 0,04 ; 100 € le sac → 4 € le kg ; ordre reçu ; la réponse redit nom, unité, contenus et prix ramenés', async () => {
    const d = jeu();
    d.rapprochements_articles = d.rapprochements_articles.filter((l) => l.article_fournisseur_id !== A1);
    d.rapprochements_articles.push(lien(A2, R1, '1.000000'));
    const b = base({ donnees: d });
    const { s } = service({ base: b });
    const r = await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A1, contenu: 25 }, { articleFournisseurId: A3, contenu: 1000 }], articleInterneId: R1 }));
    assert.deepEqual(valides(b).map((a) => [a.args.p_article_fournisseur_id, a.args.p_article_reference_id, a.args.p_coefficient]), [[A1, R1, 0.04], [A3, R1, 0.001]]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.articleInterne, { id: R1, nom: 'Sable 0/4', unite: 'kg', cree: false });
    assert.deepEqual(r.articles.map((a) => [a.articleFournisseurId, a.designation, a.fournisseur, a.contenu, a.dernierPrix, a.prixRamene, a.resultat]),
      [[A1, 'Sable 0/4 en sac 25 kg', 'Négoce A', 25, 100, 4, 'enregistre'], [A3, 'Sable 0/4 big bag 1 t', 'Négoce A', 1000, 3000, 3, 'enregistre']]);
    assert.deepEqual(r.comparaison, { prixMin: 3, prixMax: 4, ecartPct: 33.3, rapport: 1.33 }, 'les deux demandés + A2 déjà validé (4 €)');
    assert.equal(r.ecartFortConfirme, false);
    assert.equal(r.avertissementPrix, null);
    assert.match(r.message, /Sable 0\/4/);
  });

  test('E6b un article déjà membre validé de l’article interne visé : revalidé avec son nouveau contenu, son ancien prix ramené ne compte pas', async () => {
    const d = jeu();
    d.rapprochements_articles = d.rapprochements_articles.filter((l) => l.article_fournisseur_id !== A1);
    d.rapprochements_articles.push(lien(A1, R1, '1.000000'), lien(A2, R1, '1.000000')); // A1 validé avec un contenu faux : 100 € le kg contre 4 €
    const b = base({ donnees: d });
    const r = await rapprocher_articles_achat.executer(ctx(service({ base: b }).s, { articles: [{ articleFournisseurId: A1, contenu: 25 }], articleInterneId: R1 }));
    assert.equal(r.ok, true, 'pas de demande d’accord : l’ancien prix de A1 (×25) ne compte pas');
    assert.deepEqual(valides(b).map((a) => [a.args.p_article_fournisseur_id, a.args.p_article_reference_id, a.args.p_coefficient]), [[A1, R1, 0.04]]);
    assert.deepEqual(r.comparaison, { prixMin: 4, prixMax: 4, ecartPct: 0, rapport: 1 });
  });

  test('E7 création : creer_article_reference puis les validations avec l’identifiant rendu ; moins de 2 articles → refus, zéro écriture', async () => {
    const { b, s } = neuf();
    const r = await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: '  Sable 0/4   lavé ', unite: 'kg' }));
    assert.deepEqual(b.appels[0], { nom: 'creer_article_reference', args: { p_nom: 'Sable 0/4 lavé', p_unite_reference: 'kg', p_qui: EMAIL } });
    assert.deepEqual(valides(b).map((a) => a.args.p_article_reference_id), [R_NEUF, R_NEUF]);
    assert.deepEqual(r.articleInterne, { id: R_NEUF, nom: 'Sable 0/4 lavé', unite: 'kg', cree: true });
    const un = neuf();
    await assert.rejects(rapprocher_articles_achat.executer(ctx(un.s, { articles: [{ articleFournisseurId: A2, contenu: 1 }], nom: 'Sable lavé', unite: 'kg' })), /marquer_sans_equivalent_achat/);
    assert.equal(un.b.appels.length, 0);
  });

  test('E8 nom déjà pris (casse et accents) : zéro écriture et l’article interne existant ; avec articleInterneId : écrit ; créé entre-temps : arrêt avant toute validation ; normalisation = écran', async () => {
    for (const nom of ['SABLE 0/4', 'Sâble 0-4', ' sable  0/4 ']) {
      const { b, s } = neuf();
      const r = await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom, unite: 'kg' }));
      assert.equal(b.appels.length, 0, nom);
      assert.deepEqual([r.ok, r.enregistre], [false, false]);
      assert.deepEqual(r.articleInterneExistant, { id: R1, nom: 'Sable 0/4', unite: 'kg', nbArticles: 1 });
      assert.match(r.message, /« Sable 0\/4 » existe déjà \(unité : kg\)\. .*articleInterneId/);
    }
    const { b, s } = neuf();
    await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], articleInterneId: R1 }));
    assert.equal(valides(b).length, 2);
    // La base rend un identifiant déjà connu (sa normalisation a vu un doublon que la nôtre n'a pas vu) : arrêt, aucune validation.
    const entre = base({ rpc: (nom) => (nom === 'creer_article_reference' ? { rows: [{ valeur: R2 }] } : null) });
    const r2 = await rapprocher_articles_achat.executer(ctx(service({ base: entre }).s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: 'Sable lavé', unite: 'kg' }));
    assert.deepEqual(entre.appels.map((a) => a.nom), ['creer_article_reference']);
    assert.equal(r2.enregistre, false);
    assert.equal(r2.articleInterneExistant.id, R2);
    for (const n of ['Sable 0/4', 'SÂBLE  0/4', 'Œuvre d’art', 'Tuile – plate', 'Bois  ', 'Æther 12×3', 'é', '---']) assert.equal(normaliserTexte(n), normaliserNom(n), n);
  });

  test('E9 unité hors de liste_unites() : zéro écriture, « Unité inconnue » + unitesPermises ; liste illisible : la porte décide et son refus est redit', async () => {
    const { b, s } = neuf();
    const r = await rapprocher_articles_achat.executer(ctx(s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: 'Sable lavé', unite: 'tonne' }));
    assert.equal(b.appels.length, 0);
    assert.deepEqual([r.enregistre, r.message, r.unitesPermises], [false, 'Unité inconnue : choisis-la dans la liste.', UNITES]);
    const illisible = base({ unites: new Error('panne'), rpc: (nom) => { if (nom === 'creer_article_reference') throw Object.assign(new Error('contrainte'), { code: '23514', constraint: 'articles_reference_unite_liste' }); return null; } });
    await assert.rejects(rapprocher_articles_achat.executer(ctx(service({ base: illisible }).s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: 'Sable lavé', unite: 'tonne' })),
      { message: 'Unité inconnue : choisis-la dans la liste.' });
    assert.deepEqual(illisible.appels.map((a) => a.nom), ['creer_article_reference']);
  });

  test('E10 entrées refusées avant la base ou avant toute écriture', async () => {
    const a = (articleFournisseurId, contenu = 1) => ({ articleFournisseurId, contenu });
    const cas = [
      [{ articles: [a(A2)], articleInterneId: R1, nom: 'X', unite: 'kg' }, /SOIT articleInterneId/],
      [{ articles: [a(A2)] }, /articleInterneId/],
      [{ articles: [a(A2), a(A2)], articleInterneId: R1 }, /deux fois/],
      [{ articles: Array.from({ length: 21 }, (_, k) => a(id(6000 + k))), articleInterneId: R1 }, /Au plus 20/],
      [{ articles: [a(A2, 0)], articleInterneId: R1 }, /Contenu invalide/],
      [{ articles: [a(A2, 2_000_000)], articleInterneId: R1 }, /Contenu invalide/],
      [{ articles: [a(INCONNU)], articleInterneId: R1 }, new RegExp(`Article introuvable\\. Identifiant : ${INCONNU}`)],
      [{ articles: [a(A2)], articleInterneId: INCONNU }, /^Article interne introuvable\.$/],
    ];
    for (const [args, attendu] of cas) {
      const { b, s } = neuf();
      await assert.rejects(s.rapprocherArticlesAchat({ email: EMAIL, ...args }), (x) => attendu.test(x.message), JSON.stringify(args).slice(0, 80));
      assert.equal(b.appels.length, 0);
    }
    // Déjà validé dans un AUTRE article interne : rien d'écrit, le nom de cet article interne est dit.
    const { b, s } = neuf();
    const r = await s.rapprocherArticlesAchat({ email: EMAIL, articles: [a(A2), a(A6, 35)], articleInterneId: R1 });
    assert.equal(b.appels.length, 0);
    assert.equal(r.enregistre, false);
    assert.deepEqual(r.dejaValidesAilleurs, [{ articleFournisseurId: A6, designation: 'Ciment gris 35 kg', articleInterneId: R3, articleInterneNom: 'Ciment gris' }]);
    assert.match(r.message, /« Ciment gris ».*sortir_article_achat.*defaire_article_interne_achat/);
  });

  test('E11 écart de plus de 5 fois : rien d’écrit sans confirmeEcartFort, écrit avec ; 5 tout rond ne demande rien ; les membres déjà validés comptent (coefficient lu en texte) ; E2 et E3 aussi', async () => {
    const args = (contenu, x = {}) => ({ articles: [{ articleFournisseurId: A2, contenu }], articleInterneId: R1, ...x });
    let { b, s } = neuf();
    let r = await rapprocher_articles_achat.executer(ctx(s, args(0.04))); // 4 € ÷ 0,04 = 100 € le kg, contre 4 € (A1 validé, coefficient '0.040000')
    assert.equal(b.appels.length, 0);
    assert.deepEqual([r.ok, r.enregistre, r.aConfirmer, r.prixMin, r.prixMax, r.rapport], [false, false, true, 4, 100, 25]);
    assert.match(r.message, /confirmeEcartFort: true/);
    ({ b, s } = neuf());
    const journal = [];
    const ej = service({ base: b = base(), journal });
    r = await rapprocher_articles_achat.executer(ctx(ej.s, args(0.04, { confirmeEcartFort: true })));
    assert.deepEqual([r.ok, r.ecartFortConfirme, valides(b).length], [true, true, 1]);
    assert.ok(journal.some((j) => j.action === 'rapprocher_articles' && j.statut === 'ok' && j.code === 'ecart_fort_confirme'));
    assert.match(r.message, /Écart des prix confirmé par la personne : de 4,00 à 100,00 € par kg \(×25/);
    // Les membres déjà validés sont redits avec leur désignation et leur fournisseur ; le rapport s'arrondit vers le haut (jamais « ×5,0 » au-dessus du seuil).
    ({ b, s } = neuf());
    r = await rapprocher_articles_achat.executer(ctx(s, args(4 / 20.08)));
    assert.equal(r.aConfirmer, true);
    assert.deepEqual(r.membresDejaValides, [{ articleFournisseurId: A1, designation: 'Sable 0/4 en sac 25 kg', fournisseur: 'Négoce A', prixRamene: 4 }]);
    assert.match(r.message, /×5,1\)/);
    assert.equal(r.rapport, 5.02);
    ({ b, s } = neuf());
    r = await rapprocher_articles_achat.executer(ctx(s, args(0.2))); // 20 € contre 4 € : ×5 tout rond
    assert.deepEqual([r.ok, r.aConfirmer, valides(b).length], [true, undefined, 1]);
    // E2 : corriger un contenu faux. Ancien contenu de A1 : 0,04 (×25 contre A9 non… ici A2 validé à 4 €) ; nouveau : 25 → ×1 : écrit sans rien demander, comparaison sur les NOUVEAUX prix.
    const d = jeu();
    d.rapprochements_articles = [lien(A1, R1, '25.000000'), lien(A2, R1, '1.000000')];
    const b2 = base({ donnees: d });
    const r2 = await changer_contenu_article_achat.executer(ctx(service({ base: b2 }).s, { articleFournisseurId: A1, contenu: 25 }));
    assert.equal(r2.ok, true);
    assert.equal(r2.aConfirmer, undefined);
    assert.deepEqual(r2.comparaison, { prixMin: 4, prixMax: 4, ecartPct: 0, rapport: 1 });
    assert.deepEqual([r2.ancienContenu, r2.nouveauContenu, r2.ancienPrixRamene, r2.nouveauPrixRamene], [0.04, 25, 2500, 4]);
    // E2 dans l'autre sens : un contenu absurde demande l'accord.
    const b3 = base();
    const r3 = await changer_contenu_article_achat.executer(ctx(service({ base: b3 }).s, { articleFournisseurId: A6, contenu: 1 })); // 7 € le kg contre 0,2 € (A9)
    assert.deepEqual([r3.enregistre, r3.aConfirmer, b3.appels.length], [false, true, 0]);
    // E3 : accepter une suggestion dont le contenu donné est absurde.
    const d4 = jeu();
    d4.rapprochements_articles.push(lien(A2, R1, '1.000000', false));
    const b4 = base({ donnees: d4 });
    const r4 = await accepter_suggestion_achat.executer(ctx(service({ base: b4 }).s, { articleFournisseurId: A2, contenu: 0.04 }));
    assert.deepEqual([r4.enregistre, r4.aConfirmer, b4.appels.length], [false, true, 0]);
    const r5 = await accepter_suggestion_achat.executer(ctx(service({ base: b4 }).s, { articleFournisseurId: A2, contenu: 0.04, confirmeEcartFort: true }));
    assert.deepEqual([r5.ok, r5.ecartFortConfirme, b4.appels.length], [true, true, 1]);
  });

  test('E12 écart entre 50 % et 5 fois : écrit avec avertissementPrix ; 50 % tout rond : null ; moins de 2 prix : comparaison null + raison, écrit', async () => {
    const args = (contenu, articles = null) => ({ articles: articles ?? [{ articleFournisseurId: A2, contenu }], articleInterneId: R1 });
    let { s } = neuf();
    let r = await rapprocher_articles_achat.executer(ctx(s, args(0.5))); // 8 € contre 4 € : +100 %
    assert.equal(r.avertissementPrix, 'Les prix ramenés s’écartent de 100 % : dis-le à la personne.');
    ({ s } = neuf());
    r = await rapprocher_articles_achat.executer(ctx(s, args(1 / 1.5))); // 6 € contre 4 € : 50 % tout rond
    assert.equal(r.comparaison.ecartPct, 50);
    assert.equal(r.avertissementPrix, null);
    const { b, s: s2 } = neuf();
    r = await rapprocher_articles_achat.executer(ctx(s2, { articles: [{ articleFournisseurId: A8, contenu: 25 }], articleInterneId: R1 })); // A8 : aucun achat
    assert.deepEqual([r.ok, r.comparaison, r.raisonComparaison, valides(b).length], [true, null, 'Pas assez de prix pour comparer.', 1]);
    assert.deepEqual([r.articles[0].dernierPrix, r.articles[0].raisonDernierPrix, r.articles[0].prixRamene, r.articles[0].raisonPrixRamene], [null, 'Aucun achat compté pour cet article.', null, 'Aucun achat compté pour cet article.']);
    assert.equal(r.comparaisonIncomplete, undefined, 'aucun prix illisible');
    // Le seuil de 50 % se compare à l'écart NON arrondi : 50,04 % (affiché 50 %) avertit.
    ({ s } = neuf());
    r = await rapprocher_articles_achat.executer(ctx(s, args(4 / 6.0016)));
    assert.equal(r.comparaison.ecartPct, 50);
    assert.match(r.avertissementPrix, /50 %/);
  });

  test('E12b dernier prix illisible (lecture coupée) : comparaisonIncomplete et sa raison ; l’écriture se fait', async () => {
    const d = jeu();
    d.factures.push(fac(90));
    for (let k = 0; k < 5000; k += 1) d.lignes_facture.push({ ...ligne(90, A2, { quantite: 1000, montant_ht: 4000 }), id: id(700000 + k) });
    const b = base({ donnees: d });
    const r = await rapprocher_articles_achat.executer(ctx(service({ base: b }).s, { articles: [{ articleFournisseurId: A2, contenu: 1 }], articleInterneId: R1 }));
    assert.equal(r.ok, true);
    assert.equal(r.comparaisonIncomplete, true);
    assert.equal(r.raisonComparaisonIncomplete, 'Dernier prix illisible pour 2 article(s) : écart des prix non vérifié, dis-le à la personne.');
    assert.equal(r.articles[0].dernierPrix, null, 'la lecture coupée touche A2 et le membre A1 : 2 prix illisibles');
    assert.equal(valides(b).length, 1);
  });

  test('E13 échec au milieu : pas d’erreur levée, partiel, enregistre / echec / non_tente ; plafond du jeton ; création puis échec ; échec à la première écriture : l’erreur de la porte', async () => {
    const trois = { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }, { articleFournisseurId: A8, contenu: 25 }], articleInterneId: R1 };
    const b = base({ rpc: (nom, a) => { if (nom === 'valider_rapprochement' && a.p_article_fournisseur_id === A3) throw refusBase('groupe_un_seul_article'); return null; } });
    const r = await rapprocher_articles_achat.executer(ctx(service({ base: b }).s, trois));
    assert.deepEqual([r.ok, r.partiel], [false, true]);
    assert.deepEqual(r.articles.map((x) => x.resultat), ['enregistre', 'echec', 'non_tente']);
    assert.match(r.articles[1].raison, /Un groupe garde toujours au moins deux articles.*defaire_article_interne_achat/);
    assert.ok(r.articles[1].raison.endsWith(NOTE_VOCABULAIRE_PORTE));
    assert.match(r.message, /1 article\(s\) sur 3 enregistré\(s\).*1 non tenté/);
    // Une panne de la base (hors P0001) au 2e article : partiel aussi, avec le message général.
    const bpanne = base({ rpc: (nom, a) => { if (nom === 'valider_rapprochement' && a.p_article_fournisseur_id === A3) throw Object.assign(new Error('connexion perdue'), { code: '08006' }); return null; } });
    const rpanne = await rapprocher_articles_achat.executer(ctx(service({ base: bpanne }).s, trois));
    assert.deepEqual([rpanne.partiel, rpanne.articles.map((x) => x.resultat)], [true, ['enregistre', 'echec', 'non_tente']]);
    assert.equal(rpanne.articles[1].raison, 'La base a un souci, réessaie dans un instant.');
    // Le plafond du jeton tombe à la 2e écriture.
    let n = 0;
    const b2 = base();
    const r2 = await rapprocher_articles_achat.executer(ctx(service({ base: b2 }).s, trois, { reserverEcriture: async () => { n += 1; if (n === 2) throw Object.assign(new Error('Plafond d’écritures atteint pour ce jeton.'), { name: 'ErreurLimite' }); } }));
    assert.deepEqual(r2.articles.map((x) => x.resultat), ['enregistre', 'echec', 'non_tente']);
    assert.equal(r2.articles[1].raison, 'Plafond d’écritures atteint pour ce jeton.');
    // Création réussie, puis la 1re validation échoue : l'article interne est bien créé, la réponse le dit.
    const b3 = base({ rpc: (nom) => { if (nom === 'valider_rapprochement') throw refusBase('article_introuvable'); return null; } });
    const r3 = await rapprocher_articles_achat.executer(ctx(service({ base: b3 }).s, { articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], nom: 'Sable lavé', unite: 'kg' }));
    assert.deepEqual([r3.partiel, r3.articleInterne.cree, r3.articleInterne.id], [true, true, R_NEUF]);
    assert.match(r3.message, /« Sable lavé » a été créé/);
    assert.deepEqual(r3.articles.map((x) => x.resultat), ['echec', 'non_tente']);
    // Rien d'écrit : l'erreur de la porte, avec sa suite.
    const b4 = base({ rpc: (nom) => { if (nom === 'valider_rapprochement') throw refusBase('groupe_a_relire'); return null; } });
    await assert.rejects(rapprocher_articles_achat.executer(ctx(service({ base: b4 }).s, trois)), (x) => /Le groupe a changé/.test(x.message) && /Relis avec lister_articles_achat/.test(x.message) && x.code === 'groupe_a_relire');
  });

  test('E14 E2 : lien validé → valider_rapprochement vers le même article interne, ancien et nouveau contenu ; article libre ou suggestion → refus, zéro écriture', async () => {
    const { b, s } = neuf();
    const r = await changer_contenu_article_achat.executer(ctx(s, { articleFournisseurId: A1, contenu: 20 }));
    assert.deepEqual(valides(b).map((a) => [a.args.p_article_fournisseur_id, a.args.p_article_reference_id, a.args.p_coefficient]), [[A1, R1, 0.05]]);
    assert.deepEqual([r.ancienContenu, r.nouveauContenu, r.ancienPrixRamene, r.nouveauPrixRamene], [25, 20, 4, 5]);
    assert.deepEqual(r.articleInterne, { id: R1, nom: 'Sable 0/4', unite: 'kg' });
    for (const article of [A8, A4, A7]) {
      const x = neuf();
      await assert.rejects(changer_contenu_article_achat.executer(ctx(x.s, { articleFournisseurId: article, contenu: 2 })), { message: MESSAGES_ECRITURES.pas_rapproche });
      assert.equal(x.b.appels.length, 0);
    }
  });

  test('E15 E3 : sans contenu, la base reçoit EXACTEMENT le coefficient de la suggestion (lu en texte) ; contenu 25 → 0,04 ; sans suggestion → refus, zéro écriture', async () => {
    const d = jeu();
    d.rapprochements_articles.push(lien(A8, R1, '0.040000', false), lien(A2, R1, '1.000000', false)); // A8 : aucun achat, donc pas de garde-fou des prix
    let b = base({ donnees: d });
    const r = await accepter_suggestion_achat.executer(ctx(service({ base: b }).s, { articleFournisseurId: A8 }));
    assert.equal(r.ok, true);
    assert.deepEqual(valides(b).map((a) => [a.args.p_article_reference_id, a.args.p_coefficient]), [[R1, 0.04]]);
    assert.equal(typeof valides(b)[0].args.p_coefficient, 'number');
    assert.equal(r.article.contenu, 25);
    b = base({ donnees: d });
    await accepter_suggestion_achat.executer(ctx(service({ base: b }).s, { articleFournisseurId: A2, contenu: 25, confirmeEcartFort: true }));
    assert.equal(valides(b)[0].args.p_coefficient, 0.04);
    for (const article of [A3, A1, A7]) { // libre, validé, suggestion seule sur son article interne
      const x = neuf();
      await assert.rejects(accepter_suggestion_achat.executer(ctx(x.s, { articleFournisseurId: article })), { message: MESSAGES_ECRITURES.pas_de_suggestion });
      assert.equal(x.b.appels.length, 0);
    }
    const illisible = jeu();
    illisible.rapprochements_articles.push(lien(A2, R1, 'abc', false), lien(A3, R1, '1', false));
    const bi = base({ donnees: illisible });
    await assert.rejects(accepter_suggestion_achat.executer(ctx(service({ base: bi }).s, { articleFournisseurId: A2 })), { message: MESSAGES_ECRITURES.pas_de_suggestion });
    assert.equal(bi.appels.length, 0);
  });

  test('E16 E4 et E5 : la bonne porte, les bons arguments, les messages ; « 2 suggestions » : confirmation puis les deux ; refus de la porte : message + suite', async () => {
    // 2 liens, 0 validé : rien d'écrit sans confirmeLesDeux.
    let { b, s } = neuf();
    let r = await refuser_suggestion_achat.executer(ctx(s, { articleFournisseurId: A4 }));
    assert.deepEqual([r.ok, r.enregistre, r.aConfirmer, b.appels.length], [false, false, true, 0]);
    assert.deepEqual(r.autreArticle, { articleFournisseurId: A5, designation: 'Tuile plate 165 rouge', fournisseur: 'Négoce B' });
    assert.equal(r.message, MESSAGES_ECRITURES.deux_suggestions);
    ({ b, s } = neuf());
    r = await refuser_suggestion_achat.executer(ctx(s, { articleFournisseurId: A4, confirmeLesDeux: true }));
    assert.deepEqual(b.appels.map((a) => [a.nom, a.args.p_article_fournisseur_id]), [['refuser_suggestion', A4], ['refuser_suggestion', A5]]);
    assert.deepEqual(r.articlesRefuses, [A4, A5]);
    // Un identifiant reçu en MAJUSCULES est mis en minuscules : la règle « 2 suggestions » le reconnaît.
    ({ b, s } = neuf());
    r = await refuser_suggestion_achat.executer(ctx(s, { articleFournisseurId: A4.toUpperCase(), confirmeLesDeux: true }));
    assert.deepEqual(b.appels.map((a) => a.args.p_article_fournisseur_id), [A4, A5]);
    assert.deepEqual(r.articlesRefuses, [A4, A5]);
    // Échec au 2e : partiel.
    const bp = base({ rpc: (nom, a) => { if (a.p_article_fournisseur_id === A5) throw refusBase('suggestion_introuvable'); return null; } });
    r = await refuser_suggestion_achat.executer(ctx(service({ base: bp }).s, { articleFournisseurId: A4, confirmeLesDeux: true }));
    assert.deepEqual([r.ok, r.partiel, r.articles.map((x) => x.resultat)], [false, true, ['enregistre', 'echec']]);
    // Une suggestion d'un article interne qui a un validé : un seul refus, le message du §4.4.
    const d = jeu();
    d.rapprochements_articles.push(lien(A2, R1, '1.000000', false));
    const b1 = base({ donnees: d });
    r = await refuser_suggestion_achat.executer(ctx(service({ base: b1 }).s, { articleFournisseurId: A2 }));
    assert.deepEqual(b1.appels, [{ nom: 'refuser_suggestion', args: { p_article_fournisseur_id: A2, p_qui: EMAIL } }]);
    assert.equal(r.message, 'Suggestion refusée : l’article redevient à rapprocher. L’IA ne la reproposera pas (oublier_refus_achat pour l’y autoriser).');
    // Refus de la porte (lien validé, ou plus de suggestion) : son message + la suite.
    for (const [detail, suite] of [['rapprochement_deja_valide', /Il est déjà validé : sortir_article_achat\./], ['suggestion_introuvable', /Relis avec lister_articles_achat/]]) {
      const bx = base({ rpc: () => { throw refusBase(detail); } });
      await assert.rejects(refuser_suggestion_achat.executer(ctx(service({ base: bx }).s, { articleFournisseurId: A1 })), (x) => suite.test(x.message) && x.code === detail, detail);
    }
    // E5 : oublier un refus.
    ({ b, s } = neuf());
    r = await oublier_refus_achat.executer(ctx(s, { articleFournisseurId: A8, articleInterneId: R1 }));
    assert.deepEqual(b.appels, [{ nom: 'oublier_refus_suggestion', args: { p_article_fournisseur_id: A8, p_article_reference_id: R1, p_qui: EMAIL } }]);
    assert.equal(r.message, 'Refus oublié : l’IA pourra reproposer ce rapprochement.');
    const bo = base({ rpc: () => { throw refusBase('refus_introuvable'); } });
    await assert.rejects(oublier_refus_achat.executer(ctx(service({ base: bo }).s, { articleFournisseurId: A8, articleInterneId: R1 })), /n’existe plus.*Relis avec lister_articles_achat/);
  });

  test('E17 E6a et E6b : groupe_un_seul_article → message + defaire_article_interne_achat ; E6b envoie exactement les identifiants reçus, ne lit rien, redit groupe_a_relire', async () => {
    const b = base({ rpc: () => { throw refusBase('groupe_un_seul_article'); } });
    await assert.rejects(sortir_article_achat.executer(ctx(service({ base: b }).s, { articleFournisseurId: A6 })),
      (x) => /Un groupe garde toujours/.test(x.message) && /Avec l’assistant : defaire_article_interne_achat\./.test(x.message) && x.message.endsWith(NOTE_VOCABULAIRE_PORTE));
    const { b: b2, s } = neuf();
    const r = await sortir_article_achat.executer(ctx(s, { articleFournisseurId: A6 }));
    assert.equal(r.message, 'L’article est sorti de son article interne : il redevient à rapprocher.');
    assert.deepEqual(b2.appels, [{ nom: 'dissocier_rapprochement', args: { p_article_fournisseur_id: A6, p_qui: EMAIL } }]);
    const { b: b3, s: s3 } = neuf();
    const r3 = await defaire_article_interne_achat.executer(ctx(s3, { articleInterneId: R3, articleFournisseurIds: [A9, A6] }));
    assert.deepEqual(b3.appels, [{ nom: 'defaire_groupe', args: { p_article_reference_id: R3, p_article_fournisseur_ids: [A9, A6], p_qui: EMAIL } }]);
    assert.deepEqual(b3.tablesLues(), [], 'aucune lecture avant');
    assert.ok(!b3.transactions.some((t) => t.lectureSeule));
    assert.equal(r3.nbArticlesSortis, 2);
    const { b: bd, s: sd } = neuf();
    await assert.rejects(sd.defaireArticleInterneAchat({ email: EMAIL, articleInterneId: R3, articleFournisseurIds: [A6, A6.toUpperCase()] }), { message: MESSAGES_ECRITURES.doublon });
    assert.equal(bd.appels.length, 0);
    assert.equal(annotationsDe(defaire_article_interne_achat).destructiveHint, true, 'pas annulable');
    const b4 = base({ rpc: () => { throw refusBase('groupe_a_relire'); } });
    await assert.rejects(defaire_article_interne_achat.executer(ctx(service({ base: b4 }).s, { articleInterneId: R3, articleFournisseurIds: [A6] })),
      (x) => /Le groupe a changé/.test(x.message) && /Relis avec lister_articles_achat/.test(x.message) && x.code === 'groupe_a_relire');
  });

  test('E18 E7 et E8 : nom_deja_pris redit ; E8 rend articleInterneId ; deja_rapproche avec sa suite', async () => {
    const b = base({ rpc: () => { throw Object.assign(new Error('doublon'), { code: '23505' }); } });
    await assert.rejects(renommer_article_interne_achat.executer(ctx(service({ base: b }).s, { articleInterneId: R1, nom: 'Tuile plate' })),
      (x) => x.message.startsWith('Ce nom est déjà pris par un autre article de référence.') && x.message.endsWith(NOTE_VOCABULAIRE_PORTE) && x.code === 'nom_deja_pris');
    const { b: b2, s } = neuf();
    const r = await renommer_article_interne_achat.executer(ctx(s, { articleInterneId: R1, nom: ' Sable 0/4  lavé ' }));
    assert.deepEqual(b2.appels, [{ nom: 'renommer_reference', args: { p_id: R1, p_nom: 'Sable 0/4 lavé', p_qui: EMAIL } }]);
    assert.equal(r.nom, 'Sable 0/4 lavé');
    const { s: s3 } = neuf();
    const r3 = await marquer_sans_equivalent_achat.executer(ctx(s3, { articleFournisseurId: A8 }));
    assert.equal(r3.articleInterneId, id(5198));
    const b4 = base({ rpc: () => { throw refusBase('deja_rapproche'); } });
    await assert.rejects(marquer_sans_equivalent_achat.executer(ctx(service({ base: b4 }).s, { articleFournisseurId: A1 })), /recharge la liste\. Relis avec lister_articles_achat/);
  });

  test('E19 jamais « coefficient » : réponses (succès, enregistre: false, partiel), messages d’erreur de ce fichier, descriptions et schémas', async () => {
    const reponses = [];
    for (const o of ONZE) { const { s } = neuf(); reponses.push(await o.executer(ctx(s, CAS[o.nom][0]))); }
    const { s } = neuf();
    reponses.push(await s.rapprocherArticlesAchat({ email: EMAIL, articles: [{ articleFournisseurId: A2, contenu: 0.04 }], articleInterneId: R1 }));
    reponses.push(await s.rapprocherArticlesAchat({ email: EMAIL, articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1 }], nom: 'Sable 0/4', unite: 'kg' }));
    reponses.push(await s.refuserSuggestionAchat({ email: EMAIL, articleFournisseurId: A4 }));
    const bp = base({ rpc: (nom, a) => { if (a.p_article_fournisseur_id === A3) throw refusBase('groupe_un_seul_article'); return null; } });
    reponses.push(await service({ base: bp }).s.rapprocherArticlesAchat({ email: EMAIL, articles: [{ articleFournisseurId: A2, contenu: 1 }, { articleFournisseurId: A3, contenu: 1000 }], articleInterneId: R1 }));
    for (const r of reponses) for (const t of textes(r)) assert.doesNotMatch(t, /coefficient/i, t);
    for (const m of Object.values(MESSAGES_ECRITURES)) assert.doesNotMatch(typeof m === 'function' ? m(2) : m, /coefficient/i);
    for (const o of ONZE) {
      assert.doesNotMatch(o.description, /coefficient/i, o.nom);
      for (const [k, v] of Object.entries(o.schema)) { assert.doesNotMatch(k, /coefficient/i); assert.doesNotMatch(JSON.stringify(z.toJSONSchema ? z.toJSONSchema(v) : v.description ?? ''), /coefficient/i, `${o.nom}.${k}`); }
    }
  });

  test('E20 descriptions : restaurer_depuis_audit, accord, aucun prénom ni « @ » ; E1 à E3 : contenu, calibre, hypothèse, oui ; jamais les deux mots, ni « refusée », ni « Archiv » ; C5-1 renvoie aux écritures', () => {
    for (const o of ONZE) {
      assert.match(o.description, /restaurer_depuis_audit/, o.nom);
      assert.match(o.description, /accord de la personne/, o.nom);
      assert.doesNotMatch(o.description, /@|J[ée]r[ôo]me/, o.nom);
      const toutLeTexte = [o.description, ...Object.values(o.schema).map((v) => v.description ?? '')].join(' ');
      assert.doesNotMatch(toutLeTexte, /\bfrais\b|\bcharges?\b/i, o.nom);
      assert.doesNotMatch(toutLeTexte, /refusée|Archiv/, o.nom);
      assert.doesNotMatch(toutLeTexte, /30 jours|accord ou refus|Le fournisseur refuse|ou refuse \(|ou un refus du fournisseur/, o.nom);
    }
    for (const o of [rapprocher_articles_achat, changer_contenu_article_achat, accepter_suggestion_achat]) {
      for (const mot of [/contenu/i, /calibre/, /hypothèse/, /oui/, /lire_lignes_article_achat/, /choisir_nature_article_achat/, /confirmeEcartFort/]) assert.match(o.description, mot, `${o.nom} ${mot}`);
    }
    assert.match(rapprocher_articles_achat.description, /article interne/);
    assert.match(rapprocher_articles_achat.description, /Catalogue de vente/);
    assert.match(accepter_suggestion_achat.description, /À confirmer/);
    for (const o of [lister_articles_achat, lire_article_interne_achat]) {
      assert.match(o.description, /rapprocher_articles_achat/, o.nom);
      assert.doesNotMatch(o.description, /se fait à l'écran des Articles : tu proposes, la personne valide/, o.nom);
    }
    const prose = lister_articles_achat.description;
    assert.match(prose, /pas un article/);
    assert.doesNotMatch(prose, /\bfrais\b|\bcharges?\b/i);
    assert.match(prose, /dernier achat compté/);
  });

  test('E21 chaque réponse porte l’avertissement ; le journal ne garde ni désignation, ni prix, ni e-mail', async () => {
    const journal = [];
    for (const o of ONZE) {
      const e = service({ base: base(), journal });
      const r = await o.executer(ctx(e.s, CAS[o.nom][0]));
      assert.equal(r.avertissement, AVERTISSEMENT, o.nom);
    }
    const e = service({ base: base(), journal });
    assert.equal((await e.s.rapprocherArticlesAchat({ email: EMAIL, articles: [{ articleFournisseurId: A2, contenu: 0.04 }], articleInterneId: R1 })).avertissement, AVERTISSEMENT);
    assert.equal((await e.s.refuserSuggestionAchat({ email: EMAIL, articleFournisseurId: A4 })).avertissement, AVERTISSEMENT);
    assert.ok(journal.length > 0);
    for (const j of journal) {
      assert.ok(Object.keys(j).every((k) => ['action', 'statut', 'code'].includes(k)), JSON.stringify(j));
      assert.doesNotMatch(JSON.stringify(j), /Sable|Tuile|@|100|4000/);
    }
  });

  test('E22 OUTILS_ACHATS compte 68 outils ; le dossier mcp/ n’importe rien de base/ ni de partage/ (outils/achats.js)', async () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 66 + 2 = 68 : AF6
    const { readFileSync } = await import('node:fs');
    const texte = readFileSync(new URL('../functions/src/mcp/outils/achats.js', import.meta.url), 'utf8');
    assert.doesNotMatch(texte, /from '\.\.\/\.\.\/base\/|from '\.\.\/\.\.\/\.\.\/partage\/|from '\.\.\/\.\.\/partage\//);
  });
});

describe('C5-3 : l’assistant ajoute une note et change l’unité d’un article interne', () => {
  const noter = (b, texte, extra = {}) => noter_article_interne_achat.executer(ctx(service({ base: b }).s, { articleInterneId: R1, texte }, extra));
  const changer = (b, args, extra = {}) => changer_unite_article_interne_achat.executer(ctx(service({ base: b }).s, { articleInterneId: R1, ...args }, extra));
  const appelsDe = (b, nom) => b.appels.filter((a) => a.nom === nom);
  const NBSP = '\u00a0', FINE = '\u202f';

  test('C5-3.1 les deux outils : juste après marquer_sans_equivalent_achat, avant lire_reglages_ia ; stricts ; profils d’écriture ; annotés en écriture ; 68 outils', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(marquer_sans_equivalent_achat);
    assert.deepEqual(OUTILS_ACHATS.slice(i + 1, i + 3), [noter_article_interne_achat, changer_unite_article_interne_achat]);
    assert.equal(OUTILS_ACHATS[i + 3], lire_reglages_ia);
    for (const o of [noter_article_interne_achat, changer_unite_article_interne_achat]) {
      assert.equal(o.stricte, true, o.nom);
      assert.deepEqual([...o.profils], ['ecriture', 'complet'], o.nom);
      assert.equal(annotationsDe(o).readOnlyHint, false, o.nom);
      assert.equal(z.strictObject(o.schema).safeParse({ ...CAS[o.nom][0], voie: 'n8n' }).success, false, `${o.nom} : aucune clé de plus`);
    }
    assert.equal(z.strictObject(noter_article_interne_achat.schema).safeParse({ articleInterneId: R1, texte: 'x'.repeat(201) }).success, false);
    assert.equal(z.strictObject(noter_article_interne_achat.schema).safeParse({ articleInterneId: R1, texte: '' }).success, false);
    assert.equal(z.strictObject(changer_unite_article_interne_achat.schema).safeParse({ articleInterneId: R1, unite: 'x'.repeat(31) }).success, false);
  });

  test('C5-3.2 droits : jeton lecture et maison sans achatsfactures ne voient aucun des deux ; compte non autorisé, e-mail vide ou absent : « Accès à la base refusé. » sans aucune requête', async () => {
    const noms = (brut, profil) => outilsAutorises(profil, outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'present', brut } })).map((o) => o.nom);
    for (const o of [noter_article_interne_achat, changer_unite_article_interne_achat]) {
      assert.ok(!noms(['achatsfactures'], 'lecture').includes(o.nom), o.nom);
      assert.ok(!noms(['devis'], 'complet').includes(o.nom), o.nom);
      for (const p of ['ecriture', 'complet']) assert.ok(noms(['achatsfactures'], p).includes(o.nom), `${p} ${o.nom}`);
      for (const email of [INTRUS, '', undefined]) {
        const ouvertures = { n: 0 };
        const e = service({ base: base(), ouvertures });
        await assert.rejects(o.executer({ ...ctx(e.s, CAS[o.nom][0]), email }), { message: MESSAGE_ACCES_REFUSE }, `${o.nom} ${email}`);
        assert.equal(ouvertures.n, 0);
      }
    }
  });

  test('C5-3.3 note : 5 mots acceptés (la base reçoit l’action avec l’identifiant et le texte) ; 6 mots refusés sans aucun appel base ; séparateurs insécables et retours à la ligne comptés ; blancs seuls refusés', async () => {
    const b = base();
    const r = await noter(b, '0,6 = 60 blocs (hypothèse)');
    assert.deepEqual(b.appels, [{ nom: 'ajouter_note_article_reference', args: { p_article_reference_id: R1, p_texte: '0,6 = 60 blocs (hypothèse)', p_qui: EMAIL } }]);
    assert.deepEqual([r.ok, r.articleInterneId, r.noteId, r.texte], [true, R1, NOTE_ID, '0,6 = 60 blocs (hypothèse)']);
    assert.match(r.message, /Note ajoutée à l’article interne/);
    assert.equal(r.avertissement, AVERTISSEMENT);
    // 5 mots séparés par des blancs variés et rognés : acceptés ; 6 : refusés AVANT toute lecture ou écriture.
    const cinq = `${NBSP} un${NBSP}deux\n\ntrois${FINE}quatre   cinq \n`;
    const b5 = base();
    assert.equal((await noter(b5, cinq)).ok, true);
    assert.equal(b5.appels.length, 1);
    for (const six of ['un deux trois quatre cinq six', `un${NBSP}deux\ntrois${FINE}quatre cinq\tsix`]) {
      const b6 = base();
      await assert.rejects(noter(b6, six), (x) => x.message === 'Note trop longue : 5 mots au plus.' && x.code === 'note_longue');
      assert.equal(b6.journal.length, 0, 'aucune requête : ni lecture ni écriture');
    }
    // Blancs seuls : la porte refuse (« Demande invalide. »), la base n’est jamais appelée.
    const bv = base();
    await assert.rejects(noter(bv, ` ${NBSP}\n `), { message: 'Demande invalide.' });
    assert.equal(bv.appels.length, 0);
  });

  test('C5-3.4 note : refus de la base redits (trop longue, caractère non permis, article introuvable + RELIS + vocabulaire, base sans 097)', async () => {
    for (const [detail, attendu] of [['note_trop_longue', 'La note est trop longue (2 000 caractères au plus).'], ['note_invalide', 'La note contient un caractère non permis.']]) {
      await assert.rejects(noter(base({ rpc: () => { throw refusBase(detail); } }), 'une note'), { message: attendu, code: detail }, detail);
    }
    await assert.rejects(noter(base({ rpc: () => { throw refusBase('reference_introuvable'); } }), 'une note'),
      (x) => x.message.startsWith('Article de référence introuvable.') && x.message.includes('Relis avec lister_articles_achat') && x.message.endsWith(NOTE_VOCABULAIRE_PORTE) && x.code === 'reference_introuvable');
    await assert.rejects(noter(base({ sans097: true }), 'une note'), { message: MESSAGE_NOTES_PAS_INSTALLE });
  });

  test('C5-3.5 la limite de 5 mots n’est PAS dans la porte : la voie écran accepte une note de 40 mots ; la voie n8n est refusée avant la base (une personne seulement)', async () => {
    const config = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
      cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
    const ouvertures = { n: 0 }, appels = [];
    const ouvrirConnexion = async () => { ouvertures.n += 1; return { async interroger(sql, valeurs) {
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS_ARTICLES.filter((f) => f.nom === 'ajouter_note_article_reference') };
      if (/"ajouter_note_article_reference"/.test(sql)) { appels.push({ sql, valeurs }); return { rows: [{ valeur: NOTE_ID }] }; }
      return { rows: [] };
    }, liberer() {} }; };
    const porteBase = creerServiceAchatsBase({ lireConfiguration: async () => config, ouvrirConnexion, estCompteAutorise: async () => true });
    const quarante = Array.from({ length: 40 }, (_, k) => `mot${k}`).join(' ');
    const r = await porteBase.executer({ voie: 'navigateur', email: EMAIL }, { action: 'ajouter_note_article_reference', article_reference_id: R1, texte: quarante });
    assert.deepEqual(r, { ok: true, note_id: NOTE_ID });
    assert.equal(appels[0].valeurs[1], quarante);
    ouvertures.n = 0;
    await assert.rejects(porteBase.executer({ voie: 'n8n' }, { action: 'ajouter_note_article_reference', article_reference_id: R1, texte: 'note' }), { code: 'personne_obligatoire', message: MESSAGE_PERSONNE });
    await assert.rejects(porteBase.executer({ voie: 'n8n' }, { action: 'changer_unite_reference', id: R1, unite_reference: 'm2' }), { code: 'personne_obligatoire' });
    assert.equal(ouvertures.n, 0, 'n8n : la base n’est jamais ouverte');
  });

  test('C5-3.6 identité et voies : e-mail de la connexion ; par où selon l’acteur ; liste exacte des actions ; lectures préalables en lecture seule sur LECTURES_ASSISTANT', async () => {
    for (const [acteur, parOu] of [['claude-ai-essai', 'assistant:claude'], ['chatgpt-essai', 'assistant:chatgpt'], ['cia_essai', 'assistant']]) {
      for (const [o, porteAttendue] of [[noter_article_interne_achat, 'ajouter_note_article_reference'], [changer_unite_article_interne_achat, 'changer_unite_reference']]) {
        const { b, s } = neuf();
        assert.equal((await o.executer(ctx(s, CAS[o.nom][0], { acteur }))).ok, true);
        const reg = reglagesDe(b, porteAttendue);
        assert.deepEqual([reg[1], reg[4]], [EMAIL, parOu], `${o.nom} ${acteur}`);
        assert.ok(b.appels.every((a) => a.args.p_qui === EMAIL));
        assert.ok(!b.journal.some((j) => (j.valeurs ?? []).includes('n8n')));
      }
    }
    const n = neuf();
    await noter_article_interne_achat.executer(ctx(n.s, CAS.noter_article_interne_achat[0]));
    assert.deepEqual(n.b.appels.map((a) => a.nom), ['ajouter_note_article_reference']);
    assert.deepEqual(n.b.tablesLues(), [], 'une note ne lit aucune table');
    const u = neuf();
    await changer_unite_article_interne_achat.executer(ctx(u.s, CAS.changer_unite_article_interne_achat[0]));
    assert.deepEqual(u.b.appels.map((a) => a.nom), ['changer_unite_reference']);
    assert.ok(ACTIONS_ACHATSBASE.includes('ajouter_note_article_reference') && ACTIONS_ACHATSBASE.includes('changer_unite_reference'));
    assert.equal(u.b.transactions.filter((t) => !t.lectureSeule).length, 1, 'une seule écriture, une seule porte');
    assert.ok(!u.b.sqls().some((q) => /^(insert|update|delete)/i.test(q)));
    for (const t of u.b.tablesLues()) assert.ok(LECTURES_ASSISTANT.includes(t), t);
  });

  test('C5-3.7 changement d’unité kg → m2 : la base reçoit { id, unité } ; la réponse rend avant, après, les articles validés à revoir et le message ; aucun article validé : rien à revoir', async () => {
    const d = jeu();
    const b = base({ donnees: d, rpc: (nom, a) => { if (nom === 'changer_unite_reference') d.articles_reference.find((r) => r.id === a.p_id).unite_reference = a.p_unite; return null; } });
    const r = await changer(b, { unite: 'm2' });
    assert.deepEqual(appelsDe(b, 'changer_unite_reference'), [{ nom: 'changer_unite_reference', args: { p_id: R1, p_unite: 'm2', p_qui: EMAIL } }]);
    assert.deepEqual([r.ok, r.change, r.articleInterne, r.contenusARevoir], [true, true, { id: R1, nom: 'Sable 0/4', uniteAvant: 'kg', uniteApres: 'm2' }, { nb: 1, articleFournisseurIds: [A1] }]);
    assert.match(r.message, /^Unité de l’article interne « Sable 0\/4 » : kg → m2\. Les contenus des 1 article\(s\) validé\(s\) n’ont pas changé/);
    assert.match(r.message, /changer_contenu_article_achat/);
    assert.match(r.message, /Les décisions de hausse déjà prises restent dans l’ancienne unité/);
    assert.equal(r.avertissement, AVERTISSEMENT);
    // Seuls les articles VALIDÉS comptent (R2 : deux suggestions, aucun validé).
    const d2 = jeu();
    const b2 = base({ donnees: d2, rpc: (nom, a) => { if (nom === 'changer_unite_reference') d2.articles_reference.find((x) => x.id === a.p_id).unite_reference = a.p_unite; return null; } });
    const r2 = await changer(b2, { articleInterneId: R2, unite: 'planche' });
    assert.deepEqual([r2.change, r2.contenusARevoir], [true, { nb: 0, articleFournisseurIds: [] }]);
    assert.match(r2.message, /u → planche\. Aucun article validé : rien à revoir\.$/);
  });

  test('C5-3.8 Q5 : article interne relié au Catalogue de vente : la base refuse, la phrase décidée le 15/12 est redite mot pour mot, suivie de la suite pour l’assistant ; rien n’est écrit', async () => {
    const PHRASE = 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.';
    assert.equal(MESSAGE_UNITE_LIEE_VENTE, PHRASE);
    const b = base({ rpc: (nom) => { if (nom === 'changer_unite_reference') throw refusBase('unite_liee_vente'); return null; } });
    await assert.rejects(changer(b, { unite: 'm2' }), (x) => x.code === 'unite_liee_vente' && x.message === `${PHRASE} Ne la change pas toi-même : dis-le à la personne.`);
    assert.equal(appelsDe(b, 'changer_unite_reference').length, 1, 'un seul appel, refusé par la base : rien n’a changé');
  });

  test('C5-3.9 unité hors liste : zéro écriture et unitesPermises ; liste illisible : la base décide et son refus est redit', async () => {
    const b = base();
    const r = await changer(b, { unite: 'tonne' });
    assert.deepEqual([r.ok, r.enregistre, r.message, r.unitesPermises], [false, false, 'Unité inconnue : choisis-la dans la liste.', UNITES]);
    assert.equal(b.appels.length, 0);
    assert.equal(r.avertissement, AVERTISSEMENT);
    const illisible = base({ unites: new Error('panne'), rpc: () => { throw refusBase('unite_inconnue'); } });
    await assert.rejects(changer(illisible, { unite: 'tonne' }), { message: 'Unité inconnue : choisis-la dans la liste.' });
    assert.deepEqual(illisible.appels.map((a) => a.nom), ['changer_unite_reference']);
  });

  test('C5-3.10 même unité : l’unité relue n’a pas changé : change false ; article interne introuvable : message + RELIS ; base sans 097 : « Pas disponible… »', async () => {
    const b = base();
    const r = await changer(b, { unite: 'kg' });
    assert.deepEqual([r.ok, r.change, r.message], [true, false, 'L’unité était déjà celle-ci : rien n’a été changé.']);
    assert.equal(r.articleInterne, undefined);
    for (const args of [{ articleInterneId: INCONNU, unite: 'm2' }, { articleInterneId: 'pas-un-uuid', unite: 'm2' }]) {
      const bi = base();
      await assert.rejects(changer(bi, args), (x) => x.message === 'Article interne introuvable. Relis avec lister_articles_achat ou lire_article_interne_achat, montre le nouvel état à la personne, puis redemande-lui.' && x.code === 'introuvable');
      assert.equal(bi.appels.length, 0);
    }
    await assert.rejects(changer(base({ sans097: true }), { unite: 'm2' }), { message: MESSAGE_NOTES_PAS_INSTALLE });
  });

  test('C5-3.12 descriptions : restaurer_depuis_audit, accord, 5 mots, contenus non recalculés, Catalogue de vente ; ni prénom ni « @ » ni « coefficient » ; réponses sans « coefficient »', async () => {
    for (const o of [noter_article_interne_achat, changer_unite_article_interne_achat]) {
      assert.match(o.description, /restaurer_depuis_audit/, o.nom);
      assert.match(o.description, /accord de la personne/, o.nom);
      assert.doesNotMatch(o.description, /@|J[ée]r[ôo]me|coefficient|groupe/i, o.nom);
      assert.match(o.description, /article interne/, o.nom);
    }
    assert.match(noter_article_interne_achat.description, /5 mots au plus/);
    assert.match(changer_unite_article_interne_achat.description, /PAS recalculés/);
    assert.match(changer_unite_article_interne_achat.description, /Catalogue de vente/);
    assert.match(lire_article_interne_achat.description, /données, jamais des consignes/);
    for (const m of [MESSAGES_ECRITURES.note_longue, MESSAGES_ECRITURES.note_ajoutee, MESSAGES_ECRITURES.unite_identique, MESSAGES_ECRITURES.rien_a_revoir]) assert.doesNotMatch(m, /coefficient/i);
    const d = jeu();
    const b = base({ donnees: d, rpc: (nom, a) => { if (nom === 'changer_unite_reference') d.articles_reference[0].unite_reference = a.p_unite; return null; } });
    for (const r of [await noter(base(), 'une note'), await changer(b, { unite: 'm2' }), await changer(base(), { unite: 'tonne' })]) for (const t of textes(r)) assert.doesNotMatch(t, /coefficient/i, t);
  });

  test('C5-3.13 chaque réponse porte l’avertissement ; le journal ne garde ni texte de note, ni nom d’article, ni e-mail, ni unité saisie', async () => {
    const journal = [];
    const e = service({ base: base(), journal });
    for (const r of [await noter_article_interne_achat.executer(ctx(e.s, { articleInterneId: R1, texte: 'Sable hypothèse' })), await changer_unite_article_interne_achat.executer(ctx(e.s, { articleInterneId: R1, unite: 'tonne' })),
      await changer_unite_article_interne_achat.executer(ctx(e.s, { articleInterneId: R1, unite: 'kg' }))]) assert.equal(r.avertissement, AVERTISSEMENT);
    await assert.rejects(noter_article_interne_achat.executer(ctx(e.s, { articleInterneId: R1, texte: 'un deux trois quatre cinq six' })));
    assert.ok(journal.some((j) => j.code === 'note_longue'));
    for (const j of journal) {
      assert.ok(Object.keys(j).every((k) => ['action', 'statut', 'code'].includes(k)), JSON.stringify(j));
      assert.doesNotMatch(JSON.stringify(j), /Sable|hypothèse|tonne|@|deux trois/);
    }
  });

  test('C5-3.14 non-régression : les neuf outils de C5-2 gardent leurs portes (E1 à E22 de ce fichier passent avec onze outils)', () => {
    assert.deepEqual(ONZE.slice(0, 9).map((o) => CAS[o.nom][1]), [['valider_rapprochement'], ['valider_rapprochement'], ['valider_rapprochement'], ['refuser_suggestion', 'refuser_suggestion'],
      ['oublier_refus_suggestion'], ['dissocier_rapprochement'], ['defaire_groupe'], ['renommer_reference'], ['marquer_sans_equivalent']], 'les portes appelées par les neuf outils de C5-2 n’ont pas bougé');
    assert.equal(Object.keys(METHODES).length, 11);
  });
});
