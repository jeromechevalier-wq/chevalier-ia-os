// PR « pastilles par fournisseur » (06/12/2026) : la règle d'état d'un article (Prix et hausses) est DÉPLACÉE dans le commun des Achats (achatscommun/etat-articles.js, negociations-lignes.js,
// hausses-etat-lecture.js) pour que la fiche de l'article la lise sans importer tableauachats. Ce test verrouille : (1) l'ÉQUIVALENCE (valeurs calculées sur main AVANT le déplacement et écrites
// EN DUR ici : comparer l'ancien et le nouvel import ne prouverait rien, un relais réexporte la même fonction) ; (2) les six états, leur ordre, leurs mots et classes ; (3) le « +N » et sa bulle ;
// (4) les verrous de code : un module Achats n'en importe pas un autre, la règle n'est écrite qu'à un seul endroit, les relais sont d'une ligne, aucune couleur écrite en dur.
// Aucune donnée réelle : articles a1, a2… inventés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import * as commun from '../js/modules/achatscommun/etat-articles.js';
import * as relais from '../js/modules/tableauachats/etat-articles.js';
import { lignesEcran, negociationDe, enNegociation, joindreDiscussion } from '../js/modules/achatscommun/negociations-lignes.js';
import * as negLogique from '../js/modules/tableauachats/negociations-logique.js';
import { enEtatHausse, VUE_HAUSSES, COLONNES_HAUSSES } from '../js/modules/achatscommun/hausses-etat-lecture.js';
import * as colonnes from '../js/modules/tableauachats/colonnes.js';
import { lireEtatsArticles } from '../js/modules/achatscommun/etat-articles-donnees.js';

const { etatArticle, etatLigne, ORDRE_ETATS, MOTS_ETATS, CLASSES_ETATS, TITRE_COLONNE_ETAT, detailEtats } = commun;
const lire = (chemin) => readFileSync(new URL(`../js/modules/${chemin}`, import.meta.url), 'utf8');
const H = (id, o = {}) => ({ article_fournisseur_id: id, en_hausse: false, a_traiter: false, decision_id: null, decision: null, ...o });
const N = (id, dec, etat, o = {}) => ({ article_fournisseur_id: id, decision_id: dec, etat_discussion: etat, terminee_sans_resultat: false, decision_archivee_le: null, decide_le: '2026-12-01', ...o });
const hausses = [H('a1', { en_hausse: true, a_traiter: true }), H('a2', { en_hausse: true, decision_id: 'd2', decision: 'acceptee' }), H('a3', { decision_id: 'd3', decision: 'a_negocier' }),
  H('a4', { en_hausse: true, decision_id: 'd4', decision: 'a_negocier' }), H('a9'), H('b1', { en_hausse: true, a_traiter: true }), H('b2', { decision_id: 'd9', decision: 'a_negocier' })];
const negs = [N('a4', 'd4', 'en_discussion'), N('a5', 'd5', 'accord'), N('a6', 'd6', 'refusee'), N('a7', 'd7', 'a_negocier'), N('a8', 'd8', 'en_discussion', { terminee_sans_resultat: true }),
  N('b2', 'd9', 'en_discussion'), N('b3', 'd10', 'en_discussion'), N('a2', 'd2', 'accord', { decision_archivee_le: '2026-12-02' })];
const sans = (e) => (e ? { cle: e.cle, libelle: e.libelle, classe: e.classe, plus: e.plus, bulle: e.bulle, comptes: e.comptes } : null);

