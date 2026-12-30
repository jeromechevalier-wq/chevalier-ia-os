// Module Trésorerie, PR 4 : les PORTES d'écriture et les lectures des fenêtres (functions/src/base/tresorerie-ecritures.js et tresorerie-base.js). Faux PostgreSQL, aucune base réelle, aucun réseau.
// Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €). Le vrai PostgreSQL (les fonctions de la migration 082 appelées par ces actions) : outils/base/tester-tresorerie-ecriture.mjs (hors coche).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceTresorerie, ACTIONS_TRESORERIE, ACTIONS_LECTURE_TRESORERIE, SQL_ACCES, SQL_DOUBLONS_INSTALLES, SQL_SOCIETES, SQL_ECARTS_INSTALLES, SQL_ECARTS_PAYES, SQL_MEME_PAYEE_INSTALLEE, SQL_MEME_PAYEE, SQL_FENETRE_ECHEANCES, SQL_TYPES_DES_LIGNES, SQL_HISTORIQUE, SQL_RETIREES, SQL_DOUBLON, REFUS_BASE, entreesDeHistorique,
} from '../functions/src/base/tresorerie-base.js';
import { ECRITURES, ACTIONS_ECRITURE, centimesEnTexte } from '../functions/src/base/tresorerie-ecritures.js';
import { ACTIONS_REPRISE, ACTIONS_REPRISE_ECRITURE } from '../functions/src/base/tresorerie-reprise-porte.js';

const ESPACE = 'espace-essai';
const ADRESSE = 'alice@exemple.test';
const INTRUS = 'intrus@exemple.test';
const CONFIG = { espace: ESPACE };
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple|mdp-essai/.test(String(e.message));

/** Faux `pg` : note chaque requête ; `reponses` : (sql, valeurs) → { rows } ou lève. */
function fausseBase({ ouvert = true, reponses = () => null, erreurConnexion = false } = {}) {
  const journal = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    if (erreurConnexion) throw new ErreurConnexionBase('08006');
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
        if (sql === SQL_DOUBLONS_INSTALLES) return { rows: [{ installee: true }] };   // T2 : la migration 101 est en place
        if (sql === 'select public.tresorerie_aujourdhui()::text as aujourdhui') return { rows: [{ aujourdhui: '2026-12-15' }] };
        const r = reponses(sql, valeurs);
        if (r) return r;
        if (/^select e\.id from public\.tresorerie_echeances e where e\.ligne_id/.test(sql)) return { rows: [{ id: U2 }] };   // D2a : l'échéance du mouvement saisi
        return { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql), appelsMetier: () => journal.filter((j) => /^select public\.tresorerie_/.test(j.sql) && j.sql !== SQL_ACCES) };
}

