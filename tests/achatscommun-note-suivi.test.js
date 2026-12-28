// « À négocier » : la NOTE DE SUIVI (053, PR B des écrans, 03/12/2026) : la fenêtre « Résultat » enregistre une note seule quand aucun résultat n'est choisi. LOGIQUE PURE et lectures (faux client),
// sans réseau ni écran. Un test par point : son nom commence par NS1 à NS9. Données inventées (Aciers Essai SAS), exemples à partir de 100 €, aucun prénom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TEXTES, enDiscussion, noteSuiviVisible, contexteResultat, controlerResultat, corpsSuivi, modeNoteSeule, MESSAGES_CHAMPS, discussionDeNegociation,
} from '../js/modules/achatscommun/a-negocier.js';
import {
  lireDiscussionsArticles, lireToutesDiscussions, lireDiscussionsFacture, noterSuivi, MESSAGE_SUIVI_PAS_INSTALLE, VUE_DISCUSSIONS_SUIVI, COLONNES_SUIVI, MESSAGE_PAS_INSTALLE,
} from '../js/modules/achatscommun/a-negocier-donnees.js';
import { fichierNegociations, joindreDiscussion, enNegociation } from '../js/modules/tableauachats/negociations-logique.js';
import { fichierDecisionsHausses } from '../js/modules/tableauachats/csv.js';

const MOI = 'achats@exemple.test';
const disc = (x = {}) => enDiscussion({
  decision_id: 'd1', article_fournisseur_id: 'art-ciment', etat: 'a_negocier', decision_archivee_le: null, decide_par: MOI, decide_le: '2026-12-04T09:00:00Z', prix_decision: 100, contacte_le: null,
  contacte_par: null, facture_origine_id: 'fa1042', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-12-04', prix_facture_origine: 100, quantite_origine: 10,
  ecart_demande: 50, prix_reference_garde: 95, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x,
});
const SUIVI = { note_suivi: '3 déc. e-mail envoyé', note_suivi_le: '2026-12-03T09:00:00Z', note_suivi_par: MOI };

test('NS1 aucun résultat choisi + une note écrite sur une ligne « À négocier » ou « En discussion » : aucune erreur, mode « note seule » ; son bouton est « Garder la note, on négocie encore »', () => {
  for (const etat of ['a_negocier', 'en_discussion']) {
    const ctx = contexteResultat(disc({ etat }), null, 'fa1042');
    const saisie = { resultat: '', prix: '95,00', somme: '', dateFin: '', note: '3 déc. e-mail envoyé' };
    assert.deepEqual(controlerResultat(saisie, ctx), { erreurs: {}, avertissements: {} }, etat);
    assert.equal(modeNoteSeule(saisie, ctx), true, etat);
  }
  // Un résultat choisi : plus de note seule (le résultat part, avec sa note).
  const ctx = contexteResultat(disc(), null, 'fa1042');
  assert.equal(modeNoteSeule({ resultat: 'refuse', note: 'x' }, ctx), false);
  assert.deepEqual(corpsSuivi({ decisionId: 'd1', note: '  3 déc. e-mail envoyé \n' }), { decision_id: 'd1', note: '3 déc. e-mail envoyé' }, 'corps fermé, sans identité, texte rogné');
  assert.deepEqual(Object.keys(corpsSuivi({ decisionId: 'd1', note: 'x' })), ['decision_id', 'note']);
  assert.equal(TEXTES.garderNote, 'Garder la note, on négocie encore');
  assert.equal(TEXTES.noteEnregistree, 'Note enregistrée');
  assert.equal(TEXTES.resultatEnregistre, 'Résultat enregistré');
});

test('NS2 aucun résultat ni note (ou note faite d’espaces) : « Choisis le résultat, ou écris une note. », rien n’est envoyé ; une note sur une ligne qui n’est pas à négocier ne s’enregistre pas seule', () => {
  const ctx = contexteResultat(disc(), null, 'fa1042');
  for (const note of ['', '   ', '\n']) {
    assert.deepEqual(controlerResultat({ resultat: '', prix: '', somme: '', note }, ctx).erreurs, { choix: 'Choisis le résultat, ou écris une note.' });
    assert.equal(modeNoteSeule({ resultat: '', note }, ctx), false);
  }
  assert.equal(MESSAGES_CHAMPS.choix, 'Choisis le résultat, ou écris une note.');
  // Une ligne « Terminée » : pas de note seule (la porte la refuserait) ; la phrase du choix est dite.
  const fermee = contexteResultat(disc({ etat: 'terminee' }), null, 'fa1042');
  assert.deepEqual(controlerResultat({ resultat: '', note: 'x' }, fermee).erreurs, { choix: MESSAGES_CHAMPS.choix });
});

