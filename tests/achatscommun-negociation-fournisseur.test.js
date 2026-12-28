// Négociation des hausses, partie 1, PR B2 (01/12/2026) : la LOGIQUE PURE du cadre « À négocier chez ce fournisseur » (B4), des quatre ⓘ (B5), de la fiche d'appel (B6) et de la case
// « Économies obtenues » du Dirigeant (B7), plus la lecture (faux client, sans Firebase). Chiffres des dessins v2 validés par Jérôme (diapos 3 à 6) : 700 € et 220 € à négocier, 1 200 € et 720 € obtenus.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enLigne, modeleFournisseur, bullesSurcout, bullesEconomies, modeleDirigeant, legendeLettres, phraseLegende, phraseNegociees, montantTexte, sommeCentimes, TEXTES, jourParis, modeleTerminees } from '../js/modules/achatscommun/negociation-fournisseur.js';
import { depenseAutre } from '../js/modules/achatscommun/negociation-fournisseur-contact.js';
import { phraseResultat, contexteResultat } from '../js/modules/achatscommun/a-negocier.js';
import { lettresFournisseurs } from '../js/modules/achatscommun/lettres.js';
import { lireNegociationFournisseur, lireNegociationsEspace, lireLettresFournisseurs } from '../js/modules/achatscommun/negociation-fournisseur-donnees.js';
import { poserPeriodeAchats } from '../js/modules/achatscommun/periode.js';

const esp = (s) => String(s).replace(/[  ]/g, ' ');
const NOM_A = 'Établissements Marchand Matériaux du Sud';
const NOM_B = 'Comptoir Provençal des Matériaux de Construction';
const NOM_C = 'Négoce Durance Bois, Béton et Agrégats';
const NOM_D = 'Société Alpine d’Aciers et Treillis Soudés';

const brute = (o) => ({ decision_id: 'd1', article_fournisseur_id: 'art-1', fournisseur_id: 'f-a', fournisseur: NOM_A, etat: 'a_negocier', depuis: '2026-12-01', en_retard: false, reference_decision_id: 'ref-1', ...o });
const PARPAING = brute({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20', reference_fournisseur: 'PAR20', unite_prix: 'palette', prix_avant: '108', date_avant: '2026-11-20', prix_moyen_avant: '103',
  mois_couverts: '12', quantite_periode: '50', quantite_an: '50', surcout_an: '300', surcout_an_moyen: '100', en_jeu_an: '300', en_jeu_an_moyen: '100', reference_decision_id: 'ref-1' });
const SABLE = brute({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', reference_fournisseur: 'SAB04', unite_prix: 'tonne', prix_avant: '106', date_avant: '2026-11-22', prix_moyen_avant: '102',
  mois_couverts: '12', quantite_periode: '80', quantite_an: '80', surcout_an: '400', surcout_an_moyen: '120', en_jeu_an: '400', en_jeu_an_moyen: '120', reference_decision_id: 'ref-2' });
const CIMENT = brute({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', etat: 'negociee', depuis: '2026-11-18', prix_avant: '105', date_avant: '2026-11-18',
  prix_moyen_avant: '101', prix_obtenu: '95', saisi_le: '2026-12-02T09:00:00Z', quantite_periode: '120', mois_couverts: '12', quantite_an: '120', economies_an: '1200', economies_an_moyen: '720', resultat: 'obtenu' });
const TRELLIS = brute({ decision_id: 'd-tre', article_fournisseur_id: 'art-tre', fournisseur_id: 'f-d', fournisseur: NOM_D, designation: 'Treillis soudé ST25', reference_fournisseur: 'TRE25', unite_prix: 'panneau', etat: 'negociee', depuis: '2026-11-20',
  prix_avant: '103', date_avant: '2026-11-19', prix_moyen_avant: '100', prix_obtenu: '98', saisi_le: '2026-12-02T10:00:00Z', quantite_periode: '100', mois_couverts: '12', quantite_an: '100', economies_an: '500', economies_an_moyen: '200', resultat: 'obtenu' });

