// 138 (statut des contrôles des factures, PR A1a, 21/12/2026) : ce qui se prouve SANS base. L'état rangé d'une pastille (A1-1), la clé de groupe, « périmé » (A1-10), le calcul du
// remplissage = celui de l'écran (A1-8), le service `controles_remplir` (refus avant la base, essai en lecture seule, ordre des écritures, lecture partielle, cas vide : A1-8, A1-11, A1-13)
// et la porte de l'interrupteur `regler_controles_factures_source` (A1-11). La base elle-même (file, déclencheurs, droits, journal) se prouve contre un vrai PostgreSQL :
// outils/base/tests/138_factures_controles.sql. Aucun appel réseau, données inventées, exemples à 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { etatDePastille, cleFournisseurControles, calculerPastilles, lignesContenuDeLaListe, PASTILLE_INCONNUE } from '../js/modules/achatsfactures/pastilles.js';
import { agenceRetenue } from '../js/modules/achatsfactures/agences.js';
import { indexerIbansReconnus, reconnusValables, VERSION_REGLE } from '../js/modules/achatsfactures/controles.js';
import { creerDonnees, originesDeLaListe, COLONNES_ANALYSES } from '../js/modules/achatsfactures/donnees.js';
import { TABLE_FACTURES, MARQUE_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';
import { calculerPastillesListe, lignesDeStatut, statutPerime, enPaquets, ErreurLecturePartielle, PAQUET_STATUTS } from '../js/modules/achatsfactures/statut-controles.js';
import { lireEssais, lireFacturesTest } from '../js/modules/achatscommun/essai.js';
import * as lectures from '../js/modules/achatscommun/base-supabase.js';
import { creerServiceControlesFactures, ACTION_REMPLIR_CONTROLES, PREFIXE_CONTROLES, SQL_NOTER_EMPREINTE, SQL_PRENDRE, SQL_ECRIRE, SQL_CLORE, SQL_EN_VIGUEUR, SQL_RETIRER,
  empreinteIdentite, MESSAGE_RESERVE, MESSAGE_IDENTITE, surveillerLectures, LECTURES_SURVEILLEES } from '../functions/src/base/controles-factures.js';
import { lireIbansReconnusEspace, COLONNES_VUE_RECONNUS } from '../js/modules/achatsfactures/donnees.js';
import { lireSirensCorriges } from '../js/modules/achatsfactures/corrections-sirens.js';
import { ErreurLecturePartielle as ErreurPartielleServeur } from '../functions/partage/modules/achatsfactures/statut-controles.js';
import { creerServiceAchatsBase, MESSAGE_CONTROLES_SOURCE_RESERVE, SOURCES_CONTROLES } from '../functions/src/base/achats-base.js';
import { RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');

// ---------------------------------------------------------------- A1-1 : l'état d'une pastille
describe('A1-1 l’état rangé d’une pastille (etatDePastille)', () => {
  test('A1-1 anomalie, à vérifier (avec leurs nombres), non contrôlé, aucun', () => {
    assert.deepEqual(etatDePastille({ niveau: 'danger', rouge: true, texte: 'Anomalie : x', points: [{ rouge: true }, { rouge: false }, { rouge: true }] }), { etat: 'anomalie', nb_anomalies: 2, nb_a_verifier: 1 });
    assert.deepEqual(etatDePastille({ niveau: 'danger', rouge: false, texte: 'À vérifier : x', points: [{ rouge: false }] }), { etat: 'a_verifier', nb_anomalies: 0, nb_a_verifier: 1 });
    assert.deepEqual(etatDePastille({ ...PASTILLE_INCONNUE }), { etat: 'non_controle', nb_anomalies: 0, nb_a_verifier: 0 });
    assert.equal(etatDePastille({ niveau: 'neutre', rouge: false, texte: 'Lignes non vérifiées dans la liste : ouvre la facture' }).etat, 'non_controle');
    assert.equal(etatDePastille(null).etat, 'non_controle', 'pas de pastille : jamais « aucun »');
    assert.equal(etatDePastille({ niveau: 'ok', rouge: false, texte: 'Contrôles automatiques : tout va bien' }).etat, 'aucun');
    assert.equal(etatDePastille({ niveau: 'neutre', rouge: false, texte: 'Rien de spécial' }).etat, 'aucun');
    assert.equal(etatDePastille({ niveau: 'neutre', rouge: false, texte: 'Facture déjà décidée : rien à contrôler' }).etat, 'aucun');
  });
  test('A1-1 une pastille réelle de calculerPastilles donne l’état attendu (calcul en échec = non contrôlé, jamais vert)', () => {
    const f = { id: 'f1', statut: 'a_valider', fournisseur: 'Fournisseur Essai', montant_ttc: 120, extraction: null };
    const p = calculerPastilles([f], { f1: 1 }, true, false)[f.id]; // analyses illisibles
    assert.equal(etatDePastille(p).etat, 'non_controle');
  });
});

describe('138 la clé de groupe de la file (cleFournisseurControles)', () => {
  test('A1-2 SIREN, sinon nom (majuscules mises à part, comme les voisines), sinon la facture seule', () => {
    assert.equal(cleFournisseurControles({ id: 'f1', fournisseur_siren: '552100554' }), 's:552100554');
    assert.equal(cleFournisseurControles({ id: 'f1', fournisseur: 'Fournisseur ESSAI' }), cleFournisseurControles({ id: 'f2', fournisseur: 'fournisseur essai' }));
    assert.match(cleFournisseurControles({ id: 'f1', fournisseur: 'Fournisseur Essai' }), /^n:/);
    assert.equal(cleFournisseurControles({ id: 'f9' }), 'f:f9');
    assert.match(cleFournisseurControles({ id: 'f1', extraction: { fournisseur: { siren: '552100554' } } }), /^s:552100554$/);
  });
});

// ---------------------------------------------------------------- A1-10 : périmé
describe('A1-10 « périmé » se décide par la version des règles et la file, jamais par le temps', () => {
  const ligne = (o = {}) => ({ facture_id: 'f1', version_regle: VERSION_REGLE, demande_en_attente: false, calcule_le: '2026-01-01T00:00:00Z', ...o });
  test('A1-10 même version, aucune demande : à jour, même vieux de plusieurs mois', () => {
    assert.equal(statutPerime(ligne(), { id: 'f1' }), false);
  });
  test('A1-10 autre version, demande en attente, ligne absente : périmé', () => {
    assert.equal(statutPerime(ligne({ version_regle: VERSION_REGLE - 1 })), true);
    assert.equal(statutPerime(ligne({ demande_en_attente: true })), true);
    assert.equal(statutPerime(null), true);
  });
  test('A1-10 facture qui attend sa lecture différée : toujours recalculée (sa pastille dépend de l’heure)', () => {
    assert.equal(statutPerime(ligne(), { id: 'f1', extraction_erreur: MARQUE_LECTURE_DIFFEREE }), true);
  });
  test('A1-10 la version des règles est un entier ≥ 1', () => {
    assert.ok(Number.isInteger(VERSION_REGLE) && VERSION_REGLE >= 1);
  });
});

// ---------------------------------------------------------------- A1-8 : le remplissage = le calcul de l'écran
/** Faux client de la base (comme tests/achatsfactures-donnees.test.js) : `tables` donne les lignes rendues par table ; « analyses » pour la 2e lecture des factures. */
function fauxClient(tables, { pannes = [] } = {}) {
  const lire = async (table, opts) => {
    const cle = table === TABLE_FACTURES && opts.colonnes === COLONNES_ANALYSES ? 'analyses' : table;
    if (pannes.includes(cle)) throw Object.assign(new Error('panne'), { code: 'panne' });
    let lignes = tables[cle] ?? [];
    for (const [col, op, val] of opts.filtres ?? []) {
      if (op === 'eq') lignes = lignes.filter((l) => l[col] === val);
      if (op === 'in') lignes = lignes.filter((l) => val.includes(l[col]));
    }
    return { lignes, tronque: false, message: '' };
  };
  return { lire, appeler: async () => [] };
}
/** 40 factures inventées (30 à valider) de 4 fournisseurs, avec des doublons de numéro, un SIREN manquant et des lignes. */
function jeu() {
  const factures = [];
  const lignes = [];
  for (let i = 1; i <= 40; i += 1) {
    const siren = i % 4 === 0 ? null : ['552100554', '732829320', '542107651'][i % 3];
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    factures.push({ id, statut: i <= 30 ? 'a_valider' : 'acceptee', fournisseur: siren ? `Fournisseur ${siren.slice(0, 3)}` : 'Fournisseur Sans Siren', fournisseur_siren: siren,
      numero: `F-${i % 7}`, montant_ht: 100, montant_tva: 20, montant_ttc: 120, date_facture: '2026-11-02', created_at: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, chantier_id: null, etablissement_id: null });
    for (let p = 1; p <= (i % 3); p += 1) lignes.push({ facture_id: id, position: p });
  }
  const analyses = factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: { numero: f.numero, fournisseur: f.fournisseur_siren ? { siren: f.fournisseur_siren } : { nom: f.fournisseur } } }));
  return { factures, analyses, lignes_facture: lignes };
}
/** Le calcul de l'écran, recopié de ecran.js (`charger`) : le test statique plus bas vérifie que ecran.js fait toujours cet appel. */
async function calculEcran(d, identite) {
  const lue = await d.chargerFactures();
  const [nb, es, ct, ir] = await Promise.allSettled([d.chargerNombreLignes(lue.liste), d.chargerEssais(), lignesContenuDeLaListe(d, lue.liste, { analysesLues: lue.analysesLues, complete: lue.complete }), d.chargerIbansReconnus()]);
  const reconnus = indexerIbansReconnus(reconnusValables(ir.status === 'fulfilled' ? ir.value : [], originesDeLaListe(lue.liste)));
  return calculerPastilles(lue.liste, nb.status === 'fulfilled' ? nb.value : null, lue.complete, lue.analysesLues, identite, es.status === 'fulfilled' ? es.value : null, ct.status === 'fulfilled' ? ct.value : null, reconnus, lue.agences ?? null, agenceRetenue);
}

