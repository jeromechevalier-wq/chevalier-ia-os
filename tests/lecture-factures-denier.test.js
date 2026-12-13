// Fournisseur Denier : règle propre (lecture par code, sans IA), contrôle « Destinataire » plus juste, SIRET relu sur l'image. Aucun appel réseau ; textes fictifs (espace, chantiers, numéros inventés).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture } from '../functions/src/base/lecture-factures/moteur.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleDestinataire, nomAvecEtablissement } from '../js/modules/achatsfactures/controles.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

// Mise en page du fournisseur (texte mal encodé comme dans le vrai PDF), contenu inventé.
const FACTURE = [[
  'ESPACE EXEMPLE', 'Atelier Relais', 'ZA Les Exemples', '04000 | VILLETEST',
  'Date | N∞ | Client | FACTURE | Mode | de RÈglement | EchÈance | Monnaie',
  '31/01/2026 | 11111 | 900000001 | VIREMENT BANCAIRE | 25/02/2026 | Eur',
  'Code | DÈsignation | QuantitÈ | Prix unit | Remise | Prix unit | TOTAL',
  'Article | Brut HT | % | Net | HT | HT',
  'B.L | N∞ | 0BD00001 DU | 08/01/2026',
  'ZMB | MÈlange | bÈton | 0/16 | dÈpÙt | 1,000 | 40,000 | 30,000 | 28,000 | 28,00',
  'B.L | N∞ | 0BD00002 DU | 09/01/2026',
  'CHANTIER | EXEMPLE',
  'ZB02 | Sable | broyÈ | 0/2 | 2,000 | 42,500 | 30,000 | 29,750 | 59,50',
  'G | Gravats | 1,500 | 15,000 | 15,000 | 22,50',
  'TOTAL HT: | 110,00',
  'Sarl | Jean | DENIER | au | capital | de | 384 | 000Ä | TOTAL TVA: | 22,00',
  'Montant | HT | Taux | Montant | TVA | RCS | MANOSQUE | TOTAL TTC: | 132,00',
  '110,00 | 20,00 | 22,00',
  'SIRET | : | 329 | 633 | 028 | 00017 | REGLEMENT: | 0,00',
  'TVA | : | FR | 04 | 329 | 633 | 028',
  'FACTURE | : | 900000001',
]];
const lire = (rangees, client = faux(), plus = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client, ...plus });

describe('D1. Reconnaissance : par le SIREN ou la mention légale, jamais par le nom seul', () => {
  test('D1.1 le fichier est repéré et branché après SIMC', () => {
    assert.deepEqual(REGLES_FOURNISSEURS.map((r) => r.id), ['simc', 'denier']);
  });
  test('D1.2 SIREN écrit en cellules, ou « Sarl Jean DENIER » ; le nom « Denier » seul ne suffit pas', () => {
    assert.equal(regleDuFournisseur({ texte: 'TVA | : | FR | 04 | 329 | 633 | 028' })?.id, 'denier');
    assert.equal(regleDuFournisseur({ texte: 'Sarl | Jean | DENIER | au | capital' })?.id, 'denier');
    assert.equal(regleDuFournisseur({ nom: 'Denier Energies' }), null);
    assert.equal(regleDuFournisseur({ texte: 'Le client Denier a appelé' }), null);
  });
});

