// Lecture des factures : identifiant du FOURNISSEUR trouvé par le code (pied de page, n° de TVA français, n° de TVA de l'UE) et SIREN du CLIENT déduit de son n° de TVA.
// Aucun appel réseau : faux client IA, PDF inventés. DÉPÔT PUBLIC : sociétés « Exemple », SIREN inventés (clé de Luhn juste), aucune valeur d'une vraie facture.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture } from '../functions/src/base/lecture-factures/moteur.js';
import { chercherIdentifiantsVendeur, chercherTvaClient, cleTvaFrancaise, lireTvaFrancaise, tvaUeValide, sirenJuste } from '../functions/src/base/lecture-factures/identifiants.js';
import { controleSiret, controleDestinataire, sirenDe } from '../js/modules/achatsfactures/controles.js';

const FOURNISSEUR = '552100018'; const CLE_FOURNISSEUR = '40';   // inventé, Luhn juste ; clé de TVA calculée à part
const CLIENT = '552100026'; const CLE_CLIENT = '64';
const TIERS = '552100034'; const CLE_TIERS = '88';
const ESPACE = { siren: CLIENT, siret: `${CLIENT}00010`, noms: ['Atelier Fictif'] };
const BASE = Object.freeze({ fournisseur: 'Exemple SA', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => {
    const r = reponses[vus.push(d) - 1];
    assert.ok(r !== undefined, 'appel IA de trop');
    return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele };
  } };
};
const EN_TETE = ['Facture exemple A1 du 2026-11-15 - Exemple SA', 'Tube inventé 100,00 HT - total 120,00 TTC'];
const lire = (client, lignes, { image = false, espace = ESPACE } = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: [[...EN_TETE, ...lignes]], image }) }, client, espace });
const PIED = `Exemple SA S.A.S. au capital de 10 000 € - ${FOURNISSEUR} - NAF : 749A TVA Intracommunautaire : FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`;

