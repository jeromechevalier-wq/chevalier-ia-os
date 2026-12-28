// Liste des factures : avancement, trois vues (brief du 20/12/2026, lignes 72 et 66). Tests L1 à L6 de la logique (les mêmes dix cas, K1 à K10, que le test de la base
// outils/base/tests/135_factures_avancement.sql : les sommes écrites ici sont celles que la vue v_factures_avancement rend là-bas). Données INVENTÉES, exemples à 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pourcentageChantiers, pourcentageCategories, pourcentageEtape } from '../js/modules/achatsfactures/affectation-logique.js';
import {
  pourcentDeSommes, chantiersDeSommes, categoriesDeSommes, avancementDeSommes, poserAvancement, estEnCours, estRejetee, nombreAvancement, textePourcent, avancementCorrespond,
  VUE_AVANCEMENT, COLONNES_AVANCEMENT, VUE_AVANCEMENT_ETAPE, lireAvancementListe, etapeDeSommes,
} from '../js/modules/achatsfactures/logique.js';
import { VUES_FACTURES, VUES_RETIREES, vueParId, appliquerVue, vueLisible, vueDeSegments, adresseDeVue, TEXTES_VIDE_VUE, VUE_A_VALIDER, filtresBaseDeLaVue } from '../js/modules/achatsfactures/vues.js';
import { compterAExaminer, nombreAExaminer } from '../js/modules/achatsfactures/compteur-menu.js';
import { CRITERES_VIDES, filtrer, trier, pastillesFiltres, retirerCritere, nombreFiltres, colonneFiltree, COLONNES_AVANCEMENT_FILTRE, MOT_REJETEE, avancementAbsent, lireAvancement, ETATS_AVANCEMENT } from '../js/modules/achatsfactures/logique.js';
import { etatValide, etatInitial, CLES_FILTRES_RECENTES } from '../js/modules/achatsfactures/etat-vues.js';
import { colonnesVisibles } from '../js/modules/achatscommun/preferences-listes.js';
import { etatDeRequete, requeteDeEtat } from '../js/modules/achatsfactures/adresse-etat.js';
import { adresseACategoriser } from '../js/modules/tableauachats/rapport-logique.js';
import { adresseFactures } from '../js/modules/tableauachats/une-page-logique.js';
import { facturesCsv, ENTETES_FACTURES } from '../js/modules/achatsfactures/export-csv.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');

// Une rangée de v_affectation_lignes (ce que lit la fiche). `m` : montant de la part ; `ou` : destination ; `cat` : catégorie ; `utile` : categorie_utile.
const lg = (ligne, m, ou = 'a_choisir', cat = null, utile = true) => ({ rangee: 'ligne', ligne_id: ligne, position: Number(String(ligne).slice(1)), ou, part_montant_ht: m, categorie: cat, categorie_utile: utile });
const autre = (rangee, m, ou = 'a_choisir', utile = true) => ({ rangee, ligne_id: null, position: null, ou, part_montant_ht: m, categorie: null, categorie_utile: utile });

/** Les sommes d'une facture, calculées comme la vue 135 (deux regroupements : par morceau, puis par facture), en nombres décimaux comme la base les rend (textes). */
function sommesCommeLaVue(rangees) {
  const texte = (c) => (c === null ? null : (c / 100).toFixed(2));
  const c = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100));
  const plus = (a, b) => (b === null ? a : (a ?? 0) + b);
  const morceaux = new Map();
  for (const x of rangees) {
    const cle = `${x.rangee}:${x.ligne_id}`;
    const g = morceaux.get(cle) ?? { rangee: x.rangee, rangees: 0, aChoisir: 0, montants: 0, total: null, fait: null, faite: false };
    g.rangees += 1; if (x.ou === 'a_choisir') g.aChoisir += 1;
    const m = c(x.part_montant_ht);
    if (m !== null) { g.montants += 1; g.total = plus(g.total, m); if (x.ou !== 'a_choisir') g.fait = plus(g.fait, m); }
    g.faite = g.faite || Boolean(x.categorie) || x.categorie_utile === false;
    morceaux.set(cle, g);
  }
  const tous = [...morceaux.values()];
  const mor = tous.filter((g) => g.rangee !== 'reste');
  const somme = (liste, champ) => liste.reduce((s, g) => plus(s, g[champ]), null);
  return {
    rangees: tous.reduce((s, g) => s + g.rangees, 0), chantiers_reste: tous.reduce((s, g) => s + g.aChoisir, 0), chantiers_montants: tous.reduce((s, g) => s + g.montants, 0),
    chantiers_total_ht: texte(somme(tous, 'total')), chantiers_fait_ht: texte(somme(tous, 'fait')),
    lignes: tous.filter((g) => g.rangee === 'ligne').length, categories_morceaux: mor.length, categories_reste: mor.filter((g) => !g.faite).length,
    categories_montants: mor.filter((g) => g.total !== null).length, categories_total_ht: texte(somme(mor, 'total')), categories_fait_ht: texte(somme(mor.filter((g) => g.faite), 'total')),
  };
}

