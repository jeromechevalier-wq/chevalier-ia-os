// PR P2 (vues, listes et onglets) : les vues de la liste des Factures, la phrase sous le titre, l'objet d'état O1. Logique pure, sans serveur : un test par critère (le nom commence par son numéro).
// Données inventées (dépôt public), exemples à 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITERES_VIDES, TRI_DEFAUT } from '../js/modules/achatsfactures/logique.js';
import {
  TYPE_LISTE_FACTURES, VUES_FACTURES, VUE_PAR_DEFAUT, vueParId, appliquerVue, adresseDeVue, vueLisible, texteCriteres, phraseFactures, texteFiltreAjoute, filtresAjoutesEnListe,
  BULLES_CASES, BULLE_SANS_CHANTIER_DECIDEE, bulleChantier, bulleDecision, TEXTES_VIDE_VUE, TEXTE_BASE_VIDE, BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER,
} from '../js/modules/achatsfactures/vues.js';
import { etatInitial, etatApresChangementDeVue, etatValide, etatDepuisAdresse, vueDeAdresseInconnue } from '../js/modules/achatsfactures/etat-vues.js';
import { BULLES_FACTURE } from '../js/modules/achatsfactures/logique.js';

const f = (id, o = {}) => ({ id, statut: 'a_valider', archivee_le: null, acceptee_malgre_alerte: false, test: false, ...o });
const JEU = [
  f('av', {}), f('avt', { test: true }), f('ac', { statut: 'acceptee' }), f('acm', { statut: 'acceptee', acceptee_malgre_alerte: true }), f('re', { statut: 'refusee' }),
  f('aca', { statut: 'acceptee', archivee_le: '2026-11-01T00:00:00Z' }), f('rea', { statut: 'refusee', archivee_le: '2026-11-01T00:00:00Z' }), f('ava', { archivee_le: '2026-11-01T00:00:00Z' }),
];
const ids = (l) => l.map((x) => x.id);

test('P2.1 les 4 vues fournies, leur ordre, leurs champs, gelées ; vue inconnue = null ; la vue par défaut existe ; adresse d’une vue', () => {
  assert.deepEqual(VUES_FACTURES.map((v) => v.id), ['a-controler', 'toutes', 'acceptees-malgre-alerte', 'archivees']);
  assert.deepEqual(VUES_FACTURES.map((v) => v.nom), ['À contrôler', 'Toutes les factures', 'Acceptées malgré alerte', 'Archivées']);
  assert.equal(TYPE_LISTE_FACTURES, 'facture');
  for (const v of VUES_FACTURES) {
    assert.equal(v.typeListe, 'facture'); assert.equal(v.origine, 'fournie'); assert.equal(v.tri, null);
    assert.deepEqual(Object.keys(v).sort(), ['compteur', 'criteres', 'id', 'libelleMenu', 'nom', 'origine', 'texteVide', 'tri', 'typeListe']);
    assert.match(v.id, /^[a-z]+(-[a-z]+)*$/); assert.ok(v.id.length <= 24);
    assert.equal(typeof v.texteVide, 'string'); assert.ok(v.texteVide.length > 0);
    assert.ok(Object.isFrozen(v) && Object.isFrozen(v.criteres) && Object.isFrozen(v.criteres.statuts));
  }
  assert.ok(Object.isFrozen(VUES_FACTURES));
  assert.equal(new Set(VUES_FACTURES.map((v) => v.id)).size, 4);
  assert.deepEqual(VUES_FACTURES.map((v) => v.criteres), [
    { statuts: ['a_valider'], archivees: false, malgreAlerte: null }, { statuts: [], archivees: false, malgreAlerte: null },
    { statuts: ['acceptee'], archivees: false, malgreAlerte: true }, { statuts: [], archivees: true, malgreAlerte: null },
  ]);
  assert.deepEqual(VUES_FACTURES.map((v) => v.compteur), [{ cle: 'achats.factures-a-examiner' }, null, null, null]);
  assert.deepEqual(VUES_FACTURES.map((v) => v.libelleMenu), ['Factures à contrôler', 'Toutes les factures', null, null]);
  assert.equal(vueParId('zzz'), null);
  assert.equal(vueParId('toutes').nom, 'Toutes les factures');
  assert.equal(VUE_PAR_DEFAUT, 'a-controler');
  assert.ok(vueParId(VUE_PAR_DEFAUT));
  assert.equal(adresseDeVue('toutes'), 'achatsfactures/liste', 'par défaut : l’interrupteur livré (allumé)');
});

