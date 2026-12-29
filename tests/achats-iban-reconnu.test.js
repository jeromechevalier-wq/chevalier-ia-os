// PR A2-2 (15/12/2026) : « Je reconnais ce nouvel IBAN », SERVEUR seulement (la base est la migration 093, PR A2-1). Rien de visible à l'écran : ce fichier verrouille le contrôle
// (option interne `ibansReconnus`), les lectures de la vue v_ibans_reconnus, les deux portes `reconnaitre_iban` et `retirer_iban_reconnu` (écran seulement) et l'étape `preparer`.
// Faux `pg` en mémoire : aucune base réelle, aucun réseau. Tout est inventé (SIREN, IBAN, adresses en exemple.fr) : aucun vrai fournisseur. Chaque nom de test commence par le numéro du critère du brief.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  controleIban, controlerFacture, alertesAffichees, pointsAffiches, synthese, masquerIban, avecSirenAffiche, indexerIbansReconnus, ibansReconnusDe, reconnusValables, cleReconnaissance,
  PHRASE_IBAN_DIFFERENT, PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS, PHRASE_IBAN_VU_UNE_FOIS, PHRASE_IBAN_RIEN_A_COMPARER, PHRASE_IBAN_MASQUE, PHRASE_IBAN_PARTIEL, PHRASE_IBAN_INVALIDE,
  phraseIbanConnu, phraseIbanReconnu,
} from '../js/modules/achatsfactures/controles.js';
import * as FICHE from '../js/modules/achatscommun/fiche-fournisseur-logique.js';
import { calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import {
  LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_INTERDITES_N8N, validerConfiguration, creerGestionnaireBasePorte,
} from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, MESSAGES_IBAN_RECONNU, MESSAGE_IBAN_PAR_ECRAN, MESSAGE_IBANS_RECONNUS_PAS_INSTALLES,
} from '../functions/src/base/achats-base.js';
import { lireIbansReconnus, preparerReconnaissance, RefusPreparation } from '../functions/src/base/ibans-reconnus.js';
import { lireIbansReconnusDuFournisseur, lireIbansReconnusEspace, originesDeLaListe } from '../js/modules/achatsfactures/donnees.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const S = '830825741';      // SIREN inventé (clé de Luhn juste)
const S2 = '552100554';     // un AUTRE SIREN inventé
const IBAN = 'FR7630006000011234567890189';
const IBAN2 = 'FR1420041010050500013M02606';
const IBAN_FAUX = 'FR7630006000011234567890188'; // clé de contrôle fausse
const MASQUE = 'FR76 XXXX XXXX XXXX XXXX XXXX 189';
const PARTIEL = 'FR7630006000011234';
const PHRASE_SIRET_NON_LU = 'Non contrôlé : SIRET du fournisseur non lu';
const PHRASE_PRECEDENTES_ILLISIBLES = 'Non contrôlé : factures précédentes illisibles, réessayer';
const F = '00000000-0000-4000-8000-000000000001';
const F_REC = '00000000-0000-4000-8000-000000000002';
const R1 = '00000000-0000-4000-8000-0000000000a1';
const facture = (o = {}) => ({ id: 'f1', statut: 'a_valider', fournisseur_siren: S, iban_normalise: IBAN, date_facture: '2026-10-15', extraction: null, ...o });
const acc = (o = {}) => ({ id: 'a1', statut: 'acceptee', fournisseur_siren: S, iban_normalise: IBAN2, date_facture: '2026-09-01', numero_normalise: 'A1', ...o });
const reconnu = (o = {}) => ({ id: R1, iban: IBAN, reconnu_le: '2026-12-15T10:30:00Z', reconnu_par: 'lea@exemple.fr', par_ou: 'ecran', ...o });
/** Deux factures acceptées avec l'IBAN2 : « IBAN2 connu » ; l'IBAN de la facture examinée est donc « nouveau ». */
const deuxConnues = () => [acc({ id: 'a1', numero_normalise: 'A1' }), acc({ id: 'a2', numero_normalise: 'A2', date_facture: '2026-09-15' })];
const avec = (f, voisines, ibansReconnus) => controleIban(f, voisines, { ibansReconnus });

describe('A22.1 un seul masque d’IBAN, dans controles.js (copié au serveur), ré-exporté par la fiche fournisseur', () => {
  test('A22.1a une seule définition, la même fonction des deux côtés', () => {
    assert.equal(FICHE.masquerIban, masquerIban);
    assert.equal(masquerIban(IBAN), 'FR76 •••• 0189');
    assert.equal(masquerIban(null), '—');
    assert.equal((lire('js/modules/achatsfactures/controles.js').match(/function masquerIban/g) ?? []).length, 1);
    assert.equal(/function masquerIban/.test(lire('js/modules/achatscommun/fiche-fournisseur-logique.js')), false);
  });
  test('A22.1b controles.js n’importe que logique.js (le script de copie scripts/preparer-fonctions.js refuse tout autre import)', () => {
    const texte = lire('js/modules/achatsfactures/controles.js');
    assert.equal(/^import .*from '(?!\.\/(logique|controles)\.js')/m.test(texte), false);
    for (const f of ['controles.js', 'pastilles.js']) assert.equal(/^import .*from '(?!\.\/(logique|controles)\.js')/m.test(lire(`js/modules/achatsfactures/${f}`)), false, f);
  });
});

