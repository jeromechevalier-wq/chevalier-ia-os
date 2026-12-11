// Prévisionnel PR 2 : reconnaître les lignes d'un fichier redéposé (critères 2.1 à 2.7). Code pur : objets simples, aucun réseau, aucune base. Données inventées.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { lireClasseur } from '../functions/src/previsionnel/index.js';
import { rapprocher, repondre, appliquerReponses, normaliser, cleLigne } from '../functions/src/previsionnel/rapprochement.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

/** Un « classeur lu » minimal : rubriques = [{ titre, lignes: [[libellé, compte, valeurs]] }]. Les numéros de ligne sont posés ici, dans l'ordre. */
function fichier(rubriques) {
  let n = 1; const lignes = [], rubs = [];
  for (const r of rubriques) {
    const titre = n++; lignes.push({ ligne: titre, rubriqueLigne: null, libelle: r.titre, compte: null, calculee: true, valeurs: {} });
    const nums = [];
    for (const [libelle, compte, valeurs] of r.lignes) { lignes.push({ ligne: n, rubriqueLigne: titre, libelle, compte: compte ?? null, calculee: false, valeurs: valeurs ?? {} }); nums.push(n++); }
    rubs.push({ ligne: titre, titre: r.titre, plage: { debut: nums[0], fin: nums[nums.length - 1] }, lignes: nums, horsSomme: [] });
    n++; // une ligne blanche
  }
  return { rubriques: rubs, lignes };
}
/** Le « connu » : mêmes lignes, avec identifiants stables (1, 2, 3…). */
function connuDe(rubriques, o = {}) {
  let id = 1; const lignes = [];
  const rubs = rubriques.map((r, i) => {
    for (const [libelle, compte, valeurs] of r.lignes) lignes.push({ id: id++, rubriqueId: 100 + i, libelle, compte: compte ?? null, calculee: false, valeurs: valeurs ?? {} });
    return { id: 100 + i, titre: r.titre };
  });
  return { rubriques: rubs, lignes, moisValides: o.moisValides ?? [], reponses: o.reponses ?? [] };
}
const R1 = () => ({ titre: 'PRODUITS', lignes: [['Produit A', '700000', { 1: 10000, 2: 20000 }], ['Produit B', '700100', { 1: 30000, 2: 40000 }], ['Produit C', '700200', { 1: 50000, 2: 60000 }]] });
const R2 = () => ({ titre: 'CHARGES', lignes: [['Loyer', '613000', { 1: 90000, 2: 90000 }], ['Assurance', '616000', { 1: 12000, 2: 12000 }]] });

