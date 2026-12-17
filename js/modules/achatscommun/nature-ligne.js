// Étiquette « Article » d'une ligne de facture (LF-a, 16/12/2026 ; remplace l'étiquette « Frais / Charge » de 090). Textes purs, testés, partagés par la facture
// (Examiner : tableau « Les lignes » et fenêtre du crayon) et, plus tard, par la liste Articles (même case, mêmes phrases).
// Règle : à l'écran, une ligne porte l'étiquette « Article » ou rien. Les valeurs de stockage (`article`, et `frais` pour « pas un article ») ne s'affichent jamais.

/** Sous la case « Article » du crayon, toujours. */
export const PHRASE_CHOIX_FOURNISSEUR = 'Le choix vaut pour cette ligne sur toutes les factures de ce fournisseur.';
/** Messages après l'enregistrement de la case seule. */
export const MESSAGE_ETIQUETTE_POSEE = 'Étiquette « Article » posée.';
export const MESSAGE_ETIQUETTE_RETIREE = 'Étiquette « Article » retirée : la ligne compte seulement dans le total.';
/** Repli d'un refus de la porte sans phrase utilisable. */
export const PHRASE_CHANGEMENT_IMPOSSIBLE = 'Le changement n’a pas pu être fait.';
/** Ligne d'état sous « Les lignes » et rangée du crayon d'une ligne non reliée : les bulles du « – ⓘ ». */
export const BULLE_AUCUNE_LIGNE_RELIEE = 'Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.';
export const BULLE_ETIQUETTES_PANNE = 'Les étiquettes n’ont pas pu être lues : recharge la page.';
export const BULLE_ETIQUETTES_ABSENTES = 'Pas encore possible avec cette base.';
export const BULLE_LIGNE_NON_RELIEE = 'Cette ligne n’est reliée à aucun article.';
/** Libellé de la ligne d'état (« Étiquette « Article » : – ⓘ »). */
export const LIBELLE_ETAT_ETIQUETTES = 'Étiquette « Article » : ';

/** « N lignes de cette facture ne sont reliées à aucun article… » (une ligne : au singulier). */
export function bulleLignesNonReliees(n) {
  return n === 1
    ? '1 ligne de cette facture n’est reliée à aucun article : pour elle, on ne peut pas dire si c’est un article.'
    : `${n} lignes de cette facture ne sont reliées à aucun article : pour elles, on ne peut pas dire si ce sont des articles.`;
}

/**
 * LF-d (16/12/2026) : la raison précise des lignes non reliées, lue dans la vue `v_factures_liens_articles` (migration 114). Les lignes d'une facture « à traiter » sont reliées
 * dès l'arrivée, par la routine (toutes les 2 minutes) : `en_attente` ne promet « dans quelques minutes » que pendant `DELAI_LIENS_MS` après la lecture de la facture ; au-delà,
 * la cause n'est pas connue (rattachement en échec…) et la bulle générale de LF-a s'affiche (le rattrapage des lignes d'avant 114 est fait dans les maisons qui ont Achats).
 */
export const BULLES_RAISON_LIENS = Object.freeze({
  en_attente: 'Ces lignes vont être reliées à leurs articles dans quelques minutes : recharge la page.',
  fournisseur_inconnu: 'Le fournisseur de cette facture n’est pas encore connu : ses lignes ne sont reliées à aucun article.',
  ligne_sans_designation: 'Une ligne sans désignation ne peut pas être reliée à un article.',
  facture_rejetee: 'Facture rejetée : ses lignes ne sont reliées à aucun article.',
});
/** Au-delà de ce délai après la lecture de la facture, `en_attente` ne promet plus « dans quelques minutes » (la routine passe toutes les 2 minutes) : bulle générale. */
export const DELAI_LIENS_MS = 15 * 60 * 1000;

/** La bulle de la raison précise, ou null (raison inconnue ou absente : la bulle générale de LF-a). `lueLe` : date de lecture de la facture (ISO) ; `maintenant` : en ms. */
export function bulleRaisonLiens(raison, { lueLe = null, maintenant = Date.now() } = {}) {
  if (raison === 'en_attente') {
    const t = Date.parse(String(lueLe ?? ''));
    return Number.isFinite(t) && maintenant - t > DELAI_LIENS_MS ? null : BULLES_RAISON_LIENS.en_attente;
  }
  return Object.hasOwn(BULLES_RAISON_LIENS, raison ?? '') ? BULLES_RAISON_LIENS[raison] : null;
}

/**
 * La bulle de la ligne d'état « Étiquette « Article » : – ⓘ », ou null quand toutes les lignes (hors lignes ignorées) sont reliées et lues.
 * `etat` : 'ok' | 'panne' | 'absente' ; `inconnues` : lignes dont on ne sait pas si ce sont des articles ; `total` : lignes comptées (hors lignes ignorées).
 * LF-d : `raisonLiens` (vue de 114), `lueLe`, `maintenant` : la raison précise remplace la bulle générale quand elle est connue.
 */