test('NS3 la note de suivi se montre sur toute ligne SANS résultat (À négocier, En discussion, Terminée sans résultat) ; jamais dès qu’un résultat existe (pas de doublon)', () => {
  assert.equal(noteSuiviVisible(disc({ ...SUIVI })), '3 déc. e-mail envoyé');
  assert.equal(noteSuiviVisible(disc({ ...SUIVI, etat: 'en_discussion' })), '3 déc. e-mail envoyé');
  assert.equal(noteSuiviVisible(disc({ ...SUIVI, etat: 'terminee' })), '3 déc. e-mail envoyé', 'une ligne « Terminée » sans résultat garde sa note, en lecture seule');
  assert.equal(noteSuiviVisible(disc({ ...SUIVI, etat: 'accord', resultat: 'obtenu', resultat_id: 'r1', prix_obtenu: 95 })), null);
  assert.equal(noteSuiviVisible(disc({ ...SUIVI, etat: 'refusee', resultat: 'refuse', resultat_id: 'r1' })), null);
  assert.equal(noteSuiviVisible(disc({ ...SUIVI, etat: 'terminee', resultat: 'obtenu', resultat_id: 'r0' })), null, 'une ligne remplacée qui a un résultat : seule la note du résultat');
  assert.equal(noteSuiviVisible(disc()), null);
  assert.equal(noteSuiviVisible(null), null);
  // Une ligne de la table (négociation + discussion jointes) : même règle.
  const n = enNegociation({ decision_id: 'd1', article_fournisseur_id: 'a', etat: 'a_negocier', designation: 'Ciment' });
  assert.equal(noteSuiviVisible(joindreDiscussion(n, disc({ ...SUIVI }))), '3 déc. e-mail envoyé');
  assert.equal(noteSuiviVisible(joindreDiscussion(enNegociation({ decision_id: 'd1', article_fournisseur_id: 'a', etat: 'negociee', resultat_id: 'r1', resultat: 'obtenu' }), disc({ ...SUIVI, etat: 'accord', resultat: 'obtenu', resultat_id: 'r1' }))), null);
  // La discussion rebâtie sans v_discussions (base sans 052) ne porte aucune note.
  assert.equal(discussionDeNegociation({ decision_id: 'd1', etat_discussion: 'a_negocier', note_suivi: null }).note_suivi, null);
});

test('NS4 rouvrir la fenêtre sur une ligne qui a une note de suivi : la case « Note » est pré-remplie avec elle ; avec « changer » c’est la note du résultat ; sans note, vide', () => {
  assert.equal(contexteResultat(disc({ ...SUIVI }), null, 'fa1042').noteSuivi, '3 déc. e-mail envoyé');
  assert.equal(contexteResultat(disc(), null, 'fa1042').noteSuivi, '');
  const accord = disc({ ...SUIVI, etat: 'accord', resultat: 'obtenu', resultat_id: 'r1', prix_obtenu: 95 });
  const c = contexteResultat(accord, null, 'fa1042', { note: 'Accord par téléphone' });
  assert.equal(c.noteSuivi, '', 'avec un résultat, la note de suivi n’est plus proposée à part');
  assert.equal(c.resultatEnCours.note, 'Accord par téléphone');
  assert.equal(c.noteSeule, false, 'le mode « note seule » n’existe pas sur une ligne avec résultat');
});

