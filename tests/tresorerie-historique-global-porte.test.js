// H1 (17/12/2026) : la porte de lecture `tresorerie_lire_historique_global` (écran « Historique » de la Trésorerie) et la règle « défaisable » écrite UNE fois (etatsDefaire).
// Faux PostgreSQL, aucune base réelle, aucun réseau (la vraie base : outils/base/tester-tresorerie-ecriture.mjs, hors coche). Données INVENTÉES (exemple.test, « Société A », 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceTresorerie, ACTIONS_TRESORERIE, ACTIONS_LECTURE_TRESORERIE, SQL_ACCES, SQL_AUJOURDHUI, SQL_HISTORIQUE_GLOBAL, SQL_HISTORIQUE_DES_LIGNES, ACTIONS_DEFAISABLES, ACTIONS_SANS_EFFET_SUR_DEFAIRE,
  etatsDefaire, entreesDeHistorique, construireHistoriqueGlobal, validerHistoriqueGlobal, HISTORIQUE_GLOBAL,
} from '../functions/src/base/tresorerie-base.js';

const ACTION = 'tresorerie_lire_historique_global';
const ADRESSE = 'gestion@exemple.test';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const MIGRATIONS = new URL('../outils/base/migrations/', import.meta.url);

/** Une entrée brute de la lecture 1 (forme de la base). */
const brute = (id, ordre, action, ligne, sur = {}) => ({
  id, ordre: String(ordre), action, qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-17 10:00', avant: null, apres: null, annule_id: null, ligne_id: ligne, echeance_id: null, societe_id: null, solde_id: null, repetition_id: null,
  societe: ligne ? 'Société A' : null, numero: ligne ? 'F-2026-100' : null, montant: ligne ? '100.00' : null, signe: -1, origine: ligne ? 'saisie' : null, retiree: false, defait_action: null, defait_avant: null, defait_apres: null,
  echeance_ouvrir: ligne ? `e-${ligne}` : null, ...sur,
});
const courte = (r) => ({ id: r.id, ligne_id: r.ligne_id, action: r.action, annule_id: r.annule_id });

