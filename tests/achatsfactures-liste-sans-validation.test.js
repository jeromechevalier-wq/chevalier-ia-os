// « Plus de validation », PR B3 (23/12/2026) : la liste des factures quand l'interrupteur de l'espace est ALLUMÉ, et la preuve qu'éteint rien ne change (mots, lectures, chiffre du menu). FS-24.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poserComptage, poserAvancement, estEnCours, dateDecision, filtrer, trier, pastillesFiltres, CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import { MOTS_LISTE_SANS_VALIDATION as MOTS } from '../js/modules/achatscommun/mots-sans-validation.js';
import { phraseFactures, filtresAjoutesEnListe, texteCriteres, vueParId, bulleChantier, bulleDecision, BULLES_CASES } from '../js/modules/achatsfactures/vues.js';
import { compterAExaminer } from '../js/modules/achatsfactures/compteur-menu.js';
import { creerDonnees } from '../js/modules/achatsfactures/donnees.js';
import { facturesCsv, ENTETES_FACTURES } from '../js/modules/achatsfactures/export-csv.js';
import { pastilleSansValidation, phraseControlesDAbordListe } from '../js/modules/achatsfactures/liste-sans-validation.js';
import { PHRASES_PAS_ENCORE } from '../js/modules/achatsfactures/pastilles.js';
import { ETATS_FACTURE, bulleRejetee, lireInterrupteur, oublierInterrupteur } from '../js/modules/achatscommun/sans-validation.js';

const F = (id, statut, plus = {}) => ({ id, statut, numero: `F-${id}`, fournisseur: 'Fournisseur A', date_facture: '2026-11-20', montant_ttc: 100, date_decision: null, decide_par: null, ...plus });
const FACTURES = [F('1', 'a_valider'), F('2', 'acceptee', { date_decision: '2026-12-20T09:00:00Z', decide_par: 'personne@exemple.fr' }), F('3', 'refusee', { date_decision: '2026-12-10T09:00:00Z', decide_par: 'personne@exemple.fr' })];
const RANGEES = [{ facture_id: '1', comptee: false, comptee_le: null }, { facture_id: '2', comptee: true, comptee_le: '2026-12-01T09:00:00Z' }];
const date = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const FINIE = (id) => ({ facture_id: id, rangees: 1, chantiers_reste: 0, chantiers_montants: 1, chantiers_total_ht: '100.00', chantiers_fait_ht: '100.00', lignes: 1, categories_morceaux: 1, categories_reste: 0, categories_montants: 1, categories_total_ht: '100.00', categories_fait_ht: '100.00' });

test('FS-24 « Contrôles passés le » : la date où la facture compte pour la PREMIÈRE fois ; une rejetée et une facture pas encore passée n’en ont pas ; tri et filtre la suivent', () => {
  const on = poserComptage(FACTURES, RANGEES);
  assert.deepEqual(on.map(dateDecision), [null, '2026-12-01T09:00:00Z', null]);
  assert.deepEqual(FACTURES.map(dateDecision), [null, '2026-12-20T09:00:00Z', '2026-12-10T09:00:00Z'], 'éteint : la date de décision, comme avant');
  const c = { ...CRITERES_VIDES, decideeDu: '2026-12-01', decideeAu: '2026-12-05' };
  assert.deepEqual(filtrer(on, c).map((f) => f.id), ['2']);
  assert.deepEqual(filtrer(FACTURES, c), []);
  assert.deepEqual(trier(on, { critere: 'decision', sens: 'desc' }).map((f) => f.id), ['2', '1', '3']);
  assert.ok(FACTURES.every((f) => !('comptage' in f)), 'la liste reçue n’est pas modifiée');
});