test('NS5 l’export de la table : une colonne « Note de suivi » à la fin (la note affichée) ; la sauvegarde « Décisions » : trois colonnes à la fin, qui gardent tout', () => {
  const n = enNegociation({ decision_id: 'd1', article_fournisseur_id: 'a', etat: 'a_negocier', designation: 'Ciment', fournisseur: 'Aciers Essai SAS', fournisseur_id: 'f1' });
  const f = fichierNegociations([joindreDiscussion(n, disc({ ...SUIVI })), joindreDiscussion(n, disc())]);
  assert.equal(f.entetes.at(-1), 'Note de suivi');
  assert.equal(f.lignes[0].at(-1), '3 déc. e-mail envoyé');
  assert.equal(f.lignes[1].at(-1), '');
  assert.equal(f.entetes.length, f.lignes[0].length);
  const dec = { id: 'd1', decision: 'a_negocier', fournisseur: 'Aciers Essai SAS', designation: 'Ciment', prix_decision: 100, decide_le: '2026-12-01T09:00:00Z', decide_par: MOI };
  const s = fichierDecisionsHausses([{ ...dec, discussion: disc({ ...SUIVI, etat: 'accord', resultat: 'obtenu', resultat_id: 'r1' }) }, dec]);
  assert.deepEqual(s.entetes.slice(-3), ['Note de suivi', 'Note de suivi écrite le', 'Note de suivi écrite par']);
  assert.equal(s.lignes[0].at(-3), '3 déc. e-mail envoyé', 'une sauvegarde garde tout, même quand un résultat existe');
  assert.equal(s.lignes[0].at(-2), '03/12/2026');
  assert.equal(s.lignes[1].at(-3), '');
  assert.ok(!JSON.stringify(s.lignes).includes('@'), 'aucune adresse e-mail dans le fichier');
});

/** Un faux client : v_discussions rend `principal`, v_discussions_suivi rend `suivi` (ou lève). */
const faux = ({ principal = [{ decision_id: 'd1' }, { decision_id: 'd2' }], suivi = [{ decision_id: 'd1', article_fournisseur_id: 'a1', facture_origine_id: 'f1', ...SUIVI }], erreurSuivi = null, tronqueSuivi = false } = {}) => {
  const appels = [];
  return { appels, lire: async (vue, o) => {
    appels.push([vue, o]);
    if (vue === VUE_DISCUSSIONS_SUIVI) { if (erreurSuivi) throw erreurSuivi; return { lignes: suivi, tronque: tronqueSuivi }; }
    return { lignes: principal, tronque: false };
  } };
};

test('NS6 lectures : les trois lectures de v_discussions lisent aussi v_discussions_suivi (mêmes filtres, colonnes nommées, tri) et posent la note ; vue absente, panne ou lecture tronquée : null, jamais d’erreur', async () => {
  for (const [nom, lire, filtres] of [
    ['articles', (c) => lireDiscussionsArticles(['a1'], c), [['article_fournisseur_id', 'in', ['a1']]]],
    ['toutes', (c) => lireToutesDiscussions(c), undefined],
    ['facture', (c) => lireDiscussionsFacture('f1', c), [['facture_origine_id', 'eq', 'f1']]],
  ]) {
    const c = faux();
    const r = await lire(c);
    assert.equal(r.absente, false, nom);
    assert.deepEqual(r.lignes.map((x) => x.note_suivi ?? null), ['3 déc. e-mail envoyé', null], nom);
    assert.equal(r.lignes[0].note_suivi_par, MOI, nom);
    const appelSuivi = c.appels.find(([vue]) => vue === VUE_DISCUSSIONS_SUIVI);
    assert.ok(appelSuivi, `${nom} : la vue des notes est lue`);
    assert.deepEqual(appelSuivi[1].colonnes, [...COLONNES_SUIVI], nom);
    assert.deepEqual(appelSuivi[1].filtres, filtres, nom);
    assert.ok(appelSuivi[1].tri.length > 0, `${nom} : tri obligatoire`);
    assert.equal(c.appels[0][0], 'v_discussions', `${nom} : la lecture principale part la première`);
    // Base sans 053 (vue absente), panne, lecture tronquée : aucune erreur, aucune note.
    for (const [cas, options] of [['absente', { erreurSuivi: Object.assign(new Error('absente'), { statut: 404 }) }], ['panne', { erreurSuivi: new Error('panne') }], ['tronquée', { tronqueSuivi: true }]]) {
      const sans = await lire(faux(options));
      assert.equal(sans.absente, false, `${nom} ${cas}`);
      assert.deepEqual(sans.lignes.map((x) => noteSuiviVisible(enDiscussion(x))), [null, null], `${nom} ${cas}`);
    }
  }
  // v_discussions absente (base sans 052) : « absente », rien ne casse.
  const sans052 = { lire: async (vue) => { if (vue === 'v_discussions') throw Object.assign(new Error('x'), { statut: 404 }); return { lignes: [], tronque: false }; } };
  assert.deepEqual(await lireToutesDiscussions(sans052), { lignes: [], absente: true });
  // Une ligne de v_discussions sans note reste EXACTEMENT telle que la base l'a rendue.
  assert.deepEqual((await lireToutesDiscussions(faux())).lignes[1], { decision_id: 'd2' });
});

