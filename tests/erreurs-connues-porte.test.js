// PR R-B2 (migration 092) : le REGISTRE DES ERREURS CONNUES côté serveur (functions/src/base/erreurs-connues.js) : les six portes `erreurs_*`, leurs droits (Jérôme SEUL), les cycles, l'alerte,
// les cas « donnée manquante ». Faux PostgreSQL en mémoire, aucun réseau ; une requête inattendue LÈVE une erreur. Données INVENTÉES (exemple.test). Les critères de la base (RBS1 à RBS13) sont dans
// outils/base/tests/92_erreurs_connues.sql. Chaque test commence par le numéro du critère du brief R-B2 (RBJ1 à RBJ11).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { creerServiceErreurs, ACTIONS_ERREURS, ACTION_LIRE, ACTION_CREER, ACTION_RATTACHER, ACTION_NOTER_CORRECTIF, ACTION_CLASSER, ACTION_ROUVRIR, ACTION_PRENDRE_EN_COMPTE } from '../functions/src/base/erreurs-connues.js';
import { construireCycles } from '../functions/src/base/erreurs-connues-cycles.js';
import * as SQL from '../functions/src/base/erreurs-connues-sql.js';
import { DECLARATIONS, SQL_NOMS_FOURNISSEURS } from '../functions/src/base/ecarts-lecture-declarations.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const PROPRIETAIRE = 'proprietaire@exemple.test';   // le compte « réservé » de ces essais (la liste injectée remplace COMPTES_BASE)
const EDITEUR = 'editeur@exemple.test';
const LECTEUR = 'lecteur@exemple.test';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ECART = '44444444-4444-4444-8444-444444444444';
const FOURNISSEUR = '33333333-3333-4333-8333-333333333333';
const ECRAN = { voie: 'navigateur', email: PROPRIETAIRE };
const MAINTENANT = Date.UTC(2026, 11, 15, 11, 0, 0);
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|editeur|lecteur|proprietaire|\bpg\b|relation/i.test(String(e.message));

const DECL_FICTIVE = Object.freeze({
  ...DECLARATIONS,
  courrier_essai: Object.freeze({ historique: 'propre', objet_type: 'document', champs: Object.freeze(['titre', 'date']), libelles_champs: Object.freeze({ titre: 'Titre', date: 'Date' }) }),
});

/** Une ligne de la vue d'état (valeurs par défaut : une erreur ouverte, jamais corrigée). */
const ligne = (sur = {}) => ({
  erreur_id: ID1, numero: 1, libelle: 'Montant TTC lu de travers', type_lecture: 'facture_achat', champ: 'montant_ttc', entite_id: null, detectee_le: '2026-12-02', statut: 'ouverte', cycle_courant: 1,
  nb_cas: 0, nb_cas_apres_correctif: 0, nb_recidives: 0, derniere_reapparition_le: null, premiere_lecture_apres_correctif: null, correctif_ordre: null, correctif_type: null, correctif_ref: null,
  correctif_description: null, mis_en_ligne_le: null, correctif_note_par: null, correctif_note_le: null, classee_le: null, ...sur,
});

/**
 * Faux `pg` : l'état des erreurs est fixé par l'essai (et peut changer après un geste, par `apres`). Une requête inattendue LÈVE une erreur.
 * `erreurSur` : un morceau de SQL dont la requête échoue avec `erreur`.
 */
function fausseBase({ installe = true, suivi = false, rallumage, etats = [ligne()], gestes = [], cas = [], precedente = null, courant = null, noms = [], constat = false, apres = [], apres_ = () => {}, erreurSur = null, erreur = null } = {}) {
  const journal = [];
  const ecrits = { erreurs: [], gestes: [], rattachements: [], constats: [] };
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (erreurSur && sql.includes(erreurSur)) throw erreur ?? Object.assign(new Error('détail interne editeur@exemple.test mdp-essai'), { code: '57P01' });
      // `suivi` : la migration 107 est installée (R-C1) ; `rallumage` (R-C1 bis) : la colonne rallumage_installe de 116 (absente si l'option n'est pas donnée, comme une base d'avant).
      if (sql === SQL.SQL_INSTALLE) return { rows: [{ ...(suivi ? { installe, suivi_installe: true } : { installe }), ...(rallumage === undefined ? {} : { rallumage_installe: rallumage }) }] };
      if (sql === SQL.SQL_VERROU) return { rows: [{}] };
      if (sql === SQL.SQL_ID_PAR_NUMERO) { const e = etats.find((x) => x.numero === valeurs[0]); return { rows: e ? [{ erreur_id: e.erreur_id }] : [] }; }
      if (sql === SQL.SQL_ETAT_TOUS) return { rows: etats };
      if (sql === SQL.SQL_ETAT_PAR_NUMERO) return { rows: etats.filter((x) => x.numero === valeurs[0]) };
      if (sql === SQL.SQL_ETAT_PAR_ID) return { rows: etats.filter((x) => x.erreur_id === valeurs[0]) };
      if (sql === SQL.SQL_ALERTE) return { rows: etats.filter((x) => x.statut === 'reapparue').map((x) => ({ numero: x.numero })) };
      // R-C1 (107) : les mêmes lectures, jointes à la vue des prises en compte (une ligne d'état porte alors `prise_en_compte_le`).
      if (suivi && sql === SQL.SQL_ETAT_TOUS_SUIVI) return { rows: etats };
      if (suivi && sql === SQL.SQL_ETAT_PAR_NUMERO_SUIVI) return { rows: etats.filter((x) => x.numero === valeurs[0]) };
      if (suivi && sql === SQL.SQL_ETAT_PAR_ID_SUIVI) return { rows: etats.filter((x) => x.erreur_id === valeurs[0]) };
      // R-C1 bis (116) : les mêmes lectures, jointes en plus à la vue du rallumage (une ligne porte alors seuil, nb_cas_depuis, rallumee, rallumage_*).
      if (rallumage === true && sql === SQL.SQL_ETAT_TOUS_RALLUMAGE) return { rows: etats };
      if (rallumage === true && sql === SQL.SQL_ETAT_PAR_NUMERO_RALLUMAGE) return { rows: etats.filter((x) => x.numero === valeurs[0]) };
      if (rallumage === true && sql === SQL.SQL_ETAT_PAR_ID_RALLUMAGE) return { rows: etats.filter((x) => x.erreur_id === valeurs[0]) };
      if (suivi && sql === SQL.SQL_ALERTE_SUIVI) return { rows: etats.filter((x) => x.statut === 'reapparue' && !x.prise_en_compte_le).map((x) => ({ numero: x.numero })) };
      const detail = (x) => ({ numero: x.numero, libelle: x.libelle, mis_en_ligne_le: x.mis_en_ligne_le, nb_cas_apres_correctif: x.nb_cas_apres_correctif });
      if (sql === SQL.SQL_ALERTE_DETAIL) return { rows: etats.filter((x) => x.statut === 'reapparue').map(detail) };
      if (suivi && sql === SQL.SQL_ALERTE_DETAIL_SUIVI) return { rows: etats.filter((x) => x.statut === 'reapparue' && !x.prise_en_compte_le).map(detail) };
      if (sql === SQL.SQL_GESTES) return { rows: gestes };
      if (sql === SQL.SQL_CAS) return { rows: cas };
      if (sql === SQL.SQL_DATE_PRECEDENTE) return { rows: [{ precedente }] };
      if (sql === SQL.SQL_CAS_APRES) return { rows: apres };
      if (sql === SQL.SQL_RATTACHEMENT_COURANT) return { rows: courant ? [courant] : [] };
      if (sql === SQL_NOMS_FOURNISSEURS) return { rows: noms };
      if (sql === SQL.SQL_AJOUT_ERREUR) { ecrits.erreurs.push(valeurs); return { rows: [{ erreur_id: ID2, numero: etats.length + 1 }] }; }
      if (sql === SQL.SQL_AJOUT_GESTE) { ecrits.gestes.push(valeurs); apres_('geste', valeurs, etats); return { rows: [] }; }
      if (sql === SQL.SQL_AJOUT_RATTACHEMENT) { ecrits.rattachements.push(valeurs); apres_('rattachement', valeurs, etats); return { rows: [] }; }
      if (sql === SQL.SQL_CONSTATER) { ecrits.constats.push(valeurs[0]); return { rows: [{ ecrit: constat }] }; }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const sqls = () => journal.map((j) => j.sql);
  return { ouvrir, journal, ecrits, sqls, ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length };
}
function service({ base = fausseBase(), configuration = async () => CONFIG, declarations = DECL_FICTIVE, comptesJerome = [PROPRIETAIRE] } = {}) {
  const evenements = [];
  const lectures = { n: 0 };
  const s = creerServiceErreurs({ lireConfiguration: async () => { lectures.n += 1; return configuration(); }, ouvrirConnexion: base.ouvrir, comptesJerome, journal: (e) => evenements.push(e), maintenant: () => MAINTENANT, declarations });
  return { s, base, evenements, lectures };
}
/** Une erreur corrigée (correctif en vigueur) : permet tous les gestes, rouvrir compris. */
const corrigee = () => ({ etats: [ligne({ statut: 'corrigee', correctif_ordre: '3', correctif_type: 'code', correctif_description: 'x', mis_en_ligne_le: '2026-12-05' })] });
/** R-C1 : de quoi faire passer CHACUNE des sept actions (107 installée ; l'erreur 2 est ouverte : on peut la prendre en compte). */
const pourTous = () => ({ suivi: true, etats: [...corrigee().etats, ligne({ erreur_id: ID2, numero: 2, libelle: 'Montant HT lu de travers', champ: 'montant_ht' })] });
const DEMANDES_VALIDES = {
  [ACTION_LIRE]: { vue: 'liste' }, [ACTION_CREER]: { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'Essai' }, [ACTION_RATTACHER]: { numero: 1, source_ecart: 'ecarts_lecture', ecart_id: ECART },
  [ACTION_NOTER_CORRECTIF]: { numero: 1, correctif_type: 'code', description: 'Essai', mis_en_ligne_le: '2026-12-10' }, [ACTION_CLASSER]: { numero: 1 }, [ACTION_ROUVRIR]: { numero: 1 },
  [ACTION_PRENDRE_EN_COMPTE]: { numero: 2 },
};
const METHODE = { [ACTION_LIRE]: 'lire', [ACTION_CREER]: 'creer', [ACTION_RATTACHER]: 'rattacher', [ACTION_NOTER_CORRECTIF]: 'noterCorrectif', [ACTION_CLASSER]: 'classerSansSuite', [ACTION_ROUVRIR]: 'rouvrir', [ACTION_PRENDRE_EN_COMPTE]: 'prendreEnCompte' };