describe('A1-8 le remplissage calcule exactement ce que calcule l’écran', () => {
  test('A1-8 40 factures (30 à valider) : mêmes pastilles que l’écran, une ligne par facture à valider, répartition identique', async () => {
    const t = jeu();
    const d = () => creerDonnees({ client: fauxClient(t), actions: null });
    const ecran = await calculEcran(d(), null);
    const r = await calculerPastillesListe(d(), null, { strict: true });
    assert.deepEqual(r.pastilles, ecran);
    const lignes = lignesDeStatut(r.liste, r.pastilles);
    assert.equal(lignes.length, 30, 'une ligne par facture à valider');
    for (const l of lignes) {
      assert.deepEqual(l.pastille, ecran[l.facture_id]);
      assert.equal(l.etat, etatDePastille(ecran[l.facture_id]).etat);
      assert.equal(l.version_regle, VERSION_REGLE);
      assert.match(l.cle, /^[snf]:/);
    }
    // Rejoué : le même résultat (rien ne dépend de l'heure ni d'un tirage).
    const encore = lignesDeStatut((await calculerPastillesListe(d(), null, { strict: true })).liste, (await calculerPastillesListe(d(), null, { strict: true })).pastilles);
    assert.deepEqual(encore, lignes);
  });
  test('A1-8 mode strict : une lecture en échec arrête tout (analyses, nombre de lignes) ; l’écran, lui, garde ses replis', async () => {
    const t = jeu();
    for (const panne of ['analyses', 'lignes_facture']) {
      const d = creerDonnees({ client: fauxClient(t, { pannes: [panne] }), actions: null });
      await assert.rejects(calculerPastillesListe(d, null, { strict: true }), (e) => e instanceof ErreurLecturePartielle && e.code === 'lecture_partielle', panne);
      const sansStrict = await calculerPastillesListe(creerDonnees({ client: fauxClient(t, { pannes: [panne] }), actions: null }), null);
      assert.equal(Object.keys(sansStrict.pastilles).length, 40, `${panne} : l’écran garde la liste`);
    }
  });
  test('A1-13 espace sans aucune facture : zéro ligne', async () => {
    const r = await calculerPastillesListe(creerDonnees({ client: fauxClient({}), actions: null }), null, { strict: true });
    assert.deepEqual(lignesDeStatut(r.liste, r.pastilles), []);
  });
  test('A1-8 paquets de 1 000 au plus (la base refuse au-delà)', () => {
    assert.equal(PAQUET_STATUTS, 1000);
    assert.deepEqual(enPaquets(Array.from({ length: 2500 }, (_, i) => i)).map((p) => p.length), [1000, 1000, 500]);
    assert.deepEqual(enPaquets([]), []);
  });
  test('A1-8 parité verrouillée : ecran.js fait toujours le même appel que statut-controles.js (sinon, aligner les deux dans la même PR)', () => {
    const ecran = lire('js/modules/achatsfactures/ecran.js');
    assert.ok(ecran.includes("pastilles = calculerPastilles(toutes, nb.status === 'fulfilled' ? nb.value : null, complete, analysesLues, qui.status === 'fulfilled' ? qui.value : null, essais, ct.status === 'fulfilled' ? ct.value : null, reconnus, lue.agences ?? null, agenceRetenue, indexerPointsAcquittes(pa.status === 'fulfilled' ? pa.value : null), indexerBonsAilleurs(ba.status === 'fulfilled' ? ba.value : null), !lue.testsLus);"));
    assert.ok(lire('js/modules/achatsfactures/statut-controles.js').includes('agenceRetenue, indexerPointsAcquittes(pa.status === \'fulfilled\' ? pa.value : null), indexerBonsAilleurs(ba.status === \'fulfilled\' ? ba.value : null), !lue.testsLus);'), 'le même dernier argument côté serveur');
    assert.ok(ecran.includes('const reconnus = indexerIbansReconnus(reconnusValables(ir.status === \'fulfilled\' ? ir.value : [], originesDeLaListe(toutes)));'));
  });
  test('138 les lectures des fournisseurs et factures de test sont les mêmes fonctions (sorties de essai.js sans changement)', () => {
    assert.equal(lireEssais, lectures.lireEssais);
    assert.equal(lireFacturesTest, lectures.lireFacturesTest);
    assert.ok(!/os\/|ui\.js|comptes-maison/.test(lire('js/modules/achatscommun/base-supabase.js').replace(/^\s*\/\/.*$/gm, '')), 'aucun import du navigateur');
  });
});

