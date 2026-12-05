// Surcoût d'un groupe d'articles en DEUX montants (au dernier prix, au prix moyen) : le calcul PUR, partagé par la fenêtre « Groupe » (ecran-association.js) et la fiche d'un article (fiche-article.js),
// pour qu'un même groupe affiche les mêmes chiffres, les mêmes « sans … pas assez de données » et les mêmes raisons partout (règle de cohérence entre les écrans). Aucune lecture, aucun écran.
import { RAISONS_GROUPE } from './association.js';
import { eurosCalcul, etapesCalculSurcoutGroupe } from '../achatscommun/calcul-surcout.js';

/**
 * Les deux montants du groupe : { g (etapesCalculSurcoutGroupe), montants, raisons, suites } ; euros arrondis comme la carte, détail par lettre exact.
 * `liste` : lignes de v_hausses_calcul_surcout du groupe (calculsDuGroupe) ; `horsDernier` / `horsMoyen` : articles dont le moins cher est hors du groupe (cas G6) ;
 * `lettres` : Map id -> { lettre, rang } ; `dansFenetre` : Set des identifiants d'articles du groupe.
 */
export function resumeGroupe(liste, horsDernier, horsMoyen, lettres, dansFenetre) {
  const g = etapesCalculSurcoutGroupe(liste, { lettres });
  const lettreDe = (id) => lettres.get(id)?.lettre ?? '';
  const montant = (b) => (b && b.total !== null ? { exact: b.total, arrondi: b.arrondi } : null);
  // « sans … pas assez de données » : seulement les vraies données manquantes (C4 de etapesCalculSurcoutGroupe, G6 : moins cher hors du groupe). Un article au
  // prix du moins cher (C2, C3b) compte 0 € (relecture Fable de la PR 892).
  const sansDe = (b, hors) => [...new Set([...(b?.sans ?? []), ...[...hors].filter((id) => dansFenetre.has(id)).map(lettreDe)])].sort();
  const suite = (b, hors) => {
    if (!b || b.total === null) return '';
    const termes = b.lignes.filter((l) => l.montant !== undefined).map((l) => `${lettreDe(l.id)} ${eurosCalcul(l.montant)}`);
    const sans = sansDe(b, hors);
    return `(${termes.join(' + ')}${sans.length ? ` ; sans ${sans.join(', ')} : pas assez de données` : ''})`;
  };
  // Aucun montant : « pas assez de données » s'il manque des données, sinon « 0 € » (tous au prix du moins cher).
  const raisonVide = (b, hors) => (b && b.total === null ? (sansDe(b, hors).length ? { code: 'G4', texte: RAISONS_GROUPE.G4.court } : { code: 'G5', texte: RAISONS_GROUPE.G5.court }) : null);
  return {
    g, montants: { dernier: montant(g.dernier), moyen: montant(g.moyen) },
    raisons: { dernier: raisonVide(g.dernier, horsDernier), moyen: raisonVide(g.moyen, horsMoyen) },
    suites: { dernier: suite(g.dernier, horsDernier), moyen: suite(g.moyen, horsMoyen) },
  };
}
