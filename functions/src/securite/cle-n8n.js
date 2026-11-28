// Clé d'API n8n d'un bâtiment, lue dans Secret Manager AU MOMENT D'UN APPEL (décision de Jérôme du 28/11/2026) : elle porte le nom de son espace,
// <NOM>_N8N_API_KEY, calculé par nomCleN8n (securite/nom-espace.js, seule fabrique de ce nom). L'espace vient du champ `espace` de la fiche reglages_maison/maison
// (« os » pour le CRM, « immeuble » pour l'immeuble, l'identifiant interne d'une maison). Plus aucune liaison au déploiement (defineSecret) : un secret absent ne casse
// plus le déploiement, la fonction répond « clé absente » à l'appel.
//
// Transition (l'ancien nom N8N_API_KEY reste lu tant que tous les bâtiments ne sont pas passés au nouveau ; retrait dans une PR séparée, docs/porte-cles.md) :
//  1. espace absent ou vide        → ancien nom, journal « clé n8n : ancien nom » ;
//  2. espace invalide              → traité comme vide : journal « clé n8n : espace invalide », puis ancien nom (jamais de refus de la fiche) ;
//  3. espace valide                → nouveau nom ; TOUT échec (introuvable, droit refusé, réseau, valeur vide) → UN journal « clé n8n : nouveau nom illisible »
//                                    (code d'erreur seulement), puis ancien nom.
//  4. ancien nom illisible aussi    → journal « clé n8n : absente » (code seul) ; la lecture lève une erreur au texte fixe (jamais celle de Google).
// Les journaux ne contiennent JAMAIS le nom réel du secret, l'espace ni une valeur. Cache de 5 minutes ; seul un succès est gardé.
// Ce fichier est copié chez l'immeuble (scripts/preparer-fonctions.js copie tout securite/) : il n'importe que ses voisins.
import { nomCleN8n } from './nom-espace.js';
import { creerLecteurSecrets } from './secrets.js';

export const ANCIEN_NOM_CLE_N8N = 'N8N_API_KEY';
export const DUREE_CACHE_CLE_N8N_MS = 5 * 60_000;
export const TEXTE_CLE_ABSENTE = 'clé d\'API n8n absente ou illisible';
export const JOURNAUX_CLE_N8N = Object.freeze({
  ancienNom: 'clé n8n : ancien nom',
  espaceInvalide: 'clé n8n : espace invalide',
  nouveauNomIllisible: 'clé n8n : nouveau nom illisible',
  absente: 'clé n8n : absente',
});

/** Code d'erreur court et sûr (jamais le message, qui peut contenir le nom réel du secret). Codes gRPC de Secret Manager : 5 introuvable, 7 droit refusé. */
export function codeErreurSecret(e) {
  if (e?.code === 5 || e?.code === 'NOT_FOUND') return 'NOT_FOUND';
  if (e?.code === 7 || e?.code === 'PERMISSION_DENIED') return 'PERMISSION_DENIED';
  if (e?.code === 'VIDE') return 'VIDE';
  return 'AUTRE';
}

const journalParDefaut = (e) => process.stdout.write(`${JSON.stringify({ severity: 'WARNING', message: e.message, ...(e.code ? { code: e.code } : {}) })}\n`);

/**
 * Le lecteur de la clé d'API n8n : async () => valeur. `lireSecret(nom)` : lecture d'un secret NOMMÉ (Secret Manager du projet courant par défaut) ;
 * `lireEspace` : async () => texte (champ `espace` de la fiche ; une erreur = absent) ; `journal({ message, code? })`. Lève si l'ancien nom manque aussi
 * (l'appelant le traite comme « clé absente »).
 */
export function creerLecteurCleApiN8n({ lireSecret = creerLecteurSecrets(), lireEspace = async () => '', journal = journalParDefaut, maintenant = Date.now, dureeMs = DUREE_CACHE_CLE_N8N_MS } = {}) {
  let cache = null;
  return async function lireCleApiN8n() {
    const t = maintenant();
    if (cache && cache.expire > t) return cache.valeur;
    let espace = '';
    try { const v = await lireEspace(); espace = typeof v === 'string' ? v.trim() : ''; } catch { espace = ''; }
    let valeur = null;
    if (!espace) journal({ message: JOURNAUX_CLE_N8N.ancienNom });
    else {
      const nom = nomCleN8n(espace);
      if (!nom) journal({ message: JOURNAUX_CLE_N8N.espaceInvalide });
      else {
        try {
          const lue = String(await lireSecret(nom) ?? '');
          if (!lue.trim()) throw Object.assign(new Error('valeur vide'), { code: 'VIDE' });
          valeur = lue;
        } catch (e) {
          journal({ message: JOURNAUX_CLE_N8N.nouveauNomIllisible, code: codeErreurSecret(e) });
        }
      }
    }
    if (valeur === null) {
      try {
        valeur = String(await lireSecret(ANCIEN_NOM_CLE_N8N) ?? '');
      } catch (e) {
        journal({ message: JOURNAUX_CLE_N8N.absente, code: codeErreurSecret(e) });
        throw new Error(TEXTE_CLE_ABSENTE); // texte fixe : l'erreur de Google contient le projet et le nom du secret
      }
    }
    if (valeur.trim()) cache = { valeur, expire: t + dureeMs };
    else cache = null;
    return valeur;
  };
}

/** Les méthodes du lecteur n8n (functions-plateforme/src/n8n.js) ; un test vérifie que la liste est complète. */
export const METHODES_LECTEUR_N8N = Object.freeze(['workflows', 'executionsDuWorkflow', 'execution', 'causeErreur']);

/**
 * Un lecteur n8n utilisable tout de suite (synchrone) dont la clé n'est lue qu'au premier appel d'une méthode : `lireCle` (le lecteur ci-dessus),
 * `creer(cle)` : fabrique le vrai lecteur (creerLecteurN8n, qui refuse une clé vide par une ErreurN8n « refuse », traitée comme n8n injoignable par la copie).
 * `erreurCleAbsente()` : l'erreur à lever quand la clé est absente ou illisible (index.js donne une ErreurN8n au texte vrai, « clé d'API n8n absente ou illisible »,
 * au lieu de « clé refusée par n8n ») ; sans elle, `creer('')` décide.
 */
export function creerLecteurN8nDiffere({ lireCle, creer, erreurCleAbsente = null }) {
  const obtenir = async () => {
    let cle = '';
    try { cle = String(await lireCle() ?? '').trim(); } catch { cle = ''; }
    if (!cle && erreurCleAbsente) throw erreurCleAbsente();
    return creer(cle);
  };
  return Object.freeze(Object.fromEntries(METHODES_LECTEUR_N8N.map((m) => [m, async (...args) => (await obtenir())[m](...args)])));
}
