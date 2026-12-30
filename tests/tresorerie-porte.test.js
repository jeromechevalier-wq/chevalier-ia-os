// Module Trésorerie, PR 3 : la PORTE du serveur en LECTURE (action `tresorerie_lire_tableau`, functions/src/base/tresorerie-base.js) et le mécanisme générique des services d'écran de
// functions/src/base/porte-base.js. Faux PostgreSQL, faux vérificateur de jeton : aucune base réelle, aucun réseau. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €).
// Le vrai PostgreSQL (SQL du service contre la migration 082) : outils/base/tester-tresorerie-lecture.mjs (à la main, hors coche).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as porteBase from '../functions/src/base/porte-base.js';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente, ROLES, PAR_OU } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import {
  creerServiceTresorerie, ACTIONS_TRESORERIE, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_ECARTS_PAYES, SQL_MEME_PAYEE_INSTALLEE, SQL_MEME_PAYEE, SQL_ECHEANCES, MESSAGES_TRESORERIE, enCentimes, ligneBrute, LIGNES_MAX,
} from '../functions/src/base/tresorerie-base.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const ADRESSE = 'alice@exemple.test';       // dans comptes_tresorerie
const TITULAIRE = 'titulaire@exemple.test'; // dans comptes_jerome_seul
const INTRUS = 'intrus@exemple.test';       // dans comptes_autorises seulement
const JETONS = Object.fromEntries([ADRESSE, TITULAIRE, INTRUS].map((e) => [e, { email: e, email_verified: true, role: 'authenticated', espace_base: ESPACE }]));

let compteur = 0;
const ligne = (sur = {}) => {
  compteur += 1;
  return {
    echeance_id: `e${compteur}`, ligne_id: `l${compteur}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${compteur}`, date_piece: '2026-12-01',
    montant_signe: '-100.00', avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};

/** Faux `pg` de la trésorerie : note chaque requête ; `ouvert` = ce que répond tresorerie_acces_ouvert() ; `aujourdhui` = la date de la base. */
function fausseBase({ lignes = [ligne()], ecarts = null, memes = null, ouvert = true, aujourdhui = '2026-12-15', erreur = null } = {}) {
  const journal = [];
  const liberes = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    if (erreur === 'connexion') throw new ErreurConnexionBase('08006');
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (erreur && erreur !== 'connexion' && sql === SQL_ACCES) { const e = new Error('détail interne 100,00 € Société A'); e.code = erreur; throw e; }
        if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
        if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
        if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
        if (sql === SQL_ECHEANCES) return { rows: lignes };
        if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: ecarts !== null }] };   // 199 : `ecarts` nul = pas installée
        if (sql === SQL_ECARTS_PAYES && ecarts !== null) return { rows: ecarts };
        if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: memes !== null }] };   // 200 : `memes` nul = pas installée
        if (sql === SQL_MEME_PAYEE && memes !== null) return { rows: memes };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer(casse) { liberes.push(casse); },
    };
  };
  return { ouvrir, journal, liberes, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql) };
}

function service({ base = fausseBase(), tresorerie = [ADRESSE], titulaires = [TITULAIRE], config = async () => CONFIG, maintenant = () => 1_800_000_000_000 } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({
    lireConfiguration: async () => { lectures += 1; return config(); },
    ouvrirConnexion: base.ouvrir,
    comptesTresorerie: tresorerie,
    comptesTitulaires: titulaires,
    maintenant,
    journal: (e) => evenements.push(e),
  });
  return { s, base, evenements, lectures: () => lectures };
}
const N8N = { 'X-Porte-Cle': CLE_N8N };
const NAV_H = { Authorization: `Bearer ${ADRESSE}`, Origin: ORIGINE };
const DEMANDE = { action: 'tresorerie_lire_tableau' };
const NAV = (email) => ({ voie: 'navigateur', email });
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple|mdp-essai/.test(String(e.message));