test('P2.2 appliquerVue : chaque vue garde les bonnes factures, la liste reçue n’est pas modifiée', () => {
  const avant = JSON.stringify(JEU);
  assert.deepEqual(ids(appliquerVue(JEU, vueParId('a-controler'))), ['av', 'avt']); // le test compte comme les autres
  assert.deepEqual(ids(appliquerVue(JEU, vueParId('toutes'))), ['av', 'avt', 'ac', 'acm', 're']);
  assert.deepEqual(ids(appliquerVue(JEU, vueParId('acceptees-malgre-alerte'))), ['acm']);
  assert.deepEqual(ids(appliquerVue(JEU, vueParId('archivees'))), ['aca', 'rea', 'ava']);
  assert.equal(JSON.stringify(JEU), avant);
  const r = appliquerVue(JEU, vueParId('toutes'));
  assert.notEqual(r, JEU);
});

test('P2.3 le texte des critères d’une vue, mots exacts', () => {
  assert.deepEqual(VUES_FACTURES.map((v) => texteCriteres(v.criteres)), [
    'Statut = À valider, non archivées', 'non archivées', 'Statut = Acceptée, « malgré alerte » = oui, non archivées', 'archivées',
  ]);
});

const TRI = { critere: 'date', sens: 'desc' };
const A_CONTROLER = vueParId('a-controler');
const base = { vue: A_CONTROLER, tri: TRI, filtresAjoutes: etatInitial().filtresAjoutes, recherche: '', complete: true, baseVide: false };
const lignes = (n, nt = 0) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, test: i < nt }));

test('P2.4 la phrase sous le titre : mots exacts, singulier, ↑ ↓, test, filtres ajoutés ; la recherche et le montant n’y sont pas', () => {
  const p = (o) => phraseFactures({ ...base, ...o }).texte;
  assert.equal(p({ affichees: lignes(8, 1), lignesVue: 8 }), '8 factures dont 1 de test · trié par Date de la facture ↓ · vue : Statut = À valider, non archivées');
  assert.equal(p({ affichees: lignes(8), lignesVue: 8 }), '8 factures · trié par Date de la facture ↓ · vue : Statut = À valider, non archivées');
  assert.equal(p({ affichees: lignes(1), lignesVue: 8 }), '1 facture · trié par Date de la facture ↓ · vue : Statut = À valider, non archivées');
  assert.equal(p({ affichees: lignes(3), lignesVue: 3, tri: { critere: 'fournisseur', sens: 'asc' } }), '3 factures · trié par Fournisseur ↑ · vue : Statut = À valider, non archivées');
  const filtre = { ...base.filtresAjoutes, fournisseurs: ['Point Q Matériaux'] };
  const avecFiltre = phraseFactures({ ...base, affichees: lignes(2), lignesVue: 8, filtresAjoutes: filtre });
  assert.equal(avecFiltre.texte, '2 factures · trié par Date de la facture ↓ · vue : Statut = À valider, non archivées + ton filtre : Fournisseur = Point Q Matériaux');
  const retirable = avecFiltre.parties.find((x) => x.filtre);
  assert.deepEqual(retirable.filtre, { cle: 'fournisseur', valeur: 'Point Q Matériaux', texte: 'Fournisseur = Point Q Matériaux' });
  // plusieurs filtres : séparés par « · »
  const deux = phraseFactures({ ...base, affichees: lignes(1), lignesVue: 8, filtresAjoutes: { ...filtre, numero: 'FA' } }).texte;
  assert.ok(deux.endsWith('+ ton filtre : Fournisseur = Point Q Matériaux · N° contient « FA »'), deux);
  // la recherche ne s'écrit pas ; pas de montant ; sans filtre, pas de « + ton filtre »
  const cherche = p({ affichees: lignes(1), lignesVue: 8, recherche: 'loxbel' });
  assert.equal(cherche, '1 facture · trié par Date de la facture ↓ · vue : Statut = À valider, non archivées');
  assert.doesNotMatch(cherche, /€|ton filtre|loxbel/);
  // les mots des filtres : « : » devient « = » pour 5 filtres, les autres gardent leurs mots
  assert.equal(texteFiltreAjoute({ libelle: 'Chantier : Villa' }), 'Chantier = Villa');
  assert.equal(texteFiltreAjoute({ libelle: 'Statut : Acceptée' }), 'Statut = Acceptée');
  assert.equal(texteFiltreAjoute({ libelle: 'Contrôles : un point à vérifier' }), 'Contrôles = un point à vérifier');
  assert.equal(texteFiltreAjoute({ libelle: 'Tests : Sans les tests' }), 'Tests = Sans les tests');
  assert.equal(texteFiltreAjoute({ libelle: 'Depuis le 01/11/2026' }), 'Depuis le 01/11/2026');
  assert.deepEqual(filtresAjoutesEnListe({ ...base.filtresAjoutes, du: '2026-11-01' }).map((x) => x.texte), ['Depuis le 01/11/2026']);
  // les parties en gras : le nombre, le tri, les critères
  assert.deepEqual(phraseFactures({ ...base, affichees: lignes(2), lignesVue: 2 }).parties.filter((x) => x.gras).map((x) => x.texte), ['2', 'Date de la facture ↓', 'Statut = À valider, non archivées']);
});

