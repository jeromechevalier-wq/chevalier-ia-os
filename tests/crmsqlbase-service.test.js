// Répertoire cœur, PR C2 (18/12/2026) : le service des fiches (functions/src/base/crmsql-base.js) joué avec un faux `pg` (réponses écrites d'avance, reconnues par égalité de texte
// avec les constantes SQL exportées). Les règles métier vivent dans la base (migration 120) ; ici : la voie, le compte, la forme de la demande, la traduction des refus, l'espace neuf,
// l'essai à blanc, le journal et la lecture du code. Le même service est joué contre un vrai PostgreSQL 17 par outils/base/tester-crmsql.mjs (lancé à part).
// Données inventées seulement ; aucun nom de client ni de personne.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  creerCrmsqlBase, ErreurCrmsqlBase, ACTIONS_CRMSQL, ACTIONS_ASSISTANT_CRMSQL, ACTIONS_CRMSQL_A_BLANC, CODES_ETIQUETTES_PROTEGEES, GENRE_DU_TYPE, REFUS_CRMSQL, traduireRefusCrmsql, controlerDemande,
  SQL_COMPTER_PROTEGEES, SQL_POSER_PROTEGEES, SQL_ETIQUETTES, SQL_FICHE, SQL_ETIQUETTES_FICHES, SQL_ECRITURE, SQL_CHERCHER_FICHES, SQL_FICHE_EXISTANTE, SQL_FOURNISSEURS_PRESENTS, SQL_CHOIX_FOURNISSEURS,
  SQL_CHOIX_ORGANISATIONS, SQL_CHOIX_PERSONNES, MESSAGE_ACCES_REFUSE, MESSAGE_PAS_INSTALLE,
} from '../functions/src/base/crmsql-base.js';
import { validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { contientNomClientEssai } from './_nom-client-essai.js';

const ESPACE = 'espace-essai';
const EMAIL = 'personne-a@exemple.test';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [],
}));
const CONFIG_BLANC = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [], essai_a_blanc: true,
}));
const MENTIONS = { role: 'authenticated', espace_base: ESPACE };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T0 = '2026-12-18T10:00:00.123Z';
const ETIQ = CODES_ETIQUETTES_PROTEGEES.map((code, i) => ({ id: uuid(100 + i), nom: code, couleur: null, code }));
const ligneFiche = (id, nom, extra = {}) => ({ id, nom, siren: null, numero_tva: null, email: null, telephone: null, adresse: null, code_postal: null, ville: null, note: null, archivee: false, modifie_le: T0, cree_le: T0, modifiee: false, ...extra });

/** Faux `pg` : `reponses` = fonction (sql, valeurs) → { rows } ou undefined (alors : transaction et réglages rendent vide, le reste est un SQL inattendu). */
function fausseBase(reponses = () => undefined) {
  const journal = [];
  const liberes = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs = []) {
      journal.push({ sql, valeurs });
      const r = reponses(sql, valeurs);
      if (r instanceof Error) throw r;
      if (r) return r;
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set |select set_config|select current_setting)/i.test(sql)) return { rows: [] };
      throw new Error(`SQL inattendu : ${sql.slice(0, 120)}`);
    },
    liberer(casse) { liberes.push(casse); },
  });
  const ecritures = () => journal.filter((j) => Object.values(SQL_ECRITURE).some((s) => (typeof s === 'string' ? s === j.sql : Object.values(s).includes(j.sql))) || j.sql === SQL_POSER_PROTEGEES);
  return { ouvrir, journal, liberes, sqls: () => journal.map((j) => j.sql), ecritures };
}
function service({ base = fausseBase(), config = async () => CONFIG, autorise = async () => true, comptesEssai = [EMAIL] } = {}) {
  const evenements = [];
  const s = creerCrmsqlBase({ lireConfiguration: config, ouvrirConnexion: base.ouvrir, estCompteAutorise: autorise, comptesEssaiABlanc: comptesEssai, journal: (e) => evenements.push(e) });
  const ecran = (demande, extra = {}) => s.executer({ voie: 'navigateur', email: EMAIL, mentions: MENTIONS, ...extra }, demande);
  return { s, base, evenements, ecran };
}
const rejette = (p, code) => assert.rejects(p, (e) => { assert.ok(e instanceof ErreurCrmsqlBase, e?.message); assert.equal(e.code, code, `attendu ${code}, reçu ${e.code}`); return true; });
const p0001 = (detail, hint) => Object.assign(new Error('texte brut de la base à ne jamais rendre'), { code: 'P0001', detail, hint });

