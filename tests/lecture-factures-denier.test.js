// Règle propre à un fournisseur (Denier), contrôle « Destinataire » et SIRET relu sur l'image. Aucun appel réseau ; tout est inventé (espace, codes, taux, montants, numéros).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleDestinataire } from '../js/modules/achatsfactures/controles.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const DENIER = REGLES_FOURNISSEURS.find((r) => r.id === 'denier');
const SIREN = DENIER.sirens[0];
const SIREN_ECRIT = `${SIREN.slice(0, 3)} | ${SIREN.slice(3, 6)} | ${SIREN.slice(6)}`;

// Mise en page du fournisseur (texte mal encodé comme dans un vrai PDF), contenu inventé : remise de 12 %, codes et montants fictifs.
const FACTURE = [[
  'CLIENT EXEMPLE', 'Annexe Nord', 'ZA Les Exemples', '00000 | VILLETEST',
  'Date | N∞ | Client | FACTURE | Mode | de RÈglement | EchÈance | Monnaie',
  '31/01/2026 | 11111 | 900000001 | VIREMENT BANCAIRE | 25/02/2026 | Eur',
  'Code | DÈsignation | QuantitÈ | Prix unit | Remise | Prix unit | TOTAL',
  'Article | Brut HT | % | Net | HT | HT',
  'B.L | N∞ | 0BD00001 DU | 08/01/2026',
  'ART1 | MÈlange | exemple | dÈpÙt | 1,000 | 40,000 | 12,000 | 35,200 | 35,20',
  'B.L | N∞ | 0BD00002 DU | 09/01/2026',
  'CHANTIER | EXEMPLE',
  'ART2 | Produit | exemple | B | 2,000 | 50,000 | 12,000 | 44,000 | 88,00',
  'G | Gravats | 1,500 | 15,000 | 15,000 | 22,50',
  'TOTAL HT: | 145,70',
  'Sarl | Exemple | DENIER | au | capital | de | 100 | 000Ä | TOTAL TVA: | 29,14',
  'Montant | HT | Taux | Montant | TVA | RCS | VILLETEST | TOTAL TTC: | 174,84',
  '145,70 | 20,00 | 29,14',
  `SIRET | : | ${SIREN_ECRIT} | 00017 | REGLEMENT: | 0,00`,
  'FACTURE | : | 900000001',
]];
const sans = (re) => [FACTURE[0].filter((r) => !re.test(r))];
const lire = (rangees, client = faux(), plus = {}, image = false) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees, image }) }, client, ...plus });

describe('D1. Reconnaissance : par le SIREN, jamais par une mention de texte', () => {
  test('D1.1 le fichier est branché après SIMC', () => assert.deepEqual(REGLES_FOURNISSEURS.map((r) => r.id), ['simc', 'denier', 'sylvestre', 'durance', 'fournisseur-facturx']));
  test('D1.2 SIREN écrit en cellules : reconnu ; le nom ou une mention seule ne suffit pas', () => {
    assert.equal(regleDuFournisseur({ texte: `TVA | : | FR | 04 | ${SIREN_ECRIT}` })?.id, 'denier');
    assert.equal(regleDuFournisseur({ nom: 'Denier Energies' }), null);
    assert.equal(regleDuFournisseur({ texte: 'Le client Denier a appelé' }), null);
    assert.equal(regleDuFournisseur({ texte: 'Chantier : Sarl Exemple Denier depot, facture 77' }), null);
  });
  test('D1.3 la facture d\'un AUTRE fournisseur qui cite ce SIREN ailleurs que dans le pied du vendeur : lecture de tout le monde, fournisseur lu par l\'IA', async () => {
    const autre = [['Facture Autre Fournisseur numero A1 total 120 EUR', `Chantier : travaux pour ${SIREN_ECRIT}`, 'Sarl | Exemple | DENIER | au | capital', 'FACTURE | : | 77']];
    const c = faux({ ...BASE, fournisseur: 'Autre Fournisseur' });
    const lu = await lire(autre, c);
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, lu.scan.fournisseur, c.vus.length], [true, 'ia', 'Autre Fournisseur', 1]);
  });
});

