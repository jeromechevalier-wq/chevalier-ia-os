// Journal public des robots (brief A4, 28/11/2026). Le dépôt est PUBLIC : les journaux de GitHub Actions le sont aussi.
// Le journal ne contient que : des ✓/✗ avec une durée, des comptes, des codes (E_…) et des ordres `::add-mask::`.
// Jamais une adresse, un hôte, une réponse, un nom de client ni le message d'une bibliothèque (il contient souvent l'adresse ou le compte).
import { ordresMasque } from './secrets-tri.js';

const CODE_VALIDE = /^E_[A-Z0-9_]{1,40}$/;

/** Erreur d'un robot : son message EST son code ; `details` ne contient que des valeurs sûres (cause, statut HTTP), jamais un texte reçu. */
export class ErreurRobot extends Error {
  constructor(code, details = {}) {
    super(CODE_VALIDE.test(code) ? code : 'E_INCONNU');
    this.name = 'ErreurRobot';
    this.code = this.message;
    this.details = details;
  }
}

/** Le code d'une erreur, sans jamais lire son message : seule une ErreurRobot a un code ; le reste est « E_INATTENDU ». */
export const codeDe = (e) => (e instanceof ErreurRobot ? e.code : 'E_INATTENDU');

const libelleSur = (t) => String(t).replace(/[\r\n:]/g, ' ').slice(0, 80);

export function creerJournal({ ecrire = (l) => process.stdout.write(`${l}\n`) } = {}) {
  return {
    ecrire,
    /** Masque une valeur entière, chacune de ses lignes et l'hôte si c'est une adresse. À appeler DÈS la lecture de la valeur. */
    masquer(valeur) { for (const o of ordresMasque(valeur)) ecrire(o); },
    /** « libellé : n ». Le libellé est une constante du code ; n est un nombre. */
    compte(libelle, n) { ecrire(`${libelleSur(libelle)} : ${Number.isFinite(Number(n)) ? Number(n) : 0}`); },
    /** « ✓ libellé (1.2 s) » ou « ✗ libellé (1.2 s) ». */
    etape(libelle, ok, ms) { ecrire(`${ok ? '✓' : '✗'} ${libelleSur(libelle)} (${(Math.max(0, Number(ms) || 0) / 1000).toFixed(1)} s)`); },
    /** Une annotation qui ne contient QUE le code. */
    erreur(code) { ecrire(`::error::${CODE_VALIDE.test(code) ? code : 'E_INCONNU'}`); },
    /** Verdict final : « résultat : OK » ou « résultat : PROBLÈME ». */
    resultat(ok) { ecrire(`résultat : ${ok ? 'OK' : 'PROBLÈME'}`); },
  };
}

/** Filet : une erreur jamais attrapée n'écrit que « E_INATTENDU » (et pas la pile, qui peut citer une adresse). */
export function installerFilet({ processus = process, journal = creerJournal() } = {}) {
  const fin = () => { journal.erreur('E_INATTENDU'); processus.exit(1); };
  processus.on('uncaughtException', fin);
  processus.on('unhandledRejection', fin);
}
