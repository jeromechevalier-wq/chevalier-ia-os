// PR « Articles à rapprocher sur les onglets à deux niveaux » (rang 4 sur 4, 05/12/2026) : tests logiques, sans serveur ni navigateur.
//  G1 le jeton (stable, relisible) et les adresses ; G2 la coque lit « Nouvel article » et le sous-onglet « Rapprochement » de l'article ; G3 fermerSous ; G4 la mémoire d'origine (Annuler revient à la bonne liste) ;
//  G5 les restants (groupes, pas articles) et les textes ; G6 verrous de code (fenêtre gardée en repli, aucun prénom, aucune couleur en dur, crochet verrouillé, pas de .catch qui avale).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { jetonDeRapprochement, idsDeJeton, adresseRapprochement, adresseRapprochementDeArticle, posteDeRapprochement, TYPE_POSTE_A_CREER, TITRE_NOUVEL_ARTICLE, ETIQUETTE_A_CREER } from '../js/modules/achatscommun/onglet-rapprochement-liens.js';
import { posteDeArticle } from '../js/modules/achatscommun/onglet-article-liens.js';
import { posteDeChose } from '../js/os/postes-coque.js';
import { cleDeChose } from '../js/os/postes.js';
import { noterOrigine, cibleDeRetour, ORIGINE_PAR_DEFAUT, ORIGINE_MANUELLE_PAR_DEFAUT } from '../js/modules/achatsarticles/origine-rapprochement.js';
import { libelleSuivant, libelleVoirLaListe, groupesRestants, suivantOuvrable, cibleDeRapprochement, DUREE_MESSAGE_SUIVANT_MS } from '../js/modules/achatsarticles/rapprochement-logique.js';
import { DUREE_ANNULATION_MS } from '../js/modules/achatsarticles/logique.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const lienDe = (r) => `#/${r}`;

describe('G1 le jeton et les adresses', () => {
  test('G1 le même ensemble d’articles donne le même jeton, quel que soit l’ordre ou les doublons', () => {
    assert.equal(jetonDeRapprochement(['b', 'a', 'c']), 'a.b.c');
    assert.equal(jetonDeRapprochement(['c', 'a', 'b', 'a']), jetonDeRapprochement(['a', 'b', 'c']));
    assert.equal(jetonDeRapprochement([]), '');
    assert.equal(jetonDeRapprochement(null), '');
    assert.equal(jetonDeRapprochement(['a', '', null, undefined, 'b']), 'a.b');
  });
  test('G1 le jeton se relit : une adresse ouverte à froid retrouve ses articles', () => {
    assert.deepEqual(idsDeJeton('a.b.c'), ['a', 'b', 'c']);
    assert.deepEqual(idsDeJeton(''), []);
    assert.deepEqual(idsDeJeton(null), []);
    assert.deepEqual(idsDeJeton(jetonDeRapprochement(['x2', 'x1'])), ['x1', 'x2']);
  });
  test('G1 les deux adresses : « Nouvel article » et sous-onglet de l’article', () => {
    assert.equal(adresseRapprochement('a.b'), 'achatsarticles/rapprochement/a.b');
    assert.equal(adresseRapprochementDeArticle('r1', 'a.b'), 'achatsarticles/rapprochement/r1/a.b');
    assert.equal(adresseRapprochementDeArticle('r 1', 'a.b'), 'achatsarticles/rapprochement/r%201/a.b');
  });
  test('G1 le poste « Nouvel article » : une clé par rapprochement, null sans jeton', () => {
    const p = posteDeRapprochement('a.b');
    assert.deepEqual([p.type, p.titre, p.adresse], [TYPE_POSTE_A_CREER, TITRE_NOUVEL_ARTICLE, 'achatsarticles/rapprochement/a.b']);
    assert.equal(p.cle, cleDeChose(TYPE_POSTE_A_CREER, 'a.b'));
    assert.notEqual(p.cle, posteDeRapprochement('a.c').cle);
    assert.equal(posteDeRapprochement(''), null);
    assert.equal(posteDeRapprochement(null), null);
  });
  test('G1 le poste de l’article porte l’adresse du rapprochement quand on la demande, et reste inchangé sinon', () => {
    const avec = posteDeArticle('r1', 'Ciment', { rapprochement: 'a.b' });
    assert.equal(avec.adresse, 'achatsarticles/rapprochement/r1/a.b');
    const sans = posteDeArticle('r1', 'Ciment');
    assert.equal(sans.adresse, 'achatsarticles/article/r1');
    assert.equal(avec.cle, sans.cle);
  });
});

