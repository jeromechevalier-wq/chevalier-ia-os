// Lecture des factures : frais de pied de facture, bloc destinataire, règles propres à un fournisseur (SIMC). Aucun appel réseau, tout est inventé (exemples à 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, defautsLecture, CONSIGNE_LECTURE, consigneAvec } from '../functions/src/base/lecture-factures/moteur.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleDestinataire } from '../js/modules/achatsfactures/controles.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 80, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const texteConsigne = (d) => d.messages[0].content[0].text;

describe('1. Frais de pied de facture', () => {
  test('1.1 un frais fixe hors du tableau devient une ligne avec sa TVA, et la somme des lignes retombe sur le HT', () => {
    const f = mettreEnForme({ ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    assert.equal(f.lignes.length, 2);
    assert.deepEqual([f.lignes[1].designation, f.lignes[1].montant_ht, f.lignes[1].taux_tva, f.lignes[1].quantite, f.lignes[1].prix_unitaire_ht], ['Frais fixe', 20, 20, null, null]);
    assert.deepEqual(defautsLecture(f), []);
    assert.deepEqual(defautsLecture(mettreEnForme(BASE)), ['lignes'], 'sans le frais : l\'écart reste visible (le filet est inchangé)');
  });
  test('1.2 pas de double compte : un frais déjà dans le tableau n\'est pas ajouté une seconde fois', () => {
    const deja = { ...BASE, lignes: [...BASE.lignes, { designation: 'Frais fixe', total_ht: 20, frais: true }] };
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }] }).lignes.length, 2);
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais de port', total_ht: 20 }] }).lignes.length, 2, 'même montant que la ligne « Frais fixe » : doublon');
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }, { designation: 'Frais fixe', total_ht: 20 }] }).lignes.length, 2);
  });
  test('1.3 aucune confusion avec les totaux, la TVA, un acompte ; rien d\'inventé (montant ou désignation absents)', () => {
    const f = mettreEnForme({ ...BASE, frais_pied: [
      { designation: 'Total HT', total_ht: 100 }, { designation: 'TVA 20 %', total_ht: 20 }, { designation: 'Net à payer TTC', total_ht: 120 }, { designation: 'Acompte versé', total_ht: 50 },
      { designation: 'Transport', total_ht: null }, { designation: '', total_ht: 5 }, null, 'texte',
    ] });
    assert.equal(f.lignes.length, 1);
  });
  test('1.4 transport, port, éco-participation, consigne : chacun est une ligne avec sa TVA ; TVA absente = null', () => {
    const f = mettreEnForme({ ...BASE, total_ht: 130, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }], frais_pied: [
      { designation: 'Transport', total_ht: 10, taux_tva: 20 }, { designation: 'Éco-participation', total_ht: 5, taux_tva: 5.5 }, { designation: 'Consigne', total_ht: 15 }] });
    assert.deepEqual(f.lignes.slice(1).map((l) => [l.designation, l.montant_ht, l.taux_tva]), [['Transport', 10, 20], ['Éco-participation', 5, 5.5], ['Consigne', 15, null]]);
  });
  test('1.5 de bout en bout : DeepSeek lit le frais de pied, un seul appel, pas de passage au secours', async () => {
    const c = faux({ ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple '.repeat(5) }) }, client: c });
    assert.deepEqual([lu.ok, lu.secours, c.vus.length, lu.lignes.length], [true, false, 1, 2]);
    assert.match(texteConsigne(c.vus[0]), /frais_pied/);
  });
});

describe('2. Bloc destinataire', () => {
  const IDENTITE = { nom: 'Maison Exemple', noms: ['Maison Exemple'], siren: '123456782', siret: '12345678200010', adresseMots: ['rue exemple'] };
  test('2.1 nom, adresse, SIREN et SIRET écrits dans la forme lue par le contrôle « Destinataire »', () => {
    const f = mettreEnForme({ ...BASE, destinataire: { nom: 'Maison Exemple', adresse: '1 rue Exemple 75000 Ville', siret: '123 456 782 00010' } });
    assert.deepEqual(f.scan.extraction.destinataire, { nom: 'Maison Exemple', adresse: '1 rue Exemple 75000 Ville', siren: '123456782', siret: '12345678200010' });
    assert.equal(controleDestinataire(f.scan.extraction, IDENTITE).etat, 'ok');
  });
  test('2.2 champ absent = null, jamais inventé ; le bloc est toujours un objet (le contrôle lit d.siren)', () => {
    for (const d of [undefined, null, {}, 'texte', { siret: '12', siren: 'abc' }]) {
      const e = mettreEnForme({ ...BASE, destinataire: d }).scan.extraction.destinataire;
      assert.deepEqual(Object.keys(e), ['nom', 'adresse', 'siren', 'siret']);
      assert.ok(e.siret === null && e.siren === null);
    }
    assert.equal(controleDestinataire(mettreEnForme(BASE).scan.extraction, IDENTITE).etat, 'indisponible');
    assert.equal(mettreEnForme({ ...BASE, destinataire: { siren: '123456782' } }).scan.extraction.destinataire.siren, '123456782');
  });
  test('2.3 la consigne demande le destinataire', () => assert.match(CONSIGNE_LECTURE, /"destinataire"/));
});

