// Lecture des factures : identifiant du FOURNISSEUR trouvé par le code (pied de page, n° de TVA français, n° de TVA de l'UE) et SIREN du CLIENT déduit de son n° de TVA.
// Aucun appel réseau : faux client IA, PDF inventés. DÉPÔT PUBLIC : sociétés « Exemple », SIREN inventés (clé de Luhn juste), aucune valeur d'une vraie facture.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { lireFacture } from '../functions/src/base/lecture-factures/moteur.js';
import { chercherIdentifiantsVendeur, chercherTvaClient, cleTvaFrancaise, lireTvaFrancaise, tvaUeValide, sirenJuste } from '../functions/src/base/lecture-factures/identifiants.js';
import { controleSiret, controleDestinataire, sirenDe } from '../js/modules/achatsfactures/controles.js';

const FOURNISSEUR = '900000019'; const CLE_FOURNISSEUR = '25';   // inventé, Luhn juste ; clé de TVA calculée à part
const CLIENT = '900000001'; const CLE_CLIENT = '68';
const TIERS = '900000027'; const CLE_TIERS = '49';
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
    assert.ok(sirenJuste(FOURNISSEUR) && !sirenJuste('900000010'));
  });
  test('1.2 TVA française : bonne clé = SIREN déduit ; mauvaise clé ou SIREN faux = rien, avec la raison', () => {
    assert.deepEqual(lireTvaFrancaise(`FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`), { tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}`, siren: FOURNISSEUR, raison: null });
    assert.deepEqual(lireTvaFrancaise(`FR41${FOURNISSEUR}`), { tva: `FR41${FOURNISSEUR}`, siren: null, raison: 'cle_incorrecte' });
    assert.equal(lireTvaFrancaise(`FR${CLE_FOURNISSEUR}900000010`).raison, 'siren_invalide');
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
    assert.equal(chercherIdentifiantsVendeur('Société au capital de 900000019 € - RCS Exemple').siren_pied, null);
    assert.equal(chercherIdentifiantsVendeur('SIREN : tél 900000019 NAF 749A').siren_pied, null);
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
    assert.equal(ctl.etat, 'ok'); // Contrôles 1 (22/12/2026) : un SIREN valide seul est vert (seul le SIREN est obligatoire)
    assert.match(ctl.phrase, new RegExp(`^SIREN lu : ${FOURNISSEUR} \\(lu dans les mentions légales\\)`));
  });
  test('3.2 SIREN seulement dans le n° de TVA français : déduit (clé juste), origine « tva_deduit »', async () => {
    const lu = await lire(faux({ ...BASE }), [`Exemple SA TVA Intracommunautaire : FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant], [FOURNISSEUR, 'tva_deduit']);
    assert.match(controleSiret(x).phrase, /déduit du n° de TVA FR25900000019/);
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

describe('4. Corrections de la relecture Fable du 13/12/2026', () => {
  const IBAN_FR = 'IBAN : FR76 3000 4000 0312 3456 7890 143';
  test('4.1 B2 : TVA du vendeur + IBAN français sur la facture : le SIREN est déduit, aucune ambiguïté', async () => {
    const r = chercherIdentifiantsVendeur([`Exemple SA TVA intracom : FR ${CLE_FOURNISSEUR} ${FOURNISSEUR}`, IBAN_FR].join('\n'));
    assert.deepEqual([r.tva_fr?.siren, r.avertissements], [FOURNISSEUR, []]);
    const lu = await lire(faux({ ...BASE }), [`Exemple SA TVA intracom : FR${CLE_FOURNISSEUR}${FOURNISSEUR}`, IBAN_FR]);
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.origine_identifiant], [FOURNISSEUR, 'tva_deduit']);
  });
  test('4.2 B2 : IBAN français seul : aucun n° de TVA, aucun avertissement, forme inchangée', async () => {
    const lu = await lire(faux({ ...BASE }), ['Exemple SA', IBAN_FR, 'FR76 3000 4000 0312 3456 7890 143']);
    assert.deepEqual(lu.scan.extraction.fournisseur, { nom: 'Exemple SA', siret: null, siren: null, adresse: null });
    assert.equal(lu.scan.extraction.avertissements.some((a) => a.startsWith('tva_')), false);
  });
  test('4.3 B2 : IBAN étranger sous une ligne « TVA » : jamais pris pour un n° de TVA de l\'UE ; le second regard sur l\'image part', async () => {
    const c = faux({ ...BASE }, { fournisseur: { nom: 'Exemple SA', siret: null, siren: null, adresse: null } });
    const lu = await lire(c, ['Total TVA 20,00', 'IBAN ES91 2100 0418 4502 0005 1332', 'ES91 2100 0418 4502 0005 1332'], { image: true });
    assert.equal(lu.scan.extraction.fournisseur.tva_ue ?? null, null);
    assert.equal(c.vus.length, 2);
  });
  test('4.4 B3 : « Facturé à », « Adressée à », « Livré à » (avec accents) : le SIREN du client est déduit, le vendeur n\'est pas confondu avec lui', () => {
    for (const mot of ['Facturé à', 'Adressée à', 'Livré à', 'FACTURÉ À']) {
      assert.equal(chercherTvaClient(`${mot} : ATELIER FICTIF - TVA FR ${CLE_CLIENT} ${CLIENT}`)?.siren, CLIENT, mot);
    }
    const r = chercherIdentifiantsVendeur([`Facturé à : ATELIER FICTIF`, `N° TVA : FR ${CLE_CLIENT} ${CLIENT}`].join('\n'));
    assert.equal(r.tva_fr, null, 'la ligne sous « Facturé à » n\'est pas au vendeur');
  });
  test('4.5 I2 : sans SIREN du client connu (ni espace ni destinataire), aucun SIREN ni n° de TVA français n\'est déduit du texte ou de l\'IA ; le doute est noté', async () => {
    const lu = await lire(faux({ ...BASE, tva: `FR${CLE_CLIENT}${CLIENT}` }), [PIED], { espace: null });
    const x = lu.scan.extraction;
    assert.equal(x.fournisseur.siren, null);
    assert.ok(x.avertissements.includes('identite_client_inconnue'));
    const ue = await lire(faux({ ...BASE }), ['Exemple Sp. z o.o. VAT ID: PL1234567890'], { espace: null });
    assert.equal(ue.scan.extraction.fournisseur.tva_ue, 'PL1234567890', 'un n° de l\'UE n\'est jamais celui d\'un client français');
  });
  test('4.6 I3 : l\'IA met la TVA du VENDEUR dans « destinataire » : le SIRET écrit n\'est pas écarté, « Destinataire » ne devient pas faux', async () => {
    const SIRET = `${FOURNISSEUR}00019`;
    const lu = await lire(faux({ ...BASE, siret: SIRET, destinataire: { nom: 'Atelier Fictif', tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}` } }), ['Exemple SA']);
    const x = lu.scan.extraction;
    assert.equal(x.fournisseur.siret, SIRET);
    assert.equal(x.destinataire.siren, null);
    const memeTva = await lire(faux({ ...BASE, tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}`, destinataire: { nom: 'Atelier Fictif', tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}` } }), ['Exemple SA']);
    assert.equal(memeTva.scan.extraction.destinataire.siren, null);
  });
  test('4.7 I4 : « DE », « SI » en majuscules dans une phrase ne sont pas des pays ; l\'étiquette doit être collée au numéro', () => {
    assert.equal(chercherIdentifiantsVendeur('TVA 20% SUR COMMANDE DE 123456789').tva_ue, null);
    assert.equal(chercherIdentifiantsVendeur('Total TVA 20,00\nREMISE SI 12345678 ARTICLES').tva_ue, null);
    assert.equal(chercherIdentifiantsVendeur('Total TVA 20,00 - ref DE123456789').tva_ue, null, 'étiquette trop loin du numéro');
    assert.equal(chercherIdentifiantsVendeur('N° TVA intracommunautaire : DE 123 456 789').tva_ue, 'DE123456789');
  });
  test('4.8 NIP polonais écrit sans « PL »', () => {
    assert.equal(chercherIdentifiantsVendeur('Exemple Sp. z o.o. NIP: 123-456-78-90').tva_ue, 'PL1234567890');
  });
  test('4.9 I5 : le tiers (à l\'ordre de, expédié par) et le mot « identifiant » ne donnent pas le SIREN du vendeur', () => {
    assert.equal(chercherIdentifiantsVendeur([`Règlement à l'ordre exclusif de Exemple Finance`, `SA au capital de 10 000 € RCS Exemple ${TIERS}`].join('\n')).siren_pied, null);
    assert.equal(chercherIdentifiantsVendeur([`Expédié par Exemple Transports`, `SIRET ${TIERS}`].join('\n')).siren_pied, null);
    assert.equal(chercherIdentifiantsVendeur(`Votre identifiant : ${FOURNISSEUR}`).siren_pied, null);
  });
  test('4.10 limites de mot : « précédent », « excédent », « concession », « Factory » n\'écartent plus les mentions légales', () => {
    for (const mot of ['facture précédente', 'excédent de stock', 'concession Exemple', 'Factory Exemple']) {
      assert.equal(chercherIdentifiantsVendeur([mot, PIED].join('\n')).siren_pied, FOURNISSEUR, mot);
    }
  });
  test('4.11 « Code client », « Service client », « Conditions de livraison » n\'écartent plus la ligne ; « client » et « livraison » seuls l\'écartent encore', () => {
    for (const mot of ['Code client : C0012', 'Service client 0100000000', 'Conditions de livraison : franco']) {
      assert.equal(chercherIdentifiantsVendeur([mot, PIED].join('\n')).siren_pied, FOURNISSEUR, mot);
    }
    assert.equal(chercherIdentifiantsVendeur(['Adresse de livraison : 1 rue Exemple', PIED].join('\n')).siren_pied, null);
  });
  test('4.12 I7 : aucun numéro d\'une vraie société dans les fichiers de la PR', async () => {
    const { readFileSync } = await import('node:fs');
    const fichiers = ['../functions/src/base/lecture-factures/identifiants.js', '../functions/src/base/lecture-factures/moteur.js', '../docs/banc-essai-lecture.md'];
    for (const f of fichiers) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), new RegExp(['8231717', '07|4798356', '88|73410007', '14|3062811', '54|constaté sur de vraies'].join('')), f);
  });
});