describe('A22.2 sans reconnaissance : exactement les mêmes résultats qu’avant', () => {
  const CAS = [
    ['aucun IBAN', facture({ iban_normalise: null }), [], 'indisponible', 'Aucun IBAN lu'],
    ['masqué', facture({ iban_normalise: null, extraction: { iban: MASQUE } }), [acc()], 'indisponible', PHRASE_IBAN_MASQUE],
    ['partiel', facture({ iban_normalise: PARTIEL }), [acc()], 'indisponible', PHRASE_IBAN_PARTIEL],
    ['clé fausse', facture({ iban_normalise: IBAN_FAUX }), [acc()], 'alerte', PHRASE_IBAN_INVALIDE],
    ['SIRET non lu', facture({ fournisseur_siren: null }), [acc()], 'indisponible', PHRASE_SIRET_NON_LU],
    ['historique illisible', facture(), null, 'indisponible', PHRASE_PRECEDENTES_ILLISIBLES],
    ['rien à comparer', facture(), [], 'indisponible', PHRASE_IBAN_RIEN_A_COMPARER],
    ['différent', facture(), [acc()], 'alerte', PHRASE_IBAN_DIFFERENT],
    ['vu 1 fois', facture(), [acc({ iban_normalise: IBAN })], 'indisponible', PHRASE_IBAN_VU_UNE_FOIS],
    ['vu 1 fois, un autre IBAN connu', facture(), [...deuxConnues(), acc({ id: 'a3', iban_normalise: IBAN, numero_normalise: 'A3' })], 'alerte', PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS],
    ['connu (2 acceptées)', facture(), [acc({ iban_normalise: IBAN }), acc({ id: 'a2', iban_normalise: IBAN, numero_normalise: 'A2' })], 'ok', phraseIbanConnu(2)],
  ];
  for (const [nom, f, voisines, etat, phrase] of CAS) {
    test(`A22.2 « ${nom} » : état et phrase d’avant, avec option absente, vide, ou ne portant qu’un AUTRE IBAN`, () => {
      for (const c of [controleIban(f, voisines), controleIban(f, voisines, {}), avec(f, voisines, []), avec(f, voisines, [reconnu({ iban: IBAN2 })]), avec(f, voisines, undefined)]) {
        assert.deepEqual([c.etat, c.phrase], [etat, phrase], nom);
        assert.equal(c.reconnuLe, undefined);
      }
    });
  }
  test('A22.2 les phrases sont des constantes (Contrôles 1 : l’IBAN différent est compté comme un point dans la synthèse, comme dans la liste)', () => {
    assert.equal(PHRASE_IBAN_DIFFERENT, 'IBAN différent de celui que ce fournisseur utilisait');
    const c = controleIban(facture(), [acc()]);
    assert.equal(c.phrase, PHRASE_IBAN_DIFFERENT);
    assert.equal(synthese([c]), '1 point à vérifier');
  });
});

describe('A22.3 IBAN reconnu : vert, sans personne dans la phrase', () => {
  test('A22.3 vert « IBAN reconnu le JJ/MM/AAAA », même avec 0 acceptée', () => {
    const c = avec(facture(), [], [reconnu()]);
    assert.deepEqual([c.etat, c.phrase], ['ok', 'IBAN reconnu le 15/12/2026']);
    assert.equal(c.phrase, phraseIbanReconnu('2026-12-15T10:30:00Z'));
    assert.equal(c.phrase.includes('lea'), false, 'aucune personne dans la phrase');
    assert.deepEqual([c.reconnuLe, c.reconnuPar, c.parOu, c.reconnaissanceId], ['2026-12-15T10:30:00Z', 'lea@exemple.fr', 'ecran', R1]);
  });
  test('A22.3 même si l’historique est illisible (memeFournisseur null)', () => {
    const c = avec(facture(), null, [reconnu()]);
    assert.deepEqual([c.etat, c.phrase], ['ok', 'IBAN reconnu le 15/12/2026']);
  });
  test('A22.3 une reconnaissance d’un AUTRE IBAN n’a aucun effet ; plusieurs reconnaissances : la plus récente', () => {
    assert.equal(avec(facture(), [], [reconnu({ iban: IBAN2 })]).etat, 'indisponible');
    const c = avec(facture(), [], [reconnu({ id: 'vieille', reconnu_le: '2026-11-01T08:00:00Z' }), reconnu({ id: 'recente', reconnu_le: '2026-12-10T08:00:00Z' })]);
    assert.equal(c.reconnaissanceId, 'recente');
  });
  test('A22.3 IBAN masqué, partiel ou clé fausse : jamais vert, même « reconnu » (rien à comparer)', () => {
    for (const iban of [MASQUE.replace(/\s/g, ''), PARTIEL, IBAN_FAUX]) assert.notEqual(avec(facture({ iban_normalise: iban }), [], [reconnu({ iban })]).etat, 'ok', iban);
  });
});

describe('A22.4 l’ordre du contrôle', () => {
  test('A22.4 ≥ 2 factures acceptées : le vert « déjà utilisé sur N… » reste, même si l’IBAN est aussi reconnu', () => {
    const voisines = [acc({ iban_normalise: IBAN }), acc({ id: 'a2', iban_normalise: IBAN, numero_normalise: 'A2' })];
    const c = avec(facture(), voisines, [reconnu()]);
    assert.deepEqual([c.etat, c.phrase], ['ok', phraseIbanConnu(2)]);
    assert.equal(c.reconnuLe, undefined);
  });
  test('A22.4 reconnu l’emporte sur « vu 1 fois » (gris) et sur « différent » (orange) ; la 2e facture « vu 1 fois + autre connu » aussi', () => {
    assert.equal(avec(facture(), [acc({ iban_normalise: IBAN })], [reconnu()]).phrase, 'IBAN reconnu le 15/12/2026');
    assert.equal(avec(facture(), [acc()], [reconnu()]).phrase, 'IBAN reconnu le 15/12/2026');
    assert.equal(avec(facture(), [...deuxConnues(), acc({ id: 'a3', iban_normalise: IBAN, numero_normalise: 'A3' })], [reconnu()]).phrase, 'IBAN reconnu le 15/12/2026');
  });
});

describe('A22.5 la clé du fournisseur', () => {
  const X = facture({ id: 'x', fournisseur_siren: S });
  const Y = facture({ id: 'y', fournisseur_siren: S2 });
  const index = indexerIbansReconnus([{ id: R1, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }]);
  test('A22.5 un IBAN reconnu pour X ne l’est jamais pour Y : alerte inchangée', () => {
    assert.equal(ibansReconnusDe(index, X).length, 1);
    assert.deepEqual(ibansReconnusDe(index, Y), []);
    const voisinesY = [acc({ fournisseur_siren: S2 })];
    assert.equal(avec(Y, voisinesY, ibansReconnusDe(index, Y)).phrase, PHRASE_IBAN_DIFFERENT);
    assert.equal(avec(X, [acc()], ibansReconnusDe(index, X)).etat, 'ok');
  });
  test('A22.5 SIREN corrigé à la main : la clé est le SIREN AFFICHÉ (examiner, liste, serveur utilisent avecSirenAffiche)', () => {
    const lue = facture({ id: 'z', fournisseur_siren: S2, extraction: { fournisseur: { siret: `${S2}00019`, siren: S2 } } });
    const corrigee = avecSirenAffiche(lue, { siren_saisi_a_la_main: true, fournisseur_siren_affiche: S, fournisseur_siret_affiche: null });
    assert.equal(corrigee.fournisseur_siren, S);
    assert.equal(cleReconnaissance(corrigee), S);
    assert.equal(ibansReconnusDe(index, corrigee).length, 1);
    assert.equal(ibansReconnusDe(index, lue).length, 0, 'sans la correction, c’est l’autre fournisseur');
  });
  test('A22.5 fournisseur de l’UE : la clé est son n° de TVA (jamais confondue avec un SIREN) ; sans clé : aucune', () => {
    const ue = facture({ id: 'u', fournisseur_siren: null, extraction: { fournisseur: { tva_ue: 'BE0123456789' } } });
    assert.equal(cleReconnaissance(ue), 'tva:BE0123456789');
    const idx = indexerIbansReconnus([{ id: R1, fournisseur_siren: null, fournisseur_tva_ue: 'BE0123456789', iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }]);
    assert.equal(ibansReconnusDe(idx, ue).length, 1);
    assert.equal(ibansReconnusDe(idx, facture({ fournisseur_siren: null, extraction: null })).length, 0);
    assert.equal(ibansReconnusDe(null, ue).length, 0);
  });
});

