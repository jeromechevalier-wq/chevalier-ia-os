// Devis 0.2.0, fiche article (PR 3b-2, 28/11/2026) : règles PURES de la fenêtre « Ajouter un article » / « Modifier l'article », sans DOM ni Firebase,
// testées seules (tests/devisbase-ecriture.test.js, tests/devisbase-ouvrages.test.js). Le serveur (fonction devisBase) reste la seule porte : il valide, déduit le type
// de la famille et calcule le prix de vente (celui d'un ouvrage compris, PR 3c-2) qu'il range. Ici : la forme exacte de ce qui part (création, `patch` des seuls champs changés), les champs cachés selon
// le type, les unités telles que le serveur les rend (m2 → « m² » à l'affichage seulement), le chemin des familles proposées, et l'APERÇU du prix de vente
// pendant la saisie. Décision prise seul (nuit) : l'aperçu appelle prixVenteArticle de Devis 0.1.0, le MÊME fichier que le serveur importe (copie partagée
// functions/partage/devis-ouvrages.js) : aucune règle recopiée ; le prix affiché dans la liste reste celui que le service rend.
// Imports permis depuis Devis 0.1.0 (fichiers purs) : ouvrages.js, articles.js, familles.js. À déplacer dans un dossier commun quand Devis 0.1.0 sera retiré.
import { prixVenteArticle } from '../devis/ouvrages.js';
import { lireNombre, LIMITES } from '../devis/articles.js';
import { cheminFamille } from '../devis/familles.js';
import { TYPE_COMPOSE } from './types-base.js';
import { normaliserNom, surligner } from '../crm/logique.js';
import { euros, pourcent, nombreOuNull, correspond } from './logique.js';
import { LIBELLES_UNITE_DEVIS } from '../../os/unites-libelles.js';

export { LIMITES };
export { MESSAGE_DESACTIVER } from '../devis/articles.js';

export const MESSAGE_UNITES = 'Les unités ne se chargent pas.';
export const MESSAGE_ARTICLE_DISPARU = 'Cet article n’existe plus.';
export const MESSAGE_CONFLIT_AIDE = 'Recharger reprend les valeurs enregistrées et efface ta saisie.';
export const MESSAGE_ECHEC_DESACTIVER = 'L’article n’a pas pu être désactivé.';
export const AIDE_MARGE = 'Vide : 20 %';
/** Aide sous le champ Marge (A50-E1) : la marge par défaut des réglages de l'espace (« Vide : 25 % »), « calcul comptable » quand c'est le mode réglé. Sans réglages : AIDE_MARGE. */
export function aideMarge(reglages) {
  const m = typeof reglages?.marge === 'number' && Number.isFinite(reglages.marge) ? reglages.marge : 20;
  return `Vide : ${pourcent(m)}${reglages?.modeMarge === 'marge_vente' ? ' (calcul comptable)' : ''}`;
}
/** Conflit du bloc Composants : le texte du serveur (MESSAGES_CONFLIT.articles_vente.conflit de devis-base.js ; un test vérifie l'égalité), montré si la réponse n'en porte pas. */
export const MESSAGE_CONFLIT_ARTICLE = 'Cet article a été modifié entre-temps : recharge-le.';

/** Les champs de la fiche, dans l'ordre de l'écran (celui de Devis 0.1.0). Jamais `type` : il se déduit de la famille, côté serveur. */
export const CHAMPS_FICHE = Object.freeze(['libelle', 'familleId', 'unite', 'prixAchat', 'marge', 'code', 'tauxTva', 'reference', 'marque', 'urlSource']);
/** Champs repliés sous « Plus… ». */
export const CHAMPS_RARES = Object.freeze(['reference', 'marque', 'urlSource']);
const NOMBRES = new Set(['prixAchat', 'marge', 'tauxTva']);

// ---------------------------------------------------------------- unités (valeurs du serveur, telles quelles)

/**
 * Décision prise seul (nuit) : seules exceptions d'affichage, m2 → « m² » et m3 → « m³ » (et, depuis C2, boite → « boîte ») ; la valeur envoyée reste celle du serveur.
 * Les mots viennent de la table unique des unités (js/os/unites-libelles.js, C2).
 */
export const LIBELLES_UNITE = LIBELLES_UNITE_DEVIS;
export const libelleUnite = (u) => LIBELLES_UNITE[u] ?? String(u ?? '');
/** Unités rendues par lister_unites : seulement des textes non vides, sans doublon, dans l'ordre reçu. */
export const unitesValides = (liste) => [...new Set((Array.isArray(liste) ? liste : []).filter((u) => typeof u === 'string' && u.trim()))];
/** Unité proposée à la création : `u` s'il est dans la liste, sinon la première. */
export const uniteParDefaut = (unites) => (unites.includes('u') ? 'u' : (unites[0] ?? ''));
/** Valeurs du menu : la liste du serveur, plus l'unité actuelle de l'article si elle n'y est pas (jamais perdue en silence). */
export const optionsUnite = (unites, actuelle = '') => (actuelle && !unites.includes(actuelle) ? [...unites, actuelle] : [...unites]);