describe('RBJ1 Jérôme seul, identité d\'abord', () => {
  const QUATRE_CAS = {
    'éditeur d\'un client (écran)': { voie: 'navigateur', email: EDITEUR }, 'lecteur (écran)': { voie: 'navigateur', email: LECTEUR },
    'jeton de bot sans adresse': { voie: 'assistant', profil: 'complet' }, 'assistant d\'un client': { voie: 'assistant_claude', utilisateur: EDITEUR, profil: 'complet' },
    'assistant d\'un client (ChatGPT)': { voie: 'assistant_chatgpt', utilisateur: LECTEUR, profil: 'complet' }, 'voie inconnue': { voie: 'inconnue', email: PROPRIETAIRE },
  };
  test('RBJ1 pour CHACUNE des six actions : 403 voie_refusee pour les quatre cas, même avec une clé inconnue ou une demande invalide, avant la configuration et la base', async () => {
    for (const [nom, appelant] of Object.entries(QUATRE_CAS)) {
      for (const action of ACTIONS_ERREURS) {
        for (const demande of [DEMANDES_VALIDES[action], { ...DEMANDES_VALIDES[action], intrus: 1 }, {}, { numero: 'x', type_lecture: 'inconnu' }]) {
          const p = service();
          await assert.rejects(p.s.executer(appelant, { action, ...demande }), refuse(403, 'voie_refusee'), `${nom} ${action}`);
          assert.equal(p.base.journal.length, 0, `${nom} ${action} : la base ne reçoit aucune requête`);
          assert.equal(p.lectures.n, 0, `${nom} ${action} : la configuration n'est pas lue`);
        }
        const q = service();
        await assert.rejects(q.s[METHODE[action]](appelant, { ...DEMANDES_VALIDES[action], intrus: 1 }), refuse(403, 'voie_refusee'), `${nom} ${action} (méthode)`);
        assert.equal(q.base.journal.length, 0);
      }
    }
    const p = service();
    for (const demande of [null, 'texte', [], { action: 'erreurs_autre' }]) await assert.rejects(p.s.executer(QUATRE_CAS['lecteur (écran)'], demande), refuse(403, 'voie_refusee'));
    await assert.rejects(p.s.executer({ ...QUATRE_CAS['lecteur (écran)'], aBlanc: true }, { action: ACTION_LIRE }), refuse(403, 'voie_refusee'));
  });
  test('RBJ1 Jérôme à l\'écran : permis (casse ignorée) ; n8n refusé avant la base ; liste réservée illisible ou vide : tous refusés', async () => {
    const p = service({ base: fausseBase(pourTous()) });
    for (const action of ACTIONS_ERREURS) assert.equal((await p.s.executer({ voie: 'navigateur', email: 'Proprietaire@Exemple.TEST' }, { action, ...DEMANDES_VALIDES[action] })).ok, true, action);
    for (const action of ACTIONS_ERREURS) {
      const n = service();
      await assert.rejects(n.s.executer({ voie: 'n8n', email: PROPRIETAIRE }, { action, ...DEMANDES_VALIDES[action] }), refuse(403, 'voie_refusee'));
      assert.equal(n.base.journal.length, 0);
    }
    for (const comptesJerome of [[], async () => { throw new Error('liste illisible'); }, async () => 'pas une liste']) {
      const q = service({ comptesJerome });
      await assert.rejects(q.s.executer(ECRAN, { action: ACTION_LIRE }), refuse(403, 'voie_refusee'));
      assert.equal(q.base.journal.length, 0);
    }
  });
  test('RBJ1 par assistant : la lecture est permise à tous les profils, l\'écriture est refusée au profil lecture et sans profil (profil_insuffisant) ; permise à ecriture et complet', async () => {
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      for (const profil of ['lecture', 'ecriture', 'complet', undefined]) {
        const p = service();
        assert.equal((await p.s.lire({ voie, utilisateur: PROPRIETAIRE, profil }, {})).installe, true);
        for (const action of ACTIONS_ERREURS.filter((a) => a !== ACTION_LIRE)) {
          const q = service({ base: fausseBase(pourTous()) });
          const appel = q.s.executer({ voie, utilisateur: PROPRIETAIRE, profil }, { action, ...DEMANDES_VALIDES[action] });
          if (profil === 'ecriture' || profil === 'complet') assert.equal((await appel).ok, true, `${voie} ${profil} ${action}`);
          else { await assert.rejects(appel, refuse(403, 'profil_insuffisant'), `${voie} ${profil} ${action}`); assert.equal(q.base.journal.length, 0); }
        }
      }
    }
  });
});

