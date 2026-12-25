// T30, la fin (25/12/2026) : le mot lu est « comptée », plus « acceptée ». Le statut interne `acceptee` ne change pas (ni base, ni nom d'argument).
// C-10 : dans les textes écrits entre guillemets de js/ et de functions/src/ (hors commentaires), aucune phrase ne mêle « accepté(e)(s) » et « facture » ou « dépense ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

/** Les textes d'un fichier JavaScript ('…', "…", `…`), sans les commentaires ni les expressions rationnelles. Les ${…} d'un gabarit sont lus à part. */
function textes(source) {
  const rendus = [];
  let i = 0; let avant = ''; // dernier signe de code : dit si « / » ouvre une expression rationnelle
  function code(finAccolade) {
    let ouvertes = 0;
    while (i < source.length) {
      const c = source[i];
      if (c === '/' && source[i + 1] === '/') { while (i < source.length && source[i] !== '\n') i += 1; continue; }
      if (c === '/' && source[i + 1] === '*') { const f = source.indexOf('*/', i + 2); i = f < 0 ? source.length : f + 2; continue; }
      if (c === '\'' || c === '"') { chaine(c); avant = 'a'; continue; }
      if (c === '`') { gabarit(); avant = 'a'; continue; }
      if (c === '/' && (/^$|[(,=:[!&|?{};+*%<>~^-]$/.test(avant) || /(?:^|[^\w$.])(return|typeof|case)\s*$/.test(source.slice(Math.max(0, i - 8), i)))) { rationnelle(); avant = 'a'; continue; }
      if (c === '{') ouvertes += 1;
      if (c === '}') { if (finAccolade && ouvertes === 0) { i += 1; return; } ouvertes -= 1; }
      if (!/\s/.test(c)) avant = c;
      i += 1;
    }
  }
  function chaine(q) {
    let t = ''; i += 1;
    while (i < source.length && source[i] !== q && source[i] !== '\n') { if (source[i] === '\\') { t += source[i + 1]; i += 2; } else { t += source[i]; i += 1; } }
    i += 1; rendus.push(t);
  }
  function gabarit() {
    let t = ''; i += 1;
    while (i < source.length && source[i] !== '`') {
      if (source[i] === '\\') { t += source[i + 1]; i += 2; }
      else if (source[i] === '$' && source[i + 1] === '{') { i += 2; t += ' … '; avant = '{'; code(true); }
      else { t += source[i]; i += 1; }
    }
    i += 1; rendus.push(t);
  }
  function rationnelle() {
    let classe = false; i += 1;
    while (i < source.length && source[i] !== '\n') {
      if (source[i] === '\\') { i += 2; continue; }
      if (source[i] === '[') classe = true; else if (source[i] === ']') classe = false; else if (source[i] === '/' && !classe) break;
      i += 1;
    }
    i += 1;
  }
  code(false);
  return rendus;
}

const VISE = /(?<![\p{L}_])accepté(e)?(s)?(?![\p{L}_])/iu;
const SUJET = /(?<![\p{L}_])(factures?|dépenses?)(?![\p{L}_])/iu;
/** Les phrases fautives d'un texte : découpé aux points, pour qu'un « accepté » d'un autre sujet, plus loin dans une longue description, ne compte pas. */
const fautives = (texte) => texte.split(/(?<=[.!?])\s+|\n/).filter((p) => VISE.test(p) && SUJET.test(p));

/** Les autres sens d'« accepté » gardés exprès, UN PAR UN : le fichier, un morceau exact de la phrase, la raison. */
const EXCEPTIONS = [
  { fichier: 'js/modules/achatscommun/alias-client-carte.js', morceau: 'accepté depuis une facture', raison: 'un NOM de votre société accepté (alias)' },
  { fichier: 'js/modules/achatsfactures/nom-entreprise.js', morceau: 'Ce nom sera accepté sur toutes les factures.', raison: 'un NOM accepté' },
  { fichier: 'functions/src/mcp/outils/achats.js', morceau: 'un prix que la personne avait accepté sans négocier', raison: 'un PRIX accepté' },
  { fichier: 'functions/src/mcp/outils/achats.js', morceau: '« Accepter le nouveau prix » depuis une facture', raison: 'un PRIX : décision « Acceptée » sur une hausse' },
  { fichier: 'functions/src/mcp/outils/achats.js', morceau: 'SIREN du fournisseur (9 chiffres, espaces acceptés)', raison: 'un FORMAT de saisie' },
  { fichier: 'functions/src/mcp/outils/ecriture.js', morceau: 'seule valeur acceptée', raison: 'une VALEUR d\'argument (factures de vente)' },
];

const fichiers = (dossier) => readdirSync(dossier, { withFileTypes: true }).flatMap((d) => (d.name === 'node_modules' ? []
  : d.isDirectory() ? fichiers(join(dossier, d.name)) : /\.m?js$/.test(d.name) ? [join(dossier, d.name)] : []));

function releve() {
  return ['js', join('functions', 'src')].flatMap((d) => fichiers(join(RACINE, d))).flatMap((f) => {
    const nom = relative(RACINE, f);
    return textes(readFileSync(f, 'utf8')).flatMap(fautives).map((phrase) => ({ nom, phrase }));
  });
}

test('C-10 le lecteur de textes : commentaires ignorés, guillemets et gabarits lus, et « facture acceptée » est bien attrapée', () => {
  const t = textes("// facture acceptée\n/* dépense acceptée */\nconst r = /['\"]/g; const a = 'La facture est acceptée.'; const b = `Dépense ${ n ? 'x' : `y` } acceptées`;");
  assert.deepEqual(t.flatMap(fautives), ['La facture est acceptée.', 'Dépense  …  acceptées']);
  assert.deepEqual(fautives('La facture compte. Le nom est accepté.'), []);
});

test('C-10 plus aucune « facture acceptée » ni « dépense acceptée » dans les textes de js/ et de functions/src/', () => {
  const trouvees = releve();
  const permise = (t) => EXCEPTIONS.some((e) => e.fichier === t.nom && t.phrase.includes(e.morceau));
  assert.deepEqual(trouvees.filter((t) => !permise(t)), []);
  for (const e of EXCEPTIONS) assert.ok(trouvees.some((t) => t.nom === e.fichier && t.phrase.includes(e.morceau)), `exception devenue inutile : ${e.fichier} « ${e.morceau} »`);
});
