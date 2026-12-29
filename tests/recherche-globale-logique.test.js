// Recherche globale H5 (décisions de Jérôme du 05/12/2026 : 7, 8, 9, 11, 12, 14), logique pure et contrôles de code, sans serveur ni navigateur.
// Un test par critère : le nom commence par le numéro de la décision. Écran (navigateur) : tests/e2e/recherche-globale.spec.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  LIMITE_PAR_GROUPE, limiterGroupes, fusionnerStatuts, texteErreurModule, routeResultats, saisieDeRoute, titreOnglet, typesDeResultats, totalResultats, phraseTypesVides,
  saisieAssezLongue, iconeDuType, ordonnerGroupes,
} from '../js/os/recherche-logique.js';
import { rechercherAchats, cheminListeUneLigne, creerPorteRecherche, TYPES_ACHATS, PORTE_RECHERCHE_ACHATS } from '../js/modules/achatscommun/recherche-achats.js';
import { posteDeRoute, posteDeChose, appliquerRoute } from '../js/os/postes-coque.js';
import { creerMagasinPostes } from '../js/os/postes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const lienDe = (r) => `#/${r}`;
const elements = (n, prefixe = 'x') => Array.from({ length: n }, (_, i) => ({ id: `${prefixe}${i}`, libelle: `${prefixe} ${i}` }));

describe('9 trois résultats par groupe dans la liste déroulante', () => {
  test('9.1 chaque groupe est coupé à 3, le total est gardé, un groupe vide disparaît', () => {
    const g = limiterGroupes([{ titre: 'Personnes', resultats: elements(8) }, { titre: 'Affaires', resultats: [] }, { titre: 'Devis', resultats: elements(2) }]);
    assert.equal(LIMITE_PAR_GROUPE, 3);
    assert.deepEqual(g.map((x) => [x.titre, x.resultats.length, x.total]), [['Personnes', 3, 8], ['Devis', 2, 2]]);
  });
  test('9.2 les groupes d’origine ne sont pas modifiés (la page Résultats montre tout)', () => {
    const d = [{ titre: 'Personnes', resultats: elements(8) }];
    limiterGroupes(d);
    assert.equal(d[0].resultats.length, 8);
  });
  test('9.3 « Voir tous les résultats » : la route garde la saisie et se relit à l’identique', () => {
    const r = routeResultats('  point   q ');
    assert.equal(r, 'recherche/resultats/point%20q');
    assert.equal(saisieDeRoute('recherche/resultats/point q'), 'point q'); // le routeur a déjà décodé
    assert.equal(saisieDeRoute('crm/personnes'), null);
    assert.equal(saisieDeRoute('recherche/resultats/'), null);
  });
  test('9.4 une saisie de moins de 2 lettres ne cherche pas', () => {
    assert.equal(saisieAssezLongue('p'), false);
    assert.equal(saisieAssezLongue(' p '), false);
    assert.equal(saisieAssezLongue('po'), true);
  });
});

