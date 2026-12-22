// Règle propre à un fournisseur de menuiseries d'un autre pays de l'Union européenne (pas de SIREN) : lecture par le code, produit sur 4 rangées, éco-contribution sous chaque produit,
// livraison hors articles, bon « WZ », cadres jaunes. Aucun appel réseau ; tout est INVENTÉ (client, client final, numéros, désignations, montants, adresses, banque), à la FORME du document.
// Le n° de TVA du vendeur n'est jamais écrit ici : il est pris dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, reconnaitFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'dako');
const TVA = REGLE.tvasUe[0];
// Un n° de TVA français INVENTÉ pour le client : clé = (12 + 3 × (SIREN modulo 97)) modulo 97 ; SIREN à la clé juste (Luhn).
const luhn = (base) => {
  for (let d = 0; d <= 9; d += 1) {
    const s = `${base}${d}`;
    if ([...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0) return s;
  }
  return null;
};
const CLIENT = luhn('10000000');
const TVA_CLIENT = `FR${String((12 + 3 * (Number(CLIENT) % 97)) % 97).padStart(2, '0')}${CLIENT}`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const NUMERO = '000001/01/2030/WDT';
const WZ = '000002/XX/01/2030/WZ';
const COMMANDE = '000003/12/2029/DOF';
const CLIENT_FINAL = 'Prenomex Nomex';
const CHANTIER = 'MAISON EXEMPLE';
const TITRE = `FACTURE TVA WDT no | ${NUMERO} | Lieu de facturation : | Ville`;
const RANGEE_BON = `Pour WZ: ${WZ} | Date de vente: | 14.01.2030`;
const NIF = `NIF européen: ${TVA}`;
const IBAN = 'FR00 0000 0000 0000 0000 0000 000';
// Le vendeur et le client sont imprimés côte à côte : leurs rangées arrivent mêlées (nom du vendeur, nom du client, rue du vendeur, adresse du client, code postal du vendeur, code postal du client).
const ENTETE = ({ titre = TITRE, bon = [RANGEE_BON], nif = [NIF], monnaie = 'Monnaie : EUR | Cours :4,0000', adresse = ['Al. Exemple 1', 'BATIMENT EXEMPLE', '00-000 Ville'], date = '15.01.2030',
  vendeur = ['DAKO Exemple'], client = ['CLIENT EXEMPLE', '(CLIENT EX)'], codeClient = ['00000 VILLE'], nip = [`NIP UE ${TVA_CLIENT}`], banque = ['BANQUE EXEMPLE', IBAN], acheteur = ['Acheteur:'] } = {}) => [
  titre, `Date de facturation: | ${date}`, ...bon, 'Vendeur:', ...acheteur, ...vendeur, ...client, ...adresse, ...codeClient, ...nif, ...nip,
  ...banque, monnaie, 'Organisme FR000000_00XXXX',
  'N | Marchandise/Service | Avant | Remise% | Quantité | unité de | Prix | Valeur net', 'remise | mesure',
];
// Un produit sur 4 rangées (base 100 € : 200,00 avant remise, 50,0 % de remise, 2 pièces à 100,00 = 200,00), son éco-contribution et le code dessous.
const P1 = [`1 | FAMILLE EXEMPLE | ${COMMANDE} ${CLIENT_FINAL} - | 200,00 | 50,0 | 2,00 | pc | 100,00 | 200,00`, `${CHANTIER} | po:1`, 'Fenetre EXEMPLE 68 Essence:Bois K:Teinte exemple', 'W:1000 H:1100'];
const E1 = ['éco-contribution PMCB | 5,00 | 0,0 | 2,00 | pc | 5,00 | 10,00', '0000001'];
// Un second produit, sans remise, dont la désignation déborde sur la rangée des dimensions.
const P2 = [`3 | FAMILLE EXEMPLE | ${COMMANDE} ${CLIENT_FINAL} - | 100,00 | 0,0 | 1,00 | pc | 100,00 | 100,00`, `${CHANTIER} | po:2`, 'Porte EXEMPLE 68 ouvrant vers l\'int. Essence:Bois', 'K:Teinte exemple W:900 H:2100'];
const E2 = ['éco-contribution PMCB | 4,00 | 0,0 | 1,00 | pc | 4,00 | 4,00', '0000002'];
const LIVRAISON = ['5 | le frais de livraison | 100,00 | 0,0 | 1,00 | pc | 100,00 | 100,00', 'DT'];
const PIED = ({ quantites = '7,00', total = '414,00', eco = ['Dont éco-contribution PMCB | 14,00'], eur = `TOTAL EUR | TVA 0% WDT | ${total}`, payer = `Total à payer: | ${total} EUR | date de paiement : | 15.02.2030` } = {}) => [
  `TOTAL ${quantites} | ${total}`, ...eco, eur, payer, `réglé | ${total} EUR`, 'forme de | Virement', 'paiement:', 'Dire: | montant en lettres 00/100',
  'Généré par: exemple.test | le: 15.01.2030, 08:00:00 | page: 1 de 2',
];
const PAGE2 = ['Signature d\'une personne autorisée | Personne autorisée :', '(Prénom et nom) | Signataire Exemple', '0000000000-20300115-000000000000-00',
  'N | Document de paiement | Date | Valeur | Monnaie', '1 | 000004/12/2029/BKS | 08.12.2029 | 100,00 | EUR', '2 | 000005/01/2030/BKS | 10.01.2030 | 314,00 | EUR',
  COMMANDE, `${CLIENT_FINAL} - ${CHANTIER}`, 'Généré par: exemple.test | le: 15.01.2030, 08:00:00 | page: 2 de 2'];
const TABLEAU = [...P1, ...E1, ...P2, ...E2, ...LIVRAISON];
const FACTURE = ({ entete = ENTETE(), tableau = TABLEAU, pied = PIED(), page2 = PAGE2 } = {}) => [[...entete, ...tableau, ...pied], page2];
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];
const rien = (rangees, message) => assert.deepEqual(REGLE.lire(rangees).documents, [], message);
const remplacer = (rangs, de, par) => { assert.ok(rangs.includes(de), `rangée absente : ${de}`); return rangs.flatMap((r) => (r === de ? [].concat(par) : [r])); };

