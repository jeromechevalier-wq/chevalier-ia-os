// C3d : un SCAN déjà rangé, d'un fournisseur dont la règle relit ses scans, est relu une fois avec sa consigne, sur ordre (relecture-facture.js avec `ia`, relecture-scan-lot.js, le lanceur).
// Critères RS-1 à RS-21 (RS-19 est une mesure sur de vraies factures, hors dépôt). PDF, lectures et montants INVENTÉS ; le client d'IA est FAUX (aucun appel réel) ; le moteur est le vrai.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { lireFacture, ErreurIaTransitoire } from '../functions/src/base/lecture-factures/moteur.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { relireParCode, scanRelisible, empreinteLecture, empreinteEssai, garderTauxRanges, garderEcoTaxes, ecoTaxesReunies, lignesInterimAGarder, garderSituation, garderLignesPourBons, garderLignesCompletees, SQL_CORRECTIONS_ENTETE, SQL_CADRES_A_REPOSER, deciderRelecture, SQL_CADRES_DES_LIGNES, SQL_CORRECTIONS_EN_VIGUEUR, sommeExacte, avancementEnPourcentage, RAISONS_CODE, RAISONS_SCAN, RAISONS_SANS_APPEL, RAISONS_EN_FRANCAIS, SIGNALEMENTS_CODE } from '../functions/src/base/relecture-facture.js';
import {
  relireScansLot, iaPourScan, modeDemande, empreintesEssai, essaiCouvreScans, texteRapportScans, noterCoutScan, ROBOT_SCANS, WORKFLOW_SCAN, SQL_DEPENSE_SCANS, SQL_MOYENNE_SCANS, SQL_COUT_SCAN,
  LOT_SCANS_MAX, PLAFOND_TOTAL_SCANS_EUR, COUT_INCONNU_EUR, LOT_TOUS_MAX, PLAFOND_TOTAL_TOUS_EUR, SQL_SCANS_CANDIDATS, partDe, dejaVuesEssai, aEcrireEssai,
} from '../functions/src/base/relecture-scan-lot.js';
import { SQL_REPERES } from '../functions/src/base/factures-reperes.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { CONFIG, JEROME, F1, F2, F3, SCAN, SCAN_NEUF, facture, detail, fauxMonde } from './faux-relecture-code.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(path.join(racine, f), 'utf8');
const ROUTINE = { voie: 'routine', utilisateur: 'robot:routine' };
const VERSION = 'abcdef012345';
const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'lafarge');   // une règle qui relit ses scans et sait prouver un avoir
const SIREN = REGLE.sirens[0];
const NUMERO = '9000000001';
const IDENTITE = { siren: '999999999', siret: null, noms: ['Client Exemple'] };
const OCTETS_SCAN = Buffer.from(pdf({ texte: '' }));

/** La réponse INVENTÉE de l'IA : deux lignes de bon et une éco-participation, 130 € HT. */
const LU = (plus = {}) => ({
  fournisseur: 'Fournisseur Exemple', siret: `${SIREN}00011`, siren: SIREN, numero: NUMERO, date: '2026-06-30', total_ht: 130, total_tva: 26, total_ttc: 156,
  destinataire: { nom: 'Client Exemple', siren: '999999999' },
  lignes: [
    { designation: 'BETON ESSAI', quantite: 2, unite: 'M3', prix_unitaire_ht: 50, total_ht: 100, taux_tva: 20 },
    { designation: 'Surcharge energie', quantite: 5, unite: 'M3', prix_unitaire_ht: 4, total_ht: 20, taux_tva: 20 },
    { designation: 'Eco-participation', total_ht: 10, taux_tva: 20, frais: true },
  ], ...plus,
});
const AVOIR = (plus = {}) => LU({ total_ht: -130, total_tva: -26, total_ttc: -156, titre_document: `AVOIR Nº ${NUMERO}`, mention_net: 'NET A VOTRE CREDIT', ...plus });
const autreLigne = (i, plus) => LU({ lignes: LU().lignes.map((l, k) => (k === i ? { ...l, ...plus } : l)) });

/** Les lignes RANGÉES : sans quantité ni prix, comme une lecture sans la consigne. */
const range = (n, designation, montant, plus = {}) => ({ id: `ligne-${n}`, position: n, reference_fournisseur: null, designation, quantite: null, unite: null, prix_unitaire_ht: null, remise_pct: null,
  montant_ht: montant, taux_tva: 20, ...plus });
const RANGEES = () => [range(1, 'BETON ESSAI', 100), range(2, 'Surcharge energie', 20), range(3, 'Eco-participation', 10)];
const AFFICHE = (plus = {}, ex = {}) => ({ numero: NUMERO, date_facture: '2026-06-30', fournisseur: 'Fournisseur Exemple', montant_ht: 130, montant_tva: 26, montant_ttc: 156, type_document: 'facture',
  extraction: { lecture: 'ia', regle_fournisseur: null, fournisseur: { siren: SIREN }, ...ex }, ...plus });
const FACTURE = (plus = {}) => facture({ lignes: RANGEES(), affiche: AFFICHE(), ...plus });

/** Le faux client : une réponse par appel (objet = lecture ; Error = l'appel échoue). `cout` : dollars, null = coût inconnu. */
function fauxClient(reponses, { cout = 0.01 } = {}) {
  const suite = [...reponses];
  const vus = [];
  return { vus, completer: async (d) => {
    vus.push(d);
    assert.ok(suite.length, 'appel à l\'IA de trop');
    const r = suite.shift();
    if (r instanceof Error) throw r;
    return { texte: JSON.stringify(r), ...(cout === null ? {} : { cout_dollars: cout }), jetons_entree: 1, jetons_sortie: 1, id: `gen-${vus.length}-${Math.random()}`, modele: d.modele };
  } };
}
/** Le faux monde, plus ce que cette porte lit et écrit : les coûts (table `couts`), les liens d'article (`f.liens`), les lignes qui portent un cadre jaune (`f.cadresSurLignes`, avec l'option `cadres`), le fichier (`f.octets`). `ordre` : les écritures dans l'ordre. */
function monde(factures, options = {}) {
  const m = fauxMonde({ factures, installee141: true, ...options });
  const couts = options.couts ?? [];
  const ordre = [];
  const base = m.ouvrirConnexion;
  const ouvrirConnexion = async () => {
    const cx = await base();
    let role = null;
    return { ...cx, async interroger(sql, v = []) {
      const r = /^set local role (\w+)/.exec(sql);
      if (r) role = r[1];
      if (/^(insert|update|delete)|journaliser_modification|remplacer_lignes|relier_lignes|noter_reperes|regroupement_suit_reference\(\$1/.test(sql)) ordre.push({ role, sql, v });
      if (sql === SQL_COUT_SCAN) {
        if (options.erreurCout) throw options.erreurCout;
        if (couts.some((c) => c.ref === v[9])) throw Object.assign(new Error('doublon'), { code: '23505' });
        couts.push({ workflow: WORKFLOW_SCAN, facture: v[0], etape: v[1], cout: v[6], ref: v[9], role });
        return { rows: [] };
      }
      if (sql === SQL_DEPENSE_SCANS) return { rows: [{ total: couts.filter((c) => c.workflow === WORKFLOW_SCAN).reduce((t, c) => t + (c.cout ?? v[0]), 0) }] };
      if (sql === SQL_MOYENNE_SCANS) { const k = couts.filter((c) => c.cout !== null); return { rows: [{ moyenne: k.length ? k.reduce((t, c) => t + c.cout, 0) / k.length : null }] }; }
      if (sql === SQL_CORRECTIONS_ENTETE) return { rows: factures[v[0]].corrections ?? [] };   // au réemploi seulement
      if (sql === SQL_CORRECTIONS_EN_VIGUEUR) return { rows: options.correctionsIllisibles ? [] : [{ corrigee: factures[v[0]].enteteCorrigee === true }] };
      if (sql === SQL_CADRES_DES_LIGNES) {
        assert.equal(role, 'porte', 'les cadres se lisent sous la porte');
        if (options.cadresIllisibles) return { rows: [] };
        return { rows: [{ n: (factures[v[0]].cadresSurLignes ?? []).filter((id) => !v[1].includes(id)).length }] };
      }
      // Les cadres à reposer (facture de situation) : `f.cadresAReposer`, et la table des cadres telle que noterReperesFacture l'interroge.
      if (sql === SQL_CADRES_A_REPOSER) return { rows: factures[v[0]].cadresAReposer ?? [] };
      if (sql === SQL_REPERES.installee && options.cadres) return { rows: [{ installe: true, t: true }] };
      if (sql === SQL_REPERES.positions_eco) return { rows: [] };
      if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures: ['ligne', 'bl', 'chantier', 'facture', 'date'] }] };
      if (sql === SQL_REPERES.noter && options.cadres) { m.ecritures.reperes.push({ role, valeurs: v }); return { rows: [{ r: { notes: JSON.parse(v[1]).length - (options.cadreRate ? 1 : 0), archives: 0 } }] }; }
      if (sql.startsWith('with anciennes as')) {
        assert.equal(role, 'porte', 'les liens se lisent sous la porte');
        m.posees = JSON.parse(v[1]);
        return { rows: (factures[v[0]].liens ?? []).map((l) => ({ ...l, gardee: v[2].includes(l.id) })) };
      }
      return cx.interroger(sql, v);
    } };
  };
  const stockage = { async lire(_s, chemin) { const id = /essai\/([0-9a-f-]+)\.pdf/.exec(chemin)?.[1]; const f = factures[id]; return !f || f.sansFichier ? null : { contenu: f.octets ?? OCTETS_SCAN }; } };
  return { ...m, m, couts, ordre, stockage, acces: creerAccesBase({ ouvrirConnexion }) };
}
/** Une relecture par la porte. `mode` : essai (défaut), pour_de_bon ou compter. Le pour de bon reçoit la lecture rangée par l'essai (`lecture`) ; il n'a pas de client d'IA. */
async function relire(f, reponses, { mode = 'essai', empreinte, lecture = {}, options = {}, w = monde({ [F1]: f }, options), client = fauxClient(reponses), avecAcceptees = false, tousFournisseurs = false, bonsSeulement = false, reemploi = false, espace = IDENTITE, moteur = lireFacture, version = VERSION, plus = {} } = {}) {
  const r = await relireParCode({ lireFacture: moteur, acces: w.acces, robot: ROBOT_SCANS, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu: 'lot', stockage: w.stockage, espace, versionRegles: version,
    ecrire: mode === 'pour_de_bon', maintenant: () => Date.parse('2026-12-23T10:00:00Z'),
    ia: { ...iaPourScan({ mode, client, modele: 'essai/principal', modeleSecours: 'essai/secours', avecAcceptees, tousFournisseurs, bonsSeulement, reemploi, empreinteAttendue: empreinte ?? null, lectureEssai: lecture }), ...plus } });
  return { r, w, client };
}
/** Ce que le fichier de l'essai rend au pour de bon : passé par du JSON, comme sur le disque. */
const surDisque = (r) => JSON.parse(JSON.stringify(r.lecture_essai));
/** Essai, puis pour de bon avec l'empreinte et la lecture de l'essai : aucune réponse d'IA n'est donnée au second (un appel ferait échouer le test). */
async function pourDeBon(faire, reponses, options = {}) {
  const essai = await relire(faire(), reponses, options);
  return { essai, ...(await relire(faire(), [], { ...options, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r) })) };
}
const surFacture = (w) => w.ordre.filter((q) => q.sql !== SQL_COUT_SCAN);
const ecritMetier = (w) => w.ecritures.scans.length + w.ecritures.remplacements.length + w.ecritures.relier.length;
const sansAppel = async (f, raison, o = {}) => {
  for (const mode of ['essai', 'pour_de_bon', 'compter']) {
    const { r, w, client } = await relire(f, [], { mode, empreinte: 'a'.repeat(64), ...o });
    assert.deepEqual([r.sans_appel, r.ecrit, client.vus.length, w.ordre.length], [raison, false, 0, 0], `${raison} ${mode}`);
    assert.ok(RAISONS_SANS_APPEL.includes(raison));
  }
};
const AVANT = [LU(), LU()];