describe('D2. Lecture par code de la facture (aucun appel IA)', () => {
  test('D2.1 fournisseur lu dans le pied, totaux, remise, BL, chantier, prix brut de chaque ligne, client', async () => {
    const lu = await lire(FACTURE);
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.autres.length, lu.avertissements], [true, 0, 'denier', 0, []]);
    assert.deepEqual([lu.scan.fournisseur, lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['Sarl Exemple DENIER', '900000001', '2026-01-31', 145.7, 29.14, 174.84]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siret, x.fournisseur.siren, x.echeance, x.lecture], [`${SIREN}00017`, SIREN, '2026-02-25', 'code']);
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.quantite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht, l.taux_tva]),
      [['ART1', 1, 35.2, 12, 35.2, 20], ['ART2', 2, 44, 12, 88, 20], ['G', 1.5, 15, null, 22.5, 20]]);
    assert.equal(lu.lignes[0].designation, 'Mélange exemple dépôt', 'accents réparés');
    assert.deepEqual(x.bons.map((b) => [b.numero, b.date, b.chantier, b.premiere_ligne, b.derniere_ligne]), [['0BD00001', '2026-01-08', null, 1, 1], ['0BD00002', '2026-01-09', 'EXEMPLE', 2, 3]]);
    assert.deepEqual(x.prix_catalogue, { 1: 40, 2: 50, 3: 15 }, 'le prix imprimé de chaque ligne, remise ou non');
    assert.deepEqual([x.destinataire.nom, x.destinataire.adresse], ['CLIENT EXEMPLE Annexe Nord', 'ZA Les Exemples 00000 VILLETEST']);
  });
  test('D2.2 somme fausse : l\'IA relit ; la relecture juste est gardée mais le fournisseur reste celui du pied de page', async () => {
    const fausse = [FACTURE[0].map((r) => r.replace('145,70', '146,70').replace('174,84', '176,04').replace('29,14', '29,34'))];
    const relu = { ...BASE, fournisseur: 'Autre Nom', numero: '900000001', date: '2026-01-31', total_ht: 146.7, total_tva: 29.34, total_ttc: 176.04, lignes: [{ designation: 'x', total_ht: 146.7, taux_tva: 20 }] };
    const lu = await lire(fausse, faux(relu, relu));
    assert.equal(lu.ok, true);
    assert.equal(lu.scan.fournisseur, 'Sarl Exemple DENIER');
    assert.equal(lu.scan.extraction.lecture, 'ia');
    assert.equal(lu.lignes.length, 1);
  });
  test('D2.3 numéro de facture non reconnu : lecture de tout le monde avec la consigne du fournisseur (sans nom imposé)', async () => {
    const c = faux({ ...BASE, lignes: [{ designation: 'x', total_ht: 100 }] });
    const lu = await lire(sans(/^31\/01|^FACTURE/), c);
    assert.deepEqual([lu.ok, lu.regle_fournisseur, c.vus.length], [true, 'denier', 1]);
    assert.match(c.vus[0].messages[0].content[0].text, /Denier Énergies/);
    assert.doesNotMatch(c.vus[0].messages[0].content[0].text, /"fournisseur" vaut/);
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
  test('D2.5 un avoir (mot « AVOIR ») n\'est jamais rangé en facture par la règle : la lecture de tout le monde décide', async () => {
    const avoir = [['AVOIR', ...FACTURE[0]]];
    const c = faux({ ...BASE, lignes: [{ designation: 'x', total_ht: -100 }], total_ht: -100, total_tva: -20, total_ttc: -120 });
    const lu = await lire(avoir, c);
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, c.vus.length, lu.scan.type_document], [true, 'ia', 1, 'avoir']);
    const negatif = [FACTURE[0].map((r) => r.replace('TOTAL HT: | 145,70', 'TOTAL HT: | -145,70'))];
    const c2 = faux({ ...BASE });
    assert.equal((await lire(negatif, c2)).scan.extraction.lecture, 'ia');
  });
  test('D2.6 deux taux de TVA : taux des lignes non relevés, avertissement dit', async () => {
    const deux = [FACTURE[0].map((r) => (r === '145,70 | 20,00 | 29,14' ? '100,00 | 20,00 | 20,00\n45,70 | 10,00 | 4,57' : r)).flatMap((r) => r.split('\n')).map((r) => r.replace('29,14', '24,57').replace('174,84', '170,27'))];
    const lu = await lire(deux);
    assert.deepEqual([lu.scan.extraction.lecture, lu.lignes.map((l) => l.taux_tva), lu.scan.extraction.avertissements], ['code', [null, null, null], ['taux_tva_multiples']]);
  });
  test('D2.7 une ligne sans code : pas de référence inventée', async () => {
    const f = [FACTURE[0].map((r) => r.replace('G | Gravats |', 'Frais | livraison |'))];
    const lu = await lire(f);
    assert.deepEqual([lu.lignes[2].reference_fournisseur, lu.lignes[2].designation], [null, 'Frais livraison']);
  });
  test('D2.8 un nom de client qui commence par un chiffre reste le nom', async () => {
    const f = [FACTURE[0].map((r) => (r === 'CLIENT EXEMPLE' ? '2B CONSTRUCTION' : r))];
    const lu = await lire(f);
    assert.equal(lu.scan.extraction.destinataire.nom, '2B CONSTRUCTION Annexe Nord');
  });
  test('D2.9 l\'IBAN et l\'adresse du fournisseur, absents du texte, sont complétés sur l\'image (un seul appel, IBAN à clé juste)', async () => {
    const c = faux({ fournisseur: { adresse: '1 rue Exemple 00000 Villetest', iban: 'FR76 3000 6000 0112 3456 7890 189' } });
    const lu = await lire(FACTURE, c, {}, true);
    const x = lu.scan.extraction;
    assert.deepEqual([c.vus.length, x.lecture, x.iban, x.fournisseur.adresse], [1, 'code', 'FR7630006000011234567890189', '1 rue Exemple 00000 Villetest']);
    assert.deepEqual(lu.lignes.length, 3);
    const faux2 = await lire(FACTURE, faux({ fournisseur: { adresse: null, iban: 'FR7630006000011234567890188' } }), {}, true);
    assert.equal(faux2.scan.extraction.iban, null, 'IBAN à clé fausse : jamais gardé');
    const sansImage = faux();
    await lire(FACTURE, sansImage, {}, false);
    assert.equal(sansImage.vus.length, 0, 'sans image dans le PDF : aucun appel');
  });
  test('D2.10 lecture de tout le monde : une remise 0 ou incohérente n\'est jamais rangée comme une vraie ; cohérente (prix net) : gardée', () => {
    const ligne = (o) => mettreEnForme({ ...BASE, lignes: [{ designation: 'Tube', taux_tva: 20, ...o }] });
    assert.equal(ligne({ quantite: 1, prix_unitaire_ht: 100, total_ht: 100, remise_pct: 0 }).lignes[0].remise_pct, null);
    const net = ligne({ quantite: 2, prix_unitaire_ht: 70, total_ht: 140, remise_pct: 30 });
    assert.deepEqual([net.lignes[0].remise_pct, net.remiseAVerifier], [30, undefined]);
    // Prix brut + remise qui retombent sur le total (L4) : le net est recalculé et rangé, sans alerte ; qui ne retombent pas : remise écartée et signalée.
    const brutJuste = ligne({ quantite: 1, prix_unitaire_ht: 100, total_ht: 70, remise_pct: 30 });
    assert.deepEqual([brutJuste.lignes[0].remise_pct, brutJuste.lignes[0].prix_unitaire_ht, brutJuste.remiseAVerifier], [30, 70, undefined]);
    const brut = ligne({ quantite: 1, prix_unitaire_ht: 100, total_ht: 80, remise_pct: 30 });
    assert.deepEqual([brut.lignes[0].remise_pct, brut.remiseAVerifier], [null, true]);
  });
  test('D2.11 de bout en bout : la remise écartée est signalée « remise_a_verifier »', async () => {
    const c = faux({ ...BASE, total_ht: 80, total_tva: 16, total_ttc: 96, lignes: [{ designation: 'Tube', quantite: 1, prix_unitaire_ht: 100, remise_pct: 30, total_ht: 80, taux_tva: 20 }] });
    const lu = await lire([['Facture Exemple numero A1 total 84 EUR pour des tubes']], c);
    assert.ok(lu.avertissements.includes('remise_a_verifier'));
    assert.equal(lu.lignes[0].remise_pct, null);
  });
});