describe('C2.1 les voies', () => {
  test('n8n, robots et voies inconnues : voie_refusee avant toute lecture de configuration', async () => {
    for (const voie of ['n8n', 'robot_copie', 'robot_regles', 'courrier_auto', 'routine', 'autre', undefined]) {
      let lue = 0;
      const sv = service({ config: async () => { lue += 1; return CONFIG; } });
      await rejette(sv.s.executer({ voie, email: EMAIL, mentions: MENTIONS }, { action: 'creer_organisation', nom: 'Société A' }), 'voie_refusee');
      assert.equal(lue, 0);
      assert.equal(sv.base.journal.length, 0);
    }
  });
  test('l\'assistant n\'a pas choix_avec_qui ; il a les 8 autres ; un compte non autorisé est refusé avant la configuration', async () => {
    assert.equal(ACTIONS_ASSISTANT_CRMSQL.length, 8);
    assert.ok(!ACTIONS_ASSISTANT_CRMSQL.includes('choix_avec_qui'));
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      await rejette(service().s.executer({ voie, email: EMAIL }, { action: 'choix_avec_qui' }), 'voie_refusee');
      let lue = 0;
      const sv = service({ autorise: async () => false, config: async () => { lue += 1; return CONFIG; } });
      await rejette(sv.s.executer({ voie, email: EMAIL }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'acces_refuse');
      assert.equal(lue, 0);
    }
    // fermé par défaut : sans fonction estCompteAutorise
    const ferme = creerCrmsqlBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: fausseBase().ouvrir });
    await rejette(ferme.executer({ voie: 'assistant', email: EMAIL }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'acces_refuse');
  });
  test('l\'écran : sans les mentions du jeton (rôle, espace), refus ; le plafond d\'écriture de l\'assistant est consulté avant la base, seulement pour une écriture', async () => {
    const sv = service();
    await rejette(sv.s.executer({ voie: 'navigateur', email: EMAIL, mentions: { role: 'anon', espace_base: ESPACE } }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'acces_refuse');
    await rejette(sv.s.executer({ voie: 'navigateur', email: EMAIL, mentions: { role: 'authenticated', espace_base: 'autre' } }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'acces_refuse');
    await rejette(sv.s.executer({ voie: 'navigateur', email: EMAIL }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'acces_refuse');
    assert.equal(sv.base.journal.length, 0);
    let appels = 0;
    const refus = Object.assign(new Error('limite'), { code: 'resource-exhausted' });
    const sw = service({ base: fausseBase((sql) => (sql === SQL_FICHE.personne ? { rows: [ligneFiche(uuid(1), 'Personne A')] } : sql === SQL_ETIQUETTES_FICHES.personne ? { rows: [] } : undefined)) });
    const avantEcriture = async () => { appels += 1; throw refus; };
    await sw.s.executer({ voie: 'assistant', email: EMAIL, avantEcriture }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) });
    assert.equal(appels, 0, 'une lecture ne consomme rien');
    await assert.rejects(sw.s.executer({ voie: 'assistant', email: EMAIL, avantEcriture }, { action: 'archiver_fiche', genre: 'personne', id: uuid(1) }), (e) => e === refus);
    assert.equal(appels, 1);
    assert.equal(sw.base.ecritures().length, 0);
  });
});

