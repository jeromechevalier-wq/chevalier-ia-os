// Moteur de règles « étoile IA » (A10, 22/12/2026) : TOUS les textes d'écran du composant partagé de l'étoile (js/modules/regles/etoile.js), de la ligne de réglage de l'étape
// « Chantiers » et de l'encart « Réglages de l'IA » de la fiche d'un fournisseur. Un seul endroit, verrouillé par tests/regles-ia-textes.test.js (aucun prénom, aucun mot de
// MOTS_INTERDITS). Décisions : specs/regles/ (13/12 et 15/12/2026, dessins 03, 05, 07, 08, 09) et la variante B du 22/12/2026 (un seul bouton « Valider » par étape).
// L'étoile dit la même chose partout (décision du 22/12/2026, 2 h 05) : pas d'étoile = rempli à la main ; étoile en pointillés = suggérée (je valide moi-même) ;
// étoile pleine = automatique ; étoile grise = sans IA. LOGIQUE PURE : aucun import, aucun réseau.

/** Le caractère de l'étoile : LE MÊME que la pastille « ✨ N suggestions » de l'écran Articles et que la proposition AF5a de l'étape Chantiers. */
export const ETOILE = '✨';

/**
 * Les trois réglages (modes de la porte `regles_regler`), dans l'ordre du cadre (dessin 03 corrigé) : le libellé du choix, la phrase d'explication dessous (`explication`, sans le point
 * final : « (aujourd'hui : « … ») » peut s'y ajouter), le libellé de l'encart de la fiche fournisseur (`long`, dessin 09) et le mot court de la ligne de l'étape (`court`, variante B).
 */
export const MODES_ETOILE = Object.freeze([
  Object.freeze({ mode: 'auto', libelle: 'Valider automatiquement ce que l’IA propose', explication: 'L’IA remplit et valide seule', long: 'Valider automatiquement', court: 'validation automatique', aspect: 'pleine' }),
  Object.freeze({ mode: 'manuel', libelle: 'Valider moi-même ce que l’IA propose', explication: 'L’IA remplit, tu valides à chaque fois', long: 'Valider moi-même', court: 'je valide moi-même', aspect: 'pointilles' }),
  Object.freeze({ mode: 'sans_ia', libelle: 'Ne pas utiliser l’IA', explication: null, long: 'Ne pas utiliser l’IA', court: 'sans IA', aspect: 'grise' }),
]);
export const MODE_PAR_DEFAUT = 'manuel';
/** Le mode décrit (le défaut pour une valeur inconnue : « je valide moi-même », comme la porte). */
export const modeDecrit = (mode) => MODES_ETOILE.find((m) => m.mode === mode) ?? MODES_ETOILE.find((m) => m.mode === MODE_PAR_DEFAUT);

/** Le nom d'une case : dans la ligne de l'étape et l'encart (« Chantier », variante B et dessin 09) et, avec son article, dans le titre du cadre (« pour : le chantier », dessin 03 corrigé). */
export const NOMS_CASES = Object.freeze({ chantier: 'Chantier', agence: 'Agence du fournisseur', bl: 'BL' });
export const NOMS_CASES_ARTICLE = Object.freeze({ chantier: 'le chantier', agence: 'l’agence du fournisseur', bl: 'les bons de livraison' });

/** « de » ou « d' » devant un nom (voyelle ou h muet ; « h » compté muet : un nom propre de fournisseur, on ne devine pas l'aspiré). */
export function de(nom) {
  const n = String(nom ?? '').trim();
  return /^[aeiouyhàâäéèêëîïôöùûüœæ]/i.test(n) ? `d’${n}` : `de ${n}`;
}