const calcul = (o) => ({ mois_couverts: '12', ...o });
const CALCULS = new Map([
  ['art-par', calcul({ article_fournisseur_id: 'art-par', article_reference_id: 'g1', fournisseur_id: 'f-a', fournisseur: NOM_A, quantite_periode: '50', article_moins_cher_id: 'art-parB', fournisseur_moins_cher: NOM_B, prix_dernier: '108', prix_moins_cher: '102',
    ecart_unitaire: '6', surcout_an: '300', prix_moyen: '103', article_moins_cher_moyen_id: 'art-parB', fournisseur_moins_cher_moyen: NOM_B, prix_moyen_moins_cher: '101', ecart_unitaire_moyen: '2', surcout_an_moyen: '100', unite: 'palette' })],
  ['art-sab', calcul({ article_fournisseur_id: 'art-sab', article_reference_id: 'g2', fournisseur_id: 'f-a', fournisseur: NOM_A, quantite_periode: '80', article_moins_cher_id: 'art-sabB', fournisseur_moins_cher: NOM_B, prix_dernier: '106', prix_moins_cher: '101',
    ecart_unitaire: '5', surcout_an: '400', prix_moyen: '102', article_moins_cher_moyen_id: 'art-sabC', fournisseur_moins_cher_moyen: NOM_C, prix_moyen_moins_cher: '100.5', ecart_unitaire_moyen: '1.5', surcout_an_moyen: '120', unite: 'tonne' })],
]);
const FACTURES = [
  { fournisseur_id: 'f-a', fournisseur: NOM_A, date_ref: '2026-11-27', montant_ht: '38400' }, { fournisseur_id: 'f-b', fournisseur: NOM_B, date_ref: '2026-11-20', montant_ht: '21700' },
  { fournisseur_id: 'f-c', fournisseur: NOM_C, date_ref: '2026-11-10', montant_ht: '9800' }, { fournisseur_id: 'f-d', fournisseur: NOM_D, date_ref: '2026-11-12', montant_ht: '5000' },
];
const FENETRE = { du: '2025-12-01', au: '2026-12-01' };
const LETTRES = lettresFournisseurs(FACTURES, FENETRE, []);
const TOTAUX_A = { fournisseur_id: 'f-a', nb_a_negocier: '2', surcout_a_negocier_an: '700', surcout_a_negocier_an_moyen: '220', nb_negociees: '1', economies_an: '1200', economies_an_moyen: '720' };
const lignesA = [PARPAING, SABLE, CIMENT].map(enLigne);
const modeleA = () => modeleFournisseur({ fournisseurId: 'f-a', lignes: lignesA, totaux: TOTAUX_A, calculs: CALCULS, lettres: LETTRES });

