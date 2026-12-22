// IBAN : plus qu'un avertissement simple (décision du 12/12/2026 : « les virements ne sont pas faits avec notre outil »).
// Ce fichier garde le nom d'avant (il portait la règle « IBAN connu par l'historique », retirée avec le circuit de vérification) et verrouille ce qui reste :
// H1 l'IBAN masqué par le fournisseur (prélèvement) reste gris, sans alerte ; H2 la seule alerte « IBAN différent » ne bloque rien et ne demande aucun motif ;
// H3 plus aucune trace du circuit retiré (mise en service, vues d'historique, états, gestes) dans le code lu par le navigateur et par le serveur ;
// H4 le réglage « mise en service » n'est plus lu ; H5 la porte n'ouvre plus les tables du circuit. Tout est inventé : aucun vrai fournisseur, aucun vrai IBAN.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import {
  ibanMasque, controleIban, controlerFacture, alertesAffichees, PHRASE_IBAN_MASQUE, PHRASE_IBAN_DIFFERENT, phraseIbanConnu, PHRASE_IBAN_VU_UNE_FOIS, PHRASE_IBAN_RIEN_A_COMPARER,
} from '../js/modules/achatsfactures/controles.js';
import * as controles from '../js/modules/achatsfactures/controles.js';
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js';
import * as comptesMaison from '../js/os/comptes-maison.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const S = '830825741';
const IBAN = 'FR7630006000011234567890189';
const IBAN2 = 'FR1420041010050500013M02606';
const IBAN_CLE_FAUSSE = 'FR7630006000011234567890188';
const MASQUE = 'FR76 XXXX XXXX XXXX XXXX XXXX 189';
const facture = (o = {}) => ({ id: 'f1', statut: 'a_valider', fournisseur_siren: S, iban_normalise: IBAN, date_facture: '2026-10-15', extraction: null, ...o });
const acceptee = (o = {}) => ({ id: 'a1', statut: 'acceptee', fournisseur_siren: S, iban_normalise: IBAN2, ...o });

describe('H1 IBAN masqué (prélèvement)', () => {
  test('H1a des X d’affilée : « IBAN masqué (prélèvement) », gris, sans alerte', () => {
    assert.equal(ibanMasque(MASQUE), true);
    assert.equal(ibanMasque(IBAN), false);
    assert.equal(ibanMasque(IBAN_CLE_FAUSSE), false);
    assert.equal(ibanMasque('FR76 3000 6000 0112 3456 7890 1XX'), false); // deux X : pas un masque
    const f = facture({ iban_normalise: null, extraction: { iban: MASQUE, fournisseur: { siren: S } } });
    const c = controleIban(f, [acceptee()]);
    assert.equal(c.etat, 'indisponible'); assert.equal(c.phrase, PHRASE_IBAN_MASQUE); assert.ok(!c.aConfirmer); assert.ok(!c.sansMotif);
    assert.deepEqual(alertesAffichees([c]), []);
  });
});

describe('H2 la seule alerte : « IBAN différent »', () => {
  test('H2a différent des factures acceptées du même fournisseur : avertissement orange, sansMotif, jamais envoyé comme alerte', () => {
    const c = controleIban(facture(), [acceptee()]);
    assert.deepEqual([c.etat, c.sansMotif, c.phrase], ['alerte', true, PHRASE_IBAN_DIFFERENT]);
    assert.equal(PHRASE_IBAN_DIFFERENT, 'IBAN différent de celui que ce fournisseur utilisait');
    assert.deepEqual(alertesAffichees([c]), []);
  });
  test('H2b identique à une facture acceptée : vert ; une facture non acceptée ne sert jamais de référence ; rien à comparer : gris', () => {
    assert.deepEqual([controleIban(facture(), [acceptee({ iban_normalise: IBAN }), acceptee({ id: 'a2', iban_normalise: IBAN })]).etat, controleIban(facture(), [acceptee({ iban_normalise: IBAN }), acceptee({ id: 'a2', iban_normalise: IBAN })]).phrase], ['ok', phraseIbanConnu(2)]);
    assert.deepEqual([controleIban(facture(), [acceptee({ iban_normalise: IBAN })]).etat, controleIban(facture(), [acceptee({ iban_normalise: IBAN })]).phrase], ['indisponible', PHRASE_IBAN_VU_UNE_FOIS]);
    for (const autres of [[], [acceptee({ statut: 'refusee', iban_normalise: IBAN })], [acceptee({ statut: 'a_valider', iban_normalise: IBAN })]]) {
      assert.deepEqual([controleIban(facture(), autres).etat, controleIban(facture(), autres).phrase], ['indisponible', PHRASE_IBAN_RIEN_A_COMPARER]);
    }
  });
  test('H2c dans les contrôles d’une facture : un seul contrôle « iban », sept contrôles en tout (Contrôles 1 : + « Numéro et date »), aucun état « à vérifier » ni IBAN faux', () => {
    const c = controlerFacture(facture({ extraction: null }), [acceptee()], [], null);
    assert.equal(c.length, 7);
    assert.deepEqual(c.filter((x) => /iban/.test(x.id)).map((x) => x.id), ['iban']);
    for (const nom of ['controleIbanHistorique', 'controleIbanPartage', 'etatIban', 'ETATS_IBAN', 'ibanFauxAilleurs', 'historiqueDepuisFactures', 'jourMiseEnService', 'instantMiseEnService', 'CODE_IBAN_PARTAGE']) {
      assert.equal(controles[nom], undefined, `${nom} n’existe plus`);
    }
  });
});