export const TEXTES_ETOILE = Object.freeze({
  /** Le titre de la ligne en tête de l'étape (« Chantier ») et du cadre (« le chantier ») : « Réglage d'<fournisseur> pour : <case> » (variante B, dessin 03 corrigé). */
  titre: (fournisseur, nomCase) => `Réglage ${de(fournisseur)} pour : ${nomCase}`,
  /** Au-dessus des trois choix (dessin 03 corrigé). */
  pourProchaines: (fournisseur) => `Pour les prochaines factures ${de(fournisseur)} :`,
  /** Sous chaque choix : l'explication, l'exemple du jour pour les deux premiers (« aujourd'hui : « … » ») ; « sans IA » : « Tu saisis <la case> toi-même. ». */
  explication: (mode, { exemple = null, caseArticle = 'le chantier' } = {}) => {
    const m = modeDecrit(mode);
    if (!m.explication) return `Tu saisis ${caseArticle} toi-même.`;
    return exemple ? `${m.explication} (aujourd’hui : « ${exemple} »).` : `${m.explication}.`;
  },
  /** Après « ✓ Réglage enregistré. » : ce qui se passera aux prochaines factures (dessin 03 corrigé). */
  suiteEnregistre: (mode, fournisseur, caseArticle = 'le chantier') => ({
    auto: `Les prochaines factures ${de(fournisseur)} seront validées automatiquement, sauf si l’IA hésite ou que la facture est inhabituelle.`,
    manuel: `Pour les prochaines factures ${de(fournisseur)}, l’IA remplit et tu valides à chaque fois.`,
    sans_ia: `Pour les prochaines factures ${de(fournisseur)}, tu saisis ${caseArticle} toi-même.`,
  })[modeDecrit(mode).mode],
  /** Ce que lit un lecteur d'écran sur l'étoile. */
  aria: (mode) => `Réglage de l’IA : ${modeDecrit(mode).court}`,
  ariaModifier: (mode) => `Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
  choixActuel: '(choix actuel)',
  enregistrer: 'Enregistrer',
  fermer: 'Fermer',
  enregistre: '✓ Réglage enregistré.',
  enCours: 'Enregistrement…',
  echec: 'Le réglage n’a pas pu être enregistré. Réessaie.',
  // (La phrase « Valider confirme d'un coup toutes les cases « à valider ». » du dessin 03 corrigé est périmée : elle parlait du bouton « Ta décision », retiré par la variante B.)
  /** Q4 (choix pris seul, à confirmer) : « automatique » se voit, grisé, tant que la validation automatique (R3) n'existe pas. */
  autoPasEncore: 'Pas encore disponible : bientôt, l’IA validera seule ce qu’elle propose.',
  // Fiabilité (dessin 05).
  fiabiliteTitre: 'Fiabilité de l’IA pour ce fournisseur :',
  fiabiliteVide: 'Personne n’a encore validé ou corrigé une suggestion de l’IA pour ce fournisseur.',
  fiabiliteIllisible: 'Pas disponible pour l’instant : la fiabilité n’a pas pu être lue.',
  /** Dessin 05 : « 17 suggestions IA sur les 20 dernières ont été validées ». null si les chiffres ne se lisent pas. */
  fiabilitePhrase: (validees, jugees) => {
    const v = Number(validees);
    const j = Number(jugees);
    if (!Number.isInteger(v) || !Number.isInteger(j) || j <= 0 || v < 0 || v > j) return null;
    const pl = v > 1;
    return `${v} suggestion${pl ? 's' : ''} IA sur ${j === 1 ? 'la dernière' : `les ${j} dernières`} ${pl ? 'ont' : 'a'} été validée${pl ? 's' : ''}`;
  },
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
  partieBulle: 'Cette personne n’est plus dans l’espace.', // même phrase que etiquetteCase (achatsfactures/etat-ia.js)
  ancienCircuit: 'validée par l’ancien circuit', // auteur sans adresse (robot, ancien chemin) : même mot que etiquetteCase
});

/** L'auteur écrit par le moteur quand l'IA valide seule (réglage « automatique ») : la base le réserve à la voie du robot des règles. */
export const AUTEUR_AUTO = 'robot:regles';

/** La liste de choix unique (liste-choix.js, 23/12/2026) : la coche verte d'une proposition. */
export const TEXTES_LISTE = Object.freeze({
  aChoisir: 'À choisir', // l'entrée qui vide la case (option `aChoisir` de ouvrirListe)
  valider: 'Valider',
  validerValeur: (valeur) => `Valider : ${valeur}`,
});

/**
 * L'étoile d'un lien « texte lu → choix » (etoile-lien.js, 23/12/2026, maquette validée) : le menu des trois choix et leur phrase, la question après 3 validations de suite, et ce qui s'écrit
 * sous la case.
 */
export const TEXTES_LIEN_IA = Object.freeze({
  menuTitre: 'Pour ce texte lu, l’IA…',
  choix: Object.freeze({
    auto: 'La prochaine fois, la case est remplie et validée sans toi.',
    manuel: 'L’IA remplit, tu valides avec la coche.',
    sans_ia: 'La case reste vide, tu choisis toi-même.',
  }),
  attente: Object.freeze({ auto: 'Ton prochain choix sera retenu en automatique.', sans_ia: 'Ton prochain choix sera retenu, sans IA pour ce texte.' }),
  question: (texte) => `Toujours automatiquement pour « ${texte} » ?`,
  oui: 'Oui',
  non: 'Non',
  lu: (texte) => `lu : « ${texte} »`,
  rienLu: 'rien de lu sur la facture',
  nonRetenable: 'Rien ne peut être retenu pour ce texte : le fournisseur n’est pas encore reconnu, ou le texte ne désigne pas un chantier.',
  autreNom: (texte) => `« ${texte} » est le nom exact d’un autre chantier : ton choix vaut pour cette facture seulement.`,
  nonRetenu: 'Ton choix est enregistré, mais il n’a pas pu être retenu pour la prochaine fois.',
  aria: (texte, mode) => `« ${texte} ». Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
});