describe('RBJ2 validation des six portes (après l\'identité)', () => {
  test('RBJ2 clés inconnues, arguments inutiles, fiche sans numéro, caractère nul, essai à blanc : 400, base jamais ouverte', async () => {
    const mauvais = [
      [ACTION_LIRE, { intrus: 1 }], [ACTION_LIRE, { vue: 'liste', numero: 1 }], [ACTION_LIRE, { vue: 'fiche' }], [ACTION_LIRE, { vue: 'fiche', numero: 1, champ: 'montant_ttc' }], [ACTION_LIRE, { vue: 'fiche', numero: 1, statut: 'ouverte' }],
      [ACTION_LIRE, { vue: 'fiche', numero: 1, limite: 5 }], [ACTION_LIRE, { vue: 'carte' }], [ACTION_LIRE, { statut: 'perdue' }], [ACTION_LIRE, { limite: 0 }], [ACTION_LIRE, { limite: 201 }],       [ACTION_LIRE, { type_lecture: 'facture_achat', champ: 'inconnu' }], [ACTION_LIRE, { vue: 'fiche', numero: 0 }], [ACTION_LIRE, { vue: 'fiche', numero: 1.5 }],
      [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'inconnu', libelle: 'x' }], [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: '' }],
      [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x'.repeat(201) }], [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: ' x' }],
      [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'a\u0000b' }], [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x', entite_id: '' }],
      [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x', detectee_le: '2026-02-31' }], [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x', detectee_le: '2026-12-16' }],
      [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x', detectee_le: '2019-12-31' }], [ACTION_CREER, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'x', detectee_le: 'hier' }],
      [ACTION_RATTACHER, { numero: 1, source_ecart: 'courrier', ecart_id: ECART }], [ACTION_RATTACHER, { numero: 1, source_ecart: 'ecarts_lecture', ecart_id: 'abc' }], [ACTION_RATTACHER, { numero: 1, source_ecart: 'ecarts_lecture', ecart_id: ECART, retirer: 'oui' }],
      [ACTION_RATTACHER, { source_ecart: 'ecarts_lecture', ecart_id: ECART }],
      [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'magie', description: 'x' }], [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code' }], [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code', description: 'x'.repeat(301) }],
      [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code', description: 'x', correctif_ref: 'y'.repeat(81) }], [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code', description: 'x', mis_en_ligne_le: '2026-12-16' }],
      [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code', description: 'x', mis_en_ligne_le: '2026-13-01' }], [ACTION_NOTER_CORRECTIF, { numero: 1, correctif_type: 'code', description: 'x\u0000' }],
      [ACTION_CLASSER, { numero: 1, description: '' }], [ACTION_ROUVRIR, { numero: '1' }], [ACTION_ROUVRIR, {}],
    ];
    for (const [action, demande] of mauvais) {
      const p = service();
      await assert.rejects(p.s.executer(ECRAN, { action, ...demande }), refuse(400, 'demande_invalide'), `${action} ${JSON.stringify(demande)}`);
      assert.equal(p.base.ouvertures(), 0, `${action} ${JSON.stringify(demande)}`);
    }
    const p = service();
    await assert.rejects(p.s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_LIRE }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(ECRAN, null), refuse(400, 'demande_invalide'));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('RBJ2 type non déclaré : 404 ; numéro inconnu : 404 ; états impossibles : 409 ; « déjà fait » : inchange sans écriture', async () => {
    const p = service();
    await assert.rejects(p.s.creer(ECRAN, { type_lecture: 'inconnu', champ: 'x', libelle: 'x' }), refuse(404, 'module_non_declare'));
    await assert.rejects(p.s.lire(ECRAN, { type_lecture: 'inconnu' }), refuse(404, 'module_non_declare'));
    for (const action of [ACTION_RATTACHER, ACTION_NOTER_CORRECTIF, ACTION_CLASSER, ACTION_ROUVRIR]) {
      await assert.rejects(p.s.executer(ECRAN, { action, ...DEMANDES_VALIDES[action], numero: 99 }), refuse(404, 'erreur_introuvable'), action);
    }
    await assert.rejects(p.s.executer(ECRAN, { action: ACTION_LIRE, vue: 'fiche', numero: 99 }), refuse(404, 'erreur_introuvable'));
    assert.equal(p.base.ecrits.gestes.length + p.base.ecrits.rattachements.length, 0);
    const classee = service({ base: fausseBase({ etats: [ligne({ statut: 'classee_sans_suite' })] }) });
    await assert.rejects(classee.s.noterCorrectif(ECRAN, DEMANDES_VALIDES[ACTION_NOTER_CORRECTIF]), refuse(409, 'erreur_classee'));
    const deja = await classee.s.classerSansSuite(ECRAN, { numero: 1 });
    assert.equal(deja.inchange, true);
    assert.equal(classee.base.ecrits.gestes.length, 0);
    const rien = service();
    await assert.rejects(rien.s.rouvrir(ECRAN, { numero: 1 }), refuse(409, 'erreur_rien_a_rouvrir'));
    const seul = service({ base: fausseBase({ courant: { erreur_id: ID1, retire: false } }) });
    assert.equal((await seul.s.rattacher(ECRAN, DEMANDES_VALIDES[ACTION_RATTACHER])).inchange, true);
    assert.equal(seul.base.ecrits.rattachements.length, 0);
    const retire = service({ base: fausseBase({ courant: { erreur_id: ID2, retire: false } }) });
    await assert.rejects(retire.s.rattacher(ECRAN, { ...DEMANDES_VALIDES[ACTION_RATTACHER], retirer: true }), refuse(409, 'rattachement_rien_a_retirer'));
  });
  test('RBJ2 la liste est coupée : tronquee ; les refus de la base sont traduits (jamais le texte de pg)', async () => {
    const etats = [ligne({ numero: 1 }), ligne({ numero: 2, erreur_id: ID2 }), ligne({ numero: 3, erreur_id: '55555555-5555-4555-8555-555555555555' })];
    const p = service({ base: fausseBase({ etats }) });
    const r = await p.s.lire(ECRAN, { limite: 2 });
    assert.deepEqual([r.erreurs.length, r.tronquee], [2, true]);
    assert.equal((await p.s.lire(ECRAN, {})).tronquee, false);
    const cas = [
      ['erreur_voie_refusee', 403, 'voie_refusee'], ['erreur_personne_obligatoire', 403, 'voie_refusee'], ['erreur_classee', 409, 'erreur_classee'], ['erreur_date_anterieure', 409, 'erreur_date_anterieure'],
      ['erreur_deja_classee', 409, 'erreur_deja_classee'], ['erreur_rien_a_rouvrir', 409, 'erreur_rien_a_rouvrir'], ['rattachement_ecart_introuvable', 404, 'rattachement_ecart_introuvable'],
      ['rattachement_type_champ_different', 409, 'rattachement_type_champ_different'], ['rattachement_entite_differente', 409, 'rattachement_entite_differente'], ['rattachement_deja', 409, 'conflit'],
      ['erreur_date_invalide', 400, 'demande_invalide'], ['erreur_inconnue_demain', 400, 'demande_invalide'], ['rattachement_inconnu_demain', 400, 'demande_invalide'],
    ];
    for (const [detail, statut, code] of cas) {
      const q = service({ base: fausseBase({ erreurSur: 'insert into public.erreurs_connues_journal', erreur: Object.assign(new Error('détail pg editeur@exemple.test'), { code: 'P0001', detail }) }) });
      await assert.rejects(q.s.classerSansSuite(ECRAN, { numero: 1 }), (e) => { assert.deepEqual([e.statut, e.code], [statut, code], detail); assert.doesNotMatch(String(e.message), /exemple|\bpg\b|détail/i); return true; });
    }
    for (const [code, pg, statut, attendu] of [['23505', null, 409, 'conflit'], ['40P01', null, 409, 'conflit'], ['23514', null, 400, 'demande_invalide'], ['22021', null, 400, 'demande_invalide'], ['57P01', null, 500, 'echec']]) {
      const q = service({ base: fausseBase({ erreurSur: 'insert into public.erreurs_connues_journal', erreur: Object.assign(new Error('détail pg editeur@exemple.test'), { code, detail: pg }) }) });
      await assert.rejects(q.s.classerSansSuite(ECRAN, { numero: 1 }), (e) => { assert.deepEqual([e.statut, e.code], [statut, attendu]); return true; });
    }
  });
  test('RBJ2 la LIMITE (alignée sur la base) : une date n\'est refusée que si un écart qui compte a été lu à un jour STRICTEMENT postérieur ; un second correctif le même jour passe ; une date antérieure est refusée', async () => {
    const reap = ligne({ statut: 'reapparue', cycle_courant: 2, nb_recidives: 1, correctif_ordre: '5', correctif_type: 'code', correctif_description: 'Essai', mis_en_ligne_le: '2026-12-05', nb_cas: 3, nb_cas_apres_correctif: 3 });
    const base = (sur = {}) => fausseBase({ etats: [reap], precedente: '2026-12-05', ...sur });
    const demande = (jour) => ({ numero: 1, correctif_type: 'code', description: 'Même correctif', mis_en_ligne_le: jour });
    const dementi = service({ base: base({ apres: [{ existe: 1 }] }) });
    await assert.rejects(dementi.s.noterCorrectif(ECRAN, demande('2026-12-05')), refuse(409, 'erreur_date_deja_dementie'));
    assert.equal(dementi.base.ecrits.gestes.length, 0);
    assert.ok(dementi.base.sqls().includes('rollback'));
    assert.deepEqual(dementi.base.journal.find((j) => j.sql === SQL.SQL_CAS_APRES).valeurs, [ID1, '2026-12-05']);
    const memeJour = service({ base: base() });   // aucun écart lu après : le second correctif du même jour est accepté
    await memeJour.s.noterCorrectif(ECRAN, demande('2026-12-05'));
    assert.equal(memeJour.base.ecrits.gestes.length, 1);
    const avant = service({ base: base() });
    await assert.rejects(avant.s.noterCorrectif(ECRAN, demande('2026-12-04')), refuse(409, 'erreur_date_anterieure'));
    const apres = service({ base: base() });
    await apres.s.noterCorrectif(ECRAN, demande('2026-12-12'));
    assert.equal(apres.base.ecrits.gestes.length, 1);
    const sansDate = service({ base: base() });
    await sansDate.s.noterCorrectif(ECRAN, { numero: 1, correctif_type: 'autre', description: 'Date pas encore connue' });
    assert.deepEqual(sansDate.base.ecrits.gestes[0].slice(-1), [null]);
    const premier = service({ base: fausseBase({ etats: [ligne()], apres: [{ existe: 1 }] }) });   // pas de correctif précédent : la requête n'est même pas posée
    await premier.s.noterCorrectif(ECRAN, demande('2026-12-05'));
    assert.equal(premier.base.sqls().includes(SQL.SQL_CAS_APRES), false);
  });
  test('RBJ2 une date de mise en ligne avant la détection : acceptée avec l\'avertissement ; sinon aucun avertissement', async () => {
    const p = service({ base: fausseBase({ etats: [ligne({ detectee_le: '2026-12-10' })] }) });
    const r = await p.s.noterCorrectif(ECRAN, { numero: 1, correctif_type: 'code', description: 'Essai', mis_en_ligne_le: '2026-12-05' });
    assert.equal(r.avertissement, 'Cette date précède la détection de l\'erreur.');
    const q = service();
    assert.equal((await q.s.noterCorrectif(ECRAN, DEMANDES_VALIDES[ACTION_NOTER_CORRECTIF])).avertissement, undefined);
  });
  test('RBJ2 créer : le numéro et l\'identifiant sont rendus, statut ouverte ; la base reçoit les valeurs dans l\'ordre', async () => {
    const p = service();
    const r = await p.s.creer(ECRAN, { type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'Montant lu de travers', entite_id: FOURNISSEUR, detectee_le: '2026-12-01' });
    assert.deepEqual([r.numero, r.erreur_id, r.statut.code], [2, ID2, 'ouverte']);
    assert.deepEqual(p.base.ecrits.erreurs[0], ['facture_achat', 'montant_ttc', 'Montant lu de travers', FOURNISSEUR, '2026-12-01']);
  });
});

