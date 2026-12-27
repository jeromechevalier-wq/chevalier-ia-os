// BOÎTE À OUTILS, partie pure (27/12/2026) : les petits formats que chaque module recopiait. AUCUN import, aucun accès à la page :
// ce fichier se teste seul avec Node (tests/formats-communs.test.js) et pourra être copié tel quel vers le serveur.
// Chaque fonction rend exactement ce que rend son modèle ; le test anti-copie (tests/pas-de-copie.test.js) interdit d'en écrire une copie de plus.

const DEBUT_DE_DATE = /^\d{4}-\d{2}-\d{2}/;
const IDENTIFIANT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_HTTP_FINAL = /\s*\[\d{3}\]$/;

/** Phrase écrite quand le serveur n'a rien dit (panne, réseau coupé). */
export const REFUS_PAR_DEFAUT = 'La demande n’a pas abouti. Vérifie ta connexion et réessaie.';

/** « 2026-12-27… » → « 27/12/2026 » ; autre chose (vide, texte, nombre) → texte vide. Modèle : `dateFr` de visites/logique.js. */
export const dateFr = (iso) => (DEBUT_DE_DATE.test(iso ?? '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/**
 * Montant au format monnaie français (« 1 234,50 € »). Sans montant (null ou undefined) : `vide`, « — » par défaut ; chaque écran garde son choix
 * (« — » ou rien). Modèle : `euros` de achatsfactures/logique.js.
 */
export const euros = (n, { vide = '—' } = {}) => (n === null || n === undefined ? vide : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));

/** Vrai si le texte a la forme d'un identifiant de fiche. Modèle : la formule `UUID` de visites/ecrans.js. */
export const estIdentifiant = (texte) => IDENTIFIANT.test(texte);

/** Retire le « [400] » (statut HTTP) que la bibliothèque d'appel ajoute à la fin du message du serveur. */
export const sansCodeHttp = (message) => String(message ?? '').replace(CODE_HTTP_FINAL, '');

/**
 * La phrase d'un refus : celle du serveur s'il en a écrit une (il pose alors `details.code`), sans son « [400] » ; sinon `defaut`
 * (une panne ou un réseau coupé n'ont pas de phrase). Modèle : `messageRefus` de visites/donnees.js.
 */
export const messageRefus = (e, { defaut = REFUS_PAR_DEFAUT } = {}) => (e?.details?.code && e.message ? sansCodeHttp(e.message) : defaut);
