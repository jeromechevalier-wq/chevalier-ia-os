// Données du module Courrier (PR 8, 03/12/2026) : les LECTURES passent par le client de la base (js/os/supabase.js : colonnes nommées, tri obligatoire) et seulement par les VUES
// (`v_courrier`, `v_courrier_compteurs`, `v_courrier_etiquettes`, `v_courrier_bandeau` : jamais une table) ; les ACTIONS passent par la porte (`client.action`) : « courrier_trier » et
// « courrier_reessayer_rangement » (le tri et le rangement sont décidés côté serveur), puis, quand Achats la rend, la seconde action de lecture (`action_suivante`, critère 8.26).
// Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau). Aucune règle métier : l'écran affiche ce que la base rend.
import { pieceDeLigne, etiquettesDeLaBase, cheminPiece, DOSSIER_PIECES } from './logique.js';
import { VUE_COMPTEURS, lireCompteursCourrier } from './compteur-menu.js';

export const VUE_PIECES = 'v_courrier';
export { VUE_COMPTEURS }; // défini dans compteur-menu.js (lecture commune à l'écran et au serveur, PERF1 · P2)
export const VUE_ETIQUETTES = 'v_courrier_etiquettes';
export const VUE_BANDEAU = 'v_courrier_bandeau';
export const VUE_REGLES = 'v_courrier_regles_etat'; // Réglages (PR 9) : les règles ACTIVES et leur bilan
export const VUE_SANS_PIECE = 'v_courrier_sans_piece_mois'; // Réglages (PR 9) : les e-mails sans pièce jointe, par mois

export const VUE_INCONNUS = 'v_courrier_expediteurs_inconnus'; // pièces non classées seules : expéditeur pas encore autorisé (071)

/** Les colonnes de la LISTE (sans le corps de l'e-mail, lourd : il se lit seulement pour la pièce ouverte). */
export const COLONNES_LISTE = ['piece_id', 'courriel_id', 'boite_id', 'rang', 'nom_fichier', 'type_mime', 'taille_octets', 'fichier_path', 'raison_non_gardee',
  'recu_le', 'expediteur_brut', 'expediteur_nom', 'objet', 'a_valider', 'proposition', 'proposition_regle_numero',
  'tri_id', 'tri_etiquette', 'tri_par', 'tri_le', 'tri_juste', 'tri_etiquette_proposee'];