describe('D2. Lecture par code de la facture Denier (aucun appel IA)', () => {
  test('D2.1 fournisseur, totaux, lignes avec remise, BL, chantier, prix brut, client', async () => {
    const lu = await lire(FACTURE);
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.autres.length, lu.avertissements], [true, 0, 'denier', 0, []]);
    assert.deepEqual([lu.scan.fournisseur, lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['Sarl Jean DENIER (Groupe Denier Energies)', '900000001', '2026-01-31', 110, 22, 132]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siret, x.fournisseur.siren, x.echeance, x.lecture], ['32963302800017', '329633028', '2026-02-25', 'code']);
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.quantite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht, l.taux_tva]),
      [['ZMB', 1, 28, 30, 28, 20], ['ZB02', 2, 29.75, 30, 59.5, 20], ['G', 1.5, 15, null, 22.5, 20]]);
    assert.equal(lu.lignes[0].designation, 'Mélange béton 0/16 dépôt');
    assert.deepEqual(x.bons.map((b) => [b.numero, b.date, b.chantier, b.premiere_ligne, b.derniere_ligne]), [['0BD00001', '2026-01-08', null, 1, 1], ['0BD00002', '2026-01-09', 'EXEMPLE', 2, 3]]);
    assert.deepEqual(x.prix_catalogue, { 1: 40, 2: 42.5 });
    assert.deepEqual([x.destinataire.nom, x.destinataire.adresse], ['ESPACE EXEMPLE Atelier Relais', 'ZA Les Exemples 04000 VILLETEST']);
  });
  test('D2.2 somme qui ne tombe pas juste : l\'IA relit, la lecture par code reste signalée (comme SIMC)', async () => {
    const fausse = [FACTURE[0].map((r) => r.replace('110,00', '111,00').replace('132,00', '133,20').replace('22,00', '22,20'))];
    const c = faux({ ...BASE, numero: '900000001' }, { ...BASE, numero: '900000001' });
    const lu = await lire(fausse, c);
    assert.equal(lu.ok, true);
    assert.ok(lu.scan.extraction.avertissements.includes('lecture_par_code_incomplete'));
    assert.equal(lu.scan.fournisseur, 'Sarl Jean DENIER (Groupe Denier Energies)');
  });
  test('D2.3 numéro de facture non reconnu : lecture de tout le monde, avec la consigne du fournisseur', async () => {
    const sansEntete = [FACTURE[0].filter((r) => !/^31\/01|^FACTURE/.test(r))];
    const c = faux({ ...BASE, lignes: [{ designation: 'x', total_ht: 100 }] });
    const lu = await lire(sansEntete, c);
    assert.deepEqual([lu.ok, lu.regle_fournisseur, c.vus.length], [true, 'denier', 1]);
    assert.match(c.vus[0].messages[0].content[0].text, /Denier Énergies/);
  });
  test('D2.4 non-régression SIMC : une facture SIMC reste lue par la règle SIMC', async () => {
    const siren = REGLES_FOURNISSEURS[0].sirens[0];
    const haut = ['EDFP01ED.SIMCFE.pdf;;LOGIQUE;;', 'No Siret (FR) : 123 456 782 00010', 'MATERIAUX | SIMC AGENCE EXEMPLE', '1 RUE | DU DEPOT', '00000 | VILLE', 'Tel : 0100000000 | / Fax : | CLIENT EXEMPLE', '2 RUE EXEMPLE', 'SAS MATERIAUX | SIMC SAS', '75000 VILLETEST', `RCS VILLE | ${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)} 00011`,
      '11111 | 900000001 | 30 AVRIL | 2026 | 31/05/26 | 1', 'Ref.art. | Designation | Quantite | UF | Prix un. | Prix net Montant HT Tva',
      '08/04 BL No | 1111-001 (0001) | Chantier : exemple', '1001 SAC INVENTE 25KG | 10 U | 12,00 | 10,00 | 100,00 | 1',
      'ESCOMPTE PAIEMENT COMPTANT:NEANT', 'TOTAL HT = 100,00 TOTAL HT EC = 0,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', '900000001 | 120,00 EUR'];
    const lu = await lire([haut]);
    assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.appels.length, lu.scan.fournisseur, lu.lignes.length], [true, 'simc', 0, 'MATERIAUX SIMC', 1]);
  });
  test('D2.5 la lecture de tout le monde ne change pas : sans remise lue, remise_pct reste null', async () => {
    const lu = await lire([['Facture Exemple numero A1 total 120 EUR pour des tubes']], faux({ ...BASE, lignes: [{ designation: 'Tube', total_ht: 100, taux_tva: 20, remise_pct: 0 }] }));
    assert.equal(lu.lignes[0].remise_pct, null);
  });
});