describe('T-PR3.15 droits (avant la base)', () => {
  test('T-PR3.15 droits : un compte absent des deux listes est refusé avant la configuration et la base', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(INTRUS), DEMANDE), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.lectures(), 0);
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.15 droits : listes vides = personne', async () => {
    const p = service({ tresorerie: [], titulaires: [] });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.15 droits : fiche illisible (la liste lève) = refus', async () => {
    const p = service({ tresorerie: async () => { throw new Error('fiche illisible'); }, titulaires: async () => { throw new Error('fiche illisible'); } });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.lectures(), 0);
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.15 droits : une adresse vide ou sans arobase est refusée', async () => {
    const p = service();
    for (const email of ['', undefined, 'sans-arobase']) await assert.rejects(p.s.executer(NAV(email), DEMANDE), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.base.ouvertures(), 0);
  });
  // M1 (24/12/2026) : les voies `assistant_claude` et `assistant_chatgpt` lisent désormais (essais M1.x, mcp-tresorerie-lecture.test.js) ; tout le reste leur reste refusé.
  for (const voie of ['n8n', 'assistant', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', 'robot_copie']) {
    test(`T-PR3.15 droits : la voie « ${voie} » est refusée sans lire la configuration ni ouvrir la base`, async () => {
      const p = service({ tresorerie: [ADRESSE, 'n8n', 'robot'] });
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, DEMANDE), refuse(403, 'voie_refusee'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('T-PR3.15 droits : un compte de comptes_jerome_seul est autorisé (la casse est ignorée)', async () => {
    const p = service();
    const r = await p.s.executer(NAV('Titulaire@Exemple.test'), DEMANDE);
    assert.equal(r.vue, 'mois');
    assert.equal(p.base.ouvertures(), 1);
  });
  test('T-PR3.15 droits : un compte de comptes_tresorerie est autorisé', async () => {
    const p = service();
    assert.ok((await p.s.executer(NAV(ADRESSE), DEMANDE)).lignes);
  });
  test('T-PR3.15 droits : par la porte HTTP, n8n (clé valide) est refusé 403 voie_refusee avant la base', async () => {
    const h = porte();
    const r = await appeler(h, 'POST', '/action/tresorerie_lire_tableau', { entetes: N8N, corps: {} });
    assert.equal(r.statut, 403);
    assert.equal(r.json().code, 'voie_refusee');
    assert.equal(h.base.ouvertures(), 0);
  });
});

describe('T-PR3.16 routes directes', () => {
  const NOMS = ['tresorerie_echeances', 'tresorerie_lignes', 'tresorerie_societes', 'v_tresorerie_v_echeances', 'tresorerie_v_prevision', 'v_tresorerie_acces'];
  for (const [voie, entetes] of [['navigateur', NAV_H], ['n8n', N8N]]) {
    test(`T-PR3.16 routes directes : voie ${voie}, GET/POST/PATCH d'une table « tresorerie_* » ou « v_tresorerie_* » : 403 voie_refusee, base jamais ouverte`, async () => {
      const h = porte();
      for (const nom of NOMS) {
        for (const methode of ['GET', 'POST', 'PATCH']) {
          const r = await appeler(h, methode, `/rest/v1/${nom}?select=id`, { entetes, corps: {} });
          assert.equal(r.statut, 403, `${methode} ${nom}`);
          assert.equal(r.json().code, 'voie_refusee', `${methode} ${nom}`);
          assert.equal(r.json().message, 'Accès à la base refusé.');
        }
        const rpc = await appeler(h, 'POST', `/rest/v1/rpc/${nom}`, { entetes, corps: {} });
        assert.equal(rpc.statut, 403, `rpc ${nom}`);
        assert.equal(rpc.json().code, 'voie_refusee', `rpc ${nom}`);
      }
      assert.equal(h.base.ouvertures(), 0);
    });
  }
  test('T-PR3.16 routes directes : aucune liste de porte-base.js ne contient le nom, et le fichier ne cite pas la trésorerie', () => {
    for (const [nom, valeur] of Object.entries(porteBase)) {
      if (Array.isArray(valeur)) for (const e of valeur) assert.ok(!/tresorerie/i.test(String(e)), `${nom} cite ${e}`);
    }
    assert.ok(!/tresorerie/i.test(readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8')));
  });
  test('T-PR3.16 routes directes : le mécanisme est générique (un autre préfixe déclaré par un service d\'écran est protégé de la même façon)', async () => {
    const base = fausseBase();
    const autre = { prefixe: 'exemplesecret_', ecranSeulement: true, actions: ['exemplesecret_lire'], executer: async () => ({ vu: true }) };
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, verifierJeton: async (j) => JETONS[j], estCompteAutorise: async () => true, ouvrirConnexion: base.ouvrir,
      stockage: { ecrire: async () => {}, lire: async () => null }, servicesEcran: [autre], originesParDefaut: () => [ORIGINE],
    });
    const res = reponse();
    await gestionnaire(requete('GET', '/rest/v1/v_exemplesecret_vue?select=id', { entetes: N8N }), res);
    assert.equal(res.statut, 403);
    const res2 = reponse();
    await gestionnaire(requete('POST', '/action/exemplesecret_lire', { entetes: N8N, corps: {} }), res2);
    assert.equal(res2.statut, 403);
    const res3 = reponse();
    await gestionnaire(requete('POST', '/action/exemplesecret_lire', { entetes: { Authorization: `Bearer ${ADRESSE}`, Origin: ORIGINE }, corps: {} }), res3);
    assert.equal(res3.statut, 200);
    assert.equal(base.ouvertures(), 0);
  });
  test('T-PR3.16 routes directes : un service qui n\'est pas « ecranSeulement » ou sans préfixe valide est ignoré', async () => {
    const base = fausseBase();
    const faux = [{ prefixe: 'ab', ecranSeulement: true, actions: ['ab_x'] }, { prefixe: 'cdef_', actions: ['cdef_x'] }];
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, verifierJeton: async (j) => JETONS[j], estCompteAutorise: async () => true, ouvrirConnexion: base.ouvrir,
      stockage: { ecrire: async () => {}, lire: async () => null }, servicesEcran: faux, originesParDefaut: () => [ORIGINE],
    });
    const res = reponse();
    await gestionnaire(requete('POST', '/action/cdef_x', { entetes: { Authorization: `Bearer ${ADRESSE}`, Origin: ORIGINE }, corps: {} }), res);
    assert.equal(res.statut, 404);
  });
});