describe('RBJ3 verrou et constat, une seule transaction', () => {
  test('RBJ3 chaque écriture : un seul begin, le verrou de l\'erreur (clé exacte) AVANT de lire l\'état, puis le geste, puis le constat, puis l\'état relu ; commit', async () => {
    for (const action of [ACTION_RATTACHER, ACTION_NOTER_CORRECTIF, ACTION_CLASSER, ACTION_ROUVRIR]) {
      const p = service({ base: fausseBase({ etats: [ligne({ correctif_ordre: '3', correctif_type: 'code', correctif_description: 'x', mis_en_ligne_le: '2026-12-05', statut: 'corrigee' })] }) });
      await p.s.executer(ECRAN, { action, ...DEMANDES_VALIDES[action] });
      const q = p.base.sqls();
      assert.equal(p.base.ouvertures(), 1, action);
      const verrou = q.indexOf(SQL.SQL_VERROU);
      assert.deepEqual(p.base.journal[verrou].valeurs, [`erreurs_connues|${ESPACE}|${ID1}`], action);
      const etat = q.indexOf(SQL.SQL_ETAT_PAR_ID);
      const geste = q.findIndex((x) => x === SQL.SQL_AJOUT_GESTE || x === SQL.SQL_AJOUT_RATTACHEMENT);
      const constat = q.lastIndexOf(SQL.SQL_CONSTATER);
      assert.ok(q.indexOf(SQL.SQL_ID_PAR_NUMERO) < verrou && verrou < etat && etat < geste && geste < constat && constat < q.lastIndexOf(SQL.SQL_ETAT_PAR_ID), action);
      assert.equal(q.at(-1), 'commit');
    }
  });
  test('RBJ3 rattacher : le verrou de l\'ÉCART vient après celui de l\'erreur, avant l\'ajout ; UN seul rattachement par transaction', async () => {
    const p = service();
    await p.s.rattacher(ECRAN, DEMANDES_VALIDES[ACTION_RATTACHER]);
    const verrous = p.base.journal.map((j, i) => [j.sql, i, j.valeurs]).filter(([s]) => s === SQL.SQL_VERROU);
    assert.deepEqual(verrous.map(([, , v]) => v[0]), [`erreurs_connues|${ESPACE}|${ID1}`, `erreurs_connues_ecart|${ESPACE}|ecarts_lecture|${ECART}`]);
    assert.ok(verrous[1][1] < p.base.sqls().indexOf(SQL.SQL_AJOUT_RATTACHEMENT));
    assert.equal(p.base.ecrits.rattachements.length, 1);
    assert.deepEqual(p.base.ecrits.rattachements[0], [ID1, 'ecarts_lecture', ECART, false]);
    const r = service();
    await r.s.rattacher(ECRAN, { ...DEMANDES_VALIDES[ACTION_RATTACHER], ecart_id: ECART.toUpperCase() });
    assert.equal(r.base.ecrits.rattachements[0][2], ECART);   // la clé du verrou est celle de la base (minuscules)
  });
  test('RBJ3 correctif noté : le constat est appelé AVANT (la réapparition appartient à l\'ancien correctif) et APRÈS le geste', async () => {
    const p = service();
    await p.s.noterCorrectif(ECRAN, DEMANDES_VALIDES[ACTION_NOTER_CORRECTIF]);
    const q = p.base.sqls();
    const geste = q.indexOf(SQL.SQL_AJOUT_GESTE);
    assert.ok(q.indexOf(SQL.SQL_CONSTATER) < geste && geste < q.lastIndexOf(SQL.SQL_CONSTATER));
  });
  test('RBJ3 classer et rouvrir une erreur « réapparue » dont la trace est en retard : le constat est appelé AVANT le geste (après, le statut a changé et la trace serait perdue)', async () => {
    const reap = ligne({ statut: 'reapparue', cycle_courant: 2, nb_recidives: 0, correctif_ordre: '5', correctif_type: 'code', correctif_description: 'x', mis_en_ligne_le: '2026-12-05' });
    for (const [action, demande] of [[ACTION_CLASSER, { numero: 1 }], [ACTION_ROUVRIR, { numero: 1 }]]) {
      const p = service({ base: fausseBase({ etats: [reap] }) });
      await p.s.executer(ECRAN, { action, ...demande });
      const q = p.base.sqls();
      assert.ok(q.indexOf(SQL.SQL_CONSTATER) < q.indexOf(SQL.SQL_AJOUT_GESTE), action);
      assert.ok(q.indexOf(SQL.SQL_CONSTATER) > q.indexOf(SQL.SQL_VERROU), action);
    }
    const deja = service({ base: fausseBase({ etats: [ligne({ statut: 'classee_sans_suite' })] }) });
    await deja.s.classerSansSuite(ECRAN, { numero: 1 });
    assert.equal(deja.base.ecrits.constats.length, 0);   // « inchangé » : rien d'écrit, rien de constaté
  });
  test('RBJ3 reapparition_constatee : vrai quand le nombre de réapparitions a augmenté pendant le geste ; faux sinon ; la réponse porte l\'alerte', async () => {
    const monte = (quoi, valeurs, etats) => { etats[0] = { ...etats[0], statut: 'reapparue', nb_recidives: 1, cycle_courant: 2, correctif_ordre: '4', mis_en_ligne_le: '2026-12-05', correctif_type: 'code', correctif_description: 'x' }; };
    const p = service({ base: fausseBase({ apres_: monte }) });
    const r = await p.s.rattacher(ECRAN, DEMANDES_VALIDES[ACTION_RATTACHER]);
    assert.equal(r.reapparition_constatee, true);
    assert.deepEqual([r.statut.code, r.alerte.nombre, r.alerte.numeros], ['reapparue', 1, [1]]);
    const q = service();
    const s = await q.s.rattacher(ECRAN, DEMANDES_VALIDES[ACTION_RATTACHER]);
    assert.equal(s.reapparition_constatee, false);
    assert.equal(s.alerte.nombre, 0);
  });
  test('RBJ3 le service n\'appelle le constat que pour une personne : jamais sans voie ni adresse (la base refuserait « erreur_voie_refusee »)', async () => {
    const p = service();
    await assert.rejects(p.s.rattacher({ voie: 'robot_courrier', email: PROPRIETAIRE }, DEMANDES_VALIDES[ACTION_RATTACHER]), refuse(403, 'voie_refusee'));
    await assert.rejects(p.s.rattacher({ voie: 'navigateur' }, DEMANDES_VALIDES[ACTION_RATTACHER]), refuse(403, 'voie_refusee'));
    assert.equal(p.base.journal.length, 0);
    assert.equal(p.base.ecrits.constats.length, 0);
  });
});

describe('RBJ4 alerte', () => {
  const trois = () => [
    ligne({ numero: 1, statut: 'corrigee', correctif_ordre: '2', mis_en_ligne_le: '2026-12-05' }),
    ligne({ numero: 3, erreur_id: ID2, statut: 'reapparue', nb_recidives: 1, cycle_courant: 2, derniere_reapparition_le: '2026-12-11T09:00:00Z', correctif_ordre: '2', mis_en_ligne_le: '2026-12-05' }),
    ligne({ numero: 7, erreur_id: '55555555-5555-4555-8555-555555555555', statut: 'reapparue', nb_recidives: 0, correctif_ordre: '2', mis_en_ligne_le: '2026-12-05' }),
  ];
  test('RBJ4 la liste ET la fiche portent `alerte` : zéro (nombre 0 et le message), deux réapparues (numéros triés), une seule (singulier)', async () => {
    const p = service();
    for (const r of [await p.s.lire(ECRAN, {}), await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 })]) assert.deepEqual(r.alerte, { nombre: 0, numeros: [], message: 'Aucune erreur connue n\'est revenue.' });
    const q = service({ base: fausseBase({ etats: trois() }) });
    for (const r of [await q.s.lire(ECRAN, {}), await q.s.lire(ECRAN, { vue: 'fiche', numero: 1 })]) {
      assert.deepEqual(r.alerte, { nombre: 2, numeros: [3, 7], message: '2 erreurs corrigées sont revenues : E3, E7.' });
    }
    const un = service({ base: fausseBase({ etats: [trois()[1]] }) });
    assert.equal((await un.s.lire(ECRAN, {})).alerte.message, '1 erreur corrigée est revenue : E3.');
  });
  test('RBJ4 la liste : réapparues d\'abord puis numéro décroissant ; statut « réapparue » avec 0 récidive : reapparition_non_tracee ; filtres', async () => {
    const q = service({ base: fausseBase({ etats: trois() }) });
    const r = await q.s.lire(ECRAN, {});
    assert.deepEqual(r.erreurs.map((e) => e.numero), [7, 3, 1]);
    assert.deepEqual(r.erreurs[0].derniere_reapparition_le, { valeur: null, raison: 'reapparition_non_tracee', message: 'Erreur revenue, geste pas encore écrit : il le sera au prochain geste sur cette erreur.' });
    assert.equal(r.erreurs[1].derniere_reapparition_le, '2026-12-11T09:00:00.000Z');
    assert.equal(r.erreurs[2].derniere_reapparition_le, null);
    assert.deepEqual((await q.s.lire(ECRAN, { statut: 'corrigee' })).erreurs.map((e) => e.numero), [1]);
    assert.deepEqual((await q.s.lire(ECRAN, { champ: 'montant_ht' })).erreurs, []);
    assert.equal((await q.s.lire(ECRAN, { champ: 'montant_ht' })).message, 'Aucune erreur connue enregistrée.');
  });
  test('RBJ4 aucun envoi d\'e-mail : aucun fichier du registre n\'importe un module d\'envoi', () => {
    for (const f of ['erreurs-connues.js', 'erreurs-connues-sql.js', 'erreurs-connues-cycles.js']) {
      const src = readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
      assert.doesNotMatch(src, /import[^;]*(mail|smtp|nodemailer|sortie|n8n-sortie|clicksend)/i, f);
    }
  });
});

