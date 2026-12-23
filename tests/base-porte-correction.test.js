// M16 serveur (11/12/2026) : corriger à la main ce qui a été lu sur une facture, par les portes communes à l'écran et aux assistants (base/achats-correction.js,
// base/achats-base.js). Faux `pg` en mémoire, faux jetons, aucune base réelle. La RÈGLE (états, verrous, lots) est dans la base : ses tests sont ceux des
// migrations 074 et 075, et le parcours devant un vrai PostgreSQL est dans outils/base/tester-lecture.mjs (M16-…). Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerGestionnaireBasePorte, validerConfiguration, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, COLONNES_FACTURE_FERMEES_N8N, MARQUE_N8N_FERMEE,
} from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, MESSAGE_PERSONNE } from '../functions/src/base/achats-base.js';
import {
  MESSAGES_CORRECTION, DETAILS_PAS_INSTALLE, MESSAGE_CORRECTION_PAS_INSTALLEE, MESSAGE_AJOUT_LIGNE_PAS_INSTALLE, PHRASES_AVERTISSEMENTS,
  CHAMPS_ENTETE, CHAMPS_LIGNE, VOIES_CORRECTION, lireValeurCorrection,
} from '../functions/src/base/achats-correction.js';
import { relireFacture } from '../functions/src/base/relecture-facture.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const F = '00000000-0000-4000-8000-000000000001';
const L = '00000000-0000-4000-8000-000000000002';
const LOT = '00000000-0000-4000-8000-000000000003';
const EMAIL = 'lea@exemple.fr';

const jsonb = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
/** Le catalogue d'une base qui a 074 et 075 (sans « ajouter une ligne », qui n'est pas encore dans la base), plus la fonction d'ajout quand on la veut. */
const FONCTIONS_075 = [
  jsonb('corriger_champ', ['p_facture_id', 'p_champ', 'p_valeur', 'p_motif_type', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'text', 'text', 'uuid']),
  jsonb('corriger_ligne', ['p_ligne_id', 'p_champ', 'p_valeur', 'p_appliquer_meme_code', 'p_motif_type', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'boolean', 'text', 'text', 'uuid']),
  jsonb('revenir_valeur_lue', ['p_facture_id', 'p_ligne_id', 'p_champ', 'p_lot_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid', 'text', 'uuid']),
  jsonb('lignes_semblables', ['p_ligne_id'], ['uuid']),
  { nom: 'decider_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_decision', 'p_etablissement_id', 'p_chantier_id', 'p_motif', 'p_alertes', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid', 'uuid', 'text', 'jsonb', 'text', 'uuid'] },
  { nom: 'remplacer_lignes_facture', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_lignes', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
];
const FONCTIONS_TOUT = [...FONCTIONS_075, jsonb('ajouter_ligne', ['p_facture_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid'])];

function fausseBase(repondre = () => ({ rows: [{ valeur: { ok: true, avertissements: [] } }] }), fonctions = FONCTIONS_TOUT) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
        if (/^(begin|commit|rollback|set local role|savepoint|release)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appel: (fonction) => journal.find((j) => j.sql.includes(`"${fonction}"`)), reglages: () => journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"))?.valeurs ?? [] };
}

function monter({ base = fausseBase(), comptes = [EMAIL] } = {}) {
  const evenements = [];
  const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => comptes.includes(e), journal: (e) => evenements.push(e) });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async () => ({ email: EMAIL, email_verified: true, role: 'authenticated', espace_base: ESPACE }),
    estCompteAutorise: async (e) => comptes.includes(e), ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, serviceAchats: service, journal: (e) => evenements.push(e),
  });
  return { base, service, gestionnaire, evenements };
}

