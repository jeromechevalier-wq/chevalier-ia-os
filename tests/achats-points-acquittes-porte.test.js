// 142 (« Acquitter 1 : base et porte », 22/12/2026) : acquitter un point des contrôles d'une facture, et la fenêtre « Annuler », côté serveur. La base fait foi
// (outils/base/tests/142_points_acquittes.sql) ; ici, critère AB-8 : l'identité vient du jeton (jamais de la demande), n8n refusé AVANT la base, la forme contrôlée et mise au
// propre AVANT la base (même fonction que l'écran), réponses en liste blanche, journal du serveur sans constat ni raison, chaque refus en français, base sans 142 : « pas installé ».
// Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_POINTS_ACQUITTES, MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE,
  reponsePointAcquitte, reponseAnnulationAcquittement,
} from '../functions/src/base/achats-base.js';
import { CONTROLES_ACQUITTABLES, ETATS_CONSTATES, normaliserConstat, normaliserRaison, constatDe, CONSTAT_MAX } from '../js/modules/achatsfactures/controles.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/142_points_acquittes.sql');

const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const ID = '00000000-0000-4000-8000-0000000000aa';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_ACQ = { nom: 'factures_acquitter_point', ensemble: false, composite: false, vide: false,
  noms: ['p_facture_id', 'p_controle', 'p_etat_constate', 'p_constat', 'p_autre_facture_id', 'p_raison'], modes: [], types: ['uuid', 'text', 'text', 'text', 'uuid', 'text'] };
