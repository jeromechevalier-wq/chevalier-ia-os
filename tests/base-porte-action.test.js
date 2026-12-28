// PR A6 (28/11/2026) : les actions des Achats passent par UNE porte (18/12/2026 : l'archivage n'existe plus, les tests de la machinerie utilisent « démarquer test »), commune à l'écran, au MCP et à n8n (route POST /action/<nom> de basePorte,
// service functions/src/base/achats-base.js). Faux `pg` en mémoire, faux vérificateur de jeton : aucune base réelle, aucun réseau. Adresses en exemple.fr / exemple.test.
// Le vrai PostgreSQL (règles de la base, qui et par où réellement écrits) : outils/base/tester-porte.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import { analyserRoute, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  MESSAGE_NOM_PRIS, MESSAGE_SANS_SIREN_AGENCE, MESSAGES_FICHES, REFUS_COMPLETER_SIREN, MESSAGE_SIREN_PAS_INSTALLE,
  actionDuRefus,
  creerServiceAchatsBase, ligneDeJournalAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, DETAILS_REFUS, MESSAGE_TEST_PAR_FOURNISSEUR, MESSAGE_INTROUVABLE,
  MESSAGE_REFUS_BASE, MESSAGE_ACCES_REFUSE, MESSAGE_PERSONNE, MESSAGE_CLE_FIGEE, traduireErreurAchats, MESSAGE_ESSAI_RESERVE,
  NOTE_MAX, MESSAGE_FOURNISSEUR_EXISTE, MESSAGES_CREATION, reponseAnnuaire, MESSAGE_PERIODE_INCONNUE, MESSAGE_REGLAGE_PAR_ECRAN,
  FONCTIONS_ACHATSBASE, MESSAGES_GESTES, MESSAGES_MOTIF, MESSAGE_IBAN_FAUX_AILLEURS, MESSAGE_DEJA_TRAITEE, MESSAGE_DOUBLON_ACCEPTEE, reponseAnnulationRejet, MESSAGE_ARTICLE_INTROUVABLE, MESSAGE_AGENCE_NON_CREEE, MESSAGE_CODE_CHANTIER_FIGE,
  MESSAGE_APPEL_PAS_INSTALLE, MESSAGE_REFUS_RETIRE, MESSAGE_APPEL_VIDE, reponseAppel, MESSAGE_UNITE_INCONNUE, MESSAGE_SOUCI,
} from '../functions/src/base/achats-base.js';
import { creerServiceAjout, ACTION_AJOUTER_FACTURE, ACTION_AJOUTER_FACTURE_MAIN, ACTION_JOINDRE_PDF } from '../functions/src/base/ajout-facture.js';
import { creerServiceLecture, ACTIONS_LECTURE } from '../functions/src/base/lecture-courrier.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { lireReponseAnnuaire, creerChercheurEntreprise, causeEchecAnnuaire, ADRESSE_ANNUAIRE, DELAI_ANNUAIRE_MS, ESSAIS_ANNUAIRE } from '../functions/src/base/annuaire-entreprises.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const F = '00000000-0000-4000-8000-000000000001';
const FONCTIONS = [
  { nom: 'confirmer_iban', ensemble: true, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_iban', 'p_facture_id', 'p_moyen', 'p_qui', 'p_qui_id', 'iban_id', 'existait'], modes: ['i', 'i', 'i', 'i', 'i', 'i', 't', 't'], types: ['uuid', 'text', 'uuid', 'text', 'text', 'uuid'] },
  { nom: 'confirmer_iban_alerte', ensemble: true, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_iban', 'p_facture_id', 'p_moyen', 'p_raisons_vues', 'p_qui', 'p_qui_id', 'iban_id', 'existait'], modes: ['i', 'i', 'i', 'i', 'i', 'i', 'i', 't', 't'], types: ['uuid', 'text', 'uuid', 'text', 'text[]', 'text', 'uuid'] },
  { nom: 'declarer_iban_faux', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_iban', 'p_facture_id', 'p_reponse', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid', 'text', 'text', 'uuid'] },
  { nom: 'revoquer_iban_type', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_motif', 'p_type', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'uuid'] },
  { nom: 'modifier_fournisseur', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
  { nom: 'modifier_article_fournisseur', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
  { nom: 'modifier_agence', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
  { nom: 'ajouter_agence', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_siret', 'p_nom_agence', 'p_ville', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'text', 'uuid'] },
  { nom: 'creer_article_reference', ensemble: false, composite: false, vide: false, noms: ['p_nom', 'p_unite_reference', 'p_qui', 'p_qui_id'], modes: [], types: ['text', 'text', 'text', 'uuid'] },
  { nom: 'renommer_reference', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_nom', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
  // A1 (022 et 005) : les gestes qui quittent n8n.
  { nom: 'decider_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_decision', 'p_etablissement_id', 'p_chantier_id', 'p_motif', 'p_alertes', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid', 'uuid', 'text', 'jsonb', 'text', 'uuid'] },
  { nom: 'rouvrir_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_motif', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] },
  { nom: 'relier_facture_chantier', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_chantier_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'text', 'uuid'] },
  // A32 (026) : changer le chantier d'une facture déjà reliée ; A66 (034) : avec l'ancien chantier attendu.
  { nom: 'changer_chantier_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_ancien_chantier_id', 'p_chantier_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'uuid', 'text', 'uuid'] },
  { nom: 'creer_agence_et_fournisseur', ensemble: true, composite: false, vide: false, noms: ['p_siret', 'p_siren', 'p_nom_fournisseur', 'p_nom_agence', 'p_ville', 'p_qui', 'p_qui_id', 'agence_id', 'entreprise_id', 'existait'], modes: ['i', 'i', 'i', 'i', 'i', 'i', 'i', 't', 't', 't'], types: ['text', 'text', 'text', 'text', 'text', 'text', 'uuid'] },
  { nom: 'creer_chantier', ensemble: false, composite: false, vide: false, noms: ['p_nom', 'p_code', 'p_client', 'p_adresse', 'p_budget_ht', 'p_statut', 'p_date_debut', 'p_date_fin_prevue', 'p_qui', 'p_qui_id'], modes: [], types: ['text', 'text', 'text', 'text', 'numeric', 'text', 'date', 'date', 'text', 'uuid'] },
  { nom: 'modifier_chantier', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
  { nom: 'valider_rapprochement', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_article_reference_id', 'p_coefficient', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'refuser_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'reprendre_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'dissocier_rapprochement', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'annuler_refus_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_article_reference_id', 'p_coefficient', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'numeric', 'text', 'uuid'] },
  // 040 : « Autoriser l’IA à le reproposer ».
  { nom: 'oublier_refus_suggestion', ensemble: false, composite: false, vide: true, noms: ['p_article_fournisseur_id', 'p_article_reference_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'text', 'uuid'] },
  // A75 (035) : « Sans équivalent » (rend l'identifiant de l'article interne).
  { nom: 'marquer_sans_equivalent', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  // 043 (idée 13) : décider d'une hausse (rend l'identifiant de la décision).
  { nom: 'decider_hausse', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_decision', 'p_date_prix_vu', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'date', 'numeric', 'text', 'uuid'] },
  { nom: 'accepter_hausses', ensemble: false, composite: false, vide: false, noms: ['p_hausses', 'p_qui', 'p_qui_id'], modes: [], types: ['jsonb', 'text', 'uuid'] },
  { nom: 'regler_periode_achats', ensemble: false, composite: false, vide: false, noms: ['p_mois', 'p_qui', 'p_qui_id'], modes: [], types: ['integer', 'text', 'uuid'] }, // 044
  // 048 : noter le résultat d'une négociation (rend l'identifiant du résultat).
  { nom: 'noter_resultat_decision', ensemble: false, composite: false, vide: false, noms: ['p_decision_id', 'p_resultat', 'p_prix_obtenu', 'p_date_fin', 'p_note', 'p_qui', 'p_qui_id', 'p_somme_remboursee'], modes: [], types: ['uuid', 'text', 'numeric', 'date', 'text', 'text', 'uuid', 'numeric'] },
  // 052 (« À négocier ») : mettre une ligne à négocier, noter le contact (chacune rend l'identifiant de la décision). Une base SANS 052 ne les a pas (voir FONCTIONS_SANS_052).
  { nom: 'mettre_a_negocier_ligne', ensemble: false, composite: false, vide: false, noms: ['p_ligne_id', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'noter_contact_decision', ensemble: false, composite: false, vide: false, noms: ['p_decision_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'noter_suivi_decision', ensemble: false, composite: false, vide: false, noms: ['p_decision_id', 'p_note', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'uuid'] }, // 053 : la note de suivi seule
  // 051 : contester le prix d'une ligne, noter le résultat de la contestation, accepter le nouveau prix (chacune rend un identifiant).
  { nom: 'contester_prix_ligne', ensemble: false, composite: false, vide: false, noms: ['p_ligne_id', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'noter_resultat_contestation', ensemble: false, composite: false, vide: false, noms: ['p_contestation_id', 'p_resultat', 'p_montant_obtenu', 'p_note', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'numeric', 'text', 'text', 'uuid'] },
  { nom: 'accepter_prix_ligne', ensemble: false, composite: false, vide: false, noms: ['p_ligne_id', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'numeric', 'text', 'uuid'] },
  // A43 b (029) : défaire tout un groupe.
  { nom: 'defaire_groupe', ensemble: false, composite: false, vide: true, noms: ['p_article_reference_id', 'p_article_fournisseur_ids', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid[]', 'text', 'uuid'] },
  // A48 et A49 (028).
  { nom: 'saisir_iban', ensemble: true, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_iban', 'p_qui', 'p_qui_id', 'saisie_id', 'existait', 'etat'], modes: ['i', 'i', 'i', 'i', 't', 't', 't'], types: ['uuid', 'text', 'text', 'uuid'] },
  // A64 (036) : marquer ou démarquer une facture de test.
  { nom: 'marquer_test_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_test', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'boolean', 'text', 'uuid'] },
  { nom: 'creer_fournisseur', ensemble: true, composite: false, vide: false, noms: ['p_siren_ou_siret', 'p_nom', 'p_ville', 'p_email', 'p_iban', 'p_verifie_au_telephone', 'p_qui', 'p_qui_id', 'fournisseur_id', 'agence_id', 'saisie_id', 'etat_iban'], modes: ['i', 'i', 'i', 'i', 'i', 'i', 'i', 'i', 't', 't', 't', 't'], types: ['text', 'text', 'text', 'text', 'text', 'boolean', 'text', 'uuid'] },
];
/** Le catalogue d'une base qui n'a PAS encore 052 : sans les deux gestes nouveaux, et noter_resultat_decision sans la somme remboursée. */
const FONCTIONS_SANS_052 = FONCTIONS.filter((f) => !['mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision'].includes(f.nom)).map((f) => (f.nom === 'noter_resultat_decision'
  ? { ...f, noms: f.noms.filter((n) => n !== 'p_somme_remboursee'), types: f.types.slice(0, -1) } : f));
/** 053 : le catalogue d'une base qui a 052 mais PAS encore 053 : tout, sauf la note de suivi seule. */
const FONCTIONS_SANS_053 = FONCTIONS.filter((f) => f.nom !== 'noter_suivi_decision');
const erreurPg = (detail, message = 'texte interne de pg : facture 1234 secrète') => Object.assign(new Error(message), { code: 'P0001', detail });

/** Faux `pg` : note chaque requête ; `repondre(sql, valeurs)` rend { rows } ou lève. */
function fausseBase(repondre = () => ({ rows: [] }), fonctions = FONCTIONS) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer() {},
    };
  };
  const reglages = () => journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"))?.valeurs ?? null;
  return { ouvrir, journal, ouvertures, sqls: () => journal.map((j) => j.sql), reglages, appels: () => journal.filter((j) => /"(marquer_test_facture|confirmer_iban|confirmer_iban_alerte|declarer_iban_faux|revoquer_iban_type)"/.test(j.sql)) };
}

const JETONS = {
  bon: { email: 'Lea@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  autreEspace: { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: 'autre-espace' },
  // A41 : le compte de Jérôme (adresse d'exemple ; la vraie liste est COMPTES_BASE, injectée par functions/src/index.js) et un lecteur d'un client.
  jerome: { email: 'Jerome@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  lecteur: { email: 'lecteur@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
};

function monter({ base = fausseBase(), comptes = ['lea@exemple.fr'], config = async () => CONFIG, sansService = false, chercherEntreprise = null, comptesEssai = [] } = {}) {
  const evenements = [];
  const evenementsService = [];
  const service = creerServiceAchatsBase({ lireConfiguration: config, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => comptes.includes(e), chercherEntreprise, comptesEssai, journal: (e) => evenementsService.push(e) });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: config,
    lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => comptes.includes(email),
    ouvrirConnexion: base.ouvrir,
    originesParDefaut: () => [ORIGINE],
    stockage: {},
    serviceAchats: sansService ? null : service,
    journal: (e) => evenements.push(e),
  });
  return { gestionnaire, service, base, evenements, evenementsService };
}

async function appeler(p, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; },
    end() { return this; },
    json() { return JSON.parse(this.corps); },
  };
  await p.gestionnaire({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('A6 route /action de la porte (écran et n8n)', () => {
  test('A6-1 écran : une action de la porte (démarquer « test »), la personne = l’e-mail VÉRIFIÉ du jeton (p_qui et app.utilisateur), par où = ecran, rôle porte, réponse { ok: true }', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true });
    const s = p.base.sqls();
    assert.equal(s[0], 'begin');
    assert.equal(s[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[0], p.base.reglages()[1], p.base.reglages()[4]], [ESPACE, 'lea@exemple.fr', 'ecran']);
    const [appel] = p.base.appels();
    assert.match(appel.sql, /^select public\."marquer_test_facture"\("p_facture_id" => \$1::uuid, "p_test" => \$2::boolean, "p_qui" => \$3::text\)$/);
    assert.deepEqual(appel.valeurs, [F, false, 'lea@exemple.fr']);
    assert.equal(s.at(-1), 'commit');
  });

  test('A6-3 n8n : POST /action/modifier_agence avec X-Porte-Cle → qui = « n8n », par où = n8n, rôle robot_reflets ; un geste « une personne seulement » lui est refusé (403)', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/modifier_agence', { entetes: N8N, corps: { id: F, champs: { ville: 'Essai' } } });
    assert.equal(r.statut, 200, r.corps);
    assert.equal(p.base.sqls()[1], 'set local role robot_reflets');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['n8n', 'n8n']);
    const p2 = monter();
    const r2 = await appeler(p2, 'POST', '/action/demarquer_test_facture', { entetes: N8N, corps: { facture_id: F } });
    assert.equal(r2.statut, 403);
    assert.equal(r2.json().code, 'personne_obligatoire');
    assert.equal(p2.base.ouvertures.n, 0);
    // 18/12/2026 : archiver_facture et desarchiver_facture n'existent plus (migration 117) : plus d'ancien appel RPC à garder ouvert.
    assert.ok(!RPC_INTERDITES_N8N.includes('archiver_facture') && !RPC_INTERDITES_N8N.includes('desarchiver_facture'));
  });

  test('A6-4 refus de la BASE traduits par leur code : introuvable (autre espace aussi), facture de test par fournisseur, code inconnu ; jamais le texte de pg', async () => {
    const cas = [
      ['demarquer_test_facture', 'test_par_fournisseur', 409, MESSAGE_TEST_PAR_FOURNISSEUR],
      ['demarquer_test_facture', 'facture_introuvable', 404, MESSAGE_INTROUVABLE],
      ['marquer_test_facture', 'autre_chose_inconnue', 400, MESSAGE_REFUS_BASE],
    ];
    for (const [action, detail, statut, message] of cas) {
      const base = fausseBase((sql) => { if (sql.includes('"marquer_test_facture"')) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps: { facture_id: F } });
      assert.equal(r.statut, statut, detail);
      assert.equal(r.json().message, message, detail);
      assert.equal(r.json().code, Object.hasOwn(DETAILS_REFUS, detail) ? detail : 'refus_base');
      assert.ok(!r.corps.includes('pg') && !r.corps.includes('1234'), r.corps);
      assert.ok(base.sqls().includes('rollback'), 'transaction annulée');
      assert.ok(!base.sqls().includes('commit'));
    }
    // Autres erreurs : base injoignable → 503 sans détail ; erreur inconnue → 500, message fixe.
    const coupee = monter({ base: fausseBase(() => { throw new ErreurConnexionBase('x', 'connexion'); }) });
    const r1 = await appeler(coupee, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r1.statut, 503);
    const bizarre = monter({ base: fausseBase(() => { throw Object.assign(new Error('relation "x" secret'), { code: 'XX000' }); }) });
    const r2 = await appeler(bizarre, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r2.statut, 500);
    assert.ok(!r2.corps.includes('secret'));
  });

  test('A6-5 marquer « test » : même route, même personne, même par où', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/marquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 200);
    assert.deepEqual(p.base.appels()[0].valeurs, [F, true, 'lea@exemple.fr']);
    assert.equal(p.base.reglages()[4], 'ecran');
  });

  test('A6-7 refusés AVANT d’ouvrir la base : action hors liste, GET, demande sans facture_id ou mal formée, clé en trop (p_qui, qui, espace_id), corps tableau, porte sans service, compte non autorisé, jeton d’un autre espace', async () => {
    const cas = [
      ['POST', '/action/effacer_facture', NAV, { facture_id: F }, 404],
      ['POST', '/action/poser_socle', N8N, {}, 404],
      ['GET', '/action/demarquer_test_facture', NAV, undefined, 405],
      ['PATCH', '/action/demarquer_test_facture', N8N, { facture_id: F }, 405],
      ['POST', '/action/demarquer_test_facture', NAV, {}, 400],
      ['POST', '/action/demarquer_test_facture', NAV, { facture_id: 'pas-un-uuid' }, 400],
      ['POST', '/action/demarquer_test_facture', NAV, { facture_id: 42 }, 400],
      ['POST', '/action/demarquer_test_facture', NAV, { facture_id: F, p_qui: 'pirate@exemple.fr' }, 400],
      ['POST', '/action/demarquer_test_facture', N8N, { facture_id: F, qui: 'pirate@exemple.fr' }, 400],
      ['POST', '/action/demarquer_test_facture', NAV, { facture_id: F, espace_id: 'autre-espace' }, 400],
      ['POST', '/action/demarquer_test_facture', NAV, [{ facture_id: F }], 400],
      ['POST', '/action/demarquer_test_facture', { Authorization: 'Bearer autreEspace' }, { facture_id: F }, 403],
      ['POST', '/action/demarquer_test_facture', {}, { facture_id: F }, 401],
      ['POST', '/action/demarquer_test_facture/en_trop', NAV, { facture_id: F }, 404],
      ['POST', '/action/Demarquer', NAV, { facture_id: F }, 404],
    ];
    for (const [methode, url, entetes, corps, statut] of cas) {
      const p = monter();
      const r = await appeler(p, methode, url, { entetes, corps });
      assert.equal(r.statut, statut, `${methode} ${url} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0, `${methode} ${url} : base jamais ouverte`);
    }
    const nonAutorise = monter({ comptes: [] });
    assert.equal((await appeler(nonAutorise, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } })).statut, 403);
    assert.equal(nonAutorise.base.ouvertures.n, 0);
    const sans = monter({ sansService: true });
    assert.equal((await appeler(sans, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } })).statut, 404);
    assert.equal(sans.base.ouvertures.n, 0);
    // La route : un nom simple seulement.
    assert.deepEqual(analyserRoute('POST', '/action/demarquer_test_facture'), { type: 'action', nom: 'demarquer_test_facture' });
    assert.deepEqual(analyserRoute('POST', '/basePorte/action/marquer_test_facture'), { type: 'action', nom: 'marquer_test_facture' });
    for (const c of ['/action', '/action/', '/action/a-b', '/action/x/y', `/action/${'a'.repeat(61)}`]) assert.deepEqual(analyserRoute('POST', c), { type: 'inconnu' }, c);
    assert.deepEqual([...ACTIONS_ACHATSBASE], ['creer_fournisseur', 'chercher_entreprise',
      'modifier_fournisseur', 'completer_siren_fournisseur' /* 159 (AG1b) : SV-11, à la fin de ce fichier */, 'modifier_article_fournisseur', 'modifier_agence', 'ajouter_agence', 'creer_article_reference', 'renommer_reference',
      'ajouter_note_article_reference', 'changer_unite_reference', // 097 (C3-1) : achatsarticles-notes-unite.test.js
      'refuser_facture', 'rouvrir_facture',
      'choisir_agence_facture', 'compter_essai', // 145 : achats-compter-facture.test.js
      'rejeter_facture', 'annuler_rejet_facture', 'supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl', /* 206 */ // 113 : achats-rejet-porte.test.js
      'saisir_facture_main', 'saisir_bon_main' /* 233 : achatsfactures-saisie-bon-porte.test.js */, 'refuser_meme_facture', // 121 : facture-a-la-main.test.js
      'confirmer_meme_facture', 'trancher_ecart_saisie_facture', // 128 : facture-meme-oui.test.js
      'defaire_meme_facture', // 198 (R9d) : facture-deux-differentes.test.js
      'acquitter_point_facture', 'annuler_acquittement_point', // 142 : achats-points-acquittes-porte.test.js
      'relier_chantier', 'changer_agence' /* 143 : achats-corriger-sans-rouvrir.test.js */, 'poser_agence', 'retirer_agence' /* 175 : achatsfactures-liste-de-choix.test.js */, 'changer_chantier', 'creer_agence', 'creer_chantier', 'modifier_chantier',
      'valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement', 'defaire_groupe', 'annuler_refus_suggestion', 'oublier_refus_suggestion',
      'marquer_test_facture', 'demarquer_test_facture', 'marquer_sans_equivalent', 'decider_hausse', 'accepter_hausses', 'noter_resultat_decision',
      'mettre_a_negocier_ligne', 'suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation', // 156 : achats-negociation-porte.test.js
      'noter_contact_decision', 'noter_suivi_decision',
      'contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne', 'regler_periode_achats',
      'regler_controles_factures_source', // 138 (A1a) : achatsfactures-statut-controles.test.js
      'changer_vendu_chantier', 'regler_mode_rentabilite', // 187 : rentabilite-porte.test.js
      'poser_taux_personne', 'enregistrer_heures_semaine', // 208 : rentabilite-heures-porte.test.js
      'reconnaitre_iban', 'retirer_iban_reconnu', 'retirer_nom_chantier_lu' /* 136 (AF5a) : achats-affectation-porte.test.js */, 'regler_mode_choix_ia' /* 177 : achatsfactures-liste-de-choix.test.js */, 'dire_personne_lue', 'personnes_lues_facture', 'personnes_lues_retenues' /* 220 : achats-personne-lue-porte.test.js */, 'affecter_compte', 'regler_mode_compte', 'supprimer_lien_compte' /* 181 : achatsfactures-comptes.test.js */, 'regler_mode_categorie', 'supprimer_lien_categorie' /* 190 : achatsfactures-categories-memoire.test.js */, 'regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl' /* 225 : bl-pas-de-bl.test.js */, 'affecter_facture', 'affecter_tache' /* 245 : achats-affectation-tache-porte.test.js */,
      'valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl', // 157 : bl-liens-porte.test.js
      'rejeter_bl', 'annuler_rejet_bl', // 242 : bons en double
      'corriger_bon', // 246 : la fiche d'un bon (bl-fiche-porte.test.js)
      'choisir_bl', 'choisir_bl_bon', // 222 : bl-liens-porte.test.js
      'corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables',
      'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur',
      'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes'], 'liste fermée : ajouter une action = une ligne + ses tests (AF1 : AF1.N1 à AF1.N7 ; C3-1 : C3-1.7 et C3-1.8 ; A2-2 : A22.12 ; PR 7b : regler_lecture_factures_moteur ; A18 : V5 ; 062 : NC-3 ; A1 ; A32 ; A43 b ; A57 ; 040 ; A75 ; A64 ; 043 : H-P1 à H-P5 ; 048 : NG-P1 à NG-P5 ; 051 : S9 et S10 ; 044 : PE-P1 à PE-P5 ; 052 : AN-P1 à AN-P6 ; 121 : tests/facture-a-la-main.test.js)');
  });

  test('A6-7b porte pas branchée (secret absent) → 503 « pas branchée », rien n’est ouvert', async () => {
    const p = monter({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
    const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 503);
    assert.equal(p.base.ouvertures.n, 0);
  });

  test('A6-10 journaux : ni e-mail, ni identifiant de facture, ni message de pg', async () => {
    const base = fausseBase((sql) => { if (sql.includes('"marquer_test_facture"')) throw erreurPg('test_par_fournisseur'); return { rows: [] }; });
    const p = monter({ base });
    await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: N8N, corps: { facture_id: F, qui: 'pirate@exemple.fr' } });
    const p2 = monter();
    await appeler(p2, 'POST', '/action/marquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    const lignes = [...p.evenementsService, ...p2.evenementsService].map(ligneDeJournalAchatsBase).join('\n') + JSON.stringify([...p.evenements, ...p2.evenements]);
    assert.ok(p.evenementsService.length >= 2 && p2.evenementsService.length === 1, 'chaque appel est journalisé');
    assert.deepEqual(Object.keys(JSON.parse(ligneDeJournalAchatsBase({ action: 'demarquer_test_facture', statut: 'ok', dureeMs: 3, email: 'lea@exemple.fr', facture_id: F }))).sort(), ['action', 'dureeMs', 'message', 'severity', 'statut']);
    for (const interdit of ['exemple.fr', F, '00000000', 'pg', '1234', 'secrète']) assert.ok(!lignes.includes(interdit), `${interdit} dans le journal`);
    assert.match(lignes, /test_par_fournisseur/);
  });
});

describe('A6 service des Achats : voies d’assistant (appelées dans le processus du serveur MCP, jamais par HTTP)', () => {
  test('A6-2 assistant : par où = assistant:claude, assistant:chatgpt ou assistant ; la personne = l’e-mail de la connexion ; rôle porte', async () => {
    for (const [voie, parOu] of [['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt'], ['assistant', 'assistant']]) {
      const base = fausseBase();
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr' });
      assert.deepEqual(await s.executer({ voie, email: ' Lea@Exemple.fr ' }, { action: 'demarquer_test_facture', facture_id: F }), { ok: true });
      assert.equal(base.sqls()[1], 'set local role porte');
      assert.deepEqual([base.reglages()[1], base.reglages()[4]], ['lea@exemple.fr', parOu], voie);
      assert.deepEqual(base.appels()[0].valeurs, [F, false, 'lea@exemple.fr']);
    }
  });

  test('A6-2b assistant SANS compte autorisé (ou sans contrôle injecté, ou contrôle en panne) : refusé avant d’ouvrir la base, plafond non consommé ; voie inconnue refusée', async () => {
    for (const estCompteAutorise of [async () => false, null, async () => { throw new Error('panne'); }]) {
      const base = fausseBase();
      let reserve = 0;
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise });
      await assert.rejects(s.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr', avantEcriture: async () => { reserve += 1; } }, { action: 'demarquer_test_facture', facture_id: F }), { statut: 403, message: MESSAGE_ACCES_REFUSE });
      assert.equal(base.ouvertures.n, 0);
      assert.equal(reserve, 0);
    }
    const base = fausseBase();
    const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async () => true });
    for (const voie of ['robot', 'porte', undefined, 'ecran']) await assert.rejects(s.executer({ voie, email: 'lea@exemple.fr' }, { action: 'demarquer_test_facture', facture_id: F }), { code: 'voie_refusee' }, String(voie));
    await assert.rejects(s.executer({ voie: 'navigateur', email: '' }, { action: 'demarquer_test_facture', facture_id: F }), { code: 'acces_refuse' });
    assert.equal(base.ouvertures.n, 0);
    // Le plafond de l'assistant est réservé APRÈS les contrôles, AVANT d'ouvrir la base ; une erreur du plafond remonte telle quelle.
    const ordre = [];
    const b2 = fausseBase(() => { ordre.push('base'); return { rows: [] }; });
    const s2 = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b2.ouvrir, estCompteAutorise: async () => true });
    await s2.executer({ voie: 'assistant', email: 'lea@exemple.fr', avantEcriture: async () => { ordre.push('plafond'); } }, { action: 'demarquer_test_facture', facture_id: F });
    assert.deepEqual(ordre, ['plafond', 'base']);
    const limite = Object.assign(new Error('Plafond'), { name: 'ErreurLimite' });
    await assert.rejects(s2.executer({ voie: 'assistant', email: 'lea@exemple.fr', avantEcriture: async () => { throw limite; } }, { action: 'demarquer_test_facture', facture_id: F }), { name: 'ErreurLimite' });
  });

  test('A6-8b branchement : basePorte reçoit le service des Achats ; aucune nouvelle fonction exportée ; le service n’importe ni pg ni le connecteur', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /serviceAchats: serviceAchatsPorte/);
    assert.match(index, /serviceCourrier: serviceCourrierPorte/); // PR 3 du Courrier : la route /action sert aussi le Courrier
    assert.match(index, /creerServiceAchatsBase\(/);
    assert.ok(!/export const achats(?!LireFacturesCourrier|RelireAFond|LireBlCourrier|CarnetsPassage|CadresScansReception|ControlesNuit)/i.test(index), 'aucune nouvelle entrée publique (hors les routines planifiées : lecture, PR 7b du Courrier, relecture à fond, RF-2, lecture du numéro des BL, rapprochement PR A, passage du jour des carnets, 156, cadres des scans à la réception, T56, et contrôle de nuit du statut des contrôles, A1b)');
    const code = readFileSync(new URL('../functions/src/base/achats-base.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/cloud-sql-connector|from ['"]pg['"]/.test(code));
    assert.ok(!/webhook|demander_ticket/i.test(code), 'plus de ticket ni de webhook pour les actions des Achats');
  });
});



// ─── Spec 13, PR 13a (migration 110) : « Ce fournisseur vend » : un geste de personne, n8n refusé AVANT la base (B1) ───
describe('13a-11 « vend » par la porte d’action', () => {
  const ID = '00000000-0000-4000-8000-0000000000a2';
  test('13a-11 écran : { vend } passe tel quel à la fonction (services, null) ; n8n : 403 personne_obligatoire, base jamais ouverte ; n8n garde le nom et l’e-mail', async () => {
    for (const vend of ['services', null]) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs: { vend } } });
      assert.equal(r.statut, 200, r.corps);
      const appel = p.base.journal.find((j) => j.sql.includes('"modifier_fournisseur"'));
      assert.equal(appel.valeurs[1], JSON.stringify({ vend }));
    }
    const n = monter();
    const r = await appeler(n, 'POST', '/action/modifier_fournisseur', { entetes: N8N, corps: { id: ID, champs: { vend: 'services' } } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [403, 'personne_obligatoire', MESSAGE_PERSONNE]);
    assert.equal(n.base.ouvertures.n, 0);
    const avecNom = monter();
    assert.equal((await appeler(avecNom, 'POST', '/action/modifier_fournisseur', { entetes: N8N, corps: { id: ID, champs: { nom: 'Nom', vend: 'materiaux' } } })).statut, 403, 'avec le nom dans la même demande : refusé aussi');
    assert.equal(avecNom.base.ouvertures.n, 0);
    assert.equal((await appeler(monter(), 'POST', '/action/modifier_fournisseur', { entetes: N8N, corps: { id: ID, champs: { nom: 'Nom' } } })).statut, 200, 'n8n garde le nom (fonctionnalité gardée)');
  });
  test('211 « sous_traitant » : booléen seulement ; n8n : 403 avant la base ; écran : passe tel quel à la fonction', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs: { sous_traitant: true } } });
    assert.equal(r.statut, 200, r.corps);
    assert.equal(p.base.journal.find((j) => j.sql.includes('"modifier_fournisseur"')).valeurs[1], JSON.stringify({ sous_traitant: true }));
    const n = monter();
    const refuse = await appeler(n, 'POST', '/action/modifier_fournisseur', { entetes: N8N, corps: { id: ID, champs: { sous_traitant: true } } });
    assert.deepEqual([refuse.statut, refuse.json().code], [403, 'personne_obligatoire']);
    assert.equal(n.base.ouvertures.n, 0);
    const texte = monter();
    assert.equal((await appeler(texte, 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs: { sous_traitant: 'oui' } } })).statut, 400);
    assert.equal(texte.base.ouvertures.n, 0);
  });
  test('13a-11 le refus « personne_obligatoire » de la base (cadenas de 090) est traduit pour cette action (403, plus « refus_base »)', () => {
    const e = traduireErreurAchats(erreurPg('personne_obligatoire'), 'modifier_fournisseur');
    assert.deepEqual([e.statut, e.code, e.message], [403, 'personne_obligatoire', MESSAGE_PERSONNE]);
  });
});

// ─── PR A41 (027) : la case « fournisseur d'essai », Jérôme seul (identité contrôlée côté serveur à chaque appel) ───
describe('A41-3 la case « fournisseur d’essai » : seul Jérôme, par l’écran', () => {
  const ID = '00000000-0000-4000-8000-0000000000a1';
  const JEROME = ['jerome@exemple.fr'];
  const essai = (valeur = true) => ({ id: ID, champs: { essai: valeur } });

  test('A41-3 Jérôme (voie de l’écran, e-mail vérifié de la liste) coche et décoche : la fonction reçoit { essai } en jsonb', async () => {
    for (const valeur of [true, false]) {
      const p = monter({ comptes: ['lea@exemple.fr', 'jerome@exemple.fr'], comptesEssai: JEROME });
      const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: { ...NAV, Authorization: 'Bearer jerome' }, corps: essai(valeur) });
      assert.equal(r.statut, 200, r.corps);
      const appel = p.base.journal.find((j) => j.sql.includes('"modifier_fournisseur"'));
      assert.deepEqual([appel.valeurs[1], appel.valeurs.at(-1), p.base.reglages()[4]], [JSON.stringify({ essai: valeur }), 'jerome@exemple.fr', 'ecran']);
    }
  });

  test('A41-3 refus 1/4 : un éditeur d’un client (compte autorisé de la maison, pas Jérôme) → 403, base jamais ouverte', async () => {
    const p = monter({ comptes: ['lea@exemple.fr'], comptesEssai: JEROME });
    const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: essai() });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [403, 'essai_reserve', MESSAGE_ESSAI_RESERVE]);
    assert.equal(p.base.ouvertures.n, 0);
    // Le même éditeur garde le droit de changer le nom (A18 inchangée), mais pas avec la case dans la même demande.
    assert.equal((await appeler(monter({ comptesEssai: JEROME }), 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs: { nom: 'Nom' } } })).statut, 200);
    assert.equal((await appeler(monter({ comptesEssai: JEROME }), 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs: { nom: 'Nom', essai: false } } })).statut, 403);
  });

  test('A41-3 refus 2/4 : un lecteur d’un client → 403, base jamais ouverte', async () => {
    const p = monter({ comptes: ['lea@exemple.fr', 'lecteur@exemple.fr'], comptesEssai: JEROME });
    const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: { ...NAV, Authorization: 'Bearer lecteur' }, corps: essai() });
    assert.deepEqual([r.statut, r.json().code], [403, 'essai_reserve']);
    assert.equal(p.base.ouvertures.n, 0);
  });

  test('A41-3 refus 3/4 : le jeton n8n (clé de la porte) → 403, base jamais ouverte', async () => {
    const p = monter({ comptesEssai: JEROME });
    const r = await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: N8N, corps: essai() });
    assert.deepEqual([r.statut, r.json().code], [403, 'essai_reserve']);
    assert.equal(p.base.ouvertures.n, 0);
  });

  test('A41-3 refus 4/4 : un assistant (Claude, ChatGPT, autre), même connecté avec le compte de Jérôme → refusé avant la base, plafond non consommé', async () => {
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      const base = fausseBase();
      let plafond = 0;
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async () => true, comptesEssai: JEROME });
      await assert.rejects(s.executer({ voie, email: 'jerome@exemple.fr', avantEcriture: async () => { plafond += 1; } }, { action: 'modifier_fournisseur', ...essai() }), { statut: 403, code: 'essai_reserve' }, voie);
      assert.deepEqual([base.ouvertures.n, plafond], [0, 0], voie);
    }
  });

  test('A41-3 fermé par défaut : sans liste injectée, même Jérôme est refusé ; « essai » doit être un booléen (texte, null, nombre : 400)', async () => {
    const p = monter({ comptes: ['jerome@exemple.fr'] });
    assert.equal((await appeler(p, 'POST', '/action/modifier_fournisseur', { entetes: { ...NAV, Authorization: 'Bearer jerome' }, corps: essai() })).statut, 403);
    for (const v of ['oui', null, 1]) {
      const q = monter({ comptes: ['jerome@exemple.fr'], comptesEssai: JEROME });
      const r = await appeler(q, 'POST', '/action/modifier_fournisseur', { entetes: { ...NAV, Authorization: 'Bearer jerome' }, corps: { id: ID, champs: { essai: v } } });
      assert.equal(r.statut, 400, String(v));
      assert.equal(q.base.ouvertures.n, 0);
    }
    // La base refuse aussi hors de l'écran (027) : son code est traduit.
    assert.deepEqual([traduireErreurAchats(erreurPg('essai_reserve')).statut, traduireErreurAchats(erreurPg('essai_reserve')).message], [403, MESSAGE_ESSAI_RESERVE]);
  });

  test('A41-3 functions/src/index.js injecte la liste du compte de Jérôme (COMPTES_BASE) dans le service de la porte', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /comptesEssai: COMPTES_BASE/);
  });
});

// ─── PR A18 (021) : fiches fournisseur et agence, articles de référence, par la porte ───
describe('V5 A18 : les 5 actions par la porte (écran, assistant, n8n)', () => {
  const ID = '00000000-0000-4000-8000-0000000000a1';
  const NOUVEL = '00000000-0000-4000-8000-0000000000b2';
  const CAS = [
    ['modifier_fournisseur', { id: ID, champs: { nom: 'Fournisseur Exemple', email: 'compta@exemple.test' } }, /^select public\."modifier_fournisseur"\("p_id" => \$1::uuid, "p_champs" => \$2::jsonb, "p_qui" => \$3::text\)$/],
    ['modifier_agence', { id: ID, champs: { ville: 'Ville Exemple' } }, /^select public\."modifier_agence"\("p_id" => \$1::uuid, "p_champs" => \$2::jsonb, "p_qui" => \$3::text\)$/],
    ['ajouter_agence', { fournisseur_id: ID, nom_agence: 'Agence Nord', ville: 'Ville Exemple' }, /^select public\."ajouter_agence"\("p_fournisseur_id" => \$1::uuid, "p_siret" => \$2::text, "p_nom_agence" => \$3::text, "p_ville" => \$4::text, "p_qui" => \$5::text\) as valeur$/],
    ['creer_article_reference', { nom: 'Ciment', unite_reference: 'sac' }, /^select public\."creer_article_reference"\("p_nom" => \$1::text, "p_unite_reference" => \$2::text, "p_qui" => \$3::text\) as valeur$/],
    ['renommer_reference', { id: ID, nom: 'Ciment gris' }, /^select public\."renommer_reference"\("p_id" => \$1::uuid, "p_nom" => \$2::text, "p_qui" => \$3::text\)$/],
  ];
  const rendus = { ajouter_agence: 'agence_id', creer_article_reference: 'article_reference_id' };
  const baseQuiRend = () => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: NOUVEL }] } : { rows: [] }));

  test('V5 écran : chaque action appelle SA fonction, qui = e-mail vérifié, par où = ecran, rôle porte ; une création rend son identifiant', async () => {
    for (const [action, corps, sqlAttendu] of CAS) {
      const p = monter({ base: baseQuiRend() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 200, `${action} ${r.corps}`);
      assert.deepEqual(r.json(), rendus[action] ? { ok: true, [rendus[action]]: NOUVEL } : { ok: true }, action);
      assert.equal(p.base.sqls()[1], 'set local role porte');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
      const appel = p.base.journal.find((j) => j.sql.includes(`"${action}"`));
      assert.match(appel.sql, sqlAttendu, action);
      assert.equal(appel.valeurs.at(-1), 'lea@exemple.fr', `${action} : p_qui = l’e-mail vérifié`);
      if (action.startsWith('modifier_')) assert.equal(appel.valeurs[1], JSON.stringify(corps.champs), 'champs en jsonb');
    }
  });

  test('V5 n8n : les 5 actions par /action (qui « n8n », rôle robot_reflets) ; /rpc refusé pour les 3 fonctions nouvelles, ouvert pour les deux anciennes (articles de référence)', async () => {
    for (const [action, corps] of CAS) {
      const p = monter({ base: baseQuiRend() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.equal(r.statut, 200, `${action} ${r.corps}`);
      assert.equal(p.base.sqls()[1], 'set local role robot_reflets');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['n8n', 'n8n']);
    }
    for (const f of ['modifier_fournisseur', 'modifier_agence', 'ajouter_agence']) {
      assert.ok(RPC_INTERDITES_N8N.includes(f), f);
      const p = monter();
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: N8N, corps: { p_id: ID } });
      assert.equal(r.statut, 403, f);
    }
    // Correction Fable 1 : les deux anciennes fonctions des articles de référence restent ouvertes à n8n par /rpc.
    for (const f of ['creer_article_reference', 'renommer_reference', 'renommer_article_reference']) assert.ok(!RPC_INTERDITES_N8N.includes(f), f);
    const p = monter({ base: baseQuiRend() });
    const ancien = await appeler(p, 'POST', '/rest/v1/rpc/creer_article_reference', { entetes: N8N, corps: { p_nom: 'Ciment', p_unite_reference: 'sac', p_qui: 'n8n' } });
    assert.equal(ancien.statut, 200, ancien.corps);
  });

  test('NC-3 (062) nom court d\u2019un article fournisseur : l\u2019écran l\u2019écrit (rôle porte, ecran) ; n8n est REFUSÉ par /action (personne_obligatoire) et par /rpc ; demande mal formée refusée avant la base', async () => {
    const corps = { id: ID, champs: { nom_court: 'Planche 27' } };
    const p = monter({ base: baseQuiRend() });
    const r = await appeler(p, 'POST', '/action/modifier_article_fournisseur', { entetes: NAV, corps });
    assert.equal(r.statut, 200, r.corps);
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const appel = p.base.journal.find((j) => j.sql.includes('"modifier_article_fournisseur"'));
    assert.match(appel.sql, /^select public\."modifier_article_fournisseur"\("p_id" => \$1::uuid, "p_champs" => \$2::jsonb, "p_qui" => \$3::text\)$/);
    assert.equal(appel.valeurs[1], JSON.stringify(corps.champs));
    // n8n : refusé avant la base, par la route des actions comme par /rpc.
    const n = monter({ base: baseQuiRend() });
    const rn = await appeler(n, 'POST', '/action/modifier_article_fournisseur', { entetes: N8N, corps });
    assert.deepEqual([rn.statut, rn.json().code], [403, 'personne_obligatoire']);
    assert.equal(n.base.ouvertures.n, 0, 'n8n : la base n\u2019est jamais ouverte');
    assert.ok(RPC_INTERDITES_N8N.includes('modifier_article_fournisseur'));
    const rr = await appeler(monter(), 'POST', '/rest/v1/rpc/modifier_article_fournisseur', { entetes: N8N, corps: { p_id: ID } });
    assert.equal(rr.statut, 403);
    // L\u2019assistant (même compte autorisé) passe par la même porte : la règle n\u2019est écrite qu\u2019à un endroit.
    for (const mauvais of [{ id: ID, champs: {} }, { id: ID, champs: { nom_court: 42 } }, { id: ID, champs: { nom_court: 'x'.repeat(301) } }, { id: 'x', champs: { nom_court: 'x' } }]) {
      const q = monter();
      assert.equal((await appeler(q, 'POST', '/action/modifier_article_fournisseur', { entetes: NAV, corps: mauvais })).statut, 400, JSON.stringify(mauvais));
      assert.equal(q.base.ouvertures.n, 0);
    }
    // Le nom court d\u2019un fournisseur passe par modifier_fournisseur existante (texte ou null pour effacer).
    for (const champs of [{ nom_court: 'Mat. Sud' }, { nom_court: null }]) {
      const f = monter({ base: baseQuiRend() });
      assert.equal((await appeler(f, 'POST', '/action/modifier_fournisseur', { entetes: NAV, corps: { id: ID, champs } })).statut, 200, JSON.stringify(champs));
    }
    // Les refus de la base ont une phrase française.
    assert.ok(MESSAGES_FICHES.nom_court_trop_long[1].includes('14') && MESSAGES_FICHES.nom_court_trop_long[1].includes('24'));
  });

  test('V5 assistant : mêmes actions, qui = e-mail de la connexion, par où = assistant:claude', async () => {
    for (const [action, corps] of CAS) {
      const base = baseQuiRend();
      const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr' });
      const r = await service.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action, ...corps });
      assert.equal(r.ok, true, action);
      assert.deepEqual([base.reglages()[1], base.reglages()[4]], ['lea@exemple.fr', 'assistant:claude'], action);
    }
  });

  test('V5 demande contrôlée avant la base : champs vides, tableau, clé mal formée, valeur trop longue ou non texte, nom vide, clé en trop (qui, p_qui)', async () => {
    const mauvais = [
      ['modifier_fournisseur', { id: ID, champs: {} }],
      ['modifier_fournisseur', { id: ID, champs: [] }],
      ['modifier_fournisseur', { id: ID, champs: { Nom: 'x' } }],
      ['modifier_fournisseur', { id: ID, champs: { nom: 'x'.repeat(301) } }],
      ['modifier_fournisseur', { id: ID, champs: { nom: 42 } }],
      ['modifier_fournisseur', { id: ID, champs: { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' } }],
      ['modifier_fournisseur', { id: 'x', champs: { nom: 'x' } }],
      ['modifier_agence', { id: ID, champs: { ville: 'x' }, qui: 'pirate@exemple.test' }],
      ['ajouter_agence', { fournisseur_id: ID, ville: 'x'.repeat(201) }],
      ['ajouter_agence', { fournisseur_id: ID, nom_agence: 'Agence', p_qui: 'pirate' }],
      ['creer_article_reference', { nom: '  ', unite_reference: 'sac' }],
      ['creer_article_reference', { nom: 'Ciment' }],
      ['renommer_reference', { article_reference_id: ID, nom: 'Ciment' }],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0);
    }
  });

  test('V5 refus de la base traduits (carte fermée) ; fournisseur sans SIREN : phrase propre aux agences ; doublon 23505 → « Ce nom est déjà pris… » ; jamais le texte de pg', async () => {
    for (const [detail, [statut, message]] of Object.entries(MESSAGES_FICHES)) {
      const base = fausseBase((sql) => { if (sql.includes('"modifier_agence"')) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', '/action/modifier_agence', { entetes: NAV, corps: { id: ID, champs: { ville: 'x' } } });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [statut, detail, message], detail);
      assert.ok(!r.corps.includes('1234'), detail);
      assert.ok(base.sqls().includes('rollback'));
    }
    assert.equal(MESSAGE_NOM_PRIS, 'Ce nom est déjà pris par un autre article de référence.');
    const sansSiren = (action) => traduireErreurAchats(erreurPg('fournisseur_sans_siren'), action);
    assert.equal(sansSiren('ajouter_agence').message, MESSAGE_SANS_SIREN_AGENCE);
    assert.equal(sansSiren('modifier_agence').message, MESSAGE_SANS_SIREN_AGENCE);
    const doublon = Object.assign(new Error('duplicate key value violates unique constraint "articles_reference_nom"'), { code: '23505' });
    for (const action of ['creer_article_reference', 'renommer_reference']) {
      const e = traduireErreurAchats(doublon, action);
      assert.deepEqual([e.statut, e.code, e.message], [409, 'nom_deja_pris', MESSAGE_NOM_PRIS], action);
    }
    assert.equal(traduireErreurAchats(doublon, 'demarquer_test_facture').statut, 500, 'pas de doublon déclaré : message général');
    const base = fausseBase((sql) => { if (sql.includes('"creer_article_reference"')) throw doublon; return { rows: [] }; });
    const p = monter({ base });
    const r = await appeler(p, 'POST', '/action/creer_article_reference', { entetes: NAV, corps: { nom: 'Ciment', unite_reference: 'sac' } });
    assert.deepEqual([r.statut, r.json().message], [409, MESSAGE_NOM_PRIS]);
    assert.ok(!r.corps.includes('articles_reference_nom'));
  });

  test('V5 une création qui ne rend pas d’uuid ne rend pas d’identifiant (jamais une valeur inventée)', async () => {
    const base = fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: 'pas-un-uuid' }] } : { rows: [] }));
    const p = monter({ base });
    const r = await appeler(p, 'POST', '/action/creer_article_reference', { entetes: NAV, corps: { nom: 'Ciment', unite_reference: 'sac' } });
    assert.deepEqual(r.json(), { ok: true });
  });
});

// ———————————————————————————————————————————————— PR A1 (29/11/2026) : les derniers gestes des Achats quittent n8n (une porte par action)
describe('A1 gestes des Achats par la porte (accepter, refuser, rouvrir, relier, agence, chantier, articles)', () => {
  const AGENCE = '00000000-0000-4000-8000-0000000000a1';
  const CHANTIER = '00000000-0000-4000-8000-0000000000c1';
  const ANCIEN = '00000000-0000-4000-8000-0000000000c0'; // A66 : le chantier que l'appelant a lu juste avant
  const ARTICLE = '00000000-0000-4000-8000-0000000000d1';
  const REFERENCE = '00000000-0000-4000-8000-0000000000e1';
  const ENTREPRISE = '00000000-0000-4000-8000-0000000000f1';
  // Une base qui rend ce qu'une création rend (ligne d'un ensemble pour creer_agence_et_fournisseur, valeur pour creer_chantier).
  const baseA1 = () => fausseBase((sql) => {
    if (sql.includes('"creer_agence_et_fournisseur"')) return { rows: [{ agence_id: AGENCE, entreprise_id: ENTREPRISE, existait: false }] };
    if (/ as valeur$/.test(sql)) return { rows: [{ valeur: CHANTIER }] };
    return { rows: [] };
  });
  const GESTES = [
    ['refuser_facture', { facture_id: F, motif: 'Doublon d’une facture déjà reçue.' }, 'decider_facture'],
    ['rouvrir_facture', { facture_id: F, motif: 'Erreur de chantier.' }, 'rouvrir_facture'],
    ['relier_chantier', { facture_id: F, chantier_id: CHANTIER }, 'relier_facture_chantier'],
    ['changer_chantier', { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER }, 'changer_chantier_facture'],
    ['creer_agence', { nom_fournisseur: 'Matériaux Essai', siret: '12345678900011' }, 'creer_agence_et_fournisseur'],
    ['creer_chantier', { nom: 'Maison Essai', statut: 'en_cours', adresse: 'a'.repeat(300), budget_ht: 100, date_debut: '2026-12-01' }, 'creer_chantier'],
    ['modifier_chantier', { id: CHANTIER, champs: { nom: 'Maison Essai 2', budget_ht: 0, archive: true, client: null } }, 'modifier_chantier'],
    ['valider_rapprochement', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: 0.5 }, 'valider_rapprochement'],
    ['refuser_suggestion', { article_fournisseur_id: ARTICLE }, 'refuser_suggestion'],
    ['reprendre_suggestion', { article_fournisseur_id: ARTICLE }, 'reprendre_suggestion'],
    ['dissocier_rapprochement', { article_fournisseur_id: ARTICLE }, 'dissocier_rapprochement'],
    ['annuler_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: 0.5 }, 'annuler_refus_suggestion'], // A57
    ['oublier_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE }, 'oublier_refus_suggestion'], // 040
    ['defaire_groupe', { article_reference_id: REFERENCE, article_fournisseur_ids: [ARTICLE] }, 'defaire_groupe'],
    ['marquer_sans_equivalent', { article_fournisseur_id: ARTICLE }, 'marquer_sans_equivalent'], // A75
  ];
  const appelDe = (base, fonction) => base.journal.find((j) => j.sql.includes(`"${fonction}"`));

  test('T29-1 (ancien A1-1) « Accepter » : l’action n’existe plus : 404 `action_inconnue`, écran et assistant, aucune requête vers la base, aucune fonction appelée, rien de validé', async () => {
    const corps = { facture_id: F, etablissement_id: AGENCE, chantier_id: CHANTIER };
    const p = monter();
    const r = await appeler(p, 'POST', '/action/accepter_facture', { entetes: NAV, corps });
    assert.deepEqual([r.statut, r.json().code], [404, 'action_inconnue'], r.corps);
    assert.deepEqual([p.base.ouvertures.n, p.base.sqls()], [0, []]);
    const s = creerServiceAchatsBase({ lireConfiguration: async () => { throw new Error('jamais lue'); }, ouvrirConnexion: async () => { throw new Error('jamais ouverte'); }, estCompteAutorise: async () => true });
    await assert.rejects(s.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'accepter_facture', ...corps }), (e) => e.statut === 404 && e.code === 'action_inconnue');
    assert.ok(!ACTIONS_ACHATSBASE.includes('accepter_facture') && !ACTIONS_ACHATSBASE_A_BLANC.includes('accepter_facture'), 'T29-3');
    assert.ok(!Object.hasOwn(MESSAGES_MOTIF, 'accepter_facture'));
  });

  test('A80-6 refus iban_faux_ailleurs_non_confirme (041) : la base peut encore le rendre quand un rejet est annulé → phrase en français, sans le texte de la base ; aucune action ne le connaît', async () => {
    assert.equal(MESSAGE_IBAN_FAUX_AILLEURS, 'Cet IBAN a été déclaré faux pour un autre fournisseur : la facture ne peut pas compter.');
    const r = reponseAnnulationRejet({ retour: 'a_traiter', raison: 'iban_faux_ailleurs_non_confirme' });
    assert.deepEqual([r.retour, r.raison, r.raison_message], ['a_traiter', 'iban_faux_ailleurs_non_confirme', MESSAGE_IBAN_FAUX_AILLEURS]);
    // Carte fermée : message général pour les actions.
    assert.equal(traduireErreurAchats(erreurPg('iban_faux_ailleurs_non_confirme'), 'refuser_facture').code, 'refus_base');
  });

  test('A1-2 refuser par l’écran : motif de 3 à 500 caractères exigé avant la base ; qui = e-mail', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/refuser_facture', { entetes: NAV, corps: { facture_id: F, motif: 'Doublon.' } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(appelDe(p.base, 'decider_facture').valeurs, [F, 'refuser', null, null, 'Doublon.', null, 'lea@exemple.fr']);
    for (const motif of [undefined, '', '  a ', 'x'.repeat(501), 42]) {
      const q = monter();
      const rr = await appeler(q, 'POST', '/action/refuser_facture', { entetes: NAV, corps: { facture_id: F, motif } });
      assert.equal(rr.statut, 400, String(motif));
      assert.equal(q.base.ouvertures.n, 0);
    }
    const e = traduireErreurAchats(erreurPg('motif_obligatoire'), 'refuser_facture');
    assert.equal(e.message, MESSAGES_MOTIF.refuser_facture[1]);
    assert.equal(traduireErreurAchats(erreurPg('motif_obligatoire'), 'rouvrir_facture').message, 'Explique pourquoi tu rouvres la facture (de 3 à 500 caractères).');
  });

  test('A1-3 refus traduits avec les phrases de n8n : déjà traitée 409, autre espace 404, doublon 409, agence et chantier fermés ; jamais le texte de pg', async () => {
    const cas = [
      ['deja_traitee', 409, MESSAGE_DEJA_TRAITEE],
      ['facture_introuvable', 404, MESSAGE_INTROUVABLE],
      ['agence_obligatoire', 409, MESSAGES_GESTES.agence_obligatoire[1]],
      ['chantier_termine', 409, 'Ce chantier est terminé : choisis un autre chantier.'],
      ['chantier_suspendu', 409, MESSAGES_GESTES.chantier_suspendu[1]],
      ['chantier_archive', 409, 'Ce chantier est archivé : choisis un autre chantier.'],
    ];
    for (const [detail, statut, message] of cas) {
      const base = fausseBase((sql) => { if (sql.includes('"decider_facture"')) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', '/action/refuser_facture', { entetes: NAV, corps: { facture_id: F, motif: 'Doublon.' } });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [statut, detail, message], detail);
      assert.ok(!r.corps.includes('1234'), detail);
      assert.ok(base.sqls().includes('rollback'), detail);
    }
    // L'agence et le doublon : la base les rend encore quand un rejet est annulé (elle remet l'agence d'avant).
    for (const [raison, message] of [['agence_inactive', 'Cette agence n’est plus active : choisis une autre agence.'], ['agence_introuvable', 'Cette agence n’existe pas : choisis-en une autre.'],
      ['doublon_deja_acceptee', 'Une autre facture avec ce numéro a déjà son agence : celle-ci reste à traiter.']]) assert.equal(reponseAnnulationRejet({ retour: 'a_traiter', raison }).raison_message, message, raison);
    assert.deepEqual(MESSAGES_GESTES.doublon_deja_acceptee, [409, MESSAGE_DOUBLON_ACCEPTEE]);
    // Les phrases des autres gestes : celles de n8n ; relier garde sa phrase propre.
    assert.equal(traduireErreurAchats(erreurPg('chantier_introuvable'), 'relier_chantier').message, 'Ce chantier est introuvable.');
    assert.equal(traduireErreurAchats(erreurPg('chantier_introuvable'), 'refuser_facture').message, 'Ce chantier n’existe pas : choisis un autre chantier.');
    assert.equal(traduireErreurAchats(erreurPg('reference_introuvable'), 'reprendre_suggestion').statut, 409);
    // A57 : retour en arrière après un refus : phrases propres, sans parler d'un bouton.
    for (const code of ['deja_rapproche', 'reference_introuvable', 'refus_introuvable']) { // + refus_introuvable (relecture Fable)
      const e = traduireErreurAchats(erreurPg(code), 'annuler_refus_suggestion');
      assert.deepEqual([e.statut, e.code], [409, code], code);
      assert.match(e.message, /la suggestion n’est pas revenue/, code);
      assert.doesNotMatch(e.message, /Annuler|Reprendre|bouton/, code);
    }
    assert.equal(traduireErreurAchats(erreurPg('coefficient_invalide'), 'annuler_refus_suggestion').statut, 400);

    assert.equal(traduireErreurAchats(erreurPg('reference_introuvable'), 'renommer_reference').message, MESSAGES_FICHES.reference_introuvable[1], 'A18 garde sa phrase');
    assert.equal(traduireErreurAchats(erreurPg('agence_introuvable'), 'modifier_agence').message, MESSAGES_FICHES.agence_introuvable[1], 'A18 garde sa phrase');
    for (const [code, [statut]] of Object.entries(MESSAGES_GESTES)) assert.ok([400, 409].includes(statut), code);
  });

  test('A1-4 les 9 autres gestes écrits par la porte (qui, par où) ; creer_agence rend agence_id, fournisseur_id, existait ; creer_chantier rend chantier_id', async () => {
    for (const [action, corps, fonction] of GESTES) {
      const p = monter({ base: baseA1() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 200, `${action} ${r.corps}`);
      const a = appelDe(p.base, fonction);
      assert.ok(a, `${action} → ${fonction}`);
      assert.equal(a.valeurs.at(-1), 'lea@exemple.fr', `${action} : p_qui = e-mail vérifié`);
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran'], action);
      if (action === 'creer_agence') assert.deepEqual(r.json(), { ok: true, agence_id: AGENCE, fournisseur_id: ENTREPRISE, existait: false });
      else if (action === 'creer_chantier') assert.deepEqual(r.json(), { ok: true, chantier_id: CHANTIER });
      else if (action === 'marquer_sans_equivalent') assert.deepEqual(r.json(), { ok: true, article_reference_id: CHANTIER }, 'A75 : rend l’identifiant de l’article interne');
      else assert.deepEqual(r.json(), { ok: true }, action);
    }
    // Les valeurs mal formées sont refusées AVANT la base.
    const mauvais = [
      ['refuser_facture', { facture_id: F, motif: 'Doublon.', qui: 'pirate@exemple.test' }],
      ['creer_chantier', { nom: 'X', adresse: 'a'.repeat(301) }],
      ['creer_chantier', { nom: 'X', date_debut: '2026-02-31' }],
      ['creer_chantier', { nom: 'X', budget_ht: '100' }],
      ['modifier_chantier', { id: CHANTIER, champs: {} }],
      ['modifier_chantier', { id: CHANTIER, champs: { nom: { a: 1 } } }],
      ['valider_rapprochement', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: '1' }],
      ['valider_rapprochement', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: 0 }],
      ['valider_rapprochement', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: 1e7 }],
      ['annuler_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, coefficient: 0 }], // A57
      ['annuler_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE }],
      ['annuler_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: 'pas-un-uuid', coefficient: 1 }],
      ['oublier_refus_suggestion', { article_fournisseur_id: ARTICLE }], // 040
      ['oublier_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: 'pas-un-uuid' }],
      ['oublier_refus_suggestion', { article_fournisseur_id: ARTICLE, article_reference_id: REFERENCE, qui: 'pirate@exemple.test' }],
      ['creer_agence', { nom_fournisseur: 'x'.repeat(201) }],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
    // Clé étrangère absente (23503) pour un rapprochement : le code que n8n rendait ; refus sans code de creer_agence_et_fournisseur : agence_non_creee.
    const fk = Object.assign(new Error('insert or update violates foreign key constraint "x"'), { code: '23503' });
    const e1 = traduireErreurAchats(fk, 'valider_rapprochement');
    assert.deepEqual([e1.statut, e1.code, e1.message], [409, 'article_introuvable', MESSAGE_ARTICLE_INTROUVABLE]);
    assert.equal(traduireErreurAchats(fk, 'demarquer_test_facture').statut, 500, 'pas de clé étrangère déclarée : message général');
    const e2 = traduireErreurAchats(erreurPg(undefined, 'Siret invalide'), 'creer_agence');
    assert.deepEqual([e2.statut, e2.code, e2.message], [409, 'agence_non_creee', MESSAGE_AGENCE_NON_CREEE]);
    assert.equal(traduireErreurAchats(erreurPg(undefined), 'creer_chantier').code, 'refus_base');
    // Une création qui rend une ligne mal formée ne rend que ce qui a la bonne forme.
    const bizarre = fausseBase((sql) => (sql.includes('"creer_agence_et_fournisseur"') ? { rows: [{ agence_id: 'pas-un-uuid', entreprise_id: ENTREPRISE, existait: 'oui' }] } : { rows: [] }));
    const r = await appeler(monter({ base: bizarre }), 'POST', '/action/creer_agence', { entetes: NAV, corps: { nom_fournisseur: 'Essai' } });
    assert.deepEqual(r.json(), { ok: true, fournisseur_id: ENTREPRISE });
  });

  test('A1-6 n8n par /action : les gestes d’une personne refusés 403 avant la base ; créer et modifier un chantier, créer une agence acceptés, signés n8n', async () => {
    const personnes = ['refuser_facture', 'rouvrir_facture', 'relier_chantier', 'changer_chantier', 'valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement', 'defaire_groupe', 'annuler_refus_suggestion', 'oublier_refus_suggestion', 'marquer_sans_equivalent'];
    for (const [action, corps] of GESTES) {
      const p = monter({ base: baseA1() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      if (personnes.includes(action)) {
        assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
        assert.equal(p.base.ouvertures.n, 0, action);
      } else {
        assert.equal(r.statut, 200, `${action} ${r.corps}`);
        assert.equal(p.base.sqls()[1], 'set local role robot_reflets');
        assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['n8n', 'n8n'], action);
      }
    }
  });

  test('CL-B modifier_chantier : la fiche du client est un geste de personne (n8n refusé AVANT la base) ; les refus de 213 ont une phrase claire', async () => {
    for (const champs of [{ organisation_id: CHANTIER }, { personne_id: null }, { contact_personne_id: CHANTIER }]) {
      const p = monter({ base: baseA1() });
      const r = await appeler(p, 'POST', '/action/modifier_chantier', { entetes: N8N, corps: { id: CHANTIER, champs } });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], JSON.stringify(champs));
      assert.equal(p.base.ouvertures.n, 0, 'la base n’est pas ouverte');
    }
    for (const code of ['chantier_client_relie', 'chantier_contact_sans_client', 'chantier_contact_invalide', 'fiche_introuvable', 'fiche_archivee']) {
      const e = traduireErreurAchats(erreurPg(code), 'modifier_chantier');
      assert.deepEqual([e.statut, e.code], [409, code]);
    }
  });
  test('A40-5 modifier_chantier : un `code` dans les champs est refusé AVANT la base (409, phrase claire), par l’écran comme par n8n ; un refus de la base (cle_metier_figee) dit la même phrase', async () => {
    assert.equal(MESSAGE_CODE_CHANTIER_FIGE, 'Le code d’un chantier ne change jamais : il est donné à sa création.');
    for (const [entetes, champs] of [[NAV, { code: 'CH-0099' }], [NAV, { nom: 'Maison Essai 2', code: 'CH-0001' }], [NAV, { code: null }], [N8N, { code: 'CH-0099' }]]) {
      const p = monter({ base: baseA1() });
      const r = await appeler(p, 'POST', '/action/modifier_chantier', { entetes, corps: { id: CHANTIER, champs } });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'chantier_code_fige', MESSAGE_CODE_CHANTIER_FIGE], JSON.stringify(champs));
      assert.equal(p.base.ouvertures.n, 0, 'la base n’est pas ouverte');
    }
    // Sans code, la modification passe comme avant.
    const ok = await appeler(monter({ base: baseA1() }), 'POST', '/action/modifier_chantier', { entetes: NAV, corps: { id: CHANTIER, champs: { nom: 'Maison Essai 2' } } });
    assert.equal(ok.statut, 200, ok.corps);
    // La base refuse aussi (migration 025, déclencheur ac_cle_metier) : même phrase pour ce geste ; les autres gestes gardent la phrase générale.
    const e = traduireErreurAchats(erreurPg('cle_metier_figee'), 'modifier_chantier');
    assert.deepEqual([e.statut, e.code, e.message], [409, 'cle_metier_figee', MESSAGE_CODE_CHANTIER_FIGE]);
    assert.equal(traduireErreurAchats(erreurPg('cle_metier_figee'), 'modifier_agence').message, 'Ce champ ne change plus après sa création.');
  });

  test('A1-10 aucune fonction des actions n’est permise à n8n en direct ; decider_facture et personne_id interdites à n8n par /rpc', async () => {
    for (const f of FONCTIONS_ACHATSBASE) assert.ok(!RPC_PERMISES_N8N.includes(f), f);
    assert.ok(FONCTIONS_ACHATSBASE.includes('decider_facture'));
    for (const f of ['decider_facture', 'personne_id', 'fermer_voie_n8n', 'rouvrir_voie_n8n', 'defaire_groupe', 'annuler_refus_suggestion', 'oublier_refus_suggestion', 'marquer_sans_equivalent']) { // + A57, 040, A75
      assert.ok(RPC_INTERDITES_N8N.includes(f), f);
      const p = monter();
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: N8N, corps: {} });
      assert.equal(r.statut, 403, f);
      assert.equal(p.base.ouvertures.n, 0, f);
    }
  });

  test('A32-2 changer_chantier par l’écran : changer_chantier_facture(facture, ancien chantier lu, nouveau chantier, qui = e-mail vérifié), par où = ecran, rôle porte', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/changer_chantier', { entetes: NAV, corps: { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    assert.deepEqual(appelDe(p.base, 'changer_chantier_facture').valeurs, [F, ANCIEN, CHANTIER, 'lea@exemple.fr']);
    assert.ok(!appelDe(p.base, 'decider_facture') && !appelDe(p.base, 'rouvrir_facture'), 'A32-2 : la décision n’est pas touchée');
  });

  test('A32-4 changer_chantier : demande mal formée refusée avant la base ; n8n refusé ; refus de la base traduits (facture non reliée, même chantier, chantier inconnu…)', async () => {
    for (const corps of [{ facture_id: F, ancien_chantier_id: ANCIEN }, { ancien_chantier_id: ANCIEN, chantier_id: CHANTIER },
      { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: 'x' }, { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: null },
      { facture_id: F, ancien_chantier_id: 'x', chantier_id: CHANTIER }, { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER, qui: 'pirate@exemple.test' }]) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/changer_chantier', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0);
    }
    const n = monter();
    const rn = await appeler(n, 'POST', '/action/changer_chantier', { entetes: N8N, corps: { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER } });
    assert.deepEqual([rn.statut, rn.json().code], [403, 'personne_obligatoire']);
    assert.equal(n.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('changer_chantier_facture'), 'A32 : jamais par n8n en direct');
    const cas = [
      ['facture_sans_chantier', 409, MESSAGES_GESTES.facture_sans_chantier[1]],
      ['meme_chantier', 409, MESSAGES_GESTES.meme_chantier[1]],
      ['chantier_introuvable', 409, 'Ce chantier est introuvable.'],
      ['chantier_termine', 409, MESSAGES_GESTES.chantier_termine[1]],
      ['chantier_suspendu', 409, MESSAGES_GESTES.chantier_suspendu[1]],
      ['chantier_archive', 409, MESSAGES_GESTES.chantier_archive[1]],
      ['liaison_facture_non_acceptee', 409, 'Seule une facture qui compte change de chantier.'],
      ['facture_introuvable', 404, MESSAGE_INTROUVABLE],
      // A66 (034) : la facture a changé de chantier depuis la lecture de l'appelant.
      ['chantier_a_change', 409, 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.'],
    ];
    for (const [detail, statut, message] of cas) {
      const base = fausseBase((sql) => { if (sql.includes('"changer_chantier_facture"')) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', '/action/changer_chantier', { entetes: NAV, corps: { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER } });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [statut, detail, message], detail);
      assert.ok(base.sqls().includes('rollback'), detail);
    }
  });

  test('A66-1 changer_chantier sans l’ancien chantier lu (absent ou null) : refusé AVANT la base (ancien_chantier_obligatoire), message lisible ; n8n toujours refusé d’abord', async () => {
    for (const corps of [{ facture_id: F, chantier_id: CHANTIER }, { facture_id: F, ancien_chantier_id: null, chantier_id: CHANTIER }]) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/changer_chantier', { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [400, 'ancien_chantier_obligatoire', 'Indique le chantier actuel de la facture, lu juste avant de la déplacer.'], JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0, 'la base n’est pas ouverte');
      const n = monter();
      const rn = await appeler(n, 'POST', '/action/changer_chantier', { entetes: N8N, corps });
      assert.deepEqual([rn.statut, rn.json().code], [403, 'personne_obligatoire'], 'n8n : refusé comme avant');
      assert.equal(n.base.ouvertures.n, 0);
    }
  });

  test('A66-2 changer_chantier : la base dit chantier_a_change → 409, code et phrase lisibles (jamais le texte de pg), transaction annulée', async () => {
    const base = fausseBase((sql) => { if (sql.includes('"changer_chantier_facture"')) throw erreurPg('chantier_a_change'); return { rows: [] }; });
    const p = monter({ base });
    const r = await appeler(p, 'POST', '/action/changer_chantier', { entetes: NAV, corps: { facture_id: F, ancien_chantier_id: ANCIEN, chantier_id: CHANTIER } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'chantier_a_change', 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.']);
    assert.ok(!r.corps.includes('secrète'), 'jamais le texte de pg');
    assert.ok(!/annuler/i.test(r.json().message), 'le message ne parle d’aucun bouton « Annuler »');
    assert.ok(base.sqls().includes('rollback'));
    assert.deepEqual(appelDe(base, 'changer_chantier_facture').valeurs, [F, ANCIEN, CHANTIER, 'lea@exemple.fr'], 'l’ancien chantier lu est transmis à la base');
  });

  test('A64-9 marquer et démarquer une facture de test par l’écran : marquer_test_facture(facture, vrai | faux, qui = e-mail vérifié), par où = ecran, rôle porte', async () => {
    for (const [action, test] of [['marquer_test_facture', true], ['demarquer_test_facture', false]]) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps: { facture_id: F } });
      assert.equal(r.statut, 200, `${action} ${r.corps}`);
      assert.deepEqual(r.json(), { ok: true });
      assert.equal(p.base.sqls()[1], 'set local role porte');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran'], action);
      const a = appelDe(p.base, 'marquer_test_facture');
      assert.match(a.sql, /^select public\."marquer_test_facture"\("p_facture_id" => \$1::uuid, "p_test" => \$2::boolean, "p_qui" => \$3::text\)$/, action);
      assert.deepEqual(a.valeurs, [F, test, 'lea@exemple.fr'], action);
    }
  });

  test('A64-9 facture de test : n8n refusé AVANT la base (personne_obligatoire) ; demande mal formée refusée ; refus de la base traduits (fournisseur de test 409, écriture réservée 403, introuvable 404)', async () => {
    for (const action of ['marquer_test_facture', 'demarquer_test_facture']) {
      const n = monter();
      const rn = await appeler(n, 'POST', `/action/${action}`, { entetes: N8N, corps: { facture_id: F } });
      assert.deepEqual([rn.statut, rn.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(n.base.ouvertures.n, 0, `${action} : la base n’est pas ouverte`);
      for (const corps of [{}, { facture_id: 'x' }, { facture_id: F, test: false }, { facture_id: F, qui: 'pirate@exemple.test' }]) {
        const p = monter();
        const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
        assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps)}`);
        assert.equal(p.base.ouvertures.n, 0);
      }
    }
    assert.ok(RPC_INTERDITES_N8N.includes('marquer_test_facture'), 'A64 : jamais par n8n en direct');
    const cas = [
      ['test_par_fournisseur', 409, 'Cette facture est celle d\'un fournisseur de test : elle reste une facture de test.'],
      ['test_reserve', 403, 'Une facture se marque « test » seulement par son menu.'],
      ['facture_introuvable', 404, MESSAGE_INTROUVABLE],
    ];
    for (const [detail, statut, message] of cas) {
      const base = fausseBase((sql) => { if (sql.includes('"marquer_test_facture"')) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [statut, detail, message], detail);
      assert.ok(!r.corps.includes('secrète'), 'jamais le texte de pg');
      assert.ok(!/annuler|bouton/i.test(r.json().message), 'le message ne parle d’aucun bouton');
      assert.ok(base.sqls().includes('rollback'), detail);
    }
  });

  test('A43b-1 défaire le groupe par la porte : UN appel defaire_groupe(référence, articles vus, qui vérifié) ; refus traduits ; n8n refusé avant la base', async () => {
    const ARTICLE2 = '00000000-0000-4000-8000-0000000000d2';
    const p = monter({ base: baseA1() });
    const r = await appeler(p, 'POST', '/action/defaire_groupe', { entetes: NAV, corps: { article_reference_id: REFERENCE, article_fournisseur_ids: [ARTICLE, ARTICLE2] } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true });
    const appelsSql = p.base.journal.filter((j) => j.sql.includes('"defaire_groupe"') || j.sql.includes('"dissocier_rapprochement"'));
    assert.equal(appelsSql.length, 1, 'un seul appel à la base');
    assert.deepEqual(appelsSql[0].valeurs, [REFERENCE, [ARTICLE, ARTICLE2], 'lea@exemple.fr']);
    assert.match(appelsSql[0].sql, /"p_article_fournisseur_ids" => \$2::uuid\[\]/);
    assert.equal(p.base.sqls()[1], 'set local role porte');
    // Demande mal formée : refusée avant la base (clé inconnue, identifiant d'article au lieu de la référence, pas un uuid).
    for (const corps of [{}, { article_reference_id: 'pas-un-uuid', article_fournisseur_ids: [ARTICLE] }, { article_fournisseur_id: ARTICLE },
      { article_reference_id: REFERENCE, article_fournisseur_ids: [ARTICLE], qui: 'pirate@exemple.fr' },
      { article_reference_id: REFERENCE }, { article_reference_id: REFERENCE, article_fournisseur_ids: [] }, { article_reference_id: REFERENCE, article_fournisseur_ids: [ARTICLE, ARTICLE] },
      { article_reference_id: REFERENCE, article_fournisseur_ids: ['x'] }, { article_reference_id: REFERENCE, article_fournisseur_ids: ARTICLE },
      { article_reference_id: REFERENCE, article_fournisseur_ids: Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`) }]) {
      const q = monter();
      assert.equal((await appeler(q, 'POST', '/action/defaire_groupe', { entetes: NAV, corps })).statut, 400, JSON.stringify(corps));
      assert.equal(q.base.ouvertures.n, 0);
    }
    // Les refus de la base : mêmes phrases que la dissociation d'un article.
    const relire = traduireErreurAchats(erreurPg('groupe_a_relire'), 'defaire_groupe');
    assert.deepEqual([relire.statut, relire.code, relire.message], [409, 'groupe_a_relire', 'Le groupe a changé depuis l’ouverture de la fenêtre. Rouvre-le pour voir ses articles à jour.']);
    assert.doesNotMatch(relire.message, /Annuler/i);
    for (const code of ['rapprochement_introuvable', 'rapprochement_non_valide', 'qui_obligatoire']) {
      const e = traduireErreurAchats(erreurPg(code), 'defaire_groupe');
      assert.equal(e.code, code);
      assert.ok(!e.message.includes('secrète'));
    }
  });

  test('A43b-2 dissocier un article d’un groupe de 2 : code groupe_un_seul_article, phrase simple qui renvoie à « défaire le groupe », jamais « Annuler »', () => {
    const e = traduireErreurAchats(erreurPg('groupe_un_seul_article'), 'dissocier_rapprochement');
    assert.deepEqual([e.statut, e.code], [409, 'groupe_un_seul_article']);
    assert.equal(e.message, MESSAGES_GESTES.groupe_un_seul_article[1]);
    assert.match(e.message, /défais tout le groupe/);
    assert.match(e.message, /« Oui, défaire le groupe »/);
    assert.doesNotMatch(e.message, /Annuler/i);
    // A81 : la même phrase convient au refus de valider_rapprochement (031, A60 : sortir un article d’un groupe validé de 2 vers un autre groupe).
    const v = traduireErreurAchats(erreurPg('groupe_un_seul_article'), 'valider_rapprochement');
    assert.deepEqual([v.statut, v.code, v.message], [409, 'groupe_un_seul_article', e.message]);
    assert.match(e.message, /au moins deux articles/);
    assert.doesNotMatch(e.message, /dans ce groupe\./);
  });

  test('A75-1 la porte laisse l’écran lire le « Poids € » des articles (vue v_td_articles_poids) ; l’assistant aussi depuis C5-1 (lister_articles_achat)', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_td_articles_poids'));
    assert.ok(LECTURES_ASSISTANT.includes('v_td_articles_poids')); // C5-1 (16/12/2026) : le poids des articles, rendu par lister_articles_achat
  });

  test('A75-4.2 « Sans équivalent » : geste d’une personne, rend article_reference_id ; deja_rapproche a sa phrase propre (sans parler d’un bouton)', () => {
    const e = traduireErreurAchats(erreurPg('deja_rapproche'), 'marquer_sans_equivalent');
    assert.deepEqual([e.statut, e.code, e.message], [409, 'deja_rapproche', 'Cet article a déjà un rapprochement ou une suggestion (la liste a changé entre-temps) : recharge la liste.']);
    assert.doesNotMatch(e.message, /Annuler|bouton/);
    for (const code of ['groupe_a_relire', 'nom_deja_pris', 'article_introuvable']) assert.equal(traduireErreurAchats(erreurPg(code), 'marquer_sans_equivalent').statut, 409, code);
    assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), 'marquer_sans_equivalent').statut, 403);
  });

  test('K8b (A17) la carte du service traduit cle_metier_figee : « Ce champ ne change plus après sa création. » (409), par une action et par la traduction seule ; jamais la colonne', async () => {
    assert.equal(MESSAGE_CLE_FIGEE, 'Ce champ ne change plus après sa création.');
    assert.deepEqual(DETAILS_REFUS.cle_metier_figee, [409, MESSAGE_CLE_FIGEE]);
    const e = traduireErreurAchats(Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: 'cle_metier_figee', hint: 'etablissements_fournisseur.siret' }));
    assert.deepEqual([e.statut, e.code, e.message], [409, 'cle_metier_figee', MESSAGE_CLE_FIGEE]);
    // Par le faux pg, derrière une action (la base refuse au milieu d'une transaction) : même message, transaction annulée.
    const base = fausseBase((sql) => { if (sql.includes('"marquer_test_facture"')) throw Object.assign(erreurPg('cle_metier_figee'), { hint: 'articles_fournisseur.designation' }); return { rows: [] }; });
    const p = monter({ base });
    const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'cle_metier_figee', MESSAGE_CLE_FIGEE]);
    assert.ok(!r.corps.includes('designation') && !r.corps.includes('pg'), r.corps);
    assert.ok(base.sqls().includes('rollback'));
  });

  test('I6-2 assistant : « par où » = assistant:claude / assistant:chatgpt / assistant, la personne = l’e-mail de la connexion, sur des gestes restants (12/12/2026)', async () => {
    for (const [voie, parOu] of [['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt'], ['assistant', 'assistant']]) {
      for (const [action, corps] of GESTES.filter(([a]) => ['refuser_facture', 'relier_chantier', 'creer_chantier'].includes(a))) {
        const base = fausseBase();
        const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr' });
        assert.deepEqual((await s.executer({ voie, email: 'Lea@Exemple.fr' }, { action, ...corps })).ok, true, `${voie} ${action}`);
        assert.deepEqual([base.reglages()[1], base.reglages()[4]], ['lea@exemple.fr', parOu], `${voie} ${action}`);
      }
    }
  });

  test('A1-14 journal : action, statut, code, durée ; ni e-mail, ni identifiant, ni motif, ni texte de pg', async () => {
    const evenements = [];
    for (const [action, corps, fonction] of GESTES) {
      const base = fausseBase((sql) => { if (sql.includes(`"${fonction}"`)) throw erreurPg('deja_traitee'); return { rows: [] }; });
      const p = monter({ base });
      await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      evenements.push(...p.evenementsService, ...p.evenements);
    }
    const lignes = evenements.filter((e) => e.action !== undefined && e.dureeMs !== undefined).map(ligneDeJournalAchatsBase).join('\n') + JSON.stringify(evenements);
    assert.ok(evenements.length >= GESTES.length);
    for (const interdit of ['exemple.fr', F, '00000000', 'Doublon', 'Erreur de chantier', 'Appel fait', 'Matériaux', 'Maison Essai', '1234', 'secrète']) {
      assert.ok(!lignes.includes(interdit), `${interdit} dans le journal`);
    }
    assert.match(lignes, /deja_traitee/);
  });
});

describe('A48 A49 saisir un IBAN à la main, créer un fournisseur avant sa première facture (028)', () => {
  // IBAN et SIREN d'essai inventés (banque 199xx) : aucune donnée réelle.
  const IBAN_SAISI = 'FR7619901000010000000000113';
  const SAISIE = '00000000-0000-4000-8000-00000000a481';
  const NOUVEAU = '00000000-0000-4000-8000-00000000a491';
  const AGENCE_N = '00000000-0000-4000-8000-00000000a492';
  const EXISTANT = '00000000-0000-4000-8000-00000000a493';
  const appelDe = (base, fonction) => base.journal.find((j) => j.sql.includes(`"${fonction}"`));
  const baseQuiRend = (fonction, ligne) => fausseBase((sql) => (sql.includes(`"${fonction}"`) ? { rows: [ligne] } : { rows: [] }));
  const baseQuiRefuse = (fonction, detail, hint) => fausseBase((sql) => {
    if (sql.includes(`"${fonction}"`)) throw Object.assign(erreurPg(detail), hint ? { hint } : {});
    return { rows: [] };
  });

  test('A49-3 creer_fournisseur : SIREN en double refusé 409 avec l’identifiant de la fiche existante ; un « hint » qui n’est pas un uuid n’est pas rendu', async () => {
    const p = monter({ base: baseQuiRefuse('creer_fournisseur', 'fournisseur_existe', EXISTANT) });
    const r = await appeler(p, 'POST', '/action/creer_fournisseur', { entetes: NAV, corps: { siren: '123456782', nom: 'Essai' } });
    assert.equal(r.statut, 409);
    assert.deepEqual([r.json().code, r.json().message, r.json().details], ['fournisseur_existe', MESSAGE_FOURNISSEUR_EXISTE, EXISTANT]);
    const p2 = monter({ base: baseQuiRefuse('creer_fournisseur', 'fournisseur_existe', 'texte interne') });
    const r2 = await appeler(p2, 'POST', '/action/creer_fournisseur', { entetes: NAV, corps: { siren: '123456782', nom: 'Essai' } });
    assert.equal(r2.json().details, null);
  });

  test('A48-2 A49-5 n8n : creer_fournisseur et chercher_entreprise refusés AVANT la base (« Ce geste demande une personne. ») ; les fonctions refusées par /rpc', async () => {
    for (const [action, corps] of [['creer_fournisseur', { siren: '123456782', nom: 'Essai' }], ['chercher_entreprise', { numero: '123456782' }]]) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
    for (const f of ['saisir_iban', 'creer_fournisseur', 'enregistrer_iban_saisi']) {
      assert.ok(RPC_INTERDITES_N8N.includes(f), f);
      assert.ok(!RPC_PERMISES_N8N.includes(f), f);
      const p = monter();
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: N8N, corps: {} });
      assert.equal(r.statut, 403, f);
    }
    assert.ok(FONCTIONS_ACHATSBASE.includes('creer_fournisseur'));
    assert.ok(!FONCTIONS_ACHATSBASE.includes('saisir_iban'), 'plus de geste « saisir l’IBAN » (12/12/2026)');
    assert.ok(!FONCTIONS_ACHATSBASE.includes(undefined), 'chercher_entreprise n’appelle aucune fonction de la base');
  });

  test('A49-3 creer_fournisseur : envoie p_iban null et p_verifie_au_telephone faux ; facultatifs absents → null ; rend fournisseur_id et agence_id', async () => {
    const p = monter({ base: baseQuiRend('creer_fournisseur', { fournisseur_id: NOUVEAU, agence_id: AGENCE_N }) });
    const r = await appeler(p, 'POST', '/action/creer_fournisseur', { entetes: NAV, corps: { siren: '123456782', nom: 'Essai' } });
    assert.deepEqual(r.json(), { ok: true, fournisseur_id: NOUVEAU, agence_id: AGENCE_N });
    assert.deepEqual(appelDe(p.base, 'creer_fournisseur').valeurs.slice(0, 7), ['123456782', 'Essai', null, null, null, false, 'lea@exemple.fr']);
  });

  test('A49-3 creer_fournisseur : refus de la base traduits (SIRET, SIREN) ; demande mal formée, « qui » forgé, iban ou verifie_au_telephone (clés en trop) refusés avant la base', async () => {
    const cas = [['siret_invalide', 400, /SIRET/], ['siren_invalide', 400, /SIREN/], ['siren_obligatoire', 400, /SIREN/]];
    for (const [detail, statut, motif] of cas) {
      const p = monter({ base: baseQuiRefuse('creer_fournisseur', detail) });
      const r = await appeler(p, 'POST', '/action/creer_fournisseur', { entetes: NAV, corps: { siren: '123456782', nom: 'Essai' } });
      assert.deepEqual([r.statut, r.json().code], [statut, detail], detail);
      assert.match(r.json().message, motif, detail);
    }
    assert.deepEqual(Object.keys(MESSAGES_CREATION).sort(), ['fournisseur_existe', 'siren_invalide', 'siren_obligatoire']);
    const mauvais = [
      { nom: 'Essai' }, { siren: '123456782' }, { siren: '', nom: 'Essai' }, { siren: '123456782', nom: 'x'.repeat(201) },
      { siren: '123456782', nom: 'Essai', email: 'a'.repeat(301) }, { siren: '123456782', nom: 'Essai', qui: 'pirate@exemple.test' },
      { siren: '123456782', nom: 'Essai', iban: IBAN_SAISI }, { siren: '123456782', nom: 'Essai', verifie_au_telephone: true },
    ];
    for (const corps of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/creer_fournisseur', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0);
    }
  });

  test('A49-2 chercher_entreprise : nom et ville de l’annuaire sans ouvrir la base ; annuaire absent, en panne ou bizarre → disponible faux (rien ne bloque)', async () => {
    const vus = [];
    const p = monter({ chercherEntreprise: async (n) => { vus.push(n); return { disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VILLE-ESSAI', actif: true, en_trop: 'x' }; } });
    const r = await appeler(p, 'POST', '/action/chercher_entreprise', { entetes: NAV, corps: { numero: '123 456 782' } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VILLE-ESSAI', actif: true });
    assert.deepEqual(vus, ['123456782']);
    assert.equal(p.base.ouvertures.n, 0);
    for (const chercher of [null, async () => { throw new Error('panne'); }, async () => 'bizarre']) {
      const p2 = monter({ chercherEntreprise: chercher });
      const r2 = await appeler(p2, 'POST', '/action/chercher_entreprise', { entetes: NAV, corps: { numero: '12345678200011' } });
      assert.deepEqual(r2.json(), { ok: true, disponible: false });
    }
    const p3 = monter();
    const r3 = await appeler(p3, 'POST', '/action/chercher_entreprise', { entetes: NAV, corps: { numero: '1234' } });
    assert.equal(r3.statut, 400);
    assert.deepEqual(reponseAnnuaire({ disponible: true, trouve: false }), { ok: true, disponible: true, trouve: false });
    assert.deepEqual(reponseAnnuaire({ disponible: true, trouve: true, nom: 'x'.repeat(201), ville: 3, actif: 'oui' }), { ok: true, disponible: true, trouve: true, nom: null, ville: null, actif: null });
  });

  test('A49-2 annuaire : lecture de la réponse (siège ou établissement du SIRET, état) ; appel GET au bon endroit ; panne, lenteur ou numéro mal formé → disponible faux', async () => {
    const corps = { results: [{ siren: '123456782', nom_complet: 'MATERIAUX ESSAI', etat_administratif: 'A', siege: { libelle_commune: 'VILLE-SIEGE' },
      matching_etablissements: [{ siret: '12345678200029', libelle_commune: 'VILLE-AGENCE', etat_administratif: 'F' }] }] };
    assert.deepEqual(lireReponseAnnuaire('123456782', corps), { disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VILLE-SIEGE', actif: true });
    assert.deepEqual(lireReponseAnnuaire('12345678200029', corps), { disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VILLE-AGENCE', actif: false });
    assert.deepEqual(lireReponseAnnuaire('999999999', corps), { disponible: true, trouve: false });
    assert.deepEqual(lireReponseAnnuaire('123456782', { autre: 1 }), { disponible: false });
    const adresses = [];
    const bon = creerChercheurEntreprise({ fetchImpl: async (url, o) => { adresses.push([url, o.method]); return { ok: true, json: async () => corps }; } });
    assert.equal((await bon('123456782')).nom, 'MATERIAUX ESSAI');
    assert.ok(adresses[0][0].startsWith(`${ADRESSE_ANNUAIRE}?q=123456782`));
    assert.equal(adresses[0][1], 'GET');
    assert.deepEqual(await bon('12'), { disponible: false });
    assert.equal(adresses.length, 1, 'numéro mal formé : aucun appel');
    const panne = creerChercheurEntreprise({ fetchImpl: async () => { throw new Error('réseau'); } });
    assert.deepEqual(await panne('123456782'), { disponible: false });
    const erreur = creerChercheurEntreprise({ fetchImpl: async () => ({ ok: false, json: async () => corps }) });
    assert.deepEqual(await erreur('123456782'), { disponible: false });
    const lent = creerChercheurEntreprise({ delaiMs: 20, fetchImpl: (url, o) => new Promise((_, rejeter) => o.signal.addEventListener('abort', () => rejeter(new Error('arrêt')))) });
    assert.deepEqual(await lent('123456782'), { disponible: false });
  });

  test('A49-2 annuaire en panne : chaque essai raté écrit sa cause et sa durée au journal, jamais le numéro ni le message', async () => {
    const tomber = (code, nom = 'TypeError') => async () => { throw Object.assign(new Error('secret 123456782'), { name: nom, cause: code ? { code } : undefined }); };
    for (const [fetchImpl, attendu] of [
      [tomber('ENOTFOUND'), { genre: 'dns', code: 'ENOTFOUND' }],
      [tomber('ECONNRESET'), { genre: 'connexion', code: 'ECONNRESET' }],
      [tomber('CERT_HAS_EXPIRED'), { genre: 'tls', code: 'CERT_HAS_EXPIRED' }],
      [tomber('UND_ERR_CONNECT_TIMEOUT'), { genre: 'delai', code: 'UND_ERR_CONNECT_TIMEOUT' }],
      [async () => ({ ok: false, status: 503 }), { genre: 'statut_http', statut_http: 503 }],
      [async () => ({ ok: true, json: async () => JSON.parse('<html>') }), { genre: 'reponse_illisible' }],
      [async () => ({ ok: true, json: async () => ({ autre: 1 }) }), { genre: 'reponse_illisible' }],
    ]) {
      const lignes = [];
      const chercher = creerChercheurEntreprise({ fetchImpl, pauseMs: 0, origine: 'lecture', journal: (e) => lignes.push(e), maintenant: () => 0 });
      assert.deepEqual(await chercher('123456782'), { disponible: false });
      assert.deepEqual(lignes, [1, 2].map((essai) => ({ origine: 'lecture', essai, ...attendu, dureeMs: 0 })));
    }
    assert.deepEqual(causeEchecAnnuaire(new Error('x'), true), { genre: 'delai' });
  });

  test('A49-2 annuaire : 10 s et un second essai, qui peut réussir ; pas de second essai sur un refus 404 ni quand l’appelant n’en veut qu’un', async () => {
    assert.deepEqual([DELAI_ANNUAIRE_MS, ESSAIS_ANNUAIRE], [10000, 2]);
    let appels = 0;
    const corps = { results: [{ siren: '123456782', nom_complet: 'MATERIAUX ESSAI' }] };
    const reprise = creerChercheurEntreprise({ pauseMs: 0, journal: () => {}, fetchImpl: async () => { appels += 1; if (appels === 1) throw new Error('réseau'); return { ok: true, json: async () => corps }; } });
    assert.equal((await reprise('123456782')).nom, 'MATERIAUX ESSAI');
    assert.equal(appels, 2);
    for (const [options, statut] of [[{}, 404], [{ essais: 1, delaiMs: 4000 }, 503]]) {
      let n = 0;
      const chercher = creerChercheurEntreprise({ pauseMs: 0, journal: () => {}, fetchImpl: async () => { n += 1; return { ok: false, status: statut }; } });
      await chercher('123456782', options);
      assert.equal(n, 1);
    }
  });
});

describe('043 (idée 13) : décider d’une hausse par la porte (écran, assistant ; jamais n8n)', () => {
  const ARTICLE = '00000000-0000-4000-8000-0000000000d1';
  const DECISION = '00000000-0000-4000-8000-0000000000f1';
  const base = () => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: DECISION }] } : { rows: [] }));
  const BON = { article_fournisseur_id: ARTICLE, decision: 'a_negocier', date_prix_dernier: '2026-11-20', prix_dernier: 26.5 };
  const appelDe = (b) => b.journal.find((j) => j.sql.includes('"decider_hausse"'));

  test('H-P1 l’écran décide : decider_hausse(article, décision, date et prix VUS, qui = e-mail vérifié), par où = ecran, rôle porte ; rend decision_id', async () => {
    for (const decision of ['acceptee', 'a_negocier']) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', '/action/decider_hausse', { entetes: NAV, corps: { ...BON, decision } });
      assert.equal(r.statut, 200, r.corps);
      assert.deepEqual(r.json(), { ok: true, decision_id: DECISION });
      assert.equal(p.base.sqls()[1], 'set local role porte');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
      const a = appelDe(p.base);
      assert.match(a.sql, /"p_date_prix_vu" => \$3::date/);
      assert.match(a.sql, /"p_prix_vu" => \$4::numeric/);
      assert.deepEqual(a.valeurs, [ARTICLE, decision, '2026-11-20', 26.5, 'lea@exemple.fr']);
    }
  });

  test('H-P2 mal formé : refusé 400 AVANT la base (décision hors liste, date ou prix illisibles, prix nul ou négatif, clé en trop comme qui)', async () => {
    const mauvais = [
      { ...BON, decision: 'refusee' }, { ...BON, decision: 'Acceptee' }, { ...BON, decision: 'changer_fournisseur' }, // C8-14 : retiré à la demande de Jérôme (30/11/2026)
      { ...BON, date_prix_dernier: '2026-02-31' }, { ...BON, date_prix_dernier: '20/11/2026' },
      { ...BON, prix_dernier: 0 }, { ...BON, prix_dernier: -1 }, { ...BON, prix_dernier: '26.5' }, { ...BON, prix_dernier: Number.NaN }, { ...BON, prix_dernier: 1e10 },
      { ...BON, article_fournisseur_id: 'pas-un-uuid' }, { ...BON, qui: 'pirate@exemple.test' }, { ...BON, prix_decision: 1 },
      (({ prix_dernier, ...x }) => x)(BON), (({ date_prix_dernier, ...x }) => x)(BON),
    ];
    for (const corps of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/decider_hausse', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0, JSON.stringify(corps));
    }
  });

  test('H-P3 n8n : refusé 403 (personne_obligatoire) avant la base, par /action comme par /rpc', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/decider_hausse', { entetes: N8N, corps: BON });
    assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire']);
    assert.equal(p.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('decider_hausse'));
    const q = monter();
    assert.equal((await appeler(q, 'POST', '/rest/v1/rpc/decider_hausse', { entetes: N8N, corps: {} })).statut, 403);
    assert.equal(q.base.ouvertures.n, 0);
  });

  test('H-P4 les refus de la base ont des phrases claires (prix changé, plus en hausse, article introuvable), jamais le texte interne', () => {
    const e1 = traduireErreurAchats(erreurPg('prix_change'), 'decider_hausse');
    assert.deepEqual([e1.statut, e1.code, e1.message], [409, 'prix_change', 'Le prix a changé depuis l’affichage : relis-le.']);
    const e2 = traduireErreurAchats(erreurPg('pas_en_hausse'), 'decider_hausse');
    assert.deepEqual([e2.statut, e2.code, e2.message], [409, 'pas_en_hausse', 'Ce prix n’est plus en hausse sur la période : recharge la page.']);
    assert.equal(traduireErreurAchats(erreurPg('article_introuvable'), 'decider_hausse').statut, 404);
    // 060 : « À négocier » sur tout article ; sans aucun achat sur la période, un refus clair (jamais le texte interne).
    const e3 = traduireErreurAchats(erreurPg('aucun_achat'), 'decider_hausse');
    assert.deepEqual([e3.statut, e3.code, e3.message], [409, 'aucun_achat', 'Aucun achat de cet article sur la période : il n’y a pas de prix à négocier.']);
    assert.equal(traduireErreurAchats(erreurPg('decision_inconnue'), 'decider_hausse').statut, 400);
    assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), 'decider_hausse').statut, 403);
    for (const code of ['prix_change', 'pas_en_hausse', 'article_introuvable']) assert.doesNotMatch(traduireErreurAchats(erreurPg(code), 'decider_hausse').message, /secrète|pg/);
  });

  test('H-P5 les lectures : v_hausses_etat et v_decisions_hausses à l’écran ; v_hausses_etat et articles_fournisseur pour l’assistant ; 044 : v_hausses_a_traiter ouverte à l’écran (compteur du menu), pas à l’assistant', () => {
    for (const v of ['v_hausses_etat', 'v_decisions_hausses', 'v_hausses_a_traiter']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    for (const v of ['v_hausses_etat', 'articles_fournisseur']) assert.ok(LECTURES_ASSISTANT.includes(v), v);
    assert.ok(!LECTURES_ASSISTANT.includes('v_hausses_a_traiter'));
    assert.ok(!LECTURES_ASSISTANT.includes('decisions_hausses') && !LECTURES_NAVIGATEUR.includes('decisions_hausses'), 'la table elle-même : jamais lue en direct');
    assert.ok(FONCTIONS_ACHATSBASE.includes('decider_hausse'));
  });
});

describe('048 : noter le résultat d’une négociation par la porte (écran, assistant ; jamais n8n)', () => {
  const DEC = '00000000-0000-4000-8000-0000000000e1';
  const RES = '00000000-0000-4000-8000-0000000000e2';
  const base = () => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: RES }] } : { rows: [] }));
  const OBTENU = { decision_id: DEC, resultat: 'obtenu', prix_obtenu: 95, date_fin: '2027-03-31', note: 'Valable pour 10 palettes par commande' };
  const appelDe = (b) => b.journal.find((j) => j.sql.includes('"noter_resultat_decision"'));

  test('NG-P1 l’écran note : noter_resultat_decision(décision, résultat, prix, date de fin, note, qui = e-mail vérifié), par où = ecran, rôle porte ; rend resultat_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: OBTENU });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, resultat_id: RES });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base);
    assert.match(a.sql, /"p_prix_obtenu" => \$3::numeric/);
    assert.match(a.sql, /"p_date_fin" => \$4::date/);
    assert.deepEqual(a.valeurs, [DEC, 'obtenu', 95, '2027-03-31', 'Valable pour 10 palettes par commande', 'lea@exemple.fr']);
    // 079 (N2-12) : plus de refus noté ; « refuse » est refusé 409 refus_retire AVANT la base (la base garde « refuse » pour les anciennes données).
    const q = monter({ base: base() });
    const r2 = await appeler(q, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { decision_id: DEC, resultat: 'refuse' } });
    assert.deepEqual([r2.statut, r2.json().code], [409, 'refus_retire']);
    assert.equal(q.base.ouvertures.n, 0);
  });

  test('NG-P2 mal formé : refusé 400 AVANT la base (résultat hors liste, prix illisible, date impossible, note trop longue, clé en trop)', async () => {
    const mauvais = [
      { ...OBTENU, resultat: 'avoir' }, { ...OBTENU, resultat: 'Obtenu' }, { ...OBTENU, resultat: null },
      { ...OBTENU, prix_obtenu: 0 }, { ...OBTENU, prix_obtenu: -1 }, { ...OBTENU, prix_obtenu: '95' }, { ...OBTENU, prix_obtenu: Number.NaN }, { ...OBTENU, prix_obtenu: 1e10 },
      { ...OBTENU, date_fin: '2027-02-31' }, { ...OBTENU, date_fin: '31/03/2027' }, { ...OBTENU, note: 'x'.repeat(20_001) }, { ...OBTENU, note: 12 },
      { ...OBTENU, decision_id: 'pas-un-uuid' }, { ...OBTENU, qui: 'pirate@exemple.test' }, { ...OBTENU, prix_avant: 100 },
      (({ decision_id, ...x }) => x)(OBTENU), (({ resultat, ...x }) => x)(OBTENU),
    ];
    for (const corps of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps).slice(0, 120));
      assert.equal(p.base.ouvertures.n, 0);
    }
    // La note de 20 000 caractères passe (le plafond est compris).
    const p = monter({ base: base() });
    assert.equal((await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { ...OBTENU, note: 'x'.repeat(20_000) } })).statut, 200);
  });

  test('NG-P3 n8n : refusé 403 (personne_obligatoire) avant la base, par /action comme par /rpc', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: N8N, corps: OBTENU });
    assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire']);
    assert.equal(p.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('noter_resultat_decision'));
    const q = monter();
    assert.equal((await appeler(q, 'POST', '/rest/v1/rpc/noter_resultat_decision', { entetes: N8N, corps: {} })).statut, 403);
    assert.equal(q.base.ouvertures.n, 0);
  });

  test('NG-P4 les refus de la base ont des phrases claires (C7 : propres à l’action), jamais le texte interne', () => {
    const attendus = { decision_introuvable: 404, decision_changee: 409, pas_a_negocier: 409, resultat_inconnu: 400, prix_manquant: 400, prix_pas_plus_bas: 409,
      date_fin_passee: 409, prix_inutile: 400, somme_negative: 400 }; // 052 : somme_negative en plus ; les deux phrases de 048 restent (une base sans 052 les lève encore)
    for (const [code, statut] of Object.entries(attendus)) {
      const e = traduireErreurAchats(erreurPg(code), 'noter_resultat_decision');
      assert.deepEqual([e.statut, e.code], [statut, code], code);
      assert.ok(e.message.length > 10 && !/secrète|pg/.test(e.message), code);
    }
    assert.equal(traduireErreurAchats(erreurPg('decision_changee'), 'noter_resultat_decision').message,
      'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.');
    // Les codes de 048 ne sont pas dans la carte commune : une autre action ne les traduit pas.
    assert.equal(traduireErreurAchats(erreurPg('decision_changee'), 'decider_hausse').code, 'refus_base');
  });

  test('NG-P4 bis prix_pas_plus_bas et date_fin_passee (refus d’une base sans 052) : une phrase en français simple, avec les mots de l’écran, jamais le code brut', () => {
    const phrases = {
      prix_pas_plus_bas: 'Le prix convenu doit être plus bas que le prix de la décision : sinon, choisis « Terminé sans nouveau prix ».',
      date_fin_passee: 'La date de fin est déjà passée : choisis une date à venir, ou laisse-la vide.',
    };
    for (const [code, phrase] of Object.entries(phrases)) {
      const e = traduireErreurAchats(erreurPg(code), 'noter_resultat_decision');
      assert.deepEqual([e.statut, e.code, e.message], [409, code, phrase], code);
      // Ni le code brut, ni le refus générique, ni le texte interne de la base, ni un mot de programme dans la phrase.
      assert.notEqual(e.message, MESSAGE_REFUS_BASE, code);
      assert.ok(!/_|secrète|pg|P0001/.test(e.message), code);
      assert.ok(!e.message.includes(code), code);
      // Les mots de l'écran d'aujourd'hui (« prix convenu », « Le fournisseur refuse ») : plus « prix obtenu » ni « Refusé ».
      assert.ok(!/prix obtenu|« Refusé »/.test(e.message), code);
    }
    // Propres à ce geste : une autre action ne les traduit pas (refus générique, toujours une phrase).
    for (const code of Object.keys(phrases)) {
      const e = traduireErreurAchats(erreurPg(code), 'decider_hausse');
      assert.deepEqual([e.code, e.message], ['refus_base', MESSAGE_REFUS_BASE], code);
    }
  });

  test('NG-P5 les lectures : les 4 vues de 048 à l’écran ; v_negociations et v_negociations_totaux pour l’assistant ; la table jamais en direct', () => {
    for (const v of ['v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    for (const v of ['v_negociations', 'v_negociations_totaux']) assert.ok(LECTURES_ASSISTANT.includes(v), v);
    for (const v of ['v_negociations_a_traiter', 'v_resultats_decisions']) assert.ok(!LECTURES_ASSISTANT.includes(v), v);
    assert.ok(!LECTURES_ASSISTANT.includes('resultats_decisions') && !LECTURES_NAVIGATEUR.includes('resultats_decisions'), 'la table elle-même : jamais lue en direct');
    assert.ok(FONCTIONS_ACHATSBASE.includes('noter_resultat_decision'));
  });
});

describe('051 : contester un prix, noter le résultat, accepter le nouveau prix par la porte (écran, assistant ; jamais n8n)', () => {
  const LIG = '00000000-0000-4000-8000-0000000000f1';
  const CON = '00000000-0000-4000-8000-0000000000f2';
  const RENDU = '00000000-0000-4000-8000-0000000000f3';
  const base = () => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: RENDU }] } : { rows: [] }));
  const CONTESTER = { ligne_id: LIG, prix_facture: 100 };
  const AVOIR = { contestation_id: CON, resultat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis par le fournisseur' };
  const appelDe = (b, fonction) => b.journal.find((j) => j.sql.includes(`"${fonction}"`));

  test('S9 contester : contester_prix_ligne(ligne, prix vu, qui = e-mail vérifié), par où = ecran, rôle porte ; rend contestation_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/contester_prix_ligne', { entetes: NAV, corps: CONTESTER });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, contestation_id: RENDU });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base, 'contester_prix_ligne');
    assert.match(a.sql, /"p_prix_vu" => \$2::numeric/);
    assert.deepEqual(a.valeurs, [LIG, 100, 'lea@exemple.fr']);
  });

  test('S9 noter le résultat : noter_resultat_contestation(contestation, résultat, montant, note, qui) ; rend resultat_id ; « refuse » : montant et note absents → null', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_resultat_contestation', { entetes: NAV, corps: AVOIR });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, resultat_id: RENDU });
    const a = appelDe(p.base, 'noter_resultat_contestation');
    assert.match(a.sql, /"p_montant_obtenu" => \$3::numeric/);
    assert.deepEqual(a.valeurs, [CON, 'avoir_obtenu', 50, 'Avoir promis par le fournisseur', 'lea@exemple.fr']);
    const q = monter({ base: base() });
    const r2 = await appeler(q, 'POST', '/action/noter_resultat_contestation', { entetes: NAV, corps: { contestation_id: CON, resultat: 'refuse' } });
    assert.equal(r2.statut, 200, r2.corps);
    assert.deepEqual(appelDe(q.base, 'noter_resultat_contestation').valeurs, [CON, 'refuse', null, null, 'lea@exemple.fr']);
  });

  test('S9 accepter le nouveau prix : accepter_prix_ligne(ligne, prix vu, qui) ; rend decision_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/accepter_prix_ligne', { entetes: NAV, corps: CONTESTER });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, decision_id: RENDU });
    assert.deepEqual(appelDe(p.base, 'accepter_prix_ligne').valeurs, [LIG, 100, 'lea@exemple.fr']);
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
  });

  test('S9 mal formé : refusé 400 AVANT la base (clé en trop, « qui » dans la demande, prix illisible, résultat hors liste, note trop longue, identifiant mal formé)', async () => {
    const mauvais = [
      ['contester_prix_ligne', { ...CONTESTER, qui: 'pirate@exemple.test' }], ['contester_prix_ligne', { ...CONTESTER, p_qui: 'pirate@exemple.test' }],
      ['contester_prix_ligne', { ...CONTESTER, prix_negocie: 95 }], ['contester_prix_ligne', { ...CONTESTER, prix_facture: '100' }], ['contester_prix_ligne', { ...CONTESTER, prix_facture: 0 }],
      ['contester_prix_ligne', { ...CONTESTER, prix_facture: Number.NaN }], ['contester_prix_ligne', { ...CONTESTER, ligne_id: 'pas-un-uuid' }], ['contester_prix_ligne', { ligne_id: LIG }],
      ['contester_prix_ligne', { prix_facture: 100 }],
      ['accepter_prix_ligne', { ...CONTESTER, decision: 'acceptee' }], ['accepter_prix_ligne', { ...CONTESTER, prix_facture: -1 }], ['accepter_prix_ligne', { ligne_id: LIG }],
      ['accepter_prix_ligne', { ...CONTESTER, ligne_id: null }],
      ['noter_resultat_contestation', { ...AVOIR, resultat: 'obtenu' }], ['noter_resultat_contestation', { ...AVOIR, resultat: 'Refuse' }], ['noter_resultat_contestation', { ...AVOIR, resultat: null }],
      ['noter_resultat_contestation', { ...AVOIR, montant_obtenu: '50' }], ['noter_resultat_contestation', { ...AVOIR, montant_obtenu: 0 }], ['noter_resultat_contestation', { ...AVOIR, montant_obtenu: 1e10 }],
      ['noter_resultat_contestation', { ...AVOIR, note: 'x'.repeat(20_001) }], ['noter_resultat_contestation', { ...AVOIR, note: 'a\u0000b' }], ['noter_resultat_contestation', { ...AVOIR, note: 12 }],
      ['noter_resultat_contestation', { ...AVOIR, contestation_id: 'pas-un-uuid' }], ['noter_resultat_contestation', { ...AVOIR, qui: 'pirate@exemple.test' }],
      ['noter_resultat_contestation', { ...AVOIR, montant_demande: 50 }], ['noter_resultat_contestation', (({ contestation_id, ...x }) => x)(AVOIR)],
      ['noter_resultat_contestation', (({ resultat, ...x }) => x)(AVOIR)],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps).slice(0, 120)}`);
      assert.equal(p.base.ouvertures.n, 0, `${action} : base jamais ouverte`);
    }
    // La note de 20 000 caractères passe (le plafond est compris) ; un montant plus grand que l'écart n'est pas contrôlé ici (la base l'accepte, l'écran prévient).
    const p = monter({ base: base() });
    assert.equal((await appeler(p, 'POST', '/action/noter_resultat_contestation', { entetes: NAV, corps: { ...AVOIR, note: 'x'.repeat(20_000), montant_obtenu: 60 } })).statut, 200);
  });

  test('S9 n8n : les trois actions refusées 403 (personne_obligatoire) avant la base, par /action comme par /rpc', async () => {
    for (const [action, corps] of [['contester_prix_ligne', CONTESTER], ['noter_resultat_contestation', AVOIR], ['accepter_prix_ligne', CONTESTER]]) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(p.base.ouvertures.n, 0, action);
      assert.ok(RPC_INTERDITES_N8N.includes(action), action);
      const q = monter();
      assert.equal((await appeler(q, 'POST', `/rest/v1/rpc/${action}`, { entetes: N8N, corps: {} })).statut, 403, action);
      assert.equal(q.base.ouvertures.n, 0, action);
      assert.ok(FONCTIONS_ACHATSBASE.includes(action), action);
    }
  });

  test('S9 chaque refus de la base a sa phrase (propre à l’action), en français simple, jamais le texte interne', () => {
    const attendus = {
      contester_prix_ligne: { ligne_introuvable: 404, facture_rejetee: 409, pas_de_depassement: 409, pas_negocie: 409, prix_change: 409 },
      noter_resultat_contestation: { contestation_introuvable: 404, resultat_inconnu: 400, montant_manquant: 400, montant_inutile: 400 },
      accepter_prix_ligne: { ligne_introuvable: 404, facture_rejetee: 409, pas_de_depassement: 409, prix_change: 409 },
    };
    for (const [action, codes] of Object.entries(attendus)) {
      for (const [code, statut] of Object.entries(codes)) {
        const e = traduireErreurAchats(erreurPg(code), action);
        assert.deepEqual([e.statut, e.code], [statut, code], `${action} ${code}`);
        assert.ok(e.message.length > 10 && !/secrète|pg|P0001/.test(e.message), `${action} ${code}`);
      }
      // « qui » manquant : la phrase commune (403).
      assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), action).statut, 403, action);
    }
    assert.equal(traduireErreurAchats(erreurPg('pas_de_depassement'), 'contester_prix_ligne').message, 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.');
    assert.equal(traduireErreurAchats(erreurPg('pas_de_depassement'), 'accepter_prix_ligne').message, 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.');
    assert.match(traduireErreurAchats(erreurPg('prix_change'), 'contester_prix_ligne').message, /recharge la page/);
    assert.match(traduireErreurAchats(erreurPg('montant_manquant'), 'noter_resultat_contestation').message, /Refusé/);
    // Les codes de 051 ne sont pas dans la carte commune : une autre action ne les traduit pas.
    assert.equal(traduireErreurAchats(erreurPg('pas_de_depassement'), 'decider_hausse').code, 'refus_base');
    assert.equal(traduireErreurAchats(erreurPg('pas_negocie'), 'accepter_prix_ligne').code, 'refus_base');
  });

  test('S10 les lectures : les 4 vues de 051 lues par les écrans (v_prix_reference n’est lue par aucun écran : pas ouverte) ; v_lignes_prix_reference pour l’assistant (plus v_contestations : « À négocier » les remplace) ; les deux tables jamais en direct', () => {
    for (const v of ['v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(!LECTURES_NAVIGATEUR.includes('v_prix_reference'), 'v_prix_reference : aucun écran ne la lit');
    assert.ok(LECTURES_ASSISTANT.includes('v_lignes_prix_reference'), 'v_lignes_prix_reference');
    for (const v of ['v_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations']) assert.ok(!LECTURES_ASSISTANT.includes(v), `${v} : plus lue par l’assistant (PR 3b : « À négocier » remplace les contestations)`);
    // 052 : les deux vues des discussions sont ouvertes à l'écran (PR 3a) ; l'assistant lit v_discussions (PR 3b : lister_negociations_achat), jamais v_discussions_resultats ; les tables jamais en direct.
    for (const v of ['v_discussions', 'v_discussions_resultats']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(LECTURES_ASSISTANT.includes('v_discussions'));
    assert.ok(!LECTURES_ASSISTANT.includes('v_discussions_resultats'));
    for (const table of ['decisions_hausses', 'resultats_decisions']) assert.ok(!LECTURES_ASSISTANT.includes(table) && !LECTURES_NAVIGATEUR.includes(table), `${table} : jamais lue en direct`);
    for (const table of ['contestations', 'resultats_contestations']) {
      assert.ok(!LECTURES_ASSISTANT.includes(table) && !LECTURES_NAVIGATEUR.includes(table), `${table} : jamais lue en direct`);
    }
    assert.ok(LECTURES_ASSISTANT.every((x) => LECTURES_NAVIGATEUR.includes(x)), 'l’assistant lit un sous-ensemble de ce que lit l’écran');
  });
});

describe('052 : « À négocier » par la porte (mettre à négocier, noter le contact, somme remboursée ; sur une base avec ET sans 052 ; jamais n8n)', () => {
  const LIG = '00000000-0000-4000-8000-0000000000a1';
  const DEC = '00000000-0000-4000-8000-0000000000a2';
  const RES = '00000000-0000-4000-8000-0000000000a3';
  const base = (fonctions = FONCTIONS) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: /noter_resultat/.test(sql) ? RES : DEC }] } : { rows: [] }), fonctions);
  const NEGOCIER = { ligne_id: LIG, prix_facture: 100 };
  const appelDe = (b, f) => b.journal.find((j) => j.sql.includes(`"${f}"`));

  test('AN-P1 mettre à négocier : mettre_a_negocier_ligne(ligne, prix vu, qui = e-mail vérifié), par où = ecran, rôle porte ; rend decision_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/mettre_a_negocier_ligne', { entetes: NAV, corps: NEGOCIER });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, decision_id: DEC });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base, 'mettre_a_negocier_ligne');
    assert.match(a.sql, /"p_ligne_id" => \$1::uuid/);
    assert.match(a.sql, /"p_prix_vu" => \$2::numeric/);
    assert.deepEqual(a.valeurs, [LIG, 100, 'lea@exemple.fr']);
  });

  test('AN-P2 noter le contact : noter_contact_decision(décision, qui) ; rend decision_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_contact_decision', { entetes: NAV, corps: { decision_id: DEC } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, decision_id: DEC });
    assert.deepEqual(appelDe(p.base, 'noter_contact_decision').valeurs, [DEC, 'lea@exemple.fr']);
  });

  test('AN-P3 mal formé : refusé 400 AVANT la base (qui ou clé en trop, prix texte, nul, NaN, uuid faux, clé absente)', async () => {
    const mauvais = [
      ['mettre_a_negocier_ligne', { ...NEGOCIER, qui: 'pirate@exemple.test' }], ['mettre_a_negocier_ligne', { ...NEGOCIER, prix_facture: '100' }], ['mettre_a_negocier_ligne', { ...NEGOCIER, prix_facture: 0 }],
      ['mettre_a_negocier_ligne', { ...NEGOCIER, prix_facture: Number.NaN }], ['mettre_a_negocier_ligne', { ...NEGOCIER, ligne_id: 'pas-un-uuid' }], ['mettre_a_negocier_ligne', { ligne_id: LIG }],
      ['noter_contact_decision', { decision_id: 'pas-un-uuid' }], ['noter_contact_decision', {}], ['noter_contact_decision', { decision_id: DEC, contacte_par: 'pirate@exemple.test' }],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
  });

  test('AN-P4 n8n : refusé 403 (personne_obligatoire) avant la base, par /action comme par /rpc', async () => {
    for (const [action, corps] of [['mettre_a_negocier_ligne', NEGOCIER], ['noter_contact_decision', { decision_id: DEC }]]) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(p.base.ouvertures.n, 0, action);
      assert.ok(RPC_INTERDITES_N8N.includes(action), action);
      const q = monter();
      assert.equal((await appeler(q, 'POST', `/rest/v1/rpc/${action}`, { entetes: N8N, corps: {} })).statut, 403, action);
      assert.ok(FONCTIONS_ACHATSBASE.includes(action), action);
    }
  });

  test('AN-P5 la somme remboursée : passée à la base SEULEMENT si elle est donnée ; mal formée refusée avant la base ; sans elle, le corps est celui de 048', async () => {
    const OBTENU = { decision_id: DEC, resultat: 'obtenu', prix_obtenu: 95, note: 'accord' };
    const p = monter({ base: base() });
    assert.equal((await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { ...OBTENU, somme_remboursee: 40 } })).statut, 200);
    const a = appelDe(p.base, 'noter_resultat_decision');
    assert.match(a.sql, /"p_somme_remboursee" => \$6::numeric/);
    assert.deepEqual(a.valeurs, [DEC, 'obtenu', 95, null, 'accord', 40, 'lea@exemple.fr']);
    const q = monter({ base: base() });
    assert.equal((await appeler(q, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: OBTENU })).statut, 200);
    assert.ok(!appelDe(q.base, 'noter_resultat_decision').sql.includes('p_somme_remboursee'), 'clé absente : pas d’argument de plus');
    for (const somme of ['40', Number.NaN, 1e10, {}, 0, -5]) {
      const m = monter();
      assert.equal((await appeler(m, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { ...OBTENU, somme_remboursee: somme } })).statut, 400, String(somme));
      assert.equal(m.base.ouvertures.n, 0);
    }
  });

  test('AN-P6 base SANS 052 : les deux gestes nouveaux et la somme remboursée répondent 503 « pas encore installé » (jamais une erreur brute) ; noter un résultat sans somme marche encore', async () => {
    for (const [action, corps] of [['mettre_a_negocier_ligne', NEGOCIER], ['noter_contact_decision', { decision_id: DEC }],
      ['noter_resultat_decision', { decision_id: DEC, resultat: 'obtenu', prix_obtenu: 95, somme_remboursee: 40 }]]) {
      const p = monter({ base: base(FONCTIONS_SANS_052) });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code], [503, 'pas_installe'], action);
      assert.match(r.json().message, /pas encore installé/, action);
      assert.ok(!/pg|secrète|argument|fonction/i.test(r.json().message), action);
    }
    const q = monter({ base: base(FONCTIONS_SANS_052) });
    const r = await appeler(q, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { decision_id: DEC, resultat: 'obtenu', prix_obtenu: 95, date_fin: '2027-03-31' } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, resultat_id: RES });
    assert.ok(!appelDe(q.base, 'noter_resultat_decision').sql.includes('p_somme_remboursee'));
    // Les gestes de contestation restent, avec ET sans 052.
    const c = monter({ base: base(FONCTIONS_SANS_052) });
    assert.equal((await appeler(c, 'POST', '/action/contester_prix_ligne', { entetes: NAV, corps: NEGOCIER })).statut, 200);
  });

  test('AN-P7 chaque refus de la base a sa phrase (« prix de référence », jamais « contestation »), en français simple', () => {
    const attendus = { mettre_a_negocier_ligne: { ligne_introuvable: 404, facture_rejetee: 409, pas_de_depassement: 409, prix_change: 409 }, noter_contact_decision: { decision_introuvable: 404, decision_changee: 409, pas_a_negocier: 409 },
      noter_resultat_decision: { somme_negative: 400, prix_manquant: 400, prix_inutile: 400 } };
    for (const [action, codes] of Object.entries(attendus)) {
      for (const [code, statut] of Object.entries(codes)) {
        const e = traduireErreurAchats(erreurPg(code), action);
        assert.deepEqual([e.statut, e.code], [statut, code], `${action} ${code}`);
        assert.ok(e.message.length > 10 && !/secrète|pg|P0001|contestation/i.test(e.message), `${action} ${code}`);
      }
      assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), action).statut, 403, action);
    }
    assert.match(traduireErreurAchats(erreurPg('pas_de_depassement'), 'mettre_a_negocier_ligne').message, /prix de référence/);
    // Les codes propres à 052 ne sont pas dans la carte commune.
    assert.equal(traduireErreurAchats(erreurPg('decision_changee'), 'decider_hausse').code, 'refus_base');
  });

  test('R2-9 facture rejetée (155) : 409 facture_rejetee et sa phrase exacte pour « À négocier », « Contester » et « Accepter » ; une autre action de prix ne la traduit pas', async () => {
    const NEGOCIER_OU_CONTESTER = 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.';
    const attendus = { mettre_a_negocier_ligne: NEGOCIER_OU_CONTESTER, contester_prix_ligne: NEGOCIER_OU_CONTESTER, accepter_prix_ligne: 'Cette facture est rejetée : annule le rejet avant d’accepter un nouveau prix.' };
    for (const [action, phrase] of Object.entries(attendus)) {
      const e = traduireErreurAchats(erreurPg('facture_rejetee'), action);
      assert.deepEqual([e.statut, e.code, e.message], [409, 'facture_rejetee', phrase], action);
      // De bout en bout : la base refuse, la porte rend le 409 et la phrase.
      const refuse = fausseBase((sql) => { if (sql.includes(`"${action}"`)) throw erreurPg('facture_rejetee'); return { rows: [] }; });
      const r = await appeler(monter({ base: refuse }), 'POST', `/action/${action}`, { entetes: NAV, corps: NEGOCIER });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'facture_rejetee', phrase], action);
    }
    assert.equal(traduireErreurAchats(erreurPg('facture_rejetee'), 'decider_hausse').code, 'refus_base');
  });
});

