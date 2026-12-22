// Règle propre à un fournisseur de quincaillerie (lecture par le code, deux quantités, bons entre étoiles, taxe d'activité polluante = éco-contribution). Aucun appel réseau ; tout est inventé
// (noms, codes, numéros, montants, adresses) : seule la FORME des rangées est celle de ses factures. Le SIREN n'est jamais écrit ici : il est pris dans la règle.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, relevesParPosition, uniteRangee } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { MOTIF_ECO, estEcoContribution } from '../functions/src/base/lecture-factures/eco-contribution.js';
import { MOTIF_ECO as MOTIF_ECO_ECRAN } from '../js/modules/achatsfactures/reperes-facture.js';
import { MOTIF_ECO as MOTIF_ECO_LOT } from '../functions/src/base/factures-reperes-lot.js';
import { FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'abram');
const SIREN = REGLE.sirens[0];
const SIRET = `${SIREN}00010`;
const TVA = `FR${String((12 + 3 * (Number(SIREN) % 97)) % 97).padStart(2, '0')}${SIREN}`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

// Une facture inventée, à la forme de ses factures : rangée cachée en haut, vendeur à gauche et client à droite, deux bons entre étoiles, une ligne à deux quantités, la taxe et sa suite,
// un montant avec espace des milliers et code TVA collé, un avis imprimé sous le tableau, le pied, puis une page de conditions générales.
const PAGE1 = [
  '@@; x; ; ; 9000000001; 31/01/2030; 28/02/2030; @@',
  'FOURNISSEUR ESSAI | FACTURE',
  'Z.A. Essai',
  '00000 Villetest | Date | N° Facture | N° Client',
  'Tél : 00 00 00 00 00 | 31/01/2030 | 9000000001 | 000001',
  'www.exemple.test',
  'Email : contact@exemple.test',
  'CLIENT ESSAI',
  'Banque Essai - IBAN : FR76 0000 0000 0000 0000 0000 000 | SOCIETE ESSAI',
  `BIC : XXXXFRPP - SIRET : ${SIRET} - APE : 0000A | 1 RUE DES ESSAIS`,
  'RCS Villetest',
  `N° identification TVA : ${TVA} | 00000 | VILLETEST`,
  'S.A.S au Capital de 1 000 | France',
  'Code-service: | N° TVA Intracomunautaire : FR00999999999',
  'Page 1/1',
  'Siret: 99999999900010',
  'Article | Nombre | Désignation | Quantité | Prix public | PU HT | Montant HT | T',
  '*** BL N° 10000001 du 15/01/2030 02 ***',
  '*** V/Ref. : TEXTE ESSAI',
  '*** Marchandises Livrées',
  '*** N/Ref. : N° 20000001 du 15/01/2030 02 ***',
  '*** Devis N° 30000001 du 15/01/2030 02 ***',
  '00000001 | 10.00 | ML | PROFIL | 100 | 200.00 | Kil | 1.50 | 300.00 1',
  '1 X 5000',
  'SUR STOCK',
  '00000002 | 1.00 | TAXE ACTIVITE POLLUANTE ECO CONTRIB | 1.00 | 2.00 | 2.00 1',
  '/ECO PART /DEEE /ECO MOBILIER/REP',
  'ABC',
  '*** BL N° 10000002 du 20/01/2030 02 ***',
  '00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 614.15 | 1 228.30 1',
  '00000002 | 30.00 | TAXE ACTIVITE POLLUANTE ECO CONTRIB | 30.00 | 0.0008 | 0.02 1',
  '/ECO PART',
  'AVIS IMPRIME SOUS LE TABLEAU : FERMETURE DU 01/08/2030 AU 15/08/2030',
  'TVA | Taux | Base HT | Montant | Total HT : | 1 530.32 €',
  'TVA 20.0 % | 1 | 20.0 % | 1 530.32 € | 306.06 € | Eco-Taxe : | 2.02 €',
  'Total TVA : | 306.06 €',
  'Total TTC : | 1 836.38 €',
  'Echéance au | 28/02/2030 | Acompte versé : | 0.00 €',
  'Client : | 000001',
  'Facture : | 9000000001',
  'Date : | 31/01/2030',
];
const CGV = ['CONDITIONS GÉNÉRALES DE VENTES FOURNISSEUR ESSAI', '1.CLAUSES GÉNÉRALES | 8.PAIEMENT', 'Les présentes conditions s\'appliquent | Les factures sont payables', 'Pénalité de 40.00 €'];
const FACTURE = [PAGE1, CGV];
const remplacer = (avant, apres) => [PAGE1.map((r) => (r === avant ? apres : r)), CGV];