describe('T-PR3.17 la base ferme malgré la liste du serveur', () => {
  test('T-PR3.17 base ferme : tresorerie_acces_ouvert() faux : 403 tresorerie_droit_refuse, jamais lignes: []', async () => {
    const p = service({ base: fausseBase({ ouvert: false }) });
    await assert.rejects(p.s.executer(NAV(TITULAIRE), DEMANDE), refuse(403, 'tresorerie_droit_refuse'));
    assert.ok(!p.base.sqls().includes(SQL_ECHEANCES), 'rien n\'est lu quand la base refuse');
    assert.equal(p.base.liberes.length, 1);
  });
  test('T-PR3.17 base ferme : par la porte HTTP, le code propre arrive (et non « acces_refuse », qui voudrait dire « reconnecte-toi »)', async () => {
    const h = porte({ base: fausseBase({ ouvert: false }) });
    const r = await appeler(h, 'POST', '/action/tresorerie_lire_tableau', { entetes: NAV_H, corps: {} });
    assert.equal(r.statut, 403);
    assert.equal(r.json().code, 'tresorerie_droit_refuse');
    assert.equal(r.json().message, 'Cet écran est réservé aux personnes autorisées.');
  });
});

describe('T-PR3.18 demandes', () => {
  test('T-PR3.18 demandes : une clé inconnue, ou une identité, un espace, un rôle venus de la demande : 400 avant la base', async () => {
    const p = service();
    for (const cle of ['email', 'espace', 'espace_id', 'role', 'utilisateur', 'voie', 'par_ou', 'a_blanc', 'aBlanc', 'limite', 'societe']) {
      await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, [cle]: 'x' }), refuse(400, 'demande_invalide'), cle);
    }
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.18 demandes : mois mal formé, vue inconnue : 400', async () => {
    const p = service();
    for (const mois of ['2026-13', '2026-00', '26-12', '2026-1', '2026-12-01', 5, '', 'décembre', {}]) {
      await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, mois }), refuse(400, 'demande_invalide'), JSON.stringify(mois));
    }
    for (const vue of ['tout', 'MOIS', 'urgent', 3]) await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue }), refuse(400, 'demande_invalide'), JSON.stringify(vue));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.18 demandes : un mois hors des onglets : 400 (après la lecture)', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, mois: '2025-12' }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, mois: '2031-01' }), refuse(400, 'demande_invalide'));
  });
  test('T-PR3.18 demandes : une demande qui n\'est pas un objet, ou une autre action : refus', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(ADRESSE), null), (e) => e.statut === 404 && e.code === 'action_inconnue');
    await assert.rejects(p.s.executer(NAV(ADRESSE), { action: 'tresorerie_autre' }), (e) => e.statut === 404);
    await assert.rejects(p.s.executer(NAV(ADRESSE), [DEMANDE]), (e) => e.statut === 404);
  });
  test('T-PR3.18 demandes : la liste d\'actions est fermée, écrite nom par nom', () => {
    assert.deepEqual([...ACTIONS_TRESORERIE], [
      'tresorerie_lire_tableau', 'tresorerie_lire_tous_les_mois', 'tresorerie_lire_fenetre', 'tresorerie_lire_historique', 'tresorerie_lire_retirees', 'tresorerie_chercher_doublon', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions', 'tresorerie_lire_prevision',
      'tresorerie_regler', 'tresorerie_remettre_a_payer', 'tresorerie_changer_date', 'tresorerie_decouper', 'tresorerie_redecouper_reste', 'tresorerie_marquer_urgent', 'tresorerie_corriger_ligne',
      'tresorerie_delegation', 'tresorerie_delegation_payee', 'tresorerie_retirer_ligne', 'tresorerie_remettre_ligne', 'tresorerie_defaire', 'tresorerie_ajouter_ligne',
      'tresorerie_creer_societe', 'tresorerie_modifier_societe', 'tresorerie_fusionner_societes', 'tresorerie_creer_repetition', 'tresorerie_modifier_repetition', 'tresorerie_arreter_repetition',
      'tresorerie_saisir_solde', 'tresorerie_exporter_excel', 'tresorerie_lire_copie', 'tresorerie_lire_courriel', 'tresorerie_apercu_courriel',
      'tresorerie_lire_doublons', 'tresorerie_relier', 'tresorerie_pas_doublon',
      'tresorerie_reporter_paiement',   // migration 200
      'tresorerie_lire_historique_global',   // H1 (17/12/2026) : l'écran « Historique »
      'tresorerie_ajouter_mouvement',   // D2a (19/12/2026) : « Ajouter un décaissement / un encaissement » (nouveau modèle, migration 122)
      'tresorerie_reprise_apercu', 'tresorerie_reprise_lire', 'tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler']);
    assert.ok(Object.isFrozen(ACTIONS_TRESORERIE));
    const { s } = service();
    assert.equal(s.ecranSeulement, true);
    assert.equal(s.prefixe, 'tresorerie_');
    assert.equal(s.actionsABlanc, undefined, 'aucune action n\'est faisable à blanc');
  });
  test('T-PR3.18 demandes : l\'essai à blanc est refusé pour cette action (la porte, avant le service)', async () => {
    const h = porte({ config: async () => validerConfiguration(JSON.stringify({ ...SECRET, essai_a_blanc: true })), comptesEssaiABlanc: [TITULAIRE] });
    const r = await appeler(h, 'POST', '/action/tresorerie_lire_tableau', { entetes: { Authorization: `Bearer ${TITULAIRE}`, Origin: ORIGINE, 'X-Porte-Essai-A-Blanc': 'true' }, corps: {} });
    assert.equal(r.statut, 400);
    assert.equal(r.json().code, 'essai_a_blanc_impossible');
    assert.equal(h.base.ouvertures(), 0);
  });
  test('T-PR3.18 demandes : le service refuse lui-même un essai à blanc', async () => {
    const p = service();
    await assert.rejects(p.s.executer({ ...NAV(TITULAIRE), aBlanc: true }, DEMANDE), (e) => e.statut === 400 && e.code === 'essai_a_blanc_impossible');
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.18 demandes : mois et vue valides sont servis (mois courant par défaut)', async () => {
    const p = service({ base: fausseBase({ lignes: [ligne({ date_echeance: '2027-02-10', date_saisie: '2027-02-10' })] }) });
    const r = await p.s.executer(NAV(ADRESSE), { ...DEMANDE, mois: '2027-02', vue: 'mois' });
    assert.equal(r.mois, '2027-02');
    assert.equal(r.lignes.length, 1);
    assert.equal(r.mois_courant, '2026-12');
    const rv = await p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue: 'en_retard' });
    assert.equal(rv.vue, 'en_retard');
  });
});

