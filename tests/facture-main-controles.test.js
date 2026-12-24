// 196 (brief A4) : une saisie à la main sans PDF se contrôle sur ce qui a été tapé. La base : outils/base/tests/196_facture_main_controles.sql. Ici : les contrôles,
// la liste, le comptage côté serveur et le « Non, ce sont deux factures ». Données inventées seulement.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { controlerFacture, memesSaisie, saisieSansNumero, refusDe, peutAvoirRefusMeme } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, pourquoiPasEncore } from '../js/modules/achatsfactures/pastilles.js';
import { lireSansPdf, lireRefusMeme } from '../js/modules/achatsfactures/donnees.js';
import {
  essayerDeCompter, compterApresSaisie, MESSAGES_PAS_COMPTEE, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES, SQL_MEME_A_TRANCHER, SQL_AGENCE_DE_LA_FICHE,
} from '../functions/src/base/compter-facture.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';

const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const AG = '00000000-0000-4000-8000-000000000009';
const saisie = (plus = {}) => ({
  id: F, statut: 'a_valider', sans_pdf: true, fournisseur: 'Fournisseur essai', numero: null, date_facture: '2026-12-01',
  montant_ht: 1000, montant_tva: 200, montant_ttc: 1200, extraction: null, fichier_path: null, ...plus,
});
const jumelle = (plus = {}) => ({ ...saisie({ id: AUTRE }), ...plus });
const point = (controles, id) => controles.find((c) => c.id === id);
const controler = (f, autres = []) => controlerFacture(f, [], [], null, { memesDoublon: memesSaisie(f, autres), agences: [] });

describe('196 les contrôles d\'une saisie sans PDF', () => {
  test('A4-1 : ce qui a été tapé est jugé, le reste dit « Pas de PDF » sans marque', () => {
    const c = controler(saisie());
    assert.equal(point(c, 'doublon').etat, 'ok');
    assert.equal(point(c, 'totaux').etat, 'ok');
    for (const id of ['siret', 'destinataire', 'iban']) {
      const p = point(c, id);
      assert.equal(p.etat, 'indisponible', id);
      assert.match(p.phrase, /Pas de PDF/, id);
      assert.ok(!p.nonFait && !p.suit && !p.manque, id);
    }
    assert.ok(c.every((p) => p.etat !== 'alerte' && p.etat !== 'anomalie' || p.id === 'agence'));
  });
  test('A4-5 : la même saisie deux fois allume « Doublon », avec l\'autre facture', () => {
    const d = point(controler(saisie(), [jumelle()]), 'doublon');
    assert.deepEqual([d.etat, d.autreId], ['alerte', AUTRE]);
  });
  test('« Non, ce sont deux factures » suffit : ce couple n\'allume plus « Doublon », les autres oui ; même chose pour la facture arrivée sans numéro', () => {
    const couples = [{ manuelle_id: F, autre_id: AUTRE }];
    assert.equal(point(controler(saisie({ refus_meme: refusDe(couples, F) }), [jumelle()]), 'doublon').etat, 'ok');
    const troisieme = '00000000-0000-4000-8000-000000000003';
    assert.equal(point(controler(saisie({ refus_meme: refusDe(couples, F) }), [jumelle(), jumelle({ id: troisieme })]), 'doublon').autreId, troisieme);
    const arrivee = jumelle({ sans_pdf: undefined, fichier_path: 'essai.pdf', fournisseur_siren: '719000001', refus_meme: refusDe(couples, AUTRE) });
    const d = point(controlerFacture(arrivee, [saisie()], [], null, {}), 'doublon');
    assert.notEqual(d.etat, 'alerte');
    assert.equal(point(controlerFacture({ ...arrivee, refus_meme: undefined }, [saisie()], [], null, {}), 'doublon').etat, 'alerte');
    assert.equal(peutAvoirRefusMeme(saisie()), true);
    assert.equal(peutAvoirRefusMeme(saisie({ numero: 'FA-100' })), false);
  });
  test('A4-9 : la liste compare la saisie à toute la liste, sauf le couple refusé ; liste incomplète : jamais verte', () => {
    const autre = jumelle({ statut: 'acceptee' });
    const de = (f, complete = true) => calculerPastilles([f, autre], {}, complete, true)[F];
    const sans = de(saisie());
    const refuse = de(saisie({ refus_meme: [AUTRE] }));
    assert.notDeepEqual(sans, refuse);
    assert.notEqual(de(saisie(), false).niveau, 'ok');
    assert.equal(saisieSansNumero(saisie()), true);
    assert.equal(pourquoiPasEncore(saisie(), controler(saisie(), [jumelle()])).code, 'points');
  });
  test('les couples ne se lisent que par la porte : écran et assistant, jamais n8n ; une panne ne cache jamais un doublon', async () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('factures_meme_refus') && LECTURES_ASSISTANT.includes('factures_meme_refus') && LECTURES_INTERDITES_N8N.includes('factures_meme_refus'));
    assert.deepEqual(await lireRefusMeme({ lire: async () => { throw new Error('essai'); } }, F), []);
    assert.equal(await lireSansPdf({ lire: async () => { throw new Error('essai'); } }), null);
    assert.deepEqual([...await lireSansPdf({ lire: async () => ({ lignes: [{ facture_id: F }] }) })], [F]);
  });
});

