// L'annuaire officiel des entreprises (A49, 29/11/2026) : le nom et la ville d'une entreprise d'après son SIREN ou son SIRET, pour pré-remplir
// la fenêtre « + Fournisseur » des Achats. Appelé par le service des Achats (base/achats-base.js, action chercher_entreprise), jamais par le navigateur
// (le navigateur n'appelle pas le réseau lui-même : verrou de tests/supabase-acces.test.js).
// Source : l'API publique « Recherche d'entreprises » de l'État (sans clé, données publiques des entreprises). Le contrôle SIRET des factures, lui, est fait
// par n8n (il range le résultat dans facture.extraction.annuaire) : son code n'est pas dans ce dépôt, d'où ce petit lecteur, écrit une seule fois.
// Règles : un seul numéro par appel (9 ou 14 chiffres, contrôlé avant l'appel) ; 10 s par essai et un second essai ; toute panne, réponse lente ou réponse inattendue rend
// { disponible: false } (jamais une erreur : l'annuaire ne bloque jamais la création) ; seuls le nom, la ville et « active » sont gardés.
// Journal (08/12/2026, panne vue seulement depuis le serveur) : un essai raté écrit sa CAUSE et sa durée, jamais le numéro, l'adresse appelée, la réponse ni un message d'erreur.
// Pas de réglage « IPv4 » : le nom de l'annuaire n'a pas d'adresse IPv6 (vérifié le 08/12/2026).

export const ADRESSE_ANNUAIRE = 'https://recherche-entreprises.api.gouv.fr/search';
export const DELAI_ANNUAIRE_MS = 10_000;
export const ESSAIS_ANNUAIRE = 2;
export const PAUSE_ANNUAIRE_MS = 500;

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

/**
 * La cause d'une panne, sans donnée sensible : { genre, code? }. Genres : delai, dns, tls, connexion, redirection, reponse_illisible.
 * `code` : le code technique de Node (ENOTFOUND, ECONNRESET, UND_ERR_CONNECT_TIMEOUT...), jamais un message.
 */
export function causeEchecAnnuaire(e, delaiDepasse = false) {
  const brut = e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.code;
  const code = typeof brut === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(brut) ? brut : null;
  let genre = 'connexion';
  if (delaiDepasse || e?.name === 'AbortError' || /TIMEOUT|ETIMEDOUT/.test(code ?? '')) genre = 'delai';
  else if (/^(ENOTFOUND|EAI_)/.test(code ?? '')) genre = 'dns';
  else if (/TLS|SSL|CERT|SELF_SIGNED|UNABLE_TO_/.test(code ?? '')) genre = 'tls';
  else if (/redirect/i.test(String(e?.cause?.message ?? ''))) genre = 'redirection';
  else if (e?.name === 'SyntaxError') genre = 'reponse_illisible';
  return code ? { genre, code } : { genre };
}

const ecrireJournal = (e) => process.stdout.write(`${JSON.stringify({ severity: 'WARNING', message: 'annuaire', ...e })}\n`);

/**
 * Fabrique `chercherEntreprise(numero, { delaiMs, essais })`. `origine` (« saisie » ou « lecture ») est écrite au journal ; `fetchImpl`, `delaiMs`,
 * `pauseMs` et `journal` se remplacent dans les tests. Un second essai suit une panne, un délai, un 429 ou un 5xx ; pas un autre refus (4xx).
 */
export function creerChercheurEntreprise({
  fetchImpl = (...a) => globalThis.fetch(...a), delaiMs = DELAI_ANNUAIRE_MS, essais = ESSAIS_ANNUAIRE, pauseMs = PAUSE_ANNUAIRE_MS,
  origine = null, journal = ecrireJournal, maintenant = Date.now,
} = {}) {
  async function essayer(numero, url, delai) {
    const arret = new AbortController();
    const minuteur = setTimeout(() => arret.abort(), delai);
    try {
      const rep = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal: arret.signal });
      if (!rep || !rep.ok) {
        const statut = Number.isInteger(rep?.status) ? rep.status : null;
        return { echec: { genre: 'statut_http', ...(statut ? { statut_http: statut } : {}) }, definitif: statut >= 400 && statut < 500 && statut !== 429 };
      }
      const lu = lireReponseAnnuaire(numero, await rep.json());
      return lu.disponible ? { lu } : { echec: { genre: 'reponse_illisible' } };
    } catch (e) {
      return { echec: causeEchecAnnuaire(e, arret.signal.aborted) };
    } finally {
      clearTimeout(minuteur);
    }
  }
  return async function chercherEntreprise(numero, options = {}) {
    if (typeof numero !== 'string' || !/^(\d{9}|\d{14})$/.test(numero)) return { disponible: false };
    const url = new URL(ADRESSE_ANNUAIRE);
    url.searchParams.set('q', numero);
    url.searchParams.set('page', '1');
    url.searchParams.set('per_page', '1');
    const total = options.essais ?? essais;
    for (let essai = 1; essai <= total; essai += 1) {
      const debut = maintenant();
      const r = await essayer(numero, url.toString(), options.delaiMs ?? delaiMs);
      if (r.lu) return r.lu;
      try { journal({ ...(origine ? { origine } : {}), essai, ...r.echec, dureeMs: maintenant() - debut }); } catch { /* le journal ne bloque rien */ }
      if (r.definitif) break;
      if (essai < total) await new Promise((suite) => setTimeout(suite, pauseMs));
    }
    return { disponible: false };
  };
}
