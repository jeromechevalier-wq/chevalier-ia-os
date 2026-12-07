// Négociation des hausses, partie 1, PR B1 : la logique pure de l'écran « Négociations », de la pastille du résultat sur la carte et de la fenêtre « Résultat de la négociation ».
// Aucune base, aucun écran : les chiffres viennent de v_negociations (migration 048), ici on teste les filtres, le tri, les mots, l'arrondi et l'export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enNegociation, joindreDiscussion, lignesEcran, actionDe, discussionDeLigne, negociationDe, texteJours, libelleMoyenCourt, moisDeLaListe, pastilleEtat, sousPastille, aBoutonNoter, textesPrixAvant, textesPrixObtenu, enJeuDe, criteresDeDepart, CRITERES_VIDES,
  filtrerNegociations, nombreFiltres, pastillesFiltres, retirerCritere, colonneFiltree, lireTri, triApresClic, trierNegociations, compteursListe, texteCompteur, textePied, legendeFournisseurs,
  BULLES_NEGOCIATION, BULLE_ZERO_EN_JEU, bulleEnJeu, bullePrixObtenu, phraseBulle, zeroEnJeu,
  lettresSecours, fichierNegociations, phraseFinNegociation, raisonCourte, texteLignesFermees, texteFermeesCachees, titreLegende, TEXTE_NON_RAPPROCHE_COURT, TRI_DEFAUT, COLONNES, TEXTES, RAISONS_TABLE, bulleCaseNouvelle,
} from '../js/modules/tableauachats/negociations-logique.js';
import { pastilleResultat, peutNoter } from '../js/modules/tableauachats/hausses-logique.js';
import { erreurResultat, corpsResultat, lignePrixAvant, TEXTE_PAS_UNE_BAISSE, TEXTE_DATE_PASSEE } from '../js/modules/tableauachats/fenetre-resultat-logique.js';
import { lettresFournisseurs } from '../js/modules/achatscommun/lettres.js';
import { fichierResultatsDecisions, fichierDecisionsHausses } from '../js/modules/tableauachats/csv.js';

import { enDiscussion, lignePrixAvant as lignePrixAvantCommune } from '../js/modules/achatscommun/a-negocier.js';

// Une ligne de l'écran SANS v_discussions (base sans 052) : l'état à cinq mots se déduit de v_negociations ; `discussion(o, d)` : la même ligne JOINTE à sa ligne de v_discussions.
const brute = (o) => ({
  decision_id: 'd1', article_fournisseur_id: 'a1', fournisseur_id: 'f1', fournisseur: 'Établissements Marchand', designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM-35', unite_prix: 'palette',
  decide_par: 'gestion@exemple.fr', decide_le: '2026-12-01T09:00:00Z', decision_archivee_le: null, etat: 'a_negocier', terminee_sans_resultat: false, depuis: '2026-12-01', jours_depuis: 6, en_retard: false,
  prix_avant: 105, date_avant: '2026-11-18', prix_moyen_avant: 101, mois_couverts_avant: 12, mois_couverts: 12, quantite_periode: 120, reference_decision_id: 'r1',
  surcout_an: 1200, surcout_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'surcout', ...o,
});
const base = (o) => joindreDiscussion(enNegociation(brute(o)), null, 'absente');
const discussion = (o, d) => joindreDiscussion(enNegociation(brute(o)), enDiscussion({ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'a_negocier', ...d }), 'ok');
const jeu = () => [
  base({ decision_id: 'd1', designation: 'Ciment', fournisseur_id: 'f1', en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'economies', etat: 'negociee', prix_obtenu: 95, saisi_le: '2026-12-02T10:00:00Z', saisi_par: 'gestion@exemple.fr' }),
  base({ decision_id: 'd2', designation: 'Sable', fournisseur_id: 'f2', fournisseur: 'Sablière', en_jeu_an: 400, en_jeu_an_moyen: 300 }),
  base({ decision_id: 'd3', designation: 'Gravier', fournisseur_id: 'f2', fournisseur: 'Sablière', en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null }),
  base({ decision_id: 'd4', designation: 'Enduit', fournisseur_id: 'f3', fournisseur: 'Zinguerie', etat: 'refusee', en_jeu_an: 150, en_jeu_an_moyen: 100, saisi_le: '2026-12-02T10:00:00Z' }),
  base({ decision_id: 'd5', designation: 'Gravillon', fournisseur_id: 'f3', fournisseur: 'Zinguerie', etat: 'terminee', fin_le: '2026-11-30', en_jeu_an: null, en_jeu_an_moyen: null }),
];
const ids = (liste) => liste.map((l) => l.decision_id);
/** Les montants formatés portent des espaces insécables : on les compare avec des espaces simples. */
const sp = (t) => (t === null || t === undefined ? t : String(t).replace(/[\u00a0\u202f]/g, ' '));

test('B1-1 enNegociation : nombres en nombres, textes vides en null, état inconnu = à négocier', () => {
  const l = enNegociation({ decision_id: 'x', prix_avant: '105.5', note: '  ', etat: 'bizarre', en_retard: 'oui' });
  assert.equal(l.prix_avant, 105.5); assert.equal(l.note, null); assert.equal(l.etat, 'a_negocier'); assert.equal(l.en_retard, false);
  assert.equal(enNegociation(null), null);
});

test('B1-2 négociationDe : la décision en cours de l\'article ; une décision remplacée ou d\'un autre article est ignorée', () => {
  const ls = [base({ decision_id: 'a', decision_archivee_le: '2026-11-30T00:00:00Z' }), base({ decision_id: 'b' }), base({ decision_id: 'c', article_fournisseur_id: 'zz' })];
  assert.equal(negociationDe(ls, 'a1').decision_id, 'b');
  assert.equal(negociationDe(ls, 'a1', 'b').decision_id, 'b');
  assert.equal(negociationDe(ls, 'a1', 'autre'), null);
  assert.equal(negociationDe([], 'a1'), null);
});

