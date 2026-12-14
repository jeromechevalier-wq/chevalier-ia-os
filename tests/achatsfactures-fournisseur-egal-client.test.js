// 14/12/2026 : le fournisseur lu est le client lui-même (émetteur et destinataire inversés à la lecture). Données inventées, aucun appel réseau.
// 1 : la lecture échange les deux ; 2 : pas de faux positif ; 3 : la correction à la main refait le contrôle « Destinataire » ; 4 : alias respectés.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, defautsLecture } from '../functions/src/base/lecture-factures/moteur.js';
import { controleDestinataireFacture, detecterInversion, controleSiret, controlerFacture, PHRASE_INVERSION } from '../js/modules/achatsfactures/controles.js';
import { identiteDestinataire } from '../js/modules/achatscommun/identite-destinataire.js';

const ESPACE = { siren: '123456782', siret: '12345678200010', noms: ['Atelier Fictif', 'MODELE'] };
const base = { numero: 'E-1', date: '2026-11-03', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Abonnement', total_ht: 100 }] };
const SIRET_VENDEUR = '55210055400013';
// La lecture inversée : « fournisseur » = le client (avec son SIRET), « destinataire » = le vrai vendeur (avec son SIRET).
const INVERSEE = { ...base, fournisseur: 'SARL ATELIER FICTIF', siret: ESPACE.siret, adresse_fournisseur: '1 rue Inventée', destinataire: { nom: 'Energie Exemple', siret: SIRET_VENDEUR, adresse: '9 avenue Modèle' } };

describe('1 : l’inversion est détectée à la lecture', () => {
  test('1 : fournisseur lu = le client, destinataire lu = un autre : les deux sont échangés, la lecture d’origine est gardée', () => {
    const f = mettreEnForme(INVERSEE, { espace: ESPACE });
    const x = f.scan.extraction;
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
    assert.deepEqual([x.fournisseur.nom, x.fournisseur.siret, x.fournisseur.siren, x.fournisseur.adresse], ['Energie Exemple', SIRET_VENDEUR, '552100554', '9 avenue Modèle']);
    assert.deepEqual([x.destinataire.nom, x.destinataire.siret, x.destinataire.siren], ['SARL ATELIER FICTIF', ESPACE.siret, ESPACE.siren]);
    assert.deepEqual(x.inversion.fournisseur_lu, { nom: 'SARL ATELIER FICTIF', siret: ESPACE.siret, adresse: '1 rue Inventée' });
    assert.deepEqual(x.inversion.destinataire_lu, { nom: 'Energie Exemple', adresse: '9 avenue Modèle', siren: '552100554', siret: SIRET_VENDEUR });
    assert.equal(x.fournisseur_ecarte, undefined);
    assert.equal(x.fournisseur_doute, undefined);
    assert.ok(!defautsLecture(f).includes('fournisseur'), 'un fournisseur est là : pas de second appel inutile');
  });
  test('2 : lue en entier, la facture porte l’avertissement et le contrôle du SIRET le dit (jamais vert)', async () => {
    const vus = [];
    const client = { completer: async ({ modele }) => { vus.push(modele); return { texte: JSON.stringify(INVERSEE) }; } };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture E-1 Total TTC 120,00 EUR Atelier Fictif' }) }, client, espace: ESPACE });
    assert.equal(lu.ok, true);
    assert.equal(vus.length, 1);
    assert.ok(lu.avertissements.includes('fournisseur_destinataire_inverses'));
    assert.ok(lu.scan.extraction.avertissements.includes('fournisseur_destinataire_inverses'));
    const c = controleSiret(lu.scan.extraction, false, lu.scan.fournisseur);
    assert.equal(c.etat, 'alerte');
    assert.ok(c.phrase.includes(PHRASE_INVERSION));
  });
  test('3 : sans SIRET lu pour le client, le destinataire échangé garde son nom et rien n’est inventé', () => {
    const f = mettreEnForme({ ...INVERSEE, siret: null }, { espace: ESPACE });
    assert.deepEqual([f.scan.extraction.destinataire.nom, f.scan.extraction.destinataire.siren, f.scan.extraction.destinataire.siret], ['SARL ATELIER FICTIF', null, null]);
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
  });
});

describe('2 : pas de faux positif', () => {
  test('4 : un fournisseur au nom proche du client, avec un vrai destinataire client : rien n’est échangé', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'Atelier Fictif Matériaux', siret: SIRET_VENDEUR, destinataire: { nom: 'Atelier Fictif' } }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Atelier Fictif Matériaux');
    assert.equal(f.scan.extraction.inversion, undefined);
  });
  test('5 : facture normale (fournisseur autre, destinataire client) : inchangée', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'Energie Exemple', siret: SIRET_VENDEUR, destinataire: { nom: 'Atelier Fictif', siret: ESPACE.siret } }, { espace: ESPACE });
    assert.deepEqual([f.scan.fournisseur, f.scan.extraction.destinataire.nom], ['Energie Exemple', 'Atelier Fictif']);
    assert.equal(f.scan.extraction.inversion, undefined);
  });
  test('6 : fournisseur = client ET destinataire = le client (SIREN de l’espace) : le fournisseur est écarté comme avant, pas d’échange', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'SARL ATELIER FICTIF', siret: null, destinataire: { nom: 'Quelqu’un d’autre', siren: ESPACE.siren } }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, null);
    assert.equal(f.scan.extraction.inversion, undefined);
    assert.ok(f.scan.extraction.fournisseur_ecarte);
  });
  test('7 : fournisseur = client, destinataire absent : écarté comme avant', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'SARL ATELIER FICTIF', siret: null }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, null);
    assert.equal(f.scan.extraction.inversion, undefined);
  });
  test('8 : le nom du client avec le SIRET d’une autre entreprise reste un doute, pas un échange', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'SARL ATELIER FICTIF', siret: SIRET_VENDEUR, destinataire: { nom: 'Atelier Fictif' } }, { espace: ESPACE });
    assert.equal(f.scan.extraction.fournisseur_doute, 'fournisseur_nom_du_client');
    assert.equal(f.scan.extraction.inversion, undefined);
  });
});

