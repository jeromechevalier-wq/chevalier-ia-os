// Trésorerie, PR 10 : les QUATRE portes de la reprise du classeur (functions/src/base/tresorerie-reprise-porte.js, branchées dans tresorerie-base.js). Faux PostgreSQL, aucun réseau.
// Données INVENTÉES (exemple.test, « Société A », 100 €). La preuve dans la vraie base : outils/base/tests/87_tresorerie_reprise.sql.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceTresorerie, SQL_ACCES, ACTIONS_TRESORERIE, ACTIONS_LECTURE_TRESORERIE, REFUS_BASE } from '../functions/src/base/tresorerie-base.js';
import { ACTIONS_REPRISE, ACTIONS_REPRISE_ECRITURE, ACTIONS_REPRISE_LECTURE, LIGNES_REPRISE_MAX, SQL_REPRISE } from '../functions/src/base/tresorerie-reprise-porte.js';
import * as R from '../functions/src/base/tresorerie-reprise.js';
import { fabriquerClasseurEssai, serie as d, PLAN_ESSAI, entete } from './_classeur-reprise.js';

const JEROME = 'titulaire@exemple.test';
const EQUIPE = 'alice@exemple.test';
const NAV = (email = JEROME) => ({ voie: 'navigateur', email });
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple/.test(String(e.message));

const octets = fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(),
  ['Société A', 'FA-1', d('2026-01-02'), -100, d('2026-01-20'), null, null, 'VIR'],
  ['Société A', 'FA-2', d('2026-01-03'), -200, null, 'PAYE', d('2026-01-10'), 'VIR'],
  ['Société C', 'FC-1', d('2026-01-03'), 1000, d('2026-02-01')]] }]);
const LOT = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: '2026-12-15' }).lot;
const copie = () => JSON.parse(JSON.stringify(LOT));
const PHRASE = R.phraseDeConfirmation(3);
const ID = R.identifiantReprise(LOT.empreinte);
const RESULTAT_SQL = { ok: true, a_blanc: false, lot: ID, nb: 3, nouvelles: 3, deja: 0, presentes: 0, societes_creees: 2, societes_sens_different: 0, conflits_sens: 0, retirees_annulation: 0, retirees_a_la_main: 0,
  totaux_nouvelles: { a_payer: 10000, a_recevoir: 100000, delegation: 0, nb_payees: 1 }, differences: [{ cle: 'ab'.repeat(16), societe: 'Société A', numero: 'FA-1', champs: [{ champ: 'montant', base: '100.00', fichier: '120.00' }, { champ: 'secret', base: 'x', fichier: 'y' }] }],
  details: [{ genre: 'conflit_sens', societe: 'Société B', numero: 'FB-1', sens_fiche: 'client', sens_fichier: 'fournisseur', secret: 'x' }, { genre: 'inconnu', societe: 'Z' }], cles_deja: [], cles_presentes: [] };

