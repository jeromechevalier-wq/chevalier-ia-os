// Règles PURES du robot « démo du devis vocal » (brief A4, corrections C1 à C5 du 28/11/2026) : aucun réseau, aucune dépendance.
// Contrôle RÉDUIT, sans navigateur : la page publique est lue comme un simple texte, son JavaScript n'est jamais exécuté,
// l'anti-robot n'est jamais touché ; les deux messages partent directement au webhook n8n.
import { ErreurRobot } from '../commun/journal.js';

// Même ordre que la skill du Mac (suivi_demo.py) : les 6 métiers qui ont leur page, puis les 13 autres.
export const PAGES_PROPRES = Object.freeze(['etancheur', 'macon', 'plombier', 'electricien', 'peintre', 'menuisier']);
export const METIERS = Object.freeze([...PAGES_PROPRES, 'agenceur', 'carreleur', 'charpentier', 'chauffagiste', 'climaticien', 'couvreur', 'facadier',
  'isolation', 'paysagiste', 'plaquiste', 'serrurier', 'terrassier', 'vitrier']);

/** Numéro du passage : deux par mois (le 1er et le 16), calculé sur la date UTC. */
export const numeroDuPassage = (date) => (date.getUTCFullYear() * 12 + date.getUTCMonth()) * 2 + (date.getUTCDate() >= 16 ? 1 : 0);

/** Métier du passage : rotation sur la date (aucun fichier d'état) ; `force` (lancement manuel) gagne, un métier inconnu est refusé. */
export function metierDuPassage(date, force) {
  if (typeof force === 'string' && force.trim()) {
    const m = force.trim();
    if (!METIERS.includes(m)) throw new ErreurRobot('E_METIER');
    return m;
  }
  return METIERS[numeroDuPassage(date) % METIERS.length];
}

/** Métier du passage suivant (le 16 du même mois, ou le 1er du mois suivant). */
export function prochainMetier(date) {
  const suivant = date.getUTCDate() >= 16
    ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
    : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 16));
  return metierDuPassage(suivant);
}

function baseDesPages(base) {
  let u;
  try { u = new URL(String(base ?? '').trim()); } catch { throw new ErreurRobot('E_REGLAGE'); }
  if (u.protocol !== 'https:') throw new ErreurRobot('E_REGLAGE');
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  u.search = ''; u.hash = '';
  return u;
}

/** Adresse de la page du métier : page propre pour les 6, sinon la page générale. */
export function adressePage(base, metier) {
  const u = baseDesPages(base);
  return PAGES_PROPRES.includes(metier) ? new URL(`${metier}/`, u).href : u.href;
}
export const accesDe = (metier) => (PAGES_PROPRES.includes(metier) ? 'page propre' : 'page générale');

/** Adresse du catalogue publié (même chemin que la page : /solutions/devis-vocal/catalogues/<metier>.json). */
export function adresseCatalogue(base, metier) {
  return new URL(`/solutions/devis-vocal/catalogues/${metier}.json`, baseDesPages(base)).href;
}