describe('B4 : le cadre « À négocier chez ce fournisseur »', () => {
  test('F13 un autre fournisseur sans identifiant : sa dépense est « non lue », jamais « aucune dépense »', () => {
    const calculs = new Map([['art-par', { ...CALCULS.get('art-par'), fournisseur_moins_cher: 'Fournisseur sans fiche', fournisseur_moins_cher_moyen: 'Fournisseur sans fiche' }]]);
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING)], calculs, lettres: LETTRES });
    assert.equal(m.autres.length, 1);
    assert.equal(m.autres[0].nonLue, true);
    assert.equal(depenseAutre(m.autres[0], m), 'dépense non lue');
  });
  test('B4-1 les deux montants du cadre viennent de la base (≈ 700 € au dernier prix, ≈ 220 € au prix moyen sur 12 mois) et sont les mêmes que dans Prix et hausses', () => {
    const m = modeleA();
    assert.equal(esp(m.surcout.dernier), '≈ 700 €');
    assert.equal(esp(m.surcout.moyen), '≈ 220 €');
    assert.equal(m.nbANegocier, 2);
    assert.equal(m.mois, 12);
  });
  test('B4-2 une ligne par article à négocier, rangées par désignation, avec dernier prix daté, prix moyen, moins cher ailleurs (nom) et les deux surcoûts', () => {
    const m = modeleA();
    assert.deepEqual(m.aNegocier.map((r) => r.nom), ['Parpaing creux 20', 'Sable 0/4']);
    const p = m.aNegocier[0];
    assert.equal(esp(p.dernier.prix), '108,00 €');
    assert.equal(p.dernier.quand, 'le 20/11');
    assert.equal(esp(p.moyen.prix), '103,00 €');
    assert.equal(esp(p.moinsCher.dernier.texte), `102,00 € chez ${NOM_B}`, 'plus de lettre dans le cadre d’un fournisseur : son nom');
    assert.equal(esp(p.moinsCher.moyen.texte), `101,00 € chez ${NOM_B}`);
    assert.equal(esp(p.surcout.dernier.montant), '≈ 300 €');
    assert.equal(esp(p.surcout.moyen.montant), '≈ 100 €');
    assert.equal(p.depuis, 'depuis le 01/12', 'l’état est dans la pastille, la date seule ici');
    const s = m.aNegocier[1];
    assert.equal(esp(s.moinsCher.moyen.texte), `100,50 € chez ${NOM_C}`, 'au prix moyen, le moins cher du sable est un autre fournisseur');
  });
  test('B4-3 la légende garde les fournisseurs du cadre, classés par dépense : A = ce fournisseur, puis B et C', () => {
    const m = modeleA();
    assert.deepEqual(m.legende.map((e) => e.lettre), ['A', 'B', 'C']);
    assert.equal(m.legende[0].ceFournisseur, true);
    assert.equal(esp(m.legende[0].depense), '38 400 € HT');
    assert.equal(esp(m.legende[1].depense), '21 700 € HT');
    assert.ok(phraseLegende(m.legende).startsWith(`A = ${NOM_A} (ce fournisseur) · B = ${NOM_B}`));
  });
  test('B4-4 « Économies obtenues chez ce fournisseur » : deux montants de la base et la phrase des articles négociés', () => {
    const m = modeleA();
    assert.equal(esp(m.economies.dernier), '≈ 1 200 €');
    assert.equal(esp(m.economies.moyen), '≈ 720 €');
    assert.equal(esp(phraseNegociees(m)), '1 article négocié : Ciment CEM II 35 kg, 105,00 € → 95,00 € le 02/12.');
  });
  test('B4-5 donnée manquante dite : un article sans prix moyen, un article sans le calcul, une vue des calculs illisible', () => {
    const sansMoyen = enLigne({ ...SABLE, prix_moyen_avant: null, surcout_an_moyen: null, en_jeu_an_moyen: null });
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING), sansMoyen], totaux: null, calculs: new Map([['art-par', CALCULS.get('art-par')]]), lettres: LETTRES });
    const sable = m.aNegocier.find((r) => r.nom === 'Sable 0/4');
    assert.equal(sable.moyen.prix, null);
    assert.equal(sable.moyen.manque, 'prix moyen inconnu');
    assert.equal(sable.surcout.moyen.montant, null);
    assert.ok(sable.surcout.moyen.raison, 'le surcoût au prix moyen dit pourquoi il manque');
    assert.equal(sable.moinsCher.dernier.texte, TEXTES.aucunMoinsCher, 'sans ligne de calcul, le moins cher ne se trompe pas');
    assert.equal(esp(m.surcout.dernier), '≈ 700 €', 'sans les totaux de la base, la somme des lignes les remplace');
    const illisible = modeleFournisseur({ fournisseurId: 'f-a', lignes: lignesA, totaux: TOTAUX_A, calculs: null, lettres: LETTRES });
    assert.equal(illisible.aNegocier[0].moinsCher.dernier.texte, TEXTES.moinsCherIndisponible);
    assert.equal(esp(illisible.surcout.dernier), '≈ 700 €', 'les montants viennent de la base, pas de la vue des calculs');
  });
  test('B4-5b article pas rapproché : « rien à comparer (article pas rapproché) », jamais « aucun : c’est le moins cher » (c’est faux)', () => {
    const pasRapproche = enLigne({ ...SABLE, reference_decision_id: null });
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING), pasRapproche], totaux: null, calculs: new Map([['art-par', CALCULS.get('art-par')]]), lettres: LETTRES });
    const sable = m.aNegocier.find((r) => r.nom === 'Sable 0/4');
    assert.equal(sable.moinsCher.dernier.texte, 'rien à comparer (article pas rapproché)');
    assert.equal(sable.moinsCher.moyen.texte, 'rien à comparer (article pas rapproché)');
    assert.notEqual(sable.moinsCher.dernier.texte, TEXTES.aucunMoinsCher);
    assert.ok(m.aNegocier.find((r) => r.nom === 'Parpaing creux 20').moinsCher.dernier.texte.endsWith(`chez ${NOM_B}`), 'un article rapproché garde son moins cher');
  });
  test('B4-8 un surcoût à 0 exact s’écrit comme Prix et hausses : « 0 € (au prix du moins cher) », jamais « — »', () => {
    const zero = enLigne({ ...PARPAING, surcout_an: '0', surcout_an_moyen: '0', en_jeu_an: '0', en_jeu_an_moyen: '0' });
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [zero], totaux: null, calculs: CALCULS, lettres: LETTRES });
    assert.equal(m.aNegocier[0].surcout.dernier.raison, '0 € (au prix du moins cher)');
    assert.equal(m.aNegocier[0].surcout.moyen.raison, '0 € (au prix du moins cher)');
  });
  test('B4-9 un article sans montant est compté et dit sous le résumé (« 1 article sans montant ») quand un total existe', () => {
    const sans = enLigne({ ...SABLE, surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null });
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING), sans], totaux: null, calculs: CALCULS, lettres: LETTRES });
    assert.equal(m.surcout.nbSansMontant, 1);
    assert.equal(modeleA().surcout.nbSansMontant, 0);
  });
  test('B4-10 le fournisseur « moins cher » se trouve par l’IDENTIFIANT de l’article, et s’écrit par son nom court quand il en a un', () => {
    const calculs = new Map([['art-par', { ...CALCULS.get('art-par'), fournisseur_moins_cher: 'Nom écrit autrement', fournisseur_moins_cher_moyen: 'Nom écrit autrement' }]]);
    const parId = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING)], calculs, fournisseurDe: new Map([['art-parB', 'f-b']]), lettres: LETTRES });
    assert.equal(parId.aNegocier[0].moinsCher.dernier.fournisseurId, 'f-b');
    const court = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING)], calculs, fournisseurDe: new Map([['art-parB', 'f-b']]), lettres: LETTRES, nomsCourts: { fournisseurs: new Map([['f-b', 'Comptoir']]) } });
    assert.match(court.aNegocier[0].moinsCher.dernier.texte, /chez Comptoir$/);
    const parNom = modeleFournisseur({ fournisseurId: 'f-a', lignes: [enLigne(PARPAING)], calculs, lettres: LETTRES });
    assert.notEqual(parNom.aNegocier[0].moinsCher.dernier.fournisseurId, 'f-b', 'sans l’identifiant, un nom différent ne trouve pas le fournisseur');
  });
  test('B4-6 aucun article à négocier : zéro ligne, et un fournisseur sans rien n’a ni légende ni montant inventé', () => {
    const m = modeleFournisseur({ fournisseurId: 'f-z', lignes: [], totaux: null, calculs: new Map(), lettres: LETTRES });
    assert.equal(m.nbANegocier, 0);
    assert.equal(m.surcout.dernier, null);
    assert.equal(m.economies.dernier, null);
    assert.equal(m.nbNegociees, 0);
  });
  test('B4-7 les lignes des autres fournisseurs ne sont jamais montrées dans le cadre', () => {
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: [...lignesA, enLigne(TRELLIS)], totaux: TOTAUX_A, calculs: CALCULS, lettres: LETTRES });
    assert.equal(m.nbNegociees, 1);
    assert.equal(m.negociees[0].nom, 'Ciment CEM II 35 kg');
  });
});