describe('Prévisionnel PR 2 : rapprochement', () => {
  test('2.1 lignes décalées : des lignes ajoutées au milieu, les autres restent « inchangées » (le numéro de ligne ne sert pas)', () => {
    const connu = connuDe([R1(), R2()]);
    const r1 = R1(); r1.lignes.splice(1, 0, ['Produit nouveau', '700900', {}], ['Autre ajout', '700901', {}]);
    const r = rapprocher(fichier([r1, R2()]), connu);
    assert.equal(r.inchanges.length, 5);
    assert.deepEqual(r.inchanges.map((x) => x.id).sort(), [1, 2, 3, 4, 5]);
    assert.deepEqual(r.nouveaux.map((x) => x.libelle), ['Produit nouveau', 'Autre ajout']);
    assert.deepEqual(r.disparus, []); assert.deepEqual(r.questions, []); assert.deepEqual(r.douteux, []);
    // un libellé écrit autrement (accents, casse, espaces) est la même clé
    assert.equal(normaliser('  Frais   GÉNÉRAUX '), 'frais generaux');
    assert.equal(cleLigne('Produits', ' Électricité  EDF ', '606 000'), 'produits|electricite edf|606000');
    assert.equal(cleLigne('Produits', 'x', null), 'produits|x|');
    assert.deepEqual(reseau, []);
  });

  test('2.2 renommée probable : parmi les restantes d\'une rubrique, mêmes montants passés, même compte ou nom très proche → une question, jamais un choix seul', () => {
    const connu = connuDe([R1(), R2()], { moisValides: [1, 2] });
    // montants passés identiques, nom et compte différents
    const a = R1(); a.lignes[1] = ['Vente conseil', '709999', { 1: 30000, 2: 40000 }];
    let r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'meme-ligne'); assert.deepEqual(r.questions[0].indices, ['montants']);
    assert.equal(r.questions[0].ligneId, 2);
    assert.equal(r.douteux.length, 1); assert.equal(r.inchanges.length, 4); assert.deepEqual(r.nouveaux, []); assert.deepEqual(r.disparus, []);
    // même compte, montants différents
    const b = R1(); b.lignes[1] = ['Vente de conseil', '700100', { 1: 1, 2: 2 }];
    r = rapprocher(fichier([b, R2()]), connuDe([R1(), R2()], { moisValides: [1, 2] }));
    assert.deepEqual(r.questions[0].indices, ['compte']);
    // nom très proche (sans compte ni montants communs)
    const c = R1(); c.lignes[1] = ['Produit B bis', '711111', { 1: 7, 2: 8 }];
    r = rapprocher(fichier([c, R2()]), connu);
    assert.deepEqual(r.questions[0].indices, ['nom']);
    // « Produit 1 » et « Produit 2 » : les nombres diffèrent, pas proches ; et plusieurs restantes sans rien en commun : pas de question
    const d = connuDe([{ titre: 'X', lignes: [['Produit 1', null], ['Autre chose', null]] }]);
    r = rapprocher(fichier([{ titre: 'X', lignes: [['Produit 2', null], ['Encore autre', null]] }]), d);
    assert.equal(r.questions.length, 0); assert.equal(r.nouveaux.length, 2); assert.equal(r.disparus.length, 2);
    // une ligne dans une AUTRE rubrique n'est jamais rapprochée
    const e = R2(); e.lignes.push(['Vente conseil', '709999', { 1: 30000, 2: 40000 }]);
    r = rapprocher(fichier([{ titre: 'PRODUITS', lignes: [R1().lignes[0], R1().lignes[2]] }, e]), connu);
    assert.equal(r.questions.length, 0);
  });

  test('2.3 disparue et nouvelle : une ligne disparue et une ligne nouvelle dans la même rubrique → une question', () => {
    const connu = connuDe([R1(), R2()]);
    const a = R1(); a.lignes[2] = ['Tout autre intitulé', null, { 1: 5 }];
    const r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.deepEqual(r.questions[0].indices, ['seule-paire']);
    assert.match(r.questions[0].texte, /Produit C/);
    assert.deepEqual(r.douteux.map((x) => x.candidats), [[3]]);
    // seule une nouvelle, sans disparue : simplement nouvelle ; seule une disparue : simplement disparue
    const b = R1(); b.lignes.push(['Ajout', null, {}]);
    let r2 = rapprocher(fichier([b, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.equal(r2.nouveaux.length, 1);
    r2 = rapprocher(fichier([{ titre: 'PRODUITS', lignes: R1().lignes.slice(0, 2) }, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.deepEqual(r2.disparus.map((x) => x.id), [3]);
  });

  test('2.4 rubrique renommée : reconnue à son contenu (la majorité de ses lignes), UNE seule question sur le titre ; les lignes ne sont pas douteuses', () => {
    const connu = connuDe([R1(), R2()]);
    const a = R1(); a.titre = 'VENTES';
    const r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'rubrique-renommee');
    assert.equal(r.questions[0].titreFichier, 'VENTES'); assert.equal(r.questions[0].titreConnu, 'PRODUITS');
    assert.equal(r.inchanges.length, 5); assert.deepEqual(r.douteux, []); assert.deepEqual(r.nouveaux, []);
    assert.deepEqual(r.rubriques.renommees.map((x) => [x.ancienTitre, x.nouveauTitre]), [['PRODUITS', 'VENTES']]);
    // pas la majorité des lignes en commun : une nouvelle rubrique, et l'ancienne a disparu
    const b = { titre: 'VENTES', lignes: [R1().lignes[0], ['Z1', null], ['Z2', null]] };
    const r2 = rapprocher(fichier([b, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.deepEqual(r2.rubriques.nouvelles.map((x) => x.titre), ['VENTES']); assert.deepEqual(r2.rubriques.disparues.map((x) => x.titre), ['PRODUITS']);
    assert.equal(r2.nouveaux.length, 3); assert.equal(r2.disparus.length, 3);
    // réponse « oui » : le nouveau titre devient la clé, plus de question
    const rep = repondre(r.questions[0], 'oui');
    const r3 = rapprocher(fichier([a, R2()]), { ...connu, reponses: [rep] });
    assert.deepEqual(r3.questions, []); assert.equal(r3.inchanges.length, 5); assert.deepEqual(r3.rubriques.renommees, []);
  });

  test('2.5 doublon de nom : deux lignes au même nom dans la même rubrique, sans montants passés → rien n\'est reconnu seul, une question', () => {
    const connu = connuDe([{ titre: 'CHARGES', lignes: [['Intérim', '621000'], ['Loyer', '613000']] }]);
    const a = { titre: 'CHARGES', lignes: [['Intérim', '621000'], ['Intérim', '621000'], ['Loyer', '613000']] };
    const r = rapprocher(fichier([a]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'doublon'); assert.equal(r.questions[0].lignesFichier.length, 2);
    assert.equal(r.douteux.length, 2); assert.deepEqual(r.inchanges.map((x) => x.id), [2]);
    assert.deepEqual(r.nouveaux, []); assert.deepEqual(r.casesChangees, []);
    // avec des montants passés qui les distinguent : reconnues seules
    const c2 = connuDe([{ titre: 'CHARGES', lignes: [['Intérim', '621000', { 1: 100 }], ['Intérim', '621000', { 1: 200 }]] }], { moisValides: [1] });
    const f2 = fichier([{ titre: 'CHARGES', lignes: [['Intérim', '621000', { 1: 200 }], ['Intérim', '621000', { 1: 100 }]] }]);
    const r2 = rapprocher(f2, c2);
    assert.deepEqual(r2.questions, []); assert.deepEqual(r2.inchanges.map((x) => [x.ligne, x.id]).sort(), [[2, 2], [3, 1]]);
    // la réponse (par ordre d'apparition) est enregistrable et rejouée
    const rep = repondre(r.questions[0], { ordre: [1, null] });
    const r3 = rapprocher(fichier([a]), { ...connu, reponses: [rep] });
    assert.deepEqual(r3.questions, []); assert.equal(r3.inchanges.length, 2); assert.equal(r3.nouveaux.length, 1);
    assert.throws(() => repondre(r.questions[0], { ordre: [1] }));
  });

  test('2.6 réponse retenue : enregistrable (le nouveau nom devient la clé, id et corrections suivent la ligne) ; rejouée, elle donne la ligne reconnue sans question ; « non » aussi', () => {
    const connu = connuDe([R1(), R2()]);
    connu.lignes[1].corrections = ['une correction']; // suit la ligne par son id
    const a = R1(); a.lignes[1] = ['Ventes conseil', '700100', {}];
    const r = rapprocher(fichier([a, R2()]), connu);
    const q = r.questions[0];
    const oui = repondre(q, 'oui');
    assert.deepEqual(oui, { type: 'ligne', rubriqueId: 100, ligneId: 2, libelle: 'Ventes conseil', compte: '700100' });
    const maj = appliquerReponses(connu, [oui]);
    assert.equal(maj.lignes[1].libelle, 'Ventes conseil'); assert.equal(maj.lignes[1].id, 2); assert.deepEqual(maj.lignes[1].corrections, ['une correction']);
    assert.equal(connu.lignes[1].libelle, 'Produit B'); // l'original n'est pas touché
    const rejoue = rapprocher(fichier([a, R2()]), { ...connu, reponses: [oui] });
    assert.deepEqual(rejoue.questions, []); assert.deepEqual(rejoue.douteux, []); assert.equal(rejoue.inchanges.length, 5);
    assert.ok(rejoue.inchanges.some((x) => x.ligne === 3 && x.id === 2));
    // « non » : ce n'est pas la même ligne → une nouvelle et une disparue, sans reposer la question
    const non = repondre(q, 'non');
    const r2 = rapprocher(fichier([a, R2()]), { ...connu, reponses: [non] });
    assert.deepEqual(r2.questions, []); assert.equal(r2.nouveaux.length, 1); assert.deepEqual(r2.disparus.map((x) => x.id), [2]);
    // rien n'est écrit sur la ligne douteuse tant qu'on n'a pas répondu : ni case changée, ni inchangée
    const avecValeurs = connuDe([R1(), R2()], { moisValides: [1] });
    const b = R1(); b.lignes[1] = ['Ventes conseil', '700100', { 1: 99 }];
    const r3 = rapprocher(fichier([b, R2()]), avecValeurs);
    assert.equal(r3.douteux.length, 1); assert.ok(!r3.casesChangees.some((x) => x.id === 2)); assert.ok(!r3.inchanges.some((x) => x.id === 2));
  });

  test('2.7 ancien fichier : un mois validé dont toutes les cases remplies par l\'application sont vides → signal ; une seule case qui diffère → pas de signal, une case retouchée', () => {
    const connu = connuDe([R1(), R2()], { moisValides: [1, 2] });
    // le fichier n'a plus rien en février
    const vide = (r) => ({ ...r, lignes: r.lignes.map(([l, c, v]) => [l, c, { 1: v[1] }]) });
    let r = rapprocher(fichier([vide(R1()), vide(R2())]), connu);
    assert.equal(r.ancienFichier.signal, true); assert.deepEqual(r.ancienFichier.mois, [2]); assert.deepEqual(r.casesChangees, []);
    // une seule case de février diffère
    const a = R1(); a.lignes[0] = ['Produit A', '700000', { 1: 10000, 2: 20001 }];
    r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.ancienFichier.signal, false);
    assert.deepEqual(r.casesChangees, [{ ligne: 2, id: 1, mois: 2, ancien: 20000, nouveau: 20001 }]);
    // une case retouchée par rapport à rien : un mois inconnu de l'application n'est pas comparé ; une case calculée ni une ligne douteuse non plus
    const b = R1(); b.lignes[0] = ['Produit A', '700000', { 1: 10000, 2: 20000, 5: 777 }];
    r = rapprocher(fichier([b, R2()]), connu);
    assert.deepEqual(r.casesChangees, []);
    const f = fichier([R1(), R2()]); f.lignes[0].valeurs = { 1: 5 }; // la ligne de titre (calculée)
    assert.deepEqual(rapprocher(f, connu).casesChangees, []);
    // égalité au centime : un centime d'écart est une case retouchée
    const c = R1(); c.lignes[1] = ['Produit B', '700100', { 1: 30001, 2: 40000 }];
    assert.equal(rapprocher(fichier([c, R2()]), connu).casesChangees.length, 1);
  });

  test('2.1 sur un vrai classeur lu : le même fichier relu donne toutes les lignes « inchangées », aucune case retouchée', () => {
    const lu = lireClasseur(fabriquerClasseur().octets);
    const connu = {
      rubriques: lu.rubriques.map((r) => ({ id: r.ligne, titre: r.titre })),
      lignes: lu.lignes.filter((l) => l.rubriqueLigne !== null && !l.calculee).map((l) => ({ id: l.ligne, rubriqueId: l.rubriqueLigne, libelle: l.libelle, compte: l.compte, valeurs: l.valeurs })),
      moisValides: [1, 2, 3], reponses: [],
    };
    const r = rapprocher(lu, connu);
    assert.equal(r.inchanges.length, connu.lignes.length); assert.ok(r.inchanges.length >= 100);
    assert.deepEqual([r.nouveaux, r.disparus, r.douteux, r.questions, r.casesChangees], [[], [], [], [], []]);
    assert.equal(r.ancienFichier.signal, false);
  });
});