test('B1-3 filtre de départ : seuls À négocier et Négociée ; cocher Terminée et Refusée montre les lignes fermées ; le pied dit combien sont cachées', () => {
  const ls = jeu();
  const c = criteresDeDepart();
  assert.deepEqual(c.etats, ['a_negocier', 'en_discussion', 'accord']); // « en cours » : À négocier, En discussion, Accord obtenu
  assert.deepEqual(ids(filtrerNegociations(ls, c)), ['d1', 'd2', 'd3']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...c, etats: ['terminee', 'refusee'] })), ['d4', 'd5']);
  assert.equal(filtrerNegociations(ls, { ...c, etats: [] }).length, 5, 'aucun état coché = tous les états');
  assert.equal(textePied(5, 3, c), '3 lignes · 2 autres cachées par le filtre État');
  assert.equal(textePied(5, 4, { ...c, article: 'x' }), '4 lignes · 1 autre cachée par les filtres');
  assert.equal(textePied(5, 5, CRITERES_VIDES), '5 lignes');
});

test('B1-4 filtres : recherche (lettre comprise), article, fournisseur, bornes de montants (une ligne sans valeur est écartée par une borne)', () => {
  const ls = jeu();
  const tous = { ...CRITERES_VIDES };
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, recherche: 'sable' })), ['d2']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, article: 'ciment' })), ['d1']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, fournisseurs: ['f3'] })), ['d4', 'd5']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, jeuDe: '300', jeuA: '1 200' })), ['d1', 'd2']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, jeuDe: '1000,5' })), ['d1']);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, depuisDu: '2026-12-02' })), []);
  const lettres = new Map([['f1', { lettre: 'A' }], ['f2', { lettre: 'Q' }], ['f3', { lettre: 'C' }]]);
  assert.deepEqual(ids(filtrerNegociations(ls, { ...tous, recherche: 'q' }, lettres)), ['d2', 'd3'], 'la recherche lit aussi la lettre du fournisseur');
});

test('B1-5 pastilles de filtre : une par filtre posé, retirer une pastille la retire ; l\'état de départ se dit « en cours »', () => {
  const c = { ...criteresDeDepart(), fournisseurs: ['f2'], jeuDe: '100' };
  const lettres = new Map([['f2', { lettre: 'B' }]]);
  assert.deepEqual(pastillesFiltres(c, lettres).map((x) => x.libelle), ['État : en cours (À négocier, En discussion) et Négociation terminée', 'Fournisseur : B', 'Surcoût sur un an au dernier prix : à partir de 100 €']);
  assert.equal(nombreFiltres(c), 3);
  assert.equal(retirerCritere(c, 'etats').etats.length, 0);
  assert.equal(retirerCritere(c, 'jeu').jeuDe, '');
  assert.equal(colonneFiltree(c, 'fournisseur'), true); assert.equal(colonneFiltree(c, 'article'), false);
});

test('B1-6 tri de départ : « Surcoût sur un an au dernier prix », du plus gros au plus petit ; une ligne sans montant va en bas (dans les deux sens)', () => {
  const ls = jeu();
  assert.deepEqual(TRI_DEFAUT, { critere: 'en_jeu', sens: 'desc' });
  const desc = ids(trierNegociations(ls, TRI_DEFAUT));
  assert.deepEqual(desc.slice(0, 3), ['d1', 'd2', 'd4']);
  assert.deepEqual([...desc.slice(3)].sort(), ['d3', 'd5'], 'les deux lignes sans montant sont en bas');
  const asc = ids(trierNegociations(ls, { critere: 'en_jeu', sens: 'asc' }));
  assert.deepEqual(asc.slice(0, 3), ['d4', 'd2', 'd1']);
  assert.deepEqual([...asc.slice(3)].sort(), ['d3', 'd5'], 'sans montant : en bas aussi en croissant');
  assert.deepEqual(lireTri('en_jeu_moyen:asc'), { critere: 'en_jeu_moyen', sens: 'asc' });
  assert.deepEqual(lireTri('nimporte quoi'), TRI_DEFAUT);
  assert.deepEqual(triApresClic({ critere: 'en_jeu', sens: 'desc' }, 'en_jeu'), { critere: 'en_jeu', sens: 'asc' });
  assert.deepEqual(triApresClic({ critere: 'en_jeu', sens: 'desc' }, 'article'), { critere: 'article', sens: 'asc' });
  const avant = ids(ls);
  trierNegociations(ls, { critere: 'article', sens: 'asc' });
  assert.deepEqual(ids(ls), avant, 'la liste d\'origine ne bouge pas');
});

test('B1-7 « Surcoût sur un an » : arrondi comme Prix et hausses, couleur par genre, la raison quand il n\'y a pas de montant', () => {
  const eco = enJeuDe(base({ etat: 'negociee', genre_en_jeu: 'economies', en_jeu_an: 1234.5, en_jeu_an_moyen: 720 }), false);
  assert.match(eco.montant, /^≈ /); assert.equal(eco.genre, 'economies'); assert.equal(eco.nombre, 1234.5);
  const refus = enJeuDe(base({ etat: 'refusee', genre_en_jeu: 'surcout', en_jeu_an: 150 }), false);
  assert.equal(refus.genre, 'surcout', 'une négociation refusée garde son surcoût (orange)');
  const sansRapprochement = enJeuDe(base({ en_jeu_an: null, genre_en_jeu: null, reference_decision_id: null }), false);
  assert.equal(sansRapprochement.montant, null); assert.match(sansRapprochement.raison, /pas assez de données/); assert.equal(sansRapprochement.nombre, null);
  const terminee = enJeuDe(base({ etat: 'terminee', fin_le: '2026-11-30', en_jeu_an: null, genre_en_jeu: null }), true);
  assert.match(terminee.raison, /plus comptées depuis le 30\/11/);
  assert.equal(enJeuDe(base({ etat: 'terminee', terminee_sans_resultat: true, en_jeu_an: null }), false).raison, 'terminée sans résultat');
});