function fausseBase({ ouvert = true, reponses = () => null } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
      const r = reponses(sql, valeurs);
      if (r) return r;
      return { rows: [{ r: RESULTAT_SQL }] };
    },
    liberer() {},
  });
  return { ouvrir, journal, sqls: () => journal.map((j) => j.sql), metier: () => journal.filter((j) => /^select public\.tresorerie_reprise/.test(j.sql)) };
}
function service({ base = fausseBase(), tresorerie = [EQUIPE, JEROME], titulaires = [JEROME] } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({ lireConfiguration: async () => { lectures += 1; return { espace: 'espace-essai' }; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: titulaires, journal: (e) => evenements.push(e) });
  return { s, base, evenements, lectures: () => lectures };
}
const DEMANDES = {
  tresorerie_reprise_apercu: { lot: LOT },
  tresorerie_reprise_lire: {},
  tresorerie_reprise_appliquer: { lot: LOT, confirmation: PHRASE },
  tresorerie_reprise_annuler: { lot: ID, raison: 'Mauvais classeur', confirmation: `ANNULER LA REPRISE ${ID}` },
};

describe('T-PR10.P1 la liste des actions de la reprise est fermée', () => {
  test('T-PR10.P1 quatre actions, écrites nom par nom, dans la liste fermée du service', () => {
    assert.deepEqual([...ACTIONS_REPRISE].sort(), ['tresorerie_reprise_annuler', 'tresorerie_reprise_apercu', 'tresorerie_reprise_appliquer', 'tresorerie_reprise_lire']);
    assert.deepEqual([...ACTIONS_REPRISE_ECRITURE].sort(), ['tresorerie_reprise_annuler', 'tresorerie_reprise_appliquer']);
    for (const a of ACTIONS_REPRISE) assert.equal(ACTIONS_TRESORERIE.filter((x) => x === a).length, 1);
    for (const a of ACTIONS_REPRISE_LECTURE) assert.ok(ACTIONS_LECTURE_TRESORERIE.includes(a));
    for (const a of ACTIONS_REPRISE_ECRITURE) assert.ok(!ACTIONS_LECTURE_TRESORERIE.includes(a));
    assert.ok(Object.isFrozen(ACTIONS_REPRISE) && LIGNES_REPRISE_MAX === 5000);
  });
  for (const [action, demande] of Object.entries(DEMANDES)) {
    test(`T-PR10.P1 ${action} : une demande valide est servie`, async () => {
      const p = service();
      const r = await p.s.executer(NAV(), { action, ...demande });
      assert.equal(r.ok, true);
    });
  }
});

describe('T-PR10.P2 droits : la personne qui administre l\'espace SEULE, la voie écran SEULE, la base ferme aussi', () => {
  for (const [action, demande] of Object.entries(DEMANDES)) {
    test(`T-PR10.P2 ${action} : une personne de la liste de la trésorerie (hors titulaire) est refusée avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(EQUIPE), { action, ...demande }), refuse(403, 'tresorerie_droit_refuse'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.sqls().length, 0);
    });
    test(`T-PR10.P2 ${action} : un inconnu, une liste de titulaires vide ou illisible = refus`, async () => {
      for (const p of [service({ titulaires: [] }), service({ titulaires: ['intrus@exemple.test'] }), service({ titulaires: async () => { throw new Error('fiche illisible'); } })]) {
        await assert.rejects(p.s.executer(NAV(JEROME), { action, ...demande }), refuse(403, 'tresorerie_droit_refuse'));
        assert.equal(p.base.sqls().length, 0);
      }
    });
    test(`T-PR10.P2 ${action} : n8n, l'assistant, un robot et la routine sont refusés (voie)`, async () => {
      const p = service();
      for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', 'robot_copie']) {
        await assert.rejects(p.s.executer({ voie, email: JEROME }, { action, ...demande }), refuse(403, 'voie_refusee'));
      }
      assert.equal(p.base.sqls().length, 0);
    });
    test(`T-PR10.P2 ${action} : un essai à blanc de la porte est refusé`, async () => {
      const p = service();
      await assert.rejects(p.s.executer({ ...NAV(), aBlanc: true }, { action, ...demande }), (e) => e.statut === 400 && e.code === 'essai_a_blanc_impossible');
    });
    test(`T-PR10.P2 ${action} : la base ferme malgré le serveur (403, aucune fonction de reprise appelée)`, async () => {
      const p = service({ base: fausseBase({ ouvert: false }) });
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(403, 'tresorerie_droit_refuse'));
      assert.equal(p.base.metier().length, 0);
    });
  }
});