describe('RBJ5 construireCycles (fonction pure)', () => {
  const g = (geste, cycle, jour, sur = {}) => ({ geste, cycle, jour, ...sur });
  const cas = (lu_jour, sur = {}) => ({ lu_jour, compte_dans_taux: true, ...sur });
  test('RBJ5 l\'exemple : cycle 1 détecté le 02/12, en ligne le 05/12 ; réapparue le 11/12 (3 cas lus après le 05/12) ; nouveau correctif en ligne le 13/12', () => {
    const entree = {
      detectee_le: '2026-12-02',
      gestes: [g('correctif_note', 1, '2026-12-03', { correctif_type: 'code', correctif_ref: 'PR 1', description: 'Premier', mis_en_ligne_le: '2026-12-05' }), g('reapparue', 2, '2026-12-11'),
        g('correctif_note', 2, '2026-12-12', { correctif_type: 'regle_livre', description: 'Second', mis_en_ligne_le: '2026-12-13' })],
      cas: [cas('2026-12-06'), cas('2026-12-08'), cas('2026-12-10'), cas('2026-12-14', { compte_dans_taux: false })],
    };
    const copie = structuredClone(entree);
    const c = construireCycles(entree);
    assert.deepEqual(entree, copie, 'aucune écriture dans l\'entrée');
    assert.equal(c.length, 2);
    assert.deepEqual([c[0].cycle, c[0].debut_le, c[0].mis_en_ligne_le, c[0].reapparue_le, c[0].nb_cas_reapparus, c[0].retire], [1, '2026-12-02', '2026-12-05', '2026-12-11', 3, false]);
    assert.deepEqual(c[0].correctif, { type: 'code', ref: 'PR 1', description: 'Premier' });
    assert.deepEqual([c[1].cycle, c[1].debut_le, c[1].mis_en_ligne_le, c[1].reapparue_le, c[1].nb_cas_reapparus], [2, '2026-12-11', '2026-12-13', null, 0]);
  });
  test('RBJ5 fenêtres sans recouvrement, trois cycles, une note qui en remplace une autre, un correctif retiré, un cycle sans date', () => {
    const c = construireCycles({
      detectee_le: '2026-12-01',
      gestes: [g('correctif_note', 1, '2026-12-02', { correctif_type: 'autre', description: 'a', mis_en_ligne_le: '2026-12-03' }), g('correctif_note', 1, '2026-12-03', { correctif_type: 'code', description: 'b', mis_en_ligne_le: '2026-12-04' }),
        g('reapparue', 2, '2026-12-06'), g('correctif_note', 2, '2026-12-07', { correctif_type: 'code', description: 'c', mis_en_ligne_le: '2026-12-08' }), g('rouverte', 2, '2026-12-08'),
        g('reapparue', 3, '2026-12-10'), g('correctif_note', 3, '2026-12-10', { correctif_type: 'autre', description: 'd' })],
      cas: [cas('2026-12-03'), cas('2026-12-05'), cas('2026-12-09'), cas('2026-12-11')],
    });
    assert.equal(c.length, 3);
    assert.deepEqual(c.map((x) => x.cycle), [1, 2, 3]);
    assert.equal(c[0].correctif.description, 'b');                    // la seconde note du cycle remplace la première
    assert.equal(c[0].nb_cas_reapparus, 1);                           // 05/12 seulement : 03/12 est avant la mise en ligne du 04/12
    assert.equal(c[1].retire, true);
    assert.equal(c[1].nb_cas_reapparus, 2);                           // 09/12 et 11/12 : le cycle 3 n'a pas de date, donc aucune borne haute pour le cycle 2
    assert.deepEqual(c[2].mis_en_ligne_le, { valeur: null, raison: 'cycle_sans_date', message: 'Pas de date de mise en ligne pour ce cycle : les retours ne peuvent pas être comptés.' });
    assert.deepEqual(c[2].nb_cas_reapparus, c[2].mis_en_ligne_le);
    const sansCorrectif = construireCycles({ detectee_le: '2026-12-01', gestes: [], cas: [] });
    assert.deepEqual(sansCorrectif.map((x) => [x.cycle, x.debut_le, x.reapparue_le]), [[1, '2026-12-01', null]]);
    assert.equal(sansCorrectif[0].correctif.raison, 'correctif_non_note');
  });
  test('RBJ5 MÊME règle que la vue : un écart lu le jour de la mise en ligne ne compte que s\'il est lu APRÈS la note ; plus de cas particulier pour le dernier cycle', () => {
    const entree = {
      detectee_le: '2026-12-01', gestes: [g('correctif_note', 1, '2026-12-05', { correctif_type: 'code', description: 'a', mis_en_ligne_le: '2026-12-05', quand: '2026-12-05T15:00:00Z' })],
      cas: [cas('2026-12-05', { lu_le: '2026-12-05T09:00:00Z' }), cas('2026-12-05', { lu_le: '2026-12-05T15:00:00Z' }), cas('2026-12-05'), cas('2026-12-06', { lu_le: '2026-12-06T08:00:00Z' }), cas(null), cas('2026-12-07', { compte_dans_taux: false })],
    };
    assert.equal(construireCycles(entree)[0].nb_cas_reapparus, 2);   // 05/12 lu à 15 h (pas avant la note, pas sans heure) + 06/12 : comme la vue
    const vide = construireCycles({ ...entree, cas: [cas('2026-12-05', { lu_le: '2026-12-05T09:00:00Z' })] });
    assert.equal(vide[0].nb_cas_reapparus, 0);
  });
  test('RBJ5 cycle ouvert par une réapparition, sans nouveau correctif : des textes propres au cycle (pas « cette erreur »)', () => {
    const c = construireCycles({ detectee_le: '2026-12-01', gestes: [g('correctif_note', 1, '2026-12-02', { correctif_type: 'code', description: 'a', mis_en_ligne_le: '2026-12-03' }), g('reapparue', 2, '2026-12-06')], cas: [cas('2026-12-05')] });
    assert.deepEqual(c[1].correctif.raison, 'correctif_non_note_cycle');
    assert.match(c[1].correctif.message, /ce cycle/);
    assert.equal(c[1].mis_en_ligne_le.raison, 'cycle_sans_correctif');
    assert.equal(c[1].nb_cas_reapparus.raison, 'cycle_sans_correctif');
    assert.equal(c[0].nb_cas_reapparus, 1);   // le cycle démenti garde SON nombre, égal à celui de la vue
  });
});

