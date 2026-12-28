// B7 (22/12/2026) : contrôle « Destinataire » sans alerte pour un SIREN absent (la loi n'exige pas le numéro du destinataire), et SIREN de l'espace lu dans son n° de TVA
// quelle que soit l'étiquette (D11). Un test par critère, nommé par son numéro. Identité, noms, adresses et numéros INVENTÉS (SIREN à clé de Luhn juste, clé de TVA calculée).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import {
  controleDestinataire, detecterInversion, controlerFacture, alertesAffichees, pointsAffiches,
  PHRASE_SIREN_PAR_TVA, PHRASE_NOM_ET_ADRESSE, PHRASE_NOM_CONCORDANT, PHRASE_AUTRE_FORME, PHRASE_ADRESSE_SANS_NOM, PHRASE_ADRESSE_AUTRE_NOM, PHRASE_NOM_DECLARE,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { EXPLICATIONS } from '../js/modules/achatsfactures/explications.js';
import { vusParAlias } from '../js/modules/achatscommun/alias-saisie.js';
import { lireFacture, sirenEspaceParTva } from '../functions/src/base/lecture-factures/moteur.js';
import { tvasFrancaisesDuTexte } from '../functions/src/base/lecture-factures/identifiants.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const ESPACE = '900000001'; const CLE_ESPACE = '68';        // inventé : Luhn juste, clé de TVA (12 + 3 × (SIREN mod 97)) mod 97
const VENDEUR = '900000019'; const CLE_VENDEUR = '25';
const AUTRE = '900000027'; const CLE_AUTRE = '49';
const ADR = { rue: '2 rue des essais', cp: '00000' };
const IDENT = Object.freeze({ nom: 'Exemple', noms: ['SAS Exemple'], alias: [], siren: ESPACE, siret: `${ESPACE}00010`, adresseMots: [], adresses: [ADR] });
const BONNE = '2 rue des Essais 00000 Villetest';
const CHANTIER = 'Chantier du Lac, 9 chemin Inventé 99999 Ailleurs';
const dest = (d, i = IDENT) => controleDestinataire({ destinataire: { nom: null, adresse: null, siren: null, siret: null, ...d } }, i);
const vue = (c) => [c.etat, c.phrase];