describe('B5 : les quatre ⓘ', () => {
  test('B5-1 ⓘ du surcoût au dernier prix : une ligne par article avec le calcul et le total de la base, les fournisseurs par leur nom', () => {
    const b = bullesSurcout(modeleA()).dernier;
    assert.equal(esp(b.titre), 'Surcoût au dernier prix ≈ 700 €/an');
    assert.ok(esp(b.formule).includes('(dernier prix − dernier prix du moins cher) × quantité achetée × 12 ÷ mois couverts'));
    assert.equal(esp(b.lignes[0].texte), `Parpaing creux 20 : (108,00 € − 102,00 € chez ${NOM_B}) × 50 palettes × 12 ÷ 12 = 300 €`);
    assert.equal(esp(b.lignes[1].texte), `Sable 0/4 : (106,00 € − 101,00 € chez ${NOM_B}) × 80 tonnes × 12 ÷ 12 = 400 €`);
    assert.equal(esp(b.total), 'Total : 700 €.');
    assert.equal(b.note, 'Les mêmes chiffres que dans Prix en hausse.');
    assert.equal(b.legende, '', 'les noms sont écrits : plus de légende de lettres');
  });
  test('B5-2 ⓘ du surcoût au prix moyen : le moins cher peut être un autre fournisseur, dit dans la note', () => {
    const b = bullesSurcout(modeleA()).moyen;
    assert.equal(esp(b.titre), 'Surcoût au prix moyen sur 12 mois ≈ 220 €/an');
    assert.equal(esp(b.lignes[0].texte), `Parpaing creux 20 : (103,00 € − 101,00 € chez ${NOM_B}) × 50 palettes × 12 ÷ 12 = 100 €`);
    assert.equal(esp(b.lignes[1].texte), `Sable 0/4 : (102,00 € − 100,50 € chez ${NOM_C}) × 80 tonnes × 12 ÷ 12 = 120 €`);
    assert.equal(esp(b.total), 'Total : 220 €.');
    assert.ok(b.note.includes(`${NOM_C} pour Sable 0/4`));
  });
  test('B5-3 la somme des lignes de chaque bulle de surcoût égale le total de la base (au centime)', () => {
    const b = bullesSurcout(modeleA());
    assert.equal(b.dernier.sommeLignes, 700);
    assert.equal(b.moyen.sommeLignes, 220);
  });
  test('B5-4 ⓘ des économies au dernier prix et au prix moyen : (avant − obtenu) × quantité, avec les dates du cadre', () => {
    const m = modeleA();
    const b = bullesEconomies(m.lignesNegociees, { mois: m.mois, totaux: { dernier: m.economies.brutDernier, moyen: m.economies.brutMoyen } });
    assert.equal(esp(b.dernier.titre), 'Économies au dernier prix ≈ 1 200 €/an');
    assert.equal(esp(b.dernier.lignes[0].texte), 'Ciment CEM II 35 kg : (105,00 € le 18/11 − 95,00 € obtenu le 02/12) × 120 palettes × 12 ÷ 12 = 1 200 €');
    assert.equal(esp(b.moyen.titre), 'Économies au prix moyen sur 12 mois ≈ 720 €/an');
    assert.match(b.moyen.formule, /prix moyen sur 12 mois au jour où le résultat a été noté \(le 02\/12\)/, 'la bulle dit à quelle date le prix moyen est pris');
    assert.equal(esp(b.moyen.lignes[0].texte), 'Ciment CEM II 35 kg : (101,00 € − 95,00 € obtenu le 02/12) × 120 palettes × 12 ÷ 12 = 720 €');
    assert.equal(b.dernier.sommeLignes, 1200);
    assert.equal(b.moyen.sommeLignes, 720);
  });
  test('B5-5 une ligne sans achat sur la période dit pourquoi dans la bulle, jamais un montant inventé', () => {
    const sansAchat = enLigne({ ...CIMENT, quantite_periode: '0', economies_an: null, economies_an_moyen: null });
    const b = bullesEconomies([sansAchat], { mois: 12, totaux: { dernier: null, moyen: null } });
    assert.equal(b.dernier.lignes[0].brut, null);
    assert.ok(b.dernier.lignes[0].texte.includes('pas assez de données pour le calculer'));
    assert.equal(b.dernier.total, 'Total : pas assez de données pour le calculer.');
    assert.equal(b.dernier.sommeLignes, null);
  });
  test('B5-6 le jour d’un horodatage est celui de Paris (23 h UTC = déjà le lendemain)', () => {
    assert.equal(jourParis('2026-12-01T23:30:00Z'), '2026-12-02');
    assert.equal(jourParis('2026-07-01T22:30:00Z'), '2026-07-02');
    assert.equal(jourParis('2026-12-02'), '2026-12-02');
  });
  test('B5-7 arrondis comme Prix et hausses : moins de 1 €, à l’euro, à la dizaine, à la centaine', () => {
    assert.equal(esp(montantTexte(0.4)), 'moins de 1 €');
    assert.equal(esp(montantTexte(42.4)), '≈ 42 €');
    assert.equal(esp(montantTexte(340)), '≈ 340 €');
    assert.equal(esp(montantTexte(2839.99)), '≈ 2 800 €');
    assert.equal(esp(montantTexte(0)), '0 €');
    assert.equal(montantTexte(null), null);
    assert.equal(sommeCentimes([0.1, 0.2]), 0.3);
  });
});