test('FS-24 comptage illisible : « – ⓘ » qui le dit, jamais la date de décision à la place', () => {
  const on = poserComptage(FACTURES, null);
  assert.equal(dateDecision(on[1]), null);
  assert.match(bulleDecision(on[1], MOTS), /Impossible de savoir depuis quand/);
  assert.match(bulleDecision(on[0], MOTS), /pas encore passés/);
  assert.equal(bulleDecision(FACTURES[0]), BULLES_CASES.decision);
  // Sans les mots (interrupteur éteint, ou l'ancienne page) : jamais une phrase neuve au milieu des mots d'avant, même si la facture porte le comptage.
  assert.equal(bulleDecision(on[0]), BULLES_CASES.decision);
  assert.equal(bulleChantier(on[0]), BULLES_CASES.chantier);
  assert.equal(bulleChantier(FACTURES[0]), BULLES_CASES.chantier);
  assert.doesNotMatch(bulleChantier(on[0], MOTS), /accepter|valider/i);
});

test('FS-24 « Factures en cours » : une facture qui ne compte pas encore y reste même rangée à 100 % (allumé) ; éteint, elle en sort comme avant', () => {
  const posees = poserAvancement(FACTURES, FACTURES.map((f) => FINIE(f.id)));
  assert.deepEqual(posees.map(estEnCours), [false, false, false]);
  assert.deepEqual(poserComptage(posees, RANGEES).map(estEnCours), [true, false, false]);
});

test('FS-24 mots des filtres, de la phrase et des vues : « État », « Contrôles à passer » allumé ; éteint, mot pour mot ceux d’avant', () => {
  const c = { statuts: ['a_valider', 'refusee'], decideeDu: '2026-12-01', decideeAu: '2026-12-05', malgreAlerte: 'oui' };
  assert.deepEqual(filtresAjoutesEnListe(c).map((x) => x.texte), ['Statut = À valider', 'Statut = Rejetée', 'Décidée depuis le 01/12/2026', 'Décidée jusqu’au 05/12/2026', 'Comptée malgré une alerte']);
  assert.deepEqual(filtresAjoutesEnListe(c, { mots: MOTS }).map((x) => x.texte), ['État = Contrôles à passer', 'État = Rejetée', 'Contrôles passés depuis le 01/12/2026', 'Contrôles passés jusqu’au 05/12/2026', 'Passée malgré une alerte']);
  assert.deepEqual(filtresAjoutesEnListe(c, { mots: MOTS }).map((x) => [x.cle, x.valeur]), filtresAjoutesEnListe(c).map((x) => [x.cle, x.valeur]), 'mêmes clés : les adresses et les vues enregistrées restent valables');
  assert.equal(pastillesFiltres({ ...CRITERES_VIDES, statuts: ['a_valider'] }, date)[0].libelle, 'Statut : À valider');
  assert.equal(texteCriteres({ statuts: ['a_valider'] }), 'Statut = À valider');
  assert.equal(texteCriteres({ statuts: ['a_valider'] }, { mots: MOTS }), 'État = Contrôles à passer');
  const phrase = (allume) => JSON.stringify(phraseFactures({ vue: vueParId('toutes'), affichees: FACTURES, lignesVue: 3, tri: { critere: 'decision', sens: 'desc' }, filtresAjoutes: CRITERES_VIDES, recherche: '', complete: true, baseVide: false, mots: allume ? MOTS : null }));
  assert.match(phrase(false), /Décidée le/);
  assert.match(phrase(true), /Contrôles passés le/);
  assert.doesNotMatch(phrase(true), /Décidée|valider/);
  assert.deepEqual(Object.values(ETATS_FACTURE), ['Contrôles à passer', 'Contrôles passés', 'Rejetée']);
});

test('FS-24 colonne « Contrôles » : coche verte pour une facture qui compte, tiret pour une rejetée, sa pastille pour les autres ; « – ⓘ » de Chantiers : la phrase de la fiche', () => {
  assert.equal(pastilleSansValidation(FACTURES[1], { niveau: 'neutre' }).niveau, 'ok');
  assert.equal(pastilleSansValidation(FACTURES[2], { niveau: 'neutre' }).niveau, 'neutre');
  const p = { niveau: 'danger', points: [{}, {}] };
  assert.equal(pastilleSansValidation(FACTURES[0], p), p);
  assert.equal(phraseControlesDAbordListe(p), PHRASES_PAS_ENCORE.points(2));
  assert.equal(phraseControlesDAbordListe({ niveau: 'neutre', nonFacture: true }), PHRASES_PAS_ENCORE.non_facture);
  assert.equal(phraseControlesDAbordListe({ niveau: 'neutre', nonFait: 'pas_lue' }), PHRASES_PAS_ENCORE.pas_lue);
  assert.equal(phraseControlesDAbordListe(undefined), PHRASES_PAS_ENCORE.controle_non_fait, 'pastille inconnue : jamais « tout est bon »');
  assert.match(phraseControlesDAbordListe({ niveau: 'ok' }), /agence/);
});

