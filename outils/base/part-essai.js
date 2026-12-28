// « --partie 2/4 » pour les deux essais longs (tester-espace-partout.mjs, tester-renommage.mjs) : leur durée vient des fichiers de outils/base/tests
// joués un par un sur la base mise à jour. Seule cette liste est répartie entre les machines ; tout le reste de l'essai (mise en place et contrôles)
// est joué par CHAQUE part, donc chaque fichier part de la même base qu'avant. Sans --partie : tout, comme avant (lancement à la main).
// Chaque fichier est dans UNE part exactement (repartir, le même que tester.js ; preuve : tests/base-choix-essais.test.js).
'use strict';

const { repartir } = require('./choisir-tests.js');

// Lit « --partie i/n » dans la ligne de commande. null : pas demandé. Mal écrit : erreur (jamais « rien à jouer » en silence).
function lirePartie(argv) {
  const i = argv.indexOf('--partie');
  if (i < 0) return null;
  const m = /^([1-9]\d?)\/([1-9]\d?)$/.exec(argv[i + 1] ?? '');
  if (!m || Number(m[1]) > Number(m[2])) throw new Error('--partie attend un numéro comme 2/4.');
  return { i: Number(m[1]), n: Number(m[2]), texte: m[0] };
}

// Les fichiers de la part, dans l'ordre de « noms ».
function maPart(noms, partie) {
  if (!partie) return noms;
  const miens = new Set(repartir(noms, partie.n)[partie.i - 1]);
  if (!miens.size) throw new Error(`--partie ${partie.texte} : aucun fichier dans cette part`);
  return noms.filter((f) => miens.has(f));
}

module.exports = { lirePartie, maPart };