// Les dix cas du test de la base (K1 à K10), plus les cas du brief : éco-contribution, ligne ajoutée à la main, ligne « pas un article » (pour la vue, ce sont des lignes comme les autres).
const CAS = {
  'K1 rien de choisi': { r: [lg('L1', 60), lg('L2', 40)], ch: 0, cat: 0 },
  'K2 58 € sur un chantier, 42 € catégorisés': { r: [lg('L1', 58, 'chantier'), lg('L2', 42, 'a_choisir', 'materiaux')], ch: 58, cat: 42 },
  'K3 cadre « Chantier » hérité par toute la facture': { r: [lg('L1', 60, 'chantier'), lg('L2', 40, 'chantier')], ch: 100, cat: 0 },
  'K4 avoir (montants au signe de l’en-tête)': { r: [lg('L1', 60, 'chantier'), lg('L2', 40, 'chantier')], ch: 100, cat: 0 },
  'K5 sans ligne, à choisir': { r: [autre('toute_la_facture', 100)], ch: 0, cat: null, raison: 'sans_ligne' },
  'K5b sans ligne, « Aucun chantier »': { r: [autre('toute_la_facture', 100, 'aucun', false)], ch: 100, cat: null, raison: 'sans_ligne' },
  'K6 une ligne sans montant reste à choisir': { r: [lg('L1', 100, 'chantier'), lg('L2', null)], ch: 99, cat: 0 },
  'K7 reste non réparti (en-tête 100, lignes 50 + 40)': { r: [lg('L1', 50, 'chantier', 'materiaux'), lg('L2', 40), autre('reste', 10)], ch: 50, cat: 55 },
  'K8 ligne partagée (3 sur le chantier, 7 au stock)': { r: [lg('L1', 30, 'chantier'), lg('L1', 70, 'stock')], ch: 100, cat: 0 },
  'K10 toute la facture sur « Aucun chantier »': { r: [lg('L1', 60, 'aucun', null, false), lg('L2', 40, 'aucun', null, false)], ch: 100, cat: 100 },
  'montants nuls (aucun montant lu)': { r: [lg('L1', null, 'chantier'), lg('L2', null)], ch: null, cat: null, raison: 'sans_montant' },
  'total nul (une facture et son avoir en lignes)': { r: [lg('L1', 100, 'chantier'), lg('L2', -100)], ch: null, cat: null, raison: 'sans_montant' },
  'remise en ligne négative': { r: [lg('L1', 120, 'chantier', 'materiaux'), lg('L2', -20)], ch: 99, cat: 99 },
  'éco-contribution (ligne à 0,17 €) pas encore rangée': { r: [lg('L1', 99.83, 'chantier', 'materiaux'), lg('L2', 0.17)], ch: 99, cat: 99 },
  'ligne ajoutée à la main, rangée': { r: [lg('L1', 70, 'chantier', 'materiaux'), lg('L2', 30, 'stock', 'outils')], ch: 100, cat: 100 },
  'ligne « pas un article » (frais de port) sans catégorie': { r: [lg('L1', 90, 'chantier', 'materiaux'), lg('L2', 10, 'chantier')], ch: 100, cat: 90 },
  'sommes de centimes (0,10 + 0,20 sur 0,30)': { r: [lg('L1', 0.1, 'chantier', 'materiaux'), lg('L2', 0.2, 'chantier', 'materiaux'), lg('L3', 0, 'a_choisir')], ch: 99, cat: 99 },
  'un tiers (33,33 sur 100)': { r: [lg('L1', 33.33, 'chantier', 'materiaux'), lg('L2', 66.67)], ch: 33, cat: 33 },
};

