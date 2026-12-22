// PR AL (15/12/2026) : la porte des « autres noms » du client (functions/src/base/alias-client.js) : droits par voie et par personne, écriture du seul champ
// `identite_destinataire.alias` de reglages_maison/ecran avec sa ligne de journal dans le même lot, refus « nom d'un fournisseur » lu dans la base de l'espace, pannes.
// Faux Firestore et faux PostgreSQL en mémoire, aucun réseau. Données INVENTÉES (exemple.test, « STE EXEMPLE 04 »…). Chaque test commence par le numéro du critère du brief AL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { egal } from '../functions/src/coeur/canonique.js';
import { lireRetenus, retenusDuJournal } from '../functions/src/base/alias-retenus.js';
import { ALIAS_BORNE_TECHNIQUE, texteAlias } from '../js/modules/achatscommun/alias-saisie.js';
import {
  creerServiceAliasClient, ACTIONS_ALIAS, ACTION_LIRE_ALIAS, ACTION_AJOUTER_ALIAS, ACTION_MODIFIER_ALIAS, ACTION_RETIRER_ALIAS, ACTION_ACCEPTER_ALIAS,
  SQL_A_NOM_COURT, SQL_NOMS_FOURNISSEURS, SQL_NOMS_FOURNISSEURS_COURTS, SQL_DESTINATAIRES_LUS,
  SQL_FACTURE_A_ACCEPTER, SQL_A_VUE_CORRECTIONS, SQL_CORRECTIONS_FACTURE, SQL_FACTURES_PRESENTES,
} from '../functions/src/base/alias-client.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const TITULAIRE = 'titulaire@exemple.test';
const JEROME = 'proprietaire@exemple.test';   // la liste injectée remplace COMPTES_BASE
const AUTRE = 'collegue@exemple.test';        // compte autorisé par la porte, pas titulaire (un « lecteur » ou un « éditeur » pour l'écran)
const ECRAN = (email = TITULAIRE) => ({ voie: 'navigateur', email });
const FICHE_ECRAN = () => ({
  personnes: [{ email: TITULAIRE, nom: 'Titulaire' }], comptes_jerome_seul: [TITULAIRE], modules: ['achatsfactures'],
  identite_destinataire: { nom: 'Société Exemple SARL', siren: '987654324', noms: ['EXEMPLE'], adresse_mots: ['rue exemple'], alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] },
});
const MAINTENANT = Date.UTC(2026, 11, 15, 11, 0, 0);

/** Faux Firestore (même interface que coeur/donnees.js) : `update` par chemin pointé, `attendus` comparés comme le vrai (canonique.egal), lot entier ou rien. */
function fauxFirestore(ecran = FICHE_ECRAN(), { panneEcriture = false, panneLecture = false, changerEntreDeux = null, panneJournal = false } = {}) {
  const docs = new Map([['reglages_maison/ecran', ecran === null ? null : structuredClone(ecran)]]);
  const lots = [];
  let n = 0;
  let lectures = 0;
  return {
    docs, lots, lectures: () => lectures,
    ecran: () => docs.get('reglages_maison/ecran'),
    async document(collection, id) {
      lectures++;
      if (panneLecture) throw new Error('UNAVAILABLE');
      const d = docs.get(`${collection}/${id}`);
      return d ? { ...structuredClone(d), id } : null;
    },
    nouvelId(collection) { n++; return `${collection.slice(4, 8)}_${n}`; },
    // B7 : relecture du journal (date et origine des noms), filtre d'égalité comme coeur/donnees.js.
    async liste(collection, filtre) {
      if (panneJournal) throw new Error('UNAVAILABLE');
      return [...docs].filter(([k, v]) => v && k.startsWith(`${collection}/`) && (!filtre || v[filtre.champ] === filtre.valeur)).map(([k, v]) => ({ ...structuredClone(v), id: k.split('/')[1] }));
    },
    async appliquer(ecritures, { attendus = [] } = {}) {
      if (changerEntreDeux) { changerEntreDeux(docs); changerEntreDeux = null; }
      if (panneEcriture) throw Object.assign(new Error('PERMISSION_DENIED titulaire@exemple.test'), { code: 7 });
      for (const a of attendus) if (!egal(docs.get(`${a.collection}/${a.id}`) ?? null, a.avant)) throw Object.assign(new Error('conflit'), { code: 'conflit' });
      const copie = new Map([...docs].map(([k, v]) => [k, v === null ? null : structuredClone(v)]));
      for (const e of ecritures) {
        const cle = `${e.collection}/${e.id}`;
        if (e.type === 'set') copie.set(cle, structuredClone(e.donnees));
        else if (e.type === 'update') {
          const doc = copie.get(cle);
          if (!doc) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
          for (const [chemin, v] of Object.entries(e.donnees)) {
            const morceaux = chemin.split('.');
            let o = doc;
            for (const m of morceaux.slice(0, -1)) { if (!o[m] || typeof o[m] !== 'object') o[m] = {}; o = o[m]; }
            o[morceaux.at(-1)] = structuredClone(v);
          }
        } else throw new Error(`type inattendu ${e.type}`);
      }
      for (const [k, v] of copie) docs.set(k, v);
      lots.push(ecritures);
    },
  };
}

/** Faux `pg` : les noms des fournisseurs de PLUSIEURS espaces ; seule la ligne de l'espace posé par la transaction (app.espace_id) est rendue (sécurité par ligne). */
function fausseBase({ fournisseurs = [], agences = [], nomCourt = true, panne = false, destinataires = [], factures = [], corrections = [], vueCorrections = true } = {}) {
  const journal = [];
  let espace = null;
  let role = null;
  const ouvrir = async () => {
    if (panne) throw new Error('connexion impossible mdp-essai');
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback)/.test(sql)) return { rows: [] };
        if (sql.startsWith('set local role')) { role = sql.split(' ').at(-1); return { rows: [] }; }
        if (sql.startsWith("select set_config('app.espace_id'")) { espace = valeurs[0]; return { rows: [] }; }
        const duBonEspace = (l) => l.espace === espace;
        if (sql === SQL_A_NOM_COURT) return { rows: [{ a_nom_court: nomCourt }] };
        if (sql === SQL_NOMS_FOURNISSEURS || sql === SQL_NOMS_FOURNISSEURS_COURTS) {
          if (sql === SQL_NOMS_FOURNISSEURS_COURTS && !nomCourt) throw Object.assign(new Error('column "nom_court" does not exist'), { code: '42703' });
          const f = fournisseurs.filter(duBonEspace);
          return { rows: [...f.map((x) => ({ nom: x.nom })), ...agences.filter(duBonEspace).map((x) => ({ nom: x.nom_agence })), ...(sql === SQL_NOMS_FOURNISSEURS_COURTS ? f.map((x) => ({ nom: x.nom_court ?? null })) : [])] };
        }
        if (sql === SQL_DESTINATAIRES_LUS) return { rows: destinataires.filter(duBonEspace).map(({ nom, n }) => ({ nom, n })) };   // B7 : « Vu sur N factures »
        // A1 « Accepter ce nom » : la facture relue par le serveur, ses numéros corrigés, et les factures d'origine encore présentes (carte).
        if (sql === SQL_FACTURE_A_ACCEPTER) return { rows: factures.filter((f) => duBonEspace(f) && f.id === valeurs[0]).map(({ espace: _e, ...f }) => structuredClone(f)) };
        if (sql === SQL_A_VUE_CORRECTIONS) return { rows: [{ a_vue: vueCorrections }] };
        if (sql === SQL_CORRECTIONS_FACTURE) return { rows: corrections.filter((c) => duBonEspace(c) && c.facture_id === valeurs[0]).map(({ espace: _e, facture_id: _f, ...c }) => c) };
        if (sql === SQL_FACTURES_PRESENTES) return { rows: factures.filter((f) => duBonEspace(f) && valeurs[0].includes(f.id)).map((f) => ({ id: f.id })) };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() {},
    };
  };
  const ouvertures = () => journal.filter((j) => /^begin/.test(j.sql)).length;
  return { ouvrir, journal, ouvertures, role: () => role, lectureSeule: () => journal.some((j) => j.sql === 'begin read only') };
}

