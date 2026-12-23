// 048 (négociation des hausses, partie 1) : le code commun des négociations (js/modules/achatscommun/negociations.js et negociations-donnees.js), partagé par
// l'écran (PR B) et l'assistant. Fichier de mots (n'importe que calcul-surcout.js, copié vers functions/partage/ par scripts/preparer-fonctions.js) ; lecteurs testés avec un faux client.
// Données inventées ; exemples à partir de 100 €.
import { inactiviteNegociation, plusAncienneInactivite, texteSansNouvelles, detailSansNouvelles, sansContactsAnnules, JOURS_SANS_NOUVELLES } from '../js/modules/achatscommun/negociations.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ETATS_NEGOCIATION, ETATS_EN_COURS, LIBELLES_ETAT, RESULTATS, TEXTES_MANQUANTS, libelleEtat, raisonEnJeu,
} from '../js/modules/achatscommun/negociations.js';
import { RAISONS_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import {
  VUE_NEGOCIATIONS, VUE_NEGOCIATIONS_TOTAUX, VUE_NEGOCIATIONS_A_TRAITER, VUE_RESULTATS_DECISIONS, COLONNES_NEGOCIATIONS, COLONNES_NEGOCIATIONS_TOTAUX,
  COLONNES_RESULTATS_DECISIONS, lireNegociations, lireTotauxNegociations, compterNegociations, lireResultatsDecisions, vueAbsente,
} from '../js/modules/achatscommun/negociations-donnees.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';

const SCRIPT_PREPARER = readFileSync(new URL('../scripts/preparer-fonctions.js', import.meta.url), 'utf8');
const SOURCE_IMPORTS = SCRIPT_PREPARER.slice(SCRIPT_PREPARER.indexOf('function importsDuFichier('), SCRIPT_PREPARER.indexOf('\n}\n', SCRIPT_PREPARER.indexOf('function importsDuFichier(')) + 2);
const importsDuFichier = new Function(`${SOURCE_IMPORTS}; return importsDuFichier;`)();

describe('Sans nouvelles depuis : la règle unique', () => {
  const maintenant = new Date('2026-12-07T12:00:00Z');
  const r = (decideLe, evenements = []) => inactiviteNegociation({ decideLe, evenements }, maintenant);
  test('N2-11 le seuil : 6 jours pas encore, 7 jours à relancer', () => {
    assert.deepEqual([r('2026-12-01').jours, r('2026-12-01').aRelancer, r('2026-11-30').jours, r('2026-11-30').aRelancer], [6, false, 7, true]);
    assert.equal(texteSansNouvelles(r('2026-11-30')), '⚠ 7 jours · à relancer');
    assert.equal(texteSansNouvelles(r('2026-12-01')), '6 jours');
    assert.equal(JOURS_SANS_NOUVELLES, 7);
  });
  test('N2-11 un contact annulé ne compte pas (sansContactsAnnules) ; une relance annulée laisse le premier contact', () => {
    // Contact le 06/12 à 10 h, annulé le même jour : la dernière nouvelle reste la décision.
    const annule = [{ id: 1, type: 'contact', ecrit_le: '2026-12-06T09:00:00Z' }, { id: 2, type: 'contact_annule', ecrit_le: '2026-12-06T09:05:00Z' }];
    const i = r('2026-11-20', annule);
    assert.deepEqual([i.quoi, i.jours, i.aRelancer], ['decision', 17, true]);
    assert.deepEqual(sansContactsAnnules(annule), []);
    // Premier contact le 25/11, relance le 06/12 annulée : le 25/11 compte.
    const relance = [{ id: 1, type: 'contact', ecrit_le: '2026-11-25T09:00:00Z' }, ...annule.map((e) => ({ ...e, id: e.id + 1 }))];
    assert.deepEqual(sansContactsAnnules(relance).map((e) => e.id), [1]);
    assert.deepEqual([r('2026-11-20', relance).le, r('2026-11-20', relance).quoi], ['2026-11-25', 'contact']);
    // Pas d'annulation : la liste est rendue telle quelle (une copie) ; une autre décision n'est pas touchée ; un contact écrit après l'annulation reste.
    const sans = [{ id: 1, type: 'contact', ecrit_le: '2026-12-06T09:00:00Z' }];
    assert.deepEqual(sansContactsAnnules(sans), sans);
    assert.notEqual(sansContactsAnnules(sans), sans);
    const deux = [{ decision_id: 'a', type: 'contact', ecrit_le: '2026-12-06T09:00:00Z' }, { decision_id: 'b', type: 'contact', ecrit_le: '2026-12-06T09:01:00Z' },
      { decision_id: 'a', type: 'contact_annule', ecrit_le: '2026-12-06T09:05:00Z' }, { decision_id: 'a', type: 'contact', ecrit_le: '2026-12-06T10:00:00Z' }];
    assert.deepEqual(sansContactsAnnules(deux).map((e) => `${e.decision_id}${e.ecrit_le.slice(11, 13)}`), ['b09', 'a10']);
    assert.equal(sansContactsAnnules(null), null);
  });
  test('1 la plus récente de la décision, des contacts et des notes ; un résultat ne compte pas ; jour de Paris', () => {
    const i = r('2026-10-01', [{ type: 'contact', ecrit_le: '2026-11-17T10:00:00Z' }, { type: 'suivi', ecrit_le: '2026-12-03T23:30:00Z' }, { type: 'resultat', ecrit_le: '2026-12-07T10:00:00Z' }]);
    assert.deepEqual([i.jours, i.le, i.quoi, detailSansNouvelles(i)], [3, '2026-12-04', 'note', 'dernière note le 04/12']);
  });
  test('1 donnée illisible : null, jamais un retard calculé sur une partie', () => {
    assert.equal(r(null), null);
    assert.equal(inactiviteNegociation({ decideLe: '2026-10-01', evenements: null }, maintenant), null);
    assert.equal(r('2026-10-01', [{ type: 'suivi', ecrit_le: 'x' }]), null);
    assert.equal(plusAncienneInactivite([r('2026-10-01'), null]), null);
  });
});

describe('048 : les mots des négociations (fichier pur, copié pour l’assistant)', () => {
  test('NG-C1 les états et leurs libellés (vocabulaire de Jérôme) ; les résultats de la base ; 14 jours', () => {
    assert.deepEqual([...ETATS_NEGOCIATION], ['a_negocier', 'negociee', 'terminee', 'refusee']);
    assert.deepEqual([...ETATS_EN_COURS], ['a_negocier', 'negociee']);
    assert.deepEqual(ETATS_NEGOCIATION.map(libelleEtat), ['À négocier', 'Négociée', 'Terminée', 'Refusée']);
    assert.deepEqual(Object.keys(LIBELLES_ETAT), [...ETATS_NEGOCIATION, 'contestee', 'avoir_obtenu']); // partie 2 : les deux états des contestations
    assert.deepEqual([...RESULTATS], ['obtenu', 'refuse']);
    assert.equal(TEXTES_MANQUANTS.enRetard, undefined); // N5 : le retard de 14 jours n’existe plus (l’ancien écran est retiré)
    assert.equal(libelleEtat(null), '');
    assert.equal(libelleEtat('autre'), 'autre', 'un état inconnu garde son texte (jamais une case vide)');
    assert.doesNotMatch(JSON.stringify(TEXTES_MANQUANTS), /changer de fournisseur/i);
  });

  test('NG-C2 « Surcoût sur un an » : la raison quand un montant manque, jamais une case vide', () => {
    const neg = { etat: 'negociee', quantite_periode: '120', mois_couverts: '12', prix_moyen_avant: '101', en_jeu_an: '1200', en_jeu_an_moyen: '720' };
    assert.equal(raisonEnJeu(neg), null);
    assert.equal(raisonEnJeu(neg, true), null);
    assert.equal(raisonEnJeu({ ...neg, quantite_periode: '0', en_jeu_an: null }), TEXTES_MANQUANTS.economiesSansAchat);
    assert.equal(raisonEnJeu({ ...neg, quantite_periode: null }), TEXTES_MANQUANTS.economiesSansAchat);
    assert.equal(raisonEnJeu({ ...neg, prix_moyen_avant: null, en_jeu_an_moyen: null }, true), TEXTES_MANQUANTS.economiesSansPrixMoyen);
    assert.equal(raisonEnJeu({ ...neg, en_jeu_an_moyen: '0' }, true), TEXTES_MANQUANTS.economiesMoyenZero);
    assert.equal(raisonEnJeu({ ...neg, mois_couverts: null, en_jeu_an: null }), TEXTES_MANQUANTS.moisInconnus);
    assert.match(TEXTES_MANQUANTS.moisInconnus, /pas assez de données pour le calculer \(aucun article interne comparé pour l’instant\)/);
    assert.equal(raisonEnJeu({ etat: 'terminee', fin_le: '2026-11-30' }), 'plus comptées depuis le 30/11');
    assert.equal(raisonEnJeu({ etat: 'terminee', terminee_sans_resultat: true, fin_le: '2026-11-30' }), 'terminée sans résultat');
    assert.equal(raisonEnJeu({ etat: 'terminee' }), 'plus comptées');
    // NG-M7 (relecture Fable) : le surcoût absent d'une ligne « à négocier » ou « refusée » a toujours une raison en français.
    const aNeg = { etat: 'a_negocier', reference_decision_id: 'r1', en_jeu_an: null, en_jeu_an_moyen: null, prix_moyen_avant: '100' };
    assert.equal(raisonEnJeu({ ...aNeg, reference_decision_id: null }), TEXTES_MANQUANTS.nonRapproche);
    assert.equal(raisonEnJeu({ ...aNeg, reference_decision_id: null }, true), TEXTES_MANQUANTS.nonRapproche);
    assert.equal(raisonEnJeu(aNeg), RAISONS_SURCOUT.C1.texte, 'les mots de calcul-surcout.js, pas recopiés');
    assert.equal(raisonEnJeu(aNeg, true), RAISONS_SURCOUT.C3.texte);
    assert.equal(raisonEnJeu({ ...aNeg, prix_moyen_avant: null }, true), RAISONS_SURCOUT.C4.texte);
    assert.equal(raisonEnJeu({ ...aNeg, etat: 'refusee', decision_archivee_le: '2026-11-20T10:00:00Z' }), TEXTES_MANQUANTS.decisionRemplacee);
    assert.equal(raisonEnJeu({ ...aNeg, etat: 'refusee' }), RAISONS_SURCOUT.C1.texte);
    assert.equal(raisonEnJeu({ ...aNeg, en_jeu_an: '240' }), null, 'un montant présent : pas de raison');
    for (const texte of [TEXTES_MANQUANTS.nonRapproche, TEXTES_MANQUANTS.decisionRemplacee]) assert.match(texte, /[a-zé]{4,}/);
    assert.equal(raisonEnJeu(null), null);
  });

  test('NG-C3 le fichier n’importe que calcul-surcout.js (ses raisons du surcoût) : il est copié, import réécrit, vers functions/partage/achats-negociations.js', () => {
    const texte = readFileSync(new URL('../js/modules/achatscommun/negociations.js', import.meta.url), 'utf8');
    assert.deepEqual(importsDuFichier(texte), ['./calcul-surcout.js']);
    assert.match(SCRIPT_PREPARER, /\['negociations\.js', 'achats-negociations\.js'\]/);
    const donnees = readFileSync(new URL('../js/modules/achatscommun/negociations-donnees.js', import.meta.url), 'utf8');
    assert.doesNotMatch(donnees, /^import /m, 'les lecteurs chargent la couche d’accès à la demande');
  });

  test('NG-C3b (137, NA-19) cout-hausses-mots.js n’importe rien ; il est copié vers functions/partage/achats-cout-hausses-mots.js', () => {
    assert.deepEqual(importsDuFichier(readFileSync(new URL('../js/modules/achatscommun/cout-hausses-mots.js', import.meta.url), 'utf8')), []);
    assert.match(SCRIPT_PREPARER, /\['cout-hausses-mots\.js', 'achats-cout-hausses-mots\.js'\]/);
  });
});

describe('048 : les lecteurs de données (faux client)', () => {
  const appels = [];
  const client = (reponses = {}, erreurs = {}) => ({
    lire: async (vue, options) => { appels.push({ vue, options }); if (erreurs[vue]) throw erreurs[vue]; return reponses[vue] ?? { lignes: [], tronque: false }; },
    compter: async (vue, colonne) => { appels.push({ vue, colonne }); if (erreurs[vue]) throw erreurs[vue]; return reponses[vue] ?? 0; },
  });
  const absente = Object.assign(new Error('absente'), { statut: 404 });

  test('NG-C4 les 4 vues : noms et colonnes nommées ; toutes lisibles par l’écran (LECTURES_NAVIGATEUR), deux par l’assistant', () => {
    assert.deepEqual([VUE_NEGOCIATIONS, VUE_NEGOCIATIONS_TOTAUX, VUE_NEGOCIATIONS_A_TRAITER, VUE_RESULTATS_DECISIONS],
      ['v_negociations', 'v_negociations_totaux', 'v_negociations_a_traiter', 'v_resultats_decisions']);
    for (const v of [VUE_NEGOCIATIONS, VUE_NEGOCIATIONS_TOTAUX, VUE_NEGOCIATIONS_A_TRAITER, VUE_RESULTATS_DECISIONS]) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(LECTURES_ASSISTANT.includes(VUE_NEGOCIATIONS) && LECTURES_ASSISTANT.includes(VUE_NEGOCIATIONS_TOTAUX));
    for (const liste of [COLONNES_NEGOCIATIONS, COLONNES_NEGOCIATIONS_TOTAUX, COLONNES_RESULTATS_DECISIONS]) assert.equal(new Set(liste).size, liste.length);
    assert.ok(!COLONNES_NEGOCIATIONS.includes('*'));
    assert.equal(COLONNES_NEGOCIATIONS.length, 38);
  });

  test('NG-C5 lireNegociations : colonnes nommées, tri, filtres « in » ; un filtre vide donne une liste vide sans rien lire ; vue absente : vide ; panne : erreur', async () => {
    appels.length = 0;
    const lignes = [{ decision_id: 'd1' }];
    assert.deepEqual(await lireNegociations({}, client({ v_negociations: { lignes, tronque: false } })), lignes);
    assert.deepEqual(appels[0].options.tri, ['decision_id']);
    assert.deepEqual(appels[0].options.colonnes, [...COLONNES_NEGOCIATIONS]);
    assert.equal(appels[0].options.filtres, undefined);
    appels.length = 0;
    await lireNegociations({ fournisseurs: ['f1', 'f1', ' '], articles: ['a1'] }, client());
    assert.deepEqual(appels[0].options.filtres, [['fournisseur_id', 'in', ['f1']], ['article_fournisseur_id', 'in', ['a1']]]);
    appels.length = 0;
    assert.deepEqual(await lireNegociations({ fournisseurs: [] }, client()), []);
    assert.equal(appels.length, 0);
    assert.deepEqual(await lireNegociations({}, client({}, { v_negociations: absente })), []);
    assert.deepEqual(await lireNegociations({}, client({}, { v_negociations: Object.assign(new Error('x'), { codeServeur: 'relation_inconnue' }) })), []);
    await assert.rejects(lireNegociations({}, client({}, { v_negociations: Object.assign(new Error('panne'), { statut: 500 }) })), /panne/);
    await assert.rejects(lireNegociations({}, client({ v_negociations: { lignes: [], tronque: true } })), /incomplète/);
  });

  test('NG-C6 totaux, compteur et historique', async () => {
    const lignes = [{ total: true, nb_a_negocier: 1 }, { total: false, fournisseur_id: 'f1', nb_a_negocier: 1 }, { total: false, fournisseur_id: null }];
    const t = await lireTotauxNegociations(client({ v_negociations_totaux: { lignes, tronque: false } }));
    assert.deepEqual([t.espace.nb_a_negocier, [...t.parFournisseur.keys()]], [1, ['f1']]);
    assert.deepEqual(await lireTotauxNegociations(client({}, { v_negociations_totaux: absente })), { espace: null, parFournisseur: new Map() });
    assert.equal(await compterNegociations(client({ v_negociations_a_traiter: 4 })), 4);
    assert.equal(await compterNegociations(client({}, { v_negociations_a_traiter: absente })), null, 'jamais un faux 0');
    await assert.rejects(compterNegociations(client({}, { v_negociations_a_traiter: Object.assign(new Error('panne'), { statut: 503 }) })), /panne/);
    appels.length = 0;
    assert.deepEqual(await lireResultatsDecisions([], client()), []);
    assert.equal(appels.length, 0);
    await lireResultatsDecisions(['d1', 'd1'], client());
    assert.deepEqual(appels[0].options.filtres, [['decision_id', 'in', ['d1']]]);
    assert.deepEqual(appels[0].options.tri, ['decision_id', 'saisi_le', 'id']);
    assert.equal(vueAbsente(absente) && vueAbsente({ codeServeur: 'lecture_refusee' }) && !vueAbsente({ statut: 500 }) && !vueAbsente(null), true);
  });
});