describe('RS-1 à RS-4 : sans `ia` rien ne change ; les contrôles gratuits', () => {
  test('RS-1 sans `ia`, un scan est gardé comme aujourd\'hui, sans clé de plus ; seul relecture-scan-lot.js fabrique `ia`', async () => {
    const w = monde({ [F1]: FACTURE() });
    const commun = { lireFacture, acces: w.acces, robot: ROBOT_SCANS, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu: 'lot', stockage: w.stockage, espace: IDENTITE, versionRegles: VERSION };
    const r = await relireParCode(commun);
    assert.deepEqual([r.resultat, r.raisons], ['gardee', ['pdf']]);
    for (const c of ['sans_appel', 'relisible', 'appels', 'regle', 'empreinte', 'liens_articles']) assert.ok(!Object.hasOwn(r, c), c);
    await relireParCode({ ...commun, ecrire: true });
    assert.ok(!Object.hasOwn(w.ecritures.fiches[0].apres, 'relecture_par'));
    assert.equal(w.couts.length, 0);
    // Le mot du repère : « code » sans cette porte.
    const d = deciderRelecture({ etat: { statut: 'a_valider', cles_a_jour: true }, affiche: { id: SCAN, ...AFFICHE() }, rangees: RANGEES(), repere: { le: 'L', scan: SCAN },
      document: { scan: { ...AFFICHE(), extraction: { fournisseur: { siren: SIREN } } }, lignes: [range(1, 'X', 130, { quantite: 1, prix_unitaire_ht: 130 })] } });
    assert.equal(d.ajout.relecture.lecture, 'code');
    for (const f of ['functions/src/base/relecture-code-lot.js', 'outils/base/relire-par-code-lot.mjs', 'functions/src/base/lot-fournisseur.js', 'outils/base/lot-fournisseur.mjs']) assert.doesNotMatch(lire(f), /\bia\s*[:,}]|iaPourScan|relecture-scan-lot/, f);
    const source = lire('functions/src/base/relecture-facture.js');
    assert.doesNotMatch(source.slice(source.indexOf('export async function relireFacture('), source.indexOf('export const RELEVES_070')), /\bia\s*[:,}]/, 'relireFacture');
    const appelants = [];
    const parcourir = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === 'partage') continue; const c = path.join(d, e.name); if (e.isDirectory()) parcourir(c); else if (/\.m?js$/.test(e.name) && !e.name.startsWith('tester') && /iaPourScan/.test(readFileSync(c, 'utf8'))) appelants.push(path.relative(racine, c)); } };
    for (const d of ['functions/src', 'outils/base', 'js']) parcourir(path.join(racine, d));
    assert.deepEqual(appelants.sort(), ['functions/src/base/relecture-scan-lot.js', 'outils/base/relire-scans-lot.mjs']);
  });
  test('RS-1 un appelant qui oublie une garde est refusé avant toute lecture (erreur de programmation)', async () => {
    const w = monde({ [F1]: FACTURE() });
    for (const o of [{ mode: 'pour_de_bon' }, { mode: 'pour_de_bon', empreinte: 'a'.repeat(64), lecture: null }, { espace: null }, { plus: { jugerRecul: null } }, { plus: { noterCout: null } }, { plus: { client: null } }]) await assert.rejects(relire(FACTURE(), [], { w, ...o }), TypeError);
    await assert.rejects(relire(FACTURE(), [], { w, mode: 'pour_de_bon', plus: { compter: true } }), TypeError);
    assert.equal(w.ouvertures.n, 0);
  });
  test('RS-2 un PDF à texte ou un fichier électronique ne paie jamais ; un vrai scan à la porte fermée rend « pdf » et reste relisible', async () => {
    await sansAppel(FACTURE({ octets: Buffer.from(pdf({ texte: 'Facture inventée avec bien plus de quarante caractères de texte lisible' })) }), 'pas_un_scan');
    await sansAppel(FACTURE({ octets: Buffer.from(pdf({ texte: '', joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX() }] })) }), 'pas_un_scan');
    // Lu par le code (un document) : jamais d'appel, et rien n'est écrit par cette porte.
    await sansAppel(FACTURE(), 'pas_un_scan', { moteur: async () => ({ ok: true, scan: { ...AFFICHE(), extraction: { lecture: 'code', fournisseur: { siren: SIREN } } }, lignes: [range(1, 'X', 130)] }) });
    await sansAppel(FACTURE({ sansFichier: true }), 'fichier');
    const { r, client } = await relire(FACTURE(), [], { mode: 'compter' });
    assert.deepEqual([r.raisons, r.relisible, r.sans_appel, client.vus.length], [['pdf'], true, undefined, 0]);
  });
  test('RS-2 bis sans `ia` : un PDF à texte que seule l\'IA saurait lire dit « besoin_ia » ; un scan garde « pdf »', async () => {
    for (const [octets, raison] of [[Buffer.from(pdf({ texte: 'Facture inventée avec bien plus de quarante caractères de texte lisible' })), 'besoin_ia'], [OCTETS_SCAN, 'pdf']]) {
      const w = monde({ [F1]: FACTURE({ octets }) });
      const r = await relireParCode({ lireFacture, acces: w.acces, robot: ROBOT_SCANS, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu: 'lot', stockage: w.stockage, espace: IDENTITE, versionRegles: VERSION });
      assert.deepEqual(r.raisons, [raison]);
    }
  });
  test('RS-3 sans SIREN rangé, inversion, doute, fournisseur écarté, ou règle qui ne relit pas ses scans : aucun appel', async () => {
    const autre = REGLES_FOURNISSEURS.find((x) => x.relireLesScans !== true && x.sirens?.length);
    for (const ex of [{ fournisseur: {} }, { inversion: 'x' }, { fournisseur_doute: 'x' }, { fournisseur_ecarte: 'x' }, { fournisseur: { siren: autre.sirens[0] } }]) {
      const f = FACTURE({ affiche: AFFICHE({}, ex) });
      await sansAppel(f, 'sans_regle');
      assert.equal((await relire(f, [])).r.resultat, 'gardee');
    }
  });
  test('RS-4 et RS-9 archivée, saisie à la main, références pas à jour, rejetée, pas « à valider », pas lue par l\'IA : aucun appel, rien d\'écrit', async () => {
    await sansAppel(FACTURE({ archivee: true }), 'archivee');
    await sansAppel(FACTURE({ main: true }), 'saisie_a_la_main');
    await sansAppel(FACTURE({ cles_a_jour: false }), 'cles');
    await sansAppel(FACTURE({ statut: 'refusee' }), 'rejetee', { avecAcceptees: true });
    await sansAppel(FACTURE({ statut: 'acceptee' }), 'pas_a_valider');
    await sansAppel(FACTURE({ affiche: AFFICHE({}, { lecture: 'code' }) }), 'pas_un_scan_lu_par_ia');
    await sansAppel(FACTURE({ affiche: AFFICHE({ extraction: null }) }), 'pas_un_scan_lu_par_ia');
    const { r } = await relire(FACTURE({ statut: 'acceptee' }), AVANT, { avecAcceptees: true });
    assert.equal(r.resultat, 'lignes_remplacees');
  });
});

describe('RS-5, RS-6, RS-10 à RS-12 : ce qui est gardé, ce qui est remplacé', () => {
  test('RS-5 relecture pas gardée par le moteur : « relecture_non_retenue », rien d\'écrit sur la facture, coût noté', async () => {
    const cas = { 'somme fausse': LU({ total_ht: 999 }), 'autre total': LU({ total_ht: 120, total_tva: 24, total_ttc: 144, lignes: LU().lignes.slice(0, 2) }), 'échec technique': new Error('503') };
    for (const [quoi, seconde] of Object.entries(cas)) {
      const { r, w } = await relire(FACTURE(), [LU(), seconde]);
      assert.deepEqual([r.resultat, r.raisons, r.ecrit, r.empreinte, r.lecture_essai], ['gardee', ['relecture_non_retenue'], false, undefined, undefined], quoi);
      assert.equal(ecritMetier(w), 0, quoi);
      assert.equal(w.couts.length, seconde instanceof Error ? 1 : 2, quoi);
      assert.equal(w.ecritures.fiches.length, 0, 'sans empreinte : jamais de pour de bon, donc jamais de fiche');
    }
    // La première lecture ne tombe pas juste et la relecture donne un autre numéro : un PDF à plusieurs documents est possible.
    assert.deepEqual((await relire(FACTURE(), [LU({ total_ttc: 999, numero: '9000000002' }), LU()])).r.raisons, ['relecture_non_retenue']);
    // Plusieurs documents, relecture pas lancée (une seule lecture), réponse illisible.
    const vrai = async (d) => lireFacture(d);
    assert.deepEqual((await relire(FACTURE(), AVANT, { moteur: async (d) => ({ ...(await vrai(d)), ...(d.modele === 'aucun' ? {} : { autres: [{}] }) }) })).r.raisons, ['relecture_non_retenue']);
    assert.deepEqual((await relire(FACTURE(), [LU({ siren: null, siret: null })])).r.raisons, ['relecture_non_retenue']);
    assert.deepEqual((await relire(FACTURE(), [{}])).r.raisons, ['relecture_non_retenue']);
  });
  test('RS-6 relecture gardée, même en-tête, lignes différentes : lignes remplacées, fiche d\'enquête complète, puis liens refaits', async () => {
    const { essai, r, w, client } = await pourDeBon(() => FACTURE(), AVANT);
    assert.deepEqual([essai.r.resultat, essai.r.ecrit, essai.r.lignes], ['lignes_remplacees', false, { avant: 3, apres: 3 }]);
    assert.deepEqual([r.resultat, r.ecrit, r.fiche, r.appels, r.regle], ['lignes_remplacees', true, true, 0, REGLE.id]);
    assert.deepEqual([essai.r.appels, essai.client.vus.length, client.vus.length, w.couts.length], [2, 2, 0, 0], 'le pour de bon ne paie rien');
    assert.deepEqual(w.ecritures.remplacements[0].lignes.map((l) => [l.quantite, l.prix_unitaire_ht, l.montant_ht]), [[2, 50, 100], [5, 4, 20], [null, null, 10]]);
    const { ajout } = w.ecritures.scans[0];
    assert.deepEqual([ajout.regle_fournisseur, ajout.relecture.lecture, ajout.relecture.scan, Object.hasOwn(ajout, 'lecture')], [REGLE.id, 'ia_regle', SCAN, false]);
    assert.deepEqual([ajout.relecture.lignes_remplacees_par_ia, ajout.relecture.lignes_remplacees, ajout.relecture.bons_par_code], [{ avant: 3, apres: 3 }, undefined, undefined], 'jamais dit « lu par le code »');
    const { avant, apres, qui } = w.ecritures.fiches[0];
    assert.deepEqual([qui, apres.lance_par, apres.demandee_par_ou, apres.version_regles, apres.regle_fournisseur, apres.relecture_par, apres.resultat], [JEROME, JEROME, 'lot', VERSION, REGLE.id, 'ia_regle', 'lignes_remplacees']);
    assert.deepEqual([avant.lignes.length, avant.scan_id, apres.lignes.length, apres.scan_id, apres.lecture_du_jour.lignes.length], [3, SCAN, 3, SCAN_NEUF, 3]);
    assert.equal(w.ecritures.relier.length, 1);
    assert.equal(w.ecritures.reperes.length, 0, 'les cadres jaunes ne sont pas posés ici');
  });
  test('RS-6 des bons complétés par la relecture de l\'IA ne sont jamais dits « lus par le code » (les cadres des bons s\'y fient)', () => {
    const ligne = range(1, 'X', 130, { quantite: 1, prix_unitaire_ht: 130 });
    const trace = (lecture, ancienne = {}, bons = [{ numero: 'B1', lignes: [1] }]) => deciderRelecture({ etat: { statut: 'a_valider', cles_a_jour: true }, affiche: { id: SCAN, ...AFFICHE({}, ancienne) }, rangees: [ligne],
      repere: { le: 'L', scan: SCAN, ...(lecture ? { lecture } : {}) }, document: { scan: { ...AFFICHE(), extraction: { fournisseur: { siren: SIREN }, bons, regle_fournisseur: REGLE.id } }, lignes: [ligne] } }).ajout?.relecture;
    assert.equal(trace('ia_regle').lecture, 'ia_regle');
    assert.equal(trace('ia_regle').bons_par_code, undefined);
    assert.equal(trace('ia_regle', { relecture: { bons_par_code: true } }).bons_par_code, undefined);
    assert.equal(trace(null).bons_par_code, true, 'par le code : comme avant');
  });
  test('RS-10 en-tête relu différent du scan AFFICHÉ (un centime, un chiffre du numéro, la date, la TVA absente) : gardée, rien d\'écrit, coût noté', async () => {
    for (const [plus, raison] of [[{ montant_ttc: 156.01 }, 'totaux_differents'], [{ montant_ht: 129.99 }, 'totaux_differents'], [{ montant_tva: null }, 'totaux_differents'], [{ date_facture: '2026-06-29' }, 'totaux_differents'], [{ numero: '9000000007' }, 'numero_different']]) {
      const { essai, r, w } = await pourDeBon(() => FACTURE({ affiche: AFFICHE(plus) }), AVANT);
      assert.deepEqual([r.resultat, r.raisons, ecritMetier(w), essai.w.couts.length], ['gardee', [raison], 0, 2], JSON.stringify(plus));
    }
  });
  test('RS-11 un avoir rangé ne devient jamais une facture ; une facture ne devient un avoir qu\'avec la preuve du moteur', async () => {
    const a = await pourDeBon(() => FACTURE({ affiche: AFFICHE({ type_document: 'avoir' }) }), AVANT);
    assert.deepEqual([a.r.raisons, ecritMetier(a.w)], [['avoir_garde'], 0]);
    // Les DEUX lectures disent « avoir » : le moteur ne pose pas l'avertissement de passage.
    const s = await pourDeBon(() => FACTURE(), [AVOIR(), AVOIR()]);
    assert.deepEqual([s.r.raisons, s.r.signalements, ecritMetier(s.w)], [['avoir_sans_preuve'], ['a_reprendre_a_la_main'], 0]);
    const p = await pourDeBon(() => FACTURE(), [LU(), AVOIR()]);
    assert.equal(p.r.resultat, 'lignes_remplacees+type_change');
    assert.deepEqual([p.w.ecritures.scans[0].type, p.w.ecritures.scans[0].ajout.relecture.type_change], ['avoir', true]);
    for (const [plus, raison] of [[{ tresorerie: true }, 'tresorerie_engagee'], [{ type_corrige: true }, 'type_corrige']]) {
      const g = await pourDeBon(() => FACTURE(plus), [LU(), AVOIR()]);
      assert.deepEqual([g.r.raisons, ecritMetier(g.w)], [[raison], 0]);
    }
    await sansAppel(FACTURE({ main: true }), 'saisie_a_la_main');
  });
  test('RS-12 une relecture moins bonne que ce qui est rangé : « recul », rien d\'écrit, en essai comme pour de bon', async () => {
    // L'éco-participation rangée AVEC sa quantité et son prix ; la relecture les vide.
    const faire = () => FACTURE({ lignes: [...RANGEES().slice(0, 2), range(3, 'Eco-participation', 10, { quantite: 5, unite: 'M3', prix_unitaire_ht: 2 })] });
    const { essai, r, w } = await pourDeBon(faire, AVANT);
    for (const x of [essai.r, r]) assert.deepEqual([x.resultat, x.raisons, x.ecrit], ['gardee', ['recul'], false]);
    assert.equal(ecritMetier(w), 0);
    assert.equal(w.ecritures.fiches[0].apres.regle_fournisseur, REGLE.id);
  });
});

