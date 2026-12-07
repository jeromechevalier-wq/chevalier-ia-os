// Plan C8 (migration 044, dessin validé par Jérôme le 30/11/2026) : la LOGIQUE PURE des écrans de la période de comparaison des prix (12 ou 24 mois). Un test par point
// (le nom commence par son numéro). Le rendu (ordinateur et téléphone) : tests/e2e/tableauachats.spec.js, achatsarticles.spec.js et menu-metiers.spec.js (C8-1 à C8-12).
import assert from 'node:assert/strict';
import { test, describe, afterEach } from 'node:test';
import { PERIODE_SANS_REGLAGE, libelleAchete, moisAvant, periodeAchats, poserPeriodeAchats } from '../js/modules/achatscommun/periode.js';
import { lirePeriodeAchats, recompterHaussesATraiter } from '../js/modules/achatscommun/periode-base.js';
import { fenetrePeriode, fenetre12Mois } from '../js/modules/achatscommun/courbe-prix.js';
import { RACCOURCIS, filtresParDefaut, memoireParDefaut, ecarteDuDefaut, reinitialiser, appliquerChangement } from '../js/modules/tableauachats/filtrage.js';
import { aTraiter, arrondiSurcout, chiffresDeLaBase, filtresBloquent, phraseSurcout } from '../js/modules/tableauachats/hausses-logique.js';
import { enCarteHausse, COLONNES_CARTES_HAUSSES } from '../js/modules/tableauachats/colonnes.js';
import { EXPLICATIONS_POIDS } from '../js/os/poids-euros.js';
import { CRITERES_TRI_ARTICLES } from '../js/modules/achatsarticles/logique.js';

afterEach(() => poserPeriodeAchats(PERIODE_SANS_REGLAGE));
// Les espaces (insécables ou non) des montants formatés ne comptent pas : seul le texte compte.
const sp = (t) => (t == null ? t : t.replace(/[\s\u00a0\u202f]+/g, ' '));

describe('C8-1 la période et la fenêtre de la courbe', () => {
  test('C8-1 fenêtre : même jour il y a N mois (règle de Postgres : 29 février → 28) ; 12 avant la lecture ; la période retenue', () => {
    assert.equal(periodeAchats(), 12);
    assert.deepEqual(fenetrePeriode(24, new Date(Date.UTC(2026, 10, 30, 12))), { du: '2024-11-30', au: '2026-11-30' });
    assert.deepEqual(fenetrePeriode(12, new Date(Date.UTC(2026, 10, 30, 12))), fenetre12Mois(new Date(Date.UTC(2026, 10, 30, 12))));
    assert.equal(moisAvant('2028-02-29', 12), '2027-02-28');
    assert.equal(moisAvant('2028-02-29', 24), '2026-02-28');
    assert.equal(moisAvant('2026-03-31', 1), '2026-02-28');
    assert.equal(moisAvant('2026-01-15', 24), '2024-01-15');
    assert.equal(poserPeriodeAchats(24), 24);
    assert.equal(fenetrePeriode(undefined, new Date(Date.UTC(2026, 10, 30, 12))).du, '2024-11-30', 'sans argument : la période retenue');
    assert.equal(poserPeriodeAchats(36), 24, 'hors liste : ignorée');
  });
  test('C8-1 lecture de la période : la ligne de v_reglages_achats ; vue absente, vide ou en panne : 12 (base encore en 043), jamais d\'erreur', async () => {
    const client = (rep) => ({ lire: async (t, o) => { assert.equal(t, 'v_reglages_achats'); assert.deepEqual(o.colonnes, ['periode_mois']); return rep(); } });
    assert.deepEqual(await lirePeriodeAchats(client(() => ({ lignes: [{ periode_mois: 24 }] }))), { mois: 24, lue: true, panne: false });
    assert.equal(periodeAchats(), 24);
    assert.deepEqual(await lirePeriodeAchats(client(() => ({ lignes: [] }))), { mois: 12, lue: false, panne: false });
    assert.deepEqual(await lirePeriodeAchats(client(() => { const e = new Error('introuvable'); e.statut = 404; throw e; })), { mois: 12, lue: false, panne: false });
    assert.deepEqual(await lirePeriodeAchats(client(() => ({ lignes: [{ periode_mois: 6 }] }))), { mois: 12, lue: false, panne: false });
    // Relecture Fable (mineur 5) : une panne passagère (500, réseau) n'est pas une vue absente : « Lecture impossible, réessaie ».
    assert.deepEqual(await lirePeriodeAchats(client(() => { const e = new Error('panne'); e.statut = 500; throw e; })), { mois: 12, lue: false, panne: true });
  });
});