describe('B7 : la case « Économies obtenues » (Dirigeant)', () => {
  const lignes = [PARPAING, SABLE, CIMENT, TRELLIS].map(enLigne);
  const totaux = { nb_negociees: '2', nb_fournisseurs_negocies: '2', economies_an: '1700', economies_an_moyen: '920', nb_sans_economies: '0' };
  test('B7-1 le gros chiffre est au dernier prix (≈ 1 700 €/an), le second au prix moyen (≈ 920 €/an), « 2 articles négociés, chez 2 fournisseurs »', () => {
    const d = modeleDirigeant({ lignes, totaux, lettres: LETTRES });
    assert.equal(esp(d.dernier.texte), '≈ 1 700 €/an');
    assert.equal(esp(d.moyen.texte), '≈ 920 €/an');
    assert.equal(esp(d.libelleMoyen), 'au prix moyen sur 12 mois');
    assert.equal(d.sous, '2 articles négociés, chez 2 fournisseurs');
    assert.equal(d.vide, false);
  });
  test('B7-2 les bulles du Dirigeant écrivent la lettre du fournisseur devant chaque article, sans dates, avec la légende', () => {
    const d = modeleDirigeant({ lignes, totaux, lettres: LETTRES });
    assert.equal(esp(d.bulles.dernier.lignes[0].texte), 'A · Ciment CEM II 35 kg : (105,00 € − 95,00 €) × 120 palettes × 12 ÷ 12 = 1 200 €');
    assert.equal(esp(d.bulles.dernier.lignes[1].texte), 'D · Treillis soudé ST25 : (103,00 € − 98,00 €) × 100 panneaux × 12 ÷ 12 = 500 €');
    assert.equal(d.bulles.dernier.sommeLignes, 1700);
    assert.equal(d.bulles.moyen.sommeLignes, 920);
    assert.equal(d.bulles.dernier.legende, `A = ${NOM_A} · D = ${NOM_D}`);
  });
  test('B7-3 cas vide : « — » et « Aucun prix convenu pour l’instant. », jamais un 0 inventé', () => {
    const d = modeleDirigeant({ lignes: [], totaux: null, lettres: LETTRES });
    assert.equal(d.vide, true);
    assert.equal(d.sous, 'Aucun prix convenu pour l’instant.');
    assert.equal(d.dernier.texte, null);
  });
  test('B7-4 des négociations sans montant (pas d’achat) sont comptées et dites, sans fausser le total', () => {
    const d = modeleDirigeant({ lignes, totaux: { ...totaux, nb_sans_economies: '1' }, lettres: LETTRES });
    assert.equal(d.raisonManque, '1 négociation sans montant : pas assez de données pour le calculer');
  });
});

