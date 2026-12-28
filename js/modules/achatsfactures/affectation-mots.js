// AF1 (15/12/2026) : affecter une facture (« Où ? » et « Quoi ? », sur toute la facture, un bon de livraison ou une ligne). Les mots, l'ordre des menus et les messages des
// refus, écrits UNE fois ici. Fichier PUR (un seul import : la liste des catégories) : copié pour le serveur par scripts/preparer-fonctions.js (functions/partage/achats-affectation-mots.js), qui le lit
// pour ses réponses. Les listes fermées sont aussi dans la base (migration 100) : un test vérifie qu'elles disent la même chose, dans le même ordre.

import { CATEGORIES_AFFECTATION } from '../achatscommun/categories-achats.js';

/** Les deux questions posées à chaque endroit de la facture. */
export const QUESTIONS_AFFECTATION = Object.freeze(['ou', 'quoi']);
/** Les trois endroits : toute la facture, un bon de livraison (clé = son numéro), une ligne (clé = son identifiant). */
export const NIVEAUX_AFFECTATION = Object.freeze(['facture', 'bon', 'ligne']);
/** Les réponses rangées par la base. « comme_au_dessus » : l'endroit reprend la valeur d'au-dessus ; « a_choisir » : toute la facture, rien de choisi. */
export const REPONSES_AFFECTATION = Object.freeze(['chantier', 'stock', 'aucun', 'partage', 'categorie', 'comme_au_dessus', 'a_choisir']);
/** Où va une part d'un partage de ligne. */
export const DESTINATIONS_PART = Object.freeze(['chantier', 'stock', 'aucun']);
/** Un partage compte de 2 à 20 parts (la porte contrôle la forme ; la base refait tout). */
export const PARTS_MIN = 2;
export const PARTS_MAX = 20;

/** Les huit catégories de « Quoi ? » : écrites une seule fois dans achatscommun/categories-achats.js (lues aussi par le rapport des achats). */
export { CATEGORIES_AFFECTATION };
export const CODES_CATEGORIES = Object.freeze(CATEGORIES_AFFECTATION.map((c) => c.code));

/** Les mots de « Où ? » hors chantiers : « Aucun chantier » est toujours la PREMIÈRE entrée du menu, puis « Stock », puis les chantiers. */
export const MOTS_OU = Object.freeze({
  aucun: 'Aucun chantier',
  stock: 'Stock',
  partage: 'Partager',
  comme_au_dessus: '↺ Comme au-dessus',
  a_choisir: 'À choisir',
});
export const ORDRE_MENU_OU = Object.freeze(['aucun', 'stock']);

/** Le mot d'une catégorie (code inconnu : null, jamais un code brut affiché). */
export const motCategorie = (code) => CATEGORIES_AFFECTATION.find((c) => c.code === code)?.mot ?? null;