test('L1 même nombre que la fiche, TOUJOURS : la liste (sommes de la vue 135) et la fiche (rangées de v_affectation_lignes) passent par la même règle d’arrondi', () => {
  for (const [nom, cas] of Object.entries(CAS)) {
    const fiche = { ch: pourcentageChantiers(cas.r), cat: pourcentageCategories(cas.r) };
    const s = sommesCommeLaVue(cas.r);
    const liste = { ch: chantiersDeSommes(s), cat: categoriesDeSommes(s) };
    assert.deepEqual(liste.ch, fiche.ch, `${nom} : chantiers`);
    assert.deepEqual(liste.cat, fiche.cat, `${nom} : catégories`);
    assert.equal(fiche.ch.pct, cas.ch, `${nom} : chantiers attendu`);
    assert.equal(fiche.cat.pct, cas.cat, `${nom} : catégories attendu`);
    if (cas.raison) assert.equal(fiche.cat.raison, cas.raison, nom);
  }
  // Les sommes des cas K (mêmes textes que le test de la base) : K2 et K7.
  assert.deepEqual(sommesCommeLaVue(CAS['K2 58 € sur un chantier, 42 € catégorisés'].r), { rangees: 2, chantiers_reste: 1, chantiers_montants: 2, chantiers_total_ht: '100.00', chantiers_fait_ht: '58.00',
    lignes: 2, categories_morceaux: 2, categories_reste: 1, categories_montants: 2, categories_total_ht: '100.00', categories_fait_ht: '42.00' });
  assert.deepEqual(sommesCommeLaVue(CAS['K7 reste non réparti (en-tête 100, lignes 50 + 40)'].r), { rangees: 3, chantiers_reste: 2, chantiers_montants: 3, chantiers_total_ht: '100.00', chantiers_fait_ht: '50.00',
    lignes: 2, categories_morceaux: 2, categories_reste: 1, categories_montants: 2, categories_total_ht: '90.00', categories_fait_ht: '50.00' });
  // La règle : en dessous, 99 au plus s'il reste quelque chose, 100 seulement s'il ne reste rien ; 58 sur 100 donne 58 (centimes entiers, jamais 57).
  assert.deepEqual(pourcentDeSommes({ nombre: 2, reste: 1, montants: 2, total: 10000, fait: 5800 }), { pct: 58, complet: false });
  assert.deepEqual(pourcentDeSommes({ nombre: 2, reste: 1, montants: 2, total: 10000, fait: 9999 }), { pct: 99, complet: false });
  assert.deepEqual(pourcentDeSommes({ nombre: 2, reste: 1, montants: 2, total: 10000, fait: 10000 }), { pct: 99, complet: false });
  assert.deepEqual(pourcentDeSommes({ nombre: 2, reste: 0, montants: 2, total: 10000, fait: 10000 }), { pct: 100, complet: true });
  assert.deepEqual(pourcentDeSommes({ nombre: 2, reste: 1, montants: 2, total: 10000, fait: -500 }), { pct: 0, complet: false });
  assert.equal(textePourcent({ pct: 0, complet: false }), '0 %'); assert.equal(textePourcent({ pct: 50, complet: false }), '50 %'); assert.equal(textePourcent({ pct: 100, complet: true }), '100 % ✓');
  // Une seule source : la fiche et la liste importent la même fonction ; la vue de la base ne calcule aucun pourcentage.
  assert.match(lire('js/modules/achatsfactures/affectation-logique.js'), /import \{ pourcentDeSommes, centimes \} from '\.\/logique\.js'/);
  assert.deepEqual(lire('js/modules/achatsfactures/logique.js').match(/^\s*import\s.*$/gm), ["import { correspondSaisie, exact } from '../crm/recherche-texte.js';", "import { pourcentDeSommes } from '../achatscommun/vues-communes.js';"], 'logique.js n’importe que la comparaison commune des recherches et la règle du pourcentage (fichiers purs, copiés eux aussi vers le serveur)');
  assert.doesNotMatch(lire('js/modules/achatscommun/vues-communes.js'), /^\s*import\s/m, 'la règle partagée avec le tableau de bord ne dépend de rien');
  assert.doesNotMatch(lire('outils/base/migrations/135_factures_avancement.sql').replace(/--.*$/gm, ''), /floor|\* 100|round\(/);
  for (const col of COLONNES_AVANCEMENT.filter((c) => c !== 'facture_id')) assert.match(lire('outils/base/migrations/135_factures_avancement.sql'), new RegExp(` as ${col}\\b`), col);
});

const somme = (id, r) => ({ facture_id: id, ...sommesCommeLaVue(r) });
const SOMMES = [somme('f-zero', CAS['K1 rien de choisi'].r), somme('f-moitie', CAS['K7 reste non réparti (en-tête 100, lignes 50 + 40)'].r), somme('f-fini', CAS['K10 toute la facture sur « Aucun chantier »'].r),
  somme('f-sans-ligne', CAS['K5b sans ligne, « Aucun chantier »'].r), somme('f-sans-montant', CAS['montants nuls (aucun montant lu)'].r), somme('f-rejetee', CAS['K1 rien de choisi'].r)];
const FACTURES = [{ id: 'f-zero', statut: 'a_valider' }, { id: 'f-moitie', statut: 'acceptee' }, { id: 'f-fini', statut: 'acceptee', acceptee_malgre_alerte: true }, { id: 'f-sans-ligne', statut: 'acceptee' },
  { id: 'f-sans-montant', statut: 'a_valider' }, { id: 'f-rejetee', statut: 'refusee' }, { id: 'f-absente', statut: 'acceptee' }];
const AVEC = poserAvancement(FACTURES, SOMMES);
const ids = (l) => l.map((f) => f.id);
const de = (id) => AVEC.find((f) => f.id === id);

test('L2 « – ⓘ » quand la fiche montre « – ⓘ » : la raison suit (bons à venir, pas de montant, aucune ligne, facture non rendue par la base) ; jamais une case vide', () => {
  assert.deepEqual(de('f-zero').avancement, { bl: { pct: null, complet: false, raison: 'bons' }, chantiers: { pct: 0, complet: false }, categories: { pct: 0, complet: false } });
  assert.deepEqual(de('f-sans-ligne').avancement.categories, { pct: null, complet: false, raison: 'sans_ligne' });
  assert.equal(de('f-sans-montant').avancement.chantiers.raison, 'sans_montant');
  assert.equal(de('f-sans-montant').avancement.categories.raison, 'sans_montant');
  assert.deepEqual(de('f-absente').avancement, avancementDeSommes(undefined));
  assert.equal(de('f-absente').avancement.chantiers.raison, 'non_lu');
  for (const f of AVEC) for (const c of ['bl', 'chantiers', 'categories']) assert.ok(f.avancement[c].pct !== null || f.avancement[c].raison, `${f.id} ${c} : un nombre ou une raison`);
  // L'écran : chaque raison a sa bulle (les mots de la fiche), et la case d'une colonne sans nombre passe par le composant « – ⓘ » commun.
  const ecran = lire('js/modules/achatsfactures/ecran.js');
  assert.match(ecran, /bons: BULLE_BL_PAS_DANS_LA_LISTE, sans_montant: MOTS_ETAPE\.bulleSansMontant, sans_ligne: MOTS_ETAPE\.bulleSansLigneCategories, non_lu: BULLE_AVANCEMENT_NON_LU/);
  assert.match(ecran, /valeurManquante\(BULLES_AVANCEMENT\[a\.raison\]/);
});

test('L3 facture rejetée : dans la liste complète, repérée (statut de la base inchangé), tirets dans les trois colonnes (aucun nombre), mot « Rejetée »', () => {
  assert.equal(estRejetee(de('f-rejetee')), true); assert.equal(estRejetee(de('f-zero')), false); assert.equal(estRejetee(null), false);
  assert.ok(ids(appliquerVue(AVEC, vueParId('toutes'))).includes('f-rejetee'));
  for (const c of ['bl', 'chantiers', 'categories']) assert.equal(nombreAvancement(de('f-rejetee'), c), null);
  assert.equal(MOT_REJETEE, 'Rejetée');
  const ecran = lire('js/modules/achatsfactures/ecran.js');
  assert.match(ecran, /ligne-rejetee/); assert.match(ecran, /dataset: \{ role: 'rejetee' \} \}, MOT_REJETEE\)/);
  assert.match(lire('css/achatsfactures.css'), /tr\.ligne-rejetee > td \{ color: var\(--texte2\); \}/);
});

