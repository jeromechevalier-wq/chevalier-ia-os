// Module témoin : le SEUL fichier qui parle à la base. TOUT passe par les actions `temoin_*` de la porte commune (jamais une table en direct) ; aucun appel réseau écrit ici.
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { texteAcces } from '../achatscommun/etat.js';
import { ACTIONS } from './logique.js';

/**
 * À attendre AVANT toute lecture d'un écran : charge les réglages de la connexion à la base (une fois par session) et contrôle le badge, sans appel à la base.
 * Rend null si l'accès est prêt, sinon la phrase à montrer (connexion pas réglée, badge pas à jour, réglages illisibles). `forcer` : demande un badge neuf (« Réessayer »).
 */
export async function accesManquant(forcer = false) {
  const { etat } = await verifierAcces(forcer);
  return etat === 'connecte' ? null : texteAcces(etat);
}

/**
 * Un appel à la porte. Un refus écrit par la porte (4xx : une phrase et son code) prend la forme que lisent les briques `messageRefus` et `carteErreur`
 * (js/os/formats-communs.js, js/os/outils-ecran.js) : `details.code`. Une panne ou un réseau coupé n'a pas de phrase : les briques écrivent la leur.
 */
async function action(nom, corps = {}) {
  if (!ACTIONS.includes(nom)) throw new Error('Action refusée par l’écran.');
  try {
    return await clientBase().action(`temoin_${nom}`, corps);
  } catch (e) {
    if (e?.code === 'refus' && e.codeServeur && e.statut < 500) e.details = { code: e.codeServeur };
    throw e;
  }
}
/** Une écriture : la porte n'écrit rien sans `confirme`. */
const ecrire = (nom, corps) => action(nom, { ...corps, confirme: true });

export const donnees = Object.freeze({
  /** Toutes les fiches témoin de l'espace (jamais celles qui ont été retirées). */
  liste: async () => (await action('lire_liste')).fiches,
  fiche: async (fiche_id) => (await action('lire_fiche', { fiche_id })).fiche,
  /** La lecture de la « Sauvegarde » : toutes les fiches, ou un refus (jamais une partie). */
  exporter: async () => (await action('exporter')).fiches,
  /** Rend l'identifiant de la fiche créée. */
  ajouter: async (champs) => (await ecrire('ajouter', champs)).id,
  /** La fiche sort des listes ; rien n'est supprimé. */
  retirer: (fiche_id) => ecrire('retirer', { fiche_id }),
});
