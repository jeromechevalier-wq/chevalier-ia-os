// Cadres jaunes C2a (22/12/2026) : le cadre du NUMÉRO de la facture (functions/src/base/lecture-factures/reperes.js, functions/src/base/factures-reperes-refaire.js).
// Données INVENTÉES (« Fournisseur Exemple », numéros FA-INV-…, références ART-…) : aucune donnée tirée d'un vrai PDF. Ces tests VERROUILLENT les règles ; la qualité des cadres a été mesurée
// sur les vraies factures, hors dépôt (description de la PR). Chaque test commence par le numéro du critère du brief C2 : K5 (le code croit voir plusieurs documents), K6 (cadre décalé dans le
// morceau), K8 (numéro de client ou de bon rangé à la place du numéro de facture), K9 (numéro court).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repererFacture, NUMERO_A_VERIFIER } from '../functions/src/base/lecture-factures/reperes.js';
import { repererFacture as repererFigee } from './_reperes-ref-2026-12-21.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { refaireCadresFacture } from '../functions/src/base/factures-reperes-refaire.js';
import { totauxVides, compter, ligneTerminal } from '../functions/src/base/factures-reperes-refaire-lot.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { pdf } from './_pdf-essai.js';
import { fausseBase, cadre, pagesVides, CONFIG, stockageFaux } from './_refaire-cadres-base.js';

// Pages faites à la main (comme tests/achatsfactures-reperes-commun.test.js) : la rangée k est à la hauteur 0,03 + 0,025 × k ; la cellule j commence à 0,05 + 0,18 × j.
const HAUT = (k) => 0.03 + 0.025 * k;
const page = (...rangs) => rangs.map((t, k) => t.split(' | ').map((c, j) => ({ t: c, x: 0, y: 0, w: 0, h: 8, cadre: { x: 0.05 + 0.18 * j, y: HAUT(k), l: 0.15, h: 0.012 } })));
const ou = (c) => [c.page, Math.round((c.y - 0.03) / 0.025)];
const LIGNE = 'ART-001 | Article essai | 1 | 10,00 | 10,00';
const lignes = [{ position: 1, reference_fournisseur: 'ART-001', designation: 'Article essai', quantite: 1, montant_ht: 10 }];
const numeroDe = (liste) => liste.filter((c) => c.nature === 'facture');
const lignesDe = (liste) => liste.filter((c) => c.nature !== 'facture');