describe('A22.6 `reconnaissable` : vrai seulement aux deux états orange « différent »', () => {
  const ETATS = [
    ['aucun IBAN', facture({ iban_normalise: null }), [], false],
    ['masqué', facture({ iban_normalise: null, extraction: { iban: MASQUE } }), [acc()], false],
    ['partiel', facture({ iban_normalise: PARTIEL }), [acc()], false],
    ['clé fausse', facture({ iban_normalise: IBAN_FAUX }), [acc()], false],
    ['SIRET non lu', facture({ fournisseur_siren: null }), [acc()], false],
    ['historique illisible', facture(), null, false],
    ['rien à comparer', facture(), [], false],
    ['vu 1 fois, sans autre IBAN connu', facture(), [acc({ iban_normalise: IBAN })], false],
    ['≥ 2 acceptées (vert)', facture(), [acc({ iban_normalise: IBAN }), acc({ id: 'a2', iban_normalise: IBAN, numero_normalise: 'A2' })], false],
    ['déjà reconnu (vert)', facture(), [acc()], false, [reconnu()]],
    ['différent (orange)', facture(), [acc()], true],
    ['différent mais facture REFUSÉE : jamais de geste (I2)', facture({ statut: 'refusee' }), [acc()], false],
    ['différent mais facture de TEST : jamais de geste (I2)', facture({ test: true }), [acc()], false],
    ['différent mais AVOIR : jamais de geste (I2)', facture({ type_document: 'avoir' }), [acc()], false],
    ['vu 1 fois + un autre IBAN connu (orange)', facture(), [...deuxConnues(), acc({ id: 'a3', iban_normalise: IBAN, numero_normalise: 'A3' })], true],
  ];
  for (const [nom, f, voisines, attendu, reconnus = []] of ETATS) {
    test(`A22.6 ${nom} : reconnaissable = ${attendu}`, () => {
      assert.equal(avec(f, voisines, reconnus).reconnaissable, attendu);
    });
  }
});

