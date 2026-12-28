// AF2 (15/12/2026) : les chiffres par chantier lisent les parts (migration 103). La base fait foi (outils/base/tests/AF2_chiffres_par_parts.sql) ; ici : la porte (la nouvelle vue
// ouverte à l'écran, pas à l'assistant ; n8n refusé AVANT tout SQL sur les vues d'affectation), les mots de la migration identiques à ceux de l'écran, la fiche d'un chantier
// (nouvelle vue, repli sans message), et les fonctions pures du tableau de bord (parts, filtre Chantier, sans chantier). Exemple de 100 € : A 58, B 18, Stock 24.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { MOTS_OU } from '../js/modules/achatsfactures/affectation-mots.js';
import { creerDonnees, VUE_FACTURES_CHANTIER, REPLI_VUE_FACTURES_CHANTIER, COLONNES_FACTURES_CHANTIER } from '../js/modules/achatschantiers/donnees.js';
import { facturesReliees, depensesParMois, totalDepenses } from '../js/modules/achatschantiers/fiche-logique.js';
import { filtrerFactures, filtrerFacturesParParts, rappelAValider } from '../js/modules/tableauachats/filtrage.js';
import { depensesMoisChantier, sansChantier } from '../js/modules/tableauachats/calculs.js';
import { lireDestinations, VUE_FACTURES_CHANTIERS, enFactureTableau } from '../js/modules/tableauachats/colonnes.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/103_chiffres_par_parts.sql');

