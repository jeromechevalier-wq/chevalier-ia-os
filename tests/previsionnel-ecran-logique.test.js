// Module Prévisionnel, PR 6 : la logique PURE de l'écran (js/modules/previsionnel/logique.js) et la forme de `previsionnel_lire_etat` que l'écran lit (4 mois, en-tête, motifs).
// Aucun réseau, aucune base : le vrai service du serveur tourne sur une fausse base en mémoire (tests/_previsionnel-fausse-base.js).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import {
  montantCase, montantEuros, titreMois, nomMois, styleDeCase, largeursEnPourcent, construireRangees, messageAncienFichier, titreRecapitulatif, messageErreur, verifierMetadonnees, verifierContenuExcel,
  estASaisir, texteDonneesIA, SEUIL_GROUPE,
} from '../js/modules/previsionnel/logique.js';

describe('P6 formats', () => {
  test('P6.2 montants : sans « € », sans décimales rondes, avec centimes seulement s\'il y en a', () => {
    assert.equal(montantCase(250000).replace(/\s/g, ' '), '2 500');
    assert.equal(montantCase(250050).replace(/\s/g, ' '), '2 500,50');
    assert.equal(montantCase(-30000), '-300');
    assert.equal(montantCase(null), '');
    assert.equal(montantEuros(290000).replace(/\s/g, ' '), '2 900 €');
    assert.equal(montantEuros(null), '–');
  });
  test('P6.2 mois : « Octobre 2026 », l\'année vient de l\'appelant', () => {
    assert.equal(titreMois(2026, 10), 'Octobre 2026');
    assert.equal(nomMois(2), 'février');
  });
  test('P6.2 styles : seulement des couleurs #RRGGBB venues du fichier ; tout le reste est ignoré', () => {
    assert.deepEqual(styleDeCase({ fond: '#D9E1F2', couleur: '#000000', gras: true }), { backgroundColor: '#D9E1F2', color: '#000000', fontWeight: '700' });
    assert.deepEqual(styleDeCase({ fond: 'red; background:url(x)', couleur: 'expression(1)' }), {});
    assert.deepEqual(styleDeCase(null), {});
  });
  test('P6.2 largeurs : pourcentages qui font 100, une colonne sans largeur prend la médiane', () => {
    const p = largeursEnPourcent(['A', 'B', 'C'], { A: 30, B: 10 });
    assert.equal(p.length, 3);
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 100) < 0.5);
    assert.ok(p.every((x) => x > 0));
  });
});

describe('P6 textes', () => {
  test('P6.11 ancien fichier : le ou les mois validés qui manquent, puis le nom du dernier fichier', () => {
    assert.equal(messageAncienFichier([9], 'prev.xlsx'), 'Le mois de septembre, déjà validé, n’y est pas. Ajoute plutôt la dernière version de prev.xlsx.');
    assert.match(messageAncienFichier([8, 9], 'prev.xlsx'), /Les mois de août et septembre, déjà validés, n’y sont pas/);
  });
  test('P6.10 récapitulatif : singulier et pluriel', () => {
    assert.equal(titreRecapitulatif(1), '1 case changée dans votre fichier');
    assert.equal(titreRecapitulatif(3), '3 cases changées dans votre fichier');
  });
  test('P6.6 erreurs : un compte non autorisé ne lit jamais « Reconnecte-toi » ; pas de « Réessayer » pour un refus de droit', () => {
    const e = Object.assign(new Error('x'), { codeServeur: 'previsionnel_droit_refuse', code: 'reconnexion' });
    assert.deepEqual([messageErreur(e).texte, messageErreur(e).reessayer, messageErreur(e).acces], ['Cet écran est réservé aux personnes autorisées.', false, false]);
    assert.equal(messageErreur(Object.assign(new Error('x'), { code: 'reconnexion' })).acces, true);
    assert.equal(messageErreur(new Error('x')).reessayer, true);
  });
  test('P6.8 fichier : seulement un .xlsx de taille raisonnable, dont les deux premiers octets sont « PK »', () => {
    assert.match(verifierMetadonnees({ name: 'a.txt', size: 5000 }), /\.xlsx/);
    assert.match(verifierMetadonnees({ name: 'a.xlsx', size: 0 }), /vide/);
    assert.match(verifierMetadonnees({ name: 'a.xlsx', size: 11 * 1024 * 1024 }), /trop gros/);
    assert.equal(verifierMetadonnees({ name: 'a.xlsx', size: 5000 }), null);
    assert.equal(verifierContenuExcel(new Uint8Array([0x50, 0x4b])), null);
    assert.match(verifierContenuExcel(new Uint8Array([1, 2])), /pas un vrai fichier Excel/);
  });
  test('P6.7 « Données et IA » : le texte du brief, sans nom de personne', () => {
    const t = texteDonneesIA();
    assert.match(t, /Jamais envoyé/);
    assert.match(t, /sans aucun nom/);
    assert.match(t, /ChatGPT, Claude/);
  });
});

