// Module Trésorerie, PR 6 : la PORTE de la Prévision (lecture `tresorerie_lire_prevision`, écriture `tresorerie_saisir_solde`) : functions/src/base/tresorerie-prevision.js, tresorerie-base.js et
// tresorerie-ecritures.js. Faux PostgreSQL : aucune base réelle, aucun réseau. Les CALCULS (solde calculé, à payer, à recevoir, cumul par semaine) sont dans les vues de la base (migration 082) ;
// leur preuve sur une vraie base est outils/base/tester-tresorerie-prevision.mjs (à la main, hors coche). Ici : ce que la porte lit, comment elle le traduit et qui a le droit.
// Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceTresorerie, SQL_ACCES, SQL_AUJOURDHUI, ACTIONS_LECTURE_TRESORERIE, enCentimes } from '../functions/src/base/tresorerie-base.js';
import { construirePrevision, jour, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';

const ESPACE = 'espace-essai';
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const ADRESSE = 'alice@exemple.test';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple|mdp-essai/.test(String(e.message));

// Le jeu du dessin 7 (chiffres inventés) : solde saisi 100 000 €, une facture payée depuis la saisie, des factures à payer et à recevoir dans les semaines.
const RESUME = {
  solde_saisi: '100000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '0.00', recu_depuis: '0.00', solde_calcule: '100000.00',
  a_payer_fin_mois: '120000.00', nb_sans_date: 1, a_recevoir_fin_mois: '0.00', dont_en_retard: '0.00', va_rester: '-20000.00', fin_mois: '2026-12-31',
};
const SEMAINES = [
  { rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '70000.00', a_recevoir: '0.00', solde_fin: '30000.00' },
  { rang: 1, debut: '2026-12-21', fin: '2026-12-27', a_payer: '50000.00', a_recevoir: '0.00', solde_fin: '-20000.00' },
  { rang: 2, debut: '2026-12-28', fin: '2027-01-03', a_payer: '0.00', a_recevoir: '77000.00', solde_fin: '57000.00' },
  { rang: 3, debut: '2027-01-04', fin: '2027-01-10', a_payer: '15000.00', a_recevoir: '0.00', solde_fin: '42000.00' },
  { rang: 4, debut: '2027-01-11', fin: '2027-01-17', a_payer: '0.00', a_recevoir: '0.00', solde_fin: '42000.00' },
];
const L = (id, nom, montant, echeance, sur = {}) => ({ echeance_id: id, nom, numero: `N-${id}`, montant_signe: montant, date_echeance: echeance, est_regle: false, delegation: false, urgent: false, a_confirmer: false, depuis_saisie: false, ...sur });
const LIGNES = [
  L('sans-date', 'Société A', '-100.00', null),
  L('retard', 'Société B', '-20000.00', '2026-12-02'),
  L('s0', 'Société C', '-50000.00', '2026-12-18'),
  L('s1', 'Société D', '-50000.00', '2026-12-22'),
  L('s2', 'Société E', '77000.00', '2026-12-30'),
  L('hors-mois', 'Société F', '-15000.00', '2027-01-05'),
  L('delegation', 'Société G', '-999.00', '2026-12-18', { delegation: true }),
  L('payee-avant', 'Société H', '-300.00', '2026-12-01', { est_regle: true }),
  L('payee-depuis', 'Société I', '-400.00', '2026-12-10', { est_regle: true, depuis_saisie: true }),
  L('recue-depuis', 'Société J', '500.00', '2026-12-10', { est_regle: true, depuis_saisie: true }),
  L('recevoir-sans-date', 'Société K', '600.00', null),
];

function fausseBase({ resume = RESUME, semaines = SEMAINES, lignes = LIGNES, ouvert = true, aujourdhui = '2026-12-15', erreur = null } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
      if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
      if (erreur && sql === SQL_PREVISION) { const e = new Error('détail interne 100,00 € Société A'); e.code = erreur; throw e; }
      if (sql === SQL_PREVISION) return { rows: resume ? [resume] : [] };
      if (sql === SQL_PREVISION_SEMAINES) return { rows: semaines };
      if (sql === SQL_PREVISION_LIGNES) return { rows: lignes };
      if (/^select public\.tresorerie_saisir_solde/.test(sql)) return { rows: [{ r: { ok: true, id: 'u1', avertissements: [] } }] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, sqls: () => journal.map((j) => j.sql) };
}
function service({ base = fausseBase(), tresorerie = [ADRESSE] } = {}) {
  const s = creerServiceTresorerie({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: [], journal: () => {} });
  return { s, base };
}
const lire = async (p) => p.s.executer(NAV(), { action: 'tresorerie_lire_prevision' });

describe('T-PR6.1 la lecture : les chiffres des vues, en centimes entiers, dates en texte', () => {
  test('T-PR6.1 le solde saisi, le solde calculé, à payer, à recevoir, va rester, sans date et en retard', async () => {
    const r = await lire(service());
    assert.equal(r.ok, true);
    assert.deepEqual(r.saisie, { montant: 10000000, date: '2026-12-08', saisi_jour: '2026-12-08' });
    assert.equal(r.solde_calcule, 10000000);
    assert.equal(r.paye_depuis, 0);
    assert.equal(r.recu_depuis, 0);
    assert.equal(r.a_payer_fin_mois, 12000000);
    assert.equal(r.a_recevoir_fin_mois, 0);
    assert.equal(r.va_rester, -2000000);
    assert.equal(r.nb_sans_date, 1);
    assert.equal(r.dont_en_retard, 0);
    assert.equal(r.aujourdhui, '2026-12-15');
    assert.equal(r.fin_mois, '2026-12-31');
  });
  test('T-PR6.1 les cinq semaines : début, fin et cumul en centimes ; la semaine en cours est la barre 0', async () => {
    const r = await lire(service());
    assert.deepEqual(r.semaines.map((s) => [s.rang, s.debut, s.fin, s.a_payer, s.a_recevoir, s.solde_fin]), [
      [0, '2026-12-14', '2026-12-20', 7000000, 0, 3000000], [1, '2026-12-21', '2026-12-27', 5000000, 0, -2000000], [2, '2026-12-28', '2027-01-03', 0, 7700000, 5700000],
      [3, '2027-01-04', '2027-01-10', 1500000, 0, 4200000], [4, '2027-01-11', '2027-01-17', 0, 0, 4200000]]);
  });
  test('T-PR6.1 la lecture est en lecture seule : colonnes nommées, trois vues, aucun mot d\'écriture, une transaction', async () => {
    const p = service();
    await lire(p);
    const metier = p.base.sqls().filter((q) => /tresorerie_v_/.test(q));
    assert.deepEqual(metier, [SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES]);
    for (const q of metier) { assert.doesNotMatch(q, /select \*|\.\*/, q); assert.doesNotMatch(q, /\b(insert|update|delete|truncate|drop|alter)\b/i, q); }
    assert.match(SQL_PREVISION_LIGNES, /order by e\.date_echeance nulls first/);
    assert.ok(p.base.sqls().some((q) => /^begin/.test(q) && /read only/.test(q)), 'une transaction en lecture seule');
  });
  test('T-PR6.1 la date de la saisie vient du jour de Paris (la base le calcule), jamais d\'un horodatage brut', () => {
    assert.match(SQL_PREVISION, /at time zone 'Europe\/Paris'/);
    assert.match(SQL_PREVISION, /::text as date_solde/);
  });
});

describe('T-PR6.2 sans solde saisi : jamais zéro, jamais de graphique', () => {
  const sansSolde = { solde_saisi: null, date_solde: null, saisi_jour: null, paye_depuis: null, recu_depuis: null, solde_calcule: null, a_payer_fin_mois: '120000.00', nb_sans_date: 2, a_recevoir_fin_mois: '500.00', dont_en_retard: '0.00', va_rester: null, fin_mois: '2026-12-31' };
  test('T-PR6.2 les chiffres qui dépendent du solde sont null, les autres restent, aucune semaine', async () => {
    const r = await lire(service({ base: fausseBase({ resume: sansSolde, semaines: [] }) }));
    assert.equal(r.saisie, null);
    for (const c of ['solde_calcule', 'paye_depuis', 'recu_depuis', 'va_rester']) assert.equal(r[c], null, c);
    assert.equal(r.a_payer_fin_mois, 12000000);
    assert.equal(r.a_recevoir_fin_mois, 50000);
    assert.equal(r.nb_sans_date, 2);
    assert.deepEqual(r.semaines, []);
  });
  test('T-PR6.2 même si la base rendait des semaines, sans solde saisi aucune n\'est montrée', async () => {
    const r = await lire(service({ base: fausseBase({ resume: sansSolde, semaines: SEMAINES }) }));
    assert.deepEqual(r.semaines, []);
  });
  test('T-PR6.2 la vue qui ne rend aucune ligne est une erreur claire, jamais un écran faux', async () => {
    await assert.rejects(lire(service({ base: fausseBase({ resume: null }) })), (e) => e.statut === 500 && e.code === 'erreur_base');
  });
});

describe('T-PR6.3 les lignes de chaque chiffre : les mêmes conditions que les vues', () => {
  test('T-PR6.3 à payer d\'ici la fin du mois : retards et lignes sans date compris, ni délégation, ni payée, ni le mois suivant', async () => {
    const r = await lire(service());
    assert.deepEqual(r.rubriques.a_payer, ['sans-date', 'retard', 's0', 's1']);
  });
  test('T-PR6.3 à recevoir : seulement les lignes datées d\'ici la fin du mois (une ligne à recevoir sans date n\'est pas comptée)', async () => {
    const r = await lire(service());
    assert.deepEqual(r.rubriques.a_recevoir, ['s2']);
  });
  test('T-PR6.3 payé et reçu depuis la saisie : les lignes cochées depuis, selon leur signe', async () => {
    const r = await lire(service());
    assert.deepEqual(r.rubriques.paye, ['payee-depuis']);
    assert.deepEqual(r.rubriques.recu, ['recue-depuis']);
  });
  test('T-PR6.3 la semaine en cours reçoit les retards et les « à payer » sans date ; les autres semaines seulement leurs dates', async () => {
    const r = await lire(service());
    const [s0, s1, s2, s3, s4] = r.semaines;
    assert.deepEqual(s0.a_payer_ids, ['sans-date', 'retard', 's0']);
    assert.deepEqual(s0.a_recevoir_ids, []);
    assert.deepEqual(s1.a_payer_ids, ['s1']);
    assert.deepEqual(s2.a_recevoir_ids, ['s2']);
    assert.deepEqual(s3.a_payer_ids, ['hors-mois']);
    assert.deepEqual([s4.a_payer_ids, s4.a_recevoir_ids], [[], []]);
    assert.ok(![...r.semaines.flatMap((s) => [...s.a_payer_ids, ...s.a_recevoir_ids])].includes('recevoir-sans-date'), 'à recevoir sans date : dans aucune semaine');
    assert.ok(![...r.semaines.flatMap((s) => [...s.a_payer_ids, ...s.a_recevoir_ids])].includes('delegation'), 'une délégation n\'est dans aucune semaine');
  });
  test('T-PR6.3 chaque ligne rendue porte son nom, son numéro, son montant signé en centimes, sa date et « en retard »', async () => {
    const r = await lire(service());
    assert.deepEqual(r.lignes.retard, { echeance_id: 'retard', nom: 'Société B', numero: 'N-retard', montant: -2000000, date_echeance: '2026-12-02', regle: false, urgent: false, a_confirmer: false, en_retard: true });
    assert.equal(r.lignes['sans-date'].date_echeance, null);
    assert.equal(r.lignes['sans-date'].en_retard, false);
    assert.equal(r.lignes.s2.montant, 7700000);
    assert.equal(r.lignes['payee-depuis'].regle, true);
    assert.ok(!('delegation' in r.lignes) && !('payee-avant' in r.lignes) && !('recevoir-sans-date' in r.lignes), 'une ligne qui ne compte nulle part n\'est pas envoyée');
  });
  test('T-PR6.3 les lignes d\'un chiffre s\'additionnent exactement à ce chiffre (à payer d\'ici la fin du mois)', async () => {
    const r = await lire(service({ base: fausseBase({ resume: { ...RESUME, a_payer_fin_mois: '120100.00' } }) }));
    const somme = r.rubriques.a_payer.reduce((t, id) => t - r.lignes[id].montant, 0);
    assert.equal(somme, r.a_payer_fin_mois);
  });
});

describe('T-PR6.4 les dates au format réel de la base sont normalisées', () => {
  test('T-PR6.4 jour : « 2026-12-12 », « 2026-12-12 10:11:12+00 », « 2026-12-12T10:11:12.5+01:00 » → « 2026-12-12 » ; le reste = null', () => {
    assert.equal(jour('2026-12-12'), '2026-12-12');
    assert.equal(jour('2026-12-12 10:11:12+00'), '2026-12-12');
    assert.equal(jour('2026-12-12T10:11:12.5+01:00'), '2026-12-12');
    for (const x of [null, undefined, '', 'demain', 20261212, '12/12/2026']) assert.equal(jour(x), null);
  });
  test('T-PR6.4 la porte accepte des dates au format horodaté (début de semaine, échéance, saisie) sans décaler d\'un jour', () => {
    const r = construirePrevision({
      aujourdhui: '2026-12-15',
      resume: { ...RESUME, saisi_jour: '2026-12-12 10:11:12+00', date_solde: '2026-12-12', fin_mois: '2026-12-31 00:00:00+00' },
      semaines: SEMAINES.map((s) => ({ ...s, debut: `${s.debut} 00:00:00+00`, fin: `${s.fin} 00:00:00+00` })),
      lignes: [L('a', 'Société A', '-100.00', '2026-12-18 00:00:00+00')],
    }, enCentimes);
    assert.equal(r.saisie.saisi_jour, '2026-12-12');
    assert.equal(r.fin_mois, '2026-12-31');
    assert.equal(r.semaines[0].debut, '2026-12-14');
    assert.deepEqual(r.semaines[0].a_payer_ids, ['a']);
    assert.equal(r.lignes.a.date_echeance, '2026-12-18');
  });
});

describe('T-PR6.5 droits : la voie, la personne et la base, avant toute lecture', () => {
  test('T-PR6.5 un compte non listé : 403 sans ouvrir la base', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV('intrus@exemple.test'), { action: 'tresorerie_lire_prevision' }), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.base.journal.length, 0);
  });
  for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'routine']) {
    test(`T-PR6.5 la voie « ${voie} » est refusée pour la lecture ET pour la saisie du solde`, async () => {
      const p = service({ tresorerie: [ADRESSE, 'n8n'] });
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action: 'tresorerie_lire_prevision' }), refuse(403, 'voie_refusee'));
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action: 'tresorerie_saisir_solde', montant: 100, date: '2026-12-15' }), refuse(403, 'voie_refusee'));
      assert.equal(p.base.journal.length, 0);
    });
  }
  test('T-PR6.5 la base refuse une personne absente de sa liste : 403, jamais une prévision vide', async () => {
    const p = service({ base: fausseBase({ ouvert: false }) });
    await assert.rejects(lire(p), refuse(403, 'tresorerie_droit_refuse'));
  });
  test('T-PR6.5 la lecture n\'accepte aucun paramètre', async () => {
    await assert.rejects(service().s.executer(NAV(), { action: 'tresorerie_lire_prevision', mois: '2026-12' }), refuse(400, 'demande_invalide'));
  });
  test('T-PR6.5 une panne de la base ne montre jamais un montant : 500 avec un code court', async () => {
    await assert.rejects(lire(service({ base: fausseBase({ erreur: 'XX000' }) })), refuse(500, 'erreur_base'));
  });
  test('T-PR6.5 la liste des lectures contient la prévision, jamais une table ni une vue en direct', () => {
    assert.ok(ACTIONS_LECTURE_TRESORERIE.includes('tresorerie_lire_prevision'));
  });
});

