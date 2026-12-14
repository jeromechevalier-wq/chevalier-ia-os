// 14/12/2026 : le fournisseur lu est le client lui-même (émetteur et destinataire inversés à la lecture). Données inventées, aucun appel réseau.
// 1 : la lecture échange les deux ; 2 : pas de faux positif ; 3 : la correction à la main refait le contrôle « Destinataire » ; 4 : alias respectés.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, defautsLecture } from '../functions/src/base/lecture-factures/moteur.js';
import { controleDestinataireFacture, detecterInversion, controleSiret, controlerFacture, avecSirenAffiche, PHRASE_INVERSION } from '../js/modules/achatsfactures/controles.js';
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
  test('2 : lue en entier, la facture porte l’avertissement et le contrôle du SIRET le dit (rouge, jamais vert)', async () => {
    const vus = [];
    const client = { completer: async ({ modele }) => { vus.push(modele); return { texte: JSON.stringify(INVERSEE) }; } };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture E-1 Total TTC 120,00 EUR Atelier Fictif' }) }, client, espace: ESPACE });
    assert.equal(lu.ok, true);
    assert.equal(vus.length, 1);
    assert.ok(lu.avertissements.includes('fournisseur_destinataire_inverses'));
    assert.ok(lu.scan.extraction.avertissements.includes('fournisseur_destinataire_inverses'));
    const c = controleSiret(lu.scan.extraction, false, lu.scan.fournisseur);
    assert.equal(c.etat, 'anomalie', 'une facture de vente émise par le client donne la même lecture : jamais orange ni vert');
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

describe('2 bis : cas qui ne doivent pas être échangés, et cas de la relecture', () => {
  const LONG = 'Société Coopérative Atelier Fictif du Sud';
  test('17 : nom du client NON déclaré mais SIRET du client lu comme fournisseur, destinataire = autre entreprise avec numéro : échange', () => {
    const f = mettreEnForme({ ...INVERSEE, fournisseur: LONG }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
    assert.equal(f.scan.extraction.destinataire.nom, LONG);
    assert.ok(f.scan.extraction.inversion);
  });
  test('18 : nom proche du client + destinataire = autre entreprise : le nom est gardé, rien n’est échangé', () => {
    const f = mettreEnForme({ ...base, fournisseur: 'Atelier Fictif Matériaux', siret: null, destinataire: { nom: 'Energie Exemple', siret: SIRET_VENDEUR } }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Atelier Fictif Matériaux');
    assert.equal(f.scan.extraction.inversion, undefined);
  });
  test('19 : destinataire sans numéro (chantier, autre établissement) : pas d’échange, fournisseur écarté comme avant, second appel demandé', () => {
    for (const nom of ['Chantier Villa des Pins', 'Atelier Fictif Agence Sud']) {
      const f = mettreEnForme({ ...base, fournisseur: 'SARL ATELIER FICTIF', siret: null, destinataire: { nom } }, { espace: ESPACE });
      assert.equal(f.scan.fournisseur, null);
      assert.equal(f.scan.extraction.inversion, undefined);
      assert.ok(defautsLecture(f).includes('fournisseur'));
    }
  });
  test('20 : nom exact du client + SIRET du vrai vendeur bien lu : pas d’échange, le SIRET du vendeur est gardé', () => {
    for (const destinataire of [{ nom: 'Energie Exemple' }, { nom: 'Tiers Exemple', siret: '73282932000074' }]) {
      const f = mettreEnForme({ ...base, fournisseur: 'ATELIER FICTIF', siret: SIRET_VENDEUR, destinataire }, { espace: ESPACE });
      assert.equal(f.scan.extraction.inversion, undefined);
      assert.equal(f.scan.extraction.fournisseur.siret, SIRET_VENDEUR);
    }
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
  const VIDE = { nom: null, siret: null, siren: null, adresse: null };
  const DEST = { nom: 'Energie Exemple', siren: SIREN_AUTRE, siret: null, adresse: null };
  // Les deux formes qu'a vraiment rangées le moteur d'avant : (a) fournisseur écarté (nom dans fournisseur_ecarte) ; (b) nom du client gardé, sans numéro.
  const ecarte = { fournisseur: { ...VIDE }, fournisseur_ecarte: { nom: 'Société Exemple', siret: null, adresse: null }, destinataire: DEST, avertissements: ['fournisseur_est_le_client'] };
  const gardee = { fournisseur: { ...VIDE, nom: 'Société Exemple' }, destinataire: DEST, avertissements: [] };
  const fiche = (x, plus = {}) => ({ id: 'f1', statut: 'a_valider', type_document: 'facture', fournisseur: 'Société Exemple', fournisseur_siren: null, extraction: x, ...plus });
  // Ce que la personne fait à l'écran : nom ET SIREN corrigés, puis la facture est rendue par avecSirenAffiche (le vrai chemin).
  const corrigee = (x, { nom = 'Energie Exemple', siren = SIREN_AUTRE } = {}) => { const f = avecSirenAffiche(fiche(x), { siren_saisi_a_la_main: true, fournisseur_siren_affiche: siren, fournisseur_siret_affiche: null }); return { ...f, fournisseur: nom }; };

  test('10 : l’inversion est repérée sur les deux formes réelles ; une facture normale ne l’est pas', () => {
    assert.ok(detecterInversion(ecarte, identite));
    assert.ok(detecterInversion(gardee, identite));
    assert.equal(detecterInversion({ fournisseur: { nom: 'Energie Exemple', siren: SIREN_AUTRE }, destinataire: { nom: 'Société Exemple', siren: SIREN } }, identite), null);
    assert.equal(detecterInversion(ecarte, null), null);
  });
  test('11 : avant toute correction : le rouge reste, avec le conseil de corriger le fournisseur', () => {
    const c = controleDestinataireFacture(fiche(gardee), gardee, identite);
    assert.equal(c.etat, 'anomalie');
    assert.match(c.phrase, /^Autre numéro : 500000021/);
    assert.match(c.phrase, /peut-être inversés : corrige le fournisseur/);
  });
  test('12 : nom ET SIREN corrigés, par avecSirenAffiche (cas de la vraie facture) : le rouge disparaît, pour les deux formes', () => {
    for (const x of [ecarte, gardee, { ...gardee, fournisseur: { ...VIDE, nom: 'Société Exemple', siren: SIREN } }]) {
      const f = corrigee(x);
      assert.equal(f.extraction.numero_saisi_a_la_main, true);
      const c = controleDestinataireFacture(f, f.extraction, identite);
      assert.equal(c.etat, 'ok', c.phrase);
      assert.match(c.phrase, /lecture inversée, fournisseur corrigé/);
    }
  });
  test('13 : le nom seul corrigé suffit aussi ; un fournisseur corrigé qui n’est PAS le destinataire lu : le rouge reste', () => {
    assert.equal(controleDestinataireFacture(fiche(gardee, { fournisseur: 'ENERGIE exemple' }), gardee, identite).etat, 'ok');
    const f = corrigee(gardee, { nom: 'Tout Autre Nom', siren: '552100554' });
    assert.equal(controleDestinataireFacture(f, f.extraction, identite).etat, 'anomalie');
  });
  test('14 : la liste des contrôles de la facture reprend le contrôle refait', () => {
    const f = corrigee(ecarte);
    assert.equal(controlerFacture(f, [], [], identite).find((c) => c.id === 'destinataire').etat, 'ok');
    assert.equal(controlerFacture(fiche(ecarte), [], [], identite).find((c) => c.id === 'destinataire').etat, 'anomalie');
  });
  test('15 : facture normale ou sans identité : contrôle inchangé', () => {
    const normale = { fournisseur: { nom: 'Energie Exemple', siren: SIREN_AUTRE }, destinataire: { nom: 'Société Exemple', siren: SIREN }, avertissements: [] };
    assert.equal(controleDestinataireFacture(fiche(normale), normale, identite).etat, 'ok');
    assert.equal(controleDestinataireFacture(fiche(gardee), gardee, null).etat, 'indisponible');
  });
  test('16 : un alias du client lu comme fournisseur est reconnu comme le client', () => {
    assert.ok(detecterInversion({ ...gardee, fournisseur: { ...VIDE, nom: 'MODELE' } }, identite));
  });
  test('21 : un fournisseur de la même ville que le client (adresse seule) n’est pas pris pour le client : pas de faux conseil', () => {
    const i = identiteDestinataire(FICHE, { nom: 'Société Exemple', siren: SIREN, adresse_mots: ['tests'] });
    const x = { fournisseur: { nom: 'Voisin Exemple', siren: null, siret: null, adresse: '8 rue des Tests 04100 Ville' }, destinataire: { nom: 'Autre Société', siren: SIREN_AUTRE }, avertissements: [] };
    assert.equal(detecterInversion(x, i), null);
    assert.doesNotMatch(controleDestinataireFacture(fiche(x), x, i).phrase, /inversés/);
  });
});
