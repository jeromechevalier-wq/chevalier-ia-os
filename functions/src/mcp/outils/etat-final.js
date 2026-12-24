// MCP1-D (19/12/2026), règle I6 : un outil d'ÉCRITURE rend l'ÉTAT FINAL de ce qu'il vient d'écrire, relu par le serveur dans la base APRÈS l'écriture, pour que l'assistant n'ait pas
// à relire (un appel de moins, aucune chance de raconter un état qui n'est pas celui de la base). Cet outil commun ne porte que la règle, la phrase partagée et la forme ; la relecture
// elle-même est faite par le service des Achats (functions/src/base/assistant-achats.js). Fichier PUR : AUCUN import de base/, partage/ ni coeur/ (le dossier mcp/ est copié chez les clients).

/** Les outils d'écriture qui rendent déjà `etatFinal` (lot D de MCP1) ; les onze autres outils d'écriture sur les factures d'achat viendront par lots (décision de Jérôme du 18/12/2026). */
export const OUTILS_ETAT_FINAL = Object.freeze(['choisir_agence_facture_achat', 'relier_facture_achat_chantier', 'corriger_facture_achat', 'affecter_lignes_facture_achat']);

/** Les clés de `etatFinal`, dans l'ordre : ce qui existe déjà dans la liste des factures, relu après l'écriture (jamais un calcul de plus). `reste` s'ajoute pour l'affectation seulement. */
export const CLES_ETAT_FINAL = Object.freeze(['id', 'statut', 'etatAffiche', 'fournisseur', 'numero', 'typeDocument', 'montantTtc', 'chantier', 'adresse_ecran']);

/** Dit quand la relecture après l'écriture a échoué : l'écriture, elle, est faite (choisir l'agence, relier, corriger : on n'y arrive qu'après une écriture réussie). */
export const MESSAGE_ETAT_FINAL_ILLISIBLE = 'L\'écriture est faite, mais son état final n\'a pas pu être relu : vérifie avec lire_facture_achat.';
/** Même cas pour l'affectation, où la relecture se fait aussi quand rien n'est écrit ou que le geste est incertain : aucune phrase ne garantit l'écriture. */
export const MESSAGE_ETAT_FINAL_ILLISIBLE_SANS_GARANTIE = 'L\'état final n\'a pas pu être relu : vérifie avec lire_affectation_facture_achat.';

/** La phrase ajoutée à la description de chaque outil concerné (≤ 400 caractères, écrite une seule fois). */
export const PHRASE_ETAT_FINAL = 'La réponse rend etatFinal : la facture relue dans la base après l\'écriture (id, statut, etatAffiche, fournisseur, numero, typeDocument, montantTtc, chantier, adresse_ecran = liste des factures de ce statut) ; inutile de relire, sauf refus a_change ou geste incertain. Correction : + dateFacture, montantHt, montantTva. Affectation : reste = ce qui reste à choisir. etatFinal null : vérifie.';

/** Une facture de la liste (champs d'avant) devient son état final : seulement les champs prévus, plus `test` quand la facture est marquée test et `etatExplication` quand l'état est inconnu. */
export function etatFinalDe(factureDeListe, adresse, { correction = false } = {}) {
  const f = factureDeListe ?? {};
  return {
    id: f.id ?? null, statut: f.statut ?? null, etatAffiche: f.etatAffiche ?? '–',
    ...(f.etatExplication ? { etatExplication: f.etatExplication } : {}),
    fournisseur: f.fournisseur ?? null, numero: f.numero ?? null, typeDocument: f.typeDocument ?? null, montantTtc: f.montantTtc ?? null,
    ...(correction ? { dateFacture: f.dateFacture ?? null, montantHt: f.montantHt ?? null, montantTva: f.montantTva ?? null } : {}), chantier: f.chantier ?? null, adresse_ecran: adresse,
    ...(f.test === true ? { test: true } : {}),
  };
}