function service({ base = fausseBase(), tresorerie = [ADRESSE], titulaires = [] } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({ lireConfiguration: async () => { lectures += 1; return CONFIG; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: titulaires, journal: (e) => evenements.push(e) });
  return { s, base, evenements, lectures: () => lectures };
}

/** Une demande valide pour chaque action (le minimum). */
const DEMANDES = {
  tresorerie_regler: { echeance_id: U1, date: '2026-12-15', moyen: 'virement' },
  tresorerie_remettre_a_payer: { echeance_id: U1 },
  tresorerie_changer_date: { echeance_id: U1, date: '2026-12-31' },
  tresorerie_decouper: { ligne_id: U1, parts: [{ date: '2026-12-15', montant: 5000 }, { date: '2027-01-15', montant: 5000 }] },
  tresorerie_redecouper_reste: { ligne_id: U1, parts: [{ montant: 3333 }, { montant: 3334 }] },
  tresorerie_marquer_urgent: { ligne_id: U1, urgent: true },
  tresorerie_corriger_ligne: { ligne_id: U1, champs: { montant: 12050, numero: 'F-9' } },
  tresorerie_delegation: { echeance_id: U1, delegation: true },
  tresorerie_delegation_payee: { echeance_id: U1, date: '2026-12-20' },
  tresorerie_retirer_ligne: { ligne_id: U1, raison: 'Doublon' },
  tresorerie_remettre_ligne: { ligne_id: U1 },
  tresorerie_defaire: { historique_id: U2 },
  tresorerie_ajouter_ligne: { societe_id: U1, numero: 'F-1', date_piece: '2026-12-01', montant: 10000, date_echeance: '2026-12-31', moyen: 'virement' },
  tresorerie_lire_fenetre: {},
  tresorerie_lire_historique: { ligne_id: U1 },
  tresorerie_lire_retirees: {},
  tresorerie_chercher_doublon: { societe_id: U1, numero: 'F-1' },
  // PR 5 : sociétés et dépenses qui reviennent
  tresorerie_lire_societes: {},
  tresorerie_lire_repetitions: {},
  tresorerie_creer_societe: { nom: 'Société A', sens: 'fournisseur' },
  tresorerie_modifier_societe: { societe_id: U1, champs: { nom: 'Société B', fournisseur_id: null } },
  tresorerie_fusionner_societes: { garder_id: U1, absorber_id: U2 },
  tresorerie_creer_repetition: { societe_id: U1, periodicite: 'mois', jour: 15, montant: 10000, moyen: 'virement' },
  tresorerie_modifier_repetition: { repetition_id: U1, champs: { montant: 12000, jour: 20 } },
  tresorerie_arreter_repetition: { repetition_id: U1 },
  // PR 6 : la Prévision
  tresorerie_lire_prevision: {},
  tresorerie_exporter_excel: {},   // PR 7
  tresorerie_lire_copie: {},   // PR 8
  tresorerie_lire_courriel: {},   // PR 9
  tresorerie_apercu_courriel: {},   // PR 9
  tresorerie_lire_tous_les_mois: {},   // la recherche dans les autres mois
  // T2 : les doublons possibles
  tresorerie_lire_doublons: {},
  tresorerie_lire_historique_global: { du: '2026-12-15', au: '2026-12-15' },   // H1 (17/12/2026) : l'écran « Historique » (tests propres : tresorerie-historique-global-porte.test.js)
  tresorerie_relier: { ligne_achats_id: U1, ligne_autre_id: U2 },
  tresorerie_reporter_paiement: { ligne_gardee_id: U1, ligne_payee_id: U2 },
  tresorerie_pas_doublon: { ligne_a_id: U1, ligne_b_id: U2 },
  tresorerie_saisir_solde: { montant: 125000, date: '2026-12-15' },
  tresorerie_ajouter_mouvement: { sens: 'sortie', avec_qui: { genre: 'organisation', id: U1 }, montant: 10000, echeance: '2026-12-31' },   // D2a (tests propres : tresorerie-mouvement-porte.test.js)
};

describe('T-PR4.1 la liste des actions est fermée et chaque action est servie', () => {
  test('T-PR4.1 lectures + écritures = la liste fermée, écrite nom par nom', () => {
    assert.deepEqual([...ACTIONS_TRESORERIE].sort(), [...ACTIONS_LECTURE_TRESORERIE, ...ACTIONS_ECRITURE, ...ACTIONS_REPRISE_ECRITURE].sort());   // PR 10 : la reprise a ses propres tests (tests/tresorerie-reprise.test.js)
    assert.ok(Object.isFrozen(ACTIONS_TRESORERIE) && Object.isFrozen(ECRITURES));
    for (const a of ACTIONS_TRESORERIE.filter((x) => x !== 'tresorerie_lire_tableau' && !ACTIONS_REPRISE.includes(x))) assert.ok(a in DEMANDES, a);
  });
  for (const [action, demande] of Object.entries(DEMANDES)) {
    test(`T-PR4.1 ${action} : une demande valide est servie`, async () => {
      const p = service();
      const r = await p.s.executer(NAV(), { action, ...demande });
      assert.equal(r.ok, true);
    });
  }
});

describe('T-PR4.2 droits : la voie, la personne et la base, AVANT toute écriture', () => {
  for (const [action, demande] of Object.entries(DEMANDES)) {
    test(`T-PR4.2 ${action} : un compte non listé est refusé avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(INTRUS), { action, ...demande }), refuse(403, 'tresorerie_droit_refuse'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
    test(`T-PR4.2 ${action} : n8n, l'assistant, un robot et la routine sont refusés (voie)`, async () => {
      const p = service({ tresorerie: [ADRESSE, 'n8n', 'robot'] });
      // M1 (24/12/2026) : les voies `assistant_claude` et `assistant_chatgpt` lisent désormais (essais M1.x, mcp-tresorerie-lecture.test.js) ; tout le reste leur reste refusé.
      const lue = ['tresorerie_lire_prevision', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions'].includes(action);
      for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', 'robot_copie']) {
        if (lue && voie.startsWith('assistant_')) continue;
        await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action, ...demande }), refuse(403, 'voie_refusee'));
      }
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
    test(`T-PR4.2 ${action} : un essai à blanc est refusé`, async () => {
      const p = service();
      await assert.rejects(p.s.executer({ ...NAV(), aBlanc: true }, { action, ...demande }), (e) => e.statut === 400 && e.code === 'essai_a_blanc_impossible');
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('T-PR4.2 la base ferme malgré la liste du serveur : 403, aucune fonction d\'écriture appelée', async () => {
    for (const [action, demande] of Object.entries(DEMANDES)) {
      const p = service({ base: fausseBase({ ouvert: false }) });
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(403, 'tresorerie_droit_refuse'));
      assert.equal(p.base.appelsMetier().length, 0, action);
    }
  });
});

describe('T-PR4.3 la forme de la demande est contrôlée avant la base', () => {
  const mauvaises = [
    ['une clé inconnue', 'tresorerie_regler', { echeance_id: U1, role: 'proprietaire' }],
    ['une identité venue de la demande', 'tresorerie_regler', { echeance_id: U1, utilisateur: 'x@exemple.test' }],
    ['un espace venu de la demande', 'tresorerie_marquer_urgent', { ligne_id: U1, urgent: true, espace: 'autre' }],
    ['un identifiant qui n\'est pas un UUID', 'tresorerie_regler', { echeance_id: 'abc' }],
    ['une date impossible (30 février)', 'tresorerie_changer_date', { echeance_id: U1, date: '2026-02-30' }],
    ['une date mal écrite', 'tresorerie_changer_date', { echeance_id: U1, date: '15/12/2026' }],
    ['un moyen inconnu', 'tresorerie_regler', { echeance_id: U1, moyen: 'bitcoin' }],
    ['un montant à virgule', 'tresorerie_decouper', { ligne_id: U1, parts: [{ montant: 50.5 }] }],
    ['un montant négatif', 'tresorerie_decouper', { ligne_id: U1, parts: [{ montant: -5 }] }],
    ['aucune part', 'tresorerie_decouper', { ligne_id: U1, parts: [] }],
    ['trop de parts', 'tresorerie_decouper', { ligne_id: U1, parts: Array.from({ length: 37 }, () => ({ montant: 100 })) }],
    ['une raison vide', 'tresorerie_retirer_ligne', { ligne_id: U1, raison: '   ' }],
    ['une raison trop longue', 'tresorerie_retirer_ligne', { ligne_id: U1, raison: 'x'.repeat(501) }],
    ['une correction vide', 'tresorerie_corriger_ligne', { ligne_id: U1, champs: {} }],
    ['un champ de correction inconnu', 'tresorerie_corriger_ligne', { ligne_id: U1, champs: { archive_le: '2026-01-01' } }],
    ['un booléen en texte', 'tresorerie_marquer_urgent', { ligne_id: U1, urgent: 'oui' }],
    ['une société et une nouvelle société à la fois', 'tresorerie_ajouter_ligne', { societe_id: U1, societe: { nom: 'Société A', sens: 'fournisseur' }, montant: 100 }],
    ['ni société ni nouvelle société', 'tresorerie_ajouter_ligne', { montant: 100 }],
    ['un montant à zéro', 'tresorerie_ajouter_ligne', { societe_id: U1, montant: 0 }],
    ['une famille inconnue', 'tresorerie_ajouter_ligne', { societe_id: U1, montant: 100, famille: 'salaire' }],
    ['une répétition sans date d\'échéance', 'tresorerie_ajouter_ligne', { societe_id: U1, montant: 100, repetition: 'mois' }],
    ['un sens inconnu', 'tresorerie_ajouter_ligne', { societe: { nom: 'Société A', sens: 'ami' }, montant: 100 }],
    ['une recherche de doublon sans numéro', 'tresorerie_chercher_doublon', { societe_id: U1 }],
    ['une recherche de doublon sans société ni nom', 'tresorerie_chercher_doublon', { numero: 'F-1' }],
  ];
  for (const [libelle, action, demande] of mauvaises) {
    test(`T-PR4.3 ${libelle} : 400 avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(400, 'demande_invalide'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('T-PR4.3 une demande qui n\'est pas un objet est refusée', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(), [DEMANDES.tresorerie_regler]), (e) => e.statut === 404);
  });
});

describe('T-PR4.4 une écriture = UNE transaction « begin » ; une lecture = « begin read only »', () => {
  test('T-PR4.4 écriture : un seul begin (en écriture), rôle de la porte, par_ou = ecran, personne = l\'e-mail vérifié, un seul commit', async () => {
    const p = service();
    await p.s.executer(NAV('Alice@Exemple.test'), { action: 'tresorerie_regler', ...DEMANDES.tresorerie_regler });
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin').length, 1);
    assert.equal(sqls.filter((x) => x === 'begin read only').length, 0);
    assert.equal(sqls.filter((x) => x === 'commit').length, 1);
    const config = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(config.valeurs[1], ADRESSE);
    assert.equal(config.valeurs[4], 'ecran');
  });
  for (const action of ACTIONS_LECTURE_TRESORERIE.filter((a) => a !== 'tresorerie_lire_tableau' && !ACTIONS_REPRISE.includes(a))) {
    test(`T-PR4.4 ${action} : transaction en lecture seule`, async () => {
      const p = service();
      await p.s.executer(NAV(), { action, ...DEMANDES[action] });
      const debut = ['tresorerie_exporter_excel', 'tresorerie_apercu_courriel', 'tresorerie_lire_historique_global'].includes(action) ? 'begin isolation level repeatable read read only' : 'begin read only';   // l'Excel : cinq lectures du même état (PR 7)
      assert.equal(p.base.sqls().filter((x) => x === debut).length, 1);
      assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 0);
    });
  }
  test('T-PR4.4 les écritures appellent la bonne fonction de la base, avec des PARAMÈTRES (jamais une valeur dans le texte SQL)', async () => {
    const attendu = {
      tresorerie_regler: 'tresorerie_regler', tresorerie_remettre_a_payer: 'tresorerie_remettre_a_payer', tresorerie_changer_date: 'tresorerie_changer_date', tresorerie_decouper: 'tresorerie_decouper',
      tresorerie_redecouper_reste: 'tresorerie_redecouper_reste', tresorerie_marquer_urgent: 'tresorerie_marquer_urgent', tresorerie_corriger_ligne: 'tresorerie_corriger_ligne',
      tresorerie_delegation: 'tresorerie_delegation(', tresorerie_delegation_payee: 'tresorerie_delegation_payee', tresorerie_retirer_ligne: 'tresorerie_retirer_ligne', tresorerie_remettre_ligne: 'tresorerie_remettre_ligne',
      tresorerie_defaire: 'tresorerie_defaire',
    };
    for (const [action, fonction] of Object.entries(attendu)) {
      const p = service();
      await p.s.executer(NAV(), { action, ...DEMANDES[action] });
      const appels = p.base.appelsMetier();
      assert.equal(appels.length, 1, action);
      assert.ok(appels[0].sql.includes(fonction), `${action} → ${appels[0].sql}`);
      assert.ok(!/\d{4}-\d{2}-\d{2}|F-9|Doublon|1111/.test(appels[0].sql), 'aucune valeur dans le SQL');
      assert.ok(appels[0].valeurs.length >= 1);
    }
  });
  test('T-PR4.4 le détail des paramètres : payer, changer la date, urgent, retirer', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 });
    await p.s.executer(NAV(), { action: 'tresorerie_changer_date', echeance_id: U1, date: '2026-12-31' });
    await p.s.executer(NAV(), { action: 'tresorerie_marquer_urgent', ligne_id: U1, urgent: false });
    await p.s.executer(NAV(), { action: 'tresorerie_retirer_ligne', ligne_id: U1, raison: '  Doublon  ' });
    assert.deepEqual(p.base.appelsMetier().map((a) => a.valeurs), [[U1, null, null], [U1, '2026-12-31'], [U1, false], [U1, 'Doublon']]);
  });
});

describe('T-PR4.5 montants en centimes entiers, jamais de virgule flottante', () => {
  test('T-PR4.5 centimesEnTexte est exact', () => {
    assert.equal(centimesEnTexte(10), '0.10');
    assert.equal(centimesEnTexte(30), '0.30');
    assert.equal(centimesEnTexte(10000), '100.00');
    assert.equal(centimesEnTexte(123456), '1234.56');
    assert.equal(centimesEnTexte(0), '0.00');
  });
  test('T-PR4.5 un découpage : les parts partent en JSON avec leurs montants exacts', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_decouper', ligne_id: U1, parts: [{ date: '2026-12-15', montant: 3333 }, { montant: 3333 }, { date: '2027-02-15', montant: 3334 }] });
    const [appel] = p.base.appelsMetier();
    assert.deepEqual(JSON.parse(appel.valeurs[1]), [{ date: '2026-12-15', montant: 33.33 }, { date: null, montant: 33.33 }, { date: '2027-02-15', montant: 33.34 }]);
  });
  test('T-PR4.5 une correction de montant : centimes → euros exacts', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_corriger_ligne', ligne_id: U1, champs: { montant: 12050, date_echeance: '2027-01-10', moyen: null, avoir: false } });
    const [appel] = p.base.appelsMetier();
    assert.deepEqual(JSON.parse(appel.valeurs[1]), { montant_ttc: 120.5, date_echeance: '2027-01-10', moyen: null, avoir: false });
  });
});

describe('T-PR4.6 « + Facture » : société nouvelle ou existante, retenues, dépense qui revient, tout dans UNE transaction', () => {
  const reponses = (sql) => {
    if (sql.includes('tresorerie_creer_societe')) return { rows: [{ r: { ok: true, id: U2, avertissements: [{ code: 'nom_proche', message: 'Une société au nom très proche existe déjà' }] } }] };
    if (sql.includes('tresorerie_ajouter_ligne')) return { rows: [{ r: { ok: true, id: U1, echeance_id: 'e-1', avertissements: [{ code: 'doublon_probable', message: 'Une pièce de cette société porte déjà ce numéro' }] } }] };
    if (sql.includes('from public.tresorerie_societes')) return { rows: [{ famille: 'normal', salaires: false }] };
    return null;
  };
  test('T-PR4.6 société nouvelle : création puis ligne ; les avertissements de la base remontent', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe: { nom: ' Société A ', sens: 'client' }, famille: 'tva', salaires: false, numero: 'F-1', date_piece: '2026-12-01', montant: 10000, date_echeance: '2026-12-31' });
    const appels = p.base.appelsMetier();
    assert.equal(appels.length, 2);
    assert.ok(appels[0].sql.includes('tresorerie_creer_societe') && appels[1].sql.includes('tresorerie_ajouter_ligne'));
    assert.deepEqual(appels[0].valeurs, ['Société A', 'client', 'tva', false]);
    assert.equal(appels[1].valeurs[0], U2, 'la ligne est rattachée à la société créée');
    assert.equal(appels[1].valeurs[3], '100.00');
    assert.equal(r.societe_id, U2);
    assert.equal(r.echeance_id, 'e-1');
    assert.deepEqual(r.avertissements.map((a) => a.code), ['nom_proche', 'doublon_probable']);
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 1);
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 1);
  });
  test('SF-4 « + Facture » avec une société nouvelle, sans famille envoyée : créée « normal » comme avant', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe: { nom: 'Société A', sens: 'client' }, montant: 10000 });
    assert.deepEqual(p.base.appelsMetier()[0].valeurs, ['Société A', 'client', 'normal', false]);
    assert.equal(r.societe_id, U2);
  });
  test('SF-4 réunir deux sociétés : l’avertissement « familles différentes » de la base ne sort pas, les autres si', async () => {
    const avertissements = [{ code: 'sens_different', message: 'L\'une est un client et l\'autre un fournisseur' }, { code: 'famille_differente', message: 'Les deux familles étaient différentes' }];
    const p = service({ base: fausseBase({ reponses: (sql) => (sql.includes('fusionner') ? { rows: [{ r: { ok: true, id: U1, lignes: 2, repetitions: 1, avertissements } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_fusionner_societes', garder_id: U1, absorber_id: U2 });
    assert.deepEqual(r.avertissements.map((a) => a.code), ['sens_different']);
  });
  test('T-PR4.6 société existante, retenues différentes : la fiche est mise à jour avant la ligne ; identiques : pas de mise à jour', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, famille: 'cotisations', salaires: true, montant: 5000 });
    const sqls = p.base.appelsMetier().map((a) => a.sql);
    assert.ok(sqls.some((x) => x.includes('tresorerie_modifier_societe')));
    const q = service({ base: fausseBase({ reponses }) });
    await q.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, famille: 'normal', salaires: false, montant: 5000 });
    assert.ok(!q.base.appelsMetier().some((a) => a.sql.includes('tresorerie_modifier_societe')));
    const r = service({ base: fausseBase({ reponses }) });
    await r.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, montant: 5000 });
    assert.ok(!r.base.sqls().some((x) => x.includes('from public.tresorerie_societes')), 'ni famille ni marque donnée : la fiche n\'est pas touchée');
  });
  test('T-PR4.6 seules les clés REÇUES partent à la fiche de la société (D1)', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, famille: 'cotisations', montant: 5000 });
    const m = p.base.appelsMetier().find((x) => x.sql.includes('tresorerie_modifier_societe'));
    assert.deepEqual(JSON.parse(m.valeurs[1]), { famille: 'cotisations' });
    const q = service({ base: fausseBase({ reponses }) });
    await q.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, salaires: false, montant: 5000 });
    assert.ok(!q.base.appelsMetier().some((x) => x.sql.includes('tresorerie_modifier_societe')), 'salaires déjà faux : rien à écrire');
  });
  test('T-PR4.6 (PR 5) « Cette dépense revient » : la répétition part de la ligne déjà saisie (jamais de doublon), dans la même transaction', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, montant: 15050, date_echeance: '2027-01-31', repetition: 'trimestre', moyen: 'prelevement' });
    const appels = p.base.appelsMetier();
    const rep = appels.at(-1);
    assert.ok(rep.sql.includes('tresorerie_creer_repetition_depuis_ligne'));
    assert.deepEqual(rep.valeurs, [U1, 'trimestre'], 'la ligne saisie (U1) et la périodicité : le jour, le montant et le moyen sont pris sur la ligne par la base');
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 1);
  });
  test('T-PR4.6 « Non » ne crée aucune répétition', async () => {
    const p = service({ base: fausseBase({ reponses }) });
    await p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, montant: 5000, date_echeance: '2027-01-31', repetition: 'non' });
    assert.ok(!p.base.appelsMetier().some((a) => a.sql.includes('creer_repetition')));
  });
  test('T-PR4.6 un refus au milieu (société déjà là) : rien d\'autre n\'est appelé, 409', async () => {
    const e = Object.assign(new Error('texte interne 100,00 € Société A'), { code: 'P0001', detail: 'societe_existe' });
    const p = service({ base: fausseBase({ reponses: (sql) => { if (sql.includes('tresorerie_creer_societe')) throw e; return null; } }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe: { nom: 'Société A', sens: 'client' }, montant: 100 }), refuse(409, 'societe_existe'));
    assert.ok(!p.base.appelsMetier().some((a) => a.sql.includes('tresorerie_ajouter_ligne')));
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 0);
  });
});

describe('T-PR4.7 les refus de la base sont traduits (jamais le texte de pg, jamais une valeur)', () => {
  for (const [detail, [statut]] of Object.entries(REFUS_BASE)) {
    test(`T-PR4.7 ${detail} → ${statut}, phrase du service`, async () => {
      const e = Object.assign(new Error('texte interne 100,00 € Société A alice@exemple.test'), { code: 'P0001', detail });
      const p = service({ base: fausseBase({ reponses: () => { throw e; } }) });
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), (x) => x.statut === statut && !/100|Société|exemple/.test(x.message) && x.message.length > 5);
    });
  }
  test('T-PR4.7 un code inconnu, une base injoignable, une table absente, une saisie refusée par PostgreSQL', async () => {
    const lever = (code, detail, constraint) => service({ base: fausseBase({ reponses: () => { throw Object.assign(new Error('interne 100,00 €'), { code, detail, constraint }); } }) });
    await assert.rejects(lever('P0001', 'inconnu').s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(500, 'erreur_base'));
    await assert.rejects(lever('42P01').s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(503, 'non_installe'));
    await assert.rejects(lever('22P02').s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(400, 'demande_invalide'));
    await assert.rejects(lever('23505').s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(409, 'conflit_autre'));
    await assert.rejects(lever('23505', undefined, 'tresorerie_societes_nom_cle').s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(409, 'conflit'));
    const p = service({ base: fausseBase({ erreurConnexion: true }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }), refuse(503, 'base_injoignable'));
  });
  test('T-PR4.7 un refus annule la transaction (rollback, jamais de commit)', async () => {
    const e = Object.assign(new Error('x'), { code: 'P0001', detail: 'ligne_retiree' });
    const p = service({ base: fausseBase({ reponses: () => { throw e; } }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_regler', echeance_id: U1 }));
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 0);
    assert.ok(p.base.sqls().includes('rollback'));
  });
});

describe('T-PR4.8 le journal du serveur ne reçoit jamais une valeur', () => {
  test('T-PR4.8 ni montant, ni société, ni e-mail, ni numéro, ni motif : action, statut, code, durée', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_retirer_ligne', ligne_id: U1, raison: 'Motif secret 100,00 €' });
    await assert.rejects(p.s.executer(NAV(INTRUS), { action: 'tresorerie_regler', echeance_id: U1 }));
    for (const ev of p.evenements) {
      assert.deepEqual(Object.keys(ev).sort().filter((k) => !['code'].includes(k)), ['action', 'dureeMs', 'evenement', 'statut']);
      assert.ok(!/secret|100|exemple|F-/.test(JSON.stringify(ev)));
    }
    assert.equal(p.evenements.length, 2);
  });
});

describe('T-PR4.9 les lectures des fenêtres', () => {
  test('T-PR4.9 fenêtre : sociétés + factures pas payées en centimes entiers, triées par nom puis échéance ; la ligne cliquée est demandée par son identifiant', async () => {
    const rows = [
      { echeance_id: 'e2', ligne_id: 'l2', societe_id: 's2', origine: 'saisie', nom: 'Société B', sens: 'fournisseur', famille: 'normal', salaires: false, numero: 'F-2', date_piece: '2026-12-01', montant: '1000.00', montant_piece: '1000.00', montant_signe: '-1000.00', avoir: false, date_lue: null, date_saisie: '2026-12-10', date_echeance: '2026-12-10', regle_le: null, moyen: null, delegation: false, delegation_payee_le: null, urgent: true, a_confirmer: false, rang: 1, nb_parts: 1, sans_montant: false, est_solde: false },
      { echeance_id: 'e1', ligne_id: 'l1', societe_id: null, origine: 'achats', nom: 'société a', sens: 'fournisseur', famille: 'normal', salaires: false, numero: null, date_piece: null, montant: null, montant_piece: null, montant_signe: null, avoir: false, date_lue: null, date_saisie: null, date_echeance: null, regle_le: null, moyen: null, delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, sans_montant: true, est_solde: false },
      { echeance_id: 'e3', ligne_id: 'l3', societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'cotisations', salaires: true, numero: 'F-3', date_piece: '2026-11-01', montant: '0.10', montant_piece: '0.10', montant_signe: '-0.10', avoir: false, date_lue: '2026-11-30', date_saisie: null, date_echeance: '2026-11-30', regle_le: '2026-12-01', moyen: 'cheque', delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: true, rang: 1, nb_parts: 1, sans_montant: false, est_solde: true },
    ];
    const base = fausseBase({ reponses: (sql) => (sql === SQL_SOCIETES ? { rows: [{ id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'cotisations', salaires: true }] } : sql === SQL_FENETRE_ECHEANCES ? { rows } : null) });
    const p = service({ base });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_fenetre', echeance_id: U1 });
    assert.deepEqual(r.echeances.map((e) => e.echeance_id), ['e3', 'e1', 'e2'], 'nom (sans casse ni accent) puis échéance, sans date en dernier');
    assert.deepEqual(r.echeances.map((e) => e.montant), [10, null, 100000]);
    assert.equal(r.echeances[0].solde, true);
    assert.equal(r.echeances[1].sans_montant, true);
    assert.equal(r.aujourdhui, '2026-12-15');
    assert.deepEqual(r.societes, [{ id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'cotisations', salaires: true }]);
    assert.deepEqual(base.journal.find((j) => j.sql === SQL_FENETRE_ECHEANCES).valeurs, [U1]);
    assert.ok(!/select\s+\*|\.\*/i.test(SQL_FENETRE_ECHEANCES) && SQL_FENETRE_ECHEANCES.includes('date_echeance::text') && SQL_FENETRE_ECHEANCES.includes('montant_signe::text'));
  });
  test('TD.16 fenêtre : le type de chaque ligne vient de UNE requête (lue avec les identifiants des lignes), l\'ancien modèle et « sans type » disent pourquoi', async () => {
    const rows = ['l1', 'l2', 'l3', 'l1'].map((ligne, i) => ({ echeance_id: `e${i + 1}`, ligne_id: ligne, nom: `Fiche ${i + 1}`, sens: 'fournisseur', famille: 'normal', montant: '10.00', montant_signe: '-10.00', date_echeance: '2026-12-20', rang: 1, nb_parts: 1 }));
    const types = [
      { ligne_id: 'l1', ancien_modele: false, code: 'organisme', nom: 'Organisme', couleur: '#8a9bb4' },
      { ligne_id: 'l2', ancien_modele: false, code: null, nom: null, couleur: null },
      { ligne_id: 'l3', ancien_modele: true, code: null, nom: null, couleur: null },
    ];
    const base = fausseBase({ reponses: (sql) => (sql === SQL_SOCIETES ? { rows: [] } : sql === SQL_FENETRE_ECHEANCES ? { rows } : sql === SQL_TYPES_DES_LIGNES ? { rows: types } : null) });
    const r = await service({ base }).s.executer(NAV(), { action: 'tresorerie_lire_fenetre', echeance_id: U1 });
    const par = Object.fromEntries(r.echeances.map((e) => [e.echeance_id, [e.type?.code ?? null, e.type_raison]]));
    assert.deepEqual(par, { e1: ['organisme', null], e2: [null, 'sans_type'], e3: [null, 'ancien_modele'], e4: ['organisme', null] });
    const appels = base.journal.filter((j) => j.sql === SQL_TYPES_DES_LIGNES);
    assert.equal(appels.length, 1, 'une seule lecture des types pour toute la fenêtre');
    assert.deepEqual(appels[0].valeurs, [['l1', 'l2', 'l3']], 'les identifiants de lignes, sans doublon');
    // La requête ne lit que les types protégés (code rempli), des liens ACTIFS, dans l'espace courant, et jamais « select * ».
    assert.ok(/e\.code is not null/.test(SQL_TYPES_DES_LIGNES) && /\.actif/.test(SQL_TYPES_DES_LIGNES) && /espace_obligatoire\(\)/.test(SQL_TYPES_DES_LIGNES) && !/select\s+\*|\.\*/i.test(SQL_TYPES_DES_LIGNES));
    const vide = fausseBase({ reponses: (sql) => (sql === SQL_SOCIETES ? { rows: [] } : sql === SQL_FENETRE_ECHEANCES ? { rows: [] } : null) });
    await service({ base: vide }).s.executer(NAV(), { action: 'tresorerie_lire_fenetre', echeance_id: U1 });
    assert.equal(vide.journal.filter((j) => j.sql === SQL_TYPES_DES_LIGNES).length, 0, 'aucune ligne : aucune lecture des types');
  });
  test('T-PR4.9 historique : seul le DERNIER changement non défait est défaisable (même règle que la base)', () => {
    const rows = [
      { id: 'h5', action: 'defaire', qui: 'a@exemple.test', annule_id: 'h4' },
      { id: 'h4', action: 'regler', qui: 'a@exemple.test', annule_id: null },
      { id: 'h3', action: 'changer_date', qui: 'a@exemple.test', annule_id: null },
      { id: 'h2', action: 'creer_ligne', qui: 'a@exemple.test', annule_id: null },
    ];
    const e = entreesDeHistorique(rows);
    assert.deepEqual(e.filter((x) => x.defaisable).map((x) => x.id), ['h3']);
    assert.deepEqual(e.filter((x) => x.defait).map((x) => x.id), ['h4']);
    assert.deepEqual(entreesDeHistorique([{ id: 'x', action: 'creer_ligne', qui: 'a@exemple.test', annule_id: null }]).map((x) => x.defaisable), [false]);
    // La date lue sur la facture est écrite par la base : elle n'est jamais « le dernier changement » (sinon plus rien ne se défait).
    const avecDateLue = entreesDeHistorique([{ id: 'h9', action: 'date_lue', qui: 'base', annule_id: null }, { id: 'h8', action: 'regler', qui: 'a@exemple.test', annule_id: null }]);
    assert.deepEqual(avecDateLue.filter((x) => x.defaisable).map((x) => x.id), ['h8']);
  });
  test('T-PR4.9 retirées : signe, motif, retrait automatique ; doublon : lignes trouvées', async () => {
    const base = fausseBase({
      reponses: (sql) => {
        if (sql === SQL_RETIREES) return { rows: [{ ligne_id: 'l1', nom: 'Société A', sens: 'client', signe: 1, numero: 'F-1', date_piece: '2026-12-01', montant: '100.00', avoir: false, origine: 'saisie', commentaire_retrait: 'Doublon', retrait_auto: false, retiree_le: '2026-12-10 10:00:00+00' },
          { ligne_id: 'l2', nom: 'Société B', sens: 'fournisseur', signe: -1, numero: null, date_piece: null, montant: null, avoir: true, origine: 'achats', commentaire_retrait: 'Facture refusée', retrait_auto: true, retiree_le: '2026-12-11 10:00:00+00' }] };
        if (sql === SQL_DOUBLON) return { rows: [{ ligne_id: 'l9', nom: 'Société A', numero: 'F-1', date_piece: '2026-12-01', montant: '100.00', origine: 'achats', repere: '2026-12-31' }] };
        if (sql === SQL_HISTORIQUE) return { rows: [] };
        return null;
      },
    });
    const p = service({ base });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_retirees' });
    assert.deepEqual(r.lignes.map((l) => [l.signe, l.montant, l.auto, l.raison]), [[1, 10000, false, 'Doublon'], [-1, null, true, 'Facture refusée']]);
    const d = await p.s.executer(NAV(), { action: 'tresorerie_chercher_doublon', societe_id: U1, nom: 'Société A', numero: 'F-1' });
    assert.deepEqual(d.doublons, [{ ligne_id: 'l9', nom: 'Société A', numero: 'F-1', date_piece: '2026-12-01', montant: 10000, origine: 'achats', repere: '2026-12-31' }]);
    assert.deepEqual(base.journal.find((j) => j.sql === SQL_DOUBLON).valeurs, [U1, 'Société A', 'F-1']);
    const h = await p.s.executer(NAV(), { action: 'tresorerie_lire_historique', ligne_id: U1 });
    assert.deepEqual(h.entrees, []);
  });
});

describe('T-PR4.9b le signe des retirées est calculé par la base (SQL), pas par l\'écran', () => {
  test('T-PR4.9b fournisseur + facture = -, client + facture = +, client + avoir = -, fournisseur + avoir = +', () => {
    assert.match(SQL_RETIREES, /\(case when .* = 'client' then 1 else -1 end\) \* \(case when .* then -1 else 1 end\) as signe/);
  });
  test('T-PR4.9b le service relaie le signe reçu', async () => {
    for (const [signe, attendu] of [[-1, -1], [1, 1], ['-1', -1], [null, -1]]) {
      const base = fausseBase({ reponses: (sql) => (sql === SQL_RETIREES ? { rows: [{ ligne_id: 'l', nom: 'Société A', montant: '10.00', signe }] } : null) });
      const r = await service({ base }).s.executer(NAV(), { action: 'tresorerie_lire_retirees' });
      assert.equal(r.lignes[0].signe, attendu);
    }
  });
});

describe('T-PR4.10 textes : le SQL d\'écriture vit dans tresorerie-ecritures.js, jamais de suppression, aucun nom propre', () => {
  const lire = (f) => readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
  test('T-PR4.10 aucune suppression, aucun SECURITY DEFINER, aucun accès direct aux tables en écriture', () => {
    const texte = lire('tresorerie-ecritures.js').toLowerCase();
    assert.doesNotMatch(texte.replace(/\/\/.*$/gm, ''), /\b(delete|truncate|drop|security definer|insert into|update public)\b/);
    assert.match(texte, /select public\.tresorerie_regler/);
    const service = lire('tresorerie-base.js').toLowerCase().replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(service, /\b(insert|update|delete|truncate|perform)\b\s/);
  });
  test('T-PR4.10 aucun prénom, nom de client ni « CRM » dans les fichiers du serveur de la trésorerie', () => {
    for (const f of ['tresorerie-ecritures.js', 'tresorerie-base.js']) assert.doesNotMatch(lire(f).replaceAll('comptes_jerome_seul', ''), /Chevalier|Jérôme|Jerome|Charles|Hermes|\bCRM\b/i, f);   // `comptes_jerome_seul` : nom technique existant de la liste du titulaire
  });
});

// ————— PR 5 : l'écran « Sociétés » et les dépenses qui reviennent —————
describe('T-PR5.30 les demandes de la PR 5 sont contrôlées avant la base', () => {
  const mauvaises = [
    ['société : un champ inconnu', 'tresorerie_modifier_societe', { societe_id: U1, champs: { cree_par: 'x' } }],
    ['société : aucun champ', 'tresorerie_modifier_societe', { societe_id: U1, champs: {} }],
    ['société : un sens inconnu', 'tresorerie_modifier_societe', { societe_id: U1, champs: { sens: 'banque' } }],
    ['société : un fournisseur qui n\'est pas un UUID', 'tresorerie_modifier_societe', { societe_id: U1, champs: { fournisseur_id: 'abc' } }],
    ['création : sans nom', 'tresorerie_creer_societe', { sens: 'client' }],
    ['réunir : la même société deux fois', 'tresorerie_fusionner_societes', { garder_id: U1, absorber_id: U1 }],
    ['réunir : un identifiant qui n\'est pas un UUID', 'tresorerie_fusionner_societes', { garder_id: U1, absorber_id: 'abc' }],
    ['dépense : un jour 32', 'tresorerie_creer_repetition', { societe_id: U1, periodicite: 'mois', jour: 32, montant: 10000 }],
    ['dépense : un montant à virgule', 'tresorerie_creer_repetition', { societe_id: U1, periodicite: 'mois', jour: 5, montant: 100.5 }],
    ['dépense : une périodicité inconnue', 'tresorerie_creer_repetition', { societe_id: U1, periodicite: 'semaine', jour: 5, montant: 10000 }],
    ['dépense : un champ inconnu à modifier', 'tresorerie_modifier_repetition', { repetition_id: U1, champs: { societe_id: U2 } }],
    ['dépense : un montant négatif', 'tresorerie_modifier_repetition', { repetition_id: U1, champs: { montant: -5 } }],
    ['dépense : une clé inconnue', 'tresorerie_arreter_repetition', { repetition_id: U1, utilisateur: 'x@exemple.test' }],
  ];
  for (const [nom, action, demande] of mauvaises) {
    test(`T-PR5.30 ${nom} : 400, rien n'est écrit`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.base.appelsMetier().length, 0);
    });
  }
});