describe('U1. Reconnaissance : par le n° de TVA du vendeur (un autre pays de l\'Union européenne), jamais par un SIREN ni par un nom', () => {
  test('U1.1 listes vides (jamais absentes) pour le SIREN et le nom ; reconnue par la rangée « NIF européen: <son n°> » ; un autre n° : null', () => {
    assert.deepEqual([REGLE.sirens, REGLE.motsNom, REGLE.tvasUe.length, REGLE.entetes.length], [[], [], 1, 1]);
    assert.match(TVA, /^(?!FR)[A-Z]{2}[0-9A-Z]{8,12}$/);
    assert.equal(regleDuFournisseur({ texte: FACTURE().flat().join('\n') })?.id, 'dako');
    assert.equal(regleDuFournisseur({ texte: FACTURE({ entete: ENTETE({ nif: ['NIF européen: XX0000000000'] }) }).flat().join('\n') }), null);
    assert.equal(regleDuFournisseur({ texte: `Texte libre qui cite ${TVA} au milieu` }), null, 'le n° cité ailleurs que seul sur sa rangée ne déclenche rien');
    assert.equal(regleDuFournisseur({ nom: REGLE.nom }), null);
    assert.equal(regleDuFournisseur({ nom: 'Dako', siren: '000000000' }), null);
  });
  test('U1.2 la lecture des AUTRES fournisseurs ne plante pas et ne change pas (aucune règle sans liste)', () => {
    for (const r of REGLES_FOURNISSEURS) assert.ok(Array.isArray(r.sirens) && Array.isArray(r.motsNom), r.id);
    assert.equal(regleDuFournisseur({ siren: '000000000', nom: 'Autre Exemple', texte: 'FACTURE | 1 | Total 100,00' }), null);
  });
  test('U1.3 le n° de TVA du vendeur absent, écrit deux fois, ou imprimé après le tableau : pas de lecture par le code', () => {
    rien(FACTURE({ entete: ENTETE({ nif: [] }) }));
    rien(FACTURE({ entete: ENTETE({ nif: [NIF, NIF] }) }));
    rien(FACTURE({ entete: ENTETE({ nif: [] }), page2: [...PAGE2, NIF] }));
  });
});