test('P2.5 les cas particuliers : 0 ✓, rien trouvé (sans coche), au moins N (sans coche), mots des boutons', () => {
  const p = (o) => phraseFactures({ ...base, ...o });
  const vide = p({ affichees: [], lignesVue: 0 });
  assert.equal(vide.texte, `0 ✓ · ${TEXTES_VIDE_VUE['a-controler']}`);
  assert.equal(vide.coche, true);
  const recherche = p({ affichees: [], lignesVue: 8, recherche: 'zzz' });
  assert.equal(recherche.texte, '0 facture pour « zzz » dans cette vue.'); assert.equal(recherche.coche, false); assert.equal(recherche.bouton, 'recherche');
  const filtre = p({ affichees: [], lignesVue: 8, filtresAjoutes: { ...base.filtresAjoutes, fournisseurs: ['Point Q Matériaux'] } });
  assert.equal(filtre.texte, '0 facture avec ton filtre dans cette vue.'); assert.equal(filtre.coche, false); assert.equal(filtre.bouton, 'filtre');
  const les2 = p({ affichees: [], lignesVue: 8, recherche: 'zzz', filtresAjoutes: { ...base.filtresAjoutes, fournisseurs: ['Point Q Matériaux'] } });
  assert.equal(les2.texte, '0 facture pour « zzz » avec ton filtre dans cette vue.'); assert.equal(les2.coche, false); assert.equal(les2.bouton, 'tout');
  assert.deepEqual({ ...MOTS_EFFACER }, { recherche: 'Effacer la recherche', filtre: 'Enlever le filtre', tout: 'Tout effacer' });
  // (a) base entière vide : « 0 ✓ · Aucune facture pour l’instant… » quelle que soit la vue
  for (const v of VUES_FACTURES) {
    const b = p({ vue: v, affichees: [], lignesVue: 0, baseVide: true });
    assert.equal(b.texte, '0 ✓ · Aucune facture pour l’instant. Elles arrivent par e-mail.'); assert.equal(b.coche, true);
  }
  assert.equal(TEXTE_BASE_VIDE, 'Aucune facture pour l’instant. Elles arrivent par e-mail.');
  // (b) la vue est vide mais la base a des factures : « 0 ✓ · » + le texte de la vue (mots exacts)
  assert.deepEqual(VUES_FACTURES.map((v) => p({ vue: v, affichees: [], lignesVue: 0 }).texte), [
    '0 ✓ · Rien à contrôler : toutes les factures reçues ont été décidées.', '0 ✓ · Toutes les factures sont archivées.',
    '0 ✓ · Aucune facture acceptée malgré une alerte.', '0 ✓ · Aucune facture archivée.',
  ]);
  // liste incomplète : « au moins N » + bulle M6, sans coche ; 0 ligne lue : « au moins 0 facture », sans coche ni texte de vue vide
  const incomplete = p({ affichees: lignes(100), lignesVue: 100, complete: false });
  assert.ok(incomplete.texte.startsWith('au moins 100 factures · trié par'), incomplete.texte);
  assert.equal(incomplete.coche, false);
  assert.equal(incomplete.parties.find((x) => x.info).info, 'Liste incomplète : les totaux et la recherche ne portent pas sur toutes les lignes.');
  const zero = p({ affichees: [], lignesVue: 0, complete: false });
  assert.ok(zero.texte.startsWith('au moins 0 facture ·'), zero.texte);
  assert.equal(zero.coche, false);
  assert.doesNotMatch(zero.texte, /✓|Rien à contrôler/);
  assert.equal(p({ affichees: [], lignesVue: 0, complete: false, baseVide: true }).coche, false); // jamais une fausse coche
});