test('NS7 base sans 053 : la porte répond « pas installé » ; la note seule dit SA phrase (jamais « Tu peux quand même choisir « Ne pas négocier » ») ; les autres refus passent tels quels', async () => {
  const actions = (e) => ({ appelerActionMetier: async (nom, corps) => { assert.equal(nom, 'noter_suivi_decision'); assert.deepEqual(Object.keys(corps), ['decision_id', 'note']); throw e; } });
  for (const e of [Object.assign(new Error('x'), { codeServeur: 'pas_installe' }), Object.assign(new Error('x'), { code: 'pas_installe' })]) {
    await assert.rejects(noterSuivi({ decision_id: 'd1', note: 'x' }, actions(e)), (r) => r.code === 'pas_installe' && r.message === MESSAGE_SUIVI_PAS_INSTALLE);
  }
  assert.equal(MESSAGE_SUIVI_PAS_INSTALLE, 'La note seule n’est pas encore installée dans la base de cette maison. Ta note n’est pas perdue : réessaie plus tard, ou clos la négociation avec un prix.');
  assert.ok(!MESSAGE_SUIVI_PAS_INSTALLE.includes('accepter') && !MESSAGE_SUIVI_PAS_INSTALLE.includes('Ne pas négocier'), 'la phrase de `geste` parle d’accepter le nouveau prix : fausse ici');
  assert.ok(MESSAGE_PAS_INSTALLE.includes('Ne pas négocier'), 'l’autre phrase reste celle des autres gestes');
  const refus = Object.assign(new Error('La ligne a changé'), { code: 'decision_changee' });
  await assert.rejects(noterSuivi({ decision_id: 'd1', note: 'x' }, actions(refus)), (r) => r === refus);
  assert.deepEqual(await noterSuivi({ decision_id: 'd1', note: 'x' }, { appelerActionMetier: async () => ({ ok: true, decision_id: 'd1' }) }), { ok: true, decision_id: 'd1' });
});

test('NS8 le code : aucune écriture directe de la note, une seule porte (noter_suivi_decision), la fenêtre n’écrit rien elle-même ; le libellé « Enregistrer le résultat » n’est plus dans les écrans vivants', () => {
  const lire = (f) => readFileSync(new URL(`../js/modules/${f}`, import.meta.url), 'utf8');
  const fenetre = lire('achatscommun/fenetre-resultat.js');
  assert.doesNotMatch(fenetre.replace(/\/\/.*$/gm, ''), /appelerActionMetier|clientBase|fetch\s*\(/, 'la fenêtre reçoit ecrire et ecrireSuivi, elle n’écrit rien');
  assert.match(fenetre, /ecrireSuivi\(corpsSuivi\(/);
  for (const f of ['achatscommun/a-negocier.js', 'achatscommun/fenetre-resultat.js', 'tableauachats/hausses.js', 'achatsfactures/examiner.js', 'achatsfactures/bandeau-prix.js']) {
    assert.doesNotMatch(lire(f), /Enregistrer le résultat/, f);
  }
  // Les appelants choisissent leur message avec resultat.suivi (lot 2 de SIMPLIF-FICHE : la carte de hausses n'écrit plus le résultat, l'écran Négociations le fait).
  for (const f of ['achatscommun/negociation-fournisseur-vue.js', 'achatsfactures/examiner.js']) assert.match(lire(f), /resultat\?\.suivi/, f);
  assert.doesNotMatch(lire('tableauachats/hausses.js'), /noter_suivi_decision|noter_resultat_decision/, 'la carte et la fiche n’écrivent plus de résultat de négociation');
  assert.match(lire('achatsfactures/examiner.js'), /noterSuivi\(corps\)/);
});