// ---------------------------------------------------------------- Le service `controles_remplir`
const CONFIG = { espace: 'espace-essai' };
const TITULAIRE = 'titulaire@exemple.test';
/** Fausse connexion : note chaque requête ; répond au catalogue, aux fonctions de 138 ; `installee` : la vue du statut existe. */
function fausseBase({ installee = true, prise = { demandes: [{ id: 'd1' }, { id: 'd2' }], numero_max: 2 }, ecrire = { creees: 1, changees: 0, inchangees: 0 }, enVigueur = ['a', 'b'],
  relations = [], panneSur = null } = {}) {
  const sql = [];
  const catalogue = [...(installee ? [{ relation: 'factures_controles_etat', colonne: 'facture_id', type: 'uuid' }] : [{ relation: 'factures', colonne: 'id', type: 'uuid' }]), ...relations];
  const ouvrir = async () => ({
    async interroger(q, valeurs = []) {
      sql.push([q, valeurs]);
      if (panneSur && panneSur.test(q)) throw new Error('panne de lecture inventée');
      if (q === SQL_CATALOGUE_RELATIONS) return { rows: catalogue };
      if (q === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (q === SQL_NOTER_EMPREINTE) return { rows: [{ r: { changee: true } }] };
      if (q === SQL_PRENDRE) return { rows: [{ r: prise }] };
      if (q === SQL_ECRIRE) return { rows: [{ r: { ok: true, ...ecrire } }] };
      if (q === SQL_CLORE) return { rows: [{ r: (valeurs[0] ?? []).length }] };
      if (q === SQL_EN_VIGUEUR) return { rows: enVigueur.map((facture_id) => ({ facture_id })) };
      if (q === SQL_RETIRER) return { rows: [{ r: (valeurs[0] ?? []).length }] };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, sql, requetes: () => sql.map(([q]) => q) };
}
const PASTILLES = { a: { niveau: 'danger', rouge: true, texte: 'Anomalie : x', points: [{ rouge: true }] }, b: { niveau: 'ok', rouge: false, texte: 'Contrôles automatiques : tout va bien' } };
const calculFaux = (liste = [{ id: 'a', statut: 'a_valider', fournisseur_siren: '552100554' }, { id: 'b', statut: 'a_valider', fournisseur: 'Fournisseur Essai' }, { id: 'c', statut: 'acceptee' }]) =>
  async () => ({ liste, pastilles: { ...PASTILLES, c: { niveau: 'neutre', rouge: false, texte: 'Facture déjà décidée : rien à contrôler' } }, complete: true, analysesLues: true });
function monter({ base = fausseBase(), calculer = calculFaux(), titulaires = [TITULAIRE], identite = { fiche: { raison_sociale: 'Entreprise Essai', siren: '552100554' }, ancien: null, incomplet: false },
  lireIdentite = async () => identite } = {}) {
  const evenements = [];
  const touche = { config: 0 };
  const service = creerServiceControlesFactures({ lireConfiguration: async () => { touche.config += 1; return CONFIG; }, ouvrirConnexion: base.ouvrir, lireIdentite,
    comptesTitulaires: titulaires, journal: (e) => evenements.push(e), calculer });
  return { service, base, evenements, touche };
}

describe('A1-11 le remplissage est refusé AVANT la base hors de l’écran du titulaire', () => {
  test('A1-11 n8n, robots, assistants (même avec le compte titulaire), éditeur ou lecteur d’espace, liste vide : 403, base jamais ouverte', async () => {
    const { service, base, touche } = monter();
    const demande = { action: ACTION_REMPLIR_CONTROLES, essai: true };
    for (const voie of ['n8n', 'robot_courrier', 'robot_lecture', 'robot_routine', 'assistant', 'assistant_claude', 'assistant_chatgpt']) {
      await assert.rejects(service.executer({ voie, email: TITULAIRE }, demande), (e) => e.statut === 403, voie);
    }
    await assert.rejects(service.executer({ voie: 'navigateur', email: 'editeur@exemple.test' }, demande), (e) => e.statut === 403 && e.code === 'controles_remplissage_reserve' && e.message === MESSAGE_RESERVE);
    await assert.rejects(service.executer({ voie: 'navigateur', email: 'lecteur@exemple.test' }, demande), (e) => e.code === 'controles_remplissage_reserve');
    await assert.rejects(monter({ titulaires: [] }).service.executer({ voie: 'navigateur', email: TITULAIRE }, demande), (e) => e.code === 'controles_remplissage_reserve', 'liste vide : personne');
    await assert.rejects(service.executer({ voie: 'navigateur' }, demande), (e) => e.statut === 403, 'sans e-mail');
    assert.equal(base.sql.length, 0); assert.equal(touche.config, 0);
  });
  test('A1-11 demande : « essai » booléen obligatoire, aucune autre clé (400 avant la base)', async () => {
    const { service, base } = monter();
    for (const d of [{ action: ACTION_REMPLIR_CONTROLES }, { action: ACTION_REMPLIR_CONTROLES, essai: 'oui' }, { action: ACTION_REMPLIR_CONTROLES, essai: false, espace: 'autre' }]) {
      await assert.rejects(service.executer({ voie: 'navigateur', email: TITULAIRE }, d), (e) => e.statut === 400 && e.code === 'demande_invalide', JSON.stringify(d));
    }
    assert.equal(base.sql.length, 0);
  });
  test('138 service d’écran : préfixe et action', () => {
    const { service } = monter();
    assert.equal(service.prefixe, PREFIXE_CONTROLES); assert.equal(service.ecranSeulement, true); assert.deepEqual([...service.actions], [ACTION_REMPLIR_CONTROLES]);
  });
});

describe('A1-8 le remplissage : essai, écriture, refus', () => {
  test('A1-8 essai : transaction en LECTURE SEULE, des nombres seulement, aucune écriture ni file touchée', async () => {
    const { service, base, evenements } = monter();
    const r = await service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: true });
    assert.deepEqual(r, { essai: true, factures: 2, anomalie: 1, a_verifier: 0, non_controle: 0, aucun: 1, creees: 0, changees: 0, inchangees: 0, retirees: 0, demandes_closes: 0 });
    assert.equal(base.requetes()[0], 'begin read only');
    for (const q of [SQL_NOTER_EMPREINTE, SQL_PRENDRE, SQL_ECRIRE, SQL_CLORE, SQL_RETIRER]) assert.ok(!base.requetes().includes(q), q);
    assert.ok(!JSON.stringify(evenements).includes('Entreprise Essai') && !JSON.stringify(evenements).includes('@'), 'journal : jamais un nom ni un e-mail');
  });
  test('A1-8 pour de bon : empreinte, prise de la file AVANT le calcul, écriture des factures à valider, clôture des demandes prises, dans UNE transaction', async () => {
    const ordre = [];
    const base = fausseBase();
    const { service } = monter({ base, calculer: async (...a) => { ordre.push('calcul'); return calculFaux()(...a); } });
    const r = await service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false });
    const q = base.requetes();
    assert.equal(q[0], 'begin');
    assert.ok(q.indexOf(SQL_NOTER_EMPREINTE) < q.indexOf(SQL_PRENDRE) && q.indexOf(SQL_PRENDRE) < q.indexOf(SQL_ECRIRE) && q.indexOf(SQL_ECRIRE) < q.indexOf(SQL_CLORE));
    assert.equal(q.at(-1), 'commit');
    const [, [json, raison]] = base.sql.find(([s]) => s === SQL_ECRIRE);
    const lignes = JSON.parse(json);
    assert.equal(raison, 'remplissage');
    assert.deepEqual(lignes.map((l) => [l.facture_id, l.cle, l.etat, l.nb_anomalies]), [['a', 's:552100554', 'anomalie', 1], ['b', lignes[1].cle, 'aucun', 0]]);
    assert.match(lignes[1].cle, /^n:/);
    assert.deepEqual(base.sql.find(([s]) => s === SQL_CLORE)[1], [['d1', 'd2']]);
    assert.equal(r.creees, 1); assert.equal(r.demandes_closes, 2); assert.equal(r.factures, 2);
    // L'empreinte : 64 chiffres hexadécimaux, jamais l'identité elle-même ; même identité = même empreinte.
    const [emp, version] = base.sql.find(([s]) => s === SQL_NOTER_EMPREINTE)[1];
    assert.match(emp, /^[0-9a-f]{64}$/); assert.equal(version, VERSION_REGLE);
    assert.ok(!JSON.stringify(base.sql).includes('Entreprise Essai'));
    assert.equal(empreinteIdentite({ a: 1 }), empreinteIdentite({ a: 1 })); assert.notEqual(empreinteIdentite({ a: 1 }), empreinteIdentite({ a: 2 }));
  });
  test('A1-8 lecture partielle : 503, rien d’écrit, la file n’est pas close, la transaction est annulée', async () => {
    const base = fausseBase();
    const { service } = monter({ base, calculer: async () => { throw new ErreurPartielleServeur('analyses'); } });
    await assert.rejects(service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false }), (e) => e.statut === 503 && e.code === 'lecture_partielle');
    assert.ok(!base.requetes().includes(SQL_ECRIRE) && !base.requetes().includes(SQL_CLORE));
    assert.equal(base.requetes().at(-1), 'rollback');
  });
  test('A1-8 base sans la migration 138 : 503 « pas installée », rien d’écrit', async () => {
    const base = fausseBase({ installee: false });
    await assert.rejects(monter({ base }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false }), (e) => e.statut === 503 && e.code === 'pas_installee');
    assert.ok(!base.requetes().includes(SQL_NOTER_EMPREINTE));
  });
  test('A1-8 facture décidée : son statut en vigueur est RETIRÉ (après l’écriture, avant la clôture) ; une facture absente de la liste n’est jamais retirée ; l’essai compte sans écrire', async () => {
    const base = fausseBase({ enVigueur: ['a', 'c', 'zz'] });   // c : décidée (acceptee) ; zz : absente de la liste (liste coupée, ou autre raison)
    const r = await monter({ base }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false });
    assert.deepEqual(base.sql.find(([q]) => q === SQL_RETIRER)[1], [['c']]);
    const q = base.requetes();
    assert.ok(q.indexOf(SQL_ECRIRE) < q.indexOf(SQL_RETIRER) && q.indexOf(SQL_RETIRER) < q.indexOf(SQL_CLORE));
    assert.equal(r.retirees, 1);
    const essai = fausseBase({ enVigueur: ['a', 'c', 'zz'] });
    const re = await monter({ base: essai }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: true });
    assert.equal(re.retirees, 1, 'essai : combien SERAIENT retirés');
    assert.ok(!essai.requetes().includes(SQL_RETIRER), 'essai : rien d’écrit');
    const rien = fausseBase({ enVigueur: ['a', 'b'] });
    await monter({ base: rien }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false });
    assert.ok(!rien.requetes().includes(SQL_RETIRER), 'aucune facture décidée en vigueur : aucun appel');
  });
  test('A1-13 cas vide : aucune facture, aucune écriture de statut, les nombres à zéro', async () => {
    const base = fausseBase({ prise: { demandes: [], numero_max: null } });
    const r = await monter({ base, calculer: calculFaux([]) }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false });
    assert.equal(r.factures, 0); assert.equal(r.demandes_closes, 0);
    assert.ok(!base.requetes().includes(SQL_ECRIRE) && !base.requetes().includes(SQL_CLORE));
  });
});

