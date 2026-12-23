// Rapprochement des BL, PR A (migration 139) : la lecture du numéro des BL scannés (functions/src/base/lecture-bl.js). Ce fichier prouve, SANS base ni réseau, la mécanique du service
// (une fausse base en mémoire et un faux service d'IA) : LA4, LA5, LA6, LA7, LA9, LA10, LA11 et LA13. LA1, LA2, LA3, LA8 et LA12 (la base elle-même) sont prouvés contre un vrai PostgreSQL
// par outils/base/tests/139_bl_lectures.sql. Exemples inventés, aucun appel réseau.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import {
  creerServiceLectureBl, analyserSansIa, interpreterLecture, ligneDeJournalLectureBl, SQL_A_LIRE_BL,
  PAGES_MAX_BL, ESSAIS_MAX_BL, ATTENTES_BL_MINUTES, MESSAGE_ALERTE_LIMITE_BL, MODELE_LECTURE_BL, RENDUS_MAX_BL as RENDUS,
} from '../functions/src/base/lecture-bl.js';
import { ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { jourDeParis } from '../functions/src/base/lecture-limite.js';
import * as requetes from '../functions/src/base/lecture-bl.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; assert.equal(reseau.length, 0, 'aucun appel réseau'); });

const CONFIG = Object.freeze({ espace: 'espace-a', bucket: 'seau-essai' });
const CLE = 'cle-essai-ne-jamais-ecrire';
const MINUTE = 60_000;
const PDF = pdf({ texte: 'BON DE LIVRAISON' });

/** La règle de « même numéro », recopiée en simple pour la fausse base (la vraie est `cle_bl`, prouvée par le test SQL 139). */
const cleSimple = (n) => {
  const t = String(n ?? '').replace(/N\s*°/gi, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\b(BON|DE|LIVRAISON|BL|NO|NUM|NUMERO)\b/g, ' ').replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
  return t.length >= 2 && /\d/.test(t) ? t : null;
};

/** Une fausse base en mémoire qui joue les requêtes du service (reconnues par leur début), avec les mêmes refus d'unicité que 139. */
function fausseBase({ bls, horloge, occupes = new Set(), panne = null, refuserLu = 0, sansType = false }) {
  const refus = { reste: refuserLu };
  const etat = { bls, lectures: [], essais: [], couts: [], roles: [], ouvertures: 0 };
  const attend = (e) => horloge.t - e.le < (e.geste === 'rendue' ? ATTENTES_BL_MINUTES[0] : ATTENTES_BL_MINUTES[e.essai - 1]) * MINUTE;
  const dernier = (bl) => etat.essais.filter((e) => e.bl === bl).at(-1) ?? null;
  const unique = () => Object.assign(new Error('doublon'), { code: '23505' });
  const interroger = async (sql, p = []) => {
    const s = sql.trim();
    if (s.startsWith('set local role')) { etat.roles.push(s.slice(15)); return { rows: [] }; }
    if (s.startsWith('select b.id, b.fichier_path')) {
      if (panne) throw panne;
      return { rows: etat.bls.filter((b) => !etat.lectures.some((l) => l.bl === b.id) && !(dernier(b.id) && attend(dernier(b.id)))).slice(0, p[0]) };
    }
    if (s.startsWith('select exists (select 1 from public.achats_bl_lectures')) return { rows: [{ fini: etat.lectures.some((l) => l.bl === p[0]) }] };
    if (s.startsWith('select d.essai')) {
      const d = dernier(p[0]);
      return { rows: d ? [{ essai: d.essai, geste: d.geste, attend: attend(d), rendus: etat.essais.filter((e) => e.bl === p[0] && e.essai === d.essai && e.geste === 'rendue').length }] : [] };
    }
    if (s.startsWith('insert into public.achats_bl_lectures_commencees')) {
      if (p[2] === 'commencee' && etat.essais.some((e) => e.bl === p[0] && e.essai === p[1] && e.geste === 'commencee')) throw unique();
      if (p[1] < 1 || p[1] > ESSAIS_MAX_BL) throw Object.assign(new Error('essai'), { code: '23514' });
      etat.essais.push({ bl: p[0], essai: p[1], geste: p[2], le: horloge.t });
      return { rows: [] };
    }
    if (s.startsWith('with debut as')) {   // le jour de Paris, comme la base
      const vus = new Set(etat.essais.filter((e) => e.geste !== 'rendue' && jourDeParis(e.le) === jourDeParis(horloge.t)).map((e) => e.bl));
      return { rows: [{ n: vus.size, deja: vus.has(p[0]) }] };
    }
    if (s.startsWith('insert into public.achats_bl_lectures ')) {
      if (/type_bon/.test(s) && sansType) throw Object.assign(new Error('colonne inconnue'), { code: '42703' }); // base sans 179
      if (etat.lectures.some((l) => l.bl === p[0] && l.essai === p[7])) throw unique();
      // Comme la contrainte achats_bl_lectures_etat_coherent : « lu » exige un numéro qui a une clé.
      if (p[5] === 'lu' && !cleSimple(p[1])) throw Object.assign(new Error('incohérent'), { code: '23514' });
      if (p[5] === 'lu' && refus.reste > 0) { refus.reste -= 1; throw Object.assign(new Error('refusé'), { code: '23514' }); }
      etat.lectures.push({ bl: p[0], numero: p[1], fournisseur: p[2], siren: p[3], date_bon: p[4], etat: p[5], raison: p[6], essai: p[7], modele: p[8], lecture_ref: p[9], ...(p.length > 10 ? { type_bon: p[10] } : {}) });
      return { rows: [] };
    }
    if (s.startsWith('select u.x as numero')) return { rows: p[0].map((x) => ({ numero: x, cle: cleSimple(x) })) };
    if (s.startsWith('insert into public.couts_ia')) {
      etat.couts.push({ modele: p[0], jetons_entree: p[1], jetons_sortie: p[2], cle_openrouter: p[3], cout_eur: p[4], source_ref: p[7], lecture_ref: p[8], workflow: /'lecture-bl'/.test(s) ? 'lecture-bl' : '?' });
      return { rows: [] };
    }
    return { rows: [] };   // begin, commit, set_config, savepoint, catalogue…
  };
  // Le verrou attendu (pg_advisory_xact_lock) est joué pour de vrai : tenu jusqu'à la fin de la transaction, comme dans PostgreSQL.
  const verrous = new Map();
  const ouvrirConnexion = async () => {
    etat.ouvertures += 1;
    const tenus = [];
    const lacher = () => { for (const k of tenus.splice(0)) { const suite = verrous.get(k); verrous.delete(k); suite.liberer(); } };
    const prendre = (k) => { let liberer; const promesse = new Promise((r) => { liberer = r; }); verrous.set(k, { promesse, liberer }); tenus.push(k); };
    const cx = async (sql, p = []) => {
      const s = sql.trim();
      if (s.startsWith('select pg_try_advisory_xact_lock')) {
        if (occupes.has(p[0]) || verrous.has(p[0])) return { rows: [{ pris: false }] };
        prendre(p[0]);
        return { rows: [{ pris: true }] };
      }
      if (s.startsWith('select pg_advisory_xact_lock')) {
        if (tenus.includes(p[0])) return { rows: [] };   // déjà tenu par cette transaction (PostgreSQL l'accepte)
        while (verrous.has(p[0])) await verrous.get(p[0]).promesse;
        prendre(p[0]);
        return { rows: [] };
      }
      if (s === 'commit' || s === 'rollback') { lacher(); return { rows: [] }; }
      return interroger(sql, p);
    };
    return { interroger: cx, liberer: lacher };
  };
  return { etat, ouvrirConnexion };
}

/** Un faux service d'IA : rend les réponses données dans l'ordre (objet = réponse JSON ; Error = erreur levée). */
function fausseIA(reponses) {
  const appels = [];
  const creerClient = ({ cle }) => ({
    completer: async (demande) => {
      appels.push({ cle, modele: demande.modele, moteur: demande.moteurPdf });
      const r = typeof reponses === 'function' ? reponses(appels.length) : reponses.length > 1 ? reponses.shift() : reponses[0];
      if (r instanceof Error) throw r;
      return { texte: typeof r === 'string' ? r : JSON.stringify(r), jetons_entree: 1000, jetons_sortie: 50, cout_dollars: 0.002, id: `gen-${appels.length}`, modele: 'exemple/modele-lu', tronquee: false };
    },
  });
  return { appels, creerClient };
}

function monter({ bls, reponses = [{ lisible: true, bons: [{ numero: 'BL-4521', date: '2026-12-01' }], numero_sur: true, fournisseur: { nom: 'Négoce Exemple', siren: '123456782' } }], fichiers = null, occupes, panne, lireIdentite, lirePages, limiteJour, modele, lireConfiguration, lireSecret, refuserLu, sansType } = {}) {
  const horloge = { t: Date.parse('2026-12-21T09:00:00Z') };
  const base = fausseBase({ bls: bls ?? [{ id: 'bl-1', fichier_path: 'bl-1.pdf', type_mime: 'application/pdf' }], horloge, occupes, panne, refuserLu, sansType });
  const ia = fausseIA(reponses);
  const journal = [];
  const service = creerServiceLectureBl({
    lireConfiguration: lireConfiguration ?? (async () => CONFIG), ouvrirConnexion: base.ouvrirConnexion,
    stockage: { lire: async (_seau, nom) => { const f = fichiers ? fichiers[nom] : PDF; return f ? { contenu: Buffer.from(f) } : null; } },
    lireSecret: lireSecret ?? (async () => CLE), creerClient: ia.creerClient, maintenant: () => horloge.t, journal: (e) => journal.push(e),
    ...(lireIdentite ? { lireIdentite } : {}), ...(lirePages ? { lirePages } : {}), ...(limiteJour ? { limiteJour } : {}), ...(modele !== undefined ? { modele } : {}),
  });
  return { service, base, ia, journal, horloge };
}

describe('Rapprochement des BL, PR A : la lecture du numéro', () => {
  test('LA4 un BL PDF est lu une fois : essai commencé, coût noté et relié (lecture-bl, <BL>/1), lecture « lu » avec numéro, fournisseur, SIREN et date', async () => {
    const { service, base, ia } = monter();
    const bilan = await service.routine();
    assert.equal(bilan.lus, 1);
    assert.equal(ia.appels.length, 1);
    assert.equal(ia.appels[0].cle, CLE);
    assert.equal(ia.appels[0].modele, MODELE_LECTURE_BL);
    assert.deepEqual(base.etat.essais.map((e) => [e.bl, e.essai, e.geste]), [['bl-1', 1, 'commencee']]);
    assert.equal(base.etat.couts.length, 1);
    assert.equal(base.etat.couts[0].workflow, 'lecture-bl');
    assert.equal(base.etat.couts[0].lecture_ref, 'bl-1/1');
    assert.equal(base.etat.couts[0].cle_openrouter, 'espacea - achats');
    assert.ok(base.etat.couts[0].cout_eur > 0 && base.etat.couts[0].cout_eur < 0.01, 'coût converti en euros');
    assert.deepEqual(base.etat.lectures.map(({ bl, numero, fournisseur, siren, date_bon, etat, raison, essai, lecture_ref }) => ({ bl, numero, fournisseur, siren, date_bon, etat, raison, essai, lecture_ref })),
      [{ bl: 'bl-1', numero: 'BL-4521', fournisseur: 'Négoce Exemple', siren: '123456782', date_bon: '2026-12-01', etat: 'lu', raison: null, essai: 1, lecture_ref: 'bl-1/1' }]);
    assert.ok(base.etat.roles.includes('robot_lecture') && base.etat.roles.includes('porte'), 'écritures par robot_lecture, liste « à lire » par la porte');
    const encore = await service.routine();
    assert.equal(encore.rien, true, 'déjà lu : plus rien à lire');
    assert.equal(ia.appels.length, 1, 'jamais payé deux fois');
  });

  test('LA5 illisible : chaque cas écrit sa raison (document_illisible, pas_de_numero, a_separer, numero_ambigu) ; même numéro écrit deux fois = un seul bon', async () => {
    const cas = [
      [{ lisible: false, bons: [] }, 'illisible', 'document_illisible'],
      [{ lisible: true, bons: [], numero_sur: true }, 'illisible', 'pas_de_numero'],
      [{ lisible: true, bons: [{ numero: 'BL 123' }, { numero: 'BL 456' }], numero_sur: true }, 'illisible', 'a_separer'],
      [{ lisible: true, bons: [{ numero: 'BL 123' }], numero_sur: false }, 'illisible', 'numero_ambigu'],
      [{ lisible: true, bons: [{ numero: 'BL 0123' }, { numero: 'N° 123' }], numero_sur: true }, 'lu', null],
    ];
    for (const [reponse, etat, raison] of cas) {
      const { service, base } = monter({ reponses: [reponse] });
      await service.routine();
      assert.equal(base.etat.lectures.length, 1, JSON.stringify(reponse));
      assert.equal(base.etat.lectures[0].etat, etat, JSON.stringify(reponse));
      assert.equal(base.etat.lectures[0].raison, raison, JSON.stringify(reponse));
      assert.equal(base.etat.couts.length, 1, 'payé : coût noté même si illisible');
    }
    assert.equal(interpreterLecture({ lisible: true, bons: [{ numero: 'BL 77', date: '2026-02-30' }], numero_sur: true }, ['77']).date_bon, null, 'date impossible : jamais inventée');
    assert.equal(interpreterLecture({ lisible: true, bons: [{ numero: 'BL 77', date: '0000-01-01' }], numero_sur: true }, ['77']).date_bon, null, 'date absurde : jamais rangée');
  });

  test('LA5 premier bon sans clé (« 7 » puis « BL 4521 ») : on range le bon dont la clé est retenue, avec sa date ; un seul appel', async () => {
    const { service, base, ia } = monter({ reponses: [{ lisible: true, bons: [{ numero: '7', date: '2026-11-02' }, { numero: 'BL 4521', date: '2026-12-01' }], numero_sur: true, fournisseur: {} }] });
    const bilan = await service.routine();
    assert.equal(bilan.lus, 1);
    assert.equal(ia.appels.length, 1);
    assert.deepEqual(base.etat.lectures.map((l) => [l.numero, l.date_bon, l.etat, l.essai]), [['BL 4521', '2026-12-01', 'lu', 1]]);
  });

  test('LA5 filet : si la base refuse une donnée lue, une lecture « erreur » est écrite (l\'essai ne reste jamais ouvert, le BL n\'est pas repayé)', async () => {
    const { service, base, ia, horloge, journal } = monter({ refuserLu: 1 });
    const bilan = await service.routine();
    assert.equal(bilan.en_erreur, 1);
    assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.raison, l.essai]), [['erreur', 'lecture_en_erreur', 1]]);
    assert.ok(journal.some((e) => e.code === 'donnee_refusee'));
    horloge.t += 24 * 60 * MINUTE;
    await service.routine();
    assert.equal(ia.appels.length, 1, 'jamais repayé');
  });

  test('LA6 réponse cassée ou coupée : l\'essai compte, rien n\'est écrit ; 3 essais (coût noté à chaque fois), puis « erreur »', async () => {
    const { service, base, ia, horloge } = monter({ reponses: ['pas du json'] });
    for (const attente of [0, ...ATTENTES_BL_MINUTES]) {
      horloge.t += attente * MINUTE + 1;
      await service.routine();
      if (ia.appels.length < ESSAIS_MAX_BL) assert.equal(base.etat.lectures.length, 0, 'rien n\'est écrit avant le 3e essai');
    }
    assert.equal(ia.appels.length, ESSAIS_MAX_BL);
    assert.equal(base.etat.couts.length, ESSAIS_MAX_BL, 'chaque appel payé est noté');
    assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.raison, l.essai]), [['erreur', 'lecture_en_erreur', 3]]);
  });

  test('LA5 sans IA : une photo (type_non_lu), un PDF cassé (document_illisible) et un PDF trop long (document_trop_long) sont écrits sans aucun appel payant', async () => {
    const bls = [
      { id: 'bl-photo', fichier_path: 'p.jpg', type_mime: 'image/jpeg' },
      { id: 'bl-casse', fichier_path: 'c.pdf', type_mime: 'application/pdf' },
      { id: 'bl-long', fichier_path: 'l.pdf', type_mime: 'application/pdf' },
    ];
    const fichiers = { 'factures/p.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'factures/c.pdf': Buffer.from('%PDF-1.7 casse'), 'factures/l.pdf': PDF };
    const lirePages = async (o) => { if (Buffer.from(o).toString('latin1').includes('casse')) throw new Error('illisible'); return PAGES_MAX_BL + 1; };
    const { service, base, ia } = monter({ bls, fichiers, lirePages });
    const bilan = await service.routine();
    assert.equal(ia.appels.length, 0, 'aucun appel');
    assert.equal(base.etat.couts.length, 0);
    assert.equal(base.etat.essais.length, 0, 'aucun essai : la limite du jour n\'est pas touchée');
    assert.equal(bilan.sans_ia, 3);
    assert.deepEqual(Object.fromEntries(base.etat.lectures.map((l) => [l.bl, [l.etat, l.raison, l.essai, l.modele]])), {
      'bl-photo': ['illisible', 'type_non_lu', 1, null], 'bl-casse': ['illisible', 'document_illisible', 1, null], 'bl-long': ['illisible', 'document_trop_long', 1, null],
    });
    assert.deepEqual(await analyserSansIa({ typeMime: 'application/pdf', octets: PDF, lirePages: async () => 2 }), { ia: true, pages: 2 });
  });

  test('LA6 un seul essai à la fois : BL verrouillé par un autre passage = passé sans appel ; 3 essais au plus, puis « erreur » après la dernière attente, sans 4e appel', async () => {
    const occupe = monter({ occupes: new Set(['lecture_bl:espace-a:bl-1']) });
    await occupe.service.routine();
    assert.equal(occupe.ia.appels.length, 0);
    assert.equal(occupe.base.etat.essais.length, 0);

    const panne = Object.assign(new Error('panne passagère'), { statut: 503 });
    const { service, base, ia, horloge } = monter({ reponses: [panne] });
    for (const attente of [0, ...ATTENTES_BL_MINUTES]) {
      horloge.t += attente * MINUTE + 1;
      await service.routine();
    }
    assert.equal(ia.appels.length, ESSAIS_MAX_BL, '3 appels, pas un de plus');
    assert.deepEqual(base.etat.essais.map((e) => e.essai), [1, 2, 3]);
    assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.raison, l.essai]), [['erreur', 'lecture_en_erreur', 3]]);
    await service.routine();
    assert.equal(ia.appels.length, ESSAIS_MAX_BL);
  });

  test('LA7 « trop de demandes » (429) : l\'essai est rendu (il ne compte pas), le passage s\'arrête, la reprise garde l\'essai 1 (nombres exacts)', async () => {
    const trop = Object.assign(new Error('trop'), { statut: 429 });
    const bls = [{ id: 'bl-1', fichier_path: 'a.pdf', type_mime: 'application/pdf' }, { id: 'bl-2', fichier_path: 'b.pdf', type_mime: 'application/pdf' }];
    const lu = { lisible: true, bons: [{ numero: 'BL 99' }], numero_sur: true, fournisseur: {} };
    const { service, base, ia, horloge } = monter({ bls, reponses: (n) => (n <= 2 ? trop : lu) });
    const premier = await service.routine();
    assert.equal(ia.appels.length, 2);
    assert.equal(premier.restants, 2);
    assert.deepEqual(base.etat.essais.map((e) => e.geste).sort(), ['commencee', 'commencee', 'rendue', 'rendue']);
    assert.equal(base.etat.lectures.length, 0);
    assert.equal(base.etat.couts.length, 0, 'un 429 ne coûte rien');
    horloge.t += ATTENTES_BL_MINUTES[0] * MINUTE + 1;
    const second = await service.routine();
    assert.equal(second.lus, 2);
    assert.equal(ia.appels.length, 4);
    assert.deepEqual(base.etat.essais.filter((e) => e.geste === 'reprise').map((e) => e.essai), [1, 1], 'reprise du même essai');
    assert.deepEqual(base.etat.lectures.map((l) => l.essai), [1, 1]);
  });

  test('LA7 limite du jour : rien n\'est réservé au-delà, une alerte par jour, et le BL est lu LE LENDEMAIN (jour de Paris)', async () => {
    const bls = [{ id: 'bl-1', fichier_path: 'a.pdf', type_mime: 'application/pdf' }, { id: 'bl-2', fichier_path: 'b.pdf', type_mime: 'application/pdf' }];
    const { service, base, ia, horloge, journal } = monter({ bls, limiteJour: 1 });
    await service.routine();
    await service.routine();
    assert.equal(ia.appels.length, 1, 'un seul BL lu le premier jour (limite 1)');
    assert.equal(base.etat.essais.length, 1, 'rien n\'est réservé au-delà de la limite');
    assert.equal(journal.filter((e) => e.message === MESSAGE_ALERTE_LIMITE_BL).length, 1, 'une seule alerte ce jour-là');
    horloge.t += 24 * 60 * MINUTE;
    const lendemain = await service.routine();
    assert.equal(lendemain.lus, 1);
    assert.equal(ia.appels.length, 2, 'le second BL est lu le lendemain');
    assert.deepEqual(base.etat.lectures.map((l) => l.bl).sort(), ['bl-1', 'bl-2']);
  });

  test('LA7 deux routines lancées en même temps, limite 1 : un seul appel payant', async () => {
    const bls = ['a', 'b', 'c'].map((x) => ({ id: `bl-${x}`, fichier_path: `${x}.pdf`, type_mime: 'application/pdf' }));
    const { service, ia, base } = monter({ bls, limiteJour: 1 });
    await Promise.all([service.routine(), service.routine()]);
    assert.equal(ia.appels.length, 1);
    assert.equal(base.etat.essais.filter((e) => e.geste === 'commencee').length, 1);
  });

  test('LA7 refus de la clé ou du crédit (401, 402) : rendu sans plafond ; après 20 passages refusés, la clé revient et le BL est lu à l\'essai 1, jamais fermé en erreur', async () => {
    for (const statut of [401, 402]) {
      const refus = Object.assign(new Error('refus'), { statut });
      let cleRevenue = false;
      const lu = { lisible: true, bons: [{ numero: 'BL 31' }], numero_sur: true, fournisseur: {} };
      const { service, base, ia, horloge } = monter({ reponses: () => (cleRevenue ? lu : refus) });
      for (let i = 0; i < 20; i += 1) { await service.routine(); horloge.t += 7 * 60 * MINUTE; }
      assert.equal(ia.appels.length, 20, `${statut} : un appel refusé par passage`);
      assert.equal(base.etat.lectures.length, 0, `${statut} : aucun BL fermé`);
      cleRevenue = true;
      await service.routine();
      assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.essai]), [['lu', 1]], `${statut} : lu à l'essai 1`);
    }
  });

  test('LA7 refus 400 (peut venir du document) : 5 rendus au plus par essai, puis l\'essai compte ; 18 appels au plus, puis « erreur »', async () => {
    const refus = Object.assign(new Error('refus'), { statut: 400 });
    const { service, base, ia, horloge } = monter({ reponses: [refus] });
    for (let i = 0; i < 30; i += 1) { await service.routine(); horloge.t += 7 * 60 * MINUTE; }
    assert.equal(ia.appels.length, (RENDUS + 1) * ESSAIS_MAX_BL);
    assert.deepEqual(base.etat.essais.filter((e) => e.geste === 'rendue').length, RENDUS * ESSAIS_MAX_BL);
    assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.raison, l.essai]), [['erreur', 'lecture_en_erreur', 3]]);
  });

  test('LA7 sans clé : aucun appel, aucun essai ; une photo est quand même rangée (gratuit)', async () => {
    const bls = [{ id: 'bl-1', fichier_path: 'a.pdf', type_mime: 'application/pdf' }, { id: 'bl-photo', fichier_path: 'p.jpg', type_mime: 'image/jpeg' }];
    const fichiers = { 'factures/a.pdf': PDF, 'factures/p.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]) };
    const { service, base, ia, journal } = monter({ bls, fichiers, lireSecret: async () => '' });
    await service.routine();
    assert.equal(ia.appels.length, 0);
    assert.equal(base.etat.essais.length, 0);
    assert.deepEqual(base.etat.lectures.map((l) => [l.bl, l.raison]), [['bl-photo', 'type_non_lu']]);
    assert.ok(journal.some((e) => e.code === 'cle_ia_absente'));
  });

  test('LA6 fichier introuvable : l\'essai compte sans appel, 3 essais puis « erreur »', async () => {
    const { service, base, ia, horloge } = monter({ fichiers: {} });
    for (const attente of [0, ...ATTENTES_BL_MINUTES]) { horloge.t += attente * MINUTE + 1; await service.routine(); }
    assert.equal(ia.appels.length, 0);
    assert.deepEqual(base.etat.lectures.map((l) => [l.etat, l.essai]), [['erreur', 3]]);
  });

  test('LA9 sans base branchée, sans 139, sans modèle ou sans BL : la routine finit sans erreur et le dit (« rien à lire »)', async () => {
    const cas = [
      [{ lireConfiguration: async () => { throw new ConfigurationAbsente('absente'); } }, 'pas_branchee'],
      [{ panne: Object.assign(new Error('relation absente'), { code: '42P01' }) }, 'pas_installe'],
      [{ panne: Object.assign(new Error('fonction absente'), { code: '42883' }) }, 'pas_installe'],
      [{ modele: '' }, 'modele_non_choisi'],
      [{ bls: [] }, 'aucun_bl'],
    ];
    for (const [options, motif] of cas) {
      const { service, ia, journal } = monter(options);
      const bilan = await service.routine();
      assert.equal(bilan.rien, true, motif);
      assert.equal(bilan.motif, motif);
      assert.equal(ia.appels.length, 0);
      assert.ok(journal.some((e) => e.message === 'lecture BL : rien à lire' && e.motif === motif));
    }
  });

  test('LA10 les requêtes du service sont celles que le test SQL 139 joue mot pour mot contre un vrai PostgreSQL', () => {
    const sql = lire('outils/base/tests/139_bl_lectures.sql');
    for (const nom of ['SQL_A_LIRE_BL', 'SQL_VERROU_ESSAYE', 'SQL_VERROU_ATTENDU', 'SQL_FINI', 'SQL_DERNIER', 'SQL_ESSAI', 'SQL_DU_JOUR', 'SQL_CLES', 'SQL_COUT', 'SQL_LECTURE']) {
      assert.equal(typeof requetes[nom], 'string', nom);
      assert.ok(sql.includes(`$q$${requetes[nom]}$q$`), `${nom} : le texte joué par le test 139 doit être identique (regénérer la section LA10 du test SQL)`);
    }
  });

  test('LC2 le type du scan (179) : écrit quand il est lu ; hors liste ou absent, rien ; base sans 179, la lecture est écrite sans type, un seul appel payé', async () => {
    const reponse = (type) => ({ lisible: true, bons: [{ numero: '10000001-002' }], numero_sur: true, type });
    for (const [type, attendu] of [['retour', 'retour'], ['livraison', 'livraison'], ['autre', undefined], [null, undefined], [undefined, undefined]]) {
      const { service, base } = monter({ reponses: [reponse(type)] });
      await service.routine();
      assert.deepEqual([base.etat.lectures[0].numero, base.etat.lectures[0].type_bon], ['10000001-002', attendu], String(type));
    }
    const { service, base, ia } = monter({ reponses: [reponse('retour')], sansType: true });
    assert.equal((await service.routine()).lus, 1);
    assert.deepEqual([base.etat.lectures.length, base.etat.lectures[0].etat, base.etat.lectures[0].type_bon, ia.appels.length], [1, 'lu', undefined, 1]);
    assert.ok(lire('outils/base/tests/179_bons_deja_factures.sql').includes(`$q$${requetes.SQL_LECTURE_TYPE}$q$`), 'le test SQL 179 joue cette requête mot pour mot');
  });

  test('LA10 la lecture des BL est à part : sa propre routine planifiée, jamais appelée par le pont du Courrier ni par l\'écran ; l\'installation ne lit que les BL d\'après 139 ou demandés en reprise', () => {
    const index = sansCommentaires(lire('functions/src/index.js'));
    assert.match(index, /export const achatsLireBlCourrier = onSchedule\(/);
    assert.match(index, /serviceLectureBl\.routine\(\)/);
    const facture = index.slice(index.indexOf('export const achatsLireFacturesCourrier'), index.indexOf('export const achatsLireBlCourrier'));
    assert.ok(!/serviceLectureBl/.test(facture.slice(0, facture.indexOf('async () =>') + 80)), 'la routine des factures n\'appelle pas celle des BL');
    for (const f of ['functions/src/base/achats-pont-courrier.js', 'functions/src/base/courrier-actions.js', 'functions/src/base/achats-base.js', 'functions/src/base/porte-base.js']) {
      assert.ok(!/lecture-bl|creerServiceLectureBl/.test(sansCommentaires(lire(f))), `${f} n'appelle pas la lecture des BL`);
    }
    assert.match(SQL_A_LIRE_BL, /bl_lecture_depuis\(\)/);
    assert.match(SQL_A_LIRE_BL, /achats_bl_reprises/);
    const migration = lire('outils/base/migrations/139_bl_lectures.sql');
    assert.ok(!/insert into public\.achats_bl_lectures(_commencees)? /i.test(migration), 'la migration n\'écrit aucune lecture');
    assert.ok(!/insert into public\.achats_bl_reprises/i.test(migration.slice(0, migration.indexOf('create or replace function public.bl_reprise_preparer'))), 'aucune reprise posée à l\'installation');
  });

  test('LA11 le journal ne contient jamais la clé, le numéro, le fournisseur ni le SIREN lus', async () => {
    const { service, journal } = monter();
    await service.routine();
    const lignes = journal.map(ligneDeJournalLectureBl).join('\n');
    for (const secret of [CLE, 'BL-4521', 'Négoce', '123456782', 'bl-1.pdf']) assert.ok(!lignes.includes(secret), `journal sans « ${secret} »`);
    const filtree = JSON.parse(ligneDeJournalLectureBl({ action: 'lecture_bl', statut: 'ok', numero: 'BL-1', fournisseur: 'X', cle: CLE }));
    assert.deepEqual(Object.keys(filtree).sort(), ['action', 'message', 'severity', 'statut']);
  });

  test('LA13 garde-fou « client » : le client livré (SIREN ou nom de l\'espace) n\'est jamais rangé comme fournisseur ; plafond de pages', async () => {
    const reponse = { lisible: true, bons: [{ numero: 'BL 55' }], numero_sur: true, fournisseur: { nom: 'Exemple Maçonnerie', siren: '732829320' } };
    const { service, base } = monter({ reponses: [reponse], lireIdentite: async () => ({ fiche: { siren: '732829320', raison_sociale: 'Exemple Maçonnerie' }, ancien: null }) });
    await service.routine();
    assert.deepEqual([base.etat.lectures[0].numero, base.etat.lectures[0].fournisseur, base.etat.lectures[0].siren], ['BL 55', null, null]);
    const parNom = interpreterLecture({ lisible: true, bons: [{ numero: 'BL 55' }], numero_sur: true, fournisseur: { nom: 'exemple maconnerie' } }, ['55'], { siren: null, noms: ['Exemple Maçonnerie'] });
    assert.equal(parNom.fournisseur, null);
    const autre = interpreterLecture({ lisible: true, bons: [{ numero: 'BL 55' }], numero_sur: true, fournisseur: { nom: 'Négoce Exemple', siren: '123456782' } }, ['55'], { siren: '732829320', noms: ['Exemple Maçonnerie'] });
    assert.deepEqual([autre.fournisseur, autre.siren], ['Négoce Exemple', '123456782']);
    assert.equal(PAGES_MAX_BL, 5);
    assert.deepEqual(await analyserSansIa({ typeMime: 'application/pdf', octets: PDF, lirePages: async () => 6 }), { raison: 'document_trop_long' });
  });
});
