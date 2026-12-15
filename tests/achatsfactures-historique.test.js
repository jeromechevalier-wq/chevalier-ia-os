// Brique A (15/12/2026, migration 105) : l'« Historique » d'une facture. Les mots et les calculs (historique-facture-logique.js), le repère du serveur (lien coût ↔ lecture),
// l'assistant (lire_facture_achat : mêmes phrases que l'écran, cas absent et panne), les listes de la porte. Un test par critère, nom commençant par son numéro (A.6, A.7, A.12, A.15).
// Données fictives (exemple.test, modèles « exemple/… ») : aucune donnée réelle. Le SQL est testé par outils/base/tests/105_historique_facture.sql, le vrai code de lecture par tester-lecture.mjs (A.4, A.5).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as L from '../js/modules/achatsfactures/historique-facture-logique.js';
import { lienCoutsInstalle, oublierLienCouts, SQL_HISTORIQUE_INSTALLE } from '../functions/src/base/historique-facture.js';
import { LECTURES_ASSISTANT, LECTURES_NAVIGATEUR } from '../functions/src/base/porte-base.js';
import { lire_facture_achat } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, donneesDeBase, F1, EMAIL } from './_achats-essai.js';

const lire = (f) => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
const ev = (o = {}) => ({ facture_id: F1, quand: '2026-12-14T17:41:00Z', genre: 'lecture', chemin: null, modeles: ['exemple/modele-a'], resultat: 'lue', raison: null, cout_eur: '0.012', nb_appels: 1, nb_appels_sans_cout: 0, cout_relie: true, document_suivant: false, rang: 2, ...o });
const arrivee = (o = {}) => ev({ genre: 'arrivee', chemin: 'courriel', modeles: null, resultat: null, cout_eur: null, nb_appels: 0, quand: '2026-12-14T17:40:00Z', rang: 1, ...o });
const tot = (o = {}) => ({ facture_id: F1, cout_eur: '0.03', nb_appels: 2, nb_appels_sans_cout: 0, cout_non_relie_eur: '0', cout_ancien_circuit_eur: '0', nb_factures_meme_courriel: null, ...o });