// ---------------------------------------------------------------- Mode strict (relecture du 22/12) : les lectures que l'écran avale arrêtent le remplissage
describe('A1-8 mode strict : quatre pannes avalées par l’écran arrêtent le remplissage', () => {
  /** Faux client : `table → erreur | 'tronque' | lignes`. */
  const fauxClient = (reponses = {}) => ({
    async lire(table) {
      const x = reponses[table];
      if (x instanceof Error) throw x;
      if (x === 'tronque') return { lignes: [], tronque: true };
      return { lignes: x ?? [], tronque: false };
    },
    async fermer() {},
  });
  const panne = () => Object.assign(new Error('panne'), { code: 'erreur_base' });
  const absente = () => Object.assign(new Error('absente'), { code: 'relation_inconnue' });
  test('A1-8 strict 1 : IBAN reconnus en panne (la lecture rend [] : avant, le contrôle du mode strict ne le voyait jamais) = panne notée', async () => {
    const { client, pannes } = surveillerLectures(fauxClient({ v_ibans_reconnus: panne() }));
    assert.deepEqual(await lireIbansReconnusEspace(client), [], 'la lecture de l’écran avale la panne');
    assert.deepEqual([...pannes], ['v_ibans_reconnus']);
  });
  test('A1-8 strict 2 : factures de test et fournisseurs de test en panne ou coupés = panne notée', async () => {
    const a = surveillerLectures(fauxClient({ v_factures_test: panne() }));
    assert.equal(await lireFacturesTest(a.client), null);
    assert.deepEqual([...a.pannes], ['v_factures_test']);
    const b = surveillerLectures(fauxClient({ fournisseurs: 'tronque' }));
    assert.equal(await lireEssais(b.client), null);
    assert.deepEqual([...b.pannes], ['fournisseurs']);
  });
  test('A1-8 strict 3 : SIREN corrigés à la main en panne = panne notée', async () => {
    const { client, pannes } = surveillerLectures(fauxClient({ v_corrections_facture: panne() }));
    assert.equal((await lireSirensCorriges(client)).size, 0);
    assert.deepEqual([...pannes], ['v_corrections_facture']);
  });
  test('A1-8 strict : une vue ABSENTE (migration pas installée) reste un repli normal ; une table non surveillée ne compte pas', async () => {
    const { client, pannes } = surveillerLectures(fauxClient({ v_factures_test: absente(), chantiers: panne() }));
    assert.equal(await lireFacturesTest(client), null);
    await assert.rejects(client.lire('chantiers', {}));
    assert.equal(pannes.size, 0);
    assert.deepEqual([...LECTURES_SURVEILLEES].sort(), ['etablissements_fournisseur', 'factures_meme_refus', 'fournisseurs', 'v_bons_deja_factures', 'v_corrections_facture', 'v_factures_corrections_etat', 'v_factures_points_acquittes', 'v_factures_test', 'v_ibans_reconnus']);
  });
  test('A1-8 strict : dans le service, une panne avalée = 503 lecture_partielle, rien d’écrit, file non close, transaction annulée', async () => {
    // La vue des IBAN reconnus existe (catalogue) mais sa lecture tombe en panne : la lecture de l'écran rend [], le service la voit quand même.
    const base = fausseBase({ relations: COLONNES_VUE_RECONNUS.map((colonne) => ({ relation: 'v_ibans_reconnus', colonne, type: 'text' })), panneSur: /v_ibans_reconnus/ });
    const calculer = async (client, identite) => { assert.deepEqual(await lireIbansReconnusEspace(client), []); return calculFaux()(client, identite); };
    await assert.rejects(monter({ base, calculer }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false }),
      (e) => e.statut === 503 && e.code === 'lecture_partielle');
    assert.ok(base.requetes().some((q) => /v_ibans_reconnus/.test(q)), 'la vue a bien été lue');
    assert.ok(!base.requetes().includes(SQL_ECRIRE) && !base.requetes().includes(SQL_CLORE) && !base.requetes().includes(SQL_RETIRER));
    assert.equal(base.requetes().at(-1), 'rollback');
  });
  test('A1-8 strict 4 : identité de l’entreprise illisible par PANNE = 503 avant la base (remplissage réel) ; l’essai continue ; une fiche incomplète n’est pas une panne', async () => {
    const lireIdentite = async () => { throw new Error('fiche illisible'); };
    const base = fausseBase();
    await assert.rejects(monter({ base, lireIdentite }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false }),
      (e) => e.statut === 503 && e.code === 'identite_illisible' && e.message === MESSAGE_IDENTITE);
    assert.equal(base.sql.length, 0, 'la base n’est pas ouverte');
    const r = await monter({ lireIdentite }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: true });
    assert.equal(r.essai, true);
    const incomplete = await monter({ identite: { fiche: null, ancien: null, incomplet: true } }).service.executer({ voie: 'navigateur', email: TITULAIRE }, { action: ACTION_REMPLIR_CONTROLES, essai: false });
    assert.equal(incomplete.essai, false);
  });
});