const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const BASE = Object.freeze({ fournisseur: 'Autre Fournisseur', numero: 'A1', date: '2030-01-31', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Article (inventé)', total_ht: 100, taux_tva: 20 }] });

describe('U1. Reconnaissance : par le SIREN écrit seulement', () => {
  test('U1.1 SIREN dans la rangée « SIRET : » du vendeur : reconnu ; jamais par le nom', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'abram');
    assert.equal(regleDuFournisseur({ texte: PAGE1.join('\n') })?.id, 'abram');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: 'Fournisseur Essai' }), null);
  });
  test('U1.2 sans la rangée « SIRET : » du vendeur (ou avec le SIRET d\'un autre) : aucun document, la lecture de tout le monde prend le relais', async () => {
    const sans = remplacer(PAGE1[9], 'BIC : XXXXFRPP - APE : 0000A | 1 RUE DES ESSAIS');
    assert.deepEqual(REGLE.lire(sans).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(PAGE1[9], 'BIC : XXXXFRPP - SIRET : 12345678900011 - APE : 0000A | 1 RUE DES ESSAIS')).documents, []);
    const c = faux({ ...BASE });
    const lu = await lire(sans, c);
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, c.vus.length], [true, 'ia', 1]);
  });
});

describe('U2 à U5. Lecture par le code', () => {
  test('U2.1 en-tête : numéro, date, échéance, totaux, SIRET et n° de TVA du VENDEUR (jamais ceux du client), aucun appel IA', async () => {
    const lu = await lire(FACTURE);
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'abram', 'code']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.type_document], ['9000000001', '2030-01-31', 1530.32, 306.06, 1836.38, 'facture']);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siret, x.fournisseur.siren, x.echeance], [SIRET, SIREN, '2030-02-28']);
    const d = REGLE.lire(FACTURE).documents[0];
    assert.deepEqual([d.lu.siret, d.lu.tva, d.lu.destinataire.siret, d.lu.destinataire.tva], [SIRET, TVA, '99999999900010', 'FR00999999999']);
    assert.deepEqual([d.lu.destinataire.nom, d.lu.destinataire.adresse], ['CLIENT ESSAI SOCIETE ESSAI', '1 RUE DES ESSAIS 00000 VILLETEST France']);
  });
  test('U2.2 un n° de TVA du vendeur qui n\'est pas celui du SIREN de la règle n\'est pas gardé', () => {
    const autre = remplacer(PAGE1[11], 'N° identification TVA : FR00999999999 | 00000 | VILLETEST');
    assert.equal(REGLE.lire(autre).documents[0].lu.tva, undefined);
  });
  test('U2.3 un montant « 1 228.30 1 » se lit 1228,30 avec le code TVA 1 (taux du pied)', () => {
    const l = REGLE.lire(FACTURE).documents[0].lu.lignes[2];
    assert.deepEqual([l.total_ht, l.taux_tva], [1228.3, 20]);
  });
  test('U3.1 chaque ligne : référence, désignation (cellules et suites recollées), quantité, unité, prix HT, montant ; l\'avis sous le tableau n\'est pas une suite', () => {
    const d = REGLE.lire(FACTURE).documents[0];
    assert.deepEqual(d.lu.lignes.map((l) => [l.reference, l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.total_ht]), [
      ['00000001', 'PROFIL 100 1 X 5000 SUR STOCK', 200, 'Kil', 1.5, 300],
      ['00000002', 'TAXE ACTIVITE POLLUANTE ECO CONTRIB /ECO PART /DEEE /ECO MOBILIER/REP ABC', 1, null, 2, 2],
      ['00000003', 'COUPE ESSAI', 2, 'Uni', 614.15, 1228.3],
      ['00000002', 'TAXE ACTIVITE POLLUANTE ECO CONTRIB /ECO PART', 30, null, 0.0008, 0.02],
    ]);
    assert.deepEqual([d.nonComprises, d.avertissements], [0, []]);
  });
  test('U3.2 l\'unité de la colonne « Nombre » collée au début de la désignation (même unité que la quantité) est retirée', () => {
    const colle = remplacer('00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 614.15 | 1 228.30 1', '00000003 | 2.00 | COU TUYAU ESSAI | 2.00 | COU | 614.15 | 1 228.30 1');
    assert.equal(REGLE.lire(colle).documents[0].lu.lignes[2].designation, 'TUYAU ESSAI');
  });
  test('U4.1 deux quantités imprimées : on range celle qui multipliée par le PU HT donne le montant (la colonne « Quantité »), jamais le « Nombre »', () => {
    const l = REGLE.lire(FACTURE).documents[0].lu.lignes[0];
    assert.deepEqual([l.quantite, l.prix_unitaire_ht, l.total_ht], [200, 1.5, 300]);
  });
  test('U4.2 aucune des deux quantités ne retombe sur le montant : abstention (la ligne n\'est pas lue, le document non plus)', () => {
    const faux1 = remplacer('00000001 | 10.00 | ML | PROFIL | 100 | 200.00 | Kil | 1.50 | 300.00 1', '00000001 | 10.00 | ML | PROFIL | 100 | 199.00 | Kil | 1.50 | 300.00 1');
    assert.deepEqual(REGLE.lire(faux1).documents, []);
  });
  test('U5.1 la taxe d\'activité polluante est une éco-contribution : ligne de frais (jamais un article), quantité et prix imprimés gardés à part ; deux taxes de même référence, prix à 4 décimales', async () => {
    const d = REGLE.lire(FACTURE).documents[0];
    const l = d.lu.lignes[1];
    assert.deepEqual([l.reference, l.frais, l.total_ht, estEcoContribution(l.designation)], ['00000002', true, 2, true]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 2: { quantite: 1, prix_unitaire_ht: 2 }, 4: { quantite: 30, prix_unitaire_ht: 0.0008 } });
    assert.deepEqual(d.lu.lignes.map((x) => x.frais === true), [false, true, false, true], 'les matériaux ne sont pas des frais');
    const lu = await lire(FACTURE);
    assert.deepEqual(lu.lignes.map((x) => [x.quantite, x.prix_unitaire_ht, x.montant_ht]), [[200, 1.5, 300], [null, null, 2], [2, 614.15, 1228.3], [null, null, 0.02]], 'la taxe rangée sans quantité ni prix');
  });
  test('U5.2 l\'« Eco-Taxe » du pied doit valoir la somme des éco-contributions lues, sinon abstention', () => {
    assert.deepEqual(REGLE.lire(remplacer('TVA 20.0 % | 1 | 20.0 % | 1 530.32 € | 306.06 € | Eco-Taxe : | 2.02 €', 'TVA 20.0 % | 1 | 20.0 % | 1 530.32 € | 306.06 € | Eco-Taxe : | 2.00 €')).documents, []);
  });
});

