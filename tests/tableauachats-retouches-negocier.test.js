// Retouches « À négocier » du 03/12/2026 (après l'essai réel du propriétaire) : R1 lien « Voir dans les négociations », R2 colonne « État » de la liste de « Prix et hausses »,
// R3 fenêtre « Contacter le fournisseur » sans facture d'origine. Logique pure : aucun navigateur. Données inventées (jamais un vrai fournisseur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fichierNegociations, lienNegociationDecision, decisionDuLien, nomArticle, negociationDe } from '../js/modules/tableauachats/negociations-logique.js';
import { etatArticle, etatLigne, etatsDesArticles, ORDRE_ETATS, MOTS_ETATS, CLASSES_ETATS, detailEtats } from '../js/modules/tableauachats/etat-articles.js';
import { aNegocier, aTraiter } from '../js/modules/tableauachats/hausses-logique.js';
import { MOTS_ETATS as MOTS_COMMUNS } from '../js/modules/achatscommun/etat-articles.js';
import { LIBELLES_ETAT_DISCUSSION } from '../js/modules/achatscommun/negociations.js';
import { texteContact, champsContact, hausseUtilisable, lignesTexte, prixReferenceActuel } from '../js/modules/achatscommun/a-negocier.js';

const NBSP = /[  ]/g;
const plat = (t) => String(t).replace(NBSP, ' ');

test('R1 le lien « Voir dans les négociations » porte l’identifiant de la décision (jamais le nom de l’article : %, # et espaces n’y changent rien)', () => {
  const l = lienNegociationDecision('dec-42');
  assert.equal(l, 'tableauachats/negociations/decision/dec-42');
  // Le routeur décode tout le lien puis le coupe en segments : on relit l'identifiant à partir des segments.
  assert.equal(decisionDuLien(decodeURIComponent(l).split('/').slice(1)), 'dec-42');
  assert.equal(decisionDuLien(decodeURIComponent(lienNegociationDecision('a b')).split('/').slice(1)), 'a b');
  assert.equal(decisionDuLien(['negociations']), '', 'sans identifiant : table normale');
  assert.equal(decisionDuLien(undefined), '');
  assert.equal(nomArticle({ designation: 'Sable 0/4' }), 'Sable 0/4');
});

// --- R2
const hausse = (id, o = {}) => ({ article_fournisseur_id: id, en_hausse: true, a_traiter: false, decision: null, decision_id: null, ...o });
const neg = (id, etat, o = {}) => ({ article_fournisseur_id: id, decision_id: `d-${id}`, etat_discussion: etat, terminee_sans_resultat: false, decision_archivee_le: null, decide_le: '2026-12-01T10:00:00Z', ...o });

test('R2 les six mots (20 caractères au plus depuis « Négociation terminée ») et leurs couleurs ; « Prix et hausses » garde les mots d’avant, la table des négociations a ceux du 07/12/2026', () => {
  assert.deepEqual(ORDRE_ETATS, ['a_traiter', 'a_negocier', 'en_discussion', 'refusee', 'accord', 'accepte']);
  for (const e of ORDRE_ETATS) assert.ok(MOTS_ETATS[e].length <= 20 + 3, MOTS_ETATS[e]);
  for (const e of ['a_negocier', 'en_discussion', 'accord', 'refusee']) assert.equal(MOTS_COMMUNS[e], LIBELLES_ETAT_DISCUSSION[e], 'même mot que la table');
  assert.deepEqual([MOTS_ETATS.en_discussion, MOTS_ETATS.accord, MOTS_ETATS.refusee], ['En discussion', 'Négociation terminée', 'Négociation terminée']);
  assert.equal(MOTS_ETATS.a_traiter, 'À décider'); assert.equal(MOTS_ETATS.accepte, 'Hausse acceptée');
  assert.deepEqual([CLASSES_ETATS.a_negocier, CLASSES_ETATS.en_discussion, CLASSES_ETATS.accord, CLASSES_ETATS.refusee], ['ta-hausse-negocier', 'ct-pastille-discussion', 'ta-hausse-acceptee', 'ta-hausse-negocier']);
  assert.equal(CLASSES_ETATS.a_traiter, CLASSES_ETATS.accepte, 'les deux neutres');
});