describe('U2. En-tête : numéro, date, totaux, échéance ; vendeur et client', () => {
  test('U2.1 numéro, date (points), HT = TTC, TVA 0, échéance ; vendeur à nom fixe avec son n° de TVA (tva_ue), jamais de SIREN ; le n° « NIP UE » est celui du client', async () => {
    const d = doc();
    assert.deepEqual([d.numero, d.lu.date, d.lu.echeance, d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc, d.avoir], [NUMERO, '2030-01-15', '2030-02-15', 414, 0, 414, false]);
    assert.deepEqual([d.lu.fournisseur_tva, d.lu.siret, d.lu.siren, d.lu.destinataire.tva], [TVA, null, undefined, TVA_CLIENT]);
    assert.deepEqual([d.lu.adresse_fournisseur, d.lu.iban], ['Al. Exemple 1, 00-000 Ville', IBAN]);
    assert.deepEqual([d.lu.destinataire.nom, d.lu.destinataire.adresse], ['CLIENT EXEMPLE (CLIENT EX)', 'BATIMENT EXEMPLE, 00000 VILLE'], 'le nom et l\'adresse du client, démêlés de ceux du vendeur');
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture, lu.scan.type_document], [true, 0, 'dako', 'code', 'facture']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.extraction.echeance], [NUMERO, '2030-01-15', 414, 0, 414, '2030-02-15']);
    const f = lu.scan.extraction.fournisseur;
    assert.deepEqual([f.siren, f.siret, f.tva_ue, lu.scan.extraction.origine_identifiant], [null, null, TVA, 'tva_ue']);
    assert.equal(lu.scan.extraction.destinataire.siren, CLIENT, 'le client, par son n° de TVA');
    assert.deepEqual([lu.scan.extraction.destinataire.nom, lu.scan.extraction.destinataire.adresse], ['CLIENT EXEMPLE (CLIENT EX)', 'BATIMENT EXEMPLE, 00000 VILLE']);
    assert.equal(lu.scan.extraction.iban, IBAN);
    assert.deepEqual(lu.scan.extraction.avertissements, []);
  });
  test('U2.2 adresse du vendeur : sa rue et son code postal à la forme de son pays, jamais l\'adresse du client ; rue absente, en double, ou après le code postal : { documents: [] }', () => {
    assert.doesNotMatch(String(doc().lu.adresse_fournisseur), /BATIMENT|00000 VILLE|CLIENT/);
    rien(FACTURE({ entete: ENTETE({ adresse: ['RUE EXEMPLE', '00-000 Ville'] }) }), 'rue du vendeur d\'une autre forme');
    rien(FACTURE({ entete: ENTETE({ adresse: ['Al. Exemple 1', 'ul. Autre 2', '00-000 Ville'] }) }), 'deux rues');
    rien(FACTURE({ entete: ENTETE({ adresse: ['Al. Exemple 1', 'BATIMENT EXEMPLE'] }) }), 'code postal du vendeur absent');
    rien(FACTURE({ entete: ENTETE({ adresse: ['00-000 Ville', 'BATIMENT EXEMPLE', 'Al. Exemple 1'] }) }), 'code postal avant la rue');
  });
  test('U2.5 client : nom (et sa suite entre parenthèses) puis adresse jusqu\'à son code postal ; vendeur et client mal séparés : { documents: [] } (jamais un champ vidé ou mal rangé)', () => {
    assert.deepEqual(doc(FACTURE({ entete: ENTETE({ client: ['CLIENT EXEMPLE'] }) })).lu.destinataire, { nom: 'CLIENT EXEMPLE', adresse: 'BATIMENT EXEMPLE, 00000 VILLE', siret: null, siren: null, tva: TVA_CLIENT });
    assert.equal(doc(FACTURE({ entete: ENTETE({ adresse: ['Al. Exemple 1', '00-000 Ville'] }) })).lu.destinataire.adresse, '00000 VILLE', 'sans rangée d\'adresse : le code postal seul');
    rien(FACTURE({ entete: ENTETE({ vendeur: ['VENDEUR EXEMPLE'] }) }), 'la 1re rangée n\'est pas le nom du vendeur');
    rien(FACTURE({ entete: ENTETE({ vendeur: [] }) }), 'nom du vendeur absent');
    rien(FACTURE({ entete: ENTETE({ acheteur: [] }) }), '« Acheteur: » absent');
    rien(FACTURE({ entete: ENTETE({ acheteur: ['Autre rangée', 'Acheteur:'] }) }), '« Acheteur: » pas juste sous « Vendeur: »');
    rien(FACTURE({ entete: ENTETE({ client: [], adresse: ['Al. Exemple 1', '00-000 Ville'] }) }), 'une seule rangée pour le client (son code postal)');
    rien(FACTURE({ entete: ENTETE({ codeClient: [] }) }), 'code postal du client absent');
    rien(FACTURE({ entete: ENTETE({ codeClient: ['00000 VILLE', 'PAYS EXEMPLE'] }) }), 'une rangée après le code postal du client');
    rien(FACTURE({ entete: ENTETE({ client: ['CLIENT EXEMPLE', '00001 AUTRE VILLE'] }) }), 'deux codes postaux français');
    rien(FACTURE({ entete: ENTETE({ client: ['CLIENT EXEMPLE | SUITE'] }) }), 'rangée du client en deux cellules');
  });
  test('U2.6 n° de TVA du client absent, en double ou d\'une autre forme : { documents: [] }', () => {
    rien(FACTURE({ entete: ENTETE({ nip: [] }) }), 'absent');
    rien(FACTURE({ entete: ENTETE({ nip: [`NIP UE ${TVA_CLIENT}`, `NIP UE ${TVA_CLIENT}`] }) }), 'en double');
    rien(FACTURE({ entete: ENTETE({ nip: ['NIP UE XX000000000'] }) }), 'autre forme');
  });
  test('U2.7 IBAN du vendeur : absent, d\'un autre pays, en double, ou un second IBAN ailleurs dans le document : { documents: [] } (jamais une facture lue sans IBAN)', () => {
    rien(FACTURE({ entete: ENTETE({ banque: ['BANQUE EXEMPLE'] }) }), 'absent');
    rien(FACTURE({ entete: ENTETE({ banque: ['BANQUE EXEMPLE', 'XX00 0000 0000 0000 0000 0000 0000'] }) }), 'autre pays');
    rien(FACTURE({ entete: ENTETE({ banque: ['BANQUE EXEMPLE', 'IBAN: XX00000000000000000000000000'] }) }), 'autre pays, écrit collé');
    rien(FACTURE({ entete: ENTETE({ banque: ['BANQUE EXEMPLE', IBAN, IBAN.replace(/000$/, '001')] }) }), 'deux IBAN français');
    rien(FACTURE({ entete: ENTETE({ banque: ['BANQUE EXEMPLE', IBAN, 'XX00 0000 0000 0000 0000 0000 0000'] }) }), 'un IBAN français et un autre');
    rien(FACTURE({ page2: [...PAGE2, 'XX00 0000 0000 0000 0000 0000 0000'] }), 'un second IBAN en page 2');
    rien(FACTURE({ entete: ENTETE({ banque: [], adresse: ['Al. Exemple 1', 'BATIMENT EXEMPLE', '00-000 Ville'] }), page2: [...PAGE2, IBAN] }), 'IBAN ailleurs que sous le n° de TVA du vendeur');
  });
  test('U2.8 une date qui n\'existe pas (facture, vente ou paiement) : { documents: [] }', () => {
    rien(FACTURE({ entete: ENTETE({ date: '31.02.2030' }) }), 'date de la facture');
    rien(FACTURE({ entete: ENTETE({ bon: [RANGEE_BON.replace('14.01.2030', '00.01.2030')] }) }), 'date de vente');
    rien(FACTURE({ pied: PIED({ payer: 'Total à payer: | 414,00 EUR | date de paiement : | 15.13.2030' }) }), 'date de paiement');
  });
  test('U2.3 aucun contact du vendeur n\'est imprimé : « cherché, rien d\'écrit » ; la personne qui signe n\'est jamais recopiée', async () => {
    assert.equal(doc().lu.contact_fournisseur, null);
    const lu = await lire(FACTURE());
    assert.doesNotMatch(JSON.stringify(lu), /Signataire/);
  });
  test('U2.4 avoir, titre d\'une autre forme, autre taux de TVA, autre monnaie : { documents: [] } (jamais vus : pas de supposition)', () => {
    rien(FACTURE({ entete: ENTETE({ titre: `AVOIR TVA WDT no | ${NUMERO} | Lieu de facturation : | Ville` }) }), 'avoir');
    rien(FACTURE({ page2: ['AVOIR sur facture', ...PAGE2] }), 'rangée « AVOIR »');
    rien(FACTURE({ entete: ENTETE({ titre: `FACTURE TVA no | ${NUMERO} | Lieu de facturation : | Ville` }) }), 'autre titre');
    rien(FACTURE({ pied: PIED({ eur: 'TOTAL EUR | TVA 23% | 414,00' }) }), 'autre taux de TVA');
    rien(FACTURE({ entete: ENTETE({ monnaie: 'Monnaie : PLN | Cours :1,0000' }) }), 'autre monnaie');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P2[0], P2[0].replace('| pc |', '| m2 |')) }), 'unité jamais vue');
  });
});

