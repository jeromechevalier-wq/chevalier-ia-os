// PR P4 (vues, listes et onglets) : le magasin des postes de travail (logique pure). Un « poste » = un onglet de travail (nom de code).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes, cleDeListe, cleDeChose, nomAffiche } from '../js/os/postes.js';
import { fichiersDeSerie } from './series.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

const ETAT = () => ({
  typeListe: 'factures', vue: 'a-traiter', filtresAjoutes: [{ champ: 'fournisseur', valeurs: ['a', 'b'] }],
  recherche: 'béton', tri: { colonne: 'date', sens: 'desc' }, page: 3, ligneOuverte: 'f-12',
});
const poste = (cle, extra = {}) => ({ cle, type: cle.startsWith('liste') ? 'liste' : 'chose', titre: `Titre ${cle}`, adresse: `/${cle}`, ...extra });

describe('magasin de postes', () => {
  test('cas vide : un magasin neuf est vide, sans erreur', () => {
    const m = creerMagasinPostes();
    assert.deepEqual(m.liste(), []);
    assert.equal(m.actif(), null);
    assert.equal(m.trouver('liste:x'), null);
  });

  test('P4.1 ouvrir deux fois la même clé de liste retrouve le même poste, sans écraser l\'état', () => {
    const m = creerMagasinPostes();
    const cle = cleDeListe('factures');
    m.ouvrir(poste(cle, { etat: ETAT() }));
    m.ouvrir(poste(cleDeListe('devis')));
    const r = m.ouvrir(poste(cle, { titre: 'Factures (nouveau)', adresse: '/nouvelle', etat: { vue: 'autre' } }));
    assert.equal(m.liste().length, 2);
    assert.equal(m.actif().cle, cle);
    assert.deepEqual(r.etat, ETAT());
    assert.equal(r.titre, 'Factures (nouveau)');
    assert.equal(r.adresse, '/nouvelle');
  });

  test('P4.2 choses différentes = postes différents, même chose = un seul, liste et chose ne se confondent pas', () => {
    const m = creerMagasinPostes();
    m.ouvrir(poste(cleDeChose('fournisseur', '1')));
    m.ouvrir(poste(cleDeChose('fournisseur', '2')));
    assert.equal(m.liste().length, 2);
    m.ouvrir(poste(cleDeChose('fournisseur', '1')));
    assert.equal(m.liste().length, 2);
    assert.equal(m.actif().cle, 'chose:fournisseur:1');
    assert.notEqual(cleDeListe('1'), cleDeChose('fournisseur', '1'));
    m.ouvrir(poste(cleDeListe('fournisseur')));
    assert.equal(m.liste().length, 3);
  });

  test('P4.3 l\'état gardé revient identique, en copie dans les deux sens', () => {
    const m = creerMagasinPostes();
    const a = cleDeListe('factures');
    const b = cleDeListe('devis');
    m.ouvrir(poste(a));
    m.ouvrir(poste(b));
    const donne = ETAT();
    m.garderEtat(a, donne);
    donne.page = 99;
    donne.filtresAjoutes[0].valeurs.push('zzz');
    m.activer(b);
    m.activer(a);
    const recu = m.trouver(a).etat;
    assert.deepEqual(recu, ETAT());
    recu.vue = 'casse';
    recu.filtresAjoutes.length = 0;
    m.actif().etat.page = 5;
    assert.deepEqual(m.trouver(a).etat, ETAT());
    m.liste()[0].etat.recherche = 'x';
    assert.deepEqual(m.trouver(a).etat, ETAT());
  });

  test('P4.4 fermeture : voisin de gauche, sinon de droite ; un poste non actif ne change pas l\'actif', () => {
    const m = creerMagasinPostes();
    ['a', 'b', 'c', 'd'].forEach((x) => m.ouvrir(poste(cleDeListe(x))));
    m.activer('liste:c');
    assert.equal(m.fermer('liste:c').actif.cle, 'liste:b');
    assert.equal(m.fermer('liste:d').actif.cle, 'liste:b'); // non actif : l'actif reste
    m.activer('liste:a');
    const r = m.fermer('liste:a');
    assert.equal(r.actif.cle, 'liste:b');
    assert.equal(m.actif().cle, 'liste:b');
    assert.deepEqual(m.liste().map((p) => p.cle), ['liste:b']);
  });

  test('P4.5 fermer le dernier poste : retour accueil ; clé inconnue : « inconnu », rien ne bouge', () => {
    const m = creerMagasinPostes();
    m.ouvrir(poste(cleDeListe('a')));
    assert.doesNotThrow(() => m.fermer('liste:zzz'));
    const inconnu = m.fermer('liste:zzz');
    assert.equal(inconnu.resultat, 'inconnu');
    assert.equal(inconnu.retourAccueil, false);
    assert.equal(m.liste().length, 1);
    assert.equal(m.actif().cle, 'liste:a');
    const dernier = m.fermer('liste:a');
    assert.equal(dernier.retourAccueil, true);
    assert.equal(dernier.resultat, 'ferme');
    assert.equal(m.actif(), null);
    assert.deepEqual(m.liste(), []);
  });

  test('P4.6 trouverParAdresse : le poste, sinon rien ; deux postes de même adresse = le plus à gauche (règle choisie)', () => {
    const m = creerMagasinPostes();
    m.ouvrir(poste('liste:a', { adresse: '/x' }));
    m.ouvrir(poste('liste:b', { adresse: '/y' }));
    m.ouvrir(poste('liste:c', { adresse: '/x' }));
    assert.equal(m.trouverParAdresse('/y').cle, 'liste:b');
    assert.equal(m.trouverParAdresse('/absente'), null);
    assert.equal(m.trouverParAdresse('/x').cle, 'liste:a');
    assert.equal(m.trouverParAdresse(undefined), null);
  });

  test('P4.7 nomAffiche : 12 caractères puis « … », en caractères et en NFC', () => {
    assert.equal(nomAffiche('Fournisseur Vert'), 'Fournisseur …');
    assert.equal(Array.from(nomAffiche('Fournisseur Vert')).length, 13);
    assert.equal(nomAffiche('Fournisseur!'), 'Fournisseur!');
    assert.equal(nomAffiche('Factures'), 'Factures');
    assert.equal(nomAffiche('Électricité é'), 'Électricité …'); // 13 caractères : 12 gardés (dont l'espace) puis « … »
  });

  test('P4.7 bis comptage : accents, émoji d\'un point de code, forme décomposée, refus du nom vide', () => {
    const e12 = 'Électricité!'; // 12 caractères
    assert.equal(Array.from(e12).length, 12);
    assert.equal(nomAffiche(e12), e12);
    assert.equal(nomAffiche(`${e12}x`), `${e12}…`);
    const emoji = '😀'.repeat(12);
    assert.equal(nomAffiche(emoji), emoji);
    assert.equal(nomAffiche(`${emoji}😀`), `${emoji}…`);
    const decompose = 'é'.repeat(12); // 12 « é » en deux points de code chacun : normalisés en NFC avant de compter
    assert.equal(nomAffiche(decompose), 'é'.repeat(12));
    assert.equal(nomAffiche(`${decompose}é`), `${'é'.repeat(12)}…`);
    for (const mauvais of ['', '   ', null, undefined, 12, {}]) assert.throws(() => nomAffiche(mauvais), /postes/);
  });

  test('P4.8 entrées invalides : erreur claire, magasin intact', () => {
    const m = creerMagasinPostes();
    m.ouvrir(poste('liste:a', { etat: ETAT() }));
    const avant = JSON.stringify(m.liste());
    const mauvais = [
      { ...poste('liste:b'), cle: '' },
      { ...poste('liste:b'), cle: undefined },
      { ...poste('liste:b'), titre: 12 },
      { ...poste('liste:b'), adresse: null },
      { ...poste('liste:b'), type: '' },
      { ...poste('liste:b'), etat: { f: () => 1 } },
      { ...poste('liste:b'), etat: { a: undefined } },
      { ...poste('liste:b'), etat: { n: Number.NaN } },
    ];
    for (const entree of mauvais) assert.throws(() => m.ouvrir(entree), /postes/);
    assert.throws(() => m.ouvrir(), /postes/);
    assert.throws(() => m.garderEtat('liste:a', { f() {} }), /postes/);
    assert.throws(() => m.garderEtat('liste:a', null), /postes/);
    assert.throws(() => m.garderEtat('liste:a', [1]), /postes/);
    assert.throws(() => m.garderEtat('liste:inconnue', {}), /postes/);
    assert.throws(() => cleDeListe(''), /postes/);
    assert.throws(() => cleDeChose('fournisseur', undefined), /postes/);
    assert.throws(() => cleDeChose(' ', '1'), /postes/);
    assert.equal(JSON.stringify(m.liste()), avant);
    assert.equal(m.actif().cle, 'liste:a');
    const circulaire = {};
    circulaire.moi = circulaire;
    assert.throws(() => m.garderEtat('liste:a', circulaire), /postes/);
    assert.equal(JSON.stringify(m.liste()), avant);
  });

  test('P4.9 un titre avec du code ou des guillemets reste du texte brut', () => {
    const m = creerMagasinPostes();
    const titre = '<script>alert(1)</script> "Exemple" \'x\' & <b>';
    // Le magasin ne modifie rien : c'est l'écran (PR suivante) qui échappera le texte.
    m.ouvrir(poste('chose:fournisseur:9', { titre }));
    assert.equal(m.trouver('chose:fournisseur:9').titre, titre);
    assert.equal(m.actif().titre, titre);
    assert.equal(m.liste()[0].titre, titre);
  });

  test('P4.10 statique : fichier autonome, non branché, joué par test:logique', () => {
    const code = sansComm(readFileSync(join(RACINE, 'js/os/postes.js'), 'utf8'));
    assert.doesNotMatch(code, /\b(import|require)\b/);
    for (const mot of ['document', 'window', 'localStorage', 'sessionStorage', 'fetch']) {
      assert.doesNotMatch(code, new RegExp(`\\b${mot}\\b`), mot);
    }
    // P5 branche le magasin dans la coque : seul shell.js crée le magasin ; main.js, router.js et espace-modules.js ne le connaissent pas.
    for (const f of ['js/main.js', 'js/os/router.js', 'js/os/espace-modules.js']) {
      const t = readFileSync(join(RACINE, f), 'utf8');
      assert.doesNotMatch(t, /['"][^'"]*\/postes\.js['"]/, f);
      assert.doesNotMatch(t, /creerMagasinPostes/, f);
    }
    const appelants = ['js/os/shell.js', 'js/os/barre-postes.js', 'js/os/postes-coque.js'].filter((f) => /creerMagasinPostes\(/.test(sansComm(readFileSync(join(RACINE, f), 'utf8'))));
    assert.deepEqual(appelants, ['js/os/shell.js']);
    const scripts = JSON.parse(readFileSync(join(RACINE, 'tests/package.json'), 'utf8')).scripts;
    assert.equal(scripts['test:logique'], 'node lancer-serie.js logique');
    assert.ok(fichiersDeSerie('logique').includes('postes.test.js'));
  });

  test('P4.11 deux magasins ne partagent rien', () => {
    const m1 = creerMagasinPostes();
    const m2 = creerMagasinPostes();
    m1.ouvrir(poste('liste:a', { etat: ETAT() }));
    assert.deepEqual(m2.liste(), []);
    assert.equal(m2.actif(), null);
    m2.ouvrir(poste('liste:a', { titre: 'Autre' }));
    m2.garderEtat('liste:a', { vue: 'z' });
    assert.deepEqual(m1.trouver('liste:a').etat, ETAT());
    assert.equal(m1.trouver('liste:a').titre, 'Titre liste:a');
  });
});

describe('P5.19 remplacerActif (le poste actif change de liste, à la même place)', () => {
  const nouveau = (cle, extra = {}) => ({ cle, type: 'liste', titre: `Titre ${cle}`, adresse: `#/${cle}`, ...extra });
  const trois = () => {
    const m = creerMagasinPostes();
    m.ouvrir(poste('liste:a'));
    m.ouvrir(poste('liste:b'));
    m.ouvrir(poste('liste:c'));
    m.garderEtat('liste:b', ETAT());
    m.activer('liste:b');
    return m;
  };

  test('P5.19 garde la place et remet l\'état à vide quand la clé change', () => {
    const m = trois();
    const r = m.remplacerActif(nouveau('liste:z'));
    assert.deepEqual(m.liste().map((p) => p.cle), ['liste:a', 'liste:z', 'liste:c']);
    assert.equal(m.actif().cle, 'liste:z');
    assert.deepEqual(r.etat, {});
    assert.equal(r.adresse, '#/liste:z');
    assert.equal(r.titre, 'Titre liste:z');
    assert.equal(m.trouver('liste:b'), null);
  });

  test('P5.19 même clé que le poste actif : titre et adresse changent, place et état gardé sont conservés', () => {
    const m = trois();
    const r = m.remplacerActif(nouveau('liste:b', { titre: 'Autre titre', adresse: '#/liste:b/sous-page' }));
    assert.deepEqual(m.liste().map((p) => p.cle), ['liste:a', 'liste:b', 'liste:c']);
    assert.equal(r.titre, 'Autre titre');
    assert.equal(r.adresse, '#/liste:b/sous-page');
    assert.deepEqual(r.etat, ETAT());
  });

  test('P5.19 collision avec un AUTRE poste : il devient actif et prend adresse et titre ; l\'actif d\'avant reste tel quel', () => {
    const m = trois();
    const avant = m.trouver('liste:b');
    const r = m.remplacerActif(nouveau('liste:c', { titre: 'Neuf', adresse: '#/liste:c/neuf' }));
    assert.equal(m.actif().cle, 'liste:c');
    assert.equal(r.titre, 'Neuf');
    assert.equal(r.adresse, '#/liste:c/neuf');
    assert.deepEqual(m.trouver('liste:b'), avant);
    assert.equal(m.liste().length, 3);
  });

  test('P5.19 entrées invalides refusées sans rien modifier ; aucun poste actif = refus clair', () => {
    const m = trois();
    const avant = JSON.stringify(m.liste());
    const cleAvant = m.actif().cle;
    for (const mauvais of [undefined, {}, nouveau(''), nouveau('liste:z', { type: '' }), nouveau('liste:z', { titre: 12 }), nouveau('liste:z', { adresse: null })]) {
      assert.throws(() => m.remplacerActif(mauvais), /postes/);
    }
    assert.equal(JSON.stringify(m.liste()), avant);
    assert.equal(m.actif().cle, cleAvant);
    const vide = creerMagasinPostes();
    assert.throws(() => vide.remplacerActif(nouveau('liste:z')), /aucun poste actif/);
    assert.deepEqual(vide.liste(), []);
  });
});

// ───────────────────────────── P6 : renommer
describe('P6.13 renommer (le titre d\u2019un onglet qui apprend le vrai nom de sa chose)', () => {
  test('P6.13 change le titre seulement : la place, l\u2019état et l\u2019actif restent', () => {
    const m = creerMagasinPostes();
    m.ouvrir({ cle: cleDeListe('a'), type: 'a', titre: 'A', adresse: '#/a' });
    m.ouvrir({ cle: cleDeChose('fournisseur', 'fo1'), type: 'fournisseur', titre: 'Fournisseur', adresse: '#/f' });
    m.ouvrir({ cle: cleDeListe('b'), type: 'b', titre: 'B', adresse: '#/b' });
    m.garderEtat(cleDeChose('fournisseur', 'fo1'), { vue: 'x' });
    const copie = m.renommer(cleDeChose('fournisseur', 'fo1'), 'Point Q Matériaux');
    assert.equal(copie.titre, 'Point Q Matériaux');
    assert.deepEqual(m.liste().map((p) => p.titre), ['A', 'Point Q Matériaux', 'B']);
    assert.deepEqual(m.trouver(cleDeChose('fournisseur', 'fo1')).etat, { vue: 'x' });
    assert.equal(m.actif().cle, cleDeListe('b'));
  });
  test('P6.13 refuse un titre vide ou un poste inconnu sans rien modifier ; le titre reste du texte brut', () => {
    const m = creerMagasinPostes();
    m.ouvrir({ cle: cleDeListe('a'), type: 'a', titre: 'A', adresse: '#/a' });
    for (const titre of ['', '   ', null, undefined, 3]) assert.throws(() => m.renommer(cleDeListe('a'), titre), /postes : /);
    assert.throws(() => m.renommer('chose:x:y', 'Z'), /postes : poste inconnu/);
    assert.equal(m.trouver(cleDeListe('a')).titre, 'A');
    assert.equal(m.renommer(cleDeListe('a'), '<img src=x onerror=alert(1)>').titre, '<img src=x onerror=alert(1)>');
  });
});