describe('K5 le code croyait voir plusieurs documents sur la page du numéro', () => {
  test('K5-1 « Facture de prestations » (sans numéro) au-dessus de « Numéro de facture | FA-INV-0501 » : avant aucun cadre ; désormais la cellule du numéro', () => {
    const args = { pages: [page('Fournisseur Exemple', 'Facture de prestations essai', `Numéro de facture | FA-INV-0501`, LIGNE)], lignes, numero: 'FA-INV-0501' };
    assert.equal(numeroDe(repererFigee(args)).length, 0, 'avant : aucun cadre (la page passait pour « mêlée »)');
    const [n, ...autres] = numeroDe(repererFacture(args));
    assert.ok(n && autres.length === 0);
    assert.deepEqual(ou(n), [1, 2]);
    assert.ok(n.x >= 0.05 + 0.18 - 0.001, 'sur la cellule du numéro, jamais sur l\'intitulé');
    assert.deepEqual(lignesDe(repererFacture(args)), lignesDe(repererFigee(args)), 'les cadres des lignes ne changent pas');
  });
  test('K5-1 numéro écrit en deux morceaux (« Facture N° | FA-INV | 0503 ») sous un « FACTURE » sans numéro : le cadre couvre les deux morceaux', () => {
    const args = { pages: [page('FACTURE', 'Fournisseur Exemple', 'Facture N° | FA-INV | 0503', LIGNE)], lignes, numero: 'FA-INV-0503' };
    assert.equal(numeroDe(repererFigee(args)).length, 0);
    const [n] = numeroDe(repererFacture(args));
    assert.deepEqual(ou(n), [1, 2]);
    assert.ok(n.x >= 0.05 + 0.18 - 0.001 && n.x + n.largeur >= 0.05 + 0.18 * 2 + 0.15 - 0.001, 'du début du 1er morceau à la fin du 2e');
  });
  test('K5-1 inverse : un AUTRE numéro de facture écrit sur la page (« Facture N° FA-INV-0599 ») : aucun cadre, comme avant', () => {
    const args = { pages: [page('Facture de prestations essai', 'Facture N° FA-INV-0599', 'Numéro de facture | FA-INV-0504', LIGNE)], lignes, numero: 'FA-INV-0504' };
    assert.equal(numeroDe(repererFigee(args)).length, 0);
    assert.equal(numeroDe(repererFacture(args)).length, 0);
  });
  test('K5-1 une date écrite seule sur sa rangée (« 12 - 03 - 2031 ») n\'est plus prise pour le numéro d\'une autre facture', () => {
    const args = { pages: [page('90000001', '12 - 03 - 2031', LIGNE)], lignes, numero: '90000001' };
    assert.equal(numeroDe(repererFigee(args)).length, 0, 'avant : la date passait pour un numéro étranger');
    assert.deepEqual(ou(numeroDe(repererFacture(args))[0]), [1, 0]);
    // Une vraie autre valeur de la même forme, seule sur sa rangée, borne toujours : aucun cadre.
    assert.equal(numeroDe(repererFacture({ ...args, pages: [page('90000001', '90000002', LIGNE)] })).length, 0);
    // Une « date » impossible (jour 41, mois 13) n'est pas une date : elle borne toujours.
    assert.equal(numeroDe(repererFacture({ ...args, pages: [page('90000001', '41 - 13 - 2031', LIGNE)] })).length, 0);
  });
  test('K5-2 numéro répété en en-tête à la même hauteur sur chaque page : le cadre va sur la première page (inchangé, verrouillé)', () => {
    const args = { pages: [page('FACTURE', '20260001', LIGNE), page('FACTURE', '20260001', 'NET A PAYER | 12,00')], lignes, numero: '20260001' };
    const [n, ...autres] = numeroDe(repererFacture(args));
    assert.ok(n && autres.length === 0);
    assert.deepEqual(ou(n), [1, 1]);
    assert.deepEqual(repererFacture(args), repererFigee(args));
  });
  test('K5-3 deux occurrences du numéro sur la page : celle écrite près de « Facture N° » est prise, jamais celle du pied de page', () => {
    const args = { pages: [page('Facture N° FA-INV-0505', LIGNE, 'Rappel FA-INV-0505')], lignes, numero: 'FA-INV-0505' };
    const [n, ...autres] = numeroDe(repererFacture(args));
    assert.ok(n && autres.length === 0);
    assert.deepEqual(ou(n), [1, 0]);
  });
  test('K5 garde : la nouvelle voie ne sert que si les trois voies d\'avant ne donnent RIEN ; un cadre d\'avant ne change jamais de page ni de rangée', () => {
    // Coupon en bas de la dernière page (« Facture N° ») et en-tête de la première page : le cadre d'avant (première page) reste.
    const args = { pages: [page('FACTURE', '20260002', LIGNE), page('Facture essai', 'NET A PAYER | 12,00', 'Facture N° 20260002')], lignes, numero: '20260002' };
    const avant = numeroDe(repererFigee(args)), apres = numeroDe(repererFacture(args));
    assert.equal(apres.length, avant.length);
    for (const [a, b] of avant.map((c, i) => [c, apres[i]])) assert.ok(a.page === b.page && a.y === b.y);
  });
});

