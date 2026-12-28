// 043 (idée 13, proposition A) : les hausses de prix par l'assistant. lister_hausses_achat lit v_hausses_etat (calculée par la base) et le nom des articles ;
// decider_hausse_achat passe par le service des Achats (la même porte que l'écran), avec la date et le prix VUS. Sans la vue (043 pas installée) : aucune erreur.
// Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { lister_hausses_achat, decider_hausse_achat, accepter_hausses_achat, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { COLONNES_HAUSSES, MESSAGE_HAUSSES_ABSENTES, COLONNES_HAUSSES_CARTES, COLONNES_HAUSSES_AVANT, COLONNES_HAUSSES_A_VERIFIER } from '../functions/src/base/assistant-achats.js';
import { COLONNES_CALCUL_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { service, fausseBase, donneesDeBase, EMAIL, id, FO1 } from './_achats-essai.js';

const A1 = id(601), A2 = id(602), A3 = id(603), DEC = id(701);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const ligne = (article, x) => ({ article_fournisseur_id: article, nb_dates: 2, date_premier: '2026-01-10', date_dernier: '2026-11-20', prix_premier: 20, prix_dernier: 26, variation_pct: 0.3,
  article_reference_id: null, coefficient: null, en_hausse: true, a_traiter: true, decision_id: null, decision: null, prix_decision: null, date_prix_decision: null,
  reference_decision: null, coefficient_decision: null, decide_par: null, decide_le: null, ...x });
function avecHausses(etat) {
  const d = donneesDeBase();
  d.v_hausses_etat = etat;
  d.articles_fournisseur = [{ id: A1, designation: 'Rail 3 m', reference: 'R3', unite: 'u', fournisseur_id: FO1 }, { id: A2, designation: 'Vis', reference: 'V5', unite: 'boîte', fournisseur_id: FO1 }];
  return fausseBase({ donnees: d, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'] } });
}

describe('043 : les hausses de prix par l’assistant', () => {
  test('H-M1 lister : les articles à décider par défaut, avec fournisseur, désignation, prix et dates ; « À négocier » seulement si la décision est en cours', async () => {
    const base = avecHausses([ligne(A1, {}), ligne(A2, { a_traiter: false, decision: 'a_negocier', prix_decision: 26, date_prix_decision: '2026-11-20', decide_par: 'achats@exemple.test' }), ligne(A3, { en_hausse: false, a_traiter: false })]);
    const { s } = service({ base });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.deepEqual(r.hausses.map((h) => h.articleFournisseurId), [A1]);
    const h = r.hausses[0];
    assert.equal(h.designation, 'Rail 3 m');
    assert.equal(h.fournisseur !== null, true);
    assert.deepEqual([h.dateDernier, h.prixDernier, h.prixPremier, h.variationPct, h.aTraiter, h.decision], ['2026-11-20', 26, 20, 0.3, true, null]);
    const n = await lister_hausses_achat.executer(contexte(s, { filtre: 'a_negocier' }));
    assert.deepEqual(n.hausses.map((x) => [x.articleFournisseurId, x.decision, x.decidePar]), [[A2, 'a_negocier', 'achats@exemple.test']]);
    const toutes = await lister_hausses_achat.executer(contexte(s, { filtre: 'toutes' }));
    assert.deepEqual(toutes.hausses.map((x) => x.articleFournisseurId).sort(), [A1, A2].sort(), 'jamais un article qui n’est pas en hausse');
    assert.ok(!base.tablesLues().includes('decisions_hausses'), 'la table des décisions n’est jamais lue en direct');
  });

  test('H-M5 044 : la période lue dans v_reglages_achats (message et periodeMois) ; le surcoût et les volumes de v_hausses_cartes ; sans ces vues : 12 mois, rien en plus', async () => {
    // Sans 044 : la base calcule encore sur 12 mois.
    const { s: s0, base: b0 } = service({ base: avecHausses([ligne(A1, {})]) });
    const r0 = await lister_hausses_achat.executer(contexte(s0, {}));
    assert.equal(r0.periodeMois, 12);
    assert.equal(r0.message, '1 article(s) en hausse sur 12 mois pour ce filtre.');
    assert.equal(Object.hasOwn(r0.hausses[0], 'surcoutAn'), false);
    assert.ok(!b0.tablesLues().includes('v_hausses_cartes') && !b0.tablesLues().includes('v_reglages_achats'));
    // Avec 044 : 24 mois ; A1 plus cher que le moins cher de son groupe (100 € contre 110 €, 50 unités sur 24 mois : 250 € par an).
    const d = donneesDeBase();
    d.v_hausses_etat = [ligne(A1, {})];
    d.articles_fournisseur = [{ id: A1, designation: 'Rail 3 m', reference: 'R3', unite: 'u', fournisseur_id: FO1 }];
    d.v_reglages_achats = [{ periode_mois: 24 }];
    d.v_hausses_cartes = [{ article_fournisseur_id: A1, quantite_periode: 50, montant_periode: 5250, nb_achats_periode: 2, fournisseur_moins_cher: 'Fournisseur B',
      prix_moins_cher: 100, date_moins_cher: '2026-10-01', ecart_moins_cher_pct: 10, surcout_an: 250 }];
    const base = fausseBase({ donnees: d, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'],
      v_reglages_achats: ['periode_mois'], v_hausses_cartes: [...COLONNES_HAUSSES_CARTES] } });
    const { s } = service({ base });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.equal(r.periodeMois, 24);
    assert.equal(r.message, '1 article(s) en hausse sur 24 mois pour ce filtre.');
    const h = r.hausses[0];
    assert.deepEqual([h.quantitePeriode, h.montantPeriode, h.nbAchatsPeriode, h.fournisseurMoinsCher, h.prixMoinsCher, h.dateMoinsCher, h.ecartMoinsCherPct, h.surcoutAn],
      [50, 5250, 2, 'Fournisseur B', 100, '2026-10-01', 10, 250]);
    assert.match(lister_hausses_achat.description, /24 mois par défaut/);
    assert.doesNotMatch(lister_hausses_achat.description, /sur 12 mois/);
  });

  test('131 prixAvant et dateAvant (v_hausses_passage) : d\u2019où vient la hausse ; sans la vue (131 pas installée) : la réponse d\u2019avant, sans erreur', async () => {
    const d = donneesDeBase();
    d.v_hausses_etat = [ligne(A1, { prix_dernier: 0.46, date_dernier: '2026-09-30' })];
    d.articles_fournisseur = [{ id: A1, designation: 'Rail 3 m', reference: 'R3', unite: 'u', fournisseur_id: FO1 }];
    d.v_hausses_passage = [{ article_fournisseur_id: A1, date_avant: '2026-07-31', prix_avant: 0.38 }];
    const base = fausseBase({ donnees: d, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'], v_hausses_passage: [...COLONNES_HAUSSES_AVANT] } });
    const { s } = service({ base });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.deepEqual([r.hausses[0].dateAvant, r.hausses[0].prixAvant, r.hausses[0].prixDernier], ['2026-07-31', 0.38, 0.46]);
    assert.match(lister_hausses_achat.description, /prixAvant/); assert.doesNotMatch(lister_hausses_achat.description, /0,05 %/);
    const { s: s0 } = service({ base: avecHausses([ligne(A1, {})]) });
    const r0 = await lister_hausses_achat.executer(contexte(s0, {}));
    assert.equal(Object.hasOwn(r0.hausses[0], 'prixAvant'), false);
  });

  test('H-M2 lister sans la vue (043 pas installée) : aucune ligne, une phrase, aucune erreur', async () => {
    const { s, base } = service({ base: fausseBase() });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.deepEqual([r.hausses, r.total, r.message], [[], 0, MESSAGE_HAUSSES_ABSENTES]);
    assert.ok(!base.tablesLues().includes('v_hausses_etat'));
  });

  test('H-M3 décider : une seule fonction de la base, par la porte, qui = la personne, avec la date et le prix VUS ; rend decisionId', async () => {
    const base = avecHausses([ligne(A1, {})]);
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (sql.includes('"decider_hausse"') ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: DEC }] }) : lire(sql, v)) }; };
    const { s } = service({ base });
    const r = await decider_hausse_achat.executer(contexte(s, { articleFournisseurId: A1, decision: 'acceptee', dateDernier: '2026-11-20', prixDernier: 26 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, articleFournisseurId: A1, decision: 'acceptee', decisionId: DEC });
    const appels = base.journal.filter((j) => j.sql.includes('"decider_hausse"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0].valeurs, [A1, 'acceptee', '2026-11-20', 26, EMAIL]);
  });

  test('29 assistant : la liste donne la négociation ouverte ; accepter sans l’avoir montrée est refusé, avec elle (negociationVue) la base est appelée ; même chose par lot', async () => {
    const NEG = id(801);
    const d = [ligne(A1, { decision_id: NEG, decision: 'a_negocier', prix_decision: 24, date_prix_decision: '2026-10-01' })];
    const base = avecHausses(d);
    base.donnees.decisions_hausses = [{ id: NEG, article_fournisseur_id: A1, decision: 'a_negocier', archive_le: null }];
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (/"(decider_hausse|accepter_hausses)"/.test(sql) ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: sql.includes('"accepter_hausses"') ? { decision_ids: [DEC], nb: 1 } : DEC }] }) : lire(sql, v)) }; };
    const { s } = service({ base });
    const appels = () => base.journal.filter((j) => /"(decider_hausse|accepter_hausses)"/.test(j.sql)).length;
    assert.equal((await lister_hausses_achat.executer(contexte(s, {}))).hausses[0].negociationId, NEG);
    const vu = { articleFournisseurId: A1, dateDernier: '2026-11-20', prixDernier: 26 };
    await assert.rejects(decider_hausse_achat.executer(contexte(s, { ...vu, decision: 'acceptee' })), (e) => e.code === 'negociation_ouverte' && /négociation a été ouverte/.test(e.message));
    await assert.rejects(accepter_hausses_achat.executer(contexte(s, { hausses: [vu] })), (e) => e.code === 'negociation_ouverte' && e.message.includes(A1));
    assert.equal(appels(), 0);
    assert.equal((await decider_hausse_achat.executer(contexte(s, { ...vu, decision: 'acceptee', negociationVue: NEG }))).decisionId, DEC);
    assert.equal((await accepter_hausses_achat.executer(contexte(s, { hausses: [{ ...vu, negociationVue: NEG }] }))).nb, 1);
    assert.equal(appels(), 2);
    assert.ok(z.strictObject(decider_hausse_achat.schema).safeParse({ ...vu, decision: 'acceptee', negociationVue: NEG }).success);
    assert.match(decider_hausse_achat.description, /negociationVue/);
    assert.match(accepter_hausses_achat.description, /negociationVue/);
  });

  test('H-M4 les outils : lecture pour tous les profils de lecture, décision pour les profils d’écriture ; schéma strict (décision fermée, date AAAA-MM-JJ, prix positif)', () => {
    assert.deepEqual(lister_hausses_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(decider_hausse_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(decider_hausse_achat.stricte, true);
    const schema = z.strictObject(decider_hausse_achat.schema);
    const bon = { articleFournisseurId: A1, decision: 'a_negocier', dateDernier: '2026-11-20', prixDernier: 26 };
    assert.equal(schema.safeParse(bon).success, true);
    for (const mauvais of [{ ...bon, decision: 'refusee' }, { ...bon, dateDernier: '20/11/2026' }, { ...bon, prixDernier: 0 }, { ...bon, qui: 'pirate@exemple.test' }, { ...bon, articleFournisseurId: '1 or 1=1' }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    }
    assert.match(decider_hausse_achat.description, /accord/);
    assert.equal(z.strictObject(lister_hausses_achat.schema).safeParse({ filtre: 'toutes', limite: 101 }).success, false);
  });
  test('C8-14 « changer_fournisseur » n\'est plus proposé à l\'assistant (retiré à la demande de Jérôme le 30/11/2026) : ni en décision, ni en filtre, ni dans les descriptions', () => {
    const decision = z.object(decider_hausse_achat.schema).shape.decision;
    assert.equal(decision.safeParse('changer_fournisseur').success, false);
    assert.equal(decision.safeParse('a_negocier').success, true);
    assert.equal(z.object(lister_hausses_achat.schema).shape.filtre.safeParse('changer_fournisseur').success, false);
    assert.doesNotMatch(decider_hausse_achat.description + lister_hausses_achat.description, /changer_fournisseur|Changer de fournisseur/);
  });

  // 047 (C12) : les deux montants et leurs étapes, les mêmes que la bulle « ⓘ voir le calcul » de l'écran (exemple du dessin validé, diapo 2).
  const NB = ' ', MI = ' ';
  const calculBleu = (x = {}) => ({ article_fournisseur_id: A1, article_reference_id: id(900), fournisseur_id: FO1, fournisseur: 'Bleu', quantite_periode: '150', montant_periode: '15000',
    nb_achats_periode: 3, periode_mois: 24, mois_couverts: '9', article_moins_cher_id: A2, fournisseur_moins_cher: 'Vert', prix_dernier: '100', date_dernier: '2026-11-20',
    prix_moins_cher: '90', date_moins_cher: '2026-11-10', ecart_unitaire: '10', surcout_periode: '1500', surcout_an: '2000', prix_moyen: '100', article_moins_cher_moyen_id: A2,
    fournisseur_moins_cher_moyen: 'Vert', montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '100', prix_moyen_moins_cher: '94', ecart_unitaire_moyen: '6',
    surcout_periode_moyen: '900', surcout_an_moyen: '1200', unite: 'u', ...x });
  function avecCalcul(calculs, hausse = {}, { uniteArticle = 'u', panne = null } = {}) {
    const d = donneesDeBase();
    d.v_hausses_etat = [ligne(A1, hausse)];
    d.articles_fournisseur = [{ id: A1, designation: 'Bloc béton 20', reference: 'B20', unite: uniteArticle, fournisseur_id: FO1 }];
    d.v_hausses_calcul_surcout = calculs;
    return fausseBase({ donnees: d, panne, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'],
      v_hausses_calcul_surcout: [...COLONNES_CALCUL_SURCOUT] } });
  }
  // Intl (fr-FR) sépare les milliers par une espace fine insécable : « 1 500 € » s'écrit ici 1<MI>500<NB>€.
  const fr = (t) => t.replaceAll('_', MI).replaceAll(' €', `${NB}€`).replaceAll('≈ ', `≈${NB}`);

  test('CS-12 deux montants et calculSurcout = la diapo 2 (mêmes mots, mêmes arrondis que l’écran) ; un montant absent : sa raison', async () => {
    const { s, base } = service({ base: avecCalcul([calculBleu()]) });
    const h = (await lister_hausses_achat.executer(contexte(s, {}))).hausses[0];
    assert.ok(base.tablesLues().includes('v_hausses_calcul_surcout'));
    assert.ok(!base.tablesLues().includes('v_hausses_surcout_lignes'), 'l’assistant lit les chiffres, jamais les achats ligne par ligne');
    assert.deepEqual([h.surcoutAn, h.surcoutAnMoyen, h.ecartUnitaire, h.ecartUnitaireMoyen, h.moisCouverts, h.fournisseurMoinsCherMoyen], [undefined, 1200, 10, 6, 9, 'Vert']);
    assert.equal(Object.hasOwn(h, 'raisonSurcoutAn') || Object.hasOwn(h, 'raisonSurcoutAnMoyen'), false);
    assert.equal(h.calculSurcout.titre, 'Comment on arrive à ces deux montants');
    assert.deepEqual(h.calculSurcout.blocs, [
      { titre: fr('Au dernier prix : ≈ 2_000 €'), etapes: [
        fr('Écart : 100 € (dernier prix chez Bleu) − 90 € (dernier prix chez Vert) = 10 € par unité'),
        fr('150 unités sur 9 mois × 10 € = 1_500 €'),
        fr('Ramené à un an : 1_500 € × 12 ÷ 9 = 2_000 €')] },
      { titre: fr('Au prix moyen sur 9 mois : ≈ 1_200 €'), etapes: [
        fr('Prix moyen = total payé ÷ quantité. Bleu : 15_000 € ÷ 150 = 100 €. Vert : 9_400 € ÷ 100 = 94 €'),
        fr('Écart : 100 € − 94 € = 6 € par unité'),
        fr('150 unités × 6 € = 900 €, ramené à un an : 900 € × 12 ÷ 9 = 1_200 €')] },
    ]);
    assert.match(h.calculSurcout.phrase, /Ici, le moins cher a baissé récemment\. 9 mois = depuis le premier achat\.$/);
    // Plus cher au prix moyen seulement (même dernier prix que le moins cher) : (a) dit sa raison, (b) garde ses étapes.
    const egal = calculBleu({ ecart_unitaire: null, surcout_periode: null, surcout_an: null });
    const { s: s2 } = service({ base: avecCalcul([egal]) });
    const v = (await lister_hausses_achat.executer(contexte(s2, {}))).hausses[0];
    assert.deepEqual([v.surcoutAnMoyen, v.ecartUnitaire, v.raisonSurcoutAn, Object.hasOwn(v, 'raisonSurcoutAnMoyen')], [1200, null, '0 € (au prix du moins cher)', false]);
    assert.deepEqual(v.calculSurcout.blocs.map((b) => [b.titre, b.etapes.length]), [['Au dernier prix : 0 € (au prix du moins cher)', 1], [fr('Au prix moyen sur 9 mois : ≈ 1_200 €'), 3]]);
    // Le moins cher (absent de la vue, qui ne garde que les articles plus chers) : « 0 € (le moins cher) » pour les deux, pas d'étapes.
    const { s: s3 } = service({ base: avecCalcul([], { article_reference_id: id(900), coefficient: 1 }) });
    const x = (await lister_hausses_achat.executer(contexte(s3, {}))).hausses[0];
    assert.deepEqual([x.surcoutAnMoyen, x.raisonSurcoutAn, x.raisonSurcoutAnMoyen, Object.hasOwn(x, 'calculSurcout')], [null, '0 € (le moins cher)', '0 € (le moins cher)', false]);
    // Rapproché mais sans coefficient (lien pas encore utilisable) : rien en plus, comme hors groupe.
    const { s: s5 } = service({ base: avecCalcul([], { article_reference_id: id(900), coefficient: null }) });
    const z = (await lister_hausses_achat.executer(contexte(s5, {}))).hausses[0];
    assert.equal(Object.hasOwn(z, 'raisonSurcoutAn') || Object.hasOwn(z, 'raisonSurcoutAnMoyen'), false);
    // Hors groupe (pas rapproché) : rien à comparer, rien en plus (comme aujourd'hui).
    const { s: s4 } = service({ base: avecCalcul([]) });
    const y = (await lister_hausses_achat.executer(contexte(s4, {}))).hausses[0];
    assert.equal(Object.hasOwn(y, 'raisonSurcoutAn') || Object.hasOwn(y, 'raisonSurcoutAnMoyen') || Object.hasOwn(y, 'surcoutAnMoyen'), false);
    assert.match(lister_hausses_achat.description, /surcoutAnMoyen/);
    assert.match(lister_hausses_achat.description, /dernier prix d'abord/);
    assert.match(lister_hausses_achat.description, /TELLES QUELLES/);
  });

  test('CS-12c l’unité des étapes est l’unité de référence lue dans la base (coefficient ≠ 1), pas celle de l’article sur la facture', async () => {
    // Article acheté en sacs de 25 kg (coefficient 25) : la base ramène tout au kg ; les étapes parlent en kg, jamais en sacs ni en « unités ».
    const kg = calculBleu({ unite: 'kg', quantite_periode: '3750', montant_periode: '15000', prix_dernier: '4', prix_moins_cher: '3.6', ecart_unitaire: '0.4',
      surcout_periode: '1500', surcout_an: '2000', prix_moyen: '4', montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '2500', prix_moyen_moins_cher: '3.76',
      ecart_unitaire_moyen: '0.24', surcout_periode_moyen: '900', surcout_an_moyen: '1200' });
    const { s } = service({ base: avecCalcul([kg], { article_reference_id: id(900), coefficient: 25 }, { uniteArticle: 'sac' }) });
    const h = (await lister_hausses_achat.executer(contexte(s, {}))).hausses[0];
    assert.equal(h.unite, 'sac', 'l’article garde son unité de facture');
    assert.equal(h.calculSurcout.blocs[0].etapes[0], fr('Écart : 4 € (dernier prix chez Bleu) − 3,60 € (dernier prix chez Vert) = 0,40 € par kg'));
    assert.equal(h.calculSurcout.blocs[0].etapes[1], fr('3_750 kg sur 9 mois × 0,40 € = 1_500 €'));
    assert.doesNotMatch(JSON.stringify(h.calculSurcout), /sac|unité/);
  });

  test('CS-12d la vue du calcul en panne (erreur ou délai) : la réponse d’aujourd’hui, plus « pas disponible pour l’instant » au prix moyen', async () => {
    const panne = (sql) => { if (sql.includes('v_hausses_calcul_surcout')) throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }); return null; };
    const { s } = service({ base: avecCalcul([calculBleu()], { article_reference_id: id(900), coefficient: 1 }, { panne }) });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.equal(r.hausses.length, 1);
    const h = r.hausses[0];
    assert.deepEqual([h.articleFournisseurId, h.prixDernier, h.raisonSurcoutAnMoyen], [A1, 26, 'pas disponible pour l’instant']);
    for (const cle of ['surcoutAnMoyen', 'calculSurcout', 'raisonSurcoutAn']) assert.equal(Object.hasOwn(h, cle), false, cle);
  });

  test('CS-12b base sans 047 : la réponse d’aujourd’hui, sans erreur et sans lire la vue', async () => {
    const { s, base } = service({ base: avecHausses([ligne(A1, {})]) });
    const h = (await lister_hausses_achat.executer(contexte(s, {}))).hausses[0];
    for (const cle of ['surcoutAnMoyen', 'ecartUnitaire', 'ecartUnitaireMoyen', 'moisCouverts', 'fournisseurMoinsCherMoyen', 'calculSurcout', 'raisonSurcoutAn', 'raisonSurcoutAnMoyen']) {
      assert.equal(Object.hasOwn(h, cle), false, cle);
    }
    assert.ok(!base.tablesLues().includes('v_hausses_calcul_surcout'));
  });
});

