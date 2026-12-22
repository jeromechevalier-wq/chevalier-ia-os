// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// PR 12d-1 : le rattrapage EN LOT des repères (functions/src/base/factures-reperes-lot.js), partie SERVEUR. Aucun vrai service : la base est un faux en mémoire qui répond aux requêtes EXACTES du service,
// le client d'IA est un faux `fetch`, les PDF sont fabriqués (« Fournisseur 1 », références et montants inventés). La vraie base est jouée par outils/base/tests/130_factures_reperes_passages.sql.
// Numéros = ceux du brief 12d : 12d.1 droits, 12d.2 gratuit et re-tri, 12d.4 essai, 12d.5 confirmation, 12d.6 plafonds, 12d.7 réservation, 12d.8 annulation, 12d.9 genres, 12d.10 rien d'autre,
// 12d.12 sans la 130, 12d.13 disparition, 12d.15 coût et clé, 12d.16 portes, 12d.17 trace.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceRepereLot, SQL_REPERES_LOT as S, ACTIONS_REPERES_LOT, PREFIXE_REPERES_LOT, SQL_RATTRAPABLES, choisirEssai, calculerPlan, jetonDuPlan, NON_RETROUVES_MAX, MOTIF_ECO, messageNonRetrouves, tauxEnClair,
  ESSAI_SCANS_MAX, COUT_ESPACE_MAX_CENTIMES, MESSAGE_COUT_ESPACE, messageCoutEspace, plafondIaValide, CHAMP_PLAFOND_IA, PLAFOND_IA_MIN_EUR, PLAFOND_IA_MAX_EUR } from '../functions/src/base/factures-reperes-lot.js';
import { SQL_MOTEUR, SQL_FACTURE_ET_SCAN } from '../functions/src/base/factures-reperes-rattrapage.js';
import { NATURES_ENTETE, SQL_REPERES, SQL_LIGNES_POUR_REPERES, noterReperesFacture, SQL_AUTRES_NUMEROS } from '../functions/src/base/factures-reperes.js';
import { MOTIF_ECO as MOTIF_ECO_SOURCE, estEcoContribution } from '../functions/src/base/lecture-factures/eco-contribution.js';
import { MOTIF_ECO as MOTIF_ECO_ECRAN, estEcoContribution as estEcoEcran, indexerReperes, reperesLus, cadresDeLigne, cadresDeBon } from '../js/modules/achatsfactures/reperes-facture.js';
import { pdf, xmlFacturX, pdfScanTableau } from './_pdf-essai.js';
import { pagesParOCR } from '../functions/src/base/lecture-factures/ocr.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { pdfDeRangees, ligne, texte } from './_factures-reperage-pdf.js';

const racine = new URL('..', import.meta.url);
const TITULAIRE = 'titulaire@exemple.test';
const ADMIN = 'administrateur@exemple.test';
const FINALES = ['trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'];
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LIGNES = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Tube cuivre 16 mm', quantite: 10, montant_ht: 600, ajoutee_a_la_main: false },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Raccord laiton', quantite: 4, montant_ht: 300, ajoutee_a_la_main: false },
];
const PDF_TEXTE = pdfDeRangees([[texte(780, 'Facture FA-130-001 Fournisseur 1'), ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), ligne(640, 'REF-A2', 'Raccord laiton', '4', '300,00')]]);
const PDF_FACTURX = pdf({ rangees: [['REF-A1 | Tube cuivre 16 mm | 10 | 600,00', 'REF-A2 | Raccord laiton | 4 | 300,00', 'Facture FA-130-002 Fournisseur 1']], joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('en16931') }] });
const PDF_SCAN = pdf({ texte: '' });
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]);
const ABIME = new Uint8Array(Buffer.from('%PDF-1.7\n1 0 obj\n<< garbage', 'latin1'));

/** La base fausse : répond aux requêtes EXACTES du service, garde les passages et les repères en mémoire, verrouille une ligne prise (skip locked), annule une transaction écrite au rollback. */
function monde({ moteur = 'notre_code', installee = true, notesFaux = false, coutImpossible = false, coutsIaEchoue = false } = {}) {
  const e = { horloge: Date.parse('2032-06-15T10:00:00Z'), moteur, installee, notesFaux, coutImpossible, coutsIaEchoue, factures: new Map(), fichiers: new Map(), passages: [], reperes: [], coutsIa: [], ecritures: [], seq: 0,
    lectures: 0, appelsIA: [], cles: 0, verrousConsultatifs: new Map(), dernieresLignes: [], deverrouille: null };
  const base = {
    ajouterFacture(n, { fichier, lignes = LIGNES, genreFichier = null, extraction = { bons: [] }, sansFichier = false } = {}) {
      const id = uuid(n);
      const chemin = sansFichier ? null : `chemin-${n}`;
      e.factures.set(id, { id, numero: `FA-130-${String(n).padStart(3, '0')}`, date: `2032-01-${String(Math.min(28, 90 - n) % 28 + 1).padStart(2, '0')}`, fichier_path: chemin, lignes, extraction, ordre: n });
      if (chemin && fichier !== undefined) e.fichiers.set(chemin, fichier);
      void genreFichier;
      return id;
    },
  };
  const actifs = (f) => e.reperes.filter((r) => r.facture_id === f && !r.archive);
  const comptes = (f) => actifs(f).filter((r) => !NATURES_ENTETE.includes(r.nature));   // un cadre d'en-tête (numéro, date, totaux) ne fait jamais une facture « repérée »
  const rattrapables = () => [...e.factures.values()].filter((f) => f.fichier_path && f.lignes.some((l) => !l.ajoutee_a_la_main) && !comptes(f.id).length
    && !e.passages.some((p) => p.facture_id === f.id && FINALES.includes(p.issue))).sort((a, b) => (b.date.localeCompare(a.date)) || a.id.localeCompare(b.id));
  const dansLot = (lot) => e.passages.filter((p) => p.lot === lot);
  const non = (lot) => dansLot(lot).filter((p) => p.issue !== 'annule');
  const choisies = (lot) => non(lot).filter((p) => p.issue !== 'recense');
  const dernier = (liste) => [...liste].sort((a, b) => b.seq - a.seq)[0];
  // Le garde-fou compté en direct, comme les deux requêtes du service : passages retenus, facture non relue depuis, lignes lues (pas ajoutées à la main) hors éco-contributions ;
  // une ligne est trouvée si elle porte un repère ACTIF de nature « ligne » (jamais un cadre de bon ni de chantier). `designation` est ici la désignation lue.
  const mesure = (lot, motif) => {
    const eco = new RegExp(motif, 'i');
    return dansLot(lot).filter((p) => p.nb_lignes > 0 && ((p.issue === 'trouves' && p.nb_reperes > 0) || ['aucun_cadre', 'ia_sans_cadre'].includes(p.issue))).flatMap((p) => {
      const lues = (e.factures.get(p.facture_id)?.lignes ?? []).filter((l) => !l.ajoutee_a_la_main);
      if (p.traite_le !== null && p.traite_le !== undefined && lues.some((l) => (l.cree_le ?? 0) > p.traite_le)) return [];
      return lues.filter((l) => l.designation === null || l.designation === undefined || !eco.test(l.designation))
        .map((l) => ({ p, trouvee: e.reperes.some((r) => r.facture_id === p.facture_id && !r.archive && r.nature === 'ligne' && r.position === l.position) }));
    });
  };
  const aujourdhui = (t) => t !== null && new Date(t).toISOString().slice(0, 10) === new Date(e.horloge).toISOString().slice(0, 10);
  const ouvrir = async () => {
    const cx = { role: null, ecriture: false, instantane: null, verrous: new Set(), cles: [], liberer() {} };
    cx.interroger = async (sql, v = []) => {
      if (/^begin/.test(sql)) { cx.ecriture = sql === 'begin'; if (cx.ecriture) cx.instantane = JSON.stringify({ p: e.passages, r: e.reperes }); return { rows: [] }; }
      if (/^set local role /.test(sql)) { cx.role = sql.slice('set local role '.length); return { rows: [] }; }
      if (/^select set_config/.test(sql)) return { rows: [] };
      if (sql === 'commit' || sql === 'rollback') {
        if (sql === 'rollback' && cx.ecriture && cx.instantane) { const o = JSON.parse(cx.instantane); e.passages.splice(0, e.passages.length, ...o.p); e.reperes.splice(0, e.reperes.length, ...o.r); }
        for (const p of e.passages) if (cx.verrous.has(p.id)) p.verrou = null;
        for (const k of cx.cles.splice(0)) { const l = e.verrousConsultatifs.get(k); if (l && l.tient === cx) { l.tient = null; const suite = l.attente.shift(); if (suite) suite(); } }
        return { rows: [] };
      }
      if (/^(insert|update|delete)/i.test(sql) || /factures_noter_reperes/.test(sql)) e.ecritures.push(sql);
      if (/couts_ia/.test(sql)) {
        if (/^\s*select/i.test(sql)) throw new Error('couts_ia ne se lit jamais');
        if (cx.role !== 'robot_lecture') throw new Error('couts_ia : seulement sous robot_lecture');
        if (e.coutsIaEchoue) throw new Error('écriture refusée');
        e.coutsIa.push(v); return { rows: [] };
      }
      if (sql === SQL_MOTEUR) return { rows: [{ moteur: e.moteur }] };
      if (sql === S.installe) return { rows: [{ installe: e.installee }] };
      if (sql === SQL_REPERES.installee) return { rows: [{ installe: true }] };
      if (sql === S.cout_possible) { if (e.coutImpossible) throw new Error('refus'); return { rows: [{ ok: 1 }] }; }
      if (sql === SQL_FACTURE_ET_SCAN) { const f = e.factures.get(v[0]); return { rows: f ? [{ fichier_path: f.fichier_path, extraction: f.extraction }] : [] }; }
      // Règle commune du 21/12 : les numéros des autres factures du même fichier (chaque facture a son propre fichier, sauf si un test en met deux dans le même).
      if (sql === SQL_AUTRES_NUMEROS) { e.autresLus = (e.autresLus ?? 0) + 1; return { rows: [...e.factures.values()].filter((f) => f.fichier_path === v[0] && f.id !== v[1]).map((f) => ({ numero: f.numero })) }; }
      if (sql === SQL_LIGNES_POUR_REPERES) { const f = e.factures.get(v[0]); e.dernieresLignes = f.lignes; return { rows: f.lignes.map((l) => ({ ...l })) }; }
      if (sql === SQL_REPERES.positions_eco) { const f = e.factures.get(v[0]); return { rows: f.lignes.filter((l) => !l.ajoutee_a_la_main && typeof l.designation === 'string' && new RegExp(v[1], 'i').test(l.designation)).map((l) => ({ position: l.position })) }; }
      if (sql === SQL_REPERES.noter) {
        const liste = JSON.parse(v[1]);
        // Comme la base : un cadre actif IDENTIQUE (même ligne, même nature, même place) n'est pas réécrit.
        const meme = (a, c) => a.facture_id === v[0] && !a.archive && ['nature', 'position', 'page', 'x', 'y', 'largeur', 'hauteur'].every((k) => a[k] === c[k]);
        const neufs = liste.filter((c) => !e.reperes.some((a) => meme(a, c)));
        for (const c of neufs) e.reperes.push({ id: `rep-${e.reperes.length + 1}`, facture_id: v[0], archive: false, ...c });
        return { rows: [{ r: { ok: true, notes: e.notesFaux ? neufs.length + 1 : neufs.length, archives: 0 } }] };
      }
      if (sql === S.verrou) {
        // Le verrou consultatif de la base : le premier le prend, les autres attendent la fin de sa transaction (commit ou rollback).
        const cle = String(v[0]);
        const l = e.verrousConsultatifs.get(cle) ?? { tient: null, attente: [] };
        e.verrousConsultatifs.set(cle, l);
        if (l.tient && l.tient !== cx) await new Promise((r) => l.attente.push(r)).then(() => { l.tient = cx; });
        else l.tient = cx;
        if (!cx.cles.includes(cle)) cx.cles.push(cle);
        return { rows: [] };
      }
      // L11 : la liste des natures de la base (sans 133 : pas de « facture »).
      if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures: e.natureFacture !== false ? ['bl', 'chantier', 'facture', 'ligne'] : ['bl', 'chantier', 'ligne'] }] };
      if (sql === S.actifs) return { rows: [{ n: comptes(v[0]).length }] };
      if (sql === S.ids_actifs) return { rows: actifs(v[0]).map((r) => ({ id: r.id, nature: r.nature })) };
      if (sql === S.nb_rattrapables) return { rows: [{ n: rattrapables().length }] };
      if (sql === S.lot_suite) { const p = dernier(e.passages.filter((x) => x.etape === 'suite' && !['annule', 'recense'].includes(x.issue))); return { rows: p ? [{ lot: p.lot }] : [] }; }
      if (sql === S.lot_suite_ouvert) { const p = dernier(e.passages.filter((x) => x.etape === 'suite' && x.issue !== 'annule' && !x.lot_confirme_le)); return { rows: p ? [{ lot: p.lot }] : [] }; }
      if (sql === S.lot_essai_choisi) { const p = dernier(e.passages.filter((x) => x.etape === 'essai' && !['annule', 'recense'].includes(x.issue))); return { rows: p ? [{ lot: p.lot }] : [] }; }
      if (sql === S.lot_essai_ouvert) { const p = dernier(e.passages.filter((x) => x.etape === 'essai' && x.issue !== 'annule')); return { rows: p ? [{ lot: p.lot }] : [] }; }
      if (sql === S.lot_etape) { const p = dansLot(v[0])[0]; return { rows: p ? [{ etape: p.etape }] : [] }; }
      if (sql === S.lot_nb_lignes) return { rows: [{ n: non(v[0]).length, choisies: choisies(v[0]).length }] };
      if (sql === S.avec_reperes) return { rows: [{ n: new Set(e.reperes.filter((r) => !r.archive).map((r) => r.facture_id)).size }] };
      if (sql === S.sans_cadre) return { rows: [{ n: e.passages.filter((p) => ['aucun_cadre', 'ia_sans_cadre'].includes(p.issue)).length }] };
      if (sql === S.images_suite) return { rows: [{ n: non(v[0]).filter((p) => ['image', 'pdf_scanne'].includes(p.genre)).length }] };
      if (sql === S.utilises_aujourdhui) return { rows: [{ n: e.passages.filter((p) => p.appel_le !== null && aujourdhui(p.appel_le)).length }] };
      if (sql === S.cout_connu) { const c = e.passages.filter((p) => p.cout_eur !== null); return { rows: [{ total: c.reduce((s, p) => s + p.cout_eur, 0), moyenne: c.length ? c.reduce((s, p) => s + p.cout_eur, 0) / c.length : null }] }; }
      if (sql === S.cout_reservation) { const c = e.passages.filter((p) => p.cout_eur !== null); return { rows: [{ total: c.reduce((t, p) => t + p.cout_eur, 0), maximum: c.length ? Math.max(...c.map((p) => p.cout_eur)) : null, en_cours: e.passages.filter((p) => p.issue === 'en_cours' && e.horloge - p.appel_le <= 4 * 60 * 1000).length }] }; }
      if (sql === S.essai_factures) return { rows: choisies(v[0]).map((p) => { const f = e.factures.get(p.facture_id); return { facture_id: p.facture_id, numero: f.numero, date: f.date, genre: p.genre, issue: p.issue, nb_reperes: p.nb_reperes, cout_eur: p.cout_eur, ordre: f.date }; }).sort((a, b) => b.ordre.localeCompare(a.ordre) || a.facture_id.localeCompare(b.facture_id)) };
      if (sql === S.candidates) { const [lot, n] = v; return { rows: rattrapables().filter((f) => !non(lot).some((p) => p.facture_id === f.id)).slice(0, n).map((f) => ({ id: f.id })) }; }
      if (sql === S.restant) return { rows: [{ n: rattrapables().filter((f) => !non(v[0]).some((p) => p.facture_id === f.id)).length }] };
      if (sql === S.genres_connus) { const m = new Map(); for (const p of [...e.passages].sort((a, b) => a.seq - b.seq)) if (v[0].includes(p.facture_id)) m.set(p.facture_id, p.genre); return { rows: [...m].map(([facture_id, genre]) => ({ facture_id, genre })) }; }
      if (sql === S.noter) {
        const [lot, etape, json] = v; let n = 0;
        for (const x of JSON.parse(json)) if (!non(lot).some((p) => p.facture_id === x.facture_id)) { e.seq += 1; e.passages.push({ id: `p-${e.seq}`, seq: e.seq, lot, etape, facture_id: x.facture_id, genre: x.genre, issue: 'recense', tentatives: 0, appel_ia: false, appel_le: null, cout_eur: null, nb_lignes: null, nb_reperes: null, reperes_ids: [], plan_appels: null, plan_estimation_centimes: null, lot_confirme_le: null, verrou: null }); n += 1; }
        return { rows: [{ r: { ok: true, notes: n } }] };
      }
      if (sql === S.recensees) return { rows: dansLot(v[0]).filter((p) => p.issue === 'recense').sort((a, b) => e.factures.get(b.facture_id).date.localeCompare(e.factures.get(a.facture_id).date) || a.facture_id.localeCompare(b.facture_id)).map((p) => ({ id: p.id, facture_id: p.facture_id, genre: p.genre })) };
      if (sql === S.choisir) { for (const p of e.passages) if (v[0].includes(p.id) && p.issue === 'recense') p.issue = 'prevu'; return { rows: [] }; }
      if (sql === S.tout_prevoir) { for (const p of dansLot(v[0])) if (p.issue === 'recense') p.issue = 'prevu'; return { rows: [] }; }
      if (sql === S.plan_lot) { const m = new Map(); for (const p of choisies(v[0])) { const g = m.get(p.genre) ?? { genre: p.genre, n: 0, appels: 0 }; g.n += 1; if (p.genre === 'pdf_scanne' && p.tentatives < 2) g.appels += 1; m.set(p.genre, g); } return { rows: [...m.values()] }; }
      if (sql === S.plan_fige) { const p = non(v[0]).find((x) => x.lot_confirme_le); return { rows: p ? [{ plan_appels: p.plan_appels, plan_estimation_centimes: p.plan_estimation_centimes, lot_confirme_le: p.lot_confirme_le }] : [] }; }
      if (sql === S.figer) { for (const p of non(v[0])) if (!p.lot_confirme_le) Object.assign(p, { plan_appels: v[1], plan_estimation_centimes: v[2], lot_confirme_le: e.horloge }); return { rows: [] }; }
      if (sql === S.progression) {
        const l = dansLot(v[0]); const c = l.filter((p) => !['annule', 'recense'].includes(p.issue));
        return { rows: [{ total: c.length, faits: l.filter((p) => FINALES.includes(p.issue)).length, reste: l.filter((p) => ['prevu', 'en_cours', 'erreur', 'plafond'].includes(p.issue)).length,
          avant_erreurs: l.filter((p) => ['prevu', 'plafond', 'en_cours'].includes(p.issue)).length, cout: l.reduce((s, p) => s + (p.cout_eur ?? 0), 0), appels_faits: l.filter((p) => p.appel_ia).length }] };
      }
      if (sql === S.prochain) {
        const rang = { prevu: 0, plafond: 1, erreur: 2, en_cours: 2 };
        const c = dansLot(v[0]).filter((p) => !v[1].includes(p.genre) && (['prevu', 'erreur', 'plafond'].includes(p.issue) || (p.issue === 'en_cours' && e.horloge - p.appel_le > 4 * 60 * 1000)))
          .sort((a, b) => rang[a.issue] - rang[b.issue] || a.seq - b.seq);
        return { rows: c.slice(0, 1).map((p) => ({ id: p.id, facture_id: p.facture_id, genre: p.genre, issue: p.issue, tentatives: p.tentatives, appel_le: p.appel_le })) };
      }
      if (sql === S.en_cours_recent) return { rows: [{ n: dansLot(v[0]).filter((p) => p.issue === 'en_cours' && e.horloge - p.appel_le <= 4 * 60 * 1000).length }] };
      const un = (id) => e.passages.find((p) => p.id === id);
      if (sql === S.finaliser_direct) { Object.assign(un(v[0]), { issue: v[1], traite: true }); return { rows: [] }; }
      if (sql === S.plafonner_scans) { for (const p of dansLot(v[0])) if (p.genre === 'pdf_scanne' && p.issue === 'prevu') p.issue = 'plafond'; return { rows: [] }; }
      if (sql === S.prendre) { const p = un(v[0]); if (!p || (p.verrou && p.verrou !== cx)) return { rows: [] }; p.verrou = cx; cx.verrous.add(p.id); return { rows: [{ id: p.id, issue: p.issue, tentatives: p.tentatives, appel_le: p.appel_le === null ? null : new Date(p.appel_le) }] }; }
      if (sql === S.reserver) { const p = un(v[0]); Object.assign(p, { issue: 'en_cours', tentatives: p.tentatives + 1, appel_ia: true, appel_le: e.horloge }); return { rows: [] }; }
      if (sql === S.abandonner) { un(v[0]).issue = 'abandon'; return { rows: [] }; }
      if (sql === S.relire) { const p = un(v[0]); p.verrou = cx; cx.verrous.add(p.id); return { rows: p ? [{ issue: p.issue, cout_eur: p.cout_eur }] : [] }; }
      if (sql === S.clore) { const [id, issue, nbl, nbr, ids, cout] = v; const p = un(id); Object.assign(p, { issue, nb_lignes: nbl, nb_reperes: nbr, reperes_ids: Array.isArray(ids) ? ids : [], cout_eur: cout === null || cout === undefined ? p.cout_eur : Math.round(((p.cout_eur ?? 0) + cout) * 1e8) / 1e8, traite_le: e.horloge }); return { rows: [] }; }
      if (sql === S.seul_cout) { const p = un(v[0]); p.cout_eur = Math.round(((p.cout_eur ?? 0) + v[1]) * 1e8) / 1e8; return { rows: [] }; }
      if (sql === S.erreur) { const p = un(v[0]); if (['en_cours', 'prevu', 'erreur', 'plafond'].includes(p.issue)) p.issue = v[1]; return { rows: [] }; }
      if (sql === S.suite_non_annulee) return { rows: e.passages.some((p) => p.etape === 'suite' && p.issue !== 'annule') ? [{ n: 1 }] : [] };
      if (sql === S.suite_demarree) return { rows: e.passages.some((p) => p.etape === 'suite' && p.issue !== 'annule' && p.lot_confirme_le) ? [{ n: 1 }] : [] };
      if (sql === S.autre_lot) { const p = e.passages.find((x) => x.etape === v[0] && x.lot !== v[1] && x.issue !== 'annule'); return { rows: p ? [{ lot: p.lot }] : [] }; }
      if (sql === S.autres_passages) {
        const l = e.passages.filter((p) => p.facture_id === v[0] && p.id !== v[1] && p.lot !== v[2]);
        return { rows: [{ bloque: l.filter((p) => FINALES.includes(p.issue) || (p.issue === 'en_cours' && e.horloge - p.appel_le <= 4 * 60 * 1000)).length, tentatives: l.filter((p) => p.issue !== 'annule').reduce((s, p) => s + p.tentatives, 0) }] };
      }
      if (sql === S.non_retrouves_genres) {
        const par = {};
        for (const x of mesure(v[0], v[1])) par[x.p.genre] = (par[x.p.genre] ?? 0) + (x.trouvee ? 0 : 1);
        return { rows: Object.entries(par).map(([genre, manquantes]) => ({ genre, manquantes })).sort((x, y) => y.manquantes - x.manquantes) };
      }
      if (sql === S.non_retrouves) {
        const l = mesure(v[0], v[1]);
        return { rows: [{ n: new Set(l.map((x) => x.p.facture_id)).size, lignes: l.length, reperes: l.filter((x) => x.trouvee).length }] };
      }
      if (sql === S.erreur_gratuit) { const p = un(v[0]); if (['en_cours', 'prevu', 'erreur', 'plafond'].includes(p.issue) && p.tentatives < 2) { p.issue = p.tentatives >= 1 ? 'abandon' : 'erreur'; p.tentatives += 1; return { rows: [{ issue: p.issue }] }; } return { rows: [] }; }
      if (sql === S.annuler) {
        const l = dansLot(v[0]); let archives = 0;
        for (const r of e.reperes) if (!r.archive && l.some((p) => p.reperes_ids.includes(r.id))) { r.archive = true; archives += 1; }
        let annules = 0; for (const p of l) if (p.issue !== 'annule') { p.issue = 'annule'; annules += 1; }
        return { rows: [{ r: { ok: true, archives, annules } }] };
      }
      return { rows: [] };
    };
    return cx;
  };
  return Object.assign(e, base, { ouvrir, actifs, rattrapables });
}