// ---------------------------------------------------------------- familles et type

/** Type d'une famille (celui de sa famille de premier niveau) ; null si aucune ou non classée. `familles` = familles préparées (preparerFamille). */
export function typeFamille(familles, id) {
  if (!id) return null;
  const liste = familles ?? [];
  const f = liste.find((x) => x.id === id);
  if (!f) return null;
  const haut = f.parentId ? liste.find((x) => x.id === f.parentId) ?? f : f;
  return haut.type || null;
}

/** Type qui commande l'écran : celui de la famille choisie ; sans famille typée, le type lu de l'article (le serveur garde l'ancien type quand on retire la famille). */
export const typeEffectif = (familles, familleId, typeLu = '') => typeFamille(familles, familleId) || typeLu || null;
/** Unité et prix d'achat cachés pour une ligne de texte. */
export const sansPrixNiUnite = (type) => type === 'texte';
/**
 * Ouvrage (PR 3c-2) : prix d'achat et marge cachés (son prix vient de ses composants, chacun avec sa marge : décision prise seul, la marge enregistrée n'est pas effacée).
 * Un article déjà ouvrage garde cet affichage même si l'on choisit une autre famille (le serveur refuse le changement de type : aucun champ ne réapparaît).
 */
export const estCompose = (type) => type === TYPE_COMPOSE;
export const typeAffiche = (typeChoisi, typeLu = '') => (typeLu === TYPE_COMPOSE ? TYPE_COMPOSE : typeChoisi);
export const AIDE_COMPOSANTS_APRES = 'Tu ajouteras ses composants juste après l’enregistrement.';
/**
 * Relecture Fable (PR 3c-2) : un article DÉJÀ ENREGISTRÉ, pas encore ouvrage, qui passe dans une famille de type ouvrage. Le passage ne se défait pas
 * (un ouvrage reste un ouvrage) et efface le prix d'achat : la phrase le dit sous Famille, et la même phrase est confirmée à Enregistrer. '' sinon.
 */
export function avertissementOuvrage(lu, type) {
  if (!lu || lu.type === TYPE_COMPOSE || type !== TYPE_COMPOSE) return '';
  const achat = nombreOuNull(lu.prixAchat);
  return achat === null
    ? 'Cet article devient un ouvrage : il ne pourra plus redevenir un article simple.'
    : `Cet article devient un ouvrage : son prix d’achat (${euros(achat)}) sera effacé, et il ne pourra plus redevenir un article simple.`;
}
export const TITRE_TRANSFORMER = 'Transformer en ouvrage ?';
export const LIBELLE_TRANSFORMER = 'Transformer en ouvrage';

/** Chemin affiché d'une famille dans le champ : « Parent › Sous-famille », « (désactivée) » si elle l'est. */
export function libelleFamille(familles, id) {
  const f = (familles ?? []).find((x) => x.id === id);
  if (!f) return '';
  const chemin = cheminFamille(familles, id);
  return f.actif === false ? `${chemin} (désactivée)` : chemin;
}

/**
 * Familles proposées pour une saisie : `[{ titre, resultats: [{ id, libelle, segments }] }]`, un groupe par famille de premier niveau.
 * Familles ACTIVES seulement, plus la famille actuelle de l'article même désactivée (« (désactivée) »).
 */
export function groupesFamilles(familles, saisie = '', actuelle = '') {
  const liste = familles ?? [];
  const mots = normaliserNom(saisie).split(' ').filter(Boolean);
  const garde = (f) => f.actif !== false || f.id === actuelle;
  const groupes = [];
  for (const haut of liste.filter((f) => !f.parentId)) {
    // Une famille désactivée n'est plus proposée, ni ses sous-familles (comme Devis 0.1.0) ; seule exception : la famille actuelle de l'article.
    const enfants = liste.filter((e) => e.parentId === haut.id && (haut.actif !== false ? garde(e) : e.id === actuelle));
    const membres = [...(garde(haut) ? [haut] : []), ...enfants];
    const resultats = membres.map((f) => ({ id: f.id, libelle: libelleFamille(liste, f.id) }))
      .filter((r) => { const n = normaliserNom(r.libelle); return mots.every((m) => n.includes(m)); })
      .map((r) => ({ ...r, segments: mots.length ? surligner(r.libelle, saisie) : null }));
    if (resultats.length) groupes.push({ titre: haut.nom, resultats });
  }
  return groupes;
}