/** Faux `pg` : `page` = les entrées de la période (déjà triées), `toutes` = tout l'historique (pour la lecture 2). Note chaque requête. */
function fausseBase({ ouvert = true, page = [], toutes = null } = {}) {
  const journal = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
        if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui: '2026-12-17' }] };
        if (sql === SQL_HISTORIQUE_GLOBAL) {
          const [, , avant, limite] = valeurs;
          return { rows: page.filter((r) => avant === null || Number(r.ordre) < Number(avant)).slice(0, limite + 1) };
        }
        if (sql === SQL_HISTORIQUE_DES_LIGNES) {
          const ids = valeurs[0];
          return { rows: (toutes ?? page).filter((r) => ids.includes(r.ligne_id)).map(courte) };
        }
        throw new Error(`requête inattendue : ${sql.slice(0, 60)}`);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql) };
}
function service({ base = fausseBase(), tresorerie = [ADRESSE] } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({ lireConfiguration: async () => { lectures += 1; return { espace: 'espace-essai' }; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: [], journal: (e) => evenements.push(e) });
  return { s, base, evenements, lectures: () => lectures };
}
const DEMANDE = { du: '2026-12-17', au: '2026-12-17' };

describe('H1-5 « Défaire » : une seule règle, la même que la base (migration 083)', () => {
  test('H1-5 la liste des 8 gestes et des entrées sans effet est exportée et figée', () => {
    assert.deepEqual([...ACTIONS_DEFAISABLES].sort(), ['changer_date', 'corriger', 'delegation', 'regler', 'remettre', 'remettre_a_payer', 'retirer', 'urgent']);
    assert.deepEqual([...ACTIONS_SANS_EFFET_SUR_DEFAIRE], ['defaire', 'date_lue', 'figer_montant']);
    assert.ok(Object.isFrozen(ACTIONS_DEFAISABLES) && Object.isFrozen(ACTIONS_SANS_EFFET_SUR_DEFAIRE));
  });
  test('H1-5 verrou contre la base : le corps de tresorerie_defaire (083) a les mêmes 8 gestes et saute « defaire » et « date_lue » ; seules la 199 et la 252 la redéfinissent, avec les mêmes gestes', () => {
    const texte = readFileSync(new URL('083_tresorerie_pont.sql', MIGRATIONS), 'utf8');
    const debut = texte.indexOf('create or replace function public.tresorerie_defaire(');
    assert.ok(debut >= 0, 'tresorerie_defaire est dans 083');
    const corps = texte.slice(debut, texte.indexOf('end $$;', debut));
    const tableau = /array\[([^\]]+)\]/.exec(corps);
    assert.ok(tableau, 'la liste des actions de 083');
    const actions = tableau[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    assert.deepEqual([...actions].sort(), [...ACTIONS_DEFAISABLES].sort());
    assert.ok(corps.includes("x.action not in ('defaire', 'date_lue')"), '083 saute « defaire » et « date_lue »');
    assert.ok(corps.includes('x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre'), '083 cherche un changement PLUS RÉCENT de la MÊME ligne');
    assert.ok(corps.includes('d.annule_id = v_h.id'), '083 refuse une entrée déjà défaite');
    const plusRecentes = readdirSync(MIGRATIONS).filter((f) => /^\d{3}_.*\.sql$/.test(f) && Number(f.slice(0, 3)) > 83);
    for (const f of plusRecentes.filter((x) => !x.startsWith('199_') && !x.startsWith('252_'))) {
      assert.ok(!/function\s+public\.tresorerie_defaire\s*\(/.test(readFileSync(new URL(f, MIGRATIONS), 'utf8')),
        `${f} redéfinit tresorerie_defaire : relire la nouvelle définition et aligner etatsDefaire (functions/src/base/tresorerie-base.js)`);
    }
  });
  test('H1-5 (199) la définition en vigueur de tresorerie_defaire (199) a les mêmes 8 gestes et saute aussi « figer_montant »', () => {
    const texte = readFileSync(new URL('199_tresorerie_montant_paye_fige.sql', MIGRATIONS), 'utf8');
    const debut = texte.indexOf('create or replace function public.tresorerie_defaire(');
    assert.ok(debut >= 0, 'tresorerie_defaire est dans 199');
    const corps = texte.slice(debut, texte.indexOf('end $$;', debut));
    const actions = /array\[([^\]]+)\]/.exec(corps)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    assert.deepEqual([...actions].sort(), [...ACTIONS_DEFAISABLES].sort());
    assert.ok(corps.includes("x.action not in ('defaire', 'date_lue', 'figer_montant')"), '199 saute les trois');
    assert.ok(corps.includes('x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre') && corps.includes('d.annule_id = v_h.id'));
  });
  test('H1-5 (252) la définition de 252 est celle de 199, avec la seule ligne « note » en plus : mêmes gestes, mêmes refus', () => {
    const corps = (f) => { const t = readFileSync(new URL(f, MIGRATIONS), 'utf8'); const d = t.indexOf('create or replace function public.tresorerie_defaire('); return t.slice(d, t.indexOf('end $$;', d)); };
    const sansAjouts = corps('252_tresorerie_note.sql').replace(/\n-- 252 : début[\s\S]*?-- 252 : fin/g, '');
    const lisse = (x) => x.replace(/\s+/g, ' ');
    assert.equal(lisse(sansAjouts), lisse(corps('199_tresorerie_montant_paye_fige.sql')));
  });
  test('C6 (199) un montant noté par la routine après le paiement laisse le paiement défaisable', () => {
    const etats = etatsDefaire([{ id: 'h2', action: 'figer_montant', annule_id: null }, { id: 'h1', action: 'regler', annule_id: null }]);
    assert.equal(etats.get('h1').defaisable, true);
    assert.equal(etats.get('h2').defaisable, false);
  });
  test('H1-5 seul le dernier changement non défait se défait ; une date lue plus récente ne l\'enlève pas ; un geste hors des 8 ne se défait jamais', () => {
    const rows = [
      { id: 'h4', action: 'date_lue', annule_id: null },
      { id: 'h3', action: 'regler', annule_id: null },
      { id: 'h2', action: 'urgent', annule_id: null },
      { id: 'h1', action: 'creer_ligne', annule_id: null },
    ];
    const e = etatsDefaire(rows);
    assert.deepEqual([...e.entries()].map(([id, x]) => [id, x.defaisable, x.defait]), [['h4', false, false], ['h3', true, false], ['h2', false, false], ['h1', false, false]]);
    // Après un « défaire » de h3 : h3 défait, h2 devient le dernier changement
    const apres = etatsDefaire([{ id: 'h5', action: 'defaire', annule_id: 'h3' }, ...rows]);
    assert.deepEqual([apres.get('h3').defait, apres.get('h3').defaisable, apres.get('h2').defaisable, apres.get('h5').defaisable], [true, false, true, false]);
    // Le dernier changement est « decouper » (hors des 8) : rien ne se défait
    assert.equal([...etatsDefaire([{ id: 'x2', action: 'decouper' }, { id: 'x1', action: 'regler' }]).values()].some((x) => x.defaisable), false);
  });
  test('H1-5 la porte rend defaisable / raison : regler défaisable malgré une date_lue plus récente, urgent « plus_recent », creer_ligne et date_lue « pas_ici », entrée défaite « deja_defait »', async () => {
    const page = [
      brute('h6', 6, 'date_lue', 'L1', { qui: 'base', par_ou: 'base' }),
      brute('h5', 5, 'regler', 'L1', { apres: { regle_le: '2026-12-17', moyen: 'virement' } }),
      brute('h4', 4, 'defaire', 'L2', { annule_id: 'h3', defait_action: 'urgent', defait_avant: { urgent: false }, defait_apres: { urgent: true } }),
      brute('h3', 3, 'urgent', 'L2', { apres: { urgent: true } }),
      brute('h2', 2, 'urgent', 'L1', { apres: { urgent: true } }),
      brute('h1', 1, 'creer_ligne', 'L1'),
    ];
    const { s } = service({ base: fausseBase({ page }) });
    const r = await s.executer(NAV(), { action: ACTION, ...DEMANDE });
    const vue = Object.fromEntries(r.entrees.map((e) => [e.id, [e.defaisable, e.defait, e.raison]]));
    assert.deepEqual(vue, {
      h6: [false, false, 'pas_ici'], h5: [true, false, null], h4: [false, false, 'pas_ici'], h3: [false, true, 'deja_defait'], h2: [false, false, 'plus_recent'], h1: [false, false, 'pas_ici'],
    });
    assert.deepEqual(r.entrees.find((e) => e.id === 'h4').defait_de, { action: 'urgent', avant: { urgent: false }, apres: { urgent: true } });
    assert.equal(r.entrees.find((e) => e.id === 'h5').defait_de, null);
  });
});

describe('H1-24 le défaisable se calcule sur TOUT l\'historique de la ligne, pas sur la page', () => {
  test('H1-24 une entrée d\'hier dont la ligne a changé aujourd\'hui sort « plus_recent » ; une entrée défaite aujourd\'hui sort « defait » dans la période « Hier »', async () => {
    const aujourdhui = [
      brute('t2', 12, 'defaire', 'L2', { annule_id: 'y2', quand: '2026-12-17 09:00' }),
      brute('t1', 11, 'changer_date', 'L1', { quand: '2026-12-17 08:00' }),
    ];
    const hier = [
      brute('y2', 2, 'urgent', 'L2', { quand: '2026-12-16 16:00' }),
      brute('y1', 1, 'regler', 'L1', { quand: '2026-12-16 15:00' }),
    ];
    const { s, base } = service({ base: fausseBase({ page: hier, toutes: [...aujourdhui, ...hier] }) });
    const r = await s.executer(NAV(), { action: ACTION, du: '2026-12-16', au: '2026-12-16' });
    assert.deepEqual(r.entrees.map((e) => [e.id, e.defaisable, e.defait, e.raison]), [['y2', false, true, 'deja_defait'], ['y1', false, false, 'plus_recent']]);
    const lecture2 = base.journal.find((j) => j.sql === SQL_HISTORIQUE_DES_LIGNES);
    assert.deepEqual([...lecture2.valeurs[0]].sort(), ['L1', 'L2'], 'les lignes de la page, sans doublon');
  });
  test('H1-24 une page sans ligne (soldes, réglages) ne lance pas la seconde lecture', async () => {
    const page = [brute('s1', 2, 'solde', null, { solde_id: 'o1', montant: '1000.00', signe: 1 }), brute('r1', 1, 'regler_depart', null)];
    const { s, base } = service({ base: fausseBase({ page }) });
    const r = await s.executer(NAV(), { action: ACTION, ...DEMANDE });
    assert.deepEqual(r.entrees.map((e) => [e.objet, e.defaisable, e.raison, e.montant, e.signe]), [['solde', false, 'pas_ici', 100000, 1], ['reglage', false, 'pas_ici', null, -1]]);
    assert.equal(base.sqls().includes(SQL_HISTORIQUE_DES_LIGNES), false);
  });
});

describe('H1-11 les pages : une de plus pour savoir s\'il en reste, curseur = ordre de la dernière', () => {
  const page = Array.from({ length: 150 }, (_, i) => brute(`p${150 - i}`, 150 - i, 'regler', `L${150 - i}`));
  test('H1-11 150 entrées : 100 puis 50, sans doublon ni trou ; `fini` à la fin', async () => {
    const { s, base } = service({ base: fausseBase({ page }) });
    const r1 = await s.executer(NAV(), { action: ACTION, ...DEMANDE });
    assert.equal(r1.entrees.length, 100);
    assert.equal(r1.fini, false);
    assert.equal(r1.curseur, '51');
    const r2 = await s.executer(NAV(), { action: ACTION, ...DEMANDE, avant: r1.curseur });
    assert.equal(r2.entrees.length, 50);
    assert.equal(r2.fini, true);
    assert.equal(r2.curseur, null);
    const ordres = [...r1.entrees, ...r2.entrees].map((e) => Number(e.ordre));
    assert.deepEqual(ordres, Array.from({ length: 150 }, (_, i) => 150 - i));
    const appel = base.journal.filter((j) => j.sql === SQL_HISTORIQUE_GLOBAL).map((j) => j.valeurs);
    assert.deepEqual(appel, [['2026-12-17', '2026-12-17', null, 100], ['2026-12-17', '2026-12-17', '51', 100]]);
  });
  test('H1-11 la lecture est en « repeatable read » (les deux lectures voient le même état), lecture seule', async () => {
    const { s, base } = service({ base: fausseBase({ page }) });
    await s.executer(NAV(), { action: ACTION, ...DEMANDE, limite: 10 });
    assert.equal(base.sqls().filter((x) => x === 'begin isolation level repeatable read read only').length, 1);
    assert.equal(base.sqls().filter((x) => x === 'begin').length, 0);
  });
  test('H1-11 plus de 20 000 entrées pour les lignes de la page : « trop_de_lignes », jamais une coupe silencieuse', () => {
    const lignes = Array.from({ length: HISTORIQUE_GLOBAL.lignesMax + 1 }, (_, i) => ({ id: `x${i}`, ligne_id: 'L1', action: 'regler', annule_id: null }));
    assert.throws(() => construireHistoriqueGlobal({ aujourdhui: '2026-12-17', rows: [brute('h1', 1, 'regler', 'L1')], lignes }, { limite: 100 }), (e) => e.code === 'trop_de_lignes');
  });
});

describe('H1-4 la réponse : centimes entiers, signe, objet, aucun texte en français', () => {
  test('H1-4 une ligne : montant en centimes, signe de la base, échéance à ouvrir ; le SQL ne porte aucune valeur', async () => {
    const page = [brute('h1', 1, 'creer_ligne', 'L1', { montant: '100.00', signe: -1, retiree: true, origine: 'achats', societe: null, numero: null })];
    const { s, base } = service({ base: fausseBase({ page }) });
    const r = await s.executer(NAV(), { action: ACTION, ...DEMANDE });
    const e = r.entrees[0];
    assert.deepEqual([e.montant, e.signe, e.objet, e.echeance_ouvrir, e.retiree, e.origine, e.societe, e.numero], [10000, -1, 'ligne', 'e-L1', true, 'achats', null, null]);
    assert.deepEqual(Object.keys(e).sort(), ['action', 'apres', 'avant', 'defaisable', 'defait', 'defait_de', 'echeance_ouvrir', 'id', 'ligne_id', 'montant', 'numero', 'objet', 'ordre', 'origine', 'par_ou', 'quand', 'qui', 'raison', 'retiree', 'signe', 'societe']);
    assert.equal(r.aujourdhui, '2026-12-17');
    for (const j of base.journal) assert.ok(!/2026-12-17|Société|exemple/.test(j.sql), 'aucune valeur dans le texte SQL');
  });
  test('H1-4 l\'objet : solde, dépense qui revient, société, réglage', () => {
    const r = construireHistoriqueGlobal({ aujourdhui: '2026-12-17', rows: [
      brute('a', 4, 'solde', null, { solde_id: 'o1' }), brute('b', 3, 'modifier_repetition', null, { repetition_id: 'r1' }), brute('c', 2, 'creer_societe', null, { societe_id: 's1' }), brute('d', 1, 'regler_depart', null),
    ], lignes: [] });
    assert.deepEqual(r.entrees.map((e) => e.objet), ['solde', 'repetition', 'societe', 'reglage']);
  });
  test('H1-4 le SQL : colonnes nommées, jointures par égalité, filtre par jour en heure de Paris, une ligne de plus que la limite ; la page est choisie AVANT les jointures', () => {
    assert.ok(!/select \*|\.\*/.test(SQL_HISTORIQUE_GLOBAL));
    // La page (filtre, curseur, ordre, limite) est choisie dans la seule table de l'historique, dans le CTE `page` ; les jointures viennent après, sur ces lignes.
    const fin = SQL_HISTORIQUE_GLOBAL.indexOf(') select ');
    assert.ok(SQL_HISTORIQUE_GLOBAL.startsWith('with page as (select ') && fin > 0);
    const page = SQL_HISTORIQUE_GLOBAL.slice(0, fin);
    const suite = SQL_HISTORIQUE_GLOBAL.slice(fin);
    assert.ok(page.includes("from public.tresorerie_historique h where h.quand >= ($1::date)::timestamp at time zone 'Europe/Paris' and h.quand < (($2::date + 1)::timestamp at time zone 'Europe/Paris') and ($3::bigint is null or h.ordre < $3::bigint)"));
    assert.ok(page.endsWith('order by h.ordre desc limit ($4::int + 1)'));
    assert.ok(!/join/.test(page), 'aucune jointure dans le choix de la page');
    assert.ok(!/factures|tresorerie_lignes/.test(page));
    assert.ok(suite.includes('from page h left join public.tresorerie_lignes l on l.id = h.ligne_id'));
    assert.ok(suite.includes('left join public.factures f on f.id = l.facture_id'));
    assert.ok(suite.endsWith('order by h.ordre desc'));
    assert.ok(!/\$[1-4]/.test(suite), 'les paramètres ne servent qu\'au choix de la page');
    assert.ok(SQL_HISTORIQUE_DES_LIGNES.includes('where ligne_id = any($1::uuid[]) order by ligne_id, ordre desc limit 20001'));
  });
});

describe('H1-18 droits : la voie, la personne, puis la base, avant toute lecture', () => {
  test('H1-18 la porte est dans la liste fermée (lecture), une seule fois', () => {
    assert.equal(ACTIONS_TRESORERIE.filter((a) => a === ACTION).length, 1);
    assert.ok(ACTIONS_LECTURE_TRESORERIE.includes(ACTION));
  });
  test('H1-18 n8n, un robot, l\'assistant : refusés (voie_refusee) avant la configuration et la base', async () => {
    const p = service({ tresorerie: [ADRESSE, 'n8n', 'robot'] });
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_copie', 'routine']) {
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'voie_refusee');
    }
    assert.equal(p.lectures(), 0);
    assert.equal(p.base.ouvertures(), 0);
  });
  test('H1-18 un compte hors des listes : tresorerie_droit_refuse avant la base', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV('intrus@exemple.test'), { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    assert.equal(p.base.ouvertures(), 0);
  });
  test('H1-18 la base fermée (`ouvert` faux) refuse aussi : aucune lecture de l\'historique', async () => {
    const p = service({ base: fausseBase({ ouvert: false, page: [brute('h1', 1, 'regler', 'L1')] }) });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    assert.equal(p.base.sqls().includes(SQL_HISTORIQUE_GLOBAL), false);
  });
  test('H1-18 aucun essai à blanc', async () => {
    const p = service();
    await assert.rejects(p.s.executer({ ...NAV(), aBlanc: true }, { action: ACTION, ...DEMANDE }), (e) => e.statut === 400 && e.code === 'essai_a_blanc_impossible');
  });
  test('H1-18 la porte n\'est écrite dans aucune liste de porte-base.js (lectures du navigateur, de l\'assistant)', () => {
    const texte = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');
    assert.ok(!texte.includes(ACTION));
  });
});