describe('C2.2 la forme de la demande (aucune connexion avant)', () => {
  test('clés inconnues, types faux, identifiants et dates mal formés : demande_invalide ; champ hors liste : champ_inconnu ; aucune base ouverte', async () => {
    const sv = service();
    const mauvaises = [
      { action: 'inconnue' }, {}, { action: 'lire_fiche', genre: 'societe', id: uuid(1) }, { action: 'lire_fiche', genre: 'personne', id: 'pas-un-uuid' },
      { action: 'lire_fiche', genre: 'personne', id: uuid(1), en_trop: 1 },
      { action: 'creer_organisation', nom: 12 }, { action: 'creer_organisation', nom: 'x'.repeat(5001) }, { action: 'creer_organisation', nom: 'Société A', confirmer_doublon: 'oui' },
      { action: 'creer_organisation', nom: 'Société A', confirmer_doublon: null }, { action: 'creer_organisation', nom: 'Société A', etiquettes: ['x'] },
      { action: 'creer_personne', nom: 'Personne A', organisation_id: 'x' }, { action: 'poser_etiquettes', genre: 'personne', id: uuid(1) },
      { action: 'modifier_fiche', genre: 'personne', id: uuid(1), champs: { ville: 'V' } }, { action: 'modifier_fiche', genre: 'personne', id: uuid(1), champs: { ville: 'V' }, modifie_le: '2026-12-18' },
      { action: 'modifier_fiche', genre: 'personne', id: uuid(1), champs: {}, modifie_le: T0 }, { action: 'modifier_fiche', genre: 'personne', id: uuid(1), champs: { ville: 5 }, modifie_le: T0 },
      { action: 'chercher_fiches', limite: 0 }, { action: 'chercher_fiches', limite: 101 }, { action: 'chercher_fiches', decalage: -1 }, { action: 'chercher_fiches', texte: 'x'.repeat(101) },
      { action: 'chercher_fiches', etiquette_id: uuid(1), etiquette_code: 'client' }, { action: 'chercher_fiches', etiquette_code: 'inconnue' }, { action: 'choix_avec_qui', limite: 1.5 },
    ];
    for (const m of mauvaises) await rejette(sv.ecran(m), 'demande_invalide');
    await rejette(sv.ecran({ action: 'modifier_fiche', genre: 'personne', id: uuid(1), champs: { siren: '123456789' }, modifie_le: T0 }), 'champ_inconnu');
    await rejette(sv.ecran({ action: 'modifier_fiche', genre: 'organisation', id: uuid(1), champs: { organisation_id: null }, modifie_le: T0 }), 'champ_inconnu');
    assert.equal(sv.base.journal.length, 0);
  });
  test('une demande correcte rend ses arguments rangés (limites par défaut, texte nettoyé, identifiants en minuscules)', () => {
    assert.deepEqual(controlerDemande('chercher_fiches', { action: 'chercher_fiches', texte: '  Société ' }), {
      texte: 'Société', filtrer: true, genre: null, etiquette_id: null, etiquette_code: null, archivees: false, limite: 50, decalage: 0,
    });
    assert.equal(controlerDemande('choix_avec_qui', { action: 'choix_avec_qui' }).limite, 30);
    // CL-B : les contacts d'un client.
    assert.equal(controlerDemande('choix_avec_qui', { action: 'choix_avec_qui', organisation_id: uuid(5).toUpperCase() }).organisation_id, uuid(5));
    assert.throws(() => controlerDemande('choix_avec_qui', { action: 'choix_avec_qui', organisation_id: 'x' }), (e) => e.code === 'demande_invalide');
    assert.deepEqual(controlerDemande('creer_organisation', { action: 'creer_organisation', nom: 'Société A', etiquettes: [uuid(5).toUpperCase()] }).etiquettes, [uuid(5)]);
  });
});