// ---------------------------------------------------------------- ce qui part au serveur

const texte = (v) => (typeof v === 'string' ? v : (v === null || v === undefined ? '' : String(v)));
const net = (v) => texte(v).replace(/[\s  ]+/g, ' ').trim();

/** Champs cachés pour un type (leurs refus vont dans la zone générale). */
export const champsCaches = (type) => CHAMPS_FICHE.filter((c) => !champsVisibles(type).includes(c));
/** Champs visibles pour un type : tous, sauf unité et prix d'achat d'une ligne de texte, prix d'achat et marge d'un ouvrage. */
export const champsVisibles = (type) => CHAMPS_FICHE.filter((c) => !(sansPrixNiUnite(type) && (c === 'unite' || c === 'prixAchat')) && !(estCompose(type) && (c === 'prixAchat' || c === 'marge')));

/**
 * Création : `article` envoyé à creer_article. Toutes les clés visibles (vides en ''), textes tels que tapés (le serveur les lit, « 12,50 » compris).
 * Jamais `type` ; ligne de texte : ni `unite` ni `prixAchat`.
 */
export function articleACreer(saisie, type) {
  return Object.fromEntries(champsVisibles(type).map((c) => [c, texte(saisie?.[c])]));
}

/** Même valeur, au même format : nombres par leur valeur (vide et null = rien), textes après nettoyage des espaces (null et '' = rien). */
function pareil(champ, saisi, lu) {
  if (NOMBRES.has(champ)) {
    const s = net(saisi);
    const a = s ? lireNombre(s) : null;
    if (s && a === null) return false; // illisible : il part, le serveur dira pourquoi
    return a === nombreOuNull(lu);
  }
  return net(saisi) === net(lu);
}

/**
 * Modification : `patch` = seulement les champs VISIBLES qui ont changé par rapport à l'article lu (lire_article). Jamais `type`, jamais un champ caché.
 * Un article sans unité rangé dans une famille non texte : le menu montre une unité, qui diffère du vide lu, donc `unite` part.
 */
export function patchArticle(saisie, lu, type) {
  const patch = {};
  for (const c of champsVisibles(type)) if (!pareil(c, saisie?.[c], lu?.[c])) patch[c] = texte(saisie?.[c]);
  return patch;
}

// ---------------------------------------------------------------- aperçu du prix de vente

/**
 * « 120,00 € » pendant la saisie (marge vide = marge par défaut des réglages de l'espace, sinon 20 % ; mode de calcul des réglages, sinon majoration : A50-E1) ; « — » si le prix d'achat est vide ou illisible, ou pour un texte ou un ouvrage.
 * En modification (`lu` = article lu) : prix forcé → le prix rendu par le serveur suivi de « (prix fixé) », qui ne suit pas la saisie ;
 * prix d'achat et marge inchangés → le prix rendu par le serveur (jamais un recalcul qui pourrait le contredire). Relecture Fable de la PR 791.
 */
export function apercuPrixVente(prixAchat, marge, type, lu = null, reglages = null) {
  if (type === 'texte' || type === TYPE_COMPOSE) return '—';
  if (lu) {
    const force = nombreOuNull(lu.prixVenteForce);
    if (force !== null) return `${euros(nombreOuNull(lu.prixVente) ?? force)} (prix fixé)`;
    const serveur = nombreOuNull(lu.prixVente);
    if (serveur !== null && pareil('prixAchat', prixAchat, lu.prixAchat) && pareil('marge', marge, lu.marge)) return euros(serveur);
  }
  const achat = net(prixAchat) ? lireNombre(net(prixAchat)) : null;
  if (achat === null || achat < 0) return '—';
  const m = net(marge) ? lireNombre(net(marge)) : null;
  if (net(marge) && m === null) return '—';
  const p = prixVenteArticle({ prixAchat: achat, ...(m === null ? {} : { marge: m }) }, reglages);
  return typeof p === 'number' && Number.isFinite(p) ? euros(p) : '—';
}

// ---------------------------------------------------------------- refus du serveur

/** Champ de l'écran où montrer une clé d'erreur ; null = zone générale. `type` se montre sous la famille. */
export const champDeErreur = (cle) => (cle === 'type' ? 'familleId' : (CHAMPS_FICHE.includes(cle) ? cle : null));

/**
 * Refus `{ erreurs }` → { parChamp: { champ: message }, general: [messages], premier: champ ou null, rares: vrai si « Plus… » doit se déplier }.
 * Les messages sont ceux du serveur, tels quels. Champs cachés (`caches`) : leur message va dans la zone générale.
 */
