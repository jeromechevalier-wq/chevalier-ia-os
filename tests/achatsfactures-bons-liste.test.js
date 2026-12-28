// Liste « Bons de livraison » (235) : la logique pure (bons-logique.js), le menu, la route et la lecture ouverte à la porte. Données inventées. Chaque titre commence par son critère (spec, §7).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/modules/achatsfactures/bons-logique.js';
import { blocsDuMenu } from '../js/os/registre.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const sain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const bon = (id, plus = {}) => ({ bl_recu_id: id, recu_le: `2027-01-${id.slice(1).padStart(2, '0')}T08:00:00Z`, numero: `BL ${id}`, date_bon: '2027-01-10', a_fichier: true, saisi_main: false, fournisseur_id: 'fo1',
  fournisseur: 'Point Q', agence: null, chantier_id: null, chantier: null, montant_ht: null, etat_facture: 'pas_arrivee', facture_id: null, facture_numero: null, nb_factures_liees: 0, nb_factures_a_valider: 0, ...plus });
const SAISI = bon('b2', { saisi_main: true, a_fichier: false, agence: 'Agence du Port', chantier_id: 'c1', chantier: 'Maison Exemple', montant_ht: '250.00', etat_facture: 'liee', facture_id: 'f1', facture_numero: 'FA-100', nb_factures_liees: 1 });
const A_VALIDER = bon('b3', { fournisseur: 'Négoce Exemple', date_bon: '2027-01-12', etat_facture: 'a_valider', facture_id: 'f2', facture_numero: 'FA-200', nb_factures_a_valider: 1 });
const PAS_LU = bon('b4', { numero: null, fournisseur: null, date_bon: null });

test('B1 le menu Achats : la rubrique « Livraisons », juste sous « Factures », avec la seule entrée « Bons de livraison »', () => {
  const b = blocsDuMenu(['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats']).find((x) => x.id === 'achats');
  assert.deepEqual(b.titres.slice(0, 2), ['Factures', 'Livraisons']);
  assert.deepEqual(b.sections[1].map((e) => [e.libelle, e.chemin, e.module]), [['Bons de livraison', 'achatsfactures/bons', 'achatsfactures']]);
});

