// « Envoyer les achats » (L5-A) : la logique de l'écran. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arbre, bilan, chercher, cocher, etapes, etatCase, issue, pasProposees, TEXTES, titreResultat, trierResultat } from '../js/modules/rentabilite/envoyer-logique.js';

const part = (objet_id, cle, cible_id, montant_ht, x = {}) => ({ objet_id, cle, cible_id, cible_nom: `Chantier ${cible_id}`, numero: objet_id, numero_envoye: objet_id, fournisseur_nom: 'Fournisseur 1', date_objet: '2026-12-10', montant_ht, designation: cle, categorie: 'materiaux', nb_deja: 0, bon: null, ...x });
const PARTS = [part('F-1', 'a', 'A', 100, { bon: 'BL-1' }), part('F-1', 'b', 'A', 200, { bon: 'BL-1' }), part('F-1', 'c', 'B', 300), part('F-2', 'd', 'B', 150)];

test('L5-02 arbre : une facture sur deux chantiers apparaît sous chacun ; tout est coché d’avance, cases à trois états', () => {
  const a = arbre(PARTS);
  assert.deepEqual(a.map((c) => c.factures.map((f) => f.objetId)), [['F-1'], ['F-1', 'F-2']]);
  assert.equal(a[0].factures[0].bons[0].bon, 'BL-1');
  assert.equal(etatCase(PARTS, new Set()), 'tout');
  const sans = cocher(new Set(), [PARTS[0]], false);
  assert.equal(etatCase(a[0].parts, sans), 'partie');
  assert.equal(etatCase([PARTS[0]], sans), 'rien');
  const b = bilan(PARTS, sans);
  assert.deepEqual([b.nbFactures, b.enPartie, b.nbLignes, b.nbTotal, b.montant], [2, 1, 3, 4, 650]);
  assert.equal(chercher(PARTS, 'chantier b').length, 2);
});

test('les parts « Stock » font un groupe à part, en dernier, cochable comme un chantier', () => {
  const s = part('F-2', 's', null, 70, { cible_nom: 'Stock' });
  const a = arbre([s, ...PARTS]);
  assert.deepEqual(a.map((c) => [c.nom, c.stock]), [['Chantier A', false], ['Chantier B', false], ['Stock', true]]);
  assert.equal(etatCase(a[2].parts, cocher(new Set(), a[2].parts, false)), 'rien');
  assert.deepEqual([bilan([s, ...PARTS], new Set()).nbLignes, bilan([s, ...PARTS], new Set()).montant], [5, 820]);
});

test('L5-13 les fins d’envoi : les phrases mot pour mot, les problèmes en haut', () => {
  const e = (etat, x = {}) => ({ etat, parti: true, montant_ht: 100, quand: '2026-12-24T10:00:00Z', fournisseur: 'Fournisseur 1', numero_envoye: 'F', ...x });
  assert.equal(issue(e('envoye_verifie')).etat, 'Envoyée au logiciel de chantier le 24/12/2026');
  assert.match(issue(e('envoye_verifie', { reste_lignes: 1, reste_ht: 210 })).etat, /\(en partie\)$/);
  assert.equal(issue(e('refuse', { message: 'Motif.' })).quoi, '« Motif. » Rien n’a été créé là-bas.');
  assert.ok(issue(e('a_verifier', { ecart: 'Montant.' })).quoi.endsWith(TEXTES.different));
  assert.equal(issue(e('a_verifier', { sans_reponse: true })).quoi, TEXTES.sansReponse);
  assert.equal(issue(e('a_verifier', { introuvable: true })).quoi, TEXTES.introuvable);
  assert.equal(issue(e('non_parti')).quoi, 'Rien n’a été envoyé pour cette facture. Relance l’envoi.');
  const lot = [e('envoye_verifie'), e('a_verifier', { ecart: 'x' }), e('refuse', { parti: false })];
  assert.deepEqual(trierResultat(lot).map((x) => x.etat), ['refuse', 'a_verifier', 'envoye_verifie']);
  assert.equal(titreResultat(etapes(lot)), 'Envoi terminé : 1 envoyée · 1 refusée · 1 à vérifier');
  const cours = etapes([e('en_cours', { parti: false }), e('prepare', { parti: false })]);
  assert.deepEqual([cours.traitees, cours.n, cours.courante], [0, 2, 'Fournisseur 1 F']);
});

test('pas proposées : une rangée par raison, chaque facture une fois', () => {
  const r = pasProposees([{ raison: 'categorie', objet_id: '1', numero: 'F-1' }, { raison: 'categorie', objet_id: '1', numero: 'F-1' }, { raison: 'controles', objet_id: '2', numero: 'F-2' }]);
  assert.deepEqual(r.map((x) => [x.titre, x.factures.length]), [['Catégorie à choisir sur une ligne', 1], ['Contrôles à finir', 1]]);
});

test('la date d’un envoi est celle de Paris : parti à 00:30 le 27, jamais daté du 26', () => {
  const tard = '2026-12-26T23:30:00.000Z';
  assert.equal(issue({ etat: 'envoye_verifie', verifie_le: tard, quand: tard }).etat, 'Envoyée au logiciel de chantier le 27/12/2026');
});