describe('TT : le taux de TVA déjà rangé d\'une ligne que la relecture rend sans taux', () => {
  const SANS_TAUX = (plus = {}) => autreLigne(2, { taux_tva: null, ...plus });
  test('TT-1 un seul défaut, le taux de la ligne de taxe revient vide : la relecture s\'écrit, avec le taux rangé, dit dans l\'analyse ; l\'essai et le pour de bon disent la même chose', async () => {
    const { essai, r, w, client } = await pourDeBon(() => FACTURE(), [SANS_TAUX(), SANS_TAUX()]);
    assert.deepEqual([essai.r.resultat, essai.r.raisons, r.resultat, r.ecrit, client.vus.length], ['lignes_remplacees', [], 'lignes_remplacees', true, 0]);
    const l = w.ecritures.remplacements[0].lignes;
    assert.deepEqual(l.map((x) => x.taux_tva), [20, 20, 20]);
    assert.deepEqual([l[0].quantite, l[0].prix_unitaire_ht, l[2].quantite, l[2].montant_ht], [2, 50, null, 10]);
    assert.deepEqual(w.ecritures.scans[0].ajout.relecture.taux_tva_gardes, [3]);
    assert.deepEqual(l, surDisque(essai.r).document.lignes);
    assert.equal(r.empreinte, essai.r.empreinte);
  });
  test('TT-2 un taux rendu par la relecture n\'est jamais remplacé, et rien n\'est ajouté à l\'analyse', async () => {
    const { w } = await pourDeBon(() => FACTURE(), [SANS_TAUX({ taux_tva: 10 }), SANS_TAUX({ taux_tva: 10 })]);
    assert.equal(w.ecritures.remplacements[0].lignes[2].taux_tva, 10);
    assert.ok(!('taux_tva_gardes' in w.ecritures.scans[0].ajout.relecture));
  });
  test('TT-3 aucun taux rangé : il reste vide, jamais déduit des autres lignes', async () => {
    const { w } = await pourDeBon(() => FACTURE({ lignes: [...RANGEES().slice(0, 2), range(3, 'Eco-participation', 10, { taux_tva: null })] }), [SANS_TAUX(), SANS_TAUX()]);
    assert.deepEqual(w.ecritures.remplacements[0].lignes.map((x) => x.taux_tva), [20, 20, null]);
  });
  test('TT-4 les autres protections restent : autre désignation, ou quantité et prix vidés en plus du taux : « recul », rien d\'écrit', async () => {
    const autre = SANS_TAUX({ designation: 'Frais de dossier' });
    const nus = () => FACTURE({ lignes: [...RANGEES().slice(0, 2), range(3, 'Eco-participation', 10, { quantite: 5, unite: 'M3', prix_unitaire_ht: 2 })] });
    for (const [faire, lue] of [[() => FACTURE(), autre], [nus, SANS_TAUX()]]) {
      const { essai, r, w } = await pourDeBon(faire, [lue, lue]);
      for (const x of [essai.r, r]) assert.deepEqual([x.resultat, x.raisons, x.ecrit], ['gardee', ['recul'], false]);
      assert.equal(ecritMetier(w), 0);
    }
  });
  test('TT-5 la fonction seule : montant, désignation, valeurs changées, lignes en double, ordre, zéro ; les lignes reçues ne changent pas', () => {
    const lue = (designation, montant, plus = {}) => range(0, designation, montant, { taux_tva: null, ...plus });
    const g = (lignes, rangees) => { const copie = JSON.stringify(lignes); const r = garderTauxRanges(lignes, rangees); assert.equal(JSON.stringify(lignes), copie); return [r.lignes.map((l) => l.taux_tva), r.gardes]; };
    const T = range(1, 'Taxe éco', 10);
    assert.deepEqual(g([lue('AUTRE', 5), lue('TAXE  ECO', 10)], [T]), [[null, 20], [2]], 'ailleurs, casse, accent et espaces');
    assert.deepEqual(g([lue('Taxe éco', 10)], [{ ...T, taux_tva: 0 }]), [[0], [1]], 'zéro est un taux');
    assert.deepEqual(g([lue('Taxe éco', 10)], [{ ...T, taux_tva: '20.00' }]), [[20], [1]], 'nombre rendu en texte par la base');
    assert.deepEqual(g([lue('Taxe éco', 10, { quantite: 2, prix_unitaire_ht: 5 })], [T]), [[20], [1]], 'une valeur vide peut se remplir');
    for (const [nom, l, r] of [
      ['un centime', [lue('Taxe éco', 10.01)], [T]], ['un chiffre du libellé', [lue('Taxe éco 2', 10)], [T]], ['sans montant', [lue('Taxe éco', null)], [{ ...T, montant_ht: null }]], ['sans libellé', [lue('', 10)], [{ ...T, designation: '' }]],
      ['quantité changée', [lue('Taxe éco', 10, { quantite: 2 })], [{ ...T, quantite: 1 }]], ['référence vidée', [lue('Taxe éco', 10)], [{ ...T, reference_fournisseur: 'R1' }]], ['remise vidée', [lue('Taxe éco', 10)], [{ ...T, remise_pct: 5 }]],
      ['une ligne de plus', [lue('Taxe éco', 10), lue('Taxe éco', 10)], [T]], ['deux taux', [lue('Taxe éco', 10), lue('Taxe éco', 10)], [T, { ...T, taux_tva: 10 }]], ['un taux vide', [lue('Taxe éco', 10), lue('Taxe éco', 10)], [T, { ...T, taux_tva: null }]], ['rien de rangé', [lue('Taxe éco', 10)], []],
    ]) assert.deepEqual(g(l, r), [l.map(() => null), []], nom);
    assert.deepEqual(g([lue('Taxe éco', 10), lue('Taxe éco', 10)], [T, T]), [[20, 20], [1, 2]], 'doubles au même taux');
    assert.deepEqual(g([lue('Taxe éco', 10, { taux_tva: 10 }), lue('Taxe éco', 10)], [T, T]), [[10, null], []], 'une jumelle relue à un autre taux : doute, rien de gardé');
    assert.deepEqual(g([lue('Taxe éco', 10, { taux_tva: 20 }), lue('Taxe éco', 10)], [T, T]), [[20, 20], [2]], 'une jumelle relue au même taux');
  });
});

describe('GR : ce qui est déjà rangé et que la relecture ne rend pas (factures inventées)', () => {
  const TOUS = { tousFournisseurs: true };
  const AUTRE = '123456782';
  const sans = (lignes, plus = {}) => FACTURE({ lignes, affiche: AFFICHE({}, { fournisseur: { siren: AUTRE } }), ...plus });
  const lu = (lignes) => ({ ...LU({ lignes }), siret: `${AUTRE}00011`, siren: AUTRE });
  const copie = (v) => JSON.parse(JSON.stringify(v));

  // ---- (1) la taxe dont le nom change
  const T = (plus = {}) => range(3, 'Taxe affectée (taux 0,33 %)', 10, plus);
  const relue = (designation, plus = {}) => range(3, designation, 10, { taux_tva: null, ...plus });
  const taux = (lignes, rangees) => garderTauxRanges(lignes, rangees).lignes.map((l) => l.taux_tva);
  test('GR-1 une taxe dont l\'IA change le nom se reconnaît à son montant : son taux est gardé, son nouveau nom reste', async () => {
    const { r, w } = await pourDeBon(() => FACTURE({ lignes: [...RANGEES().slice(0, 2), T()] }), [0, 1].map(() => autreLigne(2, { designation: 'Montant taxe affectée', taux_tva: null })));
    assert.deepEqual([r.resultat, r.ecrit], ['lignes_remplacees', true], JSON.stringify(r));
    const l = w.ecritures.remplacements[0].lignes[2];
    assert.deepEqual([l.designation, l.taux_tva, w.ecritures.scans[0].ajout.relecture.taux_tva_gardes], ['Montant taxe affectée', 20, [3]]);
  });
  test('GR-1 dans le doute, aucun taux : autre taxe, pas une taxe, chiffre de plus, montant porté deux fois ou nul, quantité changée, taux de la taxe rangé à la place de celui de la TVA', () => {
    assert.deepEqual(taux([relue('Montant taxe affectée')], [T()]), [20]);
    for (const [nom, l, r] of [
      ['autre taxe', [relue('Taxe sur les emballages')], [T()]], ['pas une taxe', [relue('Montant affectée')], [T()]], ['frais', [relue('Frais de dossier')], [range(3, 'Frais fixes', 10)]],
      ['chiffre de plus', [relue('Taxe affectée 2')], [T()]], ['un centime', [relue('Montant taxe affectée', { montant_ht: 10.01 })], [T()]], ['nul', [relue('Montant taxe affectée', { montant_ht: 0 })], [T({ montant_ht: 0 })]],
      ['deux après', [relue('Montant taxe affectée'), relue('Vis')], [T()]], ['deux avant', [relue('Montant taxe affectée')], [T(), range(4, 'Vis', 10)]], ['quantité changée', [relue('Montant taxe affectée', { quantite: 2 })], [T({ quantite: 1 })]],
      ['0,33 % rangé comme TVA', [relue('Montant taxe affectée')], [T({ taux_tva: 0.33 })]],
    ]) assert.deepEqual(taux(l, r), l.map(() => null), nom);
  });

  // ---- (2) l'intérim
  const INT = (n, plus = {}) => range(n, ...[['MARTIN PAUL - Semaine 2026.10 - Hrs normales (02-06/03)', 100, { quantite: 5, unite: 'heure', prix_unitaire_ht: 20 }], ['MARTIN PAUL - Semaine 2026.10 - Grand déplacement repas midi', 20, { quantite: 2, unite: 'repas', prix_unitaire_ht: 10 }],
    ['MARTIN PAUL - Semaine 2026.11 - Intempérie', 10, { quantite: 1, prix_unitaire_ht: 10 }]][n - 1].map((v) => (v && typeof v === 'object' ? { reference_fournisseur: 'Ctr:77', taux_tva: null, ...v, ...plus } : v)));
  const rangeesInt = () => [INT(1), INT(2), INT(3)];
  const docInt = (changer = () => {}) => {
    const d = { lignes: [range(1, 'Hrs normales (02-06/03)', 100, { quantite: 5, unite: 'h', prix_unitaire_ht: 20, taux_tva: null }), range(2, 'Grand déplacement repas midi', 20, { quantite: 2, prix_unitaire_ht: 10, taux_tva: null }), range(3, 'Intempérie Le 09/03/2026', 10, { quantite: 1, prix_unitaire_ht: 10, taux_tva: null })],
      scan: { extraction: { bons: [{ type: 'INT', numero: '2026.10 MARTIN PAUL', contrat: '77', premiere_ligne: 1, derniere_ligne: 2 }, { type: 'INT', numero: '2026.11 MARTIN PAUL', contrat: null, premiere_ligne: 3, derniere_ligne: 3 }] } } };
    changer(d);
    return d;
  };
  test('GR-2 intérim : contrat et unités pas rendus ; les lignes rangées restent telles quelles, la facture reçoit seulement ses blocs, sans perdre un article', async () => {
    const SIREN_INT = REGLES_FOURNISSEURS.find((x) => x.id === 'interim').sirens[0];
    const lignes = docInt().lignes.map((l, i) => ({ designation: l.designation, quantite: l.quantite, unite: l.unite, prix_unitaire_ht: l.prix_unitaire_ht, total_ht: l.montant_ht, groupe: i < 2 ? 1 : 2 }));
    const lue = { ...LU({ lignes }), siret: `${SIREN_INT}00011`, siren: SIREN_INT, blocs: [{ interimaire: 'MARTIN PAUL', semaine: '2026.10', contrat: '77', heures: 5, total_ht: 120 }, { interimaire: 'MARTIN PAUL', semaine: '2026.11', contrat: '77', heures: 0, total_ht: 10 }] };
    const faire = () => FACTURE({ lignes: rangeesInt(), affiche: AFFICHE({}, { fournisseur: { siren: SIREN_INT } }), liens: [1, 2, 3].map((n) => ({ id: `ligne-${n}`, travaille: true, reporte: false })) });
    const { essai, r, w, client } = await pourDeBon(faire, [lue, lue], TOUS);
    assert.deepEqual([essai.r.resultat, r.resultat, r.ecrit, client.vus.length], ['completee', 'completee', true, 0], JSON.stringify(essai.r));
    assert.equal(w.ecritures.remplacements.length, 0, 'aucune ligne touchée');
    const { ajout } = w.ecritures.scans[0];
    assert.deepEqual(ajout.bons.map((b) => [b.type, b.contrat, b.premiere_ligne, b.derniere_ligne]), [['INT', '77', 1, 2], ['INT', '77', 3, 3]]);
    assert.equal(ajout.relecture.lignes_rangees_gardees, true);
  });
  test('GR-2 au moindre doute, le chemin d\'avant : un nombre, un taux, une unité ou une référence différents, un autre libellé, un autre contrat, pas de bloc, rien à perdre', () => {
    assert.equal(lignesInterimAGarder(docInt(), rangeesInt()), true);
    for (const [nom, f] of [['quantité', (d) => { d.lignes[1].quantite = 3; }], ['quantité vidée', (d) => { d.lignes[1].quantite = null; }], ['prix', (d) => { d.lignes[0].prix_unitaire_ht = 20.001; }], ['montant', (d) => { d.lignes[2].montant_ht = 11; }],
      ['remise', (d) => { d.lignes[2].remise_pct = 5; }], ['taux apporté', (d) => { d.lignes[0].taux_tva = 20; }], ['unité différente', (d) => { d.lignes[1].unite = 'jour'; }], ['unité apportée', (d) => { d.lignes[2].unite = 'h'; }], ['référence', (d) => { d.lignes[0].reference_fournisseur = 'X1'; }],
      ['libellé', (d) => { d.lignes[2].designation = 'Panier'; }], ['libellé vide', (d) => { d.lignes[2].designation = ''; }], ['contrat', (d) => { d.scan.extraction.bons[0].contrat = '78'; }], ['bon de livraison', (d) => { d.scan.extraction.bons[0].type = 'BL'; }],
      ['sans bloc', (d) => { d.scan.extraction.bons = []; }], ['une ligne de moins', (d) => { d.lignes.pop(); }]]) assert.equal(lignesInterimAGarder(docInt(f), rangeesInt()), false, nom);
    assert.equal(lignesInterimAGarder(docInt(), rangeesInt().map((l) => ({ ...l, reference_fournisseur: null, unite: l.unite === 'heure' ? 'h' : null }))), false, 'rien à perdre');
  });
  test('GR-2 les lignes gardées à l\'essai ne sont plus celles de la base : rien n\'est écrit', () => {
    const document = { ...docInt(), lignes: rangeesInt(), lignes_rangees_gardees: true };
    document.scan = { ...AFFICHE(), extraction: { fournisseur: { siren: SIREN } } };
    const decider = (rangees) => deciderRelecture({ etat: { cles_a_jour: true, statut: 'a_valider' }, affiche: AFFICHE(), rangees, document, repere: {} });
    assert.equal(decider(rangeesInt()).resultat, 'identique');
    const d = decider([INT(1, { unite: 'jour' }), INT(2), INT(3)]);
    assert.deepEqual([d.resultat, d.raisons, d.remplacer, d.ajout], ['gardee', ['differe_de_l_essai'], false, null]);
  });

  // ---- (3) les éco-taxes réunies
  const eco = (n, montant) => range(n, 'Eco taxe', montant, { taux_tva: null });
  const RANGEES_ECO = () => [range(1, 'Vis', 100, { taux_tva: null }), eco(2, 1), range(3, 'Eau', 20, { taux_tva: null }), range(4, 'Colle', 4, { taux_tva: null }), eco(5, 5)];
  const LUES_ECO = () => [{ designation: 'Vis', quantite: 2, unite: 'U', prix_unitaire_ht: 50, total_ht: 100, taux_tva: 20, bon_livraison: '90001' }, { designation: 'Eau', total_ht: 20, taux_tva: 5.5, bon_livraison: '90002' }, { designation: 'Colle', total_ht: 4, taux_tva: 20, bon_livraison: '90002' },
    { designation: 'Eco Taxe', total_ht: 6, taux_tva: null }];
  test('GR-3 le total « Eco Taxe » du bas de page ne prend plus la place du détail : chaque éco-taxe reste derrière son article, les bons suivent', async () => {
    const { essai, r, w } = await pourDeBon(() => sans(RANGEES_ECO()), [lu(LUES_ECO())], TOUS);
    assert.deepEqual([essai.r.resultat, r.resultat, r.ecrit], ['lignes_remplacees', 'lignes_remplacees', true], JSON.stringify(essai.r));
    const l = w.ecritures.remplacements[0].lignes;
    assert.deepEqual(l.map((x) => [x.designation, x.montant_ht, x.taux_tva]), [['Vis', 100, 20], ['Eco taxe', 1, null], ['Eau', 20, 5.5], ['Colle', 4, 20], ['Eco taxe', 5, null]]);
    const { ajout } = w.ecritures.scans[0];
    assert.deepEqual(ajout.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['90001', 1, 2], ['90002', 3, 5]]);
    assert.deepEqual([ajout.lignes_lues, ajout.relecture.eco_taxes_gardees], [[100, 1, 20, 4, 5], [2, 5]]);
  });
  test('GR-3 le détail ne se remet pas à coup sûr : « recul », rien d\'écrit (avant, il était perdu)', async () => {
    const autre = RANGEES_ECO(); [autre[2], autre[3]] = [{ ...autre[3], position: 3 }, { ...autre[2], position: 4 }];   // les articles ne sont plus dans le même ordre
    const { essai, r, w } = await pourDeBon(() => sans(autre), [lu(LUES_ECO())], TOUS);
    for (const x of [essai.r, r]) assert.deepEqual([x.resultat, x.raisons, x.ecrit], ['gardee', ['recul'], false], JSON.stringify(x));
    assert.equal(ecritMetier(w), 0);
  });
  test('GR-3 la fonction seule : un centime, deux éco-taxes de suite ou en tête, quantité changée, relevé par position, bon du seul total : null ; le document reçu ne change pas', () => {
    const doc = (f = () => {}) => { const d = { lignes: [range(1, 'Vis', 100, { quantite: 2 }), range(2, 'Eau', 20), range(3, 'Colle', 4), eco(4, 6)], scan: { extraction: { bons: [{ numero: 'B1', premiere_ligne: 1, derniere_ligne: 4 }] } } }; f(d); return d; };
    const d = doc(); const avant = copie(d);
    assert.deepEqual(garderEcoTaxes(d, RANGEES_ECO()).scan.extraction.bons, [{ numero: 'B1', premiere_ligne: 1, derniere_ligne: 5 }]);
    assert.deepEqual(d, avant);
    const R = RANGEES_ECO();
    for (const [nom, x, rangees, reunies] of [['un centime', doc((y) => { y.lignes[3].montant_ht = 6.01; }), R, false], ['aucun total', doc((y) => { y.lignes.pop(); }), R, false], ['autant de lignes', { ...doc(), lignes: R }, R, false],
      ['deux de suite', doc(), [R[0], R[1], R[4], R[2], R[3]], true], ['en tête', doc(), [R[1], R[0], R[2], R[3], R[4]], true], ['quantité changée', doc(), [{ ...R[0], quantite: 3 }, ...R.slice(1)], true], ['remise perdue', doc(), [{ ...R[0], remise_pct: 5 }, ...R.slice(1)], true],
      ['un article de moins', doc((y) => { y.lignes.splice(1, 1); }), R, true], ['relevé par position', doc((y) => { y.scan.extraction.prix_catalogue = { 1: 60 }; }), R, true], ['bon du seul total', doc((y) => { y.scan.extraction.bons.push({ numero: 'B2', premiere_ligne: 4, derniere_ligne: 4 }); }), R, true],
      ['montants lus incomplets', doc((y) => { y.scan.extraction.lignes_lues = [100]; }), R, true]]) assert.deepEqual([garderEcoTaxes(x, rangees), ecoTaxesReunies(x.lignes, rangees)], [null, reunies], nom);
  });
  test('GR-4 une facture qu\'une personne a touchée garde le chemin d\'avant : sa ligne reste, aucun détail n\'est remis', async () => {
    const f = FACTURE({ lignes: RANGEES_ECO(), touchees: { 3: 'correction' } });
    const { r, w } = await relire(f, [0, 1].map(() => LU({ lignes: LUES_ECO() })));
    assert.deepEqual([r.resultat, r.ecrit, ecritMetier(w)], ['gardee', false, 0], JSON.stringify(r));
  });
});

