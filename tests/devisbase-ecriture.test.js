// Devis 0.2.0, PR 3b-2 (28/11/2026) : règles pures de la fiche article (js/modules/devisbase/fiche-logique.js), sans navigateur.
// Forme exacte de ce qui part (création, `patch` des seuls champs changés), champs cachés selon le type, unités du serveur, refus répartis sous les champs,
// aperçu du prix de vente, familles proposées. Données fictives : « Prise double », 100 € d'achat, marge 20 → 120,00 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/devisbase/logique.js';
import * as F from '../js/modules/devisbase/fiche-logique.js';

const FAMILLES = [
  { id: 'f1', nom: 'Fournitures', type: 'type01', actif: true },
  { id: 'f1a', nom: 'Électricité', parentId: 'f1', actif: true },
  { id: 'f1b', nom: 'Plomberie', parentId: 'f1', actif: false },
  { id: 'f3', nom: 'Ouvrages', type: 'compose', actif: true },
  { id: 'f6', nom: 'Textes', type: 'texte', actif: true },
  { id: 'f6a', nom: 'Mentions', parentId: 'f6', actif: true },
  { id: 'f7', nom: 'Divers', type: 'type05', actif: false },
  { id: 'f7a', nom: 'Petits frais', parentId: 'f7', actif: true },
  { id: 'f8', nom: 'Sans type', type: null, actif: true },
].map(L.preparerFamille);
const lu = (x = {}) => L.preparerArticle({
  id: 'a1', libelle: 'Prise double', unite: 'u', prixAchat: '100.00', marge: '20.00', tauxTva: '20.00', type: 'type01', code: '', reference: null, marque: null,
  familleId: 'f1a', urlSource: null, actif: true, modifieLe: '2026-11-28T10:00:00.000Z', prixVente: 120, margeAppliquee: 20, ...x,
});
/** Saisie telle que la fiche la montre pour un article lu (valeurs posées dans les champs). */
const saisieDe = (a) => ({
  libelle: a.libelle, familleId: a.familleId, unite: a.unite || 'u', prixAchat: F.enTexte(a.prixAchat, 2), marge: F.enTexte(a.marge), code: a.code,
  tauxTva: F.enTexte(a.tauxTva), reference: a.reference, marque: a.marque, urlSource: a.urlSource,
});

describe('E2 création : forme exacte de l\'envoi', () => {
  test('E2 toutes les clés de la fiche, vides en \'\', jamais type, prixVenteForce, composants, actif, id ni espace', () => {
    const a = F.articleACreer({ libelle: 'Prise double', familleId: 'f1a', unite: 'u', prixAchat: '100', marge: '20' }, 'type01');
    assert.deepEqual(a, { libelle: 'Prise double', familleId: 'f1a', unite: 'u', prixAchat: '100', marge: '20', code: '', tauxTva: '', reference: '', marque: '', urlSource: '' });
    for (const k of ['type', 'prixVenteForce', 'composants', 'actif', 'id', 'espace']) assert.ok(!(k in a), k);
  });
  test('E6 ligne de texte : ni unite ni prixAchat dans l\'envoi', () => {
    const a = F.articleACreer({ libelle: 'Mention', familleId: 'f6a', unite: 'u', prixAchat: '100' }, 'texte');
    assert.ok(!('unite' in a) && !('prixAchat' in a));
    assert.equal(a.familleId, 'f6a');
  });
});

describe('E7 modification : seulement les champs changés', () => {
  test('E7 rien de changé = patch vide ; 100 lu et « 100,00 » tapé = pas changé ; null et vide = pas changé', () => {
    const a = lu();
    assert.deepEqual(F.patchArticle(saisieDe(a), a, 'type01'), {});
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), prixAchat: '100', marge: '20,0', reference: '  ', code: '' }, a, 'type01'), {});
  });
  test('E7 prix seul changé → { prixAchat: \'110\' } (le texte tapé, lu par le serveur)', () => {
    const a = lu();
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), prixAchat: '110' }, a, 'type01'), { prixAchat: '110' });
  });
  test('E7 textes comparés après nettoyage des espaces ; une valeur illisible part (le serveur dira pourquoi) ; vider la marge part', () => {
    const a = lu();
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), libelle: '  Prise   double ' }, a, 'type01'), {});
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), prixAchat: 'abc' }, a, 'type01'), { prixAchat: 'abc' });
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), marge: '' }, a, 'type01'), { marge: '' });
    assert.deepEqual(F.patchArticle({ ...saisieDe(a), familleId: 'f1' }, a, 'type01'), { familleId: 'f1' });
  });
  test('E7 un champ caché ne part jamais ; jamais de clé type', () => {
    const a = lu({ type: 'texte', unite: null, prixAchat: null, familleId: 'f6a' });
    const p = F.patchArticle({ ...saisieDe(a), unite: 'u', prixAchat: '999', libelle: 'Autre' }, a, 'texte');
    assert.deepEqual(p, { libelle: 'Autre' });
    assert.ok(!('type' in F.patchArticle({ ...saisieDe(lu()), libelle: 'X' }, lu(), 'type01')));
  });
  test('E7 article sans unité (ancien texte) rangé dans une famille non texte : le menu montre « u », donc unite part', () => {
    const a = lu({ type: 'texte', unite: null, familleId: '' });
    const p = F.patchArticle({ ...saisieDe(a), familleId: 'f1a', unite: 'u' }, a, F.typeEffectif(FAMILLES, 'f1a', a.type));
    assert.equal(p.unite, 'u');
    assert.equal(p.familleId, 'f1a');
  });
});