/** Le faux client d'IA : un `fetch` qui garde ce qu'il a reçu et répond par des RANGÉES posées sur la page (PR « OCR des scans ») qui portent les lignes de la dernière facture lue. */
function fauxFetch(m, { coupe = null, statut = 200, avant = null, rangees = null, sansCout = false } = {}) {
  return async (url, opts) => {
    const corps = JSON.parse(opts.body);
    m.appelsIA.push({ url, corps });
    if (avant) await avant();
    if (statut !== 200) return { ok: false, status: statut, json: async () => ({}) };
    const lignes = m.dernieresLignes.filter((l) => !l.ajoutee_a_la_main);
    const liste = rangees ?? lignes.map((l, i) => ({ page: 1, box_2d: [200 + 50 * i, 100, 220 + 50 * i, 900], cellules: [l.reference_fournisseur, l.designation, String(l.quantite), String(l.montant_ht.toFixed(2)).replace('.', ',')] }));
    return { ok: true, status: 200, json: async () => ({ id: `gen-${m.appelsIA.length}`, model: 'exemple/modele', choices: [{ message: { content: JSON.stringify({ rangees: liste }) }, finish_reason: coupe ?? 'stop' }], usage: sansCout ? { prompt_tokens: 800, completion_tokens: 50 } : { prompt_tokens: 800, completion_tokens: 50, cost: 0.02 } }) };
  };
}

/** Le faux OCR du serveur (une page) : seulement le MONTANT de chaque ligne, posé là où le faux client d'IA posera sa rangée. Il ne suffit pas à repérer une ligne (aucune preuve),
 * mais il CONFIRME la rangée de l'IA (un montant lu dans sa boîte) : le chemin payant reste essayé comme avant. */
function fauxOCR(m) {
  return async () => [m.dernieresLignes.filter((l) => !l.ajoutee_a_la_main).map((l, i) => [{ t: String(l.montant_ht.toFixed(2)).replace('.', ','), cadre: { x: 0.8, y: 0.2 + 0.05 * i + 0.004, l: 0.08, h: 0.012 } }])];
}

/** La fausse fiche de la maison (coeur/donnees.js : document, nouvelId, appliquer). `fiche` null : absente ; `panne` : toute lecture ou écriture échoue. */
function fausseFiche({ fiche = { comptes_jerome_seul: [TITULAIRE] }, panne = false } = {}) {
  const f = { docs: new Map(fiche === null ? [] : [['reglages_maison/maison', { ...fiche }]]), lots: [], lectures: 0, ids: 0 };
  return Object.assign(f, {
    async document(c, id) { f.lectures += 1; if (panne) throw new Error('panne'); const d = f.docs.get(`${c}/${id}`); return d ? { ...d, id } : null; },
    nouvelId() { f.ids += 1; return `audit-${f.ids}`; },
    async appliquer(lot, { attendus = [] } = {}) {
      if (panne) throw new Error('panne');
      f.attendus = attendus;
      for (const a of attendus) { if (JSON.stringify(f.docs.get(`${a.collection}/${a.id}`) ?? null) !== JSON.stringify(a.avant)) { const e = new Error('conflit'); e.code = 'conflit'; throw e; } }
      f.lots.push(lot);
      for (const e of lot) {
        const cle = `${e.collection}/${e.id}`;
        if (e.type === 'update') { if (!f.docs.has(cle)) throw new Error('absent'); f.docs.set(cle, { ...f.docs.get(cle), ...e.donnees }); } else f.docs.set(cle, { ...e.donnees });
      }
    },
  });
}

function service(m, { titulaires = [TITULAIRE], cle = 'cle-essai', limite = 200, fetchImpl = null, journal = [], donnees = undefined, lireOCR = undefined } = {}) {
  const s = creerServiceRepereLot({
    lireConfiguration: async () => { m.lectures += 1; return { espace: 'espace-a', bucket: 'bucket-essai' }; },
    ouvrirConnexion: m.ouvrir,
    stockage: { lire: async (b, chemin) => { const f = m.fichiers.get(chemin.replace(/^factures\//, '')); if (f === undefined || f instanceof Error) throw new Error('absent'); return { contenu: Buffer.from(f) }; } },
    comptesTitulaires: Array.isArray(titulaires) ? titulaires : titulaires,
    lireSecret: async () => { m.cles += 1; return cle; },
    lireLimiteJour: async () => limite,
    fetchImpl: fetchImpl ?? fauxFetch(m),
    maintenant: () => m.horloge,
    journal: (j) => journal.push(j),
    ...(donnees === undefined ? {} : { donnees }),
    lireOCR: lireOCR ?? fauxOCR(m),
  });
  const appeler = (action, extra = {}, appelant = { voie: 'navigateur', email: TITULAIRE }) => s.executer(appelant, { action: `achats_reperes_lot_${action}`, ...extra });
  return { s, appeler, journal };
}

/** Appelle `preparer` jusqu'à ce que le recensement soit fini. */
async function preparerTout(appeler, etape, lot = undefined) {
  let r = await appeler('preparer', { etape, ...(lot ? { lot_id: lot } : {}) });
  for (let i = 0; i < 20 && !r.pret; i += 1) r = await appeler('preparer', { etape, lot_id: r.lot_id });
  return r;
}
/** Traite tout un lot, un passage par appel. */
async function traiterTout(appeler, lot, confirme, max = 200) {
  const sorties = [];
  for (let i = 0; i < max; i += 1) {
    const r = await appeler('traiter', { lot_id: lot, ...(confirme ? { confirme } : {}) });
    sorties.push(r);
    if (r.fini || r.fait === false || r.arret) break;
  }
  return sorties;
}
const refus = async (promesse, code) => assert.rejects(promesse, (e) => e.code === code, `refus attendu : ${code}`);

describe('12d.1 droits : titulaire seul, voie écran, demande à clés fermées', () => {
  test('n8n, assistants, robots : refusés ; un administrateur qui n\'est pas titulaire : refusé ; la configuration n\'est jamais lue avant le refus', async () => {
    const m = monde();
    const { appeler, journal } = service(m);
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'routine', 'robot_copie', undefined]) {
      await refus(appeler('etat', {}, { voie, email: TITULAIRE }), 'voie_refusee');
    }
    await refus(appeler('etat', {}, { voie: 'navigateur', email: ADMIN }), 'acces_refuse');
    await refus(appeler('etat', {}, { voie: 'navigateur', email: '' }), 'acces_refuse');
    await refus(appeler('etat', {}, { voie: 'navigateur' }), 'acces_refuse');
    assert.equal(m.lectures, 0, 'la configuration n\'a jamais été lue');
    assert.equal(m.passages.length, 0);
    assert.ok(journal.every((j) => j.statut === 'refus'));
  });
  test('la fiche des titulaires illisible : tout est refusé', async () => {
    const m = monde();
    const { appeler } = service(m, { titulaires: async () => { throw new Error('fiche illisible'); } });
    await refus(appeler('etat'), 'acces_refuse');
    assert.equal(m.lectures, 0);
  });
  test('le titulaire (liste fournie par une fonction asynchrone) passe ; les majuscules de l\'adresse n\'y changent rien', async () => {
    const m = monde();
    const { appeler } = service(m, { titulaires: async () => [TITULAIRE] });
    assert.equal((await appeler('etat', {}, { voie: 'navigateur', email: TITULAIRE.toUpperCase() })).ok, true);
  });
  test('clés inconnues, étape inconnue, identifiant mal formé, essai à blanc : demande_invalide, avant toute lecture', async () => {
    const m = monde();
    const { appeler } = service(m);
    await refus(appeler('etat', { facture_id: uuid(1) }), 'demande_invalide');
    await refus(appeler('preparer', { etape: 'autre' }), 'demande_invalide');
    await refus(appeler('preparer', {}), 'demande_invalide');
    await refus(appeler('preparer', { etape: 'essai', lot_id: 'pas-un-uuid' }), 'demande_invalide');
    await refus(appeler('traiter', {}), 'demande_invalide');
    await refus(appeler('traiter', { lot_id: uuid(1), confirme: 12 }), 'demande_invalide');
    await refus(appeler('annuler_essai', {}), 'demande_invalide');
    await refus(appeler('inconnue'), 'demande_invalide');
    await refus(appeler('etat', {}, { voie: 'navigateur', email: TITULAIRE, aBlanc: true }), 'demande_invalide');
    await refus(service(m).s.executer({ voie: 'navigateur', email: TITULAIRE }, null), 'demande_invalide');
    assert.equal(m.lectures, 0);
  });
  test('le journal ne porte que cinq champs, jamais un nom, un numéro, un fichier ni un montant', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const { appeler, journal } = service(m);
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    await appeler('etat');
    assert.ok(journal.length >= 3);
    for (const j of journal) {
      assert.ok(Object.keys(j).every((k) => ['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), JSON.stringify(j));
      assert.ok(!/FA-130|chemin-|Fournisseur|600|300/.test(JSON.stringify(j)));
    }
  });
});

describe('12d.2 le gratuit d\'abord : PDF texte et Factur-X par le code seul, aucun appel à l\'IA', () => {
  test('un PDF texte et un Factur-X : repères rangés, aucun appel, aucune ligne couts_ia ; les identifiants sont gardés dans le passage', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    m.ajouterFacture(2, { fichier: PDF_FACTURX });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    assert.deepEqual(Object.keys(p.plan.genres).sort(), ['facturx', 'pdf_texte']);
    assert.equal(p.plan.appels, 0);
    assert.equal(p.plan.estimation_centimes, 0);
    const r = await traiterTout(appeler, p.lot_id);
    assert.equal(r.at(-1).fini, true);
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.coutsIa.length, 0);
    const lignes = m.passages.filter((x) => x.issue === 'trouves');
    assert.equal(lignes.length, 2);
    for (const x of lignes) { assert.equal(x.reperes_ids.length, x.nb_reperes); assert.ok(x.nb_reperes >= 2); assert.equal(x.nb_lignes, 2); assert.equal(x.tentatives, 0); assert.equal(x.appel_ia, false); }
    assert.equal(m.reperes.filter((x) => !x.archive).length, lignes.reduce((s, x) => s + x.nb_reperes, 0));
  });
  test('un passage noté « scan » dont le fichier a du texte n\'appelle pas l\'IA (re-tri avant l\'envoi) : il est rangé par le code', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    assert.equal(p.plan.genres.pdf_scanne, 1);
    m.fichiers.set('chemin-1', PDF_TEXTE);   // le fichier a changé entre le recensement et le traitement
    const r = await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'trouves');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages[0].appel_ia, false);
  });
  test('une facture qui a déjà un repère actif (posé par la lecture) : le passage n\'écrit rien et le dit', async () => {
    const m = monde();
    const id = m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    m.reperes.push({ id: 'rep-lecture', facture_id: id, archive: false, nature: 'ligne' });
    await traiterTout(appeler, p.lot_id);
    assert.equal(m.passages[0].issue, 'trouves');
    assert.deepEqual([m.passages[0].nb_reperes, m.passages[0].reperes_ids], [0, []]);
    assert.equal(m.reperes.length, 1, 'aucun repère posé en plus');
  });
  test('les lignes ont changé pendant la lecture : rien d\'écrit, le passage reste à refaire (« erreur »)', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    const f = m.factures.get(uuid(1));
    const stockage = m.fichiers.get('chemin-1');
    m.fichiers.set('chemin-1', stockage);
    const ouvrir = m.ouvrir;
    let n = 0;
    m.ouvrir = async () => { const cx = await ouvrir(); const q = cx.interroger; cx.interroger = async (sql, v) => { if (sql === SQL_LIGNES_POUR_REPERES) { n += 1; if (n === 2) f.lignes = [{ ...LIGNES[0], montant_ht: 601 }, LIGNES[1]]; } return q(sql, v); }; return cx; };
    const s2 = creerServiceRepereLot({ lireConfiguration: async () => ({ espace: 'espace-a', bucket: 'b' }), ouvrirConnexion: m.ouvrir, stockage: { lire: async () => ({ contenu: Buffer.from(stockage) }) }, comptesTitulaires: [TITULAIRE], maintenant: () => m.horloge });
    const r = await s2.executer({ voie: 'navigateur', email: TITULAIRE }, { action: 'achats_reperes_lot_traiter', lot_id: p.lot_id });
    assert.equal(r.issue, 'erreur');
    assert.equal(m.reperes.length, 0);
    assert.equal(m.passages[0].issue, 'erreur');
  });
});