test('B2 la route achatsfactures/bons monte la liste ; l’écran passe par la barre commune et les briques communes, rien de recopié', () => {
  const ecrans = lire('js/modules/achatsfactures/ecrans.js');
  assert.match(ecrans, /segs\[0\] === 'bons' && segs\.length === 1/);
  assert.match(ecrans, /montee = rendreListeBons\(conteneur\)/);
  const liste = lire('js/modules/achatsfactures/bons-liste.js');
  for (const brique of ['enteteListe', 'barreListe', 'boutonFiltres', 'selecteurTri', 'groupeContient', 'groupeIntervalle', 'listeACases', 'carteErreur', 'etatVide', 'chargement', 'ouManque']) assert.match(liste, new RegExp(`\\b${brique}\\(`), brique);
  assert.equal(/fetch\(|firebase|firestore/i.test(liste), false, 'aucun appel réseau écrit dans l’écran');
});

test('B3 une seule lecture : la fonction bl_liste, en un appel (jamais la vue page par page) ; la porte l’ouvre à l’écran seulement, jamais à n8n', async () => {
  assert.match(lire('js/modules/achatsfactures/donnees.js'), /export const FONCTION_BONS = 'bl_liste';/);
  assert.equal(new Set(B.COLONNES_BONS).size, B.COLONNES_BONS.length);
  const liste = lire('js/modules/achatsfactures/bons-liste.js');
  assert.equal(lire('js/modules/achatsfactures/donnees.js').match(/\.appeler\(FONCTION_BONS\)/g).length, 1, 'l’appel est dans le fichier des données');
  assert.equal(liste.match(/donnees\.lireBons\(\)/g).length, 1);
  assert.equal(/\.lire\(|\.appeler\(/.test(liste), false, 'aucun appel de la base dans l’écran, aucune lecture page par page');
  assert.equal(/v_bl_rapprochement|v_bl_recus|v_bl_liste/.test(liste + lire('js/modules/achatsfactures/bons-logique.js').replace(/\/\/.*|\/\*\*.*/g, '')), false, 'l’écran ne lit aucune vue');
  const { RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_INTERDITES_N8N } = await import('../functions/src/base/porte-base.js');
  assert.deepEqual([RPC_NAVIGATEUR.includes('bl_liste'), RPC_INTERDITES_N8N.includes('bl_liste'), RPC_PERMISES_N8N.includes('bl_liste')], [true, true, false]);
  assert.deepEqual([LECTURES_NAVIGATEUR.includes('v_bl_liste'), LECTURES_INTERDITES_N8N.includes('v_bl_liste')], [false, true], 'la vue n’est lue que par la fonction');
  for (const e of [{ statut: 404 }, { codeServeur: 'fonction_inconnue' }, { codeServeur: 'fonction_refusee' }]) assert.equal(B.listeAbsente(e), true);
  for (const e of [null, {}, { statut: 500 }, { codeServeur: 'panne' }]) assert.equal(B.listeAbsente(e), false);
  const sql = lire('outils/base/migrations/235_bl_liste.sql');
  for (const c of B.COLONNES_BONS) assert.match(sql, new RegExp(`\\b${c}\\b`), `colonne ${c} dans la vue`);
});

test('B4 une rangée : ce que la base a lu, tel quel ; un bon scanné n’a ni agence, ni chantier, ni montant, et la bulle dit pourquoi', () => {
  const r = B.rangee(bon('b1'));
  assert.deepEqual([r.id, r.fournisseur, r.numero, r.date, r.agence, r.chantier, r.ht, r.etat, r.factureId, r.saisi], ['b1', 'Point Q', 'BL b1', '2027-01-10', '', '', null, 'pas_arrivee', null, false]);
  assert.deepEqual([r.manque.agence, r.manque.chantier, r.manque.ht], [B.TEXTES_BONS.scanSansAgence, B.TEXTES_BONS.scanSansChantier, B.TEXTES_BONS.scanSansMontant]);
  const s = B.rangee(SAISI);
  assert.deepEqual([s.agence, s.chantier, s.ht, sain(B.montantBon(s)), B.dateBon(s)], ['Agence du Port', 'Maison Exemple', 250, '250,00 €', '10/01/2027']);
  const sansRien = B.rangee(bon('b5', { saisi_main: true }));
  assert.deepEqual([sansRien.manque.agence, sansRien.manque.chantier, sansRien.manque.ht], [B.TEXTES_BONS.saisiSansAgence, B.TEXTES_BONS.saisiSansChantier, B.TEXTES_BONS.saisiSansMontant]);
  const p = B.rangee(PAS_LU);
  assert.deepEqual([p.numero, p.fournisseur, p.date, B.dateBon(p), B.montantBon(p)], ['', '', '', '', '']);
  assert.deepEqual([p.manque.numero, p.manque.fournisseur, p.manque.date], [B.TEXTES_BONS.pasEncoreLu, B.TEXTES_BONS.pasEncoreLu, B.TEXTES_BONS.pasEncoreLu]);
  assert.equal(B.rangee(bon('b6', { fournisseur: null })).manque.fournisseur, B.TEXTES_BONS.sansFournisseur);
});

test('B5 la colonne « Facture » : le numéro de la facture liée, « à valider », « pas encore arrivée » ; un état inconnu ne casse rien', () => {
  assert.deepEqual([SAISI, A_VALIDER, bon('b1')].map((b) => B.texteFacture(B.rangee(b))), ['FA-100', 'à valider', 'pas encore arrivée']);
  assert.deepEqual([SAISI, A_VALIDER, bon('b1')].map((b) => B.rangee(b).factureId), ['f1', 'f2', null]);
  assert.equal(B.texteFacture(B.rangee({ ...SAISI, facture_numero: null })), 'Facture liée');
  assert.equal(B.rangee(bon('b7', { etat_facture: 'autre', facture_id: 'f9' })).etat, 'pas_arrivee');
  assert.equal(B.rangee(bon('b7', { etat_facture: 'autre', facture_id: 'f9' })).factureId, null);
  assert.deepEqual([B.rangee({ ...SAISI, nb_factures_liees: 3 }).plusieurs, B.rangee(SAISI).plusieurs, B.rangee({ ...A_VALIDER, nb_factures_a_valider: 2 }).plusieurs], [3, 0, 2]);
  assert.deepEqual(B.ETATS_FACTURE.map((e) => e.id), ['a_valider', 'pas_arrivee', 'liee']);
});

test('B6 recherche et filtres : numéro, fournisseur, chantier, facture ; sans accent ni majuscule ; état, fournisseur, chantier, période', () => {
  const tous = [bon('b1'), SAISI, A_VALIDER, PAS_LU].map(B.rangee);
  const ids = (c) => B.filtrer(tous, { ...B.CRITERES_VIDES, ...c }).map((r) => r.id);
  assert.deepEqual(ids({}), ['b1', 'b2', 'b3', 'b4']);
  assert.deepEqual(ids({ recherche: 'negoce' }), ['b3']);
  assert.deepEqual(ids({ recherche: 'MAISON' }), ['b2']);
  assert.deepEqual(ids({ recherche: 'fa-200' }), ['b3']);
  assert.deepEqual(ids({ recherche: 'bl b1' }), ['b1']);
  assert.deepEqual(ids({ etats: ['a_valider'] }), ['b3']);
  assert.deepEqual(ids({ etats: ['a_valider', 'liee'] }), ['b2', 'b3']);
  assert.deepEqual(ids({ fournisseur: 'point' }), ['b1', 'b2']);
  assert.deepEqual(ids({ chantier: 'exemple' }), ['b2']);
  assert.deepEqual(ids({ du: '2027-01-11' }), ['b3'], 'un bon sans date sort d’un filtre de période');
  assert.deepEqual(ids({ au: '2027-01-10' }), ['b1', 'b2']);
  assert.deepEqual(ids({ recherche: 'rien de tel' }), []);
  assert.deepEqual([{ ...B.CRITERES_VIDES }, { ...B.CRITERES_VIDES, etats: ['liee'], du: '2027-01-01', chantier: ' x ' }].map(B.nombreFiltres), [0, 3]);
  assert.equal(B.libelleEtats(['liee', 'a_valider']), 'À valider, Facture liée');
  assert.deepEqual([{ du: '2027-01-01', au: '2027-01-31' }, { du: '2027-01-01', au: '' }, { du: '', au: '2027-01-31' }].map(B.libellePeriode), ['du 01/01/2027 au 31/01/2027', 'depuis le 01/01/2027', 'jusqu’au 31/01/2027']);
});

test('B7 tri : la date la plus récente d’abord par défaut ; une case vide toujours à la fin ; « Facture » met « à valider » en tête ; préférence illisible = tri par défaut', () => {
  const tous = [bon('b1'), SAISI, A_VALIDER, PAS_LU].map(B.rangee);
  const ids = (t) => B.trier(tous, t).map((r) => r.id);
  assert.deepEqual(ids(B.TRI_PAR_DEFAUT), ['b3', 'b2', 'b1', 'b4']);
  assert.deepEqual(ids({ critere: 'date', sens: 'asc' }), ['b2', 'b1', 'b3', 'b4']);
  assert.deepEqual(ids({ critere: 'fournisseur', sens: 'asc' }), ['b3', 'b2', 'b1', 'b4']);
  assert.deepEqual(ids({ critere: 'montant', sens: 'desc' }), ['b2', 'b4', 'b3', 'b1']);
  assert.deepEqual(ids({ critere: 'facture', sens: 'asc' }), ['b3', 'b4', 'b1', 'b2']);
  assert.deepEqual(ids({ critere: 'inconnu', sens: 'desc' }), ids(B.TRI_PAR_DEFAUT));
  assert.deepEqual([B.lireTri('fournisseur:asc'), B.lireTri(''), B.lireTri('date:travers'), B.lireTri(null)], [{ critere: 'fournisseur', sens: 'asc' }, B.TRI_PAR_DEFAUT, B.TRI_PAR_DEFAUT, B.TRI_PAR_DEFAUT].map((t) => ({ ...t })));
  assert.equal(tous.length, 4, 'le tri ne change pas la liste donnée');
});

test('B8 le compte sous le titre et le bouton de suite ; cas vide', () => {
  assert.deepEqual([B.libelleCompte(1, 1), B.libelleCompte(12, 12), B.libelleCompte(3, 12), B.libelleCompte(0, 1)], ['1 bon', '12 bons', '3 sur 12 bons', '0 sur 1 bon']);
  assert.deepEqual([B.TEXTES_BONS.plus(1), B.TEXTES_BONS.plus(300)], ['Afficher 1 bon de plus', 'Afficher 300 bons de plus']);
  assert.equal(B.LIGNES_PAR_TRANCHE, 300);
  assert.deepEqual(B.trier(B.filtrer([], B.CRITERES_VIDES), B.TRI_PAR_DEFAUT), []);
});

test('B9 couleur seulement s’il y a à faire : une seule pastille orange pour « à valider », une seule rouge pour « Rejeté » (242) ; jamais de vert', () => {
  const liste = lire('js/modules/achatsfactures/bons-liste.js');
  assert.equal(liste.match(/badge-attention/g).length, 1);
  assert.equal(liste.match(/badge-retard/g).length, 1, 'le seul rouge : l’étiquette « Rejeté » (spec bons en double)');
  assert.match(liste, /badge-retard', dataset: \{ role: 'rejete' \}/);
  assert.equal(/badge-succes|--succes|--retard|--erreur/.test(liste), false);
  const css = lire('css/achatsfactures.css');
  const bloc = css.slice(css.indexOf('Écran « Bons de livraison »'));
  assert.equal(/#[0-9a-f]{3,8}\b|rgb\(/i.test(bloc), false, 'aucune couleur écrite en dur');
  assert.equal(/--succes|--retard|--erreur/.test(bloc), false);
});

// Bons en double, lot D2 (spec « bons en double », critères 3, 5 et 10).
const DOUBLONS = [{ bl_recu_id: 'b1', doublon: 'a_verifier', rejete: false }, { bl_recu_id: 'b3', doublon: null, rejete: true }];

test('D2-3 D2-5 la liste ajoute « en double » et « rejeté » à la rangée ; sans la réponse, rien ne change ; un rejeté n’est plus dit en double', () => {
  const tous = [bon('b1'), SAISI, A_VALIDER].map(B.rangee);
  assert.deepEqual(B.avecDoublons(tous, DOUBLONS).map((r) => [r.id, r.doublon, r.rejete]), [['b1', true, false], ['b2', false, false], ['b3', false, true]]);
  assert.deepEqual(B.avecDoublons(tous, []).map((r) => [r.doublon, r.rejete]), [[false, false], [false, false], [false, false]]);
  assert.equal(B.avecDoublons(tous, [{ bl_recu_id: 'b1', doublon: 'a_verifier', rejete: true }])[0].doublon, false);
  assert.equal(B.TEXTES_BONS.doublon('10000123'), 'Doublon possible : n° 10000123 aussi sur un autre bon');
});

test('D2-8 une porte : bl_liste_doublons, rejeter_bl, annuler_rejet_bl à l’écran seulement, jamais à n8n ni à l’assistant ; table et vues jamais lues en direct ; colonnes de la migration 242', async () => {
  assert.match(lire('js/modules/achatsfactures/donnees.js'), /export const FONCTION_BONS_DOUBLONS = 'bl_liste_doublons';/);
  const { RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } = await import('../functions/src/base/porte-base.js');
  assert.deepEqual([RPC_NAVIGATEUR.includes('bl_liste_doublons'), RPC_PERMISES_N8N.includes('bl_liste_doublons')], [true, false]);
  for (const f of ['bl_liste_doublons', 'rejeter_bl', 'annuler_rejet_bl']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
  for (const t of ['achats_bl_rejets', 'v_bl_rejets_courants', 'v_bl_doublons', 'v_bl_liste_doublons']) assert.deepEqual([LECTURES_NAVIGATEUR.includes(t), LECTURES_ASSISTANT.includes(t), LECTURES_INTERDITES_N8N.includes(t)], [false, false, true], t);
  const sql = lire('outils/base/migrations/242_bons_en_double.sql');
  const vue = sql.slice(sql.indexOf('create or replace view public.v_bl_liste_doublons'), sql.indexOf('create or replace function public.bl_liste_doublons'));
  for (const c of B.COLONNES_BONS_DOUBLONS) assert.match(vue, new RegExp(`\\b${c}\\b`), c);
  assert.equal(/public\.v_bl_liste\b(?!_)/.test(sql.replace(/--.*/g, '').replace(/to_regclass\('public\.v_bl_liste'\)/, '')), false, 'la 242 ne touche pas la vue de la liste (235)');
});
