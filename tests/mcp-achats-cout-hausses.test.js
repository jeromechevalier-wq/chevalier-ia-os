// Machine à calculer les hausses, PR 2b (22/12/2026) : le coût des hausses et la référence d'une négociation, par l'assistant. Critères NA-1 à NA-21 (NA-17 retiré ; NA-18 : base-porte.test.js
// et achats-carnets-hausses.test.js). L'assistant lit quatre vues de 137 (jamais les achats d'un carnet) et passe par les trois actions de 156, la même porte que l'écran.
// Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test ; exemples à 100 € ; aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import * as outils from '../functions/src/mcp/outils/achats.js';
import { COLONNES_HAUSSES, COLONNES_HAUSSES_CARTES, COLONNES_NEGOCIATIONS, COLONNES_DISCUSSIONS, lecteurAssistant } from '../functions/src/base/assistant-achats.js';
import { carnetNegociation, COLONNES_CARNETS, COLONNES_CARNETS_FOURNISSEURS, COLONNES_CARNETS_MOIS, COLONNES_CARNETS_NEGOCIATIONS, AIDE_SANS_CARNET, RAISON_RELECTURE } from '../functions/src/base/cout-hausses-assistant.js';
import { REFUS_NEGOCIATION, MESSAGE_NEGOCIATION_PAS_INSTALLEE } from '../functions/src/base/achats-base.js';
import { MOTS_COUT_HAUSSES, raisonCarnet, raisonNonComptes, raisonFournisseur, dateCourte } from '../js/modules/achatscommun/cout-hausses-mots.js';
import * as copieServeur from '../functions/partage/achats-cout-hausses-mots.js';
import { service, fausseBase, donneesDeBase, EMAIL, INTRUS, FONCTIONS, id, FO1, F1 } from './_achats-essai.js';

const { OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, lister_hausses_achat, cout_hausses_fournisseurs_achat, lister_negociations_achat, lire_article_interne_achat,
  decider_hausse_achat, regler_reference_negociation_achat, mettre_a_negocier_facture_achat } = outils;
const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');

const A1 = id(601), A2 = id(602), D1 = id(701), D2 = id(702), D3 = id(703), C1 = id(801), C2 = id(802), FO2 = id(302), FO3 = id(303), REF = id(900);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
/** Un contexte qui compte les écritures réservées dans le plafond du jeton. */
function compteur(s, args) { const c = { n: 0 }; return { c, ctx: contexte(s, args, { reserverEcriture: async () => { c.n += 1; } }) }; }