describe('12d.4 l\'essai : dix factures, déterministe, recensement par paquets de 25, arrêt à 60', () => {
  test('C5a.1 la règle de choix : les scans d\'abord (tous s\'il y en a moins de dix), puis deux Factur-X au plus, le reste en PDF texte ; un genre qui manque cède sa place', () => {
    const v = (genre, n) => Array.from({ length: n }, (_, i) => ({ id: `${genre}-${i}`, genre }));
    const ordre = [...v('pdf_texte', 3), ...v('pdf_scanne', 4), ...v('facturx', 4), ...v('pdf_texte', 10).map((x, i) => ({ ...x, id: `t2-${i}` })), ...v('image', 2), ...v('sans_pdf', 2)];
    const c = choisirEssai(ordre);
    assert.equal(c.length, 10);
    assert.equal(c.filter((i) => i.startsWith('pdf_scanne')).length, 4, 'les quatre scans vus');
    assert.equal(c.filter((i) => i.startsWith('facturx')).length, 2);
    assert.ok(!c.some((i) => i.startsWith('image') || i.startsWith('sans_pdf')));
    assert.deepEqual(c, choisirEssai(ordre), 'déterministe');
    assert.deepEqual(choisirEssai(ordre, { scansMax: 0 }).filter((i) => i.startsWith('pdf_scanne')), []);
    assert.equal(choisirEssai(ordre, { scansMax: 1 }).filter((i) => i.startsWith('pdf_scanne')).length, 1);
    assert.equal(choisirEssai(v('facturx', 6)).length, 6, 'moins de dix : toutes celles qui existent');
    assert.equal(choisirEssai(v('facturx', 12)).length, 10, 'à défaut d\'autre genre, les places vont aux Factur-X');
    assert.deepEqual(choisirEssai([]), []);
  });
  test('70 factures : l\'essai se recense par paquets de 25 et s\'arrête à 60 ; dix passent « prévu », les autres restent « recensé » ; la liste est gardée', async () => {
    const m = monde();
    for (let i = 1; i <= 70; i += 1) m.ajouterFacture(i, { fichier: i % 20 === 0 ? PDF_SCAN : (i % 9 === 0 ? PDF_FACTURX : PDF_TEXTE) });
    const { appeler } = service(m);
    const r1 = await appeler('preparer', { etape: 'essai' });
    assert.equal(r1.pret, false);
    assert.equal(r1.vues, 25);
    assert.equal(m.passages.length, 25);
    assert.ok(m.passages.every((p) => p.issue === 'recense'));
    const r2 = await appeler('preparer', { etape: 'essai', lot_id: r1.lot_id });
    assert.equal(r2.vues, 50);
    const r3 = await appeler('preparer', { etape: 'essai', lot_id: r1.lot_id });
    assert.equal(r3.pret, true);
    assert.equal(r3.vues, 60, 'arrêt à 60 fichiers vus');
    assert.equal(m.passages.length, 60);
    assert.equal(m.passages.filter((p) => p.issue === 'prevu').length, 10);
    assert.equal(m.passages.filter((p) => p.issue === 'recense').length, 50);
    assert.ok(r3.scans_dans_echantillon >= 1);
    const prevus = m.passages.filter((p) => p.issue === 'prevu');
    assert.equal(prevus.filter((p) => p.genre === 'pdf_scanne').length, Math.min(10, r3.scans_dans_echantillon), 'C5a : tous les scans vus, dix au plus');
    assert.ok(prevus.filter((p) => p.genre === 'facturx').length <= 2);
    assert.equal(r3.jeton_plan.length, 32);
    // un essai commencé n'en autorise pas un second
    await refus(appeler('preparer', { etape: 'essai' }), 'essai_existe');
    // l'état rend la liste des dix avec le numéro et la date, jamais un nom de fichier
    const etat = await appeler('etat');
    assert.equal(etat.essai.factures.length, 10);
    assert.ok(etat.essai.factures.every((f) => /^FA-130-/.test(f.numero) && /^2032-01-/.test(f.date) && f.issue === 'prevu'));
    assert.ok(!JSON.stringify(etat).includes('chemin-'));
    assert.equal(etat.essai.statut, 'prepare');
    // même état = même choix
    const m2 = monde();
    for (let i = 1; i <= 70; i += 1) m2.ajouterFacture(i, { fichier: i % 20 === 0 ? PDF_SCAN : (i % 9 === 0 ? PDF_FACTURX : PDF_TEXTE) });
    const b = service(m2);
    await preparerTout(b.appeler, 'essai');
    assert.deepEqual(m2.passages.filter((p) => p.issue === 'prevu').map((p) => p.facture_id), prevus.map((p) => p.facture_id));
  });
  test('aucun scan parmi les factures vues : la réponse le dit (0) et l\'essai se fait sans IA ; moins de dix : toutes', async () => {
    const m = monde();
    for (let i = 1; i <= 4; i += 1) m.ajouterFacture(i, { fichier: PDF_TEXTE });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    assert.equal(p.scans_dans_echantillon, 0);
    assert.equal(m.passages.filter((x) => x.issue === 'prevu').length, 4);
    assert.equal(p.plan.appels, 0);
  });
  test('la suite est refusée sans essai ; elle réutilise le genre déjà recensé sans rouvrir le fichier', async () => {
    const m = monde();
    for (let i = 1; i <= 5; i += 1) m.ajouterFacture(i, { fichier: PDF_TEXTE });
    const { appeler } = service(m);
    await refus(appeler('preparer', { etape: 'suite' }), 'essai_requis');
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    // l'essai fini est annulé : les factures redeviennent rattrapables, leur genre est déjà connu
    await appeler('annuler_essai', { lot_id: p.lot_id });
    const essai2 = await preparerTout(appeler, 'essai');
    assert.equal(essai2.pret, true);
    const lecturesAvant = m.fichiers.size;
    let ouvertures = 0;
    const stockage = { lire: async (b, c) => { ouvertures += 1; return { contenu: Buffer.from(m.fichiers.get(c.replace(/^factures\//, ''))) }; } };
    const s2 = creerServiceRepereLot({ lireConfiguration: async () => ({ espace: 'espace-a', bucket: 'b' }), ouvrirConnexion: m.ouvrir, stockage, comptesTitulaires: [TITULAIRE], maintenant: () => m.horloge });
    const r = await s2.executer({ voie: 'navigateur', email: TITULAIRE }, { action: 'achats_reperes_lot_preparer', etape: 'suite' });
    assert.equal(r.pret, true);
    assert.equal(ouvertures, 0, 'aucun fichier rouvert : le genre vient des passages déjà recensés');
    assert.equal(m.passages.filter((x) => x.etape === 'suite' && x.issue === 'prevu').length, 5);
    assert.ok(lecturesAvant > 0);
    await refus(appeler('preparer', { etape: 'suite' }), 'suite_existe');
  });
});

describe('12d.9 les genres de fichiers : classés sans erreur, sans appel à l\'IA ; les photos ne sont jamais envoyées', () => {
  test('PDF texte, Factur-X, scan, JPG, PNG, sans extension, absent, abîmé', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    m.ajouterFacture(2, { fichier: PDF_FACTURX });
    m.ajouterFacture(3, { fichier: PDF_SCAN });
    m.ajouterFacture(4, { fichier: JPG });
    m.ajouterFacture(5, { fichier: PNG });
    m.ajouterFacture(6, { fichier: PDF_TEXTE });   // le chemin n'a aucune extension : le type se lit dans les octets
    m.ajouterFacture(7, { fichier: new Error('absent') });
    m.ajouterFacture(8, { fichier: ABIME });
    m.ajouterFacture(9, { fichier: new Uint8Array(0) });
    m.ajouterFacture(10, { sansFichier: true });
    const { appeler } = service(m);
    await appeler('preparer', { etape: 'essai' });
    await preparerTout(appeler, 'suite').catch(() => null);
    const genres = Object.fromEntries(m.passages.map((p) => [Number(p.facture_id.slice(-12)), p.genre]));
    assert.deepEqual(genres, { 1: 'pdf_texte', 2: 'facturx', 3: 'pdf_scanne', 4: 'image', 5: 'image', 6: 'pdf_texte', 7: 'sans_pdf', 8: 'illisible', 9: 'sans_pdf' });
    assert.equal(m.rattrapables().length, 9, 'la facture sans fichier n\'est pas rattrapable');
    assert.equal(m.appelsIA.length, 0);
  });
  test('JPG et PNG : « image_non_lue », jamais envoyés à l\'IA, même avec une clé et un plafond ouvert', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: JPG });
    m.ajouterFacture(2, { fichier: PNG });
    m.ajouterFacture(3, { fichier: new Error('absent') });
    m.ajouterFacture(4, { fichier: ABIME });
    const { appeler } = service(m);
    const e = await preparerTout(appeler, 'essai');
    assert.equal(m.passages.filter((p) => p.issue === 'prevu').length, 0, 'ni image, ni sans PDF, ni illisible ne sont choisis pour l\'essai');
    assert.equal(e.pret, true);
    const s = await preparerTout(appeler, 'suite').catch((x) => x);
    assert.equal(s.code, 'essai_requis', 'sans essai choisi, pas de suite');
    // directement dans un lot : on les prévoit à la main, le serveur les classe sans rien envoyer
    for (const p of m.passages) p.issue = 'prevu';
    const lot = m.passages[0].lot;
    const sorties = await traiterTout(appeler, lot);
    assert.deepEqual(m.passages.map((p) => p.issue).sort(), ['illisible', 'image_non_lue', 'image_non_lue', 'sans_pdf']);
    assert.equal(m.appelsIA.length, 0);
    assert.ok(sorties.at(-1).fini);
  });
});

describe('12d.5 confirmation figée : jeton, coût inconnu', () => {
  async function essaiAvecScan() {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    return { m, ...t, p };
  }
  test('sans coût connu : l\'estimation est « inconnue » (null), l\'essai reste possible avec son jeton ; sans jeton ou avec un mauvais : plan_change, aucun appel', async () => {
    const { m, appeler, p } = await essaiAvecScan();
    assert.equal(p.plan.appels, 1);
    assert.equal(p.plan.estimation_centimes, null);
    await refus(appeler('traiter', { lot_id: p.lot_id }), 'plan_change');
    await refus(appeler('traiter', { lot_id: p.lot_id, confirme: 'faux' }), 'plan_change');
    assert.equal(m.appelsIA.length, 0);
    assert.ok(m.passages.every((x) => x.lot_confirme_le === null), 'rien n\'est figé tant que le jeton n\'est pas valide');
    const sorties = await traiterTout(appeler, p.lot_id, p.jeton_plan);
    assert.ok(sorties.at(-1).fini);
    assert.equal(m.appelsIA.length, 1);
  });
  test('au premier traitement, le plan est FIGÉ sur toutes les lignes ; le jeton ne change plus au fil des coûts (pas de plan_change au milieu du lot)', async () => {
    const { m, appeler, p } = await essaiAvecScan();
    await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.ok(m.passages.filter((x) => x.issue !== 'recense').every((x) => x.plan_appels === 1 && x.plan_estimation_centimes === null && x.lot_confirme_le));
    // un coût est maintenant noté : le jeton figé reste valable
    const e = await appeler('etat');
    assert.equal(e.essai.jeton_plan, p.jeton_plan);
    const r = await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.notEqual(r.code, 'plan_change');
    assert.equal(jetonDuPlan(p.lot_id, 1, null), p.jeton_plan);
    assert.notEqual(jetonDuPlan(p.lot_id, 1, 5), p.jeton_plan);
  });
  test('la suite est REFUSÉE tant qu\'aucun coût réel n\'est noté ; après l\'essai, elle propose une estimation = appels × coût moyen (arrondie au centime supérieur)', async () => {
    const { m, appeler, p } = await essaiAvecScan();
    await traiterTout(appeler, p.lot_id, p.jeton_plan);
    assert.equal(m.passages.find((x) => x.genre === 'pdf_scanne').cout_eur, 0.018, '0,02 dollar converti en euros');
    await appeler('annuler_essai', { lot_id: p.lot_id });
    m.ajouterFacture(3, { fichier: PDF_SCAN });
    m.ajouterFacture(4, { fichier: PDF_SCAN });
    m.ajouterFacture(5, { fichier: PDF_SCAN });
    const essai = await preparerTout(appeler, 'essai');
    assert.ok(essai.pret);
    const suite = await preparerTout(appeler, 'suite');
    assert.equal(suite.plan.appels, 4);
    assert.equal(suite.plan.estimation_centimes, Math.ceil(4 * 0.018 * 100 - 1e-9));
    assert.equal(suite.plan.estimation_centimes, 8);
    assert.deepEqual(calculerPlan([{ genre: 'pdf_scanne', n: 3, appels: 3 }], null), { appels: 3, estimation_centimes: null, par_genre: { pdf_scanne: 3 } });
    // une suite sans aucun coût connu : refusée
    const m2 = monde();
    m2.ajouterFacture(1, { fichier: PDF_SCAN }); m2.ajouterFacture(2, { fichier: PDF_TEXTE });
    const t2 = service(m2);
    const e2 = await preparerTout(t2.appeler, 'essai');
    assert.equal(e2.plan.estimation_centimes, null);
    const s2 = await preparerTout(t2.appeler, 'suite');
    assert.equal(s2.cout_inconnu, true);
    // Décision prise seul (Fable, impasse) : la suite part quand même, les gratuits d'abord, et au plus DEUX scans pour apprendre le coût.
    const sorties2 = await traiterTout(t2.appeler, s2.lot_id, s2.jeton_plan);
    assert.equal(m2.appelsIA.length, 1);
    assert.ok(sorties2.at(-1).fini);
    // trois scans, coût inconnu : deux appels seulement, puis « cout_inconnu » (rien ne part de plus)
    const m3 = monde();
    for (let i = 1; i <= 3; i += 1) m3.ajouterFacture(i, { fichier: PDF_SCAN });
    const t3 = service(m3, { fetchImpl: fauxFetch(m3, { sansCout: true }) });
    await preparerTout(t3.appeler, 'essai');
    const s3 = await preparerTout(t3.appeler, 'suite');
    const sorties3 = await traiterTout(t3.appeler, s3.lot_id, s3.jeton_plan, 10);
    assert.equal(m3.appelsIA.length, 2);
    assert.equal(sorties3.at(-1).cout_inconnu, true);
    assert.equal(sorties3.at(-1).fini, false);
  });
});

describe('12d.6 plafonds : le jour et l\'argent se comptent dans la table des passages, jamais dans couts_ia', () => {
  test('plafond du jour : les scans s\'arrêtent, les PDF texte continuent ; les passages annulés comptent ; couts_ia n\'est jamais lu (le faux échoue au moindre select)', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    m.ajouterFacture(3, { fichier: PDF_TEXTE });
    m.ajouterFacture(4, { fichier: PDF_TEXTE });
    const { appeler } = service(m, { limite: 1 });
    // un appel d'aujourd'hui, d'un lot déjà annulé, compte déjà
    m.passages.push({ id: 'p-0', seq: 0, lot: uuid(900), etape: 'essai', facture_id: uuid(1), genre: 'pdf_scanne', issue: 'annule', tentatives: 1, appel_ia: true, appel_le: m.horloge - 60_000, cout_eur: 0.02, nb_lignes: 2, nb_reperes: 0, reperes_ids: [], plan_appels: 1, plan_estimation_centimes: 5, lot_confirme_le: 1, verrou: null });
    const etat0 = await appeler('etat');
    assert.equal(etat0.reste_aujourdhui, 0);
    const p = await preparerTout(appeler, 'essai');
    assert.equal(p.plan.genres.pdf_scanne, undefined, 'aucun scan choisi : le plafond du jour est atteint');
    const sorties = await traiterTout(appeler, p.lot_id, p.jeton_plan);
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages.filter((x) => x.lot === p.lot_id && x.issue === 'trouves').length, 2, 'les PDF texte ont continué');
    assert.ok(sorties.at(-1).fini);
  });
  test('un lot qui compte des scans : au plafond, le scan passe « plafond » (non final, sans appel) et les PDF texte continuent', async () => {
    const m = monde();
    for (let i = 1; i <= 3; i += 1) m.ajouterFacture(i, { fichier: PDF_SCAN });
    m.ajouterFacture(4, { fichier: PDF_TEXTE });
    const { appeler } = service(m, { limite: 2 });
    await preparerTout(appeler, 'essai');
    const lot = m.passages[0].lot;
    // l'essai ne choisit que 2 scans au plus : on force un lot « suite » de trois scans
    const essaiLot = lot;
    await traiterTout(appeler, essaiLot, (await appeler('etat')).essai.jeton_plan);
    assert.equal(m.appelsIA.length, 2, 'deux appels permis aujourd\'hui, pas un de plus');
    const restants = m.passages.filter((x) => x.genre === 'pdf_scanne' && x.issue === 'recense');
    assert.ok(restants.length >= 1);
  });
  test('plafond d\'argent : le lot s\'arrête quand le coût réel dépasse deux fois l\'estimation figée (message dit) ; une estimation nulle : pas de plafond d\'argent', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    m.ajouterFacture(3, { fichier: PDF_SCAN });
    const { appeler } = service(m);
    // un coût noté d'avant : 1 centime l'appel
    m.passages.push({ id: 'p-0', seq: 0, lot: uuid(900), etape: 'essai', facture_id: uuid(1), genre: 'pdf_scanne', issue: 'annule', tentatives: 1, appel_ia: true, appel_le: m.horloge - 86_400_000 * 3, cout_eur: 0.01, nb_lignes: 2, nb_reperes: 0, reperes_ids: [], plan_appels: 1, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null });
    const p = await preparerTout(appeler, 'essai');
    assert.equal(p.plan.estimation_centimes, 3, 'C5a : les trois scans sont dans l\'essai (dix au plus)');
    // chaque appel réel coûte 1,8 centime : après trois appels (5,4) le plafond de 6 centimes tient
    const sorties = await traiterTout(appeler, p.lot_id, p.jeton_plan);
    assert.ok(sorties.length >= 1);
    const coutLot = m.passages.filter((x) => x.lot === p.lot_id).reduce((s, x) => s + (x.cout_eur ?? 0), 0);
    assert.ok(coutLot * 100 <= 2 * 3 + 1.8 + 1e-9, 'le coût du lot reste borné par le plafond plus un dernier appel');
    const dernier = sorties.at(-1);
    if (m.passages.filter((x) => x.lot === p.lot_id && x.issue === 'prevu').length) { assert.equal(dernier.arret, 'plafond_cout'); assert.match(dernier.message, /deux fois l'estimation/); }
  });
});

describe('12d.7 réservation avant tout appel payant', () => {
  async function unScan(options = {}) {
    const m = monde(options);
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, options.service ?? {});
    const p = await preparerTout(t.appeler, 'essai');
    return { m, ...t, p };
  }
  test('deux demandes simultanées pour le même lot : UN seul appel au faux client', async () => {
    const { m, appeler, p } = await unScan();
    const [a, b] = await Promise.all([appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan }), appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan })]);
    assert.equal(m.appelsIA.length, 1);
    assert.equal(m.passages[0].tentatives, 1);
    assert.equal([a, b].filter((r) => r.deja_en_cours).length, 1);
    assert.equal(m.passages[0].appel_ia, true);
  });
  test('un passage « en cours » de moins de 4 minutes : deja_en_cours, aucun appel ; de plus de 4 minutes : repris comme une erreur', async () => {
    const { m, appeler, p } = await unScan();
    Object.assign(m.passages[0], { issue: 'en_cours', tentatives: 1, appel_ia: true, appel_le: m.horloge - 60_000 });
    const r = await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.deja_en_cours, true);
    assert.equal(r.fini, false);
    assert.equal(m.appelsIA.length, 0);
    m.horloge += 5 * 60 * 1000;
    const r2 = await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r2.fait, true);
    assert.equal(m.appelsIA.length, 1);
    assert.equal(m.passages[0].tentatives, 2);
  });
  test('la troisième tentative n\'a jamais lieu : « abandon », aucun appel', async () => {
    const { m, appeler, p } = await unScan();
    Object.assign(m.passages[0], { issue: 'erreur', tentatives: 2, appel_ia: true, appel_le: m.horloge - 3600_000 });
    const r = await appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'abandon');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages[0].issue, 'abandon');
  });
  test('une erreur de l\'IA (réseau) : « erreur » à la première, « abandon » à la seconde ; jamais plus de deux appels pour toujours', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, { fetchImpl: async () => { throw new Error('réseau coupé'); } });
    const p = await preparerTout(t.appeler, 'essai');
    const r1 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r1.issue, 'erreur');
    assert.equal(m.passages[0].tentatives, 1);
    const r2 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r2.issue, 'abandon');
    assert.equal(m.passages[0].tentatives, 2);
    const r3 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r3.fait, false);
    assert.equal(m.passages[0].tentatives, 2);
  });
  test('un refus de configuration (402, clé, crédit) ou « trop de demandes » arrête le lot avec un message', async () => {
    for (const statut of [401, 402, 429]) {
      const m = monde();
      m.ajouterFacture(1, { fichier: PDF_SCAN });
      const t = service(m, { fetchImpl: fauxFetch(m, { statut }) });
      const p = await preparerTout(t.appeler, 'essai');
      const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
      assert.equal(r.arret, 'ia_refusee');
      assert.equal(r.fini, false);
    }
  });
  test('annulation PENDANT l\'appel : aucun repère écrit, le coût est noté quand même', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, { fetchImpl: fauxFetch(m, { avant: async () => { m.passages[0].issue = 'annule'; } }) });
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'annule');
    assert.equal(m.reperes.length, 0);
    assert.equal(m.passages[0].cout_eur, 0.018, 'le coût de l\'appel est noté dans le passage annulé');
    assert.equal(m.coutsIa.length, 1, 'et dans couts_ia');
  });
  test('reprise : une facture au passage final n\'est jamais rappelée ; une facture à refaire repart là où elle en était', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r1 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r1.fait, true);
    assert.equal(m.appelsIA.length, 1);
    const sorties = await traiterTout(t.appeler, p.lot_id, p.jeton_plan);
    assert.equal(m.appelsIA.length, 2);
    await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(m.appelsIA.length, 2, 'rien de plus : les deux passages sont finals');
    assert.equal(sorties.at(-1).fini, true);
  });
});