describe('A22.7 le détail dans des champs à part (IBAN masqués, nombre de factures)', () => {
  test('A22.7 IBAN habituel et IBAN de la facture masqués ; nbFacturesMemeIban = documents distincts, hors avoir, sans le critère « test »', () => {
    const voisines = [...deuxConnues(), acc({ id: 'a3', iban_normalise: IBAN, numero_normalise: 'A3' }), acc({ id: 'a3b', iban_normalise: IBAN, numero_normalise: 'A3' }), // même document, 2 lignes
      acc({ id: 'a4', iban_normalise: IBAN, numero_normalise: 'A4', type_document: 'avoir' }), acc({ id: 'a5', iban_normalise: IBAN, numero_normalise: 'A5', test: true })];
    const c = controleIban(facture(), voisines);
    assert.equal(c.phrase, PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS, 'la phrase reste la constante d’avant');
    assert.equal(c.ibanHabituelMasque, 'FR14 •••• 2606');
    assert.equal(c.ibanFactureMasque, 'FR76 •••• 0189');
    assert.equal(c.nbFacturesMemeIban, 2, 'A3 (une fois) + A5 (test compté) ; l’avoir A4 jamais');
    assert.equal(c.nbFacturesIbanHabituel, 2);
    assert.equal(c.reconnaissable, true);
  });
  test('A22.7 « habituel » = le plus fréquent, à égalité le plus récent par date de facture ; les mots restent neutres (aucune date comparée)', () => {
    const voisines = [acc({ id: 'a1', iban_normalise: IBAN2, numero_normalise: 'A1', date_facture: '2026-01-01' }), acc({ id: 'b1', iban_normalise: 'FR7630004000031234567890143', numero_normalise: 'B1', date_facture: '2026-08-01' })];
    const c = controleIban(facture(), voisines);
    assert.equal(c.ibanHabituelMasque, masquerIban('FR7630004000031234567890143'), 'égalité : la facture la plus récente');
    assert.ok(!/ancien|nouveau|récent/i.test(`${c.phrase} ${c.ibanHabituelMasque} ${c.ibanFactureMasque}`), 'mots neutres : aucune date comparée');
  });
  test('A22.7 même nombre des deux côtés : la liste (pastilles) et l’examiner passent par la MÊME fonction pure', () => {
    assert.match(lire('js/modules/achatsfactures/pastilles.js'), /controlerFacture\(/);
    assert.equal(/nbFacturesMemeIban/.test(lire('functions/src/base/assistant-achats.js')), false, 'le serveur ne recalcule pas : il appelle controlerFacture');
  });
});

describe('A22.8 synthèse, pastilles : l’IBAN reconnu n’ajoute rien', () => {
  // Contrôles 1 (22/12/2026, ligne 16) : « IBAN différent » est un point (orange dans la liste) ; « Je reconnais ce nouvel IBAN » le rend VERT : un point de moins, rien d'autre.
  // La facture d'essai porte une analyse vide (`extraction: {}`) : sans analyse, la facture serait « pas encore lue » et tous ses contrôles gris.
  test('A22.8 reconnu : un point de moins (l’IBAN), aucun motif ni avant ni après ; « Accepter » jamais bloqué par l’IBAN (alertesAffichees identiques)', () => {
    const base = { ...facture(), extraction: {} };
    const sans = controlerFacture(base, [acc()], [], null);
    const avecR = controlerFacture(base, [acc()], [], null, { ibansReconnus: [reconnu()] });
    const iban = (l) => l.find((c) => c.id === 'iban');
    assert.equal(iban(sans).etat, 'alerte');
    assert.equal(iban(avecR).etat, 'ok');
    assert.deepEqual(alertesAffichees(avecR), alertesAffichees(sans));
    assert.deepEqual(pointsAffiches(avecR), pointsAffiches(sans).filter((p) => p.code !== 'iban'));
    assert.ok(pointsAffiches(sans).some((p) => p.code === 'iban'));
    assert.ok(!synthese(avecR).includes('avertissement'));
    assert.ok(!synthese(sans).includes('avertissement'));
  });
  test('A22.8 la pastille de la liste : le point « IBAN différent » disparaît une fois l’IBAN reconnu, rien d’autre ne change', () => {
    const toutes = [{ ...facture({ id: 'p1' }), numero: '1', montant_ttc: 10, fournisseur: 'Fournisseur Essai', extraction: { fournisseur: { siren: S, siret: `${S}00019` } } }, { ...acc(), id: 'p2' }];
    const sans = calculerPastilles(toutes, { p1: 1 }, true, true, null, null, undefined, null);
    const idx = indexerIbansReconnus([{ id: R1, fournisseur_siren: S, iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }]);
    const avecR = calculerPastilles(toutes, { p1: 1 }, true, true, null, null, undefined, idx);
    const sansIban = (p) => (p.points ?? []).filter((x) => !/^IBAN /.test(x.message));
    assert.ok((sans.p1.points ?? []).some((x) => /^IBAN différent/.test(x.message)));
    assert.deepEqual(avecR.p1.points, sansIban(sans.p1));
    assert.equal(avecR.p1.niveau, sans.p1.niveau);
    assert.deepEqual(avecR.p2, sans.p2);
  });
});

describe('A22.9 facture refusée ou de test : exclue', () => {
  const lignes = [{ id: 'r1', facture_id: 'ok', fournisseur_siren: S }, { id: 'r2', facture_id: 'refusee', fournisseur_siren: S }, { id: 'r3', facture_id: 'test', fournisseur_siren: S }, { id: 'r4', facture_id: 'inconnue', fournisseur_siren: S }, { id: 'r5', facture_id: 'archivee', fournisseur_siren: S }];
  const origines = new Map([['ok', { statut: 'acceptee', test: false }], ['refusee', { statut: 'refusee', test: false }], ['test', { statut: 'acceptee', test: true }], ['archivee', { statut: 'a_valider', test: false }]]);
  test('A22.9 l’origine refusée, de test ou inconnue est ignorée ; « à valider » et « acceptée » comptent ; lecture impossible (null) : aucune', () => {
    assert.deepEqual(reconnusValables(lignes, origines).map((l) => l.id), ['r1', 'r5']);
    assert.deepEqual(reconnusValables(lignes, null), []);
    assert.deepEqual(reconnusValables(null, origines), []);
  });
  test('A22.9 une facture refusée, de test ou un avoir n’ouvre jamais le geste (reconnaissable faux) alors que la même facture à valider l’ouvre', () => {
    assert.equal(avec(facture(), [acc()], []).reconnaissable, true);
    for (const o of [{ statut: 'refusee' }, { test: true }, { type_document: 'avoir' }]) assert.equal(avec(facture(o), [acc()], []).reconnaissable, false, JSON.stringify(o));
  });
  test('A22.9 le serveur applique la même règle (lireIbansReconnus) et la facture refusée n’ouvre jamais le geste (la base refuse facture_refusee, traduit)', async () => {
    assert.equal(MESSAGES_IBAN_RECONNU.facture_refusee[0], 409);
    const lecteur = lecteurDe({ vue: true, reconnus: [{ id: R1, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }], statut: 'refusee' });
    assert.deepEqual(await lireIbansReconnus(lecteur, facture()), []);
    const bon = lecteurDe({ vue: true, reconnus: [{ id: R1, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }], statut: 'acceptee' });
    assert.equal((await lireIbansReconnus(bon, facture())).length, 1);
    const test = lecteurDe({ vue: true, reconnus: [{ id: R1, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: F, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }], statut: 'acceptee', test: true });
    assert.deepEqual(await lireIbansReconnus(test, facture()), []);
  });
});

/** Un faux lecteur de l'assistant (même forme que lecteurAssistant) : { lignes }, `aColonne`, et le journal des tables lues. */
function lecteurDe({ vue = true, reconnus = [], statut = 'acceptee', test = false } = {}) {
  const lues = [];
  const lire = async (table, o) => {
    lues.push(table);
    if (table === 'v_ibans_reconnus') return { lignes: reconnus };
    if (table === 'factures') return { lignes: reconnus.map((r) => ({ id: r.facture_id, statut })) };
    if (table === 'v_factures_test') return { lignes: test ? reconnus.map((r) => ({ facture_id: r.facture_id })) : [] };
    throw new Error(`table inattendue : ${table} ${JSON.stringify(o)}`);
  };
  lire.aColonne = (t) => (t === 'v_ibans_reconnus' ? vue : t === 'v_factures_test');
  lire.lues = lues;
  return lire;
}

describe('A22.10 les appels de controlerFacture et ecran.js passent l’option (garde contre l’oubli d’un écran)', () => {
  test('A22.10 examiner.js, pastilles.js (3 appels), assistant-achats.js, ecran.js', () => {
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    assert.match(examiner, /controlerFacture\([^\n]*ibansReconnus: d\.ibansReconnus/);
    const pastilles = lire('js/modules/achatsfactures/pastilles.js');
    assert.equal((pastilles.match(/controlerFacture\(/g) ?? []).length, 3);
    assert.match(pastilles, /options = \{[^\n]*ibansReconnus: ibansReconnusDe\(ibansReconnus, f\)/);
    assert.equal((pastilles.match(/controlerFacture\(f, memes, [^\n]*, options\)/g) ?? []).length, 3, 'les trois appels reçoivent `options`');
    const assistant = lire('functions/src/base/assistant-achats.js');
    const appels = assistant.match(/controlerFacture\([^\n]*\)/g) ?? [];
    assert.equal(appels.length, 1); // valider_facture_achat retiré (23/12/2026) ; l'autre appel (pointsAvantRangement) est sur plusieurs lignes
    assert.equal((assistant.match(/controlerFacture\(/g) ?? []).length, (assistant.match(/ibansReconnus: (lu\.)?ctx\.ibansReconnus/g) ?? []).length);
    for (const a of appels) assert.match(a, /ibansReconnus: ctx\.ibansReconnus/);
    const ecran = lire('js/modules/achatsfactures/ecran.js');
    assert.match(ecran, /calculerPastilles\([^\n]*, reconnus, lue\.agences \?\? null, agenceRetenue, indexerPointsAcquittes\(/);
    assert.match(ecran, /chargerIbansReconnus/);
    const tous = ['examiner', 'pastilles', 'ecran', 'donnees', 'donnees-examiner', 'volet', 'export', 'logique'].map((n) => { try { return [n, lire(`js/modules/achatsfactures/${n}.js`)]; } catch { return [n, '']; } });
    const appelants = tous.filter(([, t]) => /\bcontrolerFacture\(/.test(t.replace(/\/\/.*$/gm, ''))).map(([n]) => n).sort();
    assert.deepEqual(appelants, ['examiner', 'pastilles'], 'aucun autre écran n’appelle controlerFacture sans l’option');
  });
});

describe('A22.11 la vue est dans LES DEUX listes de lecture ; vue absente = liste vide, sans requête en erreur', () => {
  test('A22.11 LECTURES_NAVIGATEUR et LECTURES_ASSISTANT portent v_ibans_reconnus, jamais la table ibans_reconnus ; l’assistant est un sous-ensemble du navigateur', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_ibans_reconnus'));
    assert.ok(LECTURES_ASSISTANT.includes('v_ibans_reconnus'));
    for (const l of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) assert.ok(!l.includes('ibans_reconnus'), 'la table n’est jamais lue en direct');
    for (const t of LECTURES_ASSISTANT) assert.ok(LECTURES_NAVIGATEUR.includes(t), t);
  });
  test('A22.11 la table n’entre dans aucune liste de la porte (lecture ou écriture générique)', () => {
    const texte = lire('functions/src/base/porte-base.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/['"]ibans_reconnus['"]/.test(texte), false);
  });
  test('A22.11 vue absente (093 pas installée) : liste vide, regardée dans le catalogue, AUCUNE requête lancée', async () => {
    const l = lecteurDe({ vue: false, reconnus: [{ id: R1 }] });
    assert.deepEqual(await lireIbansReconnus(l, facture()), []);
    assert.deepEqual(l.lues, []);
    assert.equal(/try\s*\{[^}]*lire\(VUE_IBANS_RECONNUS/s.test(lire('functions/src/base/ibans-reconnus.js')), false, 'jamais un try/catch autour d’une requête');
  });
  test('A22.11 sans clé de fournisseur : aucune lecture ; une seule lecture de la vue quand tout va bien', async () => {
    const l = lecteurDe({ vue: true });
    assert.deepEqual(await lireIbansReconnus(l, facture({ fournisseur_siren: null, extraction: null })), []);
    assert.deepEqual(l.lues, []);
    const l2 = lecteurDe({ vue: true, reconnus: [] });
    assert.deepEqual(await lireIbansReconnus(l2, facture()), []);
    assert.deepEqual(l2.lues, ['v_ibans_reconnus']);
  });
});

// ———————————————————— le service et la porte (faux pg)
const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const COLS = {
  factures: ['id', 'iban_normalise', 'fournisseur_siren', 'extraction', 'statut'],
  v_factures_corrections_etat: ['facture_id', 'siren_saisi_a_la_main', 'fournisseur_siren_affiche', 'fournisseur_siret_affiche'],
  v_factures_test: ['facture_id'],
  v_ibans_reconnus: ['id', 'fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'cree_le', 'cree_par', 'par_ou'],
};
const rel = (cols) => Object.entries(cols).flatMap(([relation, l]) => l.map((colonne) => ({ relation, colonne, type: colonne === 'id' || colonne.endsWith('_id') ? 'uuid' : 'text' })));
const FONC = (installe, sansRetrait = false) => [
  ...(installe ? [
    { nom: 'reconnaitre_iban', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_fournisseur_siren', 'p_fournisseur_tva_ue', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'uuid'] },
    ...(sansRetrait ? [] : [{ nom: 'retirer_iban_reconnu', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] }]),
  ] : []),
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
];
/** Faux pg : `ligne` = la facture lue, `etat` = sa ligne de v_factures_corrections_etat, `refus` = un code P0001 levé par la fonction. */
function base({ ligne = null, etat = null, installe = true, refus = null, relations = COLS, reconnus = [], origine = null, testIds = [], sansRetrait = false } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: rel(relations) };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONC(installe, sansRetrait) };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql.includes('from public."v_factures_test"')) return { rows: testIds.map((x) => ({ facture_id: x })) };
        if (sql.includes('from public."v_ibans_reconnus"')) return { rows: reconnus };
        if (sql.includes('from public."factures"') && !sql.includes('iban_normalise')) return { rows: origine ? [origine] : [] };
        if (sql.includes('from public."factures"')) return { rows: ligne ? [ligne] : [] };
        if (sql.includes('from public."v_factures_corrections_etat"')) return { rows: etat ? [etat] : [] };
        if (sql.includes('"reconnaitre_iban"')) { if (refus) throw Object.assign(new Error('texte interne de pg : IBAN FR76 secret'), { code: 'P0001', detail: refus }); return { rows: [{ valeur: { id: R1, deja_reconnu: false } }] }; }
        if (sql.includes('"retirer_iban_reconnu"')) { if (refus) throw Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: refus }); return { rows: [{ valeur: R1 }] }; }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => /"(reconnaitre_iban|retirer_iban_reconnu)"/.test(j.sql)), lectures: () => journal.filter((j) => /^select "/.test(j.sql)) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const LIGNE_OK = { id: F, iban_normalise: IBAN, fournisseur_siren: S, extraction: { fournisseur: { siren: S } }, statut: 'a_valider' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };

describe('A22.12 les deux actions', () => {
  test('A22.12 personne, écran seulement, dans la liste « à blanc » (et une seule), fonctions fermées à n8n', () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('reconnaitre_iban') && ACTIONS_ACHATSBASE.includes('retirer_iban_reconnu'));
    for (const a of ['reconnaitre_iban', 'retirer_iban_reconnu']) {
      assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(!ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a), a);
    }
    const src = lire('functions/src/base/achats-base.js');
    for (const a of ['reconnaitre_iban', 'retirer_iban_reconnu']) assert.match(src, new RegExp(`${a}: Object\\.freeze\\(\\{[^}]*personne: true, ecranSeulement: true`), a);
    for (const a of ACTIONS_ACHATSBASE) assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a) !== ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), `${a} : dans une seule des deux listes`);
  });
  test('A22.12 un corps avec un IBAN, un SIREN ou toute autre clé : 400 demande_invalide, base jamais ouverte', async () => {
    for (const corps of [{ action: 'reconnaitre_iban', facture_id: F, iban: IBAN }, { action: 'reconnaitre_iban', facture_id: F, fournisseur_siren: S }, { action: 'reconnaitre_iban', facture_id: F, p_qui: 'x@exemple.fr' },
      { action: 'retirer_iban_reconnu', id: R1, iban: IBAN }, { action: 'reconnaitre_iban' }, { action: 'reconnaitre_iban', facture_id: 'pas-un-uuid' }]) {
      const b = base({ ligne: LIGNE_OK });
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e.statut, e.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });
  test('A22.12 réponse : { ok, iban_reconnu_id, deja_reconnu } ; la personne (p_qui) est l’adresse VÉRIFIÉE, jamais celle de la demande ; clé SIREN, pas de TVA', async () => {
    const b = base({ ligne: LIGNE_OK });
    const r = await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(r, { ok: true, iban_reconnu_id: R1, deja_reconnu: false });
    const [a] = b.appels();
    assert.match(a.sql, /^select public\."reconnaitre_iban"\("p_facture_id" => \$1::uuid, "p_fournisseur_siren" => \$2::text, "p_fournisseur_tva_ue" => \$3::text, "p_qui" => \$4::text\) as valeur$/);
    assert.deepEqual(a.valeurs, [F, S, null, 'lea@exemple.fr']);
    const r2 = await service(base()).executer(ECRAN, { action: 'retirer_iban_reconnu', id: R1 });
    assert.deepEqual(r2, { ok: true, iban_reconnu_id: R1 });
  });
});