async function appeler(p, url, { entetes, corps }) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, corps: undefined,
    status(s) { this.statut = s; return this; },
    set() { return this; },
    json(c) { this.corps = c; return this; },
    send(c) { if (this.corps === undefined) this.corps = typeof c === 'string' && c.startsWith('{') ? JSON.parse(c) : c; return this; },
    end() { return this; },
  };
  const texte = JSON.stringify(corps);
  await p.gestionnaire({ method: 'POST', url, originalUrl: url, path: url, headers: h, get: (n) => h[n.toLowerCase()], body: corps, rawBody: Buffer.from(texte) }, res);
  return res;
}
const NAV = { authorization: 'Bearer bon', 'content-type': 'application/json', origin: ORIGINE };
const N8N = { 'x-porte-cle': CLE_N8N, 'content-type': 'application/json' };
const ECRAN = { voie: 'navigateur', email: EMAIL };
const CLAUDE = { voie: 'assistant_claude', email: EMAIL };
const refusBase = (detail, hint) => () => { throw Object.assign(new Error('texte interne de pg : valeur secrète'), { code: 'P0001', detail, hint }); };
const DEMANDES = {
  corriger_champ: { facture_id: F, champ: 'date_facture', valeur: '2026-11-03' },
  corriger_ligne: { ligne_id: L, champ: 'ligne_designation', valeur: 'Tube (inventé)' },
  ajouter_ligne: { facture_id: F },
  revenir_valeur_lue: { facture_id: F, champ: 'date_facture' },
  lignes_semblables: { ligne_id: L },
};

