// Branchement de la seconde adresse « /assistant » : les lecteurs Firestore sont injectés UN PAR UN (modules de l'écran, Identité légale, comptes autorisés),
// jamais l'accès Firestore entier. `donnees` ne sert, hors de ces lecteurs, qu'à la connexion OAuth (collection mcp_oauth).
import { creerPorteAssistant } from './mcp/assistant/porte.js';
import { NOMS_MODULES } from './mcp/assistant/qui-suis-je.js';
import { modulesActifsMaison, reservesDeLaMaison, malFormesDeLaMaison, CODE_RESERVES_MAL_FORMES } from './mcp/outils-maison.js';
import { achatsReserves } from '../partage/maison-modules.js';
import { creerRouteurOauth, PORTE_OAUTH_ASSISTANT } from './oauth/routeur.js';
import { acteurDuCompte } from './oauth/magasin.js';
import { urlMetadonneesRessourceAssistant } from './oauth/config.js';
import { lireFicheIdentiteLegale, lireReglageMaisonEcran } from './coeur/config.js';
import { adresseSite, projetCourant } from './securite/maison.js';
import { comptesAutorises as listeAutorises, comptesJeromeSeul, comptesOauthAutorises as listeOauth, emailDans } from './securite/reglages-maison.js';

/**
 * Les modules de cette adresse visibles par `email`. Champ `modules` absent ou fiche absente : AUCUN (fermé) ; fiche illisible : 'indisponible'.
 * Modules réservés au titulaire : comme sur /mcp, un module Achats réservé retire tous les modules Achats à un non-titulaire, la Rentabilité avec eux.
 */
export async function modulesDeLAssistant(donnees, email, titulaires = comptesJeromeSeul) {
  const reglage = await lireReglageMaisonEcran(donnees);
  if (reglage.etat === 'indisponible') return { etat: 'indisponible', actifs: [] };
  if (reglage.etat !== 'present') return { etat: 'present', actifs: [] };
  // Champ modules_jerome_seul mal formé : le module reste visible ; comme sur /mcp, une trace SANS valeur (code + nombre).
  const malFormes = malFormesDeLaMaison(reglage);
  let actifs = modulesActifsMaison(reglage.brut).filter((id) => Object.hasOwn(NOMS_MODULES, id));
  const reserves = reservesDeLaMaison(reglage);
  if (reserves.length && !(await emailDans(titulaires, email, 'normalisee'))) {
    actifs = achatsReserves(reserves) ? [] : actifs.filter((id) => !reserves.includes(id));
  }
  return { etat: 'present', actifs, ...(malFormes ? { trace: { code: CODE_RESERVES_MAL_FORMES, reservesMalFormes: malFormes } } : {}) };
}

/** Cache court de la fiche Identité légale (le nom de l'espace, lu à chaque requête). Une lecture en échec n'est jamais gardée. */
export const DUREE_CACHE_IDENTITE_MS = 60_000;
export function identiteEnCache(lireFiche, maintenant = Date.now) {
  let cache = null;
  return async () => {
    const t = maintenant();
    if (!cache || cache.expire <= t) cache = { fiche: await lireFiche(), expire: t + DUREE_CACHE_IDENTITE_MS };
    return cache.fiche;
  };
}

export function creerBranchementAssistant({ donnees, verifierIdToken, limiteur, lire, maintenant = () => Date.now(), comptesAutorises = listeAutorises, comptesOauth = listeOauth, titulaires = comptesJeromeSeul, journal, ...reglagesOauth }) {
  // Il faut les DEUX listes (comptes_oauth_autorises et comptes_autorises), revérifiées à chaque appel ; liste illisible : fermé.
  const controleCompte = async (email, connexion) => ((await emailDans(comptesOauth, email, 'minuscules')) && (await emailDans(comptesAutorises, email, 'minuscules'))
    ? { acteur: acteurDuCompte(email, connexion?.assistant), profil: 'lecture', email: email.toLowerCase() }
    : null);
  const oauth = creerRouteurOauth({ ...reglagesOauth, donnees, verifierIdToken, maintenant, porte: PORTE_OAUTH_ASSISTANT, controleCompte });
  return creerPorteAssistant({
    oauth, limiteur, lire, maintenant, journal,
    adresseApplication: () => adresseSite(),
    urlMetadonnees: urlMetadonneesRessourceAssistant,
    lecteurs: {
      modules: (email) => modulesDeLAssistant(donnees, email, titulaires),
      identite: identiteEnCache(() => lireFicheIdentiteLegale(donnees), maintenant),
      repliEspace: () => projetCourant(),
    },
  });
}
