// Menu « Achats » rangé par métiers (A21, 30/11/2026, amélioration 2 du dessin) : le compteur de l'entrée « Hausses de prix » = NOUVELLES hausses depuis la dernière
// visite de cette personne sur l'onglet « Prix et hausses ».
//  - Une hausse = un article en hausse dans l'onglet, avec ses filtres par défaut (Période = 12 mois glissants, tous les chantiers) : prix.js `enHausse`, mêmes règles.
//  - Visite : quand l'onglet « Prix et hausses » s'affiche avec ses données, on retient la date et la liste des articles en hausse à ce moment-là.
//    Nouvelle hausse = article en hausse aujourd'hui qui n'était pas dans cette liste. Jamais visité : toutes les hausses sont nouvelles.
//  - Rangement : sur l'appareil (localStorage, une clé par compte, lecture et écriture protégées) : il n'existe pas encore d'endroit pour les préférences d'un
//    utilisateur sur tous ses appareils (les « filtres enregistrés » A39 ne sont pas encore codés) ; décision prise seule, dite dans la PR.
import { lirePreference, ecrirePreference } from '../../os/ui.js';
import { filtrerLignesPrix, evolutionArticles, enHausse } from './prix.js';
import { filtresParDefaut } from './filtrage.js';

export const CLE_COMPTEUR_HAUSSES = 'achats.hausses-nouvelles';
export const FILTRE_HAUSSES = 'hausses';
export const ROUTE_TABLEAU = 'tableauachats/tableau';

/** Identifiants des articles en hausse, avec les filtres par défaut de l'onglet (12 mois glissants). `donnees` = { lignes, attributs } (lirePrix). */
export function haussesActuelles(donnees, jour) {
  const lignes = filtrerLignesPrix(donnees?.lignes ?? [], filtresParDefaut(jour));
  return evolutionArticles(lignes, donnees?.attributs ?? []).filter(enHausse).map((a) => a.article_fournisseur_id);
}

const cle = (uid) => `achats.hausses-vues.${uid || 'sans-compte'}`;

/** Dernière visite { le, ids: Set } de ce compte sur cet appareil, ou null (jamais visité, stockage illisible ou abîmé). */
export function lireVisite(uid) {
  try {
    const v = JSON.parse(lirePreference(cle(uid), 'null'));
    return v && typeof v.le === 'string' && Array.isArray(v.ids) ? { le: v.le, ids: new Set(v.ids.map(String)) } : null;
  } catch { return null; }
}

/** Retient la visite (date et articles en hausse vus). Stockage indisponible : rien (le compteur restera celui d'avant au prochain chargement). */
export function noterVisite(uid, ids, maintenant = new Date()) {
  ecrirePreference(cle(uid), JSON.stringify({ le: maintenant.toISOString(), ids: [...ids] }));
}

/** Nombre de hausses nouvelles depuis la visite (toutes si jamais visité). */
export const nombreNouvelles = (ids, visite) => (visite ? ids.filter((id) => !visite.ids.has(id)).length : ids.length);

/** Compteur à partir des données lues : null si la lecture est incomplète (plafond atteint : les plus anciennes lignes manquent, la variation peut être fausse). */
export function compteurHausses(donnees, uid, jour) {
  if (!donnees || donnees.tronque) return null;
  return nombreNouvelles(haussesActuelles(donnees, jour), lireVisite(uid));
}

/**
 * Lecture des prix partagée entre le compteur « Hausses de prix » du menu Achats (A21) et l'écran (onglets Prix, Lignes, Fournisseurs) : le menu lit une fois à son
 * affichage ; si l'écran demande les prix dans la minute qui suit, il reprend CETTE lecture au lieu d'en refaire une (une seule fois : ensuite il relit normalement).
 * Si la lecture du menu échoue, l'écran relit lui-même. Les vues sont lues en entier, comme avant (le compteur suit les mêmes règles que l'onglet).
 */
export const GARDE_PRIX_MENU = 60000;
let lectureDuMenu = null;
export function lirePrixPourMenu(lire, maintenant = Date.now) {
  const promesse = Promise.resolve().then(lire);
  lectureDuMenu = { promesse, le: maintenant(), lire };
  promesse.catch(() => { if (lectureDuMenu?.promesse === promesse) lectureDuMenu = null; });
  return promesse;
}
export function lirePrixPourEcran(lire, maintenant = Date.now) {
  const l = lectureDuMenu;
  lectureDuMenu = null;
  if (l && maintenant() - l.le < GARDE_PRIX_MENU) return l.promesse.catch(() => lire());
  return lire();
}