describe('5. SIREN du fournisseur écrit SEUL, sans SIRET complet (16/12/2026)', () => {
  // Cas des scans (pied de page « RCS <ville> B » + 9 chiffres) et des Factur-X dont l'identifiant légal du vendeur est un SIREN (schéma 0002, 9 chiffres). Numéros inventés.
  const lireScan = (client, { espace = ESPACE } = {}) => lire(client, ['Exemple SA - aucun numéro'], { espace });
  test('5.1 la clé « siren » de l\'IA donne le SIREN du fournisseur, origine « siren_lu », sans second appel', async () => {
    const c = faux({ ...BASE, siren: '900 000 019' });
    const lu = await lire(c, ['Exemple SA - aucun numéro'], { image: true });
    const x = lu.scan.extraction;
    assert.equal(c.vus.length, 1, 'le second regard sur l\'image ne se lance pas : un SIREN est déjà lu');
    assert.deepEqual([x.fournisseur.siren, x.fournisseur.siret, x.origine_identifiant], [FOURNISSEUR, null, 'siren_lu']);
    assert.equal(sirenDe(x), FOURNISSEUR);
    assert.match(controleSiret(x).phrase, /^SIREN lu : /); // Contrôles 1 : vert « SIREN lu »
  });
  test('5.2 un « siret » de 9 chiffres est un SIREN (gardé), pas jeté', async () => {
    const lu = await lireScan(faux({ ...BASE, siret: FOURNISSEUR }));
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.fournisseur.siret, lu.scan.extraction.origine_identifiant], [FOURNISSEUR, null, 'siren_lu']);
  });
  test('5.3 jamais le SIREN du client (espace ou destinataire), jamais un SIREN à la clé fausse', async () => {
    assert.equal((await lireScan(faux({ ...BASE, siren: CLIENT }))).scan.extraction.fournisseur.siren, null);
    const dest = await lire(faux({ ...BASE, siren: TIERS, destinataire: { nom: 'Autre Client Exemple', siren: TIERS } }), ['Exemple SA']);
    assert.equal(dest.scan.extraction.fournisseur.siren, null);
    assert.equal((await lireScan(faux({ ...BASE, siren: '900000010' }))).scan.extraction.fournisseur.siren, null);
  });
  test('5.4 sans aucun SIREN du client connu, rien n\'est pris (comme pour le n° de TVA)', async () => {
    const lu = await lireScan(faux({ ...BASE, siren: FOURNISSEUR }), { espace: null });
    assert.equal(lu.scan.extraction.fournisseur.siren, null);
  });
  test('5.5 priorités : un SIRET écrit gagne ; le SIREN lu passe avant celui déduit d\'un n° de TVA, le désaccord est signalé', async () => {
    const SIRET = `${FOURNISSEUR}00019`;
    const avecSiret = await lireScan(faux({ ...BASE, siret: SIRET, siren: TIERS }));
    assert.deepEqual([avecSiret.scan.extraction.fournisseur.siret, avecSiret.scan.extraction.fournisseur.siren], [SIRET, FOURNISSEUR]);
    const desaccord = await lireScan(faux({ ...BASE, siren: FOURNISSEUR, tva: `FR${CLE_TIERS}${TIERS}` }));
    const x = desaccord.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant], [FOURNISSEUR, 'siren_lu']);
    assert.ok(x.avertissements.includes('identifiants_differents'));
    const accord = await lireScan(faux({ ...BASE, siren: FOURNISSEUR, tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}` }));
    assert.deepEqual([accord.scan.extraction.fournisseur.tva, accord.scan.extraction.avertissements.includes('identifiants_differents')], [`FR${CLE_FOURNISSEUR}${FOURNISSEUR}`, false]);
  });
  test('5.6 PDF texte : les mentions légales trouvées par le code passent avant le SIREN lu par l\'IA ; le désaccord est signalé', async () => {
    const lu = await lire(faux({ ...BASE, siren: FOURNISSEUR }), [`Exemple SA S.A.S. au capital de 10 000 € - ${TIERS} - NAF : 749A`]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant], [TIERS, 'siren_pied']);
    assert.ok(x.avertissements.includes('identifiants_differents'));
    assert.match(controleSiret(x).phrase, /Deux SIREN différents sur la facture : à vérifier/);
  });
  test('5.6b le même SIREN confirmé par les mentions légales du texte : origine « siren_pied », aucun avertissement', async () => {
    const lu = await lire(faux({ ...BASE, siren: FOURNISSEUR }), [PIED]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.fournisseur.siren, x.origine_identifiant, x.avertissements.includes('identifiants_differents')], [FOURNISSEUR, 'siren_pied', false]);
    assert.match(controleSiret(x).phrase, /lu dans les mentions légales/);
  });
  test('5.6c n° de TVA d\'un autre pays de l\'UE (9 chiffres passant Luhn) : ses chiffres ne deviennent jamais un SIREN', async () => {
    const parIa = await lireScan(faux({ ...BASE, siren: FOURNISSEUR, tva: `DE${FOURNISSEUR}` }));
    assert.deepEqual([parIa.scan.extraction.fournisseur.siren, parIa.scan.extraction.fournisseur.tva_ue], [null, `DE${FOURNISSEUR}`]);
    const memesChiffres = await lireScan(faux({ ...BASE, siren: FOURNISSEUR, tva: `DE ${FOURNISSEUR}` }));
    assert.equal(memesChiffres.scan.extraction.fournisseur.siren, null);
    const parTexte = await lire(faux({ ...BASE, siren: FOURNISSEUR }), [`Exemple GmbH - USt-IdNr.: DE ${FOURNISSEUR}`]);
    assert.deepEqual([parTexte.scan.extraction.fournisseur.siren, parTexte.scan.extraction.fournisseur.tva_ue, parTexte.scan.extraction.origine_identifiant], [null, `DE${FOURNISSEUR}`, 'tva_ue']);
  });
  test('5.6d désaccords signalés : SIRET de 14 chiffres ≠ « siren », « siret » de 9 chiffres ≠ « siren », SIRET du texte ≠ SIREN lu', async () => {
    const SIRET = `${FOURNISSEUR}00019`;
    const a = await lireScan(faux({ ...BASE, siret: SIRET, siren: TIERS }));
    assert.deepEqual([a.scan.extraction.fournisseur.siret, a.scan.extraction.avertissements.includes('identifiants_differents')], [SIRET, true]);
    const b = await lireScan(faux({ ...BASE, siret: FOURNISSEUR, siren: TIERS }));
    assert.deepEqual([b.scan.extraction.fournisseur.siren, b.scan.extraction.avertissements.includes('identifiants_differents')], [TIERS, true]);
    const c = await lire(faux({ ...BASE, siren: TIERS }), [`Exemple SA - SIRET ${SIRET}`]);
    assert.deepEqual([c.scan.extraction.fournisseur.siret, c.scan.extraction.origine_identifiant, c.scan.extraction.avertissements.includes('identifiants_differents')], [SIRET, 'siret_texte', true]);
    const accord = await lireScan(faux({ ...BASE, siret: SIRET, siren: FOURNISSEUR }));
    assert.equal(accord.scan.extraction.avertissements.includes('identifiants_differents'), false);
  });
  test('5.6e le SIRET lu est celui du CLIENT : aucun SIREN n\'est pris de la clé « siren », le second regard sur l\'image part', async () => {
    const c = faux({ ...BASE, siret: `${CLIENT}00010`, siren: FOURNISSEUR }, { fournisseur: { nom: 'Exemple SA', siren: TIERS } });
    const lu = await lire(c, ['Exemple SA - aucun numéro'], { image: true });
    assert.equal(c.vus.length, 2, 'le second regard sur l\'image est demandé');
    assert.equal(lu.scan.extraction.fournisseur.siren, TIERS, 'seul le SIREN relu sur l\'image compte');
  });
  test('5.7 Factur-X : l\'identifiant légal du vendeur de 9 chiffres (SIREN) est gardé, même sans n° de TVA dans le XML ; aucun appel à l\'IA', async () => {
    const xml = xmlFacturX().replace('12345678900011', FOURNISSEUR)
      .replace('<ram:BuyerTradeParty><ram:Name>Client Exemple</ram:Name>', `<ram:BuyerTradeParty><ram:Name>Atelier Fictif</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${CLIENT}</ram:ID></ram:SpecifiedLegalOrganization>`);
    const c = faux();
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture inventee '.repeat(5), joints: [{ nom: 'factur-x.xml', contenu: xml }] }) }, client: c, espace: ESPACE });
    assert.equal(c.vus.length, 0);
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.fournisseur.siret, lu.scan.extraction.origine_identifiant], [FOURNISSEUR, null, 'siren_lu']);
  });
  test('5.7b Factur-X : 9 chiffres d\'un autre schéma (0060) ne sont pas un SIREN ; sans schéma, seulement avec un n° de TVA français', async () => {
    const { sirenFacturX } = await import('../functions/src/base/lecture-factures/moteur.js');
    assert.deepEqual(sirenFacturX({ fournisseur_siret: FOURNISSEUR, fournisseur_id_schema: '0060' }), { siret: '', siren: null });
    assert.deepEqual(sirenFacturX({ fournisseur_siret: FOURNISSEUR, fournisseur_id_schema: '0002' }), { siret: '', siren: FOURNISSEUR });
    assert.deepEqual(sirenFacturX({ fournisseur_siret: FOURNISSEUR, fournisseur_tva: `FR${CLE_FOURNISSEUR}${FOURNISSEUR}` }), { siret: '', siren: FOURNISSEUR });
    assert.deepEqual(sirenFacturX({ fournisseur_siret: FOURNISSEUR }), { siret: '', siren: null });
    assert.deepEqual(sirenFacturX({ fournisseur_siret: `${FOURNISSEUR}00019`, fournisseur_id_schema: '0009' }), { siret: `${FOURNISSEUR}00019`, siren: null });
    const xml = xmlFacturX().replace('<ram:ID schemeID="0002">12345678900011</ram:ID>', `<ram:ID schemeID="0060">${FOURNISSEUR}</ram:ID>`)
      .replace('<ram:BuyerTradeParty><ram:Name>Client Exemple</ram:Name>', `<ram:BuyerTradeParty><ram:Name>Atelier Fictif</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${CLIENT}</ram:ID></ram:SpecifiedLegalOrganization>`);
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture inventee '.repeat(5), joints: [{ nom: 'factur-x.xml', contenu: xml }] }) }, client: faux(), espace: ESPACE });
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.fournisseur.siret], [null, null]);
  });
  test('5.8 la consigne de lecture demande la clé « siren » du FOURNISSEUR, avec les seules étiquettes SIREN et RCS', async () => {
    const { CONSIGNE_LECTURE } = await import('../functions/src/base/lecture-factures/moteur.js');
    assert.match(CONSIGNE_LECTURE, /la clé "siren" : les 9 chiffres du SIREN du FOURNISSEUR/);
    assert.match(CONSIGNE_LECTURE, /pied de page/);
    assert.match(CONSIGNE_LECTURE, /« SIREN », ou « RCS <ville> B » suivi de 9 chiffres\)/);
    assert.doesNotMatch(CONSIGNE_LECTURE, /« RC »|« N° »/);
  });
});

describe('SI2 (C, 16/12/2026) : option de la relecture d\'identité, le SIREN CONNU de l\'espace ne fait pas un désaccord', () => {
  const SIRET = `${FOURNISSEUR}00019`;
  const OPTION = { ...ESPACE, doutesSansNumerosClient: true };
  const lireAvec = (reponse, espace) => lire(faux(reponse), ['Exemple SA - aucun numéro'], { espace });
  const sansAvert = (x) => { const { avertissements: _a, ...reste } = x; return reste; };
  const avert = (x) => (x.avertissements ?? []).includes('identifiants_differents');

  test('SI2-9 clé « siren » = SIREN de l\'espace à côté du SIRET du fournisseur (et « siret » de 9 chiffres = espace) : avertissement sans l\'option, aucun avec ; le reste identique', async () => {
    for (const reponse of [{ ...BASE, siren: CLIENT, siret: SIRET }, { ...BASE, siret: CLIENT, siren: FOURNISSEUR }]) {
      const sans = (await lireAvec(reponse, { ...ESPACE })).scan.extraction;
      const avec = (await lireAvec(reponse, OPTION)).scan.extraction;
      assert.equal(avert(sans), true, `sans l'option : comportement d'aujourd'hui (${reponse.siret})`);
      assert.equal(avert(avec), false, `avec l'option : plus de désaccord (${reponse.siret})`);
      assert.equal(avec.fournisseur.siren, FOURNISSEUR);
      assert.deepEqual(sansAvert(avec), sansAvert(sans), 'seule la liste des avertissements diffère');
    }
    const a = (await lireAvec({ ...BASE, siren: CLIENT, siret: SIRET }, OPTION)).scan.extraction;
    assert.deepEqual([a.fournisseur.siret, a.fournisseur.siren], [SIRET, FOURNISSEUR]);
  });

  test('SI2-10 avec l\'option, une vraie contradiction reste : SIREN d\'un TIERS, ou SIREN d\'un destinataire LU (pas l\'espace)', async () => {
    assert.equal(avert((await lireAvec({ ...BASE, siren: TIERS, siret: SIRET }, OPTION)).scan.extraction), true);
    const dest = (await lireAvec({ ...BASE, siren: TIERS, siret: SIRET, destinataire: { nom: 'Destinataire Inventé', siren: TIERS } }, OPTION)).scan.extraction;
    assert.equal(avert(dest), true, 'seul le numéro connu de l\'espace est ignoré');
  });
});