describe('D3. Contrôle « Destinataire » : vert pour un nom IDENTIQUE ; « Nom et adresse concordants » seulement avec l\'adresse de la fiche (B7)', () => {
  const ADR = { rue: 'za les exemples', cp: '00000' };
  const ident = (o = {}) => ({ nom: 'Espace Exemple', noms: ['Espace Exemple'], siren: '123456782', siret: null, adresseMots: [], adresses: [ADR], ...o });
  const dest = (d, i = ident()) => controleDestinataire({ destinataire: { nom: null, siret: null, siren: null, adresse: null, ...d } }, i);
  const BONNE = 'ZA Les Exemples 00000 VILLETEST';
  test('D3.1 nom identique (espaces, tirets, casse, accents ignorés) + rue et code postal : vert', () => {
    for (const n of ['Espace Exemple', 'ESPACE EXEMPLE', 'Espace-Exemple', 'éspace exemple']) {
      const c = dest({ nom: n, adresse: BONNE });
      assert.deepEqual([c.etat, c.phrase], ['ok', 'Nom et adresse concordants'], n);
    }
    const court = ident({ noms: ['Espace 00'] });
    for (const n of ['ESPACE00', 'ESPACE 00', 'Espace-00']) assert.equal(dest({ nom: n, adresse: BONNE }, court).etat, 'ok', n);
  });
  test('D3.2 nom identique sans adresse : vert « Nom concordant » (B7, 22/12/2026)', () => {
    const c = dest({ nom: 'ESPACE EXEMPLE' });
    assert.deepEqual([c.etat, c.phrase], ['ok', 'Nom concordant']);
  });
  test('D3.3 un nom différent, même avec l\'adresse de l\'espace, n\'est jamais vert : sociétés sœurs, ajouts, personne', () => {
    for (const n of ['Espace Exemple Bureau d\'Etudes', 'SARL Espace Exemple Agence Immobiliere', 'Espace Exemple Annexe Nord', 'Espace Exemple Services', 'Espace Exemple Magasin Bio', 'Personne Fictive']) {
      const c = dest({ nom: n, adresse: BONNE });
      assert.equal(c.etat, 'alerte', n);
      assert.equal(c.phrase, 'Destinataire à vérifier : l’adresse correspond, mais le nom lu est différent', n);
    }
  });
  test('D3.4 un ajout d\'établissement se déclare dans les noms acceptés de l\'espace (réglage), pas deviné', () => {
    const declare = ident({ noms: ['Espace Exemple', 'Espace Exemple Annexe Nord'] });
    assert.equal(dest({ nom: 'ESPACE EXEMPLE Annexe Nord', adresse: BONNE }, declare).etat, 'ok');
    assert.equal(dest({ nom: 'ESPACE EXEMPLE Annexe Nord' }, ident()).etat, 'anomalie');
  });
  test('D3.5 forme juridique différente : jamais vert (la SCI et la société d\'exploitation sont deux entités)', () => {
    const scop = ident({ noms: ['SCOP Espace Exemple'] });
    assert.equal(dest({ nom: 'SCI Espace Exemple', adresse: BONNE }, scop).etat, 'alerte');
    assert.equal(dest({ nom: 'SCOP Espace Exemple', adresse: BONNE }, scop).etat, 'ok');
    assert.equal(dest({ nom: 'Espace Exemple', adresse: BONNE }, scop).etat, 'ok', 'une forme d\'un seul côté ne contredit pas');
  });
  test('D3.6 la ville seule ou un mot d\'adresse ne donnent jamais « Nom et adresse concordants » ; code postal ou rue manquants non plus (B7 : le nom seul est vert « Nom concordant »)', () => {
    const ville = ident({ adresses: [], adresseMots: ['villetest'] });
    const nomSeul = (c, m) => assert.deepEqual([c.etat, c.phrase], ['ok', 'Nom concordant'], m);
    nomSeul(dest({ nom: 'Espace Exemple', adresse: '99 avenue Autre 13000 Villetest' }, ville), 'ville seule');
    nomSeul(dest({ nom: 'Espace Exemple', adresse: BONNE }, ville), 'mot d\'adresse');
    nomSeul(dest({ nom: 'Espace Exemple', adresse: '13000 Grandvilletestois' }, ville), 'ville voisine');
    nomSeul(dest({ nom: 'Espace Exemple', adresse: 'ZA Les Exemples VILLETEST' }), 'code postal absent');
    nomSeul(dest({ nom: 'Espace Exemple', adresse: '99 avenue Autre 00000 VILLETEST' }), 'autre rue');
  });
  test('D3.7 nom court dans les noms acceptés : « Sud Atelier Bois » n\'est pas « Sud »', () => {
    const sud = ident({ noms: ['Sud'] });
    assert.equal(dest({ nom: 'Sud Atelier Bois', adresse: BONNE }, sud).etat, 'alerte');
    assert.equal(dest({ nom: 'Sud', adresse: BONNE }, sud).etat, 'ok');
  });
  test('D3.8 autre société et autre adresse : anomalie ; un SIREN différent : anomalie même avec le bon nom', () => {
    assert.equal(dest({ nom: 'Autre Société', adresse: '5 rue Autre 13000 Marseille' }).etat, 'anomalie');
    assert.equal(dest({ nom: 'Espace Exemple', siren: '500000021', adresse: BONNE }).etat, 'anomalie');
  });
});

