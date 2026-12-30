// D2a (« Ajouter un décaissement / un encaissement », partie SERVEUR) : la porte `tresorerie_ajouter_mouvement` de functions/src/base/tresorerie-ecritures.js et tresorerie-base.js.
// Faux PostgreSQL, aucune base réelle, aucun réseau. Données INVENTÉES (exemple.test, « Société A », « Fiche A », 100 / 1 000 €).
// Le vrai PostgreSQL (migrations 120 et 122, tout ou rien, gestes, Prévision au centime) : outils/base/tester-tresorerie-ecriture.mjs et tester-tresorerie-prevision.mjs (hors coche, TM.14).
// Les tests de ce fichier commencent par « TM. » (Trésorerie, mouvement).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceTresorerie, ACTIONS_TRESORERIE, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_DOUBLONS_INSTALLES, REFUS_BASE, SQL_ECHEANCES, SQL_FENETRE_ECHEANCES, SQL_RETIREES, SQL_HISTORIQUE_GLOBAL, SQL_SAUVEGARDE_RETIREES, SQL_SAUVEGARDE_HISTORIQUE } from '../functions/src/base/tresorerie-base.js';
import { ECRITURES, ACTIONS_ECRITURE, REFUS_MOUVEMENT, MESSAGE_GESTE_NON_PERMIS, traduireRefusMouvement } from '../functions/src/base/tresorerie-ecritures.js';
import { REFUS_CRMSQL, SQL_FICHE_EXISTANTE } from '../functions/src/base/crmsql-base.js';