/** Les refus de la base (champ `detail`), traduits en français pour l'écran et l'assistant. Les refus de chantier gardent les textes existants (MESSAGES_GESTES du service). */
export const MESSAGES_AFFECTATION = Object.freeze({
  a_change: 'Cette facture vient de changer : recharge la page.',
  ligne_sans_quantite: 'Cette ligne n\'a pas de quantité : elle ne peut pas se partager.',
  partage_incomplet: 'Le partage doit compter au moins 2 parts, chacune plus grande que 0, et faire le total exact.',
  part_en_double: 'Le même chantier ne peut pas avoir deux parts.',
  categorie_inconnue: 'Cette catégorie n\'existe pas.',
  bon_inconnu: 'Ce bon de livraison n\'est pas sur cette facture.',
  ligne_inconnue: 'Cette ligne n\'existe plus : recharge la page.',
  // AF3b (16/12/2026) : le mot permis est « rejetée » (spec 10). Le code `facture_refusee` et la base ne changent pas.
  facture_refusee: 'Cette facture est rejetée : son affectation ne se change plus.',
  reponse_interdite: 'Cette réponse n\'est pas permise à cet endroit de la facture.',
  voie_refusee: 'Une facture s\'affecte par l\'écran ou par l\'assistant d\'une personne.',
  personne_obligatoire: 'Une facture est affectée par une personne : reconnecte-toi puis réessaie.',
  affectation_hors_fonction: 'Une facture s\'affecte seulement depuis sa fiche.',
  // AF3b (16/12/2026) : la répartition rangée (108) a échoué ; la base refuse le geste avec ce détail.
  repartition_non_rangee: 'L\'affectation n\'a pas pu être enregistrée : la répartition de cette facture est en panne. Réessaie plus tard.',
  // AF6 (18/12/2026) : l'ancien archivage n'existe plus ; une facture encore marquée archivée ne s'affecte pas (la carte de la correction disait « corrigée »).
  facture_archivee: 'Cette facture est marquée « archivée » : elle ne peut pas être affectée pour l\'instant.',
  lignes_affectees_a_la_main: 'Une ligne ou un bon de cette facture a son propre chantier (ou sa catégorie, sa tâche, son compte, ou son bon de livraison) : remets-le sur « Comme au-dessus » (ou enlève le choix de BL de la ligne) pour relire.',
});
/** 245 : la tâche d'une facture (troisième réponse, seulement avec un logiciel de chantier relié). « sans_tache » : bon ou ligne ; « a_choisir » : toute la facture. */
export const REPONSES_TACHE = Object.freeze(['tache', 'sans_tache', 'comme_au_dessus', 'a_choisir']);
export const MESSAGES_TACHE = Object.freeze({
  tache_autre_chantier: 'Cette tâche n\'est pas sur ce chantier : recharge la page.',
  tache_sans_chantier: 'Choisis d\'abord le chantier.',
  tache_hors_mode_relie: 'La tâche se choisit seulement avec un logiciel de chantier relié.',
});
export const MESSAGE_TACHE_PAS_INSTALLEE = 'Le choix de la tâche n\'est pas encore installé dans cette base.';
export const MESSAGE_TACHE_PAR_ECRAN = 'La tâche se choisit depuis la fiche de la facture.';

export const MESSAGE_AFFECTATION_PAS_INSTALLEE = 'L\'affectation par ligne n\'est pas encore installée dans cette base.';