describe('Relecture Fable du 23/12 : les cadres jaunes d\'un scan ne se perdent pas', () => {
  const cadres = [[{ nature: 'ligne', n: 2 }]];
  test('RS-12 bis une ligne qui porte un cadre jaune n\'est jamais remplacée : « recul », rien d\'écrit, en essai comme pour de bon, et le rapport le dit', async () => {
    const { essai, r, w } = await pourDeBon(() => FACTURE({ cadresSurLignes: ['ligne-1', 'ligne-2'] }), AVANT, { options: { cadres } });
    for (const x of [essai.r, r]) assert.deepEqual([x.resultat, x.raisons, x.signalements, x.ecrit, x.cadres_a_perdre], ['gardee', ['recul'], [], false, 2]);
    assert.equal(ecritMetier(w), 0);
    assert.deepEqual(surFacture(essai.w), [], 'essai : toujours rien d\'autre que les coûts');
    const texte = texteRapportScans((await lot([uuid(1)], { relire: async () => bilan({ resultat: 'gardee', raisons: ['recul'], cadres_a_perdre: 2 }) })).r);
    assert.match(texte, /cadres jaunes qui seraient perdus \|\n/);
    assert.match(texte, /\| gardee \| recul \|.*\| 2 \|\n/);
    assert.equal(empreintesEssai(texte).get(uuid(1)), 'b'.repeat(64), 'la colonne de plus ne gêne pas la lecture des empreintes');
  });
  test('RS-12 bis sans cadre sur les lignes remplacées, la relecture s\'écrit : ligne gardée par le mélange, aucun cadre, table des cadres absente', async () => {
    const melange = await pourDeBon(() => FACTURE({ touchees: { 2: 'correction' }, cadresSurLignes: ['ligne-2'] }), AVANT, { options: { cadres } });
    assert.deepEqual([melange.r.ecrit, melange.r.cadres_a_perdre], [true, undefined]);
    assert.equal((await pourDeBon(() => FACTURE(), AVANT, { options: { cadres } })).r.ecrit, true);
    assert.equal((await pourDeBon(() => FACTURE({ cadresSurLignes: ['ligne-1'] }), AVANT)).r.ecrit, true, 'base sans la table des cadres : rien à perdre');
  });
  test('RS-12 bis un comptage des cadres illisible lève (jamais « 0 » par défaut), le coût déjà payé reste noté', async () => {
    const w = monde({ [F1]: FACTURE() }, { cadres, cadresIllisibles: true });
    await assert.rejects(relire(null, AVANT, { w }), /cadres illisibles/);
    assert.deepEqual([w.couts.length, ecritMetier(w)], [2, 0]);
  });
});

describe('RS-7, RS-8, RS-21 : le travail d\'une personne', () => {
  test('RS-7 une ligne touchée (correction, réponse de ligne ou de bon, hausse, compte) garde exactement sa valeur, les autres sont remplacées', async () => {
    for (const raison of ['correction', 'reponse_ligne', 'reponse_bon', 'hausse', 'compte', 'bl']) {
      for (const plus of [{ quantite: 7 }, { prix_unitaire_ht: 9 }, { reference_fournisseur: 'REF-A' }, { article_fournisseur_id: 'article-1' }]) {
        const { r, w } = await pourDeBon(() => FACTURE({ touchees: { 2: raison }, corrections: { 2: { ...plus, champs_corriges: [`ligne_${Object.keys(plus)[0]}`] } } }), AVANT);
        assert.equal(r.resultat, 'lignes_remplacees', `${raison} ${JSON.stringify(plus)}`);
        assert.deepEqual(r.lignes_gardees, [{ position: 2, raison }]);
        const apres = w.ecritures.fiches[0].apres.lignes[1];
        const attendue = { ...detail(RANGEES()[1]), ...plus };
        for (const c of ['id', 'quantite', 'prix_unitaire_ht', 'reference_fournisseur', 'article_fournisseur_id', 'montant_ht']) assert.deepEqual(apres[c], attendue[c], c);
        assert.deepEqual(w.m.posees.map((l) => l.designation), ['BETON ESSAI', 'Eco-participation'], 'une ligne gardée ne compte pas comme une place libre pour un lien');
      }
    }
  });
  test('RS-7 un geste sur toute la facture (contestation, hausse décidée, ligne ajoutée) garde toutes les lignes', async () => {
    const { r, w } = await pourDeBon(() => FACTURE({ gesteFacture: true }), AVANT);
    assert.ok(r.raisons.includes('geste_sur_ligne') && r.signalements.includes('a_reprendre_a_la_main'));
    assert.equal(w.ecritures.remplacements.length, 0);
  });
  test('RS-8 ligne touchée qui ne se retrouve pas (désignation relue autrement, sans référence) : rien d\'écrit, à reprendre à la main', async () => {
    const autrement = autreLigne(1, { designation: 'Supplement energie' });
    const { r, w } = await pourDeBon(() => FACTURE({ touchees: { 2: 'correction' } }), [LU(), autrement]);
    assert.deepEqual([r.raisons, r.precision, r.position, r.signalements], [['ligne_touchee_introuvable'], 'produit', 2, ['a_reprendre_a_la_main']]);
    assert.equal(ecritMetier(w), 0);
  });
  test('RS-21 un article travaillé par une personne dont la ligne ne se retrouve pas par la clé : « article_travaille », rien d\'écrit ; les deux nombres de liens', async () => {
    const lien = (n, plus) => ({ id: `ligne-${n}`, reporte: false, travaille: false, ...plus });
    const perdu = await pourDeBon(() => FACTURE({ liens: [lien(1, { reporte: true, travaille: true }), lien(2, { travaille: true })] }), AVANT);
    for (const x of [perdu.essai.r, perdu.r]) assert.deepEqual([x.raisons, x.signalements, x.ecrit, x.liens_articles], [['article_travaille'], ['a_reprendre_a_la_main'], false, { avant: 2, reportes: 1 }]);
    assert.equal(ecritMetier(perdu.w), 0);
    // Le libellé a changé, mais la base rendra le même article par sa référence : rien n'est perdu, la facture est relue.
    const retrouve = await pourDeBon(() => FACTURE({ liens: [lien(1, { reporte: true, travaille: true }), lien(2, { travaille: true, retrouve: true })] }), AVANT);
    assert.deepEqual([retrouve.essai.r.raisons, retrouve.r.resultat, retrouve.r.ecrit], [[], 'lignes_remplacees', true]);
    const garde = await pourDeBon(() => FACTURE({ liens: [lien(1, { reporte: true, travaille: true }), lien(2)] }), AVANT);
    assert.deepEqual([garde.r.ecrit, garde.r.liens_articles], [true, { avant: 2, reportes: 1 }]);
    // Une ligne gardée par le mélange garde son lien : elle ne bloque pas.
    const melange = await pourDeBon(() => FACTURE({ touchees: { 2: 'correction' }, liens: [lien(2, { travaille: true })] }), AVANT);
    assert.deepEqual([melange.r.ecrit, melange.r.liens_articles], [true, { avant: 1, reportes: 1 }]);
  });
});