describe('U3 bis. Dans le doute, le code s\'abstient (pas de supposition)', () => {
  const sous = (apres, rangee) => [PAGE1.flatMap((r) => (r === apres ? [r, rangee] : [r])), CGV];
  test('U3.3 une rangée courte qui ressemble à une date ou à un bon, sous une ligne, n\'est pas collée à la désignation : aucun document', () => {
    assert.equal(REGLE.lire(sous('SUR STOCK', 'LONGUEUR 6 M')).documents.length, 1, 'une vraie suite reste acceptée');
    assert.deepEqual(REGLE.lire(sous('SUR STOCK', 'LIVRAISON DU 02/01/2030')).documents, []);
    assert.deepEqual(REGLE.lire(sous('SUR STOCK', 'BL N° 10000009')).documents, []);
  });
  test('U3.4 une suite coupée en deux cellules n\'est ni perdue ni collée en silence : aucun document', () => {
    assert.deepEqual(REGLE.lire(sous('SUR STOCK', '12MM X 12M | X 0,1')).documents, []);
  });
  test('U3.5 « Prix public » rempli (un nombre de plus dans la rangée) : la ligne n\'est pas comprise, aucun document', () => {
    const ligne = '00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 614.15 | 1 228.30 1';
    assert.deepEqual(REGLE.lire(remplacer(ligne, '00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 700.00 | 614.15 | 1 228.30 1')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(ligne, '00000003 | 2.00 | Uni | COUPE ESSAI | 700.00 | 2.00 | Uni | 614.15 | 1 228.30 1')).documents, []);
  });
});

