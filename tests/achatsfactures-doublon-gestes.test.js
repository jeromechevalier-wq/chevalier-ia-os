// A21 (22/12/2026, dessin v3 validé) : la logique pure de « Comparer les deux factures » et des trois gestes de l'alerte « Une facture de ce fournisseur porte déjà ce numéro »
// (doublon-gestes-logique.js). Un test par critère du brief, le nom commence par son numéro. Données inventées (dépôt public) : « Fournisseur A », N° 0001 à 100 € et 80 € HT.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  TEXTES_DOUBLON, BULLES_DOUBLON, resumeFacture, etatAutre, boutonsGrises, corpsRejeterCelleCi, corpsGarder, corpsAcquitter, adressesComparer,
  noterComparaison, ouverteParComparer, idFactureDeAdresse, oublierComparaison, oublierComparaisons, noterAcquittement, doublonAcquitte, oublierAcquittement,
} from '../js/modules/achatsfactures/doublon-gestes-logique.js';
import { PHRASE_DOUBLON } from '../js/modules/achatsfactures/corrections-logique.js';
import { constatDe } from '../js/modules/achatsfactures/controles.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const CELLE_CI = { id: 'f-100', numero: '0001', date_facture: '2026-12-12', montant_ht: 100, statut: 'a_valider', fournisseur: 'Fournisseur A', fiche_fournisseur: { id: 'fo-a', nom: 'Fournisseur A' } };
const AUTRE = { id: 'f-80', numero: '0001', date_facture: '2026-12-13', montant_ht: 80, statut: 'a_valider', fournisseur: 'Fournisseur A' };

describe('A21 : Comparer les deux factures (logique pure)', () => {
  test('C2 Comparer ouvre les deux factures dans l’onglet du fournisseur : l’autre d’abord, celle regardée ensuite (elle reste active)', () => {
    assert.deepEqual(adressesComparer(CELLE_CI, 'f-80'), { autre: 'achatsfactures/fournisseur/fo-a/f-80', celleCi: 'achatsfactures/fournisseur/fo-a/f-100' });
    // Sans fiche fournisseur : l'onglet du nom lu sur la facture, les deux au même endroit.
    const sansFiche = { ...CELLE_CI, fiche_fournisseur: null };
    assert.deepEqual(adressesComparer(sansFiche, 'f-80'), { autre: 'achatsfactures/fournisseur-sans-fiche/Fournisseur%20A/f-80', celleCi: 'achatsfactures/fournisseur-sans-fiche/Fournisseur%20A/f-100' });
    assert.equal(adressesComparer(CELLE_CI, ''), null);
    assert.equal(adressesComparer(CELLE_CI, 'f-100'), null, 'jamais la facture elle-même');
  });

  test('C4 Comparer ne crée jamais de doublon d’onglet : les mêmes adresses à chaque clic (la coque retrouve le sous-onglet de même clé)', () => {
    assert.deepEqual(adressesComparer(CELLE_CI, 'f-80'), adressesComparer(CELLE_CI, 'f-80'));
  });

  test('C3 les fiches ouvertes par Comparer sont notées (aucun bouton) ; rouverte depuis la liste, une fiche les retrouve ; l’arrêt du module vide la mémoire', () => {
    oublierComparaisons();
    assert.equal(ouverteParComparer('f-100'), false);
    noterComparaison(['f-100', 'f-80']);
    assert.equal(ouverteParComparer('f-100'), true);
    assert.equal(ouverteParComparer('f-80'), true);
    oublierComparaison('f-100');
    assert.equal(ouverteParComparer('f-100'), false);
    assert.equal(ouverteParComparer('f-80'), true);
    oublierComparaisons();
    assert.equal(ouverteParComparer('f-80'), false);
  });
});