describe('P6 forme de previsionnel_lire_etat (ce que l\'écran lit)', () => {
  const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [['https', ''].join(':') + '//app.exemple.test'] };
  async function monter() {
    const base = fausseBase();
    const f = new Map();
    const stockage = { async ecrire(b, n, c) { f.set(n, Buffer.from(c)); }, async lire(b, n) { return f.has(n) ? { contenu: f.get(n) } : null; } };
    const s = creerServicePrevisionnel({ lireConfiguration: async () => validerConfiguration(JSON.stringify(SECRET)), ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: ['a@x.test'], comptesTitulaires: [] });
    const app = (action, d = {}) => s.executer({ voie: 'navigateur', email: 'a@x.test' }, { ...d, action });
    return app;
  }
  test('P6.2 sans fichier : { aucun_fichier: true } (l\'écran montre le cas vide)', async () => {
    const app = await monter();
    assert.equal((await app('previsionnel_lire_etat', {})).aucun_fichier, true);
  });
  test('P6.2 avec fichier : mois affichés (4 au plus, finissant au mois choisi), en-tête, cases par mois, styles', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 3 });
    assert.deepEqual(e.mois_affiches, [1, 2, 3]);
    assert.equal(e.mois, 3);
    assert.ok(e.entete.textes && e.entete.colonne_libelle && e.entete.derniere_ligne > e.entete.ligne);
    const l = e.lignes.find((x) => !x.calculee);
    for (const m of e.mois_affiches) assert.ok(l.cases[m] && 'valeur' in l.cases[m]);
    assert.ok(Object.keys(e.styles).length > 0);
    const e6 = await app('previsionnel_lire_etat', { mois: 6 });
    assert.deepEqual(e6.mois_affiches, [3, 4, 5, 6]);
  });
  test('P6.4 donnée manquante : chaque case vide d\'un mois sans montant porte un motif (jamais vide), « à saisir » seulement pour le mois choisi', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 5 });
    const vides = e.lignes.filter((x) => !x.calculee).flatMap((x) => e.mois_affiches.map((m) => x.cases[m]).filter((c) => c.valeur === null));
    assert.ok(vides.length > 0);
    for (const c of vides) assert.ok(typeof c.manque?.motif === 'string' && c.manque.motif.length > 5, 'motif présent');
    assert.equal(estASaisir({ valeur: null, manque: { code: 'sans_source', motif: 'x' } }), false);
    assert.equal(estASaisir({ valeur: null, manque: { code: 'balance_absente', motif: 'x' } }), true);
    assert.equal(estASaisir({ valeur: 100 }), false);
  });
  test('P6.2 rangées : les lignes sans montant qui se suivent (au moins 3) deviennent UN groupe ; aucune ligne ne disparaît', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 6 });
    const rangees = construireRangees(e);
    const comptees = rangees.reduce((n, r) => n + (r.genre === 'ligne' ? 1 : r.genre === 'groupe' ? r.lignes.length : 0), 0);
    assert.equal(comptees, e.lignes.length, 'toutes les lignes du fichier restent (en ligne ou dans un groupe)');
    assert.ok(rangees.filter((r) => r.genre === 'groupe').every((g) => g.lignes.length >= SEUIL_GROUPE));
  });
});

describe('P6 le module est branché sans passe-droit', () => {
  const lire = (c) => readFileSync(new URL(c, import.meta.url), 'utf8');
  test('P6.1 aucune lecture de table directe, aucun appel réseau, aucune couleur écrite dans le module', () => {
    for (const f of ['index.js', 'ecrans.js', 'donnees.js', 'ecran-tableau.js', 'depot.js', 'logique.js', 'etat.js']) {
      const src = lire(`../js/modules/previsionnel/${f}`).replace(/\/\/.*$/gm, '');
      assert.ok(!/fetch\(|XMLHttpRequest|actions-metier|\.lire\(|clientBase\(\)\.lire/.test(src), `${f} : aucun appel direct à une table ni au réseau`);
      assert.ok(!/#[0-9a-fA-F]{6}\b/.test(src.replace(/HEX = [^\n]*/, '')), `${f} : aucune couleur écrite en dur`);
    }
  });
  test('P6.1 le module est éteint par défaut, réservé, sans outil MCP ni collection', async () => {
    const { MODULES_DECLARES } = await import('../js/os/registre.js');
    const m = MODULES_DECLARES.find((x) => x.id === 'previsionnel');
    assert.ok(m && m.surReglage === true && m.seulJerome === true && m.outilsMcp.length === 0 && m.collections.length === 0 && m.dependances.length === 0);
    assert.equal(m.entreeMenu, 'previsionnel/tableau');
  });
});