describe('A22.13 l’étape `preparer`', () => {
  const lancer = async (ligne, etat = null) => { const b = base({ ligne, etat }); const e = await refus(service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F })); return { e, b }; };
  test('A22.13 refus iban_non_reconnaissable : IBAN absent, masqué, partiel, clé fausse ; la fonction de la base n’est pas appelée', async () => {
    for (const iban of [null, 'FR76XXXXXXXXXXXXXXXXXXXXX189', PARTIEL, IBAN_FAUX]) {
      const { e, b } = await lancer({ ...LIGNE_OK, iban_normalise: iban });
      assert.deepEqual([e.statut, e.code], [409, 'iban_non_reconnaissable'], String(iban));
      assert.equal(e.message, MESSAGES_IBAN_RECONNU.iban_non_reconnaissable[1]);
      assert.equal(b.appels().length, 0);
      assert.ok(b.journal.some((j) => j.sql === 'rollback'));
    }
  });
  test('A22.13 refus fournisseur_non_identifie : ni SIREN ni TVA de l’UE, ou TVA de forme impossible', async () => {
    for (const extraction of [null, { fournisseur: {} }, { fournisseur: { tva_ue: 'BE1' } }]) {
      const { e, b } = await lancer({ ...LIGNE_OK, fournisseur_siren: null, extraction });
      assert.deepEqual([e.statut, e.code], [409, 'fournisseur_non_identifie'], JSON.stringify(extraction));
      assert.equal(b.appels().length, 0);
    }
  });
  test('A22.13 facture introuvable : 404, rien d’appelé', async () => {
    const { e, b } = await lancer(null);
    assert.deepEqual([e.statut, e.code], [404, 'facture_introuvable']);
    assert.equal(b.appels().length, 0);
  });
  test('A22.13 SIREN corrigé à la main appliqué (le SIREN AFFICHÉ part à la base, pas celui qui a été lu)', async () => {
    const b = base({ ligne: { ...LIGNE_OK, fournisseur_siren: S2, extraction: { fournisseur: { siren: S2 } } }, etat: { facture_id: F, siren_saisi_a_la_main: true, fournisseur_siren_affiche: S, fournisseur_siret_affiche: null } });
    await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(b.appels()[0].valeurs.slice(1, 3), [S, null]);
  });
  test('A22.13 fournisseur de l’UE : la clé est son n° de TVA, le SIREN part vide', async () => {
    const b = base({ ligne: { ...LIGNE_OK, fournisseur_siren: null, extraction: { fournisseur: { tva_ue: 'be 0123.456.789' } } } });
    await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(b.appels()[0].valeurs.slice(1, 3), [null, 'BE0123456789']);
  });
  test('A22.13 une TVA FRANÇAISE ne donne PAS de SIREN (la base le refuserait : M1 de la relecture de la PR 1143) : fournisseur_non_identifie, rien d’appelé', async () => {
    const { e, b } = await lancer({ ...LIGNE_OK, fournisseur_siren: null, extraction: { fournisseur: { tva_ue: 'FR07830825741' } } });
    assert.deepEqual([e.statut, e.code], [409, 'fournisseur_non_identifie']);
    assert.equal(b.appels().length, 0);
  });
  test('A22.13 le lecteur de `preparer` ne lit que relations permises, en lecture seule ; l’IBAN et le SIREN ne viennent jamais de la demande', async () => {
    const b = base({ ligne: LIGNE_OK });
    await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    const tables = b.lectures().map((j) => /from public\."(\w+)"/.exec(j.sql)[1]);
    assert.ok(tables.every((t) => ['factures', 'v_factures_corrections_etat', 'v_factures_test', 'v_ibans_reconnus'].includes(t)), tables.join());
    assert.ok(b.journal.every((j) => !/^(insert|update|delete)/i.test(j.sql)));
    await assert.rejects(preparerReconnaissance(async () => [], { facture_id: 'pas-un-uuid' }), RefusPreparation);
  });
  test('A22.13 refus de la BASE traduits (une phrase chacun, jamais le texte de pg ni un IBAN)', async () => {
    for (const [detail, [statut, message]] of Object.entries(MESSAGES_IBAN_RECONNU)) {
      const b = base({ ligne: LIGNE_OK, refus: detail });
      const e = await refus(service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F }));
      assert.deepEqual([e.statut, e.code, e.message], [statut, detail, message], detail);
      assert.ok(!e.message.includes('FR76') && !e.message.includes('pg'));
    }
    const inconnu = await refus(service(base({ ligne: LIGNE_OK, refus: 'code_inventé' })).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F }));
    assert.equal(inconnu.code, 'refus_base');
  });
});

