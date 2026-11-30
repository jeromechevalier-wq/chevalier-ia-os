// A53 (29/11/2026, règle « fiche = vue table ») : la fiche d'un fournisseur est DÉPLACÉE du volet de l'application Factures vers achatscommun, pour que l'écran Fournisseurs
// ouvre LA MÊME. Ces verrous disent qu'on a déplacé sans rien réécrire ni perdre : l'application Factures redonne exactement les mêmes fonctions, les copies obligées
// (date, durée, colonnes) restent identiques à l'original, et les deux écrans montrent la même fiche. Les écrans sont vus dans tests/e2e/achatsfournisseurs-fiche.spec.js
// (A53-1 à A53-4) et, pour Factures, par tous les tests existants de tests/e2e/achatsfactures-appli.spec.js (inchangés).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import * as appli from '../js/modules/achatsfactures/logique-appli.js';
import * as commun from '../js/modules/achatscommun/fiche-fournisseur-logique.js';
import * as dates from '../js/modules/achatscommun/dates.js';
import { dateFr, DUREE_MESSAGE } from '../js/modules/achatsfactures/logique.js';
import { COLONNES_FOURNISSEURS, COLONNES_AGENCES_EXAMINER, TABLE_FOURNISSEURS } from '../js/modules/achatsfactures/donnees-examiner.js';
import { TABLE_AGENCES, TABLE_IBANS, COLONNES_IBANS, TABLE_FACTURES, COLONNES_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { MAXIMUM_FACTURES } from '../js/modules/achatsfactures/pastilles.js';
import * as donneesFiche from '../js/modules/achatscommun/fiche-fournisseur-donnees.js';
import { creerDonneesAppli } from '../js/modules/achatsfactures/donnees-appli.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('A53 déplacé, pas réécrit : l’application Factures garde exactement les mêmes fonctions', () => {
  test('A53 logique-appli.js redonne les MÊMES fonctions que achatscommun (même objet, rien de recopié)', () => {
    const noms = ['JOURS_ALERTE_IBAN', 'initiales', 'masquerIban', 'jourParis', 'changementDansConfirmations', 'ORDRE_ETATS_IBAN', 'ibansDuFournisseur', 'adresseLueDeLAgence', 'fournisseursDuVolet',
      'motifChangementIban', 'texteHistoriqueIban', 'MESSAGE_IBAN_RETIRE', 'LIMITES_FICHES', 'nomRange', 'verifierFournisseurFiche', 'champsFournisseurModifies', 'verifierAgence',
      'champsAgenceModifies', 'corpsAjoutAgence', 'preparerModeEmploi', 'lignesSelonModeEmploi', 'saisieSelonModeEmploi'];
    for (const n of noms) {
      assert.ok(n in commun, `${n} est dans achatscommun`);
      assert.equal(appli[n], commun[n], `${n} : la même fonction des deux côtés`);
    }
  });
  test('A53 fenetres.js redonne la MÊME fenêtre d’action que achatscommun ; fiche.js est déplacée (plus de copie dans achatsfactures)', async () => {
    const fenetres = await lire('js/modules/achatsfactures/fenetres.js');
    assert.match(fenetres, /import \{ fenetreAction, MESSAGE_PAR_DEFAUT \} from '\.\.\/achatscommun\/fenetre-action\.js';/);
    assert.match(fenetres, /export \{ fenetreAction, MESSAGE_PAR_DEFAUT \};/);
    assert.doesNotMatch(fenetres, /function fenetreAction/);
    assert.throws(() => lire('js/modules/achatsfactures/fiche.js'), /ENOENT/);
    assert.match(lire('js/modules/achatscommun/fiche.js'), /export function creerFiche\(/);
  });
  test('A53 les copies obligées restent identiques à l’original : dateFr et la durée des messages (achatsfactures/logique.js est copié au serveur et n’importe rien)', () => {
    for (const v of [null, '', '2026-11-29', '2026-01-02', '2026-11-29T23:30:00Z', '2026-06-30T22:30:00Z']) assert.equal(dates.dateFr(v), dateFr(v), String(v));
    assert.equal(dates.DUREE_MESSAGE, DUREE_MESSAGE);
  });
  test('A53 la fiche lit les mêmes tables et colonnes que l’application Factures (aucune lecture nouvelle, aucune porte nouvelle)', () => {
    assert.equal(donneesFiche.TABLE_FOURNISSEURS_FICHE, TABLE_FOURNISSEURS);
    assert.deepEqual(donneesFiche.COLONNES_FOURNISSEURS_FICHE, COLONNES_FOURNISSEURS);
    assert.equal(donneesFiche.TABLE_AGENCES_FICHE, TABLE_AGENCES);
    assert.deepEqual(donneesFiche.COLONNES_AGENCES_FICHE, COLONNES_AGENCES_EXAMINER);
    assert.equal(donneesFiche.TABLE_IBANS_FICHE, TABLE_IBANS);
    assert.deepEqual(donneesFiche.COLONNES_IBANS_FICHE, COLONNES_IBANS);
    assert.equal(donneesFiche.TABLE_FACTURES_FICHE, TABLE_FACTURES);
    for (const c of donneesFiche.COLONNES_FACTURES_FICHE) assert.ok(COLONNES_FACTURES.includes(c), `${c} est déjà lue par l’écran Factures`);
    assert.equal(donneesFiche.MAXIMUM_FACTURES_FICHE, MAXIMUM_FACTURES);
  });
  test('A53 les écritures de la fiche sont les actions métier existantes (modifier_fournisseur, modifier_agence, ajouter_agence) : aucune autre', () => {
    const src = lire('js/modules/achatscommun/fiche-fournisseur-donnees.js');
    assert.deepEqual([...new Set([...src.matchAll(/appelerActionMetier\('([a-z_]+)'/g)].map((m) => m[1]))].sort(), ['ajouter_agence', 'modifier_agence', 'modifier_fournisseur']);
    assert.doesNotMatch(lire('js/modules/achatscommun/fiche-fournisseur.js'), /appelerActionMetier|\.lire\(/, 'la fiche n’écrit ni ne lit elle-même : tout passe par `donnees()`');
  });
});

describe('A53 la même fiche sur les deux écrans', () => {
  test('A53 le volet et l’écran Fournisseurs montrent tous deux LA fiche commune (creerFicheFournisseur) et calculent ses données avec fournisseursDuVolet', () => {
    const volet = lire('js/modules/achatsfactures/volet.js');
    const ecran = lire('js/modules/achatsfournisseurs/ecran.js');
    for (const [nom, src] of [['volet', volet], ['écran Fournisseurs', ecran]]) {
      assert.match(src, /from '\.\.\/achatscommun\/fiche-fournisseur\.js'/, nom);
      assert.match(src, /creerFicheFournisseur\(\{/, nom);
      assert.match(src, /ficheFournisseur\.elements\(fo\)/, nom);
    }
    assert.match(lire('js/modules/achatsfactures/appli.js'), /fournisseursDuVolet\(lu\)/);
    assert.match(ecran, /fournisseursDuVolet\(lu\)/);
    // Le volet ne garde plus sa propre copie de la fiche fournisseur.
    assert.doesNotMatch(volet, /function fenetreAgence|function changerIban|function valeurIban|function lignesSiret/);
  });
  test('A53 l’écran Fournisseurs : le nom ouvre la fiche, « ← Fournisseurs » ramène à la liste ; « + Fournisseur » est LA fenêtre commune (A49) ; aucun mot « Annuler » ajouté', () => {
    const ecran = lire('js/modules/achatsfournisseurs/ecran.js');
    assert.match(ecran, /dataset: \{ action: 'ouvrir-fiche', fournisseur: f\.fournisseurId \}/);
    assert.match(ecran, /dataset: \{ action: 'retour-liste' \}/);
    // A49 (PR 831, après la 827) : « + Fournisseur » ouvre LA fenêtre commune des Achats, comme dans le volet.
    assert.match(ecran, /fenetreNouveauFournisseur\(\{/);
    assert.doesNotMatch(ecran.replace(/\/\/.*$/gm, ''), /Annuler/);
  });
  test('A53 données de la fiche, branchées sur les lectures de l’écran Fournisseurs : le même résultat que l’application Factures pour un même jeu', async () => {
    const tables = {
      fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Fictif', statut: 'actif', email: 'compta@exemple.test' }],
      etablissements_fournisseur: [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }],
      ibans_confirmes: [], ibans_faux: [], chantiers: [],
      // A48 (028) : un IBAN saisi à la main (IBAN d'essai inventé, banque 199xx) : la fiche le lit sur les deux écrans.
      ibans_saisis: [{ id: 's1', fournisseur_id: 'fo1', siren: '500000005', iban: 'FR7619999000010000000000121', origine: 'rib', saisi_le: '2026-11-20T08:00:00Z' }],
      factures: [{ id: 'f1', fournisseur_siren: '500000005', iban_normalise: null, email_expediteur: 'factures@exemple.test', statut: 'a_valider', date_facture: '2026-11-01', created_at: '2026-11-01T08:00:00Z', etablissement_id: 'ag1', extraction: { fournisseur: { adresse: '1 rue Fictive' } } }],
    };
    const client = {
      url: 'https://base.exemple.test', // une base « porte » (pas Supabase)
      lire: async (table, { colonnes }) => ({ lignes: (tables[table] ?? []).map((l) => (colonnes.includes('extraction') && colonnes.length === 2 ? { id: l.id, extraction: l.extraction } : l)), tronque: false, message: '' }),
    };
    const parFactures = await creerDonneesAppli({ client, actions: {} }).lireFournisseurs();
    const parFiche = await donneesFiche.creerDonneesFiche({ client, actions: {}, ...donneesFiche.lecturesFiche(client) }).lireFournisseurs();
    const MAINTENANT = new Date('2026-11-29T10:00:00Z');
    const [a] = commun.fournisseursDuVolet(parFactures, MAINTENANT);
    const [b] = commun.fournisseursDuVolet(parFiche, MAINTENANT);
    for (const k of ['id', 'nom', 'siren', 'emailSaisi', 'emailFacture', 'emailsLus', 'nbFactures', 'derniere', 'ibansLus']) assert.deepEqual(b[k], a[k], k);
    assert.deepEqual(b.agences, a.agences);
    assert.equal(b.agences[0].adresseLue, '1 rue Fictive');
    assert.deepEqual(b.ibans, a.ibans);
    assert.equal(b.ibans.length, 1);
    assert.equal(b.ibans[0].saisi, true, 'A48 : l’IBAN saisi est lu par la fiche de l’écran Fournisseurs aussi');
  });
});

// A31 × A53 (relecture Fable de la PR 827) : la 819 a ajouté l'avertissement d'un IBAN suspect (« Confirmer » puis `malgre_alerte: true` et `raisons_alerte`).
// Le code du volet a été DÉPLACÉ dans achatscommun/fiche-fournisseur.js : ce verrou dit que l'option de la fenêtre arrive bien jusqu'à la porte depuis la fiche.
describe('A31 l’avertissement accepté part depuis la fiche commune', () => {
  test('A31 la fiche commune et l’écran Fournisseurs passent les options de la fenêtre à « L’IBAN est exact »', () => {
    for (const f of ['js/modules/achatscommun/fiche-fournisseur.js', 'js/modules/achatsfournisseurs/ecran.js']) {
      const src = lire(f);
      assert.match(src, /exact: \(reponse, options\) => g\.exact\(cible, reponse, options\)/, f);
      assert.doesNotMatch(src, /exact: \(reponse\) => g\.exact\(cible, reponse\)/, `${f} : l’option malgreAlerte ne doit pas se perdre`);
    }
  });
  test('A31 les gestes de la fiche (base porte) envoient malgre_alerte: true et raisons_alerte après « Confirmer », rien sans', async () => {
    const appels = [];
    const client = { url: 'https://base.exemple.test', lire: async () => ({ lignes: [], tronque: false, message: '' }) };
    const actions = { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } };
    const g = donneesFiche.creerDonneesFiche({ client, actions, ...donneesFiche.lecturesFiche(client) }).gestesIban();
    const cible = { fournisseurId: 'fo1', nom: 'Fournisseur Exemple', siren: '500000005', iban: 'FR7630006000011234567890189',
      etat: { etat: 'suspect', code: 'verifie_ailleurs', raison: 'Cet IBAN est vérifié pour un autre fournisseur' }, factureId: 'fa1', verificationId: null };
    assert.equal(g.possibilites(cible).exact.ok, true);
    await assert.rejects(() => g.exact(cible, 'Standard du fournisseur'), /Confirmer/);
    assert.equal(appels.length, 0);
    await g.exact(cible, 'Standard du fournisseur', { malgreAlerte: true });
    assert.equal(appels.length, 1);
    assert.equal(appels[0][0], 'confirmer_iban');
    assert.equal(appels[0][1].malgre_alerte, true);
    assert.deepEqual(appels[0][1].raisons_alerte, ['verifie_ailleurs']);
  });
});

describe('A71 la fiche commune lit l’état d’un IBAN saisi écrit par la base', () => {
  const SAISI = 'FR7619901000010000000000113';
  const saisie = (o = {}) => ({ id: 's1', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z', ...o });
  const fiche = (saisis, factures = []) => commun.fournisseursDuVolet({ fournisseurs: [{ id: 'fo9', siren: '123456782', nom: 'Matériaux Essai', statut: 'a_verifier' }], ibans: [], faux: [], factures, saisis })[0];
  test('A71-2 « suspect » de la base (vu ailleurs, faux ailleurs) montré sur la fiche, même sans facture lue ; « à vérifier » de la base : pas de recalcul', () => {
    const vu = fiche([saisie({ etat_base: 'suspect', code_base: 'vu_ailleurs' })]).montre;
    assert.deepEqual([vu.etat, vu.code], ['suspect', 'vu_ailleurs']);
    assert.equal(fiche([saisie({ etat_base: 'suspect', code_base: 'faux_ailleurs' })]).montre.raison, 'Cet IBAN a été déclaré faux pour un autre fournisseur');
    const autre = [{ id: 'fa', fournisseur_siren: '999999999', iban_normalise: SAISI, statut: 'a_valider', date_facture: '2026-11-20', created_at: '2026-11-20T08:00:00Z' }];
    assert.equal(fiche([saisie({ etat_base: 'a_verifier', code_base: 'a_verifier' })], autre).montre.etat, 'a_verifier');
    assert.equal(fiche([saisie()], autre).montre.etat, 'suspect', 'sans 033 : le calcul d’avant');
  });
});

// A78 (30/11/2026) : les boutons IBAN de la fiche, une seule fois chacun. (a) « J'ai vérifié / J'ai appelé » en bas, seulement s'il y a un IBAN à vérifier ou suspect
// (le plus à risque) ; réponse 1 de Jérôme : « L'IBAN est faux » sur l'IBAN vérifié montré, dans le détail ; (b) le détail ne répète pas l'IBAN montré.
describe('A-9 / B-10 (A78) : les règles des boutons et du détail de la ligne IBAN', () => {
  const x = (iban, etat) => ({ iban, etat });
  const fo = (ibans, montre = ibans[0] ?? null, ibansLus = true) => ({ ibansLus, ibans, montre });
  test('A-9 un IBAN à vérifier ou suspect : le bouton vise le plus à risque (le premier de fo.ibans) ; tous vérifiés, faux ou anciens, aucun IBAN, non lus : pas de bouton', () => {
    const s = x('S', 'suspect'); const a = x('A', 'a_verifier'); const v = x('V', 'verifie');
    assert.equal(commun.ibanDuBouton(fo([s, a, v], v)), s);
    assert.equal(commun.ibanDuBouton(fo([a, v], v)), a);
    assert.equal(commun.ibanDuBouton(fo([v, x('F', 'faux'), x('O', 'ancien')], v)), null);
    assert.equal(commun.ibanDuBouton(fo([], null)), null);
    assert.equal(commun.ibanDuBouton(fo([a], a, false)), null);
  });
  test('A-9 « L’IBAN est faux » (réponse 1 de Jérôme) : l’IBAN montré quand il est vérifié, sinon rien ; jamais sur une lecture incomplète', () => {
    const v = x('V', 'verifie');
    assert.equal(commun.ibanFauxDeLaFiche(fo([x('A', 'a_verifier'), v], v)), v);
    assert.equal(commun.ibanFauxDeLaFiche(fo([v], v)), v);
    assert.equal(commun.ibanFauxDeLaFiche(fo([x('A', 'a_verifier')])), null);
    assert.equal(commun.ibanFauxDeLaFiche(fo([v], v, false)), null);
  });
  test('B-10 le détail déplié ne contient que les AUTRES IBAN (N lignes pour « + N autres »)', () => {
    const v = x('V', 'verifie'); const a = x('A', 'a_verifier'); const o = x('O', 'ancien');
    assert.deepEqual(commun.autresIbans(fo([a, o, v], v)), [a, o]);
    assert.deepEqual(commun.autresIbans(fo([v], v)), []);
    assert.deepEqual(commun.autresIbans(fo([], null)), []);
  });
});

// Relecture Fable PR 865 (B1) : le bouton du bas vise le premier IBAN « à risque » sur lequel un geste est possible (jamais une impasse qui cache un IBAN vérifiable).
describe('A-9 B1 (relecture Fable PR 865) : le bouton du bas ne vise jamais un IBAN sans geste possible s’il en existe un autre', async () => {
  const g = await import('../js/modules/achatscommun/gestes-iban.js');
  const VALIDE = 'FR7630006000011234567890189';
  const AUTRE = 'NL91ABNA0417164300';
  const ligne = (o) => ({ code: null, raison: null, factureId: null, verificationId: null, saisi: false, surRefusee: false, ...o });
  const fiche = (ibans) => ({ id: 'fo', nom: 'Fournisseur fictif', siren: '900000001', ibansLus: true, ibans, montre: ibans[ibans.length - 1] });
  test('A-9 B1 IBAN illisible (suspect, rangé d’abord) + IBAN à vérifier sur une facture : le bouton vise l’IBAN à vérifier', () => {
    const illisible = ligne({ iban: 'XX00', etat: 'suspect', code: 'invalide', raison: 'Cet IBAN n’est pas lisible' });
    const aVerifier = ligne({ iban: VALIDE, etat: 'a_verifier', factureId: 'f1' });
    assert.equal(commun.ibanDuBouton(fiche([illisible, aVerifier])), aVerifier);
    assert.equal(commun.ibanDuBouton(fiche([illisible])), illisible, 'seul IBAN à risque, aucun geste possible : la fenêtre dit pourquoi');
  });
  test('A-9 B1 Supabase : un IBAN vu seulement sur une facture refusée (plus récent) ne cache pas l’IBAN à vérifier d’une facture ; ailleurs (porte), il reste visé', () => {
    const refusee = ligne({ iban: AUTRE, etat: 'a_verifier', surRefusee: true });
    const legit = ligne({ iban: VALIDE, etat: 'a_verifier', factureId: 'f1' });
    const supabase = (cible) => g.possibilites(cible, { supabase: true });
    assert.equal(commun.ibanDuBouton(fiche([refusee, legit]), supabase), legit);
    assert.equal(commun.ibanDuBouton(fiche([refusee, legit])), refusee, 'derrière la porte, l’IBAN de la facture refusée se vérifie (A78)');
  });
});