describe('B7 : règle du contrôle « Destinataire »', () => {
  test('D1 nom identique + adresse de la fiche, sans numéro : vert « Nom et adresse concordants »', () => {
    assert.deepEqual(vue(dest({ nom: 'SAS Exemple', adresse: BONNE })), ['ok', PHRASE_NOM_ET_ADRESSE]);
    assert.equal(PHRASE_NOM_ET_ADRESSE, 'Nom et adresse concordants');
  });
  test('D2 nom identique, aucune adresse lue, sans numéro : vert « Nom concordant »', () => {
    assert.deepEqual(vue(dest({ nom: 'EXEMPLE' })), ['ok', PHRASE_NOM_CONCORDANT]);
    assert.equal(PHRASE_NOM_CONCORDANT, 'Nom concordant');
  });
  test('D3 nom identique, adresse lue différente (un chantier), sans numéro : vert « Nom concordant »', () => {
    assert.deepEqual(vue(dest({ nom: 'Exemple', adresse: CHANTIER })), ['ok', PHRASE_NOM_CONCORDANT]);
    assert.deepEqual(vue(dest({ nom: 'Exemple', adresse: '00000 Villetest' })), ['ok', PHRASE_NOM_CONCORDANT], 'code postal seul : jamais « adresse concordante »');
  });
  test('D4 même nom, forme juridique contradictoire (« SCI Exemple » face à « SAS Exemple ») : orange, avec ou sans l\'adresse', () => {
    assert.deepEqual(vue(dest({ nom: 'SCI Exemple' })), ['alerte', 'Destinataire à vérifier : même nom, mais autre forme juridique']);
    assert.deepEqual(vue(dest({ nom: 'SCI Exemple', adresse: BONNE })), ['alerte', PHRASE_AUTRE_FORME]);
    assert.equal(dest({ nom: 'SCI Exemple', adresse: BONNE }).adresseSeule, undefined);
  });
  test('D5 adresse de la fiche, aucun nom lu : orange, texte validé', () => {
    const c = dest({ adresse: BONNE });
    assert.deepEqual(vue(c), ['alerte', 'Destinataire à vérifier : l’adresse correspond, mais pas de nom lu']);
    assert.equal(c.phrase, PHRASE_ADRESSE_SANS_NOM);
    assert.equal(c.nomAAccepter, undefined, 'aucun nom lu : rien à accepter');
  });
  test('D6 adresse de la fiche, autre nom lu : orange (jamais rouge de soi-même) ; le nom lu est proposé (« Accepter ce nom », un clic, sans avertissement)', () => {
    // 28/12/2026 (règle 2) : « Société Exemple » à l’adresse de la fiche est désormais vert ; le cas « autre nom » prend un mot hors liste.
    const c = dest({ nom: '  Exemple   Bâtiment ', adresse: BONNE });
    assert.deepEqual(vue(c), ['alerte', 'Destinataire à vérifier : l’adresse correspond, mais le nom lu est différent']);
    assert.equal(c.phrase, PHRASE_ADRESSE_AUTRE_NOM);
    assert.deepEqual([c.nomAAccepter, c.avertissement, c.risques], ['Exemple Bâtiment', null, []]);
    const apres = dest({ nom: 'Exemple Bâtiment', adresse: BONNE }, { ...IDENT, alias: ['Exemple Bâtiment'] });
    assert.deepEqual(vue(apres), ['ok', 'Adressée à l’entreprise (nom accepté)'], 'une fois le nom accepté : vert');
    assert.equal(apres.phrase, PHRASE_NOM_DECLARE);
  });
  // RÉÉCRIT (A1, décision du propriétaire du 22/12/2026 à 3 h 01, « oui ») : quand le nom lu est risqué, le bouton RESTE, avec un avertissement dans la ligne ;
  // seule exception sans bouton : le nom lu est celui du fournisseur de la facture. Avant : « pas de bouton » pour toute lecture marquée ou adresse approchée.
  test('D6b (décision de 3 h 01) : nom risqué = bouton AVEC avertissement ; nom du fournisseur de la facture = pas de bouton ; l\'orange reste', () => {
    const avec = (o, identite = IDENT) => controleDestinataire({ destinataire: { nom: 'Vendeur Voisin Inventé', adresse: BONNE }, ...o }, identite);
    for (const marque of [{ inversion: { fournisseur_lu: {}, destinataire_lu: {} } }, { fournisseur_ecarte: { nom: 'SAS Exemple' } }, { fournisseur_doute: 'fournisseur_nom_du_client' }]) {
      const c = avec(marque);
      assert.deepEqual([c.etat, c.phrase, c.nomAAccepter, c.avertissement], ['alerte', PHRASE_ADRESSE_AUTRE_NOM, 'Vendeur Voisin Inventé', 'marque'], Object.keys(marque)[0]);
    }
    const vendeur = avec({ fournisseur: { nom: 'VENDEUR VOISIN INVENTE', siret: null } });
    assert.deepEqual([vendeur.etat, vendeur.nomAAccepter, vendeur.sansBouton], ['alerte', undefined, 'vendeur'], 'le nom lu est celui du fournisseur de la facture');
    const motSeul = controleDestinataire({ destinataire: { nom: 'Vendeur Voisin Inventé', adresse: 'Zone artisanale Villetest' } }, { ...IDENT, adresseMots: ['villetest'] });
    assert.deepEqual([motSeul.etat, motSeul.phrase, motSeul.nomAAccepter, motSeul.avertissement], ['alerte', PHRASE_ADRESSE_AUTRE_NOM, 'Vendeur Voisin Inventé', 'adresse'], 'un simple mot d\'adresse (ville) : bouton avec l\'avertissement « adresse »');
    const rueSansCp = controleDestinataire({ destinataire: { nom: 'Vendeur Voisin Inventé', adresse: '2 rue des Essais Villetest' } }, IDENT);
    assert.deepEqual([rueSansCp.etat, rueSansCp.avertissement], ['anomalie', 'rouge'], 'rue sans le code postal : rouge, bouton avec l\'avertissement « rouge »');
  });
  test('D6c le nom lu reste toujours donné à l\'écran ; sans bouton, la raison (règle « donnée manquante ») ; avec bouton, le même nom', () => {
    const avec = (o, identite = IDENT) => controleDestinataire({ destinataire: { nom: ' Vendeur  Voisin Inventé', adresse: BONNE }, ...o }, identite);
    assert.deepEqual([avec({ fournisseur_doute: 'x' }).nomLuDestinataire, avec({ fournisseur_doute: 'x' }).avertissement], ['Vendeur Voisin Inventé', 'marque']);
    assert.equal(avec({ fournisseur: { nom: 'VENDEUR VOISIN INVENTE' } }).sansBouton, 'vendeur');
    assert.equal(avec({ fournisseur: { nom: 'VENDEUR VOISIN INVENTE' }, fournisseur_doute: 'x' }).sansBouton, 'vendeur', 'vendeur ET lecture marquée : le vendeur d\'abord, jamais de bouton');
    const propose = avec({});
    assert.deepEqual([propose.nomLuDestinataire, propose.nomAAccepter, propose.sansBouton], ['Vendeur Voisin Inventé', 'Vendeur Voisin Inventé', undefined]);
    assert.equal(controleDestinataire({ destinataire: { adresse: BONNE } }, IDENT).nomLuDestinataire, undefined, 'aucun nom lu : rien à montrer');
  });
  test('D7 nom identique MAIS autre SIREN ou SIRET lu : rouge « Autre numéro » (le nom ne rattrape jamais un numéro contraire)', () => {
    assert.deepEqual(vue(dest({ nom: 'SAS Exemple', adresse: BONNE, siren: AUTRE })), ['anomalie', `Autre numéro : ${AUTRE} (SAS Exemple)`]);
    assert.equal(dest({ nom: 'Exemple', siret: `${AUTRE}00011` }).etat, 'anomalie');
  });
  test('D8 SIREN tiré du n° de TVA : égal = vert « SIREN conforme (tiré du n° de TVA) » ; différent = rouge ; un SIRET écrit garde « SIRET conforme »', () => {
    assert.equal(PHRASE_SIREN_PAR_TVA, 'SIREN conforme (tiré du n° de TVA)');
    assert.deepEqual(vue(dest({ siren: ESPACE, tva: `FR${CLE_ESPACE}${ESPACE}`, siren_origine: 'tva' })), ['ok', `SIREN conforme (tiré du n° de TVA) : ${ESPACE}`]);
    assert.deepEqual(vue(dest({ siren: AUTRE, tva: `FR${CLE_AUTRE}${AUTRE}`, siren_origine: 'tva', nom: 'Exemple' })), ['anomalie', `Autre numéro : ${AUTRE} (Exemple)`]);
    assert.deepEqual(vue(dest({ siren: ESPACE, siret: `${ESPACE}00010`, siren_origine: 'tva' })), ['ok', `SIRET conforme : ${ESPACE}00010`]);
    assert.deepEqual(vue(dest({ siren: ESPACE })), ['ok', `SIREN conforme : ${ESPACE}`], 'SIREN écrit : phrase d\'avant');
  });
  test('D9 aucune phrase ne commence par « Sans SIREN ni SIRET » (tous les cas)', () => {
    const cas = [
      { nom: 'SAS Exemple', adresse: BONNE }, { nom: 'Exemple' }, { nom: 'Exemple', adresse: CHANTIER }, { nom: 'SCI Exemple' }, { nom: 'SCI Exemple', adresse: BONNE },
      { adresse: BONNE }, { nom: 'Autre Nom', adresse: BONNE }, { nom: 'Exemple', siren: AUTRE }, { siren: ESPACE, siren_origine: 'tva' }, { siren: ESPACE },
      { siret: `${ESPACE}00010` }, { nom: 'Autre Nom' }, {}, { nom: 'Autre Nom', adresse: CHANTIER },
    ];
    for (const d of cas) {
      for (const i of [IDENT, { ...IDENT, adresseMots: ['villetest'] }, { ...IDENT, alias: ['Autre Nom'] }]) {
        const p = dest(d, i).phrase;
        assert.ok(!p.startsWith('Sans SIREN ni SIRET'), `${JSON.stringify(d)} → ${p}`);
      }
    }
  });
  test('D10 blocEstLeClient ne lit plus la phrase : un bloc « adresse seule » n\'est jamais le client ; un bloc « nom concordant » l\'est toujours', () => {
    // Le « fournisseur » lu est l'adresse de l'espace seule (une entreprise de la même rue) : pas d'inversion.
    const adresseSeule = { fournisseur: { nom: 'Voisin Inventé', adresse: BONNE, siren: null, siret: null }, destinataire: { nom: 'Fournisseur Inventé', siren: VENDEUR, siret: null } };
    assert.equal(detecterInversion(adresseSeule, IDENT), null);
    // Le « fournisseur » lu porte le nom de l'espace : inversion probable, comme avant.
    const parNom = { fournisseur: { nom: 'SAS Exemple', adresse: null, siren: null, siret: null }, destinataire: { nom: 'Fournisseur Inventé', siren: VENDEUR, siret: null } };
    assert.notEqual(detecterInversion(parNom, IDENT), null);
    // Le champ technique n'est posé que pour les cas 7 et 8, et jamais affiché : la phrase ne le porte pas.
    assert.equal(dest({ adresse: BONNE }).adresseSeule, true);
    assert.equal(dest({ nom: 'Autre Nom', adresse: BONNE }).adresseSeule, true);
    assert.equal(dest({ nom: 'Exemple' }).adresseSeule, undefined);
  });
  test('D10 lecture inversée corrigée : un bloc reconnu par son nom seul donne « Nom concordant (lecture inversée, fournisseur corrigé) »', async () => {
    const { controleDestinataireFacture } = await import('../js/modules/achatsfactures/controles.js');
    const x = { fournisseur: { nom: 'SAS Exemple', adresse: null, siren: null, siret: null }, destinataire: { nom: 'Fournisseur Inventé', siren: VENDEUR, siret: null } };
    const c = controleDestinataireFacture({ fournisseur: 'Fournisseur Inventé' }, x, IDENT);
    assert.deepEqual(vue(c), ['ok', 'Nom concordant (lecture inversée, fournisseur corrigé)']);
  });
  test('D12 bulle « Nos contrôles » alignée : le nom suffit ; orange = adresse seule ou autre forme juridique ; rouge inchangé', () => {
    const b = EXPLICATIONS.destinataire;
    assert.match(b.quoi, /le nom de l’entreprise suffit/);
    assert.equal(b.orange, 'adresse seule, ou même nom avec une autre forme juridique.');
    assert.equal(b.rouge, 'autre numéro, ou nom et adresse différents.');
  });
  test('D13 même état dans la liste (pastilles), l\'Examiner et l\'assistant ; le message de D5 est la phrase telle quelle', () => {
    const facture = (destinataire) => ({
      id: 'f1', statut: 'a_valider', fournisseur: 'Fournisseur Inventé', numero: 'A1', date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture',
      fournisseur_siren: VENDEUR, lignes_etat: 'lues', lignes_somme_ht: 100,
      extraction: { fournisseur: { nom: 'Fournisseur Inventé', siret: `${VENDEUR}00011`, siren: VENDEUR, adresse: null }, destinataire: { nom: null, adresse: null, siren: null, siret: null, ...destinataire }, montant_ht: 100, montant_tva: 20, montant_ttc: 120 },
    });
    const d2 = facture({ nom: 'Exemple' });
    const d5 = facture({ adresse: BONNE });
    const examiner = (f) => controlerFacture(f, [], [{ montant_ht: 100 }], IDENT).find((c) => c.id === 'destinataire');
    assert.equal(examiner(d2).etat, 'ok');
    assert.equal(examiner(d5).etat, 'alerte');
    const p2 = calculerPastilles([d2], { f1: 1 }, true, true, IDENT)['f1'];
    const p5 = calculerPastilles([{ ...d5 }], { f1: 1 }, true, true, IDENT)['f1'];
    assert.ok(!(p2.points ?? []).some((p) => p.message.includes('Destinataire')), 'D2 : aucune alerte « Destinataire » dans la liste');
    const message = 'Destinataire à vérifier : l’adresse correspond, mais pas de nom lu';
    assert.ok(p5.points.some((p) => p.message === message), JSON.stringify(p5));
    assert.ok(alertesAffichees(controlerFacture(d5, [], [{ montant_ht: 100 }], IDENT)).some((a) => a.message === message && a.niveau === 'orange'), 'assistant et décision : même message');
    assert.ok(pointsAffiches(controlerFacture(d5, [], [{ montant_ht: 100 }], IDENT)).some((a) => a.message === message));
  });
  test('Cas d\'erreur : un destinataire d\'un autre type (nombre, tableau, objet abîmé) ne fait jamais planter le contrôle', () => {
    for (const d of [42, ['x'], 'texte', { nom: { a: 1 }, adresse: [1], siren: { x: 1 } }, null]) {
      const c = controleDestinataire({ destinataire: d }, IDENT);
      assert.ok(['indisponible', 'anomalie', 'alerte', 'ok'].includes(c.etat), JSON.stringify(d));
    }
    assert.deepEqual(vue(controleDestinataire({ destinataire: { nom: { a: 1 }, adresse: [1] } }, IDENT)), ['alerte', 'Destinataire non lu : obligatoire']); // Contrôles 1 : obligatoire manquant
  });
});