describe('C2.3 la traduction des refus de la base', () => {
  test('chaque refus P0001 connu devient son code et son message ; le texte de la base n\'est jamais rendu ; un refus inconnu devient refus_base', async () => {
    for (const [detail, r] of Object.entries(REFUS_CRMSQL)) {
      const t = traduireRefusCrmsql(p0001(detail, uuid(7)));
      assert.equal(t.code, detail);
      assert.equal(t.message, r.message);
      assert.ok(!t.message.includes('texte brut'));
    }
    const inconnu = traduireRefusCrmsql(p0001('code_jamais_vu', null));
    assert.equal(inconnu.code, 'refus_base');
    assert.ok(!inconnu.message.includes('texte brut'));
    assert.equal(traduireRefusCrmsql(Object.assign(new Error('x'), { code: '42501' })).code, 'acces_base');
    assert.equal(traduireRefusCrmsql(Object.assign(new Error('x'), { code: '42P01' })).code, 'pas_installe');
    assert.equal(traduireRefusCrmsql(Object.assign(new Error('x'), { code: '42883' })).code, 'pas_installe');
    assert.equal(traduireRefusCrmsql(Object.assign(new Error('x'), { code: '23505', constraint: 'crmsql_organisations_siren_un' })).code, 'siren_en_double');
    assert.equal(MESSAGE_PAS_INSTALLE, 'Le répertoire des fiches n\'est pas encore installé dans la base.');
  });
  test('un doublon de nom : la fiche existante est relue dans une SECONDE transaction ; un hint qui n\'est pas un identifiant, ou une fiche disparue : null', async () => {
    const existante = { id: uuid(9), nom: 'Société A', archivee: false };
    let ecritures = 0;
    const base = fausseBase((sql) => {
      if (sql === SQL_ECRITURE.creer_organisation) { ecritures += 1; return p0001('doublon_nom', uuid(9)); }
      if (sql === SQL_FICHE_EXISTANTE.organisation) return { rows: [existante] };
      if (sql === SQL_FICHE_EXISTANTE.personne) return { rows: [] };
      return undefined;
    });
    const sv = service({ base });
    const e = await sv.ecran({ action: 'creer_organisation', nom: 'Société A' }).catch((x) => x);
    assert.equal(e.code, 'doublon_nom');
    assert.deepEqual(e.details, { fiche_existante: { genre: 'organisation', id: uuid(9), nom: 'Société A', archivee: false } });
    assert.equal(ecritures, 1);
    assert.equal(base.sqls().filter((s) => s === 'rollback').length >= 1, true);
    const base2 = fausseBase((sql) => (sql === SQL_ECRITURE.creer_organisation ? p0001('doublon_nom', 'pas-un-uuid') : undefined));
    const e2 = await service({ base: base2 }).ecran({ action: 'creer_organisation', nom: 'Société A' }).catch((x) => x);
    assert.equal(e2.code, 'doublon_nom');
    assert.deepEqual(e2.details, { fiche_existante: null });
    const base3 = fausseBase((sql) => (sql === SQL_ECRITURE.creer_organisation ? p0001('siren_en_double', uuid(9)) : ((sql === SQL_FICHE_EXISTANTE.organisation || sql === SQL_FICHE_EXISTANTE.personne) ? { rows: [] } : undefined)));
    const e3 = await service({ base: base3 }).ecran({ action: 'creer_organisation', nom: 'Société A', siren: '552100554' }).catch((x) => x);
    assert.deepEqual([e3.code, e3.details], ['siren_en_double', { fiche_existante: null }]);
  });
  test('SIREN violé par la contrainte (23505) : details.fiche_existante est présent et vaut null', async () => {
    const base = fausseBase((sql) => (sql === SQL_ECRITURE.creer_organisation ? Object.assign(new Error('x'), { code: '23505', constraint: 'crmsql_organisations_siren_un' }) : undefined));
    const e = await service({ base }).ecran({ action: 'creer_organisation', nom: 'Société A', siren: '552100554' }).catch((x) => x);
    assert.deepEqual([e.code, e.details], ['siren_en_double', { fiche_existante: null }]);
  });
  test('une panne de connexion devient « base » (message sans détail) ; le journal du service ne garde que action, statut, code, durée', async () => {
    const base = fausseBase((sql) => (sql === SQL_FICHE.personne ? Object.assign(new Error('connexion perdue vers 10.0.0.1'), { code: 'ECONNRESET' }) : undefined));
    const sv = service({ base });
    const e = await sv.ecran({ action: 'lire_fiche', genre: 'personne', id: uuid(1) }).catch((x) => x);
    assert.equal(e.code, 'base');
    assert.ok(!/10\.0\.0\.1/.test(e.message));
    for (const ev of sv.evenements) assert.deepEqual(Object.keys(ev).filter((k) => !['action', 'statut', 'code', 'dureeMs'].includes(k)), []);
    assert.equal(sv.evenements.at(-1).statut, 'erreur');
  });
  test('configuration absente : pas_branchee ; secret illisible : pas_branchee_secret', async () => {
    await rejette(service({ config: async () => { throw new ConfigurationAbsente('x'); } }).ecran({ action: 'choix_avec_qui' }), 'pas_branchee');
    await rejette(service({ config: async () => { throw new Error('secret illisible'); } }).ecran({ action: 'choix_avec_qui' }), 'pas_branchee_secret');
  });
});