describe('B8 : lettres et légende', () => {
  test('B8-1 sans les lettres (dépenses illisibles), les noms restent écrits et la légende est vide, jamais une lettre inventée', () => {
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: lignesA, totaux: TOTAUX_A, calculs: CALCULS, lettres: null, lettresFiables: false });
    assert.equal(m.legende.length, 0);
    assert.equal(esp(m.aNegocier[0].moinsCher.dernier.texte), `102,00 € chez ${NOM_B}`);
    assert.equal(legendeLettres(['f-a'], null).length, 0);
  });
  // N3-A (02/12/2026) : retrait du code devenu inutile depuis la PR 902.
  test('R1 plus de champ `legendeAutres` ni d’option `exclure` de `legendeLettres`', () => {
    const m = modeleFournisseur({ fournisseurId: 'f-a', lignes: lignesA, totaux: TOTAUX_A, calculs: CALCULS, lettres: null, lettresFiables: false });
    assert.equal('legendeAutres' in m, false);
    const source = readFileSync(new URL('../js/modules/achatscommun/negociation-fournisseur.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /legendeAutres|exclure/);
    assert.match(source, /export function legendeLettres\(ids, lettres, \{ fournisseurId = null \} = \{\}\)/);
    for (const f of ['negociation-fournisseur-vue.js', 'fiche-fournisseur.js', 'fiche-fournisseur-donnees.js']) assert.doesNotMatch(readFileSync(new URL(`../js/modules/achatscommun/${f}`, import.meta.url), 'utf8'), /legendeAutres/, f);
  });
  test('R2 negociation-fournisseur-donnees.js n’exporte plus TABLE_FOURNISSEURS ni TABLE_AGENCES (jamais lues)', async () => {
    const donnees = await import('../js/modules/achatscommun/negociation-fournisseur-donnees.js');
    assert.equal('TABLE_FOURNISSEURS' in donnees, false);
    assert.equal('TABLE_AGENCES' in donnees, false);
    assert.equal(typeof donnees.lireNegociationFournisseur, 'function'); // les lectures restent
  });
});

// ------------------------------------------------------------------ La lecture (faux client)
const fauxClient = ({ reponses = {}, echecs = {} } = {}) => {
  const appels = [];
  return {
    appels,
    async lire(vue, options) {
      appels.push({ vue, options });
      if (echecs[vue]) throw Object.assign(new Error(echecs[vue].message ?? 'panne'), echecs[vue]);
      return { lignes: reponses[vue] ?? [], tronque: false };
    },
  };
};
const reponses = { v_negociations: [PARPAING, SABLE, CIMENT], v_negociations_totaux: [{ ...TOTAUX_A, fournisseur: NOM_A, total: false }], v_hausses_calcul_surcout: [...CALCULS.values()], v_td_fournisseurs_factures: FACTURES, v_reglages_achats: [{ periode_mois: 24 }] };