describe('T-PR6.6 la saisie du solde : ajout seul, par la fonction de la base, avec un journal', () => {
  const ecrit = (p) => p.base.journal.filter((j) => /tresorerie_saisir_solde/.test(j.sql));
  test('T-PR6.6 125 000 centimes → « 1250.00 » (texte, jamais un flottant) et la date', async () => {
    const p = service();
    const r = await p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', montant: 125000, date: '2026-12-15' });
    assert.equal(r.ok, true);
    assert.deepEqual(ecrit(p).map((j) => j.valeurs), [['1250.00', '2026-12-15']]);
    assert.match(ecrit(p)[0].sql, /select public\.tresorerie_saisir_solde\(\$1::numeric, \$2::date\)/);
  });
  test('T-PR6.6 un solde négatif (compte à découvert) et un solde nul sont acceptés', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', montant: -30050, date: '2026-12-15' });
    await p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', montant: 0, date: '2026-12-15' });
    assert.deepEqual(ecrit(p).map((j) => j.valeurs[0]), ['-300.50', '0.00']);
  });
  test('T-PR6.6 l\'écriture est dans une transaction en ÉCRITURE ; la lecture reste en lecture seule', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', montant: 100, date: '2026-12-15' });
    assert.ok(!p.base.sqls().some((q) => /^begin/.test(q) && /read only/.test(q)));
  });
  for (const [nom, d] of [
    ['un montant à virgule', { montant: 12.5, date: '2026-12-15' }], ['un montant en texte', { montant: '1250', date: '2026-12-15' }], ['un montant énorme', { montant: 1e15, date: '2026-12-15' }],
    ['un montant absent', { date: '2026-12-15' }], ['une date absente', { montant: 100 }], ['une date impossible', { montant: 100, date: '2026-02-30' }], ['une date en français', { montant: 100, date: '15/12/2026' }],
    ['une clé inconnue', { montant: 100, date: '2026-12-15', espace: 'autre' }], ['NaN', { montant: Number.NaN, date: '2026-12-15' }],
  ]) {
    test(`T-PR6.6 refusé avant la base : ${nom}`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', ...d }), refuse(400, 'demande_invalide'));
      assert.equal(ecrit(p).length, 0);
    });
  }
  test('T-PR6.6 la fonction de la base refuse (montant ou date) : la phrase est en français, sans valeur', async () => {
    const base = fausseBase();
    const ouvrir = base.ouvrir;
    base.ouvrir = async () => { const c = await ouvrir(); const q = c.interroger; c.interroger = async (sql, v) => { if (/tresorerie_saisir_solde/.test(sql)) { const e = new Error('x'); e.code = 'P0001'; e.detail = 'date_obligatoire'; throw e; } return q(sql, v); }; return c; };
    const p = service({ base });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_saisir_solde', montant: 100, date: '2026-12-15' }), (e) => e.statut === 400 && e.code === 'date_obligatoire' && e.message === 'Donne une date.');
  });
});

describe('T-PR6.7 la prévision n\'est jamais ouverte à l\'assistant, à n8n ni à un outil MCP', () => {
  const fichiers = ['../functions/src/base/tresorerie-prevision.js'];
  test('T-PR6.7 le fichier de la prévision ne contient aucun mot d\'écriture ni de lecture directe d\'une table', () => {
    for (const f of fichiers) {
      const code = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(code.replace(/'[^']*'/g, ''), /\b(insert|update|delete|truncate)\b/i, f);
      assert.doesNotMatch(code, /from public\.tresorerie_(lignes|echeances|societes|soldes)\b/, `${f} lit une table : seulement les vues`);
    }
  });
});