describe('T-PR10.P3 la confirmation est calculée et vérifiée CÔTÉ SERVEUR', () => {
  test('T-PR10.P3 reprendre : sans phrase, ou une phrase qui n\'est pas un texte de 1 à 40 signes : refus, la base n\'est jamais ouverte', async () => {
    for (const confirmation of [undefined, '', 'x'.repeat(41), 1, null, {}]) {
      const p = service();
      const demande = { action: 'tresorerie_reprise_appliquer', lot: LOT };
      if (confirmation !== undefined) demande.confirmation = confirmation;
      await assert.rejects(p.s.executer(NAV(), demande), refuse(400, 'confirmation_obligatoire'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.sqls().length, 0);
    }
  });
  test('T-PR10.P3 la phrase est COMPARÉE PAR LA BASE (qui sait combien de lignes seront réellement écrites) : transmise en paramètre, son refus devient 400 « confirmation_obligatoire »', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', lot: LOT, confirmation: 'REPRENDRE 2 LIGNES' });
    const [appel] = p.base.metier();
    assert.match(appel.sql, /tresorerie_reprise_appliquer\(\$1::jsonb, \$2::boolean, \$3::text\)/);
    assert.equal(appel.valeurs[2], 'REPRENDRE 2 LIGNES');
    const q = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_reprise/.test(sql)) { const e = new Error('texte de pg avec Société A et 100'); e.code = 'P0001'; e.detail = 'confirmation_obligatoire'; throw e; } return null; } }) });
    await assert.rejects(q.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', lot: LOT, confirmation: 'REPRENDRE 9 LIGNES' }), refuse(400, 'confirmation_obligatoire'));
  });
  test('T-PR10.P3 un titulaire absent de la liste des personnes de la base : message clair (403 « reprise_acces_base »), pas « réservé »', async () => {
    for (const action of ['tresorerie_reprise_apercu', 'tresorerie_reprise_lire', 'tresorerie_reprise_appliquer']) {
      const q = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_reprise|tresorerie_historique/.test(sql)) { const e = new Error('refus'); e.code = 'P0001'; e.detail = 'acces_refuse'; throw e; } return null; } }) });
      await assert.rejects(q.s.executer(NAV(), { action, ...DEMANDES[action] }), (e) => e.statut === 403 && e.code === 'reprise_acces_base' && /liste des personnes autorisées/.test(e.message));
    }
  });
  test('T-PR10.P3 la phrase vient du LOT RELU : un lot dont une ligne a été retirée à la main (empreinte ou totaux faux) est refusé, même avec la bonne phrase', async () => {
    const l = copie(); l.lignes.pop();
    const p = service();
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', lot: l, confirmation: `REPRENDRE ${l.lignes.length} LIGNES` }), refuse(400, 'demande_invalide'));
    assert.equal(p.base.sqls().length, 0);
  });
  test('T-PR10.P3 annuler : la phrase porte l\'identifiant du lot', async () => {
    for (const confirmation of [undefined, 'ANNULER', `ANNULER LA REPRISE ${'0'.repeat(12)}`, `annuler la reprise ${ID}`]) {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reprise_annuler', lot: ID, raison: 'Erreur', ...(confirmation === undefined ? {} : { confirmation }) }), refuse(400, 'confirmation_obligatoire'));
      assert.equal(p.base.sqls().length, 0);
    }
  });
  test('T-PR10.P3 l\'aperçu rend la phrase à taper, calculée par le serveur', async () => {
    const r = await service().s.executer(NAV(), { action: 'tresorerie_reprise_apercu', lot: LOT });
    assert.equal(r.phrase_confirmation, 'REPRENDRE 3 LIGNES');   // le nombre de lignes RÉELLEMENT nouvelles (celui de la base), pas celui du fichier
    const q = service({ base: fausseBase({ reponses: (sql) => (/reprise_appliquer/.test(sql) ? { rows: [{ r: { ...RESULTAT_SQL, nouvelles: 1, a_blanc: true } }] } : null) }) });
    assert.equal((await q.s.executer(NAV(), { action: 'tresorerie_reprise_apercu', lot: LOT })).phrase_confirmation, 'REPRENDRE 1 LIGNES');
    assert.equal(r.identifiant, ID);
    assert.deepEqual(r.totaux_fichier, LOT.totaux);
  });
});