describe('B9 : lecture', () => {
  test('B9-1 le cadre d’un fournisseur lit ses négociations, ses totaux, les calculs et les dépenses, avec la période lue AVANT les lettres', async () => {
    poserPeriodeAchats(12);
    const c = fauxClient({ reponses });
    const r = await lireNegociationFournisseur('f-a', c);
    assert.equal(r.lignes.length, 3);
    assert.equal(r.calculs.size, 2);
    assert.ok(r.fournisseurDe instanceof Map, 'le fournisseur de chaque article moins cher est lu (lettre par identifiant)');
    assert.ok(c.appels.some((a) => a.vue === 'articles_fournisseur'));
    assert.equal(r.lettresFiables, true);
    assert.equal(r.mois, 24, 'la période de l’espace (24 mois) est lue avant de calculer les lettres');
    const vues = c.appels.map((a) => a.vue);
    assert.ok(vues.indexOf('v_reglages_achats') < vues.indexOf('v_td_fournisseurs_factures'));
    const lecture = c.appels.find((a) => a.vue === 'v_negociations');
    assert.deepEqual(lecture.options.filtres, [['fournisseur_id', 'in', ['f-a']]]);
    assert.ok(lecture.options.tri.length > 0, 'tri obligatoire');
    poserPeriodeAchats(12);
  });
  test('B9-2 les négociations illisibles lèvent une erreur (le cadre dit « pas pu être lues ») ; les vues absentes donnent un cadre vide', async () => {
    await assert.rejects(() => lireNegociationFournisseur('f-a', fauxClient({ reponses, echecs: { v_negociations: { statut: 500 } } })));
    const r = await lireNegociationFournisseur('f-a', fauxClient({ reponses: {}, echecs: { v_negociations: { statut: 404 } } }));
    assert.equal(r.lignes.length, 0);
  });
  test('B9-3 totaux, calculs ou dépenses illisibles : le cadre reste, et le dit (lettres par ordre alphabétique, calculs null)', async () => {
    const c = fauxClient({ reponses, echecs: { v_negociations_totaux: { statut: 500 }, v_hausses_calcul_surcout: { statut: 500 }, v_td_fournisseurs_factures: { statut: 500 } } });
    const r = await lireNegociationFournisseur('f-a', c);
    assert.equal(r.totaux, null);
    assert.equal(r.calculs, null);
    assert.equal(r.lettresFiables, false);
    assert.equal(r.lettres.get('f-a').lettre, 'A');
  });
  test('3 vitesse : en progressif, le cadre reçoit d’abord l’essentiel ; totaux, dépenses et coûts de l’année arrivent ensuite et donnent le même résultat', async () => {
    const complet = await lireNegociationFournisseur('f-a', fauxClient({ reponses }));
    assert.equal(complet.attente, undefined, 'sans « progressif » (carte de la fiche, relecture après un geste) : le contrat d’avant');
    assert.equal(complet.suites, undefined);
    const c = fauxClient({ reponses });
    const r = await lireNegociationFournisseur('f-a', c, { progressif: true });
    assert.deepEqual(r.attente, { annuels: true, lettres: true, totaux: true });
    assert.equal(r.totaux, null);
    assert.equal(r.annuels, null);
    assert.equal(r.lignes.length, 3);
    for (const x of ['carnets', 'journal', 'discussions', 'haussesEtat', 'calculs', 'avoirs', 'contacts', 'hausse']) assert.notEqual(r[x], undefined, `${x} est là dès le premier affichage`);
    const champs = Object.assign({}, ...(await Promise.all(r.suites)).map(([, x]) => x));
    for (const x of ['totaux', 'annuels', 'lettres', 'lettresFiables', 'nomsCourts']) assert.deepEqual(champs[x], complet[x], x);
  });
  test('4 vitesse : la période se lit en même temps que ce qui ne s’en sert pas ; les lettres et la hausse sur un an l’attendent', async () => {
    let lacher;
    const barriere = new Promise((ok) => { lacher = ok; });
    const c = fauxClient({ reponses });
    const lire = c.lire.bind(c);
    c.lire = async (vue, options) => { const r = await lire(vue, options); if (vue === 'v_reglages_achats') await barriere; return r; };
    const fini = lireNegociationFournisseur('f-a', c);
    await new Promise((ok) => setTimeout(ok, 50));
    const avant = c.appels.map((a) => a.vue);
    for (const v of ['v_negociations_totaux', 'v_hausses_calcul_surcout']) assert.ok(avant.includes(v), `${v} n’attend pas la période`);
    for (const v of ['v_td_fournisseurs_factures', 'v_hausses_a_traiter']) assert.ok(!avant.includes(v), `${v} attend la période`);
    lacher();
    assert.equal((await fini).mois, 24);
    poserPeriodeAchats(12);
  });
  test('B9-4 l’espace entier (Dirigeant) : toutes les négociations, la ligne « espace » des totaux et les lettres par dépense', async () => {
    const c = fauxClient({ reponses: { ...reponses, v_negociations: [PARPAING, CIMENT, TRELLIS], v_negociations_totaux: [{ total: true, economies_an: '1700' }] } });
    const r = await lireNegociationsEspace(c);
    assert.equal(r.lignes.length, 3);
    assert.equal(r.totaux.economies_an, '1700');
    assert.equal(r.lettres.get('f-d').lettre, 'D');
    const lecture = c.appels.find((a) => a.vue === 'v_negociations');
    assert.equal(lecture.options.filtres, undefined);
  });
  test('B9-6 lettres : une lecture tronquée ou en échec donne un rangement par ordre alphabétique, non fiable', async () => {
    const tronque = { async lire() { return { lignes: [], tronque: true }; } };
    const r = await lireLettresFournisseurs([{ fournisseur_id: 'f-b', fournisseur: 'B' }, { fournisseur_id: 'f-a', fournisseur: 'A' }], tronque);
    assert.equal(r.fiables, false);
    assert.equal(r.lettres.get('f-a').lettre, 'A');
  });
});