/** Colonnes d'une pièce OUVERTE : celles de la liste, plus le corps (texte, 2 000 caractères au plus) et ce qui dit de qui il vient. */
export const COLONNES_OUVERTE = [...COLONNES_LISTE, 'authentification', 'corps_texte', 'corps_coupe', 'illisible', 'trop_lourd'];
/** Le motif du « Sans suite » (migration 188), lu seulement pour la pièce ouverte. */
export const COLONNE_MOTIF = 'tri_motif';
/** Ajoutées à la vue par la PR 4 (rangements). Une base qui ne les a pas encore ne bloque pas l'écran : on relit sans elles (la pièce est alors seulement « à valider » ou « rangée »). */
export const COLONNES_RANGEMENT = ['rangement_cible_module', 'rangement_cible_id', 'rangement_texte', 'rangement_texte_court', 'rangement_lien_libelle', 'rangement_lien_cible', 'rangement_erreur'];
export const COLONNES_REGLES = ['regle_id', 'numero', 'debut_objet', 'etiquette', 'etiquette_nom', 'module_cible', 'nb_triees', 'nb_justes'];
export const COLONNES_BANDEAU = ['boite_id', 'adresse', 'derniere_tournee_le', 'derniere_reussie_le', 'premiere_ratee_le', 'derniere_raison', 'six_ratees', 'robot_arrete', 'bandeau', 'depuis'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object|Function }} dep */
export function creerDonnees({ client }) {
  const c = () => valeur(client);

  /** Lecture avec les colonnes de rangement ; si la base ne les a pas encore, une seconde lecture sans elles. */
  async function lireAvecRangement(colonnes, options) {
    try {
      return await c().lire(VUE_PIECES, { colonnes: [...colonnes, ...COLONNES_RANGEMENT], ...options });
    } catch (premiere) {
      if (premiere?.statut !== 400) throw premiere; // seule une colonne inconnue (400) fait relire sans les colonnes de rangement ; une panne reste une panne
      try {
        return await c().lire(VUE_PIECES, { colonnes, ...options });
      } catch { throw premiere; }
    }
  }

  /** Les pièces dont l'expéditeur n'est pas autorisé. Sans la migration 071 (vue absente) ou en panne : aucune mention, l'écran marche. */
  async function lireInconnus(options = {}) {
    try {
      const r = await c().lire(VUE_INCONNUS, { colonnes: ['piece_id'], tri: ['piece_id'], ...options });
      return new Set(r.lignes.map((l) => l.piece_id));
    } catch { return new Set(); }
  }
  const enPiece = (inconnus, etiquettes) => (l) => pieceDeLigne({ ...l, expediteur_inconnu: inconnus.has(l.piece_id) }, etiquettes);

  /** Toutes les pièces (la plus récente d'abord), mises en forme. `etiquettes` : celles de la base, pour les libellés. */
  async function lirePieces(etiquettes) {
    const r = await lireAvecRangement(COLONNES_LISTE, { tri: [{ col: 'recu_le', asc: false }, 'piece_id'] });
    return { pieces: r.lignes.map(enPiece(await lireInconnus(), etiquettes)), tronque: Boolean(r.tronque) };
  }

  /** Une pièce ouverte, avec le corps de son e-mail ; null si elle n'existe pas (ou plus). `motifPossible` : la base a la colonne du motif (188) ; sinon la lecture d'avant. */
  async function lirePiece(id, etiquettes) {
    const options = { filtres: [['piece_id', 'eq', id]], tri: ['piece_id'] };
    let r; let motifPossible = true;
    try {
      r = await c().lire(VUE_PIECES, { colonnes: [...COLONNES_OUVERTE, ...COLONNES_RANGEMENT, COLONNE_MOTIF], ...options });
    } catch (e) {
      if (e?.statut !== 400) throw e; // seule une colonne inconnue (400) fait relire comme avant ; une panne reste une panne
      motifPossible = false;
      r = await lireAvecRangement(COLONNES_OUVERTE, options);
    }
    return r.lignes[0] ? enPiece(await lireInconnus({ filtres: options.filtres }), etiquettes)({ ...r.lignes[0], motif_possible: motifPossible }) : null;
  }

  async function lireEtiquettes() {
    const r = await c().lire(VUE_ETIQUETTES, { colonnes: ['code', 'nom_affiche', 'module_cible', 'rang'], tri: ['rang', 'code'] });
    return etiquettesDeLaBase(r.lignes);
  }

  /** Les compteurs en PIÈCES (v_courrier_compteurs : une seule ligne). */
  async function lireCompteurs() {
    return lireCompteursCourrier(c());
  }

  /** Le nombre jaune du menu : les pièces à valider (une lecture en échec lève : la coque n'affiche rien plutôt qu'un faux nombre). */
  async function compterAValider() {
    return (await lireCompteurs()).aValider;
  }

  /** Les boîtes surveillées (une ligne par boîte active) : le bandeau « boîte non lue » et l'adresse de réception (ligne « À : »). Une lecture en échec LÈVE : l'écran le dit (liste) ou s'en passe (tri : « À : » devient « – »). */
  async function lireBoites() {
    const r = await c().lire(VUE_BANDEAU, { colonnes: COLONNES_BANDEAU, tri: ['boite_id'] });
    return r.lignes;
  }

  /** « Valider » : écrit le tri de CETTE pièce (la porte décide du rangement). `triVu` : le tri que l'écran a sous les yeux (refus si quelqu'un d'autre est passé entre-temps). `motif` : la phrase du « Sans suite », envoyée seulement s'il y en a une. Rend la réponse entière. */
  const trierPiece = (pieceId, etiquette, triVu = null, motif = null) => c().action('courrier_trier', { piece_id: pieceId, etiquette, ...(triVu ? { tri_vu: triVu } : {}), ...(motif ? { motif } : {}) });
  /** « Réessayer » : refait le rangement du dernier tri d'une pièce. */
  const reessayerRangement = (triId) => c().action('courrier_reessayer_rangement', { tri_id: triId });
  /** La seconde action (lecture de la facture rangée) : donnée par Achats, lancée sans attendre sa fin ; une erreur ne s'affiche jamais. */
  const lancerAction = (nom, corps) => c().action(nom, corps);
  /** Lien signé d'une pièce (dossier `courrier`, droits de l'espace) ; refus pour un autre espace (la base le dit). */
  const lienPiece = (fichierPath) => {
    const chemin = cheminPiece(fichierPath);
    if (!chemin) throw new Error('Chemin du fichier refusé.');
    return c().lienPdf(DOSSIER_PIECES, chemin);
  };

  /** Les règles ACTIVES avec leur bilan (une règle retirée n'y est plus). Une lecture en échec LÈVE. */
  async function lireRegles() {
    const r = await c().lire(VUE_REGLES, { colonnes: COLONNES_REGLES, tri: ['numero', 'regle_id'] });
    return r.lignes;
  }
  /** Les e-mails sans pièce jointe, une ligne par mois (le plus récent d'abord). */
  async function lireSansPiece() {
    const r = await c().lire(VUE_SANS_PIECE, { colonnes: ['mois', 'nb_courriels'], tri: [{ col: 'mois', asc: false }] });
    return r.lignes;
  }
  /** « Ajouter une règle » : la porte contrôle le texte et l'étiquette (refus : sa phrase est montrée telle quelle). Rend la réponse entière (numéro de la règle). */
  const ajouterRegle = (debutObjet, etiquette) => c().action('courrier_ajouter_regle', { debut_objet: debutObjet, etiquette });
  /** « Retirer » : une ligne « retirée » ; la règle reste dans la base et le journal. */
  const retirerRegle = (regleId) => c().action('courrier_retirer_regle', { regle_id: regleId });

  return { lireRegles, lireSansPiece, ajouterRegle, retirerRegle, lirePieces, lirePiece, lireEtiquettes, lireCompteurs, compterAValider, lireBoites, trierPiece, reessayerRangement, lancerAction, lienPiece };
}
