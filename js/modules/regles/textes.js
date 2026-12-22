// Moteur de règles « étoile IA » (A10, 22/12/2026) : TOUS les textes d'écran du composant partagé de l'étoile (js/modules/regles/etoile.js), de la ligne de réglage de l'étape
// « Chantiers » et de l'encart « Réglages de l'IA » de la fiche d'un fournisseur. Un seul endroit, verrouillé par tests/regles-ia-textes.test.js (aucun prénom, aucun mot de
// MOTS_INTERDITS). Décisions : specs/regles/ (13/12 et 15/12/2026, dessins 03, 05, 07, 08, 09) et la variante B du 22/12/2026 (un seul bouton « Valider » par étape).
// L'étoile dit la même chose partout (décision du 22/12/2026, 2 h 05) : pas d'étoile = rempli à la main ; étoile en pointillés = suggérée (je valide moi-même) ;
// étoile pleine = automatique ; étoile grise = sans IA. LOGIQUE PURE : aucun import, aucun réseau.

/** Le caractère de l'étoile : LE MÊME que la pastille « ✨ N suggestions » de l'écran Articles et que la proposition AF5a de l'étape Chantiers. */
export const ETOILE = '✨';

/** Les trois réglages (modes de la porte `regles_regler`), dans l'ordre du cadre (dessin 03) : le libellé du choix et le mot court de la ligne de réglage. */
export const MODES_ETOILE = Object.freeze([
  Object.freeze({ mode: 'auto', libelle: 'Valider automatiquement ce que l’IA propose', court: 'validation automatique', aspect: 'pleine' }),
  Object.freeze({ mode: 'manuel', libelle: 'Je valide moi-même', court: 'je valide moi-même', aspect: 'pointilles' }),
  Object.freeze({ mode: 'sans_ia', libelle: 'Ne pas utiliser l’IA', court: 'sans IA', aspect: 'grise' }),
]);
export const MODE_PAR_DEFAUT = 'manuel';
/** Le mode décrit (le défaut pour une valeur inconnue : « je valide moi-même », comme la porte). */
export const modeDecrit = (mode) => MODES_ETOILE.find((m) => m.mode === mode) ?? MODES_ETOILE.find((m) => m.mode === MODE_PAR_DEFAUT);

/** Le nom d'une case dans les titres (« Réglage de … pour : Chantier »). */
export const NOMS_CASES = Object.freeze({ chantier: 'Chantier', agence: 'Agence', bl: 'Bons de livraison' });

/** « de » ou « d' » devant un nom (voyelle ou h muet ; « h » compté muet : un nom propre de fournisseur, on ne devine pas l'aspiré). */
export function de(nom) {
  const n = String(nom ?? '').trim();
  return /^[aeiouyhàâäéèêëîïôöùûüœæ]/i.test(n) ? `d’${n}` : `de ${n}`;
}

