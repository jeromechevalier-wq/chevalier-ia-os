// NG3 (18/12/2026) : la partie pure de l'écran de négociation d'un fournisseur (negociation-fournisseur-ecran.js). Données inventées, aucun nom réel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SEUIL_PETITE_HAUSSE, LOT_ACCEPTER_MAX, TEXTES_ECRAN, deuxChiffres, ligneChiffreCours, ligneChiffreAutres, partagerADecider, trierADecider, actionDuMoment, etapesNegociation, filArticle,
  scoreNegociation, texteGagne, libelleBouton, lotPetites, corpsAccepterHausses, libelleAccepter, confirmationAccepter, phraseRefusAccepter, textePourcent, pourcentHausse, etatArticle,
} from '../js/modules/achatscommun/negociation-fournisseur-ecran.js';
import { sommeHausse } from '../js/modules/achatscommun/hausse-an.js';

const P = (nom, montant) => ({ nom, perdu: montant === null ? { raison: 'pas de calcul' } : { montant }, etat: { article_fournisseur_id: `id-${nom}`, date_dernier: '2026-12-01', prix_dernier: 10 } });
const ns = (t) => String(t).replace(/[\u202f\u00a0]/g, ' ');
const jour = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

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

test('NG-5 le tri : Perdu / an décroissant, égalité par nom, sans calcul en bas ; petites = moins de 50 € (49,99 petite, 50 grosse)', () => {
  const l = [P('Zeta', 40), P('Alpha', 40), P('Gros', 600), P('Sans', null), P('Limite', 50), P('Presque', 49.99)];
  assert.deepEqual(trierADecider(l).map((x) => x.nom), ['Gros', 'Limite', 'Presque', 'Alpha', 'Zeta', 'Sans']);
  const p = partagerADecider(l);
  assert.equal(SEUIL_PETITE_HAUSSE, 50);
  assert.deepEqual(p.listePetites.map((x) => x.nom).sort(), ['Alpha', 'Presque', 'Zeta']);
  assert.equal(p.grosses, 2); assert.equal(p.sans, 1); assert.equal(p.principal.at(-1).nom, 'Sans');
  assert.equal(Math.round(p.totalPetites * 100) / 100, 129.99);
});

test('NG-6 « À faire maintenant » : relancer > décider > contacter > noter sa réponse > rien', () => {
  const art = (o) => ({ nom: 'Ciment', contacte: true, aRelancer: false, jours: 5, nouvelleJours: 3, relanceLe: jour(4), ...o });
  const decider = partagerADecider([P('Gros', 600), P('Petit', 20)]);
  assert.equal(actionDuMoment({ articles: [art({ aRelancer: true, nouvelleJours: 9 })], decider }).cle, 'relancer');
  assert.equal(actionDuMoment({ articles: [art()], decider }).cle, 'decider');
  assert.equal(actionDuMoment({ articles: [art({ contacte: false })], decider: partagerADecider([]) }).cle, 'contacter');
  assert.equal(actionDuMoment({ articles: [art()], decider: partagerADecider([]) }).cle, 'noter');
  assert.equal(actionDuMoment({ articles: [], decider: partagerADecider([]) }).cle, 'rien');
  assert.equal(actionDuMoment({ articles: [art({ aRelancer: null })], decider: partagerADecider([]) }).cle, 'noter', 'journal illisible : jamais « relance »');
  assert.equal(actionDuMoment({ articles: [], decider: null }).cle, 'inconnu', 'statuts non lus : on ne dit pas « rien à faire »');
});

test('NG-7 la barre des 4 étapes : une seule jaune, des mots pour le lecteur d’écran', () => {
  const decider = partagerADecider([P('Gros', 600)]);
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

test('NG-15 « Accepter les N » : lot de 25 au plus, corps de la porte, phrases, refus avec le nom de l’article', () => {
  assert.equal(LOT_ACCEPTER_MAX, 25);
  const trente = Array.from({ length: 30 }, (_, i) => P(`P${i}`, 10));
  const { lot, reste } = lotPetites(trente);
  assert.equal(lot.length, 25); assert.equal(reste, 5);
  assert.equal(libelleAccepter(25, 5), 'Accepter les 25 premières'); assert.equal(libelleAccepter(6), 'Accepter les 6'); assert.equal(libelleAccepter(1), 'Accepter la hausse');
  assert.deepEqual(corpsAccepterHausses([P('A', 5)]), { hausses: [{ article_fournisseur_id: 'id-A', date_prix_dernier: '2026-12-01', prix_dernier: 10 }] });
  const c = confirmationAccepter(6, 220); assert.doesNotMatch(c.texte + c.titre, /Annuler/); assert.match(ns(c.texte), /220 €/);
  const noms = new Map([['id-A', 'Ciment 35 kg']]);
  assert.equal(phraseRefusAccepter({ code: 'prix_change', detail: { article_fournisseur_id: 'id-A' } }, noms), 'Le prix de « Ciment 35 kg » a changé depuis l’affichage : relis-le.');
  assert.equal(phraseRefusAccepter({ code: 'prix_change', message: 'Phrase de la porte.', detail: { article_fournisseur_id: 'inconnu' } }, noms), 'Phrase de la porte.');
});

test('NG-11 pourcentage : rouge dès 5 % (la règle de Prix et hausses)', () => {
  assert.equal(textePourcent(pourcentHausse(100, 112)).texte, '+12 %'); assert.equal(textePourcent(pourcentHausse(100, 112)).fort, true);
  assert.equal(textePourcent(pourcentHausse(100, 104)).fort, false);
  assert.equal(textePourcent(pourcentHausse(null, 112)), null);
});

test('NG-16 l’état d’un article : contacté vient de la décision, la relance à (dernière nouvelle + 7 jours)', () => {
  const maintenant = new Date();
  const x = { id: 'd1', articleId: 'a1', nom: 'Ciment', d: { etat: 'en_discussion' }, aRelancer: false, inactivite: { le: jour(-3), jours: 3 } };
  const e = etatArticle(x, { evenements: [{ type: 'contact', ecrit_le: `${jour(-5)}T10:00:00Z` }], maintenant });
  assert.equal(e.contacte, true); assert.equal(e.jours, 5); assert.equal(e.relanceLe, jour(4));
  assert.equal(etatArticle({ ...x, d: { etat: 'a_negocier' } }, { maintenant }).contacte, false);
});

test('NG-17 mots interdits : « refusé », « Terminer », « CRM » absents des textes de l’écran ; « perdu » seulement dans « Perdu / an » et « triées par euros perdus »', () => {
  const tout = JSON.stringify(Object.entries(TEXTES_ECRAN).filter(([, v]) => typeof v === 'string').map(([k, v]) => (k === 'colPerdu' || k === 'triADecider' ? '' : v)));
  assert.doesNotMatch(tout, /refus[eé]|Terminer|CRM|perdu/i);
  assert.equal(TEXTES_ECRAN.colPerdu, 'Perdu / an');
  assert.doesNotMatch(readFileSync(new URL('../js/modules/achatscommun/negociation-fournisseur-ecran.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''), /\bprénom\b/i);
});