// Migration 229 : une hausse « à vérifier » (libellés sans rapport) : « à vérifier » à la place du pourcentage, aucun euro, pas comptée.
test('229-8 lister : « à vérifier » avec les deux libellés au lieu du pourcentage et des euros ; le total ne la compte pas', async () => {
  const d = donneesDeBase();
  d.v_hausses_etat = [ligne(A1, { variation_pct: 3979.7 }), ligne(A2, {})];
  d.articles_fournisseur = [{ id: A1, designation: 'Camion', reference: 'C1', unite: 'u', fournisseur_id: FO1 }, { id: A2, designation: 'Vis', reference: 'V5', unite: 'boîte', fournisseur_id: FO1 }];
  d.v_hausses_a_verifier = [{ article_fournisseur_id: A1, libelle_avant: 'Camion benne diesel', libelle_dernier: 'Remise en état après casse', facture_avant_id: id(801), facture_dernier_id: id(802) }];
  const base = fausseBase({ donnees: d, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'], v_hausses_a_verifier: [...COLONNES_HAUSSES_A_VERIFIER] } });
  const { s } = service({ base });
  const r = await lister_hausses_achat.executer(contexte(s, {}));
  const h = r.hausses.find((x) => x.articleFournisseurId === A1);
  assert.deepEqual([h.variation, h.libelleAvant, h.libelleDernier, h.aTraiter], ['à vérifier', 'Camion benne diesel', 'Remise en état après casse', false]);
  assert.ok(Object.keys(h).every((k) => !/variationPct|surcout|cout|enjeu|ecart/i.test(k)), Object.keys(h).join());
  assert.equal(r.total, 1);
  assert.match(r.message, /^1 article\(s\) en hausse .* 1 à vérifier/);
});