describe('H1-19 le journal du serveur ne reçoit rien de sensible', () => {
  test('H1-19 seulement { evenement, action, statut, code, dureeMs } : aucun montant, nom, e-mail, numéro', async () => {
    const page = [brute('h1', 1, 'regler', 'L1', { societe: 'Société A', numero: 'F-2026-100', montant: '100.00' })];
    const p = service({ base: fausseBase({ page }) });
    await p.s.executer(NAV(), { action: ACTION, ...DEMANDE });
    await assert.rejects(p.s.executer(NAV('intrus@exemple.test'), { action: ACTION, ...DEMANDE }));
    for (const e of p.evenements) {
      assert.ok(Object.keys(e).every((k) => ['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), JSON.stringify(Object.keys(e)));
      assert.ok(!/Société|F-2026|100|exemple/.test(JSON.stringify({ ...e, dureeMs: 0 })));
    }
  });
});

describe('H1-22 une demande invalide est refusée avant la base', () => {
  const mauvaises = [
    ['du manquant', { au: '2026-12-17' }],
    ['au manquant', { du: '2026-12-17' }],
    ['une date qui n\'existe pas (31 février)', { du: '2026-02-31', au: '2026-03-01' }],
    ['une date mal écrite', { du: '17/12/2026', au: '2026-12-17' }],
    ['du après au', { du: '2026-12-18', au: '2026-12-17' }],
    ['plus de 92 jours (93)', { du: '2026-09-15', au: '2026-12-17' }],
    ['un an entier (« 12 derniers mois »)', { du: '2025-12-18', au: '2026-12-17' }],
    ['avant non numérique', { ...DEMANDE, avant: 'abc' }],
    ['avant en nombre', { ...DEMANDE, avant: 51 }],
    ['avant trop long', { ...DEMANDE, avant: '1'.repeat(19) }],
    ['limite 0', { ...DEMANDE, limite: 0 }],
    ['limite 201', { ...DEMANDE, limite: 201 }],
    ['limite à virgule', { ...DEMANDE, limite: 10.5 }],
    ['une clé inconnue', { ...DEMANDE, ligne_id: 'x' }],
  ];
  for (const [libelle, demande] of mauvaises) {
    test(`H1-22 ${libelle} : 400 demande_invalide, ni configuration ni base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action: ACTION, ...demande }), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('H1-22 / H2-22 92 jours passent, 93 sont refusés ; la limite par défaut est 100', () => {
    assert.deepEqual(validerHistoriqueGlobal({ du: '2026-09-16', au: '2026-12-17' }), { du: '2026-09-16', au: '2026-12-17', avant: null, limite: 100 });
    assert.deepEqual(validerHistoriqueGlobal({ du: '2026-10-01', au: '2026-12-31', avant: '51', limite: 200 }), { du: '2026-10-01', au: '2026-12-31', avant: '51', limite: 200 });
    assert.throws(() => validerHistoriqueGlobal({ du: '2026-09-15', au: '2026-12-17' }), (e) => e.constructor.name === 'DemandeInvalide');
  });
});

describe('H1-20 la fenêtre « Modifier une facture » : la lecture d\'une ligne rend exactement la même réponse qu\'avant', () => {
  test('H1-20 entreesDeHistorique : même forme, mêmes valeurs (dont la date lue sautée et l\'entrée défaite)', () => {
    const rows = [
      { id: 'h5', action: 'date_lue', qui: 'base', par_ou: 'base', quand: '2026-12-17 10:00', avant: null, apres: { date_lue: '2026-12-31' }, annule_id: null },
      { id: 'h4', action: 'defaire', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-17 09:30', avant: null, apres: null, annule_id: 'h3' },
      { id: 'h3', action: 'urgent', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-17 09:00', avant: { urgent: false }, apres: { urgent: true }, annule_id: null },
      { id: 'h2', action: 'regler', qui: ADRESSE, quand: '2026-12-16 09:00', annule_id: null },
      { id: 'h1', action: 'creer_ligne', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-15 09:00', avant: null, apres: null, annule_id: null },
    ];
    assert.deepEqual(entreesDeHistorique(rows), [
      { id: 'h5', action: 'date_lue', qui: 'base', par_ou: 'base', quand: '2026-12-17 10:00', avant: null, apres: { date_lue: '2026-12-31' }, defait: false, defaisable: false },
      { id: 'h4', action: 'defaire', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-17 09:30', avant: null, apres: null, defait: false, defaisable: false },
      { id: 'h3', action: 'urgent', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-17 09:00', avant: { urgent: false }, apres: { urgent: true }, defait: true, defaisable: false },
      { id: 'h2', action: 'regler', qui: ADRESSE, par_ou: null, quand: '2026-12-16 09:00', avant: null, apres: null, defait: false, defaisable: true },
      { id: 'h1', action: 'creer_ligne', qui: ADRESSE, par_ou: 'ecran', quand: '2026-12-15 09:00', avant: null, apres: null, defait: false, defaisable: false },
    ]);
  });
});

describe('T60 (199) « Historique » : le montant noté par la routine', () => {
  test('C13 l\'entrée figer_montant est rendue avec son `apres`, non défaisable ; le paiement d\'avant reste défaisable', () => {
    const apres = { montant_regle: 1100, avoir_regle: false, corrigee_apres: true };
    const lignes = [{ ligne_id: 'L1', id: 'h2', action: 'figer_montant', annule_id: null }, { ligne_id: 'L1', id: 'h1', action: 'regler', annule_id: null }];
    const r = construireHistoriqueGlobal({ aujourdhui: '2026-12-17', rows: [{ ...brute('h2', 2, 'figer_montant', 'L1'), apres }, brute('h1', 1, 'regler', 'L1')], lignes });
    assert.deepEqual(r.entrees.map((e) => [e.action, e.defaisable]), [['figer_montant', false], ['regler', true]]);
    assert.deepEqual(r.entrees[0].apres, apres);
  });
});