// ------------------------------------------------------------------ Le comptage, côté serveur
const COMPTER = { ensemble: false, composite: false, vide: false, args: [['p_facture_id', 'uuid'], ['p_etablissement_id', 'uuid'], ['p_qui', 'text'], ['p_qui_id', 'uuid']].map(([nom, type]) => ({ nom, type })) };
const CAT = {
  fonctions: new Map([['factures_compter', [COMPTER]], ['sans_validation_actif', [{ ensemble: false, composite: false, vide: false, args: [] }]], ['facture_meme_a_trancher', [{}]]]),
  relations: new Map([['v_factures_points_acquittes', {}]]),
};
function essai({ facture = saisie(), meme = false, autres = [], refus, refusBase = null } = {}) {
  const sqls = [];
  const cx = { async interroger(sql) {
    sqls.push(sql);
    if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
    if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
    if (sql === SQL_POINTS_ACQUITTES) return { rows: [] };
    if (sql === SQL_MEME_A_TRANCHER) return { rows: [{ oui: meme }] };
    if (sql === SQL_AGENCE_DE_LA_FICHE) return { rows: [{ etablissement_id: AG }] };
    if (/"factures_compter"/.test(sql)) { if (refusBase) throw refusBase; return { rows: [{ valeur: { comptee: true, deja: false, raison: null } }] }; }
    return { rows: [] };
  } };
  const contexte = async () => {
    // La forme du vrai contexte (contexteComptage) : les refus sont dans ctx.refusMeme, jamais sur la fiche.
    return { facture, agence: { id: AG, fournisseur: { nom: 'Fournisseur essai' } }, identite: null, test: false, ctx: { sansPdf: true, ...(refus ? { refusMeme: refus } : {}), meme: [], lignes: [], contenu: {}, memesDoublon: memesSaisie(facture, autres) } };
  };
  return { cx, contexte, sqls, comptages: () => sqls.filter((q) => /"factures_compter"/.test(q)).length };
}
const lancer = async (o) => { const e = essai(o); return { r: await essayerDeCompter(e.cx, CAT, { factureId: F, agenceId: AG, qui: 'personne@exemple.test' }, { contexte: e.contexte }), e }; };

describe('196 le comptage d\'une saisie sans PDF', () => {
  test('A4-13 : la question « C\'est la même facture ? » passe avant les contrôles', async () => {
    const { r, e } = await lancer({ meme: true, autres: [jumelle()] });
    assert.equal(r.raison, 'meme_facture_a_trancher');
    assert.equal(e.comptages(), 0);
  });
  test('A4-5, A4-8 : un doublon : elle ne compte pas, le point est nommé', async () => {
    const { r, e } = await lancer({ autres: [jumelle()] });
    assert.equal(r.raison, 'controles');
    assert.ok(r.points.some((p) => /Doublon/.test(p.message)));
    assert.equal(e.comptages(), 0);
  });
  test('A4-3, A4-10 : rien à signaler, ou couple refusé par « Non » : elle compte', async () => {
    for (const o of [{}, { autres: [jumelle()], refus: [AUTRE] }]) {
      const { r, e } = await lancer(o);
      assert.equal(r.comptee, true, JSON.stringify(r));
      assert.equal(e.comptages(), 1);
    }
  });
  test('A4-2 : des totaux tapés faux la retiennent', async () => {
    const { r } = await lancer({ facture: saisie({ montant_tva: 900 }) });
    assert.equal(r.comptee, false);
    assert.equal(r.raison, 'controles');
  });
  test('A4-14 : un refus de la base après les contrôles garde la saisie et nomme la raison ; une erreur à refaire remonte', async () => {
    const lance = (erreur) => { const e = essai({ refusBase: erreur }); return { e, p: compterApresSaisie(e.cx, CAT, { facture_id: F }, { factureId: F, qui: 'personne@exemple.test' }, { contexte: e.contexte }) }; };
    const a = lance(Object.assign(new Error('essai'), { code: 'P0001', detail: 'chantier_termine' }));
    assert.deepEqual(await a.p, { facture_id: F, compte: false, raison: 'chantier_termine' });
    assert.ok(a.e.sqls.includes('rollback to savepoint comptage_saisie'));
    await assert.rejects(lance(Object.assign(new Error('essai'), { code: '40P01' })).p, { code: '40P01' });
    assert.ok(MESSAGES_PAS_COMPTEE.controles_a_passer);
  });
});