// Largeurs officielles de la police Helvetica (fichier AFM d'Adobe, en millièmes de la taille), seulement pour les caractères de ces tests : la référence est indépendante du code testé.
const AFM = { ' ': 278, F: 611, a: 556, c: 500, t: 278, u: 556, r: 333, e: 556, N: 722, '°': 400, W: 944, M: 833, 1: 556, I: 278, '-': 333, A: 667, 0: 556, 7: 556, V: 667, '(': 333, ')': 333, P: 667, R: 722, O: 778, S: 667, E: 667 };
const largeur = (s) => ([...s].reduce((a, ch) => a + AFM[ch], 0) * 6) / 1000 / 595;   // le PDF d'essai écrit en Helvetica 6 points, page de 595 points
/** Le PDF inventé, lu avec positions ; [début, fin] réels du numéro dans sa cellule (la cellule commence à 20 points). */
async function pdfAvecNumero(cellule, numero) {
  const lu = await lirePdf(pdf({ rangees: [['Fournisseur Exemple', cellule, LIGNE]] }), { positions: true });
  const debut = 20 / 595 + largeur(cellule.slice(0, cellule.indexOf(numero)));
  return { args: { pages: lu.pages_positionnees, lignes, numero }, debut, fin: debut + largeur(numero) };
}
const couverture = (c, debut, fin) => Math.max(0, Math.min(fin, c.x + c.largeur) - Math.max(debut, c.x)) / (fin - debut);
const UN_CARACTERE = (6 * 556) / 1000 / 595;

describe('K6 cadre du numéro décalé dans son morceau (la place d\'un caractère suivait le nombre de caractères, pas sa largeur)', () => {
  test('K6-1 « Facture N° WWMM-1111 » (lettres larges avant le numéro) : avant moins de 99 % du numéro couvert ; désormais au moins 99 %, sans déborder d\'un caractère', async () => {
    const { args, debut, fin } = await pdfAvecNumero('Facture N° WWMM-1111', 'WWMM-1111');
    const avant = numeroDe(repererFigee(args))[0], apres = numeroDe(repererFacture(args))[0];
    assert.ok(couverture(avant, debut, fin) < 0.99, `avant : ${couverture(avant, debut, fin)}`);
    assert.ok(couverture(apres, debut, fin) >= 0.99, `après : ${couverture(apres, debut, fin)}`);
    assert.ok(debut - apres.x < UN_CARACTERE && apres.x + apres.largeur - fin < UN_CARACTERE, 'jamais plus d\'un caractère en trop de chaque côté');
    assert.ok(apres.page === avant.page && apres.y === avant.y && apres.hauteur === avant.hauteur, 'même page, même rangée, même hauteur');
  });
  test('K6-1 « Facture N° IIII-1111 » (lettres étroites) : le cadre ne mord plus sur « N° »', async () => {
    const { args, debut, fin } = await pdfAvecNumero('Facture N° IIII-1111', 'IIII-1111');
    const apres = numeroDe(repererFacture(args))[0];
    assert.ok(couverture(apres, debut, fin) >= 0.99);
    assert.ok(debut - apres.x < UN_CARACTERE, `débord à gauche : ${(debut - apres.x) / UN_CARACTERE} caractère`);
  });
  test('K6-2 numéro écrit seul dans son morceau : le cadre est exactement celui d\'avant', async () => {
    const { args } = await pdfAvecNumero('FA-INV-0007', 'FA-INV-0007');
    assert.deepEqual(numeroDe(repererFacture(args)), numeroDe(repererFigee(args)));
  });
  test('K6-3 « FA-INV-0007 (PROVISOIRE) » : le cadre couvre le numéro et s\'arrête avant « (PROVISOIRE) »', async () => {
    const { args, debut, fin } = await pdfAvecNumero('FA-INV-0007 (PROVISOIRE)', 'FA-INV-0007');
    const n = numeroDe(repererFacture(args))[0];
    assert.ok(couverture(n, debut, fin) >= 0.99);
    assert.ok(n.x + n.largeur < fin + largeur(' ('), 'ne couvre pas « (PROVISOIRE) »');
  });
});