describe('H3 plus aucune trace du circuit retiré', () => {
  const ABSENTS = ['js/modules/achatscommun/gestes-iban.js', 'js/modules/achatscommun/ibans-saisis.js', 'js/modules/achatscommun/ibans-faux.js', 'js/modules/achatscommun/fenetre-iban.js'];
  test('H3a les fichiers du circuit sont supprimés', () => {
    for (const f of ABSENTS) assert.equal(existsSync(new URL(`../${f}`, import.meta.url)), false, f);
  });
  test('H3b aucun module Achats ne lit ni n’écrit les tables du circuit, et aucun ne nomme les gestes retirés', () => {
    const motif = /ibans_confirmes|ibans_faux|ibans_saisis|v_ibans_saisis_etat|v_factures_ibans_arrivee|confirmer_iban|revoquer_iban|saisir_iban|iban_exact|iban_faux|iban_change|achats_mise_en_service|gestes-iban|ibans-faux|ibans-saisis/;
    const fichiers = ['achatsfactures', 'achatsfournisseurs', 'achatscommun', 'tableauachats', 'achatsarticles', 'achatschantiers']
      .flatMap((d) => readdirSync(new URL(`../js/modules/${d}`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `js/modules/${d}/${f}`))
      .concat(['js/os/actions-metier.js', 'js/os/comptes-maison.js']);
    const fautifs = fichiers.filter((f) => motif.test(lire(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
    assert.deepEqual(fautifs, []);
  });
});

describe('H4 le réglage « mise en service » n’est plus lu', () => {
  test('H4a un champ achats_mise_en_service dans la fiche de la maison est ignoré ; plus de lecture côté serveur', () => {
    assert.equal(comptesMaison.miseEnServiceEcranBrut, undefined);
    remplirComptesMaison({ personnes: [], achats_mise_en_service: '2026-12-01' });
    viderComptesMaison();
    assert.equal(/lireMiseEnServiceAchats/.test(lire('functions/src/coeur/config.js') + lire('functions/src/index.js')), false);
  });
});

describe('H5 la porte', () => {
  test('H5a n’ouvre plus aucune table ni vue du circuit, au navigateur comme à l’assistant', async () => {
    const { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } = await import('../functions/src/base/porte-base.js');
    for (const l of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) {
      for (const t of ['ibans_confirmes', 'ibans_faux', 'ibans_saisis', 'v_ibans_saisis_etat', 'v_factures_ibans_arrivee']) assert.ok(!l.includes(t), t);
      assert.ok(!l.includes('factures_scans'));
    }
  });
  test('H5b les actions du circuit ne sont plus des actions de la porte ; les fonctions de la base restent interdites à n8n (sécurité, rien n’a été retiré de la base)', async () => {
    const { ACTIONS_ACHATSBASE } = await import('../functions/src/base/achats-base.js');
    for (const a of ['iban_exact', 'iban_faux', 'iban_change', 'saisir_iban']) assert.ok(!ACTIONS_ACHATSBASE.includes(a), a);
    const { RPC_INTERDITES_N8N } = await import('../functions/src/base/porte-base.js');
    for (const f of ['confirmer_iban', 'revoquer_iban', 'confirmer_iban_alerte', 'declarer_iban_faux', 'revoquer_iban_type', 'saisir_iban']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
  });
});