describe('T-PR3.19 lecture seule', () => {
  test('T-PR3.19 lecture seule : une seule transaction « begin read only », rôle de la porte, par_ou = ecran, personne = l\'e-mail vérifié', async () => {
    const p = service();
    await p.s.executer(NAV('Alice@Exemple.test'), DEMANDE);
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => /^begin/.test(x)).length, 1);
    assert.equal(sqls.filter((x) => x === 'begin read only').length, 1);
    assert.equal(sqls.filter((x) => x === 'commit').length, 1);
    assert.ok(sqls.includes(`set local role ${ROLES.navigateur}`));
    const config = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(config.valeurs[0], ESPACE);   // l'espace vient du secret
    assert.equal(config.valeurs[1], ADRESSE);  // la personne : l'e-mail vérifié, en minuscules
    assert.equal(config.valeurs[4], PAR_OU.navigateur);
    assert.equal(PAR_OU.navigateur, 'ecran');
  });
  test('T-PR3.19 lecture seule : le texte du service ne contient ni insert, ni update, ni delete, ni appel à une fonction d\'écriture', () => {
    const texte = readFileSync(new URL('../functions/src/base/tresorerie-base.js', import.meta.url), 'utf8').toLowerCase();
    // PR 4 : les noms d'actions d'écriture sont dans la liste fermée du service ; le SQL d'écriture vit dans tresorerie-ecritures.js, jamais ici.
    for (const mot of ['insert ', 'update ', 'delete ', 'truncate', 'perform ']) assert.ok(!texte.includes(mot), mot);
    assert.doesNotMatch(texte, /public\.tresorerie_(creer|modifier|regler|retirer|marquer|ajouter|changer|decouper|redecouper|delegation|remettre|defaire|saisir|arreter)/);
    const texteOnglets = readFileSync(new URL('../functions/src/base/tresorerie-onglets.js', import.meta.url), 'utf8').toLowerCase();
    assert.ok(!/\b(insert|update|delete)\b/.test(texteOnglets.replace(/\/\/.*$/gm, '')));
  });
  test('T-PR3.19 lecture seule : les colonnes sont nommées (jamais *), les dates et montants sont lus en texte, une seule lecture des échéances', async () => {
    const p = service();
    await p.s.executer(NAV(ADRESSE), DEMANDE);
    assert.ok(!/select\s+\*|\.\*/i.test(SQL_ECHEANCES));
    for (const col of ['date_piece', 'montant_signe', 'date_lue', 'date_saisie', 'date_echeance', 'regle_le', 'delegation_payee_le']) assert.ok(SQL_ECHEANCES.includes(`${col}::text`), col);
    assert.match(SQL_ECHEANCES, /limit 20001$/);
    assert.equal(p.base.sqls().filter((x) => x === SQL_ECHEANCES).length, 1);
    assert.ok(SQL_AUJOURDHUI.includes('::text'));
  });
  test('T-PR3.19 lecture seule : la réponse est en centimes entiers, dates en texte', async () => {
    const p = service({ base: fausseBase({ lignes: [ligne({ montant_signe: '-1234.56' }), ligne({ montant_signe: '1000.00', nom: 'Société B', sens: 'client' })] }) });
    const r = await p.s.executer(NAV(ADRESSE), DEMANDE);
    assert.deepEqual(r.lignes.map((x) => x.montant).sort((a, b) => a - b), [-123456, 100000]);
    assert.ok(r.lignes.every((x) => Number.isInteger(x.montant)));
    assert.equal(r.aujourdhui, '2026-12-15');
    assert.equal(r.lignes[0].echeance, '2026-12-20');
  });
  test('T-PR3.19 lecture seule : enCentimes est exact (jamais de virgule flottante)', () => {
    assert.equal(enCentimes('0.10'), 10);
    assert.equal(enCentimes('0.30'), 30);
    assert.equal(enCentimes('-100.00'), -10000);
    assert.equal(enCentimes('19.99'), 1999);
    assert.equal(enCentimes('1000'), 100000);
    assert.equal(enCentimes('-0.00'), 0);
    assert.equal(enCentimes('0.005'), 1);
    assert.equal(enCentimes('900719925474099.91'), null);   // au-delà des entiers sûrs : jamais un montant faux
    assert.equal(enCentimes('abc'), null);
    assert.equal(enCentimes(null), null);
    assert.equal(enCentimes(12.5), null);
    assert.equal(ligneBrute({ ...ligne(), montant_signe: null }).montant_signe, null);
  });
});