describe('C2.4 espace neuf et lectures', () => {
  const lecteur = (protegees) => fausseBase((sql) => {
    if (sql === SQL_COMPTER_PROTEGEES) return { rows: [{ n: protegees }] };
    if (sql === SQL_POSER_PROTEGEES) return { rows: [{ n: 5 }] };
    if (sql === SQL_ETIQUETTES) return { rows: ETIQ };
    if (sql === SQL_FOURNISSEURS_PRESENTS) return { rows: [{ present: false }] };
    if (sql === SQL_CHOIX_ORGANISATIONS || sql === SQL_CHOIX_PERSONNES) return { rows: [] };
    if (sql === SQL_CHERCHER_FICHES) return { rows: [] };
    return undefined;
  });
  test('5 types déjà posés : une seule transaction de lecture, aucune écriture', async () => {
    const base = lecteur(5);
    const r = await service({ base }).ecran({ action: 'choix_avec_qui' });
    assert.equal(r.ok, true);
    assert.equal(r.etiquettes.length, 5);
    assert.deepEqual(r.fournisseurs, []);
    assert.equal(base.ecritures().length, 0);
    assert.equal(base.sqls().filter((s) => /^begin/i.test(s)).length, 1);
  });
  test('espace neuf : l\'action entière est rejouée dans UNE transaction d\'écriture qui pose les étiquettes d\'abord', async () => {
    const base = lecteur(0);
    const r = await service({ base }).ecran({ action: 'chercher_fiches' });
    assert.equal(r.etiquettes.length, 5);
    assert.equal(base.sqls().filter((s) => s === SQL_POSER_PROTEGEES).length, 1);
    assert.equal(base.sqls().filter((s) => /^begin/i.test(s)).length, 2);
    assert.ok(base.sqls().indexOf(SQL_POSER_PROTEGEES) < base.sqls().lastIndexOf(SQL_ETIQUETTES));
  });
  test('essai à blanc sur un espace neuf : l\'écriture est annulée (rollback), jamais validée', async () => {
    const base = lecteur(0);
    const r = await service({ base, config: async () => CONFIG_BLANC }).ecran({ action: 'choix_avec_qui' }, { aBlanc: true });
    assert.equal(r.a_blanc, true);
    assert.equal(base.sqls().includes('commit'), false);
    assert.ok(base.sqls().includes('rollback'));
  });
  test('lire_fiche : une fiche absente (ou d\'un autre espace) = fiche_introuvable ; toutes les clés rendues, modifie_le à la milliseconde', async () => {
    const vide = fausseBase((sql) => (sql === SQL_FICHE.organisation ? { rows: [] } : undefined));
    await rejette(service({ base: vide }).ecran({ action: 'lire_fiche', genre: 'organisation', id: uuid(1) }), 'fiche_introuvable');
    const base = fausseBase((sql) => {
      if (sql === SQL_FICHE.personne) return { rows: [ligneFiche(uuid(1), 'Personne A', { modifie_le: new Date(T0), organisation_id: uuid(2), organisation_nom: 'Société A', organisation_archivee: false })] };
      if (sql === SQL_ETIQUETTES_FICHES.personne) return { rows: [{ fiche_id: uuid(1), ...ETIQ[0] }] };
      return undefined;
    });
    const { fiche } = await service({ base }).ecran({ action: 'lire_fiche', genre: 'personne', id: uuid(1) });
    assert.equal(fiche.modifie_le, T0);
    assert.deepEqual(fiche.organisation, { id: uuid(2), nom: 'Société A', archivee: false });
    assert.deepEqual(fiche.etiquettes.map((e) => e.code), ['client_particulier']);
    assert.equal(fiche.type.code, 'client_particulier');
    assert.equal(fiche.siren, null);
    assert.equal(fiche.utilisations, null);
    assert.ok(fiche.utilisations_raison);
    // Identifiant écrit en MAJUSCULES : mêmes étiquettes, identifiant rendu en minuscules (jamais « aucune étiquette » en silence).
    const hex = 'abcdef01-0000-4000-8000-00000000000a';
    const base2 = fausseBase((sql) => {
      if (sql === SQL_FICHE.personne) return { rows: [ligneFiche(hex, 'Personne A')] };
      if (sql === SQL_ETIQUETTES_FICHES.personne) return { rows: [{ fiche_id: hex, ...ETIQ[0] }] };
      return undefined;
    });
    const maj = await service({ base: base2 }).ecran({ action: 'lire_fiche', genre: 'personne', id: hex.toUpperCase() });
    assert.deepEqual(maj.fiche.etiquettes.map((e) => e.code), ['client_particulier']);
    assert.equal(maj.fiche.id, hex);
  });
});

