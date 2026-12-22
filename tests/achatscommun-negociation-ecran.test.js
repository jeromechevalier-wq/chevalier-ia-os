// NG3 (18/12/2026) : la partie pure de l'écran de négociation d'un fournisseur (negociation-fournisseur-ecran.js). Données inventées, aucun nom réel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TEXTES_ECRAN, deuxChiffres, ligneChiffreCours, ligneChiffreAutres, resumerADecider, trierADecider, actionDuMoment, etapesNegociation, filArticle,
  scoreNegociation, texteGagne, libelleBouton, textePourcent, pourcentHausse, etatArticle,
  TEXTES_CARTE_FICHE, resumeCarteFiche,
} from '../js/modules/achatscommun/negociation-fournisseur-ecran.js';
import { sommeHausse } from '../js/modules/achatscommun/hausse-an.js';
import { jourParis } from '../js/modules/achatscommun/qui-quand.js';

const P = (nom, montant) => ({ nom, perdu: montant === null ? { raison: 'pas de calcul' } : { montant }, etat: { article_fournisseur_id: `id-${nom}`, date_dernier: '2026-12-01', prix_dernier: 10 } });
const ns = (t) => String(t).replace(/[\u202f\u00a0]/g, ' ');
// « Aujourd'hui + n jours » en jour de PARIS, comme l'écran (jourParis) : avant le 22/12/2026, le jour était pris en UTC et les tests
// rendaient un jour de trop entre minuit et 1 h (2 h l'été), heure de Paris. `base` permet de fixer l'horloge.
const jour = (n, base = new Date()) => { const d = new Date(`${jourParis(base.toISOString())}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('NG-3 les deux chiffres se partagent l’ancien total : la somme des deux est la somme des statuts en cours', () => {
  const prix = (a, b) => ({ nb_dates: 2, prix_premier: a, prix_avant: a, prix_dernier: b }); // 132 : « Hausse sur un an » part du prix d'avant
  const details = { negos: [], moisCouverts: 12, prix: new Map([['a', prix(100, 112)], ['b', prix(10, 11)], ['c', prix(50, 55)], ['d', prix(20, 21)]]), quantites: new Map([['a', 100], ['b', 100], ['c', 100], ['d', 100]]) };
  const statuts = { a_negocier: [{ id: 'a' }], en_negociation: [{ id: 'b' }], a_decider: [{ id: 'c' }, { id: 'd' }] };
  const c = deuxChiffres({ statuts, details });
  assert.equal(c.lu, true);
  assert.equal(c.enCours.nb, 2);
  assert.equal(c.aDecider.nb, 2);
  const tout = sommeHausse([['a_negocier', 'a'], ['en_negociation', 'b'], ['a_decider', 'c'], ['a_decider', 'd']].map(([statut, id]) => ({ statut, id })), details);
  assert.equal(c.enCours.total, 1300);
  assert.equal(c.aDecider.total, 600);
  assert.equal((c.enCours.total ?? 0) + (c.aDecider.total ?? 0), tout.total ?? 0);
  assert.equal(deuxChiffres({ statuts: null }).lu, false, 'statuts non lus : dit, pas de zéro inventé');
});

test('NG-4 les lignes grises sous les chiffres', () => {
  assert.equal(ligneChiffreCours([]), 'aucun article en négociation');
  assert.equal(ligneChiffreCours([{ contacte: true, jours: 5 }]), '1 article · contacté il y a 5 jours');
  assert.equal(ligneChiffreCours([{ contacte: false }]), '1 article · pas encore contacté');
  assert.equal(ligneChiffreCours([{ contacte: true, aRelancer: true }, { contacte: true, aRelancer: false }, { contacte: false }]), '3 articles · 2 contactés · 1 à relancer');
  assert.equal(ligneChiffreAutres(11), '11 hausses à décider');
  assert.equal(ligneChiffreAutres(1), '1 hausse à décider');
  assert.equal(ligneChiffreAutres(0), 'aucune hausse à décider');
});

test('NG-5 le tri : toutes les hausses ensemble, Perdu / an décroissant, égalité par nom, sans calcul en bas ; aucune part « petites » (22/12/2026)', () => {
  const l = [P('Zeta', 40), P('Alpha', 40), P('Gros', 600), P('Sans', null), P('Limite', 50), P('Presque', 49.99)];
  const ordre = ['Gros', 'Limite', 'Presque', 'Alpha', 'Zeta', 'Sans'];
  assert.deepEqual(trierADecider(l).map((x) => x.nom), ordre);
  const p = resumerADecider(l);
  assert.deepEqual(p.lignes.map((x) => x.nom), ordre);
  assert.deepEqual(Object.keys(p).sort(), ['lignes', 'nb', 'sans', 'total']);
  assert.equal(p.nb, 6); assert.equal(p.sans, 1);
  assert.equal(Math.round(p.total * 100) / 100, 779.99);
  assert.deepEqual(resumerADecider([]), { nb: 0, sans: 0, lignes: [], total: 0 });
});

test('NG-6 « À faire maintenant » : relancer > décider > contacter > noter sa réponse > rien', () => {
  const art = (o) => ({ nom: 'Ciment', contacte: true, aRelancer: false, jours: 5, nouvelleJours: 3, relanceLe: jour(4), ...o });
  const decider = resumerADecider([P('Gros', 600), P('Petit', 20)]);
  assert.equal(actionDuMoment({ articles: [art({ aRelancer: true, nouvelleJours: 9 })], decider }).cle, 'relancer');
  assert.equal(actionDuMoment({ articles: [art()], decider }).cle, 'decider');
  assert.equal(actionDuMoment({ articles: [art({ contacte: false })], decider: resumerADecider([]) }).cle, 'contacter');
  assert.equal(actionDuMoment({ articles: [art()], decider: resumerADecider([]) }).cle, 'noter');
  assert.equal(actionDuMoment({ articles: [], decider: resumerADecider([]) }).cle, 'rien');
  assert.equal(actionDuMoment({ articles: [art({ aRelancer: null })], decider: resumerADecider([]) }).cle, 'noter', 'journal illisible : jamais « relance »');
  assert.equal(actionDuMoment({ articles: [], decider: null }).cle, 'inconnu', 'statuts non lus : on ne dit pas « rien à faire »');
});

test('NG-7 la barre des 4 étapes : une seule jaune, des mots pour le lecteur d’écran', () => {
  const decider = resumerADecider([P('Gros', 600)]);
  const action = actionDuMoment({ articles: [], decider });
  const e = etapesNegociation({ articles: [], decider, gagne: { lu: true, valeur: 0, vide: true }, action });
  assert.equal(e.length, 4);
  assert.deepEqual(e.map((x) => x.etat), ['jaune', 'gris', 'gris', 'gris']);
  assert.equal(e[0].mot, 'à faire');
  assert.equal(e[0].ligne, '1 hausse');
  assert.equal(ns(e[3].ligne), '0 € / an');
  const sans = etapesNegociation({ articles: [], decider: null, gagne: { lu: false, valeur: null }, action: { etape: null } });
  assert.ok(sans[0].manque && sans[3].manque, 'une donnée non lue dit pourquoi');
});

test('NG-8 le fil : une ligne par événement, même jour et même type fusionnés, relance à +7 jours, ligne du jour', () => {
  const a = { contacte: true, jours: 5, aRelancer: false, relanceLe: jour(2) };
  const fil = filArticle({ a, decideLe: `${jour(-9)}T10:00:00Z`, facture: { id: 'f1', numero: '123' }, evenements: [
    { type: 'contact', ecrit_le: `${jour(-5)}T10:00:00Z` }, { type: 'contact', ecrit_le: `${jour(-5)}T14:00:00Z` }, { type: 'suivi', ecrit_le: `${jour(-3)}T10:00:00Z`, texte: 'Il rappelle' }] });
  const types = fil.lignes.map((l) => l.type);
  assert.equal(types.filter((t) => t === 'contact').length, 1, 'deux contacts le même jour : une ligne');
  assert.ok(types.includes('note') && types.includes('hausse') && types.includes('mise'));
  assert.equal(types.at(-1), 'aujourdhui');
  assert.equal(fil.lignes.at(-1).quand, 'auj.');
  const longue = filArticle({ a: { contacte: true, jours: 12, aRelancer: true }, decideLe: jour(-12), evenements: [{ type: 'contact', ecrit_le: `${jour(-12)}T10:00:00Z` }] });
  assert.ok(longue.lignes.some((l) => l.type === 'relance' && l.texte.includes('à relancer')));
  const nonLu = filArticle({ a: { contacte: null }, decideLe: jour(-2), evenements: null });
  assert.ok(nonLu.lignes.at(-1).parts.some((p) => p.manque), 'journal non lu : « – ⓘ », pas de ligne inventée');
  const beaucoup = filArticle({ a, decideLe: jour(-30), evenements: Array.from({ length: 8 }, (_, i) => ({ type: 'suivi', ecrit_le: `${jour(-28 + i * 3)}T10:00:00Z`, texte: `n${i}` })) });
  assert.equal(beaucoup.visibles.length, 6); assert.ok(beaucoup.anciennes.length > 0);
});

test('NG-9 le score : (il voulait − tu obtiens) × quantité, jamais négatif, jamais bloquant', () => {
  const s = scoreNegociation({ avant: 100, voulait: 112, tape: 104, quantite: { q: 110 } });
  assert.equal(s.gagne, 880); assert.equal(ns(texteGagne(s)), '≈ 880 € gagnés par an');
  const plus = scoreNegociation({ avant: 100, voulait: 112, tape: 120, quantite: { q: 110 } });
  assert.equal(plus.gagne, 0); assert.equal(plus.pasPlusBas, true); assert.equal(texteGagne(plus), '0 € gagné par an');
  const sansQ = scoreNegociation({ avant: 100, voulait: 112, tape: 104, quantite: { raison: 'Pas d’achat sur la période' } });
  assert.equal(sansQ.gagne, null); assert.equal(texteGagne(sansQ), null); assert.match(sansQ.raisonGagne, /Pas d’achat/);
});

test('NG-10 le bouton de la note', () => {
  const r = [{ id: 1, nom: 'A' }, { id: 2, nom: 'B' }];
  assert.equal(libelleBouton(r, new Map()), 'Enregistrer');
  assert.match(libelleBouton(r, new Map([[1, '104']])), /^Fermer la négociation à 104,00/);
  assert.equal(libelleBouton(r, new Map([[1, '104'], [2, '5']])), 'Enregistrer et fermer 2 négociations');
});

test('NG-15 « À faire maintenant » compte toutes les hausses ensemble, jamais « petite » ni « grosse » (22/12/2026)', () => {
  const dire = (...montants) => { const a = actionDuMoment({ articles: [], decider: resumerADecider(montants.map((m, i) => P(`P${i}`, m))) }); return [a.phrase, ns(a.ligne)]; };
  assert.deepEqual(dire(600, 20), ['À faire maintenant : décide les 2 hausses', 'Elles font 620 € par an en tout. Ensuite, un seul appel pour tout.']);
  assert.deepEqual(dire(20), ['À faire maintenant : décide la hausse', 'Elle fait 20 € par an. Ensuite, un seul appel pour tout.']);
  assert.deepEqual(dire(600, 20, null), ['À faire maintenant : décide les 3 hausses', 'Elles font 620 € par an en tout (1 sans montant calculé). Ensuite, un seul appel pour tout.']);
  assert.deepEqual(dire(null, null), ['À faire maintenant : décide les 2 hausses', 'Aucun montant n’a pu être calculé pour ces hausses.']);
  assert.deepEqual(dire(null), ['À faire maintenant : décide la hausse', 'Aucun montant n’a pu être calculé pour cette hausse.']);
  for (const fichier of ['negociation-fournisseur-ecran.js', 'negociation-fournisseur-simple-vue.js']) {
    const code = readFileSync(new URL(`../js/modules/achatscommun/${fichier}`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /accepter-les-n|nf-petites|accepterHausses|petite hausse|grosses? hausses?/, fichier);
  }
});

test('NG-11 pourcentage : rouge dès 5 % (la règle de Prix et hausses)', () => {
  assert.equal(textePourcent(pourcentHausse(100, 112)).texte, '+12 %'); assert.equal(textePourcent(pourcentHausse(100, 112)).fort, true);
  assert.equal(textePourcent(pourcentHausse(100, 104)).fort, false);
  assert.equal(textePourcent(pourcentHausse(null, 112)), null);
});

test('NG-16 l’état d’un article : contacté vient de la décision, la relance à (dernière nouvelle + 7 jours)', () => {
  const maintenant = new Date();
  const x = { id: 'd1', articleId: 'a1', nom: 'Ciment', d: { etat: 'en_discussion' }, aRelancer: false, inactivite: { le: jour(-3, maintenant), jours: 3 } };
  const e = etatArticle(x, { evenements: [{ type: 'contact', ecrit_le: `${jour(-5, maintenant)}T10:00:00Z` }], maintenant });
  assert.equal(e.contacte, true); assert.equal(e.jours, 5); assert.equal(e.relanceLe, jour(4, maintenant));
  assert.equal(etatArticle({ ...x, d: { etat: 'a_negocier' } }, { maintenant }).contacte, false);
});

test('NG-16b horloge fixée juste après minuit à Paris (22/12 à 00 h 14, encore le 21/12 en UTC) : les jours se comptent en jours de Paris', () => {
  const maintenant = new Date('2026-12-21T23:14:00Z');
  const x = { id: 'd1', articleId: 'a1', nom: 'Ciment', d: { etat: 'en_discussion' }, aRelancer: false, inactivite: { le: '2026-12-19', jours: 3 } };
  const e = etatArticle(x, { evenements: [{ type: 'contact', ecrit_le: '2026-12-17T10:00:00Z' }], maintenant });
  assert.equal(e.contactJour, '2026-12-17'); assert.equal(e.jours, 5); assert.equal(e.relanceLe, '2026-12-26');
  assert.equal(jour(0, maintenant), '2026-12-22');
  // Passage d'année : contact le 29/12, horloge au 01/01/2027 à 00 h 30 de Paris (31/12 en UTC) : 3 jours.
  const an = etatArticle({ ...x, inactivite: { le: '2026-12-29', jours: 3 } }, { evenements: [{ type: 'contact', ecrit_le: '2026-12-29T09:00:00Z' }], maintenant: new Date('2026-12-31T23:30:00Z') });
  assert.equal(an.jours, 3); assert.equal(an.relanceLe, '2027-01-05');
});

test('NG-17 mots interdits : « refusé », « Terminer », « CRM » absents des textes de l’écran ; « perdu » seulement dans « Perdu / an » et « triées par euros perdus »', () => {
  const tout = JSON.stringify(Object.entries(TEXTES_ECRAN).filter(([, v]) => typeof v === 'string').map(([k, v]) => (k === 'colPerdu' || k === 'triADecider' ? '' : v)));
  assert.doesNotMatch(tout, /refus[eé]|Terminer|CRM|perdu/i);
  assert.equal(TEXTES_ECRAN.colPerdu, 'Perdu / an');
  assert.doesNotMatch(readFileSync(new URL('../js/modules/achatscommun/negociation-fournisseur-ecran.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''), /\bprénom\b/i);
});

// ------------------------------------------------------------------ 20/12/2026 : la carte « Négociations » de la fiche d'un fournisseur (critères 40-x)
const chiffresCarte = (enCours, aDecider) => ({ lu: true, enCours, aDecider });
const somme = (nb, total, plus = {}) => ({ nb, total, raisons: [], sansCalcul: 0, ...plus });

test('40-1 la carte résume en une ligne : « 3 en cours · 3 hausses à décider · 3 494 € / an en jeu » ; le montant est la somme des deux chiffres de l’écran Négociations', () => {
  const r = resumeCarteFiche({ nbEnCours: 3, chiffres: chiffresCarte(somme(3, 2000), somme(3, 1494)) });
  assert.equal(r.rien, false);
  assert.deepEqual(r.parties, ['3 en cours', '3 hausses à décider']);
  assert.equal(ns(r.enJeu.texte), '3 494 € / an en jeu');
  assert.equal(r.enJeu.manque, null);
  assert.equal(r.enJeu.bulle, null);
  assert.equal(TEXTES_CARTE_FICHE.titre, 'Négociations');
  assert.equal(TEXTES_CARTE_FICHE.lien, 'Ouvrir les négociations de ce fournisseur →');
});
test('40-1b le compte « en cours » et le montant viennent de la MÊME source (chiffres.enCours.nb) : un nombre reçu à part ne le contredit pas ; « aucune » seulement à 0', () => {
  const r = resumeCarteFiche({ nbEnCours: 5, chiffres: chiffresCarte(somme(2, 800), somme(0, 0)) });
  assert.deepEqual(r.parties, ['2 en cours']);
  assert.equal(ns(r.enJeu.texte), '800 € / an en jeu');
  assert.equal(resumeCarteFiche({ nbEnCours: 4, chiffres: chiffresCarte(somme(0, 0), somme(0, 0)) }).rien, true);
  assert.equal(resumeCarteFiche({ nbEnCours: 0, chiffres: chiffresCarte(somme(1, 100), somme(0, 0)) }).rien, false);
});
test('40-1 une partie à zéro n’est pas écrite ; « 1 hausse » au singulier', () => {
  assert.deepEqual(resumeCarteFiche({ nbEnCours: 0, chiffres: chiffresCarte(somme(0, null), somme(1, 120)) }).parties, ['1 hausse à décider']);
  assert.deepEqual(resumeCarteFiche({ nbEnCours: 2, chiffres: chiffresCarte(somme(2, 300), somme(0, null)) }).parties, ['2 en cours']);
});
test('40-3 ni négociation ni hausse à décider : « Aucune négociation en cours » (et seulement quand les statuts ont été lus)', () => {
  const r = resumeCarteFiche({ nbEnCours: 0, chiffres: chiffresCarte(somme(0, null), somme(0, null)) });
  assert.equal(r.rien, true);
  assert.deepEqual(r.parties, []);
  assert.equal(TEXTES_CARTE_FICHE.aucune, 'Aucune négociation en cours');
  const sansStatuts = resumeCarteFiche({ nbEnCours: 0, chiffres: { lu: false } }); // statuts illisibles : la carte n'est pas « vide », elle dit ce qu'elle sait et « – ⓘ » pour le reste
  assert.equal(sansStatuts.rien, false);
  assert.deepEqual(sansStatuts.parties, ['Aucune négociation en cours']);
  assert.equal(sansStatuts.aDeciderManque, TEXTES_ECRAN.statutsNonLus);
});
test('40-4 donnée manquante : statuts illisibles = « – ⓘ » sur les hausses à décider ; montant incalculable = « – ⓘ » avec la raison ; calcul partiel = bulle', () => {
  const nonLu = resumeCarteFiche({ nbEnCours: 2, chiffres: { lu: false } });
  assert.deepEqual(nonLu.parties, ['2 en cours']);
  assert.equal(nonLu.aDeciderManque, TEXTES_ECRAN.statutsNonLus);
  assert.equal(nonLu.enJeu, null);
  const sansMontant = resumeCarteFiche({ nbEnCours: 1, chiffres: chiffresCarte(somme(1, null, { raisons: ['moins de 3 mois d’achats'] }), somme(0, null)) });
  assert.equal(sansMontant.enJeu.texte, null);
  assert.equal(sansMontant.enJeu.manque, 'moins de 3 mois d’achats.');
  const partiel = resumeCarteFiche({ nbEnCours: 1, chiffres: chiffresCarte(somme(1, 100), somme(2, null, { raisons: ['quantité inconnue'] })) });
  assert.equal(ns(partiel.enJeu.texte), '100 € / an en jeu');
  assert.equal(partiel.enJeu.bulle, '2 articles sans calcul : quantité inconnue.');
});
test('40-5 la carte et son lien : même lecture que le cadre, lien vers `liste/negociations/<id>`, aucun geste dans la fiche ; le cadre complet vit dans l’écran Négociations du fournisseur', () => {
  const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const vue = lire('js/modules/achatscommun/negociation-fournisseur-vue.js');
  assert.match(vue, /export function creerCarteNegociations\(/);
  assert.match(vue, /adresseNegociationsFournisseur\(/);
  assert.match(lire('js/modules/achatscommun/onglet-fournisseur-liens.js'), /adresseNegociationsFournisseur = \(fournisseurId\) => `achatsfournisseurs\/liste\/negociations\/\$\{encoder\(fournisseurId\)\}`/);
  const fiche = lire('js/modules/achatscommun/fiche-fournisseur.js');
  assert.match(fiche, /creerCadreNegociation\(\{ fournisseurId: id, lire: d\.lireNegociation, vivant, forme: 'carte' \}\)/);
  assert.doesNotMatch(fiche, /gestesNegociation/); // plus aucun geste de négociation dans la fiche
  const ecran = lire('js/modules/achatsfournisseurs/ecran.js');
  assert.match(ecran, /creerCadreNegociation\(\{ fournisseurId: id, lire: d\.lireNegociation, gestes: d\.gestesNegociation \?\? null/); // contacter, décider, noter : dans l'écran Négociations
  assert.match(lire('js/modules/achatsfournisseurs/ecrans.js'), /if \(fiche && !negociation && poste\?\.ouvrirOnglet && ongletsPossibles\(\)\)/);
});
test('40-6 plus de case « Fournisseur de test » dans la fiche ni de phrase qui y renvoie ; l’étiquette [TEST] reste', () => {
  const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const fiche = lire('js/modules/achatscommun/fiche-fournisseur.js');
  assert.doesNotMatch(fiche, /cocherEssai|LIBELLE_CASE_ESSAI|case-essai|ouvrirMenu|menu-fiche/);
  assert.match(fiche, /etiquetteTest\(\)/);
  assert.doesNotMatch(lire('js/modules/achatsfactures/ecran.js'), /décoche « Fournisseur de test »/);
});