describe('U3 à U5. Produit sur 4 rangées', () => {
  test('U3.1 un produit = UNE ligne : désignation = rangées 3 et 4 (avec les dimensions), sans la famille ; quantité, unité, prix après remise, valeur ; référence vide', async () => {
    const [l1, , l3] = doc().lu.lignes;
    assert.deepEqual([l1.reference, l1.designation, l1.quantite, l1.unite, l1.prix_unitaire_ht, l1.total_ht, l1.taux_tva], [null, 'Fenetre EXEMPLE 68 Essence:Bois K:Teinte exemple W:1000 H:1100', 2, 'pc', 100, 200, 0]);
    assert.equal(l3.designation, 'Porte EXEMPLE 68 ouvrant vers l\'int. Essence:Bois K:Teinte exemple W:900 H:2100');
    assert.doesNotMatch(JSON.stringify(doc().lu.lignes), /FAMILLE|po:\d/);
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.quantite, l.prix_unitaire_ht, l.montant_ht]), [[null, 2, 100, 200], [null, null, null, 10], [null, 1, 100, 100], [null, null, null, 4], [null, null, null, 100]]);
  });
  test('U3.2 produit sur moins ou plus de 4 rangées, désignation coupée en plusieurs cellules, rangée inconnue : { documents: [] }', () => {
    rien(FACTURE({ tableau: [...P1.slice(0, 3), ...E1, ...P2, ...E2, ...LIVRAISON] }), '3 rangées');
    rien(FACTURE({ tableau: [...P1.slice(0, 3), 'SUITE EXEMPLE', P1[3], ...E1, ...P2, ...E2, ...LIVRAISON] }), '5 rangées');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[2], 'Fenetre EXEMPLE 68 | Essence:Bois') }), 'désignation en deux cellules');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[3], 'W:1000 | H:1100') }), 'dimensions en deux cellules');
    rien(FACTURE({ tableau: [...P1, ...E1, 'Voir notice jointe', ...P2, ...E2, ...LIVRAISON] }), 'rangée inconnue entre deux produits');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[1], 'MAISON EXEMPLE') }), 'rangée du chantier sans « po:n »');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[0], P1[0].replace('FAMILLE EXEMPLE | ', '')) }), 'rangée de produit à 8 cellules');
  });
  test('U3.3 le n° imprimé est le rang de la ligne (l\'éco-contribution prend le rang suivant) : un rang qui ne suit pas, { documents: [] }', () => {
    rien(FACTURE({ tableau: remplacer(TABLEAU, P2[0], P2[0].replace(/^3 /, '2 ')) }));
    rien(FACTURE({ tableau: remplacer(TABLEAU, LIVRAISON[0], LIVRAISON[0].replace(/^5 /, '7 ')) }));
  });
  test('U3.4 quantité × prix ≠ valeur au centime, ou ligne à 0,00 avec un prix : { documents: [] }', () => {
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[0], P1[0].replace('| 100,00 | 200,00', '| 100,00 | 200,01')), pied: PIED({ total: '414,01' }) }), 'un centime d\'écart');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P2[0], P2[0].replace('| 100,00 | 100,00', '| 100,00 | 0,00')), pied: PIED({ total: '314,00' }) }), 'ligne à 0,00 avec prix');
  });
  test('U4.1 le nom du client final n\'apparaît dans AUCUN champ rendu (référence, désignation, bon, commande, chantier, avertissement), ni par lire() ni par le moteur', async () => {
    const r = REGLE.lire(FACTURE());
    for (const mot of [CLIENT_FINAL, ...CLIENT_FINAL.split(' ')]) assert.ok(!JSON.stringify(r).includes(mot), mot);
    const lu = await lire(FACTURE());
    for (const mot of [CLIENT_FINAL, ...CLIENT_FINAL.split(' ')]) assert.ok(!JSON.stringify({ scan: lu.scan, lignes: lu.lignes, avertissements: lu.avertissements }).includes(mot), mot);
  });
  test('U4.2 la 1re rangée sans le tiret qui ferme le nom du client final (nom qui déborderait sur la rangée du chantier), ou une rangée 2 qui ne commence pas par « MAISON » : { documents: [] }', () => {
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[0], P1[0].replace(`${CLIENT_FINAL} -`, 'Prenomex Nomex De')) }));
    rien(FACTURE({ tableau: remplacer(TABLEAU, P1[1], `Lasuite - ${CHANTIER} | po:1`) }));
  });
  test('U5.1 remise : remise_pct sur la ligne, prix avant remise dans imprimes.prix_catalogue[position], seulement si avant × (1 − remise) = prix au centime ; sans remise : rien', async () => {
    const d = doc();
    assert.deepEqual([d.lu.lignes[0].remise_pct, d.lu.lignes[2].remise_pct], [50, undefined]);
    assert.deepEqual(d.imprimes.prix_catalogue, { 1: 200 });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[0].remise_pct, lu.lignes[0].prix_unitaire_ht, lu.scan.extraction.prix_catalogue], [50, 100, { 1: 200 }]);
    // 199,99 × 0,875 = 174,99125 → 174,99 : gardé ; avec 175,05 imprimé : ni remise ni prix d'avant (le prix imprimé reste prouvé par la valeur).
    const avec = (prix, total) => doc(FACTURE({ tableau: remplacer(TABLEAU, P2[0], P2[0].replace('100,00 | 0,0 | 1,00 | pc | 100,00 | 100,00', `199,99 | 12,5 | 1,00 | pc | ${prix} | ${prix}`)), pied: PIED({ total }) }));
    const juste = avec('174,99', '488,99');
    assert.deepEqual([juste.lu.lignes[2].remise_pct, juste.imprimes.prix_catalogue[3], juste.lu.lignes[2].prix_unitaire_ht], [12.5, 199.99, 174.99]);
    const faussee = avec('175,05', '489,05');
    assert.deepEqual([faussee.lu.lignes[2].remise_pct, faussee.imprimes.prix_catalogue[3], faussee.lu.lignes[2].prix_unitaire_ht], [undefined, undefined, 175.05]);
  });
});