// ------------------------------------------------------------------ la porte (harnais de tests/base-porte.test.js, réduit)
const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const RELATIONS = ['v_td_chantiers', 'v_td_factures_chantiers', ...LECTURES_INTERDITES_N8N].flatMap((r) => [
  { relation: r, colonne: 'facture_id', type: 'uuid' }, { relation: r, colonne: 'chantier_id', type: 'uuid' },
]);
function fausseBase() {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, journal };
}
const JETON = { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE };
function porte() {
  const base = fausseBase();
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (j !== 'bon') throw new Error('jeton invalide'); return JETON; },
    estCompteAutorise: async (email) => email === 'lea@exemple.fr', ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE],
    stockage: { async ecrire() {}, async lire() { return null; } }, maintenant: () => 1_800_000_000_000, journal: () => {},
  });
  return { gestionnaire, base };
}
async function appeler(p, url, entetes) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
  };
  await gestionnaireDe(p)({ method: 'GET', originalUrl: url, url, headers: h, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const gestionnaireDe = (p) => p.gestionnaire;
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('AF2.18 la porte', () => {
  test('AF2.18 listes : la nouvelle vue est lue par l\'écran, pas par l\'assistant ; la table et les vues intermédiaires par personne', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_td_factures_chantiers'));
    assert.ok(!LECTURES_ASSISTANT.includes('v_td_factures_chantiers'));
    for (const nom of ['affectations_achats', 'v_factures_destinations', 'v_factures_affectees']) {
      assert.ok(!LECTURES_NAVIGATEUR.includes(nom), nom);
      assert.ok(!LECTURES_ASSISTANT.includes(nom), nom);
    }
    assert.deepEqual([...LECTURES_INTERDITES_N8N], ['factures_pdf_joints' /* 194 : le PDF joint à une saisie */, 'factures_rejets', 'v_factures_a_reclamer', 'v_factures_meme_possible', 'v_factures_meme_montants' /* 193 */, 'v_factures_saisie_ecarts', 'factures_meme_confirmes', 'factures_meme_refus', 'v_factures_meme_confirmees' /* 198 (R9d) */, 'factures_saisie_ecarts_gardes', 'v_affectation_lignes', 'v_affectation_endroits', 'v_affectation_taches' /* 245 */, 'v_factures_destinations', 'v_factures_affectees', 'affectations_reparties', 'v_affectations_reparties_ecarts', 'v_factures_avancement', 'v_factures_avancement_etape' /* 204 */,
      'v_chantiers_lus_bons', 'v_noms_chantiers_lus', 'noms_chantiers_lus' /* 136 (AF5a) */, 'v_chantiers_lus_factures' /* 166 */, 'v_personnes_lues_bons', 'v_personnes_lues_factures', 'v_personnes_heures', 'v_personnes_lues_retenues' /* 220 */, 'v_chantiers_vendu', 'v_chantiers_vendus_historique', 'v_rentabilite_chantiers', 'chantiers_vendus', 'rentabilite_modes' /* 187 (rentabilité) */, 'v_chantiers_statut' /* 210 */, 'v_chantiers_nom_recu' /* 221 */, 'v_chantiers_recus', 'v_chantiers_infos_recues', 'v_rentabilite_depuis' /* 223 */, 'v_chantiers_fiche_client' /* 213 */, 'v_chantiers_a_relier', 'v_chantiers_tiers', 'v_rentabilite_heures', 'v_heures', 'v_taches_tiers', 'chantiers_tiers', 'taches_tiers', 'heures_tiers', 'heures_tiers_jours', 'ouvriers_tiers', 'chantiers_correspondances' /* 207 (L3) */, 'v_creations_tiers', 'creations_tiers', 'creations_tiers_evenements' /* 219 */, 'v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur', 'achats_tiers' /* 224 */, 'v_envois_tiers', 'v_envois_a_envoyer', 'envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages' /* 209 (L5) */, 'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes', 'ouvriers_taux', 'heures_saisies' /* 208 */, 'v_agences_posees' /* 175 : qui a posé l'agence */, 'v_choix_ia_retenus', 'v_agences_lues_factures', 'choix_ia_verdicts' /* 177 : la mémoire des propositions */, 'v_liens_ia_facture' /* 178 : l'étoile de chaque texte lu */,
      'v_comptes_facture', 'v_comptes_comptables', 'v_carnet_comptes', 'v_comptes_montants', 'comptes_comptables', 'carnet_comptes', 'carnet_comptes_verdicts', 'comptes_factures' /* 181 : les comptes */, 'v_comptes_revenir' /* 248 */,
      'v_categories_facture', 'v_carnet_categories', 'carnet_categories', 'carnet_categories_verdicts' /* 190 : la mémoire des catégories */, 'v_categories_auto' /* 197 */,
      'v_bl_habitudes_facture', 'v_carnet_pas_de_bl', 'carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts' /* 225 : la mémoire de « Aucun BL » */, 'v_bl_auto' /* 227 */, 'v_bl_liste' /* 235 */, 'achats_bl_rejets', 'v_bl_rejets_courants', 'v_bl_doublons', 'v_bl_liste_doublons' /* 242 */, 'achats_bl_corrections', 'v_bl_corrections_courantes', 'v_bl_valeurs' /* 246 */,
      'v_noms_chantiers_lus_fournisseurs' /* 158 (L10) */,
      'carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'v_enjeux_hausses' /* 170 */, 'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_carnets_hausses_ecarts', // 137 : + les trois tables et les cinq vues des carnets ; 135 : + l'avancement des factures ; AF3a : + les deux de 108 ; 113 : + factures_rejets ; 121 : + les deux vues de la saisie à la main
      'negociations_copies' /* 162 : le montant gardé à la copie du message */,
      'v_factures_points_acquittes', 'v_factures_points_acquittes_journal', 'factures_points_acquittes' /* 142 (Acquitter 1) */,
      'v_factures_comptage' /* 145 (plus de validation, PR 1) */,
      'factures_agence_trouvee' /* 152 (AD3) : l'agence trouvée par le logiciel et le texte lu sur la facture */,
      'v_bl_recus', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture', 'achats_bl_liens', 'achats_bl_lectures', 'v_bl_types', 'v_bons_deja_factures' /* 179 */ /* 157 (rapprochement des BL) */,
      'v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement', 'achats_bl_choix' /* 222 */,
      'v_bl_ecritures_main', 'achats_bl_ecritures_main' /* 180 (écriture à la main des BL) */, 'achats_bl_saisies_main' /* 233 (bon saisi à la main) */,
      'v_achats_supprimes', 'achats_suppressions' /* 206 : la trace des suppressions */,
      'courriels_envois', 'courriels_envois_issues', 'v_courriels_envois' /* 231 : les e-mails envoyés depuis l'écran */]);
    assert.ok(Object.isFrozen(LECTURES_INTERDITES_N8N));
  });
  test('AF2.18 n8n : 403 lecture_refusee, sans aucun SQL, pour chacune des six relations d\'affectation (quatre vues de 100 et 103, deux de 108)', async () => {
    for (const nom of LECTURES_INTERDITES_N8N) {
      const p = porte();
      const r = await appeler(p, `/rest/v1/${nom}?select=facture_id`, N8N);
      assert.equal(r.statut, 403, nom);
      assert.equal(r.json().code, 'lecture_refusee', nom);
      assert.equal(p.base.journal.length, 0, `${nom} : la base n'est jamais ouverte`);
    }
  });
  test('AF2.18 n8n lit toujours v_td_chantiers et v_td_factures_chantiers ; l\'écran lit v_td_factures_chantiers', async () => {
    for (const nom of ['v_td_chantiers', 'v_td_factures_chantiers']) assert.equal((await appeler(porte(), `/rest/v1/${nom}?select=chantier_id`, N8N)).statut, 200, nom);
    assert.equal((await appeler(porte(), '/rest/v1/v_td_factures_chantiers?select=facture_id,chantier_id', NAV)).statut, 200);
  });
});

describe('AF2 les mots de la migration = ceux de l\'écran', () => {
  test('AF2.8 « Stock » et « Aucun chantier » de 103 sont ceux de affectation-mots.js', () => {
    assert.ok(MIGRATION.includes(`then '${MOTS_OU.stock}'`), 'Stock');
    assert.ok(MIGRATION.includes(`then '${MOTS_OU.aucun}'`), 'Aucun chantier');
    assert.ok(MIGRATION.includes("'Sans chantier'"), 'Sans chantier (à choisir) : le mot de v_td_factures');
  });
});

// ------------------------------------------------------------------ fiche d'un chantier
const ACC = (id, montant, extra = {}) => ({ facture_id: id, numero: `F-${id}`, fournisseur_affiche: 'Fournisseur A', statut: 'acceptee', montant_ht: montant, date_facture: '2026-11-10', date_ref: '2026-11-10', mois: '2026-11-01', ...extra });
function client({ absente = null, panne = null, lignes = [] } = {}) {
  const appels = [];
  return {
    appels,
    async lire(vue, demande) {
      appels.push({ vue, demande });
      if (vue === VUE_FACTURES_CHANTIER && absente) throw absente;
      if (panne) throw panne;
      return { lignes, tronque: false, message: '' };
    },
  };
}
describe('AF2.19 fiche d\'un chantier', () => {
  test('AF2.19 lit v_td_factures_chantiers (mêmes colonnes, filtres et tri qu\'avant)', async () => {
    const c = client({ lignes: [ACC('p1', '58.00')] });
    const r = await creerDonnees({ client: c, actions: {} }).chargerFacturesChantier('c1');
    assert.equal(c.appels.length, 1);
    assert.equal(c.appels[0].vue, 'v_td_factures_chantiers');
    assert.deepEqual(c.appels[0].demande.colonnes, ['facture_id', 'numero', 'fournisseur_affiche', 'statut', 'montant_ht', 'date_facture', 'date_ref', 'mois', 'montant_facture_ht']); // L6 : + le total de la facture
    assert.deepEqual(c.appels[0].demande.filtres, [['chantier_id', 'eq', 'c1'], ['statut', 'in', ['a_valider', 'acceptee']]]);
    assert.deepEqual(c.appels[0].demande.tri, [{ col: 'date_ref', asc: false }, 'facture_id']);
    assert.equal(r.lignes.length, 1);
    assert.deepEqual([...COLONNES_FACTURES_CHANTIER, 'montant_facture_ht'], c.appels[0].demande.colonnes);
  });
  test('AF2.19 repli : vue absente (404, relation_inconnue) ou fermée (lecture_refusee) → v_td_factures, sans erreur', async () => {
    for (const absente of [{ statut: 404 }, { codeServeur: 'relation_inconnue' }, { codeServeur: 'lecture_refusee' }]) {
      const c = client({ absente, lignes: [ACC('f1', '100.00')] });
      const r = await creerDonnees({ client: c, actions: {} }).chargerFacturesChantier('c1');
      assert.deepEqual(c.appels.map((a) => a.vue), ['v_td_factures_chantiers', 'v_td_factures']);
      assert.equal(REPLI_VUE_FACTURES_CHANTIER, 'v_td_factures');
      // L6 (B-P5) : le repli ne demande pas la colonne qu'il n'a pas ; le total y est le montant.
      assert.deepEqual(c.appels[1].demande, { ...c.appels[0].demande, colonnes: COLONNES_FACTURES_CHANTIER });
      assert.equal(r.lignes[0].montant_facture_ht, r.lignes[0].montant_ht);
      assert.equal(r.lignes.length, 1);
    }
  });
  test('AF2.19 une vraie panne (délai, réseau) garde l\'erreur d\'aujourd\'hui (pas de repli)', async () => {
    const panne = Object.assign(new Error('délai dépassé'), { statut: 504 });
    const c = client({ absente: panne });
    await assert.rejects(() => creerDonnees({ client: c, actions: {} }).chargerFacturesChantier('c1'), /délai dépassé/);
    assert.equal(c.appels.length, 1);
  });
  test('AF2.19 avec une facture partagée (100 € : 58 € sur ce chantier), le total des mois = « Accepté HT » (58 + 40)', () => {
    const f = facturesReliees([ACC('p1', '58.00'), ACC('f2', '40.00', { date_ref: '2026-10-02', mois: '2026-10-01' })]);
    assert.equal(f.find((x) => x.id === 'p1').montant, 58);
    assert.equal(totalDepenses(f), 98);
    assert.equal(depensesParMois(f).reduce((t, m) => t + m.total, 0), 98);
  });
});

// ------------------------------------------------------------------ tableau de bord
const F = (id, ch, montant, extra = {}) => enFactureTableau({ facture_id: id, fournisseur: 'Fournisseur A', fournisseur_affiche: 'Fournisseur A', chantier_id: ch, chantier: ch ? `Chantier ${ch}` : 'Sans chantier',
  sans_chantier: !ch, statut: 'acceptee', statut_fr: 'Acceptée', montant_ht: montant, date_ref: '2026-11-10', mois: '2026-11-01', type_document: 'facture', archivee_le: null, ...extra });
const D = (id, ou, ch, montant, extra = {}) => ({ facture_id: id, ou, chantier_id: ch, chantier: ou === 'stock' ? 'Stock' : ou === 'aucun' ? 'Aucun chantier' : ou === 'a_choisir' ? 'Sans chantier' : `Chantier ${ch}`,
  sans_chantier: ou === 'a_choisir', client: null, statut: 'acceptee', mois: '2026-11-01', date_ref: '2026-11-10', montant_ht: montant, affectee: true, ...extra });
// Le cas 4 : P4 (100 €, cadre A) partagée A 58 / B 18 / Stock 24 ; deux factures non partagées (A 100 ; sans chantier 50).
const FACTURES = [F('p4', 'A', 100), F('f1', 'A', 100), F('f2', null, 50)];
const PARTS = [D('p4', 'chantier', 'A', 58), D('p4', 'chantier', 'B', 18), D('p4', 'stock', null, 24)];
const CH = (...noms) => ({ chantier: { type: 'liste', choix: noms } });

describe('AF2.20 tableau de bord', () => {
  test('AF2.20 sans part : exactement filtrerFactures (factures ET parts), avec et sans filtre', () => {
    for (const f of [{}, CH('Chantier A'), CH('Sans chantier'), { statut: { type: 'liste', choix: ['Acceptée'] } }]) {
      const r = filtrerFacturesParParts(FACTURES, [], f);
      assert.deepEqual(r.factures, filtrerFactures(FACTURES, f));
      assert.deepEqual(r.parts, filtrerFactures(FACTURES, f));
    }
    // Des rangées non affectées (une base qui ne filtre pas) ne changent rien.
    assert.deepEqual(filtrerFacturesParParts(FACTURES, PARTS.map((x) => ({ ...x, affectee: false })), {}).parts, FACTURES);
  });
  test('AF2.20 « Dépenses par mois et par chantier » : A 158 (58 + 100), B 18, Stock 24, Sans chantier 50', () => {
    const { parts } = filtrerFacturesParParts(FACTURES, PARTS, {});
    const d = Object.fromEntries(depensesMoisChantier(parts, '2026-12-15').map((l) => [l.chantier, l.total_ht]));
    assert.deepEqual(d, { 'Chantier A': 158, 'Chantier B': 18, Stock: 24, 'Sans chantier': 50 });
    assert.equal(Object.values(d).reduce((t, m) => t + m, 0), 250, 'rien ne se perd');
  });
  test('AF2.20 filtre « Chantier = B » : 18 € et 1 facture ; « Chantier = A » : 2 factures, 158 €', () => {
    const b = filtrerFacturesParParts(FACTURES, PARTS, CH('Chantier B'));
    assert.deepEqual(b.factures.map((x) => [x.facture_id, x.montant_ht]), [['p4', 18]]);
    assert.deepEqual(depensesMoisChantier(b.parts, '2026-12-15').map((l) => [l.chantier, l.total_ht]), [['Chantier B', 18]]);
    const a = filtrerFacturesParParts(FACTURES, PARTS, CH('Chantier A'));
    assert.deepEqual(a.factures.map((x) => [x.facture_id, x.montant_ht]), [['p4', 58], ['f1', 100]]);
  });
  test('AF2.20 « Sans chantier » compte les parts « à choisir » et les factures DISTINCTES', () => {
    const parts = [D('p8', 'a_choisir', null, 30), D('p8', 'a_choisir', null, 40), D('p8', 'stock', null, 60)];
    const r = filtrerFacturesParParts([F('p8', null, 130), F('f2', null, 50)], parts, {});
    assert.deepEqual(sansChantier(r.parts), { nb: 2, montant_ht: 120 });
    assert.deepEqual(sansChantier(filtrerFactures([F('f2', null, 50), F('f3', null, 10)], {})), { nb: 2, montant_ht: 60 }, 'sans part : comme avant');
  });
  test('AF2.20 rappel « à valider » : compte les factures, le filtre Chantier suit les parts', () => {
    const av = [F('v1', 'C', 100, { statut: 'a_valider', statut_fr: 'À valider' }), F('v2', 'C', 100, { statut: 'a_valider', statut_fr: 'À valider' })];
    const parts = [D('v1', 'chantier', 'A', 60, { statut: 'a_valider' }), D('v1', 'chantier', 'B', 40, { statut: 'a_valider' })];
    assert.equal(rappelAValider(av, CH('Chantier B'), parts).total, 1);
    assert.equal(rappelAValider(av, CH('Chantier C'), parts).total, 1);
    assert.equal(rappelAValider(av, CH('Chantier C')).total, 2, 'sans part : comme avant');
  });
  test('AF2.21 une part au montant vide reste vide (jamais 0)', () => {
    const r = filtrerFacturesParParts([F('n1', 'X', null)], [D('n1', 'stock', null, null)], CH('Stock'));
    assert.equal(r.factures[0].montant_ht, null);
  });
  test('AF2.20 lecture : filtre affectee = vrai, tri total ; repli sans message (404, relation_inconnue, lecture_refusee) ; une vraie panne lève', async () => {
    const appels = [];
    const ok = { async lire(vue, d) { appels.push({ vue, d }); return { lignes: [{ ...PARTS[0], montant_ht: '58.00' }, { ...PARTS[1], affectee: false }], tronque: false, message: '' }; } };
    const r = await lireDestinations(ok);
    assert.equal(appels[0].vue, VUE_FACTURES_CHANTIERS);
    assert.deepEqual(appels[0].d.filtres, [['affectee', 'eq', 'true']]);
    assert.deepEqual(appels[0].d.tri, [{ col: 'date_ref', asc: false }, 'facture_id', 'ou', 'chantier_id']);
    assert.equal(r.lignes.length, 1);
    assert.equal(r.lignes[0].montant_ht, 58);
    for (const e of [{ statut: 404 }, { codeServeur: 'relation_inconnue' }, { codeServeur: 'lecture_refusee' }]) {
      assert.deepEqual(await lireDestinations({ async lire() { throw e; } }), { lignes: [], tronque: false, message: '' });
    }
    await assert.rejects(() => lireDestinations({ async lire() { throw Object.assign(new Error('réseau'), { statut: 0 }); } }), /réseau/);
  });
});