test('L4 les trois vues fournies ; « Factures en cours » = pas rejetée et une colonne mesurable sous 100 % ; rien de mesurable = en cours ; même nombre au menu ; anciennes vues et adresses toujours ouvertes', async () => {
  assert.deepEqual(VUES_FACTURES.map((v) => v.nom), ['Toutes les factures', 'Factures en cours', 'Rejetées']);
  assert.deepEqual(ids(appliquerVue(AVEC, vueParId('toutes'))), ids(FACTURES));
  // f-fini : 100 % partout ; f-sans-ligne : Chantiers 100 %, Catégories « – » (ne compte pas) : pas en cours. f-sans-montant et f-absente : rien de mesurable : en cours.
  assert.deepEqual(ids(appliquerVue(AVEC, vueParId('a-controler'))), ['f-zero', 'f-moitie', 'f-sans-montant', 'f-absente']);
  assert.deepEqual(ids(appliquerVue(AVEC, vueParId('rejetees'))), ['f-rejetee']);
  assert.equal(estEnCours(de('f-fini')), false); assert.equal(estEnCours(de('f-sans-ligne')), false); assert.equal(estEnCours(de('f-rejetee')), false); assert.equal(estEnCours(null), false);
  // Le chiffre du menu : même règle, même nombre que la vue (écran : la liste déjà lue ; serveur et accueil : compterAExaminer).
  assert.equal(nombreAExaminer(AVEC, true), 4); assert.equal(nombreAExaminer(AVEC, false), null);
  const appels = [];
  const client = (tables) => ({ lire: async (table, o) => { appels.push({ table, ...o }); if (!(table in tables)) throw new Error(`relation inconnue : ${table}`); return { lignes: tables[table], tronque: false }; } });
  assert.equal(await compterAExaminer(client({ factures: FACTURES.map(({ id, statut }) => ({ id, statut })), [VUE_AVANCEMENT]: SOMMES })), 4);
  assert.deepEqual(appels.map((a) => a.table), [VUE_AVANCEMENT, 'factures']);
  assert.deepEqual(appels[0].colonnes, COLONNES_AVANCEMENT); assert.ok(appels.every((a) => Array.isArray(a.filtres) && Array.isArray(a.tri) && a.tri.length > 0));
  assert.equal(await compterAExaminer({ lire: async (table) => ({ lignes: table === 'factures' ? FACTURES : SOMMES, tronque: table === 'factures' }) }), null, 'liste coupée : aucun nombre');
  // Relecture Fable de la PR 1286 : LA même règle pour le menu et la liste (logique.js, lireAvancement). Avancement coupé : erreur (le menu ne montre rien, la liste dit son erreur).
  await assert.rejects(compterAExaminer({ lire: async (table) => ({ lignes: table === 'factures' ? FACTURES : SOMMES, tronque: table !== 'factures' }) }), /incomplète/, 'avancement coupé : le menu ne montre rien, jamais le nombre « à valider »');
  // Vue absente (404 relation_inconnue) ou fermée par la porte (403 lecture_refusee) : repli sur « à valider », filtré par la base.
  const sansVue = (code) => ({ lire: async (table, o) => { if (table === VUE_AVANCEMENT) throw Object.assign(new Error('refus'), { codeServeur: code }); return { lignes: FACTURES.filter((f) => f.statut === 'a_valider' || !o.filtres.length), tronque: false }; } });
  for (const code of ['relation_inconnue', 'lecture_refusee']) assert.equal(await compterAExaminer(sansVue(code)), FACTURES.filter((f) => f.statut === 'a_valider').length, code);
  // Toute autre erreur (délai dépassé, droit, réseau) : levée, jamais un repli silencieux qui changerait le nombre.
  for (const code of ['delai_depasse', 'erreur_base', undefined]) await assert.rejects(compterAExaminer(sansVue(code)), /refus/, String(code));
  // LA règle, trois issues nommées (logique.js, lireAvancement) : jamais d'exception ; la panne garde son erreur (le menu la lève).
  assert.deepEqual(await lireAvancement({ lire: async () => ({ lignes: SOMMES, tronque: false }) }), { etat: 'lue', lignes: SOMMES });
  assert.deepEqual(await lireAvancement(sansVue('relation_inconnue')), { etat: 'absente' });
  const enPanne = await lireAvancement(sansVue('delai_depasse'));
  assert.equal(enPanne.etat, 'panne'); assert.match(enPanne.erreur.message, /refus/);
  assert.equal((await lireAvancement({ lire: async () => ({ lignes: [], tronque: true }) })).etat, 'panne');
  assert.equal(avancementAbsent({ codeServeur: 'relation_inconnue' }), true); assert.equal(avancementAbsent({ codeServeur: 'lecture_refusee' }), true);
  assert.equal(avancementAbsent({ statut: 404, codeServeur: '42P01' }), true, 'base Supabase sans la vue');
  assert.equal(avancementAbsent({ statut: 500 }), false); assert.equal(avancementAbsent({ statut: 403, codeServeur: 'acces_refuse' }), false); assert.equal(avancementAbsent({ codeServeur: 'reconnexion' }), false); assert.equal(avancementAbsent(new Error('x')), false); assert.equal(avancementAbsent(null), false);
  // Vues et adresses d'avant : toujours ouvertes, sans erreur.
  assert.equal(adresseDeVue('a-controler'), 'achatsfactures/liste/a-examiner'); assert.equal(adresseDeVue('rejetees'), 'achatsfactures/liste/rejetees');
  assert.deepEqual(vueDeSegments(['liste', 'a-examiner'], true), { vue: 'a-controler', canonique: true, inconnue: false });
  assert.deepEqual(vueDeSegments(['liste', 'acceptees-malgre-alerte'], true), { vue: 'acceptees-malgre-alerte', canonique: true, inconnue: false });
  assert.deepEqual(VUES_RETIREES.map((v) => v.id), ['acceptees-malgre-alerte']);
  assert.ok(!VUES_FACTURES.some((v) => v.id === 'acceptees-malgre-alerte'), 'plus proposée dans « Vue ▾ »');
  assert.deepEqual(ids(appliquerVue(AVEC, vueParId('acceptees-malgre-alerte'))), ['f-fini']);
  for (const criteres of [{ statuts: ['a_valider'], malgreAlerte: null }, { statuts: ['acceptee'], malgreAlerte: true }, { statuts: [], malgreAlerte: null, enCours: true }, { statuts: ['refusee'] }]) assert.ok(vueLisible({ id: 'perso', criteres }), JSON.stringify(criteres));
  assert.equal(vueLisible({ id: 'perso', criteres: { statuts: [], enCours: 'oui' } }), false);
  // Un état enregistré AVANT les nouveaux filtres (vue personnelle, onglet gardé) reste valide ; une clé inconnue reste refusée.
  const ancien = etatInitial('a-controler');
  for (const k of CLES_FILTRES_RECENTES) delete ancien.filtresAjoutes[k];
  assert.equal(etatValide(ancien), true);
  assert.equal(etatValide(etatInitial('rejetees')), true); assert.equal(etatValide(etatInitial('acceptees-malgre-alerte')), true);
  assert.equal(etatValide({ ...etatInitial('toutes'), filtresAjoutes: { ...etatInitial('toutes').filtresAjoutes, inconnu: '' } }), false);
  assert.equal(TEXTES_VIDE_VUE['a-controler'], 'Tout est rangé : aucune facture en cours.'); assert.equal(TEXTES_VIDE_VUE.rejetees, 'Aucune facture rejetée.');
});