describe('Brique A : les mots et les calculs (écran et assistant)', () => {
  test('A.9 le coût : « 0,03 € », sous le centime « moins de 0,01 € », zéro « 0 € », inconnu : rien (l’écran met « – ⓘ »)', () => {
    assert.equal(L.coutIa(0.03), '0,03 €');
    assert.equal(L.coutIa('0.012'), '0,01 €');
    assert.equal(L.coutIa(0.003), 'moins de 0,01 €');
    assert.equal(L.coutIa(0), '0 €');
    assert.equal(L.coutIa(null), null);
    assert.equal(L.coutIa(''), null);
  });
  test('A.9 la date : heure de Paris, « JJ/MM HH:MM » cette année, « JJ/MM/AA HH:MM » sinon, date complète au survol', () => {
    const maintenant = new Date('2026-12-15T10:00:00Z');
    assert.deepEqual(L.dateHistorique('2026-12-14T17:41:00Z', maintenant), { court: '14/12 18:41', complet: '14/12/2026 à 18:41' });
    assert.equal(L.dateHistorique('2025-07-01T08:05:00Z', maintenant).court, '01/07/25 10:05');
    assert.equal(L.dateHistorique(null), null);
    assert.equal(L.dateHistorique('pas une date'), null);
  });
  test('A.9 la raison d’un échec : une phrase de la table, le texte brut jamais affiché ; inconnue : null (« en échec » + ⓘ)', () => {
    assert.equal(L.phraseRaison('Lecture impossible : la réponse de l\'IA est illisible.'), 'la réponse de l’IA était illisible');
    assert.equal(L.phraseRaison('Lecture impossible : fichier inconnu (.xyz).'), L.PHRASE_FORMAT_NON_LU);
    assert.equal(L.phraseRaison('erreur 500 interne'), null);
    assert.equal(L.phraseRaison(''), null);
    const l = L.ligneHistorique(L.evenementsHistorique([ev({ resultat: 'echec', raison: 'erreur 500 interne' })])[0]);
    assert.equal(l.mot, 'en échec'); assert.equal(l.bulleResultat, L.BULLE_RAISON_INCONNUE); assert.equal(l.suite, undefined);
    const l2 = L.ligneHistorique(L.evenementsHistorique([ev({ resultat: 'echec', raison: 'Lecture impossible : la réponse de l\'IA est illisible.' })])[0]);
    assert.equal(l2.suite, ' (la réponse de l’IA était illisible)');
  });
  test('A.9 chaque genre a sa phrase ; arrivée par courriel, par dépôt, chemin inconnu (M4)', () => {
    const lignes = (o) => L.ligneHistorique(L.evenementsHistorique([o])[0]);
    assert.equal(lignes(arrivee()).texte, 'Arrivée par courriel');
    assert.equal(lignes(arrivee({ chemin: 'depot' })).texte, 'Arrivée par dépôt du fichier');
    assert.equal(lignes(arrivee({ chemin: null })).bulleTexte, L.BULLE_CHEMIN_INCONNU);
    assert.equal(lignes(arrivee()).cout, null);
    const lue = lignes(ev());
    assert.deepEqual([lue.texte, lue.mot, lue.sousLigne, lue.cout.texte], ['Lecture par l’IA : ', 'lue', 'Modèle : exemple/modele-a', '0,01 €']);
    assert.equal(lignes(ev({ modeles: ['exemple/a', 'exemple/a', 'exemple/b'] })).sousLigne, 'Modèle : exemple/a, puis exemple/b');
    assert.equal(lignes(ev({ resultat: 'par_code', modeles: null, cout_eur: '0', nb_appels: 0 })).cout.texte, '0 €');
    assert.match(lignes(ev({ resultat: 'code_et_ia' })).texte, /complétée par l’IA/);
    assert.equal(lignes(ev({ genre: 'relecture_fond' })).texte, 'Relecture à fond par l’IA : ');
    assert.equal(lignes(ev({ genre: 'relecture_code', nb_appels: 0, cout_eur: '0' })).cout.texte, '0 €');
    assert.equal(lignes(ev({ genre: 'essai_sans_resultat', resultat: 'sans_resultat' })).texte, 'Essai de lecture sans résultat');
    assert.equal(lignes(ev({ genre: 'essai_sans_resultat', resultat: 'sans_resultat_fond' })).texte, 'Relecture à fond sans résultat');
    assert.equal(L.evenementsHistorique([ev({ genre: 'futur_genre' })]).length, 0, 'un genre inconnu est ignoré');
  });
  test('A.10 donnée manquante : M1 non relié, M2 modèle, M3 prix inconnu ou partiel (« au moins »), M8 document suivant, M9 « compté dans le total »', () => {
    const l = (o, opt) => L.ligneHistorique(L.evenementsHistorique([o])[0], opt);
    assert.equal(l(ev({ cout_relie: false, cout_eur: null, nb_appels: 0 })).cout.manque, L.BULLE_COUT_NON_RELIE);
    assert.equal(l(ev({ modeles: null })).bulleSousLigne, L.BULLE_MODELE_ANCIEN);
    assert.equal(l(ev({ nb_appels: 2, nb_appels_sans_cout: 2, cout_eur: '0' })).cout.manque, L.BULLE_PRIX_INCONNU);
    assert.deepEqual(l(ev({ nb_appels: 3, nb_appels_sans_cout: 1, cout_eur: '0.032' })).cout, { auMoins: 'au moins 0,03 €', bulle: 'Le prix de 1 appel n’est pas connu.' });
    assert.equal(l(ev({ cout_relie: false, document_suivant: true, cout_eur: null, nb_appels: 0 })).cout.manque, L.BULLE_DOCUMENT_SUIVANT);
    assert.deepEqual(l(ev({ cout_relie: false, cout_eur: null, nb_appels: 0 }), { toutNonRelie: true }).cout, { gris: 'compté dans le total' });
  });
  test('A.11 le total : nombre de lectures payées (essais ratés compris), le coût total, une seule bulle (M9, M10, M6, M5, M3)', () => {
    const evs = L.evenementsHistorique([arrivee(), ev({ resultat: 'echec', rang: 2 }), ev({ rang: 3 }), ev({ resultat: 'par_code', nb_appels: 0, cout_eur: '0', rang: 4 }), ev({ genre: 'essai_sans_resultat', resultat: 'sans_resultat', rang: 5 })]);
    const t = L.totalHistorique(evs, tot());
    assert.equal(t.nbLecturesIa, 3, 'échec, lue, essai sans résultat ; pas la lecture par notre code ni l’arrivée');
    assert.deepEqual(L.ligneTotal(t), { texte: '3 lectures par l’IA', valeur: '0,03 €', bulle: null, manque: false });
    assert.equal(L.ligneTotal(L.totalHistorique(evs, tot({ cout_non_relie_eur: '0.01' }))).bulle, L.bulleNonRelie('0,01 €'));
    assert.equal(L.ligneTotal(L.totalHistorique(evs, tot({ nb_appels_sans_cout: 2 }))).valeur, 'au moins 0,03 €');
    assert.deepEqual(L.ligneTotal(L.totalHistorique(evs, null)), { texte: '3 lectures par l’IA', valeur: null, bulle: L.BULLE_TOTAL_INCONNU, manque: true });
    // M9 : tout le coût est non relié et aucune lecture n'a de coût relié (facture d'avant la migration).
    const anciennes = L.evenementsHistorique([arrivee(), ev({ cout_relie: false, cout_eur: null, nb_appels: 0 })]);
    const t9 = L.totalHistorique(anciennes, tot({ cout_non_relie_eur: '0.03' }));
    assert.equal(t9.toutNonRelie, true);
    assert.equal(L.ligneTotal(t9).bulle, L.BULLE_TOUT_NON_RELIE);
    assert.equal(L.ligneTotal(t9).texte, '1 lecture par l’IA');
    // M10 : un courriel lu en entier, partagé avec 2 factures.
    const t10 = L.totalHistorique(L.evenementsHistorique([arrivee(), ev()]), tot({ cout_non_relie_eur: '0.02', cout_ancien_circuit_eur: '0.02', nb_factures_meme_courriel: 2 }));
    assert.equal(L.ligneTotal(t10).bulle, L.bulleCourrielPartage('0,02 €', 2));
  });
  test('A.12 cas vide : aucune lecture par l’IA → pas de ligne de total, « Aucune lecture » dans le résumé', () => {
    const t = L.totalHistorique(L.evenementsHistorique([arrivee()]), null);
    assert.equal(L.ligneTotal(t), null);
    assert.deepEqual(L.resumeHistorique(t), { texte: 'Aucune lecture', valeur: null, manque: false });
    assert.equal(L.PHRASE_AUCUNE_LECTURE, 'Aucune lecture par l’IA pour l’instant.');
  });
  test('A.9 ordre : le plus récent d’abord ; à la même heure, le rang le plus grand d’abord', () => {
    const evs = L.evenementsHistorique([arrivee({ quand: '2026-12-14T17:41:00Z', rang: 1 }), ev({ quand: '2026-12-14T17:41:00Z', rang: 2 }), ev({ quand: '2026-12-14T19:00:00Z', rang: 3 })]);
    assert.deepEqual(evs.map((e) => e.rang), [3, 2, 1]);
  });
  test('A.9 décisions du 15/12 : aucun texte affiché ne dit « Frais » ni « Charge », aucun prénom', () => {
    const textes = Object.values(L).filter((v) => typeof v === 'string').join(' ') + JSON.stringify(L.PHRASES_RAISONS);
    assert.doesNotMatch(textes, /\bFrais\b|\bCharge\b/);
  });
});