// Valeurs calculées sur main AVANT le déplacement (06/12/2026), figées.
// Les valeurs d'AVANT : « Prix et hausses » (le relais de tableauachats) les rend toujours ; le code commun rend les mots du 07/12/2026.
const ATTENDU_LIGNES = {
 "a1": {
  "cle": "a_traiter",
  "libelle": "À décider",
  "classe": "ta-etat-neutre",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "a_traiter": 1
  }
 },
 "a2": {
  "cle": "accepte",
  "libelle": "Hausse acceptée",
  "classe": "ta-etat-neutre",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "accepte": 1
  }
 },
 "a3": {
  "cle": "a_negocier",
  "libelle": "À négocier",
  "classe": "ta-hausse-negocier",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "a_negocier": 1
  }
 },
 "a4": {
  "cle": "en_discussion",
  "libelle": "En discussion",
  "classe": "ct-pastille-discussion",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "en_discussion": 1
  }
 },
 "a5": {
  "cle": "accord",
  "libelle": "Négociation terminée",
  "classe": "ta-hausse-acceptee",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "accord": 1
  }
 },
 "a6": {
  "cle": "refusee",
  "libelle": "Négociation terminée",
  "classe": "ta-hausse-negocier",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "refusee": 1
  }
 },
 "a7": {
  "cle": "a_negocier",
  "libelle": "À négocier",
  "classe": "ta-hausse-negocier",
  "plus": 0,
  "bulle": "",
  "comptes": {
   "a_negocier": 1
  }
 },
 "a8": null,
 "a9": null,
 "zz": null,
 "b": {
  "cle": "a_traiter",
  "libelle": "À décider +2",
  "classe": "ta-etat-neutre",
  "plus": 2,
  "bulle": "1 à décider · 2 en discussion",
  "comptes": {
   "a_traiter": 1,
   "en_discussion": 2
  }
 },
 "b2": {
  "cle": "a_traiter",
  "libelle": "À décider +2",
  "classe": "ta-etat-neutre",
  "plus": 2,
  "bulle": "1 à décider · 2 en discussion",
  "comptes": {
   "en_discussion": 2,
   "a_traiter": 1
  }
 },
 "vide": null,
 "nulls": null
};
const ATTENDU_JOINTURES = {"l":[{"cle":"d1","decision_id":"d1","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":null,"decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":"2026-12-01","note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":3,"en_retard":true,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":{"decision_id":"d1","article_fournisseur_id":"x","etat":"accord","decision_archivee_le":null,"decide_par":null,"decide_le":null,"prix_decision":null,"contacte_le":null,"contacte_par":null,"facture_origine_id":"f1","facture_origine_numero":null,"facture_origine_date":null,"ligne_origine_id":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"somme_remboursee":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},"etat_discussion":"accord","manque_discussion":null,"facture_origine_id":"f1","facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},{"cle":"d2","decision_id":"d2","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":"2026-12-03","decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":null,"note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":null,"en_retard":false,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"panne","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null}],"l2":[{"cle":"d1","decision_id":"d1","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":null,"decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":"2026-12-01","note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":3,"en_retard":true,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"panne","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},{"cle":"d2","decision_id":"d2","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":"2026-12-03","decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":null,"note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":null,"en_retard":false,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"panne","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null}],"l3":[{"cle":"d1","decision_id":"d1","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":null,"decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":"2026-12-01","note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":3,"en_retard":true,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"absente","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},{"cle":"d2","decision_id":"d2","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":"2026-12-03","decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":null,"note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":null,"en_retard":false,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"absente","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null}],"nd":{"cle":"d2","decision_id":"d2","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":"2026-12-03","decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":null,"note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":null,"en_retard":false,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":null,"etat_discussion":"a_negocier","manque_discussion":"panne","facture_origine_id":null,"facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},"nd2":{"cle":"d1","decision_id":"d1","article_fournisseur_id":"x","fournisseur_id":null,"fournisseur":"","designation":null,"reference_fournisseur":null,"unite_prix":null,"decide_par":null,"decide_le":null,"decision_archivee_le":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"date_fin":"2026-12-01","note":null,"saisi_par":null,"saisi_le":null,"etat":"a_negocier","terminee_sans_resultat":false,"fin_le":null,"depuis":null,"jours_depuis":3,"en_retard":true,"prix_avant":null,"date_avant":null,"prix_moyen_avant":null,"mois_couverts_avant":null,"quantite_periode":null,"mois_couverts":null,"quantite_an":null,"surcout_an":null,"surcout_an_moyen":null,"economies_an":null,"economies_an_moyen":null,"en_jeu_an":null,"en_jeu_an_moyen":null,"genre_en_jeu":null,"reference_decision_id":null,"discussion":{"decision_id":"d1","article_fournisseur_id":"x","etat":"accord","decision_archivee_le":null,"decide_par":null,"decide_le":null,"prix_decision":null,"contacte_le":null,"contacte_par":null,"facture_origine_id":"f1","facture_origine_numero":null,"facture_origine_date":null,"ligne_origine_id":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"resultat_id":null,"resultat":null,"prix_obtenu":null,"somme_remboursee":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},"etat_discussion":"accord","manque_discussion":null,"facture_origine_id":"f1","facture_origine_numero":null,"facture_origine_date":null,"prix_facture_origine":null,"quantite_origine":null,"ecart_demande":null,"prix_reference_garde":null,"somme_remboursee":null,"contacte_le":null,"contacte_par":null,"note_suivi":null,"note_suivi_le":null,"note_suivi_par":null},"nn":null,"jd":null,"eh":{"article_fournisseur_id":"5","nb_dates":3,"date_premier":null,"date_dernier":null,"prix_premier":null,"prix_dernier":null,"variation_pct":null,"article_reference_id":null,"coefficient":null,"en_hausse":true,"a_traiter":false,"decision_id":null,"decision":"","prix_decision":null,"date_prix_decision":null,"reference_decision":null,"coefficient_decision":null,"decide_par":"  ","decide_le":null},"VUE_HAUSSES":"v_hausses_etat","nb":19};

test('P6 l’ordre de priorité est À décider, À négocier, En négociation, Refusée, Accord obtenu, Hausse acceptée ; mots et classes figés', () => {
  assert.deepEqual([...ORDRE_ETATS], ['a_traiter', 'a_negocier', 'en_discussion', 'refusee', 'accord', 'accepte']);
  assert.deepEqual({ ...MOTS_ETATS }, { a_traiter: 'À décider', accepte: 'Hausse acceptée', a_negocier: 'À négocier', en_discussion: 'En négociation', accord: 'Terminé', refusee: 'Terminé' });
  assert.deepEqual({ ...CLASSES_ETATS }, { a_traiter: 'ta-etat-neutre', accepte: 'ta-etat-neutre', a_negocier: 'ta-hausse-negocier', en_discussion: 'ct-pastille-discussion', accord: 'ta-hausse-acceptee', refusee: 'ta-hausse-acceptee' });
  assert.equal(TITRE_COLONNE_ETAT, 'État');
  for (const m of Object.values(MOTS_ETATS)) assert.ok(m.length <= 20, m); // 2c : « Terminé » (20)
  assert.equal(detailEtats({ a_traiter: 1, en_discussion: 2 }), '1 à décider · 2 en négociation');
});

test('P8 équivalence : etatLigne rend, pour chaque cas, EXACTEMENT les valeurs calculées avant le déplacement (le relais de tableauachats aussi)', () => {
  for (const [cle, ids] of Object.entries({ a1: ['a1'], a2: ['a2'], a3: ['a3'], a4: ['a4'], a5: ['a5'], a6: ['a6'], a7: ['a7'], a8: ['a8'], a9: ['a9'], zz: ['zz'], b: ['b1', 'b2', 'b3', 'a9'], b2: ['b2', 'b3', 'a1'], vide: [] })) {
    const nouveau = JSON.parse(JSON.stringify(ATTENDU_LIGNES[cle]).replaceAll('Négociation terminée', 'Terminé').replaceAll('En discussion', 'En négociation')
      .replaceAll('négociations terminées', 'terminés').replaceAll('négociation terminée', 'terminé').replaceAll('en discussion', 'en négociation'));
    if (nouveau?.cle === 'refusee') nouveau.classe = 'ta-hausse-acceptee';
    assert.deepEqual(sans(etatLigne(ids, hausses, negs)), nouveau, cle);
    assert.deepEqual(sans(relais.etatLigne(ids, hausses, negs)), ATTENDU_LIGNES[cle], `relais ${cle}`);
  }
  assert.deepEqual(sans(etatLigne(['a1'], null, null)), ATTENDU_LIGNES.nulls);
  assert.equal(etatArticle(null, null), null);
});

test('P1 à P4 les six états : un article par état, le bon mot et la bonne classe ; pas d’état = rien', () => {
  const mot = (id) => etatLigne([id], hausses, negs)?.libelle ?? null;
  assert.equal(mot('a1'), 'À décider');
  assert.equal(mot('a3'), 'À négocier');
  assert.equal(mot('a4'), 'En négociation');
  assert.equal(mot('a6'), 'Terminé');
  assert.equal(mot('a5'), 'Terminé');
  assert.equal(mot('a2'), 'Hausse acceptée');
  assert.equal(mot('a9'), null, 'ni hausse ni décision : aucune pastille');
  assert.equal(mot('a8'), null, 'négociation terminée sans résultat : aucun état');
  assert.equal(etatLigne(['a6'], hausses, negs).classe, 'ta-hausse-acceptee');
  assert.equal(etatLigne(['a5'], hausses, negs).classe, 'ta-hausse-acceptee');
  assert.equal(etatLigne(['a4'], hausses, negs).classe, 'ct-pastille-discussion');
});

test('P5 plusieurs articles d’états différents : le plus urgent + « +N » ; les articles sans état ne comptent pas ; la bulle détaille', () => {
  // Ciment à décider, sable et chaux en discussion, brique sans état (diapo 3 du dessin).
  const h = [H('ciment', { en_hausse: true, a_traiter: true }), H('brique')];
  const n = [N('sable', 's', 'en_discussion'), N('chaux', 'c', 'en_discussion')];
  const e = etatLigne(['ciment', 'sable', 'chaux', 'brique'], h, n);
  assert.equal(e.cle, 'a_traiter');
  assert.equal(e.libelle, 'À décider +2');
  assert.equal(e.plus, 2);
  assert.equal(e.bulle, '1 à décider · 2 en négociation');
  const seul = etatLigne(['sable', 'chaux', 'brique'], h, n);
  assert.deepEqual([seul.libelle, seul.plus, seul.bulle], ['En négociation', 0, '']);
});

test('P8 équivalence des lectures déplacées : lignesEcran, negociationDe, enNegociation, enEtatHausse rendent les valeurs d’avant (relais compris)', () => {
  const n = [{ decision_id: 'd1', article_fournisseur_id: 'x', fournisseur: ' ', etat: 'zzz', prix_obtenu: '12,5', date_fin: '2026-12-01T10:00', note: '   ', jours_depuis: 3, en_retard: true },
    { decision_id: 'd2', article_fournisseur_id: 'x', decide_le: '2026-12-03', etat: 'en_discussion' }];
  const d = [{ decision_id: 'd1', article_fournisseur_id: 'x', etat: 'accord', facture_origine_id: 'f1' }];
  for (const f of [{ lignesEcran, negociationDe, enNegociation, joindreDiscussion, enEtatHausse, VUE_HAUSSES, COLONNES_HAUSSES }, { ...negLogique, ...colonnes }]) {
    const l = f.lignesEcran(n, d, 'ok');
    const sortie = { l, l2: f.lignesEcran(n, [], 'panne'), l3: f.lignesEcran(n, null, 'absente'), nd: f.negociationDe(l, 'x'), nd2: f.negociationDe(l, 'x', 'd1'), nn: f.enNegociation(null), jd: f.joindreDiscussion(null),
      eh: f.enEtatHausse({ article_fournisseur_id: 5, nb_dates: '3', prix_dernier: '10,5', en_hausse: true, decision: '', decide_par: '  ' }), VUE_HAUSSES: f.VUE_HAUSSES, nb: f.COLONNES_HAUSSES.length };
    assert.deepEqual(JSON.parse(JSON.stringify(sortie)), ATTENDU_JOINTURES);
  }
});

test('P9 verrous de code : achatscommun et achatsarticles n’importent pas tableauachats ; la règle n’est écrite qu’à un endroit ; les relais sont d’une ligne', () => {
  for (const f of ['achatscommun/etat-articles.js', 'achatscommun/negociations-lignes.js', 'achatscommun/hausses-etat-lecture.js', 'achatscommun/etat-articles-donnees.js', 'achatscommun/pastille-etat.js']) {
    assert.ok(existsSync(new URL(`../js/modules/${f}`, import.meta.url)), f);
    assert.doesNotMatch(lire(f), /from '\.\.\/tableauachats\//, f);
  }
  for (const dossier of ['achatscommun', 'achatsarticles']) {
    for (const f of readdirSync(new URL(`../js/modules/${dossier}/`, import.meta.url)).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(lire(`${dossier}/${f}`), /from '\.\.\/tableauachats\//, `${dossier}/${f}`);
  }
  const relaisEtat = lire('tableauachats/etat-articles.js').split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.deepEqual(relaisEtat, ["export * from '../achatscommun/etat-articles.js';", "export { MOTS_ETATS, CLASSES_ETATS, etatLigne, detailEtats } from './mots-hausses.js';"]);
  for (const f of readdirSync(new URL('../js/modules/tableauachats/', import.meta.url)).filter((x) => x.endsWith('.js'))) {
    const s = lire(`tableauachats/${f}`);
    assert.doesNotMatch(s, /function etatArticle\b|ORDRE_ETATS = |function etatsDesArticles|function negociationDe|const enEtatHausse|function lignesEcran/, `la règle est déplacée : ${f}`);
  }
  // Aucun mot d’état écrit en dur dans la fiche de l’article (hors phrase d’aide qui les cite).
  for (const f of ['achatsarticles/fiche-article.js', 'achatsarticles/tableau-groupe.js']) {
    const sansAide = lire(f).split('\n').filter((l) => !/texteInfoComparaison|etatsNonLus/.test(l)).join('\n');
    assert.doesNotMatch(sansAide, /'(À décider|À négocier|En négociation|Terminé|Hausse acceptée)'/, f);
  }
});

test('P10 aucune couleur écrite en dur dans les fichiers nouveaux ni dans les règles déplacées', () => {
  for (const f of ['achatscommun/pastille-etat.js', 'achatscommun/etat-articles-donnees.js', 'achatscommun/etat-articles.js']) assert.doesNotMatch(lire(f), /#[0-9a-fA-F]{3,8}\b|rgba?\(/, f);
  const css = readFileSync(new URL('../css/achatscommun.css', import.meta.url), 'utf8').split('\n').filter((l) => /\.page-fiche-article/.test(l)).join('\n');
  assert.ok(css.length > 0);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
});

// ------------------------------------------------------------------ la lecture (faux client)
const fauxClient = (reponses, appels = []) => ({ lire: async (vue, options) => { appels.push({ vue, options }); const r = reponses[vue]; if (r instanceof Error) throw r; return r ?? { lignes: [] }; } });

test('lecture : vues existantes filtrées sur les articles de la fiche, v_discussions seulement s’il y a une négociation, sans étoile ni vue nouvelle', async () => {
  // 131 : v_hausses_passage (le prix d'avant le dernier jour) est lue AVEC v_hausses_etat (même filtre sur les articles de la fiche) ; sans elle, les états restent sans prix d'avant.
  const VUES = ['v_hausses_etat', 'v_hausses_passage', 'v_hausses_a_verifier' /* 229 */, 'v_negociations', 'v_discussions', 'v_discussions_suivi'];
  const appels = [];
  const c = fauxClient({ v_hausses_etat: { lignes: [{ article_fournisseur_id: 'a1', en_hausse: true, a_traiter: true }] }, v_hausses_passage: { lignes: [{ article_fournisseur_id: 'a1', prix_avant: '0.38', date_avant: '2026-07-31', date_passage: '2026-09-30' }] }, v_negociations: { lignes: [] }, v_discussions: { lignes: [] } }, appels);
  const r = await lireEtatsArticles(['a1', 'a1', ' ', 'a2'], c);
  assert.equal(r.hausses.length, 1);
  assert.equal(r.hausses[0].prix_avant, 0.38);
  assert.equal(r.hausses[0].date_avant, '2026-07-31');
  assert.equal(r.hausses[0].date_passage, '2026-09-30'); // 132 : le premier achat au nouveau prix
  assert.deepEqual(r.negociations, []);
  // Aucune négociation (cas courant) : ni v_discussions ni v_discussions_suivi ne sont lues.
  assert.deepEqual(appels.map((a) => a.vue).sort(), ['v_hausses_a_verifier', 'v_hausses_etat', 'v_hausses_passage', 'v_negociations']);
  // Avec une négociation : les discussions et leurs notes de suivi sont lues aussi.
  const avec = [];
  const c2 = fauxClient({ v_hausses_etat: { lignes: [] }, v_hausses_passage: { lignes: [] }, v_negociations: { lignes: [{ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'a_negocier' }] }, v_discussions: { lignes: [] } }, avec);
  await lireEtatsArticles(['a1'], c2);
  assert.deepEqual(avec.map((a) => a.vue).sort(), [...VUES].sort());
  for (const a of [...appels, ...avec]) {
    assert.deepEqual(a.options.filtres, [['article_fournisseur_id', 'in', a.vue === 'v_hausses_etat' && appels.includes(a) ? ['a1', 'a2'] : a.options.filtres[0][2]]], a.vue);
    assert.ok(Array.isArray(a.options.colonnes) && !a.options.colonnes.includes('*'), a.vue);
  }
  assert.deepEqual(await lireEtatsArticles([], c), { hausses: [], negociations: [] });
});

test('P7 P7b P7c lecture : vue absente = [] ; panne ou lecture tronquée = null ; reconnexion remonte ; ne lève jamais autrement', async () => {
  const absente = Object.assign(new Error('absente'), { statut: 404 });
  const panne = Object.assign(new Error('panne'), { statut: 500 });
  assert.deepEqual(await lireEtatsArticles(['a1'], fauxClient({ v_hausses_etat: absente, v_negociations: absente, v_discussions: absente })), { hausses: [], negociations: [] });
  const p = await lireEtatsArticles(['a1'], fauxClient({ v_hausses_etat: panne, v_negociations: panne, v_discussions: panne }));
  assert.deepEqual(p, { hausses: null, negociations: null });
  const t = await lireEtatsArticles(['a1'], fauxClient({ v_hausses_etat: { lignes: [], tronque: true }, v_negociations: { lignes: [], tronque: true } }));
  assert.deepEqual(t, { hausses: null, negociations: null });
  // Négociations lues, états (v_discussions) illisibles : la négociation reste, son état se déduit de v_negociations.
  const m = await lireEtatsArticles(['a1'], fauxClient({ v_hausses_etat: { lignes: [] }, v_negociations: { lignes: [{ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'en_cours' }] }, v_discussions: panne }));
  assert.equal(m.negociations.length, 1);
  const rec = Object.assign(new Error('reconnexion'), { code: 'reconnexion' });
  await assert.rejects(() => lireEtatsArticles(['a1'], fauxClient({ v_hausses_etat: rec })), /reconnexion/);
});