export function bulleEtatEtiquettes({ etat, inconnues, total, raisonLiens = null, lueLe = null, maintenant = Date.now() }) {
  if (etat === 'panne') return total > 0 ? BULLE_ETIQUETTES_PANNE : null;
  if (etat === 'absente') return total > 0 ? BULLE_ETIQUETTES_ABSENTES : null;
  if (!(inconnues > 0)) return null;
  return bulleRaisonLiens(raisonLiens, { lueLe, maintenant }) ?? (inconnues >= total ? BULLE_AUCUNE_LIGNE_RELIEE : bulleLignesNonReliees(inconnues));
}

/** Case « Article » grisée d'un article déjà rangé dans un article interne (ou en suggestion de l'IA). */
export function phraseRapprochee(nom) {
  const n = String(nom ?? '').trim();
  return n
    ? `Cet article est rapproché de « ${n} » : défais d’abord ce rapprochement, puis retire l’étiquette.`
    : 'Cet article est déjà rangé dans un article interne : défais d’abord ce rapprochement, puis retire l’étiquette.';
}

const MOTS_CACHES = /\b(frais|charges?)\b/i;
const RAISON_REGLE_MOT = /^libellé de (?:frais|charge)\s*:\s*«\s*(.+?)\s*»\s*\.?$/i;
const RAISON_FOURNISSEUR_AUTRE_CHOSE = 'le fournisseur est réglé sur « Autre chose »';
const nettoyer = (r) => String(r ?? '').trim().replace(/[.\s]+$/, '');

/**
 * Sous la case « Article » décochée : pourquoi la ligne n'a pas l'étiquette, sans jamais dire les mots de stockage. Rend null quand il n'y a rien à dire
 * (choix d'une personne, aucune raison gardée).
 * - tri automatique (`regle`) : « Pas un article d'après le tri automatique : la désignation commence par « X ». », ou le réglage « Autre chose » du fournisseur,
 *   ou la raison telle quelle.
 * - IA (`ia`) : « Pas un article d'après l'IA : <raison>. » (texte libre de l'IA qui décrit la ligne).
 * Filet (règle de Jérôme : « jamais ») : toute phrase construite qui contient encore un mot entier caché (« frais », « charge ») devient la phrase seule, sans la raison
 * (ex. « libellé de frais : « frais » », raison de l'IA « frais de port »).
 */
export function phraseSansEtiquette({ origine, raison } = {}) {
  const r = nettoyer(raison);
  if (!r || origine === 'personne') return null;
  const filet = (phrase, seule) => (MOTS_CACHES.test(phrase) ? seule : phrase);
  if (origine === 'ia') return filet(`Pas un article d’après l’IA : ${r}.`, 'Pas un article d’après l’IA.');
  if (origine !== 'regle') return null;
  if (r === RAISON_FOURNISSEUR_AUTRE_CHOSE) return 'Pas un article : ce fournisseur est réglé sur « Autre chose » (fiche du fournisseur).';
  const mot = RAISON_REGLE_MOT.exec(r);
  const phrase = mot ? `Pas un article d’après le tri automatique : la désignation commence par « ${mot[1]} ».` : `Pas un article d’après le tri automatique : ${r}.`;
  return filet(phrase, 'Pas un article d’après le tri automatique.');
}

/** Refus de la porte au changement de l'étiquette : la phrase du serveur, ou le repli quand elle n'est pas utilisable (réseau, réponse technique). Partagé par la facture et la liste Articles. */
const CODES_TECHNIQUES = new Set(['reseau', 'refus', 'reponse', 'reponse_inattendue', 'config', 'connexion', 'mode_test']);
export const phraseRefusEtiquette = (e) => (!e?.message || CODES_TECHNIQUES.has(e?.code) ? PHRASE_CHANGEMENT_IMPOSSIBLE : e.message);

// LF-c (16/12/2026) : le crayon ✎ « Article » de la liste Articles (même case, mêmes phrases que la fenêtre du crayon d'une facture).
/** Titre de la fenêtre ouverte par le crayon d'une ligne de la liste Articles. */
export const TITRE_FENETRE_ETIQUETTE = 'Étiquette de l’article';
/** Nom accessible du crayon d'une ligne de la liste Articles. */
export const nomCrayonEtiquette = (designation) => `Étiquette « Article » : ${String(designation ?? '').trim()}`;
/** Message (avec « Annuler ») quand l'étiquette est retirée depuis la liste Articles : l'article quitte la liste. */
export const MESSAGE_ARTICLE_QUITTE_LISTE = 'Étiquette « Article » retirée : cet article quitte la liste. Il reste sur ses factures.';
/** « Annuler » du message ci-dessus : l'étiquette est remise. */
export const MESSAGE_ETIQUETTE_REMISE = 'Étiquette « Article » remise : l’article revient dans la liste.';
/** « Annuler » a échoué : la phrase du refus suit (phrase du serveur ou repli). */
export const messageEtiquetteNonRemise = (e) => `L’étiquette « Article » n’a pas pu être remise. ${phraseRefusEtiquette(e)}`;
