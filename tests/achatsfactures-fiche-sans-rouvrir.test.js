// A4 « fiche sans Rouvrir » (22/12/2026, brief FICHE-SANS-ROUVRIR, PR B1a) : verrous sans navigateur. Le comportement à l'écran est dans les tests e2e
// (achatsfactures-examiner.spec.js, -affectation.spec.js, -corrections.spec.js, -fiche-rejetee.spec.js : tests « FS-… »). Données de test inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resumeControles, phraseComptage, etiquetteDuTitre, valeurCaseAgence, crayonAgencePossible, TEXTES_FICHE_COMPTE, DUREE_AGENCE_CHANGEE } from '../js/modules/achatsfactures/fiche-sans-rouvrir-logique.js';
import { MOTS_ETAPE, phraseAVerifier, phraseReleves } from '../js/modules/achatsfactures/affectation-mots.js';
import { niveauPastille } from '../js/modules/achatsfactures/pastilles.js';
import { PHRASE_ACCEPTEE, TITRE_CONFIRMATION_COMPTE, TEXTE_CONFIRMATION_COMPTE, demandeReouverture } from '../js/modules/achatsfactures/corrections-logique.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { VUE_COMPTAGE, COLONNES_COMPTAGE } from '../js/modules/achatsfactures/logique.js';

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const examiner = lire('../js/modules/achatsfactures/examiner.js');
const dateFr = (iso) => { const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };
const lue = { statut: 'a_valider', extraction: { numero: 'F-1' }, extraction_erreur: null };

describe('A4 · le bouton « 1 · Contrôles »', () => {
  test('FS-1 les mots : « 1 · Contrôles » devant, les autres étapes renumérotées ; « N à vérifier »', () => {
    assert.equal(MOTS_ETAPE.rondControles, '1 · Contrôles');
    assert.deepEqual([MOTS_ETAPE.rondBons, MOTS_ETAPE.rondChantiers, MOTS_ETAPE.rondCategories], ['2 · Bons de livraison', '3 · Chantiers', '4 · Catégories']);
    assert.equal(phraseAVerifier(3), '3 à vérifier');
    assert.equal(phraseAVerifier(0), '0 à vérifier');
    assert.equal(MOTS_ETAPE.controlesNonFaits, 'Contrôles non faits : recharge la page.');
  });
  test('FS-2 le résumé suit la pastille de la liste : points (orange), rien (vert), contrôle non fait (« – ⓘ » avec le texte gris) ; jamais vert sans pastille', () => {
    const points = niveauPastille([{ id: 'siret', titre: 'SIRET', etat: 'alerte', phrase: 'À vérifier' }, { id: 'tva', titre: 'TVA', etat: 'anomalie', phrase: 'Écart' }], lue);
    assert.deepEqual(resumeControles(points, 'x'), { etat: 'points', n: 2 });
    assert.deepEqual(resumeControles(niveauPastille([{ id: 'siret', titre: 'SIRET', etat: 'ok', phrase: 'Bon' }], lue), 'x'), { etat: 'ok' });
    const nonFait = niveauPastille([{ id: 'siret', titre: 'SIRET', etat: 'indisponible', phrase: '', nonFait: 'panne' }], lue);
    const r = resumeControles(nonFait, MOTS_ETAPE.controlesNonFaits);
    assert.equal(r.etat, 'nonFait');
    assert.ok(r.bulle && r.bulle.length > 3, 'la bulle dit pourquoi');
    assert.deepEqual(resumeControles(null, 'Contrôles non faits : recharge la page.'), { etat: 'nonFait', bulle: 'Contrôles non faits : recharge la page.' });
    assert.deepEqual(resumeControles({ niveau: 'gris', texte: '  ' }, 'défaut'), { etat: 'nonFait', bulle: 'défaut' });
  });
  test('FS-2 le bouton est cliquable pour tout le monde (aucun test de lecteur dans son dessin) et ne remplace pas le tableau « Les lignes »', () => {
    const etape = lire('../js/modules/achatsfactures/affectation-etape.js');
    const bouton = etape.slice(etape.indexOf('function boutonControles'), etape.indexOf('function ronds'));
    assert.doesNotMatch(bouton, /lecture\(|compteLecteur/);
    // PR B2 : `ouverteMaintenant()` rend l'étape ouverte, « Contrôles » si « Chantiers » ou « Catégories » vient de se refermer (interrupteur allumé seulement).
    assert.match(etape, /const deRangement = \(quelle\) => quelle === 'bons' \|\| quelle === 'chantiers' \|\| quelle === 'categories' \|\| quelle === 'comptes';/);
    assert.match(etape, /ouverte: \(\) => deRangement\(ouverteMaintenant\(\)\)/);
    assert.match(etape, /etapeOuverte: \(\) => ouverteMaintenant\(\),/);
  });
});

describe('A4 · « compte depuis le … » (vue 145)', () => {
  test('FS-8 la phrase : compte (avec la date), ne compte pas, rejetée (rien), vue illisible ou absente (« Depuis le – ⓘ »)', () => {
    const f = { statut: 'acceptee' };
    assert.deepEqual(phraseComptage(f, { etat: 'ok', comptee: true, comptee_le: '2026-12-01T09:00:00Z' }, dateFr), { texte: 'Cette facture compte dans les prix et les budgets depuis le 01/12/2026.' });
    assert.deepEqual(phraseComptage({ statut: 'a_valider' }, { etat: 'ok', comptee: false, comptee_le: null }, dateFr), { texte: 'Cette facture ne compte pas encore dans les prix ni dans les budgets.' });
    assert.equal(phraseComptage({ statut: 'refusee' }, { etat: 'ok', comptee: true, comptee_le: '2026-12-01' }, dateFr), null);
    assert.deepEqual(phraseComptage(f, { etat: 'panne' }, dateFr), { prefixe: 'Depuis le', bulle: 'Impossible de savoir si cette facture compte : recharge la page.' });
    assert.deepEqual(phraseComptage(f, null, dateFr), { prefixe: 'Depuis le', bulle: TEXTES_FICHE_COMPTE.bulleIllisible });
    assert.deepEqual(phraseComptage(f, { etat: 'absente' }, dateFr), { prefixe: 'Depuis le', bulle: 'Cette information n’est pas encore installée dans la base de cette maison.' });
    // Compte mais date vide : jamais une date inventée.
    assert.deepEqual(phraseComptage(f, { etat: 'ok', comptee: true, comptee_le: null }, dateFr), { prefixe: 'Cette facture compte dans les prix et les budgets depuis le', bulle: TEXTES_FICHE_COMPTE.bulleIllisible });
  });
  test('FS-9 la porte : l’écran lit la vue du comptage ; n8n jamais ; l’assistant aussi depuis la PR B2 ; seulement les colonnes utiles', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_comptage'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('v_factures_comptage'));
    assert.ok(LECTURES_ASSISTANT.includes('v_factures_comptage'));
    assert.equal(VUE_COMPTAGE, 'v_factures_comptage');
    assert.deepEqual(COLONNES_COMPTAGE, ['facture_id', 'comptee', 'comptee_le']);
  });
});