function service({ fs = fauxFirestore(), base = fausseBase(), titulaires = [TITULAIRE], jerome = [JEROME] } = {}) {
  const evenements = [];
  const s = creerServiceAliasClient({
    donnees: fs, lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesTitulaires: titulaires, comptesJerome: jerome,
    lireFicheIdentite: async () => fs.document('reglages_maison', 'identite'),   // A1 : la fiche Identité légale, relue à neuf
    maintenant: () => MAINTENANT, journal: (e) => evenements.push(e),
  });
  return { s, fs, base, evenements };
}
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple\.test|mdp-essai|PERMISSION|UNAVAILABLE/i.test(String(e.message));
const FACTURE_ID = '00000000-0000-4000-8000-000000000a01';
const GESTES = [
  [ACTION_ACCEPTER_ALIAS, { type: 'nom', facture_id: FACTURE_ID }],   // A1 : les refus d'AL.11 sont rejoués pour la nouvelle action
  [ACTION_AJOUTER_ALIAS, { nom: 'EXEMPLE SUD' }],
  [ACTION_MODIFIER_ALIAS, { ancien: 'STE EXEMPLE 04', nom: 'STE EXEMPLE 05' }],
  [ACTION_RETIRER_ALIAS, { nom: 'EXEMPLE MANOSQUE' }],
];
const aliasDe = (fs) => fs.ecran()?.identite_destinataire?.alias;

describe('AL.11 droits au serveur : voie de l\'écran ET titulaire ou compte de Jérôme', () => {
  test('AL.11 refusé : un compte autorisé non titulaire, pour ajouter, modifier et retirer (403 alias_reserve, rien d\'écrit, base non ouverte)', async () => {
    for (const [action, corps] of GESTES) {
      const { s, fs, base } = service();
      await assert.rejects(s.executer(ECRAN(AUTRE), { action, ...corps }), refuse(403, 'alias_reserve'), action);
      assert.equal(fs.lots.length, 0, action);
      assert.equal(base.ouvertures(), 0, action);
      assert.equal(fs.lectures(), 0, `${action} : refus avant toute lecture`);
    }
  });
  test('AL.11 refusé : voie absente, inconnue, n8n, assistants (même le compte de Jérôme), robot de copie', async () => {
    const voies = [undefined, 'inconnue', 'n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_copie', 'NAVIGATEUR'];
    for (const voie of voies) {
      for (const [action, corps] of GESTES) {
        const { s, fs, base } = service();
        await assert.rejects(s.executer({ voie, email: JEROME }, { action, ...corps }), (e) => e.statut === 403, `${voie} ${action}`);
        assert.equal(fs.lots.length + base.ouvertures() + fs.lectures(), 0, `${voie} ${action}`);
      }
    }
  });
  test('AL.11 refusé : la liste des titulaires illisible, pour un compte qui n\'est que titulaire (jamais une erreur qui ouvre)', async () => {
    const illisible = async () => { throw new Error('fiche illisible'); };
    for (const [action, corps] of GESTES) {
      const { s, fs } = service({ titulaires: illisible });
      await assert.rejects(s.executer(ECRAN(TITULAIRE), { action, ...corps }), refuse(403, 'alias_reserve'), action);
      assert.equal(fs.lots.length, 0);
    }
    const { s } = service({ titulaires: illisible });
    assert.deepEqual(await s.executer(ECRAN(TITULAIRE), { action: ACTION_LIRE_ALIAS }), { ok: true, peut_modifier: false, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] });
  });
  test('AL.11 accepté : un titulaire ; le compte de Jérôme, même avec la liste des titulaires illisible ; casse et espaces ignorés', async () => {
    for (const [email, titulaires] of [[TITULAIRE, [TITULAIRE]], [JEROME, async () => { throw new Error('illisible'); }], ['  Titulaire@Exemple.TEST ', [TITULAIRE]]]) {
      const { s, fs } = service({ titulaires });
      const r = await s.executer(ECRAN(email), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD' });
      assert.deepEqual(r, { ok: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'EXEMPLE SUD'] }, email);
      assert.equal(fs.lots.length, 1);
      assert.equal((await s.executer(ECRAN(email), { action: ACTION_LIRE_ALIAS })).peut_modifier, true, email);
    }
  });
  test('AL.11 alias_client_lire : refusé hors de la voie de l\'écran ; `peut_modifier` faux pour un compte non titulaire', async () => {
    for (const voie of [undefined, 'n8n', 'assistant', 'assistant_claude', 'robot_copie']) {
      const { s } = service();
      await assert.rejects(s.executer({ voie, email: JEROME }, { action: ACTION_LIRE_ALIAS }), refuse(403, 'voie_refusee'), String(voie));
    }
    const { s } = service();
    assert.deepEqual(await s.executer(ECRAN(AUTRE), { action: ACTION_LIRE_ALIAS }), { ok: true, peut_modifier: false, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] });
  });
  test('AL.11 essai à blanc : 400 demande_invalide, rien d\'écrit', async () => {
    for (const [action, corps] of [[ACTION_LIRE_ALIAS, {}], ...GESTES]) {
      const { s, fs } = service();
      await assert.rejects(s.executer({ ...ECRAN(JEROME), aBlanc: true }, { action, ...corps }), refuse(400, 'demande_invalide'), action);
      assert.equal(fs.lots.length, 0);
    }
    assert.equal(Object.hasOwn(service().s, 'actionsABlanc'), false);
  });
  test('AL.11 le refus de la personne (403) passe avant le contenu de la demande (400) : clé inconnue, nom trop long ou essai à blanc d\'un compte non titulaire', async () => {
    const { s, fs } = service();
    await assert.rejects(s.executer(ECRAN(AUTRE), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD', email: JEROME }), refuse(403, 'alias_reserve'));
    await assert.rejects(s.executer(ECRAN(AUTRE), { action: ACTION_AJOUTER_ALIAS, nom: 'E'.repeat(121) }), refuse(403, 'alias_reserve'));
    await assert.rejects(s.executer({ ...ECRAN(AUTRE), aBlanc: true }, { action: ACTION_RETIRER_ALIAS, nom: 'STE EXEMPLE 04' }), refuse(403, 'alias_reserve'));
    await assert.rejects(s.executer({ voie: 'n8n', email: JEROME }, { action: ACTION_LIRE_ALIAS, voie: 'navigateur' }), refuse(403, 'voie_refusee'));
    assert.equal(fs.lots.length + fs.lectures(), 0);
  });
  test('AL.11 clé inconnue ou action inconnue : 400 demande_invalide', async () => {
    const { s, fs } = service();
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD', email: JEROME }), refuse(400, 'demande_invalide'));
    await assert.rejects(s.executer(ECRAN(), { action: 'alias_client_tout' }), refuse(400, 'demande_invalide'));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, voie: 'navigateur' }), refuse(400, 'demande_invalide'));
    assert.equal(fs.lots.length, 0);
  });
  test('AL.11 e-mail non vérifié : la PORTE ENTIÈRE refuse avant le service (rien lu, rien écrit, base non ouverte)', async () => {
    for (const [action, corps] of [[ACTION_LIRE_ALIAS, {}], ...GESTES]) {
      const { s, fs, base } = service();
      const g = porte({ s, base, email: TITULAIRE, verifie: false });
      const r = await appelerHttp(g, 'POST', `/action/${action}`, { entetes: NAV, corps });
      assert.equal(r.statut, 403, action);
      assert.equal(fs.lectures() + fs.lots.length + base.ouvertures(), 0, action);
    }
  });
});