/**
 * Le lien « ce fournisseur → ce compte pour toute la facture » (24/12/2026, écran validé) : ses phrases à lui, à la place de celles de TEXTES_LIEN_IA, qui parlent d'un texte lu (option `mots` d'un
 * lien, etoile-lien.js). Le nombre de la question est celui des validations de suite.
 */
export const MOTS_LIEN_COMPTE_FACTURE = Object.freeze({
  menuTitre: 'Pour ce fournisseur, le compte de la facture…',
  question: (_texte, suite) => `Validé ${suite} fois de suite pour ce fournisseur. Toujours automatiquement ?`,
  attente: Object.freeze({ auto: TEXTES_LIEN_IA.attente.auto, sans_ia: 'Ton prochain choix sera retenu, sans IA pour ce fournisseur.' }),
  nonRetenable: 'Le compte de la facture ne peut pas encore être retenu pour ce fournisseur.',
  autreNom: () => 'Un autre compte est déjà retenu pour ce fournisseur : ton choix vaut pour cette facture seulement.',
  aria: (texte, mode) => `${texte}, pour ce fournisseur. Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
});

/**
 * Le lien « cet article → cette catégorie » (24/12/2026, migration 190). Sur une base sans l'automatique des catégories (197), « Valider automatiquement » se range mais rien ne remplit la case sans
 * clic : la phrase le dit. Avec 197, les phrases communes (MOTS_LIEN_CATEGORIE_ARTICLE_AUTO).
 */
export const MOTS_LIEN_CATEGORIE_ARTICLE = Object.freeze({
  menuTitre: 'Pour cet article, la catégorie…',
  choix: Object.freeze({ ...TEXTES_LIEN_IA.choix, auto: 'Sera rempli sans clic quand l’automatique des catégories sera installé.' }),
  question: (_texte, suite) => `Validé ${suite} fois de suite pour cet article. Toujours automatiquement ?`,
  attente: Object.freeze({ auto: TEXTES_LIEN_IA.attente.auto, sans_ia: 'Ton prochain choix sera retenu, sans IA pour cet article.' }),
  nonRetenable: 'Rien ne peut être retenu pour cette ligne : le fournisseur n’est pas encore reconnu, la ligne n’a ni code ni désignation, ou elle va sur « Aucun chantier ».',
  autreNom: () => 'Une autre catégorie est déjà retenue pour cet article : ton choix vaut pour cette facture seulement.',
  aria: (texte, mode) => `Catégorie de « ${texte} ». Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
});
export const MOTS_LIEN_CATEGORIE_ARTICLE_AUTO = Object.freeze({ ...MOTS_LIEN_CATEGORIE_ARTICLE, choix: TEXTES_LIEN_IA.choix });

/**
 * Le lien « cet article → Pas de BL » (26/12/2026, migration 225). Sur une base sans la pose sans clic (227), « Valider automatiquement » se range seulement, la phrase le dit.
 * Avec 227, les phrases communes (MOTS_LIEN_PAS_DE_BL_AUTO).
 */