describe('U6 et U7. Éco-contributions et livraison : lignes à part, pas des articles', () => {
  test('U6.1 chaque éco-contribution est une ligne JUSTE APRÈS son produit, sans le code du dessous ; hors articles, quantité et prix imprimés gardés par position', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.map((l) => l.designation.slice(0, 9)), ['Fenetre E', 'éco-contr', 'Porte EXE', 'éco-contr', 'le frais ']);
    assert.deepEqual([d.lu.lignes[1].designation, d.lu.lignes[1].frais, d.lu.lignes[1].total_ht, d.lu.lignes[1].quantite, d.lu.lignes[1].prix_unitaire_ht], ['éco-contribution PMCB', true, 10, undefined, undefined]);
    assert.deepEqual([d.imprimes.frais_imprimes[2], d.imprimes.frais_imprimes[4]], [{ quantite: 2, prix_unitaire_ht: 5 }, { quantite: 1, prix_unitaire_ht: 4 }]);
    assert.doesNotMatch(JSON.stringify(d.lu.lignes), /000000[12]/);
  });
  test('U6.2 éco-contribution sans son code dessous, avec une remise, ou sans produit au-dessus : { documents: [] }', () => {
    rien(FACTURE({ tableau: [...P1, E1[0], ...P2, ...E2, ...LIVRAISON] }), 'sans code');
    rien(FACTURE({ tableau: remplacer(TABLEAU, E1[0], 'éco-contribution PMCB | 10,00 | 50,0 | 2,00 | pc | 5,00 | 10,00') }), 'avec remise');
    rien(FACTURE({ tableau: [...E1, ...P1, ...P2, ...E2, ...LIVRAISON] }), 'avant tout produit');
    rien(FACTURE({ tableau: remplacer(TABLEAU, E1[0], 'éco-contribution AUTRE | 5,00 | 0,0 | 2,00 | pc | 5,00 | 10,00') }), 'autre libellé');
  });
  test('U7.1 la livraison : hors articles (frais: true), quantité et prix imprimés dans frais_imprimes ; « DT » n\'entre pas dans sa désignation', async () => {
    const d = doc();
    assert.deepEqual([d.lu.lignes[4].designation, d.lu.lignes[4].frais, d.lu.lignes[4].total_ht], ['le frais de livraison', true, 100]);
    assert.deepEqual(d.imprimes.frais_imprimes[5], { quantite: 1, prix_unitaire_ht: 100 });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[4].quantite, lu.lignes[4].prix_unitaire_ht, lu.lignes[4].montant_ht, lu.scan.extraction.frais_imprimes[5].prix_unitaire_ht], [null, null, 100, 100]);
  });
  test('U7.2 une ligne à 8 cellules d\'un autre libellé (forme inconnue), ou une rangée inconnue sous la livraison : { documents: [] }', () => {
    rien(FACTURE({ tableau: remplacer(TABLEAU, LIVRAISON[0], '5 | autre service | 100,00 | 0,0 | 1,00 | pc | 100,00 | 100,00') }));
    rien(FACTURE({ tableau: remplacer(TABLEAU, LIVRAISON[1], 'Texte inconnu') }));
  });
});

