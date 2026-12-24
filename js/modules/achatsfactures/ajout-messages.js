// Le message de fin après l'ajout d'une facture : le même depuis la liste des factures et depuis « + Nouveau » du menu (ajout-facture.js).
import { TEXTES_SANS_VALIDATION } from '../achatscommun/sans-validation.js';
import { MESSAGE_DEJA_CONNUE } from './upload.js';

export const MESSAGE_AJOUT_A_LIRE = 'Facture ajoutée : elle est dans « À valider », sa lecture arrive dans quelques minutes';
export const MESSAGE_AJOUT_TEST = 'Facture de test ajoutée : elle est dans « À valider »';
export const MESSAGE_AJOUT_TEST_IMPOSSIBLE = 'Facture ajoutée, mais pas marquée test : cette base ne sait pas encore le faire.';
export const MESSAGE_LECTURE_A_COMPLETER = 'La lecture automatique est à compléter.';
export const MESSAGE_AJOUT_TEST_A_COMPLETER = 'Facture de test ajoutée : la lecture automatique est à compléter';

/** Le message de fin. `test` : null = pas en mode test ; true = marquée « test » ; false = pas marquée (base qui ne sait pas le faire, refus). `allume` : interrupteur « plus de validation ». */
export function messageAjout(resultat, { test = null, allume = false } = {}) {
  if (resultat.dejaConnue) return MESSAGE_DEJA_CONNUE; // nouveau scan d'une facture « à valider » déjà connue : lecture mise à jour
  if (resultat.lectureEnAttente && test === null) return allume ? TEXTES_SANS_VALIDATION.ajouteeALire : MESSAGE_AJOUT_A_LIRE;
  // La lecture automatique ratée reste dite, même pour une facture de test.
  if (test === true) return resultat.lectureReussie ? (allume ? TEXTES_SANS_VALIDATION.ajouteeTest : MESSAGE_AJOUT_TEST) : MESSAGE_AJOUT_TEST_A_COMPLETER;
  if (test === false) return resultat.lectureReussie ? MESSAGE_AJOUT_TEST_IMPOSSIBLE : `${MESSAGE_AJOUT_TEST_IMPOSSIBLE} ${MESSAGE_LECTURE_A_COMPLETER}`;
  if (!resultat.lectureReussie) return 'Facture ajoutée : la lecture automatique est à compléter';
  return allume ? TEXTES_SANS_VALIDATION.ajoutee : 'Facture ajoutée : elle est dans « À valider »';
}