describe('RBJ6 « donnée manquante », cas vides, noms courts, dates en texte', () => {
  test('RBJ6 aucun correctif noté ; correctif sans date : le texte exact après « – ⓘ »', async () => {
    const p = service();
    const r = (await p.s.lire(ECRAN, {})).erreurs[0];
    assert.deepEqual(r.correctif, { valeur: null, raison: 'correctif_non_note', message: 'Aucun correctif noté pour cette erreur.' });
    assert.deepEqual(r.mis_en_ligne_le, r.correctif);
    const q = service({ base: fausseBase({ etats: [ligne({ correctif_ordre: '2', correctif_type: 'code', correctif_description: 'Essai' })] }) });
    const s = (await q.s.lire(ECRAN, {})).erreurs[0];
    assert.deepEqual(s.mis_en_ligne_le, { valeur: null, raison: 'mise_en_ligne_inconnue', message: 'Date de mise en ligne non notée : l\'erreur reste ouverte tant qu\'elle n\'est pas connue.' });
    assert.equal(s.statut.code, 'ouverte');
  });
  test('RBJ6 fiche : écart sans date de lecture, écart disparu de l\'historique ; pas de valeur lue ; dates en texte AAAA-MM-JJ', async () => {
    const cas = [
      { ecart_id: ECART, source_ecart: 'factures_corrections', objet_id: 'f-1', champ: 'montant_ttc', lu_jour: '2026-12-08', cause: 'ia_trompee', en_vigueur: true, compte_dans_taux: true, raison_non_comptee: null, est_retour: true, ecart_present: true },
      { ecart_id: ID2, source_ecart: 'ecarts_lecture', objet_id: 'f-2', champ: 'montant_ttc', lu_jour: null, cause: 'ia_trompee', en_vigueur: true, compte_dans_taux: false, raison_non_comptee: 'sans_date_de_lecture', est_retour: false, ecart_present: true },
      { ecart_id: '66666666-6666-4666-8666-666666666666', source_ecart: 'factures_corrections', objet_id: null, champ: null, lu_jour: null, cause: null, en_vigueur: false, compte_dans_taux: false, raison_non_comptee: null, est_retour: false, ecart_present: false },
    ];
    const gestes = [{ geste: 'correctif_note', cycle: 1, par: 'a', quand: '2026-12-03T10:00:00Z', jour: '2026-12-03', voie: 'ecran', correctif_type: 'code', correctif_ref: null, mis_en_ligne_le: '2026-12-05', description: 'Essai' }];
    const p = service({ base: fausseBase({ etats: [ligne({ statut: 'reapparue', correctif_ordre: '1', mis_en_ligne_le: '2026-12-05', detectee_le: '2026-12-02', nb_cas: 3, nb_cas_apres_correctif: 1 })], cas, gestes }) });
    const r = await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 });
    assert.equal(r.erreur.detectee_le, '2026-12-02');
    assert.equal(r.ecarts[0].lu_jour, '2026-12-08');
    assert.deepEqual(r.ecarts[1].lu_jour, { valeur: null, raison: 'date_de_lecture_inconnue', message: 'Date de lecture inconnue : cet écart ne peut pas être compté comme un retour de l\'erreur.' });
    assert.deepEqual(r.ecarts[2].lu_jour, { valeur: null, raison: 'ecart_introuvable', message: 'Cet écart n\'est plus dans l\'historique des corrections.' });
    assert.equal(r.ecarts[1].raison_non_comptee, 'sans_date_de_lecture');
    assert.doesNotMatch(JSON.stringify(r.ecarts), /valeur_lue|valeur_humaine/);
    assert.equal(r.cycles.length, 1);
    assert.equal(r.gestes[0].geste, 'correctif_note');
    assert.equal(r.ecarts_tronques, false);
    const vide = await service().s.lire(ECRAN, { vue: 'fiche', numero: 1 });
    assert.deepEqual([vide.ecarts, vide.message], [[], 'Aucun écart rattaché à cette erreur.']);
  });
  test('RBJ6 liste vide : « Aucune erreur connue enregistrée. » ; fournisseur au NOM COURT, « Tous les fournisseurs » quand il est nul, null s\'il est introuvable', async () => {
    const vide = await service({ base: fausseBase({ etats: [] }) }).s.lire(ECRAN, {});
    assert.deepEqual([vide.erreurs, vide.message, vide.alerte.nombre], [[], 'Aucune erreur connue enregistrée.', 0]);
    const p = service({ base: fausseBase({ etats: [ligne({ entite_id: FOURNISSEUR }), ligne({ numero: 2, erreur_id: ID2 }), ligne({ numero: 3, erreur_id: '55555555-5555-4555-8555-555555555555', entite_id: 'inconnu' })], noms: [{ entite_id: FOURNISSEUR, libelle: 'Nom court' }] }) });
    const [e3, e2, e1] = (await p.s.lire(ECRAN, {})).erreurs;
    assert.deepEqual(e1.entite, { id: FOURNISSEUR, libelle: 'Nom court' });
    assert.deepEqual([e2.entite, e2.entite_texte], [null, 'Tous les fournisseurs']);
    assert.deepEqual(e3.entite, { id: 'inconnu', libelle: null });
  });
  test('RBJ6 les statuts ont un mot, un symbole ET une phrase ; aucun prénom, e-mail ni valeur dans un message', async () => {
    const mots = Object.values(SQL.STATUTS).map((s) => [s.code, s.mot, s.symbole]);
    // R-C1 : « Revenue » au lieu de « Réapparue », « Ignorée » au lieu de « Classée sans suite » (seuls les mots changent, les codes restent).
    assert.deepEqual(mots, [['ouverte', 'Ouverte', '●'], ['corrigee', 'Corrigée', '✓'], ['reapparue', 'Revenue', '▲'], ['classee_sans_suite', 'Ignorée', '–']]);
    for (const s of Object.values(SQL.STATUTS)) assert.ok(s.phrase.length > 10);
    for (const m of Object.values(SQL.MESSAGES)) assert.doesNotMatch(m, /@|mdp|exemple|\bpg\b|jérôme|charles|ingrid/i);
  });
});