describe('A4 · le titre, la case « Agence », les corrections', () => {
  test('FS-4 une seule étiquette en haut de la fiche : « Rejetée »', () => {
    assert.equal(etiquetteDuTitre({ statut: 'refusee' }), true);
    for (const statut of ['a_valider', 'acceptee', undefined]) assert.equal(etiquetteDuTitre({ statut }), false, String(statut));
    assert.equal(etiquetteDuTitre(null), false);
  });
  test('FS-5 la case « Agence » : le libellé, « – ⓘ » sans agence ou liste illisible ; crayon seulement sur une facture qui compte, pas pour un lecteur', () => {
    const agences = [{ id: 'ag1', nom_agence: 'Agence 1' }, { id: 'ag2', nom_agence: 'Agence 2' }];
    const libelle = (a) => `Fournisseur A · ${a.nom_agence}`;
    assert.deepEqual(valeurCaseAgence({ etablissement_id: 'ag1' }, agences, libelle), { texte: 'Fournisseur A · Agence 1' });
    assert.deepEqual(valeurCaseAgence({ etablissement_id: null }, agences, libelle), { manque: 'Aucune agence choisie pour ce fournisseur.' });
    assert.deepEqual(valeurCaseAgence({ etablissement_id: 'ag1' }, null, libelle), { manque: TEXTES_FICHE_COMPTE.bulleAgenceIllisible });
    assert.deepEqual(valeurCaseAgence({ etablissement_id: 'ag9' }, agences, libelle), { manque: TEXTES_FICHE_COMPTE.bulleAgenceIllisible });
    assert.equal(crayonAgencePossible({ statut: 'acceptee', etablissement_id: 'ag1' }, agences, false), true);
    assert.equal(crayonAgencePossible({ statut: 'acceptee', etablissement_id: 'ag1' }, agences, true), false, 'lecteur');
    assert.equal(crayonAgencePossible({ statut: 'refusee', etablissement_id: 'ag1' }, agences, false), false, 'rejetée');
    assert.equal(crayonAgencePossible({ statut: 'a_valider', etablissement_id: 'ag1' }, agences, false), false, 'à traiter : le champ d’avant');
    assert.equal(crayonAgencePossible({ statut: 'acceptee', etablissement_id: null }, agences, false), false, 'sans agence : la porte part de l’agence vue');
    assert.equal(TEXTES_FICHE_COMPTE.agenceChangee, 'Agence changée.');
    assert.equal(DUREE_AGENCE_CHANGEE, 8000);
  });
  test('FS-5 changer l’agence passe par la porte changer_agence avec l’agence vue (refusée sinon) ; rien d’écrit pour une facture à traiter', () => {
    const donnees = lire('../js/modules/achatsfactures/donnees-examiner.js');
    assert.match(donnees, /appelerActionMetier\('changer_agence', \{ facture_id: factureId, ancienne_agence_id: ancienneAgenceId \?\? null, agence_id: agenceId \}\)/);
    const champATraiter = examiner.slice(examiner.indexOf('function champAgenceATraiter'), examiner.indexOf('function majCaseAgence'));
    assert.doesNotMatch(champATraiter, /changerAgence|appelerActionMetier/);
  });
  test('FS-6 corriger une facture qui compte : l’avertissement dans la case (la fenêtre de confirmation d’avant est gardée) ; code et unité demandent encore de rouvrir (B1b)', () => {
    assert.equal(PHRASE_ACCEPTEE, 'Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés.');
    assert.equal(demandeReouverture({ statut: 'acceptee' }, 'fournisseur'), false);
    assert.equal(demandeReouverture({ statut: 'acceptee' }, 'ligne_unite'), true);
    const corrections = lire('../js/modules/achatsfactures/corrections.js');
    assert.equal((corrections.match(/avertissementCompte\(\)\);/g) ?? []).length, 2, 'en-tête et ligne');
    assert.match(corrections, /confirmer\(TITRE_CONFIRMATION_COMPTE, TEXTE_CONFIRMATION_COMPTE,/);
    // Relecture Fable PR 1340 (n° 7) : la phrase « compte déjà » n'est dite qu'une fois (dans la case), la fenêtre garde un texte court.
    assert.equal(TITRE_CONFIRMATION_COMPTE, 'Corriger une facture qui compte');
    assert.equal(TEXTE_CONFIRMATION_COMPTE, 'Tu confirmes la correction ?');
    assert.ok(!TEXTE_CONFIRMATION_COMPTE.includes('compte déjà'));
  });
  test('FS-7 la carte « Décision » d’une facture qui compte n’est plus écrite (titre, « le … par … », « Chantier : », bouton de réouverture)', () => {
    const bloc = examiner.slice(examiner.indexOf('function blocDejaDecidee'), examiner.indexOf('// ------------------------------------------------------------ actions'));
    for (const m of ["h('h2', {}, 'Décision')", 'decision-prise', "action: 'rouvrir'", 'Rouvrir la facture']) assert.ok(!bloc.includes(m), m);
    // « Chantier : … » reste seulement sur une base sans l'étape « Chantiers » (le cadre d'avant, brief §3.6).
    assert.match(bloc, /const chantierAncien = f\.statut === 'acceptee' && etape\.ancienCadre\(\);/);
    // Le chemin de réouverture reste (le crayon d'une ligne y mène jusqu'à B1b).
    assert.match(examiner, /async function rouvrir\(/);
  });
  test('FS-12 aucun prénom ni mot retiré dans les textes neufs', () => {
    const textes = [...Object.values(TEXTES_FICHE_COMPTE).filter((x) => typeof x === 'string'), TEXTES_FICHE_COMPTE.compte('01/12/2026'), MOTS_ETAPE.rondControles, MOTS_ETAPE.controlesNonFaits, phraseAVerifier(2)].join(' | ');
    assert.doesNotMatch(textes, /(?<!\p{L})(Accepter|Rouvrir|Traitée|À traiter|En cours|CRM)(?!\p{L})/u);
    assert.deepEqual([...new Set(textes.match(/(?<!\p{L})\p{Lu}\p{Ll}+/gu))].sort(), ['Agence', 'Aucune', 'Cette', 'Chercher', 'Choisie', 'Contrôles', 'Créer', 'Depuis', 'Impossible'].sort());
  });
});

describe('Relecture Fable PR 1340', () => {
  test('FS-2 une facture qui compte : le bouton dit « N relevé(s) », comme la synthèse de « Nos contrôles »', () => {
    assert.equal(phraseReleves(0), '0 relevé');
    assert.equal(phraseReleves(1), '1 relevé');
    assert.equal(phraseReleves(3), '3 relevés');
  });
});