describe('T-PR5.31 ce qui part à la base : la fonction, les valeurs, une seule transaction', () => {
  test('T-PR5.31 modifier une société : seuls les champs reçus partent, le lien fournisseur null délie', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_modifier_societe', societe_id: U1, champs: { nom: ' Société B ', fournisseur_id: null, salaires: true } });
    const [a] = p.base.appelsMetier();
    assert.ok(a.sql.includes('tresorerie_modifier_societe'));
    assert.deepEqual(JSON.parse(a.valeurs[1]), { nom: 'Société B', fournisseur_id: null, salaires: true });
  });
  test('T-PR5.31 créer une société avec un fournisseur relié', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_creer_societe', nom: 'Société A', sens: 'fournisseur', fournisseur_id: U2 });
    assert.deepEqual(p.base.appelsMetier()[0].valeurs, ['Société A', 'fournisseur', 'normal', false, U2]);
  });
  test('T-PR5.31 réunir : garder puis absorber', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (sql.includes('fusionner') ? { rows: [{ r: { ok: true, id: U1, lignes: 2, repetitions: 1, avertissements: [{ code: 'sens_different', message: 'L\'une est un client et l\'autre un fournisseur' }] } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_fusionner_societes', garder_id: U1, absorber_id: U2 });
    assert.deepEqual(p.base.appelsMetier()[0].valeurs, [U1, U2]);
    assert.equal(r.lignes, 2);
    assert.equal(r.repetitions, 1);
    assert.deepEqual(r.avertissements.map((a) => a.code), ['sens_different']);
  });
  test('T-PR5.31 créer une dépense qui revient : la fiche puis, dans la MÊME transaction, les lignes à venir', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (sql.includes('generer_maintenant') ? { rows: [{ r: { ok: true, id: U1, creees: 3, avertissements: [] } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_creer_repetition', societe_id: U1, periodicite: 'trimestre', jour: 31, montant: 150050, moyen: 'prelevement' });
    const appels = p.base.appelsMetier();
    assert.equal(appels.length, 2);
    assert.ok(appels[0].sql.includes('tresorerie_creer_repetition') && appels[1].sql.includes('tresorerie_generer_maintenant'));
    assert.deepEqual(appels[0].valeurs, [U1, 'trimestre', 31, '1500.50', 'prelevement', false]);
    assert.equal(r.creees, 3);
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 1);
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 1);
  });
  test('T-PR5.31 modifier une dépense : montant en centimes envoyé en nombre, puis les lignes manquantes', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_modifier_repetition', repetition_id: U1, champs: { montant: 12050, jour: 20, moyen: null } });
    const appels = p.base.appelsMetier();
    assert.ok(appels[0].sql.includes('tresorerie_modifier_repetition') && appels[1].sql.includes('tresorerie_generer_maintenant'));
    assert.deepEqual(JSON.parse(appels[0].valeurs[1]), { montant: 120.5, jour: 20, moyen: null });
  });
  test('T-PR5.31 « + Facture » : si la fiche est refusée, rien d\'autre n\'est appelé', async () => {
    const e = Object.assign(new Error('refus'), { code: 'P0001', detail: 'periodicite_invalide' });
    const p = service({ base: fausseBase({ reponses: (sql) => { if (sql.includes('depuis_ligne')) throw e; return null; } }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_ajouter_ligne', societe_id: U1, montant: 5000, date_echeance: '2027-01-31', repetition: 'mois' }), (x) => x.statut === 400);
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 0);
  });
});

describe('T-PR5.32 les lectures : sociétés et dépenses qui reviennent', () => {
  const societes = [{ id: U1, nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: U2, fournisseur_nom: 'Fournisseur A', nb_lignes: 3, nb_repetitions: 1, derniere_activite: '2026-12-02' }];
  test('T-PR5.32 tresorerie_lire_societes : colonnes nommées, lecture seule, rendu complet', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (sql.includes('from public.fournisseurs f') ? { rows: [{ id: U2, nom: 'Fournisseur B' }] } : (sql.includes('from public.tresorerie_societes s') ? { rows: societes } : null)) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_societes' });
    assert.equal(r.societes[0].nom, 'Société A');
    assert.equal(r.societes[0].nb_lignes, 3);
    assert.equal(r.fournisseurs_libres[0].nom, 'Fournisseur B');
    assert.ok(p.base.sqls().some((x) => /^begin read only/.test(x)), 'une seule transaction en lecture seule');
    assert.ok(!p.base.sqls().some((x) => /\bselect\s+\*/.test(x)), 'jamais *');
  });
  test('T-PR5.32 tresorerie_lire_repetitions : montants en centimes, dates en texte', async () => {
    const rows = [{ id: U1, societe_id: U2, societe_nom: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: '100.00', moyen: null, avoir: false, prochaine_le: '2027-03-15', arretee: false, montant_prochain: '120.50', nb_lignes: 3, prochaine_ligne: '2026-12-15' }];
    const p = service({ base: fausseBase({ reponses: (sql) => (sql.includes('from public.tresorerie_repetitions r') ? { rows } : (sql.includes('from public.tresorerie_societes') ? { rows: [{ id: U2, nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false }] } : null)) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_repetitions' });
    assert.equal(r.repetitions[0].montant, 10000);
    assert.equal(r.repetitions[0].montant_prochain, 12050);
    assert.equal(r.repetitions[0].prochaine_ligne, '2026-12-15');
    assert.equal(r.repetitions[0].moyen, null);
    assert.equal(r.societes[0].nom, 'Société A');
  });
  test('T-PR5.32 les nouveaux refus de la base sont traduits (jamais le texte de pg)', async () => {
    for (const [code, statut] of [['fusion_impossible', 400], ['repetition_arretee', 409]]) {   // (fournisseur_pris et repetition_existe : voir T-PR5.33)
      const e = Object.assign(new Error('texte de pg avec Société A et 100'), { code: 'P0001', detail: code });
      const p = service({ base: fausseBase({ reponses: (sql) => { if (/fusionner|modifier_repetition/.test(sql)) throw e; return null; } }) });
      const action = code === 'fusion_impossible' ? { action: 'tresorerie_fusionner_societes', garder_id: U1, absorber_id: U2 } : { action: 'tresorerie_modifier_repetition', repetition_id: U1, champs: { montant: 100 } };
      await assert.rejects(p.s.executer(NAV(), action), refuse(statut, code));
    }
  });
});

describe('T-PR5.33 les refus « fournisseur_pris » et « repetition_existe » sont traduits (jamais le texte de pg)', () => {
  for (const [code, action, demande] of [
    ['fournisseur_pris', 'tresorerie_creer_societe', { nom: 'Société A', sens: 'fournisseur', fournisseur_id: U2 }],
    ['repetition_existe', 'tresorerie_ajouter_ligne', { societe_id: U1, montant: 5000, date_echeance: '2027-01-31', repetition: 'mois' }],
  ]) {
    test(`T-PR5.33 ${code} : 409 avec une phrase de la liste`, async () => {
      const e = Object.assign(new Error('texte de pg avec Société A et 100'), { code: 'P0001', detail: code });
      const p = service({ base: fausseBase({ reponses: (sql) => { if (/creer_societe|depuis_ligne/.test(sql)) throw e; return null; } }) });
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(409, code));
    });
  }
});

describe('T60 (199) le montant payé et la facture d\'aujourd\'hui : la fenêtre', () => {
  const commun = { nom: 'Société A', sens: 'fournisseur', famille: 'normal', montant: '1200.00', montant_piece: '1100.00', montant_signe: '-1200.00', rang: 1, nb_parts: 1, date_echeance: '2026-12-10' };
  const rows = [{ ...commun, echeance_id: 'e1', ligne_id: 'l1', regle_le: '2026-12-10' }, { ...commun, echeance_id: 'e2', ligne_id: 'l2', regle_le: null }];
  const ecarts = ['l1', 'l2'].map((l) => ({ ligne_id: l, nb_parts: 1, montant_paye: '1200.00', total_ligne: '1200.00', montant_facture: '1100.00', ecart: '100.00', sens_change: false }));
  const ouvrirFenetre = async (installee) => {
    const base = fausseBase({ reponses: (sql) => {
      if (sql === SQL_SOCIETES) return { rows: [] };
      if (sql === SQL_FENETRE_ECHEANCES) return { rows };
      if (sql === SQL_TYPES_DES_LIGNES) return { rows: [] };
      if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee }] };
      return sql === SQL_ECARTS_PAYES ? { rows: ecarts } : null;
    } });
    const r = await service({ base }).s.executer(NAV(), { action: 'tresorerie_lire_fenetre', echeance_id: U1 });
    return { base, par: Object.fromEntries(r.echeances.map((e) => [e.echeance_id, e])) };
  };
  test('C3 échéance payée en écart : `ecart_paye` et `montant_paye` (le montant noté) ; rien sur une échéance non payée', async () => {
    const { par } = await ouvrirFenetre(true);
    assert.deepEqual(par.e1.ecart_paye, { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false });
    assert.equal(par.e1.montant_paye, 120000);
    assert.ok(!par.e2.ecart_paye && par.e2.montant_paye === undefined);
  });
  test('C17 vue des écarts absente : la fenêtre répond sans alerte et ne lit pas la vue', async () => {
    const { par, base } = await ouvrirFenetre(false);
    assert.ok(!par.e1.ecart_paye && par.e1.montant_paye === undefined);
    assert.ok(!base.sqls().includes(SQL_ECARTS_PAYES));
  });
});

describe('T60 lot B (200) « Reporter le paiement ici » : la porte', () => {
  const rows = ['lm', 'la'].map((l, i) => ({ echeance_id: `e${i}`, ligne_id: l, nom: 'Société A', sens: 'fournisseur', famille: 'normal', montant: '1200.00', montant_piece: '1200.00', montant_signe: '-1200.00', rang: 1, nb_parts: 1, date_echeance: '2026-12-10', regle_le: i ? '2026-12-09' : null }));
  const couple = { ligne_gardee_id: 'lm', ligne_payee_id: 'la', payee_le: '2026-12-09', deux_payees: false, report_possible: true, gardee_echeance: '2026-12-10', payee_montant: '1200.00', payee_moyen: 'cheque' };
  const fenetre = async (installee) => {
    const base = fausseBase({ reponses: (sql) => {
      if (sql === SQL_SOCIETES || sql === SQL_TYPES_DES_LIGNES) return { rows: [] };
      if (sql === SQL_FENETRE_ECHEANCES) return { rows };
      if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };
      if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee }] };
      return sql === SQL_MEME_PAYEE ? { rows: [couple] } : null;
    } });
    const r = await service({ base }).s.executer(NAV(), { action: 'tresorerie_lire_fenetre', echeance_id: U1 });
    return { base, par: Object.fromEntries(r.echeances.map((e) => [e.ligne_id, e])) };
  };
  test('B1 la fenêtre : le couple des deux côtés', async () => {
    const { par } = await fenetre(true);
    assert.equal(par.lm.meme_payee.role, 'gardee');
    assert.equal(par.la.meme_payee.autre_ligne_id, 'lm');
  });
  test('B14 absente : la fenêtre répond sans alerte et ne lit pas la vue', async () => {
    const { par, base } = await fenetre(false);
    assert.ok(!par.lm.meme_payee && !par.la.meme_payee);
    assert.ok(!base.sqls().includes(SQL_MEME_PAYEE));
  });
  test('B3 le geste : la fonction, les deux identifiants, la ligne retirée rendue', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (/tresorerie_reporter_paiement\(/.test(sql) ? { rows: [{ r: { ok: true, id: U1, retiree: U2 } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_reporter_paiement', ligne_gardee_id: U1, ligne_payee_id: U2 });
    assert.equal(r.retiree, U2);
    assert.ok(p.base.journal.some((j) => j.sql === 'select public.tresorerie_reporter_paiement($1::uuid, $2::uuid) as r' && j.valeurs.join() === `${U1},${U2}`));
  });
  test('B14 le geste absent : « pas installé », jamais le texte de la base', async () => {
    const e = Object.assign(new Error('function does not exist'), { code: '42883' });
    const p = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_reporter_paiement\(/.test(sql)) throw e; return null; } }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reporter_paiement', ligne_gardee_id: U1, ligne_payee_id: U2 }), refuse(503, 'non_installe'));
  });
  for (const code of ['reporter_pas_achats', 'reporter_pas_meme_facture', 'reporter_rien_a_reporter', 'reporter_deja_engagee', 'reporter_parts_invalides', 'meme_ligne', 'ligne_retiree', 'ligne_introuvable']) {
    test(`B12 refus ${code} : une phrase de la liste`, async () => {
      const e = Object.assign(new Error('texte de pg'), { code: 'P0001', detail: code });
      const p = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_reporter_paiement\(/.test(sql)) throw e; return null; } }) });
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reporter_paiement', ligne_gardee_id: U1, ligne_payee_id: U2 }), refuse(REFUS_BASE[code][0], code));
    });
  }
});
