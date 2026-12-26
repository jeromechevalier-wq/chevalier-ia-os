// Module « Échéances » : les phrases de refus (S11) et la traduction des pannes. Aucune phrase ne porte un identifiant, un nom ni une valeur saisie.
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';

export const MESSAGE_MODULE_ETEINT = 'Le module Échéances n\'est pas allumé dans cet espace.';
export const MESSAGE_PAS_INSTALLE = 'Les échéances ne sont pas encore installées dans cet espace (migration 211).';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_LECTURE_SEULE = 'Ton accès est en lecture seule.';
export const MESSAGE_ACHATS_RESERVES = 'Les fournisseurs sont réservés au titulaire de l\'espace.';

/** Les « detail » levés par la migration 211 : [statut HTTP, phrase]. */
export const REFUS_BASE_ECHEANCES = Object.freeze({
  personne_obligatoire: [403, 'Seule une personne peut faire ça, à l\'écran ou avec son assistant.'],
  acces_refuse: [403, 'Accès à la base refusé.'],
  echeances_par_fonction: [403, 'Cette écriture n\'est pas permise.'],
  champs_invalides: [400, 'Demande invalide.'],
  document_introuvable: [404, 'Ce document n\'existe pas.'],
  famille_introuvable: [404, 'Cette famille n\'existe pas.'],
  fiche_introuvable: [404, 'Cette échéance n\'existe pas.'],
  fichier_introuvable: [404, 'Ce fichier n\'existe pas.'],
  objet_introuvable: [404, 'Cet élément n\'existe pas.'],
  personne_introuvable: [404, 'Cette personne n\'existe pas.'],
  personne_pas_salarie: [409, 'Cette personne n\'est pas un salarié en activité.'],
  cible_invalide: [400, 'Ce document ne concerne pas ce que tu as choisi.'],
  cible_introuvable: [404, 'Ce que concerne cette échéance n\'existe pas.'],
  cible_inactive: [409, 'Ce que concerne cette échéance est archivé ou désactivé : réactive-le d\'abord.'],
  date_fin_obligatoire: [400, 'Donne une date de fin, ou coche « sans fin ».'],
  date_invalide: [400, 'Cette date n\'est pas valide.'],
  rappel_invalide: [400, 'Le rappel doit être entre 0 et 730 jours.'],
  duree_invalide: [400, 'La durée doit être entre 1 et 600 mois.'],
  note_interdite: [400, 'Pas de note sur un document de santé.'],
  note_trop_longue: [400, 'La note est trop longue (300 caractères au plus).'],
  deja_en_cours: [409, 'Une échéance est déjà en cours pour ce document : corrige-la ou renouvelle-la.'],
  fiche_pas_en_cours: [409, 'Cette échéance a été remplacée : ouvre celle qui est en cours.'],
  fiche_retiree: [409, 'Cette échéance est retirée : remets-la d\'abord.'],
  trop_de_fichiers: [409, 'Pas plus de 20 fichiers par échéance : retires-en un.'],
  nom_obligatoire: [400, 'Donne un nom (assez court).'],
  famille_existe: [409, 'Une famille porte déjà ce nom : utilise-la.'],
  document_existe: [409, 'Un document porte déjà ce nom dans la famille : utilise-le.'],
  objet_existe: [409, 'Un élément du même type porte déjà ce nom : utilise-le.'],
  sorte_inconnue: [400, 'Ce que concerne le document n\'est pas reconnu.'],
  type_inconnu: [400, 'Ce type n\'est pas reconnu.'],
  sorte_figee: [409, 'Des échéances l\'utilisent déjà : ce qu\'il concerne ne change plus.'],
  derniere_famille: [409, 'Garde au moins une famille active.'],
  plaque_sans_vehicule: [400, 'La plaque est réservée aux véhicules.'],
  poste_trop_long: [400, 'Le poste est trop long (80 caractères au plus).'],
  dossier_invalide: [400, 'Le dossier n\'est pas valide (500 caractères au plus).'],
  reglage_par_ecran: [403, 'Ce réglage se change à l\'écran.'],
  adresse_invalide: [400, 'Vérifie les adresses e-mail (10 au plus).'],
  deja_envoye: [409, 'L\'e-mail de cette semaine est déjà noté.'],
});

/** Les refus propres au service (avant ou hors de la base). */
export const REFUS_SERVICE_ECHEANCES = Object.freeze({
  voie_refusee: [403, 'Accès à la base refusé.'],
  achats_reserves: [403, MESSAGE_ACHATS_RESERVES],
  action_inconnue: [404, 'Action inconnue.'],
  demande_invalide: [400, 'Demande invalide.'],
  acces_refuse: [403, 'Accès à la base refusé.'],
  lecture_seule: [403, MESSAGE_LECTURE_SEULE],
  reglage_par_ecran: [403, 'Ce réglage se change à l\'écran.'],
  export_par_ecran: [403, 'L\'export se fait à l\'écran.'],
  module_eteint: [403, MESSAGE_MODULE_ETEINT],
  modules_illisibles: [503, MESSAGE_SOUCI],
  porte_non_branchee: [503, 'La base n\'est pas encore branchée.'],
  non_installe: [503, MESSAGE_PAS_INSTALLE],
  base_injoignable: [503, MESSAGE_SOUCI],
  stockage_en_panne: [503, 'Le rangement des fichiers ne répond pas : réessaie dans un instant. L\'échéance, elle, est bien enregistrée.'],
  lien_impossible: [503, 'Le lien du fichier n\'a pas pu être fabriqué : ouvre la fiche à l\'écran.'],
  fichier_refuse: [400, 'Ce fichier n\'est pas un PDF lisible.'],
  fichier_trop_gros: [400, 'Ce fichier dépasse 10 Mo.'],
  personne_introuvable: [404, 'Cette personne n\'existe pas.'],
  fournisseur_introuvable: [404, 'Fournisseur introuvable.'],
  fiche_introuvable: [404, 'Cette échéance n\'existe pas.'],
  fichier_introuvable: [404, 'Ce fichier n\'existe pas.'],
  erreur_base: [500, MESSAGE_SOUCI],
});

export const refus = (code) => {
  const [statut, message] = REFUS_SERVICE_ECHEANCES[code] ?? REFUS_SERVICE_ECHEANCES.erreur_base;
  return new ErreurPorte(statut, code, message);
};

/** Les pannes, traduites (jamais le texte de `pg`, qui peut citer une valeur). */
export function traduireErreurEcheances(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return refus('base_injoignable');
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === '42P01' || code === '42883' || code === '42703') return refus('non_installe');
  if (code === '42501') return refus('acces_refuse');
  if (code === '23514') return refus('demande_invalide');   // une contrainte de la base (ex. caractère de contrôle dans un texte)
  if (code === '22007' || code === '22008') return new ErreurPorte(400, 'date_invalide', REFUS_BASE_ECHEANCES.date_invalide[1]);
  const detail = typeof e?.detail === 'string' ? e.detail : '';
  if (code === 'P0001' && Object.hasOwn(REFUS_BASE_ECHEANCES, detail)) {
    const [statut, message] = REFUS_BASE_ECHEANCES[detail];
    return new ErreurPorte(statut, detail === 'champs_invalides' ? 'demande_invalide' : detail, message);
  }
  if (['55P03', '57014', '40001', '40P01'].includes(code)) return refus('base_injoignable');
  return refus('erreur_base');
}