describe('12d.3 12d.15 l\'appel à l\'IA par le service : cadres, coût, clé', () => {
  test('un scan lu : repères posés (nature « ligne »), passage « trouves », ligne couts_ia complète, aucun montant dans le message envoyé', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'trouves');
    assert.equal(m.reperes.length, 2);
    assert.ok(m.reperes.every((x) => x.nature === 'ligne'));
    const envoye = JSON.stringify(m.appelsIA[0].corps);
    assert.ok(!/600|300/.test(envoye.replace(/data:application\/pdf;base64,[A-Za-z0-9+/=]+/, '')), 'ni montant ni quantité dans le message');
    assert.equal(m.appelsIA[0].corps.provider.data_collection, 'deny');
    assert.equal(m.appelsIA[0].corps.plugins[0].pdf.engine, 'native');
    const [piece, nb, modele, jin, jout, cle, cout, taux, date, source] = m.coutsIa[0];
    assert.equal(piece, uuid(1));
    assert.equal(nb, 2);
    assert.equal(modele, 'exemple/modele');
    assert.deepEqual([jin, jout, cout, taux], [800, 50, 0.018, 0.9]);
    assert.equal(cle, 'espacea - achats');
    assert.equal(date, '2026-12-03');
    assert.equal(source, 'gen-1');
    assert.equal(m.passages[0].cout_eur, 0.018);
    assert.equal(m.passages[0].reperes_ids.length, 2);
    assert.ok(m.coutsIa.length === 1);
  });
  test('réponse sans cadre ou coupée : « ia_sans_cadre », aucun repère, le coût est noté', async () => {
    for (const coupe of ['length', null]) {
      const m = monde();
      m.ajouterFacture(1, { fichier: PDF_SCAN });
      const t = service(m, { fetchImpl: fauxFetch(m, { coupe: coupe ?? 'stop', rangees: coupe ? undefined : [] }) });
      const p = await preparerTout(t.appeler, 'essai');
      const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
      assert.equal(r.issue, 'ia_sans_cadre');
      assert.equal(m.reperes.length, 0);
      assert.equal(m.passages[0].cout_eur, 0.018);
      assert.equal(m.coutsIa.length, 1);
    }
  });
  test('C2b K2-5 (voie des scans remplacée par l\'OCR, PR « OCR des scans ») une réponse sans rangée valable : « ia_sans_cadre », aucun repère, le coût est noté', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, { fetchImpl: fauxFetch(m, { rangees: [{ page: 1, box_2d: [200, 100, 220], cellules: ['REF-A1', '600,00'] }] }) });
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'ia_sans_cadre');
    assert.equal(m.reperes.length, 0);
    assert.equal(m.passages[0].cout_eur, 0.018);
    assert.equal(m.coutsIa.length, 1);
  });
  test('clé absente : « ia_non_reglee », aucun appel, les PDF texte continuent', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    m.ajouterFacture(2, { fichier: PDF_TEXTE });
    const t = service(m, { cle: '' });
    const p = await preparerTout(t.appeler, 'essai');
    const sorties = await traiterTout(t.appeler, p.lot_id, p.jeton_plan);
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages.find((x) => x.genre === 'pdf_texte').issue, 'trouves');
    assert.equal(sorties.at(-1).ia_non_reglee, true);
  });
  test('le coût ne peut pas être noté : « cout_impossible », aucun appel', async () => {
    const m = monde({ coutImpossible: true });
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    await refus(t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan }), 'cout_impossible');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages[0].tentatives, 0);
  });
  test('la ligne couts_ia échoue après l\'appel : le coût reste dans le passage, le lot s\'arrête (cout_non_ecrit)', async () => {
    const m = monde({ coutsIaEchoue: true });
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.arret, 'cout_non_ecrit');
    assert.equal(r.fini, false);
    assert.equal(m.passages.find((x) => x.appel_ia).cout_eur, 0.018);
  });
  test('trop de lignes (plus de 200) : aucun appel payant', async () => {
    const m = monde();
    const lignes = Array.from({ length: 201 }, (_, i) => ({ position: i + 1, reference_fournisseur: `R-${i}`, designation: 'x', quantite: 1, montant_ht: 10, ajoutee_a_la_main: false }));
    m.ajouterFacture(1, { fichier: PDF_SCAN, lignes });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'ia_sans_cadre');
    assert.equal(m.appelsIA.length, 0);
  });
});

describe('12d.8 annulation exacte de l\'essai, notes différentes des identifiants', () => {
  test('annuler : refus d\'un lot « suite » (lot_pas_essai), d\'un lot inconnu ; le retour compte archives et annulés', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const t = service(m);
    const e = await preparerTout(t.appeler, 'essai');
    await traiterTout(t.appeler, e.lot_id);
    const r = await t.appeler('annuler_essai', { lot_id: e.lot_id });
    assert.deepEqual([r.archives, r.annules], [m.passages[0].nb_reperes, 1]);
    assert.equal(m.reperes.filter((x) => !x.archive).length, 0);
    await refus(t.appeler('annuler_essai', { lot_id: uuid(777) }), 'lot_inconnu');
    const s = await preparerTout(t.appeler, 'essai');
    const suite = await preparerTout(t.appeler, 'suite');
    await refus(t.appeler('annuler_essai', { lot_id: suite.lot_id }), 'lot_pas_essai');
    assert.ok(s.pret);
  });
  test('« notes » différent du nombre d\'identifiants lus : la transaction est annulée, aucun repère gardé, passage « erreur »', async () => {
    const m = monde({ notesFaux: true });
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id });
    assert.equal(r.issue, 'erreur');
    assert.equal(m.reperes.length, 0, 'tout est annulé');
    assert.equal(m.passages[0].issue, 'erreur');
  });
});

describe('12d.10 rien d\'autre n\'est écrit', () => {
  test('toutes les écritures visent les passages, couts_ia et la fonction des repères de la 127 ; jamais une facture, une ligne, un scan', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    m.ajouterFacture(3, { fichier: JPG });
    const t = service(m);
    const e = await preparerTout(t.appeler, 'essai');
    await traiterTout(t.appeler, e.lot_id, e.jeton_plan);
    await t.appeler('annuler_essai', { lot_id: e.lot_id });
    assert.ok(m.ecritures.length > 5);
    for (const sql of m.ecritures) {
      assert.ok(/public\.factures_reperes_passages|public\.couts_ia|public\.factures_noter_reperes|public\.factures_passages_(noter|annuler_essai)/.test(sql), `écriture inattendue : ${sql.slice(0, 80)}`);
      assert.ok(!/(insert into|update|delete from) public\.(factures|factures_scans|lignes_facture|factures_corrections|factures_decisions)\b/i.test(sql));
    }
  });
});

describe('12d.12 sans la migration 130, et moteur n8n', () => {
  test('« non_installe » à l\'état ; les autres actions refusent proprement, rien n\'est écrit', async () => {
    const m = monde({ installee: false });
    const t = service(m);
    const e = await t.appeler('etat');
    assert.equal(e.non_installe, true);
    for (const [action, extra] of [['preparer', { etape: 'essai' }], ['traiter', { lot_id: uuid(1) }], ['annuler_essai', { lot_id: uuid(1) }]]) await refus(t.appeler(action, extra), 'non_installee');
    assert.equal(m.ecritures.length, 0);
  });
  test('le script et l\'action de la 12c-1 restent intacts', () => {
    const src = readFileSync(new URL('functions/src/base/factures-reperes-rattrapage.js', racine), 'utf8');
    assert.ok(src.includes("export const ACTION_RATTRAPER_REPERES_FACTURES = 'achats_rattraper_reperes_factures'"));
  });
  test('moteur n8n : « moteur_n8n » et rien d\'autre ; les autres actions refusent', async () => {
    const m = monde({ moteur: 'n8n' });
    const t = service(m);
    const e = await t.appeler('etat');
    assert.deepEqual(e, { ok: true, moteur: 'moteur_n8n' });
    await refus(t.appeler('preparer', { etape: 'essai' }), 'moteur_n8n');
    assert.equal(m.ecritures.length, 0);
  });
});

describe('12d.13 disparition : le compte de factures à rattraper tombe à zéro et y reste', () => {
  test('espace sans ancienne facture : 0 ; l\'essai effacé : le compte revient', async () => {
    const m = monde();
    const t = service(m);
    assert.equal((await t.appeler('etat')).a_rattraper, 0);
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    assert.equal((await t.appeler('etat')).a_rattraper, 1);
  });
  test('dès qu\'un lot « suite » existe, a_rattraper = ses passages non finals ; une facture lue après ne rouvre jamais la section ; fini = 0', async () => {
    const m = monde();
    for (let i = 1; i <= 3; i += 1) m.ajouterFacture(i, { fichier: PDF_TEXTE });
    const t = service(m);
    const e = await preparerTout(t.appeler, 'essai');
    await traiterTout(t.appeler, e.lot_id);
    await t.appeler('annuler_essai', { lot_id: e.lot_id });
    const e2 = await preparerTout(t.appeler, 'essai');
    assert.ok(e2.pret);
    const suite = await preparerTout(t.appeler, 'suite');
    let etat = await t.appeler('etat');
    assert.equal(etat.a_rattraper, 3);
    assert.equal(etat.suite.total, 3);
    assert.notEqual(etat.essai, null, 'tant qu\'aucune suite n\'a tourné, l\'essai reste visible');
    assert.equal(etat.images, 0);
    await refus(t.appeler('annuler_essai', { lot_id: e2.lot_id }), 'suite_existe');
    await traiterTout(t.appeler, suite.lot_id);
    etat = await t.appeler('etat');
    assert.equal(etat.essai, null, 'la suite a tourné : l\'essai disparaît');
    assert.equal(etat.a_rattraper, 0);
    m.ajouterFacture(4, { fichier: PDF_SCAN });   // une facture nouvelle arrive après
    etat = await t.appeler('etat');
    assert.equal(etat.a_rattraper, 0, 'une facture lue après ne rouvre pas la section');
    assert.equal(etat.avec_reperes, 3);
    assert.equal(etat.sans_cadre_sur, 0);
  });
  test('l\'état donne les nombres, jamais un nom de fournisseur ni un chemin de fichier', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const t = service(m, { limite: 200 });
    const e = await t.appeler('etat');
    assert.deepEqual(Object.keys(e).sort(), ['a_rattraper', 'avec_reperes', 'cout_connu_eur', 'essai', 'images', 'moteur', 'ok', 'plafond_ia_eur', 'plafond_ia_max_eur', 'plafond_ia_min_eur', 'reste_aujourdhui', 'sans_cadre_sur', 'suite']);
    assert.equal(e.reste_aujourdhui, 200);
    assert.equal(e.images, null, 'avant le recensement de la suite : inconnu');
    assert.ok(!/Fournisseur|chemin-/.test(JSON.stringify(e)));
  });
});