describe('E6 type déduit de la famille', () => {
  test('E6 type de la famille de premier niveau ; sous-famille = celui de son parent ; sans type ni famille = type lu', () => {
    assert.equal(F.typeFamille(FAMILLES, 'f1a'), 'type01');
    assert.equal(F.typeFamille(FAMILLES, 'f6a'), 'texte');
    assert.equal(F.typeFamille(FAMILLES, 'f8'), null);
    assert.equal(F.typeFamille(FAMILLES, ''), null);
    assert.equal(F.typeEffectif(FAMILLES, 'f3', ''), 'compose');
    assert.equal(F.typeEffectif(FAMILLES, 'f8', 'texte'), 'texte'); // famille non classée : le type lu de l'article
    assert.equal(F.typeEffectif(FAMILLES, '', 'texte'), 'texte');
    assert.equal(F.typeEffectif(FAMILLES, 'f1a', 'texte'), 'type01');
    assert.ok(F.sansPrixNiUnite('texte'));
    assert.deepEqual(F.champsVisibles('texte'), ['libelle', 'familleId', 'marge', 'code', 'tauxTva', 'reference', 'marque', 'urlSource']);
  });
});

describe('E3 unités : la liste du serveur, telle quelle', () => {
  test('E3 valeurs du serveur, m2 et m3 affichés m² et m³ ; défaut u ; unité actuelle gardée si elle manque à la liste', () => {
    const unites = F.unitesValides(['u', 'm2', 'm3', 'h', 'semaine', 'mois', '', null, 'u']);
    assert.deepEqual(unites, ['u', 'm2', 'm3', 'h', 'semaine', 'mois']);
    assert.equal(F.libelleUnite('m2'), 'm²');
    assert.equal(F.libelleUnite('m3'), 'm³');
    assert.equal(F.libelleUnite('ens'), 'ens');
    assert.equal(F.uniteParDefaut(unites), 'u');
    assert.equal(F.uniteParDefaut(['h', 'jour']), 'h');
    assert.deepEqual(F.optionsUnite(['u', 'h'], 'kg'), ['u', 'h', 'kg']);
    assert.deepEqual(F.optionsUnite(['u', 'h'], 'h'), ['u', 'h']);
    assert.ok(!F.optionsUnite(unites).includes('Autre…'));
  });
});