describe('11 page Résultats dans un onglet de travail, types à gauche avec compteurs', () => {
  const groupes = [
    { titre: 'Fournisseurs', resultats: elements(1) }, { titre: 'Factures', resultats: elements(3) },
    { titre: 'Chantiers', resultats: [] }, { titre: 'Articles', resultats: [] },
  ];
  test('11.1 exemple chiffré du dessin : 1 fournisseur + 3 factures + 0 + 0 = 4 résultats', () => {
    assert.equal(totalResultats(groupes), 4);
  });
  test('11.2 les types à 0 passent en bas (ordre d’arrivée gardé sinon)', () => {
    const t = typesDeResultats([{ titre: 'Chantiers', resultats: [] }, ...groupes.filter((g) => g.titre !== 'Chantiers')]);
    assert.deepEqual(t.map((x) => [x.titre, x.nombre]), [['Fournisseurs', 1], ['Factures', 3], ['Chantiers', 0], ['Articles', 0]]);
  });
  test('11.3 la phrase « Chantiers et Articles : 0 résultat, en bas de la liste de gauche. »', () => {
    assert.equal(phraseTypesVides(typesDeResultats(groupes)), 'Chantiers et Articles : 0 résultat, en bas de la liste de gauche.');
    assert.equal(phraseTypesVides(typesDeResultats([{ titre: 'Devis', resultats: elements(1) }])), null);
  });
  test('11.4 l’onglet s’appelle « Résultats : point q », un onglet par saisie, sans sous-onglets', () => {
    const p = posteDeChose('recherche/resultats/point q', lienDe);
    assert.equal(p.titre, 'Résultats : point q');
    assert.equal(p.type, 'recherche');
    assert.equal(p.adresse, '#/recherche/resultats/point%20q');
    assert.equal(p.fiche, undefined);
    assert.equal(posteDeRoute('recherche/resultats/Point  Q', { lienDe, entrees: [] }).cle, p.cle, 'casse et espaces ignorés : même onglet');
    assert.notEqual(posteDeChose('recherche/resultats/autre', lienDe).cle, p.cle);
    assert.equal(titreOnglet('x'.repeat(40)).length, 'Résultats : '.length + 24);
  });
  test('11.5 la route ouvre son propre onglet (famille « Recherche », B3 du 06/12/2026), et le retrouve au second passage ; une page du menu n’ajoute aucun onglet', () => {
    const magasin = creerMagasinPostes();
    const ctx = { entrees: [{ chemin: 'crm/personnes', libelle: 'Personnes' }], sousEntree: [], accueil: null, lienDe };
    appliquerRoute(magasin, 'crm/personnes', ctx);
    appliquerRoute(magasin, 'recherche/resultats/point q', ctx);
    assert.deepEqual(magasin.liste().map((x) => x.titre), ['Résultats : point q']);
    assert.equal(magasin.actif().famille, 'recherche');
    appliquerRoute(magasin, 'crm/personnes', ctx);
    appliquerRoute(magasin, 'recherche/resultats/point q', ctx);
    assert.equal(magasin.liste().length, 1, 'pas de doublon');
    assert.equal(magasin.actif().titre, 'Résultats : point q');
  });
  test('11.6 chaque type a son icône (les mêmes dans la liste et dans la page)', () => {
    for (const t of ['Personnes', 'Organisations', 'Affaires', 'Projets', 'Devis', ...TYPES_ACHATS]) assert.notEqual(iconeDuType(t), 'search', t);
  });
});