describe('T-PR10.P4 la forme de la demande est contrôlée avant la base', () => {
  const mauvaises = [
    ['une clé inconnue', 'tresorerie_reprise_apercu', { lot: LOT, role: 'proprietaire' }],
    ['un lot qui n\'est pas un objet', 'tresorerie_reprise_apercu', { lot: 'texte' }],
    ['un lot sans ligne', 'tresorerie_reprise_apercu', { lot: { ...copie(), lignes: [] } }],
    ['un montant à virgule dans une ligne', 'tresorerie_reprise_apercu', { lot: (() => { const l = copie(); l.lignes[0].montant = 1.5; return l; })() }],
    ['un sens inconnu', 'tresorerie_reprise_apercu', { lot: (() => { const l = copie(); l.lignes[0].sens = 'ami'; return l; })() }],
    ['des totaux faux', 'tresorerie_reprise_apercu', { lot: (() => { const l = copie(); l.totaux.a_payer += 100; return l; })() }],
    ['un identifiant de lot mal écrit', 'tresorerie_reprise_annuler', { lot: 'xyz', raison: 'Erreur', confirmation: 'ANNULER LA REPRISE xyz' }],
    ['une raison vide', 'tresorerie_reprise_annuler', { lot: ID, raison: '   ', confirmation: `ANNULER LA REPRISE ${ID}` }],
    ['une raison trop longue', 'tresorerie_reprise_annuler', { lot: ID, raison: 'x'.repeat(501), confirmation: `ANNULER LA REPRISE ${ID}` }],
    ['une clé inconnue en lecture', 'tresorerie_reprise_lire', { lot: ID }],
  ];
  for (const [libelle, action, demande] of mauvaises) {
    test(`T-PR10.P4 ${libelle} : 400 avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(400, 'demande_invalide'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.sqls().length, 0);
    });
  }
});

describe('T-PR10.P5 la transaction, les paramètres et ce que la réponse laisse passer', () => {
  test('T-PR10.P5 aperçu : « begin read only », la fonction « à blanc » (true), le lot en PARAMÈTRE jamais dans le texte SQL, rien d\'écrit', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_reprise_apercu', lot: LOT });
    assert.equal(p.base.sqls().filter((x) => x === 'begin read only').length, 1);
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 0);
    const [appel] = p.base.metier();
    assert.match(appel.sql, /tresorerie_reprise_appliquer\(\$1::jsonb, \$2::boolean, \$3::text\)/);
    assert.equal(appel.valeurs[2], null);
    assert.equal(appel.valeurs[1], true);
    assert.equal(JSON.parse(appel.valeurs[0]).empreinte, LOT.empreinte);
    assert.ok(!appel.sql.includes('FA-1') && !appel.sql.includes('Société'));
  });
  test('T-PR10.P5 reprendre : UNE transaction « begin », « à blanc » = false, un seul commit', async () => {
    const p = service();
    const r = await p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', ...DEMANDES.tresorerie_reprise_appliquer });
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 1);
    assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 1);
    assert.equal(p.base.metier()[0].valeurs[1], false);
    assert.equal(r.reprise.nouvelles, 3);
  });
  test('T-PR10.P5 la réponse ne rend que des nombres et des clés connues : un champ inattendu de la base est écarté', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (/reprise_appliquer/.test(sql) ? { rows: [{ r: { ...RESULTAT_SQL, nom_secret: 'Société A', societes: ['Société A'] } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', ...DEMANDES.tresorerie_reprise_appliquer });
    assert.ok(!JSON.stringify(r).includes('nom_secret') && !JSON.stringify(r).includes('secret') && !JSON.stringify(r).includes('inconnu'));
    // La société et le numéro sont rendus (c'est ce qui rend une différence lisible) mais seulement dans la réponse à la personne autorisée.
    assert.deepEqual(r.reprise.differences, [{ cle: 'ab'.repeat(16), societe: 'Société A', numero: 'FA-1', champs: [{ champ: 'montant', base: '100.00', fichier: '120.00' }] }]);
    assert.deepEqual(r.reprise.details, [{ genre: 'conflit_sens', societe: 'Société B', numero: 'FB-1', sens_fiche: 'client', sens_fichier: 'fournisseur' }]);
    assert.ok(!JSON.stringify(p.evenements).includes('Société') && !JSON.stringify(p.evenements).includes('FA-1'));   // le JOURNAL ne garde ni nom ni numéro
  });
  test('T-PR10.P5 annuler : la raison et le lot sont des PARAMÈTRES ; la réponse compte les lignes retirées, touchées et déjà retirées', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (/reprise_annuler/.test(sql) ? { rows: [{ r: { ok: true, lot: ID, retirees: 2, touchees: 1, deja_retirees: 0 } }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_reprise_annuler', ...DEMANDES.tresorerie_reprise_annuler });
    assert.deepEqual(r.annulation, { lot: ID, retirees: 2, touchees: 1, deja_retirees: 0 });
    assert.deepEqual(p.base.metier()[0].valeurs, [ID, 'Mauvais classeur']);
  });
  test('T-PR10.P5 la liste des reprises : une ligne par lot, avec la phrase de retour ; une valeur mal formée est écartée', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => (/h\.action = 'reprise'/.test(sql) ? { rows: [{ lot: ID, nb: 3, retirees: 0, quand: '2026-12-15 10:00', qui: JEROME }, { lot: 'pas un lot', nb: 1 }] } : null) }) });
    const r = await p.s.executer(NAV(), { action: 'tresorerie_reprise_lire' });
    assert.equal(r.reprises.length, 1);
    assert.equal(r.reprises[0].phrase_annulation, `ANNULER LA REPRISE ${ID}`);
    assert.equal(p.base.sqls().filter((x) => x === 'begin read only').length, 1);
  });
  test('T-PR10.P5 le journal du service ne reçoit ni lot, ni nom, ni montant', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', ...DEMANDES.tresorerie_reprise_appliquer });
    const texte = JSON.stringify(p.evenements);
    assert.ok(!/Société|FA-1|10000|100000/.test(texte));
    assert.deepEqual(Object.keys(p.evenements[0]).sort(), ['action', 'dureeMs', 'evenement', 'statut']);
  });
});

describe('T-PR10.P6 les refus de la base sont dits en français simple', () => {
  const casLimites = [['reprise_invalide', 400], ['reprise_totaux', 400], ['reprise_introuvable', 404], ['raison_obligatoire', 400], ['acces_refuse', 403]];
  for (const [detail, statut] of casLimites) {
    test(`T-PR10.P6 « ${detail} » → ${statut}, une phrase de REFUS_BASE`, async () => {
      assert.ok(Object.hasOwn(REFUS_BASE, detail));
      const p = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_reprise/.test(sql)) { const e = new Error('texte de pg avec Société A et 100'); e.code = 'P0001'; e.detail = detail; throw e; } return null; } }) });
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reprise_appliquer', ...DEMANDES.tresorerie_reprise_appliquer }), (e) => e.statut === statut && !/Société|100|pg/.test(e.message) && e.message.length > 10);
    });
  }
  test('T-PR10.P6 la migration absente (fonction introuvable) = « pas encore installée » (503)', async () => {
    const p = service({ base: fausseBase({ reponses: (sql) => { if (/tresorerie_historique/.test(sql)) { const e = new Error('absent'); e.code = '42883'; throw e; } return null; } }) });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reprise_lire' }), refuse(503, 'non_installe'));
  });
  test('T-PR10.P6 la base injoignable = 503, jamais le texte de la connexion', async () => {
    const p = service({ base: { ...fausseBase(), ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_reprise_lire' }), refuse(503, 'base_injoignable'));
  });
});

describe('T-PR10.P7 la reprise n\'est branchée nulle part ailleurs', () => {
  const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
  test('T-PR10.P7 le fichier des portes n\'écrit pas de SQL de modification ni ne cite l\'assistant, n8n ou une adresse', () => {
    const source = lire('functions/src/base/tresorerie-reprise-porte.js');
    assert.ok(!/\b(insert into|update public|delete from|drop |alter table)\b/i.test(source));
    assert.ok(!/n8n|assistant|mcp/i.test(source.replace(/\/\/.*$/gm, '')));
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(source));
  });
  test('T-PR10.P7 aucune liste de la porte, aucun outil MCP ni service d\'assistant ne cite la reprise', () => {
    assert.ok(!/tresorerie/i.test(lire('functions/src/base/porte-base.js')));
    assert.ok(!/tresorerie_reprise/.test(lire('functions/src/index.js')));
  });
});

// La lecture des reprises était refusée par le VRAI PostgreSQL (42803 : la sous-requête « retirees » lisait h.apres, absent du « group by ») ; la fausse base ne pouvait pas le voir.
// La preuve sur un vrai PostgreSQL (aperçu, reprise, lecture, annulation, relecture) : outils/base/tester-tresorerie-reprise.mjs (à la main, hors coche). Ici, la FORME de la requête.
test('T-PR10.L1 lecture des reprises : les lots sont regroupés d\'abord, la sous-requête « retirees » ne lit aucune colonne de la table regroupée', () => {
  const sql = SQL_REPRISE.lots;
  const sous = sql.slice(sql.indexOf('(select count(distinct a.ligne_id)'), sql.indexOf(') as retirees'));
  assert.ok(sous.length > 0);
  assert.doesNotMatch(sous, /\bh\./);
  assert.match(sous, /= g\.lot\b/);
  assert.match(sql, /^select g\.lot, g\.nb, g\.quand, g\.qui, \(select /);
  assert.match(sql, /group by h\.apres ->> 'lot'\) g order by g\.premier desc limit 200$/);
});