test('FS-24 étiquette « Rejetée » : la bulle dit quand et par qui ; sans date, pas de bulle', () => {
  assert.equal(bulleRejetee(FACTURES[2], date), 'Rejetée le 10/12/2026 par personne@exemple.fr');
  assert.equal(bulleRejetee({ statut: 'refusee', date_decision: null }, date), null);
  assert.equal(bulleRejetee(FACTURES[1], date), null);
});

test('FS-24 export : mêmes colonnes et même ordre ; seuls les mots du statut et la date d’une facture qui compte changent', () => {
  const on = poserComptage(FACTURES, RANGEES);
  const l = (t) => t.split('\r\n').map((x) => x.split(';'));
  const [avant, apres] = [l(facturesCsv(FACTURES)), l(facturesCsv(on, { allume: true }))];
  assert.deepEqual(apres[0], avant[0]);
  const [st, da] = [ENTETES_FACTURES.indexOf('Statut'), ENTETES_FACTURES.indexOf('Date de décision')];
  assert.deepEqual(avant.slice(1, 4).map((x) => x[st]), ['À valider', 'Comptée', 'Rejetée']);
  assert.deepEqual(apres.slice(1, 4).map((x) => x[st]), ['Contrôles à passer', 'Contrôles passés', 'Rejetée']);
  assert.deepEqual(apres.slice(1, 4).map((x) => x[da]), ['', '01/12/2026', '10/12/2026']);
});

/** Une fausse base : `ouvertes` = ce que `assignations_ouvertes` rend ; `lectures` note les tables lues. */
function client({ avancement, factures, comptage = null, lectures = [] }) {
  return { lectures, lire: async (table) => {
    lectures.push(table);
    if (table === 'v_factures_avancement') return { lignes: avancement, tronque: false };
    if (table === 'factures') return { lignes: factures, tronque: false };
    if (table === 'v_factures_comptage') { if (comptage instanceof Error) throw comptage; return { lignes: comptage ?? [], tronque: false }; }
    throw Object.assign(new Error('absente'), { statut: 404 });
  } };
}
test('FS-24 chiffre du menu = la liste : la facture déjà rangée compte seulement si la base dit « assignations fermées » ; sans telle facture, aucune lecture de plus ; vue absente = avant ; panne = pas de chiffre', async () => {
  const factures = [{ id: '1', statut: 'a_valider' }, { id: '2', statut: 'acceptee' }];
  const finies = factures.map((f) => FINIE(f.id));
  assert.equal(await compterAExaminer(client({ avancement: finies, factures, comptage: [{ facture_id: '1', assignations_ouvertes: true }] })), 0, 'éteint');
  assert.equal(await compterAExaminer(client({ avancement: finies, factures, comptage: [{ facture_id: '1', assignations_ouvertes: false }] })), 1, 'allumé');
  assert.equal(await compterAExaminer(client({ avancement: finies, factures, comptage: Object.assign(new Error('x'), { statut: 404 }) })), 0);
  await assert.rejects(compterAExaminer(client({ avancement: finies, factures, comptage: Object.assign(new Error('x'), { statut: 503 }) })));
  const c = client({ avancement: [FINIE('2')], factures });
  assert.equal(await compterAExaminer(c), 1);
  assert.equal(c.lectures.includes('v_factures_comptage'), false);
});

