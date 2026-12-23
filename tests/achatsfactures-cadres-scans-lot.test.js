// Les cadres jaunes des scans, en lot, sur ordre (functions/src/base/cadres-scans-lot.js, lanceur outils/base/cadres-scans-lot.mjs). Critères CS-1 à CS-12.
// Rien de réel : fausse base, OCR et rangées de l'IA DONNÉS, aucun appel. La qualité des cadres se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { SQL_REPERES_LOT, METHODE_ACTUELLE_DEPUIS } from '../functions/src/base/factures-reperes-lot.js';
import { SQL_MOTEUR } from '../functions/src/base/factures-reperes-rattrapage.js';
import { SQL_LIGNES_POUR_REPERES } from '../functions/src/base/factures-reperes.js';
import { defaireCadresFacture, nouveauLot } from '../functions/src/base/factures-reperes-refaire.js';
import { lireRapportLot } from '../functions/src/base/factures-reperes-refaire-lot.js';
import { raisonPasPret, empreinteFacture, encadrerScan, encadrerScansLot, effacerEssaiEcran, SQL_ESSAI_ECRAN, lireEssaiCadres, dejaPayees, aAjouter, SQL_A_ENCADRER, SQL_DEPENSE_CADRES, COUT_PRUDENT_EUR, PLAFOND_CADRES_MAX_EUR, LOT_CADRES_MAX } from '../functions/src/base/cadres-scans-lot.js';
import { fausseBase, cadre, uuid, CONFIG, stockageFaux } from './_refaire-cadres-base.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const QUI = 'personne@exemple.test';
const LOT = nouveauLot('script');
const MONTANTS = [600, 300];
const euros = (n) => `${n.toFixed(2)}`.replace('.', ',');
/** L'OCR : la ligne 1 entière (référence et montant) ; de la ligne 2, le montant seulement (pas une preuve, mais il confirme la rangée de l'IA). */
const OCR = async () => [[[{ t: 'REF-1', cadre: { x: 0.05, y: 0.5, l: 0.1, h: 0.015 } }, { t: euros(600), cadre: { x: 0.8, y: 0.5, l: 0.1, h: 0.015 } }], [{ t: euros(300), cadre: { x: 0.8, y: 0.254, l: 0.08, h: 0.012 } }]]];
const OCR_COMPLET = async () => [[[{ t: 'REF-1', cadre: { x: 0.05, y: 0.5, l: 0.1, h: 0.015 } }, { t: euros(600), cadre: { x: 0.8, y: 0.5, l: 0.1, h: 0.015 } }], [{ t: 'REF-2', cadre: { x: 0.05, y: 0.25, l: 0.1, h: 0.015 } }, { t: euros(300), cadre: { x: 0.8, y: 0.25, l: 0.1, h: 0.015 } }]]];
const RANGEES = [{ page: 1, box_2d: [500, 50, 515, 900], cellules: ['REF-1', euros(600)] }, { page: 1, box_2d: [250, 100, 270, 900], cellules: ['REF-2', euros(300)] }];
const SCAN = async () => ({ genre: 'pdf_scanne', tri: { pages: 1 } });