const ADRESSE = 'alice@exemple.test';
const INTRUS = 'intrus@exemple.test';
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';
const ETIQ = '44444444-4444-4444-8444-444444444444';          // un type d'organisation (le faux serveur répond « organisme »)
const ETIQ_PERSONNE = '55555555-5555-4555-8555-555555555555';   // un type de personne (« client_particulier »)
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const ACTION = 'tresorerie_ajouter_mouvement';
const SQL_FICHE_ORG = /^select public\.crmsql_creer_organisation\(/;
const SQL_FICHE_PERS = /^select public\.crmsql_creer_personne\(/;
const SQL_MOUVEMENT = /^select public\.tresorerie_ajouter_mouvement\(/;
const SQL_ECHEANCE = /^select e\.id from public\.tresorerie_echeances e where e\.ligne_id/;
const SQL_CODE_ETIQUETTE = /^select e\.code from public\.crmsql_etiquettes e where/;
const SQL_LIGNES_NEUVES = /^select exists \(select 1 from public\.tresorerie_lignes l where l\.id = any/;

/** Une erreur de la base comme `pg` la rend : errcode, detail, hint (et un texte qui cite des valeurs, jamais rendu). */
const erreurPg = (code, detail, extra = {}) => Object.assign(new Error('texte brut de pg avec Fiche A et 100 €'), { code, detail, ...extra });

/** Faux `pg` : note chaque requête ; `reponses` : (sql, valeurs) → { rows } ou lève. */
function fausseBase({ ouvert = true, reponses = () => null } = {}) {
  const journal = [];
  let ouvertures = 0;
  return {
    journal, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql), appels: (re) => journal.filter((j) => re.test(j.sql)),
    ouvrir: async () => {
      ouvertures += 1;
      return {
        async interroger(sql, valeurs) {
          journal.push({ sql, valeurs });
          if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
          if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
          if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
          if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
          if (sql === SQL_DOUBLONS_INSTALLES) return { rows: [{ installee: true }] };
          const r = reponses(sql, valeurs);
          if (r) return r;
          if (SQL_CODE_ETIQUETTE.test(sql)) return { rows: [{ code: valeurs[0] === ETIQ_PERSONNE ? 'client_particulier' : 'organisme' }] };
          if (SQL_FICHE_ORG.test(sql) || SQL_FICHE_PERS.test(sql)) return { rows: [{ id: U3 }] };
          if (SQL_MOUVEMENT.test(sql)) return { rows: [{ r: { ok: true, id: U1, avertissements: [{ code: 'date_passee', message: 'Cette date est déjà passée' }] } }] };
          if (SQL_ECHEANCE.test(sql)) return { rows: [{ id: U2 }] };
          if (SQL_LIGNES_NEUVES.test(sql)) return { rows: [{ nouveau: false }] };
          return { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] };
        },
        liberer() {},
      };
    },
  };
}
function service({ base = fausseBase(), tresorerie = [ADRESSE] } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({ lireConfiguration: async () => { lectures += 1; return { espace: 'espace-essai' }; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: [], journal: (e) => evenements.push(e) });
  return { s, base, evenements, lectures: () => lectures };
}
const DEMANDE = { sens: 'sortie', avec_qui: { genre: 'organisation', id: U1 }, montant: 12345, echeance: '2026-12-31' };
const DEMANDE_FICHE = { sens: 'entree', nouvelle_fiche: { nom: 'Fiche A', etiquette_id: ETIQ_PERSONNE }, montant: 100000, echeance: '2026-12-31' };

describe('TM.1 la porte : liste fermée, clés permises, voie et personne', () => {
  test('TM.1 la liste des actions gagne exactement une action, n\'en perd aucune', () => {
    assert.ok(ACTIONS_TRESORERIE.includes(ACTION) && ACTIONS_ECRITURE.includes(ACTION));
    for (const a of ['tresorerie_ajouter_ligne', 'tresorerie_creer_societe', 'tresorerie_creer_repetition', 'tresorerie_modifier_societe']) assert.ok(ACTIONS_TRESORERIE.includes(a), a);   // les anciennes portes restent
    assert.deepEqual([...ECRITURES[ACTION].cles].sort(), ['avec_qui', 'date_piece', 'delegation', 'echeance', 'montant', 'note', 'nouvelle_fiche', 'numero', 'sens']);
    assert.ok(Object.isFrozen(ECRITURES));
  });
  test('TM.1 une demande valide : UNE transaction « begin », rôle de la porte, un seul commit, rien d\'autre écrit que par les fonctions de la base', async () => {
    const p = service();
    const r = await p.s.executer(NAV('Alice@Exemple.test'), { action: ACTION, ...DEMANDE });
    assert.deepEqual(r, { ok: true, id: U1, echeance_id: U2, avertissements: [{ code: 'date_passee', message: 'Cette date est déjà passée' }] });
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin').length, 1);
    assert.equal(sqls.filter((x) => x === 'commit').length, 1);
    assert.equal(sqls.filter((x) => x === 'rollback').length, 0);
    const config = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(config.valeurs[1], ADRESSE);
    assert.equal(config.valeurs[4], 'ecran');
    const m = p.base.appels(SQL_MOUVEMENT)[0];
    assert.deepEqual(m.valeurs, ['fournisseur', null, null, U1, '123.45', '2026-12-31']);   // sortie = « fournisseur » ; une seule clé ; centimes → texte sans virgule flottante
    assert.equal(p.base.appels(SQL_FICHE_ORG).length + p.base.appels(SQL_FICHE_PERS).length, 0, 'aucune fiche créée sans « nouvelle_fiche »');
  });
  test('TM.1 le sens de l\'écran est traduit (entrée = « client », sortie = « fournisseur ») et la clé suit le genre', async () => {
    for (const [sens, attendu] of [['sortie', 'fournisseur'], ['entree', 'client']]) {
      for (const [genre, place] of [['fournisseur', 1], ['personne', 2], ['organisation', 3]]) {
        const p = service();
        await p.s.executer(NAV(), { action: ACTION, sens, avec_qui: { genre, id: U1 }, montant: 100, echeance: '2026-12-31' });
        const v = p.base.appels(SQL_MOUVEMENT)[0].valeurs;
        assert.equal(v[0], attendu);
        assert.deepEqual(v.slice(1, 4).map((x) => x !== null), [1, 2, 3].map((i) => i === place), `${genre}`);
        assert.equal(v[4], '1.00');
      }
    }
  });
  test('TM.1 n8n, l\'assistant, les robots : refusés avant la configuration et la base (voie navigateur seulement) ; un compte non listé aussi ; la base ferme malgré la liste', async () => {
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', 'robot_copie']) {
      const p = service({ tresorerie: [ADRESSE, 'n8n'] });
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'voie_refusee');
      assert.equal(p.lectures() + p.base.ouvertures(), 0, voie);
    }
    const p = service();
    await assert.rejects(p.s.executer(NAV(INTRUS), { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    assert.equal(p.base.ouvertures(), 0);
    const q = service({ base: fausseBase({ ouvert: false }) });
    await assert.rejects(q.s.executer(NAV(), { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    assert.equal(q.base.appels(SQL_MOUVEMENT).length + q.base.appels(SQL_FICHE_ORG).length, 0);
    const r = service();
    await assert.rejects(r.s.executer({ ...NAV(), aBlanc: true }, { action: ACTION, ...DEMANDE }), (e) => e.code === 'essai_a_blanc_impossible');
  });
  const mauvaises = [
    ['une clé « qui »', { qui: 'x@exemple.test' }], ['une clé « espace »', { espace: 'autre' }], ['une clé « espace_id »', { espace_id: 'autre' }], ['une clé « par_ou »', { par_ou: 'n8n' }],
    ['une clé « voie »', { voie: 'n8n' }], ['une clé « societe_id »', { societe_id: U1 }], ['un numéro qui n\'est pas un texte', { numero: 12 }], ['un numéro de 101 caractères', { numero: 'x'.repeat(101) }], ['une date de facture impossible', { date_piece: '2026-02-30' }], ['un sens inconnu', { sens: 'client' }],
    ['un sens absent', { sens: undefined }], ['ni avec_qui ni nouvelle_fiche', { avec_qui: undefined }], ['avec_qui ET nouvelle_fiche', { nouvelle_fiche: DEMANDE_FICHE.nouvelle_fiche }],
    ['un genre inconnu', { avec_qui: { genre: 'societe', id: U1 } }], ['un identifiant qui n\'est pas un uuid', { avec_qui: { genre: 'personne', id: 'abc' } }],
    ['une clé de plus dans avec_qui', { avec_qui: { genre: 'personne', id: U1, nom: 'x' } }],
    ['un montant à virgule', { montant: 100.5 }], ['un montant négatif', { montant: -100 }], ['un montant en texte', { montant: '100' }], ['un montant absent', { montant: undefined }],
    ['un montant trop grand', { montant: 1_000_000_000_000 }],
    ['une date impossible (30 février)', { echeance: '2026-02-30' }], ['une date mal écrite', { echeance: '31/12/2026' }], ['une date en nombre', { echeance: 20261231 }],
    ['une délégation en texte', { delegation: 'oui' }], ['une délégation pour un encaissement', { sens: 'entree', delegation: true }],
  ];
  for (const [libelle, plus] of mauvaises) {
    test(`TM.1 ${libelle} : 400 avant la configuration et la base`, async () => {
      const p = service();
      const d = { action: ACTION, ...DEMANDE, ...plus };
      for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
      await assert.rejects(p.s.executer(NAV(), d), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.lectures() + p.base.ouvertures(), 0);
    });
  }
  const mauvaisesFiches = [
    ['un genre envoyé (il se déduit du type)', { genre: 'personne' }], ['un nom vide', { nom: '   ' }], ['un nom de 201 caractères', { nom: 'x'.repeat(201) }],
    ['une étiquette qui n\'est pas un uuid', { etiquette_id: 'tiers' }], ['une étiquette absente', { etiquette_id: undefined }], ['un doublon confirmé en texte', { confirmer_doublon: 'oui' }],
    ['une clé de plus', { email: 'x@exemple.test' }],
  ];
  for (const [libelle, plus] of mauvaisesFiches) {
    test(`TM.1 nouvelle fiche : ${libelle} : 400 avant la base`, async () => {
      const p = service();
      const f = { ...DEMANDE_FICHE.nouvelle_fiche, ...plus };
      for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
      await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, nouvelle_fiche: f }), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('TM.1 un nom de 200 caractères est permis ; l\'échéance absente est transmise à la base (qui refuse date_obligatoire) ; un montant à 0 aussi', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, nouvelle_fiche: { ...DEMANDE_FICHE.nouvelle_fiche, nom: 'x'.repeat(200) } });
    const q = service();
    const d = { action: ACTION, ...DEMANDE, montant: 0 };
    delete d.echeance;
    await q.s.executer(NAV(), d);
    assert.deepEqual(q.base.appels(SQL_MOUVEMENT)[0].valeurs.slice(4), ['0.00', null]);
  });
});

describe('TM.2 « + Créer » : la fiche puis le mouvement, dans la MÊME transaction, avec le « qui » vérifié', () => {
  test('TM.2 organisation : crmsql_creer_organisation (13 arguments) puis le mouvement avec la fiche créée, un seul begin et un seul commit', async () => {
    const p = service();
    const r = await p.s.executer(NAV('Alice@Exemple.test'), { action: ACTION, sens: 'sortie', nouvelle_fiche: { nom: 'Fiche A', etiquette_id: ETIQ, confirmer_doublon: true }, montant: 5000, echeance: '2026-12-31', delegation: true });
    assert.equal(r.ok, true);
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin').length, 1);
    assert.equal(sqls.filter((x) => x === 'commit').length, 1);
    const ordre = ['crmsql_creer_organisation', 'tresorerie_ajouter_mouvement', 'tresorerie_echeances e', 'tresorerie_delegation'].map((m) => sqls.findIndex((x) => x.includes(m)));
    assert.ok(ordre.every((i, k) => i > 0 && (k === 0 || i > ordre[k - 1])), `ordre des appels : ${ordre}`);
    const f = p.base.appels(SQL_FICHE_ORG)[0].valeurs;
    assert.equal(f.length, 13);
    assert.deepEqual(f, ['Fiche A', null, null, null, null, null, null, null, null, [ETIQ], true, ADRESSE, null]);   // le « qui » = l'e-mail vérifié, en minuscules
    assert.deepEqual(p.base.appels(SQL_MOUVEMENT)[0].valeurs, ['fournisseur', null, null, U3, '50.00', '2026-12-31']);   // la clé de la fiche créée
    assert.deepEqual(p.base.appels(/^select public\.tresorerie_delegation\(/)[0].valeurs, [U2, true]);   // la délégation sur l'échéance relue
  });
  test('TM.2 personne : crmsql_creer_personne (12 arguments), encaissement, étiquette unique', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE });
    const f = p.base.appels(SQL_FICHE_PERS)[0].valeurs;
    assert.equal(f.length, 12);
    assert.deepEqual(f, ['Fiche A', null, null, null, null, null, null, null, [ETIQ_PERSONNE], false, ADRESSE, null]);
    assert.deepEqual(p.base.appels(SQL_MOUVEMENT)[0].valeurs, ['client', null, U3, null, '1000.00', '2026-12-31']);
    assert.equal(p.base.appels(/^select public\.tresorerie_delegation\(/).length, 0);
  });
  test('TM.2 le « qui » ne vient jamais de la demande (clé refusée) et la base le reçoit de l\'e-mail vérifié', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, qui: 'intrus@exemple.test' }), (e) => e.statut === 400);
    assert.equal(p.base.ouvertures(), 0);
    const q = service();
    await q.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE });
    assert.equal(q.base.appels(SQL_FICHE_PERS)[0].valeurs[10], ADRESSE);
  });
  test('TM.2 tout ou rien : le mouvement refusé après la fiche = rollback, jamais de commit', async () => {
    const base = fausseBase({ reponses: (sql) => (SQL_MOUVEMENT.test(sql) ? (() => { throw erreurPg('P0001', 'montant_invalide'); })() : null) });
    const p = service({ base });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, montant: 0 }), (e) => e.statut === 400 && e.code === 'montant_invalide');
    const sqls = base.sqls();
    assert.ok(sqls.some((x) => SQL_FICHE_PERS.test(x)), 'la fiche a été demandée à la base…');
    assert.equal(sqls.filter((x) => x === 'commit').length, 0);
    assert.equal(sqls.filter((x) => x === 'rollback').length, 1, '…puis tout est annulé');
  });
  test('TM.2 la délégation refusée après le mouvement = rollback, rien de commité', async () => {
    const base = fausseBase({ reponses: (sql) => (/^select public\.tresorerie_delegation\(/.test(sql) ? (() => { throw erreurPg('P0001', 'delegation_active'); })() : null) });
    const p = service({ base });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE, delegation: true }), (e) => e.statut === 409 && e.code === 'delegation_active');
    assert.equal(base.sqls().filter((x) => x === 'commit').length, 0);
    assert.equal(base.sqls().filter((x) => x === 'rollback').length, 1);
  });
  test('TM.2 une échéance introuvable après le mouvement : erreur serveur, rollback (jamais une réponse sans echeance_id)', async () => {
    const base = fausseBase({ reponses: (sql) => (SQL_ECHEANCE.test(sql) ? { rows: [] } : null) });
    const p = service({ base });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE }), (e) => e.statut === 500 && e.code === 'erreur_base');
    assert.equal(base.sqls().filter((x) => x === 'commit').length, 0);
  });
});