describe('053 : la note de suivi seule par la porte (écran, jamais n8n ; sur une base avec ET sans 053)', () => {
  const DEC = '00000000-0000-4000-8000-0000000000b2';
  const base = (fonctions = FONCTIONS) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: DEC }] } : { rows: [] }), fonctions);
  const appelDe = (b) => b.journal.find((j) => j.sql.includes('"noter_suivi_decision"'));
  const CORPS = { decision_id: DEC, note: '3 déc. e-mail envoyé' };

  test('AN-S1 la note seule : noter_suivi_decision(décision, note, qui = e-mail vérifié), par où = ecran, rôle porte ; rend decision_id', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: CORPS });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, decision_id: DEC });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base);
    assert.match(a.sql, /"p_decision_id" => \$1::uuid/);
    assert.match(a.sql, /"p_note" => \$2::text/);
    assert.deepEqual(a.valeurs, [DEC, '3 déc. e-mail envoyé', 'lea@exemple.fr']);
  });

  test('AN-S2 mal formé : refusé 400 AVANT la base (clé en trop, note vide, espaces seuls, trop longue, caractère nul, nombre, uuid faux, clé absente)', async () => {
    const mauvais = [{ ...CORPS, qui: 'pirate@exemple.test' }, { ...CORPS, note_suivi_par: 'pirate@exemple.test' }, { ...CORPS, resultat: 'obtenu' }, { ...CORPS, note: '' }, { ...CORPS, note: '   \n\t ' },
      { ...CORPS, note: 'x'.repeat(NOTE_MAX + 1) }, { ...CORPS, note: 'a\u0000b' }, { ...CORPS, note: 12 }, { ...CORPS, note: null }, { ...CORPS, decision_id: 'pas-un-uuid' }, { decision_id: DEC }, { note: 'seule' }, {}];
    for (const corps of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps).slice(0, 80));
      assert.equal(p.base.ouvertures.n, 0);
    }
    // La limite exacte passe.
    const p = monter({ base: base() });
    assert.equal((await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: { ...CORPS, note: 'x'.repeat(NOTE_MAX) } })).statut, 200);
  });

  test('AN-S3 n8n : refusé 403 (personne_obligatoire) avant la base, par /action comme par /rpc', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: N8N, corps: CORPS });
    assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire']);
    assert.equal(p.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('noter_suivi_decision'));
    assert.equal((await appeler(monter(), 'POST', '/rest/v1/rpc/noter_suivi_decision', { entetes: N8N, corps: {} })).statut, 403);
    assert.ok(FONCTIONS_ACHATSBASE.includes('noter_suivi_decision'));
  });

  test('AN-S4 base SANS 053 (avec 052) : 503 « pas installé » avec la phrase de la note seule, jamais une erreur brute ; les gestes de 052 marchent encore', async () => {
    const p = monter({ base: base(FONCTIONS_SANS_053) });
    const r = await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: CORPS });
    assert.deepEqual([r.statut, r.json().code], [503, 'pas_installe']);
    assert.equal(r.json().message, 'La note seule n’est pas encore installée dans la base de cette maison.');
    assert.ok(!/pg|secrète|argument|fonction|À négocier/i.test(r.json().message));
    // Une base sans 052 (donc sans 053) : la même phrase.
    const q = monter({ base: base(FONCTIONS_SANS_052) });
    const r2 = await appeler(q, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: CORPS });
    assert.deepEqual([r2.statut, r2.json().code, r2.json().message], [503, 'pas_installe', 'La note seule n’est pas encore installée dans la base de cette maison.']);
    const c = monter({ base: base(FONCTIONS_SANS_053) });
    assert.equal((await appeler(c, 'POST', '/action/noter_contact_decision', { entetes: NAV, corps: { decision_id: DEC } })).statut, 200, 'le contact marche sans 053');
    assert.equal((await appeler(monter({ base: base(FONCTIONS_SANS_053) }), 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { decision_id: DEC, resultat: 'obtenu', prix_obtenu: 95 } })).statut, 200, 'le résultat marche sans 053');
  });

  test('AN-S5 chaque refus de la base a sa phrase en français simple (note vide, trop longue, introuvable, remplacée, pas à négocier, résultat déjà noté)', () => {
    const attendus = { note_vide: 400, note_trop_longue: 400, decision_introuvable: 404, decision_changee: 409, pas_a_negocier: 409, resultat_deja_note: 409 };
    for (const [code, statut] of Object.entries(attendus)) {
      const e = traduireErreurAchats(erreurPg(code), 'noter_suivi_decision');
      assert.deepEqual([e.statut, e.code], [statut, code], code);
      assert.ok(e.message.length > 8 && !/secrète|pg|P0001|contestation/i.test(e.message), code);
    }
    assert.equal(traduireErreurAchats(erreurPg('note_vide'), 'noter_suivi_decision').message, 'Écris une note.');
    assert.equal(traduireErreurAchats(erreurPg('resultat_deja_note'), 'noter_suivi_decision').message,
      'Un résultat a déjà été noté sur cette ligne : recharge la page (la note se met dans le résultat, lien « changer »).');
    assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), 'noter_suivi_decision').statut, 403);
    // Les codes propres à la note ne sont pas dans la carte commune.
    assert.equal(traduireErreurAchats(erreurPg('resultat_deja_note'), 'noter_contact_decision').code, 'refus_base');
  });

  test('AN-S5b la garde de la base (decision_figee : migration 053 pas à jour) a sa phrase vraie ; la longueur BRUTE de la note est bornée avant le trim (2 × NOTE_MAX)', async () => {
    const e = traduireErreurAchats(erreurPg('decision_figee'), 'noter_suivi_decision');
    assert.deepEqual([e.statut, e.code, e.message], [409, 'decision_figee', 'La note n’a pas pu être enregistrée : la base n’est pas à jour.']);
    assert.equal(traduireErreurAchats(erreurPg('decision_figee'), 'noter_contact_decision').code, 'refus_base', 'les autres gestes gardent le refus générique');
    // 2 × NOTE_MAX + 1 caractères bruts : refusé avant la base, même si le texte rogné serait court ; 2 × NOTE_MAX bruts avec un texte rogné court : accepté.
    const p = monter();
    const trop = await appeler(p, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: { ...CORPS, note: `${' '.repeat(2 * NOTE_MAX)}x` } });
    assert.equal(trop.statut, 400);
    assert.equal(p.base.ouvertures.n, 0);
    const q = monter({ base: base() });
    assert.equal((await appeler(q, 'POST', '/action/noter_suivi_decision', { entetes: NAV, corps: { ...CORPS, note: `${' '.repeat(2 * NOTE_MAX - 1)}x` } })).statut, 200);
  });

  test('AN-S6 la vue de la note est lisible à l’écran et à l’assistant (jamais d’écriture en direct), la base garde decisions_hausses fermée', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_discussions_suivi'));
    assert.ok(LECTURES_ASSISTANT.includes('v_discussions_suivi'));
    assert.ok(LECTURES_ASSISTANT.every((x) => LECTURES_NAVIGATEUR.includes(x)));
    assert.ok(!LECTURES_ASSISTANT.includes('decisions_hausses') && !LECTURES_NAVIGATEUR.includes('decisions_hausses'));
  });
});