test('R2 l’état d’un article : à décider ; prix accepté ; chaque état de négociation ; rien sans hausse ni décision (case vide)', () => {
  assert.equal(etatArticle(hausse('a', { a_traiter: true }), null), 'a_traiter');
  assert.equal(etatArticle(hausse('a', { decision: 'acceptee' }), null), 'accepte');
  assert.equal(etatArticle(hausse('a', { decision: 'a_negocier' }), null), 'a_negocier', 'base sans 052 : la décision de la carte suffit');
  for (const e of ['a_negocier', 'en_discussion', 'accord', 'refusee']) assert.equal(etatArticle(hausse('a', { decision: 'a_negocier' }), neg('a', e)), e);
  assert.equal(etatArticle(hausse('a', { en_hausse: false }), null), null, 'sans hausse et sans décision : case vide');
  assert.equal(etatArticle(null, null), null);
  assert.equal(etatArticle(hausse('a', { en_hausse: false }), neg('a', 'accord')), 'accord', 'plus en hausse mais accord noté : la carte garde sa pastille, la colonne aussi');
  assert.equal(etatArticle(hausse('a', { decision: 'a_negocier' }), neg('a', 'terminee')), 'a_negocier', 'terminée : on retombe sur la décision');
  assert.equal(etatArticle(hausse('a', { a_traiter: true, decision: 'a_negocier' }), neg('a', 'accord')), 'a_traiter', 'le prix a remonté : à décider avant tout');
});

test('R2 une ligne de plusieurs articles : même état = sa pastille ; états différents = le plus urgent + « +N » (articles sans état non comptés) ; bulle détaillée', () => {
  const hausses = [hausse('a', { a_traiter: true }), hausse('b', { a_traiter: true }), hausse('c', { decision: 'a_negocier' }), hausse('d', { decision: 'acceptee' }), hausse('e', { en_hausse: false })];
  const negs = [neg('c', 'a_negocier')];
  assert.equal(etatLigne(['a', 'b'], hausses, negs).libelle, 'À décider');
  assert.equal(etatLigne(['a', 'b'], hausses, negs).plus, 0);
  const m = etatLigne(['a', 'b', 'c'], hausses, negs);
  assert.equal(m.libelle, 'À décider +1'); assert.equal(m.bulle, '2 à décider · 1 à négocier'); assert.equal(m.classe, 'ta-etat-neutre');
  const m2 = etatLigne(['a', 'c', 'd', 'e'], hausses, negs);
  assert.equal(m2.libelle, 'À décider +2', 'e n’a pas d’état : pas compté'); assert.equal(m2.bulle, '1 à décider · 1 à négocier · 1 hausse acceptée');
  assert.equal(etatLigne(['c', 'd'], hausses, negs).cle, 'a_negocier', 'À négocier passe avant Hausse acceptée');
  assert.equal(etatLigne(['e'], hausses, negs), null, 'rien : case vide');
  assert.equal(etatLigne([], hausses, negs), null);
  assert.ok(etatLigne(['a', 'b', 'c', 'd'], hausses, negs).libelle.length <= 20 + 3);
  const ordre = ['a_traiter', 'a_negocier', 'en_discussion', 'refusee', 'accord', 'accepte'];
  const ht = ordre.map((e, i) => hausse(`x${i}`, e === 'a_traiter' ? { a_traiter: true } : e === 'accepte' ? { decision: 'acceptee' } : { decision: 'a_negocier' }));
  const ng = ordre.map((e, i) => (['en_discussion', 'refusee', 'accord'].includes(e) ? neg(`x${i}`, e) : null)).filter(Boolean);
  const toutes = etatLigne(ht.map((x) => x.article_fournisseur_id), ht, ng);
  assert.equal(toutes.cle, 'a_traiter'); assert.equal(toutes.plus, 5);
  assert.equal(detailEtats(toutes.comptes), '1 à décider · 1 à négocier · 1 en discussion · 2 négociations terminées · 1 hausse acceptée');
});