// AF3b (16/12/2026) : les mots de l'étape « Chantier » de la fiche d'une facture (écrits une fois ici ; l'écran est dans affectation-etape.js).
// 24/12/2026 : une seule étape, « 3 · Chantier » : le chantier puis la catégorie au même endroit. L'étape « Catégories » et ses mots ont disparu.
export const MOTS_ETAPE = Object.freeze({
  titre: 'Les lignes · étape Chantier',
  // A4 « fiche sans Rouvrir » (22/12/2026, dessin page 02 validé) : « 1 · Contrôles » devant ; les autres étapes sont renumérotées.
  rondControles: '1 · Contrôles',
  rondBons: '2 · Bons de livraison',
  rondChantiers: '3 · Chantier',
  controlesNonFaits: 'Contrôles non faits : recharge la page.',
  rondComptes: 'Comptes', // les mots de l'étape elle-même : comptes-logique.js
  plusTard: 'plus tard',
  bulleBons: 'À venir : les bons reçus ne sont pas encore suivis.',
  // Lu par la colonne « Catégories » de la liste des factures (ecran.js).
  bulleSansLigneCategories: 'Aucune ligne lue : il n\'y a pas encore de catégorie à choisir.',
  bulleSansMontant: 'Pas de montant lu sur cette facture : le pourcentage ne se calcule pas. Le nombre de lignes à choisir reste juste.',
  legendeIci: 'choisie ici',
  legendeDessus: 'comme au-dessus',
  legendeAFaire: 'à faire',
  colLigne: 'Ligne', colQte: 'Qté', colTotal: 'Total HT', colOu: 'Chantier · Catégorie',
  caseChantier: 'Chantier', caseCategorie: 'Catégorie',
  // 245 : la case « Tâche » (sous « Catégorie »), seulement avec un logiciel de chantier relié.
  caseTache: 'Tâche', sansTache: 'Sans tâche', tacheRetiree: (nom) => `${nom} (tâche retirée)`, tacheTerminee: 'terminée', chercherTache: 'Chercher une tâche', aucuneTacheTrouvee: 'Aucune tâche trouvée.',
  griseTache: Object.freeze({ choisir: 'Choisis d\'abord le chantier.', stock: 'Pas de tâche pour le stock.', pas_relie: 'Ce chantier n\'est pas relié au logiciel de chantier.', aucune: 'Aucune tâche sur ce chantier.' }),
  tachesIllisibles: 'Les tâches n\'ont pas pu être lues.', etoileTache: 'Aucune proposition automatique pour la tâche.',
  toute: 'Toute la facture',
  aideToute: 'la réponse descend sur tous les bons et lignes ; ce qui est posé plus bas reste',
  autres: 'Autres lignes (sans bon)',
  lignesFacture: 'Lignes de la facture',
  chercher: 'Chercher un chantier',
  creer: 'Créer un chantier',
  aucunResultat: 'Aucun chantier trouvé.',
  aChoisirGris: 'à choisir',
  ligneIgnoree: 'ligne ignorée',
  enCours: 'Enregistrement…',
  chargement: 'Lecture de l\'affectation…',
  vide: 'Cette facture n\'a pas encore de lignes lues : l\'affectation se fait sur toute la facture.',
  lignesIllisibles: 'Les lignes n\'ont pas pu être lues : l\'affectation se fait sur toute la facture.',
  erreur: 'L\'affectation de cette facture n\'a pas pu être lue.',
  reessayer: 'Réessayer',
  partageARevoir: 'La quantité de cette ligne a changé : son partage est à refaire.',
  voirEtape: 'voir l\'étape Chantier',
  plusieurs: 'Plusieurs',
  reprendre: 'Reprendre',
  avantReouverture: 'Avant la réouverture',
  chantierInconnu: 'Chantier inconnu',
  listeChantiersIllisible: 'La liste des chantiers n\'a pas pu être lue.',
  qteAbsente: 'Quantité non lue sur la facture.',
  ligneSansRangee: 'Cette ligne n\'est pas encore dans la répartition : recharge la page.',
  // AF3b-2 (16/12/2026) : ligne par ligne, partage d'une ligne en quantités, bandeau « Partage retiré · Annuler ».
  partager: 'Partager cette ligne en quantités…',
  partageSansQuantite: 'Pas de quantité : cette ligne ne peut pas se partager.',
  partageQuantiteNulle: 'Quantité négative ou nulle : cette ligne ne peut pas se partager.',
  ligneSansNom: 'ligne sans désignation',
  unePart: '↳ une part',
  leReste: '= le reste',
  ajouterPart: '+ Ajouter une part',
  retirerPart: 'Retirer cette part',
  validerPartage: 'Valider le partage',
  annuler: 'Annuler',
  fermeturePartage: 'La fenêtre se ferme seulement par « Valider le partage » ou « Annuler ».',
  destinationPart: 'Où va cette part',
  quantitePart: 'Quantité de cette part',
  unites: 'unités',
  partageRetire: 'Partage retiré',
  partUneSeule: 'Ajoute au moins une part : un partage compte au moins 2 parts.',
  partTropDeParts: 'Un partage compte au plus 20 parts.',
  partNulle: 'Chaque part doit être plus grande que 0.',
  partSansDestination: 'Choisis où va chaque part.',
  // AF4 (18/12/2026) : la catégorie, et les messages sous les ronds.
  menuCategorie: 'Quelle catégorie',
  menuOu: 'Où va la dépense',
  sansCategorie: 'Sans catégorie : cette ligne va sur « Aucun chantier ». Elle n\'a pas de catégorie à choisir.',
  toutAffecte: 'Tout est affecté ✓',
  // 24/12/2026 : la case catégorie grisée (la phrase entière au survol et pour un lecteur d'écran ; la courte, à gauche de la case).
  griseChoisir: 'Choisis d\'abord le chantier.',
  griseValider: 'Valide d\'abord le chantier proposé (coche verte).',
  griseChoisirCourt: 'grisée : choisis d\'abord le chantier',
  griseValiderCourt: 'grisée : valide d\'abord le chantier proposé',
  griseSansCourt: 'grisée : pas de catégorie à choisir',
  etoileCategorie: 'Rien n\'est proposé pour cette case pour l\'instant.',
  commeLeBon: 'comme le bon',
  commeLaFacture: 'comme la facture',
  chantierPropre: 'chantier propre à cette ligne',
  categoriePropre: 'catégorie propre à cette ligne',
  chantierTermine: 'terminé',
  bulleChantierTermine: 'Ce chantier est terminé : choisis un autre chantier.',
  partEnDouble: 'Deux parts vont au même endroit : une seule part par chantier, par Stock ou par Aucun chantier.',
});
/** A4 : le nombre du bouton « Contrôles » : « N à vérifier » (0 compris). */
export const phraseAVerifier = (n) => `${n} à vérifier`;
/** Relecture Fable PR 1340 (n° 5) : sur une facture qui compte, le bouton dit le même mot que la synthèse de « Nos contrôles » (controles.js `synthese`) : « N relevé(s) ». */
export const phraseReleves = (n) => `${n} relevé${n > 1 ? 's' : ''}`;
/** « Reste : chantier à choisir sur N lignes » (rien quand N = 0) ; symétrique du « Reste » des BL (26/12/2026). */
export const phraseReste = (n) => (n > 0 ? `Reste : chantier à choisir sur ${n} ligne${n > 1 ? 's' : ''}` : '');
/** 24/12/2026 : la phrase sous le titre de l'étape (rien sans bon). */
export const phraseMemeEndroit = (n) => (n > 0 ? `Chantier et catégorie au même endroit · ${n} bon${n > 1 ? 's' : ''}` : '');
/** La première entrée d'une liste dit ce que la case devient : « Comme la facture (Matériaux) », « Comme le bon (chantier A) ». `mot` : MOTS_ETAPE.commeLeBon ou commeLaFacture. */
export const phraseComme = (mot, valeur) => `${mot.charAt(0).toUpperCase()}${mot.slice(1)} (${valeur})`;
/** « N choix faits plus bas, gardés » (rien quand N = 0). */
export const phraseChoixPlusBas = (n) => (n > 0 ? `${n} choix fait${n > 1 ? 's' : ''} plus bas, gardé${n > 1 ? 's' : ''}` : '');
/** Un choix posé sur un bon qui n'est plus sur la facture. */
export const phraseChoixARevoir = (n, bon, destination) => `${n} choix à revoir : BL n° ${bon}, ${destination}. Ce bon n'est plus sur la facture : son choix ne s'applique à aucune ligne.`;

