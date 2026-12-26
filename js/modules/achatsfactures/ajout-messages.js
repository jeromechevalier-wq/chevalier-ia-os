// Le message de fin après l'ajout d'une facture : le même depuis la liste des factures et depuis « + Nouveau » du menu (ajout-facture.js).
import { TEXTES_SANS_VALIDATION } from '../achatscommun/sans-validation.js';
import { MESSAGE_DEJA_CONNUE } from './upload.js';

export const MESSAGE_AJOUT_A_LIRE = 'Facture ajoutée : elle est dans « Factures en cours », sa lecture arrive dans quelques minutes';
export const MESSAGE_AJOUT_TEST = 'Facture de test ajoutée : elle est dans « Factures en cours »';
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
  return allume ? TEXTES_SANS_VALIDATION.ajoutee : 'Facture ajoutée : elle est dans « Factures en cours »';
}

/** Le message de fin quand plusieurs factures sont passées : `lignes` = [{ resultat, test }]. */
export function messageAjouts(lignes, { allume = false } = {}) {
  if (lignes.length === 1) return messageAjout(lignes[0].resultat, { test: lignes[0].test ?? null, allume });
  const connues = lignes.filter((l) => l.resultat.dejaConnue).length;
  if (connues === lignes.length) return `${connues} factures déjà connues : leur lecture a été mise à jour avec ces nouveaux documents.`;
  const neuves = lignes.filter((l) => !l.resultat.dejaConnue);
  const n = neuves.length;
  const test = neuves.every((l) => l.test === true);
  const ajoutees = `${n} ${n > 1 ? 'factures' : 'facture'}${test ? ' de test' : ''} ${n > 1 ? 'ajoutées' : 'ajoutée'}`;
  const ou = allume ? 'dans la liste des factures' : 'dans « Factures en cours »';
  const enAttente = neuves.every((l) => l.resultat.lectureEnAttente && (l.test ?? null) === null);
  const phrases = [`${ajoutees} : ${n > 1 ? 'elles sont' : 'elle est'} ${ou}${enAttente ? `, ${n > 1 ? 'leur' : 'sa'} lecture arrive dans quelques minutes` : ''}.`];
  const aCompleter = neuves.filter((l) => !l.resultat.lectureReussie).length;
  if (aCompleter) phrases.push(`Lecture automatique à compléter : ${aCompleter}.`);
  const pasMarquees = neuves.filter((l) => l.test === false).length;
  if (pasMarquees) phrases.push(`Pas marquées test (cette base ne sait pas encore le faire) : ${pasMarquees}.`);
  if (connues) phrases.push(`Déjà connues, lecture mise à jour : ${connues}.`);
  return phrases.join(' ');
}