test('P2.6 l’objet d’état O1 : état initial, changement de vue (Q5), validité, adresse, JSON, aucune modification de l’état reçu', () => {
  const { recherche, ...sansRecherche } = CRITERES_VIDES;
  assert.deepEqual(etatInitial('a-controler'), { typeListe: 'facture', vue: 'a-controler', filtresAjoutes: sansRecherche, recherche: '', tri: TRI_DEFAUT, page: null, ligneOuverte: null });
  assert.equal(etatInitial('zzz').vue, 'a-controler');
  assert.equal(etatInitial('toutes').vue, 'toutes');
  const e = { ...etatInitial('a-controler'), filtresAjoutes: { ...sansRecherche, fournisseurs: ['Point Q Matériaux'] }, recherche: 'loxbel', tri: { critere: 'montant', sens: 'asc' }, page: 3, ligneOuverte: 'a1' };
  const copie = JSON.stringify(e);
  const apres = etatApresChangementDeVue(e, 'toutes');
  assert.equal(JSON.stringify(e), copie); // l'état reçu n'est pas modifié
  assert.equal(apres.vue, 'toutes'); assert.deepEqual(apres.filtresAjoutes, sansRecherche); assert.equal(apres.recherche, '');
});

test('P2.6 (suite) changement de vue : le tri est gardé, la page et la ligne ouverte repartent de zéro ; etatValide refuse sans lever ; adresse ; JSON', () => {
  const e = { ...etatInitial('a-controler'), tri: { critere: 'montant', sens: 'asc' }, page: 3, ligneOuverte: 'a1' };
  const apres = etatApresChangementDeVue(e, 'archivees');
  assert.deepEqual(apres.tri, { critere: 'montant', sens: 'asc' });
  assert.equal(apres.page, null); assert.equal(apres.ligneOuverte, null);
  assert.notEqual(apres.tri, e.tri); // copie
  assert.equal(etatValide(etatInitial()), true);
  assert.equal(etatValide(apres), true);
  assert.equal(etatValide({ ...etatInitial(), vue: 'zzz' }), false);
  assert.equal(etatValide({ ...etatInitial(), tri: { critere: 'zzz', sens: 'asc' } }), false);
  assert.equal(etatValide({ ...etatInitial(), tri: { critere: 'date', sens: 'haut' } }), false);
  assert.equal(etatValide({ ...etatInitial(), extra: () => 1 }), false); // un champ en trop avec une fonction
  assert.equal(etatValide({ ...etatInitial(), recherche: () => 'x' }), false);
  assert.equal(etatValide({ ...etatInitial(), filtresAjoutes: { ...etatInitial().filtresAjoutes, fournisseurs: [() => 1] } }), false);
  const sansChamp = etatInitial(); delete sansChamp.tri;
  assert.equal(etatValide(sansChamp), false); // un champ manquant
  const sansFiltre = etatInitial(); delete sansFiltre.filtresAjoutes.tests;
  assert.equal(etatValide(sansFiltre), false);
  for (const nul of [null, undefined, 3, 'x', [], { toString() { throw new Error('boum'); } }]) assert.equal(etatValide(nul), false);
  assert.equal(etatValide({ ...etatInitial(), page: 0 }), false);
  assert.equal(etatValide({ ...etatInitial(), ligneOuverte: 4 }), false);
  // adresse
  assert.equal(etatDepuisAdresse(['dev', 'toutes']).vue, 'toutes');
  assert.equal(etatDepuisAdresse(['dev']).vue, 'a-controler');
  assert.equal(etatDepuisAdresse(['dev', 'zzz']).vue, 'a-controler');
  assert.equal(vueDeAdresseInconnue(['dev', 'zzz']), true);
  assert.equal(vueDeAdresseInconnue(['dev', 'toutes']), false);
  assert.equal(vueDeAdresseInconnue(['dev']), false);
  // JSON : l'état survit à l'aller-retour, il ne contient que des textes, nombres, tableaux, null
  const riche = { ...etatInitial('toutes'), recherche: 'loxbel', tri: { critere: 'montant', sens: 'asc' }, ligneOuverte: 'a1', filtresAjoutes: { ...etatInitial().filtresAjoutes, statuts: ['acceptee'], du: '2026-11-01' } };
  assert.deepEqual(JSON.parse(JSON.stringify(riche)), riche);
  assert.equal(etatValide(JSON.parse(JSON.stringify(riche))), true);
  // aucune fonction ne modifie l'état reçu
  const avant = JSON.stringify(riche);
  etatApresChangementDeVue(riche, 'toutes'); etatValide(riche); etatDepuisAdresse(['dev', 'toutes']);
  assert.equal(JSON.stringify(riche), avant);
  const fige = Object.freeze({ ...etatInitial(), tri: Object.freeze({ critere: 'date', sens: 'desc' }), filtresAjoutes: Object.freeze(etatInitial().filtresAjoutes) });
  assert.doesNotThrow(() => etatApresChangementDeVue(fige, 'toutes'));
  assert.doesNotThrow(() => etatValide(fige));
});