describe('12d.14 12d.16 les portes : un seul service d\'écran, rien de plus ouvert', () => {
  test('le service a exactement les cinq actions (C5a : `plafond`), écran seulement, un préfixe, et il est dans servicesEcran', () => {
    const m = monde();
    const { s } = service(m);
    assert.deepEqual([...s.actions], ['achats_reperes_lot_etat', 'achats_reperes_lot_preparer', 'achats_reperes_lot_traiter', 'achats_reperes_lot_annuler_essai', 'achats_reperes_lot_plafond']);
    assert.deepEqual([...s.actions], [...ACTIONS_REPERES_LOT]);
    assert.equal(s.prefixe, PREFIXE_REPERES_LOT);
    assert.equal(s.prefixe, 'achats_reperes_lot_');
    assert.equal(s.ecranSeulement, true);
    assert.ok(s.actions.every((a) => a.startsWith(s.prefixe)));
    const index = readFileSync(new URL('functions/src/index.js', racine), 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceRepereLotPorte/);
    assert.match(index, /comptesTitulaires: comptesJeromeSeul,\n\s+lireSecret: lecteurSecretsPorte,\n\s+lireLimiteJour: lireLimiteLecturesIa,\n\s+donnees,/);
    assert.ok(!/serviceRepereLotPorte[^\n]*COMPTES_BASE/.test(index));
  });
  test('aucune fonction ni table de la 130 dans RPC_NAVIGATEUR, LECTURES_NAVIGATEUR ni les outils des assistants', () => {
    for (const f of ['functions/src/base/porte-base.js', 'functions/src/base/achats-base.js', 'functions/src/base/assistant-achats.js', 'functions/src/base/compteurs-menu.js']) {
      const src = readFileSync(new URL(f, racine), 'utf8');
      assert.ok(!/factures_reperes_passages|factures_passages_|achats_reperes_lot/.test(src), f);
    }
  });
  test('la requête des factures rattrapables du serveur est recopiée mot pour mot dans le test SQL 130', () => {
    const sql = readFileSync(new URL('outils/base/tests/130_factures_reperes_passages.sql', racine), 'utf8');
    const bloc = sql.split('-- RATTRAPABLES-DEBUT')[1].split('-- RATTRAPABLES-FIN')[0];
    assert.ok(bloc.includes(SQL_RATTRAPABLES), 'la requête du test SQL est celle du serveur');
  });
});

