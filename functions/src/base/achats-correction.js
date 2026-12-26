// M16 (11/12/2026) : corriger à la main ce qui a été lu sur une facture (en-tête, totaux, lignes). Les portes du service des Achats (base/achats-base.js) :
// ce fichier tient leurs définitions, les contrôles de forme faits AVANT la base, les phrases des refus et des avertissements (UN seul endroit) et la liste blanche
// de ce qui est rendu. La RÈGLE reste dans la base (migrations 074 et 075 : états, verrous, lots, valeur lue jamais écrasée) : rien n'en est recopié ici.
// Droit par champ : l'écran et les assistants des comptes autorisés ; numéro, SIREN et SIRET par l'écran seulement (la base le tient aussi).
// Fichier pur : aucun import. Absent chez les clients (pas de Cloud SQL), comme basePorte.

/** Liste POSITIVE des voies qui corrigent (noms des voies du serveur ; « par où » dans la base : ecran, assistant, assistant:claude, assistant:chatgpt). Tout le reste est refusé. */
export const VOIES_CORRECTION = Object.freeze(['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);

export const CHAMPS_ENTETE = Object.freeze(['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siren', 'siret']);
export const CHAMPS_LIGNE = Object.freeze(['ligne_reference', 'ligne_designation', 'ligne_quantite', 'ligne_unite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht', 'ligne_taux_tva']);
/** La clé de la facture (et la base du contrôle de l'IBAN) : par l'écran seulement. */
export const CHAMPS_ECRAN_SEULEMENT = Object.freeze(['numero', 'siren', 'siret']);

const TEXTES = Object.freeze({ fournisseur: 200, numero: 120, ligne_reference: 120, ligne_designation: 300, ligne_unite: 20 });
const TOTAUX = Object.freeze(['montant_ht', 'montant_tva', 'montant_ttc']);
/** Négatif permis : remises et retours. */
const NOMBRES_LIGNE = Object.freeze(['ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht']);
const POURCENTAGES = Object.freeze(['ligne_remise_pct', 'ligne_taux_tva']);
/** La base range les nombres sur 10 chiffres au plus avant la virgule. */
const NOMBRE_TROP_GRAND = 10_000_000_000;

const dateExiste = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * La valeur d'un champ, sous la forme envoyée à la base : { valeur: texte | null } (null = champ effacé), ou { refus: phrase }.
 * Un nombre peut arriver en nombre ou en texte (« 1 234,50 » accepté).
 */
export function lireValeurCorrection(champ, brute) {
  if (brute !== null && typeof brute !== 'string' && typeof brute !== 'number') return { refus: MESSAGE_CORRECTION_INVALIDE };
  if (typeof brute === 'number' && !Number.isFinite(brute)) return { refus: MESSAGE_CORRECTION_INVALIDE };
  const texte = brute === null ? '' : String(brute).trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(texte)) return { refus: MESSAGE_CORRECTION_INVALIDE };
  if (champ === 'type_document') return texte === 'facture' || texte === 'avoir' ? { valeur: texte } : { refus: 'Le type de document est « facture » ou « avoir ».' };
  if (texte === '') return { valeur: null };
  if (Object.hasOwn(TEXTES, champ)) return texte.length <= TEXTES[champ] ? { valeur: texte } : { refus: `Texte trop long (${TEXTES[champ]} caractères au plus).` };
  if (champ === 'date_facture') return dateExiste(texte) ? { valeur: texte } : { refus: 'Date non valable : écris-la sous la forme AAAA-MM-JJ.' };
  if (champ === 'siren' || champ === 'siret') {
    const chiffres = texte.replace(/[\s.-]/g, '');
    return /^(\d{9}|\d{14})$/.test(chiffres) ? { valeur: chiffres } : { refus: 'Un SIREN a 9 chiffres, un SIRET en a 14.' };
  }
  const compact = texte.replace(/\s/g, '').replace(',', '.');
  const n = typeof brute === 'number' ? brute : (/^-?(\d+(\.\d+)?|\.\d+)$/.test(compact) ? Number(compact) : NaN);
  if (!Number.isFinite(n) || Math.abs(n) >= NOMBRE_TROP_GRAND) return { refus: 'Écris un nombre (10 chiffres au plus avant la virgule).' };
  const valeur = typeof brute === 'number' ? String(brute) : compact;
  if (TOTAUX.includes(champ)) return n >= 0 ? { valeur } : { refus: 'Un total de facture n\'est pas négatif.' };
  if (POURCENTAGES.includes(champ)) return n >= 0 && n <= 100 ? { valeur } : { refus: 'La remise et la TVA sont entre 0 et 100.' };
  return NOMBRES_LIGNE.includes(champ) ? { valeur } : { refus: MESSAGE_CORRECTION_INVALIDE };
}

// ————— Refus —————

export const MESSAGE_CORRECTION_INVALIDE = 'Cette valeur n\'a pas le bon format : rien n\'a été enregistré.';
export const MESSAGE_CORRECTION_PAS_INSTALLEE = 'La correction à la main n\'est pas encore installée dans la base de cette maison.';
export const MESSAGE_AJOUT_LIGNE_PAS_INSTALLE = 'Ajouter une ligne à la main n\'est pas encore installé dans la base de cette maison.';
export const MESSAGE_CHAMP_ECRAN_SEULEMENT = 'Le numéro, le SIREN et le SIRET d\'une facture se corrigent à l\'écran seulement : ouvre la facture et clique sur le crayon à côté du champ.';

/** Refus de la base (champ `detail`) → [statut HTTP, phrase]. 409 : une règle ; 400 : une demande mal formée. */
export const MESSAGES_CORRECTION = Object.freeze({
  correction_invalide: [400, MESSAGE_CORRECTION_INVALIDE],
  champ_inconnu: [400, 'Ce champ ne se corrige pas.'],
  motif_inconnu: [400, 'Demande invalide.'],
  facture_archivee: [409, 'Cette facture est encore marquée archivée (ancien archivage) : elle ne peut pas être corrigée tant que la mise à jour de la base n\'est pas faite.'],
  facture_decidee_rouvrir: [409, 'Cette facture compte déjà ou est rejetée : rouvre-la d\'abord pour corriger ce champ.'],
  facture_refusee_corrigee: [409, 'Cette facture est refusée : rouvre-la d\'abord pour corriger ce champ.'],
  ligne_verrouillee_etat: [409, 'Cette ligne est contestée ou à négocier : tant que c\'est en cours, seuls son taux de TVA et sa désignation (si elle a un code ou un article) se corrigent.'],
  ligne_introuvable: [404, 'Cette ligne de facture n\'existe plus (la facture a été relue) : recharge la page.'],
  rien_a_annuler: [409, 'Il n\'y a pas de correction à annuler ici.'],
  champ_ecran_seulement: [409, MESSAGE_CHAMP_ECRAN_SEULEMENT],
  voie_refusee: [403, 'Une facture se corrige à l\'écran ou par l\'assistant d\'une personne.'],
  lignes_corrigees_a_la_main: [409, 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus.'],
  // AF1 (migration 100) : des lignes affectées une par une, ou un bon qui a son propre chantier ou sa propre catégorie (D-AF-10), ne se remplacent plus.
  lignes_affectees_a_la_main: [409, 'Une ligne ou un bon de cette facture a son propre chantier (ou sa catégorie, son compte, ou son bon de livraison) : remets-le sur « Comme au-dessus » (pour un bon de livraison : « Revenir au numéro lu ») pour relire.'],
  correction_hors_porte: [409, 'Cette correction ne s\'écrit que par la fiche de la facture.'],
  ligne_sans_designation: [409, 'Une ligne de cette facture n\'a pas de nom : donne-lui une désignation, ou mets son montant et son prix à 0 pour la retirer.'],
});
/** Refus d'une base qui n'a qu'une partie de la mise à jour : rendus « pas encore installé » (code pas_installe). */
export const DETAILS_PAS_INSTALLE = Object.freeze({
  lignes_pas_installees: MESSAGE_CORRECTION_PAS_INSTALLEE,
  lignes_ajoutees_pas_installees: MESSAGE_AJOUT_LIGNE_PAS_INSTALLE,
});
/** L'acceptation refusée pour une ligne sans nom : la phrase dit laquelle (numéro donné par la base, seulement s'il a la forme d'un nombre). */
export const phraseLigneSansDesignation = (position) => (/^\d{1,6}$/.test(String(position ?? ''))
  ? `La ligne ${position} n'a pas de nom : donne-lui une désignation, ou mets son montant et son prix à 0 pour la retirer.`
  : MESSAGES_CORRECTION.ligne_sans_designation[1]);

const NOMS_ECRAN_SEULEMENT = Object.freeze({ numero: 'du numéro', siren: 'du SIREN', siret: 'du SIRET' });
/** La phrase rendue à un assistant : où cliquer, avec la valeur qu'il proposait (la sienne, jamais une valeur de la base). */
export function phraseOuCliquer(champ, valeurProposee) {
  const propose = typeof valeurProposee === 'string' && valeurProposee ? ` Valeur proposée : ${valeurProposee.slice(0, 120)}` : '';
  return `Ce champ se corrige à l'écran : ouvre la facture, clique sur le crayon à côté ${NOMS_ECRAN_SEULEMENT[champ] ?? 'du champ'}.${propose}`;
}

// ————— Avertissements (ils n'empêchent jamais l'écriture) —————

/** Code → phrase commune pour les assistants (l'écran écrit les siennes avec ses montants). Les codes sont ceux de la base ; la liste est fermée. */
export const PHRASES_AVERTISSEMENTS = Object.freeze({
  facture_acceptee_hausses_recalculees: 'Cette facture compte : les hausses et le suivi du chantier seront recalculés.',
  facture_refusee_corrigee: 'Cette facture est refusée : la correction est enregistrée, la facture reste refusée.',
  hausses_et_suivi_recalcules: 'Cette ligne a déjà été suivie (contestation ou négociation) : les hausses et le suivi seront recalculés.',
  somme_lignes_ne_fait_pas_ht: 'La somme des lignes ne fait plus le total HT de la facture.',
  ht_tva_ttc_ecart: 'Le total HT plus la TVA ne fait pas le total TTC.',
  siren_invalide: 'Ce numéro ne passe pas le contrôle du SIREN : il est enregistré quand même.',
  fiche_sans_cle: 'La facture n\'a plus de clé fournisseur (SIREN) : les doublons ne sont plus cherchés par ce numéro.',
  fournisseur_non_recale: 'Le fournisseur rattaché à la facture n\'est pas celui de ce SIREN.',
  doublon_possible: 'Doublon possible : une autre facture de ce fournisseur porte déjà ce numéro.',
  ligne_sans_designation: 'Une ligne n\'a plus de nom alors qu\'elle porte un montant ou un prix : elle empêchera la facture de compter.',
  lignes_ignorees: 'Des lignes en contestation ou en négociation n\'ont pas été modifiées.',
});

// ————— Réponse : liste blanche —————

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const entier = (v) => Number.isInteger(v) && v >= 0;
const FORMES = Object.freeze({
  correction_id: (v) => typeof v === 'string' && UUID.test(v),
  lot_id: (v) => typeof v === 'string' && UUID.test(v),
  ligne_id: (v) => typeof v === 'string' && UUID.test(v),
  facture_id: (v) => typeof v === 'string' && UUID.test(v),
  autre_facture_id: (v) => typeof v === 'string' && UUID.test(v),
  lignes_touchees: entier,
  autres_lignes_touchees: entier,
  lignes_ignorees: entier,
  nombre: entier,
  ligne_vide: (v) => typeof v === 'boolean',
  champ: (v) => CHAMPS_ENTETE.includes(v) || CHAMPS_LIGNE.includes(v),
  critere: (v) => v === 'code' || v === 'designation_lue',
  cle: (v) => typeof v === 'string' && v.length <= 300,
});
/** Ce que la base rend (jsonb) → la réponse de la porte : seulement les clés connues, chacune avec la bonne forme ; les avertissements de la liste fermée. */
export function reponseCorrection(rendu, cles) {
  const r = { ok: true };
  if (rendu === null || typeof rendu !== 'object' || Array.isArray(rendu)) return r;
  for (const cle of cles) {
    if (cle === 'avertissements') {
      r.avertissements = Array.isArray(rendu.avertissements) ? rendu.avertissements.filter((c) => Object.hasOwn(PHRASES_AVERTISSEMENTS, c)) : [];
    } else if (Object.hasOwn(FORMES, cle) && FORMES[cle](rendu[cle])) r[cle] = rendu[cle];
  }
  return r;
}
const RENDUS_ECRITURE = Object.freeze(['avertissements', 'correction_id', 'lot_id', 'ligne_id', 'facture_id', 'autre_facture_id', 'champ', 'lignes_touchees', 'autres_lignes_touchees', 'lignes_ignorees', 'ligne_vide']);

// ————— Les portes —————

const refusForme = (phrase) => ({ statut: 400, code: 'correction_invalide', message: phrase });

/**
 * Une porte par geste. `correction: true` : voies de VOIES_CORRECTION seulement. `controle(d)` : la forme de la demande, AVANT la base (null si tout va bien).
 * `champEcran(d)` : le champ réservé à l'écran que la demande touche, ou null. `sansQui` : la fonction SQL n'a pas d'argument p_qui (lecture).
 * Le motif n'est jamais demandé : la base met son défaut.
 */
export const DEFINITIONS_CORRECTION = Object.freeze({
  corriger_champ: Object.freeze({
    fonction: 'corriger_champ', personne: true, correction: true, pasInstalle: MESSAGE_CORRECTION_PAS_INSTALLEE, rendCorrection: RENDUS_ECRITURE,
    cles: Object.freeze({ facture_id: 'uuid', champ: 'nom_champ', valeur: 'valeur_corrigee' }),
    controle: (d) => {
      if (!CHAMPS_ENTETE.includes(d.champ)) return refusForme(MESSAGES_CORRECTION.champ_inconnu[1]);
      const v = lireValeurCorrection(d.champ, d.valeur);
      return v.refus ? refusForme(v.refus) : null;
    },
    champEcran: (d) => (CHAMPS_ECRAN_SEULEMENT.includes(d.champ) ? d.champ : null),
    args: (d) => ({ p_facture_id: d.facture_id, p_champ: d.champ, p_valeur: lireValeurCorrection(d.champ, d.valeur).valeur }),
  }),
  corriger_ligne: Object.freeze({
    fonction: 'corriger_ligne', personne: true, correction: true, pasInstalle: MESSAGE_CORRECTION_PAS_INSTALLEE, rendCorrection: RENDUS_ECRITURE,
    cles: Object.freeze({ ligne_id: 'uuid', champ: 'nom_champ', valeur: 'valeur_corrigee', appliquer_meme_code: 'booleen?' }),
    controle: (d) => {
      if (!CHAMPS_LIGNE.includes(d.champ)) return refusForme(MESSAGES_CORRECTION.champ_inconnu[1]);
      if (d.appliquer_meme_code === true && d.champ !== 'ligne_designation') return refusForme('Seule la désignation s\'applique aux autres lignes du même code.');
      const v = lireValeurCorrection(d.champ, d.valeur);
      return v.refus ? refusForme(v.refus) : null;
    },
    args: (d) => ({ p_ligne_id: d.ligne_id, p_champ: d.champ, p_valeur: lireValeurCorrection(d.champ, d.valeur).valeur, p_appliquer_meme_code: d.appliquer_meme_code === true }),
  }),
  ajouter_ligne: Object.freeze({
    fonction: 'ajouter_ligne', personne: true, correction: true, pasInstalle: MESSAGE_AJOUT_LIGNE_PAS_INSTALLE, rendCorrection: RENDUS_ECRITURE,
    cles: Object.freeze({ facture_id: 'uuid' }),
    args: (d) => ({ p_facture_id: d.facture_id }),
  }),
  // Trois formes : un champ d'en-tête (facture_id + champ), un champ d'une ligne (facture_id + ligne_id + champ), un lot (facture_id + lot_id).
  revenir_valeur_lue: Object.freeze({
    fonction: 'revenir_valeur_lue', personne: true, correction: true, pasInstalle: MESSAGE_CORRECTION_PAS_INSTALLEE, rendCorrection: RENDUS_ECRITURE,
    cles: Object.freeze({ facture_id: 'uuid', ligne_id: 'uuid?', champ: 'nom_champ?', lot_id: 'uuid?' }),
    controle: (d) => {
      const aChamp = d.champ !== undefined && d.champ !== null;
      if (aChamp === Boolean(d.lot_id)) return refusForme('Indique le champ à remettre, ou le lot à annuler (pas les deux).');
      if (aChamp && !(d.ligne_id ? CHAMPS_LIGNE : CHAMPS_ENTETE).includes(d.champ)) return refusForme(MESSAGES_CORRECTION.champ_inconnu[1]);
      return null;
    },
    champEcran: (d) => (!d.ligne_id && CHAMPS_ECRAN_SEULEMENT.includes(d.champ) ? d.champ : null),
    args: (d) => ({ p_facture_id: d.facture_id, p_ligne_id: d.ligne_id ?? null, p_champ: d.champ ?? null, p_lot_id: d.lot_id ?? null }),
  }),
  // Lecture : combien d'autres lignes de la même facture sont « semblables » (la base les choisit, jamais l'appelant).
  lignes_semblables: Object.freeze({
    fonction: 'lignes_semblables', personne: true, correction: true, sansQui: true, lectureSeule: true, pasInstalle: MESSAGE_CORRECTION_PAS_INSTALLEE,
    rendCorrection: Object.freeze(['critere', 'cle', 'nombre']),
    cles: Object.freeze({ ligne_id: 'uuid' }),
    args: (d) => ({ p_ligne_id: d.ligne_id }),
  }),
});