test('B1-8 pastilles d\'état (les cinq mots seuls), sous-pastille, bouton « Noter » (À négocier et En discussion)', () => {
  const [ciment, sable, , enduit, gravillon] = jeu();
  assert.equal(pastilleEtat(ciment).libelle, 'Négociation terminée');
  assert.equal(pastilleEtat(sable).libelle, 'À négocier');
  assert.equal(pastilleEtat(enduit).libelle, 'Négociation terminée');
  assert.equal(pastilleEtat(discussion({}, { etat: 'en_discussion' })).libelle, 'En discussion'); assert.equal(pastilleEtat(discussion({}, { etat: 'en_discussion' })).classe, 'ct-pastille-discussion');
  assert.equal(pastilleEtat(gravillon).libelle, 'Négociation terminée');
  assert.equal(aBoutonNoter(sable), true);
  for (const l of [ciment, enduit, gravillon]) assert.equal(aBoutonNoter(l), false);
  assert.equal(aBoutonNoter(discussion({}, { etat: 'en_discussion' })), true);
  assert.equal(sousPastille(base({ en_retard: true })).texte, 'plus de 14 jours sans résultat');
  assert.equal(sousPastille(sable), null);
  assert.equal(sousPastille(gravillon).texte, 'fin le 30/11');
  assert.equal(sousPastille(ciment).texte, 'le 02/12');
  assert.equal(sousPastille(discussion({}, { etat: 'en_discussion', contacte_le: '2026-12-05T08:00:00Z' })).texte, 'contacté le 05/12');
  assert.equal(texteJours(0), 'aujourd’hui'); assert.equal(texteJours(1), '1 jour'); assert.equal(texteJours(17), '17 jours');
});