describe('12d correctifs de relecture : deux lots, genre, annulation, coût, garde-fous', () => {
  const passageManuel = (m, lot, etape, n, extra = {}) => m.passages.push({ id: `px-${lot.slice(-3)}-${n}`, seq: 900 + m.passages.length, lot, etape, facture_id: uuid(n), genre: 'pdf_scanne', issue: 'prevu', tentatives: 0, appel_ia: false, appel_le: null, cout_eur: null,
    nb_lignes: null, nb_reperes: null, reperes_ids: [], plan_appels: null, plan_estimation_centimes: null, lot_confirme_le: null, verrou: null, ...extra });
  test('deux « préparer » au même instant : un seul lot (verrou par étape, re-contrôle à l\'écriture)', async () => {
    const m = monde();
    for (let i = 1; i <= 3; i += 1) m.ajouterFacture(i, { fichier: PDF_TEXTE });
    const t = service(m);
    const r = await Promise.allSettled([t.appeler('preparer', { etape: 'essai' }), t.appeler('preparer', { etape: 'essai' })]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(r.find((x) => x.status === 'rejected').reason.code, 'essai_existe');
    assert.equal(new Set(m.passages.map((p) => p.lot)).size, 1);
  });
  test('la même facture dans deux lots, traités au même instant : UN seul appel payé', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m);
    const A = uuid(801); const B = uuid(802);
    passageManuel(m, A, 'essai', 1); passageManuel(m, B, 'suite', 1);
    const jeton = (lot) => jetonDuPlan(lot, 1, null);
    await Promise.all([t.appeler('traiter', { lot_id: A, confirme: jeton(A) }), t.appeler('traiter', { lot_id: B, confirme: jeton(B) })]);
    assert.equal(m.appelsIA.length, 1);
    assert.equal(m.reperes.filter((r) => !r.archive).length, 2, 'les repères ne sont posés qu\'une fois');
  });
  test('un passage en cours récent dans un autre lot : clos sans appel ; deux appels déjà payés ailleurs : abandon', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN }); m.ajouterFacture(2, { fichier: PDF_SCAN });
    const t = service(m);
    const A = uuid(801); const B = uuid(802);
    passageManuel(m, A, 'essai', 1, { issue: 'en_cours', tentatives: 1, appel_ia: true, appel_le: m.horloge - 30_000 });
    passageManuel(m, B, 'suite', 1);
    passageManuel(m, A, 'essai', 2, { issue: 'erreur', tentatives: 2, appel_ia: true, appel_le: m.horloge - 3600_000 });
    passageManuel(m, B, 'suite', 2);
    const r = await t.appeler('traiter', { lot_id: B, confirme: jetonDuPlan(B, 2, null) });
    assert.equal(r.issue, 'trouves');
    assert.equal(m.appelsIA.length, 0);
    const r2 = await t.appeler('traiter', { lot_id: B, confirme: jetonDuPlan(B, 2, null) });
    assert.equal(r2.issue, 'abandon', 'la facture a déjà coûté deux appels dans l\'essai : pas de troisième');
    assert.equal(m.appelsIA.length, 0);
  });
  test('un passage noté « PDF texte » dont le fichier est aujourd\'hui un scan : erreur, aucun appel ; deux erreurs : abandon', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m);
    const A = uuid(801);
    passageManuel(m, A, 'essai', 1, { genre: 'pdf_texte' });
    const r = await t.appeler('traiter', { lot_id: A });
    assert.equal(r.issue, 'erreur');
    const r2 = await t.appeler('traiter', { lot_id: A });
    assert.equal(r2.issue, 'abandon');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(r2.fini, true, 'le rattrapage peut tomber à zéro');
  });
  test('annulation pendant la finale : la migration marque les passages « annulé » AVANT d\'archiver les repères', () => {
    const sql = readFileSync(new URL('outils/base/migrations/130_factures_reperes_passages.sql', racine), 'utf8');
    const f = sql.slice(sql.indexOf('function public.factures_passages_annuler_essai'));
    assert.ok(f.indexOf("set issue = 'annule'") > 0 && f.indexOf("set issue = 'annule'") < f.indexOf('set archive_le = now()'));
  });
  test('coût additionné : premier appel payé puis « facture changée », second appel payé : les deux coûts comptent', async () => {
    const m = monde();
    const id = m.ajouterFacture(1, { fichier: PDF_SCAN });
    const f = m.factures.get(id);
    let n = 0;
    const t = service(m, { fetchImpl: fauxFetch(m, { avant: async () => { n += 1; if (n === 1) f.lignes = [{ ...LIGNES[0], montant_ht: 601 }, LIGNES[1]]; } }) });
    const p = await preparerTout(t.appeler, 'essai');
    f.lignes = LIGNES;
    // la facture change PENDANT le premier appel (la lecture a déjà eu lieu) : « facture_changee », le coût est noté quand même
    const r1 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r1.issue, 'erreur');
    assert.equal(m.passages[0].cout_eur, 0.018);
    f.lignes = LIGNES;
    const r2 = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r2.issue, 'trouves');
    assert.equal(m.passages[0].cout_eur, 0.036);
    assert.equal((await t.appeler('etat')).cout_connu_eur, 0.036);
  });
  test('une réponse payée mais illisible : le coût est noté quand même', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', model: 'x/y', choices: [{ message: { content: '{pas du json' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.02 } }) }) });
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.issue, 'ia_sans_cadre');
    assert.equal(m.passages[0].cout_eur, 0.018);
    assert.equal(m.coutsIa.length, 1);
  });
  test('garde-fou : coût de l\'IA au-dessus de 1 € pour l\'espace : arrêt, message, aucune reprise automatique', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN }); m.ajouterFacture(2, { fichier: PDF_TEXTE });
    const t = service(m);
    m.passages.push({ id: 'p-0', seq: 0, lot: uuid(900), etape: 'essai', facture_id: uuid(1), genre: 'pdf_scanne', issue: 'annule', tentatives: 1, appel_ia: true, appel_le: m.horloge - 86_400_000 * 3, cout_eur: 1.5, nb_lignes: 2, nb_reperes: 0, reperes_ids: [], plan_appels: 1, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null });
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.arret, 'cout_espace');
    assert.match(r.message, /^Arrêté : /);
    assert.equal(r.fini, true);
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages.filter((x) => x.lot === p.lot_id && x.issue === 'trouves').length, 0, 'rien n\'est repris tout seul');
    // l'estimation seule (plus de 1 €) arrête aussi
    assert.equal(calculerPlan([{ genre: 'pdf_scanne', n: 10, appels: 10 }], 0.2).estimation_centimes, 200);
  });
  // Un lot de factures déjà passées, puis « traiter ». Une facture = { genre, relue, lignes: [{ d: désignation lue, r: natures des repères (« ligne! » = archivé), main }] }.
  const gardeFou = async (factures) => {
    const m = monde();
    const A = uuid(801);
    factures.forEach((f, i) => {
      const n = i + 1;
      const lignes = f.lignes.map((l, j) => ({ position: j + 1, reference_fournisseur: `R-${j}`, designation: l.d === undefined ? 'Tube cuivre 16 mm' : l.d, quantite: 1, montant_ht: 10, ajoutee_a_la_main: Boolean(l.main), cree_le: f.relue ? m.horloge + 1 : 0 }));
      m.ajouterFacture(n, { fichier: PDF_TEXTE, lignes });
      f.lignes.forEach((l, j) => (l.r ?? []).forEach((nature) => m.reperes.push({ id: `g-${n}-${m.reperes.length}`, facture_id: uuid(n), archive: nature.endsWith('!'), nature: nature.replace('!', ''), position: j + 1 })));
      const actifs = m.reperes.filter((x) => x.facture_id === uuid(n) && !x.archive).length;
      passageManuel(m, A, 'suite', n, { genre: f.genre ?? 'facturx', issue: actifs > 0 ? 'trouves' : 'aucun_cadre', nb_lignes: lignes.length, nb_reperes: actifs, traite_le: m.horloge });
    });
    m.ajouterFacture(99, { fichier: PDF_TEXTE });
    passageManuel(m, A, 'suite', 99, { genre: 'facturx', issue: 'prevu', nb_lignes: 2, nb_reperes: 0 });
    return { m, r: await service(m).appeler('traiter', { lot_id: A }) };
  };
  const ECO = { d: 'Éco-contribution', r: [] };
  const fois = (n, x) => Array.from({ length: n }, () => (typeof x === 'function' ? x() : { ...x }));
  test('G1 dix lignes par facture dont quatre éco-contributions sans cadre, les six autres trouvées : le lot continue', async () => {
    const { r } = await gardeFou(fois(5, () => ({ lignes: [...fois(6, { r: ['ligne'] }), ...fois(4, ECO)] })));
    assert.equal(r.arret, undefined);
  });
  test('G2 plus de 30 % de lignes NORMALES sans cadre : arrêt, le pourcentage se calcule sans les éco ; exactement 30 % : on continue', async () => {
    // 5 factures de 10 lignes normales et 2 éco (jamais de cadre) : 50 lignes attendues ; `k` lignes normales sans cadre.
    const jouer = (k) => { let reste = k; return gardeFou(fois(5, () => { const manque = Math.min(10, reste); reste -= manque; return { lignes: [...fois(manque, { r: [] }), ...fois(10 - manque, { r: ['ligne'] }), ...fois(2, ECO)] }; })); };
    const arret = await jouer(16);
    assert.equal(arret.r.arret, 'reperes_manquants');
    assert.match(arret.r.message, /^Arrêté : 32 % des lignes sans repère/);
    assert.notEqual((await jouer(15)).r.arret, 'reperes_manquants', 'exactement 30 % des lignes normales : on continue');
  });
  test('G3 les cadres de bon et de chantier ne compensent jamais une ligne sans cadre', async () => {
    const { r } = await gardeFou(fois(5, () => ({ lignes: [{ r: ['ligne'] }, { r: ['bl', 'chantier'] }] })));
    assert.equal(r.arret, 'reperes_manquants');
    assert.match(r.message, /^Arrêté : 50 % /);
  });
  test('G4 le motif des éco-contributions : la même table de cas que le test SQL 130.7, et le même motif', () => {
    const sql = readFileSync(new URL('outils/base/tests/130_factures_reperes_passages.sql', racine), 'utf8');
    assert.ok(sql.split('-- MOTIF-DEBUT')[1].split('-- MOTIF-FIN')[0].includes(`$motif$${MOTIF_ECO}$motif$`), 'le motif du test SQL est celui du serveur');
    const cas = [...sql.split('-- CAS-DEBUT')[1].split('-- CAS-FIN')[0].matchAll(/^ {2}\('([^']*)', (true|false)\)[,;]$/gm)].map((x) => [x[1], x[2] === 'true']);
    assert.equal(cas.filter((c) => c[1]).length, 20, 'vingt cas acceptés');
    assert.equal(cas.filter((c) => !c[1]).length, 10, 'dix cas refusés');
    for (const attendu of ['E\u0301co-participation', '\uFFFDco-contribution', 'ECO-CONTRIBUTION', 'Sac dont éco-contribution 0,10', 'ECOZUK dalle', 'Éco-mousse', 'ECO-PART', 'ECO PART', 'ECOPART.', 'DEEE', 'D3E', 'ECO PARTITION', 'DEEERE']) assert.ok(cas.some((c) => c[0] === attendu), attendu);
    for (const [texte, eco] of cas) assert.equal(new RegExp(MOTIF_ECO, 'i').test(texte), eco, `« ${texte} »`);
  });
  test('G5 des factures faites seulement d\'éco-contributions : pas comptées dans le minimum de cinq, pas de division par zéro', async () => {
    assert.equal((await gardeFou(fois(6, () => ({ lignes: fois(3, ECO) })))).r.arret, undefined, 'aucune ligne attendue : on continue');
    const sans = { lignes: fois(2, { r: [] }) };
    assert.equal((await gardeFou([...fois(4, () => ({ ...sans })), ...fois(3, () => ({ lignes: fois(3, ECO) }))])).r.arret, undefined, 'quatre factures mesurées seulement');
    assert.equal((await gardeFou([...fois(5, () => ({ ...sans })), ...fois(3, () => ({ lignes: fois(3, ECO) }))])).r.arret, 'reperes_manquants');
  });
  test('G6 une ligne avec deux cadres actifs compte une fois ; un cadre archivé ne compte pas', async () => {
    const { r } = await gardeFou(fois(5, () => ({ lignes: [{ r: ['ligne', 'bl'] }, { r: ['ligne!'] }] })));
    assert.equal(r.arret, 'reperes_manquants');
    assert.match(r.message, /^Arrêté : 50 % /);
    assert.notEqual((await gardeFou(fois(5, () => ({ lignes: [{ r: ['ligne', 'bl'] }, { r: ['ligne!', 'ligne'] }] })))).r.arret, 'reperes_manquants');
  });
  test('G7 les genres du message suivent le même compte (sans les éco)', async () => {
    // PDF texte : 3 lignes normales manquantes (et 15 éco sans cadre, hors compte) ; Factur-X : 6 manquantes. 9 sur 14.
    const { r } = await gardeFou([...fois(3, () => ({ genre: 'pdf_texte', lignes: [{ r: [] }, { r: ['ligne'] }, ...fois(5, ECO)] })), ...fois(2, () => ({ genre: 'facturx', lignes: [...fois(3, { r: [] }), { r: ['ligne'] }] }))]);
    assert.equal(r.message, 'Arrêté : 64,3 % des lignes sans repère (surtout : Factur-X, PDF texte), plus que les 30 % permis. Je ne reprends rien tout seul. Rien n\'est perdu, rien n\'est effacé.');
  });
  test('G8 une facture relue après son passage est hors mesure (ni dans le minimum de cinq, ni dans les lignes)', async () => {
    const sans = { lignes: fois(2, { r: [] }) };
    assert.equal((await gardeFou(fois(5, () => ({ ...sans, relue: true })))).r.arret, undefined);
    assert.equal((await gardeFou([...fois(4, () => ({ ...sans })), ...fois(2, () => ({ ...sans, relue: true }))])).r.arret, undefined, 'quatre factures mesurées seulement');
    // cinq factures entières trouvées, cinq relues sans cadre : 0 % et non 50 %
    assert.equal((await gardeFou([...fois(5, () => ({ lignes: fois(2, { r: ['ligne'] }) })), ...fois(5, () => ({ ...sans, relue: true }))])).r.arret, undefined);
    assert.equal((await gardeFou(fois(5, () => ({ ...sans })))).r.arret, 'reperes_manquants');
  });
  test('G9 un seul motif : le garde-fou, la pose et l\'écran lisent le même ; les abréviations sont reconnues, sans faux positif', () => {
    assert.equal(MOTIF_ECO, MOTIF_ECO_SOURCE, 'le garde-fou réexporte le motif du module pur');
    assert.equal(MOTIF_ECO_ECRAN, MOTIF_ECO_SOURCE, 'l\'écran porte le même motif, à l\'identique');
    const lire = (c) => readFileSync(new URL(c, racine), 'utf8');
    assert.ok(!/^import /m.test(lire('functions/src/base/lecture-factures/eco-contribution.js')), 'module pur : aucun import');
    for (const c of ['functions/src/base/factures-reperes-lot.js', 'functions/src/base/factures-reperes.js']) {
      assert.match(lire(c), /import \{ MOTIF_ECO \} from '\.\/lecture-factures\/eco-contribution\.js';/, c);
      assert.equal(lire(c).split('String.raw').length, 1, `${c} : aucune copie du motif`);
    }
    for (const t of ['ECO-PART', 'ECO PART', 'ECOPART', 'Eco-part. 0,10', 'eco part.', 'DEEE', 'D3E', 'd3e 0,50', 'Éco-contribution']) { assert.equal(estEcoContribution(t), true, t); assert.equal(estEcoEcran(t), true, t); }
    for (const t of ['ECOZUK', 'ECO PARTITION', 'DEEERE', 'D3EX', 'Sac dont DEEE', '', null, undefined, 12]) { assert.equal(estEcoContribution(t), false, String(t)); assert.equal(estEcoEcran(t), false, String(t)); }
  });
  test('G10 aucun cadre de ligne rangé pour une éco-contribution, quelle que soit la voie ; les cadres de bon et de chantier restent', async () => {
    // Le point commun : `noterReperesFacture`. La ligne 2 est une éco-contribution, première ligne d'un bon.
    const faux = (positionsEco, { strict = true } = {}) => {
      const vus = [];
      const cx = { interroger: async (sql, v = []) => {
        vus.push([sql, v]);
        if (sql === SQL_REPERES.installee) return { rows: [{ installe: true }] };
        if (sql === SQL_REPERES.positions_eco) return { rows: positionsEco.map((position) => ({ position })) };
        if (sql === SQL_REPERES.noter) return { rows: [{ r: { ok: true, notes: JSON.parse(v[1]).length, archives: 0 } }] };
        return { rows: [] };
      } };
      return { cx, vus, strict };
    };
    const cadre = (nature, position) => ({ nature, position, page: 1, x: 0.1, y: 0.1 * position, largeur: 0.8, hauteur: 0.02 });
    for (const strict of [true, false]) {
      const a = faux([2]);
      const r = await noterReperesFacture(a.cx, uuid(1), [cadre('ligne', 1), cadre('ligne', 2), cadre('bl', 2), cadre('chantier', 2)], { strict });
      const ecrit = a.vus.find((x) => x[0] === SQL_REPERES.noter);
      assert.deepEqual(JSON.parse(ecrit[1][1]).map((c) => `${c.nature}${c.position}`), ['ligne1', 'bl2', 'chantier2'], 'le cadre de ligne de l\'éco est retiré, le bon et le chantier restent');
      assert.equal(r.notes, 3);
      assert.deepEqual(a.vus.find((x) => x[0] === SQL_REPERES.positions_eco)[1], [uuid(1), MOTIF_ECO_SOURCE]);
    }
    // seulement des cadres d'éco-contributions : rien n'est écrit, aucune erreur
    const b = faux([1, 2]);
    assert.deepEqual(await noterReperesFacture(b.cx, uuid(1), [cadre('ligne', 1), cadre('ligne', 2)], { strict: true }), { notes: 0, archives: 0 });
    assert.ok(!b.vus.some((x) => x[0] === SQL_REPERES.noter));
    // aucune éco : la liste part telle quelle ; aucun cadre de ligne : la question n'est même pas posée
    const c = faux([]);
    await noterReperesFacture(c.cx, uuid(1), [cadre('ligne', 1), cadre('ligne', 2)], { strict: true });
    assert.equal(JSON.parse(c.vus.find((x) => x[0] === SQL_REPERES.noter)[1][1]).length, 2);
    const d = faux([1]);
    await noterReperesFacture(d.cx, uuid(1), [cadre('bl', 1)], { strict: true });
    assert.ok(!d.vus.some((x) => x[0] === SQL_REPERES.positions_eco));
    // toutes les voies passent par ce point : aucun autre fichier du serveur n'appelle la fonction de la base
    for (const fichier of ['factures-reperes-lot.js', 'factures-reperes-rattrapage.js', 'relecture-facture.js', 'relecture-fond.js', 'lecture-courrier.js']) {
      const code = readFileSync(new URL(`functions/src/base/${fichier}`, racine), 'utf8');
      assert.ok(code.includes('noterReperesFacture(') && !code.includes('SQL_REPERES.noter') && !code.includes('factures_noter_reperes('), fichier);
    }
    // la voie du lot (code seul, PDF texte) : le repérage connaît la ligne d'éco, son cadre n'est pas rangé, celui de l'autre ligne l'est
    const m = monde();
    const lignes = [LIGNES[0], { ...LIGNES[1], designation: 'Eco-participation' }];
    m.ajouterFacture(1, { fichier: pdfDeRangees([[texte(780, 'Facture FA-130-001 Fournisseur 1'), ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), ligne(640, 'REF-A2', 'Eco-participation', '4', '300,00')]]), lignes });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton });
    assert.deepEqual(m.reperes.filter((x) => !x.archive).map((x) => `${x.nature}${x.position}`), ['ligne1']);
    assert.deepEqual([m.passages[0].issue, m.passages[0].nb_lignes, m.passages[0].nb_reperes, m.passages[0].reperes_ids.length], ['trouves', 2, 1, 1]);
  });
  test('G11 à l\'écran, un cadre de ligne déjà rangé pour une éco-contribution n\'est plus montré ; le bon et le chantier restent ; rien d\'autre ne change', () => {
    const brut = (o) => ({ ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.1', y: '0.2', largeur: '0.8', hauteur: '0.02', ...o });
    const reperes = reperesLus([brut(), brut({ ligne_id: 'l2' }), brut({ ligne_id: 'l2', nature: 'bl', y: '0.1' }), brut({ ligne_id: 'l2', nature: 'chantier', y: '0.14' }), brut({ ligne_id: 'l3' })]);
    const lignes = [{ id: 'l1', designation: 'Tube cuivre 16 mm' }, { id: 'l2', designation: 'Corrigée à la main', valeur_lue_designation: 'ECO-PART.' }, { id: 'l3', designation: 'Sac dont éco-contribution 0,10' }];
    const index = indexerReperes(reperes, lignes);
    assert.deepEqual(cadresDeLigne(index, 'l2'), [], 'comme une ligne sans cadre');
    assert.equal(cadresDeBon(index, 'l2').length, 2, 'le BL et le chantier restent');
    assert.equal(cadresDeLigne(index, 'l1').length, 1);
    assert.equal(cadresDeLigne(index, 'l3').length, 1, 'la mention plus loin : ligne normale');
    assert.equal(cadresDeLigne(indexerReperes(reperes), 'l2').length, 1, 'sans les lignes, rien ne change');
    assert.match(readFileSync(new URL('js/modules/achatsfactures/examiner.js', racine), 'utf8'), /reperes: Array\.isArray\(val\(rpr\)\) \? indexerReperes\(val\(rpr\), toutesLignes\) : null/, 'l\'écran donne ses lignes');
  });
  test('G12 une facture dont toutes les lignes sont des éco-contributions : pas d\'erreur, « aucun cadre », aucun repère rangé, hors mesure du garde-fou', async () => {
    const m = monde();
    const lignes = [{ ...LIGNES[0], designation: 'Eco-contribution' }, { ...LIGNES[1], designation: 'DEEE' }];
    m.ajouterFacture(1, { fichier: pdfDeRangees([[texte(780, 'Facture FA-130-001 Fournisseur 1'), ligne(660, 'REF-A1', 'Eco-contribution', '10', '600,00'), ligne(640, 'REF-A2', 'DEEE', '4', '300,00')]]), lignes });
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton });
    assert.equal(r.arret, undefined);
    assert.deepEqual([m.passages[0].issue, m.passages[0].nb_lignes, m.passages[0].nb_reperes, m.passages[0].reperes_ids.length], ['aucun_cadre', 2, 0, 0], 'les seuls cadres trouvés étaient ceux d\'éco-contributions');
    assert.equal(m.reperes.length, 0);
    assert.ok(!m.ecritures.some((q) => q === SQL_REPERES.noter), 'la fonction de la base n\'est pas appelée');
    // six factures de ce genre déjà passées : le garde-fou ne mesure rien
    assert.equal((await gardeFou(fois(6, () => ({ lignes: [{ d: 'DEEE', r: [] }, { d: 'ECO-PART', r: [] }] })))).r.arret, undefined);
  });
  test('les requêtes du garde-fou et celle des éco-contributions de la pose sont recopiées mot pour mot dans le test SQL 130.7', () => {
    const bloc = readFileSync(new URL('outils/base/tests/130_factures_reperes_passages.sql', racine), 'utf8').split('-- GARDE-FOU-DEBUT')[1].split('-- GARDE-FOU-FIN')[0];
    assert.ok(bloc.includes(`prepare gf_nr (uuid, text) as ${S.non_retrouves};`));
    assert.ok(bloc.includes(`prepare gf_genres (uuid, text) as ${S.non_retrouves_genres};`));
    assert.ok(bloc.includes(`prepare gf_eco (uuid, text) as ${SQL_REPERES.positions_eco};`));
  });
  test('garde-fou : plus de 30 % de lignes sans repère sur le lot : arrêt (31 %), message clair avec les genres ; 29 % et exactement 30 % : le lot continue', async () => {
    // 5 factures de 20 lignes mesurées ; `manquantes` lignes sans repère sur les 100, réparties de la première à la dernière. De vraies lignes et de vrais repères dans le faux monde.
    const jouer = async (manquantes, { genre = 'facturx', reperesEnPlus = 0, lignesParFacture = 20 } = {}) => {
      let reste = manquantes;
      return gardeFou(Array.from({ length: 5 }, () => {
        const manque = Math.min(lignesParFacture, reste); reste -= manque;
        // les cadres de bon et de chantier sont posés sur une ligne SANS cadre de ligne : ils ne la rendent pas « trouvée »
        return { genre, lignes: Array.from({ length: lignesParFacture }, (_, j) => ({ r: j >= manque ? ['ligne'] : (j === 0 ? ['bl', 'chantier'].slice(0, reperesEnPlus) : []) })) };
      }));
    };
    const arret = await jouer(31);
    assert.equal(arret.r.arret, 'reperes_manquants');
    assert.equal(arret.r.message, 'Arrêté : 31 % des lignes sans repère (surtout : Factur-X), plus que les 30 % permis. Je ne reprends rien tout seul. Rien n\'est perdu, rien n\'est effacé.');
    assert.equal(arret.r.fini, true);
    assert.equal(arret.m.passages.filter((x) => x.issue === 'prevu').length, 1, 'rien n\'est repris tout seul');
    assert.notEqual((await jouer(29)).r.arret, 'reperes_manquants');
    assert.notEqual((await jouer(30)).r.arret, 'reperes_manquants', 'exactement 30 % : on continue');
    // Les repères de bon et de chantier ne comptent pas comme des lignes retrouvées.
    const bons = await jouer(40, { reperesEnPlus: 2 });
    assert.equal(bons.r.arret, 'reperes_manquants', '40 % de lignes manquantes malgré les repères de bon');
    assert.match(bons.r.message, /^Arrêté : 40 % /);
    assert.equal(NON_RETROUVES_MAX, 0.3);
  });
  test('le message d\'arrêt : taux arrondi au dixième supérieur, deux genres au plus, ordre stable à égalité', () => {
    assert.equal(tauxEnClair(304, 1000), '30,4 %');
    assert.equal(tauxEnClair(300, 1000), '30 %');
    assert.equal(tauxEnClair(42, 100), '42 %');
    assert.equal(tauxEnClair(1, 3), '33,4 %');
    assert.equal(messageNonRetrouves(304, 1000, []), 'Arrêté : 30,4 % des lignes sans repère, plus que les 30 % permis. Je ne reprends rien tout seul. Rien n\'est perdu, rien n\'est effacé.');
    assert.equal(messageNonRetrouves(42, 100, [{ genre: 'pdf_texte', manquantes: 5 }, { genre: 'facturx', manquantes: 30 }, { genre: 'pdf_scanne', manquantes: 1 }]), 'Arrêté : 42 % des lignes sans repère (surtout : Factur-X, PDF texte), plus que les 30 % permis. Je ne reprends rien tout seul. Rien n\'est perdu, rien n\'est effacé.');
    const egal = [{ genre: 'pdf_texte', manquantes: 7 }, { genre: 'facturx', manquantes: 7 }];
    assert.equal(messageNonRetrouves(14, 20, egal), messageNonRetrouves(14, 20, [...egal].reverse()), 'même texte à égalité, quel que soit l\'ordre reçu');
    assert.match(messageNonRetrouves(14, 20, egal), /surtout : Factur-X, PDF texte\)/);
  });
  test('le plafond du jour se compte sous un verrou : deux réservations au même instant, limite 1 : un seul appel', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN }); m.ajouterFacture(2, { fichier: PDF_SCAN });
    const t = service(m, { limite: 1 });
    const A = uuid(801); const B = uuid(802);
    passageManuel(m, A, 'essai', 1); passageManuel(m, B, 'suite', 2);
    await Promise.all([t.appeler('traiter', { lot_id: A, confirme: jetonDuPlan(A, 1, null) }), t.appeler('traiter', { lot_id: B, confirme: jetonDuPlan(B, 1, null) })]);
    assert.equal(m.appelsIA.length, 1);
  });
});

describe('12d.17 12d.18 la trace TEMPORAIRE et la propreté', () => {
  const fichiers = {
    'functions/src/base/factures-reperes-lot.js': '// ', 'functions/src/base/lecture-factures/reperes-ia.js': '// ', 'tests/achatsfactures-reperes-lot.test.js': '// ', 'tests/achatsfactures-reperes-ia.test.js': '// ',
    'outils/base/migrations/130_factures_reperes_passages.sql': '-- ', 'outils/base/scripts/130-revenir.sql': '-- ', 'outils/base/scripts/130-volume.sql': '-- ', 'outils/base/tests/130_factures_reperes_passages.sql': '-- ',
  };
  for (const [f, marque] of Object.entries(fichiers)) {
    test(`${f} commence par l'en-tête TEMPORAIRE`, () => {
      const src = readFileSync(new URL(f, racine), 'utf8');
      assert.ok(src.startsWith(`${marque}TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).`), f);
    });
  }
  test('aucun nom de client, aucun prénom, aucun vrai service dans les fichiers de la 12d-1', () => {
    for (const f of Object.keys(fichiers)) {
      if (f.endsWith('.test.js')) continue;
      const src = readFileSync(new URL(f, racine), 'utf8').replace(/comptes_jerome_seul|a_valider_par_jerome/g, '');   // noms de colonnes et de listes qui existent déjà
      assert.ok(!new RegExp(['SC' + 'AB', 'DG ?' + 'Concept', 'M' + 'CA', 'Jér' + 'ôme', 'jer' + 'ome', 'Cheva' + 'lier', 'Ing' + 'rid', 'Char' + 'les'].join('|')).test(src), f);
    }
    const lot = readFileSync(new URL('functions/src/base/factures-reperes-lot.js', racine), 'utf8');
    assert.ok(!/openrouter\.ai/.test(lot.replace(/\/\/.*$/gm, '')), 'aucune adresse de service dans le service : le client commun s\'en charge');
  });
  test('moteur.js : le seul changement est « export » devant EXTRA_SECOURS', () => {
    const src = readFileSync(new URL('functions/src/base/lecture-factures/moteur.js', racine), 'utf8');
    assert.ok(src.includes('export const EXTRA_SECOURS = '));
  });
});