describe('C8-12 après un changement de période, le nombre du menu est recompté (relecture Fable, mineur 4)', () => {
  test('C8-12 compte v_hausses_a_traiter et l\'annonce ; une lecture en échec rend le compteur inconnu (jamais un faux nombre)', async () => {
    const dits = [];
    let recomptes = 0;
    const fournisseurs = () => { recomptes += 1; };
    await recompterHaussesATraiter({ fournisseurs, c: { compter: async (t, col) => { assert.deepEqual([t, col], ['v_hausses_a_traiter', 'article_fournisseur_id']); return 7; } }, annoncer: (k, n) => dits.push([k, n]) });
    await recompterHaussesATraiter({ fournisseurs, c: { compter: async () => { throw new Error('panne'); } }, annoncer: (k, n) => dits.push([k, n]) });
    assert.deepEqual(dits, [['achats.hausses-a-traiter', 7], ['achats.hausses-a-traiter', null]]);
    assert.equal(recomptes, 2, 'le chiffre « Négociations » est recompté à chaque fois');
  });
});

describe('C8-2 les cartes lues dans la base', () => {
  const etat = { article_fournisseur_id: 'a1', date_premier: '2025-01-10', prix_premier: 4.1, date_dernier: '2026-11-20', prix_dernier: 5.05, variation_pct: 23.17, en_hausse: true, a_traiter: true };
  const carteBase = enCarteHausse({ article_fournisseur_id: 'a1', periode_mois: 24, prix_dernier: '5.05', date_dernier: '2026-11-20', montant_periode: '6824', nb_achats_periode: 12 });
  test('C8-2 Dépense et achats de v_hausses_cartes, Premier, Dernier, dates et Variation de v_hausses_etat ; une vue sans l\'article : null (calcul d\'avant)', () => {
    poserPeriodeAchats(24);
    assert.deepEqual(chiffresDeLaBase(etat, carteBase, 'barre'), { depense: 6824, nb_achats: 12, prix_premier: 4.1, prix_dernier: 5.05, date_premier: '2025-01-10', date_dernier: '2026-11-20', variation_pct: 23.17, unite: 'barre' });
    assert.equal(chiffresDeLaBase(null, carteBase), null);
    assert.equal(chiffresDeLaBase(etat, null), null);
    assert.equal(chiffresDeLaBase({ ...etat, prix_dernier: null }, carteBase), null);
    poserPeriodeAchats(12);
    assert.equal(chiffresDeLaBase(etat, carteBase, 'barre'), null, 'carte sur 24 mois, écran sur 12 : le calcul d\'avant');
  });
  test('C8-2 les colonnes lues de v_hausses_cartes sont toutes converties (rien n\'est lu sans être nommé)', () => {
    assert.deepEqual(Object.keys(enCarteHausse(Object.fromEntries(COLONNES_CARTES_HAUSSES.map((c) => [c, null])))).sort(), [...COLONNES_CARTES_HAUSSES].sort());
  });
});

describe('C8-4 la pastille « À décider »', () => {
  test('C8-4 les articles de v_hausses_a_traiter, moins ceux décidés depuis la lecture ; vue illisible : rien', () => {
    const ids = new Set(['a1', 'a2', 'a3']);
    assert.deepEqual([...aTraiter(ids, [{ article_fournisseur_id: 'a1', a_traiter: true }, { article_fournisseur_id: 'a2', a_traiter: false }])].sort(), ['a1', 'a3']);
    assert.equal(aTraiter(null, []).size, 0);
  });
});

