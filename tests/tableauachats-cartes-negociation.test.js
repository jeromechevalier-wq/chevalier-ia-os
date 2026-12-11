// N5 (11/12/2026) : ce que l'ancien écran « Négociations » prouvait et qui sert encore ailleurs (cartes de Prix et hausses, sauvegarde du module) : la pastille du résultat d'une négociation sur la carte,
// le bouton « Noter le résultat » et le fichier « Résultats des négociations ». Repris tels quels des anciens tests (B1-13, B1-15, R6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enNegociation, joindreDiscussion } from '../js/modules/tableauachats/negociations-logique.js';
import { pastilleResultat, peutNoter } from '../js/modules/tableauachats/hausses-logique.js';
import { fichierResultatsDecisions } from '../js/modules/tableauachats/csv.js';
import { enDiscussion } from '../js/modules/achatscommun/a-negocier.js';

// Une ligne de l'écran SANS v_discussions (base sans 052) : l'état à cinq mots se déduit de v_negociations ; `discussion(o, d)` : la même ligne JOINTE à sa ligne de v_discussions.
const brute = (o) => ({
  decision_id: 'd1', article_fournisseur_id: 'a1', fournisseur_id: 'f1', fournisseur: 'Établissements Marchand', designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM-35', unite_prix: 'palette',
  decide_par: 'gestion@exemple.fr', decide_le: '2026-12-01T09:00:00Z', decision_archivee_le: null, etat: 'a_negocier', terminee_sans_resultat: false, depuis: '2026-12-01', jours_depuis: 6, en_retard: false,
  prix_avant: 105, date_avant: '2026-11-18', prix_moyen_avant: 101, mois_couverts_avant: 12, mois_couverts: 12, quantite_periode: 120, reference_decision_id: 'r1',
  surcout_an: 1200, surcout_an_moyen: 720, en_jeu_an: 1200, en_jeu_an_moyen: 720, genre_en_jeu: 'surcout', ...o,
});
const base = (o) => joindreDiscussion(enNegociation(brute(o)), null, 'absente');
const discussion = (o, d) => joindreDiscussion(enNegociation(brute(o)), enDiscussion({ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'a_negocier', ...d }), 'ok');
const sp = (t) => (t === null || t === undefined ? t : String(t).replace(/[\u00a0\u202f]/g, ' '));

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

test('B1-15 sauvegarde : le fichier des résultats (tout l\'historique) garde ses en-têtes même vide ; « Prix convenu », libellés du résultat, « Somme remboursée » à la fin', () => {
  const vide = fichierResultatsDecisions([]);
  assert.equal(vide.nom, 'resultats-negociations'); assert.ok(vide.entetes.includes('Prix convenu')); assert.ok(!vide.entetes.includes('Prix obtenu')); assert.equal(vide.entetes.at(-1), 'Somme remboursée'); assert.equal(vide.lignes.length, 0);
  const f = fichierResultatsDecisions([{ id: 'r1', decision_id: 'd1', fournisseur: 'Marchand', designation: 'Ciment', resultat: 'obtenu', prix_obtenu: 95, somme_remboursee: 50, saisi_le: '2026-12-02T10:00:00Z', saisi_par: 'gestion@exemple.fr', par_ou: 'ecran' },
    { id: 'r2', decision_id: 'd2', fournisseur: 'Marchand', designation: 'Sable', resultat: 'refuse', saisi_le: '2026-12-02T10:00:00Z', par_ou: 'ecran' }]);
  assert.equal(f.lignes.length, 2); assert.equal(f.lignes[0].length, f.entetes.length);
  assert.equal(f.lignes[0][4], 'Négociation terminée'); assert.equal(f.lignes[1][4], 'Négociation terminée (sans nouveau prix)');
  assert.equal(f.lignes[0].at(-1), 50); assert.equal(f.lignes[1].at(-1), null, 'pas de somme : colonne vide');
});

test('R6 la sauvegarde des résultats dit « Dernier prix facturé », jamais « prix avant »', () => {
  assert.ok(!fichierResultatsDecisions([]).entetes.some((e) => /prix avant|moyen avant/i.test(e)));
  assert.ok(fichierResultatsDecisions([]).entetes.includes('Dernier prix facturé'));
});