/** La fausse base de « refaire les cadres », plus les montants des lignes et la table des coûts. */
function monde({ erreurCout = null, couts = [] } = {}) {
  const e = fausseBase();
  const ouvrir = e.ouvrirConnexion;
  e.couts = couts; e.ordre = [];
  e.ouvrirConnexion = async () => {
    const cx = await ouvrir();
    const base = cx.interroger;
    cx.interroger = async (sql, v = []) => {
      if (sql === SQL_REPERES_LOT.cout_ia) {
        assert.equal(cx.role, 'robot_lecture', 'un coût s\'écrit sous le rôle de lecture');
        assert.equal(cx.lectureSeule, false);
        if (erreurCout) throw erreurCout;
        e.ordre.push('cout'); e.couts.push({ facture: v[0], cout: v[6], ref: v[9] });
        return { rows: [] };
      }
      if (sql === SQL_REPERES_LOT.verrou || /factures_noter_reperes\(\$1/.test(sql)) e.ordre.push('cadres');
      if (sql === SQL_ESSAI_ECRAN) { assert.deepEqual([cx.role, cx.lectureSeule], ['porte', true]); return { rows: e.essaiEcran ?? [] }; }
      if (sql === SQL_DEPENSE_CADRES) return { rows: [{ total: e.couts.reduce((t, c) => t + (c.cout ?? v[0]), 0) }] };
      const r = await base(sql, v);
      return sql === SQL_LIGNES_POUR_REPERES ? { rows: r.rows.map((l) => ({ ...l, reference_fournisseur: `REF-${l.position}`, montant_ht: MONTANTS[l.position - 1] ?? 10 * l.position, ...e.lignesPlus?.[l.position] })) } : r;
    };
    return cx;
  };
  e.acces = creerAccesBase({ ouvrirConnexion: e.ouvrirConnexion });
  return e;
}
function fauxClient({ reponse = RANGEES, erreur = null, cout = 0.02 } = {}) {
  const vus = [];
  return { vus, async completer(d) { vus.push(d); if (erreur) throw erreur; return { texte: JSON.stringify({ rangees: reponse }), modele: 'essai/vision', jetons_entree: 1, jetons_sortie: 1, id: `gen-${Math.random()}`, ...(cout === null ? {} : { cout_dollars: cout }) }; } };
}
const une = (e, id, plus = {}) => encadrerScan({ acces: e.acces, config: CONFIG, stockage: stockageFaux, factureId: id, mode: 'pour_de_bon', qui: QUI, lot: LOT, client: fauxClient(), permis: async () => null, source: 'essai - achats', lireOCR: OCR, trier: SCAN, ...plus });
const places = (e, id) => e.actifs(id).filter((c) => c.nature === 'ligne').map((c) => [Number(c.ligne_id.split('-l').at(-1)), c.y]).sort((a, b) => a[0] - b[0]);

describe('une facture', () => {
  test('CS-1 un scan sans cadre : l\'OCR d\'abord, UN appel pour la ligne qui manque, le coût rangé AVANT les cadres, une ligne de journal au nom de la personne', async () => {
    const e = monde(); const id = e.ajouterFacture(); const client = fauxClient();
    const r = await une(e, id, { client });
    assert.deepEqual([r.lecture, r.sans_cadre_avant, r.sans_cadre, r.appels, r.ia, client.vus.length], ['rangee', 2, 0, 1, true, 1]);
    assert.deepEqual(places(e, id), [[1, 0.5], [2, 0.25]]);
    assert.deepEqual([e.ordre[0], e.couts.length, e.couts[0].facture], ['cout', 1, id]);
    assert.deepEqual([e.journal.length, e.journal[0].qui, e.journal[0].apres.quoi, e.journal[0].apres.lot, e.journal[0].apres.poses], [1, QUI, 'cadres refaits', LOT, r.poses]);
  });
  test('CS-2 un scan encadré EN PARTIE est repris : le cadre existant ne bouge pas (même identifiant, même place), seule la place vide est remplie', async () => {
    const e = monde(); const id = e.ajouterFacture();
    const ancien = e.poser(id, cadre('ligne', 1, { y: 0.7 }));
    const r = await une(e, id);
    assert.deepEqual([r.lecture, r.sans_cadre_avant, r.sans_cadre, r.archives_ids], ['rangee', 1, 0, []]);
    assert.deepEqual(places(e, id), [[1, 0.7], [2, 0.25]]);
    assert.ok(e.actifs(id).some((c) => c.id === ancien));
    assert.equal(e.cadres.filter((c) => c.archive).length, 0);
  });
  test('CS-3 rien à payer : toutes les lignes ont leur cadre, ou l\'OCR suffit, ou il ne manque que des éco-contributions', async () => {
    const e = monde(); const client = fauxClient();
    const a = e.ajouterFacture(); e.poser(a, cadre('ligne', 1)); e.poser(a, cadre('ligne', 2, { y: 0.6 }));
    const b = e.ajouterFacture();
    const c = e.ajouterFacture({ eco: [2] }); e.poser(c, cadre('ligne', 1));
    assert.equal((await une(e, a, { client, lireOCR: async () => assert.fail('pas d\'OCR') })).lecture, 'rien_a_faire');
    const rb = await une(e, b, { client, lireOCR: OCR_COMPLET });
    assert.deepEqual([rb.lecture, rb.sans_cadre, rb.appels], ['rangee', 0, 0]);
    assert.equal((await une(e, c, { client })).lecture, 'rien_a_faire');
    assert.deepEqual([client.vus.length, e.couts.length], [0, 0]);
  });
  test('CS-4 toute facture non rejetée, quel que soit son état ; rejetée, sans fichier, sans ligne, PDF à texte, photo, OCR en panne : aucun appel, le mot le dit', async () => {
    const e = monde(); const client = fauxClient();
    assert.equal((await une(e, e.ajouterFacture({ statut: 'acceptee' }), {})).lecture, 'rangee');
    const attendu = async (mot, f, plus = {}) => assert.equal((await une(e, e.ajouterFacture(f), { client, ...plus })).lecture, mot);
    await attendu('rejetee', { statut: 'refusee' });
    await attendu('sans_pdf', { fichier: false });
    await attendu('sans_lignes', { lignes: 0 });
    await attendu('pas_un_scan', {}, { trier: async () => ({ genre: 'pdf_texte', tri: { pages: 1 } }) });
    await attendu('image', {}, { trier: async () => ({ genre: 'image', tri: null }) });
    await attendu('fichier_en_panne', {}, { stockage: { lire: async () => { throw new Error('panne'); } } });
    await attendu('ocr_en_panne', {}, { lireOCR: async () => { throw new Error('panne'); } });
    await attendu('ocr_en_panne', {}, { lireOCR: async () => null });
    await attendu('trop_de_pages', {}, { trier: async () => ({ genre: 'pdf_scanne', tri: { pages: 13 } }) });
    assert.equal(client.vus.length, 0);
  });
  test('CS-5 plus de 6 pages : ce que l\'OCR trouve est rangé, sans appel, et la ligne qui manque est comptée', async () => {
    const e = monde(); const id = e.ajouterFacture(); const client = fauxClient();
    const r = await une(e, id, { client, trier: async () => ({ genre: 'pdf_scanne', tri: { pages: 7 } }), lireOCR: async () => [...(await OCR()), [], [], [], [], [], []] });
    assert.deepEqual([r.lecture, r.sans_ia, r.sans_cadre, client.vus.length], ['rangee', 'trop_long', 1, 0]);
  });
  test('CS-6 l\'essai paie et note le coût, ne pose aucun cadre ; le pour de bon range ces mêmes places sans rien repayer ; une facture changée depuis est relue', async () => {
    const e = monde(); const id = e.ajouterFacture();
    const lot = (mode, client, plus = {}) => encadrerScansLot({ ids: [id], mode, plafondEur: 1, lot: LOT, depense: async () => 0, encadrer: (a) => une(e, a.factureId, { mode, client, ...a }), ...plus });
    const essai = await lot('essai', fauxClient());
    assert.deepEqual([essai.lignes[0].lecture, e.actifs(id).length, e.journal.length, e.couts.length], ['essai', 0, 0, 1]);
    const { essais } = lireEssaiCadres(JSON.stringify(essai));
    const client = fauxClient();
    const bon = await lot('pour_de_bon', client, { essais });
    assert.deepEqual([bon.lignes[0].lecture, bon.lignes[0].de_l_essai, client.vus.length, e.couts.length], ['rangee', true, 0, 1]);
    assert.deepEqual(places(e, id), [[1, 0.5], [2, 0.25]]);
    // Le rapport se défait avec la commande existante.
    const d = lireRapportLot(JSON.stringify(bon));
    assert.deepEqual([d.lot, d.factures.length], [LOT, 1]);
    const x = await defaireCadresFacture({ acces: e.acces, config: CONFIG, factureId: id, poses: d.factures[0].poses, archivesIds: [], ecrire: true, qui: QUI, parOu: 'script', lot: nouveauLot('script'), lotDefait: d.lot });
    assert.deepEqual([x.lecture, e.actifs(id).length], ['defaite', 0]);
    e.factures.get(id).lignes[1].designation = 'AUTRE';
    await lot('pour_de_bon', client, { essais });
    assert.equal(client.vus.length, 1, 'les lignes ont changé : les places de l\'essai ne servent pas');
  });
  test('CS-6 bis un essai incomplet : l\'OCR gratuit complète, aucun appel payant ; OCR en panne : les places de l\'essai sont rangées quand même', async () => {
    for (const panne of [false, true]) {
      const e = monde(); const id = e.ajouterFacture();
      const client = fauxClient();
      const lire = async () => { if (panne) throw new Error('ocr'); return OCR_COMPLET(); };
      const premier = await une(e, id, { mode: 'essai', lireOCR: OCR_COMPLET });
      const { essais } = lireEssaiCadres(JSON.stringify({ quoi: 'cadres des scans', mode: 'essai', lignes: [{ facture_id: id, ...premier }] }));
      const essai = essais.get(id);
      // L'essai rangé : seule la ligne 2 a un cadre ; la ligne 1 manque.
      const incomplet = { ...essai, cadres: essai.cadres.filter((c) => c.nature !== 'ligne' || c.position === 2) };
      const r = await une(e, id, { client, essai: incomplet, lireOCR: lire });
      assert.deepEqual([r.lecture, r.de_l_essai, client.vus.length, e.couts.length], ['rangee', true, 0, 0]);
      assert.deepEqual(places(e, id), panne ? [[2, 0.25]] : [[1, 0.5], [2, 0.25]]);
    }
  });
  test('CS-6 ter un ancien essai aux jumelles échangées : ces cadres sont écartés, l\'OCR gratuit les repose dans l\'ordre des lignes, rien n\'est repayé', async () => {
    const avant = MONTANTS[1];
    try {
      MONTANTS[1] = MONTANTS[0];
      const e = monde(); const id = e.ajouterFacture();
      for (const x of e.factures.get(id).lignes) x.designation = 'Vis inox six pans';
      const r = (y) => [{ t: 'Vis inox six pans', cadre: { x: 0.05, y, l: 0.3, h: 0.015 } }, { t: euros(600), cadre: { x: 0.8, y, l: 0.1, h: 0.015 } }];
      const lireOCR = async () => [[r(0.25), r(0.5)]];
      const x = await une(e, id, { mode: 'essai', lireOCR });
      const essai = { empreinte: x.empreinte, ia: true, cadres: x.cadres.map((c) => (c.nature === 'ligne' ? { ...c, y: c.position === 1 ? 0.5 : 0.25 } : c)) };
      const client = fauxClient();
      const bon = await une(e, id, { client, essai, lireOCR });
      assert.deepEqual([bon.lecture, bon.de_l_essai, client.vus.length, e.couts.length], ['rangee', true, 0, 0]);
      assert.deepEqual(places(e, id), [[1, 0.25], [2, 0.5]]);
    } finally { MONTANTS[1] = avant; }
  });
  test('CS-6 quater un essai payé avant le contrôle : date et total que l\'OCR ne confirme pas à leur place sont écartés, rien n\'est repayé ; un cadre déjà rangé ne bouge pas ; sans IA, l\'essai est rangé tel quel', async () => {
    const e = monde(); const client = fauxClient();
    const lireOCR = async () => { const [[...rs]] = await OCR_COMPLET(); return [[[{ t: '10/04/2031', cadre: { x: 0.3, y: 0.1, l: 0.1, h: 0.015 } }, { t: '312,40', cadre: { x: 0.75, y: 0.1, l: 0.06, h: 0.015 } }], ...rs, [{ t: '1080,00', cadre: { x: 0.8, y: 0.8, l: 0.1, h: 0.015 } }]]]; };
    const lancer = async ({ ia = true, lire = lireOCR, range = false }) => {
      const id = e.ajouterFacture();
      Object.assign(e.factures.get(id).extraction, { date_facture: '2031-04-10', montant_ht: 900, montant_ttc: 1080 });
      const { empreinte } = await une(e, id, { mode: 'essai', lireOCR: OCR_COMPLET });
      const ancien = range ? e.poser(id, cadre('date', 1, { x: 0.61, y: 0.1, largeur: 0.2, hauteur: 0.015 })) : null;
      const cadres = [cadre('ligne', 1, { y: 0.5 }), cadre('ligne', 2, { y: 0.25 }), cadre('date', 1, { x: 0.61, y: 0.1, largeur: 0.2, hauteur: 0.015 }), cadre('total_ttc', 1, { x: 0.6, y: 0.8, largeur: 0.25, hauteur: 0.015 })];
      const r = await une(e, id, { client, essai: { empreinte, ia, cadres }, lireOCR: lire });
      assert.deepEqual([r.lecture, r.de_l_essai, r.sans_cadre], ['rangee', true, 0]);
      assert.deepEqual(places(e, id), [[1, 0.5], [2, 0.25]]);
      if (ancien) assert.ok(e.actifs(id).some((c) => c.id === ancien && c.x === 0.61), 'le cadre rangé reste');
      return Object.fromEntries(e.actifs(id).filter((c) => c.nature !== 'ligne').map((c) => [c.nature, c.x]));
    };
    assert.deepEqual(await lancer({}), { total_ttc: 0.8 });
    assert.deepEqual(await lancer({ range: true }), { date: 0.61, total_ttc: 0.8 });
    assert.deepEqual(await lancer({ lire: async () => { throw new Error('ocr'); } }), {}, 'sans OCR : écartés');
    assert.deepEqual(await lancer({ ia: false, lire: async () => assert.fail('pas d\'OCR') }), { date: 0.61, total_ttc: 0.6 });
    assert.deepEqual([client.vus.length, e.couts.length], [0, 0]);
  });
  test('CS-6 quinquies un essai payé avant le contrôle du sous-total : sa ligne va sur la rangée de la quantité et du prix, rien n\'est repayé', async () => {
    const e = monde(); const client = fauxClient(); const id = e.ajouterFacture();
    Object.assign(e.factures.get(id).extraction, { montant_ttc: 1080 });
    e.lignesPlus = { 2: { quantite: 12, prix_unitaire: 25 } };
    const m = (t, x, y) => ({ t, cadre: { x, y, l: 0.1, h: 0.015 } });
    const lireOCR = async () => [[[m('REF-2', 0.05, 0.25), m('12,00', 0.4, 0.25), m('25,00', 0.6, 0.25)], [m('12,00', 0.4, 0.3), m('300,00', 0.8, 0.3)], [m('REF-1', 0.05, 0.5), m('600,00', 0.8, 0.5)]]];
    const { empreinte } = await une(e, id, { mode: 'essai', lireOCR: OCR_COMPLET });
    const cadres = [cadre('ligne', 1, { y: 0.5 }), cadre('ligne', 2, { y: 0.3 }), cadre('total_ttc', 1, { x: 0.6, y: 0.8, largeur: 0.25, hauteur: 0.015 })];
    await une(e, id, { client, essai: { empreinte, ia: true, cadres }, lireOCR });
    assert.deepEqual([places(e, id), client.vus.length, e.couts.length], [[[1, 0.5], [2, 0.25]], 0, 0]);
  });
  // Un scan avec un numéro de client (lu par erreur) et le vrai numéro de la facture, plus un total.
  const ENTETE = [[{ t: 'Code client', cadre: { x: 0.1, y: 0.05, l: 0.1, h: 0.015 } }, { t: 'CL778899', cadre: { x: 0.3, y: 0.05, l: 0.1, h: 0.015 } }], [{ t: 'Facture', cadre: { x: 0.1, y: 0.1, l: 0.1, h: 0.015 } }, { t: 'FA20310042', cadre: { x: 0.3, y: 0.1, l: 0.1, h: 0.015 } }]];
  const OCR_ENTETE = async () => { const [rs] = await OCR_COMPLET(); return [[...ENTETE, rs[1], rs[0], [{ t: 'Total TTC', cadre: { x: 0.6, y: 0.8, l: 0.1, h: 0.015 } }, { t: '1080,00', cadre: { x: 0.8, y: 0.8, l: 0.1, h: 0.015 } }]]]; };
  const autres = (e, id) => Object.fromEntries(e.actifs(id).filter((c) => c.nature !== 'ligne').map((c) => [c.nature, c.y]));
  test('CS-16 lignes seulement, scan : ni numéro, ni total, à l\'essai comme au pour de bon, même avec un essai fait sans l\'option ; sans l\'option ils y sont', async () => {
    const e = monde();
    const neuve = () => { const id = e.ajouterFacture(); Object.assign(e.factures.get(id).extraction, { numero: 'FA20310042', montant_ht: 900, montant_ttc: 1080 }); return id; };
    const a = neuve(); await une(e, a, { lireOCR: OCR_ENTETE });
    assert.ok(autres(e, a).facture && autres(e, a).total_ttc, JSON.stringify(autres(e, a)));
    const b = neuve();
    const x = await une(e, b, { mode: 'essai', lireOCR: OCR_ENTETE, lignesSeulement: true });
    assert.deepEqual([x.lecture, x.lignes_seulement, x.cadres.map((c) => c.nature)], ['essai', true, ['ligne', 'ligne']]);
    const plein = await une(e, b, { mode: 'essai', lireOCR: OCR_ENTETE });
    const r = await une(e, b, { lireOCR: OCR_ENTETE, lignesSeulement: true, essai: { empreinte: plein.empreinte, ia: false, cadres: plein.cadres } });
    assert.deepEqual([r.lecture, autres(e, b), places(e, b)], ['rangee', {}, [[1, 0.5], [2, 0.25]]]);
    assert.equal(e.journal.at(-1).apres.lignes_seulement, true);
  });
  test('CS-17 numéro corrigé, scan : le cadre va sur le numéro corrigé ; introuvable, aucun ; un essai d\'avant la correction ne pose jamais l\'ancien cadre ; corrigé pendant la lecture, rien n\'est rangé', async () => {
    const e = monde(); const client = fauxClient();
    const neuve = (corrige) => { const id = e.ajouterFacture(); const f = e.factures.get(id); f.extraction.numero = 'CL778899'; if (corrige) f.numeroCorrige = corrige; return id; };
    const a = neuve('FA20310042'); await une(e, a, { client, lireOCR: OCR_ENTETE }); assert.deepEqual(autres(e, a), { facture: 0.1 });
    const b = neuve('FA99999999'); await une(e, b, { client, lireOCR: OCR_ENTETE }); assert.deepEqual(autres(e, b), {});
    // L'essai portait un cadre sur le numéro de client ; la correction arrive ensuite.
    for (const [lireOCR, attendu] of [[OCR_ENTETE, { facture: 0.1 }], [async () => { throw new Error('ocr'); }, {}]]) {
      const c = neuve();
      const { empreinte } = await une(e, c, { mode: 'essai', lireOCR: OCR_ENTETE });
      const essai = { empreinte, ia: false, cadres: [cadre('ligne', 1, { y: 0.5 }), cadre('ligne', 2, { y: 0.25 }), cadre('facture', 1, { x: 0.3, y: 0.05, largeur: 0.1, hauteur: 0.015 })] };
      e.factures.get(c).numeroCorrige = 'FA20310042';
      const r = await une(e, c, { client, essai, lireOCR });
      assert.deepEqual([r.lecture, r.numero_corrige, autres(e, c), places(e, c)], ['rangee', true, attendu, [[1, 0.5], [2, 0.25]]]);
    }
    const d = neuve();
    const r = await une(e, d, { client, lireOCR: async () => { e.factures.get(d).numeroCorrige = 'FA20310042'; return OCR_ENTETE(); } });
    assert.deepEqual([r.lecture, e.actifs(d).length, client.vus.length], ['facture_changee', 0, 0]);
  });
  test('CS-7 la facture change pendant la lecture : rien n\'est rangé, le coût reste noté ; un coût qui ne se range pas arrête tout avant les cadres', async () => {
    const e = monde(); const id = e.ajouterFacture();
    const client = fauxClient(); const envoi = client.completer;
    client.completer = async (d) => { e.factures.get(id).lignes[0].designation = 'CHANGEE'; return envoi(d); };
    const r = await une(e, id, { client });
    assert.deepEqual([r.lecture, r.appels, e.actifs(id).length, e.couts.length], ['facture_changee', 1, 0, 1]);
    const p = monde({ erreurCout: Object.assign(new Error('droit'), { code: '42501' }) }); const k = p.ajouterFacture();
    await assert.rejects(une(p, k));
    assert.equal(p.actifs(k).length, 0);
    const lot = await encadrerScansLot({ ids: [k, uuid(9)], mode: 'pour_de_bon', plafondEur: 1, lot: LOT, depense: async () => 0, encadrer: (a) => une(p, a.factureId, a) });
    assert.deepEqual([lot.arret, lot.lignes[0].code, lot.totaux.non_vues], ['erreur_inattendue', '42501', 1]);
  });
  test('CS-8 l\'IA en panne : les cadres de l\'OCR sont rangés, l\'appel compte au prix prudent ; un refus (clé, crédit) ne compte rien et arrête le lot', async () => {
    const e = monde(); const id = e.ajouterFacture();
    const r = await une(e, id, { client: fauxClient({ erreur: new Error('délai') }) });
    assert.deepEqual([r.lecture, r.erreur_ia, r.sans_cadre, e.couts.map((c) => c.cout)], ['rangee', true, 1, [null]]);
    const f = e.ajouterFacture();
    const lot = await encadrerScansLot({ ids: [f, uuid(9)], mode: 'pour_de_bon', plafondEur: 1, lot: LOT, depense: async () => 0, encadrer: (a) => une(e, a.factureId, { ...a, client: fauxClient({ erreur: Object.assign(new Error('crédit'), { statut: 402 }) }) }) });
    assert.deepEqual([lot.arret, e.couts.length], ['ia_refusee', 1]);
  });
  test('CS-9 seulement des places vides : jamais une éco-contribution, une nature inconnue ni deux cadres pour la même place', () => {
    const lignes = [{ position: 1, designation: 'A' }, { position: 2, designation: 'Eco-contribution' }];
    const l = aAjouter([cadre('ligne', 1), cadre('ligne', 2), cadre('bl', 1), cadre('bl', 1, { y: 0.1 }), cadre('bon_entier', 1), cadre('inventee', 1)], [cadre('ligne', 1, { y: 0.9 })], lignes, new Set());
    assert.deepEqual(l.map((c) => [c.nature, c.position, c.y]), [['bl', 1, 0.5]]);
  });
});

describe('le lot', () => {
  const ids = [1, 2, 3, 4, 5].map(uuid);
  const appel = (cout, d) => async ({ permis }) => { const non = await permis(); if (non) return { lecture: 'non_traitee', appels: 0, arret: non }; d.n += 1; d.total += cout; return { lecture: 'rangee', appels: 1, ia: true, poses: ['x'], sans_cadre_avant: 1, sans_cadre: 0 }; };
  const lancer = (plus, d = { n: 0, total: 0 }) => encadrerScansLot({ ids, mode: 'pour_de_bon', plafondEur: 1, lot: LOT, depense: async () => d.total, encadrer: appel(0.02, d), ...plus }).then((r) => ({ r, d }));
  test('CS-10 plafond en euros relu avant chaque appel (dépenses passées comprises), appels du lancement, dépense illisible, trois pannes de suite', async () => {
    const d = { n: 0, total: 0.9 };
    const { r } = await lancer({}, d);
    assert.deepEqual([r.arret, d.n, r.totaux.non_vues, r.lignes.at(-1).lecture], ['plafond', 3, 1, 'non_traitee']);   // 0,90 ; 0,92 ; 0,94 : à 0,96 + 0,06 on dépasserait 1 €
    assert.ok(d.total <= 1);
    assert.deepEqual([(await lancer({ appelsMax: 2 })).r.arret, (await lancer({ appelsMax: 2 })).d.n], ['appels_du_lancement', 2]);
    for (const v of [null, undefined, NaN, '0']) assert.deepEqual([(await lancer({ depense: async () => v })).r.arret, (await lancer({ depense: async () => v })).d.n], ['depense_illisible', 0]);
    assert.equal((await lancer({ encadrer: async () => ({ lecture: 'ia_en_panne', appels: 1, erreur_ia: true }) })).r.lignes.length, 3);
    for (const p of [0, -1, NaN, undefined, PLAFOND_CADRES_MAX_EUR + 0.01]) await assert.rejects(lancer({ plafondEur: p }), TypeError);
    await assert.rejects(lancer({ ids: Array.from({ length: LOT_CADRES_MAX + 1 }, (_, i) => uuid(i)) }), TypeError);
    assert.match(SQL_DEPENSE_CADRES, /coalesce\(cout_eur, \$1::numeric\).*workflow = 'reperes-factures'/);
    assert.ok(COUT_PRUDENT_EUR >= 0.05);
  });
  test('CS-11 compter : gratuit, une estimation au prix mesuré, jamais tirée des anciens coûts ; l\'essai s\'arrête après le nombre de scans demandé ; rapport au fil de l\'eau', async () => {
    const e = monde({ couts: [{ cout: 9 }] }); const l = [e.ajouterFacture(), e.ajouterFacture(), e.ajouterFacture()];
    const client = fauxClient();
    const r = await encadrerScansLot({ ids: l, mode: 'compter', depense: async () => 9, encadrer: (a) => une(e, a.factureId, { ...a, mode: 'compter', client, lireOCR: async () => assert.fail('pas d\'OCR') }) });
    assert.deepEqual([r.arret, r.estimation, client.vus.length, e.ecritures.length], ['fin', { appels_au_plus: 3, cout_eur_au_plus: 0.07 }, 0, 0]);
    const jets = [];
    const x = await encadrerScansLot({ ids, mode: 'essai', plafondEur: 1, scansMax: 2, depense: async () => 0, auFil: (y) => jets.push(y.lignes.length), encadrer: async ({ factureId }) => ({ lecture: factureId === uuid(1) ? 'pas_un_scan' : 'essai', cadres: [], appels: 0 }) });
    assert.deepEqual([x.arret, x.lignes.length, jets.at(-1)], ['nombre', 3, 3]);
    assert.equal((await encadrerScansLot({ ids: [], mode: 'compter', depense: async () => 0, encadrer: async () => assert.fail() })).arret, 'vide');
    // L'écran : la moyenne ne part plus d'un ancien coût d'une autre méthode ; le total compte tout.
    assert.ok(SQL_REPERES_LOT.cout_connu.includes(`filter (where appel_le >= '${METHODE_ACTUELLE_DEPUIS}'::timestamptz)`));
    assert.match(SQL_REPERES_LOT.cout_connu, /^select coalesce\(sum\(cout_eur\), 0\)::float8 as total,/);
  });
  test('CS-12 la sélection : non rejetée, au moins une ligne à montant sans cadre, sans regarder les anciens passages ; les rapports relus sont contrôlés', () => {
    assert.match(SQL_A_ENCADRER, /<> 'refusee'/);
    assert.match(SQL_A_ENCADRER, /f\.archivee_le is null/);   // relecture du 23/12 : une facture archivée n'est jamais payée
    assert.doesNotMatch(SQL_A_ENCADRER, /passages|acceptee|a_valider/);
    const bon = { facture_id: uuid(1), lecture: 'essai', ia: true, empreinte: 'a'.repeat(32), cadres: [cadre('ligne', 1)] };
    const rapport = (lignes, plus = {}) => JSON.stringify({ quoi: 'cadres des scans', mode: 'essai', lignes, ...plus });
    assert.equal(lireEssaiCadres(rapport([bon])).essais.size, 1);
    for (const t of ['pas du json', rapport([bon], { mode: 'compter' }), rapport([]), rapport([{ ...bon, erreur_ia: true }]), rapport([{ ...bon, cadres: [cadre('ligne', 1, { y: 4 })] }]), rapport([{ ...bon, empreinte: 'x' }]), rapport([{ ...bon, cadres: [cadre('autre', 1)] }])]) assert.ok(lireEssaiCadres(t).erreur, t);
    assert.deepEqual(dejaPayees(rapport([bon, { facture_id: uuid(2), lecture: 'non_traitee' }, { facture_id: uuid(3), lecture: 'rangee', ia: true, erreur_ia: true }, { facture_id: uuid(4), lecture: 'pas_un_scan' }])), [uuid(1), uuid(4)]);
    assert.equal(dejaPayees('{}'), null);
  });
  test('CS-13 effacer un ancien essai de l\'écran : ses cadres seulement, les autres restent ; sans « pour de bon » rien n\'est écrit ; une facture changée depuis est laissée', async () => {
    const e = monde(); const a = e.ajouterFacture(); const b = e.ajouterFacture();
    e.poser(a, cadre('ligne', 1)); const essai = e.poser(a, cadre('ligne', 2, { y: 0.9 }));
    e.essaiEcran = [{ facture_id: a, lot: uuid(900), poses: [essai] }, { facture_id: b, lot: uuid(900), poses: ['00000000-0000-4000-9000-000000009999'] }];
    const lancer = (ecrire) => effacerEssaiEcran({ acces: e.acces, config: CONFIG, ecrire, qui: QUI, lot: LOT });
    assert.deepEqual([(await lancer(false)).totaux, places(e, a), e.journal.length], [{ factures: 2, effacees: 1, cadres: 1, laissees: 1 }, [[1, 0.5], [2, 0.9]], 0]);
    const r = await lancer(true);
    assert.deepEqual([r.lignes.map((l) => l.lecture), places(e, a), e.journal[0].qui], [['defaite', 'deja_change'], [[1, 0.5]], QUI]);
  });
  test('CS-14 l\'espace est-il prêt : le réglage de lecture se lit par la voie routine, jamais sous le rôle de lecture (qui n\'y a pas droit) ; le lanceur passe par là', async () => {
    const e = monde(); const ouvrir = e.ouvrirConnexion; const roles = [];
    const acces = creerAccesBase({ ouvrirConnexion: async () => { const cx = await ouvrir(); const base = cx.interroger;
      cx.interroger = async (sql, v) => { if (sql === SQL_MOTEUR) { roles.push([cx.role, cx.lectureSeule]); if (cx.role === 'robot_lecture') throw Object.assign(new Error('permission denied'), { code: '42501' }); } return base(sql, v); }; return cx; } });
    const pret = () => raisonPasPret({ acces, config: CONFIG });
    e.moteur = 'notre_code'; e.installee = true;
    assert.equal(await pret(), null);
    assert.deepEqual(roles, [['porte', true]]);
    e.installee = false; assert.match(await pret(), /cadres ne sont pas installés/);
    e.moteur = 'n8n'; assert.match(await pret(), /pas faite par notre code/);
    const lanceur = fs.readFileSync(path.join(racine, 'outils/base/cadres-scans-lot.mjs'), 'utf8');
    assert.match(lanceur, /await raisonPasPret\(\{ acces, config \}\)/);
    assert.doesNotMatch(lanceur, /SQL_MOTEUR/);
  });
  test('CS-15 le prix unitaire LU arrive jusqu\'au choix des rangées, et compte dans l\'empreinte de l\'essai', () => {
    assert.match(SQL_LIGNES_POUR_REPERES, /d\.valeur_lue_prix_unitaire_ht::float8 as prix_unitaire,/);
    const l = { position: 1, designation: 'A', quantite: 2, montant_ht: 20 };
    assert.notEqual(empreinteFacture('f', [{ ...l, prix_unitaire: 10 }]), empreinteFacture('f', [{ ...l, prix_unitaire: 9 }]));
  });
  test('le lanceur : refus avant toute connexion ; rien de propre à un espace ; absent chez les clients', () => {
    const f = 'outils/base/cadres-scans-lot.mjs';
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'cadres-scans-'));
    const lancer = (...a) => spawnSync(process.execPath, [path.join(racine, f), ...a], { encoding: 'utf8' });
    const commun = ['--projet', 'projet-essai', '--espace', 'essai', '--port', '5555', '--qui', COMPTES_BASE[0], '--rapport', path.join(dossier, 'r.json')];
    const refuse = (re, ...a) => { const x = lancer(...a); assert.equal(x.status, 2, x.stderr); assert.match(x.stderr, re); };
    refuse(/ne vont pas ensemble/, '--essai', '--pour-de-bon');
    refuse(/réservé à l'administrateur/, ...commun.slice(0, 6), '--qui', 'x@exemple.test', ...commun.slice(8));
    refuse(/jamais dans le dépôt/, ...commun.slice(0, -1), path.join(racine, 'r.json'));
    refuse(/--plafond-eur/, ...commun, '--essai');
    refuse(/--plafond-eur/, ...commun, '--essai', '--plafond-eur', '11');
    refuse(/--confirmer/, ...commun, '--pour-de-bon', '--plafond-eur', '1');
    refuse(/--apres-essai/, ...commun, '--pour-de-bon', '--plafond-eur', '1', '--confirmer', 'b');
    refuse(/--effacer-essai/, ...commun, '--effacer-essai', '--essai');
    refuse(/--confirmer/, ...commun, '--effacer-essai', '--pour-de-bon');
    refuse(/--part/, ...commun, '--part', '5/4');
    refuse(/--effacer-essai/, ...commun, '--effacer-essai', '--lignes-seulement');
    assert.ok(/cadres-scans-lot\.js[^\n]*absent chez les clients/.test(fs.readFileSync(path.join(racine, '.github/A-FAIRE.md'), 'utf8')));
  });
});