describe('U6 à U8b. Bons, pied, pages', () => {
  test('U6.1 les rangées « *** » ne sont jamais des lignes ; « *** BL … *** » ouvre un bon ; la « V/Ref. » est gardée mot pour mot, libellé « Réf », commande vide', async () => {
    const lu = await lire(FACTURE);
    assert.equal(lu.lignes.length, 4);
    assert.deepEqual(lu.scan.extraction.bons.map((b) => [b.type, b.numero, b.date, b.commande, b.chantier, b.libelle_chantier, b.premiere_ligne, b.derniere_ligne]), [
      ['BL', '10000001', '2030-01-15', null, 'TEXTE ESSAI', 'Réf', 1, 2],
      ['BL', '10000002', '2030-01-20', null, null, 'Réf', 3, 4],
    ]);
  });
  test('U6.2 une rangée « *** BL … » qui n\'a pas la forme d\'un bon : aucun bon rendu, lecture signalée', () => {
    const d = REGLE.lire(remplacer('*** BL N° 10000002 du 20/01/2030 02 ***', '*** BL N° 10000002 du 20 janvier')).documents[0];
    assert.deepEqual([d.bons, d.avertissements], [[], ['lecture_par_code_incomplete']]);
  });
  test('U7.1 rangeeDeBon : le bon pour la rangée « *** BL … », sa référence prise sur la rangée d\'après ; null pour toute autre rangée', () => {
    assert.deepEqual(REGLE.rangeeDeBon('*** BL N° 10000001 du 15/01/2030 02 ***', '*** V/Ref. : TEXTE ESSAI'),
      { type: 'BL', numero: '10000001', jour: '15', mois: '01', commande: null, chantier: 'TEXTE ESSAI', chantierSurRangeeSuivante: true });
    assert.equal(REGLE.rangeeDeBon('*** BL N∞ 10000001 du 15/01/2030 02 ***', '*** V/Ref. : TEXTE ESSAI').numero, '10000001', '« N° » mal codé');
    assert.equal(REGLE.rangeeDeBon('*** BL N° 10000001 du 15/01/2030 02 ***', '00000001 | 1.00 | X | 1.00 | 1.00 | 1.00 1').chantier, null);
    assert.equal(REGLE.rangeeDeBon('*** BL N° 10000001 du 15/01/2030 02 ***', '*** V/Ref. : .').chantier, null, 'un point seul n\'est pas une référence');
    assert.equal(REGLE.lire(remplacer('*** V/Ref. : TEXTE ESSAI', '*** V/Ref. : .')).documents[0].bons[0].chantier, null);
    for (const r of ['*** Devis N° 30000001 du 15/01/2030 02 ***', '*** N/Ref. : N° 20000001 du 15/01/2030 02 ***', '*** V/Ref. : TEXTE ESSAI', '00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 614.15 | 1 228.30 1', 'Total TTC : | 1 836.38 €']) {
      assert.equal(REGLE.rangeeDeBon(r), null, r);
    }
  });
  test('U8.1 le pied « Eco-Taxe » n\'ajoute aucune ligne ; somme des lignes = total HT, HT + TVA = TTC, sinon aucun document', () => {
    assert.equal(REGLE.lire(FACTURE).documents[0].lu.lignes.length, 4);
    assert.deepEqual(REGLE.lire(remplacer('Total TTC : | 1 836.38 €', 'Total TTC : | 1 836.39 €')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer('TVA | Taux | Base HT | Montant | Total HT : | 1 530.32 €', 'TVA | Taux | Base HT | Montant | Total HT : | 1 530.33 €')).documents, []);
  });
  test('U8.2 un numéro du pied ou de la rangée cachée qui contredit celui de l\'en-tête : aucun document ; un avoir : aucun document (forme jamais vue)', () => {
    assert.deepEqual(REGLE.lire(remplacer('Facture : | 9000000001', 'Facture : | 9000000002')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(PAGE1[0], '@@; x; ; ; 9000000002; 31/01/2030; @@')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer('FOURNISSEUR ESSAI | FACTURE', 'FOURNISSEUR ESSAI | AVOIR')).documents, []);
  });
  test('U8b.1 la page de conditions générales n\'est ni un document ni une page inconnue ; une autre page avec des montants est signalée', async () => {
    const r = REGLE.lire(FACTURE);
    assert.deepEqual([r.documents.length, r.pagesInconnues], [1, []]);
    assert.ok(!(await lire(FACTURE)).avertissements.includes('pages_non_reconnues'));
    assert.deepEqual(REGLE.lire([PAGE1, ['AUTRE PAGE', 'Montant | 12.00']]).pagesInconnues, [2]);
  });
  test('U8c accents mal codés (police « Mac Roman ») : réparés dans les textes gardés', () => {
    const casse = [PAGE1.map((r) => r.replace(/N° /g, 'N∞ ').replace('Désignation', 'DÈsignation').replace('COUPE ESSAI', 'COUPE ESSAI ÈTIQUETTE').replace('TEXTE ESSAI', 'TEXTE ESSAI ÈTÈ')), CGV];
    const d = REGLE.lire(casse).documents[0];
    assert.equal(d.lu.lignes[2].designation, 'COUPE ESSAI éTIQUETTE');
    assert.equal(d.bons[0].chantier, 'TEXTE ESSAI éTé');
    assert.equal(REGLE.rangeeDeBon('*** BL N∞ 10000001 du 15/01/2030 02 ***', '*** V/Ref. : TEXTE ESSAI ÈTÈ').chantier, 'TEXTE ESSAI éTé', 'même texte pour la preuve du cadre');
  });
});

