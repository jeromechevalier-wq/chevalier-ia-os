// Lecture des factures : un « SIREN : 9 chiffres » écrit côté vendeur est lu (consigne, mise en forme, filet de code sur le texte), jamais celui du client. Aucun appel réseau : faux client IA, valeurs inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, sirenEcritDansLeTexte, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';

const SIREN_FOURNISSEUR = '552100554';   // clé juste, inventé
const ESPACE = { siren: '123456782', siret: '12345678200010', noms: ['Atelier Fictif'] };
const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => {
    const r = reponses[vus.push(d) - 1];
    assert.ok(r !== undefined, 'appel IA de trop');
    return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele };
  } };
};

describe('SIREN écrit côté vendeur', () => {
  test('S1 la consigne demande la clé "siren" du fournisseur', () => assert.match(CONSIGNE_LECTURE, /clé "siren"/));
  test('S2 un SIREN lu (clé juste) est gardé quand il n\'y a pas de SIRET', () => {
    const { scan } = mettreEnForme({ ...BASE, siret: null, siren: SIREN_FOURNISSEUR }, { espace: ESPACE });
    assert.equal(scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
    assert.equal(scan.extraction.fournisseur.siret, null);
  });
  test('S3 un SIREN de 9 chiffres rendu dans "siret" est gardé aussi', () => {
    assert.equal(mettreEnForme({ ...BASE, siret: '552 100 554' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
  });
  test('S4 le SIREN du client n\'est jamais gardé', () => {
    assert.equal(mettreEnForme({ ...BASE, siren: ESPACE.siren }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null);
    assert.equal(mettreEnForme({ ...BASE, siren: '552100555' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null, 'clé fausse');
  });
  test('S5 un SIRET de 14 chiffres garde la priorité', () => {
    assert.equal(mettreEnForme({ ...BASE, siret: '55210055400013', siren: '123456782' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, '552100554');
  });
  const NOM = 'Fournisseur Exemple';
  const LOIN = ' lorem ipsum'.repeat(30);   // plus de 200 caractères
  test('S6 filet : « SIREN : … » dans le bloc du vendeur', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 552 100 554 Facturer à Atelier Fictif`, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 552100554 SIREN : 732829320`, [ESPACE.siren], NOM), null, 'deux numéros : pas de choix');
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 123456782`, [ESPACE.siren], NOM), null, 'celui du client');
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 552100554`, [], NOM), null, 'aucun SIREN du client connu');
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 5521005540013`, [ESPACE.siren], NOM), null, 'pas au milieu d\'une suite de chiffres');
    assert.equal(sirenEcritDansLeTexte('SIREN : 552100554', [ESPACE.siren], null), null, 'nom du fournisseur non lu');
  });
  test('S7 lecture complète : l\'IA ne rend rien, le texte du PDF porte le SIREN près du nom', async () => {
    const client = faux({ ...BASE, siret: null });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `${NOM} SIREN : ${SIREN_FOURNISSEUR} Facturer à Atelier Fictif`, image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
    assert.ok(r.avertissements.includes('siren_lu_dans_le_texte'));
  });
  // Non-régression : ce qui est déjà lu ne change pas.
  test('S8 un SIRET lu par l\'IA n\'est jamais remplacé par le texte', async () => {
    const client = faux({ ...BASE, siret: '55210055400013' });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `${NOM} SIREN : 732829320 Atelier Fictif`, image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siret, '55210055400013');
    assert.equal(r.scan.extraction.fournisseur.siren, '552100554');
    assert.ok(!r.avertissements.includes('siren_lu_dans_le_texte'));
  });
  test('S9 le SIREN du client (espace) imprimé seul : rien n\'est gardé comme fournisseur', async () => {
    const client = faux({ ...BASE, siret: null });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `${NOM} Facturer à Atelier Fictif SIREN : ${ESPACE.siren}`, image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siren, null);
  });
  test('S10 facture à image d\'en-tête sans SIREN écrit : le second regard (image) part toujours', async () => {
    const client = faux({ ...BASE, siret: null }, { fournisseur: { nom: NOM, siret: '55210055400013', siren: null, adresse: null } });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple '.repeat(5), image: true }) }, client, espace: ESPACE });
    assert.equal(client.vus.length, 2);
    assert.equal(r.scan.extraction.fournisseur.siret, '55210055400013');
  });
  // Relecture de la PR : un SIREN faux est pire qu'un SIREN absent.
  test('S11 un client différent de l\'espace, imprimé après « Facturer à » : SIREN refusé', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM}${LOIN} Facturer à Autre Client SIREN : 732829320`, [ESPACE.siren], NOM), null);
  });
  test('S12 le SIREN d\'un tiers (affactureur, transporteur) loin du nom du fournisseur : refusé', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM}${LOIN} Cédé à Affacturage Exemple SIREN : 732829320`, [ESPACE.siren], NOM), null);
  });
  test('S13 un numéro de facture ou de TVA de 9 chiffres près du mot SIREN : refusé', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN non communiqué Facture n° 732829320`, [ESPACE.siren], NOM), null);
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN\n732829320`, [ESPACE.siren], NOM), null, 'pas de saut de ligne entre le mot et le numéro');
    assert.equal(sirenEcritDansLeTexte(`${NOM} N° TVA FR 00 732829320 SIREN : 552100554 et 732829320 SIREN : 732829320`, [ESPACE.siren], NOM), null, 'deux numéros');
  });
  test('S14 fournisseur écarté (nom de l\'espace lu comme fournisseur) : aucun SIREN du texte', async () => {
    const client = faux({ ...BASE, fournisseur: 'Atelier Fictif', siret: null }, { fournisseur: { nom: null, siret: null, siren: null, adresse: null } });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Atelier Fictif SIREN : ${SIREN_FOURNISSEUR}`, image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siren, null);
  });
  test('S15 SIREN dans le texte ET image présente : le texte suffit, le second regard ne part pas', async () => {
    const client = faux({ ...BASE, siret: null });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `${NOM} SIREN : ${SIREN_FOURNISSEUR} Facturer à Atelier Fictif`, image: true }) }, client, espace: ESPACE });
    assert.equal(client.vus.length, 1);
    assert.equal(r.scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
  });
  test('S16 SIREN rendu par la seule IA, image présente : le second regard part quand même', async () => {
    const client = faux({ ...BASE, siret: null, siren: SIREN_FOURNISSEUR }, { fournisseur: { nom: NOM, siret: null, siren: null, adresse: null } });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Facture exemple RCS ${SIREN_FOURNISSEUR} `.repeat(2), image: true }) }, client, espace: ESPACE });
    assert.equal(client.vus.length, 2);
    assert.equal(r.scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR, 'gardé si l\'image ne dit rien de mieux');
  });
  test('S17 l\'IA rend le SIREN du client (espace ou destinataire) dans « siren » : refusé ; sans nom de fournisseur lu : refusé', () => {
    assert.equal(mettreEnForme({ ...BASE, siren: ESPACE.siren }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null);
    assert.equal(mettreEnForme({ ...BASE, siren: '732829320', destinataire: { nom: 'Autre Client', siren: '732829320' } }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null);
    assert.equal(mettreEnForme({ ...BASE, fournisseur: null, siren: SIREN_FOURNISSEUR }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null);
  });
  test('S18 « SIRET : 9 chiffres » (c\'est un SIREN) est accepté dans le pied du vendeur ; le numéro de TVA du même SIREN n\'est pas un second candidat', () => {
    const pied = `${NOM} - 1 rue Exemple - 00000 Ville - France SIRET : 552100554 - TVA intracommunautaire : FR12552100554`;
    assert.equal(sirenEcritDansLeTexte(pied, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
    assert.equal(sirenEcritDansLeTexte(`${NOM}${LOIN} SIRET : 552100554`, [ESPACE.siren], NOM), null, 'loin du nom, sans repère client : refusé');
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIRET : ${ESPACE.siren}`, [ESPACE.siren], NOM), null, 'celui du client');
  });
  test('S19 « SIRET : 14 chiffres » reste inchangé : le filet ne le prend pas', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIRET : 55210055400013`, [ESPACE.siren], NOM), null);
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIRET : 552 100 554 00013`, [ESPACE.siren], NOM), null);
  });
  // Relecture 2 : le client tout près du nom du fournisseur (50 caractères), avec ou sans repère.
  test('S20 client à moins de 50 caractères du nom : refusé, avec ou sans repère « Facturer à », « Client : », « Cédé à »', () => {
    const f = (corps) => sirenEcritDansLeTexte(`${NOM}\n12 rue Exemple\n${corps}\nSIREN : 732829320`, [ESPACE.siren], NOM);
    assert.equal(f('Facturer à : Autre Client'), null);
    assert.equal(f('Client : Autre Client'), null);
    assert.equal(f('Cédé à Factor Exemple'), null);
    assert.equal(f('Autre Client SARL'), null, 'sans repère : un autre nom entre le fournisseur et le numéro');
    assert.equal(sirenEcritDansLeTexte(`${NOM}\n12 rue Exemple\nSIREN : 732829320`, [ESPACE.siren], NOM), '732829320', 'contrôle : adresse seulement entre les deux');
    assert.equal(sirenEcritDansLeTexte(`${NOM} Facturer à Autre Client SIREN : 732829320`, [ESPACE.siren], NOM), null, 'même ligne, repère client entre les deux');
  });
  test('S21 mise en colonnes : repère client sur la ligne du nom, numéro en début de ligne (même colonne) accepté', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} |   | Site | Facturer à\nSIREN : 552100554 | Atelier Fictif`, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
  });
  test('S22 nom de 4 caractères au moins, mots entiers', () => {
    assert.equal(sirenEcritDansLeTexte('Bel SIREN : 552100554', [ESPACE.siren], 'Bel'), null, 'trop court');
    assert.equal(sirenEcritDansLeTexte('Belle Maison SIREN : 552100554', [ESPACE.siren], 'Bell'), null, 'pas un mot entier');
    assert.equal(sirenEcritDansLeTexte('Maison Belle SIREN : 552100554', [ESPACE.siren], 'Maison Belle'), SIREN_FOURNISSEUR);
  });
  test('S23 « N° client » et « Code client » ne sont pas des repères client', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM}\nN° client : 12345\nCode client : 678\nSIREN : 552100554`, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
  });
  test('S24 espaces insécables : « SIRET : 552 100 554 00013 » (14 chiffres) ne donne rien ; 9 chiffres groupés par des insécables : accepté', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIRET : 552\u00a0100\u00a0554\u00a000013`, [ESPACE.siren], NOM), null);
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIRET : 552\u00a0100\u00a0554`, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
  });
  test('S25 les SIREN du client et de l\'espace sont écartés AVANT de compter : le SIREN du vendeur reste seul candidat', () => {
    assert.equal(sirenEcritDansLeTexte(`${NOM} SIREN : 552100554 Facturer à X SIREN : 123456782`, [ESPACE.siren], NOM), SIREN_FOURNISSEUR);
  });
  test('S26 nom du fournisseur coupé sur deux lignes', () => {
    assert.equal(sirenEcritDansLeTexte('Maison Belle\nExemple SIREN : 552100554', [ESPACE.siren], 'Maison Belle Exemple'), SIREN_FOURNISSEUR);
  });
  test('S27 un SIREN rendu par la seule IA mais absent du texte du PDF : rien', async () => {
    const client = faux({ ...BASE, siret: null, siren: SIREN_FOURNISSEUR }, { fournisseur: { nom: NOM, siret: null, siren: null, adresse: null } });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple sans numero '.repeat(3), image: true }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siren, null);
  });
});
