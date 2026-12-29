// Règle 2 des contrôles verts (28/12/2026) : le nom de l'entreprise écrit autrement, à l'adresse de Mon espace. Un test par critère du brief, nommé par son numéro.
// Noms, adresses et numéros INVENTÉS (SIREN à clé de Luhn juste).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  controleDestinataire, controlerFacture, detecterInversion, constatDe, nomSuiviAdmis, phraseNomEcritAutrement, VERSION_REGLE,
  PHRASE_NOM_ET_ADRESSE, PHRASE_NOM_CONCORDANT, PHRASE_NOM_DECLARE, PHRASE_ADRESSE_AUTRE_NOM, PHRASE_AUTRE_FORME,
} from '../js/modules/achatsfactures/controles.js';
import { identiteDestinataire } from '../js/modules/achatscommun/identite-destinataire.js';
import { niveauPastille } from '../js/modules/achatsfactures/pastilles.js';

const ESPACE = '900000001';
const FICHE = { raison_sociale: 'Exemple', siren: ESPACE, adresse_ligne1: '2 rue des Essais', code_postal: '00000', ville: 'Villetest' };
const IDENT = identiteDestinataire(FICHE, null);
const SAS = identiteDestinataire({ ...FICHE, raison_sociale: 'SAS Exemple' }, null);
const BONNE = '2 rue des Essais 00000 Villetest';
const ctl = (destinataire, extra = {}, identite = IDENT) => controleDestinataire({ fournisseur: { nom: 'MATERIAUX INVENTES' }, destinataire: { siren: null, siret: null, adresse: BONNE, ...destinataire }, ...extra }, identite);
const vert = (nom, identite = IDENT) => { const c = ctl({ nom }, {}, identite); assert.deepEqual([c.etat, c.phrase], ['ok', phraseNomEcritAutrement(nom)], nom); assert.equal(c.nomAAccepter, undefined, nom); };
const pasVert = (nom, identite = IDENT) => assert.notEqual(ctl({ nom }, {}, identite).etat, 'ok', nom);