describe('A21 : les trois gestes (corps des portes existantes)', () => {
  test('C5 Garder celle-ci : c’est L’AUTRE qui part comme doublon, l’original est celle-ci, statut vu de l’autre', () => {
    assert.deepEqual(corpsGarder(AUTRE, 'f-100'), { facture_id: 'f-80', motif_type: 'doublon', phrase: null, original_id: 'f-100', ancien_statut_vu: 'a_valider' });
  });

  test('C6 Rejeter celle-ci : la facture regardée part comme doublon, l’original est l’autre', () => {
    assert.deepEqual(corpsRejeterCelleCi(CELLE_CI, 'f-80'), { facture_id: 'f-100', motif_type: 'doublon', phrase: null, original_id: 'f-80', ancien_statut_vu: 'a_valider' });
  });

  test('C7 Les deux comptent : le constat du contrôle « Doublon » quand il désigne la même autre facture, sinon celui de l’alerte ; toujours l’autre facture de l’alerte', () => {
    const controle = { id: 'doublon', etat: 'alerte', phrase: 'Doublon possible : n° 0001 aussi sur une autre facture', autreId: 'f-80' };
    assert.deepEqual(corpsAcquitter({ factureId: 'f-100', autreId: 'f-80', controle }),
      { facture_id: 'f-100', controle: 'doublon', etat_constate: 'alerte', constat: constatDe(controle).constat, autre_facture_id: 'f-80' });
    const autreControle = { ...controle, autreId: 'f-autre' };
    assert.deepEqual(corpsAcquitter({ factureId: 'f-100', autreId: 'f-80', controle: autreControle }),
      { facture_id: 'f-100', controle: 'doublon', etat_constate: 'alerte', constat: PHRASE_DOUBLON, autre_facture_id: 'f-80' });
    assert.equal(corpsAcquitter({ factureId: 'f-100', autreId: 'f-80', controle: null }).constat, PHRASE_DOUBLON);
    assert.equal(corpsAcquitter({ factureId: 'f-100', autreId: 'f-80', controle: { ...controle, etat: 'ok' } }).constat, PHRASE_DOUBLON, 'un contrôle vert ne donne pas son constat');
  });

  test('C7 l’alerte de la paire s’éteint après « Les deux comptent » et se rallume après « Annuler »', () => {
    oublierComparaisons();
    assert.equal(doublonAcquitte('f-100', 'f-80'), false);
    noterAcquittement('f-100', 'f-80');
    assert.equal(doublonAcquitte('f-100', 'f-80'), true);
    assert.equal(doublonAcquitte('f-80', 'f-100'), false, 'une paire dans un sens seulement : la fiche où le geste a été fait');
    oublierAcquittement('f-100', 'f-80');
    assert.equal(doublonAcquitte('f-100', 'f-80'), false);
  });
});

describe('A21 : cas vides, donnée manquante', () => {
  test('C8 l’autre facture a disparu ou est déjà rejetée : message court, Comparer et le geste concerné grisés avec leur raison', () => {
    assert.equal(etatAutre(undefined), 'inconnue');
    assert.equal(etatAutre(null), 'disparue');
    assert.equal(etatAutre({ statut: 'refusee' }), 'rejetee');
    assert.equal(etatAutre({ statut: 'a_valider' }), 'ok');
    assert.deepEqual({ ...boutonsGrises({ statutCelleCi: 'a_valider', autre: 'inconnue' }) }, { comparer: null, garder: null, rejeter: null, lesDeux: null });
    assert.deepEqual({ ...boutonsGrises({ statutCelleCi: 'a_valider', autre: 'disparue' }) },
      { comparer: TEXTES_DOUBLON.autreDisparue, garder: TEXTES_DOUBLON.autreDisparue, rejeter: null, lesDeux: TEXTES_DOUBLON.autreDisparue });
    assert.deepEqual({ ...boutonsGrises({ statutCelleCi: 'a_valider', autre: 'rejetee' }) },
      { comparer: TEXTES_DOUBLON.autreRejetee, garder: TEXTES_DOUBLON.autreRejetee, rejeter: null, lesDeux: TEXTES_DOUBLON.autreRejetee });
    // Compte en lecture seule (relecture Fable de la PR 1343) : les trois gestes d'écriture sont grisés, « Comparer » reste.
    assert.deepEqual({ ...boutonsGrises({ statutCelleCi: 'a_valider', autre: 'inconnue', lecteur: true }) },
      { comparer: null, garder: TEXTES_DOUBLON.lecteur, rejeter: TEXTES_DOUBLON.lecteur, lesDeux: TEXTES_DOUBLON.lecteur });
    assert.equal(boutonsGrises({ statutCelleCi: 'refusee', autre: 'inconnue' }).rejeter, TEXTES_DOUBLON.dejaRejetee, 'D4 : déjà rejetée');
  });

  test('C10 donnée manquante : numéro, date ou montant absents deviennent « – ⓘ » avec leur bulle, jamais une case vide', () => {
    assert.deepEqual(resumeFacture(CELLE_CI).map((m) => m.valeur), ['0001', '12/12/2026', `${(100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })} HT`]);
    const vide = resumeFacture({ id: 'x', numero: '  ', date_facture: null, montant_ht: null });
    assert.deepEqual(vide.map((m) => m.valeur), [null, null, null]);
    assert.deepEqual(vide.map((m) => m.bulle), [BULLES_DOUBLON.numero, BULLES_DOUBLON.date, BULLES_DOUBLON.montant]);
    assert.equal(BULLES_DOUBLON.montant, 'Montant non lu sur cette facture');
  });
});