describe('E2 aperçu du prix de vente', () => {
  test('E2 100 € à 20 % → 120,00 € ; marge vide = 20 % ; vide ou illisible → « — » ; texte ou ouvrage → « — »', () => {
    assert.match(F.apercuPrixVente('100', '20', 'type01'), /^120,00\s€$/);
    assert.match(F.apercuPrixVente('100', '', 'type01'), /^120,00\s€$/);
    assert.match(F.apercuPrixVente('100,00', '50', null), /^150,00\s€$/);
    assert.equal(F.apercuPrixVente('', '20', 'type01'), '—');
    assert.equal(F.apercuPrixVente('abc', '20', 'type01'), '—');
    assert.equal(F.apercuPrixVente('100', 'x', 'type01'), '—');
    assert.equal(F.apercuPrixVente('100', '20', 'texte'), '—');
    assert.equal(F.apercuPrixVente('100', '20', 'compose'), '—');
  });
  test('A50-E1 aperçu pendant la saisie avec les réglages de l\'espace : 100 € marge vide → 125,00 € (majoration 25 %), 133,33 € (calcul comptable 25 %) ; aide « Vide : 25 % »', () => {
    const maj = { marge: 25, modeMarge: 'majoration' };
    const compta = { marge: 25, modeMarge: 'marge_vente' };
    assert.match(F.apercuPrixVente('100', '', 'type01', null, maj), /^125,00\s€$/);
    assert.match(F.apercuPrixVente('100', '', 'type01', null, compta), /^133,33\s€$/);
    assert.match(F.apercuPrixVente('100', '20', 'type01', null, compta), /^125,00\s€$/); // marge saisie : le mode réglé s'applique
    assert.match(F.apercuPrixVente('100', '', 'type01', null, null), /^120,00\s€$/);
    assert.match(F.aideMarge(maj), /^Vide : 25\s%$/);
    assert.match(F.aideMarge(compta), /^Vide : 25\s% \(calcul comptable\)$/);
    assert.match(F.aideMarge(null), /^Vide : 20\s%$/);
  });
  test('E2 prix forcé (relecture Fable de la PR 791) : le prix du serveur suivi de « (prix fixé) », même si la saisie du prix change', () => {
    const a = lu({ prixVenteForce: 150, prixVente: 150 });
    assert.match(F.apercuPrixVente('100,00', '20', 'type01', a), /^150,00\s€ \(prix fixé\)$/);
    assert.match(F.apercuPrixVente('200', '50', 'type01', a), /^150,00\s€ \(prix fixé\)$/);
  });
  test('E2 modification : prix d\'achat et marge inchangés → le prix rendu par le serveur ; changés → l\'aperçu suit la saisie', () => {
    const a = lu({ prixVente: 121 }); // valeur du serveur volontairement différente du calcul : elle est reprise telle quelle
    assert.match(F.apercuPrixVente('100,00', '20', 'type01', a), /^121,00\s€$/);
    assert.match(F.apercuPrixVente('110', '20', 'type01', a), /^132,00\s€$/);
    assert.match(F.apercuPrixVente('100', '30', 'type01', a), /^130,00\s€$/);
  });
});

describe('E4 refus du serveur répartis sous les champs', () => {
  test('E4 chaque clé sous son champ, `general` et les clés sans champ dans la zone générale, premier champ dans l\'ordre de l\'écran, « Plus… » déplié pour l\'adresse', () => {
    const r = F.repartirErreurs({ urlSource: 'U.', libelle: 'L.', prixAchat: 'P.', tauxTva: 'T.', general: 'G.', attendu: 'A.' });
    assert.deepEqual(r.parChamp, { urlSource: 'U.', libelle: 'L.', prixAchat: 'P.', tauxTva: 'T.' });
    assert.deepEqual(r.general, ['G.', 'A.']);
    assert.equal(r.premier, 'libelle');
    assert.equal(r.rares, true);
  });
  test('E4 type sous la famille ; champ caché → zone générale ; messages non textes ignorés', () => {
    const r = F.repartirErreurs({ type: 'Ty.', unite: 'Un.', code: 42 }, ['unite', 'prixAchat']);
    assert.deepEqual(r.parChamp, { familleId: 'Ty.' });
    assert.deepEqual(r.general, ['Un.']);
    assert.equal(r.rares, false);
    assert.deepEqual(F.repartirErreurs(undefined), { parChamp: {}, general: [], premier: null, rares: false });
  });
});

describe('E2 familles proposées dans la fiche', () => {
  test('E2 chemins « Parent › Sous-famille », familles actives seulement, groupées par famille de premier niveau', () => {
    const g = F.groupesFamilles(FAMILLES, '');
    assert.deepEqual(g.map((x) => x.titre), ['Fournitures', 'Ouvrages', 'Textes', 'Sans type']);
    assert.deepEqual(g[0].resultats.map((r) => r.libelle), ['Fournitures', 'Fournitures › Électricité']);
    const e = F.groupesFamilles(FAMILLES, 'electr');
    assert.deepEqual(e.flatMap((x) => x.resultats.map((r) => r.id)), ['f1a']);
  });
  test('E2 la famille actuelle de l\'article reste proposée même désactivée, avec « (désactivée) »', () => {
    const g = F.groupesFamilles(FAMILLES, '', 'f1b');
    assert.ok(g[0].resultats.some((r) => r.id === 'f1b' && r.libelle === 'Fournitures › Plomberie (désactivée)'));
    const h = F.groupesFamilles(FAMILLES, '', 'f7a'); // parent désactivé : seule la famille actuelle
    assert.deepEqual(h.find((x) => x.titre === 'Divers').resultats.map((r) => r.id), ['f7a']);
    assert.equal(F.libelleFamille(FAMILLES, 'f7'), 'Divers (désactivée)');
  });
  test('E9 la phrase de confirmation est celle de Devis 0.1.0 ; nombres lus remis en texte français', () => {
    assert.match(F.MESSAGE_DESACTIVER, /^Un article ne se supprime jamais : il se désactive\./);
    assert.equal(F.enTexte(100, 2), '100,00');
    assert.equal(F.enTexte(5.5), '5,5');
    assert.equal(F.enTexte(null), '');
  });
});