describe('A22.14 les droits, couche par couche', () => {
  const ASSISTANTS = ['assistant', 'assistant_claude', 'assistant_chatgpt'];
  test('A22.14 couche action : n8n, assistants et robots refusés AVANT la base (base jamais ouverte) ; seul l’écran passe', async () => {
    for (const action of [{ action: 'reconnaitre_iban', facture_id: F }, { action: 'retirer_iban_reconnu', id: R1 }]) {
      for (const [appelant, codes] of [[{ voie: 'n8n' }, ['reglage_par_ecran', 'personne_obligatoire']], ...ASSISTANTS.map((voie) => [{ voie, email: 'lea@exemple.fr' }, ['reglage_par_ecran']]),
        [{ voie: 'robot_courrier', email: 'lea@exemple.fr' }, ['voie_refusee']], [{ voie: 'robot_lecture' }, ['voie_refusee']], [{ voie: 'inconnue', email: 'lea@exemple.fr' }, ['voie_refusee']]]) {
        const b = base({ ligne: LIGNE_OK });
        const e = await refus(service(b).executer(appelant, action));
        assert.equal(e.statut, 403, `${appelant.voie} ${action.action}`);
        assert.ok(codes.includes(e.code), `${appelant.voie} : ${e.code}`);
        assert.equal(b.ouvertures.n, 0, `${appelant.voie} : la base n’est jamais ouverte`);
      }
    }
    assert.equal(MESSAGE_IBAN_PAR_ECRAN.includes('écran'), true);
  });
  test('A22.14 aucune adresse : refusé, base jamais ouverte (jeton de bot sans e-mail)', async () => {
    const b = base({ ligne: LIGNE_OK });
    const e = await refus(service(b).executer({ voie: 'navigateur', email: '' }, { action: 'reconnaitre_iban', facture_id: F }));
    assert.equal(e.statut, 403);
    assert.equal(b.ouvertures.n, 0);
  });
  test('A22.14 chemin RÉEL de la porte : jeton Firebase sans adresse = refus ; n8n = refus ; l’écran passe ; la route /rpc de n8n ne peut pas appeler les fonctions', async () => {
    const CLE_N8N = 'n'.repeat(64);
    const JETONS = { bon: { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE }, bot: { email_verified: true, role: 'authenticated', espace_base: ESPACE } };
    const b = base({ ligne: LIGNE_OK });
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
      estCompteAutorise: async () => true, ouvrirConnexion: b.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, serviceAchats: service(b), journal: () => {},
    });
    const appeler = async (url, entetes, corps) => {
      const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
      const res = { statut: null, corps: undefined, entetes: {}, status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(x) { this.corps = x; return this; }, end() { return this; } };
      await gestionnaire({ method: 'POST', originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
      return res;
    };
    const bot = await appeler('/action/reconnaitre_iban', { Authorization: 'Bearer bot', Origin: ORIGINE }, { facture_id: F });
    assert.equal(bot.statut, 403, `bot : ${bot.statut}`);
    assert.equal(b.appels().length, 0);
    const n8n = await appeler('/action/reconnaitre_iban', { 'X-Porte-Cle': CLE_N8N }, { facture_id: F });
    assert.equal(n8n.statut, 403);
    assert.equal(b.appels().length, 0);
    const rpc = await appeler('/rest/v1/rpc/reconnaitre_iban', { 'X-Porte-Cle': CLE_N8N }, { p_facture_id: F, p_fournisseur_siren: S, p_fournisseur_tva_ue: null, p_qui: 'lea@exemple.fr' });
    assert.equal(rpc.statut, 403);
    assert.equal(b.appels().length, 0);
    const ecran = await appeler('/action/reconnaitre_iban', { Authorization: 'Bearer bon', Origin: ORIGINE }, { facture_id: F });
    assert.equal(ecran.statut, 200, ecran.corps);
    assert.equal(b.appels().length, 1);
  });
  test('A22.14 la table n’est lue ni écrite par n8n ni par le navigateur en direct ; la base refait tous les contrôles (migration 093 et son test 93)', () => {
    assert.ok(!LECTURES_NAVIGATEUR.includes('ibans_reconnus'));
    const sql = lire('outils/base/migrations/093_ibans_reconnus.sql');
    for (const detail of ['voie_refusee', 'personne_obligatoire', 'iban_hors_fonction', 'cle_fournisseur_differente']) assert.ok(sql.includes(`detail = '${detail}'`), detail);
    assert.ok(/revoke all on public\.ibans_reconnus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture/.test(sql));
  });
});

