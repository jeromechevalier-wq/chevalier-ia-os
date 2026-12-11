// Prévisionnel PR 2 : reconnaître les lignes d'un fichier redéposé (critères 2.1 à 2.7). Code pur : objets simples, aucun réseau, aucune base. Données inventées.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { lireClasseur, ErreurPrevisionnel } from '../functions/src/previsionnel/index.js';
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
const R1 = () => ({ titre: 'RUBRIQUE 1', lignes: [['Poste A', '700009', { 1: 10000, 2: 20000 }], ['Poste B', '700019', { 1: 30000, 2: 40000 }], ['Poste C', '700029', { 1: 50000, 2: 60000 }]] });
const R2 = () => ({ titre: 'RUBRIQUE 2', lignes: [['Poste D', '613009', { 1: 90000, 2: 90000 }], ['Poste E', '616009', { 1: 12000, 2: 12000 }]] });

describe('Prévisionnel PR 2 : rapprochement', () => {
  test('2.1 lignes décalées : des lignes ajoutées au milieu, les autres restent « inchangées » (le numéro de ligne ne sert pas)', () => {
    const connu = connuDe([R1(), R2()]);
    const r1 = R1(); r1.lignes.splice(1, 0, ['Poste nouveau', '700909', {}], ['Poste ajout 2', '700919', {}]);
    const r = rapprocher(fichier([r1, R2()]), connu);
    assert.equal(r.inchanges.length, 5);
    assert.deepEqual(r.inchanges.map((x) => x.id).sort(), [1, 2, 3, 4, 5]);
    assert.deepEqual(r.nouveaux.map((x) => x.libelle), ['Poste nouveau', 'Poste ajout 2']);
    assert.deepEqual(r.disparus, []); assert.deepEqual(r.questions, []); assert.deepEqual(r.douteux, []);
    // un libellé écrit autrement (accents, casse, espaces) est la même clé
    assert.equal(normaliser('  Rubrique   GÉNÉRALE '), 'rubrique generale');
    assert.equal(cleLigne('Produits', '  Poste   Électrique ', '606 009'), 'produits|poste electrique|606009');
    assert.equal(cleLigne('Produits', 'x', null), 'produits|x|');
    assert.deepEqual(reseau, []);
  });

  test('2.2 renommée probable : parmi les restantes d\'une rubrique, mêmes montants passés, même compte ou nom très proche → une question, jamais un choix seul', () => {
    const connu = connuDe([R1(), R2()], { moisValides: [1, 2] });
    // montants passés identiques, nom et compte différents
    const a = R1(); a.lignes[1] = ['Prestation 7', '709909', { 1: 30000, 2: 40000 }];
    let r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'meme-ligne'); assert.deepEqual(r.questions[0].indices, ['montants']);
    assert.equal(r.questions[0].ligneId, 2);
    assert.equal(r.douteux.length, 1); assert.equal(r.inchanges.length, 4); assert.deepEqual(r.nouveaux, []); assert.deepEqual(r.disparus, []);
    // même compte, montants différents
    const b = R1(); b.lignes[1] = ['Prestation 8', '700019', { 1: 1, 2: 2 }];
    r = rapprocher(fichier([b, R2()]), connuDe([R1(), R2()], { moisValides: [1, 2] }));
    assert.deepEqual(r.questions[0].indices, ['compte']);
    // nom très proche (sans compte ni montants communs)
    const c = R1(); c.lignes[1] = ['Poste B bis', '711119', { 1: 7, 2: 8 }];
    r = rapprocher(fichier([c, R2()]), connu);
    assert.deepEqual(r.questions[0].indices, ['nom']);
    // « Poste 1 » et « Poste 2 » : les nombres diffèrent, pas proches ; et plusieurs restantes sans rien en commun : pas de question
    const d = connuDe([{ titre: 'RUBRIQUE X', lignes: [['Poste 1', null], ['Autre intitulé', null]] }]);
    r = rapprocher(fichier([{ titre: 'RUBRIQUE X', lignes: [['Poste 2', null], ['Encore autre', null]] }]), d);
    assert.equal(r.questions.length, 0); assert.equal(r.nouveaux.length, 2); assert.equal(r.disparus.length, 2);
    // une ligne dans une AUTRE rubrique n'est jamais rapprochée
    const e = R2(); e.lignes.push(['Prestation 7', '709909', { 1: 30000, 2: 40000 }]);
    r = rapprocher(fichier([{ titre: 'RUBRIQUE 1', lignes: [R1().lignes[0], R1().lignes[2]] }, e]), connu);
    assert.equal(r.questions.length, 0);
  });

  test('2.3 disparue et nouvelle : une ligne disparue et une ligne nouvelle dans la même rubrique → une question', () => {
    const connu = connuDe([R1(), R2()]);
    const a = R1(); a.lignes[2] = ['Tout autre intitulé', null, { 1: 5 }];
    const r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.deepEqual(r.questions[0].indices, ['seule-paire']);
    assert.match(r.questions[0].texte, /Poste C/);
    assert.deepEqual(r.douteux.map((x) => x.candidats), [[3]]);
    // seule une nouvelle, sans disparue : simplement nouvelle ; seule une disparue : simplement disparue
    const b = R1(); b.lignes.push(['Ajout', null, {}]);
    let r2 = rapprocher(fichier([b, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.equal(r2.nouveaux.length, 1);
    r2 = rapprocher(fichier([{ titre: 'RUBRIQUE 1', lignes: R1().lignes.slice(0, 2) }, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.deepEqual(r2.disparus.map((x) => x.id), [3]);
  });

  test('2.4 rubrique renommée : reconnue à son contenu (la majorité de ses lignes), UNE seule question sur le titre ; les lignes ne sont pas douteuses', () => {
    const connu = connuDe([R1(), R2()]);
    const a = R1(); a.titre = 'RUBRIQUE 9';
    const r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'rubrique-renommee');
    assert.equal(r.questions[0].titreFichier, 'RUBRIQUE 9'); assert.equal(r.questions[0].titreConnu, 'RUBRIQUE 1');
    assert.equal(r.inchanges.length, 5); assert.deepEqual(r.douteux, []); assert.deepEqual(r.nouveaux, []);
    assert.deepEqual(r.rubriques.renommees.map((x) => [x.ancienTitre, x.nouveauTitre]), [['RUBRIQUE 1', 'RUBRIQUE 9']]);
    // pas la majorité des lignes en commun : une nouvelle rubrique, et l'ancienne a disparu
    const b = { titre: 'RUBRIQUE 9', lignes: [R1().lignes[0], ['Poste Z1', null], ['Poste Z2', null]] };
    const r2 = rapprocher(fichier([b, R2()]), connu);
    assert.equal(r2.questions.length, 0); assert.deepEqual(r2.rubriques.nouvelles.map((x) => x.titre), ['RUBRIQUE 9']); assert.deepEqual(r2.rubriques.disparues.map((x) => x.titre), ['RUBRIQUE 1']);
    assert.equal(r2.nouveaux.length, 3); assert.equal(r2.disparus.length, 3);
    // réponse « oui » : le nouveau titre devient la clé, plus de question
    const rep = repondre(r.questions[0], 'oui');
    const r3 = rapprocher(fichier([a, R2()]), { ...connu, reponses: [rep] });
    assert.deepEqual(r3.questions, []); assert.equal(r3.inchanges.length, 5); assert.deepEqual(r3.rubriques.renommees, []);
  });

  test('2.5 doublon de nom : deux lignes au même nom dans la même rubrique, sans montants passés → rien n\'est reconnu seul, une question', () => {
    const connu = connuDe([{ titre: 'RUBRIQUE 2', lignes: [['Poste F', '621009'], ['Poste D', '613009']] }]);
    const a = { titre: 'RUBRIQUE 2', lignes: [['Poste F', '621009'], ['Poste F', '621009'], ['Poste D', '613009']] };
    const r = rapprocher(fichier([a]), connu);
    assert.equal(r.questions.length, 1); assert.equal(r.questions[0].type, 'doublon'); assert.equal(r.questions[0].lignesFichier.length, 2);
    assert.equal(r.douteux.length, 2); assert.deepEqual(r.inchanges.map((x) => x.id), [2]);
    assert.deepEqual(r.nouveaux, []); assert.deepEqual(r.casesChangees, []);
    // avec des montants passés qui les distinguent : reconnues seules
    const c2 = connuDe([{ titre: 'RUBRIQUE 2', lignes: [['Poste F', '621009', { 1: 100 }], ['Poste F', '621009', { 1: 200 }]] }], { moisValides: [1] });
    const f2 = fichier([{ titre: 'RUBRIQUE 2', lignes: [['Poste F', '621009', { 1: 200 }], ['Poste F', '621009', { 1: 100 }]] }]);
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
    const a = R1(); a.lignes[1] = ['Prestation 7', '700019', {}];
    const r = rapprocher(fichier([a, R2()]), connu);
    const q = r.questions[0];
    const oui = repondre(q, 'oui');
    assert.deepEqual(oui, { type: 'ligne', rubriqueId: 100, ligneId: 2, libelle: 'Prestation 7', compte: '700019' });
    const maj = appliquerReponses(connu, [oui]);
    assert.equal(maj.lignes[1].libelle, 'Prestation 7'); assert.equal(maj.lignes[1].id, 2); assert.deepEqual(maj.lignes[1].corrections, ['une correction']);
    assert.equal(connu.lignes[1].libelle, 'Poste B'); // l'original n'est pas touché
    const rejoue = rapprocher(fichier([a, R2()]), { ...connu, reponses: [oui] });
    assert.deepEqual(rejoue.questions, []); assert.deepEqual(rejoue.douteux, []); assert.equal(rejoue.inchanges.length, 5);
    assert.ok(rejoue.inchanges.some((x) => x.ligne === 3 && x.id === 2));
    // « non » : ce n'est pas la même ligne → une nouvelle et une disparue, sans reposer la question
    const non = repondre(q, 'non');
    const r2 = rapprocher(fichier([a, R2()]), { ...connu, reponses: [non] });
    assert.deepEqual(r2.questions, []); assert.equal(r2.nouveaux.length, 1); assert.deepEqual(r2.disparus.map((x) => x.id), [2]);
    // rien n'est écrit sur la ligne douteuse tant qu'on n'a pas répondu : ni case changée, ni inchangée
    const avecValeurs = connuDe([R1(), R2()], { moisValides: [1] });
    const b = R1(); b.lignes[1] = ['Prestation 7', '700019', { 1: 99 }];
    const r3 = rapprocher(fichier([b, R2()]), avecValeurs);
    assert.equal(r3.douteux.length, 1); assert.ok(!r3.casesChangees.some((x) => x.ligne === 3)); assert.ok(!r3.inchanges.some((x) => x.id === 2));
  });

  test('2.7 ancien fichier : un mois validé dont toutes les cases remplies par l\'application sont vides → signal ; une seule case qui diffère → pas de signal, une case retouchée', () => {
    const connu = connuDe([R1(), R2()], { moisValides: [1, 2] });
    // le fichier n'a plus rien en février
    const vide = (r) => ({ ...r, lignes: r.lignes.map(([l, c, v]) => [l, c, { 1: v[1] }]) });
    let r = rapprocher(fichier([vide(R1()), vide(R2())]), connu);
    assert.equal(r.ancienFichier.signal, true); assert.deepEqual(r.ancienFichier.mois, [2]); assert.deepEqual(r.casesChangees, []);
    // une seule case de février diffère
    const a = R1(); a.lignes[0] = ['Poste A', '700009', { 1: 10000, 2: 20001 }];
    r = rapprocher(fichier([a, R2()]), connu);
    assert.equal(r.ancienFichier.signal, false);
    assert.deepEqual(r.casesChangees, [{ ligne: 2, mois: 2, ancienne: 20000, nouvelle: 20001 }]);
    // une case retouchée par rapport à rien : un mois inconnu de l'application n'est pas comparé ; une case calculée ni une ligne douteuse non plus
    const b = R1(); b.lignes[0] = ['Poste A', '700009', { 1: 10000, 2: 20000, 5: 777 }];
    r = rapprocher(fichier([b, R2()]), connu);
    assert.deepEqual(r.casesChangees, []);
    const f = fichier([R1(), R2()]); f.lignes[0].valeurs = { 1: 5 }; // la ligne de titre (calculée)
    assert.deepEqual(rapprocher(f, connu).casesChangees, []);
    // égalité au centime : un centime d'écart est une case retouchée
    const c = R1(); c.lignes[1] = ['Poste B', '700019', { 1: 30001, 2: 40000 }];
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

  test('2.8 changement d\'année : ni signal « ancien fichier » ni case retouchée, lignes rapprochées par la clé pour reprendre les correspondances', () => {
    const connu = { ...connuDe([R1(), R2()], { moisValides: [1, 2] }), annee: 2025 };
    const f = fichier([{ titre: 'RUBRIQUE 1', lignes: R1().lignes.map(([l, c]) => [l, c, { 1: 1 }]) }, { titre: 'RUBRIQUE 2', lignes: R2().lignes.map(([l, c]) => [l, c, {}]) }]);
    f.annee = 2026;
    const r = rapprocher(f, connu);
    assert.equal(r.nouvelleAnnee, true); assert.equal(r.ancienFichier.signal, false); assert.deepEqual(r.casesChangees, []);
    assert.deepEqual(r.inchanges.map((x) => x.id).sort(), [1, 2, 3, 4, 5]); // les identifiants (donc correspondances compte → ligne, matricule → ligne) suivent
    f.annee = 2025; // même année : les cases comptent
    assert.equal(rapprocher(f, connu).nouvelleAnnee, false);
    assert.ok(rapprocher(f, connu).casesChangees.length > 0);
  });

  test('2.9 cases retouchées : vide → montant, montant → vide, montant modifié ; une formule modifiée n\'en donne aucune ; forme { ligne, mois, ancienne, nouvelle }', () => {
    const connu = connuDe([{ titre: 'RUBRIQUE 1', lignes: [['Poste A', null, { 1: 100, 2: 200 }], ['Poste B', null, { 1: 100, 2: 200 }], ['Poste C', null, { 1: 100, 2: 200 }], ['Poste D', null, { 1: 500, 2: 200 }]] }], { moisValides: [1, 2, 3] });
    const f = fichier([{ titre: 'RUBRIQUE 1', lignes: [['Poste A', null, { 1: 100, 2: 200, 3: 300 }], ['Poste B', null, { 1: 100 }], ['Poste C', null, { 1: 999, 2: 200 }], ['Poste D', null, { 1: 501, 2: 200 }]] }]);
    f.lignes.find((l) => l.libelle === 'Poste C').formules = { 1: '=A1+B1' }; // cette case est une formule modifiée
    const r = rapprocher(f, connu);
    assert.deepEqual(r.casesChangees, [
      { ligne: 2, mois: 3, ancienne: null, nouvelle: 300 },
      { ligne: 3, mois: 2, ancienne: 200, nouvelle: null },
      { ligne: 5, mois: 1, ancienne: 500, nouvelle: 501 },
    ]);
  });

  test('2.4 deux rubriques au même titre : départagées par leur contenu (jamais par l\'ordre), sinon une question ; l\'identifiant de la question de titre contient la rubrique', () => {
    const X = { titre: 'DOUBLE', lignes: [['Poste X1', null], ['Poste X2', null]] }, Y = { titre: 'DOUBLE', lignes: [['Poste Y1', null], ['Poste Y2', null]] };
    const connu = connuDe([X, Y]);
    const r = rapprocher(fichier([Y, X]), connu); // ordre inversé
    assert.deepEqual(r.inchanges.map((x) => [x.ligne, x.id]), [[2, 3], [3, 4], [6, 1], [7, 2]]); assert.deepEqual(r.questions, []);
    // aucun contenu commun : une question, lignes douteuses, rien de disparu
    const Z = { titre: 'DOUBLE', lignes: [['Poste Z1', null], ['Poste Z2', null]] }, W = { titre: 'DOUBLE', lignes: [['Poste W1', null], ['Poste W2', null]] };
    const r2 = rapprocher(fichier([Z, W]), connu);
    assert.equal(r2.questions.length, 1); assert.equal(r2.questions[0].type, 'rubrique-ambigue'); assert.equal(r2.douteux.length, 4);
    assert.deepEqual(r2.rubriques.disparues, []); assert.deepEqual(r2.nouveaux, []);
    const rep = repondre(r2.questions[0], { ordre: [101, 100] });
    const r3 = rapprocher(fichier([Z, W]), { ...connu, reponses: [rep] });
    assert.deepEqual(r3.questions.filter((q) => q.type === 'rubrique-ambigue'), []); assert.deepEqual(r3.rubriques.reconnues.map((x) => x.id), [101, 100]);
    const q = rapprocher(fichier([{ titre: 'AUTRE NOM', lignes: R1().lignes }, R2()]), connuDe([R1(), R2()])).questions[0];
    assert.match(q.id, /^rub:100:/);
  });

  test('2.1 rubriques imbriquées : les lignes d\'une rubrique sont celles qui la désignent (rubriqueLigne), pas toute sa plage', () => {
    const classeur = {
      rubriques: [{ ligne: 1, titre: 'GRANDE', lignes: [2, 3, 4], plage: {}, horsSomme: [] }, { ligne: 3, titre: 'PETITE', lignes: [4], plage: {}, horsSomme: [] }],
      lignes: [{ ligne: 1, rubriqueLigne: null, libelle: 'GRANDE', calculee: true, valeurs: {} }, { ligne: 2, rubriqueLigne: 1, libelle: 'Poste L2', compte: null, calculee: false, valeurs: {} },
        { ligne: 3, rubriqueLigne: null, libelle: 'PETITE', calculee: true, valeurs: {} }, { ligne: 4, rubriqueLigne: 3, libelle: 'Poste L4', compte: null, calculee: false, valeurs: {} }],
    };
    const connu = { rubriques: [{ id: 1, titre: 'GRANDE' }, { id: 2, titre: 'PETITE' }], lignes: [{ id: 10, rubriqueId: 1, libelle: 'Poste L2', compte: null, valeurs: {} }, { id: 11, rubriqueId: 2, libelle: 'Poste L4', compte: null, valeurs: {} }], moisValides: [] };
    const r = rapprocher(classeur, connu);
    assert.deepEqual(r.inchanges.map((x) => [x.ligne, x.id]), [[2, 10], [4, 11]]); assert.deepEqual([r.nouveaux, r.disparus, r.questions], [[], [], []]);
  });

  test('2.5 une ligne connue homonyme perdue n\'est pas oubliée ; deux nouvelles homonymes sans connue = deux nouvelles sans question', () => {
    const connu = connuDe([{ titre: 'RUBRIQUE 1', lignes: [['Poste F', null, { 1: 100 }], ['Poste F', null, { 1: 200 }]] }], { moisValides: [1] });
    const r = rapprocher(fichier([{ titre: 'RUBRIQUE 1', lignes: [['Poste F', null, { 1: 200 }]] }]), connu);
    assert.deepEqual(r.inchanges.map((x) => x.id), [2]); assert.deepEqual(r.disparus.map((x) => x.id), [1]); assert.deepEqual(r.questions, []);
    const r2 = rapprocher(fichier([{ titre: 'RUBRIQUE 1', lignes: [['Delta', null], ['Delta', null]] }]), connuDe([{ titre: 'RUBRIQUE 1', lignes: [['Alpha 1', null, {}], ['Beta 2', null, {}], ['Gamma 3', null, {}]] }]));
    assert.equal(r2.nouveaux.length, 2); assert.equal(r2.questions.filter((q) => q.type === 'doublon').length, 0);
  });

  test('2.1 lignes hors de toute rubrique : rendues dans « ignorées », jamais en silence', () => {
    const f = fichier([R1()]);
    f.lignes.push({ ligne: 90, rubriqueLigne: null, libelle: 'Poste orphelin', compte: '699909', calculee: false, valeurs: {} });
    const r = rapprocher(f, connuDe([R1()]));
    assert.deepEqual(r.ignorees.map((x) => [x.ligne, x.libelle]), [[90, 'Poste orphelin']]); assert.ok(r.ignorees[0].raison);
  });

  test('2.4 rubrique renommée en attente : ses lignes reconnues sont « provisoires » et leurs cases retouchées ne sont rendues qu\'après la réponse', () => {
    const connu = connuDe([R1()], { moisValides: [1] });
    const a = { titre: 'RUBRIQUE 9', lignes: R1().lignes.map(([l, c, v]) => [l, c, { 1: v[1] + 1, 2: v[2] }]) };
    const r = rapprocher(fichier([a]), connu);
    assert.ok(r.inchanges.every((x) => x.provisoire === true)); assert.deepEqual(r.casesChangees, []);
    const r2 = rapprocher(fichier([a]), { ...connu, reponses: [repondre(r.questions[0], 'oui')] });
    assert.equal(r2.casesChangees.length, 3); assert.ok(r2.inchanges.every((x) => !x.provisoire));
  });

  test('2.6 entrées refusées par une phrase claire (ErreurPrevisionnel), réponses seulement « oui » ou « non », montants en chaîne convertis', () => {
    const connu = connuDe([R1()], { moisValides: [1] }), f = fichier([R1()]);
    const refus = (fn) => assert.throws(fn, (e) => e instanceof ErreurPrevisionnel && e.code === 'entree_invalide' && e.message.length > 10);
    refus(() => rapprocher(null, connu)); refus(() => rapprocher({}, connu)); refus(() => rapprocher(f, null)); refus(() => rapprocher(f, {}));
    refus(() => rapprocher(f, { ...connu, reponses: [null] })); refus(() => rapprocher(f, { ...connu, reponses: [{ type: 'doublon', rubriqueId: 100, sousCle: 'x' }] }));
    refus(() => rapprocher({ ...f, rubriques: [{ ligne: 1, titre: 'X' }] }, connu)); refus(() => repondre(null, 'oui'));
    const q = rapprocher(fichier([{ titre: 'RUBRIQUE 9', lignes: R1().lignes }]), connu).questions[0];
    refus(() => repondre(q, 'peut-être')); refus(() => repondre(q, undefined));
    refus(() => rapprocher(f, { ...connu, lignes: [{ ...connu.lignes[0], valeurs: { 1: 1.5 } }] })); refus(() => rapprocher(f, { ...connu, lignes: [{ ...connu.lignes[0], valeurs: { 1: 'abc' } }] }));
    refus(() => rapprocher(f, { ...connu, moisValides: [13] }));
    // un entier venu d'une base en texte (« 10000 ») n'est pas une case retouchée
    const c2 = { ...connu, lignes: connu.lignes.map((l) => ({ ...l, valeurs: { 1: String(l.valeurs[1]), 2: BigInt(l.valeurs[2]) } })) };
    assert.deepEqual(rapprocher(f, c2).casesChangees, []);
  });

  test('2.2 trop de lignes restantes dans une rubrique : aucune recherche de ressemblance, tout est nouveau ou disparu, avec un avertissement', () => {
    const noms = (p) => Array.from({ length: 250 }, (_, i) => [`${p} ${i}`, null, {}]);
    const r = rapprocher(fichier([{ titre: 'RUBRIQUE 1', lignes: noms('Beta') }]), connuDe([{ titre: 'RUBRIQUE 1', lignes: noms('Alpha') }]));
    assert.equal(r.questions.length, 0); assert.equal(r.nouveaux.length, 250); assert.equal(r.disparus.length, 250); assert.equal(r.avertissements.length, 1);
  });
});