// ------------------------------------------------------------------ PR 2c : résultat par le prix, « Négociations terminées »
test('N26 phraseResultat : plus bas (par unité, sans montant annuel), inchangé, plus haut, ancien refus sans prix', () => {
  const p = (o) => { const r = phraseResultat(o); return [esp(esp(r.texte)), r.manque]; };
  assert.deepEqual(p({ resultat: 'obtenu', prixObtenu: 3.9, prixAvant: 4.34, unite: 'kg', economiesAn: 880 }), ['Négocié à 3,90 € / kg (−0,44 € par kg)', false]);
  assert.deepEqual(p({ resultat: 'obtenu', prixObtenu: 4.34, prixAvant: 4.34, unite: 'kg' }), ['Prix retenu : 4,34 € / kg', false]);
  assert.deepEqual(p({ resultat: 'obtenu', prixObtenu: 5, prixAvant: 4.34, unite: 'kg', economiesAn: 10 }), ['Prix retenu : 5,00 € / kg', false]);
  assert.deepEqual(p({ resultat: 'refuse', prixAvant: null, unite: 'kg' }), ['Prix retenu : –', true]);
});

test('N27 / M12 modeleTerminees : seules les négociations finies, la plus récente en tête ; anciennes somme et date de fin lues ; rien à montrer = liste vide', () => {
  const lignes = [
    PARPAING,
    brute({ decision_id: 'd-1', designation: 'Ancien refus', etat: 'refusee', resultat: 'refuse', saisi_le: '2026-10-01T10:00:00Z', prix_avant: null }),
    brute({ decision_id: 'd-2', designation: 'Accord', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, prix_avant: 100, unite_prix: 'sac', date_fin: '2027-03-31', saisi_le: '2026-11-01T10:00:00Z' }),
  ].map(enLigne);
  const m = modeleTerminees(lignes, { lecture: 'ok', lignes: [{ decision_id: 'd-2', article_fournisseur_id: 'art-1', etat: 'accord', somme_remboursee: 50 }] });
  assert.deepEqual(m.map((e) => e.id), ['d-2', 'd-1']);
  assert.deepEqual([esp(m[0].somme), m[0].finAccord, m[0].modifiable], ['50,00 €', '31/03/2027', true]);
  assert.deepEqual([m[1].phrase, m[1].manque], ['Prix retenu :', 'Prix de la décision non lu : négociation ancienne.']);
  assert.deepEqual(modeleTerminees([PARPAING].map(enLigne)), []);
});

test('N26 corrections : sans détail lu pas de correction ; prix proposé = dernier payé, jusqu’à 4 décimales, jamais la référence', () => {
  const l = enLigne(brute({ decision_id: 'd-2', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, prix_avant: 100 }));
  const [e] = modeleTerminees([l], { lecture: 'panne', lignes: [] });
  assert.equal(e.modifiable, false);
  assert.match(e.correctionBloquee, /somme remboursée serait effacée/);
  const d = { etat: 'a_negocier', prix_decision: 4.34, prix_reference_garde: 3, prix_obtenu: null };
  assert.equal(contexteResultat(d, null, '', null, 0.0042).prixPropose, '0,0042');
  assert.equal(contexteResultat(d, null, '', null, 105).prixPropose, '105,00');
  assert.equal(contexteResultat(d).prixPropose, '4,34');
  assert.equal(contexteResultat({ ...d, prix_decision: null }).prixPropose, '');
  assert.equal(phraseResultat({ resultat: 'obtenu', prixObtenu: 0.0042, prixAvant: 0.0042 }).baisse, false);
});