describe('D4. SIRET relu sur l\'image : alerte sauf si le numéro entier est déjà écrit comme un nombre à part entière dans le texte', () => {
  const SIRET = '12345678200010';
  const AUTRE_SIRET = '73282932000074';
  const sansNumero = { ...BASE, siret: null };
  const image = { fournisseur: { nom: 'Fournisseur Exemple', siret: SIRET, siren: null, adresse: null } };
  const essai = (texte) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Facture Exemple A1 120 EUR tubes ${texte}`, image: true }) }, client: faux(sansNumero, image), espace: { siren: '999999999', noms: ['Espace Exemple'] } });
  test('D4.1 numéro relu identique à celui du texte (solide ou en groupes) : aucune alerte', async () => {
    for (const t of [`Vendeur ${SIRET}`, 'Vendeur 123 456 782 00010']) {
      const lu = await essai(t);
      assert.equal(lu.scan.extraction.fournisseur.siret, SIRET);
      assert.ok(!lu.avertissements.includes('identite_completee_par_image'), t);
    }
  });
  test('D4.2 numéro absent du texte : l\'alerte reste', async () => {
    assert.ok((await essai('pour un voisin')).avertissements.includes('identite_completee_par_image'));
  });
  test('D4.3 des nombres sans rapport qui se suivent ne forment pas le numéro', async () => {
    assert.ok((await essai('ref 12345 tel 67 82 00 01 00')).avertissements.includes('identite_completee_par_image'));
    assert.ok((await essai('colis 9912345678200010999')).avertissements.includes('identite_completee_par_image'));
  });
  test('D4.4 seul le SIREN est écrit (numéro de TVA) : les 5 derniers chiffres viennent de l\'image seule, l\'alerte reste', async () => {
    assert.ok((await essai('TVA FR 04 123 456 782')).avertissements.includes('identite_completee_par_image'));
  });
  test('D4.5 le texte porte aussi le SIREN d\'un tiers (autre entreprise à la clé juste) : l\'alerte reste', async () => {
    assert.ok((await essai(`Vendeur ${SIRET} transporteur ${AUTRE_SIRET}`)).avertissements.includes('identite_completee_par_image'));
  });
});
