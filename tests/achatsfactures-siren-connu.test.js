// Règle 1 des contrôles verts, cas B et C (28/12/2026) : le SIREN déjà lu et déjà connu. Un test par critère du brief, nommé par son numéro.
// Noms, numéros et IBAN INVENTÉS (SIREN à clé de Luhn juste).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  controlerFacture, controleSiret, sirenDejaConnu, sirenDe, constatDe, luhnValide, siretValide, VERSION_REGLE, PHRASE_PROPRE_ENTREPRISE,
  PHRASE_SIREN_NON_REPRIS_IBAN, PHRASE_SIREN_NON_REPRIS_ILLISIBLE,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, niveauPastille, passeLesControles } from '../js/modules/achatsfactures/pastilles.js';

const SIREN = '900000001';
const FAUX = `${SIREN}00011`;
const IBAN = 'FR7630006000011234567890189';
const AUTRE_IBAN = 'FR7610107001011234567890129';
const IDENT = { nom: 'Exemple', noms: ['Exemple'], alias: [], siren: '900000019', siret: null, adresseMots: [], adresses: [] };

const facture = ({ fournisseur = {}, x = {}, ...o } = {}) => ({
  id: 'f1', statut: 'a_valider', numero: 'N-2', numero_normalise: 'N-2', date_facture: '2026-12-02', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: 'Matériaux Essai', fournisseur_siren: SIREN, type_document: 'facture', iban_normalise: x.iban ? x.iban.replace(/[^A-Z0-9]/g, '') : null,
  extraction: { numero: 'N-2', montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban: null, fournisseur: { nom: 'Matériaux Essai', siret: FAUX, siren: SIREN, ...fournisseur }, destinataire: { nom: 'Exemple' }, ...x }, ...o,
});
const preuve = (o = {}) => ({ id: 'p1', statut: 'acceptee', numero: 'N-1', numero_normalise: 'N-1', date_facture: '2026-11-01', montant_ht: 50, montant_ttc: 60, type_document: 'facture', fournisseur: 'MATERIAUX ESSAI SAS', fournisseur_siren: SIREN, iban_normalise: IBAN, ...o });
const RELU = { avertissements: ['identite_completee_par_image'] };
const controles = (f, memes = [preuve()], options = {}, identite = IDENT) => controlerFacture(f, memes, [{ position: 1, montant_ht: 100 }], identite, options);
const siret = (...a) => controles(...a).find((c) => c.id === 'siret');
const PHRASE_B = `SIREN ${SIREN} (connu) ; SIRET lu ${FAUX} : faux à la fin, non retenu`;
const PHRASE_C = `SIREN ${SIREN} relu sur l’image, égal à celui déjà connu`;
const rouge = `SIRET ${FAUX} invalide`;
const vue = (c) => [c.etat, c.phrase];