describe('TM.3 chaque refus est traduit en français simple (jamais le texte brut de pg), jamais un 500 pour un refus connu', () => {
  // La fiche déjà existante d'un doublon : relue dans une SECONDE transaction de lecture, dans les deux tables (D2c) ; ici elle est une personne (`ou`) ou une organisation.
  const refus = async (err, demande = DEMANDE_FICHE, ou = 'personne') => {
    const base = fausseBase({ reponses: (sql) => {
      if (sql === SQL_FICHE_EXISTANTE[ou]) return { rows: [{ id: U2, nom: 'Fiche A', archivee: false }] };
      if (sql === SQL_FICHE_EXISTANTE.organisation || sql === SQL_FICHE_EXISTANTE.personne) return { rows: [] };
      return SQL_MOUVEMENT.test(sql) || SQL_FICHE_PERS.test(sql) || SQL_FICHE_ORG.test(sql) ? (() => { throw err; })() : null;
    } });
    const p = service({ base });
    return p.s.executer(NAV(), { action: ACTION, ...demande }).then(() => { throw new Error('devait être refusé'); }, (e) => e);
  };
  const attendus = {
    avec_qui_obligatoire: [400, 'Choisis un bénéficiaire (ou un payeur).'],
    avec_qui_unique: [400, 'Une seule personne en face : choisis-en une seule.'],
    fiche_introuvable: [404, 'Cette fiche n\'existe plus. Choisis-en une autre.'],
    fiche_archivee: [409, 'Cette fiche est archivée : on ne peut plus lui rattacher de mouvement.'],
    montant_invalide: [400, 'Le montant doit être supérieur à 0, avec deux décimales au plus, et inférieur à 10 milliards.'],
    date_obligatoire: [400, 'Indique l\'échéance.'],
    sens_invalide: [400, 'Une erreur s\'est produite. Réessaie.'],
  };
  for (const [detail, [statut, phrase]] of Object.entries(attendus)) {
    test(`TM.3 ${detail} → ${statut}, « ${phrase.slice(0, 30)}… »`, async () => {
      const e = await refus(erreurPg('P0001', detail));
      assert.deepEqual([e.statut, e.code, e.message], [statut, detail, phrase]);
      assert.ok(!/Fiche A|100 €|texte brut/.test(JSON.stringify([e.message, e.details])));
    });
  }
  test('TM.3 les 7 refus de T1 sont la table propre de l\'action ; REFUS_BASE garde ses phrases (les autres fenêtres)', () => {
    assert.deepEqual(Object.keys(REFUS_MOUVEMENT).sort(), Object.keys(attendus).sort());
    assert.equal(REFUS_BASE.montant_invalide[1], 'Le montant doit être un nombre positif.');
    assert.equal(REFUS_BASE.sens_invalide[1], 'Dis si c\'est un client ou un fournisseur.');
    assert.equal(REFUS_BASE.date_obligatoire[1], 'Donne une date.');
    assert.equal(REFUS_BASE.nom_obligatoire[1], 'Donne un nom à la société.');
    assert.equal(REFUS_BASE.acces_refuse[0], 403);
    assert.equal(Object.hasOwn(REFUS_BASE, 'avec_qui_obligatoire'), false);
  });
  test('TM.3 les refus des fiches passent par traduireRefusCrmsql : chacun a son statut et sa phrase, jamais un 500', async () => {
    for (const [detail, { appel, message }] of Object.entries(REFUS_CRMSQL)) {
      if (detail === 'fiche_introuvable' || detail === 'fiche_archivee') continue;   // ceux de T1 passent avant (phrases propres à l'action)
      const e = await refus(erreurPg('P0001', detail, { hint: U2 }));
      const statut = { 'invalid-argument': 400, 'permission-denied': 403, 'already-exists': 409, 'not-found': 404, 'failed-precondition': 409, aborted: 409 }[appel];
      assert.deepEqual([e.statut, e.code, e.message], [statut, detail, message], detail);
    }
  });
  test('TM.3 doublon de nom : 409, details.fiche_existante = { genre demandé, id du hint }, AUCUN nom ; un hint qui n\'est pas un uuid est ignoré', async () => {
    const e = await refus(erreurPg('P0001', 'doublon_nom', { hint: U2 }));
    assert.deepEqual([e.statut, e.code], [409, 'doublon_nom']);
    assert.deepEqual(e.details, { fiche_existante: { genre: 'personne', id: U2 } });
    const o = await refus(erreurPg('P0001', 'doublon_nom', { hint: U2 }), { ...DEMANDE_FICHE, nouvelle_fiche: { ...DEMANDE_FICHE.nouvelle_fiche, etiquette_id: ETIQ } }, 'organisation');
    assert.deepEqual(o.details, { fiche_existante: { genre: 'organisation', id: U2 } }, 'le genre vient de la relecture dans les deux tables, pas de la demande');
    const disparue = fausseBase({ reponses: (sql) => (sql === SQL_FICHE_EXISTANTE.organisation || sql === SQL_FICHE_EXISTANTE.personne ? { rows: [] } : (SQL_FICHE_PERS.test(sql) ? (() => { throw erreurPg('P0001', 'doublon_nom', { hint: U2 }); })() : null)) });
    const d = await service({ base: disparue }).s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE }).then(() => { throw new Error('devait être refusé'); }, (e) => e);
    assert.deepEqual(d.details, { fiche_existante: null }, 'une fiche disparue entre-temps : null');
    for (const hint of ['Fiche A', "'; drop table x;--", '', undefined, null, 12]) {
      const x = await refus(erreurPg('P0001', 'doublon_nom', { hint }));
      assert.deepEqual(x.details, { fiche_existante: null }, String(hint));
      assert.equal(x.statut, 409);
    }
  });
  test('TM.3 SIREN en double (code detail ou contrainte d\'unicité) : 409, la fiche existante est une organisation', async () => {
    const a = await refus(erreurPg('P0001', 'siren_en_double', { hint: U2 }));
    assert.deepEqual([a.statut, a.code, a.details], [409, 'siren_en_double', { fiche_existante: { genre: 'organisation', id: U2 } }]);
    const b = await refus(erreurPg('23505', undefined, { constraint: 'crmsql_organisations_siren_un' }));
    assert.deepEqual([b.statut, b.code], [409, 'siren_en_double']);
  });
  test('TM.3 les autres pannes gardent le comportement du service : accès refusé 403, base absente 503, défaut 500 sans le texte de pg', async () => {
    const a = await refus(erreurPg('P0001', 'acces_refuse'));
    assert.deepEqual([a.statut, a.code], [403, 'tresorerie_droit_refuse']);
    const b = await refus(new ErreurConnexionBase('08006'));
    assert.deepEqual([b.statut, b.code], [503, 'base_injoignable']);
    const c = await refus(erreurPg('XX000', 'inconnu'));
    assert.deepEqual([c.statut, c.code], [500, 'erreur_base']);
    assert.ok(!/Fiche A|texte brut/.test(c.message));
    const d = await refus(erreurPg('P0001', 'detail_jamais_vu'));
    assert.deepEqual([d.statut, d.code], [500, 'erreur_base']);
    const e = await refus(erreurPg('42883', undefined));
    assert.deepEqual([e.statut, e.code], [503, 'non_installe']);
    assert.equal(traduireRefusMouvement(erreurPg('XX000', 'inconnu')), null, 'la traduction propre rend null : le service applique alors REFUS_BASE puis le défaut');
  });
});