test('R2 cohérence : les articles « à décider » et « à négocier » de la colonne sont ceux des pastilles-filtres (mêmes données, aucune règle recalculée)', () => {
  const hausses = [hausse('a', { a_traiter: true }), hausse('b', { a_traiter: true }), hausse('c', { decision: 'a_negocier' }), hausse('d', { decision: 'a_negocier' }), hausse('e', { decision: 'acceptee' }), hausse('f', { en_hausse: false })];
  const negs = [neg('c', 'en_discussion'), neg('d', 'refusee')];
  const idsATraiter = new Set(['a', 'b']); // v_hausses_a_traiter
  const colonne = new Map(hausses.map((x) => [x.article_fournisseur_id, etatArticle(x, negociationDe(negs, x.article_fournisseur_id, x.decision_id))]));
  const chipATraiter = aTraiter(idsATraiter, hausses);
  assert.deepEqual([...colonne].filter(([, e]) => e === 'a_traiter').map(([id]) => id).sort(), [...chipATraiter].sort());
  const chipNegocier = aNegocier(hausses);
  // La pastille « À négocier » compte tous les articles dont la décision en cours est « À négocier » : ce sont ceux de la colonne dans un état de négociation.
  assert.deepEqual([...colonne].filter(([, e]) => ['a_negocier', 'en_discussion', 'accord', 'refusee'].includes(e)).map(([id]) => id).sort(), [...chipNegocier].sort());
  assert.equal(colonne.get('f'), null);
});

test('R2 lecture en panne ou base sans 052 : sans négociation lue (null ou vide), la colonne retombe sur la décision de la carte, jamais d’erreur', () => {
  const hausses = [hausse('a', { a_traiter: true }), hausse('c', { decision: 'a_negocier' }), hausse('d', { decision: 'acceptee' })];
  for (const lues of [null, undefined, []]) {
    assert.deepEqual(['a', 'c', 'd'].map((id) => etatLigne([id], hausses, lues)?.cle), ['a_traiter', 'a_negocier', 'accepte']);
  }
  assert.equal(etatLigne(['a'], null, null), null, 'même sans l’état des hausses : case vide, pas d’erreur');
});

// --- R3
const LIGNE = { designation: 'Location nacelle', unite_prix: 'jour', fournisseur: 'Aciers Essai SAS', facture_origine_id: null, prix_avant: 128, prix_reference_garde: null };
const HAUSSE = { prix_premier: 118, date_premier: '2025-11-12', prix_dernier: 128, date_dernier: '2026-11-03', variation_pct: 8.5 };

test('R3 sans facture d’origine, avec la hausse lue : « passé de 118,00 € à 128,00 € HT … entre novembre 2025 et novembre 2026, soit +8,5 % »', () => {
  const t = plat(texteContact(LIGNE, { hausse: HAUSSE }));
  assert.equal(t, 'Bonjour,\nLe prix de Location nacelle est passé de 118,00 € à 128,00 € HT le jour entre novembre 2025 et novembre 2026, soit +8,5 %.\nPouvons-nous en parler ?\nCordialement,');
  assert.ok(!t.includes('Aciers Essai'), 'sans nom d’entreprise lu, « Cordialement, » reste seul');
  assert.ok(plat(texteContact(LIGNE, { hausse: HAUSSE, entreprise: 'Entreprise Exemple' })).endsWith('Cordialement,\nEntreprise Exemple'));
});

test('R3 premier prix inconnu ou égal au dernier : la phrase d’avant est gardée ; avec une facture d’origine : rien ne change', () => {
  const avant = plat(texteContact(LIGNE));
  assert.ok(avant.includes('Le dernier prix de Location nacelle est de 128,00 € HT le jour.'));
  assert.equal(plat(texteContact(LIGNE, { hausse: { ...HAUSSE, prix_premier: 128 } })), avant);
  assert.equal(plat(texteContact(LIGNE, { hausse: { ...HAUSSE, prix_premier: null } })), avant);
  assert.equal(plat(texteContact(LIGNE, { hausse: { ...HAUSSE, date_premier: null } })), avant);
  assert.equal(hausseUtilisable(null), null);
  const avecFacture = { ...LIGNE, facture_origine_id: 'f1', facture_origine_numero: 'FA-1', facture_origine_date: '2026-11-03', prix_facture_origine: 128, prix_reference_garde: 118, quantite_origine: 2, ecart_demande: 20 };
  assert.equal(texteContact(avecFacture, { hausse: HAUSSE }), texteContact(avecFacture), 'la hausse n’est pas lue ni utilisée avec une facture d’origine');
  assert.deepEqual(champsContact(avecFacture, { hausse: HAUSSE }).map((c) => c.cle), champsContact(avecFacture).map((c) => c.cle));
});