/** Lit dans le HTML de la page les trois repères attendus. `api` = contenu de <meta name="demo-api"> (ou ''). */
export function reperesPage(html) {
  const t = typeof html === 'string' ? html : '';
  const meta = [...t.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((m) => /\bname\s*=\s*["']demo-api["']/i.test(m));
  const api = meta ? ((meta.match(/\bcontent\s*=\s*"([^"]*)"/i) || meta.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1] || '').trim() : '';
  return {
    demoChat: /\bid\s*=\s*["']demo-chat["']/i.test(t),
    turnstile: /\bid\s*=\s*["']turnstile["']/i.test(t),
    api,
  };
}

/** Verdict de la page : 200 + les trois repères ; l'adresse de l'API doit être une adresse https. */
export function verifierPage(statut, html) {
  if (statut !== 200) return { ok: false, cause: 'page_http' };
  const r = reperesPage(html);
  let apiOk = false;
  try { apiOk = new URL(r.api).protocol === 'https:'; } catch { apiOk = false; }
  if (!r.demoChat || !r.turnstile || !apiOk) return { ok: false, cause: 'page_changee', api: apiOk ? r.api : '' };
  return { ok: true, api: r.api };
}

/** Adresse de santé : même construction que la page (API + '/api/health'). */
export const adresseSante = (api) => `${String(api).replace(/\/+$/, '')}/api/health`;

/** Verdict de la santé : 200, `n8nConnected: true` ET une clé anti-robot non vide (sinon l'anti-robot est débranché). */
export function verifierSante(statut, json) {
  if (statut !== 200 || !json || typeof json !== 'object') return { ok: false, cause: 'sante_http' };
  if (json.n8nConnected !== true) return { ok: false, cause: 'n8n_deconnecte' };
  if (typeof json.turnstileSitekey !== 'string' || !json.turnstileSitekey.trim()) return { ok: false, cause: 'antirobot_absent' };
  return { ok: true };
}

/** Verdict du catalogue : JSON valide avec au moins 2 articles composés (nom et unité). */
export function verifierCatalogue(statut, json) {
  const a = json?.articles_composes;
  const bon = (x) => x && typeof x.nom === 'string' && x.nom.trim() && typeof x.unite === 'string';
  if (statut !== 200 || !Array.isArray(a) || a.length < 2 || !bon(a[0]) || !bon(a[1])) return { ok: false, cause: 'catalogue_invalide' };
  return { ok: true, nombre: a.length };
}

// Copie du message d'exemple de la page (source/script.js, defaultQty, isArea, exampleFor).
const quantiteParDefaut = (u) => ({ 'm²': 12, m2: 12, ml: 8, 'm³': 3 }[u] || 1);
const estSurface = (u) => u === 'm²' || u === 'm2';
export const exemplePour = (c) => `Ajoute « ${c.nom} » pour ${estSurface(c.unite)
  ? 'une surface de 4 m par 3 m'
  : `${quantiteParDefaut(c.unite)} ${c.unite === 'u' ? (quantiteParDefaut(c.unite) > 1 ? 'unités' : 'unité') : c.unite}`}.`;

/** Montant écrit à la française (« 1 234,56 », « 656.10 ») → nombre, ou null. */
export function lireMontant(texte) {
  if (typeof texte !== 'string') return null;
  let t = texte.replace(/[\s  ]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const virgule = t.lastIndexOf(','), point = t.lastIndexOf('.');
  const sep = Math.max(virgule, point);
  if (sep >= 0 && t.length - sep - 1 <= 2) t = `${t.slice(0, sep).replace(/[.,]/g, '')}.${t.slice(sep + 1)}`;
  else t = t.replace(/[.,]/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Le DERNIER « total … € HT » écrit dans la réponse de l'assistant, ou null. */
export function totalDansReponse(texte) {
  if (typeof texte !== 'string') return null;
  const re = /total[^€\d]{0,80}?(\d[\d\s  .,]*?)\s*€\s*HT/gi;
  let dernier = null;
  for (const m of texte.matchAll(re)) dernier = lireMontant(m[1]);
  return dernier;
}

const centimes = (n) => Math.round(Number(n) * 100);
const ressembleACredit = (t) => typeof t === 'string' && /\b402\b|insufficient|cr[ée]dit|quota/i.test(t);

/**
 * Verdict d'une réponse normalisée { reply, quote, draft } après le message n (1 ou 2).
 * Rend { ok, cause?, lignes, total, totalDit, comparaison: 'reponse' | 'somme' | 'aucune', totalAbsentDuDevis }.
 * Total du devis absent : la somme des lignes le remplace, et c'est dit (totalAbsentDuDevis). Si l'assistant ne dit pas non plus de total,
 * rien ne peut être comparé : « total non vérifiable », jamais un ✓.
 */
export function verifierReponse(n, reponse) {
  const lignes = Array.isArray(reponse?.quote?.lines) ? reponse.quote.lines : [];
  const res = { lignes: lignes.length, total: null, totalDit: null, comparaison: 'reponse', totalAbsentDuDevis: false };
  if (lignes.length < n) return { ...res, ok: false, cause: ressembleACredit(reponse?.reply) ? 'credit' : 'devis_vide' };
  if (lignes.length > n) return { ...res, ok: false, cause: 'nombre_lignes' };
  const somme = lignes.reduce((s, l) => s + (Number(l?.total_ht) || 0), 0);
  const brut = reponse.quote.total_ht;
  const present = brut !== null && brut !== undefined && brut !== '' && Number.isFinite(Number(brut));
  const total = present ? Number(brut) : somme;
  res.total = total;
  res.totalAbsentDuDevis = !present;
  const dit = totalDansReponse(reponse.reply);
  if (dit === null && !present) return { ...res, comparaison: 'aucune', ok: false, cause: 'total_non_verifiable' };
  if (dit === null) {
    res.comparaison = 'somme';
    res.totalDit = somme;
    return centimes(total) === centimes(somme) ? { ...res, ok: true } : { ...res, ok: false, cause: 'total_faux' };
  }
  res.totalDit = dit;
  return centimes(total) === centimes(dit) ? { ...res, ok: true } : { ...res, ok: false, cause: 'total_faux' };
}

/** L'e-mail préparé : présent, avec un objet et un corps non vides. */
export function verifierBrouillon(draft) {
  const objet = draft?.subject ?? draft?.objet;
  const corps = draft?.body ?? draft?.corps;
  const ok = typeof objet === 'string' && objet.trim() !== '' && typeof corps === 'string' && corps.trim() !== '';
  return ok ? { ok: true } : { ok: false, cause: 'brouillon_absent' };
}

/** Cause d'une panne d'appel n8n (détails d'une ErreurRobot E_N8N). */
export function causeN8n(details = {}) {
  if (details.cause === 'credit') return 'credit';
  if (details.cause === 'reseau') return 'reseau';
  return 'n8n_panne'; // délai dépassé, code HTTP (502, 504…), réponse illisible
}

// Tableau « Si ça casse » de la skill du Mac, adapté au contrôle sans navigateur. `lien` = clé du secret facultatif OS_DEMO_VOCAL_LIENS.
export const PISTES = Object.freeze({
  page_http: { casse: 'La page publique de la démo ne s\'affiche pas.', piste: 'Page du site dépubliée ou site en panne.', action: 'Ouvrir la page de la démo dans un navigateur, puis en parler à Claude.', lien: 'site' },
  page_changee: { casse: 'La page publique de la démo a changé (repères introuvables).', piste: 'Page modifiée : ce n\'est pas forcément une panne de la démo, le robot est peut-être à mettre à jour.', action: 'En parler à Claude.', lien: 'site' },
  sante_http: { casse: 'Le serveur public de la démo ne répond pas (pas de réponse, 503 ou autre erreur).', piste: 'Serveur Cloud Run éteint ou fermé.', action: 'Regarder le service de la démo dans Cloud Run.', lien: 'cloud_run' },
  n8n_deconnecte: { casse: 'Le serveur public dit que l\'assistant n\'est pas branché.', piste: 'Réglage du serveur Cloud Run perdu (adresse n8n).', action: 'Regarder le service de la démo dans Cloud Run.', lien: 'cloud_run' },
  antirobot_absent: { casse: 'Le serveur public ne demande plus la case anti-robot.', piste: 'Clé anti-robot (Turnstile) du serveur Cloud Run perdue : la démo est ouverte aux robots.', action: 'Regarder le service de la démo dans Cloud Run.', lien: 'cloud_run' },
  catalogue_invalide: { casse: 'Le catalogue du métier ne se charge pas ou est incomplet.', piste: 'Fichier du catalogue absent ou abîmé sur le site.', action: 'En parler à Claude.', lien: 'site' },
  n8n_panne: { casse: 'L\'assistant ne répond pas (erreur 502, 504, délai dépassé ou réponse vide).', piste: 'n8n en panne ou workflow dépublié.', action: 'Ouvrir n8n, le workflow de la démo, onglet Exécutions.', lien: 'n8n' },
  credit: { casse: 'L\'assistant parle de crédit ou de quota (402, insufficient).', piste: 'Crédit OpenRouter de la démo épuisé (plafond 2 € par jour).', action: 'Regarder l\'activité OpenRouter.', lien: 'openrouter' },
  devis_vide: { casse: 'Réponse polie mais aucune ligne, ou une question au lieu de la ligne.', piste: 'Le modèle n\'appelle plus l\'outil de calcul (modèle changé chez OpenRouter, consigne modifiée).', action: 'Regarder l\'exécution dans n8n.', lien: 'n8n' },
  nombre_lignes: { casse: 'Le devis n\'a pas le bon nombre de lignes.', piste: 'Le workflow ne garde plus la conversation entre deux messages, ou le modèle a ajouté une ligne de trop.', action: 'Regarder l\'exécution dans n8n.', lien: 'n8n' },
  total_non_verifiable: { casse: 'Le total n\'a pas pu être vérifié : le devis n\'a pas de total et l\'assistant n\'en dit aucun.', piste: 'La réponse du workflow a changé de forme (total du devis absent).', action: 'Regarder l\'exécution dans n8n.', lien: 'n8n' },
  total_faux: { casse: 'Le total du devis n\'est pas celui que dit l\'assistant.', piste: 'Calcul ou affichage faux.', action: 'En parler à Claude.', lien: null },
  brouillon_absent: { casse: 'L\'e-mail préparé n\'est pas dans la réponse de l\'assistant.', piste: 'Le workflow ne prépare plus l\'e-mail (brouillon absent de sa réponse).', action: 'Regarder l\'exécution dans n8n.', lien: 'n8n' },
  reseau: { casse: 'Le robot n\'a pas pu joindre n8n (coupure réseau, même après une nouvelle tentative).', piste: 'Coupure réseau passagère entre GitHub et n8n.', action: 'Rien à faire si le prochain passage est bon.', lien: null },
  secrets: { casse: 'Le robot n\'a pas pu lire ses secrets chez Google.', piste: 'Droits du robot ou secret manquant chez Google : la démo n\'est pas forcément en panne.', action: 'En parler à Claude.', lien: null },
  reglage: { casse: 'Un réglage du robot manque (secret ou variable GitHub).', piste: 'Robot pas encore configuré : la démo n\'est pas forcément en panne.', action: 'En parler à Claude.', lien: null },
  inattendu: { casse: 'Erreur inattendue du robot.', piste: 'Problème du robot lui-même : la démo n\'est pas forcément en panne.', action: 'En parler à Claude.', lien: null },
});

/** Piste de la première étape en échec (null si tout va bien). */
export function piste(etapes) {
  const etape = etapes.find((x) => x.fait && !x.ok);
  if (!etape) return null;
  return { cause: etape.cause, ...(PISTES[etape.cause] || PISTES.inattendu) };
}

/** OK seulement si toutes les étapes prévues sont faites et bonnes. */
export const verdict = (etapes) => (etapes.length > 0 && etapes.every((e) => e.fait && e.ok) ? 'OK' : 'PROBLÈME');