describe('12 chantier et article : la liste avec cette seule ligne', () => {
  test('12.1 un chantier et un article mènent à la liste du type avec leur identifiant', () => {
    assert.equal(cheminListeUneLigne('Chantiers', 'c1'), 'achatschantiers/liste/c1');
    assert.equal(cheminListeUneLigne('Articles', 'a 1'), 'achatsarticles/liste/a%201');
    assert.equal(cheminListeUneLigne('Articles', ''), null);
    assert.equal(cheminListeUneLigne('Factures', 'f1'), null, 'une facture a son onglet de fiche, pas cette règle');
  });
  test('12.2 l’écran des articles lit l’identifiant de l’adresse et le sépare du filtre « suggestions »', () => {
    const ecrans = lire('js/modules/achatsarticles/ecrans.js');
    assert.match(ecrans, /segs\[1\] !== FILTRE_SUGGESTIONS/);
    assert.match(ecrans, /rendreEcran\(conteneur, \{ filtre: seul \|\| groupe \? null : \(segs\[1\] \?\? null\), seul, poste, ouvrirGroupe: groupe(, ongletArticle)?(, ongletRapprochement)?(, requete: segs\.length === 1 \? requeteCourante\(\) : '')? \}\)/);
    const ecran = lire('js/modules/achatsarticles/ecran.js');
    assert.match(ecran, /if \(seul !== null\) return construireArbre\([^\n]*passants: toute\.filter/); // lot C : `affiches()` (réservée à l'export de l'écran) est partie, l'arbre filtre
    assert.match(ecran, /pastille-article-seul/);
    assert.match(ecran, /Voir tous les articles/);
  });
  test('12.3 l’écran des chantiers savait déjà montrer un seul chantier (liste/<id>) : rien perdu', () => {
    assert.match(lire('js/modules/achatschantiers/ecrans.js'), /seul: segs\[1\] \?\? null/);
  });
});

describe('14 un type qui échoue est dit, un type pas encore branché est dit en gris', () => {
  test('14.1b accord : féminin seulement si tous les types le sont', () => {
    assert.equal(texteErreurModule(['Factures'], 'Achats'), 'Les factures n\'ont pas pu être cherchées.');
    assert.equal(texteErreurModule(['Fournisseurs', 'Factures'], 'Achats'), 'Les fournisseurs et factures n\'ont pas pu être cherchés.');
  });
  test('14.1 le texte du dessin : « Les chantiers n’ont pas pu être cherchés. »', () => {
    assert.equal(texteErreurModule(['Chantiers'], 'Chantiers'), 'Les chantiers n\'ont pas pu être cherchés.');
    assert.equal(texteErreurModule(['Personnes', 'Organisations', 'Affaires'], 'Affaires'), 'Les personnes, organisations et affaires n\'ont pas pu être cherchées.');
    assert.equal(texteErreurModule([], 'Veille'), 'La recherche dans « Veille » n\'a pas pu aboutir.');
  });
  test('14.2 la coque attrape l’échec d’un module, le dit avec « Réessayer » et ne coupe pas les autres', () => {
    const shell = lire('js/os/shell.js');
    assert.match(shell, /etat: 'erreur', texte: texteErreurModule\(api\.typesRecherche/);
    assert.match(shell, /reessayer: true/);
    assert.match(shell, /statuts\.push\(\.\.\.\(r\.statuts \|\| \[\]\)\)/);
    const ui = lire('js/os/ui.js');
    assert.match(ui, /reessayer-recherche/);
    assert.match(ui, /'Réessayer'/);
  });
  // 11/12/2026 : la porte `rechercher_achats` existe. Sans réponse possible (ici : l'appel échoue), chaque module Achats le dit en gris avec un ⓘ, jamais en rouge.
  const porteEnPanne = (raison) => {
    const taches = [];
    const porte = creerPorteRecherche({ appeler: async () => { throw Object.assign(new Error(raison), { raison }); }, planifier: (f) => taches.push(f), annuler: () => {} });
    return { porte, repondre: () => Promise.all(taches.splice(0).map((f) => f())) };
  };
  test('14.3 la porte est branchée ; quand elle ne peut pas répondre, chaque module Achats répond « indisponible » (gris, ⓘ), jamais « erreur » (pas de rouge)', async () => {
    assert.equal(typeof PORTE_RECHERCHE_ACHATS, 'function');
    const { porte, repondre } = porteEnPanne('ancienne');
    for (const t of TYPES_ACHATS) rechercherAchats(t, 'point q', { porte });
    await repondre();
    for (const t of TYPES_ACHATS) {
      const r = rechercherAchats(t, 'point q', { porte });
      assert.deepEqual(r.groupes, []);
      assert.equal(r.statuts.length, 1);
      assert.equal(r.statuts[0].etat, 'indisponible');
      assert.deepEqual(r.statuts[0].types, [t]);
      assert.ok(r.statuts[0].info.length > 20, 'le ⓘ dit pourquoi');
    }
  });
  test('14.4 les quatre statuts Achats se fusionnent en UNE ligne dont les types s’additionnent', async () => {
    const { porte, repondre } = porteEnPanne('panne');
    TYPES_ACHATS.forEach((t) => rechercherAchats(t, 'point q', { porte }));
    await repondre();
    const s = fusionnerStatuts(TYPES_ACHATS.flatMap((t) => rechercherAchats(t, 'point q', { porte }).statuts));
    assert.equal(s.length, 1);
    assert.deepEqual(s[0].types, [...TYPES_ACHATS]);
  });
  test('14.5 une fois la porte branchée, le fournisseur de résultats la passe tel quel (même mécanisme)', () => {
    const porte = (type, saisie, o) => ({ groupes: [{ titre: type, resultats: [{ id: '1', libelle: saisie, tout: o.tout }] }] });
    const r = rechercherAchats('Factures', 'fa', { tout: true, porte });
    assert.equal(r.groupes[0].titre, 'Factures');
    assert.equal(r.groupes[0].resultats[0].tout, true);
  });
  test('14.6 types « manque » en bas de la colonne de gauche, avec « – » (donnée manquante)', async () => {
    const { porte, repondre } = porteEnPanne('panne');
    TYPES_ACHATS.forEach((t) => rechercherAchats(t, 'xx', { porte }));
    await repondre();
    const statuts = fusionnerStatuts(TYPES_ACHATS.flatMap((t) => rechercherAchats(t, 'xx', { porte }).statuts));
    const t = typesDeResultats([{ titre: 'Personnes', resultats: elements(2) }, { titre: 'Affaires', resultats: [] }], statuts);
    assert.deepEqual(t.map((x) => [x.titre, x.nombre, x.manque]), [['Personnes', 2, false], ['Affaires', 0, false], ['Fournisseurs', null, true], ['Factures', null, true], ['Chantiers', null, true], ['Articles', null, true]]);
  });
});

describe('7 8 la barre est sur toutes les pages sauf les applications de module', () => {
  test('7.1 plus de liste blanche de pages : seule la route d’une application de module cache la barre', () => {
    const shell = lire('js/os/shell.js');
    assert.doesNotMatch(shell, /PAGES_AVEC_OUTILS/);
    assert.match(shell, /const avecOutils = !modeAppli && !ROUTES_SANS_BARRE\.includes\(route\);/);
    assert.match(shell, /const ROUTES_SANS_BARRE = \['accueil'\];/); // exception gardée : le village d'une maison (verrous V11 et V21 de maison-village.spec.js)
    assert.match(shell, /export const PAGES_APPLICATION = \[/);
  });
  test('7.2 le champ est centré, 560 px au plus (CSS), et « / » écrit toujours dans le champ (placeholder)', () => {
    const css = lire('css/os.css');
    assert.match(css, /grid-template-columns: 1fr minmax\(0, 560px\) 1fr/);
    assert.match(lire('js/os/shell.js'), /placeholder: 'Rechercher \(\/\)'/);
  });
  test('7.3 aucun prénom ni couleur de texte en dur dans la page Résultats et la logique', () => {
    for (const f of ['js/os/recherche-resultats.js', 'js/os/recherche-logique.js', 'js/modules/achatscommun/recherche-achats.js']) {
      assert.doesNotMatch(lire(f), /#[0-9a-fA-F]{3,8}\b/, f);
    }
  });
  test('7.4 la recherche des achats n’ouvre aucune connexion elle-même : tout passe par l’action de la porte (js/os/acces-base.js)', () => {
    const f = lire('js/modules/achatscommun/recherche-achats.js');
    assert.doesNotMatch(f, /fetch\(|rpc\(|\.lire\(|\.appeler\(/);
    assert.match(f, /base\.action\(ACTION_RECHERCHE/);
  });
});

describe('groupes des Achats dans l’ordre du dessin', () => {
  test('9.5 Fournisseurs, Factures, Chantiers, Articles, quel que soit l’ordre des modules ; les autres groupes ne bougent pas', () => {
    const g = ['Personnes', 'Fournisseurs', 'Chantiers', 'Articles', 'Factures', 'Devis'].map((titre) => ({ titre }));
    assert.deepEqual(ordonnerGroupes(g).map((x) => x.titre), ['Personnes', 'Fournisseurs', 'Factures', 'Chantiers', 'Articles', 'Devis']);
  });
});