describe('AL.12 écriture et journal', () => {
  test('AL.12 après un ajout, seul identite_destinataire.alias change ; crm_audit et crm_audit_avant de la forme attendue, dans le MÊME lot', async () => {
    const { s, fs } = service();
    const avant = fs.ecran();
    await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: '  Exemple   Sud ' });
    const apres = fs.ecran();
    assert.deepEqual(apres, { ...avant, identite_destinataire: { ...avant.identite_destinataire, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'Exemple Sud'] } });
    assert.equal(fs.lots.length, 1);
    const [donnee, audit, copie] = fs.lots[0];
    assert.deepEqual(donnee, { type: 'update', collection: 'reglages_maison', id: 'ecran', donnees: { 'identite_destinataire.alias': ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'Exemple Sud'] } });
    assert.equal(audit.collection, 'crm_audit');
    assert.equal(copie.collection, 'crm_audit_avant');
    assert.equal(audit.id, copie.id);
    assert.deepEqual(audit.donnees, {
      operationId: audit.id, ordre: 1, date: new Date(MAINTENANT), acteur: TITULAIRE, via: 'ecran', outil: 'alias_client_ajouter', collection: 'reglages_maison', docId: 'ecran',
      action: 'modifier', statut: 'succes', champsModifies: ['identite_destinataire.alias'],
      nom: 'Exemple Sud', origine: 'main',   // B7 (22/12/2026) : le journal garde aussi le nom et son origine (date « Retenu le » de la carte)
    });
    assert.deepEqual(copie.donnees, {
      operationId: audit.id, collection: 'reglages_maison', docId: 'ecran', avant: { alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] },
      apres: { alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'Exemple Sud'] }, expireAt: new Date(MAINTENANT + 90 * 86_400_000),
    });
  });
  test('AL.12 modifier remplace à la même place (outil alias_client_modifier) ; retirer enlève (outil alias_client_retirer)', async () => {
    const { s, fs } = service();
    assert.deepEqual((await s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: ' STE  EXEMPLE 04', nom: 'SARL EXEMPLE 04' })).alias, ['SARL EXEMPLE 04', 'EXEMPLE MANOSQUE']);
    assert.equal(fs.lots[0][1].donnees.outil, 'alias_client_modifier');
    assert.deepEqual((await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'SARL EXEMPLE 04' })).alias, ['EXEMPLE MANOSQUE']);
    assert.equal(fs.lots[1][1].donnees.outil, 'alias_client_retirer');
    assert.deepEqual(aliasDe(fs), ['EXEMPLE MANOSQUE']);
  });
  test('AL.12 champ absent : créé avec la seule clé alias ; fiche absente : créée avec identite_destinataire.alias seul', async () => {
    const sans = FICHE_ECRAN();
    delete sans.identite_destinataire;
    const a = service({ fs: fauxFirestore(sans) });
    await a.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'STE EXEMPLE 04' });
    assert.deepEqual(a.fs.ecran().identite_destinataire, { alias: ['STE EXEMPLE 04'] });
    assert.deepEqual(a.fs.lots[0][2].donnees.avant, { alias: [] });
    const b = service({ fs: fauxFirestore(null) });
    await b.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'STE EXEMPLE 04' });
    assert.deepEqual(b.fs.ecran(), { identite_destinataire: { alias: ['STE EXEMPLE 04'] } });
  });
  test('AL.12 liste changée entre la lecture et l\'écriture : 409 alias_liste_changee, rien d\'écrit ; ancien introuvable : même refus', async () => {
    const fs = fauxFirestore(FICHE_ECRAN(), { changerEntreDeux: (docs) => { docs.get('reglages_maison/ecran').identite_destinataire.alias.push('AUTRE EXEMPLE'); } });
    const { s } = service({ fs });
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD' }), refuse(409, 'alias_liste_changee'));
    assert.equal(fs.lots.length, 0);
    assert.deepEqual(aliasDe(fs), ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'AUTRE EXEMPLE']);
    const b = service();
    await assert.rejects(b.s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'NOM DISPARU', nom: 'EXEMPLE SUD' }), refuse(409, 'alias_liste_changee'));
    await assert.rejects(b.s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'NOM DISPARU' }), refuse(409, 'alias_liste_changee'));
    assert.equal(b.fs.lots.length, 0);
  });
  test('AL.12 modifier sans changement (même valeur rangée) : rien d\'écrit, réponse ok avec la liste', async () => {
    const { s, fs } = service();
    assert.deepEqual(await s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'STE EXEMPLE 04', nom: ' STE  EXEMPLE 04 ' }), { ok: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] });
    assert.equal(fs.lots.length, 0);
  });
  test('AL.12 Firestore en panne (écriture refusée ou lecture impossible) : 503 alias_ecriture_impossible, rien d\'écrit', async () => {
    const a = service({ fs: fauxFirestore(FICHE_ECRAN(), { panneEcriture: true }) });
    await assert.rejects(a.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD' }), refuse(503, 'alias_ecriture_impossible'));
    assert.deepEqual(aliasDe(a.fs), ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE']);
    const b = service({ fs: fauxFirestore(FICHE_ECRAN(), { panneLecture: true }) });
    await assert.rejects(b.s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'EXEMPLE MANOSQUE' }), refuse(503, 'alias_ecriture_impossible'));
    assert.equal(b.fs.lots.length, 0);
  });
  test('AL.12 non-texte ou plus de 120 caractères : 400 demande_invalide (jamais coupé), avant toute lecture', async () => {
    for (const nom of [null, 12, ['x'], { a: 1 }, 'E'.repeat(121)]) {
      const { s, fs, base } = service();
      await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom }), refuse(400, 'demande_invalide'), String(nom).slice(0, 10));
      assert.equal(fs.lectures() + base.ouvertures() + fs.lots.length, 0);
    }
    const { s } = service();
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'E'.repeat(121), nom: 'EXEMPLE SUD' }), refuse(400, 'demande_invalide'));
  });
  test('AL.12 les règles de saisie sont rejouées au serveur : trop court, caractères, déjà dans la liste (le nom déjà déclaré dans `details`)', async () => {
    const { s, fs } = service();
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'S4' }), refuse(400, 'alias_trop_court'));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE + FILS' }), refuse(400, 'alias_caracteres'));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Ste-Exemple 04' }), (e) => e.statut === 400 && e.code === 'alias_deja' && e.details === 'STE EXEMPLE 04');
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'EXEMPLE MANOSQUE', nom: 'Ste Exemple 04' }), (e) => e.code === 'alias_deja');
    assert.equal(fs.lots.length, 0);
  });
  test('AL.12 le journal du serveur ne contient jamais le nom saisi ni l\'e-mail', async () => {
    const ecrit = [];
    const original = process.stdout.write;
    process.stdout.write = function (morceau, ...reste) { ecrit.push(String(morceau)); return original.call(this, morceau, ...reste); };
    let evenements;
    try {
      const r = service();
      evenements = r.evenements;
      await r.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SECRET SUD' });
      await r.s.executer(ECRAN(AUTRE), { action: ACTION_RETIRER_ALIAS, nom: 'EXEMPLE SECRET SUD' }).catch(() => {});
      await r.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Ste-Exemple 04' }).catch(() => {});
    } finally { process.stdout.write = original; }
    const tout = JSON.stringify(evenements) + ecrit.join('');
    assert.doesNotMatch(tout, /SECRET|EXEMPLE 04|exemple\.test/i);
    assert.deepEqual(evenements.map((e) => Object.keys(e).sort()), [['action', 'dureeMs', 'statut'], ['action', 'code', 'dureeMs', 'statut'], ['action', 'code', 'dureeMs', 'statut']]);
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /evenement: 'alias_client', action: e\?\.action, statut: e\?\.statut, code: e\?\.code, dureeMs: e\?\.dureeMs/);
  });
});