describe('RBJ7 la porte HTTP : branchement, n8n refusé, noms jamais lisibles en direct, absent chez les clients', () => {
  const reponse = () => ({
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
  });
  async function appelerHttp(g, methode, url, { entetes = {}, corps } = {}) {
    const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
    const res = reponse();
    await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
    return res;
  }
  function porte({ base = fausseBase(), email = PROPRIETAIRE } = {}) {
    const s = creerServiceErreurs({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesJerome: [PROPRIETAIRE], declarations: DECL_FICTIVE, maintenant: () => MAINTENANT });
    return creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async () => true, servicesEcran: [s],
    });
  }
  const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
  const ENTETE_N8N = { 'X-Porte-Cle': CLE_N8N };
  test('RBJ7 les six actions sont servies à l\'écran à Jérôme ; une action du même préfixe hors liste : « Action inconnue » (404) ; un autre compte : 403', async () => {
    const g = porte({ base: fausseBase(pourTous()) });
    for (const action of ACTIONS_ERREURS) {
      const r = await appelerHttp(g, 'POST', `/action/${action}`, { entetes: NAV, corps: DEMANDES_VALIDES[action] });
      assert.equal(r.statut, 200, action);
      assert.equal(r.json().ok, true);
    }
    for (const nom of ['erreurs_autre', 'erreurs_', 'erreurs_lire_tout', 'erreur_lire', 'v_erreurs_connues_etat']) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404, nom);
    const autre = porte({ email: EDITEUR });
    for (const action of ACTIONS_ERREURS) assert.equal((await appelerHttp(autre, 'POST', `/action/${action}`, { entetes: NAV, corps: { ...DEMANDES_VALIDES[action], intrus: 1 } })).statut, 403, action);
  });
  test('RBJ7 n8n par la porte HTTP : les six actions sont refusées (403), la base n\'est jamais ouverte', async () => {
    const base = fausseBase();
    const g = porte({ base });
    for (const action of ACTIONS_ERREURS) assert.equal((await appelerHttp(g, 'POST', `/action/${action}`, { entetes: ENTETE_N8N, corps: DEMANDES_VALIDES[action] })).statut, 403, action);
    assert.equal(base.journal.length, 0);
  });
  test('RBJ7 les 3 tables, les 3 vues et la fonction de constat : route table ou rpc refusée pour toute voie de la porte de production, base jamais ouverte', async () => {
    for (const [voie, entetes] of [['navigateur', NAV], ['n8n', ENTETE_N8N]]) {
      const base = fausseBase();
      const g = porte({ base });
      for (const nom of ['erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts', 'v_erreurs_connues_correctifs', 'v_erreurs_connues_cas', 'v_erreurs_connues_etat', 'erreurs_constater_reapparition']) {
        for (const methode of ['GET', 'POST', 'PATCH', 'DELETE']) {
          const r = await appelerHttp(g, methode, `/rest/v1/${nom}?select=id`, { entetes, corps: {} });
          assert.equal(r.statut, 403, `${voie} ${methode} ${nom}`);
          assert.equal(r.json().code, 'voie_refusee');
        }
        assert.equal((await appelerHttp(g, 'POST', `/rest/v1/rpc/${nom}`, { entetes, corps: {} })).statut, 403, `${voie} rpc ${nom}`);
      }
      assert.equal(base.ouvertures(), 0, voie);
    }
  });
  test('RBJ7 sans service branché : « Action inconnue » (404) ; l\'ensemble : six actions gelées, préfixe « erreurs_ », écran seulement', async () => {
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: fausseBase().ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email: PROPRIETAIRE, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async () => true,
    });
    for (const nom of ACTIONS_ERREURS) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404);
    const s = service().s;
    assert.deepEqual([...s.actions], [ACTION_LIRE, ACTION_CREER, ACTION_RATTACHER, ACTION_NOTER_CORRECTIF, ACTION_CLASSER, ACTION_ROUVRIR, ACTION_PRENDRE_EN_COMPTE]);
    assert.ok(Object.isFrozen(s.actions));
    assert.deepEqual([s.prefixe, s.ecranSeulement], ['erreurs_', true]);
  });
  test('RBJ7 absent chez les clients : aucun fichier de functions-plateforme n\'importe erreurs-connues ; seuls index.js, assistant-achats.js et le service le citent ; mcp/ et coeur/ n\'importent rien de base/ ; aucun autre fichier neuf ne contient « ecarts-lecture »', () => {
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
    const parcourir = (dossier) => readdirSync(dossier, { withFileTypes: true, recursive: true }).filter((f) => f.isFile() && f.name.endsWith('.js') && !f.parentPath.includes('node_modules')).map((f) => `${f.parentPath}/${f.name}`);
    for (const f of parcourir(new URL('../functions-plateforme', import.meta.url).pathname)) assert.doesNotMatch(readFileSync(f, 'utf8'), /erreurs-connues/, f);
    const racine = new URL('../functions/src', import.meta.url).pathname;
    const citent = parcourir(racine).filter((f) => /erreurs-connues/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(racine.length + 1)).sort();
    assert.deepEqual(citent, ['base/assistant-achats.js', 'base/erreurs-connues-cycles.js', 'base/erreurs-connues-sql.js', 'base/erreurs-connues.js', 'index.js']);
    const index = readFileSync(`${racine}/index.js`, 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceErreursPorte/);
    assert.match(index, /serviceErreursPorte = creerServiceErreurs\(\{[\s\S]{0,400}?comptesJerome: COMPTES_BASE/);
    for (const dossier of ['mcp', 'coeur']) for (const f of parcourir(`${racine}/${dossier}`)) assert.doesNotMatch(readFileSync(f, 'utf8'), /from '(\.\.\/)+base\//, f);
    for (const f of ['erreurs-connues-sql.js', 'erreurs-connues-cycles.js']) assert.doesNotMatch(readFileSync(`${racine}/base/${f}`, 'utf8'), /ecarts-lecture/, f);
    assert.doesNotMatch(readFileSync(`${racine}/mcp/outils/achats.js`, 'utf8'), /ecarts-lecture/);
    const service = readFileSync(`${racine}/base/erreurs-connues.js`, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(service, /facture_achat|achats-factures|montant_ttc/);   // aucun type ni champ de facture en dur (RBJ10)
  });
});

describe('RBJ8 sans les tables installées, rien ne plante', () => {
  test('RBJ8 tables absentes : lire « non installé » ; écrire 503 non_installe, rien d\'écrit', async () => {
    const p = service({ base: fausseBase({ installe: false }) });
    const r = await p.s.lire(ECRAN, {});
    assert.deepEqual([r.installe, r.message], [false, 'Le registre des erreurs connues n\'est pas encore installé dans cette base.']);
    for (const action of ACTIONS_ERREURS.filter((a) => a !== ACTION_LIRE)) await assert.rejects(p.s.executer(ECRAN, { action, ...DEMANDES_VALIDES[action] }), refuse(503, 'non_installe'), action);
    assert.equal(p.base.ecrits.erreurs.length + p.base.ecrits.gestes.length + p.base.ecrits.rattachements.length, 0);
  });
  test('RBJ8 table absente (42P01) ET droits retirés (42501) signalés par la base : même réponse, jamais le texte de pg', async () => {
    for (const code of ['42P01', '42501']) {
      const e = Object.assign(new Error('relation "erreurs_connues" n\'existe pas editeur@exemple.test'), { code });
      for (const erreurSur of ['to_regclass', 'v_erreurs_connues_etat']) {
        const p = service({ base: fausseBase({ erreurSur, erreur: e }) });
        const r = await p.s.lire(ECRAN, {});
        assert.equal(r.installe, false, `${code} ${erreurSur}`);
        assert.doesNotMatch(JSON.stringify(r), /exemple|relation/);
        const w = service({ base: fausseBase({ erreurSur, erreur: e }) });
        await assert.rejects(w.s.classerSansSuite(ECRAN, { numero: 1 }), refuse(503, 'non_installe'), `${code} ${erreurSur}`);
        assert.equal(w.base.ecrits.gestes.length, 0);
      }
    }
  });
  test('RBJ8 base absente ou injoignable : 503 sans détail ; chaque appel est journalisé SANS donnée', async () => {
    const absent = service({ configuration: async () => { throw new ConfigurationAbsente('secret manquant mdp-essai'); } });
    await assert.rejects(absent.s.lire(ECRAN, {}), refuse(503, 'porte_non_branchee'));
    assert.equal(absent.base.journal.length, 0);
    const coupee = service({ base: { ...fausseBase(), ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
    await assert.rejects(coupee.s.lire(ECRAN, {}), refuse(503, 'base_injoignable'));
    const p = service();
    await p.s.executer(ECRAN, { action: ACTION_CREER, type_lecture: 'facture_achat', champ: 'montant_ttc', libelle: 'LIBELLE-SECRET' });
    await assert.rejects(p.s.executer(ECRAN, { action: ACTION_LIRE, intrus: 1 }), refuse(400, 'demande_invalide'));
    assert.doesNotMatch(JSON.stringify(p.evenements), /LIBELLE-SECRET|exemple\.test|mdp-essai/);
    assert.deepEqual(Object.keys(p.evenements[0]).sort(), ['action', 'dureeMs', 'statut']);
  });
});

describe('RBJ10 un second type FICTIF marche sans toucher au code de facture_achat', () => {
  test('RBJ10 créer, rattacher, noter et lire un type fictif (il n\'existe que dans ces essais : la base n\'accepte que facture_achat)', async () => {
    const p = service({ base: fausseBase({ etats: [ligne({ type_lecture: 'courrier_essai', champ: 'titre' })] }) });
    const e = await p.s.creer(ECRAN, { type_lecture: 'courrier_essai', champ: 'titre', libelle: 'Titre mal lu' });
    assert.equal(e.numero, 2);
    await p.s.rattacher(ECRAN, DEMANDES_VALIDES[ACTION_RATTACHER]);
    await p.s.noterCorrectif(ECRAN, DEMANDES_VALIDES[ACTION_NOTER_CORRECTIF]);
    const l = await p.s.lire(ECRAN, { type_lecture: 'courrier_essai', champ: 'titre' });
    assert.deepEqual([l.erreurs.length, l.erreurs[0].libelle_champ], [1, 'Titre']);
    await assert.rejects(p.s.creer(ECRAN, { type_lecture: 'courrier_essai', champ: 'montant_ttc', libelle: 'x' }), refuse(400, 'demande_invalide'));
  });
});

// ------------------------------------------------------------------ R-C1 bis (migration 116) : une prise en compte se RALLUME après 5 nouveaux cas lus après elle. Les critères de la base
// (RC1B-1 à RC1B-14) sont dans outils/base/tests/116_erreurs_rallumage.sql. Le seuil est LU dans la ligne (colonne `seuil` de la vue) : les 5 ci-dessous sont des données d'essai.
describe('RC1B le rallumage d\'une prise en compte (migration 116)', () => {
  const REVENUE = { statut: 'reapparue', cycle_courant: 2, nb_cas: 2, nb_cas_apres_correctif: 1, nb_recidives: 1, derniere_reapparition_le: '2026-12-12T10:00:00Z', correctif_ordre: '3',
    correctif_type: 'code', correctif_description: 'x', mis_en_ligne_le: '2026-12-05' };
  const PRISE = '2026-12-10T10:00:00Z';
  /** Une prise en compte EN VIGUEUR avec 116 : la ligne de suivi ET la ligne de rallumage. */
  const enVigueur = (n, sur = {}) => ligne({ ...REVENUE, prise_en_compte_le: PRISE, prise_en_compte_par: PROPRIETAIRE, prise_en_compte_phrase: 'On le sait',
    rallumage_prise_en_compte_le: PRISE, rallumage_par: PROPRIETAIRE, rallumage_phrase: 'On le sait', nb_cas_depuis: n, seuil: 5, rallumee: false, ...sur });
  /** Une prise en compte RALLUMÉE : plus de ligne de suivi (prise_en_compte_le nul), la ligne de rallumage reste. */
  const allumee = (sur = {}) => ligne({ ...REVENUE, prise_en_compte_le: null, prise_en_compte_par: null, prise_en_compte_phrase: null,
    rallumage_prise_en_compte_le: PRISE, rallumage_par: PROPRIETAIRE, rallumage_phrase: 'On le sait', nb_cas_depuis: 5, seuil: 5, rallumee: true, ...sur });
  const sansRallumage = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !['rallumage_prise_en_compte_le', 'rallumage_par', 'rallumage_phrase', 'nb_cas_depuis', 'seuil', 'rallumee'].includes(k)));

  test('RC1B-15 sans 116 (colonne absente ou fausse, avec et sans 107) : aucune requête de 116, réponses identiques (liste, fiche, alerte, geste)', async () => {
    for (const suivi of [false, true]) {
      const etats = () => [ligne({ ...REVENUE }), ligne({ erreur_id: ID2, numero: 2, libelle: 'Montant HT lu de travers', champ: 'montant_ht' })];
      const reponses = [];
      for (const rallumage of [undefined, false]) {
        const b = fausseBase({ suivi, rallumage, etats: etats() });
        const p = service({ base: b });
        const r = {
          liste: await p.s.lire(ECRAN, {}), fiche: await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 }), alerte: await p.s.lire(ECRAN, { vue: 'alerte' }),
          geste: await p.s.classerSansSuite(ECRAN, { numero: 2 }),
        };
        assert.ok(!b.sqls().some((q) => /v_erreurs_connues_rallumage/.test(q) && q !== SQL.SQL_INSTALLE), `suivi=${suivi} rallumage=${rallumage} : aucune requête de 116`);
        assert.ok(!JSON.stringify(r).match(/nouveaux_cas|rallumee|"seuil"/), 'aucune clé de 116 dans les réponses');
        reponses.push(r);
      }
      assert.deepEqual(reponses[0], reponses[1], `suivi=${suivi} : réponses identiques avec la colonne absente ou fausse`);
    }
    // 116 sans 107 (suivi faux, rallumage vrai : 107-revenir joué seul) : le service garde les requêtes d'avant 107.
    const b = fausseBase({ suivi: false, rallumage: true, etats: [ligne({ ...REVENUE })] });
    const p = service({ base: b });
    assert.equal((await p.s.lire(ECRAN, {})).alerte.nombre, 1);
    assert.ok(!b.sqls().some((q) => /v_erreurs_connues_(rallumage|suivi)/.test(q) && q !== SQL.SQL_INSTALLE));
    // Une ligne de 116 SANS seuil (aucune prise en compte non périmée) : la réponse est celle d'avant 116.
    const avec = service({ base: fausseBase({ suivi: true, rallumage: true, etats: [ligne({ ...REVENUE, nb_cas_depuis: null, seuil: null, rallumee: null })] }) });
    const sans = service({ base: fausseBase({ suivi: true, etats: [ligne({ ...REVENUE })] }) });
    assert.deepEqual((await avec.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).erreur, (await sans.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).erreur);
  });

  test('RC1B-16 avec 116, prise en compte en vigueur : nouveaux_cas, seuil et le texte exact à 0, 1 et 3 cas ; hors de l\'alerte ; le texte d\'avant ne change pas', async () => {
    const textes = {
      0: 'Aucun nouveau cas lu depuis. L\'alerte se rallume à 5 nouveaux cas.', 1: '1 nouveau cas lu depuis : l\'alerte se rallume à 5.', 3: '3 nouveaux cas lus depuis : l\'alerte se rallume à 5.',
    };
    for (const [n, texte] of Object.entries(textes)) {
      const b = fausseBase({ suivi: true, rallumage: true, etats: [enVigueur(Number(n))] });
      const p = service({ base: b });
      for (const r of [(await p.s.lire(ECRAN, {})).erreurs[0], (await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).erreur]) {
        assert.deepEqual([r.prise_en_compte.nouveaux_cas, r.prise_en_compte.seuil, r.prise_en_compte.texte_nouveaux_cas], [Number(n), 5, texte], `${n} cas`);
        assert.equal(r.prise_en_compte.texte, 'Prise en compte le 10/12 : pas de correctif pour l\'instant.');
        assert.equal(r.prise_en_compte_le, '2026-12-10T10:00:00.000Z');
        assert.equal(r.rallumee, undefined);
      }
      assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 0, `${n} cas : hors de l'alerte`);
      assert.ok(b.sqls().includes(SQL.SQL_ETAT_TOUS_RALLUMAGE) && b.sqls().includes(SQL.SQL_ALERTE_DETAIL_SUIVI));
    }
    // Le seuil vient de la ligne, jamais du code : un seuil de 7 (donnée d'essai) se lit tel quel.
    const sept = await service({ base: fausseBase({ suivi: true, rallumage: true, etats: [enVigueur(2, { seuil: 7 })] }) }).s.lire(ECRAN, {});
    assert.equal(sept.erreurs[0].prise_en_compte.texte_nouveaux_cas, '2 nouveaux cas lus depuis : l\'alerte se rallume à 7.');
  });

  test('RC1B-17 avec 116, erreur revenue rallumée : pas de prise_en_compte, `rallumee` complet et son texte exact, « Revenue », dans l\'alerte (liste, fiche, alerte)', async () => {
    const p = service({ base: fausseBase({ suivi: true, rallumage: true, etats: [allumee()] }) });
    const liste = await p.s.lire(ECRAN, {});
    const fiche = await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 });
    const alerte = await p.s.lire(ECRAN, { vue: 'alerte' });
    for (const r of [liste.erreurs[0], fiche.erreur]) {
      assert.equal(r.prise_en_compte_le, null);
      assert.equal(Object.hasOwn(r, 'prise_en_compte'), false);
      assert.deepEqual(r.rallumee, { prise_en_compte_le: '2026-12-10T10:00:00.000Z', par: PROPRIETAIRE, description: 'On le sait', nouveaux_cas: 5, seuil: 5,
        texte: 'Rallumée : 5 nouveaux cas lus depuis la prise en compte du 10/12 (seuil : 5).' });
      assert.equal(r.statut.mot, 'Revenue');
    }
    for (const r of [liste, fiche, alerte]) assert.deepEqual([r.alerte.nombre, r.alerte.numeros], [1, [1]]);
  });

  test('RC1B-18 avec 116, erreur ouverte rallumée : `rallumee` présent, statut « ouverte », jamais dans l\'alerte', async () => {
    const ouverte = allumee({ statut: 'ouverte', cycle_courant: 1, nb_recidives: 0, derniere_reapparition_le: null, correctif_ordre: null, correctif_type: null, correctif_description: null, mis_en_ligne_le: null });
    const p = service({ base: fausseBase({ suivi: true, rallumage: true, etats: [ouverte] }) });
    const liste = await p.s.lire(ECRAN, {});
    assert.equal(liste.erreurs[0].statut.code, 'ouverte');
    assert.equal(liste.erreurs[0].rallumee.nouveaux_cas, 5);
    assert.equal(liste.alerte.nombre, 0);
    assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 0);
    assert.equal((await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).alerte.nombre, 0);
  });

  test('RC1B-19 prendre en compte une erreur rallumée : le geste est ÉCRIT, la réponse montre 0 nouveau cas, l\'alerte baisse de 1 ; en vigueur : inchange, rien d\'écrit', async () => {
    const apres_ = (quoi, valeurs, etats) => {
      if (quoi !== 'geste' || valeurs[1] !== 'pris_en_compte') return;
      const e = etats.find((x) => x.erreur_id === valeurs[0]);
      Object.assign(e, { prise_en_compte_le: '2026-12-15T10:00:00Z', prise_en_compte_par: PROPRIETAIRE, prise_en_compte_phrase: valeurs[4], rallumage_prise_en_compte_le: '2026-12-15T10:00:00Z',
        rallumage_par: PROPRIETAIRE, rallumage_phrase: valeurs[4], nb_cas_depuis: 0, rallumee: false });
    };
    const b = fausseBase({ suivi: true, rallumage: true, etats: [allumee()], apres_ });
    const p = service({ base: b });
    assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 1);
    const r = await p.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1, description: 'Toujours pas' });
    assert.equal(r.inchange, undefined);
    assert.deepEqual(b.ecrits.gestes, [[ID1, 'pris_en_compte', null, null, 'Toujours pas', null]]);
    assert.deepEqual([r.erreur.prise_en_compte.nouveaux_cas, r.erreur.prise_en_compte.texte_nouveaux_cas, r.alerte.nombre], [0, 'Aucun nouveau cas lu depuis. L\'alerte se rallume à 5 nouveaux cas.', 0]);
    assert.equal(r.erreur.rallumee, undefined);
    // En vigueur (4 cas) : inchange, rien d'écrit.
    const v = fausseBase({ suivi: true, rallumage: true, etats: [enVigueur(4)] });
    const q = service({ base: v });
    const deja = await q.s.executer(ECRAN, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 });
    assert.equal(deja.inchange, true);
    assert.equal(v.ecrits.gestes.length, 0);
    assert.equal(deja.erreur.prise_en_compte.nouveaux_cas, 4);
  });

  test('RC1B-23 base à moitié en 116 (107 rejouée sans 116 : la vue de suivi dit « en vigueur », la vue du rallumage dit « rallumée ») : la réponse ne se contredit pas, elle suit le suivi', async () => {
    const moitie = enVigueur(5, { rallumee: true });
    const p = service({ base: fausseBase({ suivi: true, rallumage: true, etats: [moitie] }) });
    for (const r of [(await p.s.lire(ECRAN, {})).erreurs[0], (await p.s.lire(ECRAN, { vue: 'fiche', numero: 1 })).erreur]) {
      assert.equal(r.prise_en_compte_le, '2026-12-10T10:00:00.000Z');
      assert.equal(Object.hasOwn(r, 'rallumee'), false, 'pas de `rallumee` quand la prise en compte est en vigueur');
      assert.deepEqual(Object.keys(r.prise_en_compte).sort(), ['description', 'le', 'par', 'texte'], 'ni nouveaux_cas ni texte_nouveaux_cas quand la ligne dit rallumée');
    }
    assert.equal((await p.s.lire(ECRAN, { vue: 'alerte' })).alerte.nombre, 0, 'l\'alerte suit la vue de suivi');
  });

  test('RC1B-20 droits inchangés avec 116 : éditeur, lecteur, jeton de bot, assistant d\'un autre compte refusés (403) sur la lecture et la prise en compte, base jamais ouverte ; aucun texte ne porte d\'adresse', async () => {
    const QUATRE = [{ voie: 'navigateur', email: EDITEUR }, { voie: 'navigateur', email: LECTEUR }, { voie: 'assistant', profil: 'complet' }, { voie: 'assistant_claude', utilisateur: EDITEUR, profil: 'complet' }];
    for (const appelant of QUATRE) {
      for (const demande of [{ action: ACTION_LIRE }, { action: ACTION_LIRE, vue: 'alerte' }, { action: ACTION_PRENDRE_EN_COMPTE, numero: 1 }]) {
        const b = fausseBase({ suivi: true, rallumage: true, etats: [allumee()] });
        const p = service({ base: b });
        await assert.rejects(p.s.executer(appelant, demande), refuse(403, 'voie_refusee'), JSON.stringify([appelant, demande]));
        assert.equal(b.journal.length, 0);
        assert.equal(p.lectures.n, 0);
      }
    }
    const p = service({ base: fausseBase({ suivi: true, rallumage: true, etats: [allumee(), enVigueur(3, { erreur_id: ID2, numero: 2 })] }) });
    const liste = await p.s.lire(ECRAN, {});
    const textes = [liste.erreurs[0].prise_en_compte?.texte_nouveaux_cas, liste.erreurs[1].rallumee?.texte].filter(Boolean);
    assert.equal(textes.length, 2);
    for (const t of textes) assert.doesNotMatch(t, /@|exemple|J[ée]r[ôo]me|On le sait/i, t);
  });
});