describe('TM.4 le journal du serveur ne reçoit ni montant, ni nom, ni e-mail', () => {
  test('TM.4 succès et refus : { evenement, action, statut, code, dureeMs } seulement', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, montant: 98765 });
    const base = fausseBase({ reponses: (sql) => (SQL_FICHE_PERS.test(sql) ? (() => { throw erreurPg('P0001', 'doublon_nom', { hint: U2 }); })() : null) });
    const q = service({ base });
    await assert.rejects(q.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, montant: 98765 }));
    for (const ev of [...p.evenements, ...q.evenements]) {
      assert.deepEqual(Object.keys(ev).sort(), ev.code ? ['action', 'code', 'dureeMs', 'evenement', 'statut'] : ['action', 'dureeMs', 'evenement', 'statut']);
      assert.ok(!/Fiche A|alice|exemple|98765|987,65/.test(JSON.stringify(ev)), JSON.stringify(ev));
    }
    assert.deepEqual(q.evenements.map((x) => [x.statut, x.code]), [['refus', 'doublon_nom']]);
  });
});

describe('TM.5 « Modifier une facture » sur un mouvement du nouveau modèle : les gestes refusés le sont PAR LE SERVICE, les autres passent', () => {
  const neuve = (oui) => fausseBase({ reponses: (sql) => (SQL_LIGNES_NEUVES.test(sql) ? { rows: [{ nouveau: oui }] } : null) });
  // (30/12/2026, spec 1 et 3) N° et date de facture : permis sur un mouvement saisi, y compris vidés ; société et avoir restent refusés.
  for (const champs of [{ numero: 'F-1' }, { date_piece: '2026-12-01' }, { numero: null, date_piece: null }, { montant: 500, numero: 'F-2' }]) {
    test(`TM.5 (spec 1, 3) corriger ${JSON.stringify(champs)} sur un mouvement du nouveau modèle : la fonction de la base est appelée`, async () => {
      const p = service({ base: neuve(true) });
      await p.s.executer(NAV(), { action: 'tresorerie_corriger_ligne', ligne_id: U1, champs });
      const appels = p.base.appels(/^select public\.tresorerie_corriger_ligne\(/);
      assert.equal(appels.length, 1);
      assert.deepEqual(Object.keys(JSON.parse(appels[0].valeurs[1])).sort(), Object.keys(champs).map((k) => (k === 'montant' ? 'montant_ttc' : k)).sort());
    });
  }
  test('TM.1 (spec 2) « + Nouveau » avec N°, date de facture et note : UNE seule correction, avec les trois ; sans eux : aucune', async () => {
    const corrections = /^select public\.tresorerie_corriger_ligne\(/;
    const p = service({ base: fausseBase({ reponses: (sql) => (/position\('note_trop_longue'/.test(sql) ? { rows: [{ installee: true }] } : (corrections.test(sql) ? { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] } : null)) }) });
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, numero: ' F-9 ', date_piece: '2026-12-01', note: 'x' });
    assert.deepEqual(p.base.appels(corrections).map((j) => JSON.parse(j.valeurs[1])), [{ numero: 'F-9', date_piece: '2026-12-01', note: 'x' }]);
    const q = service();
    await q.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, numero: '  ', date_piece: '' });
    assert.equal(q.base.appels(corrections).length, 0);
  });
  test('TM.1 (spec 2) « + Nouveau » avec un N° sans note : la migration 252 n\'est pas demandée', async () => {
    const corrections = /^select public\.tresorerie_corriger_ligne\(/;
    const p = service({ base: fausseBase({ reponses: (sql) => (corrections.test(sql) ? { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] } : null) }) });
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE_FICHE, numero: 'F-9' });
    assert.equal(p.base.appels(/note_trop_longue/).length, 0);
    assert.equal(p.base.appels(corrections).length, 1);
  });
  for (const champs of [{ societe_id: U2 }, { avoir: true }, { avoir: true, numero: 'F-2' }]) {
    test(`TM.5 corriger ${JSON.stringify(champs)} sur un mouvement du nouveau modèle : 409 geste_non_permis, la fonction de la base n'est PAS appelée`, async () => {
      const base = neuve(true);
      const p = service({ base });
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_corriger_ligne', ligne_id: U1, champs }), (e) => e.statut === 409 && e.code === 'geste_non_permis' && e.message === MESSAGE_GESTE_NON_PERMIS);
      assert.equal(base.appels(/^select public\.tresorerie_corriger_ligne\(/).length, 0);
      assert.equal(base.sqls().filter((x) => x === 'commit').length, 0);
    });
    test(`TM.5 corriger ${JSON.stringify(champs)} sur une ligne du VIEUX modèle : la fonction de la base est appelée comme avant`, async () => {
      const base = neuve(false);
      const p = service({ base });
      await p.s.executer(NAV(), { action: 'tresorerie_corriger_ligne', ligne_id: U1, champs });
      assert.equal(base.appels(/^select public\.tresorerie_corriger_ligne\(/).length, 1);
    });
  }
  test('TM.5 corriger le montant, l\'échéance, le moyen, « urgent » : jamais refusé, même sur le nouveau modèle (aucune lecture préalable)', async () => {
    const base = neuve(true);
    const p = service({ base });
    await p.s.executer(NAV(), { action: 'tresorerie_corriger_ligne', ligne_id: U1, champs: { montant: 500, date_echeance: '2026-12-31', moyen: 'virement', urgent: true } });
    assert.equal(base.appels(/^select public\.tresorerie_corriger_ligne\(/).length, 1);
    assert.equal(base.appels(SQL_LIGNES_NEUVES).length, 0);
  });
  test('TM.5 relier : refusé si l\'une des deux lignes est du nouveau modèle ; passe sinon', async () => {
    const a = neuve(true);
    await assert.rejects(service({ base: a }).s.executer(NAV(), { action: 'tresorerie_relier', ligne_achats_id: U1, ligne_autre_id: U2 }), (e) => e.statut === 409 && e.code === 'geste_non_permis');
    assert.equal(a.appels(/^select public\.tresorerie_relier\(/).length, 0);
    assert.deepEqual(a.appels(SQL_LIGNES_NEUVES)[0].valeurs, [[U1, U2]]);
    const b = neuve(false);
    await service({ base: b }).s.executer(NAV(), { action: 'tresorerie_relier', ligne_achats_id: U1, ligne_autre_id: U2 });
    assert.equal(b.appels(/^select public\.tresorerie_relier\(/).length, 1);
  });
});

describe('TM.6 statique : aucune écriture directe dans le répertoire, lectures des vues intactes', () => {
  const dossier = new URL('../functions/src/base/', import.meta.url).pathname;
  const fichiers = readdirSync(dossier).filter((f) => /^tresorerie-.*\.js$/.test(f));
  test('TM.6 aucun « insert / update / delete » direct sur une table crmsql_ dans tresorerie-*.js, et la marque du cadenas n\'est jamais posée ici', () => {
    assert.ok(fichiers.includes('tresorerie-ecritures.js') && fichiers.includes('tresorerie-base.js'));
    for (const f of fichiers) {
      const t = readFileSync(join(dossier, f), 'utf8');
      assert.ok(!/(insert\s+into|update|delete\s+from)\s+(public\.)?crmsql_/i.test(t), `${f} écrit directement dans le répertoire`);
      assert.ok(!t.includes('crmsql_porte'), `${f} cite la marque du cadenas`);
      assert.ok(!/set_config\(\s*'app\.crmsql/.test(t), f);
    }
  });
  test('TM.6 la création de fiche passe seulement par les fonctions crmsql_creer_* (texte de crmsql-base.js, jamais recopié)', () => {
    const t = readFileSync(join(dossier, 'tresorerie-ecritures.js'), 'utf8');
    assert.match(t, /import \{[^}]*SQL_ECRITURE as SQL_FICHES[^}]*traduireRefusCrmsql[^}]*\} from '\.\/crmsql-base\.js'/);
    assert.ok(!/crmsql_creer_(organisation|personne)/.test(t), 'aucun nom de fonction recopié');
  });
  test('TM.6 les lectures du tableau, de la fenêtre et de la Prévision ne sont pas touchées (elles lisent les vues de T1) ; les quatre lectures directes lisent le sens et le nom du nouveau modèle', () => {
    for (const sql of [SQL_ECHEANCES, SQL_FENETRE_ECHEANCES]) assert.ok(/from public\.tresorerie_v_echeances/.test(sql) && !/tresorerie_lignes|crmsql_/.test(sql));
    for (const sql of [SQL_RETIREES, SQL_HISTORIQUE_GLOBAL, SQL_SAUVEGARDE_RETIREES, SQL_SAUVEGARDE_HISTORIQUE]) {
      assert.match(sql, /coalesce\(s\.nom, f\.fournisseur, fo\.nom, pe\.nom, og\.nom\)/, 'le nom : même ordre que la vue de T1');
      assert.match(sql, /left join public\.fournisseurs fo on fo\.espace_id = l\.espace_id and fo\.id = l\.fournisseur_id/);
      assert.match(sql, /left join public\.crmsql_personnes pe on pe\.espace_id = l\.espace_id and pe\.id = l\.personne_id/);
      assert.match(sql, /left join public\.crmsql_organisations og on og\.espace_id = l\.espace_id and og\.id = l\.organisation_id/);
    }
    for (const sql of [SQL_RETIREES, SQL_SAUVEGARDE_RETIREES, SQL_HISTORIQUE_GLOBAL]) assert.match(sql, /coalesce\(l\.sens, case when l\.societe_id is null then 'fournisseur' else s\.sens end\)/);
    const prevision = readFileSync(join(dossier, 'tresorerie-prevision.js'), 'utf8');
    assert.ok(!/crmsql_|l\.sens/.test(prevision), 'la Prévision ne lit rien du nouveau modèle elle-même');
  });
  test('TM.6 aucun fichier de js/ n\'est touché par la porte : le client d\'appel et les écrans viennent en D2b', () => {
    const t = readFileSync(new URL('../functions/src/base/tresorerie-base.js', import.meta.url), 'utf8');
    assert.ok(!/js\/modules/.test(t));
  });
});