describe('D3. Contrôle « Destinataire » : le nom de l\'espace avec un ajout d\'établissement', () => {
  const IDENT = { nom: 'Espace Exemple', noms: ['Espace Exemple'], siren: '123456782', siret: null, adresseMots: [], adresses: [{ rue: 'za les exemples', cp: '04000' }] };
  const dest = (d, ident = IDENT) => controleDestinataire({ destinataire: { nom: null, siret: null, siren: null, adresse: null, ...d } }, ident);
  test('D3.1 « Espace Exemple Atelier Relais » est reconnu (orange, jamais vert) ; accents et casse ignorés', () => {
    const c = dest({ nom: 'ESPACE EXEMPLE Atelier Relais' });
    assert.deepEqual([c.etat, c.phrase], ['alerte', 'Sans SIREN ni SIRET : nom concordant']);
    assert.equal(dest({ nom: 'SARL Espace Exemple Dépôt de Villetest' }).etat, 'alerte');
  });
  test('D3.2 une vraie anomalie reste : « Services », autre société, autre adresse', () => {
    assert.equal(dest({ nom: 'Espace Exemple Services' }).etat, 'anomalie');
    assert.equal(dest({ nom: 'Autre Société', adresse: '5 rue Autre 13000 Marseille' }).etat, 'anomalie');
    assert.equal(nomAvecEtablissement('Atelier Espace Exemple', 'Espace Exemple'), false);
    assert.equal(nomAvecEtablissement('Espace Exemple', 'Espace Exemple'), false, 'le nom exact est déjà reconnu par nomEssentiel');
  });
  test('D3.3 nom d\'une personne mais adresse de l\'espace : pas une anomalie, texte neutre', () => {
    const c = dest({ nom: 'Personne Fictive', adresse: 'ZA Les Exemples 04000 VILLETEST' });
    assert.deepEqual([c.etat, c.phrase], ['alerte', 'Sans SIREN ni SIRET : adresse concordante, nom lu différent (« Personne Fictive »)']);
  });
  test('D3.5 « ESPACE04 » = « ESPACE 04 » = « Espace-04 » (espaces, tirets, casse, accents ignorés) ; avec l\'adresse de l\'espace : vert', () => {
    const ident = { nom: 'Espace 04', noms: ['Espace 04'], siren: '123456782', siret: null, adresseMots: [], adresses: [{ rue: 'za les exemples', cp: '04000' }] };
    for (const n of ['ESPACE04', 'ESPACE 04', 'Espace-04', 'éspace 04']) {
      assert.equal(dest({ nom: n }, ident).etat, 'alerte', n);
      const c = dest({ nom: n, adresse: 'ZA Les Exemples 04000 VILLETEST' }, ident);
      assert.deepEqual([c.etat, c.phrase], ['ok', 'Nom et adresse concordants'], n);
    }
    assert.equal(dest({ nom: 'Espace 05', adresse: 'ZA Les Exemples 04000 VILLETEST' }, ident).phrase.startsWith('Sans SIREN ni SIRET : adresse concordante, nom lu différent'), true);
  });
  test('D3.4 un SIREN différent reste une anomalie même avec le bon nom', () => {
    assert.equal(dest({ nom: 'Espace Exemple Atelier Relais', siren: '500000021' }).etat, 'anomalie');
  });
});

describe('D4. SIRET relu sur l\'image : alerte seulement si le numéro n\'est pas déjà écrit dans le texte', () => {
  const SIRET = '12345678200010';
  const sansNumero = { ...BASE, fournisseur: 'Fournisseur Exemple', siret: null };
  const image = (siret) => ({ fournisseur: { nom: 'Fournisseur Exemple', siret, siren: null, adresse: null } });
  test('D4.1 numéro relu identique à celui du texte : aucune alerte', async () => {
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Facture Exemple A1 120 EUR tubes Vendeur ${SIRET}`, image: true }) }, client: faux(sansNumero, image(SIRET)), espace: { siren: '999999999', noms: ['Espace Exemple'] } });
    assert.equal(lu.scan.extraction.fournisseur.siret, SIRET);
    assert.ok(!lu.avertissements.includes('identite_completee_par_image'));
  });
  test('D4.2 numéro absent du texte, lu seulement sur l\'image : l\'alerte reste', async () => {
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Exemple A1 120 EUR tubes pour un voisin', image: true }) }, client: faux(sansNumero, image(SIRET)), espace: { siren: '999999999', noms: ['Espace Exemple'] } });
    assert.ok(lu.avertissements.includes('identite_completee_par_image'));
  });
});