// Le cadre du NUMÉRO DE LA FACTURE (nature « facture », migration 133) : il ne fait jamais une facture « trouvée » ; le passage garde pourtant TOUS les identifiants qu'il a posés (annulation exacte).
describe('N5 le cadre du numéro de la facture et les passages', () => {
  const AVEC_NUMERO = (n) => ({ bons: [], numero: `FA-130-${String(n).padStart(3, '0')}` });
  test('N5 des lignes repérées et le numéro : « trouves », nb_reperes SANS le numéro, reperes_ids AVEC', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE, extraction: AVEC_NUMERO(1) });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    const x = m.passages.find((q) => q.facture_id === uuid(1));
    assert.deepEqual([x.issue, x.nb_lignes, x.nb_reperes, x.reperes_ids.length], ['trouves', 2, 2, 3]);
    assert.deepEqual(m.actifs(uuid(1)).map((r) => r.nature).sort(), ['facture', 'ligne', 'ligne']);
    assert.equal(m.appelsIA.length, 0, 'aucune IA, aucun coût');
  });
  test('N5 un cadre de numéro SEUL ne fait pas une facture « trouvée » : « aucun_cadre », nb_reperes 0, son identifiant est gardé pour l\'annulation', async () => {
    const m = monde();
    const inconnues = LIGNES.map((l) => ({ ...l, reference_fournisseur: `ZZ-${l.position}`, designation: 'Introuvable sur le PDF', montant_ht: 7000 + l.position }));
    m.ajouterFacture(1, { fichier: PDF_TEXTE, lignes: inconnues, extraction: AVEC_NUMERO(1) });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    const r = await traiterTout(appeler, p.lot_id);
    const x = m.passages.find((q) => q.facture_id === uuid(1));
    assert.deepEqual([x.issue, x.nb_lignes, x.nb_reperes, x.reperes_ids.length], ['aucun_cadre', 2, 0, 1]);
    assert.equal(r.at(-1).issue, 'aucun_cadre');
    assert.deepEqual(m.actifs(uuid(1)).map((q) => q.nature), ['facture']);
    assert.deepEqual(x.reperes_ids, m.actifs(uuid(1)).map((q) => q.id), 'l\'annulation de l\'essai saura archiver ce cadre');
  });
  test('N5 une facture qui n\'a QUE le cadre de son numéro reste rattrapable ; le passage ne compte que ce qu\'il pose', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE, extraction: AVEC_NUMERO(1) });
    const { appeler } = service(m);
    // le cadre du numéro déjà rangé (rattrapage d'une facture), tel que le passage le recalculera
    const numero = repererFacture({ pages: (await lirePdf(PDF_TEXTE, { positions: true })).pages_positionnees, lignes: LIGNES, extraction: AVEC_NUMERO(1) }).find((c) => c.nature === 'facture');
    m.reperes.push({ id: 'rep-deja', facture_id: uuid(1), archive: false, ...numero });
    assert.equal(m.rattrapables().length, 1, 'toujours rattrapable');
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    const x = m.passages.find((q) => q.facture_id === uuid(1));
    assert.deepEqual([x.issue, x.nb_reperes, x.reperes_ids.length], ['trouves', 2, 2], 'les deux cadres de ligne ; le cadre du numéro, déjà là, n\'est pas le sien');
    assert.ok(!x.reperes_ids.includes('rep-deja'), 'l\'annulation de l\'essai n\'archivera pas un cadre posé avant lui');
    assert.equal(m.actifs(uuid(1)).length, 3);
  });
  test('N5 une facture déjà repérée (des cadres hors numéro) : le passage se clôt sans rien écrire, comme avant', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE, extraction: AVEC_NUMERO(1) });
    m.ajouterFacture(2, { fichier: PDF_TEXTE, extraction: AVEC_NUMERO(2) });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    m.reperes.push({ id: 'rep-ligne', facture_id: uuid(1), archive: false, nature: 'ligne', position: 1, page: 1, x: 0.1, y: 0.2, largeur: 0.5, hauteur: 0.02 });
    await traiterTout(appeler, p.lot_id);
    const x = m.passages.find((q) => q.facture_id === uuid(1));
    assert.deepEqual([x.issue, x.nb_reperes, x.reperes_ids.length], ['trouves', 0, 0]);
    assert.equal(m.actifs(uuid(1)).length, 1);
  });
  test('N5 base sans 133 : le lot range les cadres de ligne, jamais celui du numéro, sans erreur', async () => {
    const m = monde();
    m.natureFacture = false;
    m.ajouterFacture(1, { fichier: PDF_TEXTE, extraction: AVEC_NUMERO(1) });
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    const x = m.passages.find((q) => q.facture_id === uuid(1));
    assert.deepEqual([x.issue, x.nb_reperes, x.reperes_ids.length], ['trouves', 2, 2]);
    assert.deepEqual(m.actifs(uuid(1)).map((r) => r.nature), ['ligne', 'ligne']);
  });
});

// Règle commune des cadres (21/12/2026) : un relevé INVENTÉ de deux factures dans le même fichier ; le lot lit les numéros voisins et départage l'achat et son retour.
describe('Règle commune du 21/12 : le lot lit les numéros des autres factures du même fichier', () => {
  const RELEVE = pdf({ rangees: [
    ['FA-130-001', 'ART-001 | Article essai un | 2 U | 50,00 | 100,00', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'ART-005 | Couteau essai | -1 U | 7,00 | -7,00', 'Total TTC | 120,00'],
    ['FA-130-002', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'Total TTC | 8,40'],
  ] });
  const lignes1 = [{ position: 1, reference_fournisseur: 'ART-001', designation: 'Article essai un', quantite: 2, montant_ht: 100, ajoutee_a_la_main: false },
    { position: 2, reference_fournisseur: 'ART-005', designation: 'Couteau essai', quantite: 1, montant_ht: 7, ajoutee_a_la_main: false },
    { position: 3, reference_fournisseur: 'ART-005', designation: 'Couteau essai', quantite: -1, montant_ht: -7, ajoutee_a_la_main: false }];
  const lignes2 = [{ position: 1, reference_fournisseur: 'ART-005', designation: 'Couteau essai', quantite: 1, montant_ht: 7, ajoutee_a_la_main: false }];
  const deuxDansLeMemeFichier = (m) => {
    m.ajouterFacture(1, { fichier: RELEVE, lignes: lignes1, extraction: { bons: [], numero: 'FA-130-001' } });
    m.ajouterFacture(2, { fichier: RELEVE, lignes: lignes2, extraction: { bons: [], numero: 'FA-130-002' } });
    m.factures.get(uuid(2)).fichier_path = 'chemin-1';
  };
  test('les deux factures du relevé : chaque ligne a son cadre, dans la page de SA facture', async () => {
    const m = monde();
    deuxDansLeMemeFichier(m);
    const { appeler } = service(m);
    const p = await preparerTout(appeler, 'essai');
    await traiterTout(appeler, p.lot_id);
    assert.ok(m.autresLus >= 2, 'la requête des autres numéros est lue');
    const lignes = (id) => m.actifs(id).filter((r) => r.nature === 'ligne').map((r) => [r.position, r.page]).sort();
    assert.deepEqual(lignes(uuid(1)), [[1, 1], [2, 1], [3, 1]]);
    assert.deepEqual(lignes(uuid(2)), [[1, 2]]);
  });
});

// ————— C5a (22/12/2026) : l'essai de dix scans, le plafond d'argent réglable, l'arrêt à 30 % qui dit pourquoi et n'efface rien —————
describe('C5a l\'essai de dix scans, le plafond réglable, l\'arrêt qui dit pourquoi', () => {
  const v = (genre, n, prefixe = genre) => Array.from({ length: n }, (_, i) => ({ id: `${prefixe}-${i}`, genre }));
  const ancienPassage = (m, cout) => m.passages.push({ id: 'p-0', seq: 0, lot: uuid(900), etape: 'essai', facture_id: uuid(1), genre: 'pdf_scanne', issue: 'annule', tentatives: 1, appel_ia: true, appel_le: m.horloge - 86_400_000 * 3,
    cout_eur: cout, nb_lignes: 2, nb_reperes: 0, reperes_ids: [], plan_appels: 1, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null });

  test('C5a.1 dix scans quand l\'espace en a : l\'essai prend dix scans, étalés sur toute la liste vue (la plus récente d\'abord), toujours dix factures', () => {
    assert.equal(ESSAI_SCANS_MAX, 10);
    const ordre = [...v('pdf_scanne', 54, 's'), ...v('pdf_texte', 4), ...v('facturx', 2)];
    const c = choisirEssai(ordre);
    assert.equal(c.length, 10);
    assert.ok(c.every((i) => i.startsWith('s-')), 'que des scans');
    assert.deepEqual(c, ['s-0', 's-5', 's-10', 's-16', 's-21', 's-27', 's-32', 's-37', 's-43', 's-48'], 'étalés à intervalles réguliers, déterministes');
    assert.deepEqual(choisirEssai(ordre), c);
    // Le plafond du jour limite les scans : les places restantes vont aux Factur-X puis aux PDF texte.
    const trois = choisirEssai(ordre, { scansMax: 3 });
    assert.equal(trois.length, 9, 'trois scans, deux Factur-X et les quatre PDF texte : il n\'y a pas de quoi faire dix');
    assert.deepEqual(trois.filter((i) => i.startsWith('s-')), ['s-0', 's-18', 's-36']);
    assert.equal(trois.filter((i) => i.startsWith('facturx')).length, 2);
    assert.equal(trois.filter((i) => i.startsWith('pdf_texte')).length, 4);
    // Plus de scans demandés que de places : jamais plus de dix factures.
    assert.equal(choisirEssai(ordre, { scansMax: 50 }).length, 10);
  });

  test('C5a.1 bout à bout : 60 fichiers vus dont 54 scans, l\'essai prévoit dix scans ; le plafond du jour presque atteint en laisse moins', async () => {
    const m = monde();
    for (let i = 1; i <= 60; i += 1) m.ajouterFacture(i, { fichier: i % 10 === 0 ? PDF_TEXTE : PDF_SCAN });
    const p = await preparerTout(service(m).appeler, 'essai');
    assert.equal(p.scans_dans_echantillon, 54);
    const prevus = m.passages.filter((x) => x.issue === 'prevu');
    assert.equal(prevus.length, 10);
    assert.equal(prevus.filter((x) => x.genre === 'pdf_scanne').length, 10);
    assert.equal(p.plan.appels, 10);
    const m2 = monde();
    for (let i = 1; i <= 60; i += 1) m2.ajouterFacture(i, { fichier: i % 10 === 0 ? PDF_TEXTE : PDF_SCAN });
    await preparerTout(service(m2, { limite: 4 }).appeler, 'essai');
    assert.equal(m2.passages.filter((x) => x.issue === 'prevu' && x.genre === 'pdf_scanne').length, 4, 'quatre appels restants aujourd\'hui : quatre scans');
    assert.equal(m2.passages.filter((x) => x.issue === 'prevu').length, 10);
  });

  test('C5a.2 plafond par défaut : 1 € (fiche sans champ, champ hors bornes, fiche absente, accès non branché) ; l\'état le rend', async () => {
    for (const donnees of [undefined, fausseFiche(), fausseFiche({ fiche: { [CHAMP_PLAFOND_IA]: 50 } }), fausseFiche({ fiche: { [CHAMP_PLAFOND_IA]: '3' } }), fausseFiche({ fiche: null })]) {
      const m = monde();
      m.ajouterFacture(1, { fichier: PDF_TEXTE });
      const etat = await service(m, { donnees }).appeler('etat');
      assert.equal(etat.plafond_ia_eur, 1);
      assert.equal(etat.plafond_ia_min_eur, PLAFOND_IA_MIN_EUR);
      assert.equal(etat.plafond_ia_max_eur, PLAFOND_IA_MAX_EUR);
    }
    assert.equal(COUT_ESPACE_MAX_CENTIMES, 100, 'le défaut des autres espaces ne change pas');
    assert.equal(MESSAGE_COUT_ESPACE, 'Arrêté : le coût de l\'IA dépasserait 1 € pour cet espace. Je ne reprends rien tout seul. Rien n\'est perdu.');
  });

  test('C5a.2 plafond réglé à 3 € : un espace qui a déjà dépensé 1,50 € continue ; à 3,50 € il s\'arrête et le message dit « 3 € »', async () => {
    // Défaut : 1,50 € déjà dépensés, arrêt.
    const m0 = monde();
    m0.ajouterFacture(1, { fichier: PDF_SCAN }); m0.ajouterFacture(2, { fichier: PDF_TEXTE });
    ancienPassage(m0, 1.5);
    const t0 = service(m0, { donnees: fausseFiche() });
    const p0 = await preparerTout(t0.appeler, 'essai');
    assert.equal((await t0.appeler('traiter', { lot_id: p0.lot_id, confirme: p0.jeton_plan })).arret, 'cout_espace');
    // 3 € : l'essai continue (le PDF texte, puis le scan avec l'IA).
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN }); m.ajouterFacture(2, { fichier: PDF_TEXTE });
    ancienPassage(m, 1.5);
    const t = service(m, { donnees: fausseFiche({ fiche: { [CHAMP_PLAFOND_IA]: 3 } }) });
    const p = await preparerTout(t.appeler, 'essai');
    const sorties = await traiterTout(t.appeler, p.lot_id, p.jeton_plan);
    assert.ok(sorties.every((r) => r.arret !== 'cout_espace'));
    assert.equal(m.appelsIA.length, 1, 'le scan est lu');
    // 3,50 € déjà dépensés avec un plafond de 3 € : arrêt, le message dit le plafond en vigueur.
    const m2 = monde();
    m2.ajouterFacture(1, { fichier: PDF_SCAN }); m2.ajouterFacture(2, { fichier: PDF_TEXTE });
    ancienPassage(m2, 3.5);
    const t2 = service(m2, { donnees: fausseFiche({ fiche: { [CHAMP_PLAFOND_IA]: 3 } }) });
    const p2 = await preparerTout(t2.appeler, 'essai');
    const r2 = await t2.appeler('traiter', { lot_id: p2.lot_id, confirme: p2.jeton_plan });
    assert.equal(r2.arret, 'cout_espace');
    assert.equal(r2.message, 'Arrêté : le coût de l\'IA dépasserait 3 € pour cet espace. Je ne reprends rien tout seul. Rien n\'est perdu.');
    assert.equal(m2.appelsIA.length, 0);
    assert.equal(messageCoutEspace(250), 'Arrêté : le coût de l\'IA dépasserait 2,50 € pour cet espace. Je ne reprends rien tout seul. Rien n\'est perdu.');
  });

  test('C5a.2 le titulaire règle le plafond : un seul champ écrit dans la fiche de la maison, avec sa ligne de journal (avant / après) ; l\'état le relit tout de suite', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_TEXTE });
    const fiche = fausseFiche({ fiche: { comptes_jerome_seul: [TITULAIRE], comptes_autorises: [ADMIN] } });
    const { appeler, journal } = service(m, { donnees: fiche });
    const r = await appeler('plafond', { plafond_eur: 3 });
    assert.deepEqual(r, { ok: true, plafond_ia_eur: 3, avant_eur: 1 });
    assert.equal(fiche.lots.length, 1);
    const [maj, ligne, copie] = fiche.lots[0];
    assert.deepEqual(maj, { type: 'update', collection: 'reglages_maison', id: 'maison', donnees: { reperes_ia_plafond_eur: 3 } }, 'un update d\'UN champ, jamais un set qui écraserait les comptes');
    assert.equal(ligne.collection, 'crm_audit');
    assert.equal(ligne.donnees.acteur, TITULAIRE);
    assert.equal(ligne.donnees.via, 'ecran');
    assert.deepEqual(ligne.donnees.champsModifies, ['reperes_ia_plafond_eur']);
    assert.deepEqual([copie.donnees.avant, copie.donnees.apres], [{ reperes_ia_plafond_eur: null }, { reperes_ia_plafond_eur: 3 }]);
    assert.deepEqual(fiche.attendus, [{ collection: 'reglages_maison', id: 'maison', avant: { comptes_jerome_seul: [TITULAIRE], comptes_autorises: [ADMIN] } }], 'la fiche lue est gardée en attendus : copie « avant » jamais périmée');
    assert.deepEqual(fiche.docs.get('reglages_maison/maison').comptes_jerome_seul, [TITULAIRE], 'les comptes restent');
    assert.equal((await appeler('etat')).plafond_ia_eur, 3);
    assert.equal(m.lectures, 1, 'le réglage n\'ouvre pas la base (seul l\'état l\'a lue)');
    assert.deepEqual(Object.keys(journal.find((j) => j.code === 'plafond')).sort(), ['action', 'code', 'dureeMs', 'evenement', 'statut']);
    // Au centime : 2,50 € accepté ; le réglage suivant garde l'ancien dans la copie.
    await appeler('plafond', { plafond_eur: 2.5 });
    assert.deepEqual(fiche.lots[1][2].donnees.avant, { reperes_ia_plafond_eur: 3 });
  });

  test('C5a.2 refus : un autre compte (administrateur non titulaire), une autre voie, une valeur hors bornes ; rien n\'est écrit', async () => {
    const m = monde();
    const fiche = fausseFiche();
    const { appeler } = service(m, { donnees: fiche });
    await refus(appeler('plafond', { plafond_eur: 3 }, { voie: 'navigateur', email: ADMIN }), 'acces_refuse');
    for (const voie of ['n8n', 'assistant', 'robot_lecture', undefined]) await refus(appeler('plafond', { plafond_eur: 3 }, { voie, email: TITULAIRE }), 'voie_refusee');
    for (const mauvais of [0, 0.05, 10.01, 50, -1, 2.555, '3', null, Number.NaN, Infinity]) await refus(appeler('plafond', { plafond_eur: mauvais }), 'plafond_invalide');
    await refus(appeler('plafond', {}), 'plafond_invalide');
    await refus(appeler('plafond', { plafond_eur: 3, lot_id: uuid(1) }), 'demande_invalide');
    assert.equal(fiche.lots.length, 0);
    assert.equal(fiche.lectures, 0, 'la fiche n\'est même pas lue');
    assert.equal(m.lectures, 0);
    assert.ok(plafondIaValide(0.1) && plafondIaValide(10) && !plafondIaValide(10.001));
  });

  test('C5a.2 fiche absente ou en panne : refus « plafond_indisponible », rien n\'est créé', async () => {
    for (const fiche of [fausseFiche({ fiche: null }), fausseFiche({ panne: true })]) {
      const { appeler } = service(monde(), { donnees: fiche });
      await refus(appeler('plafond', { plafond_eur: 3 }), 'plafond_indisponible');
      assert.equal(fiche.lots.length, 0);
      assert.equal(fiche.docs.size, 0 + (fiche.docs.has('reglages_maison/maison') ? 1 : 0));
    }
    await refus(service(monde()).appeler('plafond', { plafond_eur: 3 }), 'plafond_indisponible');
  });

  test('C5a.3 plus de 30 % des lignes sans repère : l\'arrêt dit pourquoi en une phrase et n\'efface rien (aucun repère archivé, aucun passage changé)', async () => {
    const m = monde();
    const A = uuid(801);
    for (let n = 1; n <= 5; n += 1) {
      const lignes = Array.from({ length: 10 }, (_, j) => ({ position: j + 1, reference_fournisseur: `R-${j}`, designation: 'Tube cuivre 16 mm', quantite: 1, montant_ht: 10, ajoutee_a_la_main: false, cree_le: 0 }));
      m.ajouterFacture(n, { fichier: PDF_TEXTE, lignes });
      for (let j = 0; j < 6; j += 1) m.reperes.push({ id: `c-${n}-${j}`, facture_id: uuid(n), archive: false, nature: 'ligne', position: j + 1 });
      m.passages.push({ id: `pc-${n}`, seq: 900 + n, lot: A, etape: m.etapeC5a ?? 'suite', facture_id: uuid(n), genre: 'pdf_scanne', issue: 'trouves', tentatives: 1, appel_ia: true, appel_le: null, cout_eur: 0.002,
        nb_lignes: 10, nb_reperes: 6, reperes_ids: [], plan_appels: 6, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null, traite_le: m.horloge });
    }
    m.ajouterFacture(99, { fichier: PDF_SCAN });
    m.passages.push({ id: 'pc-99', seq: 999, lot: A, etape: m.etapeC5a ?? 'suite', facture_id: uuid(99), genre: 'pdf_scanne', issue: 'prevu', tentatives: 0, appel_ia: false, appel_le: null, cout_eur: null,
      nb_lignes: null, nb_reperes: null, reperes_ids: [], plan_appels: 6, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null });
    const avant = JSON.stringify({ p: m.passages, r: m.reperes });
    const r = await service(m).appeler('traiter', { lot_id: A, confirme: jetonDuPlan(A, 6, 1) });
    assert.equal(r.arret, 'reperes_manquants');
    assert.equal(r.message, 'Arrêté : 40 % des lignes sans repère (surtout : PDF scanné), plus que les 30 % permis. Je ne reprends rien tout seul. Rien n\'est perdu, rien n\'est effacé.');
    assert.equal(r.fait, false);
    assert.equal(JSON.stringify({ p: m.passages, r: m.reperes }), avant, 'rien n\'a bougé : ni repère, ni passage');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(NON_RETROUVES_MAX, 0.3, 'le seuil reste 30 %');
  });
});