describe('Règle 1 : SIREN déjà connu (cas B et C)', () => {
  test('jeu d’essai : clés justes et fausses comme attendu', () => assert.deepEqual([luhnValide(SIREN), siretValide(FAUX), sirenDe(facture().extraction)], [true, false, SIREN]));
  test('R1-B1 SIRET faux à la fin, une facture comptée au nom cohérent, IBAN connu : vert, phrase B ; la valeur lue ne change pas', () => {
    const f = facture({ x: { iban: IBAN } });
    const c = siret(f);
    assert.deepEqual([...vue(c), c.preuveId, c.detailConstat], ['ok', PHRASE_B, 'p1', `SIREN ${SIREN}`]);
    assert.equal(f.extraction.fournisseur.siret, FAUX);
  });
  test('R1-B2 seule autre facture « à valider », rejetée, de test ou un avoir : rouge comme avant', () => {
    for (const o of [{ statut: 'a_valider' }, { statut: 'refusee' }, { test: true }, { type_document: 'avoir' }, { fournisseur_siren: '900000027' }]) assert.deepEqual(vue(siret(facture(), [preuve(o)])), ['anomalie', rouge], JSON.stringify(o));
  });
  test('R1-B3 IBAN valide inconnu : rouge « non repris : IBAN différent », la ligne « IBAN » reste orange ; un IBAN reconnu pour ce fournisseur passe', () => {
    const f = facture({ x: { iban: AUTRE_IBAN } });
    const memes = [preuve(), preuve({ id: 'p2', numero: 'N-0', numero_normalise: 'N-0', montant_ttc: 61 })];
    const tous = controles(f, memes);
    assert.deepEqual(vue(tous.find((c) => c.id === 'siret')), ['anomalie', `${rouge} ; ${PHRASE_SIREN_NON_REPRIS_IBAN}`]);
    assert.equal(tous.find((c) => c.id === 'iban').etat, 'alerte');
    assert.equal(constatDe(tous.find((c) => c.id === 'siret')).constat, constatDe(controleSiret(f.extraction)).constat, 'un point acquitté le reste');
    assert.equal(siret(f, memes, { ibansReconnus: [{ iban: AUTRE_IBAN, reconnu_le: '2026-12-01' }] }).etat, 'ok');
  });
  test('R1-B4 IBAN à clé fausse, partiel ou étoilé : pas vert ; masqué « prélèvement » : vert', () => {
    for (const iban of ['FR7630006000011234567890188', 'FR76300060000112', 'FR76 **** **** 0189', '••••']) {
      assert.deepEqual(vue(siret(facture({ x: { iban } }))), ['anomalie', `${rouge} ; ${PHRASE_SIREN_NON_REPRIS_ILLISIBLE}`], iban);
    }
    assert.equal(siret(facture({ x: { iban: 'FR76 XXXX XXXX XXXX XXXX X189' } })).etat, 'ok');
  });
  test('R1-B5 nom lu sans rapport avec celui de la preuve, ou nom non lu : rouge', () => {
    for (const nom of ['Transports Inventés', null]) assert.deepEqual(vue(siret(facture({ fournisseur: { nom } }))), ['anomalie', rouge], String(nom));
  });
  test('R1-B6 aucun IBAN lu : vert', () => assert.deepEqual(vue(siret(facture(), [preuve({ iban_normalise: null })])), ['ok', PHRASE_B]));
  test('R1-B7 SIRET de 13 ou 15 chiffres, ou SIREN à clé fausse : rouge, inchangé', () => {
    for (const s of [FAUX.slice(0, 13), `${FAUX}1`, '90000000200011']) assert.deepEqual(vue(siret(facture({ fournisseur: { siret: s } }))), ['anomalie', `SIRET ${s} invalide`], s);
  });
  test('R1-B8 un avertissement d’identité interdit la reprise', () => {
    for (const a of ['tva_cle_incorrecte', 'tva_siren_invalide', 'tva_differente_du_siret', 'identifiants_differents', 'identifiant_ambigu:siren', 'identite_client_inconnue', 'fournisseur_nom_du_client', 'fournisseur_egal_destinataire', 'fournisseur_destinataire_inverses', 'tva_ue']) {
      assert.notEqual(siret(facture({ x: { avertissements: [a] } })).etat, 'ok', a);
    }
    assert.notEqual(siret(facture({ fournisseur: { tva_ue: 'BE0123456789' } })).etat, 'ok');
  });
  test('R1-C1 relu sur l’image, égal, preuve comptée, nom cohérent : vert, phrase C (SIRET juste ou SIREN seul)', () => {
    for (const fournisseur of [{ siret: null }, { siret: `${SIREN}00008`.slice(0, 14) }]) {
      const s = fournisseur.siret && !siretValide(fournisseur.siret) ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${SIREN}0001${n}`).find(siretValide) : fournisseur.siret;
      assert.deepEqual(vue(siret(facture({ fournisseur: { siret: s }, x: RELU }))), ['ok', PHRASE_C], String(s));
    }
  });
  test('R1-C2 aucune preuve comptée : orange « à vérifier » comme avant', () => {
    const f = facture({ fournisseur: { siret: null }, x: RELU });
    assert.deepEqual(siret(f, [preuve({ statut: 'a_valider' })]), controleSiret(f.extraction, false, f.fournisseur, { identite: IDENT, siren: SIREN }));
    assert.match(siret(f, []).phrase, /SIREN relu sur l’image : à vérifier/);
  });
  test('R1-7 facture de test (ou fournisseur d’essai) : jamais reprise ; saisie sans PDF : inchangée', () => {
    assert.equal(siret(facture({ test: true })).etat, 'anomalie');
    assert.equal(siret(facture(), [preuve()], { contenu: { test: true, voisines: [], lignesVoisines: new Map() } }).etat, 'anomalie');
    assert.equal(siret(facture(), [preuve()], { fournisseurEssai: true }).etat, 'anomalie');
    assert.equal(siret(facture({ sans_pdf: true })).etat, 'indisponible');
  });
  test('R1-8 le SIREN de l’espace lui-même : orange « ta propre entreprise », jamais vert', () => {
    const c = siret(facture(), [preuve()], {}, { ...IDENT, siren: SIREN });
    assert.deepEqual(vue(c), ['alerte', PHRASE_PROPRE_ENTREPRISE]);
  });
  test('R1-9 factures précédentes illisibles (null) : résultat d’avant, jamais vert', () => {
    assert.deepEqual(vue(siret(facture(), null)), ['anomalie', rouge]);
    assert.deepEqual(sirenDejaConnu(facture(), facture().extraction, null), { refus: 'panne' });
  });
  test('R1-10 avec le vert, « Doublon » reste rouge si le numéro est déjà compté, et la facture ne passe pas ses contrôles', () => {
    const tous = controles(facture(), [preuve({ numero: 'N-2', numero_normalise: 'N-2' })]);
    assert.equal(tous.find((c) => c.id === 'siret').etat, 'ok');
    assert.equal(tous.find((c) => c.id === 'doublon').etat, 'anomalie');
    assert.equal(passeLesControles(tous, facture()), false);
    assert.match(readFileSync(new URL('../functions/src/base/compter-facture.js', import.meta.url), 'utf8'), /controlerFacture\(f, lu\.ctx\.meme/);
  });
  test('R1-11 la liste donne aux voisines statut, test, nom et IBAN : même état que la fiche ; le serveur lit les mêmes colonnes', () => {
    const liste = (autre) => [facture({ x: { iban: IBAN }, lignes_etat: 'lues', lignes_somme_ht: 100 }), { ...preuve(autre), extraction: null }];
    const pastille = (l) => calculerPastilles(l, { f1: 1 }, true, true, IDENT).f1;
    assert.equal(pastille(liste()).niveau, 'ok', pastille(liste()).texte);
    for (const o of [{ test: true }, { statut: 'a_valider' }, { fournisseur: 'Transports Inventés' }, { iban_normalise: AUTRE_IBAN }]) assert.equal(pastille(liste(o)).niveau, 'danger', JSON.stringify(o));
    const assistant = readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8');
    const colonnes = /export const COLONNES_LIEES = \[([^\]]*)\]/.exec(assistant)[1];
    for (const c of ['statut', 'fournisseur', 'fournisseur_siren', 'iban_normalise', 'type_document']) assert.ok(colonnes.includes(`'${c}'`), c);
    assert.match(assistant, /\{ \.\.\.a, test: true \}/);
  });
  test('R1-12 facture comptée : inchangée ; VERSION_REGLE 17', () => {
    const f = facture({ statut: 'acceptee' });
    assert.equal(niveauPastille(controles(f), f).texte, 'Facture déjà décidée : rien à contrôler');
    assert.equal(VERSION_REGLE, 17);
  });
  test('R1-B9 SIREN lu à part, différent du début du SIRET faux : jamais de reprise', () => {
    const avec = (siren) => siret(facture({ x: { fournisseur: { nom: 'MATERIAUX ESSAI SAS', siret: FAUX, siren } } }));
    assert.equal(avec(SIREN).etat, 'ok');
    assert.deepEqual(vue(avec('900000027')), ['anomalie', rouge]);
  });
  test('R1-13 liste des factures de test illisible : pas de vert, « IBAN » inchangé ; serveur, fiche et liste le disent au contrôle', () => {
    const f = facture({ x: { iban: IBAN } });
    assert.deepEqual(vue(siret(f, [preuve()], { testsIllisibles: true })), ['anomalie', rouge]);
    const ibanDe = (o) => controles(f, [preuve()], o).find((c) => c.id === 'iban');
    assert.deepEqual(ibanDe({ testsIllisibles: true }), ibanDe({}));
    const lu = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
    assert.match(lu('functions/src/base/assistant-achats.js'), /catch\(\(\) => \{ testsIllisibles = true;/);
    assert.equal((lu('functions/src/base/assistant-achats.js').match(/testsIllisibles: (lu\.)?ctx\.testsIllisibles/g) ?? []).length, 2);
    assert.match(lu('functions/src/base/compter-facture.js'), /testsIllisibles: lu\.ctx\.testsIllisibles/);
    assert.match(lu('js/modules/achatsfactures/examiner.js'), /testsIllisibles = !testsTous\?\.has;[\s\S]*testsIllisibles: d\.testsIllisibles/);
    assert.match(lu('js/modules/achatsfactures/ecran.js'), /!lue\.testsLus\);/);
    assert.match(lu('js/modules/achatsfactures/statut-controles.js'), /!lue\.testsLus\);/);
  });
});