// AF3b-2 (16/12/2026) : les phrases du détail par ligne et du partage.
/** « 1 ligne différente », « N lignes différentes » (rien quand N = 0). */
export const phraseLignesDifferentes = (n) => (n > 0 ? `${n} ligne${n > 1 ? 's' : ''} différente${n > 1 ? 's' : ''}` : '');
/** La case d'une ligne partagée : « N parts ». */
export const phraseParts = (n) => `${n} parts`;
/** L'entrée du menu d'une ligne déjà partagée. */
export const phraseModifierPartage = (n) => `Modifier le partage (${n} parts)…`;
/** Le titre de la fenêtre de partage. */
export const phraseTitrePartage = (designation) => `Partager « ${designation} » en quantités`;
/** La phrase d'aide de la fenêtre (quantité déjà écrite avec son unité). */
export const phraseAidePartage = (quantite) => `Quantité de la ligne : ${quantite}. La dernière part se remplit seule avec le reste.`;
/** « Part N ». */
export const phrasePart = (n) => `Part ${n}`;
/** « Total : 10 sur 10 u ✓ » (le ✓ seulement quand le partage peut s'enregistrer). */
export const phraseTotalPartage = (somme, cible, unite, ok) => `Total : ${somme} sur ${cible} ${unite}${ok ? ' ✓' : ''}`;
/** Ce qui manque pour arriver au total (quantités déjà écrites). */
export const phraseManquePartage = (ecart, cible, unite) => `Il manque ${ecart} ${unite} pour arriver à ${cible} ${unite}.`;
export const phraseTropPartage = (ecart, cible, unite) => `Il y a ${ecart} ${unite} en trop : le total doit faire ${cible} ${unite}.`;
/** Le bandeau qui suit le retrait d'un partage. */
export const phraseBandeauPartage = (designation) => `Partage retiré · Ligne « ${designation} »`;