describe('044 (plan C8) : la période des Achats, réglée par l’écran seulement (jamais n8n ni un assistant)', () => {
  const base = () => fausseBase((sql) => (/"regler_periode_achats"/.test(sql) ? { rows: [{ valeur: 12 }] } : { rows: [] }));
  const appelDe = (b) => b.journal.find((j) => j.sql.includes('"regler_periode_achats"'));

  test('PE-P1 l’écran règle 12 ou 24 : regler_periode_achats(mois, qui = e-mail vérifié), par où = ecran, rôle porte ; rend { ok: true }', async () => {
    for (const mois of [12, 24]) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', '/action/regler_periode_achats', { entetes: NAV, corps: { periode_mois: mois } });
      assert.equal(r.statut, 200, r.corps);
      assert.deepEqual(r.json(), { ok: true });
      assert.equal(p.base.sqls()[1], 'set local role porte');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
      const a = appelDe(p.base);
      assert.match(a.sql, /"p_mois" => \$1::integer/);
      assert.deepEqual(a.valeurs, [mois, 'lea@exemple.fr']);
    }
  });

  test('PE-P2 mal formé : refusé 400 AVANT la base (6, 36, texte « 12 », 12.5, null, absent, clé en trop comme qui)', async () => {
    for (const corps of [{ periode_mois: 6 }, { periode_mois: 36 }, { periode_mois: '12' }, { periode_mois: 12.5 }, { periode_mois: null }, {}, { periode_mois: 12, qui: 'pirate@exemple.test' }]) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/regler_periode_achats', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0, JSON.stringify(corps));
    }
  });

  test('PE-P3 n8n : refusé 403 (reglage_par_ecran) avant la base, par /action comme par /rpc ; un compte hors de la maison : refusé', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/regler_periode_achats', { entetes: N8N, corps: { periode_mois: 12 } });
    assert.deepEqual([r.statut, r.json().code], [403, 'reglage_par_ecran']);
    assert.equal(p.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('regler_periode_achats'));
    const q = monter();
    assert.equal((await appeler(q, 'POST', '/rest/v1/rpc/regler_periode_achats', { entetes: N8N, corps: { p_mois: 12 } })).statut, 403);
    assert.equal(q.base.ouvertures.n, 0);
    const autre = monter({ comptes: [] });
    assert.equal((await appeler(autre, 'POST', '/action/regler_periode_achats', { entetes: NAV, corps: { periode_mois: 12 } })).statut, 403);
    assert.equal(autre.base.ouvertures.n, 0);
    const nav = monter();
    assert.equal((await appeler(nav, 'POST', '/rest/v1/rpc/regler_periode_achats', { entetes: NAV, corps: { p_mois: 12 } })).statut, 403, 'l’écran passe par /action, jamais par /rpc');
  });

  test('PE-P4 un assistant (Claude, ChatGPT, autre), même avec un compte autorisé de la maison : refusé avant la base, plafond non consommé (l’assistant lit la période, ne la règle pas)', async () => {
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      const b = base();
      let plafond = 0;
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, comptesEssai: ['jerome@exemple.fr'] });
      await assert.rejects(s.executer({ voie, email: 'jerome@exemple.fr', avantEcriture: async () => { plafond += 1; } }, { action: 'regler_periode_achats', periode_mois: 12 }),
        { statut: 403, code: 'reglage_par_ecran', message: MESSAGE_REGLAGE_PAR_ECRAN }, voie);
      assert.deepEqual([b.ouvertures.n, plafond], [0, 0], voie);
    }
  });

  test('PE-P5 les refus de la base ont des phrases claires ; les lectures ouvertes (écran : cartes, réglage, à décider ; assistant : cartes, réglage)', () => {
    const e1 = traduireErreurAchats(erreurPg('periode_inconnue'), 'regler_periode_achats');
    assert.deepEqual([e1.statut, e1.code, e1.message], [400, 'periode_inconnue', MESSAGE_PERIODE_INCONNUE]);
    for (const code of ['reglage_par_ecran', 'reglage_par_fonction']) {
      const e = traduireErreurAchats(erreurPg(code), 'regler_periode_achats');
      assert.deepEqual([e.statut, e.code, e.message], [403, code, MESSAGE_REGLAGE_PAR_ECRAN]);
    }
    assert.equal(traduireErreurAchats(erreurPg('qui_obligatoire'), 'regler_periode_achats').statut, 403);
    for (const v of ['v_hausses_a_traiter', 'v_hausses_cartes', 'v_reglages_achats']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    for (const v of ['v_hausses_cartes', 'v_reglages_achats']) assert.ok(LECTURES_ASSISTANT.includes(v), v);
    assert.ok(!LECTURES_NAVIGATEUR.includes('reglages_achats') && !LECTURES_ASSISTANT.includes('reglages_achats'), 'la table elle-même : jamais lue en direct');
    assert.ok(FONCTIONS_ACHATSBASE.includes('regler_periode_achats'));
  });
});