describe('4 : les alias du client sont respectés', () => {
  test('9 : un alias lu comme fournisseur, destinataire autre : échange ; un alias lu comme destinataire : pas d’échange', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'MODELE', siret: null, destinataire: { nom: 'Energie Exemple', siret: SIRET_VENDEUR } }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
    const g = mettreEnForme({ ...base, fournisseur: 'Energie Exemple', siret: SIRET_VENDEUR, destinataire: { nom: 'MODELE' } }, { espace: ESPACE });
    assert.equal(g.scan.fournisseur, 'Energie Exemple');
    assert.equal(g.scan.extraction.inversion, undefined);
  });
});

describe('3 : le contrôle « Destinataire » après une correction à la main', () => {
  const SIREN = '987654324'; const SIREN_AUTRE = '500000021';
  const FICHE = { raison_sociale: 'Société Exemple', siren: SIREN, adresse_ligne1: '2 rue des Tests', adresse_ligne2: '', code_postal: '04100', ville: 'Ville' };
  const identite = identiteDestinataire(FICHE, { nom: 'Société Exemple', siren: SIREN, alias: ['MODELE'] });
  // Une ancienne lecture, déjà rangée : le client en « fournisseur », le vrai vendeur en « destinataire ».
  const x = { fournisseur: { nom: 'Société Exemple', siret: null, siren: SIREN }, destinataire: { nom: 'Energie Exemple', siren: SIREN_AUTRE, siret: null, adresse: null }, avertissements: [] };
  const lue = { id: 'f1', statut: 'a_valider', type_document: 'facture', fournisseur: 'Société Exemple', fournisseur_siren: SIREN, extraction: x };

  test('10 : l’inversion est repérée sur une ancienne lecture ; une facture normale ne l’est pas', () => {
    assert.ok(detecterInversion(x, identite));
    assert.equal(detecterInversion({ fournisseur: { nom: 'Energie Exemple', siren: SIREN_AUTRE }, destinataire: { nom: 'Société Exemple', siren: SIREN } }, identite), null);
    assert.equal(detecterInversion(x, null), null);
  });
  test('11 : avant toute correction : le rouge reste, avec le conseil de corriger le fournisseur', () => {
    const c = controleDestinataireFacture(lue, x, identite);
    assert.equal(c.etat, 'anomalie');
    assert.match(c.phrase, /^Autre numéro : 500000021/);
    assert.match(c.phrase, /peut-être inversés : corrige le fournisseur/);
  });
  test('12 : le fournisseur corrigé (nom et SIREN) : le contrôle est refait, le rouge disparaît', () => {
    const c = controleDestinataireFacture({ ...lue, fournisseur: 'Energie Exemple', fournisseur_siren: SIREN_AUTRE }, x, identite);
    assert.equal(c.etat, 'ok');
    assert.match(c.phrase, /SIREN conforme : 987654324 \(lecture inversée, fournisseur corrigé\)/);
    // le nom seul suffit aussi
    assert.equal(controleDestinataireFacture({ ...lue, fournisseur: 'ENERGIE exemple' }, x, identite).etat, 'ok');
  });
  test('13 : un fournisseur corrigé qui n’est PAS le destinataire lu : le contrôle d’avant (rouge), rien n’est deviné', () => {
    const c = controleDestinataireFacture({ ...lue, fournisseur: 'Tout Autre Nom', fournisseur_siren: '552100554' }, x, identite);
    assert.equal(c.etat, 'anomalie');
  });
  test('14 : la liste des contrôles de la facture reprend le contrôle refait', () => {
    const corrige = controlerFacture({ ...lue, fournisseur: 'Energie Exemple', fournisseur_siren: SIREN_AUTRE }, [], [], identite);
    assert.equal(corrige.find((c) => c.id === 'destinataire').etat, 'ok');
    assert.equal(controlerFacture(lue, [], [], identite).find((c) => c.id === 'destinataire').etat, 'anomalie');
  });
  test('15 : facture normale ou sans identité : contrôle inchangé', () => {
    const normale = { fournisseur: { nom: 'Energie Exemple', siren: SIREN_AUTRE }, destinataire: { nom: 'Société Exemple', siren: SIREN }, avertissements: [] };
    assert.equal(controleDestinataireFacture({ ...lue, extraction: normale }, normale, identite).etat, 'ok');
    assert.equal(controleDestinataireFacture(lue, x, null).etat, 'indisponible');
  });
  test('16 : un alias du client lu comme fournisseur est reconnu comme le client', () => {
    const y = { ...x, fournisseur: { nom: 'MODELE', siren: null, siret: null } };
    assert.ok(detecterInversion(y, identite));
  });
});