// ---------------------------------------------------------------- A1-11 : la porte de l'interrupteur
describe('A1-11 l’interrupteur regler_controles_factures_source', () => {
  const interdite = { touche: 0 };
  const service = (comptesEssai = [TITULAIRE]) => creerServiceAchatsBase({
    lireConfiguration: async () => { interdite.touche += 1; throw new Error('la configuration ne devait pas être lue'); },
    ouvrirConnexion: async () => { interdite.touche += 1; throw new Error('la base ne devait pas être ouverte'); }, estCompteAutorise: async () => true, comptesEssai });
  const demande = { action: 'regler_controles_factures_source', source: 'statut' };
  test('A1-11 refusé AVANT la base : éditeur d’espace, lecteur, n8n, assistants (même le titulaire), liste vide', async () => {
    interdite.touche = 0;
    const s = service();
    await assert.rejects(s.executer({ voie: 'navigateur', email: 'editeur@exemple.test' }, demande), (e) => e.statut === 403 && e.code === 'controles_source_reserve' && e.message === MESSAGE_CONTROLES_SOURCE_RESERVE);
    await assert.rejects(s.executer({ voie: 'navigateur', email: 'lecteur@exemple.test' }, demande), (e) => e.code === 'controles_source_reserve');
    await assert.rejects(s.executer({ voie: 'n8n' }, demande), (e) => e.statut === 403);
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) await assert.rejects(s.executer({ voie, email: TITULAIRE }, demande), (e) => e.statut === 403, voie);
    await assert.rejects(service([]).executer({ voie: 'navigateur', email: TITULAIRE }, demande), (e) => e.code === 'controles_source_reserve');
    assert.equal(interdite.touche, 0);
  });
  test('A1-11 valeur hors liste ou absente : 400 ; liste fermée ecran / statut ; interdite à n8n par /rpc', async () => {
    await assert.rejects(service().executer({ voie: 'navigateur', email: TITULAIRE }, { action: 'regler_controles_factures_source', source: 'partout' }), (e) => e.statut === 400);
    await assert.rejects(service().executer({ voie: 'navigateur', email: TITULAIRE }, { action: 'regler_controles_factures_source' }), (e) => e.statut === 400);
    assert.deepEqual([...SOURCES_CONTROLES], ['ecran', 'statut']);
    assert.ok(RPC_INTERDITES_N8N.includes('regler_controles_factures_source'));
  });
  test('A1-11 endormi : aucun écran ne lit ni ne règle encore l’interrupteur (A2)', () => {
    const ecran = lire('js/modules/achatsfactures/ecran.js') + lire('js/modules/achatsfactures/donnees.js');
    assert.ok(!/controles_factures_source|factures_controles/.test(ecran));
  });
});

describe('138 branchement du serveur', () => {
  test('138 le service est branché dans la porte de la maison et absent de la plateforme clients (A-FAIRE)', () => {
    const index = lire('functions/src/index.js');
    assert.match(index, /creerServiceControlesFactures\(/);
    assert.match(index, /servicesEcran: \[serviceControlesFacturesPorte, /);
    assert.match(lire('.github/A-FAIRE.md'), /Statut des contrôles des factures : absent chez les clients/);
    assert.match(lire('scripts/preparer-fonctions.js'), /ENTREES_STATUT_CONTROLES = \['achatsfactures\/statut-controles\.js'\]/);
  });
});