describe('Cadres jaunes', () => {
  test('C1 chaque ligne hors éco a son cadre, la taxe n\'en a pas ; chaque bon sur sa rangée, sa référence sur la rangée d\'après', async () => {
    const p = await lirePdf(pdf({ rangees: FACTURE }), { positions: true });
    const d = REGLE.lire(p.rangs).documents[0];
    const forme = mettreEnForme(d.lu, { typeAvoir: d.avoir, parCode: true });
    const extraction = { ...forme.scan.extraction, lecture: 'code', regle_fournisseur: 'abram', ...relevesParPosition(d, forme.lignes) };
    const lignes = forme.lignes.map((l, i) => ({ ...l, position: i + 1 }));
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: forme.scan.numero });
    const rangees = p.pages_positionnees[0].map((r) => ({ texte: r.map((m) => m.t).join(' | '), y: Math.min(...r.map((m) => m.cadre.y)) }));
    const indice = (debut) => rangees.findIndex((r) => r.texte.startsWith(debut));
    const sur = (c, debut) => Math.abs(c.y - rangees[indice(debut)].y) < 0.002;
    // Le repérage rend aussi la rangée de la taxe ; une éco-contribution n'est jamais RANGÉE ni montrée (factures-reperes.js et l'écran filtrent par le motif commun) : c'est ce filtre qui compte.
    const lignesCadres = cadres.filter((c) => c.nature === 'ligne' && !estEcoContribution(lignes[c.position - 1].designation));
    assert.deepEqual(lignesCadres.map((c) => c.position).sort(), [1, 3], 'la taxe (éco-contribution) n\'a jamais de cadre');
    assert.ok(sur(lignesCadres.find((c) => c.position === 1), '00000001') && sur(lignesCadres.find((c) => c.position === 3), '00000003'));
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 3]);
    assert.ok(sur(bl[0], '*** BL N° 10000001') && sur(bl[1], '*** BL N° 10000002'));
    const ch = cadres.filter((c) => c.nature === 'chantier');
    assert.deepEqual(ch.map((c) => c.position), [1], 'un bon sans référence n\'a pas de cadre de référence');
    assert.ok(sur(ch[0], '*** V/Ref.'));
    // Le cadre du numéro (règle commune, rien de propre ici) : sur une rangée qui imprime le numéro, jamais sur la rangée cachée.
    const numero = cadres.filter((c) => c.nature === 'facture');
    assert.equal(numero.length, 1);
    const sous = rangees.find((r) => Math.abs(r.y - numero[0].y) < 0.002);
    assert.ok(sous && sous.texte.includes('9000000001') && !sous.texte.startsWith('@@'), sous?.texte);
  });
});