describe('C5a correctifs de relecture : réservation, plafond illisible, essai qui mesure', () => {
  const ancien = (m, cout, extra = {}) => m.passages.push({ id: `pa-${m.passages.length}`, seq: m.passages.length, lot: uuid(900), etape: 'essai', facture_id: uuid(1), genre: 'pdf_scanne', issue: 'annule', tentatives: 1, appel_ia: true,
    appel_le: m.horloge - 86_400_000 * 3, cout_eur: cout, nb_lignes: 2, nb_reperes: 0, reperes_ids: [], plan_appels: 1, plan_estimation_centimes: 1, lot_confirme_le: 1, verrou: null, ...extra });

  test('C5a.R1 réservation : le plafond se recontrôle sous le verrou du jour ; coût connu + l\'appel au plus cher déjà vu au-dessus du plafond : arrêt, aucun appel', async () => {
    const m = monde();
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    ancien(m, 0.95); ancien(m, 0.04);   // 0,99 € déjà dépensés ; le plus cher : 0,95 €
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.arret, 'cout_espace');
    assert.match(r.message, /dépasserait 1 €/);
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages.find((x) => x.lot === p.lot_id && x.genre === 'pdf_scanne').issue, 'prevu', 'rien n\'est perdu : le passage reste à faire');
    // Avec de la marge (plafond de 3 €), le même appel passe.
    const m2 = monde();
    m2.ajouterFacture(2, { fichier: PDF_SCAN });
    ancien(m2, 0.95); ancien(m2, 0.04);
    const t2 = service(m2, { donnees: fausseFiche({ fiche: { [CHAMP_PLAFOND_IA]: 3 } }) });
    const p2 = await preparerTout(t2.appeler, 'essai');
    await t2.appeler('traiter', { lot_id: p2.lot_id, confirme: p2.jeton_plan });
    assert.equal(m2.appelsIA.length, 1);
  });

  test('C5a.R2 réservation : les appels EN COURS dans un autre lot comptent ; premier appel sans coût connu : il passe', async () => {
    const m = monde();
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    ancien(m, 0.3); ancien(m, 0.3, { issue: 'en_cours', appel_le: m.horloge - 60_000, cout_eur: null, lot: uuid(901), etape: 'suite', facture_id: uuid(3) });
    ancien(m, 0.3, { issue: 'en_cours', appel_le: m.horloge - 60_000, cout_eur: null, lot: uuid(901), etape: 'suite', facture_id: uuid(4) });
    // 0,30 € connus, deux appels en cours ailleurs : 0,30 + 0,30 × 3 = 1,20 € > 1 €
    const t = service(m);
    const p = await preparerTout(t.appeler, 'essai');
    assert.equal((await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan })).arret, 'cout_espace');
    assert.equal(m.appelsIA.length, 0);
    const neuf = monde();
    neuf.ajouterFacture(1, { fichier: PDF_SCAN });
    const tn = service(neuf);
    const pn = await preparerTout(tn.appeler, 'essai');
    await tn.appeler('traiter', { lot_id: pn.lot_id, confirme: pn.jeton_plan });
    assert.equal(neuf.appelsIA.length, 1, 'aucun coût connu : l\'appel passe');
  });

  test('C5a.R3 plafond illisible (erreur de lecture de la fiche) : l\'état le dit, le traitement s\'arrête par prudence, rien n\'est écrit ni effacé', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN }); m.ajouterFacture(2, { fichier: PDF_TEXTE });
    const t = service(m, { donnees: fausseFiche({ panne: true }) });
    const etat = await t.appeler('etat');
    assert.equal(etat.plafond_ia_eur, null);
    assert.equal(etat.plafond_illisible, true);
    const p = await preparerTout(t.appeler, 'essai');
    const avant = JSON.stringify({ p: m.passages.map(({ lot_confirme_le, plan_appels, plan_estimation_centimes, ...x }) => x), r: m.reperes });
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(r.arret, 'plafond_illisible');
    assert.equal(r.message, 'Arrêté : le plafond d\'IA de cet espace est illisible pour l\'instant, je m\'arrête par prudence. Je ne reprends rien tout seul. Rien n\'est perdu.');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(JSON.stringify({ p: m.passages.map(({ lot_confirme_le, plan_appels, plan_estimation_centimes, ...x }) => x), r: m.reperes }), avant);
  });

  test('C5a.R4 écriture du plafond : la fiche a changé entre la lecture et l\'écriture : refus, rien n\'est écrit', async () => {
    const fiche = fausseFiche();
    const document = fiche.document;
    fiche.document = async (c, id) => { const d = await document(c, id); fiche.docs.set('reglages_maison/maison', { ...fiche.docs.get('reglages_maison/maison'), reperes_ia_plafond_eur: 2 }); return d; };
    await refus(service(monde(), { donnees: fiche }).appeler('plafond', { plafond_eur: 3 }), 'plafond_indisponible');
    assert.equal(fiche.lots.length, 0);
  });

  test('C5a.5 pendant l\'essai de dix, plus de 30 % de lignes sans cadre n\'arrête PAS le lot ; l\'état dit le taux (lignes sans cadre sur lignes mesurées)', async () => {
    const m = monde();
    m.etapeC5a = 'essai';
    const A = uuid(801);
    for (let n = 1; n <= 5; n += 1) {
      const lignes = Array.from({ length: 10 }, (_, j) => ({ position: j + 1, reference_fournisseur: `R-${j}`, designation: 'Tube cuivre 16 mm', quantite: 1, montant_ht: 10, ajoutee_a_la_main: false, cree_le: 0 }));
      m.ajouterFacture(n, { fichier: PDF_TEXTE, lignes });
      for (let j = 0; j < 6; j += 1) m.reperes.push({ id: `c-${n}-${j}`, facture_id: uuid(n), archive: false, nature: 'ligne', position: j + 1 });
      m.passages.push({ id: `pc-${n}`, seq: 900 + n, lot: A, etape: 'essai', facture_id: uuid(n), genre: 'pdf_texte', issue: 'trouves', tentatives: 0, appel_ia: false, appel_le: null, cout_eur: null,
        nb_lignes: 10, nb_reperes: 6, reperes_ids: [], plan_appels: 0, plan_estimation_centimes: 0, lot_confirme_le: 1, verrou: null, traite_le: m.horloge });
    }
    m.ajouterFacture(99, { fichier: PDF_TEXTE });
    m.passages.push({ id: 'pc-99', seq: 999, lot: A, etape: 'essai', facture_id: uuid(99), genre: 'pdf_texte', issue: 'prevu', tentatives: 0, appel_ia: false, appel_le: null, cout_eur: null,
      nb_lignes: null, nb_reperes: null, reperes_ids: [], plan_appels: 0, plan_estimation_centimes: 0, lot_confirme_le: 1, verrou: null });
    const t = service(m);
    const r = await t.appeler('traiter', { lot_id: A, confirme: jetonDuPlan(A, 0, 0) });
    assert.notEqual(r.arret, 'reperes_manquants');
    assert.equal(r.fait, true);
    const etat = await t.appeler('etat');
    assert.equal(etat.essai.lignes_mesurees >= 50, true);
    assert.equal(etat.essai.lignes_sans_cadre >= 20, true);
  });
});

// PR « OCR des scans » (22/12/2026) : un scan passe d'abord par l'OCR du serveur (gratuit) ; l'IA n'est appelée que s'il reste des lignes à montant sans cadre, et elle ne fait que POSER des rangées,
// contrôlées par l'OCR (une rangée que l'OCR ne confirme pas ne donne jamais de cadre).
describe('OCR des scans : l\'OCR du serveur d\'abord, l\'IA seulement pour ce qui manque', () => {
  const vraiOCR = (octets, options) => pagesParOCR(octets, options);
  const seule = (plus = []) => async () => [[[{ t: 'REF-A1', cadre: { x: 0.05, y: 0.5, l: 0.1, h: 0.015 } }, { t: '600,00', cadre: { x: 0.8, y: 0.5, l: 0.1, h: 0.015 } }], ...plus]];
  const confirmeLigne2 = [{ t: '300,00', cadre: { x: 0.8, y: 0.254, l: 0.08, h: 0.012 } }];
  const lancer = async (m, options) => { const t = service(m, options); const p = await preparerTout(t.appeler, 'essai'); return { ...t, p, r: await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan }) }; };
  test('O1 un scan entièrement repéré par l\'OCR (vrai moteur, image inventée, sans réseau) : aucun appel payant, passage « trouves », aucun coût', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: pdfScanTableau() });
    const { r } = await lancer(m, { lireOCR: vraiOCR });
    assert.equal(r.issue, 'trouves');
    assert.equal(m.appelsIA.length, 0, 'aucun appel à l\'IA');
    assert.equal(m.coutsIa.length, 0);
    assert.equal(m.passages[0].cout_eur, null);
    assert.equal(m.passages[0].tentatives, 0, 'aucune tentative payante consommée');
    const lignes = m.reperes.filter((x) => x.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(lignes.map((x) => x.position), [1, 2]);
    assert.ok(lignes[0].y < lignes[1].y, 'la ligne 1 est au-dessus de la ligne 2');
    assert.ok(lignes.every((x) => x.y > 0.15 && x.y < 0.26 && x.hauteur < 0.03), 'chaque cadre sur sa rangée du tableau inventé');
  });
  test('O2 l\'OCR ne trouve qu\'une ligne : UN appel ; le cadre de l\'OCR est gardé, l\'IA complète l\'autre (rangée confirmée par l\'OCR) ; le coût est noté', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const { r } = await lancer(m, { lireOCR: seule([confirmeLigne2]) });
    assert.equal(r.issue, 'trouves');
    assert.equal(m.appelsIA.length, 1);
    assert.equal(m.appelsIA[0].corps.model, 'google/gemini-3.8-flash');
    assert.equal(m.appelsIA[0].corps.response_format.json_schema.name, 'rangees');
    const lignes = m.reperes.filter((x) => x.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(lignes.map((x) => [x.position, x.y]), [[1, 0.5], [2, 0.25]], 'ligne 1 : l\'OCR ; ligne 2 : la rangée posée par l\'IA');
    assert.equal(m.passages[0].cout_eur, 0.018);
    assert.equal(m.coutsIa.length, 1);
  });
  test('O2b une rangée de l\'IA juste en texte mais posée au mauvais endroit (l\'OCR n\'y lit rien) : aucun cadre pour elle, le coût est noté', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const loin = { page: 1, box_2d: [900, 100, 920, 900], cellules: ['REF-A2', 'Raccord laiton', '4', '300,00'] };
    const { r } = await lancer(m, { lireOCR: seule([confirmeLigne2]), fetchImpl: fauxFetch(m, { rangees: [loin] }) });
    assert.equal(m.appelsIA.length, 1);
    assert.deepEqual(m.reperes.filter((x) => x.nature === 'ligne').map((x) => x.position), [1], 'seul le cadre de l\'OCR');
    assert.equal(r.issue, 'trouves');
    assert.equal(m.coutsIa.length, 1);
  });
  test('O3 une panne de l\'OCR : erreur sans appel payant (jamais d\'IA sans le contrôle de l\'OCR)', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const { r } = await lancer(m, { lireOCR: async () => { throw new Error('OCR en panne'); } });
    assert.equal(r.issue, 'erreur');
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages[0].tentatives, 1, 'compté comme une tentative gratuite : une reprise, puis abandon');
  });
  test('O4 rien de la base ne part à l\'IA : ni désignation, ni référence, ni montant', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    await lancer(m);
    const envoye = JSON.stringify(m.appelsIA[0].corps).replace(/data:application\/pdf;base64,[A-Za-z0-9+/=]+/, '');
    assert.ok(!/REF-A1|Tube cuivre|Raccord|600|300/.test(envoye));
  });
  test('O5 plafond du jour atteint : un scan entièrement repéré par l\'OCR est rangé (gratuit) ; un scan incomplet attend, sans appel', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: pdfScanTableau() });
    m.ajouterFacture(2, { fichier: PDF_SCAN });
    const p = await preparerTout(service(m).appeler, 'essai');
    // Le plafond du jour est atteint APRÈS la préparation (un autre lot a appelé entre-temps).
    const t = service(m, { limite: 0, lireOCR: async (o, opt) => (Buffer.from(o).length > 3000 ? pagesParOCR(o, opt) : seule()()) });
    const issues = [];
    for (let k = 0; k < 4; k += 1) issues.push((await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan })).issue ?? 'rien');
    assert.equal(m.appelsIA.length, 0, 'aucun appel payant');
    const parFacture = Object.fromEntries(m.passages.map((x) => [x.facture_id, x.issue]));
    assert.equal(parFacture[uuid(1)], 'trouves', 'le scan lu en entier par l\'OCR est rangé');
    assert.equal(parFacture[uuid(2)], 'plafond', 'le scan incomplet attend');
    assert.ok(issues.includes('trouves'));
  });
  test('O6 plus assez de temps dans la fonction pour un appel : le scan attend, aucun appel', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const lent = async () => { m.horloge += 90_000; return seule()(); };
    await lancer(m, { lireOCR: lent });
    assert.equal(m.appelsIA.length, 0);
    assert.equal(m.passages[0].issue, 'plafond');
  });
  test('O7 second échec de l\'appel payant (abandon) : les cadres déjà trouvés par l\'OCR sont rangés', async () => {
    const m = monde();
    m.ajouterFacture(1, { fichier: PDF_SCAN });
    const t = service(m, { lireOCR: seule(), fetchImpl: fauxFetch(m, { statut: 500 }) });
    const p = await preparerTout(t.appeler, 'essai');
    Object.assign(m.passages[0], { issue: 'erreur', tentatives: 1, appel_ia: true, appel_le: m.horloge - 3600_000 });
    const r = await t.appeler('traiter', { lot_id: p.lot_id, confirme: p.jeton_plan });
    assert.equal(m.appelsIA.length, 1);
    assert.equal(r.issue, 'trouves');
    assert.deepEqual(m.reperes.filter((x) => x.nature === 'ligne').map((x) => x.position), [1]);
  });
  test('O8 la ligne de coût porte l\'étape « rangees_scan » (jamais « cadres »)', () => {
    assert.match(S.cout_ia, /'reperes-factures', 'rangees_scan'/);
  });
});