export const MOTS_LIEN_PAS_DE_BL = Object.freeze({
  menuTitre: 'Pour cet article, « Pas de BL »…',
  pasEncore: 'Automatique pas encore actif : tu valides encore toi-même.',
  choix: Object.freeze({ auto: 'Sera rempli sans clic quand l’automatique des bons sera installé.', manuel: 'L’IA propose, tu valides avec la coche.', sans_ia: 'Rien n’est proposé, tu choisis toi-même.' }),
  question: (_texte, suite) => `Validé ${suite} fois de suite pour cet article. Toujours automatiquement ?`,
  attente: Object.freeze({ auto: TEXTES_LIEN_IA.attente.auto, sans_ia: 'Ton prochain choix sera retenu, sans IA pour cet article.' }),
  nonRetenable: 'Rien ne peut être retenu pour cette ligne : le fournisseur n’est pas encore reconnu, ou la ligne n’a ni code ni désignation.',
  autreNom: () => 'Un autre choix est déjà retenu pour cet article : le tien vaut pour cette facture seulement.',
  aria: (texte, mode) => `« Pas de BL » pour « ${texte} ». Réglage de l’IA : ${modeDecrit(mode).court}. Modifier le réglage`,
});
export const MOTS_LIEN_PAS_DE_BL_AUTO = Object.freeze({ ...MOTS_LIEN_PAS_DE_BL, choix: TEXTES_LIEN_IA.choix });

/** 23/12/2026 : en plus de la coche de chaque case, un bouton en bas valide toutes les propositions d'un coup. Même libellé avec 1 proposition (décision prise seul). */
export const TEXTES_VALIDER = Object.freeze({
  bouton: (n) => `✓ Valider les propositions (${n})`,
  phrase: 'Rien d’enregistré avant ton clic',
  enCours: 'Validation…',
  echecPartiel: (faites, total) => `${faites} proposition${faites > 1 ? 's' : ''} sur ${total} validée${faites > 1 ? 's' : ''} : la suivante a été refusée.`,
});

/** Sous un bon : la proposition et ce qui a été lu (variante B, page 4 du dessin du 22/12/2026). */
export const TEXTES_BON = Object.freeze({
  proposeLu: (texte) => (texte ? `Proposé, lu sur le bon : « ${texte} »` : 'Proposé, lu sur le bon.'),
  lu: (texte) => `Lu sur le bon : « ${texte} »`,
  luSansChantier: (texte) => `Lu sur le bon : « ${texte} » (aucun chantier de ce nom)`,
  luAmbigu: (texte) => `Lu sur le bon : « ${texte} » (plusieurs chantiers de ce nom)`,
  luFerme: (texte) => `Lu sur le bon : « ${texte} » (chantier fermé)`,
  /** Variante B page 4 : un bon livré au dépôt du fournisseur. */
  luDepot: (texte) => `Lu sur le bon : « ${texte} » (pas un chantier)`,
});

/** La phrase sous un bon, selon la raison donnée par la base (vue v_chantiers_lus_bons) ; sans raison, `TEXTES_BON.lu` (pas de parenthèse). */
export const LU_PAR_RAISON = Object.freeze({ inconnu: TEXTES_BON.luSansChantier, ambigu: TEXTES_BON.luAmbigu, ferme: TEXTES_BON.luFerme, depot: TEXTES_BON.luDepot });

/** Variante B page 4 : sous la ligne de réglage, « 6 bons · 3 propositions ». */
export const TEXTES_ETAPE_IA = Object.freeze({
  resume: (bons, propositions) => `${bons} bon${bons > 1 ? 's' : ''} · ${propositions} proposition${propositions > 1 ? 's' : ''}`,
});

/**
 * Les mots bannis de l'écran (décisions du 13/12 et du 22/12/2026). « Proposé » (AF5a, dessin validé le 20/12) reste permis : seul le VERBE « Propose » en tête de phrase est banni
 * (question 9 du brief, choix pris seul). Le test statique vérifie chaque texte de ce fichier contre cette liste.
 */
export const MOTS_INTERDITS = Object.freeze([/^Propose\b/, /\béditeur\b/i, /\blecteur\b/i, /\bCRM\b/, /\bTraitée\b/i, /\bRouvrir\b/i, /\bAccepter\b/i]);