describe('U9 à U11. Le motif commun des éco-contributions (une alternative étroite)', () => {
  test('U9.1 reconnu : une désignation qui COMMENCE par « taxe activité polluante éco… » (accents ou non, majuscules ou non)', () => {
    for (const t of ['TAXE ACTIVITE POLLUANTE ECO CONTRIB /ECO PART /DEEE', 'Taxe activité polluante éco contrib', 'taxe activite polluante eco-contrib', '  TAXE  ACTIVITE  POLLUANTE  ECO', 'Taxe activite\u0301 polluante e\u0301co', 'TAXE ACTIVIT\uFFFD POLLUANTE \uFFFDCO']) {
      assert.equal(estEcoContribution(t), true, t);
    }
  });
  test('U10.1 PAS reconnu : « Taxes environnementales », « Taxe activité polluante » sans « éco » juste après, une taxe de greffe, « Transport éco »', () => {
    for (const t of ['Taxes environnementales', 'TAXES ENVIRONNEMENTALES', 'Taxe activité polluante', 'TAXE ACTIVITE POLLUANTE GENERALE ECO', 'Taxe activité polluante économique', 'Taxe greffe', 'Taxe', 'Transport éco', 'Article taxe activité polluante éco', 'TAXE ACTIVITE POLLUANTE ECOLOGIE']) {
      assert.equal(estEcoContribution(t), false, t);
    }
  });
  test('U11.1 les quatre écritures du motif sont égales (serveur, réexportation, écran, test SQL 130) ; jamais de \\b (valable dans la base)', () => {
    assert.equal(MOTIF_ECO_LOT, MOTIF_ECO);
    assert.equal(MOTIF_ECO_ECRAN, MOTIF_ECO);
    const sql = readFileSync(new URL('../outils/base/tests/130_factures_reperes_passages.sql', import.meta.url), 'utf8');
    assert.ok(sql.split('-- MOTIF-DEBUT')[1].split('-- MOTIF-FIN')[0].includes(`$motif$${MOTIF_ECO}$motif$`));
    assert.ok(!MOTIF_ECO.includes('\\b'));
  });
});

describe('U12. Branchement et description', () => {
  test('U12.1 règles décrites (dont la taxe = éco-contribution), lecture par code, bons lisibles à l\'écran, fichier repéré en tête', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'abram');
    assert.equal(d.lecture_par_code, true);
    assert.equal(d.reconnu_par.length, 1);
    for (const code of ['reconnaissance', 'vendeur_et_client', 'deux_quantites', 'bons', 'cadres_bons', 'taxe_eco', 'eco_taxe_pied', 'conditions_generales', 'consigne_ia']) assert.ok(d.regles.some((r) => r.code === code), code);
    assert.match(d.regles.find((r) => r.code === 'taxe_eco').quoi, /est une éco-contribution/);
    assert.ok(FOURNISSEURS_AVEC_BONS.regles.includes('abram'));
    const src = readFileSync(new URL('../functions/src/base/lecture-factures/fournisseurs/abram.js', import.meta.url), 'utf8');
    assert.match(src.split('\n').slice(0, 3).join('\n'), /CODE SPÉCIFIQUE AU FOURNISSEUR ABRAM/);
  });
  test('U12.2 mise en page inconnue ou vide : aucun document', () => {
    assert.deepEqual(REGLE.lire([['FACTURE 77', 'TOTAL 10.00']]).documents, []);
    assert.deepEqual(REGLE.lire([]).documents, []);
  });
});

