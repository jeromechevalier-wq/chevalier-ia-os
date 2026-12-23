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
import { TABLE_AGENCES, TABLE_FACTURES, COLONNES_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { MAXIMUM_FACTURES } from '../js/modules/achatsfactures/pastilles.js';
import * as donneesFiche from '../js/modules/achatscommun/fiche-fournisseur-donnees.js';
import { creerDonneesAppli } from '../js/modules/achatsfactures/donnees-appli.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('A53 déplacé, pas réécrit : l’application Factures garde exactement les mêmes fonctions', () => {
  test('A53 logique-appli.js redonne les MÊMES fonctions que achatscommun (même objet, rien de recopié)', () => {
    const noms = ['initiales', 'masquerIban', 'jourParis', 'ibansDuFournisseur', 'adresseLueDeLAgence', 'fournisseursDuVolet',
      'LIMITES_FICHES', 'nomRange', 'verifierFournisseurFiche', 'champsFournisseurModifies', 'verifierAgence',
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
    assert.equal(donneesFiche.TABLE_IBANS_FICHE, undefined, 'plus de lecture des IBAN confirmés');
    assert.equal(donneesFiche.COLONNES_IBANS_FICHE, undefined);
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
      chantiers: [],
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
    for (const k of ['id', 'nom', 'siren', 'emailSaisi', 'email', 'emailsLus', 'nbFactures', 'derniere', 'ibansLus']) assert.deepEqual(b[k], a[k], k);
    assert.deepEqual(b.agences, a.agences);
    assert.equal(b.agences[0].adresseLue, '1 rue Fictive');
    assert.deepEqual(b.ibans, a.ibans);
    assert.equal(b.ibans.length, 0, 'aucun IBAN lu sur la facture : « – » et sa bulle ; plus d’IBAN saisi à la main');
  });
});





// NG2 (18/12/2026) : la fiche fournisseur passe en UNE colonne (option `uneColonne` de `disposition`) ; les fiches Chantier et Article gardent exactement leur mise en page.
describe('NG-17 creerFiche sans l’option rend la même structure qu’avant ; seule la fiche fournisseur passe en une colonne', () => {
  const fiche = lire('js/modules/achatscommun/fiche.js');
  test('NG-17 sans `uneColonne` : la grille d’avant (ff-grille, ff-gauche, ff-droite) est construite à l’identique', () => {
    assert.match(fiche, /h\('div', \{ class: 'ff-grille' \},\n\s+h\('div', \{ class: 'ff-gauche' \}, erreur, \.\.\.groupes\.map\(\(g\) => g\.bloc\.element\), \.\.\.\(disposition\.gauche \?\? \[\]\)\),\n\s+h\('div', \{ class: 'ff-droite' \}, \.\.\.\(disposition\.droite \?\? \[\]\)\)\)/);
    assert.match(fiche, /ouvertParDefaut: !disposition\.uneColonne/); // sans l'option : ouvert au départ, comme avant
    assert.match(fiche, /g\.bloc\.ouvrir\(disposition\.uneColonne \? \{ retenir: false \} : undefined\)/); // sans l'option : le même appel qu'avant
  });
  test('NG-17 (40-2, 42-4) les fiches Chantier et Article ne demandent ni `uneColonne` ni `stylos` ; la fiche fournisseur les demande, la carte « Négociations » en tête de `bas` (après l’encart « Réglages de l’IA », A10)', () => {
    assert.doesNotMatch(lire('js/modules/achatschantiers/fiche-chantier.js'), /uneColonne/);
    assert.doesNotMatch(lire('js/modules/achatsarticles/fiche-article.js'), /uneColonne/);
    const fournisseur = lire('js/modules/achatscommun/fiche-fournisseur.js');
    assert.match(fournisseur, /uneColonne: true,/);
    // 20/12/2026 : Résumé et Détails en haut, puis la carte, puis « Coût de la hausse » et « Factures » ; A10 (22/12/2026) : l'encart « Réglages de l'IA » juste sous « Détails ».
    assert.match(fournisseur, /haut: \[\],\n\s+bas: \[blocReglagesIa\(fo\), negociation, blocCout\(fo\), blocFactures\(fo\)\]\.filter\(Boolean\),/);
    assert.match(fournisseur, /stylos: true,/);
    assert.match(fournisseur, /forme: 'carte'/);
    for (const f of ['js/modules/achatschantiers/fiche-chantier.js', 'js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsfactures/volet.js']) assert.doesNotMatch(lire(f), /stylos: true/, f); // la fiche chantier garde sa fenêtre « Modifier le chantier »
    assert.doesNotMatch(fournisseur, /droite: \[/);
  });
  test('NG-1 la feuille de style : la règle des 760 px ne concerne que les deux colonnes d’avant ; la rangée Résumé / Détails passe l’une sous l’autre en fiche étroite ; que des jetons', () => {
    const css = lire('css/achatsfactures-appli.css');
    assert.match(css, /\.ff-rangee-blocs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: var\(--espace-blocs\)/);
    assert.match(css, /@container \(max-width: 560px\) \{\n\s+\.ff-rangee-blocs \{ grid-template-columns: minmax\(0, 1fr\)/);
    const bloc = css.slice(css.indexOf('/* NG2 (17/12/2026'), css.indexOf('@container (min-width: 760px)'));
    assert.doesNotMatch(bloc.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
  test('NG-1 les rappels gris des deux blocs repliés et les deux textes « colonne de droite » réécrits', () => {
    const fournisseur = lire('js/modules/achatscommun/fiche-fournisseur.js');
    assert.match(fournisseur, /RAPPEL_RESUME = 'SIREN, SIRET, agences, contacts, IBAN, ce qu’il vend'/);
    assert.match(fournisseur, /RAPPEL_DETAILS = 'factures, dernière facture, dépense'/);
    for (const f of ['js/modules/achatscommun/fiche-fournisseur.js', 'js/modules/achatscommun/negociation-fournisseur-vue.js']) assert.doesNotMatch(lire(f), /dans la colonne de droite/);
  });
  test('NG-1 pas de « · » devant le rappel gris en une colonne ; le « · » du composant commun (Chantier, Article) est inchangé', () => {
    const css = lire('css/achatsfactures-appli.css');
    assert.match(css, /\.ff-rangee-blocs \.bloc-repliable-point \{ display: none; \}/);
    assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /(^|\n)\.ff \.bloc-repliable-point \{ display: none/);
    assert.match(lire('js/os/bloc-repliable.js'), /h\('span', \{ class: 'bloc-repliable-point', 'aria-hidden': 'true' \}, '·'\)/);
  });
});

test('40-9 (20/12/2026) l’en-tête de l’écran « Négociations de ce fournisseur » reprend l’étiquette [TEST] d’un fournisseur de test ; `regler` ne rouvre une page que si l’adresse en porte une', () => {
  const ecran = readFileSync(new URL('../js/modules/achatsfournisseurs/ecran.js', import.meta.url), 'utf8');
  const debut = ecran.indexOf('function pageNegociations');
  assert.match(ecran.slice(debut, debut + 1800), /fo\.essai \? h\('p', \{ class: 'af-etiquettes' \}, etiquetteTest\(\)\) : null/);
  assert.match(ecran, /if \(ficheCle !== null && avecFiche\)/);
  assert.match(readFileSync(new URL('../js/modules/achatsfournisseurs/ecrans.js', import.meta.url), 'utf8'), /regler\?\.\(negociation, \{ avecFiche: Boolean\(fiche\) \}\)/);
});
