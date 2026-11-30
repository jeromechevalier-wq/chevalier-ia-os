// Nom du client d'essai : il ne doit JAMAIS être écrit dans le dépôt (dépôt public, A69 du 29/11/2026).
// Les tests ne le connaissent que par son empreinte : sha256 du nom en minuscules, en hexadécimal.
// Recherche : le texte est découpé en suites de lettres, mises en minuscules ; chaque morceau de la longueur
// du nom est comparé à l'empreinte. C'est l'équivalent d'une recherche du nom sans tenir compte de la casse,
// n'importe où dans un mot (« Nom04 », « nom-04 », « NOM 04 » sont trouvés).
import { createHash } from 'node:crypto';

export const EMPREINTE_NOM_CLIENT_ESSAI = '490c40df8a963423c178b584337bddf1c9062a97421ffd681c41dc87eb8c0cca';
const LONGUEUR = 4;

const empreinte = (s) => createHash('sha256').update(s).digest('hex');
const deja = new Map(); // suite de lettres -> contient le nom ? (un même mot n'est calculé qu'une fois)

function suiteContientLeNom(suite, debutDeMotSeulement) {
  const cle = (debutDeMotSeulement ? '^' : '*') + suite;
  if (deja.has(cle)) return deja.get(cle);
  let trouve = false;
  const fin = debutDeMotSeulement ? Math.min(1, suite.length - LONGUEUR + 1) : suite.length - LONGUEUR + 1;
  for (let i = 0; i < fin && !trouve; i++) trouve = empreinte(suite.slice(i, i + LONGUEUR)) === EMPREINTE_NOM_CLIENT_ESSAI;
  deja.set(cle, trouve);
  return trouve;
}

// Vrai si le texte contient le nom, sans tenir compte de la casse, n'importe où (même au milieu d'un mot).
export function contientNomClientEssai(texte) {
  for (const suite of String(texte ?? '').toLowerCase().match(/\p{L}+/gu) || []) {
    if (suite.length >= LONGUEUR && suiteContientLeNom(suite, false)) return true;
  }
  return false;
}

// Vrai si un mot (lettres et chiffres) COMMENCE par le nom (équivalent de \b<nom> sans casse).
export function contientNomClientEssaiEnDebutDeMot(texte) {
  for (const mot of String(texte ?? '').toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []) {
    const lettres = mot.match(/^\p{L}+/u);
    if (lettres && lettres[0].length >= LONGUEUR && suiteContientLeNom(lettres[0], true)) return true;
  }
  return false;
}