test('R3 les cases : « Premier prix », « Dernier prix » (avec leur date) et « Hausse » à la place de Agence, Facture d’origine, Écart ; « Prix de référence » seulement s’il existe', () => {
  const sans = champsContact(LIGNE, { hausse: HAUSSE, lettre: 'A' });
  assert.deepEqual(sans.map((c) => c.libelle), ['Fournisseur', 'Article fournisseur', 'Premier prix', 'Dernier prix', 'Hausse']);
  assert.equal(plat(sans.find((c) => c.cle === 'premier-prix').valeur), '118,00 € HT le jour (novembre 2025)');
  assert.equal(plat(sans.find((c) => c.cle === 'dernier-prix').valeur), '128,00 € HT le jour (novembre 2026)');
  assert.equal(plat(sans.find((c) => c.cle === 'hausse').valeur), '+8,5 %');
  assert.ok(sans.every((c) => c.valeur !== null), 'plus aucune case « – ⓘ »');
  const avecRef = champsContact({ ...LIGNE, prix_reference_garde: 118 }, { hausse: HAUSSE });
  assert.deepEqual(avecRef.map((c) => c.libelle), ['Fournisseur', 'Article fournisseur', 'Premier prix', 'Dernier prix', 'Hausse', 'Prix de référence']);
  // Sans hausse lue : les sept cases d'avant.
  assert.deepEqual(champsContact(LIGNE).map((c) => c.libelle), ['Fournisseur', 'Agence', 'Article fournisseur', 'Facture d’origine', 'Prix de référence', 'Prix facturé', 'Écart']);
});

test('R3 la hauteur de la zone de texte : 6 lignes au moins, 12 au plus, celle du texte entre les deux', () => {
  assert.equal(lignesTexte('Bonjour,\nCordialement,'), 6);
  assert.equal(lignesTexte(texteContact(LIGNE, { hausse: HAUSSE })), 6);
  assert.equal(lignesTexte(Array.from({ length: 8 }, (_, i) => `ligne ${i}`).join('\n')), 8);
  assert.equal(lignesTexte(Array.from({ length: 40 }, () => 'x').join('\n')), 12);
  assert.equal(lignesTexte('x'.repeat(70 * 9)), 9, 'une longue ligne passe à la ligne');
  assert.equal(lignesTexte(''), 6);
});

// --- R7 : le prix de référence ACTUEL
test('R7 prix de référence actuel : accord obtenu = le prix convenu (avec « avant ») ; À négocier, En négociation, Refusée, Terminée = le prix gardé ; sans prix : null', () => {
  const l = (o) => ({ etat_discussion: 'a_negocier', prix_reference_garde: 95, prix_obtenu: null, ...o });
  assert.deepEqual(prixReferenceActuel(l({ etat_discussion: 'accord', prix_obtenu: 100 })), { montant: 100, avant: 95 });
  assert.deepEqual(prixReferenceActuel(l({ etat_discussion: 'accord', prix_obtenu: 100, prix_reference_garde: null })), { montant: 100, avant: null }, 'rien dessous sans prix d’avant');
  for (const e of ['a_negocier', 'en_discussion', 'refusee']) assert.deepEqual(prixReferenceActuel(l({ etat_discussion: e, prix_obtenu: 90 })), { montant: 95, avant: null }, e);
  assert.deepEqual(prixReferenceActuel(l({ etat_discussion: 'terminee', prix_obtenu: 90 })), { montant: null, avant: null }, 'C2 terminée : remplacée par une décision plus récente, le prix gardé n’est plus le prix actuel');
  assert.deepEqual(prixReferenceActuel(l({ prix_reference_garde: null })), { montant: null, avant: null });
  assert.deepEqual(prixReferenceActuel(l({ etat_discussion: 'accord', prix_obtenu: null })), { montant: 95, avant: null }, 'accord sans prix noté : le prix gardé');
  assert.deepEqual(prixReferenceActuel(l({ etat_discussion: 'accord', prix_obtenu: null, discussion: { prix_obtenu: 97 } })), { montant: 97, avant: 95 }, 'lu dans v_discussions');
  assert.deepEqual(prixReferenceActuel(null), { montant: null, avant: null });
});