describe('3. Règles propres à un fournisseur (SIMC)', () => {
  test('3.1 le fichier est repéré : CODE SPÉCIFIQUE AU FOURNISSEUR en tête, un fichier par fournisseur', async () => {
    const { readFileSync } = await import('node:fs');
    const dossier = new URL('../functions/src/base/lecture-factures/fournisseurs/', import.meta.url);
    assert.match(readFileSync(new URL('simc.js', dossier), 'utf8').split('\n').slice(0, 3).join('\n'), /CODE SPÉCIFIQUE AU FOURNISSEUR SIMC/);
    assert.deepEqual(REGLES_FOURNISSEURS.map((r) => r.id), ['simc']);
  });
  test('3.2 choisie par le nom lu (ou le SIREN d\'une règle), sans effet sur un autre fournisseur', () => {
    assert.equal(regleDuFournisseur({ nom: 'SIMC SAS' })?.id, 'simc');
    assert.equal(regleDuFournisseur({ texte: 'Facture\nSociété SIMC\nTotal' })?.id, 'simc');
    assert.equal(regleDuFournisseur({ nom: 'Fournisseur Exemple' }), null);
    assert.equal(regleDuFournisseur({ texte: 'Simcoe et simcité' }), null, 'un mot qui contient seulement les lettres ne compte pas');
    assert.equal(regleDuFournisseur({}), null);
    const r = [{ id: 'x', sirens: ['123456782'], motsNom: [], consigne: 'c' }];
    assert.equal(regleDuFournisseur({ siret: '12345678200010' }, r)?.id, 'x');
    assert.equal(regleDuFournisseur({ siren: '999999999' }, r), null);
  });
  test('3.3 une facture SIMC reçoit la consigne SIMC (frais fixe de pied, toutes les pages) au MÊME appel ; une autre facture reçoit exactement la consigne commune', async () => {
    const simc = faux({ ...BASE, fournisseur: 'SIMC', frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture SIMC numero A1 total 120 EUR pour des tubes inventes' }) }, client: simc });
    assert.deepEqual([lu.ok, lu.regle_fournisseur, simc.vus.length, lu.lignes.length], [true, 'simc', 1, 2]);
    assert.match(texteConsigne(simc.vus[0]), /frais fixe/i); assert.match(texteConsigne(simc.vus[0]), /TOUTES les pages/);
    assert.equal(texteConsigne(simc.vus[0]), consigneAvec(REGLES_FOURNISSEURS[0]));
    const autre = faux({ ...BASE, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }] });
    const l2 = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Fournisseur Exemple numero A1 total 120 EUR pour des tubes' }) }, client: autre });
    assert.deepEqual([l2.ok, l2.regle_fournisseur, autre.vus.length], [true, null, 1]);
    assert.equal(texteConsigne(autre.vus[0]), CONSIGNE_LECTURE, 'aucune trace de SIMC chez les autres');
    assert.doesNotMatch(texteConsigne(autre.vus[0]), /SIMC/);
  });
  test('3.4 aucun appel IA en plus : SIMC avec comptes faux = principal puis secours, comme toute facture ; secours avec la même consigne', async () => {
    const c = faux({ ...BASE, total_ht: 999 }, { ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture SIMC numero A1 total 120 EUR pour des tubes inventes' }) }, client: c });
    assert.deepEqual([c.vus.length, lu.secours], [2, true]);
    assert.equal(texteConsigne(c.vus[1]), texteConsigne(c.vus[0]));
  });
  test('3.5 limite connue : un PDF scanné (sans texte) n\'a pas de règle fournisseur, faute de savoir de qui il vient avant de le lire', async () => {
    const c = faux({ ...BASE, fournisseur: 'SIMC' });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client: c });
    assert.deepEqual([lu.ok, lu.regle_fournisseur, c.vus.length], [true, null, 1]);
  });
});

describe('4. SIRET du client jamais pris pour celui du fournisseur ; alerte somme des lignes', () => {
  test('4.1 un SIRET identique à celui du destinataire est écarté (null)', () => {
    const f = mettreEnForme({ ...BASE, siret: '12345678200010', destinataire: { nom: 'Client', siret: '12345678200010' } });
    assert.deepEqual([f.scan.extraction.fournisseur.siret, f.scan.extraction.fournisseur.siren], [null, null]);
    assert.equal(mettreEnForme({ ...BASE, siret: '98765432100019', destinataire: { siret: '12345678200010' } }).scan.extraction.fournisseur.siret, '98765432100019');
  });
  test('4.2 somme des lignes différente du HT (secours compris) : avertissement, la lecture est gardée', async () => {
    const mauvaise = { ...BASE, total_ht: 999 };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Exemple numero A1 total 120 EUR pour des tubes' }) }, client: faux(mauvaise, mauvaise) });
    assert.deepEqual([lu.ok, lu.avertissements], [true, ['somme_lignes_differente_ht']]);
  });
});