describe('G2 la coque lit les deux adresses', () => {
  test('G2 un jeton seul : onglet « Nouvel article », étiquette « à créer », fiche « Rapprochement », pas de sous-onglet', () => {
    const c = posteDeChose('achatsarticles/rapprochement/a.b', lienDe);
    assert.equal(c.type, TYPE_POSTE_A_CREER);
    assert.equal(c.titre, TITRE_NOUVEL_ARTICLE);
    assert.equal(c.etiquette, ETIQUETTE_A_CREER);
    assert.equal(c.fiche.titre, 'Rapprochement');
    assert.equal(c.sous, null);
    assert.equal(c.cle, cleDeChose(TYPE_POSTE_A_CREER, 'a.b'));
  });
  test('G2 article + jeton : MÊME onglet que la fiche de l’article, sous-onglet « Rapprochement »', () => {
    const fiche = posteDeChose('achatsarticles/article/r1', lienDe);
    const rap = posteDeChose('achatsarticles/rapprochement/r1/a.b', lienDe);
    assert.equal(rap.cle, fiche.cle);
    assert.equal(rap.type, 'article');
    assert.equal(rap.sous.cle, 'rapprochement:a.b');
    assert.equal(rap.sous.titre, 'Rapprochement');
  });
  test('G2 adresses mal formées : rien (la règle ordinaire s’applique)', () => {
    assert.equal(posteDeChose('achatsarticles/rapprochement', lienDe), null);
    assert.equal(posteDeChose('achatsarticles/rapprochement//a.b', lienDe), null);
    assert.equal(posteDeChose('achatsarticles/rapprochement/r1/a.b/x', lienDe), null);
  });
  test('G2 les autres familles de l’article sont inchangées', () => {
    assert.equal(posteDeChose('achatsarticles/article/r1', lienDe).sous, null);
    assert.equal(posteDeChose('achatsarticles/lu/r1/a1', lienDe).sous.cle, 'lu:a1');
    assert.equal(posteDeChose('achatsfactures/article/r1/f9', lienDe).sous.cle, 'facture:f9');
  });
});

describe('G4 la mémoire d’origine', () => {
  test('G4 sans mémoire : « Articles à rapprocher »', () => {
    const c = cibleDeRetour('inconnu');
    assert.equal(c.type, ORIGINE_PAR_DEFAUT.type);
    assert.equal(c.titre, 'Articles à rapprocher');
    assert.equal(c.adresse, c.type);
  });
  test('G4 le rapprochement lancé depuis « Tous les articles » revient à « Tous les articles »', () => {
    noterOrigine('j1', { type: 'achatsarticles/liste', titre: 'Tous les articles' });
    const c = cibleDeRetour('j1');
    assert.deepEqual([c.type, c.titre], ['achatsarticles/liste', 'Tous les articles']);
  });
  test('G4 sans mémoire, un rapprochement fait à la main (aucune suggestion) revient à « Tous les articles »', () => {
    const c = cibleDeRetour('inconnu-main', { suggestion: false });
    assert.deepEqual([c.type, c.titre], [ORIGINE_MANUELLE_PAR_DEFAUT.type, 'Tous les articles']);
    assert.equal(cibleDeRetour('inconnu-main', { suggestion: true }).type, ORIGINE_PAR_DEFAUT.type);
  });
  test('G4 un onglet qui n’est pas une liste d’articles est ignoré', () => {
    noterOrigine('j2', { type: 'devis/liste', titre: 'Devis' });
    assert.equal(cibleDeRetour('j2').type, ORIGINE_PAR_DEFAUT.type);
    noterOrigine('', { type: 'achatsarticles/liste', titre: 'x' });
    noterOrigine('j3', null);
    assert.equal(cibleDeRetour('j3').type, ORIGINE_PAR_DEFAUT.type);
  });
  test('G4 la mémoire ne grossit pas sans fin', () => {
    for (let i = 0; i < 80; i += 1) noterOrigine(`m${i}`, { type: 'achatsarticles/liste', titre: 'Tous les articles' });
    assert.equal(cibleDeRetour('m0').type, ORIGINE_PAR_DEFAUT.type);
    assert.equal(cibleDeRetour('m79').titre, 'Tous les articles');
  });
});