describe('Brique A : le serveur (repère et listes de la porte)', () => {
  test('A.5 le repère : « oui » gardé en mémoire, « non » et une panne retestés, jamais d’exception', async () => {
    oublierLienCouts();
    const appels = [];
    const cx = (reponse) => ({ interroger: async (sql) => { appels.push(sql); if (reponse instanceof Error) throw reponse; return { rows: [{ ok: reponse }] }; } });
    const config = { instance: 'p:r:i', base: 'b1' };
    assert.equal(await lienCoutsInstalle(cx(false), config), false);
    assert.equal(await lienCoutsInstalle(cx(new Error('panne')), config), false);
    assert.equal(await lienCoutsInstalle(cx(true), config), true);
    assert.equal(await lienCoutsInstalle(cx(false), config), true, 'le oui est gardé');
    assert.equal(appels.length, 3);
    assert.equal(await lienCoutsInstalle(cx(false), { instance: 'p:r:i', base: 'b2' }), false, 'par base');
    assert.equal(await lienCoutsInstalle({ interroger: async () => ({ rows: [] }) }, { instance: 'x', base: 'y' }), false, 'un faux sans réponse : l’ajout se fait comme avant');
    assert.match(SQL_HISTORIQUE_INSTALLE, /to_regprocedure\('public\.historique_facture\(\)'\)/);
    oublierLienCouts();
  });
  test('A.4 les deux écritures de coûts passent par le repère et gardent l’ajout d’avant (sans lecture_ref) pour une base sans 105', () => {
    for (const f of ['functions/src/base/lecture-courrier.js', 'functions/src/base/relecture-fond.js']) {
      const t = lire(f);
      assert.match(t, /lienCoutsInstalle\(cx, config\)/, f);
      assert.match(t, /SQL_COUT_LIE : SQL_COUT/, f);
      assert.match(t, /const SQL_COUT = 'insert into public\.couts_ia \(courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref\) '/, f);
    }
  });
  test('A.6 la porte : les deux vues ouvertes à l’écran et à l’assistant ; couts_ia et factures_scans jamais ouvertes en direct', () => {
    for (const v of ['v_historique_facture', 'v_historique_facture_total']) { assert.ok(LECTURES_NAVIGATEUR.includes(v), v); assert.ok(LECTURES_ASSISTANT.includes(v), v); }
    for (const t of ['couts_ia', 'factures_scans']) { assert.ok(!LECTURES_NAVIGATEUR.includes(t), t); assert.ok(!LECTURES_ASSISTANT.includes(t), t); }
  });
  test('A.6 une seule source des mots : la copie du serveur est le fichier de l’écran (preparer-fonctions)', () => {
    assert.equal(lire('functions/partage/achats-historique-facture.js'), lire('js/modules/achatsfactures/historique-facture-logique.js'));
    assert.doesNotMatch(lire('js/modules/achatsfactures/historique-facture-logique.js'), /^import /m, 'fichier sans import');
  });
});