// N3-A (règle du 02/12/2026) : une case sans valeur montre « – » et le ⓘ ; la bulle dit pourquoi. Une information (« refusée : le prix reste… ») reste écrite dans la case.
test('M8 bulles du tableau : « Prix obtenu » sans résultat et « En jeu » sans montant ont une bulle ; une information ou une valeur connue n’en a pas (elle reste écrite)', () => {
  assert.equal(bullePrixObtenu(base()), 'Pas encore de résultat : note-le avec le bouton « Noter le résultat ».');
  assert.equal(bullePrixObtenu(base({ etat: 'terminee', terminee_sans_resultat: true })), BULLES_NEGOCIATION.termineeSansResultat);
  assert.equal(bullePrixObtenu(base({ etat: 'refusee' })), null); // cas 4 tranché par Jérôme : « refusée : le prix reste 105,00 € » reste dans la case
  assert.equal(bullePrixObtenu(base({ etat: 'negociee', prix_obtenu: 95 })), null); // un montant
  assert.equal(bullePrixObtenu(base({ etat: 'negociee', prix_obtenu: null })), BULLES_NEGOCIATION.pasEncoreDeResultat);
  // « En jeu » : la raison ENTIÈRE de la base, écrite comme une phrase (majuscule, point), mêmes mots.
  const nonRapproche = base({ en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null });
  assert.equal(enJeuDe(nonRapproche).montant, null);
  assert.equal(bulleEnJeu(nonRapproche), 'Pas assez de données pour le calculer (article pas rapproché d’un article interne : rien à comparer).');
  assert.equal(bulleEnJeu(nonRapproche, true), bulleEnJeu(nonRapproche));
  assert.equal(bulleEnJeu(base({ en_jeu_an: 1200, genre_en_jeu: 'surcout' })), null); // un montant : pas de bulle
  assert.equal(bulleEnJeu(base({ en_jeu_an: 0.4, genre_en_jeu: 'surcout' })), null); // « moins de 1 € » : une valeur connue, elle reste écrite
  assert.equal(phraseBulle('pas assez de données pour le calculer'), 'Pas assez de données pour le calculer.');
  assert.equal(phraseBulle('Déjà une phrase.'), 'Déjà une phrase.');
  assert.equal(phraseBulle(''), '');
  // Les bulles d'avant : « Sujet : explication. » ; les quatre nouvelles (PR 3a) portent le texte EXACT de la spec (une phrase) : règle réécrite pour elles, texte vérifié mot pour mot.
  const nouvelles = ['prixReferenceVide', 'sommeVide', 'remplacee', 'dateInconnue'];
  for (const [cle, bulle] of Object.entries(BULLES_NEGOCIATION)) { if (!nouvelles.includes(cle)) assert.match(bulle, /^[A-ZÉ].+ : .+\.$/, cle); }
  assert.equal(BULLES_NEGOCIATION.prixReferenceVide, 'Remplacée par une décision plus récente : regarde la ligne en cours.');
  assert.equal(BULLES_NEGOCIATION.sommeVide, 'Aucune somme remboursée notée.');
  assert.equal(BULLES_NEGOCIATION.remplacee, 'Une décision plus récente a remplacé cette négociation.');
});
// N3-B (restes de la relecture de la PR 909).
test('R-b une négociation TERMINÉE écrit « plus comptées depuis le JJ/MM » dans la case « En jeu » (une information, pas un manque) : pas de bulle', () => {
  const terminee = base({ etat: 'terminee', fin_le: '2026-11-30', en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null, prix_obtenu: 95 });
  for (const moyen of [false, true]) {
    assert.equal(enJeuDe(terminee, moyen).raison, 'plus comptées depuis le 30/11');
    assert.equal(bulleEnJeu(terminee, moyen), null);
  }
  assert.equal(bulleEnJeu(base({ etat: 'terminee', fin_le: null, en_jeu_an: null, genre_en_jeu: null, prix_obtenu: 95 })), null); // « plus comptées » sans date
});
test('R-c « Pas encore de résultat » : la bulle cite le VRAI nom du bouton de la ligne, et aucun bouton quand la ligne n’en a pas', () => {
  assert.equal(aBoutonNoter(base()), true);
  assert.match(bullePrixObtenu(base()), /« Noter le résultat »\.$/);
  assert.equal(aBoutonNoter(discussion({}, { etat: 'en_discussion' })), true);
  const sansBouton = base({ etat: 'negociee', prix_obtenu: null });
  assert.equal(aBoutonNoter(sansBouton), false);
  assert.equal(bullePrixObtenu(sansBouton), BULLES_NEGOCIATION.pasEncoreDeResultat);
  assert.doesNotMatch(bullePrixObtenu(sansBouton), /bouton|Noter/);
});
test('R-d « Terminée sans résultat » : le même texte complet dans « Prix obtenu » et dans les deux cases « En jeu »', () => {
  const l = base({ etat: 'terminee', terminee_sans_resultat: true, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null, prix_obtenu: null });
  assert.equal(bullePrixObtenu(l), BULLES_NEGOCIATION.termineeSansResultat);
  assert.equal(bulleEnJeu(l, false), BULLES_NEGOCIATION.termineeSansResultat);
  assert.equal(bulleEnJeu(l, true), BULLES_NEGOCIATION.termineeSansResultat);
});
test('R-e « 0 € » reste écrit, la parenthèse passe dans la bulle du ⓘ', () => {
  const zero = base({ etat: 'negociee', prix_obtenu: 95, mois_couverts: 12, quantite_periode: 10, prix_moyen_avant: 94, en_jeu_an: 100, en_jeu_an_moyen: 0, genre_en_jeu: 'economies' });
  assert.deepEqual({ ...zeroEnJeu(zero, true), texte: sp(zeroEnJeu(zero, true).texte) }, { texte: '0 €', bulle: 'Le prix convenu n’est pas plus bas que le prix moyen d’avant.' });
  assert.equal(BULLE_ZERO_EN_JEU, 'Le prix convenu n’est pas plus bas que le prix moyen d’avant.');
  assert.equal(zeroEnJeu(zero, false), null); // au dernier prix : un montant
  assert.equal(bulleEnJeu(zero, true), null); // pas une donnée manquante : jamais « – »
  assert.equal(zeroEnJeu(base(), true), null);
});
test('M12 verrou : l’écran Négociations ne rend plus une raison écrite dans une case (liste blanche : « refusée : le prix reste… », « avoir … », « moins de 1 € »)', async () => {
  const { readFileSync } = await import('node:fs');
  const code = readFileSync(new URL('../js/modules/tableauachats/negociations.js', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /'date inconnue'|moyenManque|inconnu'|'[—–]'/, 'plus de phrase ni de tiret seul dans une case');
  // Les seuls textes encore écrits dans une case sans montant passent par les deux fonctions qui décident (bulle ou information gardée).
  assert.equal(code.match(/texteCoupe\(l, obtenu\.raison/g).length, 1);
  assert.match(code, /const bulle = bullePrixObtenu\(l\); return bulle \? valeurManquante\(bulle, 'Prix convenu'\) : texteCoupe\(l, obtenu\.raison/);
  assert.match(code, /bulle \? valeurManquante\(bulle, base\.dataset\.libelle\) : texteCoupe\(l, e\.court \?\? e\.raison/);
  assert.match(code, /zero\.texte, iconeInfo\(zero\.bulle, base\.dataset\.libelle\)/); // « 0 € » puis le ⓘ (reste e de la PR 909)
  assert.equal(code.match(/valeurManquante\(/g).length, 7); // « En jeu », « Depuis », deux prix de « Prix facturé », « Prix convenu », l'« Action » d'une ligne remplacée, les cases nouvelles (prix de référence, somme remboursée)
  // Cas 5 tranché par Jérôme : la ligne « voir tout » ne répète plus la raison d'une case « – ⓘ ».
  assert.match(code, /filter\(\(x\) => !x\.e\.montant && !x\.bulle\)/);
  assert.equal(code.match(/!obtenu\.montant && !bullePrixObtenu\(l\) \? bloc\('Prix convenu \(texte entier\)'/g).length, 1);
});
test('B1-9 « Prix avant » et « Prix obtenu » : une donnée manquante est dite', () => {
  const a = textesPrixAvant(base({ prix_moyen_avant: null }));
  assert.equal(sp(sp(a.dernier)), '105,00 €'); assert.equal(a.quand, 'le 18/11'); assert.equal(a.moyen, null); assert.equal(a.moyenManque, 'prix moyen inconnu');
  assert.equal(textesPrixAvant(base()).libelleMoyen, 'moy. 12 mois');
  assert.equal(libelleMoyenCourt(null), 'prix moyen');
  assert.equal(moisDeLaListe([base({ mois_couverts: null, mois_couverts_avant: 24 })]), 24);
  assert.equal(textesPrixObtenu(base()).raison, 'pas encore de résultat');
  assert.equal(sp(sp(textesPrixObtenu(base({ etat: 'refusee' })).raison)), 'le prix reste 105,00 €');
  const n = textesPrixObtenu(base({ etat: 'negociee', prix_obtenu: 95, date_fin: null })); assert.equal(sp(sp(n.montant)), '95,00 €'); assert.equal(n.suite, 'sans date limite');
  assert.match(sp(sp(textesPrixObtenu(base({ etat: 'negociee', prix_obtenu: 95, date_fin: '2027-03-31' })).suite)), /accord valable jusqu’au 31\/03\/2027/);
});

test('B1-10 compteurs, légende des fournisseurs en lettres, lettres de secours', () => {
  const ls = jeu();
  assert.deepEqual(compteursListe(ls), { aTraiter: 2, enCours: 3 });
  assert.equal(texteCompteur({ aTraiter: 4, enCours: 6 }), '4 à traiter · 6 en cours');
  const factures = [{ fournisseur_id: 'f2', fournisseur: 'Sablière', date_ref: '2026-10-01', montant_ht: 5000 }, { fournisseur_id: 'f1', fournisseur: 'Établissements Marchand', date_ref: '2026-10-01', montant_ht: 38400 }];
  const lettres = lettresFournisseurs(factures, { du: '2025-12-01', au: '2026-12-01' }, [{ fournisseur_id: 'f3', fournisseur: 'Zinguerie' }]);
  assert.equal(lettres.get('f1').lettre, 'A'); assert.equal(lettres.get('f2').lettre, 'B'); assert.equal(lettres.get('f3').lettre, 'C'); assert.equal(lettres.get('f3').depense, 0);
  assert.deepEqual(legendeFournisseurs(ls, lettres).map((f) => `${f.lettre} ${f.nom}`), ['A Établissements Marchand', 'B Sablière', 'C Zinguerie']);
  const secours = lettresSecours(ls);
  assert.deepEqual([...secours.values()].map((x) => x.lettre).sort(), ['A', 'B', 'C']);
  assert.equal(secours.get('f1').lettre, 'A', 'ordre alphabétique : Établissements < Sablière < Zinguerie');
  assert.match(TEXTES.lettresIllisibles, /ordre alphabétique/);
});

test('B1-11 « voir tout » ne dépend plus d\'un nombre de caractères (mesuré à l\'écran) ; la case sans montant porte un texte COURT, la phrase entière reste dans la ligne ouverte', () => {
  const sans = base({ reference_decision_id: null, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null, surcout_an: null, surcout_an_moyen: null });
  const e = enJeuDe(sans, false);
  assert.equal(e.court, TEXTE_NON_RAPPROCHE_COURT);
  assert.equal(e.court, 'article pas rapproché : rien à comparer');
  assert.match(e.raison, /pas assez de données pour le calculer/);
  assert.equal(raisonCourte('autre texte'), 'autre texte');
});

test('B1-11b lignes fermées : « 3 lignes fermées » sous le titre ; texte du filtre qui cache les fermées ; titre de la légende ; l’action de chaque état ; phrase de fin du prix convenu', () => {
  assert.equal(texteLignesFermees({ etats: ['terminee', 'refusee'] }, 3), '3 lignes fermées');
  assert.equal(texteLignesFermees({ etats: ['terminee'] }, 1), '1 ligne fermée');
  assert.equal(texteLignesFermees({ etats: ['a_negocier', 'accord'] }, 3), null);
  assert.equal(texteLignesFermees({ etats: [] }, 3), null);
  assert.equal(texteFermeesCachees(3), '3 lignes fermées (négociations terminées) sont cachées par le filtre État.');
  assert.equal(texteFermeesCachees(1), '1 ligne fermée (négociation terminée) est cachée par le filtre État.');
  assert.equal(titreLegende('sur 12 mois', false), 'Les fournisseurs de cette liste, classés par dépense sur 12 mois :');
  assert.match(titreLegende('sur 12 mois', true), /ordre alphabétique/);
  const t = base({ etat: 'terminee', prix_obtenu: 99, fin_le: '2026-11-30', date_fin: '2026-11-30', saisi_le: '2026-10-02T10:00:00Z', resultat: 'obtenu' });
  // L'action de chaque état (spec § 3 et § 6) : « Terminée » n'a plus de « changer » : « – » ⓘ « Une décision plus récente a remplacé cette négociation. ».
  assert.deepEqual(actionDe(base({ etat: 'a_negocier' })), { principale: 'contacter', noter: true });
  assert.deepEqual(actionDe(discussion({}, { etat: 'en_discussion' })), { principale: 'noter', noter: false });
  assert.equal(actionDe(base({ etat: 'negociee', prix_obtenu: 95 })).principale, 'changer'); assert.equal(actionDe(base({ etat: 'refusee' })).principale, 'changer');
  assert.equal(actionDe(t).principale, 'remplacee');
  assert.equal(pastilleEtat(t).libelle, 'Négociation terminée');
  assert.equal(phraseFinNegociation(t).replace(/[\u00a0\u202f]/g, ' '), 'Le prix convenu a pris fin le 30/11. Prix avant la négociation : 105,00 €.');
  assert.equal(phraseFinNegociation(base({ etat: 'negociee', prix_obtenu: 95 })), null);
  assert.equal(textesPrixAvant(base({ prix_avant: null })).dernier, 'dernier prix inconnu');
  assert.equal(textesPrixAvant(base()).libelleMoyen, 'moy. 12 mois');
});

test('B1-12 export : les lignes affichées, textes entiers, les deux montants en nombres, la lettre ET le nom', () => {
  const ls = [base({ etat: 'negociee', prix_obtenu: 95, note: 'x'.repeat(230), saisi_par: 'gestion@exemple.fr', saisi_le: '2026-12-02T10:00:00Z', genre_en_jeu: 'economies' })];
  const f = fichierNegociations(ls, new Map([['f1', { lettre: 'A' }]]), '2026-12-07');
  assert.equal(f.nom, 'negociations');
  assert.equal(f.entetes.length, f.lignes[0].length);
  const [ligne] = f.lignes;
  assert.equal(ligne[0], 'Ciment CEM II 35 kg'); assert.equal(ligne[2], 'A'); assert.equal(ligne[3], 'Établissements Marchand'); assert.equal(ligne[4], 'Négociation terminée');
  assert.equal(ligne[14].length, 230, 'la note entière, jamais coupée');
  assert.equal(ligne[15], 1200); assert.equal(ligne[16], 720); assert.equal(ligne[17], 'économies');
  assert.ok(!f.entetes.includes('Type') && !f.entetes.includes('Facture contestée'), 'plus de colonne « Type » ni « Facture contestée »');
  assert.equal(f.entetes[12], 'Prix convenu'); assert.equal(f.entetes[13], 'Accord valable jusqu’au');
  assert.equal(COLONNES.filter((c) => c.groupe).length, 0, 'R4 plus de sur-titre « Surcoût sur un an » : aucune colonne groupée');
  assert.deepEqual(COLONNES.filter((c) => c.id.startsWith('en_jeu')).map((c) => c.libelle), ['Surcoût sur un an (dernier prix)', 'Surcoût sur un an (prix moyen)'], 'R4 les deux colonnes portent chacune leur nom complet (accessibilité, filtres)');
  assert.deepEqual(COLONNES.filter((c) => c.id.startsWith('en_jeu')).map((c) => [c.titre, c.sous]), [['Surcoût sur un an', 'dernier prix'], ['Surcoût sur un an', 'prix moyen']], 'C9 le titre affiché : deux lignes, sans parenthèses');
});

test('B1-13 pastille de l\'état sur la carte : les mots du bandeau d\'une facture (En discussion bleue, « Négociation terminée » verte, orange ou grise) avec « · par toi le 02/12 » ; rien pour « À négocier » ni « terminée sans résultat »', () => {
  const moi = 'gestion@exemple.fr';
  const acc = pastilleResultat(discussion({ etat: 'negociee', prix_obtenu: 95, saisi_par: moi, saisi_le: '2026-12-02T10:00:00Z' }, { etat: 'accord', prix_obtenu: 95, somme_remboursee: 50 }), moi);
  assert.equal(sp(sp(acc.libelle)), 'Négociation terminée · Négocié à 95,00 € / palette (−10,00 € par palette) · remboursé 50,00 € · par toi le 02/12'); assert.equal(acc.classe, 'ta-hausse-acceptee');
  const sansDiscussion = pastilleResultat(base({ etat: 'negociee', prix_obtenu: 95, saisi_par: moi, saisi_le: '2026-12-02T10:00:00Z' }), moi);
  assert.equal(sp(sp(sansDiscussion.libelle)), 'Négociation terminée · Négocié à 95,00 € / palette (−10,00 € par palette) · par toi le 02/12', 'sans v_discussions : même pastille, sans la somme');
  const r = pastilleResultat(base({ etat: 'refusee', saisi_par: moi, saisi_le: '2026-12-02T10:00:00Z' }), moi);
  assert.equal(sp(sp(r.libelle)), 'Négociation terminée · Prix retenu : 105,00 € / palette · par toi le 02/12'); assert.equal(r.classe, 'ta-hausse-negocier');
  const d = pastilleResultat(discussion({}, { etat: 'en_discussion', contacte_par: moi, contacte_le: '2026-12-05T08:00:00Z' }), moi);
  assert.equal(d.libelle, 'En discussion · contacté par toi le 05/12'); assert.equal(d.classe, 'ct-pastille-discussion');
  const t = pastilleResultat(base({ etat: 'terminee', prix_obtenu: 99, fin_le: '2026-11-30' }), moi);
  assert.equal(sp(sp(t.libelle)), 'Négociation terminée · 99,00 € · fin le 30/11'); assert.equal(t.classe, 'ta-hausse-terminee');
  assert.equal(pastilleResultat(base(), moi), null);
  assert.equal(pastilleResultat(base({ etat: 'terminee', terminee_sans_resultat: true }), moi), null);
  assert.equal(pastilleResultat(null, moi), null);
  assert.equal(peutNoter(base()), true); assert.equal(peutNoter(discussion({}, { etat: 'en_discussion' })), true); assert.equal(peutNoter(base({ etat: 'negociee' })), false); assert.equal(peutNoter(null), false);
});

test('A1 la table joint v_negociations (liste maîtresse) à v_discussions par decision_id : les cinq états et les cases nouvelles viennent de v_discussions, une ligne sans discussion garde l\'état déduit', () => {
  const negs = [brute({ decision_id: 'd1' }), brute({ decision_id: 'd2', etat: 'negociee', prix_obtenu: 95 }), brute({ decision_id: 'd3', decision_archivee_le: '2026-12-03T00:00:00Z', etat: 'terminee' })];
  const discussions = [
    { decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'en_discussion', contacte_le: '2026-12-05T08:00:00Z', facture_origine_id: 'f9', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-12-01', prix_facture_origine: 100, quantite_origine: 10, ecart_demande: 50, prix_reference_garde: 95 },
    { decision_id: 'd2', article_fournisseur_id: 'a1', etat: 'accord', somme_remboursee: 50, prix_obtenu: 95 },
    { decision_id: 'zz', article_fournisseur_id: 'a9', etat: 'accord' }, // sans ligne dans v_negociations : ignorée
  ];
  const l = lignesEcran(negs, discussions, 'ok');
  assert.deepEqual(l.map((x) => x.decision_id), ['d1', 'd2', 'd3'], 'v_negociations reste la liste maîtresse');
  assert.deepEqual(l.map((x) => x.etat_discussion), ['en_discussion', 'accord', 'terminee'], 'd3 : pas de ligne dans v_discussions, état déduit (archivée = Terminée)');
  assert.equal(l[0].facture_origine_numero, 'FA-1042'); assert.equal(l[0].prix_reference_garde, 95); assert.equal(l[1].somme_remboursee, 50);
  assert.equal(l[0].manque_discussion, null); assert.equal(l[2].manque_discussion, 'panne');
  assert.equal(lignesEcran(negs, [], 'absente')[0].manque_discussion, 'absente');
  assert.equal(discussionDeLigne(l[0]).etat, 'en_discussion'); assert.equal(discussionDeLigne(l[2]).etat, 'terminee');
});

test('E base sans 052 : l\'état se déduit EXACTEMENT de v_negociations (jamais « – ») ; seules les cases nouvelles manquent', () => {
  const l = lignesEcran([brute({ decision_id: 'a' }), brute({ decision_id: 'b', etat: 'negociee', prix_obtenu: 95 }), brute({ decision_id: 'c', etat: 'refusee' }), brute({ decision_id: 'd', decision_archivee_le: '2026-12-01T00:00:00Z' })], [], 'absente');
  assert.deepEqual(l.map((x) => x.etat_discussion), ['a_negocier', 'accord', 'refusee', 'terminee']);
  assert.ok(l.every((x) => x.manque_discussion === 'absente' && x.prix_reference_garde === null && x.somme_remboursee === null && x.facture_origine_id === null));
});

test('B1-14 fenêtre du résultat : les mêmes contrôles que la base avant l\'envoi, le corps sans identité', () => {
  const ok = { resultat: 'obtenu', prix: '95', dateFin: '', prixDecision: 105, aujourdhui: '2026-12-02' };
  assert.equal(erreurResultat(ok), null);
  assert.equal(erreurResultat({ ...ok, prix: '105' }), TEXTE_PAS_UNE_BAISSE);
  assert.equal(erreurResultat({ ...ok, prix: '110,5' }), TEXTE_PAS_UNE_BAISSE);
  assert.equal(erreurResultat({ ...ok, prix: '0' }), TEXTE_PAS_UNE_BAISSE);
  assert.match(erreurResultat({ ...ok, prix: '' }), /prix obtenu/);
  assert.equal(erreurResultat({ ...ok, dateFin: '2026-12-01' }), TEXTE_DATE_PASSEE);
  assert.equal(erreurResultat({ ...ok, dateFin: '2026-12-02' }), null, 'aujourd\'hui est permis');
  assert.equal(erreurResultat({ ...ok, resultat: 'refuse', prix: '' }), null);
  assert.match(erreurResultat({ ...ok, resultat: '' }), /Choisis/);
  assert.deepEqual(corpsResultat({ decisionId: 'd1', resultat: 'obtenu', prix: '95,5', dateFin: '2027-03-31', note: ' valable 10 palettes ' }), { decision_id: 'd1', resultat: 'obtenu', prix_obtenu: 95.5, date_fin: '2027-03-31', note: 'valable 10 palettes' });
  assert.deepEqual(corpsResultat({ decisionId: 'd1', resultat: 'refuse', prix: '95', dateFin: '2027-03-31', note: '' }), { decision_id: 'd1', resultat: 'refuse' }, 'Refusé : ni prix ni date');
  assert.equal(sp(sp(lignePrixAvant(base()))), 'Dernier prix : 105,00 € le 18/11 / palette · prix moyen sur 12 mois : 101,00 € / palette');
  assert.match(sp(sp(lignePrixAvant(base({ prix_moyen_avant: null })))), /prix moyen inconnu/);
});

test('B1-15 sauvegarde : le fichier des résultats (tout l\'historique) garde ses en-têtes même vide ; « Prix convenu », libellés du résultat, « Somme remboursée » à la fin', () => {
  const vide = fichierResultatsDecisions([]);
  assert.equal(vide.nom, 'resultats-negociations'); assert.ok(vide.entetes.includes('Prix convenu')); assert.ok(!vide.entetes.includes('Prix obtenu')); assert.equal(vide.entetes.at(-1), 'Somme remboursée'); assert.equal(vide.lignes.length, 0);
  const f = fichierResultatsDecisions([{ id: 'r1', decision_id: 'd1', fournisseur: 'Marchand', designation: 'Ciment', resultat: 'obtenu', prix_obtenu: 95, somme_remboursee: 50, saisi_le: '2026-12-02T10:00:00Z', saisi_par: 'gestion@exemple.fr', par_ou: 'ecran' },
    { id: 'r2', decision_id: 'd2', fournisseur: 'Marchand', designation: 'Sable', resultat: 'refuse', saisi_le: '2026-12-02T10:00:00Z', par_ou: 'ecran' }]);
  assert.equal(f.lignes.length, 2); assert.equal(f.lignes[0].length, f.entetes.length);
  assert.equal(f.lignes[0][4], 'Négociation terminée'); assert.equal(f.lignes[1][4], 'Négociation terminée (sans nouveau prix)');
  assert.equal(f.lignes[0].at(-1), 50); assert.equal(f.lignes[1].at(-1), null, 'pas de somme : colonne vide');
});

test('C2 sauvegarde des décisions : les colonnes nouvelles sont à la fin (facture d\'origine, prix de référence gardé, écart, contact) ; sans v_discussions elles restent vides, le fichier sort quand même', () => {
  const dec = { id: 'd1', decision: 'a_negocier', fournisseur: 'Marchand', designation: 'Ciment', prix_decision: 100, decide_le: '2026-12-01T09:00:00Z', decide_par: 'gestion@exemple.fr' };
  const sans = fichierDecisionsHausses([dec]);
  assert.deepEqual(sans.entetes.slice(-11), ['Facture d’origine', 'Date de la facture', 'Prix de référence gardé', 'Prix facturé sur la facture d’origine', 'Quantité', 'Écart demandé', 'Contacté le', 'Contacté par', 'Note de suivi', 'Note de suivi écrite le', 'Note de suivi écrite par']); // 053 : trois colonnes à la fin
  assert.equal(sans.lignes[0].length, sans.entetes.length); assert.deepEqual(sans.lignes[0].slice(-11), ['', '', null, null, null, null, '', '', '', '', '']);
  const avec = fichierDecisionsHausses([{ ...dec, discussion: enDiscussion({ decision_id: 'd1', facture_origine_id: 'f1', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-12-01', prix_reference_garde: 95, prix_facture_origine: 100, quantite_origine: 10, ecart_demande: 50, contacte_le: '2026-12-05T08:00:00Z', contacte_par: 'gestion@exemple.fr' }) }]);
  assert.equal(avec.lignes[0].at(-11), 'FA-1042'); assert.equal(avec.lignes[0].at(-9), 95); assert.equal(avec.lignes[0].at(-6), 50);
  assert.ok(!JSON.stringify(avec.lignes).includes('@'), 'aucune adresse e-mail dans le fichier');
});

// ------------------------------------------------------------------ Corrections de relecture de la PR 3a
test('R1 ordre des colonnes validé : Article, Fourn., Prix de réf., Prix facturé, Prix convenu, Somme remboursée, En jeu ×2, Depuis, État, Action', () => {
  assert.deepEqual(COLONNES.map((c) => c.id), ['article', 'fournisseur', 'prix_reference', 'prix_avant', 'prix_obtenu', 'somme_remboursee', 'en_jeu', 'en_jeu_moyen', 'depuis', 'etat', 'action']);
});
test('R3 sans 052 la raison de la table ne propose pas un bouton qui n\'existe pas ici', () => {
  assert.doesNotMatch(RAISONS_TABLE.pasInstalle, /accepter le nouveau prix/);
  assert.match(bulleCaseNouvelle({ manque_discussion: 'absente' }, 'x'), /pas encore installée/);
  assert.equal(bulleCaseNouvelle({ manque_discussion: 'panne' }, 'x'), RAISONS_TABLE.panne);
  assert.equal(bulleCaseNouvelle({ manque_discussion: null }, 'x'), 'x');
});
test('R9 une ligne « Terminée » née d\'un refus remplacé n\'écrit pas « refusée : le prix reste… » dans « Prix convenu » (l\'état est celui de la discussion)', () => {
  const l = discussion({ etat: 'refusee', resultat: 'refuse', prix_obtenu: null }, { etat: 'terminee' });
  assert.equal(l.etat_discussion, 'terminee');
  const o = textesPrixObtenu(l);
  assert.equal(o.montant, null);
  assert.doesNotMatch(o.raison, /le prix reste/);
  assert.equal(o.raison, 'refus remplacé par une décision plus récente');
  // et une vraie refusée garde sa phrase
  assert.match(textesPrixObtenu(discussion({ etat: 'refusee', resultat: 'refuse' }, { etat: 'refusee' })).raison, /^le prix reste/);
});
test('R10 « En discussion » en retard montre « contacté le … » ET le retard', () => {
  const l = discussion({ en_retard: true }, { etat: 'en_discussion', contacte_le: '2026-12-01T10:00:00Z' });
  const s = sousPastille(l);
  assert.equal(s.retard, true);
  assert.match(s.texte, /contacté le 01\/12/);
  assert.match(s.texte, /plus de 14 jours sans résultat/);
});
test('R11 la ligne du dernier prix met l\'unité avant la date', () => {
  assert.equal(lignePrixAvantCommune({ prix_avant: 40, date_avant: '2026-11-29', unite_prix: 'tonne', prix_moyen_avant: 38 }, 'prix moyen sur 12 mois').replace(/[\u00a0\u202f]/g, ' '), 'Dernier prix : 40,00 € / tonne le 29/11 · prix moyen sur 12 mois : 38,00 € / tonne');
});
test('R6 un mot = un sens dans l\'export : « Dernier prix facturé » (comme « Prix facturé » à l\'écran), « Prix moyen sur 12 mois », « Prix facturé sur la facture d\'origine »', () => {
  const f = fichierNegociations(jeu(), new Map(), '2026-12-07');
  for (const e of ['Dernier prix facturé', 'Date du dernier prix facturé', 'Prix moyen sur 12 mois', 'Prix facturé sur la facture d’origine']) assert.ok(f.entetes.includes(e), e);
  assert.ok(!f.entetes.some((e) => /prix avant|moyen avant/i.test(e)));
  assert.ok(!fichierResultatsDecisions([]).entetes.some((e) => /prix avant|moyen avant/i.test(e)));
  assert.ok(fichierResultatsDecisions([]).entetes.includes('Dernier prix facturé'));
});
test('R14 la sauvegarde des décisions écrit le numéro de facture comme l\'export de la table (numeroFacture)', () => {
  const dec = { id: 'd1', decision: 'a_negocier', fournisseur: 'M', designation: 'C', prix_decision: 100, decide_le: '2026-12-01T09:00:00Z', discussion: enDiscussion({ decision_id: 'd1', facture_origine_id: 'f1', facture_origine_numero: 'FA-1042' }) };
  assert.equal(fichierDecisionsHausses([dec]).lignes[0].at(-11), 'FA-1042');
  assert.equal(fichierDecisionsHausses([{ ...dec, discussion: enDiscussion({ decision_id: 'd1', facture_origine_id: 'f1', facture_origine_numero: '' }) }]).lignes[0].at(-11), 'sans numéro');
});