describe('C8-5 la phrase du surcoût', () => {
  const c = (x = {}) => ({ article_fournisseur_id: 'b', prix_dernier: 5.05, article_moins_cher_id: 'a', fournisseur_moins_cher: 'Négoce Alpha', prix_moins_cher: 4.35, date_moins_cher: '2026-11-25', ecart_moins_cher_pct: 16.09, surcout_an: 987.3, ...x });
  const JOUR = '2026-11-30';
  test('C8-5 le texte du dessin, chiffres de la base, la lettre du moins cher ; arrondi du surcoût', () => {
    assert.equal(sp(phraseSurcout(c(), { lettre: 'A', fournisseurCarte: 'Béton Express', jour: JOUR })), sp('Aujourd’hui 16 % plus cher que A (5,05 € contre 4,35 €). Surcoût sur un an au même volume : ≈ 990 €'));
    assert.deepEqual([arrondiSurcout(4.4), arrondiSurcout(987.3), arrondiSurcout(1049), arrondiSurcout(-3), arrondiSurcout(null)], [4, 990, 1000, 0, 0]);
  });
  test('C8-5 le prix du moins cher de plus d\'un mois porte sa date ; sans lettre : le fournisseur ; même fournisseur : « ton autre article chez … »', () => {
    assert.match(phraseSurcout(c({ date_moins_cher: '2026-10-10' }), { lettre: 'A', jour: JOUR }), /contre 4,35 € le 10\/10\/2026\)/);
    assert.match(phraseSurcout(c({ date_moins_cher: '2026-10-30' }), { lettre: 'A', jour: JOUR }), /contre 4,35 €\)/, 'un mois tout juste : pas de date');
    assert.match(phraseSurcout(c(), { lettre: '', fournisseurCarte: 'Béton Express', jour: JOUR }), /plus cher que Négoce Alpha \(/);
    assert.match(phraseSurcout(c(), { lettre: '', fournisseurCarte: 'négoce alpha ', jour: JOUR }), /plus cher que ton autre article chez Négoce Alpha \(/);
    assert.match(phraseSurcout(c(), { lettre: 'B', fournisseurCarte: 'Négoce Alpha', jour: JOUR }), /plus cher que B \(/, 'la lettre suffit, même chez le même fournisseur');
  });
  test('C8-5 rien sans moins cher (l\'article est le moins cher, seul, sans groupe) ni pour un écart qui s\'arrondit à 0 % ; un surcoût à 0 € : la première phrase seule', () => {
    assert.equal(phraseSurcout(c({ article_moins_cher_id: null, prix_moins_cher: null, ecart_moins_cher_pct: null, surcout_an: null }), { jour: JOUR }), null);
    assert.equal(phraseSurcout(null), null);
    assert.equal(phraseSurcout(c({ ecart_moins_cher_pct: 0.4 }), { jour: JOUR }), null);
    assert.equal(sp(phraseSurcout(c({ surcout_an: 0.3 }), { lettre: 'A', jour: JOUR })), sp('Aujourd’hui 16 % plus cher que A (5,05 € contre 4,35 €).'));
  });
});

describe('C8-10 le filtre Période', () => {
  test('C8-10 « 24 mois glissants » (23 mois avant + le mois en cours) ; à 24 mois, c\'est le défaut de TOUS les onglets (décision de Jérôme du 30/11/2026)', () => {
    const r = RACCOURCIS.find((x) => x.id === '24m');
    assert.equal(r.libelle, '24 mois glissants');
    assert.deepEqual(r.plage('2026-11-30'), ['2024-12-01', '2026-11-30']);
    assert.ok(RACCOURCIS.some((x) => x.id === '12m'), '« 12 mois glissants » reste');
    assert.equal(filtresParDefaut('2026-11-30', 'prix', 24).periode.libelle, '24 mois glissants');
    assert.equal(filtresParDefaut('2026-11-30', 'prix', 12).periode.libelle, '12 mois glissants');
    assert.equal(filtresParDefaut('2026-11-30', 'pilotage', 24).periode.libelle, '24 mois glissants');
    assert.equal(filtresParDefaut('2026-11-30', 'pilotage', 12).periode.libelle, '12 mois glissants');
    poserPeriodeAchats(24);
    const m = memoireParDefaut('2026-11-30');
    assert.equal(m.prix.periode.libelle, '24 mois glissants');
    for (const o of ['pilotage', 'liste', 'lignes', 'fournisseurs']) assert.equal(m[o].periode.libelle, '24 mois glissants', o);
    assert.equal(ecarteDuDefaut(m.prix, 'prix', '2026-11-30'), false);
    assert.equal(filtresBloquent(m.prix, '2026-11-30'), false, 'le défaut de l\'onglet laisse décider');
    assert.equal(filtresBloquent({ periode: filtresParDefaut('2026-11-30', 'prix', 12).periode }, '2026-11-30'), true, '12 mois glissants à 24 mois : on ne décide pas');
  });
});

describe('C8-10 Réinitialiser ne met jamais un autre onglet à côté de son défaut (relecture Fable, bloquant 1)', () => {
  const T = '2026-11-30';
  for (const mois of [24, 12]) {
    test(`C8-10 à ${mois} mois : Réinitialiser sur Pilotage laisse Prix sur le défaut de la période (filtresBloquent faux), et l'inverse`, () => {
      poserPeriodeAchats(mois);
      const autre = { type: 'periode', libelle: 'Mois précédent', du: '2026-10-01', au: '2026-10-31' };
      let m = appliquerChangement(memoireParDefaut(T), 'prix', { periode: autre });
      assert.equal(m.pilotage.periode.libelle, 'Mois précédent', 'la Période est commune');
      assert.equal(filtresBloquent(m.prix, T), true);
      m = reinitialiser(m, 'pilotage', T);
      assert.equal(m.prix.periode.libelle, `${mois} mois glissants`);
      assert.equal(ecarteDuDefaut(m.prix, 'prix', T), false);
      assert.equal(filtresBloquent(m.prix, T), false);
      m = appliquerChangement(m, 'pilotage', { periode: autre });
      m = reinitialiser(m, 'prix', T);
      assert.equal(m.pilotage.periode.libelle, `${mois} mois glissants`);
      assert.equal(ecarteDuDefaut(m.pilotage, 'pilotage', T), false);
    });
  }
});

describe('C8-11 les textes suivent la période', () => {
  test('C8-11 « Acheté (24 mois) » (colonne, critère de tri, filtre) et « Poids € » A : le nombre vient de la période', () => {
    assert.equal(libelleAchete(), 'Acheté (12 mois)');
    poserPeriodeAchats(24);
    assert.equal(libelleAchete(), 'Acheté (24 mois)');
    assert.equal(CRITERES_TRI_ARTICLES.find((x) => x.id === 'achete').libelle, 'Acheté (24 mois)');
    assert.match(EXPLICATIONS_POIDS.A, /en euros sur 24 mois$/);
  });
});