describe('078 (N1) : les contacts d’un fournisseur par la porte (écran et assistant, jamais n8n ; base avec ET sans 078)', () => {
  const FOURN = '00000000-0000-4000-8000-0000000000c1';
  const CONTACT = '00000000-0000-4000-8000-0000000000c2';
  const FONCTIONS_078 = [...FONCTIONS,
    { nom: 'ajouter_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_nom', 'p_telephone', 'p_email', 'p_principal', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'boolean', 'text', 'uuid'] },
    { nom: 'modifier_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
    { nom: 'retirer_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
    { nom: 'remettre_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] }];
  const base = (fonctions = FONCTIONS_078) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: CONTACT }] } : { rows: [] }), fonctions);
  const GESTES_CONTACT = [
    ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'Contact Essai', telephone: '04 00 00 00 00', email: 'contact@exemple.test', principal: true }],
    ['modifier_contact_fournisseur', { id: CONTACT, champs: { nom: 'Contact Essai bis', email: null } }],
    ['modifier_contact_fournisseur', { id: CONTACT, champs: { principal: true } }],
    ['retirer_contact_fournisseur', { id: CONTACT }],
    ['remettre_contact_fournisseur', { id: CONTACT }],
  ];

  test('N1-14 l’écran ajoute, modifie, rend principal, retire et remet un contact : la fonction de la base avec qui = l’e-mail vérifié, par où = ecran, rôle porte ; rend contact_id', async () => {
    for (const [action, corps] of GESTES_CONTACT) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 200, `${action} ${r.corps}`);
      assert.deepEqual(r.json(), { ok: true, contact_id: CONTACT }, action);
      assert.equal(p.base.sqls()[1], 'set local role porte');
      assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran'], action);
      const a = p.base.journal.find((j) => j.sql.includes(`"${action}"`));
      assert.ok(a, action);
      assert.equal(a.valeurs.at(-1), 'lea@exemple.fr', `${action} : p_qui en dernier, jamais lu dans la demande`);
    }
    const p = monter({ base: base() });
    await appeler(p, 'POST', '/action/ajouter_contact_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOURN, nom: 'Seul' } });
    const a = p.base.journal.find((j) => j.sql.includes('"ajouter_contact_fournisseur"'));
    assert.match(a.sql, /"p_principal" => \$5::boolean/);
    assert.deepEqual(a.valeurs, [FOURN, 'Seul', null, null, false, 'lea@exemple.fr'], 'facultatifs absents = null ; principal absent = faux (la base rend le premier principal d’office)');
    for (const nom of ['ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(nom) && FONCTIONS_ACHATSBASE.includes(nom), nom);
    }
  });

  test('N1-14 n8n est refusé AVANT la base (403, personne_obligatoire), par /action comme par /rpc', async () => {
    for (const [action, corps] of GESTES_CONTACT) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(p.base.ouvertures.n, 0, action);
      assert.ok(RPC_INTERDITES_N8N.includes(action), action);
      assert.equal((await appeler(monter(), 'POST', `/rest/v1/rpc/${action}`, { entetes: N8N, corps: {} })).statut, 403, action);
    }
  });

  test('N1-14 une demande mal formée est refusée (400) AVANT la base : clé en trop, « principal » faux ou en texte, champ inconnu, objet vide, textes trop longs', async () => {
    const mauvais = [
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', qui: 'pirate@exemple.test' }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', principal: 'oui' }],
      ['ajouter_contact_fournisseur', { fournisseur_id: 'pas-un-uuid', nom: 'X' }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'x'.repeat(201) }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, email: `${'x'.repeat(300)}@exemple.test` }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { principal: false } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { fonction: 'Commercial' } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: {} }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { nom: 12 } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { nom: 'x'.repeat(301) } }],
      ['retirer_contact_fournisseur', { id: CONTACT, fournisseur_id: FOURN }],
      ['remettre_contact_fournisseur', {}],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps).slice(0, 80)}`);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
  });

  test('N1-16 chaque refus de la base rend une phrase en français, sans code technique', () => {
    const attendus = {
      qui_obligatoire: 403, fournisseur_introuvable: 404, contact_vide: 400, email_invalide: 400, telephone_invalide: 400, texte_trop_long: 400, trop_de_contacts: 409,
      contact_en_double: 409, contact_introuvable: 404, champ_inconnu: 400, champs_invalides: 400, contact_retire: 409, principal_obligatoire: 409, contact_par_bouton: 409,
    };
    for (const action of ['ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur']) {
      for (const [code, statut] of Object.entries(attendus)) {
        const e = traduireErreurAchats(erreurPg(code), action);
        assert.deepEqual([e.statut, e.code], [statut, code], `${action} ${code}`);
        assert.notEqual(e.message, MESSAGE_REFUS_BASE, `${action} ${code} : une vraie phrase`);
        assert.ok(e.message.length > 10 && !/[a-z]+_[a-z]+|secrète|pg|P0001/.test(e.message), `${action} ${code} : ${e.message}`);
      }
    }
    assert.equal(traduireErreurAchats(erreurPg('contact_en_double'), 'ajouter_contact_fournisseur').message, 'Ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone.');
    assert.equal(traduireErreurAchats(erreurPg('trop_de_contacts'), 'ajouter_contact_fournisseur').message, 'Ce fournisseur a déjà 10 contacts : retire-en un avant d’en ajouter un autre.');
  });

  test('N1-18 base SANS 078 : les 4 gestes rendent 503 « pas installé » avec la phrase des contacts, jamais une erreur brute', async () => {
    for (const [action, corps] of GESTES_CONTACT) {
      const p = monter({ base: base(FONCTIONS) });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', 'Les contacts des fournisseurs ne sont pas encore installés dans la base de cette maison.'], action);
    }
  });

  test('N1-14 la vue des contacts est lisible à l’écran et à l’assistant ; la table jamais en direct', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_contacts_fournisseur'));
    assert.ok(LECTURES_ASSISTANT.includes('v_contacts_fournisseur'));
    assert.ok(!LECTURES_NAVIGATEUR.includes('contacts_fournisseur') && !LECTURES_ASSISTANT.includes('contacts_fournisseur'));
  });
});

// ———————————————————————————————————————————————— 234 (E5a, 27/12/2026) : un contact de fournisseur peut être lié à une agence (critère 34a côté porte)
describe('234 (E5a) : l’agence d’un contact par la porte (facultative ; même porte pour l’écran et l’assistant, jamais n8n ; base avec ET sans 234)', () => {
  const FOURN = '00000000-0000-4000-8000-0000000000c1';
  const CONTACT = '00000000-0000-4000-8000-0000000000c2';
  const AGENCE = '00000000-0000-4000-8000-0000000000c3';
  const FONCTIONS_078 = [...FONCTIONS,
    { nom: 'ajouter_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_nom', 'p_telephone', 'p_email', 'p_principal', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'boolean', 'text', 'uuid'] },
    { nom: 'modifier_contact_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] }];
  const AVEC_AGENCE = { nom: 'ajouter_contact_fournisseur_agence', ensemble: false, composite: false, vide: false,
    noms: ['p_fournisseur_id', 'p_nom', 'p_telephone', 'p_email', 'p_principal', 'p_etablissement_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'boolean', 'uuid', 'text', 'uuid'] };
  const FONCTIONS_234 = [...FONCTIONS_078, AVEC_AGENCE];
  const base = (fonctions = FONCTIONS_234, repondre = null) => fausseBase((sql) => (repondre?.(sql) ?? (/ as valeur$/.test(sql) ? { rows: [{ valeur: CONTACT }] } : { rows: [] })), fonctions);
  const appelDe = (b, fonction) => b.journal.find((j) => j.sql.includes(`"${fonction}"`));
  const PHRASE_PAS_INSTALLEE = 'L’agence d’un contact n’est pas encore installée dans la base de cette maison : enregistre le contact sans agence.';

  test('E5a-1 (34a) ajouter avec une agence : la fonction au nom neuf de 234, p_etablissement_id passé en uuid, p_qui ajouté par la porte ; l’ancienne n’est pas appelée', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/ajouter_contact_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOURN, email: 'achats@exemple.test', etablissement_id: AGENCE } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, contact_id: CONTACT });
    const a = appelDe(p.base, 'ajouter_contact_fournisseur_agence');
    assert.ok(a, 'la fonction avec agence est appelée');
    assert.match(a.sql, /"p_etablissement_id" => \$\d+::uuid/);
    assert.deepEqual(a.valeurs, [FOURN, null, null, 'achats@exemple.test', false, AGENCE, 'lea@exemple.fr'], 'les arguments de 078, l’agence, puis p_qui = e-mail vérifié');
    assert.equal(appelDe(p.base, 'ajouter_contact_fournisseur'), undefined, 'pas l’ancienne');
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
  });

  test('E5a-2 ajouter SANS agence (absente ou null) : la fonction de 078, comme avant, avec ou sans 234 (jamais un argument inconnu)', async () => {
    for (const fonctions of [FONCTIONS_234, FONCTIONS_078]) {
      for (const plus of [{}, { etablissement_id: null }]) {
        const p = monter({ base: base(fonctions) });
        const r = await appeler(p, 'POST', '/action/ajouter_contact_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOURN, nom: 'Seul', ...plus } });
        assert.equal(r.statut, 200, r.corps);
        const a = appelDe(p.base, 'ajouter_contact_fournisseur');
        assert.ok(a && !a.sql.includes('p_etablissement_id'), 'ancienne fonction, sans l’agence');
        assert.deepEqual(a.valeurs, [FOURN, 'Seul', null, null, false, 'lea@exemple.fr']);
        assert.equal(appelDe(p.base, 'ajouter_contact_fournisseur_agence'), undefined);
      }
    }
  });

  test('E5a-3 modifier : la clé etablissement_id (un identifiant, null ou vide pour retirer) part telle quelle dans p_champs, seule ou avec les autres ; même fonction, même signature', async () => {
    for (const champs of [{ etablissement_id: AGENCE }, { etablissement_id: null }, { etablissement_id: '' }, { nom: 'Contact', telephone: null, email: 'a@exemple.test', principal: true, etablissement_id: AGENCE }]) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', '/action/modifier_contact_fournisseur', { entetes: NAV, corps: { id: CONTACT, champs } });
      assert.equal(r.statut, 200, `${JSON.stringify(champs)} ${r.corps}`);
      assert.deepEqual(r.json(), { ok: true, contact_id: CONTACT });
      const a = appelDe(p.base, 'modifier_contact_fournisseur');
      assert.match(a.sql, /"p_champs" => \$2::jsonb/);
      assert.deepEqual(JSON.parse(a.valeurs[1]), champs);
      assert.equal(a.valeurs.at(-1), 'lea@exemple.fr');
    }
  });

  test('E5a-4 base SANS 234 et agence demandée : 503 « pas installé » avec la phrase de l’agence, AUCUNE fonction appelée (l’agence n’est jamais ignorée en silence) ; sans agence, tout marche comme avant', async () => {
    const demandes = [
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', etablissement_id: AGENCE }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: AGENCE } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { nom: 'X', etablissement_id: null } }],
    ];
    for (const [action, corps] of demandes) {
      const p = monter({ base: base(FONCTIONS_078) });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', PHRASE_PAS_INSTALLEE], action);
      assert.ok(!p.base.journal.some((j) => /contact_fournisseur/.test(j.sql)), `${action} : aucune fonction des contacts appelée`);
    }
    const p = monter({ base: base(FONCTIONS_078) });
    assert.equal((await appeler(p, 'POST', '/action/modifier_contact_fournisseur', { entetes: NAV, corps: { id: CONTACT, champs: { nom: 'X' } } })).statut, 200, 'sans la clé : comme avant');
    // Base sans 078 du tout : la phrase des contacts (rien n'est installé), y compris avec une agence.
    const p0 = monter({ base: base(FONCTIONS) });
    const r0 = await appeler(p0, 'POST', '/action/ajouter_contact_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOURN, nom: 'X', etablissement_id: AGENCE } });
    assert.deepEqual([r0.statut, r0.json().code, r0.json().message], [503, 'pas_installe', 'Les contacts des fournisseurs ne sont pas encore installés dans la base de cette maison.']);
  });

  test('E5a-5 une demande mal formée est refusée (400) AVANT la base : agence qui n’est pas un identifiant, nombre, objet, clé inconnue', async () => {
    const mauvais = [
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', etablissement_id: 'pas-un-uuid' }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', etablissement_id: '' }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', etablissement_id: 12 }],
      ['ajouter_contact_fournisseur', { fournisseur_id: FOURN, nom: 'X', agence_id: AGENCE }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: 'pas-un-uuid' } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: 12 } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: true } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: { id: AGENCE } } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { agence_id: AGENCE } }],
      ['modifier_contact_fournisseur', { id: CONTACT, champs: { etablissement_id: AGENCE, fournisseur_id: FOURN } }],
    ];
    for (const [action, corps] of mauvais) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 400, `${action} ${JSON.stringify(corps).slice(0, 90)}`);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
  });

  test('E5a-6 (34a) les refus de la base sur l’agence ont une phrase en français, sans code technique ; les phrases de 078 restent', () => {
    const attendus = { agence_introuvable: 404, agence_autre_fournisseur: 409, agence_desactivee: 409 };
    for (const action of ['ajouter_contact_fournisseur', 'modifier_contact_fournisseur']) {
      for (const [code, statut] of Object.entries(attendus)) {
        const e = traduireErreurAchats(erreurPg(code), action);
        assert.deepEqual([e.statut, e.code], [statut, code], `${action} ${code}`);
        assert.notEqual(e.message, MESSAGE_REFUS_BASE, `${action} ${code} : une vraie phrase`);
        assert.ok(e.message.length > 10 && !/[a-z]+_[a-z]+|secrète|pg|P0001/.test(e.message), `${action} ${code} : ${e.message}`);
      }
    }
    assert.equal(traduireErreurAchats(erreurPg('agence_autre_fournisseur'), 'modifier_contact_fournisseur').message, 'Cette agence n’est pas une agence de ce fournisseur.');
    assert.equal(traduireErreurAchats(erreurPg('agence_desactivee'), 'ajouter_contact_fournisseur').message, 'Cette agence est désactivée : choisis-en une autre.');
    assert.equal(traduireErreurAchats(erreurPg('champ_inconnu'), 'modifier_contact_fournisseur').message, 'Seuls le nom, le téléphone, l’e-mail, l’agence et « principal » d’un contact se modifient.');
    assert.equal(traduireErreurAchats(erreurPg('contact_en_double'), 'ajouter_contact_fournisseur').message, 'Ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone.');
  });

  test('E5a-7 un refus de la base (agence d’un autre fournisseur) remonte par la porte en 409 avec sa phrase, pour l’écran', async () => {
    const p = monter({ base: base(FONCTIONS_234, (sql) => { if (/"ajouter_contact_fournisseur_agence"/.test(sql)) throw erreurPg('agence_autre_fournisseur'); return null; }) });
    const r = await appeler(p, 'POST', '/action/ajouter_contact_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOURN, nom: 'X', etablissement_id: AGENCE } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'agence_autre_fournisseur', 'Cette agence n’est pas une agence de ce fournisseur.']);
    assert.ok(!r.corps.includes('secrète'), 'aucun texte de pg');
  });

  test('E5a-8 n8n : refusé AVANT la base avec une agence aussi ; les fonctions de 234 jamais par /rpc ; la vue neuve ouverte à l’écran et à l’assistant, la table jamais', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/ajouter_contact_fournisseur', { entetes: N8N, corps: { fournisseur_id: FOURN, nom: 'X', etablissement_id: AGENCE } });
    assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire']);
    assert.equal(p.base.ouvertures.n, 0);
    for (const rpc of ['ajouter_contact_fournisseur_agence', 'contact_fournisseur_agence']) {
      assert.ok(RPC_INTERDITES_N8N.includes(rpc), `${rpc} interdite à n8n`);
      assert.ok(!RPC_PERMISES_N8N.includes(rpc), `${rpc} jamais permise à n8n`);
      assert.equal((await appeler(monter(), 'POST', `/rest/v1/rpc/${rpc}`, { entetes: N8N, corps: {} })).statut, 403, rpc);
    }
    assert.ok(LECTURES_NAVIGATEUR.includes('v_contacts_fournisseur_agence') && LECTURES_ASSISTANT.includes('v_contacts_fournisseur_agence'));
    assert.ok(LECTURES_NAVIGATEUR.includes('v_contacts_fournisseur') && LECTURES_ASSISTANT.includes('v_contacts_fournisseur'), 'la vue de 078 reste ouverte (base sans 234)');
    assert.ok(!LECTURES_NAVIGATEUR.includes('contacts_fournisseur') && !LECTURES_ASSISTANT.includes('contacts_fournisseur'));
  });
});

describe('079 (N2) : noter un appel, « message copié », « Annuler » un contact par la porte (une personne seulement ; sur une base avec ET sans 079)', () => {
  const FOU = '00000000-0000-4000-8000-0000000000f1', DA = '00000000-0000-4000-8000-0000000000a1', DB = '00000000-0000-4000-8000-0000000000a2', APPEL = '00000000-0000-4000-8000-0000000000c1';
  const FONCTIONS_079 = [...FONCTIONS,
    { nom: 'noter_appel_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_note', 'p_prix', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'jsonb', 'text', 'uuid'] },
    { nom: 'noter_contacts_groupes', ensemble: false, composite: false, vide: false, noms: ['p_decision_ids', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid[]', 'text', 'uuid'] },
    { nom: 'annuler_contacts_groupes', ensemble: false, composite: false, vide: true, noms: ['p_decision_ids', 'p_qui', 'p_appel_id', 'p_qui_id'], modes: [], types: ['uuid[]', 'text', 'uuid', 'uuid'] },
  ];
  const RENDU = { appel_id: APPEL, articles: [{ decision_id: DA, ferme: true, prix: 102, a_relancer_le: null }, { decision_id: DB, ferme: false, prix: null, a_relancer_le: '2026-12-18' }] };
  const base = (rendu = RENDU, fonctions = FONCTIONS_079) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: rendu }] } : { rows: [] }), fonctions);
  const appelDe = (b, nom) => b.journal.find((j) => j.sql.includes(`"${nom}"`));
  const APPEL_CORPS = { fournisseur_id: FOU, note: 'Appelé ce matin : baisse sur le ciment, rien sur le reste', prix: [{ decision_id: DA, prix: 102 }] };

  test('N2-02 N2-03 N2-04 noter_appel_fournisseur(fournisseur, note, prix en jsonb, qui = e-mail vérifié), par où = ecran, rôle porte ; un prix plus cher passe ; réponse en liste blanche', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_appel_fournisseur', { entetes: NAV, corps: APPEL_CORPS });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, ...RENDU });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base, 'noter_appel_fournisseur');
    assert.match(a.sql, /"p_prix" => \$3::jsonb/);
    assert.deepEqual(a.valeurs, [FOU, APPEL_CORPS.note, JSON.stringify([{ decision_id: DA, prix: 102 }]), 'lea@exemple.fr']);
    // Une note seule (prix absent) : p_prix vide ; un prix seul (sans note) : p_note vide. Aucun contrôle « plus cher » : la porte ne connaît pas le dernier prix payé.
    const q = monter({ base: base() });
    assert.equal((await appeler(q, 'POST', '/action/noter_appel_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOU, note: 'Rappeler lundi' } })).statut, 200);
    assert.deepEqual(appelDe(q.base, 'noter_appel_fournisseur').valeurs, [FOU, 'Rappeler lundi', null, 'lea@exemple.fr']);
    const c = monter({ base: base() });
    assert.equal((await appeler(c, 'POST', '/action/noter_appel_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOU, prix: [{ decision_id: DA, prix: 1250.5 }] } })).statut, 200);
    assert.deepEqual(appelDe(c.base, 'noter_appel_fournisseur').valeurs.slice(1, 3), [null, JSON.stringify([{ decision_id: DA, prix: 1250.5 }])]);
    // La réponse : rien d'autre que appel_id et articles (decision_id, ferme, prix, a_relancer_le) ; un article mal formé n'est pas rendu.
    assert.deepEqual(reponseAppel({ appel_id: APPEL, secret: 'x', articles: [{ decision_id: DA, ferme: true, prix: 102, a_relancer_le: null, note: 'interne' }, { decision_id: 'x', ferme: true },
      { decision_id: DB, ferme: 'oui' }, { decision_id: DB, ferme: false, prix: '12', a_relancer_le: '2026-02-31' }] }),
    { ok: true, appel_id: APPEL, articles: [{ decision_id: DA, ferme: true, prix: 102, a_relancer_le: null }, { decision_id: DB, ferme: false, prix: null, a_relancer_le: null }] });
    assert.deepEqual(reponseAppel(null), { ok: true });
  });

  test('N2-05 appel vide (ni note ni prix) : 400 appel_vide AVANT la base ; prix mal formés, doublon, clé en trop : 400 avant la base', async () => {
    for (const corps of [{ fournisseur_id: FOU }, { fournisseur_id: FOU, note: '   ' }, { fournisseur_id: FOU, prix: [] }, { fournisseur_id: FOU, note: ' ', prix: null }]) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/noter_appel_fournisseur', { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [400, 'appel_vide', MESSAGE_APPEL_VIDE], JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0);
    }
    const mauvais = [{ prix: [{ decision_id: DA, prix: 0 }] }, { prix: [{ decision_id: DA, prix: -1 }] }, { prix: [{ decision_id: DA, prix: '102' }] }, { prix: [{ decision_id: DA }] },
      { prix: [{ decision_id: DA, prix: 102, qui: 'pirate@exemple.test' }] }, { prix: [{ decision_id: 'pas-un-uuid', prix: 102 }] }, { prix: [{ decision_id: DA, prix: 102 }, { decision_id: DA.toUpperCase(), prix: 103 }] },
      { prix: { decision_id: DA, prix: 102 } }, { prix: [[DA, 102]] }, { note: 'x'.repeat(NOTE_MAX + 1) }, { note: 'ok', qui: 'pirate@exemple.test' }, { note: 'ok', appel_id: APPEL }, { note: 'ok', fournisseur_id: 'x' }];
    for (const m of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/noter_appel_fournisseur', { entetes: NAV, corps: { fournisseur_id: FOU, ...m } });
      assert.equal(r.statut, 400, JSON.stringify(m).slice(0, 80));
      assert.equal(p.base.ouvertures.n, 0);
    }
    // Les refus de la base ont chacun leur phrase française et leur statut.
    const attendus = { qui_obligatoire: 403, fournisseur_introuvable: 404, appel_vide: 400, note_trop_longue: 400, prix_invalide: 400, prix_en_double: 400, decision_pas_de_ce_fournisseur: 409,
      decision_changee: 409, negociation_deja_fermee: 409, aucune_negociation_ouverte: 409 };
    for (const [code, statut] of Object.entries(attendus)) {
      const e = traduireErreurAchats(erreurPg(code), 'noter_appel_fournisseur');
      assert.equal(e.statut, statut, code);
      assert.ok(!/pg|secrète|argument|fonction/i.test(e.message), code);
    }
  });

  test('N2-08 noter_contacts_groupes(décisions en uuid[]) rend appel_id ; rien d’écrit (double clic du même jour) : { ok } seul ; annuler_contacts_groupes rend { ok }', async () => {
    const p = monter({ base: base(APPEL) });
    const r = await appeler(p, 'POST', '/action/noter_contacts_groupes', { entetes: NAV, corps: { decision_ids: [DA, DB] } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, appel_id: APPEL });
    const a = appelDe(p.base, 'noter_contacts_groupes');
    assert.match(a.sql, /"p_decision_ids" => \$1::uuid\[\]/);
    assert.deepEqual(a.valeurs, [[DA, DB], 'lea@exemple.fr']);
    assert.deepEqual((await appeler(monter({ base: base(null) }), 'POST', '/action/noter_contacts_groupes', { entetes: NAV, corps: { decision_ids: [DA] } })).json(), { ok: true });
    const q = monter({ base: base(null) });
    const r2 = await appeler(q, 'POST', '/action/annuler_contacts_groupes', { entetes: NAV, corps: { decision_ids: [DA] } });
    assert.deepEqual([r2.statut, r2.json()], [200, { ok: true }]);
    assert.deepEqual(appelDe(q.base, 'annuler_contacts_groupes').valeurs, [[DA], 'lea@exemple.fr']);
    // M1 (relecture) : avec l'appel_id rendu par « message copié », il part à la base (seuls les contacts de cet appel sont annulés) ; un appel_id mal formé est refusé.
    const q2 = monter({ base: base(null) });
    const r3 = await appeler(q2, 'POST', '/action/annuler_contacts_groupes', { entetes: NAV, corps: { decision_ids: [DA, DB], appel_id: APPEL } });
    assert.deepEqual([r3.statut, r3.json()], [200, { ok: true }]);
    const a3 = appelDe(q2.base, 'annuler_contacts_groupes');
    assert.match(a3.sql, /"p_appel_id" => \$\d+::uuid/);
    assert.deepEqual(a3.valeurs, [[DA, DB], APPEL, 'lea@exemple.fr']);
    assert.equal((await appeler(monter({ base: base(null) }), 'POST', '/action/annuler_contacts_groupes', { entetes: NAV, corps: { decision_ids: [DA], appel_id: 'pas-un-uuid' } })).statut, 400);
    for (const action of ['noter_contacts_groupes', 'annuler_contacts_groupes']) {
      for (const corps of [{}, { decision_ids: 'x' }, { decision_ids: ['pas-un-uuid'] }, { decision_ids: [DA], qui: 'pirate@exemple.test' }]) {
        const m = monter();
        assert.equal((await appeler(m, 'POST', `/action/${action}`, { entetes: NAV, corps })).statut, 400, `${action} ${JSON.stringify(corps)}`);
        assert.equal(m.base.ouvertures.n, 0);
      }
    }
    for (const [action, codes] of [['noter_contacts_groupes', { decision_introuvable: 404, decision_changee: 409, pas_a_negocier: 409 }],
      ['annuler_contacts_groupes', { annulation_impossible: 409, rien_a_annuler: 409, decision_introuvable: 404, decision_changee: 409 }]]) {
      for (const [code, statut] of Object.entries(codes)) assert.equal(traduireErreurAchats(erreurPg(code), action).statut, statut, `${action} ${code}`);
    }
    assert.match(traduireErreurAchats(erreurPg('annulation_impossible'), 'annuler_contacts_groupes').message, /ne peut plus être annulé/);
  });

  test('N2-13 n8n : refusé 403 (personne_obligatoire) avant la base pour les trois actions, par /action comme par /rpc', async () => {
    const corps = { noter_appel_fournisseur: APPEL_CORPS, noter_contacts_groupes: { decision_ids: [DA] }, annuler_contacts_groupes: { decision_ids: [DA] } };
    for (const [action, c] of Object.entries(corps)) {
      const p = monter({ base: base() });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: N8N, corps: c });
      assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire'], action);
      assert.equal(p.base.ouvertures.n, 0);
      assert.ok(RPC_INTERDITES_N8N.includes(action), action);
      assert.equal((await appeler(monter(), 'POST', `/rest/v1/rpc/${action}`, { entetes: N8N, corps: {} })).statut, 403, action);
      assert.ok(FONCTIONS_ACHATSBASE.includes(action), action);
    }
  });

  test('N2-12 « refuse » : 409 refus_retire avant la base, avec sa phrase ; « obtenu » passe toujours', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/noter_resultat_decision', { entetes: NAV, corps: { decision_id: DA, resultat: 'refuse', note: 'Le fournisseur ne baisse pas' } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [409, 'refus_retire', MESSAGE_REFUS_RETIRE]);
    assert.equal(p.base.ouvertures.n, 0);
    assert.match(MESSAGE_REFUS_RETIRE, /Il n’y a plus de refus/);
  });

  test('N2-15 base SANS 079 : 503 « pas installé » avec sa phrase pour les trois actions, jamais une erreur brute', async () => {
    const corps = { noter_appel_fournisseur: APPEL_CORPS, noter_contacts_groupes: { decision_ids: [DA] }, annuler_contacts_groupes: { decision_ids: [DA] } };
    for (const [action, c] of Object.entries(corps)) {
      const p = monter({ base: base(RENDU, FONCTIONS) });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps: c });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', MESSAGE_APPEL_PAS_INSTALLE], action);
    }
    assert.equal(MESSAGE_APPEL_PAS_INSTALLE, 'La note d’appel n’est pas encore installée dans la base de cette maison.');
  });
});

describe('C2 unité inconnue (achats-base.js, voie /action)', () => {
  const pgUnite = () => Object.assign(new Error('new row for relation "articles_reference" violates check constraint "articles_reference_unite_liste"'),
    { code: '23514', constraint: 'articles_reference_unite_liste' });
  test('C2.4 23514 de articles_reference_unite_liste → 400 unite_inconnue (toute action) ; un autre 23514 ou sans contrainte → 500 erreur_base ; aucun texte de pg', async () => {
    assert.equal(MESSAGE_UNITE_INCONNUE, 'Unité inconnue : choisis-la dans la liste.');
    for (const action of ['creer_article_reference', 'renommer_reference', null]) {
      const e = traduireErreurAchats(pgUnite(), action);
      assert.deepEqual([e.statut, e.code, e.message], [400, 'unite_inconnue', MESSAGE_UNITE_INCONNUE], String(action));
    }
    const autre = Object.assign(new Error('violates check constraint "factures_montant"'), { code: '23514', constraint: 'factures_montant' });
    assert.deepEqual([traduireErreurAchats(autre, 'creer_article_reference').statut, traduireErreurAchats(autre, 'creer_article_reference').code, traduireErreurAchats(autre, 'creer_article_reference').message], [500, 'erreur_base', MESSAGE_SOUCI]);
    const sansContrainte = Object.assign(new Error('check'), { code: '23514' });
    assert.deepEqual([traduireErreurAchats(sansContrainte, 'creer_article_reference').statut, traduireErreurAchats(sansContrainte, 'creer_article_reference').code], [500, 'erreur_base']);
    // Par la route de l'écran : la réponse ne cite jamais la base.
    const base = fausseBase((sql) => { if (sql.includes('"creer_article_reference"')) throw pgUnite(); return { rows: [] }; });
    const p = monter({ base });
    const r = await appeler(p, 'POST', '/action/creer_article_reference', { entetes: NAV, corps: { nom: 'Planche de coffrage 27x200', unite_reference: 'zorglub' } });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [400, 'unite_inconnue', MESSAGE_UNITE_INCONNUE]);
    assert.ok(!r.corps.includes('articles_reference_unite_liste') && !r.corps.includes('violates'), 'aucun texte de pg');
  });
});

// ———————————————————————————————————————————————— 149 (AD2, 22/12/2026) : le code postal d'une agence créée (bouton « Créer l'agence de <ville> », outil de l'assistant)
describe('AD2 créer une agence avec son code postal (149)', () => {
  const AGENCE = '00000000-0000-4000-8000-0000000001a1';
  const ENTREPRISE = '00000000-0000-4000-8000-0000000001f1';
  const AVEC_CP = { nom: 'creer_agence_avec_code_postal', ensemble: true, composite: false, vide: false,
    noms: ['p_siret', 'p_siren', 'p_nom_fournisseur', 'p_nom_agence', 'p_ville', 'p_code_postal', 'p_qui', 'p_qui_id', 'agence_id', 'entreprise_id', 'existait'],
    modes: ['i', 'i', 'i', 'i', 'i', 'i', 'i', 'i', 't', 't', 't'], types: ['text', 'text', 'text', 'text', 'text', 'text', 'text', 'uuid'] };
  const base = (fonctions) => fausseBase((sql) => (/"creer_agence_(et_fournisseur|avec_code_postal)"/.test(sql) ? { rows: [{ agence_id: AGENCE, entreprise_id: ENTREPRISE, existait: false }] } : { rows: [] }), fonctions);
  const appelDe = (b, fonction) => b.journal.find((j) => j.sql.includes(`"${fonction}"`));
  const CORPS = { nom_fournisseur: 'Fournisseur A', siren: '123456789', nom_agence: 'Ville A', ville: 'Ville A' };

  test('AD2-1 avec 149 et un code postal : la fonction avec code postal, p_code_postal passé, p_qui ajouté par la porte', async () => {
    const p = monter({ base: base([...FONCTIONS, AVEC_CP]) });
    const r = await appeler(p, 'POST', '/action/creer_agence', { entetes: NAV, corps: { ...CORPS, code_postal: '04000' } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, agence_id: AGENCE, fournisseur_id: ENTREPRISE, existait: false });
    const a = appelDe(p.base, 'creer_agence_avec_code_postal');
    assert.ok(a, 'la fonction avec code postal est appelée');
    assert.match(a.sql, /"p_code_postal" => \$\d+::text/);
    assert.ok(a.valeurs.includes('04000'));
    assert.equal(a.valeurs.at(-1), 'lea@exemple.fr', 'p_qui = e-mail vérifié');
    assert.equal(appelDe(p.base, 'creer_agence_et_fournisseur'), undefined, 'pas l’ancienne');
  });

  test('AD2-2 sans code postal, ou base sans 149 : l’ancien chemin, inchangé (jamais un argument inconnu)', async () => {
    const p1 = monter({ base: base([...FONCTIONS, AVEC_CP]) });
    assert.equal((await appeler(p1, 'POST', '/action/creer_agence', { entetes: NAV, corps: CORPS })).statut, 200);
    assert.ok(appelDe(p1.base, 'creer_agence_et_fournisseur'));
    assert.equal(appelDe(p1.base, 'creer_agence_avec_code_postal'), undefined);
    const p2 = monter({ base: base(FONCTIONS) });
    const r2 = await appeler(p2, 'POST', '/action/creer_agence', { entetes: NAV, corps: { ...CORPS, code_postal: '04000' } });
    assert.equal(r2.statut, 200, r2.corps);
    const a = appelDe(p2.base, 'creer_agence_et_fournisseur');
    assert.ok(a && !a.sql.includes('p_code_postal'), 'base sans 149 : ancienne fonction, sans le code postal');
    const p3 = monter({ base: base([...FONCTIONS, AVEC_CP]) });
    await appeler(p3, 'POST', '/action/creer_agence', { entetes: NAV, corps: { ...CORPS, code_postal: '  ' } });
    assert.ok(appelDe(p3.base, 'creer_agence_et_fournisseur'), 'un code postal vide = pas de code postal');
  });

  test('AD2-3 le refus « code postal faux » de la base est dit en français ; une valeur trop longue est refusée avant la base', async () => {
    const e = traduireErreurAchats(erreurPg('code_postal_invalide'), 'creer_agence');
    assert.deepEqual([e.statut, e.code, e.message], [400, 'code_postal_invalide', 'Le code postal doit avoir 5 chiffres.']);
    assert.equal(traduireErreurAchats(erreurPg('code_postal_invalide'), 'modifier_agence').code, 'code_postal_invalide');
    const p = monter({ base: base([...FONCTIONS, AVEC_CP]) });
    const r = await appeler(p, 'POST', '/action/creer_agence', { entetes: NAV, corps: { ...CORPS, code_postal: '1'.repeat(201) } });
    assert.equal(r.statut, 400);
    assert.equal(p.base.ouvertures.n, 0);
  });
});

// ———————————————————————————————————————————————— 159 (AG1b, 22/12/2026) : compléter le SIREN d'une fiche fournisseur qui n'en a pas
describe('SV-11 compléter le SIREN d’une fiche (159)', () => {
  const NOM = 'completer_siren_fournisseur';
  const AVEC_159 = { nom: NOM, ensemble: true, composite: false, vide: false, noms: ['p_id', 'p_siren', 'p_qui', 'p_qui_id', 'siren', 'existait'],
    modes: ['i', 'i', 'i', 'i', 't', 't'], types: ['uuid', 'text', 'text', 'uuid'] };
  const NUMERO = '1'.repeat(9);
  const corps = { id: F, siren: NUMERO };
  const base = (repondre = () => ({ rows: [{ siren: NUMERO, existait: false }] }), fonctions = [...FONCTIONS, AVEC_159]) => fausseBase((sql) => (sql.includes(`"${NOM}"`) ? repondre() : { rows: [] }), fonctions);

  test('SV-11 une personne : la fonction est appelée avec la fiche, le SIREN et l’e-mail vérifié ; `existait` est rendu', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', `/action/${NOM}`, { entetes: NAV, corps });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, existait: false });
    assert.deepEqual(p.base.journal.find((j) => j.sql.includes(`"${NOM}"`)).valeurs, [F, NUMERO, 'lea@exemple.fr']);
  });
  test('SV-11 n8n est refusé avant la base (action et /rpc) ; une demande mal formée aussi', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', `/action/${NOM}`, { entetes: N8N, corps });
    assert.deepEqual([r.statut, r.json().message], [403, MESSAGE_PERSONNE]);
    assert.ok(RPC_INTERDITES_N8N.includes(NOM) && !RPC_PERMISES_N8N.includes(NOM));
    for (const mauvais of [{ siren: NUMERO }, { id: F }, { id: 'x', siren: NUMERO }, { id: F, siren: Number(NUMERO) }, { ...corps, qui: 'pirate@exemple.test' }]) {
      assert.equal((await appeler(p, 'POST', `/action/${NOM}`, { entetes: NAV, corps: mauvais })).statut, 400, JSON.stringify(mauvais));
    }
    assert.equal(p.base.ouvertures.n, 0);
  });
  test('SV-11 chaque refus de la base rend sa phrase, sans code ; base sans la migration : « pas disponible »', async () => {
    assert.deepEqual(Object.keys(REFUS_COMPLETER_SIREN).sort(), ['cle_metier_figee', 'fournisseur_introuvable', 'qui_obligatoire', 'siren_deja_pris', 'siren_invalide', 'siret_agence_different']);
    for (const [detail, [statut, message]] of Object.entries(REFUS_COMPLETER_SIREN)) {
      const p = monter({ base: base(() => { throw erreurPg(detail); }) });
      const r = await appeler(p, 'POST', `/action/${NOM}`, { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [statut, detail, message], detail);
      assert.ok(!/_|\b[A-Z]\d/.test(message) && !r.corps.includes('secrète'), message);
      assert.ok(p.base.sqls().includes('rollback') && !p.base.sqls().includes('commit'), 'rien n’est écrit');
    }
    const r = await appeler(monter({ base: base(undefined, FONCTIONS) }), 'POST', `/action/${NOM}`, { entetes: NAV, corps });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', MESSAGE_SIREN_PAS_INSTALLE]);
  });
  test('SV-11 faisable à blanc : la fonction est jouée puis annulée', async () => {
    const config = async () => ({ ...CONFIG, essai_a_blanc: true });
    const p = monter({ base: base(), config, comptes: ['jerome@exemple.fr'], comptesEssai: ['jerome@exemple.fr'] });
    const r = await p.service.executer({ voie: 'navigateur', email: 'jerome@exemple.fr', aBlanc: true }, { action: NOM, ...corps });
    assert.equal(r.a_blanc, true);
    assert.ok(p.base.sqls().some((s) => s.includes(`"${NOM}"`)) && p.base.sqls().includes('rollback') && !p.base.sqls().includes('commit'));
  });
});

describe('Sans n8n (26/12/2026) : la route /action', () => {
  test('RN8N-11 n8n n\'ajoute, ne lit, ne saisit ni ne joint aucune facture par /action : 403 sans toucher à la base ni aux fichiers', async () => {
    const base = fausseBase();
    const fichiers = [];
    const stockage = { lire: async () => null, ecrire: async (...a) => { fichiers.push(a); } };
    const communs = { lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir };
    const gestionnaire = creerGestionnaireBasePorte({
      ...communs, lireCleN8n: async () => CLE_N8N, verifierJeton: async () => { throw new Error('jeton'); }, estCompteAutorise: async () => true, originesParDefaut: () => [ORIGINE], stockage,
      serviceAchats: creerServiceAchatsBase({ ...communs, estCompteAutorise: async () => true }),
      serviceAjout: creerServiceAjout({ ...communs, stockage }),
      serviceLecture: creerServiceLecture({ ...communs, stockage, lireSecret: async () => 'x', modele: 'exemple/m' }),
    });
    const fichier = { nom: 'a.pdf', contenu: 'JVBERi0x' };
    for (const [action, corps] of [[ACTION_AJOUTER_FACTURE, fichier], [ACTION_AJOUTER_FACTURE_MAIN, fichier], [ACTION_JOINDRE_PDF, { facture_id: F, ...fichier }], [ACTIONS_LECTURE[0], { fiche_id: F }],
      ['saisir_facture_main', { fournisseur_id: F, montant_ttc: 120, date_facture: '2026-11-02' }], ['confirmer_meme_facture', { manuelle_id: F, autre_id: F }]]) {
      const r = await appeler({ gestionnaire }, 'POST', `/action/${action}`, { entetes: N8N, corps });
      assert.equal(r.statut, 403, `${action} : ${r.corps}`);
    }
    assert.deepEqual(base.sqls(), []);
    assert.equal(fichiers.length, 0);
  });
});