test('L4b panne de la vue 135 (21/12/2026, « la liste reste ouverte ») : toutes les factures restent, Chantiers et Catégories « – ⓘ » (raison panne), « Factures en cours » = toutes les non rejetées', () => {
  const enPanne = poserAvancement(FACTURES, ETATS_AVANCEMENT.panne);
  assert.deepEqual(ids(enPanne), ids(FACTURES));
  for (const f of enPanne) { assert.deepEqual(f.avancement.chantiers, { pct: null, complet: false, raison: 'panne' }); assert.deepEqual(f.avancement.categories, { pct: null, complet: false, raison: 'panne' }); }
  assert.deepEqual(ids(appliquerVue(enPanne, vueParId('a-controler'))), ids(FACTURES.filter((f) => f.statut !== 'refusee')));
  assert.match(lire('js/modules/achatsfactures/ecran.js'), /export const BULLE_AVANCEMENT_PANNE = 'Avancement indisponible pour l\\u2019instant';/);
  assert.match(lire('js/modules/achatsfactures/ecran.js'), /panne: BULLE_AVANCEMENT_PANNE/);
});

test('L5 les colonnes (anciennes comprises) se trient, se filtrent et s’exportent (en nombre) ; « Décidée le/par » cachée par défaut ; « acceptée malgré une alerte » reste un filtre', () => {
  assert.deepEqual(COLONNES_AVANCEMENT_FILTRE.map((c) => c.libelle), ['BL', 'Chantier']);
  // Tri : par nombre ; « – » et rejetée toujours en dernier, dans les deux sens.
  assert.deepEqual(ids(trier(AVEC, { critere: 'avchantiers', sens: 'asc' })).slice(0, 4), ['f-zero', 'f-moitie', 'f-fini', 'f-sans-ligne']);
  assert.deepEqual(ids(trier(AVEC, { critere: 'avchantiers', sens: 'desc' })).slice(0, 4), ['f-fini', 'f-sans-ligne', 'f-moitie', 'f-zero']);
  assert.deepEqual(ids(trier(AVEC, { critere: 'avcategories', sens: 'asc' })).slice(0, 3), ['f-zero', 'f-moitie', 'f-fini']);
  assert.deepEqual(ids(trier(AVEC, { critere: 'avbl', sens: 'asc' })), ids(AVEC), 'BL : aucun nombre aujourd’hui, l’ordre d’arrivée est gardé');
  // Filtre : sous 100 %, 100 %, sans nombre.
  const f = (c) => ids(filtrer(AVEC, { ...CRITERES_VIDES, ...c }));
  assert.deepEqual(f({ avChantiers: 'a_faire' }), ['f-zero', 'f-moitie']);
  assert.deepEqual(f({ avChantiers: 'fini' }), ['f-fini', 'f-sans-ligne']);
  assert.deepEqual(f({ avChantiers: 'sans' }), ['f-sans-montant', 'f-rejetee', 'f-absente']);
  assert.deepEqual(f({ avCategories: 'fini' }), ['f-fini']);
  assert.deepEqual(f({ avBl: 'sans' }), ids(AVEC));
  assert.deepEqual(f({ malgreAlerte: 'oui' }), ['f-fini']); assert.equal(f({ malgreAlerte: 'non' }).length, AVEC.length - 1);
  assert.equal(avancementCorrespond(de('f-zero'), 'chantiers', ''), true);
  const c = { ...CRITERES_VIDES, avChantiers: 'a_faire', avCategories: 'fini', malgreAlerte: 'oui' };
  assert.equal(nombreFiltres(c), 3); assert.equal(colonneFiltree(c, 'avchantiers'), true); assert.equal(colonneFiltree(c, 'avbl'), false);
  const p = pastillesFiltres(c, (d) => d);
  assert.deepEqual(p.map((x) => x.libelle), ['Chantiers : sous 100 %', 'Catégories : 100 %', 'Comptée malgré une alerte']);
  assert.equal(nombreFiltres(p.reduce((acc, x) => retirerCritere(acc, x), c)), 0);
  // Export : les colonnes en nombre (vide sans nombre ou pour une facture rejetée).
  assert.deepEqual(ENTETES_FACTURES.slice(-3), ['BL (%)', 'Chantier (%)', 'Test']);
  // Colonnes de la page : plus de « Statut » ; BL, Chantier après « Montant TTC » ; « Décidée le/par » sur demande.
  const ecran = lire('js/modules/achatsfactures/ecran.js');
  const bloc = ecran.slice(ecran.indexOf('const COLONNES_VUES = ['), ecran.indexOf('];', ecran.indexOf('const COLONNES_VUES = [')));
  assert.doesNotMatch(bloc, /id: 'statut'/);
  assert.match(bloc, /id: 'montant'[^\n]*\n\s*\.\.\.COLONNES_AVANCEMENT_FILTRE\.map/);
  assert.match(bloc, /\{ id: 'decision', libelle: 'Décidée le\/par', surDemande: true \}/);
  assert.match(bloc, /id: 'chantier', libelle: 'Nom du chantier'/); assert.match(bloc, /id: 'controles', libelle: 'Contrôles'/);
});