describe('1. Les outils : clé de TVA, SIREN, n° de l\'UE', () => {
  test('1.1 la clé de TVA se calcule à partir du SIREN', () => {
    assert.equal(cleTvaFrancaise(FOURNISSEUR), CLE_FOURNISSEUR);
    assert.equal(cleTvaFrancaise(CLIENT), CLE_CLIENT);
    assert.ok(sirenJuste(FOURNISSEUR) && !sirenJuste('552100019'));
  });
  test('1.2 TVA française : bonne clé = SIREN déduit ; mauvaise clé ou SIREN faux = rien, avec la raison', () => {
    assert.deepEqual(lireTvaFrancaise(`FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`), { tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}`, siren: FOURNISSEUR, raison: null });
    assert.deepEqual(lireTvaFrancaise(`FR41${FOURNISSEUR}`), { tva: `FR41${FOURNISSEUR}`, siren: null, raison: 'cle_incorrecte' });
    assert.equal(lireTvaFrancaise(`FR${CLE_FOURNISSEUR}552100019`).raison, 'siren_invalide');
    assert.equal(lireTvaFrancaise('PL1234567890'), null);
    assert.equal(lireTvaFrancaise(`FR${CLE_FOURNISSEUR}12345`), null);
  });
  test('1.3 TVA française à clé en lettres (ancienne numérotation) : non vérifiable, SIREN gardé s\'il est juste', () => {
    assert.equal(lireTvaFrancaise(`FRA0${FOURNISSEUR}`)?.siren, FOURNISSEUR);
  });
  test('1.4 TVA d\'un autre pays de l\'UE : la forme du pays est exigée', () => {
    assert.equal(tvaUeValide('PL 123-456-78-90'), 'PL1234567890');
    assert.equal(tvaUeValide('DE123456789'), 'DE123456789');
    assert.equal(tvaUeValide('DE12345'), null);
    assert.equal(tvaUeValide('XX123456789'), null);
    assert.equal(tvaUeValide(`FR${CLE_FOURNISSEUR}${FOURNISSEUR}`), null, 'la France a sa propre lecture');
  });
});

describe('2. Chercher dans le texte (ancré sur le vendeur)', () => {
  test('2.1 L1 : SIREN seul dans le pied de page (sans le mot SIREN) + n° de TVA', () => {
    const r = chercherIdentifiantsVendeur(PIED);
    assert.equal(r.siren_pied, FOURNISSEUR);
    assert.equal(r.tva_fr.siren, FOURNISSEUR);
    assert.deepEqual(r.avertissements, []);
  });
  test('2.2 un nombre suivi de « € », le capital, un téléphone ou un IBAN ne sont jamais un SIREN', () => {
    assert.equal(chercherIdentifiantsVendeur('Société au capital de 552100018 € - RCS Exemple').siren_pied, null);
    assert.equal(chercherIdentifiantsVendeur('SIREN : tél 552100018 NAF 749A').siren_pied, null);
  });
  test('2.3 L2 : n° de TVA polonais et allemand (une étiquette TVA / VAT / NIP / USt est exigée)', () => {
    assert.equal(chercherIdentifiantsVendeur('Exemple Sp. z o.o. NIP PL 123-456-78-90').tva_ue, 'PL1234567890');
    assert.equal(chercherIdentifiantsVendeur('Exemple Sp. z o.o. VAT ID: PL1234567890').tva_ue, 'PL1234567890');
    assert.equal(chercherIdentifiantsVendeur('Exemple GmbH USt-IdNr.: DE123456789').tva_ue, 'DE123456789');
    assert.equal(chercherIdentifiantsVendeur('Réf. DE123456789 sans étiquette').tva_ue, null);
  });
  test('2.4 le n° de TVA du CLIENT et celui d\'un TIERS (affactureur) ne sont jamais ceux du vendeur', () => {
    const texte = [`Client : Atelier Fictif - N° TVA client : FR ${CLE_CLIENT} ${CLIENT}`, 'Lignes de la facture', `Cession de créance : Factor Exemple, TVA FR ${CLE_TIERS} ${TIERS}`, 'Conditions de règlement : 30 jours', PIED].join('\n');
    const r = chercherIdentifiantsVendeur(texte, { sirens: [CLIENT], tvas: [`FR${CLE_CLIENT}${CLIENT}`] });
    assert.equal(r.tva_fr.siren, FOURNISSEUR);
    assert.equal(r.siren_pied, FOURNISSEUR);
    const seulTiers = chercherIdentifiantsVendeur(`Cession de créance : Factor Exemple, TVA FR ${CLE_TIERS} ${TIERS}`);
    assert.deepEqual([seulTiers.tva_fr, seulTiers.siren_pied], [null, null]);
  });
  test('2.5 deux n° possibles qu\'on ne sait pas départager : aucun, avec un avertissement', () => {
    const r = chercherIdentifiantsVendeur([`Exemple SA RCS Exemple ${FOURNISSEUR}`, `Autre Exemple RCS Exemple ${TIERS}`].join('\n'));
    assert.equal(r.siren_pied, null);
    assert.ok(r.avertissements.some((a) => a.startsWith('identifiant_ambigu')));
  });
  test('2.6 L7 : le SIREN du client dans son n° de TVA (ligne « TVA client », jamais « Service client »)', () => {
    assert.equal(chercherTvaClient(`N° TVA client : FR ${CLE_CLIENT} ${CLIENT}`)?.siren, CLIENT);
    assert.equal(chercherTvaClient(`Service client 0100000000 - TVA FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`), null);
    assert.equal(chercherTvaClient(`N° TVA client : FR41${CLIENT}`), null, 'clé fausse : rien');
  });
});

describe('3. La lecture d\'une facture (PDF texte, faux client IA)', () => {
  test('3.1 L1 : SIREN du pied de page, sans second appel ; l\'origine est notée ; le contrôle n\'est plus rouge', async () => {
    const c = faux({ ...BASE });
    const lu = await lire(c, [PIED], { image: true });
    const x = lu.scan.extraction;
    assert.equal(c.vus.length, 1, 'aucun appel de plus : le second regard sur l\'image ne se lance pas');
    assert.deepEqual([x.fournisseur.siren, x.fournisseur.siret, x.origine_identifiant], [FOURNISSEUR, null, 'siren_pied']);
    assert.equal(x.fournisseur.tva, `FR${CLE_FOURNISSEUR}${FOURNISSEUR}`);
    assert.equal(sirenDe(x), FOURNISSEUR);
    const ctl = controleSiret(x);
    assert.equal(ctl.etat, 'alerte');
    assert.match(ctl.phrase, /SIREN seul : agence à vérifier \(lu dans les mentions légales\)/);
  });
  test('3.2 SIREN seulement dans le n° de TVA français : déduit (clé juste), origine « tva_deduit »', async () => {
    const lu = await lire(faux({ ...BASE }), [`Exemple SA TVA Intracommunautaire : FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant], [FOURNISSEUR, 'tva_deduit']);
    assert.match(controleSiret(x).phrase, /déduit du n° de TVA FR40552100018/);
  });
  test('3.3 n° de TVA français à clé fausse : rien n\'est déduit, avertissement, contrôle toujours en défaut', async () => {
    const lu = await lire(faux({ ...BASE }), [`Exemple SA TVA Intracommunautaire : FR 41 ${FOURNISSEUR}`]);
    const x = lu.scan.extraction;
    assert.equal(x.fournisseur.siren, null);
    assert.ok(lu.avertissements.includes('tva_cle_incorrecte') && x.avertissements.includes('tva_cle_incorrecte'));
    const ctl = controleSiret(x);
    assert.equal(ctl.etat, 'anomalie');
    assert.match(ctl.phrase, /clé du n° de TVA incorrecte, SIREN non déduit/);
  });
  test('3.4 L2 : fournisseur polonais, n° de TVA = identifiant « tva_ue » ; pas de second appel ; contrôle SIRET gris, jamais rouge', async () => {
    const c = faux({ ...BASE });
    const lu = await lire(c, ['Exemple Sp. z o.o. ul. Przykladowa 1 - VAT ID: PL1234567890'], { image: true });
    const x = lu.scan.extraction;
    assert.equal(c.vus.length, 1);
    assert.deepEqual([x.fournisseur.siret, x.fournisseur.siren, x.fournisseur.tva_ue, x.origine_identifiant], [null, null, 'PL1234567890', 'tva_ue']);
    const ctl = controleSiret(x);
    assert.deepEqual([ctl.etat, ctl.aConfirmer], ['indisponible', undefined]);
    assert.equal(ctl.phrase, 'Fournisseur de l’UE : n° de TVA PL1234567890');
    assert.match(ctl.bulle, /autre pays de l’UE/);
  });
  test('3.5 L2 : n° allemand lu par l\'IA (clé « tva »)', async () => {
    const lu = await lire(faux({ ...BASE, tva: 'DE 123456789' }), ['Exemple GmbH Beispielstrasse 1']);
    assert.equal(lu.scan.extraction.fournisseur.tva_ue, 'DE123456789');
  });
  test('3.6 priorité : un SIRET écrit n\'est jamais écrasé (ni par le pied de page, ni par la TVA)', async () => {
    const SIRET = `${FOURNISSEUR}00019`;
    const lu = await lire(faux({ ...BASE, siret: SIRET, tva: `FR${CLE_TIERS}${TIERS}` }), [PIED]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siret, x.fournisseur.siren, x.origine_identifiant], [SIRET, FOURNISSEUR, undefined]);
    assert.ok(x.avertissements.includes('tva_differente_du_siret'));
  });
  test('3.7 priorité : le SIREN du pied de page passe avant celui déduit d\'un n° de TVA lu par l\'IA ; le désaccord est signalé', async () => {
    const lu = await lire(faux({ ...BASE, tva: `FR${CLE_TIERS}${TIERS}` }), [`Exemple SA S.A.S. au capital de 10 000 € - ${FOURNISSEUR} - NAF : 749A`]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant], [FOURNISSEUR, 'siren_pied']);
    assert.ok(x.avertissements.includes('identifiants_differents'));
  });
  test('3.8 le n° de TVA lu par l\'IA donne un SIREN quand rien d\'autre n\'existe (origine « tva_deduit »)', async () => {
    const lu = await lire(faux({ ...BASE, tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}` }), ['Exemple SA sans mention']);
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.origine_identifiant], [FOURNISSEUR, 'tva_deduit']);
  });
  test('3.9 la facture cite le n° de TVA d\'un affactureur : il n\'est pas pris pour celui du fournisseur', async () => {
    const lu = await lire(faux({ ...BASE }), [`Cession de créance : Factor Exemple, TVA FR ${CLE_TIERS} ${TIERS}`, 'Conditions de règlement : 30 jours', 'Pas d\'escompte pour paiement anticipé', PIED]);
    assert.equal(lu.scan.extraction.fournisseur.siren, FOURNISSEUR);
    const seul = await lire(faux({ ...BASE }), [`Cession de créance : Factor Exemple, TVA FR ${CLE_TIERS} ${TIERS}`]);
    assert.equal(seul.scan.extraction.fournisseur.siren, null);
  });
  test('3.10 le n° de TVA du CLIENT, pris par l\'IA pour celui du fournisseur, est ignoré', async () => {
    const lu = await lire(faux({ ...BASE, tva: `FR${CLE_CLIENT}${CLIENT}`, destinataire: { nom: 'Atelier Fictif', tva: `FR${CLE_CLIENT}${CLIENT}` } }), ['Exemple SA']);
    const x = lu.scan.extraction;
    assert.equal(x.fournisseur.siren, null);
    assert.equal(x.destinataire.siren, CLIENT);
  });
  test('3.11 L7 : SIREN du client déduit de son n° de TVA (réponse de l\'IA, ou ligne « TVA client » du texte) ; le contrôle « Destinataire » le reconnaît', async () => {
    const ident = { nom: 'Atelier Fictif', noms: ['Atelier Fictif'], siren: CLIENT, siret: `${CLIENT}00010`, adresseMots: [] };
    const parIa = await lire(faux({ ...BASE, destinataire: { nom: 'Atelier Fictif', tva: `FR${CLE_CLIENT}${CLIENT}` } }), ['Exemple SA']);
    assert.deepEqual([parIa.scan.extraction.destinataire.siren, parIa.scan.extraction.destinataire.siren_origine], [CLIENT, 'tva']);
    assert.equal(controleDestinataire(parIa.scan.extraction, ident).etat, 'ok');
    const parTexte = await lire(faux({ ...BASE, destinataire: { nom: 'Atelier Fictif' } }), [`N° TVA client : FR ${CLE_CLIENT} ${CLIENT}`]);
    assert.equal(parTexte.scan.extraction.destinataire.siren, CLIENT);
    const fausse = await lire(faux({ ...BASE, destinataire: { nom: 'Atelier Fictif', tva: `FR41${CLIENT}` } }), ['Exemple SA']);
    assert.equal(fausse.scan.extraction.destinataire.siren, null, 'clé de TVA fausse : le SIREN du client n\'est pas déduit');
  });
  test('3.12 le SIREN du client n\'est jamais retenu comme celui du fournisseur (pied de page du client)', async () => {
    const lu = await lire(faux({ ...BASE }), [`Atelier Fictif S.A.S. au capital de 5 000 € - ${CLIENT} - NAF : 4120A`]);
    assert.equal(lu.scan.extraction.fournisseur.siren, null);
  });
  test('3.13 rien de nouveau quand le texte n\'a aucun identifiant : même résultat qu\'avant (forme de l\'extraction inchangée)', async () => {
    const lu = await lire(faux({ ...BASE }), ['Exemple SA - aucun numéro']);
    assert.deepEqual(lu.scan.extraction.fournisseur, { nom: 'Exemple SA', siret: null, siren: null, adresse: null });
    assert.equal('origine_identifiant' in lu.scan.extraction, false);
  });
});