describe('A22.15 base non installée', () => {
  test('A22.15 fonction absente : 503 pas_installe avec la phrase « pas encore installés », AUCUNE lecture avant, transaction annulée', async () => {
    for (const action of [{ action: 'reconnaitre_iban', facture_id: F }, { action: 'retirer_iban_reconnu', id: R1 }]) {
      const b = base({ ligne: LIGNE_OK, installe: false });
      const e = await refus(service(b).executer(ECRAN, action));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_IBANS_RECONNUS_PAS_INSTALLES]);
      assert.equal(b.lectures().length, 0, 'rien n’est lu avant d’avoir regardé le catalogue');
      assert.ok(b.journal.some((j) => j.sql === 'rollback'));
    }
  });
  test('A22.15 le contrôle se comporte comme avant (liste vide) et l’assistant ne casse pas : vue absente', async () => {
    assert.deepEqual(await lireIbansReconnus(lecteurDe({ vue: false }), facture()), []);
    assert.equal(avec(facture(), [acc()], []).phrase, PHRASE_IBAN_DIFFERENT);
  });
});

describe('A22.16 aucun outil MCP en V1', () => {
  test('A22.16 le catalogue Achats compte 68 outils (C5-2 : + les neuf écritures des articles ; 112 : + les trois outils de l\'ordre en bloc ; C5-1 : + les trois lectures des articles ; 107, R-C1 : + acquitter_ecart_lecture, prendre_en_compte_erreur) ; aucun outil ne reconnaît ni ne retire un IBAN', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    assert.ok(OUTILS_ACHATS.every((o) => !/reconnaitre|iban_reconnu|reconnu/i.test(o.nom)), 'aucun outil de reconnaissance');
    const assistant = lire('functions/src/base/assistant-achats.js');
    assert.equal(/reconnaitre_iban|retirer_iban_reconnu/.test(assistant), false, 'le service de l’assistant n’a aucune écriture de ce genre');
    assert.equal(/ecranSeulement: true/.test(lire('functions/src/base/achats-base.js')), true);
  });
});