describe('AL.9 plus de limite de 10 noms (B7, décision du propriétaire du 22/12/2026)', () => {
  test('AL.9 un 11e nom est accepté, même avec une entrée mal formée dans la liste ; la règle de saisie reste', async () => {
    const dix = Array.from({ length: 10 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`);
    const fiche = FICHE_ECRAN();
    fiche.identite_destinataire.alias = dix;
    const a = service({ fs: fauxFirestore(fiche) });
    assert.equal((await a.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE ONZE' })).alias.length, 11);
    assert.equal(a.fs.lots.length, 1);
    const brut = FICHE_ECRAN();
    brut.identite_destinataire.alias = [...dix.slice(0, 9), 42];
    const b = service({ fs: fauxFirestore(brut) });
    assert.equal((await b.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE ONZE' })).alias.length, 11);
    await assert.rejects(b.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Onze' }), refuse(400, 'alias_deja'));
    const c = service({ fs: fauxFirestore(fiche) });
    assert.equal((await c.s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'EXEMPLE NUMERO 1', nom: 'EXEMPLE UN' })).alias.length, 10, 'modifier à 10 reste permis');
  });
  test('AL.9b borne TECHNIQUE de 500 noms (relecture Fable du 22/12) : le 500e passe, le 501e est refusé avec un message clair, rien d\'écrit ; retirer reste permis', async () => {
    assert.equal(ALIAS_BORNE_TECHNIQUE, 500);
    const fiche = FICHE_ECRAN();
    fiche.identite_destinataire.alias = Array.from({ length: 499 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`);
    const { s, fs } = service({ fs: fauxFirestore(fiche) });
    assert.equal((await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE CINQ CENTS' })).alias.length, 500);
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE DE TROP' }), refuse(400, 'alias_borne_technique'));
    assert.equal(fs.lots.length, 1, 'le refus n\'écrit rien');
    assert.equal(texteAlias('alias_borne_technique'), '⚠ 500 noms au plus : supprime d’abord un nom qui ne sert plus.');
    assert.equal((await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'EXEMPLE NUMERO 1' })).alias.length, 499);
  });
});

describe('AL.15 nom d\'un fournisseur : lu dans la base de l\'espace, avant toute écriture', () => {
  const FOURNISSEURS = [
    { espace: ESPACE, nom: 'Matériaux du Sud SAS', nom_court: 'MATSUD' },
    { espace: ESPACE, nom: 'SARL', nom_court: null },
    { espace: 'autre-espace', nom: 'Négoce Voisin', nom_court: null },
  ];
  const AGENCES = [{ espace: ESPACE, nom_agence: 'Agence Exemple Nord' }, { espace: 'autre-espace', nom_agence: 'Agence Voisine' }];
  const base = (o = {}) => fausseBase({ fournisseurs: FOURNISSEURS, agences: AGENCES, ...o });
  test('AL.15 refus C pour un nom, un nom court ou un nom d\'agence de l\'espace, y compris avec une autre forme juridique', async () => {
    for (const nom of ['MATÉRIAUX DU SUD', 'SARL Materiaux du Sud', 'Matsud', 'AGENCE EXEMPLE NORD']) {
      const { s, fs } = service({ base: base() });
      await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom }), (e) => e.statut === 400 && e.code === 'alias_fournisseur'
        && e.message === '⚠ Ce nom est celui d’un fournisseur : impossible, sinon ses factures seraient prises pour les tiennes.', nom);
      assert.equal(fs.lots.length, 0);
    }
    const { s } = service({ base: base() });
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'STE EXEMPLE 04', nom: 'Matériaux-du-Sud' }), refuse(400, 'alias_fournisseur'));
  });
  test('AL.15 la base est lue en lecture seule, sous le rôle de la porte, dans l\'espace de la configuration ; aucune ligne écrite', async () => {
    const b = base();
    const { s } = service({ base: b });
    await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD' });
    assert.equal(b.lectureSeule(), true);
    assert.equal(b.role(), 'porte');
    assert.ok(b.journal.every((j) => !/^\s*(insert|update|delete)/i.test(j.sql)));
  });
  test('AL.15 un fournisseur au nom essentiel vide est ignoré ; un fournisseur d\'un AUTRE espace ne compte pas ; sans la colonne nom_court (avant 062) : nom et agences', async () => {
    for (const nom of ['NEGOCE VOISIN', 'AGENCE VOISINE']) {
      const { s } = service({ base: base() });
      assert.equal((await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom })).ok, true, nom);
    }
    const { s } = service({ base: base({ nomCourt: false }) });
    assert.equal((await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'MATSUD' })).ok, true, 'sans la colonne, le nom court n\'existe pas');
    const t = service({ base: base({ nomCourt: false }) });
    await assert.rejects(t.s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Materiaux du Sud' }), refuse(400, 'alias_fournisseur'));
  });
  test('AL.15 base illisible : 503 alias_verification_impossible, RIEN d\'écrit (ni lu dans Firestore) ; retirer ne lit pas la base', async () => {
    const { s, fs } = service({ base: base({ panne: true }) });
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE SUD' }), refuse(503, 'alias_verification_impossible'));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'STE EXEMPLE 04', nom: 'EXEMPLE SUD' }), refuse(503, 'alias_verification_impossible'));
    assert.equal(fs.lots.length, 0);
    assert.deepEqual((await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'STE EXEMPLE 04' })).alias, ['EXEMPLE MANOSQUE']);
  });
});

// ---------------------------------------------------------------- la porte HTTP entière
const reponse = () => ({
  statut: null, entetes: {}, corps: undefined,
  status(s) { this.statut = s; return this; },
  set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
  send(b) { this.corps = b; return this; }, end() { return this; },
  json() { return JSON.parse(this.corps); },
});
async function appelerHttp(g, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = reponse();
  await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
function porte({ s, base, email = TITULAIRE, verifie = true }) {
  return creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
    verifierJeton: async () => ({ email, email_verified: verifie, role: 'authenticated', espace_base: ESPACE }),
    estCompteAutorise: async () => true,
    servicesEcran: [s],
  });
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };

describe('AL.11 la porte HTTP : branchement, n8n refusé, essai à blanc refusé', () => {
  test('AL.11 les cinq actions sont servies à l\'écran ; le code du refus réservé arrive tel quel ; n8n refusé avant le service', async () => {
    const { s, fs, base } = service();
    const g = porte({ s, base });
    const lu = await appelerHttp(g, 'POST', `/action/${ACTION_LIRE_ALIAS}`, { entetes: NAV, corps: {} });
    assert.equal(lu.statut, 200);
    assert.deepEqual(lu.json(), { ok: true, peut_modifier: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] });
    const aj = await appelerHttp(g, 'POST', `/action/${ACTION_AJOUTER_ALIAS}`, { entetes: NAV, corps: { nom: 'EXEMPLE SUD' } });
    assert.equal(aj.statut, 200);
    assert.deepEqual(aj.json().alias, ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'EXEMPLE SUD']);
    const autre = porte({ s, base, email: AUTRE });
    const refus = await appelerHttp(autre, 'POST', `/action/${ACTION_RETIRER_ALIAS}`, { entetes: NAV, corps: { nom: 'EXEMPLE SUD' } });
    assert.equal(refus.statut, 403);
    assert.equal(refus.json().code, 'alias_reserve');
    const avant = fs.lots.length;
    for (const [action, corps] of [[ACTION_LIRE_ALIAS, {}], ...GESTES]) {
      const r = await appelerHttp(g, 'POST', `/action/${action}`, { entetes: { 'X-Porte-Cle': CLE_N8N }, corps });
      assert.equal(r.statut, 403, action);
    }
    assert.equal(fs.lots.length, avant);
    const blanc = await appelerHttp(g, 'POST', `/action/${ACTION_AJOUTER_ALIAS}`, { entetes: { ...NAV, 'X-Porte-Essai-A-Blanc': 'true' }, corps: { nom: 'EXEMPLE OUEST' } });
    assert.equal(blanc.statut >= 400 && blanc.statut < 500, true);
    assert.equal(fs.lots.length, avant);
    for (const nom of ['alias_client_', 'alias_client_tout', 'alias_lire']) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404, nom);
  });
  test('AL.11 l\'ensemble du service : cinq actions gelées (A1 : alias_client_accepter), préfixe « alias_client_ », écran seulement', () => {
    const { s } = service();
    assert.deepEqual([...s.actions], ['alias_client_lire', 'alias_client_ajouter', 'alias_client_modifier', 'alias_client_retirer', 'alias_client_accepter']);
    assert.ok(Object.isFrozen(s.actions));
    assert.deepEqual(ACTIONS_ALIAS, s.actions);
    assert.equal(s.prefixe, 'alias_client_');
    assert.equal(s.ecranSeulement, true);
  });
  test('AL.11 branché dans basePorte seulement : jamais dans basePorteTest ; absent chez les clients (functions-plateforme)', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceAliasPorte\]/);
    assert.match(index, /comptesTitulaires: comptesJeromeSeul,\s*\n\s*comptesJerome: COMPTES_BASE,/);
    const test = index.slice(index.indexOf('export const basePorteTest'));
    assert.doesNotMatch(test.slice(0, test.indexOf('\nexport const', 10)), /alias/i);
    assert.doesNotMatch(readFileSync(new URL('../functions/src/base/porte-serveur-test.js', import.meta.url), 'utf8'), /alias-client|serviceAlias/);
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
    const parcourir = (dossier) => readdirSync(dossier, { withFileTypes: true, recursive: true }).filter((f) => f.isFile() && f.name.endsWith('.js') && !f.parentPath.includes('node_modules')).map((f) => `${f.parentPath}/${f.name}`);
    for (const f of parcourir(new URL('../functions-plateforme', import.meta.url).pathname)) assert.doesNotMatch(readFileSync(f, 'utf8'), /alias-client|alias-saisie/, f);
  });
});