describe('T-PR3.20 journal du serveur', () => {
  test('T-PR3.20 journal : ni montant, ni nom de société, ni e-mail, ni numéro de facture ; seulement action, statut, code, durée', async () => {
    let t = 0;
    const p = service({ maintenant: () => (t += 5), base: fausseBase({ lignes: [ligne({ nom: 'Société Secrète', numero: 'F-SECRET', montant_signe: '-777.00' })] }) });
    await p.s.executer(NAV(ADRESSE), DEMANDE);
    await assert.rejects(p.s.executer(NAV(INTRUS), DEMANDE));
    await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, mois: 'x' }));
    assert.equal(p.evenements.length, 3);
    for (const e of p.evenements) {
      assert.deepEqual(Object.keys(e).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), []);
      assert.equal(e.evenement, 'tresorerie_action');
      assert.equal(e.action, 'tresorerie_lire_tableau');
    }
    const texte = JSON.stringify(p.evenements);
    for (const interdit of ['Secrète', 'F-SECRET', '777', 'exemple.test', 'alice', 'intrus']) assert.ok(!texte.includes(interdit), interdit);
    assert.deepEqual(p.evenements.map((e) => e.statut), ['ok', 'refus', 'refus']);
    assert.deepEqual(p.evenements.map((e) => e.code), [undefined, 'tresorerie_droit_refuse', 'demande_invalide']);
    assert.ok(Number.isInteger(p.evenements[0].dureeMs));
  });
});

