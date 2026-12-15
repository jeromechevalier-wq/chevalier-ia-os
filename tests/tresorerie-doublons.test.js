// Module Trésorerie, T2 : les DOUBLONS POSSIBLES. Le serveur (lecture `tresorerie_lire_doublons`, écritures `tresorerie_relier` et `tresorerie_pas_doublon`) avec un faux PostgreSQL, puis
// les textes de l'écran (js/modules/tresorerie/logique-doublons.js). Aucune base réelle, aucun réseau. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €).
// La base elle-même (migration 101) : outils/base/tests/99b_tresorerie_doublons.sql ; la requête des paires sur un vrai PostgreSQL : outils/base/tester-tresorerie-doublons.mjs (hors coche).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceTresorerie, SQL_ACCES, SQL_DOUBLONS_INSTALLES, SQL_DOUBLONS_POSSIBLES, ECART_DOUBLON, DOUBLONS_MAX, REFUS_BASE, paireDeDoublon,
} from '../functions/src/base/tresorerie-base.js';
import { ACTIONS_EN_CLAIR } from '../functions/src/base/tresorerie-excel.js';
import {
  ACTIONS_DOUBLONS, TEXTES_DOUBLONS, texteBandeauDoublons, etatBandeauDoublons, casesDeCote, texteOrigine, texteRaison, clePaire,
} from '../js/modules/tresorerie/logique-doublons.js';
import { resumeHistorique } from '../js/modules/tresorerie/logique-fenetres.js';
import { BULLES } from '../js/modules/tresorerie/logique.js';

const ADRESSE = 'alice@exemple.test';
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple/.test(String(e.message));

function fausseBase({ installee = true, paires = [], erreur = null } = {}) {
  const journal = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql === SQL_ACCES) return { rows: [{ ouvert: true }] };
        if (sql === SQL_DOUBLONS_INSTALLES) return { rows: [{ installee }] };
        if (erreur) throw erreur;
        if (sql === SQL_DOUBLONS_POSSIBLES) return { rows: paires };
        return { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql) };
}
function service(base = fausseBase(), tresorerie = [ADRESSE]) {
  let lectures = 0;
  const s = creerServiceTresorerie({ lireConfiguration: async () => { lectures += 1; return { espace: 'espace-essai' }; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: [], journal: () => {} });
  return { s, base, lectures: () => lectures };
}
const ligneLue = (n, raison = 'mois') => ({
  a_id: `a-${n}`, a_nom: 'Société A', a_numero: `F-${n}`, a_date_piece: '2026-12-01', a_montant: '100.00', a_origine: 'achats', a_prochaine: '2026-12-31', a_dernier: null, a_payee: false,
  b_id: `b-${n}`, b_nom: 'Société A', b_numero: null, b_date_piece: null, b_montant: '-100.00', b_origine: 'saisie', b_prochaine: null, b_dernier: '2026-12-10', b_payee: true, raison,
});

describe('T2.S1 la lecture des paires : une transaction en lecture seule, l\'écart en PARAMÈTRE, la borne', () => {
  test('T2.S1 réponse : { ok, plus, paires } ; montants en centimes entiers, dates en texte', async () => {
    const p = service(fausseBase({ paires: [ligneLue(1, 'numero')] }));
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_doublons' });
    assert.equal(r.ok, true);
    assert.equal(r.installee, true);
    assert.equal(r.plus, false);
    assert.deepEqual(r.paires, [{
      achats: { ligne_id: 'a-1', nom: 'Société A', numero: 'F-1', date_piece: '2026-12-01', montant: 10000, origine: 'achats', echeance: '2026-12-31', payee: false },
      autre: { ligne_id: 'b-1', nom: 'Société A', numero: null, date_piece: null, montant: -10000, origine: 'saisie', echeance: '2026-12-10', payee: true },
      raison: 'numero',
    }]);
    assert.equal(p.base.sqls().filter((x) => x === 'begin read only').length, 1);
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 0);
    const appel = p.base.journal.find((j) => j.sql === SQL_DOUBLONS_POSSIBLES);
    assert.deepEqual(appel.valeurs, ['0.1']);
    assert.equal(ECART_DOUBLON, 0.10);
  });
  test('T2.S1 plus de 200 paires : « plus » et 200 paires seulement', async () => {
    const p = service(fausseBase({ paires: Array.from({ length: DOUBLONS_MAX + 1 }, (_, i) => ligneLue(i)) }));
    const r = await p.s.executer(NAV(), { action: 'tresorerie_lire_doublons' });
    assert.equal(r.plus, true);
    assert.equal(r.paires.length, DOUBLONS_MAX);
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes(`limit ${DOUBLONS_MAX + 1}`));
  });
  test('T2.S1 la requête : la règle « même société » de la base, les « deux factures » exclues, aucun texte de valeur, aucune table des Achats écrite', () => {
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes('public.tresorerie_meme_societe(a.id, b.id)'));
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes('public.tresorerie_pas_doublons'));
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes('$1::numeric'));
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes("or b.origine = 'repetition')"), 'une ligne qui revient passe par le chemin « mois » (0.16)');
    assert.ok(SQL_DOUBLONS_POSSIBLES.includes('greatest(abs(a.montant), abs(b.montant)) > 0'), 'deux montants à zéro ne sont jamais « proches »');
    assert.ok(!/\b(insert|update|delete|truncate)\b/i.test(SQL_DOUBLONS_POSSIBLES));
    assert.ok(!/0\.1\b|exemple|Société/.test(SQL_DOUBLONS_POSSIBLES));
  });
  test('T2.S1 paireDeDoublon : une raison inconnue devient « mois », un montant illisible devient null', () => {
    const p = paireDeDoublon({ ...ligneLue(2), raison: 'autre', a_montant: null });
    assert.equal(p.raison, 'mois');
    assert.equal(p.achats.montant, null);
  });
});