test('L6 base sans la vue 135 : aucune erreur ; « Factures en cours » redevient « à valider » (liste et chiffre du menu) ; la porte ouvre la vue à l’écran seulement', async () => {
  assert.equal(poserAvancement(FACTURES, null), FACTURES, 'vue absente : les factures restent telles quelles');
  assert.deepEqual(ids(appliquerVue(FACTURES, vueParId('a-controler'))), ['f-zero', 'f-sans-montant']);
  assert.equal(nombreAExaminer(FACTURES, true), 2);
  const appels = [];
  const sansVue = { lire: async (table, o) => { appels.push({ table, ...o }); if (table !== 'factures') throw Object.assign(new Error('relation inconnue'), { statut: 404, codeServeur: 'relation_inconnue' }); return { lignes: FACTURES.filter((x) => x.statut === 'a_valider'), tronque: false }; } };
  assert.equal(await compterAExaminer(sansVue), 2);
  assert.deepEqual(appels.at(-1).filtres, [['statut', 'eq', 'a_valider']]);
  assert.deepEqual(filtresBaseDeLaVue(VUE_A_VALIDER), [['statut', 'eq', 'a_valider']]);
  assert.ok(LECTURES_NAVIGATEUR.includes(VUE_AVANCEMENT)); assert.ok(!LECTURES_ASSISTANT.includes(VUE_AVANCEMENT)); assert.ok(LECTURES_INTERDITES_N8N.includes(VUE_AVANCEMENT));
  const migration = lire('outils/base/migrations/135_factures_avancement.sql');
  assert.match(migration, /grant select on public\.v_factures_avancement to porte;/);
  assert.match(migration, /with \(security_invoker = true\)/);
  assert.doesNotMatch(migration.replace(/--.*$/gm, ''), /\b(insert|update|delete|alter table|create table|drop)\b/i, 'vue additive : aucune donnée modifiée');
});