describe('RS-13, RS-18, RS-20 : essai, coûts, une seule fois, empreinte', () => {
  test('RS-13 un essai n\'écrit QUE ses lignes de coût, sous le rôle de lecture, sans lien de lecture', async () => {
    const { w } = await relire(FACTURE(), AVANT);
    assert.deepEqual(w.ordre.map((q) => [q.sql, q.role]), [[SQL_COUT_SCAN, 'robot_lecture'], [SQL_COUT_SCAN, 'robot_lecture']]);
    assert.match(SQL_COUT_SCAN, /^insert into public\.couts_ia/);
    assert.doesNotMatch(SQL_COUT_SCAN, /lecture_ref/);
    assert.deepEqual(w.couts.map((c) => [c.facture, c.etape]), [[F1, 'lecture'], [F1, 'lecture_regle']]);
    assert.ok(w.couts.every((c) => c.cout > 0));
  });
  test('RS-13 le pour de bon n\'écrit aucun coût ; une écriture refusée par la base remonte, sans rien payer', async () => {
    const { w } = await pourDeBon(() => FACTURE(), AVANT);
    assert.deepEqual([w.couts.length, surFacture(w).length > 0], [0, true]);
    const essai = await relire(FACTURE(), AVANT);
    const w2 = monde({ [F1]: FACTURE() }, { erreurRemplacer: Object.assign(new Error('panne'), { code: 'XX000' }) });
    await assert.rejects(relire(null, [], { w: w2, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r) }), /panne/);
    assert.equal(w2.couts.length, 0);
  });
  test('RS-13 le premier appel est noté avant que le second parte', async () => {
    const w = monde({ [F1]: FACTURE() });
    const c = fauxClient(AVANT);
    const notesAuSecond = [];
    await relire(null, null, { w, client: { completer: async (d) => { notesAuSecond.push(w.couts.length); return c.completer(d); } } });
    assert.deepEqual(notesAuSecond, [0, 1]);
  });
  test('RS-13 un appel coupé pour délai lève, avec sa ligne de coût (inconnu) ; une autre erreur du moteur aussi', async () => {
    const w = monde({ [F1]: FACTURE() });
    await assert.rejects(relire(null, [Object.assign(new Error('délai'), { name: 'TimeoutError' })], { w }), ErreurIaTransitoire);
    assert.deepEqual(w.couts.map((c) => [c.etape, c.cout]), [['lecture', null]]);
    assert.match(w.couts[0].ref, new RegExp(`^${F1}/scan-regle/2026-12-23T10:00:00.000Z/1-lecture$`));
    const w2 = monde({ [F1]: FACTURE() });
    await assert.rejects(relire(null, AVANT, { w: w2, moteur: async (d) => { if (d.modele === 'aucun') throw new Error('fermé'); await d.client.completer({ modele: 'm' }); throw new RangeError('bogue'); } }), RangeError);
    assert.deepEqual(w2.couts.map((c) => [c.etape, c.cout]), [['lecture', null]]);
  });
  test('RS-13 un coût qui ne s\'écrit pas remonte (le second appel ne part pas, rien d\'autre n\'est écrit) ; un doublon est ignoré', async () => {
    const w = monde({ [F1]: FACTURE() }, { erreurCout: Object.assign(new Error('droit'), { code: '42501' }) });
    const client = fauxClient(AVANT);
    await assert.rejects(relire(null, null, { w, client }), (e) => e.code === '42501');
    assert.deepEqual([client.vus.length, ecritMetier(w), w.ecritures.fiches.length], [1, 0, 0]);
    const w2 = monde({ [F1]: FACTURE() });
    const appel = { etape: 'lecture', modele: 'm', id: 'gen-1', cout_eur: 0.01 };
    for (let i = 0; i < 2; i += 1) await noterCoutScan({ acces: w2.acces, config: CONFIG, robot: ROBOT_SCANS, factureId: F1, appel, rang: 1, debut: 'D' });
    assert.equal(w2.couts.length, 1);
  });
  test('RS-17 un troisième appel ne part jamais : erreur inattendue, les deux premiers notés', async () => {
    const w = monde({ [F1]: FACTURE() });
    const client = fauxClient([LU(), LU(), LU()]);
    const gourmand = async (d) => { if (d.modele === 'aucun') throw new Error('fermé'); const lu = await lireFacture(d); await d.client.completer({ modele: 'm' }).catch(() => {}); return lu; };
    await assert.rejects(relire(null, null, { w, client, moteur: gourmand }), /plus de deux appels/);
    assert.deepEqual([client.vus.length, w.couts.length, ecritMetier(w)], [2, 2, 0]);
  });
  test('RS-18 une fois écrite, ou gardée pour de bon à la même version des règles : plus aucun appel, aucune fiche de plus', async () => {
    await sansAppel(FACTURE({ affiche: AFFICHE({}, { regle_fournisseur: REGLE.id }) }), 'deja_relue');
    // Chaque refus de la porte, y compris ceux dont la raison n'est pas une des six (en-tête différent) : la fiche écrite suffit à ne plus payer.
    const cas = [[() => FACTURE({ liens: [{ id: 'ligne-1', reporte: false, travaille: true }] }), AVANT], [() => FACTURE({ affiche: AFFICHE({ montant_ttc: 157 }) }), AVANT], [() => FACTURE({ gesteFacture: true }), AVANT]];
    for (const [faire, reponses] of cas) {
      const { w } = await pourDeBon(faire, reponses);
      const { apres } = w.ecritures.fiches[0];
      const derniere = { resultat: apres.resultat, raisons: JSON.stringify(apres.raisons), version_regles: apres.version_regles, scan_apres: apres.scan_id, signalements: apres.signalements, regle_fournisseur: apres.regle_fournisseur };
      const reprise = { ...faire(), derniere, ...(apres.scan_id === SCAN ? {} : { affiche: { ...faire().affiche, id: apres.scan_id } }) };
      await sansAppel(reprise, 'deja_relue');
      const autre = await relire({ ...reprise, derniere: { ...derniere, version_regles: 'fedcba987654' } }, reponses);
      assert.equal(autre.client.vus.length, 2, 'une autre version des règles : une nouvelle relecture est permise');
    }
    // La fiche d'une relecture GRATUITE par le code (« pdf », sans règle notée) ne compte pas.
    assert.ok(scanRelisible({ etat: { statut: 'a_valider', cles_a_jour: true }, affiche: { id: SCAN, ...AFFICHE() }, versionRegles: VERSION, derniere: { raisons: ['pdf'], version_regles: VERSION, scan_apres: SCAN, regle_fournisseur: null } }).regle);
  });
  test('RS-20 l\'IA rend un détail autrement d\'un appel à l\'autre (taux 20 ou vide, 0 ou vide) : le pour de bon écrit la lecture de l\'essai, sans la rappeler', async () => {
    const FRAIS = (plus) => autreLigne(2, plus);   // la ligne de frais, sans quantité ni prix
    const rangees = () => FACTURE({ lignes: RANGEES().map((l) => ({ ...l, taux_tva: null })) });
    for (const lue of [FRAIS({ taux_tva: 20 }), FRAIS({ taux_tva: null }), LU({ lignes: [...LU().lignes, { designation: 'Ligne sans prix', quantite: 1, total_ht: 0 }] }), LU({ lignes: [...LU().lignes, { designation: 'Ligne sans prix', quantite: 1, total_ht: null }] })]) {
      const avecBon = { ...lue, lignes: lue.lignes.map((l, i) => (i < 2 ? { ...l, bon_livraison: '90001' } : l)) };
      const { essai, r, w, client } = await pourDeBon(rangees, [avecBon, avecBon]);
      assert.deepEqual([r.resultat, r.ecrit, client.vus.length, r.empreinte], ['lignes_remplacees', true, 0, essai.r.empreinte]);
      // Ce qui est écrit EST ce qui a été essayé : lignes entières et bons.
      assert.deepEqual(w.ecritures.remplacements[0].lignes, surDisque(essai.r).document.lignes);
      assert.equal(w.ecritures.scans[0].ajout.bons[0].numero, '90001');
      assert.deepEqual(w.ecritures.scans[0].ajout.bons, surDisque(essai.r).document.scan.extraction.bons);
    }
  });
  test('RS-20 une lecture rangée qui n\'est plus celle du rapport (quantité, prix, montant, désignation, bon, type), un autre fichier, un autre scan ou d\'autres règles : refus, rien d\'écrit, pas même une fiche', async () => {
    const essai = await relire(FACTURE(), AVANT);
    const tenter = async (changer, { f = FACTURE(), ...o } = {}) => {
      const lecture = surDisque(essai.r); changer(lecture);
      const w = monde({ [F1]: f });
      await assert.rejects(relire(null, [], { w, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture, ...o }), (e) => { assert.ok(e instanceof ErreurPorte && e.statut === 409, String(e)); tenter.code = e.code; return true; });
      assert.deepEqual([w.ordre.length, w.ecritures.fiches.length], [0, 0]);
      return tenter.code;
    };
    const d = (x) => x.document;
    for (const changer of [(x) => { d(x).lignes[0].quantite = 4; }, (x) => { d(x).lignes[0].prix_unitaire_ht = 51; }, (x) => { d(x).lignes[0].montant_ht = 101; }, (x) => { d(x).lignes[0].designation = 'AUTRE'; }, (x) => { d(x).lignes.pop(); },
      (x) => { d(x).scan.extraction.bons = [{ numero: 'B-AUTRE', premiere_ligne: 1, derniere_ligne: 1 }]; }, (x) => { d(x).scan.type_document = 'avoir'; }, (x) => { d(x).lignes[2].taux_tva = null; }]) assert.equal(await tenter(changer), 'lecture_essai_differente');
    const rien = () => {};
    assert.equal(await tenter(rien, { version: 'fedcba987654' }), 'lecture_essai_perimee');
    assert.equal(await tenter(rien, { f: FACTURE({ octets: Buffer.from(pdf({ texte: ' ' })) }) }), 'lecture_essai_perimee');
    assert.equal(await tenter(rien, { f: FACTURE({ affiche: AFFICHE({ id: SCAN_NEUF }) }) }), 'lecture_essai_perimee');
    assert.equal(await tenter((x) => { d(x).regle_fournisseur = null; }), 'lecture_essai_perimee');
    assert.equal(await tenter((x) => { delete x.document; }), 'lecture_essai_perimee');
    // Une ligne corrigée par une personne ENTRE l'essai et le pour de bon : elle reste.
    const w = monde({ [F1]: FACTURE({ touchees: { 2: 'correction' }, corrections: { 2: { quantite: 7, champs_corriges: ['ligne_quantite'] } } }) });
    const { r } = await relire(null, [], { w, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r) });
    assert.deepEqual([r.ecrit, r.lignes_gardees], [true, [{ position: 2, raison: 'correction' }]]);
  });
  test('RS-20 `empreinteLecture` dit seulement « mêmes valeurs » ; `empreinteEssai` couvre tout, sans dépendre de l\'ordre des clés', () => {
    const l = [range(1, 'A', 10, { quantite: 1, unite: 'M3', prix_unitaire_ht: 10 })];
    const e = (x, type = 'facture') => empreinteLecture({ scan: { type_document: type }, lignes: [{ ...l[0], ...x }] });
    assert.equal(e({ designation: 'B', unite: 'm3', remise_pct: 0 }), e({}));
    for (const x of [{ reference_fournisseur: 'R' }, { quantite: 2 }, { unite: 'T' }, { prix_unitaire_ht: 11 }, { remise_pct: 5 }, { montant_ht: 11 }, { taux_tva: 10 }]) assert.notEqual(e(x), e({}), JSON.stringify(x));
    assert.notEqual(e({}, 'avoir'), e({}));
    const a = { scan_affiche: 's', fichier: 'f', version_regles: 'v', document: { scan: { x: 1, y: 2 }, lignes: l } };
    assert.match(empreinteEssai(a), /^[0-9a-f]{64}$/);
    assert.equal(empreinteEssai({ document: { lignes: l, scan: { y: 2, x: 1 } }, version_regles: 'v', fichier: 'f', scan_affiche: 's' }), empreinteEssai(a));
    for (const c of ['scan_affiche', 'fichier', 'version_regles']) assert.notEqual(empreinteEssai({ ...a, [c]: 'autre' }), empreinteEssai(a), c);
  });
  test('RS-22 une facture refusée hier par « differe_de_l_essai » se reprend à la même version des règles, avec ou sans « tous les fournisseurs » ; les autres refus restent', async () => {
    const derniere = (raison, regle = REGLE.id) => ({ resultat: 'gardee', raisons: JSON.stringify([raison]), version_regles: VERSION, scan_apres: SCAN, signalements: '[]', regle_fournisseur: regle });
    for (const tousFournisseurs of [false, true]) {
      const repris = await pourDeBon(() => FACTURE({ derniere: derniere('differe_de_l_essai') }), AVANT, { tousFournisseurs });
      assert.deepEqual([repris.essai.r.sans_appel, repris.r.ecrit, repris.client.vus.length], [undefined, true, 0]);
      for (const autre of ['recul', 'article_travaille', 'relecture_non_retenue']) await sansAppel(FACTURE({ derniere: derniere(autre) }), 'deja_relue', { tousFournisseurs });
    }
  });
  test('les sept raisons neuves ont leur phrase ; les signalements restent dans la liste fermée', () => {
    assert.deepEqual([...RAISONS_SCAN], ['relecture_non_retenue', 'avoir_garde', 'avoir_sans_preuve', 'recul', 'article_travaille', 'differe_de_l_essai', 'avancement_en_pourcentage']);
    for (const r of RAISONS_CODE) assert.ok(RAISONS_EN_FRANCAIS[r], r);
    assert.ok(SIGNALEMENTS_CODE.includes('a_reprendre_a_la_main'));
  });
});

// ------------------------------------------------------------------ le lot
const bilan = (plus = {}) => ({ resultat: 'lignes_remplacees', raisons: [], ecrit: false, lignes: { avant: 3, apres: 3 }, liens_articles: { avant: 1, reportes: 1 }, appels: 2, empreinte: 'b'.repeat(64), ...plus });
const uuid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
/** Le lot avec un `relire` injecté ; chaque facture lue coûte `cout` (la « base » est le compteur `d.total`). */
function lot(ids, { relire: une = async () => bilan(), deja = 0, cout = 0.01, ...plus } = {}) {
  const d = { total: deja, rangees: [], lues: [], journal: [], depenses: 0 };
  return relireScansLot({ ids, mode: 'essai', installee: async () => true, depense: async () => { d.depenses += 1; return d.total; }, identiteEspace: async () => IDENTITE, clientPour: async () => ({ completer() {} }), journal: (l) => d.journal.push(l),
    rangerLecture: async (id) => { d.rangees.push(id); }, lireLecture: async (id) => ({ id }),
    relire: async (a) => { d.lues.push(a); d.total += cout; return une(a, d); }, ...plus }).then((r) => ({ r, d }));
}