describe('U8 et U9. Bon, commande, chantier ; paiements déjà faits', () => {
  test('U8.1 un bon : numéro WZ, date de vente, commande « …/DOF », texte du chantier sans « po:n » ; toutes les lignes lui appartiennent', async () => {
    assert.deepEqual(doc().bons, [{ type: 'BL', numero: WZ, date: '2030-01-14', commande: COMMANDE, chantier: CHANTIER, premiere_ligne: 1, derniere_ligne: 5 }]);
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.scan.extraction.bons.map((b) => [b.numero, b.commande, b.chantier]), [[WZ, COMMANDE, CHANTIER]]);
  });
  test('U8.2 deux commandes ou deux chantiers différents, aucun bon ou deux bons : { documents: [] } (on ne choisit pas)', () => {
    rien(FACTURE({ tableau: remplacer(TABLEAU, P2[0], P2[0].replace(COMMANDE, '000009/12/2029/DOF')) }), 'deux commandes');
    rien(FACTURE({ tableau: remplacer(TABLEAU, P2[1], 'MAISON AUTRE | po:2') }), 'deux chantiers');
    rien(FACTURE({ entete: ENTETE({ bon: [] }) }), 'aucun bon');
    rien(FACTURE({ entete: ENTETE({ bon: [RANGEE_BON, RANGEE_BON.replace('000002', '000008')] }) }), 'deux bons');
  });
  test('U9.1 la liste « Document de paiement » ne donne ni ligne, ni bon, ni total', () => {
    const d = doc();
    assert.equal(d.lu.lignes.length, 5);
    assert.equal(d.bons.length, 1);
    assert.doesNotMatch(JSON.stringify(d), /BKS|314/);
  });
});

describe('U10. Totaux justes au centime, sinon abstention', () => {
  test('U10.1 somme des lignes ≠ « TOTAL », « TOTAL EUR » ou « Total à payer » ; somme des quantités ≠ celle du « TOTAL » : { documents: [] }', () => {
    rien(FACTURE({ pied: PIED({ total: '414,01' }) }), 'total faux d\'un centime');
    rien(FACTURE({ pied: PIED({ eur: 'TOTAL EUR | TVA 0% WDT | 400,00' }) }), 'TOTAL EUR différent');
    rien(FACTURE({ pied: PIED({ payer: 'Total à payer: | 300,00 EUR | date de paiement : | 15.02.2030' }) }), 'Total à payer différent');
    rien(FACTURE({ pied: PIED({ quantites: '8,00' }) }), 'somme des quantités');
    rien(FACTURE({ pied: PIED().filter((r) => !r.startsWith('Total à payer')) }), 'sans « Total à payer »');
  });
  test('U10.2 « Dont éco-contribution » ≠ somme des éco-contributions lues, ou absent alors qu\'il y en a : { documents: [] }', () => {
    rien(FACTURE({ pied: PIED({ eco: ['Dont éco-contribution PMCB | 13,00'] }) }));
    rien(FACTURE({ pied: PIED({ eco: [] }) }));
    assert.equal(doc(FACTURE({ tableau: [...P1, LIVRAISON[0].replace(/^5 /, '2 '), 'DT'], pied: PIED({ quantites: '3,00', total: '300,00', eco: [] }) })).lu.lignes.length, 2, 'sans éco-contribution : pas de « Dont … »');
  });
  test('U10.3 une rangée à la forme d\'une ligne hors du tableau (second tableau, page de plus) : { documents: [] }', () => {
    rien(FACTURE({ page2: [...PAGE2, ...P1] }));
    rien(FACTURE({ page2: [...PAGE2, E1[0]] }));
  });
});

