// Module Prévisionnel, PR 8 : la logique PURE des documents du mois et du panneau (js/modules/previsionnel/logique.js). Aucun réseau, aucune base. Un test par règle ; les critères 8.x de bout en bout sont dans
// tests/_previsionnel-scenarios.js (le serveur) et tests/e2e/previsionnel-documents.spec.js (l'écran). Données inventées.
import assert from 'node:assert/strict';
import { ACTIONS_PREVISIONNEL } from '../functions/src/base/previsionnel-base.js';
import { test, describe } from 'node:test';
import {
  attendus, bornerPartTableau, casesDuDocument, classerDocuments, deMois, demandeDeRole, devinerRole, documentsNavigables, etatLecture, libelleRole, lignesEclairees, lirePartMemorisee, partDepuisPosition,
  phraseCalcul, noteEnvoi, phraseRedepot, phraseRetrait, questionsRedepot, rolesDuMois, titrePanneau, PART_TABLEAU_DEFAUT, PART_TABLEAU_MAX, PART_TABLEAU_MIN, ACTIONS,
} from '../js/modules/previsionnel/logique.js';

const doc = (id, genre, mois, extra = {}) => ({ id, genre, nom: `${id}.${genre === 'balance' ? 'xlsx' : 'pdf'}`, mois, etat: 'actif', format: genre === 'balance' ? 'xlsx' : 'pdf', lue: genre === 'balance', doublon: false, ...extra });
const E = 100;