// ---------------------------------------------------------------- une seule colonne « Chantier » (25/12/2026, migration 204)
// LES MÊMES cas que outils/base/tests/204_factures_avancement_etape.sql (E1 à E8) : `rangees` = ce que la fiche lit ; `attendu` = « morceaux:reste:montants:total:fait » de la vue.
const partE = (ligne, m, ou, cat, utile = true) => ({ rangee: 'ligne', ligne_id: ligne, part_montant_ht: m, ou, categorie: cat, categorie_utile: utile });
const autreE = (rangee, m, ou, utile = true) => ({ rangee, ligne_id: null, part_montant_ht: m, ou, categorie: null, categorie_utile: utile });
const CAS_ETAPE = [
  { nom: 'E1 faite, et chantier sans catégorie', attendu: '2:1:2:100.00:58.00', pct: 58, rangees: [partE(1, '58.00', 'chantier', 'materiaux'), partE(2, '42.00', 'chantier', null)] },
  { nom: 'E2 catégorie sans chantier', attendu: '1:1:1:100.00:-', pct: 0, rangees: [partE(1, '100.00', 'a_choisir', 'materiaux')] },
  { nom: 'E3 aucun chantier sans catégorie', attendu: '2:0:2:100.00:100.00', pct: 100, rangees: [partE(1, '60.00', 'aucun', null, false), partE(2, '40.00', 'aucun', null, false)] },
  { nom: 'E4 partage, une part à choisir', attendu: '1:1:1:100.00:-', pct: 0, rangees: [partE(1, '30.00', 'chantier', 'materiaux'), partE(1, '70.00', 'a_choisir', 'materiaux')] },
  { nom: 'E5 reste non réparti', attendu: '3:2:3:100.00:50.00', pct: 50, rangees: [partE(1, '50.00', 'chantier', 'materiaux'), partE(2, '40.00', 'a_choisir', null), autreE('reste', '10.00', 'a_choisir')] },
  { nom: 'E6 facture sans ligne', attendu: '1:1:1:100.00:-', pct: 0, rangees: [autreE('toute_la_facture', '100.00', 'a_choisir')] },
  { nom: 'E6b sans ligne, chantier choisi', attendu: '1:0:1:100.00:100.00', pct: 100, rangees: [autreE('toute_la_facture', '100.00', 'chantier')] },
  { nom: 'E7 aucun montant', attendu: '2:2:0:-:-', pct: null, rangees: [partE(1, null, 'a_choisir', null), partE(2, null, 'a_choisir', null)] },
  { nom: 'E8 ligne sans montant à faire', attendu: '2:1:1:100.00:100.00', pct: 99, rangees: [partE(1, '100.00', 'chantier', 'materiaux'), partE(2, null, 'a_choisir', null)] },
];
const sommesEtape = (attendu) => {
  const [n, r, m, t, f] = attendu.split(':').map((v) => (v === '-' ? null : v));
  return { etape_morceaux: Number(n), etape_reste: Number(r), etape_montants: Number(m), etape_total_ht: t, etape_fait_ht: f };
};
const facture = (id) => ({ id, statut: 'a_valider' });

test('A1-1 etapeDeSommes rend le même résultat que pourcentageEtape, cas par cas (jamais 100 tant qu’il reste un morceau)', () => {
  for (const cas of CAS_ETAPE) {
    const liste = etapeDeSommes(sommesEtape(cas.attendu));
    assert.deepEqual(liste, pourcentageEtape(cas.rangees), cas.nom);
    assert.equal(liste.pct, cas.pct, cas.nom);
    if (cas.pct === null) assert.equal(liste.raison, 'sans_montant', cas.nom);
  }
  const sansEtape = poserAvancement([facture('a')], [{ facture_id: 'a' }]);
  assert.equal(sansEtape[0].avancement.etape, undefined, 'base sans 204 : pas de clé, la colonne dit « pas encore disponible »');
  assert.equal(poserAvancement([facture('a')], [], { etape: true })[0].avancement.etape.raison, 'non_lu');
});