describe('U11 et U12. Cadres jaunes : le bon, les lignes', () => {
  const reperer = async (rangees, { lecture = 'code', modifier = (x) => x, regles = REGLES_FOURNISSEURS } = {}) => {
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const forme = mettreEnForme(d.lu, { parCode: true });
    const lignes = modifier(forme.lignes.map((l, i) => ({ position: i + 1, ...l })));
    const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture, regle_fournisseur: 'dako', fournisseur: forme.scan.extraction.fournisseur };
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles });
    const rangee = (texte, page = 0) => p.pages_positionnees[page].find((r) => r.map((m) => m.t).join(' | ') === texte);
    const haut = (texte) => Math.min(...rangee(texte).map((m) => m.cadre.y));
    const bas = (texte) => Math.max(...rangee(texte).map((m) => m.cadre.y + m.cadre.h));
    return { cadres, haut, bas, ligne: (pos) => cadres.find((c) => c.nature === 'ligne' && c.position === pos) };
  };
  const pres = (a, b) => Math.abs(a - b) < 0.002;
  test('U11.1 rangeeDeBon : le bon pour « Pour WZ: <n°> », null ailleurs', () => {
    assert.deepEqual(REGLE.rangeeDeBon(RANGEE_BON), { type: 'BL', numero: WZ, jour: '14', mois: '01', commande: null, chantier: null, commandeEtChantierAilleurs: true });
    for (const autre of [TITRE, P1[0], P1[1], E1[0], LIVRAISON[0], COMMANDE, PAGE2[4], `Pour WZ: ${WZ}`, PIED()[0]]) assert.equal(REGLE.rangeeDeBon(autre), null, autre);
  });
  test('U12.1 chaque produit : UN cadre qui entoure ses 4 rangées ; la livraison : sa rangée et « DT » ; aucune éco-contribution ni son code dans un cadre', async () => {
    const { cadres, haut, bas, ligne } = await reperer(FACTURE());
    assert.deepEqual(cadres.filter((c) => c.nature === 'ligne').map((c) => c.position), [1, 3, 5]);
    for (const [pos, bloc] of [[1, P1], [3, P2], [5, LIVRAISON]]) {
      const c = ligne(pos);
      assert.ok(pres(c.y, haut(bloc[0])) && pres(c.y + c.hauteur, bas(bloc.at(-1))), `position ${pos} : de sa première à sa dernière rangée`);
    }
    assert.ok(ligne(1).y + ligne(1).hauteur < haut(E1[0]) + 0.002 && ligne(3).y > bas(E1[1]) - 0.002, 'l\'éco-contribution et son code restent hors des cadres');
  });
  test('U12.2 le bon sur SA rangée, sans cadre de chantier (il est imprimé ailleurs) ; le numéro de la facture encadré malgré la commande seule sur sa rangée en page 2', async () => {
    const { cadres, haut } = await reperer(FACTURE());
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.equal(bl.length, 1);
    assert.ok(pres(bl[0].y, haut(RANGEE_BON)));
    assert.equal(cadres.filter((c) => c.nature === 'chantier').length, 0);
    const numero = cadres.filter((c) => c.nature === 'facture');
    assert.equal(numero.length, 1);
    assert.ok(numero[0].page === 1 && pres(numero[0].y, haut(TITRE)));
  });
  test('U12.5 (commun) une règle qui ne dit PAS « commande et chantier imprimés ailleurs » : rien ne change, la commande et le chantier du bon restent exigés sur sa rangée (aucun cadre de bon)', async () => {
    const sansLeDire = { ...REGLE, rangeeDeBon: (t) => { const x = REGLE.rangeeDeBon(t); return x ? { type: x.type, numero: x.numero, jour: x.jour, mois: x.mois, commande: null, chantier: null } : null; } };
    const { cadres } = await reperer(FACTURE(), { regles: [sansLeDire] });
    assert.equal(cadres.filter((c) => c.nature === 'bl' || c.nature === 'chantier').length, 0);
    assert.equal(cadres.filter((c) => c.nature === 'ligne').length, 3, 'les cadres des lignes ne dépendent pas du bon');
  });
  test('U12.6 des bons lus par l\'IA : ni cadre de bon par la règle, ni numéro encadré (la commande seule en page 2 reste un numéro étranger)', async () => {
    const { cadres } = await reperer(FACTURE(), { lecture: 'ia' });
    assert.equal(cadres.filter((c) => c.nature === 'bl' || c.nature === 'facture').length, 0);
  });
  test('U12.3 preuves : une ligne de moins, un montant différent d\'un centime, ou des lignes dans un autre ordre : la règle ne rend AUCUN cadre de produit (la règle commune travaille seule)', async () => {
    const quatreRangees = (r) => r.cadres.filter((c) => c.nature === 'ligne' && c.hauteur > 0.03).length;
    assert.equal(quatreRangees(await reperer(FACTURE())), 2);
    assert.equal(quatreRangees(await reperer(FACTURE(), { modifier: (l) => l.slice(0, 4) })), 0);
    assert.equal(quatreRangees(await reperer(FACTURE(), { modifier: (l) => l.map((x) => (x.position === 3 ? { ...x, montant_ht: 100.01 } : x)) })), 0);
    assert.equal(quatreRangees(await reperer(FACTURE(), { modifier: (l) => [l[0], l[2], l[1], l[3], l[4]].map((x, i) => ({ ...x, position: i + 1 })) })), 0);
  });
  test('U12.4 cadresDeLignes : entrées invalides ou tableau non reconnu : null', () => {
    assert.equal(REGLE.cadresDeLignes({ rangees: null, lignes: [], cadreDeRangee: () => null }), null);
    assert.equal(REGLE.cadresDeLignes({ rangees: [{ texte: 'Texte', page: 1 }], lignes: [{ position: 1, montant_ht: 100 }], cadreDeRangee: () => ({ page: 1, x: 0, y: 0, largeur: 1, hauteur: 1 }) }), null);
  });
});