describe('T2.S8 migration 101 absente : une réponse normale sans paire (l\'écran n\'affiche rien), jamais une panne', () => {
  test('T2.S8 installee: false → 200 { ok, installee: false, paires: [] }, et la requête des paires n\'est pas lancée', async () => {
    const p = service(fausseBase({ installee: false }));
    assert.deepEqual(await p.s.executer(NAV(), { action: 'tresorerie_lire_doublons' }), { ok: true, installee: false, plus: false, paires: [] });
    assert.ok(!p.base.sqls().includes(SQL_DOUBLONS_POSSIBLES));
  });
  test('T2.S8 « installée » demande aussi que « relier » soit ouvert à la porte (après 101-revenir : plus de bandeau), sans erreur si la fonction manque', () => {
    assert.ok(SQL_DOUBLONS_INSTALLES.includes("coalesce(has_function_privilege('porte', to_regprocedure('public.tresorerie_relier(uuid,uuid)'), 'execute'), false)"));
  });
});

describe('T2.S3 relier et « deux factures » : la bonne fonction, des paramètres, une transaction en écriture', () => {
  for (const [action, demande, fonction] of [
    ['tresorerie_relier', { ligne_achats_id: U1, ligne_autre_id: U2 }, 'select public.tresorerie_relier($1::uuid, $2::uuid) as r'],
    ['tresorerie_pas_doublon', { ligne_a_id: U1, ligne_b_id: U2 }, 'select public.tresorerie_pas_doublon($1::uuid, $2::uuid) as r'],
  ]) {
    test(`T2.S3 ${action}`, async () => {
      const p = service();
      const r = await p.s.executer(NAV(), { action, ...demande });
      assert.equal(r.ok, true);
      const appel = p.base.journal.find((j) => j.sql === fonction);
      assert.ok(appel, fonction);
      assert.deepEqual(appel.valeurs, [U1, U2]);
      assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 1);
      assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 1);
    });
  }
});

