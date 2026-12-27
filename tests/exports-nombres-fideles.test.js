// Exports CSV : un nombre écrit dans un fichier ne change pas de valeur (virgule française ; jamais « 0,00 » pour une valeur qui n'est pas nulle).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { correctionsCsv } from '../js/modules/achatsfactures/corrections-logique.js';
import { csvDe, fichierDecisionsHausses, fichierResultatsDecisions, fichierContestations, fichierLignesAchat, fichierArticles } from '../js/modules/tableauachats/csv.js';
import { fichierNegociationsDetail } from '../js/modules/achatscommun/negociations-lignes.js';
import { construireCsv as csvFournisseurs } from '../js/modules/achatsfournisseurs/csv.js';

const cellules = (csv) => csv.replace(/^\uFEFF/, '').trim().split('\r\n').map((l) => l.split(';'));
/** La cellule de la colonne `titre` sur la première ligne. */
const cellule = (csv, titre) => { const [t, l] = cellules(csv); return l[t.indexOf(titre)]; };

describe('export « Corrections » : les nombres avec la virgule', () => {
  const rang = (champ, valeur_lue, valeur) => ({ champ, valeur_lue, valeur, genre: 'correction', par_ou: 'ecran', en_vigueur: true, facture_id: 'f', ligne_id: champ.startsWith('ligne_') ? 'l1' : null });
  const lire = (x) => { const csv = correctionsCsv([x]); return [cellule(csv, 'Lu sur la facture'), cellule(csv, 'Corrigé en')]; };
  test('montant, quantité, prix, pourcentage : virgule, décimales gardées, négatif sans apostrophe', () => {
    assert.deepEqual(lire(rang('montant_ht', '1200.50', '1234.00')), ['1200,50', '1234,00']);
    assert.deepEqual(lire(rang('ligne_quantite', '12.5', '-2')), ['12,5', '-2']);
    assert.deepEqual(lire(rang('ligne_prix_unitaire_ht', '0.0025', '-12.50')), ['0,0025', '-12,50']);
    assert.deepEqual(lire(rang('ligne_taux_tva', '5.5', '20')), ['5,5', '20']);
  });
  test('un texte reste tel quel (numéro « 12.5 », formule neutralisée)', () => {
    assert.deepEqual(lire(rang('numero', '12.5', '=1+1')), ['12.5', "'=1+1"]);
  });
});

describe('exports du tableau de bord des achats : aucune valeur perdue à l’arrondi', () => {
  test('décisions : coefficient et contenu gardent leurs décimales', () => {
    const csv = csvDe(fichierDecisionsHausses([{ coefficient_decision: 0.001 }]));
    assert.equal(cellule(csv, 'Coefficient'), '0,001');
    assert.equal(cellule(csv, 'Contenu (en unité de référence)'), '1000,00');
    const tiers = csvDe(fichierDecisionsHausses([{ coefficient_decision: 30 }]));
    assert.equal(cellule(tiers, 'Coefficient'), '30,00');
    assert.equal(cellule(tiers, 'Contenu (en unité de référence)'), '0,03333');
  });
  test('un prix de quelques millièmes n’est jamais écrit « 0,00 » ; un prix ordinaire garde 2 décimales', () => {
    assert.equal(cellule(csvDe(fichierDecisionsHausses([{ prix_decision: 0.002 }])), 'Prix décidé'), '0,0020');
    assert.equal(cellule(csvDe(fichierDecisionsHausses([{ prix_decision: 3.534 }])), 'Prix décidé'), '3,53');
    assert.equal(cellule(csvDe(fichierResultatsDecisions([{ prix_obtenu: 0.0024, prix_avant: 0.003 }])), 'Prix convenu'), '0,0024');
    assert.equal(cellule(csvDe(fichierContestations([{ prix_negocie: 0.002, prix_facture: 0.004 }])), 'Prix facturé'), '0,0040');
    assert.equal(cellule(csvDe(fichierLignesAchat([{ prix_net: 0.002, quantite: 5000, montant_ht: 10 }])), 'Prix payé'), '0,0020');
    assert.equal(cellule(csvDe(fichierArticles([{ prix_premier: 0.002, prix_dernier: 0.003 }])), 'Dernier prix'), '0,0030');
  });
  test('détail des négociations (menu Fournisseurs) : même règle, jamais « [object Object] »', () => {
    const f = fichierNegociationsDetail([{ etat_discussion: 'terminee', etat: 'terminee', fournisseur: 'Marchand', prix_avant: 0.003, prix_obtenu: 0.002 }]);
    const csv = csvFournisseurs(f.entetes, f.lignes);
    assert.equal(cellule(csv, 'Dernier prix facturé'), '0,0030');
    assert.equal(cellule(csv, 'Prix convenu'), '0,0020');
    assert.doesNotMatch(csv, /object/);
  });
});