describe('B7 D11 : SIREN de l\'espace imprimé dans son n° de TVA, quelle que soit l\'étiquette', () => {
  const TEXTE = `Identification CEE : FR${CLE_ESPACE}${ESPACE}`;
  const NOMS = ['SAS Exemple', 'Autre Nom Déclaré'];   // noms et autres noms déclarés de l'espace (espace.noms)
  const ex = (o = {}) => ({ fournisseur: { nom: 'Fournisseur Inventé', siret: `${VENDEUR}00011`, siren: VENDEUR, adresse: null }, destinataire: { nom: 'Exemple', adresse: null, siren: null, siret: null }, ...o });
  test('D11 pris : n° de TVA de l\'espace derrière une étiquette inconnue + fournisseur identifié par son SIRET', () => {
    assert.deepEqual(sirenEspaceParTva({ extraction: ex(), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), { siren: ESPACE, tva: `FR${CLE_ESPACE}${ESPACE}` });
    assert.deepEqual(sirenEspaceParTva({ extraction: ex({ fournisseur: { nom: 'F', siren: VENDEUR } }), texte: `Réf. FR ${CLE_ESPACE} ${ESPACE}`, sirenEspace: ESPACE, nomsEspace: NOMS })?.siren, ESPACE, 'espaces acceptés par tvaDansLigne');
    assert.deepEqual(sirenEspaceParTva({ extraction: ex({ fournisseur: { nom: 'F', tva_ue: 'DE123456789' } }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS })?.siren, ESPACE, 'fournisseur de l\'UE');
  });
  test('D11 rien : autre SIREN, clé fausse, n° étranger, SIREN déjà lu, SIREN de l\'espace inconnu', () => {
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: `Identification CEE : FR${CLE_AUTRE}${AUTRE}`, sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'autre SIREN');
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: `Identification CEE : FR41${ESPACE}`, sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'clé fausse');
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: 'Identification CEE : DE123456789', sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'n° étranger');
    assert.equal(sirenEspaceParTva({ extraction: ex({ destinataire: { nom: 'Exemple', siren: AUTRE } }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'SIREN déjà lu');
    assert.equal(sirenEspaceParTva({ extraction: ex({ destinataire: { nom: 'Exemple', siret: `${ESPACE}00010` } }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'SIRET déjà lu');
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: TEXTE, sirenEspace: '' }), null, 'SIREN de l\'espace inconnu');
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: `Identification CEE : FR${CLE_ESPACE}${ESPACE}1`, sirenEspace: ESPACE, nomsEspace: NOMS }), null, 'longueur fausse');
    assert.deepEqual(tvasFrancaisesDuTexte('Identification CEE : DE123456789'), []);
  });
  test('D11 rien : fournisseur SANS numéro (facture émise par l\'espace, n° de TVA en pied de page)', () => {
    for (const f of [{ nom: 'Exemple', siret: null, siren: null }, { nom: null, siret: null, siren: null }, { nom: 'F', siren: ESPACE }, { nom: 'F', siren: '900000002' }]) {
      assert.equal(sirenEspaceParTva({ extraction: ex({ fournisseur: f }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), null, JSON.stringify(f));
    }
  });
  test('D11 rien : une marque « le vendeur lu est peut-être le client » (fournisseur_ecarte, inversion, fournisseur_doute)', () => {
    for (const marque of [{ fournisseur_ecarte: { nom: 'Exemple' } }, { inversion: { fournisseur_lu: {}, destinataire_lu: {} } }, { fournisseur_doute: 'fournisseur_nom_du_client' }]) {
      assert.equal(sirenEspaceParTva({ extraction: ex(marque), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), null, Object.keys(marque)[0]);
    }
  });
  test('D11 rien (relecture Fable du 22/12) : un nom de destinataire lu qui n\'est pas un nom de l\'espace (n° de l\'espace seulement cité, « Livré chez … »)', () => {
    assert.equal(sirenEspaceParTva({ extraction: ex({ destinataire: { nom: 'Autre Société Inventée', adresse: null, siren: null, siret: null } }), texte: `Livré chez SAS Exemple ${TEXTE}`, sirenEspace: ESPACE, nomsEspace: NOMS }), null);
    assert.equal(sirenEspaceParTva({ extraction: ex(), texte: TEXTE, sirenEspace: ESPACE }), null, 'noms de l\'espace inconnus et un nom lu : rien');
    assert.equal(sirenEspaceParTva({ extraction: ex({ destinataire: { nom: 'Autre Nom Déclaré' } }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS })?.siren, ESPACE, 'un autre nom déclaré compte');
    assert.equal(sirenEspaceParTva({ extraction: ex({ destinataire: { nom: null } }), texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS })?.siren, ESPACE, 'aucun nom lu : pris');
  });
  test('D11 une extraction abîmée ne fait jamais planter', () => {
    for (const e of [null, 42, {}, { fournisseur: 'x', destinataire: 3 }]) assert.equal(sirenEspaceParTva({ extraction: e, texte: TEXTE, sirenEspace: ESPACE, nomsEspace: NOMS }), null);
  });

  // De bout en bout : lecture par l'IA (faux client), comme les tests voisins.
  const BASE = Object.freeze({ fournisseur: 'Fournisseur Inventé', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
  const faux = (...reponses) => {
    const vus = [];
    return { vus, completer: async (d) => {
      const r = reponses[vus.push(d) - 1];
      assert.ok(r !== undefined, 'appel IA de trop');
      return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele };
    } };
  };
  const ESP = { siren: ESPACE, siret: `${ESPACE}00010`, noms: ['SAS Exemple'] };
  const lire = (client, lignes) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: [['Facture exemple A1 du 2026-11-15 - Fournisseur Inventé', 'Tube inventé 100,00 HT - total 120,00 TTC', ...lignes]] }) }, client, espace: ESP });
  test('D11 de bout en bout (lecture par l\'IA) : pris quand le fournisseur a son SIRET ; contrôle vert « SIREN conforme (tiré du n° de TVA) »', async () => {
    const lu = await lire(faux({ ...BASE, siret: `${VENDEUR}00011`, destinataire: { nom: 'Exemple' } }), [TEXTE]);
    const d = lu.scan.extraction.destinataire;
    assert.deepEqual([d.siren, d.siren_origine, d.tva], [ESPACE, 'tva', `FR${CLE_ESPACE}${ESPACE}`]);
    assert.deepEqual(vue(controleDestinataire(lu.scan.extraction, IDENT)), ['ok', `${PHRASE_SIREN_PAR_TVA} : ${ESPACE}`]);
  });
  test('D11 de bout en bout (lecture par l\'IA) : facture ÉMISE par l\'espace (aucun numéro du vendeur, n° de TVA de l\'espace en pied) : rien, le contrôle ne passe pas au vert par le numéro', async () => {
    const lu = await lire(faux({ ...BASE, fournisseur: 'SAS Exemple', destinataire: { nom: 'Client Inventé' } }, { ...BASE, fournisseur: 'SAS Exemple', destinataire: { nom: 'Client Inventé' } }), [`SAS Exemple - TVA : FR${CLE_ESPACE}${ESPACE}`]);
    assert.equal(lu.scan.extraction.destinataire.siren ?? null, null);
    assert.notEqual(controleDestinataire(lu.scan.extraction, IDENT).etat, 'ok');
  });
  test('D11 de bout en bout (relecture Fable) : facture adressée à un AUTRE nom où le n° de TVA de l\'espace est seulement cité : reste en alerte', async () => {
    const lu = await lire(faux({ ...BASE, siret: `${VENDEUR}00011`, destinataire: { nom: 'Autre Société Inventée' } }), [`Livré chez SAS Exemple - ${TEXTE}`]);
    assert.equal(lu.scan.extraction.destinataire.siren ?? null, null);
    assert.deepEqual(vue(controleDestinataire(lu.scan.extraction, IDENT)), ['anomalie', 'Adressée à « Autre Société Inventée »']);
  });
  test('D11 de bout en bout (relecture Fable) : facture ÉMISE par l\'espace, numéros échangés (le SIRET du client rangé comme celui du vendeur, vendeur non nommé) : reste en alerte', async () => {
    const lu = await lire(faux({ ...BASE, fournisseur: null, siret: `${VENDEUR}00011`, destinataire: { nom: 'Client Inventé' } }, { ...BASE, fournisseur: null, siret: `${VENDEUR}00011`, destinataire: { nom: 'Client Inventé' } }), [`TVA : FR${CLE_ESPACE}${ESPACE}`]);
    assert.equal(lu.scan.extraction.destinataire.siren ?? null, null);
    assert.notEqual(controleDestinataire(lu.scan.extraction, IDENT).etat, 'ok');
  });
  // Lecture par le code d'un fournisseur (règle existante, mise en page FICTIVE) : le même complément.
  test('D11 lecture par le code : le SIREN de l\'espace imprimé dans son n° de TVA est pris aussi', async () => {
    const SIREN = REGLES_FOURNISSEURS[0].sirens[0];
    const haut = (numero) => [
      'EDFP01ED.SIMCFE.pdf;;LOGIQUE;;', 'MATERIAUX | SIMC AGENCE EXEMPLE', '1 RUE | DU DEPOT', '00000 | VILLE', 'Tel : 0100000000 | / Fax : | SAS EXEMPLE', '2 RUE EXEMPLE', 'SAS MATERIAUX | SIMC SAS', '75000 VILLETEST',
      `RCS VILLE | ${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} 00011`, `Identification CEE : FR${CLE_ESPACE}${ESPACE}`,
      `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix un. | Prix net Montant HT Tva',
    ];
    const rangees = [[...haut('900000001'), '1001 SAC INVENTE 25KG | 10 U | 10,00 | 10,00 | 100,00 | 1', 'ESCOMPTE PAIEMENT COMPTANT:NEANT', 'TOTAL HT = 100,00 TOTAL HT EC = 0,00',
      '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', '900000001 | 120,00 EUR']];
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client: faux(), espace: { siren: ESPACE, siret: `${ESPACE}00010`, noms: ['SAS Exemple'] } });
    assert.equal(lu.ok, true, JSON.stringify(lu.erreur ?? null));
    assert.equal(lu.scan.extraction.lecture, 'code');
    const d = lu.scan.extraction.destinataire;
    assert.deepEqual([d.siren, d.siren_origine], [ESPACE, 'tva']);
  });
});

describe('B7 : « Vu sur N factures » (même règle que l\'alias)', () => {
  test('vusParAlias : même nom essentiel ET même forme juridique ; lignes mal formées ignorées', () => {
    const lignes = [{ nom: 'Société Exemple', n: 3 }, { nom: 'SOCIETE-EXEMPLE', n: 2 }, { nom: 'SCI Société Exemple', n: 4 }, { nom: 'Autre', n: 9 }, null, { nom: 7, n: 1 }, { nom: 'Société Exemple', n: 'x' }];
    assert.deepEqual(vusParAlias(['Société Exemple', 'Inconnu Inventé'], lignes), { 'Société Exemple': 5, 'Inconnu Inventé': 0 });
    assert.deepEqual(vusParAlias(['Société Exemple'], null), { 'Société Exemple': 0 });
  });
});