describe('P8 documents du mois', () => {
  test('8.1 « de » / « d’ » devant un mois, avec l\'apostrophe typographique', () => {
    assert.equal(deMois(10), 'd’octobre');
    assert.equal(deMois(3), 'de mars');
    assert.equal(deMois(8), 'd’août');
    assert.equal(deMois(2), 'de février');
  });
  test('8.1 le rôle d\'un fichier se devine d\'après son nom (accents et casse ignorés) ; le nom du fichier du prévisionnel gagne', () => {
    assert.equal(devinerRole('Balance par comptes au 31-10.xlsx'), 'balance');
    assert.equal(devinerRole('BULLETIN Salarié 1.pdf'), 'bulletin');
    assert.equal(devinerRole('paie-octobre.pdf'), 'bulletin');
    assert.equal(devinerRole('PRÉVISIONNEL 2026.xlsx'), 'fichier');
    assert.equal(devinerRole('x.pdf'), 'bulletin');
    assert.equal(devinerRole('x.xlsx'), 'balance');
    assert.equal(devinerRole('Mon fichier.xlsx', 'mon FICHIER.xlsx'), 'fichier');
  });
  test('8.1 un rôle devient la demande de la porte ; la balance du mois d\'avant se range sur le mois d\'avant ; le fichier du prévisionnel est une autre action', () => {
    assert.deepEqual(demandeDeRole('bulletin', 10), { genre: 'bulletin', mois: 10 });
    assert.deepEqual(demandeDeRole('balance', 10), { genre: 'balance', mois: 10 });
    assert.deepEqual(demandeDeRole('balance_precedente', 10), { genre: 'balance', mois: 9 });
    assert.equal(demandeDeRole('fichier', 10), null);
    assert.deepEqual(rolesDuMois(1).map(([r]) => r), ['bulletin', 'balance', 'fichier']);   // pas de balance du mois d'avant en janvier
    assert.equal(rolesDuMois(5).length, 4);
    assert.equal(libelleRole('balance_precedente', 10), 'Balance à fin septembre');
  });
  test('8.1 ce qui est là et ce qui manque : fichier, balance du mois, balance du mois d\'avant, bulletins', () => {
    const rep = { mois: 10, fichier: { nom: 'PREVISIONNEL 2026.xlsx' }, documents: [doc('b9', 'balance', 9), doc('p1', 'bulletin', 10), doc('v', 'balance', 10, { etat: 'retire' })] };
    assert.deepEqual(attendus(rep).map((a) => [a.id, a.present]), [['bulletin', true], ['balance', false], ['balance_precedente', true], ['fichier', true]]);
    assert.equal(attendus(rep)[0].libelle, 'Bulletins de paie d’octobre');
    assert.equal(attendus(rep)[1].libelle, 'Balance à fin octobre');
    assert.equal(attendus({ mois: 1, fichier: null, documents: [] }).length, 3);
    assert.equal(attendus({ mois: 1, fichier: null, documents: [] })[2].present, false);
  });
  test('8.2 classement des documents : utilisés (balances d\'abord), doublons groupés, autre mois ; les retirés ne sont plus listés', () => {
    const rep = { documents: [doc('p2', 'bulletin', 10), doc('b', 'balance', 10), doc('p1', 'bulletin', 10),
      doc('d1', 'balance', 9, { doublon: true }), doc('d2', 'balance', 9, { doublon: true, etat: 'ecarte_doublon' }), doc('m', 'balance', 10, { etat: 'autre_mois' }), doc('r', 'bulletin', 10, { etat: 'retire' })] };
    const c = classerDocuments(rep);
    assert.deepEqual(c.utilises.map((d) => d.id), ['b', 'p2', 'p1']);
    assert.equal(c.doublons.length, 1);
    assert.deepEqual(c.doublons[0].documents.map((d) => d.id), ['d1', 'd2']);
    assert.deepEqual(c.autresMois.map((d) => d.id), ['m']);
    assert.deepEqual(documentsNavigables(rep).map((d) => d.id), ['b', 'p2', 'p1']);
    assert.deepEqual(classerDocuments({}), { utilises: [], doublons: [], autresMois: [] });
  });
  test('8.2 retrait : la phrase dit les cases qui redeviennent « à saisir » (singulier, pluriel, aucune)', () => {
    assert.equal(phraseRetrait({ genre: 'bulletin' }, 2), 'Les 2 cases remplies par ce bulletin redeviennent « ⚠ à saisir ».');
    assert.equal(phraseRetrait({ genre: 'balance' }, 1), 'La case remplie par cette balance redevient « ⚠ à saisir ».');
    assert.match(phraseRetrait({ genre: 'bulletin' }, 0), /Aucune case n’est remplie par ce bulletin/);
  });
  test('8.2 les cases d\'un document : seulement celles qui suivent encore sa valeur lue (une correction à la main n\'est pas comptée)', () => {
    const rep = { lignes: [
      { ligne: 5, calculee: false, case: { origine: 'document', document_id: 'b' } },
      { ligne: 6, calculee: false, case: { origine: 'main', document_id: 'b' } },
      { ligne: 7, calculee: false, case: { origine: 'document', document_id: 'b2', document_precedent_id: 'b' } },
      { ligne: 8, calculee: true, case: { origine: 'document', document_id: 'b' } },
      { ligne: 9, calculee: false, case: null },
    ] };
    assert.deepEqual(casesDuDocument(rep, 'b').map((l) => l.ligne), [5, 7]);
    assert.deepEqual(lignesEclairees(rep, 'b'), [5, 7]);
    assert.deepEqual(lignesEclairees({ lignes: [1, 2, 3, 4].map((n) => ({ ligne: n, case: { origine: 'document', document_id: 'x' } })) }, 'x'), [], 'une balance qui remplit trop de lignes n\'en éclaire aucune');
  });
  test('8.2 l\'état de lecture : « lu » pour une balance Excel lue, « gardé » pour un PDF (sa lecture arrive plus tard)', () => {
    assert.equal(etatLecture(doc('b', 'balance', 10)), 'lu');
    assert.equal(etatLecture(doc('p', 'bulletin', 10)), 'gardé');
  });
  test('8.6 le titre du panneau et la phrase du calcul', () => {
    assert.equal(titrePanneau({ genre: 'balance', mois: 10 }, { mois: 10, compte: '601000' }), 'Balance fin octobre · compte 601000');
    assert.equal(titrePanneau({ genre: 'bulletin', nom: 'bulletin-1.pdf' }), 'Bulletin de paie · bulletin-1.pdf');
    assert.equal(titrePanneau(null), 'Saisi à la main');
    const calcul = { comptes: [{ compte: '700000', cumul: 310000 * E, cumul_precedent: 276000 * E }], total_cumul: 310000 * E, total_precedent: 276000 * E };
    const o = { source: 'document', valeur: 34000 * E, valeur_lue: 34000 * E, corrigee: false, document: { genre: 'balance' }, precedent: { genre: 'balance' }, calcul };
    assert.equal(phraseCalcul(o, 10).replace(/\s/g, ' '), '34 000 € = 310 000 € (fin octobre, surligné) − 276 000 € (fin septembre).');
    assert.equal(phraseCalcul({ ...o, corrigee: true, valeur: 35000 * E }, 10).replace(/\s/g, ' '), '34 000 € = 310 000 € (fin octobre, surligné) − 276 000 € (fin septembre). Corrigé à la main : 35 000 €.');
    assert.equal(phraseCalcul({ ...o, precedent: null }, 1).replace(/\s/g, ' '), '34 000 € = 310 000 € (fin janvier, surligné).');
    assert.equal(phraseCalcul({ source: 'main', valeur: 1234 * E }, 10).replace(/\s/g, ' '), 'Saisi à la main : 1 234 €.');
    assert.match(phraseCalcul({ source: 'aucune' }, 10), /Aucun document ne donne ce chiffre/);
    assert.match(phraseCalcul({ source: 'fichier' }, 10), /vient du fichier déposé/);
    assert.equal(phraseCalcul(null, 10), '');
  });
  test('8.8 les questions « un nouveau document donne un autre chiffre » : seulement celles du mois dont la case a une valeur lue', () => {
    const rep = { mois: 10, lignes: [{ ligne_id: 'L1', ligne: 5, libelle: 'Produit 1', case: { valeur: 300 * E, valeur_lue: 250 * E, valeur_lue_genre: 'balance' } }, { ligne_id: 'L2', ligne: 6, libelle: 'X', case: { valeur: null, valeur_lue: null } }],
      questions: [{ id: 'q1', genre: 'correction_ou_nouveau_chiffre', ligne_id: 'L1', mois: 10 }, { id: 'q2', genre: 'correction_ou_nouveau_chiffre', ligne_id: 'L1', mois: 9 }, { id: 'q3', genre: 'autre', ligne_id: 'L1', mois: 10 }, { id: 'q4', genre: 'correction_ou_nouveau_chiffre', ligne_id: 'L2', mois: 10 }] };
    const q = questionsRedepot(rep);
    assert.deepEqual(q.map((x) => x.id), ['q1']);
    assert.equal(phraseRedepot(q[0]).replace(/\s/g, ' '), 'Nouvelle balance : 250 €. Garder la correction (300 €) ou prendre le nouveau chiffre ?');
    assert.deepEqual(questionsRedepot({}), []);
  });
  test('8.7 la poignée : le tableau garde 30 % au moins, 70 % au plus, et le document de quoi se lire (380 px)', () => {
    assert.equal(bornerPartTableau(10, 0), PART_TABLEAU_MIN);
    assert.equal(bornerPartTableau(95, 0), PART_TABLEAU_MAX);
    assert.equal(bornerPartTableau(Number.NaN, 1200), PART_TABLEAU_DEFAUT);
    assert.equal(bornerPartTableau(70, 800), 51);   // (800 − 12 − 380) / 800
    assert.equal(partDepuisPosition(500, 100, 1000), 40);
    assert.equal(partDepuisPosition(0, 100, 1000), PART_TABLEAU_MIN);
    assert.equal(partDepuisPosition(500, 100, 0), PART_TABLEAU_DEFAUT);
    assert.equal(lirePartMemorisee(null), PART_TABLEAU_DEFAUT);
    assert.equal(lirePartMemorisee('abc'), PART_TABLEAU_DEFAUT);
    assert.equal(lirePartMemorisee('55'), 55);
    assert.equal(lirePartMemorisee('5'), PART_TABLEAU_MIN);
  });
  test('8.x les actions de la porte appelées par l\'écran existent côté serveur (comparées à la liste fermée des actions du serveur)', () => {
    for (const nom of ['deposerDocument', 'retirerDocument', 'choisirDoublon', 'lireDocument', 'lireOrigineCase', 'lireMoisDocument', 'repondreQuestion']) assert.ok(ACTIONS_PREVISIONNEL.includes(ACTIONS[nom]), `${nom} : ${ACTIONS[nom]}`);
  });
  test('8.2 une balance qui ne vaut que pour un autre mois, ou un fichier écarté sans jumeau dans ce mois, va avec les documents « autre mois » (avec sa croix) : jamais un doublon à trancher', () => {
    const rep = { mois: 5, documents: [doc('a', 'balance', 5), doc('b', 'balance', 5, { etat: 'ecarte_doublon', doublon: false }), doc('c', 'balance', 5, { etat: 'autre_mois' })] };
    const c = classerDocuments(rep);
    assert.deepEqual(c.autresMois.map((d) => d.id), ['b', 'c']);
    assert.equal(c.doublons.length, 0);
    assert.deepEqual(c.utilises.map((d) => d.id), ['a']);
  });
  test('8.1 ce que le serveur a fait d\'un document envoyé est dit en une phrase : déjà là, doublon, autre mois, non calculé, rangé ailleurs', () => {
    assert.match(noteEnvoi('a.pdf', { etat: 'ecarte_doublon', avertissements: ['doublon_ecarte'] }), /déjà là/);
    assert.match(noteEnvoi('a.xlsx', { etat: 'ecarte_doublon', avertissements: ['doublon_balance'] }), /doublon/);
    assert.match(noteEnvoi('a.xlsx', { etat: 'autre_mois', mois_reel: { annee: 2026, mois: 3 }, avertissements: [] }), /balance de mars/);
    assert.match(noteEnvoi('a.xlsx', { etat: 'actif', lecture: 'sans_calcul', motif: 'Balance du mois d’avant absente', avertissements: [] }), /non calculée \(Balance du mois d’avant absente\)/);
    assert.match(noteEnvoi('a.xlsx', { etat: 'actif', mois_range: 4, lecture: 'lue', avertissements: [] }), /rangée sur avril/);
    assert.equal(noteEnvoi('a.xlsx', { etat: 'actif', lecture: 'lue', avertissements: [] }), null);
  });
});