describe('RS-14 à RS-17 : le lot', () => {
  test('RS-14 plafond TOTAL : les coûts des lancements précédents comptent, relus avant chaque facture ; un coût inconnu compte 0,02 €', async () => {
    assert.deepEqual([PLAFOND_TOTAL_SCANS_EUR, COUT_INCONNU_EUR], [2, 0.02]);
    const { r, d } = await lot([uuid(1), uuid(2), uuid(3)], { deja: 1.895 });
    assert.deepEqual([r.arret, d.lues.length, r.lignes.map((l) => l.resultat), r.totaux.non_lues], ['plafond', 1, ['lignes_remplacees', 'non_lue', 'non_lue'], 2]);
    assert.equal((await lot([uuid(1)], { deja: 1.91 })).d.lues.length, 0);
    assert.equal((await lot([uuid(1)], { deja: 0.5, plafondEur: 0.55 })).r.arret, 'plafond');
    await assert.rejects(lot([uuid(1)], { plafondEur: 2.01 }), TypeError);
    assert.match(modeDemande({ essai: true, plafondEur: '2.5' }).erreur, /baisser/);
    assert.match(SQL_DEPENSE_SCANS, /coalesce\(cout_eur, \$1::numeric\).*where workflow = 'relecture-scan-regle'$/);
    // Avec la vraie porte et des coûts déjà rangés, dont un inconnu : 1,89 + 0,02 > 1,90.
    const w = monde({ [F1]: FACTURE() }, { couts: [{ workflow: WORKFLOW_SCAN, cout: 1.89 }, { workflow: WORKFLOW_SCAN, cout: null }, { workflow: 'autre', cout: 50 }] });
    const client = fauxClient([]);
    const x = await lotReel([F1], w, { client });
    assert.deepEqual([x.arret, client.vus.length, x.total_eur], ['plafond', 0, 1.91]);
  });
  test('RS-14 une dépense illisible arrête le lot : jamais « 0 € » par défaut', async () => {
    for (const v of [null, undefined, NaN, 'x']) { const { r, d } = await lot([uuid(1)], { depense: async () => v }); assert.deepEqual([r.arret, d.lues.length], ['depense_illisible', 0]); }
    let n = 0;
    const { r, d } = await lot([uuid(1), uuid(2)], { depense: async () => { n += 1; if (n > 2) throw new Error('panne'); return 0; } });
    assert.deepEqual([r.arret, d.lues.length, r.totaux.non_lues], ['depense_illisible', 1, 1]);
  });
  test('RS-15 pour de bon : seulement des factures lues par l\'essai, avec une empreinte ; une liste plus courte est acceptée', async () => {
    const essai = (await lot([uuid(1), uuid(2), uuid(3)], { relire: async ({ factureId }) => bilan(factureId === uuid(2) ? { resultat: 'gardee', raisons: ['relecture_non_retenue'], empreinte: undefined } : {}) })).r;
    const e = empreintesEssai(texteRapportScans(essai));
    assert.deepEqual([...e.keys()], [uuid(1), uuid(3)]);
    const { r, d } = await lot([uuid(3)], { mode: 'pour_de_bon', empreintes: e, relire: async () => bilan({ ecrit: true }) });
    assert.deepEqual([r.arret, r.totaux.ecrites, d.lues[0].empreinteAttendue, d.lues[0].lectureEssai, d.lues[0].client], ['fin', 1, 'b'.repeat(64), { id: uuid(3) }, null], 'ni clé ni client d\'IA');
    // Le plafond n'empêche pas d'écrire ce qui est déjà payé ; une lecture absente (un essai d'avant ce changement) : refusée, le lot continue.
    assert.equal((await lot([uuid(3)], { mode: 'pour_de_bon', empreintes: e, deja: 1.99, cout: 0 })).r.arret, 'fin');
    const absente = await lot([uuid(1), uuid(3)], { mode: 'pour_de_bon', empreintes: e, lireLecture: async (id) => (id === uuid(1) ? null : { id }) });
    assert.deepEqual([absente.r.lignes.map((l) => [l.resultat, ...l.raisons]), absente.d.lues.length, absente.r.arret], [[['refusee', 'lecture_essai_absente'], ['lignes_remplacees']], 1, 'fin']);
    for (const [mode, manque] of [['essai', { rangerLecture: null }], ['pour_de_bon', { empreintes: e, lireLecture: null }]]) await assert.rejects(lot([uuid(1)], { mode, ...manque }), TypeError);
    for (const [ids, empreintes] of [[[uuid(1), uuid(2)], e], [[uuid(1), uuid(9)], e], [[uuid(1)], null]]) {
      const x = await lot(ids, { mode: 'pour_de_bon', empreintes });
      assert.deepEqual([x.r.arret, x.d.lues.length, x.d.depenses], ['sans_essai', 0, 0]);
    }
    // Un rapport de pour de bon, de comptage, ou une facture écrite deux fois : pas un essai.
    assert.equal(empreintesEssai(texteRapportScans(r)).size, 0);
    assert.equal(empreintesEssai(texteRapportScans({ ...essai, lignes: [...essai.lignes, essai.lignes[0]] })).size, 0);
    assert.ok(!essaiCouvreScans(new Map([[uuid(1), 'court']]), [uuid(1)]));
    assert.match(modeDemande({ pourDeBon: true, apresEssai: 'r' }).erreur, /--confirmer/);
    assert.match(modeDemande({ pourDeBon: true, confirmer: 'b' }).erreur, /--apres-essai/);
    assert.match(modeDemande({ pourDeBon: true, essai: true, confirmer: 'b', apresEssai: 'r' }).erreur, /ne vont pas ensemble/);
    assert.match(modeDemande({ essai: true, confirmer: 'b' }).erreur, /pour-de-bon/);
  });
  test('RS-16 « compter » est le mode par défaut : aucun appel, aucune écriture ; coût inconnu sans ligne de coût, sinon appels × moyenne ; 50 au plus', async () => {
    assert.deepEqual(modeDemande({}), { mode: 'compter' });
    const w = monde({ [F1]: FACTURE(), [F2]: FACTURE({ statut: 'refusee' }), [F3]: FACTURE() });
    const client = fauxClient([]);
    const r = await lotReel([F1, F2, F3], w, { mode: 'compter', client });
    assert.deepEqual([r.lignes.map((l) => [l.resultat, ...l.raisons]), client.vus.length, w.ordre.length], [[['relisible'], ['sans_appel', 'rejetee'], ['relisible']], 0, 0]);
    assert.deepEqual(r.estimation, { appels_prevus: 4, cout_eur: null });
    assert.match(texteRapportScans(r), /4 appel\(s\) prévu\(s\) pour un passage, coût inconnu/);
    const w2 = monde({ [F1]: FACTURE() }, { couts: [{ workflow: WORKFLOW_SCAN, cout: 0.01 }, { workflow: WORKFLOW_SCAN, cout: 0.03 }, { workflow: WORKFLOW_SCAN, cout: null }] });
    const r2 = await lotReel([F1], w2, { mode: 'compter' });
    assert.deepEqual([r2.estimation, r2.total_eur], [{ appels_prevus: 2, cout_eur: 0.04 }, 0.06]);
    assert.equal(LOT_SCANS_MAX, 50);
    await assert.rejects(lot(Array.from({ length: 51 }, (_, i) => uuid(i + 1))), TypeError);
    assert.deepEqual([(await lot([])).r.arret, (await lot([], { mode: 'compter' })).d.depenses], ['vide', 0]);
  });
  test('RS-17 arrêts : 3 erreurs d\'appel, 3 « totaux_differents », erreur inattendue, liens pas refaits, clé, identité, migration', async () => {
    const ids = [1, 2, 3, 4, 5].map(uuid);
    const leve = (e) => async () => { throw e; };
    const cas = [
      [{ relire: leve(new ErreurIaTransitoire('x', [])) }, 'erreurs_appel', 3], [{ relire: async () => bilan({ resultat: 'gardee', raisons: ['totaux_differents'] }) }, 'refus_structurels', 3],
      [{ relire: leve(new TypeError('x')) }, 'erreur_inattendue', 1], [{ relire: leve(new ErreurPorte(503, 'reserve_injoignable', 'x')) }, 'erreur_inattendue', 1],
      [{ relire: async () => bilan({ ecrit: true, liens_a_refaire: true }) }, 'liens_a_refaire', 1], [{ clientPour: async () => null }, 'cle_absente', 0], [{ clientPour: leve(new Error('x')) }, 'cle_absente', 0],
      [{ identiteEspace: async () => null }, 'identite_espace_illisible', 0], [{ identiteEspace: leve(new Error('x')) }, 'identite_espace_illisible', 0], [{ installee: async () => false }, 'pas_installee', 0],
    ];
    for (const [o, arret, lues] of cas) {
      const { r, d } = await lot(ids, o);
      assert.deepEqual([r.arret, d.lues.length, r.totaux.non_lues, r.lignes.length], [arret, lues, 5 - lues, 5], arret);
    }
    // Un refus attendu n'arrête pas ; une facture bien lue remet le compte des erreurs à zéro.
    assert.deepEqual((await lot(ids, { relire: leve(new ErreurPorte(404, 'fiche_introuvable', 'x')) })).r.totaux.refusees, 5);
    let n = 0;
    assert.equal((await lot(ids, { relire: async () => { n += 1; if (n % 3) throw new ErreurIaTransitoire('x', []); return bilan(); } })).r.arret, 'fin');
  });
  test('RS-17 de bout en bout avec le vrai moteur : essai, rapport sans aucune valeur de facture, puis pour de bon, puis plus rien à payer', async () => {
    const w = monde({ [F1]: FACTURE() });
    const r = await lotReel([F1], w, { client: fauxClient(AVANT) });
    const texte = texteRapportScans(r, { versionRegles: VERSION });
    assert.deepEqual([r.arret, r.totaux.a_ecrire, r.totaux.appels, ecritMetier(w)], ['fin', 1, 2, 0]);
    assert.doesNotMatch(texte, new RegExp(`${NUMERO}|Exemple|BETON|Surcharge|${SIREN}|\\b(130|156|100)\\b`, 'i'));
    assert.match(texte, /Le pour de bon écrit les lectures de cet essai, rangées à côté du rapport : il ne rappelle pas l'IA/);
    assert.deepEqual([...w.lectures.keys()], [F1]);
    assert.match(texte, /Factures qui comptent : non/);
    const bon = await lotReel([F1], w, { mode: 'pour_de_bon', client: fauxClient([]), empreintes: empreintesEssai(texte) });
    assert.deepEqual([bon.totaux.ecrites, w.ecritures.remplacements.length, w.couts.length], [1, 1, 2]);
    w.monde[F1].affiche = { ...w.monde[F1].affiche, id: SCAN_NEUF, extraction: { ...w.monde[F1].affiche.extraction, ...w.ecritures.scans[0].ajout } };
    const fiches = w.ecritures.fiches.length;
    const encore = await lotReel([F1], w, { mode: 'pour_de_bon', client: fauxClient([]), empreintes: empreintesEssai(texte) });
    assert.deepEqual([encore.lignes[0].raisons, w.couts.length, w.ecritures.fiches.length], [['deja_relue'], 2, fiches]);
  });
  test('le lanceur : refus avant toute connexion, rapport hors du dépôt, rien de propre à un espace ni à un fournisseur ; absent chez les clients', () => {
    const lancer = (...a) => spawnSync(process.execPath, [path.join(racine, 'outils/base/relire-scans-lot.mjs'), ...a], { encoding: 'utf8' });
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'c3d-'));
    const ids = path.join(dossier, 'ids.txt');
    fs.writeFileSync(ids, `${uuid(1)}\n`);
    const commun = ['--projet', 'projet-essai', '--espace', 'essai', '--port', '5555', '--ids', ids, '--qui', 'personne@exemple.test'];
    assert.match(lancer('--essai', '--pour-de-bon').stderr, /ne vont pas ensemble/);
    assert.match(lancer(...commun, '--rapport', path.join(racine, 'r.md')).stderr, /jamais dans le dépôt/);
    const faux = path.join(dossier, 'essai.md');
    fs.writeFileSync(faux, 'pas un essai');
    const x = lancer(...commun, '--rapport', path.join(dossier, 'r.md'), '--pour-de-bon', '--confirmer', 'b', '--apres-essai', faux);
    assert.deepEqual([x.status, /rien n'a été lu/.test(x.stderr)], [2, true]);
    fs.writeFileSync(ids, Array.from({ length: 51 }, (_, i) => uuid(i + 1)).join('\n'));
    assert.match(lancer(...commun, '--rapport', path.join(dossier, 'r.md')).stderr, /50 au plus/);
    for (const f of ['functions/src/base/relecture-scan-lot.js', 'outils/base/relire-scans-lot.mjs']) for (const r of REGLES_FOURNISSEURS) assert.ok(!new RegExp(`\\b${r.id}\\b`, 'i').test(lire(f)), `${f} ${r.id}`);
    assert.ok(/relecture-scan-lot\.js[^\n]*absent chez les clients/.test(lire('.github/A-FAIRE.md')), 'A-FAIRE.md : absent chez les clients');
  });
});

/** Le lot avec la vraie relecture d'une facture (faux client, fausse base). */
function lotReel(ids, w, { mode = 'essai', client = fauxClient([]), empreintes = null } = {}) {
  const nombre = (sql, v, c) => w.acces.dansTransaction(CONFIG, ROBOT_SCANS, true, async (cx) => (await cx.interroger(sql, v)).rows[0][c]);
  w.lectures ??= new Map();
  return relireScansLot({ ids, mode, empreintes, rangerLecture: async (id, l) => { w.lectures.set(id, JSON.stringify(l)); }, lireLecture: async (id) => (w.lectures.has(id) ? JSON.parse(w.lectures.get(id)) : null), installee: async () => true, identiteEspace: async () => IDENTITE, clientPour: async () => client, depense: () => nombre(SQL_DEPENSE_SCANS, [COUT_INCONNU_EUR], 'total'),
    moyenne: () => nombre(SQL_MOYENNE_SCANS, [], 'moyenne'),
    relire: ({ factureId, client: c, identite, empreinteAttendue, lectureEssai }) => relireParCode({ lireFacture, acces: w.acces, robot: ROBOT_SCANS, routine: ROUTINE, config: CONFIG, factureId, qui: JEROME, parOu: 'lot', stockage: w.stockage,
      espace: identite, versionRegles: VERSION, ecrire: mode === 'pour_de_bon', ia: iaPourScan({ mode, client: c, modele: 'essai/principal', modeleSecours: 'essai/secours', empreinteAttendue, lectureEssai }) }) });
}

// ------------------------------------------------------------------ tous les fournisseurs (23/12/2026)
describe('TF : les scans de tous les fournisseurs, quel que soit leur état non rejeté', () => {
  const TOUS = { tousFournisseurs: true };
  const AUTRE = '123456782';   // un SIREN sans aucune consigne
  const lu = (plus = {}) => ({ ...LU(), siret: `${AUTRE}00011`, siren: AUTRE, ...plus });
  const sans = (plus = {}) => FACTURE({ affiche: AFFICHE({}, { fournisseur: { siren: AUTRE } }), ...plus });
  test('TF-1 sans consigne de fournisseur : UN appel, lignes remplacées, repère « ia_regle » ; jamais sans l\'option ; la seconde fois ne coûte rien', async () => {
    await sansAppel(sans(), 'sans_regle');
    const { essai, r, w, client } = await pourDeBon(() => sans(), [lu()], TOUS);
    assert.deepEqual([essai.r.resultat, essai.r.ecrit, essai.client.vus.length, essai.r.regle], ['lignes_remplacees', false, 1, null]);
    assert.deepEqual([r.resultat, r.ecrit, client.vus.length, w.ecritures.remplacements.length, w.couts.length], ['lignes_remplacees', true, 0, 1, 0]);
    const { ajout } = w.ecritures.scans[0];
    assert.equal(ajout.relecture.lecture, 'ia_regle');
    await sansAppel(sans({ affiche: AFFICHE({ id: SCAN_NEUF }, { fournisseur: { siren: AUTRE }, ...ajout }) }), 'deja_relue', TOUS);
  });
  test('TF-2 toute facture non rejetée : agence choisie comprise ; une facture avec consigne garde sa consigne (deux appels) ; rejetée : aucun appel', async () => {
    const a = await pourDeBon(() => sans({ statut: 'acceptee' }), [lu()], TOUS);
    assert.deepEqual([a.r.ecrit, a.essai.client.vus.length], [true, 1]);
    const b = await relire(FACTURE({ statut: 'acceptee' }), AVANT, TOUS);
    assert.deepEqual([b.r.regle, b.client.vus.length], [REGLE.id, 2]);
    await sansAppel(sans({ statut: 'refusee' }), 'rejetee', TOUS);
  });
  test('TF-3 une facture qu\'une personne a touchée n\'est jamais envoyée à l\'IA : en-tête, type, geste, ligne ; illisible = touchée', async () => {
    for (const plus of [{ enteteCorrigee: true }, { type_corrige: true }, { gesteFacture: true }, { touchees: { 2: 'correction' } }]) await sansAppel(sans(plus), 'touchee_par_une_personne', TOUS);
    await sansAppel(sans(), 'touchee_par_une_personne', { ...TOUS, options: { correctionsIllisibles: true } });
    await sansAppel(sans({ main: true }), 'saisie_a_la_main', TOUS);
  });
  test('TF-4 une facture dont une ligne porte un cadre jaune : aucun appel (elle serait gardée après avoir été payée)', async () => {
    await sansAppel(sans({ cadresSurLignes: ['ligne-1'] }), 'cadres_poses', { ...TOUS, options: { cadres: [[]] } });
  });
  test('TF-5 la somme au centime, sans tolérance : un centime de trop garde les lignes d\'avant', async () => {
    const faux = lu({ lignes: LU().lignes.map((l, i) => (i === 2 ? { ...l, total_ht: 10.01 } : l)) });
    const { r, w } = await relire(sans(), [faux, faux], TOUS);
    assert.deepEqual([r.resultat, r.ecrit, ecritMetier(w)], ['gardee', false, 0], JSON.stringify(r));
    const l = (...m) => m.map((x) => ({ montant_ht: x }));
    assert.deepEqual([sommeExacte(l(0.1, 0.2), { montant_ht: 0.3 }), sommeExacte(l(0.1, 0.21), { montant_ht: 0.3 }), sommeExacte(l(-10), { montant_ht: 10 }), sommeExacte(l(-10), { montant_ht: 10, type_document: 'avoir' }), sommeExacte([], { montant_ht: 0 }), sommeExacte(l(1), {})],
      [true, false, false, true, false, false]);
  });
  test('TF-5b facture de situation à pourcentage d\'avancement dont le prix rangé n\'est pas prouvé : la somme relue est juste, le prix n\'est pas celui du papier ; gardée telle quelle, une seule fois payée', async () => {
    // Le papier inventé : 65 % × 1 000 € = 650 € ; déjà facturé 520 € ; reste 130 €. La relecture rend 65 × 10 €. La ligne rangée n'a pas de prix : rien ne prouve celui du papier (sinon : SI-1).
    const avant = [range(1, 'Phase étude', 650, { quantite: 0.65, unite: '%', prix_unitaire_ht: null })];
    const relue = (plus = {}) => lu({ lignes: [{ designation: 'Phase étude', quantite: 65, unite: '%', prix_unitaire_ht: 10, total_ht: 650, taux_tva: 20, ...plus }, { designation: 'Cumul précédent', total_ht: -520, taux_tva: 20 }] });
    const attendu = async (lignes, reponse) => {
      const { r, w } = await relire(sans({ lignes }), [reponse], TOUS);
      assert.deepEqual([r.resultat, r.raisons, r.ecrit, ecritMetier(w)], ['gardee', ['avancement_en_pourcentage'], false, 0], JSON.stringify(r));
      return r;
    };
    await attendu(avant, relue());
    await attendu(avant.map((l) => ({ ...l, unite: null })), relue({ unite: null }));   // « % » perdu des deux côtés : le mot « cumul précédent » le dit
    // La fiche écrite, la facture n'est plus payée à la même version des règles.
    await sansAppel(sans({ lignes: avant, derniere: { resultat: 'gardee', raisons: JSON.stringify(['avancement_en_pourcentage']), version_regles: VERSION, scan_apres: SCAN, signalements: '[]', regle_fournisseur: null } }), 'deja_relue', TOUS);
    const est = (l, regle = null) => avancementEnPourcentage([{ unite: null, designation: '', ...l }], { regle });
    for (const l of [{ unite: '%' }, { unite: ' % ' }, { unite: 'pourcent' }, { designation: 'Situation n° 4' }, { designation: 'Situation 4' }, { designation: 'Avancement 30 %' }, { designation: 'Déjà facturé' }]) assert.equal(est(l), true, JSON.stringify(l));
    for (const l of [{ unite: 'U' }, { designation: 'Hrs sup 125%' }, { designation: 'Panneau de situation' }, { designation: 'Remise 5 %' }]) assert.equal(est(l), false, JSON.stringify(l));
    assert.deepEqual([est({ designation: 'Situation 4' }, 'x'), est({ unite: '%' }, 'x')], [false, true]);   // une règle de fournisseur sait lire ses postes ; l'unité « % » compte toujours
  });
  // ---- SI : facture de situation (lignes du papier gardées, « déjà facturé » ajouté)
  const PHASE = (plus = {}) => range(1, 'Phase étude, situation 4', 650, { quantite: 65, unite: '%', prix_unitaire_ht: 1000, taux_tva: null, ...plus });
  const SITUATION = (plus = {}, retrait = {}) => lu({ lignes: [{ designation: 'Phase étude', quantite: 65, unite: '%', prix_unitaire_ht: 10, total_ht: 650, ...plus }], deja_facture: [{ designation: 'CUMUL PRECEDENT : FACTURE N° 9000000000', total_ht: 520, ...retrait }] });
  const CADRES = [{ position: 1, nature: 'facture', page: 1, x: 0.1, y: 0.1, largeur: 0.2, hauteur: 0.02 }, { position: 1, nature: 'ligne', page: 1, x: 0.1, y: 0.4, largeur: 0.8, hauteur: 0.02 }];
  test('SI-1 la ligne rangée reste avec le prix du papier, la ligne « déjà facturé » s\'ajoute en moins : la somme fait le total HT ; les cadres jaunes sont reposés à l\'identique', async () => {
    for (const q of [65, 0.65]) {
      const faire = () => sans({ lignes: [PHASE({ quantite: q })], cadresSurLignes: ['ligne-1'], cadresAReposer: CADRES });
      const { essai, r, w, client } = await pourDeBon(faire, [SITUATION()], { ...TOUS, options: { cadres: [[]] } });
      assert.deepEqual([essai.r.resultat, essai.r.ecrit, r.resultat, r.ecrit, client.vus.length], ['lignes_remplacees', false, 'lignes_remplacees', true, 0], JSON.stringify(essai.r));
      assert.deepEqual(w.ecritures.remplacements[0].lignes.map((l) => [l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.montant_ht]),
        [['Phase étude, situation 4', q, '%', 1000, 650], ['CUMUL PRECEDENT : FACTURE N° 9000000000', null, null, null, -520]]);
      assert.equal(w.ecritures.scans[0].ajout.relecture.situation_gardee, 1);
      assert.equal(w.ecritures.reperes.length, 1);
      assert.deepEqual([JSON.parse(w.ecritures.reperes[0].valeurs[1]), w.ecritures.reperes[0].valeurs[2]], [CADRES, true]);
    }
  });
  test('SI-2 un cadre qui ne se repose pas annule toute l\'écriture', async () => {
    const faire = () => sans({ lignes: [PHASE()], cadresSurLignes: ['ligne-1'], cadresAReposer: CADRES });
    const essai = await relire(faire(), [SITUATION()], { ...TOUS, options: { cadres: [[]] } });
    await assert.rejects(relire(faire(), [], { ...TOUS, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r), options: { cadres: [[]], cadreRate: true } }), (e) => e.statut === 409);
  });
  test('SI-3 les lignes ont changé depuis l\'essai : rien n\'est écrit', async () => {
    const essai = await relire(sans({ lignes: [PHASE()] }), [SITUATION()], TOUS);
    const { r, w } = await relire(sans({ lignes: [PHASE({ designation: 'Phase étude, situation 5' })] }), [], { ...TOUS, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r) });
    assert.deepEqual([r.raisons, ecritMetier(w)], [['differe_de_l_essai'], 0]);
  });
  test('SI-4 au moindre doute, rien n\'est gardé d\'office : montant, article, produit, remise, retrait positif ou sans le dire, un centime, avoir, bons, facture déjà juste', () => {
    const affiche = { montant_ht: 130, type_document: 'facture', extraction: {} };
    const d = (lignes, extraction = {}) => ({ scan: { type_document: 'facture', extraction }, lignes });
    const phase = { designation: 'Phase étude', montant_ht: 650 }; const retrait = { designation: 'Cumul précédent', montant_ht: -520 };
    assert.equal(garderSituation(d([phase, retrait]), [PHASE()], affiche).situation_gardee, 1);
    const non = (doc, rangees = [PHASE()], a = affiche) => assert.equal(garderSituation(doc, rangees, a), null);
    non(d([{ ...phase, montant_ht: 650.01 }, retrait]));
    non(d([{ ...phase, designation: 'Autre travail' }, retrait]));
    non(d([phase]));
    non(d([phase, { ...retrait, designation: 'Remise' }]));
    non(d([phase, { ...retrait, montant_ht: 520 }]));
    non(d([phase, { ...retrait, montant_ht: -520.01 }]));
    non(d([phase, { ...retrait, prix_unitaire_ht: 520 }]));
    non(d([phase, retrait]), [PHASE({ prix_unitaire_ht: 10.5 })]);
    non(d([phase, retrait]), [PHASE({ prix_unitaire_ht: null })]);
    non(d([phase, retrait]), [PHASE({ remise_pct: 5 })]);
    non(d([phase, retrait]), [PHASE({ unite: 'U' })]);   // 65 × 1 000 sans « % » ne fait pas 650
    non(d([phase, retrait]), [PHASE()], { ...affiche, type_document: 'avoir' });
    non(d([phase, retrait]), [PHASE()], { ...affiche, montant_ht: 650 });
    non(d([phase, retrait], { bons: [{ numero: 'B1' }] }));
    non(d([phase, retrait]), [PHASE()], { ...affiche, extraction: { bons: [{ numero: 'B1' }] } });
  });
  // ---- BS : « bons seulement »
  const UN_BON = (n = '900001') => lu({ lignes: LU().lignes.map((l) => ({ ...l, bon_livraison: n })) });
  const DETAILLEES = () => LU().lignes.map((x, i) => range(i + 1, x.designation, x.total_ht, { quantite: x.quantite ?? null, unite: x.unite ?? null, prix_unitaire_ht: x.prix_unitaire_ht ?? null }));
  const BONS = { ...TOUS, bonsSeulement: true, options: { cadres: [[]] } };
  test('BS-1 une facture dont les lignes portent des cadres reçoit ses bons ; aucune ligne, aucun cadre ne change', async () => {
    const faire = () => sans({ lignes: DETAILLEES(), cadresSurLignes: ['ligne-1'] });
    const { essai, r, w } = await pourDeBon(faire, [UN_BON()], BONS);
    assert.deepEqual([essai.r.resultat, r.resultat, r.ecrit], ['completee', 'completee', true], JSON.stringify(essai.r));
    assert.deepEqual([w.ecritures.remplacements.length, w.ecritures.reperes.length, w.ecritures.scans.length], [0, 0, 1]);
    const { ajout } = w.ecritures.scans[0];
    assert.deepEqual([Object.keys(ajout).sort(), ajout.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), ajout.lignes_lues], [['bons', 'lignes_lues', 'relecture'], [['900001', 1, 3]], [100, 20, 10]]);
  });
  test('BS-2 lignes relues autrement, ou aucun bon : rien d\'écrit ; bons déjà rangés, facture touchée ou rejetée : aucun appel', async () => {
    const f = (plus = {}) => sans({ lignes: DETAILLEES(), cadresSurLignes: ['ligne-1'], ...plus });
    const autre = UN_BON(); autre.lignes[0] = { ...autre.lignes[0], quantite: 4, prix_unitaire_ht: 25 };
    for (const reponse of [autre, lu()]) {
      const { r, w } = await relire(f(), [reponse], BONS);
      assert.deepEqual([r.resultat, r.raisons, r.empreinte ?? null, ecritMetier(w)], ['gardee', ['positions_differentes'], null, 0], JSON.stringify(r));
    }
    await sansAppel(f({ affiche: { ...f().affiche, extraction: { ...f().affiche.extraction, bons: [{ numero: 'B1', premiere_ligne: 1, derniere_ligne: 3 }] } } }), 'bons_deja_lus', BONS);
    await sansAppel(f({ enteteCorrigee: true }), 'touchee_par_une_personne', BONS);
    await sansAppel(f({ statut: 'refusee' }), 'rejetee', BONS);
  });
  test('BS-3 le détail des éco-taxes reste, les bons suivent ; bon mal formé, hors des lignes ou qui en recouvre un autre : null', () => {
    const rangees = [range(1, 'Article A', 50), range(2, 'Eco taxe', 0.2), range(3, 'Article B', 60), range(4, 'Eco taxe', 0.3)];
    const bon = (numero, a, b) => ({ type: 'BL', numero, premiere_ligne: a, derniere_ligne: b });
    const d = (bons) => ({ scan: { extraction: { numero: 'N', contact_fournisseur: { nom: 'X' }, bons, lignes_lues: [50, 60, 0.5] } }, lignes: [{ designation: 'Article A', montant_ht: 50 }, { designation: 'Article B', montant_ht: 60 }, { designation: 'Eco Taxe', montant_ht: 0.5 }] });
    const g = garderLignesPourBons(d([bon('B1', 1, 1), bon('B2', 2, 2)]), rangees);
    assert.deepEqual(g.lignes.map((l) => l.montant_ht), [50, 0.2, 60, 0.3]);
    assert.deepEqual([g.scan.extraction.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), g.scan.extraction.lignes_lues, g.scan.extraction.contact_fournisseur], [[['B1', 1, 2], ['B2', 3, 4]], [50, 0.2, 60, 0.3], undefined]);
    const simple = (bons) => garderLignesPourBons({ scan: { extraction: { bons } }, lignes: rangees }, rangees);
    assert.ok(simple([bon('B1', 1, 4)]));
    for (const bons of [[], [bon('', 1, 4)], [bon('B1', 0, 4)], [bon('B1', 1, 5)], [bon('B1', 1, 3), bon('B2', 3, 4)], [bon('B1', 3, 2)]]) assert.equal(simple(bons), null, JSON.stringify(bons));
  });
  // ---- RP : réemploi d'une lecture déjà payée (données inventées)
  const ANCIENNE = '0123456789ab';   // la version des règles du jour où la lecture a été payée
  /** Un essai payé avec les règles d'avant, sur la facture d'alors ; puis le réemploi gratuit sur la facture d'aujourd'hui ; puis, si demandé, le pour de bon. */
  async function reprendre(payeeSur, reponse, faire, { ecrire = true, bonsSeulement = false, change = (l) => l, ecrireSur = faire } = {}) {
    const paye = await relire(payeeSur, [reponse], { ...TOUS, version: ANCIENNE });
    assert.equal(paye.client.vus.length, 1);
    const options = { ...TOUS, bonsSeulement, options: { cadres: [[]] } };
    const essai = await relire(faire(), [], { ...options, reemploi: true, empreinte: paye.r.empreinte, lecture: change(surDisque(paye.r)) });
    assert.deepEqual([essai.client.vus.length, essai.r.appels ?? 0, essai.w.ordre.length, essai.r.ecrit], [0, 0, 0, false], 'gratuit, rien d\'écrit');
    if (!ecrire || !essai.r.empreinte) return { essai };
    return { essai, ...(await relire(ecrireSur(), [], { ...options, mode: 'pour_de_bon', empreinte: essai.r.empreinte, lecture: surDisque(essai.r) })) };
  }
  const uneLigne = (plus = {}, tete = {}) => lu({ total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'BETON ESSAI', quantite: 4, unite: 'M3', prix_unitaire_ht: 25, total_ht: 100, taux_tva: 20, ...plus }], ...tete });
  const cent = (plus = {}) => sans({ affiche: { ...AFFICHE({ montant_ht: 100, montant_tva: 20, montant_ttc: 120 }, { fournisseur: { siren: AUTRE } }) }, ...plus });
  const ecrites = (w) => w.ecritures.remplacements[0].lignes.map((l) => [l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.montant_ht]);
  test('RP-1 facture de situation : la lecture payée avec les règles d\'avant resert sans appel ; ligne et prix du papier gardés, « déjà facturé » ajouté, cadres reposés', async () => {
    const faire = () => sans({ lignes: [PHASE()], cadresSurLignes: ['ligne-1'], cadresAReposer: CADRES });
    const { essai, r, w } = await reprendre(sans({ lignes: [PHASE({ prix_unitaire_ht: null })] }), SITUATION(), faire);
    assert.deepEqual([essai.r.resultat, r.resultat, r.ecrit], ['lignes_remplacees', 'lignes_remplacees', true], JSON.stringify(essai.r));
    assert.deepEqual(ecrites(w), [['Phase étude, situation 4', 65, '%', 1000, 650], ['CUMUL PRECEDENT : FACTURE N° 9000000000', null, null, null, -520]]);
    assert.deepEqual(JSON.parse(w.ecritures.reperes[0].valeurs[1]), CADRES);
    assert.equal(w.ecritures.scans[0].ajout.relecture.reemploi.version_lecture, ANCIENNE);
  });
  test('RP-2 écotaxe déjà comprise, prix avant remise, quantité et prix vides : seules ces valeurs changent', async () => {
    const taxe = [range(1, 'BETON ESSAI', 100, { quantite: 4, prix_unitaire_ht: 25 }), range(2, 'Écotaxe', 1.5)];
    const a = await reprendre(cent({ lignes: taxe }), uneLigne({ prix_unitaire_ht: 25.001 }), () => cent({ lignes: taxe }));
    assert.deepEqual([a.r.resultat, ecrites(a.w)], ['lignes_remplacees', [['BETON ESSAI', 4, null, 25, 100]]], JSON.stringify(a.essai.r));   // la ligne juste ne change pas du tout
    assert.equal(a.w.ecritures.scans[0].ajout.relecture.taxe_retiree, 2);
    const brut = [range(1, 'BETON ESSAI', 100, { quantite: 1, prix_unitaire_ht: 140 })];
    const b = await reprendre(cent({ lignes: brut }), uneLigne({ quantite: 1, prix_unitaire_ht: 100 }), () => cent({ lignes: brut, cadresSurLignes: ['ligne-1'], cadresAReposer: CADRES }));
    assert.deepEqual([ecrites(b.w), b.w.ecritures.reperes.length], [[['BETON ESSAI', 1, null, 100, 100]], 1], JSON.stringify(b.essai.r));
    const vides = [range(1, 'BETON ESSAI', 100)];
    const c = await reprendre(cent({ lignes: vides }), uneLigne(), () => cent({ lignes: vides }));
    assert.deepEqual(ecrites(c.w), [['BETON ESSAI', 4, 'M3', 25, 100]]);
    // Une ligne retirée alors que des lignes portent un cadre : gardée, aucun cadre perdu.
    const d = await reprendre(cent({ lignes: taxe }), uneLigne(), () => cent({ lignes: taxe, cadresSurLignes: ['ligne-1'] }), { ecrire: false });
    assert.deepEqual([d.essai.r.resultat, d.essai.r.raisons], ['gardee', ['recul']]);
  });
  test('RP-3 numéro ou type corrigé par une personne : il reste, les lignes sont complétées ; un autre champ, un geste, une ligne touchée ou un autre type lu : rien', async () => {
    const vides = [range(1, 'BETON ESSAI', 100)];
    const corrigee = (corrections, plus = {}) => () => cent({ lignes: vides, enteteCorrigee: true, corrections: corrections.map((c) => ({ regle_m16: true, ...c })), ...plus });
    const a = await reprendre(cent({ lignes: vides }), uneLigne({}, { numero: '9000000002' }), corrigee([{ champ: 'numero', valeur: '9000000003' }]));
    assert.deepEqual([a.r.resultat, a.w.ecritures.scans[0].ajout.numero, ecrites(a.w)[0][1]], ['lignes_remplacees', undefined, 4], JSON.stringify(a.essai.r));
    const sansCorrection = await reprendre(cent({ lignes: vides }), uneLigne({}, { numero: '9000000002' }), () => cent({ lignes: vides }), { ecrire: false });
    assert.equal(sansCorrection.essai.r.resultat, 'gardee', 'un autre numéro, sans correction d\'une personne : gardée');
    const refus = async (faire, raison) => { const x = await reprendre(cent({ lignes: vides }), uneLigne(), faire, { ecrire: false }); assert.equal(x.essai.r.sans_appel ?? x.essai.r.raisons[0], raison, JSON.stringify(x.essai.r)); };
    await refus(corrigee([{ champ: 'type_document', valeur: 'avoir' }], { type_corrige: true }), 'positions_differentes');
    await refus(corrigee([{ champ: 'montant_ht', valeur: '100' }]), 'touchee_par_une_personne');
    await refus(corrigee([{ champ: 'numero', valeur: 'X' }], { gesteFacture: true }), 'touchee_par_une_personne');
    await refus(corrigee([{ champ: 'numero', valeur: 'X' }], { touchees: { 1: 'correction' } }), 'touchee_par_une_personne');
    await refus(() => cent({ lignes: vides, statut: 'refusee' }), 'rejetee');
  });
  test('RP-3 bis une correction d\'avant la migration 074 tomberait avec un scan neuf : la facture est touchée, rien n\'est relu ni écrit ; illisible = pareil', async () => {
    const vides = [range(1, 'BETON ESSAI', 100)];
    assert.match(SQL_CORRECTIONS_ENTETE, /e\.regle_m16/);
    const avec = (...corrections) => () => cent({ lignes: vides, enteteCorrigee: true, corrections });
    const recente = { champ: 'numero', valeur: '9000000003', regle_m16: true };
    for (const ancienne of [{ champ: 'numero', valeur: '9000000003', regle_m16: false }, { champ: 'type_document', valeur: 'facture', regle_m16: false }, { champ: 'numero', valeur: '9000000003' }]) {
      const x = await reprendre(cent({ lignes: vides }), uneLigne(), avec(ancienne), { ecrire: false });
      assert.deepEqual([x.essai.r.sans_appel, x.essai.r.empreinte], ['touchee_par_une_personne', undefined], JSON.stringify(ancienne));
    }
    // Entre l'essai et l'écriture : refusée aussi. Avec une correction récente seule, l'écriture passe.
    const y = await reprendre(cent({ lignes: vides }), uneLigne(), avec(recente), { ecrireSur: avec({ ...recente, regle_m16: false }) });
    assert.deepEqual([y.r.sans_appel, ecritMetier(y.w)], ['touchee_par_une_personne', 0]);
    assert.equal((await reprendre(cent({ lignes: vides }), uneLigne(), avec(recente))).r.ecrit, true);
  });
  test('RP-4 jamais une ligne remplacée par une ancienne lecture ; autre fichier, autre scan, lecture changée ou déjà passée par une garde : refus ; ligne ou correction changée après l\'essai : rien d\'écrit', async () => {
    const autre = await reprendre(sans(), lu(), () => sans({ lignes: [range(1, 'AUTRE TRAVAIL', 130)] }), { ecrire: false });
    assert.deepEqual([autre.essai.r.resultat, autre.essai.r.raisons], ['gardee', ['positions_differentes']]);
    const vides = [range(1, 'BETON ESSAI', 100)]; const faire = () => cent({ lignes: vides });
    const code = (c) => (e) => e instanceof ErreurPorte && e.code === c;
    await assert.rejects(reprendre(faire(), uneLigne(), faire, { change: (l) => ({ ...l, fichier: 'a'.repeat(64) }) }), code('lecture_essai_perimee'));
    await assert.rejects(reprendre(faire(), uneLigne(), faire, { change: (l) => ({ ...l, scan_affiche: SCAN_NEUF }) }), code('lecture_essai_perimee'));
    await assert.rejects(reprendre(faire(), uneLigne(), faire, { change: (l) => { l.document.lignes[0].quantite = 5; return l; } }), code('lecture_essai_differente'));
    const essai = (await reprendre(faire(), uneLigne(), faire, { ecrire: false })).essai.r;
    const encore = await relire(faire(), [], { ...TOUS, reemploi: true, empreinte: essai.empreinte, lecture: surDisque(essai) });
    assert.deepEqual(encore.r.raisons, ['positions_differentes'], 'la lecture d\'un réemploi ne se réemploie pas');
    for (const ecrireSur of [() => cent({ lignes: [range(1, 'BETON ESSAI', 100, { unite: 'KG' })] }), () => cent({ lignes: vides, enteteCorrigee: true, corrections: [{ champ: 'numero', valeur: 'X', regle_m16: true }] })]) {
      const x = await reprendre(faire(), uneLigne(), faire, { ecrireSur });
      assert.deepEqual([x.r.raisons, ecritMetier(x.w)], [['differe_de_l_essai'], 0]);
    }
  });
  test('RP-5 bons seulement : les bons d\'une lecture payée, aucune ligne ni aucun cadre changé', async () => {
    const { essai, r, w } = await reprendre(sans(), UN_BON(), () => sans({ lignes: DETAILLEES(), cadresSurLignes: ['ligne-1'] }), { bonsSeulement: true });
    assert.deepEqual([essai.r.resultat, r.ecrit, w.ecritures.remplacements.length, w.ecritures.reperes.length], ['completee', true, 0, 0], JSON.stringify(essai.r));
    assert.deepEqual(w.ecritures.scans[0].ajout.bons.map((b) => b.numero), ['900001']);
  });
  test('RP-6 lignes complétées, au moindre doute null : montant, article, quantité, unité, remise, calcul, somme, taxe, bons déjà rangés, rien à corriger', () => {
    const affiche = { montant_ht: 100, type_document: 'facture', extraction: {} };
    const ligne = (plus = {}) => ({ designation: 'BETON ESSAI', quantite: 4, unite: 'M3', prix_unitaire_ht: 25, montant_ht: 100, ...plus });
    const doc = (...lignes) => ({ scan: { type_document: 'facture', extraction: { bons: [{ numero: '', premiere_ligne: 1, derniere_ligne: 1 }], numero: 'N' } }, lignes });
    const vide = range(1, 'BETON ESSAI', 100);
    const bon = garderLignesCompletees(doc(ligne()), [vide], affiche);
    assert.deepEqual([bon.lignes_completees, bon.lignes[0].quantite, bon.scan.extraction.bons, bon.scan.extraction.lignes_lues], [[1], 4, undefined, [100]]);   // un bon mal formé n'est pas repris
    const non = (d, rangees = [vide], a = affiche) => assert.equal(garderLignesCompletees(d, rangees, a), null);
    non(doc(ligne({ montant_ht: 100.01 })));
    non(doc(ligne({ designation: 'AUTRE TRAVAIL' })));
    non(doc(ligne({ prix_unitaire_ht: 24 })));
    non(doc(ligne()), [{ ...vide, quantite: 5 }]);
    non(doc(ligne()), [{ ...vide, prix_unitaire_ht: 30 }]);
    non(doc(ligne()), [{ ...vide, unite: 'KG' }]);
    non(doc(ligne({ remise_pct: 5 })));
    non(doc(ligne()), [{ ...vide, quantite: 1, prix_unitaire_ht: 140 }]);
    non(doc(ligne()), [vide], { ...affiche, montant_ht: 100.01 });
    non(doc(ligne()), [vide], { ...affiche, extraction: { bons: [{ numero: 'B1' }] } });
    non(doc(ligne()), [{ ...vide, quantite: 4, prix_unitaire_ht: 25 }]);
    const juste = { ...vide, quantite: 4, prix_unitaire_ht: 25 };
    assert.equal(garderLignesCompletees(doc(ligne()), [juste, range(2, 'Écotaxe', 1.5)], affiche).taxe_retiree, 2);
    non(doc(ligne()), [juste, range(2, 'Livraison', 1.5)]);
    non(doc(ligne()), [juste, range(2, 'écotaxe', 1.5), range(3, 'écotaxe', 1.5)]);
    non(doc(ligne()), [juste, range(2, 'écotaxe', 1.5)], { ...affiche, montant_ht: 101.5 });
  });
  test('RP-7 le lot et le lanceur : ni client, ni plafond, ni dépense ; --reprendre seulement à l\'essai, tous fournisseurs, avec --ids', async () => {
    const jamais = async () => assert.fail('aucun client au réemploi');
    const e = new Map([[uuid(1), 'a'.repeat(64)]]);
    const { r } = await lot([uuid(1)], { tous: true, reemploi: true, deja: 4.99, empreintes: e, lireLecture: async () => ({}), clientPour: jamais, relire: async ({ client, lectureEssai }) => { assert.deepEqual([client ?? null, lectureEssai], [null, {}]); return bilan(); } });
    assert.deepEqual([r.arret, r.totaux.lues], ['fin', 1], JSON.stringify(r));
    assert.match(texteRapportScans(r), /Réemploi : des lectures déjà payées/);
    assert.equal((await lot([uuid(2)], { tous: true, reemploi: true, empreintes: e, lireLecture: async () => ({}), clientPour: jamais })).r.arret, 'sans_essai');
    await assert.rejects(lot([uuid(1)], { reemploi: true, empreintes: e, lireLecture: async () => ({}) }), TypeError);
    for (const o of [{ essai: true }, { tous: true }, { tous: true, pourDeBon: true, confirmer: 'b', apresEssai: 'r' }]) assert.match(modeDemande({ ...o, reprendre: 'r' }).erreur, /--reprendre/);
    assert.deepEqual(modeDemande({ tous: true, essai: true, reprendre: 'r' }), { mode: 'essai' });
    await assert.rejects(relire(cent(), [], { reemploi: true, empreinte: 'a'.repeat(64), lecture: {} }), TypeError);
    assert.match(spawnSync(process.execPath, [path.join(racine, 'outils/base/relire-scans-lot.mjs'), '--essai', '--tous-fournisseurs', '--reprendre', 'r', '--projet', 'projet-essai', '--espace', 'essai', '--port', '5555'], { encoding: 'utf8' }).stderr, /--reprendre demande --ids/);
  });
  test('TF-6 les mêmes valeurs, un libellé différent : rien ne change ; des lignes déjà exactes ne perdent pas le lien d\'un article', async () => {
    const lignes = LU().lignes.map((x, i) => range(i + 1, `${x.designation} AVANT`, x.total_ht, { quantite: x.quantite ?? null, unite: x.unite ?? null, prix_unitaire_ht: x.prix_unitaire_ht ?? null }));
    const premier = await relire(sans(), [lu()], TOUS);
    const memes = premier.w.m.posees.map((x, i) => ({ ...lignes[i], ...x, id: `ligne-${i + 1}`, position: i + 1, designation: `${x.designation} AVANT` }));
    const { r } = await relire(sans({ lignes: memes }), [lu()], TOUS);
    assert.equal(r.resultat, 'identique', JSON.stringify(r));
    const lien = { id: 'ligne-1', article_fournisseur_id: 'a', travaille: false, reporte: false };
    const autres = memes.map((x) => ({ ...x, reference_fournisseur: 'REF-AVANT' }));   // mêmes quantités, mêmes prix, une référence relue autrement
    const perdu = await relire(sans({ lignes: autres, liens: [lien] }), [lu()], TOUS);
    assert.equal(perdu.r.liens_articles.avant > perdu.r.liens_articles.reportes, true, JSON.stringify(perdu.r));
    assert.deepEqual(perdu.r.raisons, ['recul']);
    // Des lignes sans quantité ni prix : la relecture les apporte, elle est retenue (le lien se refait).
    assert.equal((await relire(sans({ liens: [lien] }), [lu()], TOUS)).r.resultat, 'lignes_remplacees');
  });
  test('TF-7 le lot : 1 000 factures, 5 € en tout, dix en-têtes différents d\'affilée ; sans l\'option, 50, 2 € et trois ; un appel prévu sans consigne', async () => {
    assert.deepEqual([LOT_TOUS_MAX, PLAFOND_TOTAL_TOUS_EUR], [1000, 5]);
    const ids = Array.from({ length: 60 }, (_, i) => uuid(i + 1));
    assert.equal((await lot(ids, { tous: true, cout: 0.001 })).r.totaux.lues ?? 60, 60);
    await assert.rejects(lot(ids), TypeError);
    await assert.rejects(lot([uuid(1)], { tous: true, plafondEur: 5.01 }), TypeError);
    assert.equal((await lot([uuid(1)], { tous: true, deja: 4.95 })).r.arret, 'plafond');
    const x = await lot(ids, { tous: true, cout: 0.001, relire: async () => bilan({ resultat: 'gardee', raisons: ['totaux_differents'] }) });
    assert.deepEqual([x.r.arret, x.d.lues.length], ['refus_structurels', 10]);
    assert.match(modeDemande({ tous: true, essai: true, plafondEur: '5.5' }).erreur, /5 €/);
    assert.deepEqual(modeDemande({ tous: true, essai: true, plafondEur: '4' }), { mode: 'essai' });
    const c = await lot([uuid(1), uuid(2)], { tous: true, mode: 'compter', relire: async ({ factureId }) => ({ relisible: true, regle: factureId === uuid(1) ? null : 'x' }) });
    assert.equal(c.r.estimation.appels_prevus, 3);
    assert.match(SQL_SCANS_CANDIDATS, /<> 'refusee'/);
    assert.doesNotMatch(SQL_SCANS_CANDIDATS, /a_valider|acceptee/);
  });
  test('TF-8 les parts ne se croisent pas et couvrent tout ; un rapport d\'essai dit ce qui est déjà vu et ce qui est à écrire ; il s\'écrit au fil de l\'eau', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => uuid(i + 1));
    assert.deepEqual([1, 2, 3].flatMap((k) => partDe(ids, `${k}/3`)).sort(), ids);
    assert.deepEqual([partDe(ids), partDe(ids, '4/3'), partDe(ids, 'x')], [ids, null, null]);
    const jets = [];
    const { r } = await lot(ids.slice(0, 4), { tous: true, auFil: (y) => jets.push(y.lignes.length), relire: async ({ factureId }) => {
      if (factureId === uuid(2)) return bilan({ resultat: 'gardee', raisons: ['recul'] });
      if (factureId === uuid(3)) throw new ErreurIaTransitoire('x', []);
      return bilan(factureId === uuid(4) ? { resultat: 'identique' } : {});
    } });
    const texte = texteRapportScans(r);
    assert.deepEqual(jets, [1, 2, 3, 4]);
    assert.deepEqual([dejaVuesEssai(texte), aEcrireEssai(texte)], [[uuid(1), uuid(2), uuid(4)], [uuid(1)]]);
    assert.match(texte, /Portée : tous les fournisseurs, toutes les factures non rejetées/);
    assert.deepEqual([dejaVuesEssai('autre'), aEcrireEssai('autre')], [[], []]);
  });
});