describe('Brique A : l’assistant (lire_facture_achat)', () => {
  const VUES = { v_historique_facture: [...L.COLONNES_HISTORIQUE_FACTURE], v_historique_facture_total: [...L.COLONNES_HISTORIQUE_TOTAL] };
  const executer = async (opts) => {
    const base = fausseBase(opts);
    const e = service({ base });
    return { r: await lire_facture_achat.executer({ email: EMAIL, args: { factureId: F1 }, achats: () => e.s }), base };
  };
  test('A.7 base avec 105 : les événements avec la phrase de l’écran, le coût de chaque lecture, le total', async () => {
    const donnees = donneesDeBase();
    donnees.v_historique_facture = [arrivee(), ev({ resultat: 'echec', raison: 'Lecture impossible : la réponse de l\'IA est illisible.', quand: '2026-12-14T17:42:00Z', rang: 2 }), ev({ quand: '2026-12-14T17:50:00Z', rang: 3, cout_eur: '0.02' })];
    donnees.v_historique_facture_total = [tot()];
    const { r } = await executer({ donnees, colonnesEnPlus: VUES });
    assert.equal(r.historique.evenements.length, 3);
    assert.equal(r.historique.evenements[0].texte, 'Lecture par l’IA : lue');
    assert.equal(r.historique.evenements[0].cout, '0,02 €');
    assert.equal(r.historique.evenements[0].modeleTexte, 'Modèle : exemple/modele-a');
    assert.equal(r.historique.evenements[1].texte, 'Lecture par l’IA : en échec (la réponse de l’IA était illisible)');
    assert.equal(r.historique.evenements[2].texte, 'Arrivée par courriel');
    assert.deepEqual([r.historique.total.texte, r.historique.total.cout], ['2 lectures par l’IA', '0,03 €']);
    assert.ok(r.controles.length > 0, 'le reste de la réponse est là');
    assert.match(lire_facture_achat.description, /historique/);
  });
  test('A.7 donnée manquante chez l’assistant : « – » et la raison, jamais un 0 inventé', async () => {
    const donnees = donneesDeBase();
    donnees.v_historique_facture = [arrivee({ chemin: null }), ev({ cout_relie: false, cout_eur: null, nb_appels: 0, modeles: null })];
    donnees.v_historique_facture_total = [tot({ cout_non_relie_eur: '0.03' })];
    const { r } = await executer({ donnees, colonnesEnPlus: VUES });
    const lecture = r.historique.evenements.find((e) => e.genre === 'lecture');
    assert.equal(lecture.coutEur, null);
    assert.equal(lecture.cout, 'compté dans le total');
    assert.match(lecture.pourquoi, /ancien circuit/);
    assert.equal(r.historique.total.pourquoi, L.BULLE_TOUT_NON_RELIE);
  });
  test('A.15 base sans 105 : etat « absent » et sa phrase, aucune requête sur les vues ; le reste de la réponse ne change pas', async () => {
    const { r, base } = await executer({});
    assert.deepEqual(r.historique, { etat: 'absent', message: L.PHRASE_HISTORIQUE_FACTURE_ABSENT });
    assert.ok(base.tablesLues().length > 0);
    assert.ok(!base.tablesLues().some((t) => t.startsWith('v_historique_facture')), 'vue absente du catalogue : jamais interrogée');
    assert.ok(r.controles.length > 0);
  });
  test('A.15 panne de lecture : etat « panne », retour au point de reprise, le reste de la réponse est rendu', async () => {
    const vu = [];
    const { r } = await executer({ donnees: donneesDeBase(), colonnesEnPlus: VUES, panne: (sql) => { vu.push(sql); if (sql.includes('"v_historique_facture"')) throw new Error('panne (essai)'); return null; } });
    assert.deepEqual(r.historique, { etat: 'panne', message: L.PHRASE_HISTORIQUE_FACTURE_PANNE });
    assert.ok(vu.includes('savepoint historique_facture'));
    assert.ok(vu.includes('rollback to savepoint historique_facture'));
    assert.ok(r.controles.length > 0);
  });
});