describe('K8 numéro de client ou de bon rangé à la place du numéro de la facture', () => {
  const avecDiag = (args) => { const diagnostic = {}; return { liste: repererFacture({ ...args, diagnostic }), diagnostic }; };
  test('K8-1 « N° client : | 4711022 » : aucun cadre de numéro, raison nommée « numero_a_verifier » ; les lignes gardent leurs cadres', () => {
    const args = { pages: [page('Facture N° FA-INV-0801', 'N° client : | 4711022', LIGNE)], lignes, numero: '4711022' };
    assert.equal(numeroDe(repererFigee(args)).length, 1, 'avant : un cadre sur le numéro du client');
    const { liste, diagnostic } = avecDiag(args);
    assert.equal(numeroDe(liste).length, 0);
    assert.equal(diagnostic.numero, NUMERO_A_VERIFIER);
    assert.equal(NUMERO_A_VERIFIER, 'numero_a_verifier');
    assert.deepEqual(lignesDe(liste), lignesDe(repererFigee(args)));
  });
  test('K8-1 la case d\'en-tête au-dessus dit « Client » (tableau « Date | Client | Facture ») ; « Bon de commande » à gauche : aucun cadre', () => {
    for (const [nom, pages, numero] of [
      ['en-tête', [page('FACTURE', 'Date | Client | Facture', '30/09/2030 | 4711023 | FA-INV-0802', LIGNE)], '4711023'],
      ['bon de commande', [page('FACTURE', 'Bon de commande | 4711024', LIGNE)], '4711024'],
    ]) {
      const { liste, diagnostic } = avecDiag({ pages, lignes, numero });
      assert.equal(numeroDe(liste).length, 0, nom);
      assert.equal(diagnostic.numero, NUMERO_A_VERIFIER, nom);
    }
  });
  test('K8-3 un vrai numéro de facture garde son cadre : « Code client | N° facture » au-dessus, « Client : 12345 » à sa droite', () => {
    for (const [nom, pages, numero] of [
      ['en-tête mêlé', [page('FACTURE', 'Code client | N° facture', '12345 | FA-INV-0803', LIGNE)], 'FA-INV-0803'],
      ['client à droite', [page('Facture N° FA-INV-0804 | Client : 12345', LIGNE)], 'FA-INV-0804'],
    ]) {
      const { liste, diagnostic } = avecDiag({ pages, lignes, numero });
      const avant = numeroDe(repererFigee({ pages, lignes, numero }))[0], n = numeroDe(liste)[0];
      assert.ok(n && avant && n.page === avant.page && n.y === avant.y, nom);
      assert.equal(diagnostic.numero, undefined, nom);
    }
  });
  test('K8-1 « Bon de livraison | 4711025 », « N° BL : 4711026 », « Cde n° 4711027 » : aucun cadre, numéro à vérifier', () => {
    for (const [rang, numero] of [['Bon de livraison | 4711025', '4711025'], ['N° BL : 4711026', '4711026'], ['Cde n° 4711027', '4711027']]) {
      const { liste, diagnostic } = avecDiag({ pages: [page('Facture N° FA-INV-0805', rang, LIGNE)], lignes, numero });
      assert.equal(numeroDe(liste).length, 0, rang);
      assert.equal(diagnostic.numero, NUMERO_A_VERIFIER, rang);
    }
  });
  test('K8-3 « Commande : 4500123 | FA-INV-0806 » sous « Commande | Facture », et « Facture client n° FA-INV-0807 » : le cadre est gardé', () => {
    for (const [nom, pages, numero] of [
      ['valeur à gauche', [page('FACTURE', 'Commande | Facture', 'Commande : 4500123 | FA-INV-0806', LIGNE)], 'FA-INV-0806'],
      ['facture dans le libellé', [page('Fournisseur Exemple', 'Facture client n° FA-INV-0807', LIGNE)], 'FA-INV-0807'],
    ]) {
      const { liste, diagnostic } = avecDiag({ pages, lignes, numero });
      assert.equal(numeroDe(liste).length, 1, nom);
      assert.equal(diagnostic.numero, undefined, nom);
    }
  });
  test('K8-1 une colonne « Numéro » qui n\'est ni au-dessus du numéro ni sa voisine de gauche n\'empêche pas le refus', () => {
    for (const [nom, entete, valeurs, numero] of [
      ['Numéro | Date | Code client', 'Numéro | Date | Code client', 'FA-INV-0808 | 30/09/2030 | 4711028', '4711028'],
      ['N° | Date | Commande', 'N° | Date | Commande', 'FA-INV-0809 | 30/09/2030 | 4711029', '4711029'],
    ]) {
      const { liste, diagnostic } = avecDiag({ pages: [page('FACTURE', entete, valeurs, LIGNE)], lignes, numero });
      assert.equal(numeroDe(liste).length, 0, nom);
      assert.equal(diagnostic.numero, NUMERO_A_VERIFIER, nom);
    }
  });
  test('K8 sans objet `diagnostic`, ou avec un objet figé : même résultat, jamais d\'erreur', () => {
    const args = { pages: [page('Facture N° FA-INV-0801', 'N° client : | 4711022', LIGNE)], lignes, numero: '4711022' };
    const sans = repererFacture(args);
    assert.deepEqual(repererFacture({ ...args, diagnostic: Object.freeze({}) }), sans);
    assert.deepEqual(repererFacture({ ...args, diagnostic: 'texte' }), sans);
  });
});