const FONC_ANN = { nom: 'factures_annuler_acquittement', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_controle'], modes: [], types: ['uuid', 'text'] };
const SQL_FONCTIONS = /"(factures_acquitter_point|factures_annuler_acquittement)"/;

function base({ installe = true, refus = null, rendu = { id: ID, deja_acquitte: false } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_ACQ, FONC_ANN] : [] };
        if (SQL_FONCTIONS.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => SQL_FONCTIONS.test(j.sql)) };
}
const service = (b, notes = []) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, journal: (n) => notes.push(n) });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const CLAUDE = { voie: 'assistant_claude', email: 'personne@exemple.test' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const CONSTAT = 'Somme des lignes ≠ total HT (écart 2,00 €)';
const ACQ = { action: 'acquitter_point_facture', facture_id: F, controle: 'lignes', etat_constate: 'alerte', constat: CONSTAT, raison: 'Avoir de 2 € attendu' };
const ANN = { action: 'annuler_acquittement_point', facture_id: F, controle: 'lignes' };

describe('AB-8 la porte : acquitter un point, annuler', () => {
  test('AB-8 les deux actions : une personne, faisables à blanc, fermées à n8n (fonctions et actions) ; porte seulement côté écran', () => {
    for (const a of ['acquitter_point_facture', 'annuler_acquittement_point']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    for (const f of ['factures_acquitter_point', 'factures_annuler_acquittement']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    assert.equal(ACTIONS_PAR_LA_PORTE.acquitter_point, 'acquitter_point_facture');
    assert.equal(ACTIONS_PAR_LA_PORTE.annuler_acquittement, 'annuler_acquittement_point');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('acquitter_point') && ACTIONS_PORTE_SEULEMENT.includes('annuler_acquittement'));
  });

  test('AB-8 n8n est refusé AVANT d\'ouvrir la base', async () => {
    for (const d of [ACQ, ANN]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, d));
      assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('AB-8 l\'identité vient du jeton : une personne dans la demande est refusée (400), la base jamais ouverte ; sans e-mail : refusé', async () => {
    for (const intrus of [{ p_qui: 'autre@exemple.test' }, { qui: 'autre@exemple.test' }, { cree_par: 'autre@exemple.test' }, { par_ou: 'ecran' }]) {
      for (const d of [ACQ, ANN]) {
        const b = base();
        const e = await refus(service(b).executer(ECRAN, { ...d, ...intrus }));
        assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(intrus));
        assert.equal(b.ouvertures.n, 0);
      }
    }
    const b = base();
    const e = await refus(service(b).executer({ voie: 'navigateur' }, ACQ));
    assert.deepEqual([e.statut, e.code], [403, 'acces_refuse']);
    assert.equal(b.ouvertures.n, 0);
  });

  test('AB-8 une demande mal formée : 400, base jamais ouverte (forme, listes fermées, constat vide, raison trop longue, indisponible hors document)', async () => {
    const mauvaises = [
      [{ ...ACQ, facture_id: 'x' }, 'demande_invalide'], [{ ...ACQ, controle: 'montant' }, 'demande_invalide'], [{ ...ACQ, controle: undefined }, 'demande_invalide'],
      [{ ...ACQ, etat_constate: 'ok' }, 'demande_invalide'], [{ ...ACQ, constat: undefined }, 'demande_invalide'], [{ ...ACQ, constat: 12 }, 'demande_invalide'],
      [{ ...ACQ, constat: '   ' }, 'demande_invalide'], [{ ...ACQ, constat: 'a\u0000b' }, 'demande_invalide'], [{ ...ACQ, constat: 'a'.repeat(CONSTAT_MAX * 4 + 1) }, 'demande_invalide'],
      [{ ...ACQ, autre_facture_id: 'x' }, 'demande_invalide'], [{ ...ACQ, raison: 3 }, 'demande_invalide'], [{ ...ACQ, extra: 1 }, 'demande_invalide'],
      [{ ...ANN, controle: 'x' }, 'demande_invalide'], [{ ...ANN, raison: 'non' }, 'demande_invalide'], [{ ...ANN, facture_id: undefined }, 'demande_invalide'],
      [{ ...ACQ, constat: '\u0001\u0002' }, 'constat_invalide'],
      [{ ...ACQ, raison: 'r'.repeat(101) }, 'raison_trop_longue'],
      [{ ...ACQ, controle: 'totaux', etat_constate: 'indisponible' }, 'etat_invalide'],
      [{ ...ACQ, controle: 'doublon', autre_facture_id: F }, 'constat_invalide'],
    ];
    for (const [corps, code] of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, code], JSON.stringify(corps).slice(0, 120));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('AB-8 un appel juste : arguments nommés SANS p_qui, constat et raison mis au propre par la MÊME fonction que l\'écran ; réponses en liste blanche', async () => {
    const b = base({ rendu: { id: ID.toUpperCase(), deja_acquitte: false, constat: 'jamais', raison: 'jamais' } });
    const r = await service(b).executer(ECRAN, { ...ACQ, constat: `  Somme des lignes ≠\n total HT   (écart 2,00 €) `, raison: '  Avoir   de 2 €\tattendu ' });
    assert.deepEqual(r, { ok: true, id: ID, deja_acquitte: false });
    const [appel] = b.appels();
    for (const nom of FONC_ACQ.noms) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.doesNotMatch(appel.sql, /"p_qui"/);
    assert.ok(appel.valeurs.includes(CONSTAT), 'constat mis au propre');
    assert.ok(appel.valeurs.includes('Avoir de 2 € attendu'), 'raison mise au propre');
    assert.ok(appel.valeurs.includes(F) && appel.valeurs.includes('lignes') && appel.valeurs.includes('alerte'));
    // Raison vide ou absente : null ; autre facture vide : null.
    const b2 = base({ rendu: { id: ID, deja_acquitte: true } });
    assert.deepEqual(await service(b2).executer(CLAUDE, { ...ACQ, raison: '   ', autre_facture_id: '' }), { ok: true, id: ID, deja_acquitte: true });
    assert.ok(!b2.appels()[0].valeurs.includes('   ') && !b2.appels()[0].valeurs.includes(''));
    // Doublon : l'autre facture part à la base ; « document » indisponible : permis.
    const b3 = base();
    await service(b3).executer(ECRAN, { ...ACQ, controle: 'doublon', etat_constate: 'anomalie', autre_facture_id: AUTRE });
    assert.ok(b3.appels()[0].valeurs.includes(AUTRE));
    const b4 = base();
    await service(b4).executer(ECRAN, { ...ACQ, controle: 'document', etat_constate: 'indisponible', raison: undefined });
    assert.equal(b4.appels().length, 1);
    // Annuler.
    const b5 = base({ rendu: { id: ID, constat: 'jamais' } });
    assert.deepEqual(await service(b5).executer(ECRAN, ANN), { ok: true, id: ID });
    for (const nom of FONC_ANN.noms) assert.match(b5.appels()[0].sql, new RegExp(`"${nom}" => `), nom);
    // Liste blanche, cas pauvres.
    assert.deepEqual(reponsePointAcquitte(null), { ok: true });
    assert.deepEqual(reponsePointAcquitte({ id: 'x', deja_acquitte: 'oui' }), { ok: true, deja_acquitte: false });
    assert.deepEqual(reponseAnnulationAcquittement({ id: 'x', geste: 'annuler' }), { ok: true });
  });

  test('AB-8 le journal du serveur ne contient ni le constat ni la raison (action, statut, code, durée seulement)', async () => {
    const notes = [];
    await service(base(), notes).executer(ECRAN, ACQ);
    await refus(service(base({ refus: 'raison_trop_longue' }), notes).executer(ECRAN, ACQ));
    await refus(service(base(), notes).executer(ECRAN, { ...ACQ, raison: 'r'.repeat(101) }));
    assert.ok(notes.length >= 3);
    for (const n of notes) {
      const texte = JSON.stringify(n);
      assert.ok(!texte.includes('Somme des lignes') && !texte.includes('Avoir') && !texte.includes('rrrr'), texte);
      for (const k of Object.keys(n)) assert.ok(['action', 'statut', 'code', 'dureeMs'].includes(k), k);
    }
  });

  test('AB-8 chaque refus de la base : une phrase en français, jamais le texte interne ; chaque code existe dans la migration', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_POINTS_ACQUITTES)) {
      for (const d of [ACQ, ANN]) {
        const e = await refus(service(base({ refus: code })).executer(ECRAN, d));
        assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], `${d.action} ${code}`);
        assert.ok(!e.message.includes('pg'), code);
      }
      assert.match(MIGRATION, new RegExp(`'${code}'`), `le code ${code} existe dans la migration`);
    }
    // Une erreur inconnue de la base : aucun texte brut ne sort.
    const e = await refus(service(base({ refus: 'code_inconnu_xyz' })).executer(ECRAN, ACQ));
    assert.ok(e && !String(e.message).includes('texte interne'), String(e?.message));
  });

  test('AB-8 base sans 142 : « pas encore installé », sans appel', async () => {
    for (const d of [ACQ, ANN]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE]);
      assert.equal(b.appels().length, 0);
    }
  });

  test('AB-8 les deux vues : jamais par n8n ; ouvertes à l\'écran avec la PR qui les lit (Acquitter 2), à l\'assistant ensuite (Acquitter 3) ; la table jamais lue en direct', () => {
    for (const v of ['v_factures_points_acquittes', 'v_factures_points_acquittes_journal']) {
      assert.ok(!LECTURES_NAVIGATEUR.includes(v) && !LECTURES_ASSISTANT.includes(v), v);
      assert.ok(LECTURES_INTERDITES_N8N.includes(v), v);
      assert.match(MIGRATION, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`), v);
    }
    assert.ok(!LECTURES_NAVIGATEUR.includes('factures_points_acquittes') && LECTURES_INTERDITES_N8N.includes('factures_points_acquittes'));
    assert.doesNotMatch(MIGRATION.replace(/--[^\n]*/g, ''), /security definer/i, 'aucune fonction « security definer » (hors commentaires)');
  });
});

describe('AB-8 la mise au propre commune (controles.js, copiée pour le serveur)', () => {
  test('constat : NFC, espaces ramenés à un seul, sans bord, coupé à 700 sans couper une lettre ; raison : vide = null', () => {
    assert.equal(normaliserConstat('  a \n\t b  '), 'a b');
    assert.equal(normaliserConstat('e\u0301'), '\u00e9');
    assert.equal(normaliserConstat(null), '');
    assert.equal(Array.from(normaliserConstat('€'.repeat(800))).length, CONSTAT_MAX);
    assert.equal(normaliserConstat(`${'a'.repeat(699)} b`), 'a'.repeat(699));
    assert.equal(normaliserRaison('   '), null);
    assert.equal(normaliserRaison(' Vu  avec\nle fournisseur '), 'Vu avec le fournisseur');
    assert.deepEqual(constatDe({ etat: 'anomalie', phrase: ' N° F-1  déjà accepté ', autreFactureId: AUTRE }), { etat_constate: 'anomalie', constat: 'N° F-1 déjà accepté', autre_facture_id: AUTRE });
    assert.deepEqual(constatDe({ etat: 'alerte', phrase: 'x' }), { etat_constate: 'alerte', constat: 'x', autre_facture_id: null });
  });
  test('les listes fermées sont celles de la migration', () => {
    for (const c of CONTROLES_ACQUITTABLES) assert.match(MIGRATION, new RegExp(`''${c}''`), c);
    for (const e of ETATS_CONSTATES) assert.match(MIGRATION, new RegExp(`''${e}''`), e);
  });
});
