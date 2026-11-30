// Code partagé des modules Achats (PR A17, 29/11/2026) : les champs sous cadenas, FIGÉS dans l'écran (décision de Jérôme du 28/11/2026 : « on lit la base une fois
// au moment de coder, puis l'écran est figé : jamais de cadenas qui apparaît du jour au lendemain »). La base les refuse elle-même (migrations 020 et 025, cle_metier_garde),
// pour l'écran, l'assistant et n8n : cette liste ne sert qu'à l'AFFICHAGE (cadenas et bulle), y compris dans une maison dont la base n'a pas la migration.
// Copie exacte de ce que dit la base : tests/fixtures/cles-metier.json, comparé à cette constante (tests/achats-cles-metier.test.js) ET à la base (outils/base/tests/22).
// Aucun import, aucun réseau.

export const PHRASE_SIREN = 'Le SIREN d\'une entreprise se remplit une fois ; ensuite il ne change plus.';
export const PHRASE_SIRET = 'Le SIRET d\'une agence se remplit une fois ; ensuite il ne change plus.';
export const PHRASE_ARTICLE_FOURNISSEUR = 'La référence, la désignation et l\'unité viennent des factures du fournisseur : elles ne se modifient pas.';
/** A40 (décision de Jérôme du 29/11/2026, migration 025) : le code d'un chantier (CH-0001…) est donné par la base et ne change jamais. */
export const PHRASE_CODE_CHANTIER = 'Le code d\'un chantier est donné à sa création ; ensuite il ne change jamais.';
/** A40 (décision prise seul, à confirmer par Jérôme) : à la création, le code reste saisissable (facultatif ; vide = la base le donne). Libellé commun aux deux écrans. */
export const LIBELLE_CODE_CREATION = 'Code (facultatif, ne pourra plus être changé)';

const fige = (modifiable, phrase) => Object.freeze({ modifiable, phrase });

/**
 * Par table de la base, puis par colonne : `modifiable` (« tant_que_vide » : se remplit une fois ; « non » : jamais) et la phrase de la bulle.
 * Même forme que tests/fixtures/cles-metier.json. Une clé ajoutée ici s'ajoute aussi au fichier, au test 22 et à la migration qui la cadenasse.
 */
export const CHAMPS_SOUS_CADENAS = Object.freeze({
  fournisseurs: Object.freeze({ siren: fige('tant_que_vide', PHRASE_SIREN) }),
  etablissements_fournisseur: Object.freeze({ siret: fige('tant_que_vide', PHRASE_SIRET) }),
  articles_fournisseur: Object.freeze({
    fournisseur_id: fige('non', PHRASE_ARTICLE_FOURNISSEUR),
    reference: fige('non', PHRASE_ARTICLE_FOURNISSEUR),
    designation: fige('non', PHRASE_ARTICLE_FOURNISSEUR),
    unite: fige('non', PHRASE_ARTICLE_FOURNISSEUR),
  }),
  chantiers: Object.freeze({ code: fige('non', PHRASE_CODE_CHANTIER) }),
});

/** La règle figée d'un champ (`objet` = la table de la base), ou null s'il n'est pas sous cadenas. */
export function champSousCadenas(objet, champ) {
  if (typeof objet !== 'string' || typeof champ !== 'string' || !Object.hasOwn(CHAMPS_SOUS_CADENAS, objet)) return null;
  const t = CHAMPS_SOUS_CADENAS[objet];
  return Object.hasOwn(t, champ) ? t[champ] : null;
}

/** Vrai si la valeur affichée est vide (texte blanc, null, ou le tiret « — » des fiches). */
export const valeurVide = (v) => v === null || v === undefined || v === '—' || !String(v).trim();

/** Le champ est-il fermé, vu sa valeur ? « non » : toujours ; « tant_que_vide » : dès qu'il est rempli. */
export function cadenasFerme(regle, valeur) {
  if (!regle) return false;
  if (regle.modifiable === 'tant_que_vide') return !valeurVide(valeur);
  return regle.modifiable !== 'oui';
}