describe('K8-2 essai de « refaire les cadres » : le même numéro chez le même fournisseur est signalé, jamais corrigé', () => {
  const lancer = (base, id, reperer = () => [cadre('ligne', 1)]) => refaireCadresFacture({
    acces: creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion }), config: CONFIG, stockage: stockageFaux, factureId: id, niveau: 'essai', qui: 'administrateur@exemple.test', parOu: 'script', lot: 'essai', lirePositions: pagesVides, reperer,
  });
  test('K8-2 deux factures du même fournisseur avec le même numéro : raison « meme_numero » sur chacune ; un autre fournisseur ou un autre numéro : rien', async () => {
    const base = fausseBase();
    const a = base.ajouterFacture({ numero: 'FA-INV-0901' });
    const b = base.ajouterFacture({ numero: 'FA-INV-0901' });
    const c = base.ajouterFacture({ numero: 'FA-INV-0901', fournisseur_id: '22222222-2222-4222-8222-222222222222', fournisseur_siren: '000000002' });
    const d = base.ajouterFacture({ numero: 'FA-INV-0902' });
    assert.deepEqual((await lancer(base, a)).numero_a_verifier, ['meme_numero']);
    assert.deepEqual((await lancer(base, b)).numero_a_verifier, ['meme_numero']);
    assert.equal((await lancer(base, c)).numero_a_verifier, undefined);
    assert.equal((await lancer(base, d)).numero_a_verifier, undefined);
    assert.deepEqual(base.ecritures, [], 'essai : rien d\'écrit');
    assert.deepEqual(base.inconnues, []);
  });
  test('K8-2 le mot voisin vu par la lecture du PDF est rapporté (« mot_voisin ») ; les cadres comptés ne changent pas', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ numero: 'FA-INV-0903' });
    const sans = await lancer(base, id);
    const avec = await lancer(base, id, ({ diagnostic }) => { diagnostic.numero = NUMERO_A_VERIFIER; return [cadre('ligne', 1)]; });
    assert.deepEqual(avec.numero_a_verifier, ['mot_voisin']);
    for (const k of ['gagnes', 'identiques', 'perdus', 'lecture']) assert.deepEqual(avec[k], sans[k], k);
  });
  test('K8-2 cas d\'erreur : la lecture « même numéro » tombe en panne : aucune raison, aucune erreur, le reste de l\'essai est inchangé', async () => {
    const base = fausseBase();
    const a = base.ajouterFacture({ numero: 'FA-INV-0904' });
    base.ajouterFacture({ numero: 'FA-INV-0904' });
    const ok = await lancer(base, a);
    base.panneMemeNumero = true;
    const panne = await lancer(base, a);
    assert.equal(panne.numero_a_verifier, undefined);
    assert.equal(panne.meme_numero, 'lecture_en_panne', 'la panne est nommée, jamais confondue avec 0');
    assert.equal(ok.meme_numero, undefined);
    assert.equal(panne.lecture, ok.lecture);
    assert.equal(panne.gagnes, ok.gagnes);
  });
  test('K8-2 le total du lot compte les factures « numéro à vérifier » et la ligne du terminal le dit', () => {
    const t = totauxVides();
    assert.equal(t.numeros_a_verifier, 0);
    compter(t, { facture_id: 'x', lecture: 'essai', etat: 'a_traiter', numero_a_verifier: ['meme_numero'] });
    compter(t, { facture_id: 'y', lecture: 'essai', etat: 'a_traiter' });
    assert.equal(t.numeros_a_verifier, 1);
    assert.match(ligneTerminal('x', { lecture: 'essai', etat: 'a_traiter', numero_a_verifier: ['mot_voisin', 'meme_numero'] }), /numéro à vérifier \(mot_voisin, meme_numero\)/);
  });
});