test('FS-24 interrupteur éteint : la liste ne lit PAS le comptage et les factures ont exactement la forme d’avant ; allumé, il est lu une fois', async () => {
  const lireListe = async (options) => {
    const lectures = [];
    const c = { lire: async (table, o) => { lectures.push(table);
      if (table === 'factures') return { lignes: o.colonnes.includes('extraction') ? [] : FACTURES, tronque: false };
      if (table === 'v_factures_comptage') return { lignes: RANGEES, tronque: false };
      return { lignes: [], tronque: false }; }, appeler: async () => ({}), action: async () => ({}) };
    const r = await creerDonnees({ client: c, actions: {} }).chargerFactures(options);
    return { r, lectures: lectures.filter((t) => t === 'v_factures_comptage').length };
  };
  const sans = await lireListe();
  const eteint = await lireListe({ interrupteur: Promise.resolve({ allume: false, panne: false }) });
  assert.deepEqual(eteint, sans);
  assert.equal(eteint.lectures, 0);
  assert.equal(eteint.r.allume, false);
  assert.ok(eteint.r.liste.every((f) => !('comptage' in f) && !('controlesDAbord' in f)));
  const allume = await lireListe({ interrupteur: Promise.resolve({ allume: true }) });
  assert.equal(allume.lectures, 1);
  assert.deepEqual(allume.r.liste.map((f) => f.controlesDAbord), [true, false, false]);
});

test('Lecture de l’interrupteur : porte ancienne = éteint ; panne = éteint et dite, jamais gardée ; « oui » gardé pour les écrans suivants', async () => {
  oublierInterrupteur();
  let n = 0;
  const c = (reponse) => ({ cleBase: () => 'base-exemple', action: async () => { n += 1; if (reponse instanceof Error) throw reponse; return reponse; } });
  assert.deepEqual(await lireInterrupteur(c(Object.assign(new Error('x'), { statut: 404 }))), { allume: false, panne: false });
  oublierInterrupteur();
  assert.deepEqual(await lireInterrupteur(c(Object.assign(new Error('x'), { statut: 503 }))), { allume: false, panne: true });
  n = 0;
  assert.deepEqual(await lireInterrupteur(c({ ok: true, allume: true })), { allume: true, panne: false });
  assert.deepEqual(await lireInterrupteur(c({ ok: true, allume: true })), { allume: true, panne: false });
  assert.equal(n, 1);
  oublierInterrupteur();
});

test('AGV-1 « Agence à valider » : contrôles verts mais facture pas comptée ; tri avec ce qui reste à faire, filtre inchangé, export sans colonne « Contrôles »', () => {
  const verte = { niveau: 'ok', rouge: false, texte: 'Contrôles automatiques : tout va bien' };
  const p = pastilleSansValidation(FACTURES[0], verte);
  assert.deepEqual([p.agenceAValider, p.mots, p.niveau], [true, 'Agence à valider', 'ok'], 'les contrôles restent passés');
  assert.match(p.texte, /valide l’agence/);
  assert.match(phraseControlesDAbordListe(p), /agence/, 'la colonne « Chantier » garde sa phrase');
  assert.equal(pastilleSansValidation(FACTURES[1], verte).agenceAValider, undefined, 'une facture qui compte : la coche');
  assert.equal(pastilleSansValidation(FACTURES[2], verte).agenceAValider, undefined, 'une rejetée : le tiret');
  for (const autre of [{ niveau: 'danger', points: [{}] }, { niveau: 'neutre', nonFait: 'pas_lue' }, undefined]) assert.equal(pastilleSansValidation(FACTURES[0], autre), autre);
  const pastilles = { compte: { niveau: 'ok' }, agence: p, gris: { niveau: 'neutre' }, orange: { niveau: 'danger', rouge: false, points: [{}] }, rouge: { niveau: 'danger', rouge: true, points: [{}] } };
  const liste = Object.keys(pastilles).map((id) => F(id, 'a_valider'));
  assert.deepEqual(trier(liste, { critere: 'controles', sens: 'asc' }, { pastilles }).map((f) => f.id), ['rouge', 'orange', 'agence', 'gris', 'compte']);
  assert.deepEqual(filtrer(liste, { ...CRITERES_VIDES, controles: 'non' }, { pastilles }).map((f) => f.id), ['compte', 'agence', 'gris']);
  assert.equal(ENTETES_FACTURES.includes('Contrôles'), false);
});