describe('A22.17 reconnaissance abandonnée (I1 de la relecture de la PR 1143) : retirée puis refaite dans la même transaction', () => {
  const ANCIENNE = '00000000-0000-4000-8000-0000000000b1';
  const AUTRE = '00000000-0000-4000-8000-0000000000c1';
  const ligneVue = { id: ANCIENNE, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: AUTRE, cree_le: '2026-12-10T10:00:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran' };
  const nomsAppels = (b) => b.appels().map((a) => (/"(\w+)"\(/.exec(a.sql) ?? [])[1]);
  test('A22.17 origine REFUSÉE : retirer_iban_reconnu (ancien identifiant) puis reconnaitre_iban, dans UNE transaction, même personne', async () => {
    const b = base({ ligne: LIGNE_OK, reconnus: [ligneVue], origine: { id: AUTRE, statut: 'refusee' } });
    const r = await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.equal(r.ok, true);
    assert.deepEqual(nomsAppels(b), ['retirer_iban_reconnu', 'reconnaitre_iban']);
    assert.deepEqual(b.appels()[0].valeurs, [ANCIENNE, 'lea@exemple.fr']);
    assert.equal(b.journal.filter((j) => j.sql === 'begin').length, 1);
    assert.equal(b.journal.filter((j) => j.sql === 'commit').length, 1);
  });
  test('A22.17 origine de TEST ou introuvable : même chose ; origine valable (acceptée), ou la même facture : rien n’est retiré', async () => {
    const bTest = base({ ligne: LIGNE_OK, reconnus: [ligneVue], origine: { id: AUTRE, statut: 'acceptee' } });
    const b2 = base({ ligne: LIGNE_OK, reconnus: [ligneVue], origine: null });
    await service(b2).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(b2), ['retirer_iban_reconnu', 'reconnaitre_iban'], 'origine introuvable');
    await service(bTest).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(bTest), ['reconnaitre_iban'], 'origine acceptée : rien à retirer');
    const bMeme = base({ ligne: LIGNE_OK, reconnus: [{ ...ligneVue, facture_id: F }], origine: { id: F, statut: 'refusee' } });
    await service(bMeme).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(bMeme), ['reconnaitre_iban'], 'la facture demandée elle-même : jamais retirée');
  });
  test('A22.17 aucune reconnaissance, ou vue absente : un seul appel, comme avant', async () => {
    const b = base({ ligne: LIGNE_OK });
    await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(b), ['reconnaitre_iban']);
    const { v_ibans_reconnus, ...sansVue } = COLS;
    const b2 = base({ ligne: LIGNE_OK, relations: sansVue, reconnus: [ligneVue] });
    await service(b2).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(b2), ['reconnaitre_iban']);
  });
  test('A22.17 origine de TEST (vue v_factures_test) : retirée puis refaite', async () => {
    const b = base({ ligne: LIGNE_OK, reconnus: [ligneVue], origine: { id: AUTRE, statut: 'acceptee' }, testIds: [AUTRE] });
    await service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F });
    assert.deepEqual(nomsAppels(b), ['retirer_iban_reconnu', 'reconnaitre_iban']);
  });
  test('A22.17 la fonction de retrait absente alors qu’un retrait est nécessaire : 404 fonction_inconnue, rien d’écrit, transaction annulée', async () => {
    const b = base({ ligne: LIGNE_OK, reconnus: [ligneVue], origine: { id: AUTRE, statut: 'refusee' }, sansRetrait: true });
    const e = await refus(service(b).executer(ECRAN, { action: 'reconnaitre_iban', facture_id: F }));
    assert.ok(e && e.statut >= 400);
    assert.equal(b.appels().length, 0);
    assert.ok(b.journal.some((j) => j.sql === 'rollback'));
  });
});

describe('A22.18 les lecteurs de l’ÉCRAN (donnees.js) : mêmes règles que le serveur (I3 de la relecture de la PR 1143)', () => {
  const ligne = (o = {}) => ({ id: R1, fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: F_REC, cree_le: '2026-12-15T10:30:00Z', cree_par: 'lea@exemple.fr', par_ou: 'ecran', ...o });
  /** Faux client : `v_ibans_reconnus`, `factures` (statuts) et `v_factures_test` répondent ce qu'on leur donne. */
  function client({ lignes = [ligne()], statut = 'acceptee', tests = [], tronque = false, panne = false, supabase = false } = {}) {
    const appels = [];
    return {
      appels,
      estSupabase: () => supabase,
      async lire(table, opts) {
        appels.push({ table, ...opts });
        if (panne) throw new Error('lecture');
        if (table === 'v_ibans_reconnus') return { lignes, tronque, message: '' };
        if (table === 'factures') return { lignes: lignes.map((l) => ({ id: l.facture_id, statut })), tronque: false, message: '' };
        if (table === 'v_factures_test') return { lignes: tests.map((t) => ({ facture_id: t })), tronque: false, message: '' };
        return { lignes: [], tronque: false, message: '' };
      },
    };
  }
  test('A22.18 base Supabase : liste vide, AUCUNE lecture', async () => {
    const c = client({ supabase: true });
    assert.deepEqual(await lireIbansReconnusDuFournisseur(c, { siren: S }), []);
    assert.deepEqual(await lireIbansReconnusEspace(c), []);
    assert.deepEqual(c.appels, []);
  });
  test('A22.18 lecture qui échoue ou coupée (tronquée) : liste vide, jamais d’erreur levée', async () => {
    assert.deepEqual(await lireIbansReconnusDuFournisseur(client({ panne: true }), { siren: S }), []);
    assert.deepEqual(await lireIbansReconnusDuFournisseur(client({ tronque: true }), { siren: S }), []);
  });
  test('A22.18 origine acceptée : la reconnaissance est rendue dans la forme du contrôle ; origine REFUSÉE ou de TEST : ignorée', async () => {
    const bonne = await lireIbansReconnusDuFournisseur(client(), { siren: S });
    assert.equal(bonne.length, 1);
    assert.deepEqual([bonne[0].id, bonne[0].iban], [R1, IBAN]);
    assert.deepEqual(await lireIbansReconnusDuFournisseur(client({ statut: 'refusee' }), { siren: S }), []);
    assert.deepEqual(await lireIbansReconnusDuFournisseur(client({ tests: [F_REC] }), { siren: S }), []);
  });
  test('A22.18 clé : le SIREN filtre fournisseur_siren, la TVA de l’UE filtre fournisseur_tva_ue ; sans clé : aucune lecture', async () => {
    const c1 = client();
    await lireIbansReconnusDuFournisseur(c1, { siren: S });
    assert.deepEqual(c1.appels[0].filtres, [['fournisseur_siren', 'eq', S]]);
    const c2 = client({ lignes: [ligne({ fournisseur_siren: null, fournisseur_tva_ue: 'BE0123456789' })] });
    assert.equal((await lireIbansReconnusDuFournisseur(c2, { tvaUe: 'BE0123456789' })).length, 1);
    assert.deepEqual(c2.appels[0].filtres, [['fournisseur_tva_ue', 'eq', 'BE0123456789']]);
    const c3 = client();
    assert.deepEqual(await lireIbansReconnusDuFournisseur(c3, null), []);
    assert.deepEqual(c3.appels, []);
  });
  test('A22.18 toute l’espace : lignes brutes sans filtre ; les statuts viennent de la liste déjà chargée (aucune lecture de plus)', async () => {
    const c = client();
    assert.equal((await lireIbansReconnusEspace(c)).length, 1);
    assert.deepEqual(c.appels[0].filtres, []);
    const o = originesDeLaListe([{ id: 'a', statut: 'acceptee' }, { id: 'b', statut: 'refusee', test: true }]);
    assert.deepEqual([o.get('a'), o.get('b')], [{ statut: 'acceptee', test: false }, { statut: 'refusee', test: true }]);
    assert.equal(c.appels.length, 1);
  });
});