describe('G5 les restants et les textes', () => {
  test('G5 « Suivant (N restants) » : pluriel seulement à partir de 2', () => {
    assert.equal(libelleSuivant(1), 'Suivant (1 restant)');
    assert.equal(libelleSuivant(4), 'Suivant (4 restants)');
    assert.ok(DUREE_MESSAGE_SUIVANT_MS >= 10000);
  });
  const x = (id, refId, etat = 'suggere', valide = false) => ({ article: { id }, etat, rapprochement: { id: `r${id}`, article_reference_id: refId, valide_le: valide ? '2026-12-01' : null }, reference: { id: refId, nom: `Réf ${refId}` } });
  test('G5 les restants comptent UN rapprochement par article interne qui a une suggestion, même isolée (jamais moins que le menu ne montre)', () => {
    assert.deepEqual(groupesRestants([]), []);
    // 6 articles suggérés : un groupe de 3, un groupe de 2, un article seul = 3 restants ; deux articles déjà validés ne comptent pas
    const liste = [x('1', 'A'), x('2', 'A'), x('3', 'A'), x('4', 'B'), x('5', 'B'), x('6', 'C'), x('7', 'D', 'valide', true), x('8', 'D', 'valide', true)];
    const groupes = groupesRestants(liste);
    assert.equal(groupes.length, 3);
    assert.deepEqual(groupes.map((g) => g.lignes.length), [3, 2, 1]);
  });
  test('G5 une suggestion isolée compte : « plus aucune suggestion » n’est dit que si le menu est à zéro', () => {
    assert.equal(groupesRestants([x('1', 'A'), x('2', 'B', 'valide', true)]).length, 1);
    assert.equal(groupesRestants([x('2', 'B', 'valide', true), x('3', 'B', 'valide', true)]).length, 0);
  });
  test('G5 un groupe déjà validé qui reçoit une nouvelle suggestion reprend TOUTES ses lignes (comme le clic de la liste)', () => {
    const g = groupesRestants([x('1', 'A', 'valide', true), x('2', 'A', 'valide', true), x('3', 'A')]);
    assert.equal(g.length, 1);
    assert.deepEqual(g[0].lignes.map((l) => l.article.id), ['1', '2', '3']);
  });
  test('G5 la cible d’un rapprochement : UNE fonction pour la liste et « Suivant » (même jeton, onglet de l’article si un lien est validé)', () => {
    const libres = [x('b', 'A'), x('a', 'A')];
    const c = cibleDeRapprochement({ id: 'A', nom: 'Réf A' }, libres);
    assert.equal(c.jeton, 'a.b');
    assert.equal(c.groupeValide, false);
    assert.equal(c.cible.type, TYPE_POSTE_A_CREER);
    const v = cibleDeRapprochement({ id: 'A', nom: 'Réf A' }, [x('a', 'A', 'valide', true), x('b', 'A')]);
    assert.equal(v.groupeValide, true);
    assert.equal(v.cible.adresse, adresseRapprochementDeArticle('A', 'a.b'));
    assert.equal(cibleDeRapprochement(null, [x('a', 'A')]), null); // un seul article : pas d'onglet (la fenêtre prend le relais)
    // « Suivant » prend le premier groupe qui s'ouvre en onglet ; une suggestion isolée seule n'en a pas
    const s = suivantOuvrable(groupesRestants([x('1', 'C'), x('2', 'A'), x('3', 'A')]));
    assert.equal(s.jeton, '2.3');
    assert.equal(suivantOuvrable(groupesRestants([x('1', 'C')])), null);
    assert.equal(libelleVoirLaListe(1), 'Voir la liste (1 restant)');
  });
  test('G5 le message d’annulation d’un refus dure 8 s (délai testé, pas supposé)', () => {
    assert.equal(DUREE_ANNULATION_MS, 8000);
  });
});

describe('G6 verrous de code', () => {
  const fichiers = ['js/modules/achatsarticles/rapprochement.js', 'js/modules/achatsarticles/origine-rapprochement.js', 'js/modules/achatscommun/onglet-rapprochement-liens.js', 'js/modules/achatsarticles/sorties.js'];
  test('G6 aucun prénom, aucun .catch qui avale, aucun réseau direct dans le code du rang 4', () => {
    for (const f of fichiers) {
      const code = sansComm(lire(f));
      assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes/, f);
      assert.doesNotMatch(code, /\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/, f);
      assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|https?:\/\//, f);
    }
  });
  test('G6 le crochet de l’ancienne fenêtre ne coupe que la décision du clic, verrouillé par MODE_EMULATEURS', () => {
    const ecrans = lire('js/modules/achatsarticles/ecrans.js');
    assert.match(ecrans, /MODE_EMULATEURS && \(window\.__rapprochementAncien === true/);
    for (const f of ['js/modules/achatsarticles/ecran.js', 'js/modules/achatsarticles/rapprochement.js', 'js/modules/achatsarticles/ecran-association.js']) {
      assert.doesNotMatch(sansComm(lire(f)), /__rapprochementAncien/, f);
    }
  });
  test('G6 la fenêtre « Association » reste le repli (ouvrirAssociation), l’onglet monte le même corps (monterAssociation)', () => {
    const assoc = sansComm(lire('js/modules/achatsarticles/ecran-association.js'));
    assert.match(assoc, /export function ouvrirAssociation/);
    assert.match(assoc, /export function monterAssociation/);
    const liste = sansComm(lire('js/modules/achatsarticles/ecran.js'));
    assert.match(liste, /ouvrirLaFenetre/);
  });
  test('G6 aucune couleur écrite en dur dans le CSS du rang 4', () => {
    const css = lire('css/achatsarticles.css');
    const bloc = css.slice(css.indexOf('.page-rapprochement-onglet'));
    assert.doesNotMatch(bloc, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  test('G6 la ligne test:logique de tests/package.json contient ce test, avec une espace avant et après', () => {
    const ligne = lire('tests/package.json').split('\n').find((l) => l.includes('"test:logique"'));
    assert.match(ligne, / a-grouper-onglets-logique\.test\.js( |")/);
  });
});