describe('Règle 2 : le nom de l’entreprise écrit autrement', () => {
  test('R2-1 « Exemple à l’attention de Mme Martin » + rue et code postal de la fiche : vert, le nom lu est dans la phrase', () => {
    vert('Exemple à l’attention de Mme Martin', SAS);
    assert.equal(ctl({ nom: 'Exemple à l’attention de Mme Martin' }).phrase, 'Nom et adresse concordants (nom lu : « Exemple à l’attention de Mme Martin »)');
    for (const nom of ['Exemple A/A M. Martin', 'Exemple att. Martin', 'Exemple Monsieur Jean Martin', 'Exemple Madame Martin - Compta']) vert(nom);
  });
  test('R2-2 « Société Exemple - Villetest » (la ville de la fiche) : vert ; code postal, service, agence et chantier aussi', () => {
    vert('Société Exemple - Villetest', SAS);
    for (const nom of ['Sté Exemple Villetest', 'La Exemple 00000 Villetest', 'S.A.S. Exemple - Comptabilité', 'EXEMPLE (direction)', 'Exemple, siège', 'Exemple - Service compta', 'Exemple - Agence Nord', 'Exemple - Dépôt 2', 'Exemple - Chantier Les Pins', 'SAS Exemple - 00000']) vert(nom, SAS);
  });
  test('R2-3 « Exemple Services » (mot collé, sans séparateur) : orange, « Accepter ce nom » inchangé', () => {
    const c = ctl({ nom: 'Exemple Services' });
    assert.deepEqual([c.etat, c.phrase, c.nomAAccepter, c.risques], ['alerte', PHRASE_ADRESSE_AUTRE_NOM, 'Exemple Services', []]);
    for (const nom of ['Exemple service compta', 'Exemple compta', 'Exemple agence Nord']) pasVert(nom);
  });
  test('R2-4 « Exemple - Immobilier » : orange (mot hors liste) ; tout signe ou mot inconnu aussi', () => {
    assert.deepEqual([ctl({ nom: 'Exemple - Immobilier' }).etat, ctl({ nom: 'Exemple - Immobilier' }).phrase], ['alerte', PHRASE_ADRESSE_AUTRE_NOM]);
    for (const nom of ['Exemple & Fils', 'Exemple + compta', 'Exemple - Villetest Immobilier', 'Exemple - compta Immobilier', 'Exemple - Ω compta', 'Exemple siège - Immobilier', 'Grand Exemple - Compta', 'La Société Exemple - Compta']) pasVert(nom);
    const piege = `Exemple ${'M. '.repeat(200)}&`;
    assert.equal(nomSuiviAdmis(piege, IDENT), false); // et le calcul se termine
  });
  test('R2-5 société sœur à la même adresse : « SCI Exemple », « Exemple, SCI » quand l’espace est une SAS : orange', () => {
    assert.deepEqual([ctl({ nom: 'SCI Exemple' }, {}, SAS).etat, ctl({ nom: 'SCI Exemple' }, {}, SAS).phrase], ['alerte', PHRASE_AUTRE_FORME]);
    for (const nom of ['Exemple, SCI', 'SCI Exemple - Compta', 'Exemple - SCI', 'Exemple - Immobilier SCI', 'Exemple - Chantier SCI Pins']) pasVert(nom, SAS);
    // Un nom accepté se reconnaît avec sa forme seulement.
    const avecAlias = identiteDestinataire(FICHE, { alias: ['Autre Enseigne'] });
    vert('Autre Enseigne - Compta', avecAlias);
    pasVert('SCI Autre Enseigne - Compta', avecAlias);
  });
  test('R2-6 adresse absente, ville seule, rue sans code postal ou mots d’adresse : jamais ce vert', () => {
    const nom = 'Exemple - Compta';
    for (const adresse of [null, 'Villetest', '2 rue des Essais Villetest', '00000 Villetest']) assert.notEqual(ctl({ nom, adresse }).etat, 'ok', String(adresse));
    const mots = identiteDestinataire(FICHE, { adresse_mots: ['villetest'] });
    assert.notEqual(ctl({ nom, adresse: 'Zone 00000 Villetest' }, {}, mots).etat, 'ok');
  });
  test('R2-7 nom conforme + adresse + un autre SIREN lu : rouge « Autre numéro »', () => {
    const c = ctl({ nom: 'Exemple - Compta', siren: '900000019' });
    assert.deepEqual([c.etat, c.phrase], ['anomalie', 'Autre numéro : 900000019 (Exemple - Compta)']);
  });
  test('R2-8 inversion, fournisseur écarté ou douteux, ou nom lu égal au fournisseur lu : jamais vert', () => {
    for (const marque of [{ inversion: { fournisseur_lu: {} } }, { fournisseur_ecarte: { nom: 'x' } }, { fournisseur_doute: 'fournisseur_nom_du_client' }]) {
      assert.notEqual(ctl({ nom: 'Exemple - Compta' }, marque).etat, 'ok', Object.keys(marque)[0]);
    }
    assert.notEqual(ctl({ nom: 'Exemple - Compta' }, { fournisseur: { nom: 'EXEMPLE COMPTA' } }).etat, 'ok');
  });
  test('R2-8 bis effet de bord voulu : un bloc fournisseur « Exemple - Service compta » à l’adresse de la fiche est le client (inversion détectée)', () => {
    const x = { fournisseur: { nom: 'Exemple - Service compta', adresse: BONNE }, destinataire: { nom: 'VENDEUR INVENTE', adresse: '9 chemin Inconnu 99999 Ailleurs' } };
    assert.equal(detecterInversion(x, IDENT)?.destinataire.nom, 'VENDEUR INVENTE');
  });
  test('R2-9 les cas d’avant gardent exactement leur phrase', () => {
    const alias = identiteDestinataire(FICHE, { alias: ['Exemple - Compta'] });
    const phrase = (d, i = IDENT) => ctl(d, {}, i).phrase;
    assert.equal(phrase({ nom: 'Exemple - Compta' }, alias), PHRASE_NOM_DECLARE);
    assert.equal(phrase({ nom: 'Exemple' }), PHRASE_NOM_ET_ADRESSE);
    assert.equal(phrase({ nom: 'Exemple', adresse: '9 chemin Inconnu' }), PHRASE_NOM_CONCORDANT);
    assert.equal(phrase({ nom: 'Exemple - Compta', siren: ESPACE }), `SIREN conforme : ${ESPACE}`);
    assert.equal(phrase({ nom: 'Autre', adresse: '9 chemin Inconnu 99999 Ailleurs' }), 'Adressée à « Autre »');
  });
  test('R2-9 bis une identité sans ville garde sa forme d’avant', () => {
    const sans = identiteDestinataire({ ...FICHE, ville: '' }, null);
    assert.equal('ville' in sans, false);
    pasVert('Exemple - Villetest', sans);
    vert('Exemple - Compta', sans);
  });

  const facture = (o = {}) => ({ id: 'f1', statut: 'a_valider', numero: 'N-1', numero_normalise: 'N-1', date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: 'MATERIAUX INVENTES', fournisseur_siren: '123456782', type_document: 'facture',
    extraction: { numero: 'N-1', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: { nom: 'MATERIAUX INVENTES', siren: '123456782' }, destinataire: { nom: 'Exemple - Compta', adresse: BONNE } }, ...o });
  const controles = (f, options = {}) => controlerFacture(f, [], [{ position: 1, montant_ht: 100 }], IDENT, options);
  const dest = (liste) => liste.find((c) => c.id === 'destinataire');

  test('R2-10 facture comptée inchangée ; un point déjà acquitté sur une facture devenue verte n’affiche plus rien', () => {
    assert.equal(niveauPastille(controles(facture({ statut: 'acceptee' })), facture({ statut: 'acceptee' })).texte, 'Facture déjà décidée : rien à contrôler');
    const ancien = controlerFacture(facture(), [], [{ position: 1, montant_ht: 100 }], identiteDestinataire({ ...FICHE, raison_sociale: 'Autre Maison' }, null));
    const acquittes = [{ controle: 'destinataire', ...constatDe(dest(ancien)), raison: 'vu' }];
    const c = dest(controles(facture(), { pointsAcquittes: acquittes }));
    assert.deepEqual([c.etat, c.acquitte, c.phrase], ['ok', undefined, phraseNomEcritAutrement('Exemple - Compta')]);
    assert.equal(niveauPastille(controles(facture(), { pointsAcquittes: acquittes }), facture()).acquittes, undefined);
  });
  test('R2-11 la fiche, la liste et l’assistant passent par le même contrôle (controlerFacture), et le serveur ne recopie pas la règle', () => {
    assert.equal(dest(controles(facture())).phrase, phraseNomEcritAutrement('Exemple - Compta'));
    const lire = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
    for (const p of ['js/modules/achatsfactures/examiner.js', 'js/modules/achatsfactures/pastilles.js', 'functions/src/base/assistant-achats.js', 'functions/src/base/compter-facture.js']) assert.match(lire(p), /controlerFacture\(/, p);
    const serveur = readdirSync(new URL('../functions/src/base/', import.meta.url)).filter((n) => n.endsWith('.js'));
    for (const n of serveur) assert.doesNotMatch(lire(`functions/src/base/${n}`), /nomSuiviAdmis|SERVICES_SUIVIS/, n);
  });
  test('R2-12 les statuts rangés se recalculent : VERSION_REGLE 18 (15 pour le nom, puis 16 pour le SIREN, 18 pour l’IBAN acquitté)', () => assert.equal(VERSION_REGLE, 18));
});