describe('M16 : les portes de la correction à la main', () => {
  test('1 corriger_champ par l’écran : la réponse rend les avertissements de la base (objet jsonb), et seulement les clés prévues', async () => {
    const base = fausseBase(() => ({ rows: [{ valeur: { ok: true, avertissements: ['somme_lignes_ne_fait_pas_ht', 'doublon_possible', 'code_inventé'], correction_id: LOT, champ: 'montant_ht', valeur: '110', valeur_lue: '100', autre_facture_id: F, secret_interne: 'x', lignes_touchees: 'beaucoup' } }] }));
    const p = monter({ base });
    const r = await appeler(p, '/action/corriger_champ', { entetes: NAV, corps: { facture_id: F, champ: 'montant_ht', valeur: '110' } });
    assert.equal(r.statut, 200);
    assert.deepEqual(r.corps, { ok: true, avertissements: ['somme_lignes_ne_fait_pas_ht', 'doublon_possible'], correction_id: LOT, autre_facture_id: F, champ: 'montant_ht' });
    const appel = base.appel('corriger_champ');
    assert.deepEqual(appel.valeurs, [F, 'montant_ht', '110', EMAIL], 'p_qui vient de la porte ; aucun motif demandé');
    assert.ok(!appel.sql.includes('p_motif_type'));
  });

  test('2 un assistant corrige un champ permis : la base note « par où », le journal de la porte ne porte jamais la valeur', async () => {
    for (const [voie, parOu] of [['assistant', 'assistant'], ['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt']]) {
      const p = monter();
      await p.service.executer({ voie, email: EMAIL }, { action: 'corriger_champ', facture_id: F, champ: 'fournisseur', valeur: 'Nom très reconnaissable' });
      assert.ok(p.base.reglages().includes(parOu), voie);
      assert.ok(!JSON.stringify(p.evenements).includes('reconnaissable'), 'aucune valeur dans le journal');
      assert.deepEqual(Object.keys(p.evenements.at(-1)).filter((k) => !['action', 'statut', 'code', 'dureeMs'].includes(k)), []);
    }
  });

  test('3 numéro, SIREN, SIRET : refusés aux assistants avec où cliquer et la valeur proposée, avant la base ; l’écran peut', async () => {
    for (const [champ, valeur] of [['numero', 'FA-12'], ['siren', '732829320'], ['siret', '73282932000074']]) {
      for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
        for (const demande of [{ action: 'corriger_champ', facture_id: F, champ, valeur }, { action: 'revenir_valeur_lue', facture_id: F, champ }]) {
          const p = monter();
          await assert.rejects(p.service.executer({ voie, email: EMAIL }, demande), (e) => e.code === 'champ_ecran_seulement' && e.statut === 409 && /Ce champ se corrige à l'écran : ouvre la facture, clique sur le crayon/.test(e.message)
            && (demande.valeur === undefined || e.message.includes(`Valeur proposée : ${valeur}`)));
          assert.equal(p.base.ouvertures.n, 0);
          assert.ok(!JSON.stringify(p.evenements).includes(valeur));
        }
      }
      const p = monter();
      assert.equal((await p.service.executer(ECRAN, { action: 'corriger_champ', facture_id: F, champ, valeur })).ok, true);
    }
  });

  test('4 n8n, robots et voies hors liste refusés avant la base ; compte non autorisé refusé', async () => {
    assert.deepEqual([...VOIES_CORRECTION], ['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
    for (const [action, corps] of Object.entries(DEMANDES)) {
      const p = monter();
      const r = await appeler(p, `/action/${action}`, { entetes: N8N, corps });
      assert.equal(r.statut, 403, action);
      assert.equal(p.base.ouvertures.n, 0, action);
      for (const voie of ['n8n', 'robot_lecture', 'robot:lecture', 'migration', 'base']) {
        await assert.rejects(p.service.executer({ voie, email: EMAIL }, { action, ...corps }), (e) => e.statut === 403 && (e.code === 'voie_refusee' || e.message === MESSAGE_PERSONNE), `${action} ${voie}`);
      }
      assert.equal(p.base.ouvertures.n, 0, action);
      const non = monter({ comptes: [] });
      await assert.rejects(non.service.executer(CLAUDE, { action, ...corps }), (e) => e.statut === 403, action);
      assert.equal((await appeler(non, `/action/${action}`, { entetes: NAV, corps })).statut, 403);
      assert.equal(non.base.ouvertures.n, 0);
    }
  });

  test('5 clé inconnue ou valeur mal formée refusée sans ouvrir la base ; les négatifs de ligne passent ; remise et TVA entre 0 et 100', async () => {
    const mauvaises = [
      { action: 'corriger_champ', facture_id: F, champ: 'date_facture', valeur: '2026-02-30' },
      { action: 'corriger_champ', facture_id: F, champ: 'date_facture', valeur: '03/11/2026' },
      { action: 'corriger_champ', facture_id: F, champ: 'montant_ht', valeur: -1 },
      { action: 'corriger_champ', facture_id: F, champ: 'montant_ttc', valeur: 'cent euros' },
      { action: 'corriger_champ', facture_id: F, champ: 'siren', valeur: '1234567890' },
      { action: 'corriger_champ', facture_id: F, champ: 'type_document', valeur: null },
      { action: 'corriger_champ', facture_id: F, champ: 'fournisseur', valeur: 'x'.repeat(201) },
      { action: 'corriger_champ', facture_id: F, champ: 'statut', valeur: 'acceptee' },
      { action: 'corriger_champ', facture_id: F, champ: 'ligne_designation', valeur: 'x' },
      { action: 'corriger_champ', facture_id: F, champ: 'fournisseur', valeur: 'x', motif_type: 'erreur_de_lecture' },
      { action: 'corriger_champ', facture_id: F, champ: 'fournisseur', valeur: 'x', p_qui: 'autre' },
      { action: 'corriger_champ', facture_id: F, champ: 'fournisseur', valeur: { a: 1 } },
      { action: 'corriger_champ', facture_id: 'pas-un-uuid', champ: 'fournisseur', valeur: 'x' },
      { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_designation', valeur: 'x'.repeat(301) },
      { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_reference', valeur: 'x'.repeat(121) },
      { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_unite', valeur: 'x'.repeat(21) },
      { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_remise_pct', valeur: 101 },
      { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_taux_tva', valeur: -1 },
      { action: 'corriger_ligne', ligne_id: L, champ: 'montant_ht', valeur: 1 },
      { action: 'revenir_valeur_lue', facture_id: F },
      { action: 'revenir_valeur_lue', facture_id: F, champ: 'date_facture', lot_id: LOT },
      { action: 'revenir_valeur_lue', champ: 'date_facture' },
      { action: 'revenir_valeur_lue', facture_id: F, ligne_id: L, champ: 'date_facture' },
    ];
    for (const demande of mauvaises) {
      const p = monter();
      await assert.rejects(p.service.executer(ECRAN, demande), (e) => e.statut === 400, JSON.stringify(demande).slice(0, 120));
      assert.equal(p.base.ouvertures.n, 0);
    }
    for (const champ of ['ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht']) {
      const p = monter();
      await p.service.executer(ECRAN, { action: 'corriger_ligne', ligne_id: L, champ, valeur: -12.5 });
      assert.equal(p.base.appel('corriger_ligne').valeurs[2], '-12.5', champ);
    }
    assert.deepEqual(lireValeurCorrection('montant_ht', ' 1 234,50 '), { valeur: '1234.50' });
    assert.deepEqual(lireValeurCorrection('siret', '732 829 320 00074'), { valeur: '73282932000074' });
    assert.deepEqual(lireValeurCorrection('fournisseur', '  '), { valeur: null }, 'champ effacé');
    assert.deepEqual(lireValeurCorrection('ligne_remise_pct', 100), { valeur: '100' });
  });

  test('6 chaque refus de la base a son code, son statut et sa phrase ; jamais le texte de pg ; base pas à jour : « pas encore installé »', async () => {
    for (const [detail, [statut, phrase]] of Object.entries(MESSAGES_CORRECTION)) {
      const p = monter({ base: fausseBase(refusBase(detail)) });
      await assert.rejects(p.service.executer(ECRAN, { action: 'corriger_champ', ...DEMANDES.corriger_champ }), (e) => e.code === detail && e.statut === statut && e.message === phrase && !/secr/.test(e.message), detail);
    }
    for (const detail of ['correction_invalide', 'facture_archivee', 'facture_decidee_rouvrir', 'facture_refusee_corrigee', 'ligne_verrouillee_etat', 'champ_ecran_seulement', 'voie_refusee', 'lignes_corrigees_a_la_main', 'correction_hors_porte', 'ligne_sans_designation']) {
      assert.ok(MESSAGES_CORRECTION[detail], detail);
    }
    for (const [detail, phrase] of Object.entries(DETAILS_PAS_INSTALLE)) {
      const p = monter({ base: fausseBase(refusBase(detail)) });
      await assert.rejects(p.service.executer(ECRAN, { action: 'corriger_champ', ...DEMANDES.corriger_champ }), (e) => e.code === 'pas_installe' && e.statut === 503 && e.message === phrase, detail);
    }
    // Acceptation refusée à cause d'une ligne sans nom : la phrase dit laquelle.
    const p = monter({ base: fausseBase(refusBase('ligne_sans_designation', '3')) });
    await assert.rejects(p.service.executer(ECRAN, { action: 'accepter_facture', facture_id: F, etablissement_id: LOT }), (e) => e.code === 'ligne_sans_designation' && /La ligne 3 n'a pas de nom/.test(e.message));
    // Base sans la migration : aucune des fonctions.
    for (const [action, corps] of Object.entries(DEMANDES)) {
      const sans = monter({ base: fausseBase(undefined, []) });
      await assert.rejects(sans.service.executer(ECRAN, { action, ...corps }), (e) => e.code === 'pas_installe' && e.statut === 503 && /pas encore installé/.test(e.message), action);
    }
    const sansAjout = monter({ base: fausseBase(undefined, FONCTIONS_075) });
    await assert.rejects(sansAjout.service.executer(ECRAN, { action: 'ajouter_ligne', facture_id: F }), { message: MESSAGE_AJOUT_LIGNE_PAS_INSTALLE });
    assert.notEqual(MESSAGE_AJOUT_LIGNE_PAS_INSTALLE, MESSAGE_CORRECTION_PAS_INSTALLEE);
  });

  test('7 « même code » : le serveur ne reçoit aucune liste de lignes, rend le nombre touché ; refusé sur un autre champ ; la lecture des lignes semblables est en lecture seule', async () => {
    const base = fausseBase(() => ({ rows: [{ valeur: { ok: true, avertissements: ['lignes_ignorees'], lot_id: LOT, ligne_id: L, facture_id: F, lignes_touchees: 4, autres_lignes_touchees: 3, lignes_ignorees: 1, ligne_vide: false } }] }));
    const p = monter({ base });
    const r = await p.service.executer(ECRAN, { action: 'corriger_ligne', ...DEMANDES.corriger_ligne, appliquer_meme_code: true });
    assert.equal(r.lignes_touchees, 4);
    assert.equal(r.lot_id, LOT);
    assert.deepEqual(base.appel('corriger_ligne').valeurs, [L, 'ligne_designation', 'Tube (inventé)', true, EMAIL]);
    for (const demande of [{ action: 'corriger_ligne', ligne_id: L, champ: 'ligne_quantite', valeur: 1, appliquer_meme_code: true }, { action: 'corriger_ligne', ...DEMANDES.corriger_ligne, lignes: [L] }]) {
      const q = monter();
      await assert.rejects(q.service.executer(ECRAN, demande), (e) => e.statut === 400);
      assert.equal(q.base.ouvertures.n, 0);
    }
    const lecture = fausseBase(() => ({ rows: [{ valeur: { critere: 'code', cle: 'TC16', nombre: 3, autre: 'x' } }] }));
    assert.deepEqual(await monter({ base: lecture }).service.executer(ECRAN, { action: 'lignes_semblables', ligne_id: L }), { ok: true, critere: 'code', cle: 'TC16', nombre: 3 });
    assert.deepEqual(lecture.appel('lignes_semblables').valeurs, [L], 'pas de p_qui : la fonction ne l’a pas');
    assert.ok(lecture.journal.some((j) => j.sql === 'begin read only'));
  });

  test('8 facture acceptée : l’avertissement de recalcul passe ; fournisseur, numéro et autres : « rouvre d’abord » ; chaque avertissement a sa phrase', async () => {
    const p = monter({ base: fausseBase(() => ({ rows: [{ valeur: { ok: true, avertissements: ['facture_acceptee_hausses_recalculees'] } }] })) });
    assert.deepEqual((await p.service.executer(ECRAN, { action: 'corriger_champ', facture_id: F, champ: 'montant_ht', valeur: 100 })).avertissements, ['facture_acceptee_hausses_recalculees']);
    assert.match(PHRASES_AVERTISSEMENTS.facture_acceptee_hausses_recalculees, /les hausses et le suivi du chantier seront recalculés/);
    for (const detail of ['facture_decidee_rouvrir', 'facture_refusee_corrigee']) {
      const q = monter({ base: fausseBase(refusBase(detail)) });
      for (const champ of ['numero', 'siren', 'siret', 'fournisseur', 'type_document']) {
        await assert.rejects(q.service.executer(ECRAN, { action: 'corriger_champ', facture_id: F, champ, valeur: { numero: 'A-1', siren: '732829320', siret: '73282932000074', fournisseur: 'x', type_document: 'avoir' }[champ] }), (e) => e.code === detail && /annule d'abord le rejet/.test(e.message) && !/rouvre/i.test(e.message), champ);
      }
    }
    for (const code of ['somme_lignes_ne_fait_pas_ht', 'ht_tva_ttc_ecart', 'siren_invalide', 'fiche_sans_cle', 'doublon_possible', 'facture_acceptee_hausses_recalculees', 'fournisseur_non_recale', 'ligne_sans_designation', 'lignes_ignorees']) {
      assert.ok(PHRASES_AVERTISSEMENTS[code], code);
    }
  });

  test('10 n8n remplace des lignes corrigées à la main : le refus de la base passe tel quel, avec son code', async () => {
    const p = monter({ base: fausseBase(refusBase('lignes_corrigees_a_la_main')) });
    const r = await appeler(p, '/rest/v1/rpc/remplacer_lignes_facture', { entetes: N8N, corps: { p_facture_id: F, p_lignes: [], p_qui: 'n8n' } });
    assert.equal(r.statut, 400);
    assert.equal(r.corps.details, 'lignes_corrigees_a_la_main');
    const bien = monter({ base: fausseBase(() => ({ rows: [{ valeur: 2 }] })) });
    assert.equal((await appeler(bien, '/rest/v1/rpc/remplacer_lignes_facture', { entetes: N8N, corps: { p_facture_id: F, p_lignes: [], p_qui: 'n8n' } })).statut, 200);
  });

  test('10 AF1 n8n remplace des lignes affectées une par une : le refus de la base passe tel quel, avec son code', async () => {
    const p = monter({ base: fausseBase(refusBase('lignes_affectees_a_la_main')) });
    const r = await appeler(p, '/rest/v1/rpc/remplacer_lignes_facture', { entetes: N8N, corps: { p_facture_id: F, p_lignes: [], p_qui: 'n8n' } });
    assert.equal(r.statut, 400);
    assert.equal(r.corps.details, 'lignes_affectees_a_la_main');
  });

  test('11 relecture par l’IA refusée tant qu’une correction est en vigueur, et pour toujours avec une ligne ajoutée à la main ; sans correction en vigueur elle continue', async () => {
    const relire = (etat, m16 = true) => {
      const cx = {
        async interroger(sql) {
          if (sql.includes('to_regprocedure') && sql.includes('facture_a_corrections_en_vigueur')) return { rows: [{ ok: m16 }] };
          if (sql.includes('to_regprocedure')) return { rows: [{ ok: true }] };
          if (sql.includes('from public.factures_identite')) {
            assert.equal(sql.includes('public.facture_a_corrections_en_vigueur(i.id)'), m16);
            return { rows: [{ archivee: false, statut: 'a_valider', corrigee: false, cles_a_jour: true, ...etat }] };
          }
          return { rows: [] };
        },
      };
      return relireFacture({ acces: { dansTransaction: async (_c, _r, _l, f) => f(cx) }, robot: {}, config: CONFIG, factureId: F, qui: EMAIL, stockage: {}, espace: ESPACE });
    };
    await assert.rejects(relire({ corrigee: true }), { code: 'facture_corrigee', message: 'Facture corrigée à la main : annule les corrections pour la relire.' });
    await assert.rejects(relire({ corrigee: true, ligne_ajoutee: true }), { code: 'facture_corrigee', message: 'Cette facture a une ligne ajoutée à la main : elle ne peut plus être relue par l\'IA.' });
    await assert.rejects(relire({ corrigee: true }, false), { code: 'facture_corrigee', message: 'Facture corrigée à la main : elle n\'est pas relue.' });
    // Aucune correction en vigueur (annulées comprises) : on passe à la suite (ici : pas de lecture à compléter).
    await assert.rejects(relire({}), (e) => e.code !== 'facture_corrigee');
  });

  test('12 n8n n’écrit aucune colonne de correction et n’appelle aucune des cinq fonctions', async () => {
    for (const c of ['fournisseur_siren_affiche', 'fournisseur_siret_affiche', 'nb_corrections_en_vigueur', 'lecture_corrigee']) assert.ok(COLONNES_FACTURE_FERMEES_N8N.includes(c), c);
    for (const f of ['corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(f), f);
      assert.ok(RPC_INTERDITES_N8N.includes(f), f);
      assert.ok(!RPC_PERMISES_N8N.includes(f), f);
      for (const fonctions of [FONCTIONS_TOUT, [...FONCTIONS_TOUT, { nom: MARQUE_N8N_FERMEE, ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] }]]) {
        const p = monter({ base: fausseBase(undefined, fonctions) });
        assert.equal((await appeler(p, `/rest/v1/rpc/${f}`, { entetes: N8N, corps: {} })).statut, 403, f);
        assert.equal(p.base.appel(f), undefined);
      }
    }
    const p = monter();
    for (const table of ['factures_corrections', 'lignes_facture_corrigees']) {
      const r = await appeler(p, `/rest/v1/${table}`, { entetes: N8N, corps: { facture_id: F, champ: 'fournisseur', valeur: 'x' } });
      assert.ok(r.statut >= 400, table);
    }
    assert.ok(!p.base.journal.some((j) => /^insert/i.test(j.sql)));
  });

  test('16 listes de lecture : l’écran et l’assistant lisent les vues des corrections, jamais la table des lignes corrigées', () => {
    for (const v of ['lignes_facture_detail', 'v_corrections_facture', 'v_corrections_du_mois', 'v_factures_doublons_possibles', 'v_factures_corrections_etat']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
      assert.ok(LECTURES_ASSISTANT.includes(v), v);
    }
    for (const t of ['lignes_facture_corrigees', 'factures_corrections']) assert.ok(!LECTURES_ASSISTANT.includes(t), t);
    assert.ok(!LECTURES_NAVIGATEUR.includes('lignes_facture_corrigees'));
    assert.equal(CHAMPS_ENTETE.length + CHAMPS_LIGNE.length, 17);
  });
});