test('R7 la fenêtre « Contacter le fournisseur » et l’export disent le même prix de référence ; l’export garde l’ancien dans une colonne ajoutée à la fin', () => {
  const ligne = { designation: 'Ciment', unite_prix: 'sac', fournisseur: 'Aciers Essai SAS', fournisseur_id: 'f', etat_discussion: 'accord', etat: 'negociee', facture_origine_id: 'f1', facture_origine_numero: 'FA-1', prix_facture_origine: 105,
    prix_reference_garde: 100, prix_obtenu: 95, prix_avant: 105, ecart_demande: 50, quantite_origine: 10, decision_id: 'd' };
  assert.equal(plat(champsContact(ligne).find((c) => c.cle === 'prix-reference').valeur), '95,00 € HT le sac');
  const f = fichierNegociations([ligne]);
  assert.equal(f.entetes.at(-2), 'Prix de référence avant la négociation'); // 053 : « Note de suivi » est la toute dernière colonne
  assert.equal(f.lignes[0].at(-2), 100);
  assert.equal(f.lignes[0][f.entetes.indexOf('Prix de référence')], 95);
  assert.equal(f.entetes.length, f.lignes[0].length);
  // C2 : une ligne « Terminée » n'a plus de prix de référence actuel (remplacée par une décision plus récente) : case vide dans l'export, la remarque le dit.
  const f2 = fichierNegociations([{ ...ligne, etat_discussion: 'terminee', etat: 'terminee' }]);
  assert.equal(f2.lignes[0][f2.entetes.indexOf('Prix de référence')], null);
  assert.equal(f2.lignes[0].at(-2), 100, 'le prix d’avant reste dans la colonne ajoutée');
});

// --- R9 : les compteurs de la ligne des filtres, la colonne « État » et la table des négociations donnent les mêmes nombres
test('R9 un jeu avec une ligne à négocier, une en discussion et deux accords : les pastilles « À négocier » (1) et « En discussion » (1), la colonne « État » et l’état de la table sont d’accord ; les accords ne sont plus comptés « À négocier »', () => {
  const ids = ['n1', 'd1', 'a1', 'a2'];
  const hausses = ids.map((id) => hausse(id, { decision: 'a_negocier', decision_id: `d-${id}` }));
  const negs = [neg('n1', 'a_negocier'), neg('d1', 'en_discussion'), neg('a1', 'accord'), neg('a2', 'accord')];
  const etats = etatsDesArticles(ids, hausses, negs);
  const compte = (e) => [...etats.values()].filter((x) => x === e).length;
  assert.deepEqual([compte('a_negocier'), compte('en_discussion'), compte('accord')], [1, 1, 2]);
  // La table des négociations lit le MÊME état (etat_discussion de chaque ligne).
  const table = (e) => negs.filter((n) => n.etat_discussion === e).length;
  assert.deepEqual([table('a_negocier'), table('en_discussion'), table('accord')], [compte('a_negocier'), compte('en_discussion'), compte('accord')]);
  // La colonne « État » de chaque ligne dit le même mot.
  assert.deepEqual(ids.map((id) => etatLigne([id], hausses, negs).libelle), ['À négocier', 'En discussion', 'Négociation terminée', 'Négociation terminée']);
  // L'ancienne règle (décision en cours « À négocier », quel que soit l'état) comptait 4 : c'est ce que le propriétaire a vu (3 contre 1).
  assert.equal(aNegocier(hausses).size, 4);
});