export const TEXTES_ETOILE = Object.freeze({
  /** Le titre du cadre de réglage et de la ligne en tête de l'étape (dessin 03 ; « Réglage d'<fournisseur> pour : <case> »). */
  titre: (fournisseur, nomCase) => `Réglage ${de(fournisseur)} pour : ${nomCase}`,
  /** Ce que lit un lecteur d'écran sur l'étoile. */
  aria: (mode) => `Réglage de l’IA : ${modeDecrit(mode).court}`,
  ariaModifier: (mode) => `Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
  choixActuel: '(choix actuel)',
  enregistrer: 'Enregistrer',
  fermer: 'Fermer',
  enregistre: '✓ Réglage enregistré.',
  enCours: 'Enregistrement…',
  echec: 'Le réglage n’a pas pu être enregistré. Réessaie.',
  /** Dessin 03 corrigé (15/12/2026) : la phrase d'aide sous les choix. */
  aide: 'Valider confirme d’un coup toutes les cases « à valider ».',
  /** Q4 (choix pris seul, à confirmer) : « automatique » se voit, grisé, tant que la validation automatique (R3) n'existe pas. */
  autoPasEncore: 'Pas encore disponible : bientôt, l’IA validera seule ce qu’elle propose.',
  // Fiabilité (dessin 05).
  fiabiliteTitre: 'Fiabilité de l’IA pour ce fournisseur',
  fiabiliteVide: 'Personne n’a encore validé ou corrigé une suggestion de l’IA pour ce fournisseur.',
  fiabiliteIllisible: 'Pas disponible pour l’instant : la fiabilité n’a pas pu être lue.',
  fiabiliteCinq: (phrase) => `Sur les 5 dernières : ${phrase}`,
  fiabiliteVingt: (phrase) => `Sur les 20 dernières : ${phrase}`,
  // Lecture seule et réglages absents (dessin 08).
  lectureSeule: 'Tu peux voir ce réglage, pas le changer.',
  nonInstalle: 'Les réglages de l’IA ne sont pas encore disponibles ici : tu valides toi-même.',
  illisible: 'Pas disponible pour l’instant : le réglage de l’IA n’a pas pu être lu. Tu valides toi-même.',
  fournisseurInconnu: 'Fournisseur pas encore reconnu : tu valides toi-même. Le réglage de l’IA se fait par fournisseur.',
  chargement: 'Lecture du réglage…',
  // L'encart de la fiche fournisseur (dessin 09).
  encartTitre: 'Réglages de l’IA',
  encartPhrase: (fournisseur) => `Ces réglages valent pour les prochaines factures ${de(fournisseur)}. Les anciens réglages restent dans l’historique.`,
  modifier: 'Modifier',
});

/** Les étiquettes d'état d'une case, en petit gris SOUS la case (AF, décision 17 du 18/12/2026). `qui` : « par toi » ou « par <nom> » (achatscommun/qui-quand.js). */
export const ETIQUETTES_ETAT = Object.freeze({
  aValider: 'à valider',
  auto: 'validée automatiquement',
  par: (qui) => `validée ${qui}`,
  partie: 'validée par',
  partieBulle: 'Cette personne n’a plus accès à l’espace.',
});

/** Variante B du 22/12/2026 : UN seul bouton par étape, en bas, et la phrase dessous. Même libellé avec 1 proposition (décision prise seul). */
export const TEXTES_VALIDER = Object.freeze({
  bouton: (n) => `✓ Valider les propositions (${n})`,
  phrase: 'Rien d’enregistré avant ton clic',
  enCours: 'Validation…',
  echecPartiel: (faites, total) => `${faites} proposition${faites > 1 ? 's' : ''} sur ${total} validée${faites > 1 ? 's' : ''} : la suivante a été refusée.`,
});

/** Sous un bon : la proposition et ce qui a été lu (variante B, page 4 du dessin du 22/12/2026). */
export const TEXTES_BON = Object.freeze({
  proposeLu: (texte) => (texte ? `Proposé, lu sur le bon : « ${texte} »` : 'Proposé, lu sur le bon.'),
  luSansChantier: (texte) => `Lu sur le bon : « ${texte} » (aucun chantier de ce nom)`,
  luAmbigu: (texte) => `Lu sur le bon : « ${texte} » (plusieurs chantiers de ce nom)`,
  luFerme: (texte) => `Lu sur le bon : « ${texte} » (chantier fermé)`,
});

/**
 * Les mots bannis de l'écran (décisions du 13/12 et du 22/12/2026). « Proposé » (AF5a, dessin validé le 20/12) reste permis : seul le VERBE « Propose » en tête de phrase est banni
 * (question 9 du brief, choix pris seul). Le test statique vérifie chaque texte de ce fichier contre cette liste.
 */
export const MOTS_INTERDITS = Object.freeze([/^Propose\b/, /\béditeur\b/i, /\blecteur\b/i, /\bCRM\b/, /\bTraitée\b/i, /\bRouvrir\b/i, /\bAccepter\b/i]);