// U13 (22/12/2026, décision du propriétaire : « On peut utiliser "unité" ») : l'abréviation imprimée de « pièce » se range en « u », par le code comme par l'IA (une seule table, dans
// mettreEnForme du moteur, que les deux chemins traversent). Seules les abréviations au sens certain et dont l'unité existe dans la liste de la base sont traduites ; les autres restent imprimées.
describe('U13. Unités imprimées : même unité rangée par le code et par l\'IA', () => {
  const uneLigne = (unite) => mettreEnForme({ ...BASE, lignes: [{ designation: 'Article (inventé)', quantite: 2, unite, prix_unitaire_ht: 50, total_ht: 100, taux_tva: 20 }] }, { parCode: true }).lignes[0].unite;
  for (const [imprimee, rangee] of [['Piè', 'u'], ['PIE', 'u'], ['pie', 'u'], ['PCE', 'u'], ['PCS', 'u'], ['pc', 'u'], ['piece', 'u'], ['Pièce', 'u'], ['PIÈCES', 'u'], ['P.C.E.', 'u'], ['Uni', 'u'], ['UNI', 'u'], ['Kil', 'kg'], ['KIL', 'kg']]) {
    test(`U13.1 « ${imprimee} » imprimé se range en « ${rangee} »`, () => {
      assert.equal(uneLigne(imprimee), rangee);
      assert.equal(uniteRangee(imprimee), rangee);
    });
  }
  for (const laissee of ['BAR', 'PAI', 'Bid', 'POT', 'AER', 'COU', 'ETU', 'm2', 'ML', 'sac']) {
    test(`U13.2 « ${laissee} » reste tel qu'imprimé (aucune supposition)`, () => assert.equal(uneLigne(laissee), laissee));
  }
  test('U13.3 unité absente ou vide : null ; ligne de frais : jamais d\'unité', () => {
    assert.deepEqual([uneLigne(null), uneLigne(''), uneLigne('   '), uniteRangee(undefined)], [null, null, null, null]);
    const frais = mettreEnForme({ ...BASE, lignes: [{ designation: 'Port (inventé)', frais: true, unite: 'PIE', total_ht: 100, taux_tva: 20 }] }).lignes[0];
    assert.equal(frais.unite, null);
  });
  test('U13.4 la même ligne lue par le code (« PIE » imprimé) et par l\'IA (« PIE » ou « u ») donne la même unité rangée', async () => {
    const ligneCode = '00000003 | 2.00 | PIE | COUPE ESSAI | 2.00 | PIE | 614.15 | 1 228.30 1';
    const parCode = await lire(remplacer('00000003 | 2.00 | Uni | COUPE ESSAI | 2.00 | Uni | 614.15 | 1 228.30 1', ligneCode));
    assert.equal(parCode.scan.extraction.lecture, 'code');
    assert.equal(parCode.lignes[2].designation, 'COUPE ESSAI');
    const sans = remplacer(PAGE1[9], 'BIC : XXXXFRPP - APE : 0000A | 1 RUE DES ESSAIS');
    const ia = (unite) => ({ ...BASE, lignes: [{ designation: 'COUPE ESSAI', quantite: 2, unite, prix_unitaire_ht: 50, total_ht: 100, taux_tva: 20 }] });
    const parIaImprime = await lire(sans, faux(ia('PIE')));
    const parIaCode = await lire(sans, faux(ia('u')));
    assert.deepEqual([parIaImprime.scan.extraction.lecture, parIaCode.scan.extraction.lecture], ['ia', 'ia']);
    assert.deepEqual([parCode.lignes[2].unite, parIaImprime.lignes[0].unite, parIaCode.lignes[0].unite], ['u', 'u', 'u']);
    // Les autres lignes de la même facture lue par le code : « Kil » → « kg » ; la taxe (frais) sans unité.
    assert.deepEqual(parCode.lignes.map((l) => l.unite), ['kg', null, 'u', null]);
  });
});