describe('T2.S4 demandes mal formées : 400 avant la configuration et la base', () => {
  const mauvaises = [
    ['relier sans ligne des Achats', 'tresorerie_relier', { ligne_autre_id: U2 }],
    ['relier sans autre ligne', 'tresorerie_relier', { ligne_achats_id: U1 }],
    ['relier deux fois la même ligne', 'tresorerie_relier', { ligne_achats_id: U1, ligne_autre_id: U1 }],
    ['relier un identifiant qui n\'en est pas un', 'tresorerie_relier', { ligne_achats_id: 'F-1', ligne_autre_id: U2 }],
    ['« deux factures » avec une seule ligne', 'tresorerie_pas_doublon', { ligne_a_id: U1 }],
    ['« deux factures » avec la même ligne', 'tresorerie_pas_doublon', { ligne_a_id: U2, ligne_b_id: U2 }],
    ['une clé en trop', 'tresorerie_pas_doublon', { ligne_a_id: U1, ligne_b_id: U2, force: true }],
    ['une clé en trop à la lecture', 'tresorerie_lire_doublons', { ecart: 0.5 }],
  ];
  for (const [libelle, action, demande] of mauvaises) {
    test(`T2.S4 ${libelle}`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action, ...demande }), refuse(400, 'demande_invalide'));
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
});