describe('A21 : cohérence et vocabulaire', () => {
  test('C11 les boutons vivent seulement dans le bandeau de la fiche : aucun autre fichier de l’application ne fabrique la rangée', () => {
    const racine = new URL('../js/', import.meta.url);
    const fichiers = [];
    const parcourir = (u) => { for (const e of readdirSync(u, { withFileTypes: true })) { if (e.isDirectory()) parcourir(new URL(`${e.name}/`, u)); else if (e.name.endsWith('.js')) fichiers.push(new URL(e.name, u)); } };
    parcourir(racine);
    const appellent = fichiers.filter((u) => /rangeeDoublon|creerGestesDoublon/.test(readFileSync(u, 'utf8'))).map((u) => u.pathname.replace(/^.*\/js\//, 'js/')).sort();
    assert.deepEqual(appellent, ['js/modules/achatsfactures/corrections.js', 'js/modules/achatsfactures/doublon-gestes.js', 'js/modules/achatsfactures/examiner.js']);
    // Le bandeau ne pose la rangée que sous la ligne « doublon_possible » qui désigne l'autre facture ; « Nos contrôles » (controlesEnPlus) ne l'appelle pas.
    const corrections = lire('js/modules/achatsfactures/corrections.js');
    assert.match(corrections, /a\.code === 'doublon_possible' && a\.autre \? page\.rangeeDoublon/);
    const enPlus = corrections.slice(corrections.indexOf('function controlesEnPlus'), corrections.indexOf('// ---------------------------------------------------------------- historique'));
    assert.doesNotMatch(enPlus, /rangeeDoublon/);
  });

  test('C13 vocabulaire : aucun mot interdit ni prénom ; l’autre facture n’est lue qu’au clic (aucune lecture à l’affichage)', () => {
    const textes = Object.values(TEXTES_DOUBLON).join(' ');
    for (const mot of [/\bAccepter\b/i, /\bTraitée\b/i, /\bRouvrir\b/i, /\bvalider\b/i, /\bCRM\b/]) assert.doesNotMatch(textes, mot);
    const ecran = lire('js/modules/achatsfactures/doublon-gestes.js');
    const rangee = ecran.slice(ecran.indexOf('function rangee('));
    assert.doesNotMatch(rangee.slice(0, rangee.indexOf('return { rangee')), /lireAutre|lireFacture/, 'la rangée ne lit rien');
    assert.equal((ecran.match(/lireFacture\(/g) ?? []).length, 1, 'une seule lecture de l’autre facture, dans lireAutre (appelée au clic)');
  });
});

test('C4 l’adresse d’une facture rouverte autrement que par « Comparer » rend son identifiant (les boutons reviennent), rien pour une autre page', () => {
  assert.equal(idFactureDeAdresse('#/achatsfactures/examiner/a14'), 'a14');
  assert.equal(idFactureDeAdresse('#/achatsfactures/fournisseur/fo1/a14'), 'a14');
  assert.equal(idFactureDeAdresse('#/achatsfactures/fournisseur-sans-fiche/Nom%20lu/a%2014'), 'a 14');
  assert.equal(idFactureDeAdresse('#/achatsfactures/chantier/c1/a14?x=1'), 'a14');
  assert.equal(idFactureDeAdresse('#/achatsfactures/fournisseur/fo1'), null);
  assert.equal(idFactureDeAdresse('#/achatsfactures/liste/a-examiner'), null);
  assert.equal(idFactureDeAdresse('#/crm/accueil'), null);
  assert.equal(idFactureDeAdresse(null), null);
});