describe('T-PR3.21 pannes', () => {
  test('T-PR3.21 pannes : base injoignable : 503 base_injoignable, message en français simple', async () => {
    const p = service({ base: fausseBase({ erreur: 'connexion' }) });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), (e) => refuse(503, 'base_injoignable')(e) && e.message === 'La base a un souci, réessaie dans un instant.');
  });
  test('T-PR3.21 pannes : migration absente (42P01 ou 42883) : 503 non_installe', async () => {
    for (const code of ['42P01', '42883']) {
      const p = service({ base: fausseBase({ erreur: code }) });
      await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), (e) => refuse(503, 'non_installe')(e) && e.message === 'La trésorerie n\'est pas encore installée dans la base de cette maison.', code);
    }
  });
  test('T-PR3.21 pannes : autre erreur de base : 500 avec un code court, sans le texte de la base (qui peut citer une valeur)', async () => {
    const p = service({ base: fausseBase({ erreur: '57014' }) });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), refuse(500, 'erreur_base'));
    assert.equal(p.base.liberes.length, 1);
  });
  test('T-PR3.21 pannes : base non branchée (configuration absente) : 503 porte_non_branchee', async () => {
    const p = service({ config: async () => { throw new ConfigurationAbsente('secret absent'); } });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), (e) => refuse(503, 'porte_non_branchee')(e) && e.message === 'La base n\'est pas encore branchée.');
    assert.equal(p.base.ouvertures(), 0);
  });
  test('T-PR3.21 pannes : plus de 20 000 lignes : 500 trop_de_lignes, jamais une coupe silencieuse', async () => {
    const trop = Array.from({ length: LIGNES_MAX + 1 }, (_, i) => ligne({ echeance_id: `x${i}`, ligne_id: `y${i}` }));
    const p = service({ base: fausseBase({ lignes: trop }) });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), (e) => refuse(500, 'trop_de_lignes')(e) && e.message === 'Le tableau est trop gros pour s\'afficher en entier.');
    const juste = Array.from({ length: LIGNES_MAX }, (_, i) => ligne({ echeance_id: `x${i}`, ligne_id: `y${i}` }));
    const q = service({ base: fausseBase({ lignes: juste }) });
    assert.equal((await q.s.executer(NAV(ADRESSE), { ...DEMANDE, vue: 'sans_date' })).vue, 'sans_date');
  });
  test('T-PR3.21 pannes : une date « aujourd\'hui » illisible donne une erreur claire, pas un tableau faux', async () => {
    const p = service({ base: fausseBase({ aujourdhui: 'hier' }) });
    await assert.rejects(p.s.executer(NAV(ADRESSE), DEMANDE), refuse(500, 'erreur_base'));
  });
  test('T-PR3.21 pannes : tous les messages sont en français et sans valeur', () => {
    for (const [code, m] of Object.entries(MESSAGES_TRESORERIE)) assert.ok(/[a-zé]/.test(m) && !/\d{2,}/.test(m), code);
  });
});

describe('T-PR3.22 « aujourd\'hui » vient de la base', () => {
  test('T-PR3.22 aujourd\'hui : la date de la base décide, pas l\'horloge du serveur (même décalée)', async () => {
    const lignes = [ligne({ date_echeance: '2026-12-10', date_saisie: '2026-12-10' })];
    const avance = service({ maintenant: () => Date.UTC(2031, 5, 1), base: fausseBase({ lignes, aujourdhui: '2026-12-15' }) });
    const retard = service({ maintenant: () => Date.UTC(2020, 0, 1), base: fausseBase({ lignes, aujourdhui: '2026-12-15' }) });
    const a = await avance.s.executer(NAV(ADRESSE), DEMANDE);
    const b = await retard.s.executer(NAV(ADRESSE), DEMANDE);
    assert.deepEqual(a, b);
    assert.equal(a.aujourdhui, '2026-12-15');
    assert.equal(a.mois_courant, '2026-12');
    assert.deepEqual(a.lignes[0].etiquette, { type: 'retard', jours: 5 });
    const lendemain = service({ base: fausseBase({ lignes, aujourdhui: '2026-12-16' }) });
    assert.deepEqual((await lendemain.s.executer(NAV(ADRESSE), DEMANDE)).lignes[0].etiquette, { type: 'retard', jours: 6 });
  });
  test('T-PR3.22 aujourd\'hui : la date vient de tresorerie_aujourdhui(), lue dans la même transaction', async () => {
    const p = service();
    await p.s.executer(NAV(ADRESSE), DEMANDE);
    assert.match(SQL_AUJOURDHUI, /tresorerie_aujourdhui\(\)/);
    const sqls = p.base.sqls();
    assert.ok(sqls.indexOf(SQL_ACCES) < sqls.indexOf(SQL_AUJOURDHUI) && sqls.indexOf(SQL_AUJOURDHUI) < sqls.indexOf(SQL_ECHEANCES));
  });
});