describe('C2.7 les cinq types de fiche (D2c, migration 129)', () => {
  test('TD.12 le compte des types protégés compte les CINQ codes (pas « un code non nul »)', () => {
    for (const code of Object.keys(GENRE_DU_TYPE)) assert.ok(SQL_COMPTER_PROTEGEES.includes(`'${code}'`), code);
    assert.ok(/e\.code = any \(array\[/.test(SQL_COMPTER_PROTEGEES) && !/is not null/.test(SQL_COMPTER_PROTEGEES));
  });
  test('TD.12 les cinq codes, le genre déduit du type (une seule table), jamais « Autre » ni les anciennes étiquettes', () => {
    assert.deepEqual([...CODES_ETIQUETTES_PROTEGEES].sort(), ['client_entreprise', 'client_particulier', 'fournisseur', 'organisme', 'salarie']);
    assert.deepEqual(GENRE_DU_TYPE, { client_particulier: 'personne', salarie: 'personne', client_entreprise: 'organisation', fournisseur: 'organisation', organisme: 'organisation' });
    for (const ancien of ['client', 'prospect', 'tiers', 'cotisations', 'tva']) assert.ok(!CODES_ETIQUETTES_PROTEGEES.includes(ancien), ancien);
    assert.throws(() => controlerDemande('choix_avec_qui', { action: 'choix_avec_qui', etiquette_code: 'tiers' }), (e) => e.code === 'demande_invalide');
    assert.equal(controlerDemande('choix_avec_qui', { action: 'choix_avec_qui', etiquette_code: 'organisme' }).etiquette_code, 'organisme');
  });
  test('TD.12 une fiche porte UN type : une liste de deux étiquettes est une demande invalide avant toute connexion ; la liste vide passe (la base dit type_obligatoire)', () => {
    assert.throws(() => controlerDemande('creer_organisation', { action: 'creer_organisation', nom: 'A', etiquettes: [uuid(5), uuid(6)] }), (e) => e.code === 'demande_invalide');
    assert.throws(() => controlerDemande('poser_etiquettes', { action: 'poser_etiquettes', genre: 'personne', id: uuid(1), etiquettes: [uuid(5), uuid(6)] }), (e) => e.code === 'demande_invalide');
    assert.deepEqual(controlerDemande('creer_personne', { action: 'creer_personne', nom: 'A' }).etiquettes, []);
  });
  test('TD.12 les trois refus du type ont leur phrase ; le doublon de nom ne parle plus de « même type »', () => {
    for (const code of ['type_obligatoire', 'type_unique', 'type_incoherent']) {
      const t = traduireRefusCrmsql(p0001(code, null));
      assert.equal(t.code, code);
      assert.ok(t.message.length > 5);
    }
    assert.equal(REFUS_CRMSQL.type_obligatoire.message, 'Choisis le type de la fiche.');
    assert.doesNotMatch(REFUS_CRMSQL.doublon_nom.message, /même type/);
  });
  test('TD.12 chaque ligne du choix porte son type ; un filtre sur un autre type que « fournisseur » ne lit pas les fournisseurs des Achats', async () => {
    const orgs = [{ id: uuid(1), nom: 'Société A', siren: null }];
    const fabrique = () => fausseBase((sql) => {
      if (sql === SQL_COMPTER_PROTEGEES) return { rows: [{ n: 5 }] };
      if (sql === SQL_ETIQUETTES) return { rows: ETIQ };
      if (sql === SQL_FOURNISSEURS_PRESENTS) return { rows: [{ present: true }] };
      if (sql === SQL_CHOIX_FOURNISSEURS) return { rows: [{ id: uuid(7), nom: 'Fournisseur A', nom_court: null, siren: null }] };
      if (sql === SQL_CHOIX_ORGANISATIONS) return { rows: orgs };
      if (sql === SQL_CHOIX_PERSONNES) return { rows: [] };
      if (sql === SQL_ETIQUETTES_FICHES.organisation) return { rows: [{ fiche_id: uuid(1), ...ETIQ.find((e) => e.code === 'organisme') }] };
      return undefined;
    });
    const b1 = fabrique();
    const r1 = await service({ base: b1 }).ecran({ action: 'choix_avec_qui', etiquette_code: 'organisme' });
    assert.equal(r1.organisations[0].type.code, 'organisme');
    assert.deepEqual(r1.fournisseurs, []);
    assert.equal(b1.sqls().includes(SQL_CHOIX_FOURNISSEURS), false);
    const b2 = fabrique();
    const r2 = await service({ base: b2 }).ecran({ action: 'choix_avec_qui' });
    assert.equal(r2.fournisseurs.length, 1);
    const b3 = fabrique();
    await service({ base: b3 }).ecran({ action: 'choix_avec_qui', etiquette_code: 'fournisseur' });
    assert.equal(b3.sqls().includes(SQL_CHOIX_FOURNISSEURS), true);
  });
});

describe('C2.5 essai à blanc : les verrous', () => {
  test('sans le champ du secret, ou pour un autre compte, ou par l\'assistant : essai_a_blanc_refuse, base jamais ouverte', async () => {
    const sv = service();
    await rejette(sv.ecran({ action: 'lire_fiche', genre: 'personne', id: uuid(1) }, { aBlanc: true }), 'essai_a_blanc_refuse');
    const sw = service({ config: async () => CONFIG_BLANC, comptesEssai: ['personne-b@exemple.test'] });
    await rejette(sw.ecran({ action: 'lire_fiche', genre: 'personne', id: uuid(1) }, { aBlanc: true }), 'essai_a_blanc_refuse');
    const sx = service({ config: async () => CONFIG_BLANC });
    await rejette(sx.s.executer({ voie: 'assistant', email: EMAIL, aBlanc: true }, { action: 'lire_fiche', genre: 'personne', id: uuid(1) }), 'essai_a_blanc_refuse');
    assert.equal(sv.base.journal.length + sw.base.journal.length + sx.base.journal.length, 0);
    assert.deepEqual([...ACTIONS_CRMSQL_A_BLANC].sort(), [...ACTIONS_CRMSQL].sort());
  });
  test('une écriture à blanc : rendue avec a_blanc, annulée, jamais validée', async () => {
    const base = fausseBase((sql) => {
      if (sql === SQL_ECRITURE.archiver_fiche.personne) return { rows: [] };
      if (sql === SQL_FICHE.personne) return { rows: [ligneFiche(uuid(1), 'Personne A', { archivee: true })] };
      if (sql === SQL_ETIQUETTES_FICHES.personne) return { rows: [] };
      return undefined;
    });
    const r = await service({ base, config: async () => CONFIG_BLANC }).ecran({ action: 'archiver_fiche', genre: 'personne', id: uuid(1) }, { aBlanc: true });
    assert.equal(r.a_blanc, true);
    assert.equal(base.sqls().includes('commit'), false);
  });
});

describe('C2.6 lecture du code', () => {
  const source = readFileSync(new URL('../functions/src/base/crmsql-base.js', import.meta.url), 'utf8');
  const appel = readFileSync(new URL('../functions/src/crmsqlbase-appel.js', import.meta.url), 'utf8');
  test('le service n\'écrit jamais directement, n\'emploie jamais le rôle du cadenas, jamais de LIKE, jamais d\'isolation forte', () => {
    assert.ok(!/\b(insert\s+into|update\s+public|delete\s+from)\b/i.test(source), 'aucune écriture directe dans une table');
    assert.ok(!source.includes('crmsql_porte'));
    assert.ok(!/\bi?like\b/i.test(source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
    assert.ok(!/repeatable read|serializable/i.test(source));
  });
  test('chaque lecture d\'une table du répertoire est filtrée sur l\'espace de la session (espace_obligatoire)', () => {
    const lectures = [...source.matchAll(/(?:from|join) public\.(crmsql_\w+|fournisseurs|\$\{liens\})\s+(\w+)/g)];
    assert.ok(lectures.length >= 9);
    assert.ok(lectures.some((m) => m[1] === '${liens}'), 'les tables de liens sont vues par le test');
    for (const m of lectures) {
      const apres = source.slice(m.index, m.index + 600);
      assert.ok(new RegExp(`${m[2]}\\.espace_id = (\\$\\{ESPACE\\}|public\\.espace_obligatoire\\(\\))`).test(apres), `${m[1]} ${m[2]} sans filtre d'espace`);
    }
    assert.match(source, /const ESPACE = [^;]*espace_obligatoire\(\)/);
  });
  test('les refus des migrations 120 et 129 (en-têtes « Refus ») sont exactement ceux de la carte du service', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/120_crmsql.sql', import.meta.url), 'utf8');
    const sql129 = readFileSync(new URL('../outils/base/migrations/129_types_de_fiche.sql', import.meta.url), 'utf8');
    const entete = sql.slice(sql.indexOf('-- Refus :'), sql.indexOf('Le « hint »')) + sql129.slice(sql129.indexOf('-- Refus ajoutés'), sql129.indexOf('doublon_nom garde'));
    const noms = [...entete.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)].map((m) => m[1]).filter((n) => !['errcode_p0001', 'le_service'].includes(n));
    const dansEntete = new Set(noms.filter((n) => Object.hasOwn(REFUS_CRMSQL, n) || ['fiche_par_bouton', 'etiquette_protegee', 'cle_metier_figee'].includes(n)));
    assert.deepEqual([...dansEntete].sort(), Object.keys(REFUS_CRMSQL).sort(), 'carte du service = refus listés dans la migration (dans les deux sens)');
    assert.equal(Object.keys(REFUS_CRMSQL).length, 24);
  });
  test('le journal de la fonction appelable n\'a qu\'une liste blanche de champs ; aucune clé de configuration de module', () => {
    assert.match(appel, /CHAMPS_JOURNAL = \['action', 'statut', 'code', 'dureeMs'\]/);
    assert.ok(!/reglage|module/i.test(appel.replace(/\/\/.*$/gm, '').replace(/Pas d'interrupteur de module/, '')));
  });
  test('hygiène du dépôt public : aucun nom du client d\'essai, aucune adresse de messagerie grand public, aucun secret dans le service', () => {
    for (const t of [source, appel]) {
      assert.equal(contientNomClientEssai(t), false);
      assert.ok(!/@(gmail|outlook|hotmail)\./i.test(t));
      assert.ok(!/(mot_de_passe|password)\s*[:=]\s*['"][^'"]+['"]/i.test(t));
    }
  });
});