describe('B7 (22/12/2026) : date et origine de chaque nom (gardées par la ligne de journal du même lot), « Vu sur N factures », ajout depuis une facture', () => {
  const lire = async (s) => (await s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: true })).retenus;
  test('12 [A1] alias_client_ajouter avec origine « facture » : 400 demande_invalide, rien d\'écrit (la voie qui écrivait « depuis une facture » avec un nom du navigateur est fermée) ; sans origine ou « main » : inchangée', async () => {
    const { s, fs } = service();
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: ' Société  Exemple ', origine: 'facture' }), refuse(400, 'demande_invalide'));
    await assert.rejects(s.executer(ECRAN(JEROME), { action: ACTION_AJOUTER_ALIAS, nom: 'Société Exemple', origine: 'facture' }), refuse(400, 'demande_invalide'));
    assert.equal(fs.lots.length, 0);
    const r = await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: ' Société  Exemple ', origine: 'main' });
    assert.deepEqual(r, { ok: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'Société Exemple'] });
    assert.equal(fs.lots[0].length, 3, 'aucun document en plus');
    const j = fs.lots[0][1].donnees;
    assert.deepEqual([j.acteur, j.via, j.outil, j.nom, j.origine], [TITULAIRE, 'ecran', 'alias_client_ajouter', 'Société Exemple', 'main']);
    await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Sud' });
    assert.deepEqual((await lire(s)).map((x) => [x.nom, x.origine, x.retenu_le, x.par]), [['Société Exemple', 'main', new Date(MAINTENANT).toISOString(), TITULAIRE], ['Exemple Sud', 'main', new Date(MAINTENANT).toISOString(), TITULAIRE]], 'sans origine : saisi à la main');
  });
  test('B7.2 origine inconnue : 400 demande_invalide, rien d\'écrit ; un compte non titulaire est refusé (403) même depuis une facture', async () => {
    const { s, fs } = service();
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Sud', origine: 'robot' }), refuse(400, 'demande_invalide'));
    await assert.rejects(s.executer(ECRAN(AUTRE), { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Sud', origine: 'facture' }), refuse(403, 'alias_reserve'));
    await assert.rejects(s.executer({ voie: 'assistant', email: TITULAIRE }, { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Sud', origine: 'facture' }), refuse(403, 'voie_refusee'));
    assert.equal(fs.lots.length, 0);
  });
  test('B7.3 retirer et modifier suivent la date et l\'origine ; un nom d\'avant (sans date) reste sans date ; 12 [A1] le nom modifié est « saisi à la main », jamais la facture de l\'ancien', async () => {
    const { s, fs } = service();
    await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'Exemple Sud' });
    fs.docs.set('crm_audit/ancienne', { operationId: 'ancienne', date: new Date(MAINTENANT - 86_400_000), acteur: TITULAIRE, via: 'ecran', outil: ACTION_ACCEPTER_ALIAS, collection: 'reglages_maison', docId: 'ecran',
      statut: 'succes', champsModifies: ['identite_destinataire.alias'], nom: 'Exemple Ouest', origine: 'facture', facture_id: FACTURE_ID, avertissement: null });
    fs.ecran().identite_destinataire.alias.push('Exemple Ouest');
    await s.executer(ECRAN(), { action: ACTION_MODIFIER_ALIAS, ancien: 'Exemple Ouest', nom: 'Exemple Sud Est' });
    assert.equal(fs.lots.at(-1)[1].donnees.origine, 'main', 'la ligne de journal de la modification dit « main »');
    assert.deepEqual((await lire(s)).map((x) => [x.nom, x.origine, x.facture_id, x.retenu_le]).sort(), [['Exemple Sud Est', 'main', null, new Date(MAINTENANT).toISOString()], ['Exemple Sud', 'main', null, new Date(MAINTENANT).toISOString()]]);
    await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'Exemple Sud' });
    await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'Exemple Sud Est' });
    assert.deepEqual(await lire(s), []);
    await s.executer(ECRAN(), { action: ACTION_RETIRER_ALIAS, nom: 'STE EXEMPLE 04' });
    assert.deepEqual(await lire(s), []);
    await s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: 'STE EXEMPLE 04' });   // retiré puis remis : nouvelle date, saisi à la main
    assert.deepEqual((await lire(s)).map((x) => [x.nom, x.origine]), [['STE EXEMPLE 04', 'main']]);
  });
  test('B7.4 alias_client_lire avec details : retenus et « vus » comptés par la règle de l\'alias, dans la base de CET espace ; sans details : réponse d\'avant', async () => {
    const base = fausseBase({ destinataires: [
      { espace: ESPACE, nom: 'Ste Exemple 04', n: 3 }, { espace: ESPACE, nom: 'SARL STE EXEMPLE 04', n: 5 }, { espace: ESPACE, nom: 'exemple-manosque', n: 1 }, { espace: 'autre-espace', nom: 'STE EXEMPLE 04', n: 50 },
    ] });
    const { s } = service({ base });
    assert.deepEqual(await s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS }), { ok: true, peut_modifier: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'] });
    const r = await s.executer(ECRAN(AUTRE), { action: ACTION_LIRE_ALIAS, details: true });
    assert.deepEqual(r, { ok: true, peut_modifier: false, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'], retenus: [], vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1 } });
    assert.ok(base.lectureSeule(), 'lecture seule');
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: 'oui' }), refuse(400, 'demande_invalide'));
  });
  test('B7.5 base illisible : « vus » vaut null (l\'écran montre « – ⓘ »), jamais d\'erreur ; journal illisible : retenus null', async () => {
    const { s } = service({ base: fausseBase({ panne: true }) });
    const r = await s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: true });
    assert.deepEqual([r.ok, r.vus, r.retenus], [true, null, []]);
    assert.equal(await lireRetenus({ liste: async () => { throw new Error('UNAVAILABLE'); } }, ['STE EXEMPLE 04'], async () => true, { collection: 'reglages_maison', document: 'ecran' }), null, 'journal illisible : null (« – ⓘ »), jamais une liste vide qui ferait croire « Date non enregistrée »');
  });
  test('B7.6 rejouer le journal (pur) : lignes d\'autres champs, en échec ou d\'avant le 22/12 ignorées ; ordre des dates ; seulement les noms de la liste', () => {
    const j = (jour, outil, champs, statut = 'succes', champsModifies = ['identite_destinataire.alias']) => ({ date: new Date(Date.UTC(2026, 11, jour)), outil, statut, champsModifies, collection: 'reglages_maison', docId: 'ecran', acteur: TITULAIRE, ...champs });
    const lignes = [
      j(20, 'alias_client_retirer', { nom: 'Exemple B' }),
      j(10, 'alias_client_ajouter', { nom: 'Exemple B', origine: 'facture' }),
      j(11, 'alias_client_ajouter', { nom: 'Exemple A', origine: 'main' }),
      j(12, 'alias_client_ajouter', { nom: 'Exemple C', origine: 'facture' }, 'echec'),
      j(13, 'alias_client_ajouter', { nom: 'Exemple D', origine: 'facture' }, 'succes', ['autre.champ']),
      j(14, 'alias_client_ajouter', {}),
    ];
    const permis = { acteursPermis: new Set([TITULAIRE]), collection: 'reglages_maison', document: 'ecran' };
    assert.deepEqual(retenusDuJournal(lignes, ['Exemple A', 'Exemple B', 'Exemple C', 'Exemple D'], permis), [{ nom: 'Exemple A', retenu_le: '2026-12-11T00:00:00.000Z', origine: 'main', facture_id: null, par: TITULAIRE, avertissement: null }]);
    assert.deepEqual(retenusDuJournal(lignes, ['Exemple A']), [], 'sans liste des acteurs permis : aucune trace (jamais une trace non vérifiée)');
    assert.deepEqual(retenusDuJournal(lignes, [], permis), []);
    assert.deepEqual(retenusDuJournal(null, ['Exemple A']), []);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// A1 « Accepter ce nom » (22/12/2026, décision du propriétaire de 3 h 01) : la porte `alias_client_accepter` relit la facture, rejoue le contrôle avec l'identité relue à neuf
// et prend elle-même le nom, le risque et l'avertissement. Factures, noms et adresses INVENTÉS.
describe('A1 « Accepter ce nom » : alias_client_accepter (le serveur relit la facture)', () => {
  const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const BONNE = '2 rue des Essais 00000 Villetest';
  const FICHE_IDENTITE = { siren: '987654324', raison_sociale: 'Société Exemple SARL', adresse_ligne1: '2 rue des Essais', code_postal: '00000' };
  const facture = (n, destinataire, { fournisseur = { nom: 'MATERIAUX INVENTES', siret: null }, fiche = 'MATERIAUX INVENTES', extra = {} } = {}) => ({
    espace: ESPACE, id: ID(n), fournisseur: fiche, fournisseur_siren: null, extraction_erreur: null, extraction: { fournisseur, destinataire: { siren: null, siret: null, ...destinataire }, ...extra },
  });
  const FACTURES = [
    facture(1, { nom: 'ENTREPRISE EXEMPLE BÂTIMENT', adresse: BONNE }),                                                // orange, aucun risque : un clic
    facture(2, { nom: 'ENTREPRISE EXEMPLE BÂTIMENT', adresse: 'ZA de la rue Exemple 00000 Villexemple' }),              // adresse approchée (mot d'adresse) : avertissement « adresse »
    facture(3, { nom: 'MATERIAUX INVENTES', adresse: BONNE }),                                                         // nom du vendeur LU
    facture(4, { nom: 'NEGOCE INVENTE', adresse: BONNE }, { fiche: 'Negoce Inventé' }),                                // nom du fournisseur de la FICHE (corrigé à la main)
    facture(5, { nom: 'VENDEUR INVENTE', adresse: '9 chemin Inconnu 99999 Ailleurs' }, { fournisseur: { nom: 'Société Exemple SARL', siren: '987654324' }, fiche: null }), // inversion calculée
    facture(6, { nom: 'AUTRE SOCIETE INVENTEE', adresse: '9 chemin Inconnu 99999 Ailleurs' }),                          // rouge « Adressée à »
    facture(7, { nom: 'A & B EXEMPLE', adresse: BONNE }),                                                              // « & » refusé par la règle de saisie
    facture(8, { nom: `ENTREPRISE ${'X'.repeat(130)}`, adresse: BONNE }),                                              // plus de 120 caractères
    facture(9, { nom: 'MATERIAUX DU SUD', adresse: BONNE }),                                                           // fournisseur de la base
    facture(10, { nom: 'STE EXEMPLE 04', adresse: BONNE }),                                                            // déjà accepté : verte
    facture(11, { nom: 'ENTREPRISE EXEMPLE BÂTIMENT', adresse: BONNE }, { extra: { fournisseur_doute: 'fournisseur_nom_du_client' } }), // lecture marquée + adresse de la fiche
    // Relecture Fable de la PR 1309 (B1) : inversion calculée HORS du rouge (le vendeur lu est à l'adresse de Mon espace, ou dans la même ville) : orange, mais jamais acceptable.
    facture(12, { nom: 'VENDEUR INVENTE', adresse: BONNE }, { fournisseur: { nom: 'Société Exemple SARL', siren: '987654324' }, fiche: null }),
    facture(13, { nom: 'VENDEUR INVENTE', adresse: 'ZA de la rue Exemple 00000 Villexemple' }, { fournisseur: { nom: 'Société Exemple SARL', siren: '987654324' }, fiche: null }),
    // Relecture Fable de la PR 1309 (C2) : le nom du vendeur écrit en lettres « pleine largeur » (U+FF21…) : refusé par la règle de saisie, jamais rangé.
    facture(14, { nom: '\uFF2D\uFF21\uFF34\uFF25\uFF32\uFF29\uFF21\uFF35\uFF38 INVENTES', adresse: '9 chemin Inconnu 99999 Ailleurs' }),
  ];
  const monter = (o = {}) => {
    const fs = o.fs ?? fauxFirestore();
    if (o.identite !== null) fs.docs.set('reglages_maison/identite', structuredClone(o.identite ?? FICHE_IDENTITE));
    const base = o.base ?? fausseBase({ factures: FACTURES, fournisseurs: [{ espace: ESPACE, nom: 'Matériaux du Sud' }] });
    return service({ fs, base, titulaires: o.titulaires ?? [TITULAIRE] });
  };
  const accepter = (s, n, autre = {}, qui = TITULAIRE) => s.executer(ECRAN(qui), { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: ID(n), ...autre });

  test('10 [A1] la porte lit la facture, rejoue le contrôle et prend elle-même le nom ; liste et ligne de journal dans le MÊME lot (type, valeur, origine, facture, avertissement, risques, qui, par où)', async () => {
    const { s, fs, base, evenements } = monter();
    const r = await accepter(s, 1);
    assert.deepEqual(r, { ok: true, alias: ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'ENTREPRISE EXEMPLE BÂTIMENT'] });
    assert.equal(fs.lots.length, 1);
    assert.equal(fs.lots[0].length, 3, 'la liste, la ligne de journal et sa copie : rien d\'autre');
    const j = fs.lots[0][1].donnees;
    assert.deepEqual([j.acteur, j.via, j.outil, j.collection, j.docId, j.type, j.valeur, j.nom, j.origine, j.facture_id, j.avertissement, j.risques],
      [TITULAIRE, 'ecran', 'alias_client_accepter', 'reglages_maison', 'ecran', 'destinataire_nom', 'ENTREPRISE EXEMPLE BÂTIMENT', 'ENTREPRISE EXEMPLE BÂTIMENT', 'facture', ID(1), null, []]);
    assert.ok(j.date instanceof Date);
    assert.ok(base.lectureSeule(), 'la base est lue en lecture seule');
    assert.ok(base.journal.every((x) => !/^\s*(insert|update|delete)/i.test(x.sql)));
    assert.ok(evenements.every((e) => !/ENTREPRISE|exemple\.test/i.test(JSON.stringify(e))), 'le journal du serveur ne reçoit ni le nom ni l\'e-mail');
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: ID(1), nom: 'NOM GLISSE PAR LE NAVIGATEUR' }), refuse(400, 'demande_invalide'), 'un nom glissé dans la demande : clé inconnue');
  });
  test('10 [A1] facture introuvable (404), base illisible (503), identité illisible (503) : rien d\'écrit', async () => {
    const a = monter();
    await assert.rejects(accepter(a.s, 99), refuse(404, 'alias_facture_introuvable'));
    const b = monter({ base: fausseBase({ panne: true }) });
    await assert.rejects(accepter(b.s, 1), refuse(503, 'alias_verification_impossible'));
    const c = monter({ fs: fauxFirestore(FICHE_ECRAN(), { panneLecture: true }) });
    await assert.rejects(accepter(c.s, 1), refuse(503, 'alias_verification_impossible'));
    const autreEspace = monter({ base: fausseBase({ factures: FACTURES.map((f) => ({ ...f, espace: 'autre-espace' })) }) });
    await assert.rejects(accepter(autreEspace.s, 1), refuse(404, 'alias_facture_introuvable'), 'la facture d\'un autre espace n\'est jamais lue');
    assert.equal(a.fs.lots.length + b.fs.lots.length + c.fs.lots.length + autreEspace.fs.lots.length, 0);
  });
  test('11 [A1] nom du vendeur (lu, de la fiche) et inversion calculée : refusés par le serveur, rien d\'écrit', async () => {
    const { s, fs } = monter();
    for (const n of [3, 4, 5]) await assert.rejects(accepter(s, n, {}), refuse(400, 'alias_vendeur'), `facture ${n}`);
    for (const n of [3, 4, 5]) await assert.rejects(accepter(s, n, { avertissement: 'rouge' }), refuse(400, 'alias_vendeur'), `facture ${n}, même avec un avertissement`);
    assert.equal(fs.lots.length, 0);
    assert.equal(texteAlias('alias_vendeur'), 'Ce nom est celui du fournisseur de la facture : impossible de l’accepter.');
  });
  test('11 bis [A1] relecture Fable B1 : inversion calculée sur une facture ORANGE (adresse exacte ou même ville) : 400 alias_vendeur, avec ou sans avertissement, rien d\'écrit', async () => {
    const { s, fs } = monter();
    for (const n of [12, 13]) {
      for (const autre of [{}, { avertissement: 'adresse' }, { avertissement: 'rouge' }]) await assert.rejects(accepter(s, n, autre), refuse(400, 'alias_vendeur'), `facture ${n} ${JSON.stringify(autre)}`);
    }
    assert.equal(fs.lots.length, 0);
  });
  test('11 ter [A1] relecture Fable C2 : un nom en lettres « pleine largeur » (qui contournait le contrôle du vendeur) : 400 alias_caracteres, à l\'ajout comme à l\'acceptation', async () => {
    const { s, fs } = monter();
    for (const autre of [{}, { avertissement: 'rouge' }]) await assert.rejects(accepter(s, 14, autre), refuse(400, 'alias_caracteres'), JSON.stringify(autre));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_AJOUTER_ALIAS, nom: '\uFF2D\uFF21\uFF34\uFF25\uFF32\uFF29\uFF21\uFF35\uFF38 INVENTES' }), refuse(400, 'alias_caracteres'));
    assert.equal(fs.lots.length, 0);
  });
  test('11 [A1] fournisseur de la base, règle de saisie (« & », plus de 120 caractères), facture déjà verte (409) : refusés, rien d\'écrit', async () => {
    const { s, fs } = monter();
    await assert.rejects(accepter(s, 9), refuse(400, 'alias_fournisseur'));
    await assert.rejects(accepter(s, 7), refuse(400, 'alias_caracteres'));
    await assert.rejects(accepter(s, 8), refuse(400, 'alias_trop_long'));
    await assert.rejects(accepter(s, 10), refuse(409, 'alias_rien_a_accepter'));
    assert.equal(fs.lots.length, 0);
    assert.equal(texteAlias('alias_rien_a_accepter'), 'Ce nom est déjà accepté : recharge la page.');
    assert.equal(texteAlias('alias_facture_introuvable'), 'Cette facture est introuvable : recharge la page.');
  });
  test('11 [A1] avertissement attendu mais absent, ou différent de celui calculé : 409 ; le bon avertissement : accepté et gardé dans la trace avec la liste des risques', async () => {
    const { s, fs } = monter();
    await assert.rejects(accepter(s, 2), refuse(409, 'alias_avertissement_different'), 'absent');
    await assert.rejects(accepter(s, 2, { avertissement: 'rouge' }), refuse(409, 'alias_avertissement_different'), 'différent');
    await assert.rejects(accepter(s, 1, { avertissement: 'adresse' }), refuse(409, 'alias_avertissement_different'), 'un avertissement pour un nom sans risque');
    await assert.rejects(accepter(s, 2, { avertissement: 'inconnu' }), refuse(400, 'demande_invalide'), 'un avertissement qui n\'existe pas');
    assert.equal(fs.lots.length, 0);
    await accepter(s, 2, { avertissement: 'adresse' });
    const j = fs.lots[0][1].donnees;
    assert.deepEqual([j.avertissement, j.risques, j.facture_id], ['adresse', ['adresse'], ID(2)]);
    assert.equal(texteAlias('alias_avertissement_different'), 'La facture a changé : relis l’avertissement avant d’accepter.');
  });
  test('11 [A1] lecture marquée ET adresse de la fiche : avertissement « marque » (le premier de l\'ordre) ; rouge : avertissement « rouge »', async () => {
    const { s, fs } = monter();
    await assert.rejects(accepter(s, 11), refuse(409, 'alias_avertissement_different'));
    await accepter(s, 11, { avertissement: 'marque' });
    assert.deepEqual(fs.lots[0][1].donnees.risques, ['marque']);
    const b = monter();
    await accepter(b.s, 6, { avertissement: 'rouge' });
    assert.deepEqual([b.fs.lots[0][1].donnees.avertissement, b.fs.lots[0][1].donnees.risques], ['rouge', ['rouge']]);
  });
  test('11 [A1] droits : compte non titulaire 403 AVANT tout contenu (même mal formé) ; voie autre que l\'écran, compte du propriétaire compris : 403 ; essai à blanc 400 ; facture_id qui n\'est pas un identifiant : 400', async () => {
    const { s, fs, base } = monter();
    await assert.rejects(s.executer(ECRAN(AUTRE), { action: ACTION_ACCEPTER_ALIAS, type: 'adresse', facture_id: 'pas-un-id', nom: 'X' }), refuse(403, 'alias_reserve'));
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt', 'n8n', 'robot_copie']) {
      await assert.rejects(s.executer({ voie, email: JEROME }, { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: ID(1) }), refuse(403, 'voie_refusee'), voie);
    }
    await assert.rejects(s.executer({ ...ECRAN(), aBlanc: true }, { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: ID(1) }), refuse(400, 'demande_invalide'));
    for (const id of ['pas-un-id', 12, null, '']) await assert.rejects(s.executer(ECRAN(), { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: id }), refuse(400, 'demande_invalide'), String(id));
    await assert.rejects(s.executer(ECRAN(), { action: ACTION_ACCEPTER_ALIAS, type: 'adresse', facture_id: ID(1) }), refuse(400, 'demande_invalide'), 'adresse : PR A2');
    assert.equal(fs.lots.length + base.ouvertures(), 0);
    const j = monter();
    await accepter(j.s, 1, {}, JEROME);
    assert.equal(j.fs.lots.length, 1, 'le compte du propriétaire peut accepter à l\'écran');
  });
  test('10 [A1] l\'identité est relue À NEUF : un nom accepté entre-temps (fiche changée) rend la facture verte : 409 « déjà accepté »', async () => {
    const { s, fs } = monter();
    fs.ecran().identite_destinataire.alias.push('ENTREPRISE EXEMPLE BÂTIMENT');
    await assert.rejects(accepter(s, 1), refuse(409, 'alias_rien_a_accepter'));
    assert.equal(fs.lots.length, 0);
  });
  test('10 [A1] numéros corrigés à la main appliqués comme l\'assistant (avecSirenAffiche) : un SIREN de fournisseur corrigé change la lecture inversée', async () => {
    // La lecture a rangé l'entreprise comme fournisseur ; la personne a corrigé le SIREN du fournisseur : le bloc n'est plus reconnu comme l'entreprise par son numéro.
    const f = facture(20, { nom: 'VENDEUR INVENTE', adresse: '9 chemin Inconnu 99999 Ailleurs' }, { fournisseur: { nom: 'Fournisseur Inventé', siren: '987654324' }, fiche: null });
    const sans = monter({ base: fausseBase({ factures: [f] }) });
    await assert.rejects(accepter(sans.s, 20), refuse(400, 'alias_vendeur'), 'sans correction : inversion calculée');
    const avec = monter({ base: fausseBase({ factures: [f], corrections: [{ espace: ESPACE, facture_id: ID(20), fournisseur_siren_affiche: '900000019', fournisseur_siret_affiche: null, siren_saisi_a_la_main: true }] }) });
    await avec.s.executer(ECRAN(), { action: ACTION_ACCEPTER_ALIAS, type: 'nom', facture_id: ID(20), avertissement: 'rouge' });
    assert.equal(avec.fs.lots.length, 1, 'SIREN corrigé : plus d\'inversion, le rouge se passe avec son avertissement');
  });
  test('13 [A1] le rejeu du journal ne garde que les lignes d\'un compte qui a le droit d\'accepter, sur reglages_maison/ecran ; titulaires illisibles : retenus nul', async () => {
    const { s, fs } = monter();
    await accepter(s, 2, { avertissement: 'adresse' });
    const ligne = (id, extra) => fs.docs.set(`crm_audit/${id}`, { operationId: id, date: new Date(MAINTENANT + 60_000), via: 'ecran', outil: ACTION_ACCEPTER_ALIAS, collection: 'reglages_maison', docId: 'ecran',
      statut: 'succes', champsModifies: ['identite_destinataire.alias'], nom: 'ENTREPRISE EXEMPLE BÂTIMENT', origine: 'facture', facture_id: ID(9), avertissement: null, acteur: AUTRE, ...extra });
    ligne('faux1', {});                                                    // fabriquée par un compte autorisé non titulaire (permis par firestore.rules, à son nom)
    ligne('faux2', { acteur: TITULAIRE, collection: 'autre' });            // autre collection
    ligne('faux3', { acteur: TITULAIRE, docId: 'identite' });              // autre document
    const r = await s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: true });
    const t = r.retenus.find((x) => x.nom === 'ENTREPRISE EXEMPLE BÂTIMENT');
    assert.deepEqual([t.origine, t.facture_id, t.facture_existe, t.par, t.avertissement, t.retenu_le], ['facture', ID(2), true, TITULAIRE, 'adresse', new Date(MAINTENANT).toISOString()], 'les lignes fabriquées ne changent rien');
    const illisible = monter({ fs, titulaires: async () => { throw new Error('illisible'); } });
    assert.equal((await illisible.s.executer(ECRAN(JEROME), { action: ACTION_LIRE_ALIAS, details: true })).retenus, null, 'titulaires illisibles : « – ⓘ », jamais une trace non vérifiée');
  });
  test('13 [A1] details : facture d\'origine supprimée (facture_existe faux) ; base illisible (null) ; nom accepté avant la PR (sans facture_id) relu', async () => {
    const { s, fs } = monter();
    await accepter(s, 1);
    fs.docs.set('crm_audit/avant', { operationId: 'avant', date: new Date(MAINTENANT - 86_400_000), via: 'ecran', outil: ACTION_AJOUTER_ALIAS, collection: 'reglages_maison', docId: 'ecran',
      statut: 'succes', champsModifies: ['identite_destinataire.alias'], nom: 'EXEMPLE MANOSQUE', origine: 'facture', acteur: TITULAIRE });
    const supprimee = monter({ fs, base: fausseBase({ factures: [] }) });
    const r = await supprimee.s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: true });
    const par = Object.fromEntries(r.retenus.map((x) => [x.nom, x]));
    assert.equal(par['ENTREPRISE EXEMPLE BÂTIMENT'].facture_existe, false);
    assert.deepEqual([par['EXEMPLE MANOSQUE'].origine, par['EXEMPLE MANOSQUE'].facture_id], ['facture', null], 'ligne d\'avant la PR : « depuis une facture », facture non enregistrée');
    const panne = monter({ fs, base: fausseBase({ panne: true }) });
    assert.equal((await panne.s.executer(ECRAN(), { action: ACTION_LIRE_ALIAS, details: true })).retenus.find((x) => x.facture_id).facture_existe, null);
  });
});