describe('K9 numéro court (1 à 4 chiffres)', () => {
  test('K9-1 « N° de facture : | 1447 » : encadré (près de « facture ») ; la même valeur dans une ligne d\'articles, loin de « facture » : aucun cadre (comme avant)', () => {
    const ok = { pages: [page('Fournisseur Exemple', 'N° de facture : | 1447', LIGNE)], lignes, numero: '1447' };
    assert.deepEqual(ou(numeroDe(repererFacture(ok))[0]), [1, 1]);
    const quantite = { pages: [page('Fournisseur Exemple', 'ART-002 | Article essai | 1447 | 1,00 | 1 447,00', LIGNE)], lignes, numero: '1447' };
    assert.equal(numeroDe(repererFacture(quantite)).length, 0);
    assert.equal(numeroDe(repererFacture({ ...ok, numero: '44' })).length, 0, 'un ou deux chiffres : jamais de cadre (trop d\'homonymes)');
  });
});

describe('Cas vide et cas d\'erreur', () => {
  test('cas vide : aucune page, page sans texte, numéro absent : aucun cadre de numéro, aucune erreur', () => {
    assert.deepEqual(repererFacture({ pages: [], lignes, numero: 'FA-INV-0001' }), []);
    assert.equal(numeroDe(repererFacture({ pages: [[]], lignes, numero: 'FA-INV-0001' })).length, 0);
    assert.equal(numeroDe(repererFacture({ pages: [page('Facture N° FA-INV-0001', LIGNE)], lignes, numero: null })).length, 0);
  });
  test('cas d\'erreur : morceaux abîmés (sans cadre, sans texte) : aucune erreur, les cadres des lignes intacts restent', () => {
    const p = page('Facture N° FA-INV-0002', LIGNE);
    p[0].push({ t: null, x: 0, y: 0, w: 5, h: 8 }, { t: 'WWW', x: 0, y: 0, w: 5, h: 0, cadre: { x: 0.9, y: HAUT(0), l: 0.05, h: 0.012 } });
    const args = { pages: [p], lignes, numero: 'FA-INV-0002' };
    assert.doesNotThrow(() => repererFacture(args));
    assert.ok(lignesDe(repererFacture(args)).some((c) => c.position === 1));
  });
});