// ————— Outils de la porte HTTP —————
function porte({ base = fausseBase(), config = async () => CONFIG, comptesEssaiABlanc = [] } = {}) {
  const s = creerServiceTresorerie({ lireConfiguration: config, ouvrirConnexion: base.ouvrir, comptesTresorerie: [ADRESSE], comptesTitulaires: [TITULAIRE], journal: () => {} });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: config, lireCleN8n: async () => CLE_N8N, verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => [ADRESSE, TITULAIRE, INTRUS].includes(email), ouvrirConnexion: base.ouvrir, stockage: { ecrire: async () => {}, lire: async () => null },
    servicesEcran: [s], comptesEssaiABlanc, originesParDefaut: () => [ORIGINE],
  });
  return { gestionnaire, base };
}
function requete(methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  return { method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] };
}
function reponse() {
  return {
    statut: null, entetes: {}, corps: undefined, fini: false,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; this.fini = true; return this; },
    end() { this.fini = true; return this; },
    json() { return typeof this.corps === 'string' ? JSON.parse(this.corps) : this.corps; },
  };
}
async function appeler(p, ...args) {
  const res = reponse();
  await p.gestionnaire(requete(...args), res);
  return res;
}

// ————— PR « Trésorerie B » (16/12/2026) : les nouvelles vues passent par la MÊME porte, avec les mêmes droits et la même validation. —————
describe('B vues de la barre : la porte', () => {
  test('B10 une vue inconnue (« urgent », « plus_5000 ») est refusée : 400 demande_invalide, avant la base', async () => {
    const p = service();
    for (const vue of ['urgent', 'plus_5000', 'delegation', 'a_payer', 'tout']) await assert.rejects(p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue }), refuse(400, 'demande_invalide'), vue);
    assert.equal(p.base.ouvertures(), 0);
  });
  test('B10 les nouvelles vues sont servies, avec le champ `vues` (9 clés) et sans aucun champ nouveau par ligne', async () => {
    const p = service({ base: fausseBase({ lignes: [ligne(), ligne({ sens: 'client', montant_signe: '100.00', date_echeance: '2026-10-01', date_saisie: '2026-10-01' })] }) });
    const base = await p.s.executer(NAV(ADRESSE), DEMANDE);
    for (const vue of ['a_encaisser_en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j']) {
      const r = await p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue });
      assert.equal(r.vue, vue);
      assert.deepEqual(Object.keys(r.vues), ['tout', 'a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j', 'a_payer', 'a_recevoir', 'sans_date']);
      for (const l of r.lignes) assert.deepEqual(Object.keys(l).sort(), Object.keys(base.lignes[0]).sort(), vue);
    }
    assert.equal((await p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue: 'a_encaisser_en_retard' })).lignes.length, 1);
    const ancien = await p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue: 'clients_en_retard' });
    assert.equal(ancien.vue, 'a_encaisser_en_retard', 'l\'ancien identifiant est accepté comme alias');
    assert.equal(ancien.lignes.length, 1);
    assert.equal((await p.s.executer(NAV(ADRESSE), { ...DEMANDE, vue: 'a_payer_7j' })).lignes.length, 1);
  });
  for (const vue of ['a_encaisser_en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j']) {
    test(`B13 droits : vue « ${vue} » : un compte hors des listes est refusé (403 tresorerie_droit_refuse) avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(INTRUS), { ...DEMANDE, vue }), refuse(403, 'tresorerie_droit_refuse'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
    for (const voie of ['n8n', 'assistant']) {
      test(`B13 droits : vue « ${vue} » : la voie « ${voie} » est refusée (403 voie_refusee) sans lire la configuration ni ouvrir la base`, async () => {
        const p = service({ tresorerie: [ADRESSE, 'n8n', 'robot'] });
        await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { ...DEMANDE, vue }), refuse(403, 'voie_refusee'));
        assert.equal(p.lectures(), 0);
        assert.equal(p.base.ouvertures(), 0);
      });
    }
    test(`B13 droits : vue « ${vue} » : par la porte HTTP, n8n (clé valide) est refusé 403 voie_refusee avant la base`, async () => {
      const h = porte();
      const r = await appeler(h, 'POST', '/action/tresorerie_lire_tableau', { entetes: N8N, corps: { vue } });
      assert.equal(r.statut, 403);
      assert.equal(r.json().code, 'voie_refusee');
      assert.equal(h.base.ouvertures(), 0);
    });
    test(`B13 droits : vue « ${vue} » : la base ferme (tresorerie_acces_ouvert() faux) : 403, rien n'est lu`, async () => {
      const p = service({ base: fausseBase({ ouvert: false }) });
      await assert.rejects(p.s.executer(NAV(TITULAIRE), { ...DEMANDE, vue }), refuse(403, 'tresorerie_droit_refuse'));
      assert.ok(!p.base.sqls().includes(SQL_ECHEANCES));
    });
  }
});