test('A1-2 filtre, tri, pastille et adresse de la colonne « Chantier »', () => {
  const liste = poserAvancement(['a', 'b', 'c'].map(facture), [
    { facture_id: 'a', ...sommesEtape('2:0:2:100.00:100.00') }, { facture_id: 'b', ...sommesEtape('2:1:2:100.00:58.00') }, { facture_id: 'c', ...sommesEtape('2:2:0:-:-') },
  ], { etape: true });
  const f = (avEtape) => filtrer(liste, { ...CRITERES_VIDES, avEtape }).map((x) => x.id);
  assert.deepEqual([f('a_faire'), f('fini'), f('sans')], [['b'], ['a'], ['c']]);
  assert.deepEqual(trier(liste, { critere: 'avetape', sens: 'asc' }).map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(trier(liste, { critere: 'avetape', sens: 'desc' }).map((x) => x.id), ['a', 'b', 'c']);
  const c = { ...CRITERES_VIDES, avEtape: 'a_faire' };
  const p = pastillesFiltres(c, (d) => d);
  assert.deepEqual(p.map((x) => x.libelle), ['Chantier : sous 100 %']);
  assert.equal(colonneFiltree(c, 'avetape'), true); assert.equal(colonneFiltree(c, 'chantier'), false); assert.equal(nombreFiltres(retirerCritere(c, p[0])), 0);
  const { etat } = etatDeRequete('etape_chantier=a_faire&tri=avetape', 'toutes');
  assert.equal(etat.filtresAjoutes.avEtape, 'a_faire'); assert.equal(etat.tri.critere, 'avetape');
  assert.equal(requeteDeEtat(etat), 'tri=avetape&sens=asc&etape_chantier=a_faire');
});

test('A1-3 anciennes adresses et liens du tableau de bord et du rapport : mêmes factures qu’avant, pastille retirable', () => {
  const liste = poserAvancement(FACTURES, SOMMES, { etape: true });
  for (const [requete, cle, attendu, libelle] of [['chantiers_faits=a_faire', 'avChantiers', ['f-zero', 'f-moitie'], 'Chantiers : sous 100 %'], ['categories_faites=fini', 'avCategories', ['f-fini'], 'Catégories : 100 %']]) {
    const { etat, reconnus } = etatDeRequete(requete, 'toutes');
    assert.equal(reconnus, true);
    const criteres = { ...CRITERES_VIDES, ...etat.filtresAjoutes };
    assert.deepEqual(filtrer(liste, criteres).map((x) => x.id), attendu);
    const p = pastillesFiltres(criteres, (d) => d);
    assert.deepEqual(p.map((x) => x.libelle), [libelle]);
    assert.equal(retirerCritere(criteres, p[0])[cle], '');
  }
  const { etat } = etatDeRequete('tri=avchantiers&sens=asc', 'toutes');
  assert.equal(etat.tri.critere, 'avchantiers');
  assert.deepEqual(trier(liste, etat.tri).map((x) => x.id).slice(0, 2), ['f-zero', 'f-moitie']);
  assert.match(adresseACategoriser({ mois: '2026-11-01' }).requete, /categories_faites=a_faire$/);
  assert.match(adresseFactures({ tri: 'date', sens: 'desc', du: '2026-11-01', au: '2026-11-30', chantiersFaits: 'a_faire' }).requete, /chantiers_faits=a_faire$/);
});

test('A1-4 un état enregistré d’avant reste valide ; les colonnes enregistrées suivent', () => {
  const e = etatInitial('toutes');
  const { avEtape, ...anciens } = e.filtresAjoutes;
  const ancien = { ...e, filtresAjoutes: { ...anciens, avChantiers: 'a_faire', avCategories: 'fini' }, tri: { critere: 'avcategories', sens: 'asc' } };
  assert.equal(etatValide(ancien), true);
  const colonnes = [{ id: 'fournisseur' }, { id: 'montant' }, ...COLONNES_AVANCEMENT_FILTRE.map((c) => ({ id: c.id, remplace: c.remplace })), { id: 'controles' }];
  const connues = ['fournisseur', 'montant', 'avbl', 'avchantiers', 'avcategories', 'controles'];
  assert.deepEqual(colonnesVisibles(colonnes, { colonnes: ['fournisseur', 'avchantiers', 'montant', 'avcategories', 'controles'], connues }), ['fournisseur', 'avetape', 'montant', 'controles']);
  assert.deepEqual(colonnesVisibles(colonnes, { colonnes: ['fournisseur', 'montant', 'avcategories'], connues }), ['fournisseur', 'montant'], 'colonne « Chantiers » cachée : « Chantier » reste cachée');
  assert.deepEqual(colonnesVisibles(colonnes, { colonnes: ['fournisseur', 'avetape', 'avchantiers'], connues }), ['fournisseur', 'avetape'], 'sans doublon');
});

test('A1-5 « Factures en cours » et le chiffre du menu : même règle qu’avant ; le menu ne lit que 135', async () => {
  const avant = poserAvancement(FACTURES, SOMMES);
  const apres = poserAvancement(FACTURES, SOMMES.map((s) => ({ ...s, ...sommesEtape('2:2:2:100.00:-') })), { etape: true });
  assert.deepEqual(appliquerVue(apres, vueParId('a-controler')).map((x) => x.id), appliquerVue(avant, vueParId('a-controler')).map((x) => x.id));
  const lues = [];
  const client = { lire: async (table) => { lues.push(table); return { lignes: table === 'factures' ? FACTURES : [], tronque: false }; } };
  await compterAExaminer(client);
  assert.ok(lues.includes(VUE_AVANCEMENT)); assert.ok(!lues.includes(VUE_AVANCEMENT_ETAPE));
});

test('A1-5b la liste lit la vue 204 seule ; absente : 135 et `etape: false` ; panne : pas de seconde lecture', async () => {
  const faux = (reponses) => { const lues = []; return { lues, lire: async (table) => { lues.push(table); const r = reponses[table]; if (r instanceof Error) throw r; return { lignes: r ?? [], tronque: false }; } }; };
  const refus = (statut, codeServeur) => Object.assign(new Error(codeServeur), { statut, codeServeur });
  let c = faux({ [VUE_AVANCEMENT_ETAPE]: [] });
  assert.deepEqual(await lireAvancementListe(c), { etat: 'lue', lignes: [], etape: true }); assert.deepEqual(c.lues, [VUE_AVANCEMENT_ETAPE]);
  for (const e of [refus(404, 'relation_inconnue'), refus(403, 'lecture_refusee')]) {
    c = faux({ [VUE_AVANCEMENT_ETAPE]: e, [VUE_AVANCEMENT]: [] });
    assert.deepEqual(await lireAvancementListe(c), { etat: 'lue', lignes: [], etape: false }); assert.deepEqual(c.lues, [VUE_AVANCEMENT_ETAPE, VUE_AVANCEMENT]);
  }
  c = faux({ [VUE_AVANCEMENT_ETAPE]: refus(500, 'delai_depasse') });
  assert.equal((await lireAvancementListe(c)).etat, 'panne'); assert.deepEqual(c.lues, [VUE_AVANCEMENT_ETAPE]);
});

test('A1-6 export : une seule colonne « Chantier (%) », vide sans nombre', () => {
  const liste = poserAvancement(['a', 'b'].map(facture), [{ facture_id: 'a', ...sommesEtape('2:1:2:100.00:58.00') }, { facture_id: 'b', ...sommesEtape('2:2:0:-:-') }], { etape: true });
  assert.deepEqual(ENTETES_FACTURES.slice(-4), ['Nom du chantier', 'BL (%)', 'Chantier (%)', 'Test']);
  assert.deepEqual(facturesCsv(liste).split('\r\n').slice(1, -1).map((l) => l.split(';').slice(-3, -1)), [['', '58,00'], ['', '']]);
});

test('A1-7 la porte : 204 aux mêmes listes que 135 ; migration en lecture seule', () => {
  for (const liste of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N]) assert.equal(liste.includes(VUE_AVANCEMENT_ETAPE), liste.includes(VUE_AVANCEMENT));
  const migration = lire('outils/base/migrations/204_factures_avancement_etape.sql');
  assert.match(migration, /grant select on public\.v_factures_avancement_etape to porte;/);
  assert.match(migration, /with \(security_invoker = true\)/);
  assert.doesNotMatch(migration.replace(/--.*$/gm, ''), /\b(insert|update|delete|alter table|create table|drop)\b/i);
});