describe('U13 à U15. Les changements communs, bornés', () => {
  const AUTRE = { id: 'autre', sirens: ['111222333'], motsNom: [], entetes: [] };
  test('U13.1 reconnaitFournisseur : SIREN comme avant ; n° de TVA d\'un autre pays de l\'UE seulement si la règle déclare tvasUe ; un n° français n\'est jamais comparé', () => {
    assert.equal(reconnaitFournisseur(AUTRE, { siren: '111222333' }), true);
    assert.equal(reconnaitFournisseur(AUTRE, { siren: '111222334', tva_ue: TVA, tva: TVA }), false, 'une règle sans tvasUe : rien ne change');
    assert.equal(reconnaitFournisseur(REGLE, { siren: null, tva_ue: TVA }), true);
    assert.equal(reconnaitFournisseur(REGLE, { siren: null, tva: TVA.toLowerCase().replace(/^(..)/, '$1 ') }), true, 'espaces et casse tolérés');
    for (const f of [null, undefined, {}, { tva_ue: 'XX0000000000' }, { tva: TVA_CLIENT }, { tva_ue: `${TVA}0` }, { tva_ue: 12 }]) assert.equal(reconnaitFournisseur(REGLE, f), false, JSON.stringify(f));
    assert.equal(reconnaitFournisseur({ id: 'x', sirens: [], tvasUe: [TVA_CLIENT] }, { tva: TVA_CLIENT }), false, 'un n° de TVA français n\'est jamais comparé à tvasUe');
    assert.equal(reconnaitFournisseur(null, { tva_ue: TVA }), false);
  });
  test('U14.1 Réglages › Lecture IA : « reconnu par » affiche le n° de TVA et l\'en-tête propre', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'dako');
    assert.deepEqual(d.reconnu_par, [`n° de TVA ${TVA}`, 'un en-tête propre à ses factures']);
    assert.equal(d.lecture_par_code, true);
  });
  // Rangées d'une facture d'essai : le numéro en tête, un bon « BON n° … », une ligne, et en page 2 un numéro SEUL sur sa rangée, de la forme du numéro de la facture.
  const PAGES = (seul) => [[`FACTURE TVA WDT no | ${NUMERO} | Lieu de facturation : | Ville`, RANGEE_BON, 'Article exemple | 1,00 | 100,00 | 100,00'], [seul, 'Texte de fin']];
  const numeroEncadre = async ({ seul = COMMANDE, lecture = 'code', regle = 'dako', commande = COMMANDE, fournisseur = { siren: null, tva_ue: TVA } } = {}) => {
    const p = await lirePdf(pdf({ rangees: PAGES(seul) }), { positions: true });
    const lignes = [{ position: 1, reference_fournisseur: null, designation: 'Article exemple', quantite: 1, montant_ht: 100 }];
    const bons = [{ type: 'BL', numero: WZ, date: '2030-01-14', commande, chantier: null, premiere_ligne: 1, derniere_ligne: 1 }];
    const extraction = { numero: NUMERO, lignes_lues: [100], bons, lecture, regle_fournisseur: regle, fournisseur };
    return repererFacture({ pages: p.pages_positionnees, lignes, bons, extraction, numero: NUMERO }).filter((c) => c.nature === 'facture').length;
  };
  test('U15.1 cadre du NUMÉRO : la commande d\'un bon lu par le code d\'une règle reconnue, seule sur sa rangée, n\'est pas un numéro étranger', async () => {
    assert.equal(await numeroEncadre(), 1);
  });
  test('U15.2 rien ne change pour : des bons lus par l\'IA, une règle non reconnue, un fournisseur non reconnu, un AUTRE numéro seul de même forme, une commande absente', async () => {
    assert.equal(await numeroEncadre({ lecture: 'ia' }), 0, 'bons lus par l\'IA : le garde-fou reste');
    assert.equal(await numeroEncadre({ regle: null }), 0, 'aucune règle notée à la lecture');
    assert.equal(await numeroEncadre({ fournisseur: { siren: null, tva_ue: 'XX0000000000' } }), 0, 'fournisseur non reconnu par la règle');
    assert.equal(await numeroEncadre({ seul: '000009/12/2029/DOF' }), 0, 'un autre numéro seul de même forme reste un numéro étranger');
    assert.equal(await numeroEncadre({ commande: null }), 0, 'bon sans commande');
  });
});

describe('U16. Branchement et Réglages', () => {
  test('U16.1 règle branchée avant la règle Factur-X, au même rang dans la liste de l\'écran ; décrite, lecture par le code, consigne', () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.ok(ids.indexOf('dako') >= 0 && ids.indexOf('dako') < ids.indexOf('fournisseur-facturx'), 'avant la règle Factur-X');
    assert.deepEqual(FOURNISSEURS_AVEC_BONS.regles.filter((id) => ['dako', 'fournisseur-facturx'].includes(id)), ['dako', 'fournisseur-facturx']);
    const x = decrireReglesFournisseurs().find((r) => r.id === 'dako');
    assert.ok(['reconnaissance', 'lecture_par_code', 'produit_4_rangees', 'client_final', 'prix_avant_remise', 'eco_contribution', 'livraison', 'totaux', 'bon', 'paiements', 'echeance', 'cadres_lignes', 'cadre_bon'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /JAMAIS recopié/);
    assert.doesNotMatch(REGLE.regles.map((r) => `${r.nom} ${r.quoi}`).join(' '), /\bfrais\b/i, 'le texte montré à l\'écran ne contient pas ce mot');
  });
});
