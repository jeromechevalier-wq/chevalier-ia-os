// Données du module Courrier (PR 8, 03/12/2026) : les LECTURES passent par le client de la base (js/os/supabase.js : colonnes nommées, tri obligatoire) et seulement par les VUES
// (`v_courrier`, `v_courrier_compteurs`, `v_courrier_etiquettes`, `v_courrier_bandeau` : jamais une table) ; les ACTIONS passent par la porte (`client.action`) : « courrier_trier » et
// « courrier_reessayer_rangement » (le tri et le rangement sont décidés côté serveur), puis, quand Achats la rend, la seconde action de lecture (`action_suivante`, critère 8.26).
// Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau). Aucune règle métier : l'écran affiche ce que la base rend.
import { pieceDeLigne, etiquettesDeLaBase, cheminPiece, DOSSIER_PIECES } from './logique.js';

export const VUE_PIECES = 'v_courrier';
export const VUE_COMPTEURS = 'v_courrier_compteurs';
export const VUE_ETIQUETTES = 'v_courrier_etiquettes';
export const VUE_BANDEAU = 'v_courrier_bandeau';

/** Les colonnes de la LISTE (sans le corps de l'e-mail, lourd : il se lit seulement pour la pièce ouverte). */
export const COLONNES_LISTE = ['piece_id', 'courriel_id', 'boite_id', 'rang', 'nom_fichier', 'type_mime', 'taille_octets', 'fichier_path', 'raison_non_gardee',
  'recu_le', 'expediteur_brut', 'expediteur_nom', 'objet', 'a_valider', 'proposition', 'proposition_regle_numero',
  'tri_id', 'tri_etiquette', 'tri_par', 'tri_le', 'tri_juste', 'tri_etiquette_proposee'];
/** Colonnes d'une pièce OUVERTE : celles de la liste, plus le corps (texte, 2 000 caractères au plus) et ce qui dit de qui il vient. */
export const COLONNES_OUVERTE = [...COLONNES_LISTE, 'authentification', 'corps_texte', 'corps_coupe', 'illisible', 'trop_lourd'];
/** Ajoutées à la vue par la PR 4 (rangements). Une base qui ne les a pas encore ne bloque pas l'écran : on relit sans elles (la pièce est alors seulement « à valider » ou « rangée »). */
export const COLONNES_RANGEMENT = ['rangement_cible_module', 'rangement_cible_id', 'rangement_texte', 'rangement_texte_court', 'rangement_lien_libelle', 'rangement_lien_cible', 'rangement_erreur'];
export const COLONNES_BANDEAU = ['boite_id', 'adresse', 'derniere_tournee_le', 'derniere_reussie_le', 'premiere_ratee_le', 'derniere_raison', 'six_ratees', 'robot_arrete', 'bandeau', 'depuis'];

const valeur = (x) => (typeof x === 'function' ? x() : x);
const entier = (n) => { const v = Number(n); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0; };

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

  /** Toutes les pièces (la plus récente d'abord), mises en forme. `etiquettes` : celles de la base, pour les libellés. */
  async function lirePieces(etiquettes) {
    const r = await lireAvecRangement(COLONNES_LISTE, { tri: [{ col: 'recu_le', asc: false }, 'piece_id'] });
    return { pieces: r.lignes.map((l) => pieceDeLigne(l, etiquettes)), tronque: Boolean(r.tronque) };
  }

  /** Une pièce ouverte, avec le corps de son e-mail ; null si elle n'existe pas (ou plus). */
  async function lirePiece(id, etiquettes) {
    const r = await lireAvecRangement(COLONNES_OUVERTE, { filtres: [['piece_id', 'eq', id]], tri: ['piece_id'] });
    return r.lignes[0] ? pieceDeLigne(r.lignes[0], etiquettes) : null;
  }

  async function lireEtiquettes() {
    const r = await c().lire(VUE_ETIQUETTES, { colonnes: ['code', 'nom_affiche', 'module_cible', 'rang'], tri: ['rang', 'code'] });
    return etiquettesDeLaBase(r.lignes);
  }

  /** Les compteurs en PIÈCES (v_courrier_compteurs : une seule ligne). */
  async function lireCompteurs() {
    const r = await c().lire(VUE_COMPTEURS, { colonnes: ['a_valider', 'ranges', 'tous'], tri: ['tous'] });
    const l = r.lignes[0] ?? {};
    return { aValider: entier(l.a_valider), ranges: entier(l.ranges), tous: entier(l.tous) };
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

  /** « Valider » : écrit le tri de CETTE pièce (la porte décide du rangement). `triVu` : le tri que l'écran a sous les yeux (refus si quelqu'un d'autre est passé entre-temps). Rend la réponse entière. */
  const trierPiece = (pieceId, etiquette, triVu = null) => c().action('courrier_trier', { piece_id: pieceId, etiquette, ...(triVu ? { tri_vu: triVu } : {}) });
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

  return { lirePieces, lirePiece, lireEtiquettes, lireCompteurs, compterAValider, lireBoites, trierPiece, reessayerRangement, lancerAction, lienPiece };
}