const FONCTIONS_156 = [
  { nom: 'suggerer_negociation', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_facture_id', 'p_date_reference', 'p_prix_tape', 'p_origine_tape'], modes: [], types: ['uuid', 'uuid', 'date', 'numeric', 'text'] },
  { nom: 'ouvrir_negociation', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_date_prix_vu', 'p_prix_vu', 'p_ligne_id', 'p_prix_facture_vu', 'p_facture_id', 'p_date_reference', 'p_prix_tape', 'p_origine_tape', 'p_qui', 'p_qui_id'], modes: [],
    types: ['uuid', 'date', 'numeric', 'uuid', 'numeric', 'uuid', 'date', 'numeric', 'text', 'text', 'uuid'] },
  { nom: 'regler_reference_negociation', ensemble: false, composite: false, vide: false, noms: ['p_decision_id', 'p_facture_id', 'p_date_reference', 'p_prix_tape', 'p_origine_tape', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'date', 'numeric', 'text', 'text', 'uuid'] },
];
const CARNETS_137 = { v_carnets_hausses: [...COLONNES_CARNETS, 'sorte'], v_carnets_hausses_fournisseurs: [...COLONNES_CARNETS_FOURNISSEURS], v_carnets_hausses_mois: [...COLONNES_CARNETS_MOIS],
  v_carnets_negociations: [...COLONNES_CARNETS_NEGOCIATIONS] };
const COLONNES = { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], v_hausses_cartes: [...COLONNES_HAUSSES_CARTES], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'],
  v_negociations: [...COLONNES_NEGOCIATIONS], v_discussions: [...COLONNES_DISCUSSIONS], articles_reference: ['id', 'nom', 'unite_reference', 'actif'],
  rapprochements_articles: ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'], lignes_facture: ['article_fournisseur_id', 'created_at'] };

const hausse = (article) => ({ article_fournisseur_id: article, date_premier: '2026-01-10', date_dernier: '2026-11-20', prix_premier: 100, prix_dernier: 104, variation_pct: 0.04, article_reference_id: null,
  coefficient: null, en_hausse: true, a_traiter: true, decision: null, prix_decision: null, date_prix_decision: null, decide_par: null, decide_le: null });
const carnet = (x = {}) => ({ carnet_id: C1, article_fournisseur_id: A1, sorte: 'annuel', date_depart: '2026-01-01', unite_normalisee: 'u', prix_reference: '100', reference_date: '2025-12-05', etat: 'calcule',
  total_euros: '220', pourcentage: '10', nb_achats: 3, nb_hors_unite: 0, ...x });
const carnetNeg = (x = {}) => ({ decision_id: D1, carnet_id: C1, etat: 'calcule', date_reference: '2026-06-12', date_arret: null, unite_normalisee: 'u', prix_reference: '9.01', origine_reference: 'achat', reference_date: '2026-05-05',
  total_euros: '81', pourcentage: '3.22', nb_achats: 2, nb_hors_unite: 0, facture_id: F1, facture_reliee_par: 'personne', ...x });

/** Une base d'essai : `carnets: false` = sans 137 ; `porte: false` = sans 156 ; `actions` : { fonction: valeur rendue | (valeurs) => valeur (ou lève) }. */
function base({ donnees = {}, enPlus = {}, carnets = true, porte = true, actions = {}, panne = null } = {}) {
  const d = { ...donneesDeBase(), articles_fournisseur: [{ id: A1, designation: 'Tuile plate', reference: 'TP', unite: 'u', fournisseur_id: FO1 }, { id: A2, designation: 'Vis', reference: 'V5', unite: 'boîte', fournisseur_id: FO1 }], ...donnees };
  return fausseBase({ donnees: d, colonnesEnPlus: { ...COLONNES, ...(carnets ? CARNETS_137 : {}), ...enPlus }, fonctions: porte ? [...FONCTIONS, ...FONCTIONS_156] : FONCTIONS,
    panne: (sql, valeurs) => {
      const r = panne?.(sql, valeurs);
      if (r) return r;
      const nom = sql.match(/^select (?:\* from )?public\."(\w+)"\(/)?.[1];
      if (!nom || !Object.hasOwn(actions, nom)) return null;
      return { rows: [{ valeur: typeof actions[nom] === 'function' ? actions[nom](valeurs) : actions[nom] }] };
    } });
}
const appels = (b, nom) => b.journal.filter((j) => j.sql.includes(`public."${nom}"(`));
const refus = (detail) => () => { throw Object.assign(new Error(`texte secret de la base ${detail}`), { code: 'P0001', detail }); };
const delai = (vue) => (sql) => { if (sql.includes(`"${vue}"`)) throw Object.assign(new Error('canceling statement'), { code: '57014' }); return null; };

describe('le fichier de mots (cout-hausses-mots.js)', () => {
  test('NA-2 chaque état donne sa raison exacte', () => {
    assert.equal(raisonCarnet(carnet()), null, 'un carnet complet n’a rien à expliquer');
    assert.equal(raisonCarnet(carnet({ etat: 'premier_achat', reference_date: '2026-03-09' })), 'Premier achat le 09/03/26 : pas de prix avant cette date.');
    assert.equal(raisonCarnet(carnet({ etat: 'un_seul_achat', total_euros: null, pourcentage: null })), 'Un seul achat depuis le 01/01/26 : pas de hausse à mesurer');
    assert.equal(raisonCarnet(carnet({ etat: 'aucun_achat', total_euros: null, pourcentage: null })), 'Aucun achat depuis le 01/01/26 : rien à compter.');
    assert.equal(raisonCarnet(carnet({ etat: 'hors_unite', total_euros: null, pourcentage: null, nb_hors_unite: 4 })), 'Achats facturés dans une autre unité : pas de comparaison possible.');
    assert.equal(raisonCarnet(carnetNeg({ etat: 'sans_prix', total_euros: null, pourcentage: null })), 'Aucun achat avant le 12/06/26 : tape le prix de référence.');
    assert.equal(raisonCarnet({ etat: 'sans_carnet' }), 'Négociation ouverte avant le nouveau calcul : pas de carnet.');
    assert.equal(raisonCarnet(carnet({ pourcentage: null })), 'Pas d\'achat récent pour donner un pourcentage.');
    assert.equal(raisonCarnet({ etat: 'calcule', total_euros: 40 }), null, 'un pourcentage pas demandé n’est pas un pourcentage vide');
    assert.equal(MOTS_COUT_HAUSSES.article_sans_carnet, 'Le coût des hausses n\'est pas encore calculé pour cet article.');
    assert.equal(MOTS_COUT_HAUSSES.pas_installe, 'Le coût des hausses n\'est pas encore installé dans la base de cette maison.');
    assert.equal(dateCourte(null), '–');
    assert.equal(raisonFournisseur({ date_depart: '2026-01-01', total_euros: null, pourcentage: null }), 'Aucun article avec un coût calculé depuis le 01/01/26.');
  });
  test('NA-3 les achats non comptés : un, plusieurs, et la phrase complète quand l’achat est donné', () => {
    assert.equal(raisonCarnet(carnet({ nb_hors_unite: 1 })), '1 achat non compté : facturé dans une autre unité.');
    assert.equal(raisonCarnet(carnet({ nb_hors_unite: 3 })), '3 achats non comptés : facturés dans une autre unité.');
    assert.equal(raisonCarnet(carnet({ nb_hors_unite: 1, unite_normalisee: 'm2' }), { ligneHorsUnite: { unite_normalisee: 'palette', date_achat: '2026-07-04' } }),
      '1 achat non compté : facturé en palette au lieu de m2 le 04/07/26.');
    assert.equal(raisonNonComptes(0), null);
    assert.equal(raisonCarnet(carnet({ etat: 'un_seul_achat', total_euros: null, nb_hors_unite: 1 })),
      'Un seul achat depuis le 01/01/26 : pas de hausse à mesurer. 1 achat non compté : facturé dans une autre unité.', 'deux raisons : deux phrases');
  });
  test('NA-19 le fichier n’importe rien ; le serveur lit SA COPIE, sans recopier un texte', () => {
    const source = lire('js/modules/achatscommun/cout-hausses-mots.js');
    assert.doesNotMatch(source, /^\s*import\b|\bimport\s*\(|\bfrom\s+'/m);
    assert.equal(lire('functions/partage/achats-cout-hausses-mots.js'), source);
    assert.deepEqual(copieServeur.MOTS_COUT_HAUSSES, MOTS_COUT_HAUSSES);
    for (const f of ['cout-hausses-assistant.js', 'assistant-achats.js', 'assistant-articles.js']) {
      const texte = lire(`functions/src/base/${f}`).replaceAll('\\\'', '\'');
      for (const mot of Object.values(MOTS_COUT_HAUSSES)) assert.ok(!texte.includes(mot), `${f} recopie « ${mot} »`);
    }
    assert.match(lire('functions/src/base/cout-hausses-assistant.js'), /partage\/achats-cout-hausses-mots\.js/);
  });
});

describe('170 l’enjeu par an, depuis le prix d’avant la hausse, avec son explication', () => {
  const VUE = { v_enjeux_hausses: ['article_fournisseur_id', 'etat', 'unite_normalisee', 'origine_avant', 'prix_avant', 'date_avant', 'facture_avant_numero', 'nb_factures_avant', 'prix_actuel', 'date_actuel', 'quantite_12_mois', 'enjeu_an'] };
  const enjeu = (x = {}) => ({ article_fournisseur_id: A1, etat: 'hausse', unite_normalisee: 'palette', origine_avant: 'achat', prix_avant: '100', date_avant: '2025-11-03', facture_avant_numero: 'FA-12', nb_factures_avant: 1, prix_actuel: '102',
    date_actuel: '2026-11-23', quantite_12_mois: '150', enjeu_an: '300', ...x });
  const de = async (x = {}, options = {}) => { const b = base({ donnees: { v_hausses_etat: [hausse(A1), hausse(A2)], v_carnets_hausses: [carnet()], v_enjeux_hausses: [enjeu(x)] }, enPlus: VUE, ...options });
    return { b, r: await lister_hausses_achat.executer(contexte(service({ base: b }).s, {})) }; };
  const ns = (t) => t.replace(/\s/g, ' ');
  test('le montant, le calcul en toutes lettres avec la facture d’avant ; une seule lecture ; un article sans ligne : null et sa raison', async () => {
    const { b, r } = await de();
    const h = r.hausses.find((y) => y.articleFournisseurId === A1), h2 = r.hausses.find((y) => y.articleFournisseurId === A2);
    assert.equal(h.enjeuAn, 300);
    assert.match(ns(h.explicationEnjeuAn), /^Avant la hausse : 100,00 € \/ palette \(facture FA-12 du 03\/11\/25\)\. .*2,00 € × 150 = 300,00 € de plus par an/);
    assert.deepEqual([h2.enjeuAn, typeof h2.raisonEnjeuAn], [null, 'string']);
    assert.equal(b.journal.filter((j) => j.sql.includes('"v_enjeux_hausses"')).length, 1);
    assert.equal(h.coutHausses.length, 1, 'le coût depuis le 1er janvier reste, à part');
  });
  test('base sans 170, panne, quantité inconnue : null et une raison, le reste de la réponse est là', async () => {
    for (const [options, x, motif] of [[{ enPlus: {} }, {}, /pas encore installé/], [{ panne: delai('v_enjeux_hausses') }, {}, /pas pu être lu/], [{}, { etat: 'sans_quantite', quantite_12_mois: null, enjeu_an: null }, /Aucun achat depuis 12 mois/]]) {
      const h = (await de(x, options)).r.hausses.find((y) => y.articleFournisseurId === A1);
      assert.equal(h.enjeuAn, null);
      assert.match(h.raisonEnjeuAn, motif);
      assert.equal(h.prixDernier, 104);
    }
  });
  test('une négociation : son enjeu part de SON prix de référence ; terminée (valeurs vides) ou base sans 162 : pas d’enjeu', () => {
    const c = carnetNegociation(carnetNeg({ prix_reference: '100', dernier_prix: '104', quantite_12_mois: '165', enjeu_an: '660' }));
    assert.equal(c.enjeuAn, 660);
    assert.match(ns(c.explicationEnjeuAn), /^Prix de référence : 100,00 €.*\(achat du 05\/05\/26\).*4,00 € × 165 = 660,00 €/);
    for (const x of [{ enjeu_an: null }, {}]) assert.ok(!Object.hasOwn(carnetNegociation(carnetNeg(x)), 'enjeuAn'));
  });
});

describe('lister_hausses_achat et lire_article_interne_achat : coutHausses', () => {
  test('NA-1 deux carnets : la date la plus récente d’abord, les chiffres de la base tels quels, les champs d’avant toujours là', async () => {
    const donnees = { v_hausses_etat: [hausse(A1), hausse(A2)], v_hausses_cartes: [{ article_fournisseur_id: A1, surcout_an: 250 }],
      v_carnets_hausses: [carnet({ carnet_id: C2, date_depart: '2025-01-01', total_euros: '520', pourcentage: '21' }), carnet(), carnet({ carnet_id: id(899), sorte: 'negociation', total_euros: '9999' })] };
    const b = base({ donnees });
    const r = await lister_hausses_achat.executer(contexte(service({ base: b }).s, {}));
    const h = r.hausses.find((x) => x.articleFournisseurId === A1);
    assert.deepEqual(h.coutHausses.map((c) => [c.depuis, c.euros, c.pourcentage]), [['2026-01-01', 220, 10], ['2025-01-01', 520, 21]], 'jamais le carnet d’une négociation');
    assert.deepEqual(h.coutHausses[0], { carnetId: C1, depuis: '2026-01-01', euros: 220, pourcentage: 10, etat: 'calcule', prixReference: 100, unite: 'u', nbAchats: 3, nbHorsUnite: 0, raison: null });
    assert.equal(h.surcoutAn, 250);
    const avant = (await lister_hausses_achat.executer(contexte(service({ base: base({ donnees, carnets: false }) }).s, {}))).hausses.find((x) => x.articleFournisseurId === A1);
    for (const cle of Object.keys(avant)) assert.ok(Object.hasOwn(h, cle) || cle === 'raisonCoutHausses', cle);
    const h2 = r.hausses.find((x) => x.articleFournisseurId === A2);
    assert.deepEqual([h2.coutHausses, h2.raisonCoutHausses], [[], MOTS_COUT_HAUSSES.article_sans_carnet]);
    assert.equal(b.journal.filter((j) => j.sql.includes('"v_carnets_hausses"')).length, 1, 'une seule lecture pour toute la page');
  });
  test('NA-2 et NA-3 par l’outil : jamais 0 à la place d’un vide ; le montant est rendu avec sa raison', async () => {
    const de = async (x) => (await lister_hausses_achat.executer(contexte(service({ base: base({ donnees: { v_hausses_etat: [hausse(A1)], v_carnets_hausses: [carnet(x)] } }) }).s, {}))).hausses[0].coutHausses[0];
    const premier = await de({ etat: 'premier_achat', reference_date: '2026-03-09', total_euros: '40' });
    assert.deepEqual([premier.euros, premier.raison], [40, 'Premier achat le 09/03/26 : pas de prix avant cette date.']);
    for (const etat of ['un_seul_achat', 'aucun_achat', 'hors_unite']) {
      const c = await de({ etat, total_euros: null, pourcentage: null });
      assert.deepEqual([c.euros, c.pourcentage, typeof c.raison], [null, null, 'string'], etat);
    }
    assert.deepEqual([(await de({ pourcentage: null })).euros, (await de({ pourcentage: null })).raison], [220, MOTS_COUT_HAUSSES.sans_pourcentage]);
    assert.deepEqual([(await de({ nb_hors_unite: 1 })).euros, (await de({ nb_hors_unite: 1 })).raison], [220, '1 achat non compté : facturé dans une autre unité.']);
    assert.equal((await de({ nb_hors_unite: 2 })).raison, '2 achats non comptés : facturés dans une autre unité.');
    assert.equal((await de({ total_euros: '0', pourcentage: '0' })).euros, 0, 'un vrai 0 reste 0');
  });
  test('NA-4 base sans 137, ou lecture des carnets en panne : la réponse d’aujourd’hui, avec une raison', async () => {
    const donnees = { v_hausses_etat: [hausse(A1)], v_carnets_hausses: [carnet()], v_negociations: [{ decision_id: D1, article_fournisseur_id: A1, etat: 'a_negocier' }], v_carnets_negociations: [carnetNeg()] };
    const sans = base({ donnees, carnets: false });
    const { s } = service({ base: sans });
    const h = (await lister_hausses_achat.executer(contexte(s, {}))).hausses[0];
    assert.deepEqual([h.prixDernier, h.coutHausses, h.raisonCoutHausses], [104, [], MOTS_COUT_HAUSSES.pas_installe]);
    assert.deepEqual(await cout_hausses_fournisseurs_achat.executer(contexte(s, {})).then((r) => [r.fournisseurs, r.total, r.message]), [[], 0, MOTS_COUT_HAUSSES.pas_installe]);
    const n = (await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' })));
    assert.ok(n.negociations.every((x) => x.carnet.avoirDemande === null && x.carnet.raison === MOTS_COUT_HAUSSES.pas_installe));
    assert.ok(!sans.tablesLues().some((t) => t.startsWith('v_carnets')));
    const p1 = (await lister_hausses_achat.executer(contexte(service({ base: base({ donnees, panne: delai('v_carnets_hausses') }) }).s, {}))).hausses[0];
    assert.deepEqual([p1.prixDernier, p1.coutHausses, p1.raisonCoutHausses], [104, [], MOTS_COUT_HAUSSES.lecture_impossible]);
    const p2 = await cout_hausses_fournisseurs_achat.executer(contexte(service({ base: base({ donnees, panne: delai('v_carnets_hausses_fournisseurs') }) }).s, {}));
    assert.deepEqual([p2.fournisseurs, p2.message], [[], MOTS_COUT_HAUSSES.lecture_impossible]);
  });
  test('NA-9 lire_article_interne_achat : coutHausses par membre ; en panne : la réponse reste entière', async () => {
    const donnees = { articles_reference: [{ id: REF, nom: 'Tuile', unite_reference: 'u', actif: true }], v_carnets_hausses: [carnet()],
      rapprochements_articles: [A1, A2].map((a) => ({ article_fournisseur_id: a, article_reference_id: REF, coefficient: 1, valide_le: '2026-11-02T10:00:00Z', valide_par: EMAIL, suggere_par_ia: false })) };
    const r = await lire_article_interne_achat.executer(contexte(service({ base: base({ donnees }) }).s, { articleInterneId: REF }));
    const de = (a, x = r) => x.membres.find((m) => m.articleFournisseurId === a);
    assert.deepEqual(de(A1).coutHausses.map((c) => [c.depuis, c.euros, c.raison]), [['2026-01-01', 220, null]]);
    assert.deepEqual([de(A2).coutHausses, de(A2).raisonCoutHausses], [[], MOTS_COUT_HAUSSES.article_sans_carnet]);
    assert.ok(Object.hasOwn(de(A1), 'surcoutAn'));
    const p = await lire_article_interne_achat.executer(contexte(service({ base: base({ donnees, panne: delai('v_carnets_hausses') }) }).s, { articleInterneId: REF }));
    assert.deepEqual([p.membres.length, de(A1, p).raisonCoutHausses], [2, MOTS_COUT_HAUSSES.lecture_impossible]);
  });
});

describe('cout_hausses_fournisseurs_achat', () => {
  const l = (f, date, euros, pct, x = {}) => ({ fournisseur_id: f, date_depart: date, total_euros: euros, pourcentage: pct, nb_articles_calcules: 2, nb_articles_sans_calcul: 1, ...x });
  const donnees = () => ({
    fournisseurs: [{ id: FO1, nom: 'Matériaux Essai' }, { id: FO2, nom: 'Bois Essai' }, { id: FO3, nom: 'Sans Carnet' }],
    v_carnets_hausses_fournisseurs: [l(FO1, '2025-01-01', '900', '20'), l(FO1, '2026-01-01', '60', '15'), l(FO2, '2026-01-01', '300', '8'), l(FO2, '2025-01-01', null, null, { nb_articles_calcules: 0, nb_articles_sans_calcul: 4 })],
    v_carnets_hausses_mois: [{ fournisseur_id: FO1, date_depart: '2026-01-01', mois: '2026-02-01', total_euros: '20', nb_achats: 1 }, { fournisseur_id: FO1, date_depart: '2026-01-01', mois: '2026-05-01', total_euros: '40', nb_achats: 2 },
      { fournisseur_id: FO2, date_depart: '2026-01-01', mois: '2026-05-01', total_euros: '300', nb_achats: 2 }],
  });
  test('NA-5 tri par le coût de la date la plus récente ; le pourcentage est celui de la vue ; nbArticlesSansCalcul rendu ; aucun calcul dans le service', async () => {
    const { s } = service({ base: base({ donnees: donnees() }) });
    const r = await cout_hausses_fournisseurs_achat.executer(contexte(s, {}));
    assert.deepEqual(r.fournisseurs.map((f) => [f.fournisseur, f.depuis, f.euros, f.pourcentage]),
      [['Bois Essai', '2026-01-01', 300, 8], ['Bois Essai', '2025-01-01', null, null], ['Matériaux Essai', '2026-01-01', 60, 15], ['Matériaux Essai', '2025-01-01', 900, 20]]);
    assert.deepEqual([r.fournisseurs[0].nbArticlesCalcules, r.fournisseurs[0].nbArticlesSansCalcul, r.fournisseurs[0].raison], [2, 1, null]);
    assert.equal(r.fournisseurs[1].raison, 'Aucun article avec un coût calculé depuis le 01/01/25.');
    assert.deepEqual([r.total, r.incomplet, Object.hasOwn(r, 'mois')], [2, false, false]);
    const un = await cout_hausses_fournisseurs_achat.executer(contexte(s, { limite: 1 }));
    assert.deepEqual([un.fournisseurs.length, un.total, un.incomplet], [2, 2, true], 'la limite compte les fournisseurs');
    const date = await cout_hausses_fournisseurs_achat.executer(contexte(s, { depuis: '2025-01-01' }));
    assert.deepEqual(date.fournisseurs.map((f) => [f.fournisseur, f.euros]), [['Matériaux Essai', 900], ['Bois Essai', null]], 'un coût inconnu en dernier');
  });
  test('NA-6 un seul fournisseur : ses mois par date de départ, leur somme est le total rendu ; sans carnet : sa ligne et sa raison ; inconnu : une phrase', async () => {
    const { s } = service({ base: base({ donnees: donnees() }) });
    for (const args of [{ fournisseurId: FO1 }, { fournisseur: 'matériaux' }]) {
      const r = await cout_hausses_fournisseurs_achat.executer(contexte(s, args));
      assert.deepEqual(r.mois, [{ depuis: '2026-01-01', mois: '2026-02', euros: 20, nbAchats: 1 }, { depuis: '2026-01-01', mois: '2026-05', euros: 40, nbAchats: 2 }]);
      assert.equal(r.mois.reduce((t, m) => t + m.euros, 0), r.fournisseurs.find((f) => f.depuis === '2026-01-01').euros);
    }
    const vide = await cout_hausses_fournisseurs_achat.executer(contexte(s, { fournisseurId: FO3 }));
    assert.deepEqual(vide.fournisseurs.map((f) => [f.fournisseur, f.euros, f.raison]), [['Sans Carnet', null, MOTS_COUT_HAUSSES.fournisseur_sans_carnet]]);
    const vieux = await cout_hausses_fournisseurs_achat.executer(contexte(s, { fournisseurId: FO1, depuis: '2020-01-01' }));
    assert.equal(vieux.fournisseurs[0].raison, 'Aucun coût calculé pour ce fournisseur depuis le 01/01/20.');
    assert.equal((await cout_hausses_fournisseurs_achat.executer(contexte(s, { fournisseur: 'zzz' }))).message, 'Aucun fournisseur de ce nom.');
    const p = await cout_hausses_fournisseurs_achat.executer(contexte(service({ base: base({ donnees: donnees(), panne: delai('v_carnets_hausses_mois') }) }).s, { fournisseurId: FO1 }));
    assert.deepEqual([p.fournisseurs.length, Object.hasOwn(p, 'mois'), p.detail], [2, false, 'Le détail mois par mois n\'a pas pu être lu. Réessaie.']);
  });
});

describe('lister_negociations_achat : carnet', () => {
  const neg = (d) => ({ decision_id: d, article_fournisseur_id: A1, fournisseur: 'Matériaux Essai', designation: 'Tuile plate', unite_prix: 'u', etat: 'a_negocier', depuis: '2026-11-20', prix_avant: '100', en_jeu_an: null });
  const disc = (d, x = {}) => ({ decision_id: d, article_fournisseur_id: A1, etat: 'a_negocier', decide_le: '2026-11-20T09:00:00Z', prix_reference_garde: '95', facture_origine_id: id(44), facture_origine_numero: 'FA-44', facture_origine_date: '2026-11-12', ...x });
  const lister = async (carnets, panne = null) => {
    const b = base({ panne, donnees: { v_negociations: [neg(D1), neg(D2), neg(D3)], v_discussions: [disc(D1), disc(D2), disc(D3, { etat: 'terminee' })], v_carnets_negociations: carnets } });
    const r = await lister_negociations_achat.executer(contexte(service({ base: b }).s, { filtre: 'toutes' }));
    return new Map(r.negociations.map((n) => [n.decisionId, n]));
  };
  test('NA-7 réglée : l’avoir demandé est le total du carnet, avec sa date, son prix, son origine et sa facture ; les champs d’avant ne bougent pas', async () => {
    const n = (await lister([carnetNeg()])).get(D1);
    assert.deepEqual(n.carnet, { carnetId: C1, etat: 'calcule', avoirDemande: 81, dateReference: '2026-06-12', prixReference: 9.01, unite: 'u', originePrix: 'achat', factureId: F1, factureNumero: 'FA-1', factureDate: '2026-11-20',
      factureRelieePar: 'personne', dateArret: null, pourcentage: 3.22, nbAchats: 2, nbHorsUnite: 0, raison: null });
    assert.equal(n.prixReference, 95);
    assert.deepEqual(n.factureOrigine, { factureId: id(44), numero: 'FA-44', date: '2026-11-12' });
  });
  test('NA-8 sans carnet : l’avoir est vide, la raison et l’aide le disent ; sans prix : « tape le prix » ; remplacée : dite aussi ; factures en panne : le numéro seul manque', async () => {
    const vide = { carnet_id: null, date_reference: null, prix_reference: null, origine_reference: null, total_euros: null, pourcentage: null, nb_achats: null, nb_hors_unite: null, facture_id: null, facture_reliee_par: null, unite_normalisee: null };
    const m = await lister([carnetNeg({ ...vide, etat: 'sans_carnet' }), carnetNeg({ decision_id: D2, etat: 'sans_prix', prix_reference: null, total_euros: null, pourcentage: null, nb_achats: 0 })]);
    assert.deepEqual([m.get(D1).carnet.etat, m.get(D1).carnet.avoirDemande, m.get(D1).carnet.raison, m.get(D1).carnet.aide], ['sans_carnet', null, 'Négociation ouverte avant le nouveau calcul : pas de carnet.', AIDE_SANS_CARNET]);
    assert.deepEqual([m.get(D2).carnet.avoirDemande, m.get(D2).carnet.raison], [null, 'Aucun achat avant le 12/06/26 : tape le prix de référence.']);
    assert.deepEqual([m.get(D3).carnet.etat, m.get(D3).carnet.raison], [null, MOTS_COUT_HAUSSES.negociation_remplacee]);
    const p = (await lister([carnetNeg()], delai('factures'))).get(D1).carnet;
    assert.deepEqual([p.avoirDemande, p.factureId, p.factureNumero], [81, F1, null]);
    assert.equal((await lister([carnetNeg()], delai('v_carnets_negociations'))).get(D1).carnet.raison, MOTS_COUT_HAUSSES.lecture_impossible);
  });
});

describe('decider_hausse_achat, a_negocier en deux temps ; regler_reference_negociation_achat', () => {
  const vu = { articleFournisseurId: A1, decision: 'a_negocier', dateDernier: '2026-11-20', prixDernier: 104 };
  const PROPOSITION = { cas: 'proposition', facture_id: F1, facture_reliee_par: null, date_reference: '2026-06-12', prix_reference: 100, origine_reference: 'achat', reference_date: '2026-05-05', unite: 'u', total_euros: 40, etat: 'calcule', nb_achats: 1, nb_hors_unite: 0 };
  const AUCUNE = Object.fromEntries(Object.keys(PROPOSITION).map((k) => [k, k === 'cas' ? 'aucune_hausse' : null]));
  const OUVERTE = { decision_id: D1, deja_ouverte: false, carnet_id: C1, date_reference: '2026-06-12', facture_id: F1, facture_reliee_par: 'date', prix_reference: 100, origine_reference: 'achat', total_euros: 40, etat: 'calcule' };
  const relu = { v_carnets_negociations: [carnetNeg({ prix_reference: '100', total_euros: '40', pourcentage: '4', facture_reliee_par: 'date' })] };

  test('NA-10 premier temps : rien n’est écrit, le plafond n’est pas consommé ; la suggestion avec le numéro de la facture ; aucune hausse : la phrase et des valeurs vides', async () => {
    const b = base({ actions: { suggerer_negociation: PROPOSITION } });
    const { c, ctx } = compteur(service({ base: b }).s, vu);
    const r = await decider_hausse_achat.executer(ctx);
    assert.deepEqual([r.ok, r.ouverte, Object.hasOwn(r, 'decisionId'), c.n], [true, false, false, 0]);
    assert.deepEqual(r.suggestion, { cas: 'proposition', factureId: F1, factureNumero: 'FA-1', factureDate: '2026-11-20', dateReference: '2026-06-12', prixReference: 100, originePrix: 'achat', referenceDate: '2026-05-05', unite: 'u', coutHausses: 40,
      etat: 'calcule', nbAchats: 1, nbHorsUnite: 0, raison: null });
    assert.match(r.etapeSuivante, /Rien n'est encore ouvert/);
    assert.deepEqual(appels(b, 'suggerer_negociation').map((j) => j.valeurs), [[A1, null, null, null, null]]);
    assert.ok(b.transactions.every((t) => t.lectureSeule), 'que des transactions en lecture seule');
    for (const f of ['ouvrir_negociation', 'decider_hausse']) assert.equal(appels(b, f).length, 0, f);
    const x = await decider_hausse_achat.executer(contexte(service({ base: base({ actions: { suggerer_negociation: AUCUNE } }) }).s, vu));
    const { cas, raison, ...reste } = x.suggestion;
    assert.deepEqual([cas, raison], ['aucune_hausse', 'Aucune hausse repérée sur cet article. Indique la date et le prix de référence.']);
    assert.ok(Object.values(reste).every((v) => v === null));
    // Le numéro de la facture en panne : vide, jamais une erreur.
    const p = await decider_hausse_achat.executer(contexte(service({ base: base({ actions: { suggerer_negociation: PROPOSITION }, panne: delai('factures') }) }).s, vu));
    assert.deepEqual([p.suggestion.factureId, p.suggestion.factureNumero], [F1, null]);
    // Un compte non autorisé reste refusé, même pour une proposition.
    await assert.rejects(decider_hausse_achat.executer({ ...contexte(service({ base: b }).s, vu), email: INTRUS }), (e) => e.code === 'acces_refuse');
  });

  test('NA-11 second temps avec une date : une seule ouverture (forme article), le plafond une fois, le carnet relu ; reliée par la date : c’est dit ; relecture en panne : ok et une raison', async () => {
    const b = base({ donnees: relu, actions: { ouvrir_negociation: OUVERTE } });
    const { c, ctx } = compteur(service({ base: b }).s, { ...vu, dateReference: '2026-06-12' });
    const r = await decider_hausse_achat.executer(ctx);
    assert.equal(c.n, 1);
    assert.deepEqual(appels(b, 'ouvrir_negociation').map((j) => j.valeurs), [[A1, '2026-11-20', 104, null, null, null, '2026-06-12', null, null, EMAIL]]);
    assert.equal(appels(b, 'suggerer_negociation').length + appels(b, 'decider_hausse').length, 0);
    assert.deepEqual([r.ok, r.ouverte, r.decisionId, r.dejaOuverte, r.carnet.avoirDemande, r.carnet.pourcentage, r.carnet.factureNumero], [true, true, D1, false, 40, 4, 'FA-1']);
    assert.match(r.message, /première facture de l'article à partir de cette date \(FA-1\)/);
    const p = await decider_hausse_achat.executer(contexte(service({ base: base({ donnees: relu, actions: { ouvrir_negociation: OUVERTE }, panne: delai('v_carnets_negociations') }) }).s, { ...vu, dateReference: '2026-06-12' }));
    assert.deepEqual([p.ok, p.decisionId, p.carnet.avoirDemande, p.carnet.pourcentage, p.carnet.factureNumero, p.carnet.raison], [true, D1, 40, null, null, RAISON_RELECTURE]);
    const deja = await decider_hausse_achat.executer(contexte(service({ base: base({ donnees: relu, actions: { ouvrir_negociation: { ...OUVERTE, deja_ouverte: true } } }) }).s, { ...vu, dateReference: '2026-06-01' }));
    assert.equal(deja.dejaOuverte, true);
    assert.match(deja.message, /déjà ouverte.*regler_reference_negociation_achat/);
  });

  test('NA-12 second temps avec une facture et un prix : l’origine envoyée est « tape », jamais prix_convenu', async () => {
    const b = base({ donnees: relu, actions: { ouvrir_negociation: OUVERTE } });
    await decider_hausse_achat.executer(contexte(service({ base: b }).s, { ...vu, factureId: F1, prixReference: 98 }));
    assert.deepEqual(appels(b, 'ouvrir_negociation')[0].valeurs, [A1, '2026-11-20', 104, null, null, F1, null, 98, 'tape', EMAIL]);
    assert.doesNotMatch(JSON.stringify(b.journal.map((j) => j.valeurs)), /prix_convenu/);
  });

  test('NA-13 maison sans 156 : le geste d’avant, le plafond une seule fois, toujours la phrase « ouverte tout de suite », et une de plus si une date était donnée ; « acceptee » inchangé', async () => {
    for (const [args, message] of [[vu, false], [{ ...vu, dateReference: '2026-06-12' }, true], [{ ...vu, factureId: F1, prixReference: 98 }, true], [{ ...vu, prixReference: 98 }, true]]) {
      const b = base({ porte: false, actions: { decider_hausse: D1 } });
      const { c, ctx } = compteur(service({ base: b }).s, args);
      const r = await decider_hausse_achat.executer(ctx);
      assert.deepEqual([r.ok, r.ouverte, r.decisionId, c.n], [true, true, D1, 1], JSON.stringify(args));
      assert.deepEqual(appels(b, 'decider_hausse').map((j) => j.valeurs), [[A1, 'a_negocier', '2026-11-20', 104, EMAIL]]);
      assert.match(r.message, /ouverte tout de suite : cette maison n'a pas encore la proposition en deux temps/, 'M1 : toujours dit, même sans date ni facture');
      assert.equal(/n'ont pas été enregistrés/.test(r.message ?? ''), message);
    }
    const b = base({ actions: { decider_hausse: D1 } });
    const { c, ctx } = compteur(service({ base: b }).s, { ...vu, decision: 'acceptee' });
    assert.deepEqual(await decider_hausse_achat.executer(ctx), { ok: true, articleFournisseurId: A1, decision: 'acceptee', decisionId: D1 });
    assert.deepEqual([c.n, appels(b, 'decider_hausse')[0].valeurs], [1, [A1, 'acceptee', '2026-11-20', 104, EMAIL]]);
    await assert.rejects(decider_hausse_achat.executer(contexte(service({ base: b }).s, { ...vu, decision: 'acceptee', prixReference: 98 })), (e) => e.code === 'demande_incoherente');
    assert.equal(appels(b, 'decider_hausse').length, 1);
  });

  test('NA-14 un refus de la base : la phrase de la porte, jamais le code ni le texte de la base ; aucun retour au geste d’avant', async () => {
    for (const code of ['prix_change', 'aucun_achat_depuis', 'negociation_terminee', 'facture_sans_cet_article']) {
      const b = base({ actions: { ouvrir_negociation: refus(code) } });
      await assert.rejects(decider_hausse_achat.executer(contexte(service({ base: b }).s, { ...vu, dateReference: '2026-06-12' })), (e) => {
        assert.equal(e.message, code === 'aucun_achat_depuis' ? 'Aucun achat de cet article depuis le 12/06/26.' : REFUS_NEGOCIATION[code][1]);
        assert.doesNotMatch(e.message, /secret|_/);
        return e.code === code;
      });
      assert.equal(appels(b, 'decider_hausse').length, 0, code);
    }
  });

  test('NA-15 regler_reference_negociation_achat : ni facture ni date : refusé avant la base ; une date : le carnet ; pas installée : la phrase ; profil de lecture et robot : non', async () => {
    const b = base({ donnees: relu, actions: { regler_reference_negociation: { ...OUVERTE, decision_id: undefined } } });
    const { s, ouvertures } = service({ base: b });
    const vide = compteur(s, { decisionId: D1, prixReference: 98 });
    await assert.rejects(regler_reference_negociation_achat.executer(vide.ctx), (e) => e.code === 'date_obligatoire' && e.message === REFUS_NEGOCIATION.date_obligatoire[1]);
    assert.deepEqual([ouvertures.n, vide.c.n], [0, 0]);
    const { c, ctx } = compteur(s, { decisionId: D1, dateReference: '2026-06-12', prixReference: 98 });
    const r = await regler_reference_negociation_achat.executer(ctx);
    assert.deepEqual([r.ok, r.decisionId, r.carnet.avoirDemande, r.carnet.factureNumero, c.n], [true, D1, 40, 'FA-1', 1]);
    assert.deepEqual(appels(b, 'regler_reference_negociation').map((j) => j.valeurs), [[D1, null, '2026-06-12', 98, 'tape', EMAIL]]);
    await assert.rejects(regler_reference_negociation_achat.executer(contexte(service({ base: base({ porte: false }) }).s, { decisionId: D1, dateReference: '2026-06-12' })), (e) => e.code === 'pas_installe' && e.message === MESSAGE_NEGOCIATION_PAS_INSTALLEE);
    assert.ok(!regler_reference_negociation_achat.profils.includes('lecture'));
    await assert.rejects(regler_reference_negociation_achat.executer({ ...ctx, email: null }), (e) => e.code === 'acces_refuse', 'un robot n’a pas de personne');
    assert.match(lire('functions/src/base/porte-base.js'), /'suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation'/);
  });
});

describe('les garde-fous et la liste des outils', () => {
  test('NA-16 aucun outil ne rend les achats d’un carnet ; le lecteur de l’assistant refuse la table, et le serveur de l’assistant ne la nomme pas', async () => {
    assert.ok(!OUTILS_ACHATS.some((o) => o.nom === 'lire_carnet_achat'));
    const lecteur = lecteurAssistant({ interroger: async () => { throw new Error('la base ne doit pas être lue'); } }, { relations: new Map() });
    for (const t of ['carnets_hausses_lignes', 'carnets_hausses', 'negociations_references', 'v_carnets_hausses_ecarts']) {
      await assert.rejects(lecteur(t, { colonnes: ['id'], tri: ['id'] }), (e) => e.code === 'lecture_refusee', t);
    }
    for (const f of ['assistant-achats.js', 'assistant-articles.js', 'cout-hausses-assistant.js']) assert.doesNotMatch(lire(`functions/src/base/${f}`), /carnets_hausses_lignes/, f);
  });
  test('NA-20 mettre_a_negocier_facture_achat : ni sa description, ni son schéma, ni son action ne changent', async () => {
    assert.equal(createHash('sha256').update(mettre_a_negocier_facture_achat.description).digest('hex'), '19c614ac133d570a89d7defb38c3f053293cb65a259686dbdd4971f2531bc2b0');
    assert.deepEqual(Object.keys(mettre_a_negocier_facture_achat.schema), ['ligneId', 'prixFacture']);
    const b = base({ actions: { mettre_a_negocier_ligne: D1 } });
    const r = await mettre_a_negocier_facture_achat.executer(contexte(service({ base: b }).s, { ligneId: id(401), prixFacture: 104 }));
    assert.deepEqual(r, { ok: true, ligneId: id(401), decisionId: D1 });
    assert.deepEqual(appels(b, 'mettre_a_negocier_ligne').map((j) => j.valeurs), [[id(401), 104, EMAIL]]);
    assert.equal(appels(b, 'ouvrir_negociation').length, 0);
  });
  test('NA-21 les deux outils neufs, leur profil et leur schéma ; aucun outil n’a disparu ; les descriptions disent l’exemple à 100 € et l’accord', () => {
    assert.deepEqual(cout_hausses_fournisseurs_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(regler_reference_negociation_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    for (const o of [cout_hausses_fournisseurs_achat, regler_reference_negociation_achat]) assert.ok(OUTILS_ACHATS.includes(o) && o.stricte === true, o.nom);
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    for (const n of ['surcout_fournisseurs_achat', 'lister_hausses_achat', 'decider_hausse_achat', 'accepter_hausses_achat', 'lister_negociations_achat', 'mettre_a_negocier_facture_achat', 'lire_article_interne_achat']) assert.ok(noms.includes(n), n);
    assert.equal(new Set(noms).size, noms.length);
    for (const o of [lister_hausses_achat, cout_hausses_fournisseurs_achat, lister_negociations_achat, lire_article_interne_achat, decider_hausse_achat, regler_reference_negociation_achat]) {
      assert.match(o.description, /prix de référence 100 €, 10 unités achetées à 104 € : 40 €/, o.nom);
      assert.match(o.description, /AUTRE calcul/, o.nom);
      assert.doesNotMatch(o.description, /undefined|\$\{/, o.nom);
    }
    assert.match(decider_hausse_achat.description, /ne choisis jamais la date ni le prix seul/);
    assert.match(decider_hausse_achat.description, /négociation déjà terminée, une NOUVELLE est créée \(l'ancienne reste dans l'historique, avec son résultat\)[^.]+préviens la personne et obtiens son accord AVANT/);
    assert.match(regler_reference_negociation_achat.description, /obtiens son accord/);
    const s = z.strictObject(regler_reference_negociation_achat.schema);
    assert.equal(s.safeParse({ decisionId: D1, dateReference: '2026-06-12' }).success, true);
    for (const x of [{ dateReference: '2026-06-12' }, { decisionId: D1, dateReference: '12/06/26' }, { decisionId: D1, prixReference: 0 }, { decisionId: D1, originePrix: 'prix_convenu' }]) assert.equal(s.safeParse(x).success, false, JSON.stringify(x));
    const d = z.strictObject(decider_hausse_achat.schema);
    assert.equal(d.safeParse({ ...{ articleFournisseurId: A1, decision: 'a_negocier', dateDernier: '2026-11-20', prixDernier: 104 }, factureId: F1, dateReference: '2026-06-12', prixReference: 98 }).success, true);
    assert.equal(z.strictObject(cout_hausses_fournisseurs_achat.schema).safeParse({ depuis: '2026-03-01' }).success, false, 'les dates de départ sont des 1ers janvier');
  });
});