describe('T60 (199) le montant payé et la facture d\'aujourd\'hui : la porte', () => {
  const payee = () => ligne({ ligne_id: 'L-199', regle_le: '2026-12-10', montant_signe: '-1200.00' });
  const ECART = { ligne_id: 'L-199', nb_parts: 1, montant_paye: '1200.00', total_ligne: '1200.00', montant_facture: '1100.00', ecart: '100.00', sens_change: false };
  const lire = async (base) => (await service({ base }).s.executer(NAV(ADRESSE), DEMANDE)).lignes;
  test('C17 vue des écarts absente : le tableau répond, `ecart_paye` nul, la vue n\'est jamais lue', async () => {
    const base = fausseBase({ lignes: [payee()] });
    const lignes = await lire(base);
    assert.deepEqual(lignes.map((l) => l.ecart_paye), [null]);
    assert.ok(!base.sqls().includes(SQL_ECARTS_PAYES));
  });
  test('C3 vue présente : la ligne payée reçoit l\'écart en centimes, dans la même transaction que les échéances', async () => {
    const base = fausseBase({ lignes: [payee()], ecarts: [ECART] });
    const lignes = await lire(base);
    assert.deepEqual(lignes[0].ecart_paye, { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false });
    assert.equal(base.journal.filter((j) => j.sql.startsWith('begin')).length, 1);
    assert.ok(base.sqls().indexOf(SQL_ECARTS_PAYES) > base.sqls().indexOf(SQL_ECHEANCES));
    assert.ok(!/select\s+\*|\.\*/i.test(SQL_ECARTS_PAYES));
  });
});

describe('T60 lot B (200) « même facture sur deux lignes » : la porte', () => {
  const lignes = () => [ligne({ ligne_id: 'L-M' }), ligne({ echeance_id: 'e-a', ligne_id: 'L-A', regle_le: '2026-12-10' })];
  const COUPLE = { ligne_gardee_id: 'L-M', ligne_payee_id: 'L-A', payee_le: '2026-12-10', deux_payees: false, report_possible: true, gardee_echeance: '2026-12-20', payee_montant: '1200.00', payee_moyen: 'cheque' };
  const lire = async (base) => (await service({ base }).s.executer(NAV(ADRESSE), DEMANDE)).lignes;
  test('B14 vue ou geste absents : le tableau répond, `meme_payee` nul, la vue n\'est jamais lue', async () => {
    const base = fausseBase({ lignes: lignes() });
    assert.ok((await lire(base)).every((l) => l.meme_payee === null));
    assert.ok(!base.sqls().includes(SQL_MEME_PAYEE));
  });
  test('B1 vue présente : les deux lignes portent le couple, dans la même transaction', async () => {
    const base = fausseBase({ lignes: lignes(), memes: [COUPLE] });
    const par = Object.fromEntries((await lire(base)).map((l) => [l.ligne_id, l.meme_payee]));
    const commun = { payee_le: '2026-12-10', deux_payees: false, report_possible: true, echeance_gardee: '2026-12-20', montant: 120000, moyen: 'cheque' };
    assert.deepEqual(par['L-M'], { role: 'gardee', autre_ligne_id: 'L-A', ...commun });
    assert.deepEqual(par['L-A'], { role: 'payee', autre_ligne_id: 'L-M', ...commun });
    assert.equal(base.journal.filter((j) => j.sql.startsWith('begin')).length, 1);
    assert.ok(!/select\s+\*|\.\*/i.test(SQL_MEME_PAYEE));
  });
  test('B14 « installée » demande aussi le droit d\'exécuter le geste', () => {
    assert.ok(SQL_MEME_PAYEE_INSTALLEE.includes("coalesce(has_function_privilege('porte', to_regprocedure('public.tresorerie_reporter_paiement(uuid,uuid)'), 'execute'), false)"));
  });
});