describe('T2.S5 droits : seulement l\'écran, seulement la liste de la trésorerie', () => {
  for (const action of ['tresorerie_lire_doublons', 'tresorerie_relier', 'tresorerie_pas_doublon']) {
    test(`T2.S5 ${action} : un compte hors liste, n8n, l'assistant et un robot sont refusés avant la base`, async () => {
      const demande = { action, ...(action === 'tresorerie_relier' ? { ligne_achats_id: U1, ligne_autre_id: U2 } : action === 'tresorerie_pas_doublon' ? { ligne_a_id: U1, ligne_b_id: U2 } : {}) };
      const p = service();
      await assert.rejects(p.s.executer(NAV('intrus@exemple.test'), demande), (e) => e.statut === 403);
      for (const voie of ['n8n', 'assistant', 'robot']) await assert.rejects(p.s.executer({ voie, email: ADRESSE }, demande), (e) => e.statut === 403 || e.statut === 404);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('T2.S5 aucune liste de l\'assistant, de n8n ni des lectures directes ne cite les doublons ; porte-base.js ne cite pas la trésorerie', () => {
    const porte = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');
    assert.ok(!/tresorerie/i.test(porte));
    for (const f of ['../functions/src/mcp/outils.js', '../functions/src/mcp/registre.js']) {
      let texte = '';
      try { texte = readFileSync(new URL(f, import.meta.url), 'utf8'); } catch { continue; }
      assert.ok(!/tresorerie_(relier|pas_doublon|lire_doublons)/.test(texte), f);
    }
  });
});

describe('T2.S6 les refus de la base sont traduits par une phrase à nous', () => {
  for (const code of ['meme_ligne', 'relier_pas_achats', 'relier_autre_invalide', 'relier_autre_societe', 'relier_deja_engagee', 'relier_montant_non_lu', 'relier_sans_echeance', 'relier_parts_invalides', 'paire_invalide', 'ligne_retiree', 'ligne_introuvable']) {
    test(`T2.S6 ${code}`, async () => {
      assert.ok(Object.hasOwn(REFUS_BASE, code), code);
      const e = Object.assign(new Error('texte interne 100,00 € Société A alice@exemple.test'), { code: 'P0001', detail: code });
      const p = service(fausseBase({ erreur: e }));
      await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_relier', ligne_achats_id: U1, ligne_autre_id: U2 }), refuse(REFUS_BASE[code][0], code));
      assert.equal(p.base.sqls().filter((x) => x === 'commit').length, 0);
    });
  }
  test('T2.S6 les phrases propres à « relier » (aucune ne commence par une négation)', () => {
    assert.equal(REFUS_BASE.relier_deja_engagee[1], 'La facture des Achats a déjà un paiement noté : la liaison est refusée. Retire à la main la ligne en trop.');
    assert.equal(REFUS_BASE.relier_montant_non_lu[1], 'La facture n\'a pas pu être lue : complète-la dans les Achats, puis relie.');
    assert.ok(!Object.hasOwn(REFUS_BASE, 'doublons_pas_installes'));
  });
  test('T2.S6 l\'Excel et l\'historique disent les deux gestes en mots', () => {
    assert.equal(ACTIONS_EN_CLAIR.relier, 'reliée à la facture reçue par les Achats');
    assert.equal(ACTIONS_EN_CLAIR.pas_doublon, 'marquées : ce sont deux factures');
  });
});

describe('T2.L les textes de l\'écran', () => {
  test('T2.L1 le bandeau : singulier, pluriel, « 200 doublons possibles ou plus », rien à zéro', () => {
    assert.equal(texteBandeauDoublons(1), '1 doublon possible');
    assert.equal(texteBandeauDoublons(3), '3 doublons possibles');
    assert.equal(texteBandeauDoublons(200, true), '200 doublons possibles ou plus');
    assert.equal(texteBandeauDoublons(0), null);
  });
  test('T2.L2 l\'état du bandeau : paires, rien (aucune paire, migration absente), erreur (« – ⓘ »)', () => {
    assert.deepEqual(etatBandeauDoublons({ reponse: { paires: [{}, {}], plus: false } }), { etat: 'paires', texte: '2 doublons possibles', nb: 2, plus: false });
    assert.deepEqual(etatBandeauDoublons({ reponse: { paires: [] } }), { etat: 'rien' });
    assert.deepEqual(etatBandeauDoublons({ reponse: { ok: true, installee: false, paires: [] } }), { etat: 'rien' });
    assert.deepEqual(etatBandeauDoublons({ erreur: { codeServeur: 'base_injoignable' } }), { etat: 'erreur' });
    assert.equal(TEXTES_DOUBLONS.bulleErreur, 'La recherche des doublons a échoué. Réessaie dans un instant.');
  });
  test('T2.L3 origines et raisons en mots', () => {
    assert.equal(texteOrigine('achats'), 'Reçue par les Achats');
    assert.equal(texteOrigine('saisie'), 'Saisie à la main');
    assert.equal(texteOrigine('repetition'), 'Dépense qui revient');
    assert.equal(texteOrigine('reprise'), 'Reprise du classeur');
    assert.equal(texteRaison('numero'), 'même numéro');
    assert.equal(texteRaison('mois'), 'même mois, montant proche');
  });
  test('T2.L4 une case manquante : « – ⓘ » avec la bulle EXISTANTE du module (lecture ratée pour les Achats)', () => {
    const a = casesDeCote({ origine: 'achats', nom: 'Société A', numero: null, date_piece: '2026-12-01', montant: null, echeance: '2026-12-31', payee: false });
    assert.deepEqual(a.numero, { manque: BULLES.nonLue });
    assert.deepEqual(a.montant, { manque: BULLES.nonLue });
    assert.equal(a.nom, 'Société A');
    assert.equal(a.echeance, 'à payer, échéance 31/12/26');
    const b = casesDeCote({ origine: 'saisie', nom: 'Société A', numero: null, date_piece: null, montant: -10000, echeance: '2026-12-10', payee: true });
    assert.deepEqual(b.numero, { manque: BULLES.numero });
    assert.deepEqual(b.date, { manque: BULLES.date });
    assert.equal(b.echeance, 'payée le 10/12/26');
    assert.ok(/^100,00\s€$/.test(b.montant), b.montant);
    assert.deepEqual(casesDeCote({ origine: 'saisie', payee: false }).echeance, { manque: BULLES.echeance });
  });
  test('T2.L5 les noms des actions de l\'écran sont ceux du serveur ; la clé d\'une paire', () => {
    assert.deepEqual({ ...ACTIONS_DOUBLONS }, { lire: 'tresorerie_lire_doublons', relier: 'tresorerie_relier', pasDoublon: 'tresorerie_pas_doublon' });
    assert.equal(clePaire({ achats: { ligne_id: 'a' }, autre: { ligne_id: 'b' } }), 'a|b');
  });
  test('T2.L6 l\'historique en mots : relier (des deux côtés) et « deux factures »', () => {
    assert.equal(resumeHistorique({ action: 'relier', apres: { reliee_a_id: U1 } }), 'Reliée à la facture reçue par les Achats (cette ligne est retirée)');
    assert.equal(resumeHistorique({ action: 'relier', apres: { ligne_reliee_id: U2 } }), 'Reliée à la ligne saisie : son paiement est repris ici');
    assert.equal(resumeHistorique({ action: 'pas_doublon', apres: {} }), 'Marquées : ce sont deux factures');
  });
  test('T2.L7 la confirmation de « relier » dit les trois effets validés', () => {
    assert.equal(TEXTES_DOUBLONS.confirmer, 'Il restera une seule ligne : la facture des Achats, avec la date de paiement et l’état de la ligne saisie. La ligne saisie ira dans les Retirées.');
  });
});