export function repartirErreurs(erreurs, caches = []) {
  const e = erreurs && typeof erreurs === 'object' ? erreurs : {};
  const parChamp = {};
  const general = [];
  for (const [cle, m] of Object.entries(e)) {
    if (typeof m !== 'string' || !m.trim()) continue;
    const c = champDeErreur(cle);
    if (c && !caches.includes(c)) parChamp[c] = parChamp[c] ? `${parChamp[c]} ${m}` : m;
    else general.push(m);
  }
  const premier = CHAMPS_FICHE.find((c) => c in parChamp) ?? null;
  return { parChamp, general, premier, rares: CHAMPS_RARES.some((c) => c in parChamp) };
}

// ---------------------------------------------------------------- bloc « Composants de l'ouvrage » (PR 3c-2) : affichage seulement, aucun calcul de prix

export const MAX_RESULTATS_COMPOSANTS = 8;
export const MESSAGE_AUCUN_COMPOSANT_TROUVE = 'Aucun article actif ne correspond (un ouvrage ne peut pas en contenir un autre).';
export const MESSAGE_COMPOSANTS_VIDE = 'Aucun composant. Cherche un article ci-dessus : l’ouvrage se calcule avec ce que tu ajoutes.';
export const NOTE_COMPOSANTS = 'Les composants s’enregistrent tout de suite. Les autres champs, avec Enregistrer.';
export const MESSAGE_ECHEC_RETRAIT = 'Le composant n’a pas pu être retiré.';
export const INFOBULLE_DEBOURSE = 'Déboursé sec : la somme des coûts des composants';

/**
 * Articles proposés par la recherche « Chercher un article à ajouter » (confort d'affichage : le service refait tous les contrôles) : actifs, ni ouvrage ni texte,
 * pas l'ouvrage lui-même, pas déjà présents ; même recherche que la liste (libellé, code, référence, marque, sans accents) ; 8 au plus. Saisie vide : aucun.
 */
export function resultatsComposants(articles, saisie, articleComposeId, presents = []) {
  if (!net(saisie)) return [];
  const pris = new Set(presents);
  return (articles ?? []).filter((a) => a && a.actif !== false && a.type !== TYPE_COMPOSE && a.type !== 'texte' && a.id !== articleComposeId && !pris.has(a.id) && correspond(a, saisie))
    .slice(0, MAX_RESULTATS_COMPOSANTS);
}
/** Texte d'un résultat : « unité · prix de vente HT » (le prix rendu par le service). */
export const detailResultat = (a) => [libelleUnite(a.unite), euros(nombreOuNull(a.prixVente))].filter(Boolean).join(' · ');

/** Vrai si la saisie vaut la quantité enregistrée (« 2 » et « 2,000 » sont pareils) : alors rien ne part. Une saisie illisible n'est jamais pareille. */
export function memeQuantite(saisie, quantite) {
  const n = lireNombre(net(saisie));
  return n !== null && nombreOuNull(quantite) !== null && Math.abs(n - nombreOuNull(quantite)) < 1e-9;
}
/** Quantité affichée dans le champ : virgule française, 3 décimales au plus, sans zéros inutiles. */
export const texteQuantite = (q) => { const n = nombreOuNull(q); return n === null ? '' : String(Math.round(n * 1000) / 1000).replace('.', ','); };
/** Mention en rouge après le nom d'un composant : « (article désactivé) », « (article introuvable) » (libellé absent), sinon rien (l'alerte suffit). */
export const mentionComposant = (c) => (!c?.libelle ? '(article introuvable)' : (c.actif === false ? '(article désactivé)' : ''));
/** Résumé du bloc, dans l'ordre et avec les mots de Devis 0.1.0 : [clé, libellé, texte] ; « — » si la valeur manque. */
export function lignesResume(calcul) {
  const c = calcul ?? {};
  return [
    ['prix-vente', 'Prix de vente HT', euros(nombreOuNull(c.prixVente))],
    ['debours', 'Déboursé sec HT', euros(nombreOuNull(c.prixAchat))],
    ['marge', 'Marge brute HT', euros(nombreOuNull(c.margeBrute))],
    ['taux', 'Taux de marge', pourcent(nombreOuNull(c.tauxMarge))],
  ];
}

/** Nombre lu → texte du champ (virgule française) ; prix à 2 décimales ; vide si absent. */
export const enTexte = (n, decimales = null) => (typeof n === 'number' && Number.isFinite(n) ? (decimales === null ? String(n) : n.toFixed(decimales)).replace('.', ',') : '');