test('P2.7 vueLisible (M9) et les textes de bulle M1 à M6 et M9, chaînes exactes', () => {
  for (const v of VUES_FACTURES) assert.equal(vueLisible(v), true, v.id);
  const bonne = VUES_FACTURES[0];
  assert.equal(vueLisible({ ...bonne, criteres: { ...bonne.criteres, statuts: ['zzz'] } }), false);
  assert.equal(vueLisible({ ...bonne, criteres: { ...bonne.criteres, couleur: 'rouge' } }), false);
  assert.equal(vueLisible({ ...bonne, id: '' }), false);
  assert.equal(vueLisible({ ...bonne, id: '   ' }), false);
  assert.equal(vueLisible({ ...bonne, criteres: null }), false);
  for (const x of [null, undefined, 3, 'x', {}, { id: 'a', criteres: { statuts: 'a_valider' } }]) assert.equal(vueLisible(x), false);
  assert.equal(BULLES_CASES.fournisseur, 'Fournisseur non reconnu sur cette facture : ouvre-la pour le choisir.');
  assert.equal(BULLES_CASES.chantier, 'Pas encore de chantier : il se choisit au moment d’accepter la facture.');
  assert.equal(BULLES_CASES.numero, 'Numéro non lu sur le document : ouvre la facture pour le vérifier.');
  assert.equal(BULLES_CASES.decision, 'Pas encore décidée : la facture est à valider.');
  assert.equal(BULLES_CASES.controles, 'Les contrôles automatiques n’ont pas pu être lus : ouvre la facture pour les voir.');
  assert.equal(BULLE_LISTE_INCOMPLETE, 'Liste incomplète : les totaux et la recherche ne portent pas sur toutes les lignes.');
  assert.equal(BULLE_VUE_ILLISIBLE, 'Cette vue ne peut pas s’afficher pour le moment.');
  // M2 et M4 seulement pour une facture à valider (écart au dessin, décision prise seul)
  assert.equal(bulleChantier({ statut: 'a_valider' }), BULLES_CASES.chantier);
  assert.equal(bulleChantier({ statut: 'acceptee' }), 'Aucun chantier sur cette facture.');
  assert.equal(BULLE_SANS_CHANTIER_DECIDEE, 'Aucun chantier sur cette facture.');
  assert.equal(bulleDecision({ statut: 'a_valider' }), BULLES_CASES.decision);
  assert.equal(bulleDecision({ statut: 'refusee' }), BULLES_FACTURE.nonLu);
  for (const b of [...Object.values(BULLES_CASES), BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE]) assert.match(b, /^[A-ZÉ].+\.$/);
});