// AF5a (20/12/2026, migration 136) : le chantier lu sur le bon de livraison est PROPOSÉ (en pointillés) ; rien n'est enregistré avant « Valider ».
// A10 (variante B validée le 22/12/2026) : plus de « ✓ Valider » sur chaque bon ; UN seul bouton par étape, « ✓ Valider les propositions (n) » (textes : js/modules/regles/textes.js).
export const MOTS_PROPOSITION = Object.freeze({
  luSurLeBon: 'Proposé, lu sur le bon.',
  propose: 'Proposé',
  marqueListe: '(lu sur le bon)',
  ferme: 'fermé',
});
/** 166 (23/12/2026) : le même petit texte sous « Toute la facture », pour une facture SANS bon qui porte un nom de chantier en tête. `raison` : celle de la base (inconnu, ambigu, ferme, depot) ou vide. */
export const MOTS_LU_FACTURE = Object.freeze({
  marqueListe: '(lu sur la facture)',
  propose: (texte) => `Proposé, lu sur la facture : « ${texte} »`,
  lu: (texte, raison = null) => {
    const suite = { inconnu: 'aucun chantier de ce nom', ambigu: 'plusieurs chantiers de ce nom', ferme: 'chantier fermé', depot: 'pas un chantier' }[raison];
    return `Lu sur la facture : « ${texte} »${suite ? ` (${suite})` : ''}`;
  },
});

// ------------------------------------------------------------ 220 (26/12/2026, spec et dessin « chantier proposé d'après Pris par ») : la personne écrite sur un bon.
export const MOTS_PERSONNE = Object.freeze({
  quiEstCe: 'Qui est-ce ?',
  unePersonne: 'une personne',
  pasLui: 'ce n’est pas lui',
  annuler: 'annuler',
  chercher: 'Chercher une personne',
  aucun: 'Aucun résultat',
  uneSeule: 'Proposé parce qu’une seule personne de l’équipe s’appelle ainsi. Tu valides avec la coche, ou tu choisis quelqu’un d’autre.',
  panne: 'Les noms des personnes n’ont pas pu être lus. Recharge la page dans un instant.',
  nom: 'Personnes',
  plusDHeures: 'le plus d’heures',
  tousLesChantiers: 'Tous les chantiers',
  pasEncore: 'Pas encore : tu valides à chaque fois.',
  lu: (ou, texte) => `Lu sur ${ou === 'facture' ? 'la facture' : 'le bon'} : « ${texte} »`,
  aDesHeures: (nom, date) => `${nom} a des heures sur ce chantier le ${date}.`,
  titreDuJour: (nom, date) => `${nom} a des heures ici le ${date}`,
});
/** La suite de la parenthèse « (une personne : …) », d'après la raison donnée par la base ; « '' » : rien à ajouter. `date` : le jour du bon, ou null. */
export function raisonPersonne(raison, date) {
  return {
    personne_sans_heure: date ? `aucune heure le ${date}` : 'aucune heure ce jour-là',
    personne_chantier_ferme: 'son chantier de ce jour-là est terminé',
    personne_chantier_non_relie: 'un de ses chantiers de ce jour-là n’est pas relié',
    personne_heures_pas_copiees: 'heures pas encore copiées pour ce jour',
    personne_sans_date: 'pas de date de bon : aucun chantier proposé',
    personne_sans_heures_connues: 'pas d’heures connues pour cette personne',
  }[raison] ?? '';
}
