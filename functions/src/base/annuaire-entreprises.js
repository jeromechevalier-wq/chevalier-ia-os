// L'annuaire officiel des entreprises (A49, 29/11/2026) : le nom et la ville d'une entreprise d'après son SIREN ou son SIRET, pour pré-remplir
// la fenêtre « + Fournisseur » des Achats. Appelé par le service des Achats (base/achats-base.js, action chercher_entreprise), jamais par le navigateur
// (le navigateur n'appelle pas le réseau lui-même : verrou de tests/supabase-acces.test.js).
// Source : l'API publique « Recherche d'entreprises » de l'État (sans clé, données publiques des entreprises). Le contrôle SIRET des factures, lui, est fait
// par n8n (il range le résultat dans facture.extraction.annuaire) : son code n'est pas dans ce dépôt, d'où ce petit lecteur, écrit une seule fois.
// Règles : un seul numéro par appel (9 ou 14 chiffres, contrôlé avant l'appel) ; délai court (4 s) ; toute panne, réponse lente ou réponse inattendue rend
// { disponible: false } (jamais une erreur : l'annuaire ne bloque jamais la création) ; seuls le nom, la ville et « active » sont gardés ; rien n'est journalisé.

export const ADRESSE_ANNUAIRE = 'https://recherche-entreprises.api.gouv.fr/search';
export const DELAI_ANNUAIRE_MS = 4000;

const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);

/**
 * Lit la réponse de l'annuaire pour `numero` (SIREN ou SIRET). Fonction pure (testée sans réseau).
 * Rend { disponible: true, trouve: false } si l'entreprise n'y est pas ; sinon { disponible: true, trouve: true, nom, ville, actif }.
 * La ville : celle de l'établissement du SIRET s'il est donné et trouvé, sinon celle du siège.
 */
export function lireReponseAnnuaire(numero, corps) {
  const siren = String(numero ?? '').slice(0, 9);
  const resultats = Array.isArray(corps?.results) ? corps.results : null;
  if (!resultats) return { disponible: false };
  const e = resultats.find((x) => x && x.siren === siren);
  if (!e) return { disponible: true, trouve: false };
  const etablissement = numero.length === 14 && Array.isArray(e.matching_etablissements) ? e.matching_etablissements.find((x) => x && x.siret === numero) ?? null : null;
  const lieu = etablissement ?? e.siege ?? null;
  const etat = (etablissement ?? e)?.etat_administratif;
  return {
    disponible: true, trouve: true,
    nom: texte(e.nom_complet) ?? texte(e.nom_raison_sociale),
    ville: texte(lieu?.libelle_commune),
    actif: etat === 'A' ? true : etat === 'C' || etat === 'F' ? false : null,
  };
}

/** Fabrique `chercherEntreprise(numero)` ; `fetchImpl` et `delaiMs` se remplacent dans les tests. */
export function creerChercheurEntreprise({ fetchImpl = (...a) => globalThis.fetch(...a), delaiMs = DELAI_ANNUAIRE_MS } = {}) {
  return async function chercherEntreprise(numero) {
    if (typeof numero !== 'string' || !/^(\d{9}|\d{14})$/.test(numero)) return { disponible: false };
    const url = new URL(ADRESSE_ANNUAIRE);
    url.searchParams.set('q', numero);
    url.searchParams.set('page', '1');
    url.searchParams.set('per_page', '1');
    const arret = new AbortController();
    const minuteur = setTimeout(() => arret.abort(), delaiMs);
    try {
      const rep = await fetchImpl(url.toString(), { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal: arret.signal });
      if (!rep || !rep.ok) return { disponible: false };
      return lireReponseAnnuaire(numero, await rep.json());
    } catch {
      return { disponible: false };
    } finally {
      clearTimeout(minuteur);
    }
  };
}
