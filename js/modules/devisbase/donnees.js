// Devis 0.2.0 (PR 3a, 28/11/2026 ; écritures des familles en PR 3b-1 ; fiche article en PR 3b-2) : le SEUL fichier du module qui parle au réseau.
//  - le catalogue se lit ET s'écrit par la fonction appelable `devisBase` (PR 2 : le serveur contrôle le compte, le module allumé et l'accès à la base) ; seules les actions
//    de la liste figée ACTIONS_APPELEES partent (une action hors liste lève une erreur AVANT l'appel ; aucune suppression n'existe). Chaque fonction rend la réponse
//    `{ ok, ... }` du service telle quelle ; une panne (HttpsError) remonte et se classe avec classerErreurAppel (logique.js) ;
//  - le signal devisbase_signaux/<espace> (écrit par le serveur seul, règle Firestore dédiée) se suit en direct : l'écran relit tout quand il change ;
//  - `espace` = la mention `espace_base` du badge de la session (js/os/acces-base.js ; en mode émulateurs, le crochet de test la fournit). Pas de mention : pas de direct.
import { doc, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
import { app, db } from '../../os/firebase.js';
import { cheminCollection } from '../../os/chemins.js';
import { obtenirBadge } from '../../os/acces-base.js';
import { chargerCatalogue } from './logique.js';

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/** Les seules actions que l'écran envoie (verrou C11 remplacé en PR 3b-1 : lectures de 3a + écritures des familles ; PR 3b-2 : la fiche article et les unités ;
 *  PR 5-2 : les prix d'achat réels, c'est-à-dire les liens vers les articles internes des Achats, et leur export ; PR 3c-2 : les ouvrages). */
export const ACTIONS_APPELEES = Object.freeze([
  'lister_articles', 'lister_familles',
  'creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart',
  'lire_article', 'lister_unites', 'creer_article', 'modifier_article', 'activer_article',
  'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant',
  'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens',
  'lire_journal_catalogue', // limite 9 : l'écran Journal (lecture seule ; restaurer_article n'a pas de bouton, on le demande à l'assistant)
]);

// Réglages de marge de l'espace (A50-E1) tels que le service les rend avec lister_articles et lire_article ({ marge, modeMarge }) : la fiche s'en sert pour l'aperçu
// du prix pendant la saisie. Le serveur reste la seule source (il lit devis_parametres/reglages) ; avant la première lecture : null (aperçu à 20 % en majoration).
let derniersReglagesMarge = null;
export const reglagesMarge = () => derniersReglagesMarge;

/** Un appel à devisBase : seules les actions d'ACTIONS_APPELEES partent. Rend les données de la réponse. */
export async function appeler(demande) {
  if (!ACTIONS_APPELEES.includes(demande?.action)) throw new Error('Action refusée par l\'écran.');
  const data = (await httpsCallable(getFunctions(app, 'europe-west9'), 'devisBase')(demande)).data;
  if (data?.reglagesMarge && typeof data.reglagesMarge === 'object') derniersReglagesMarge = data.reglagesMarge;
  return data;
}

/** Tout le catalogue : { familles, articles, incomplet } (logique.js, chargerCatalogue). */
export const chargerTout = () => chargerCatalogue(appeler);

// ———————————————————— familles (Réglages > Devis 0.2.0 > « Familles d'articles »)

export const listerFamilles = () => appeler({ action: 'lister_familles' });
/** Nouvelle famille : `parentId` pour une sous-famille (jamais de type), `type` pour une famille de premier niveau (facultatif). */
export const creerFamille = ({ nom, parentId = '', type = '' }) => appeler({ action: 'creer_famille', nom, ...(parentId ? { parentId } : {}), ...(!parentId && type ? { type } : {}) });
export const renommerFamille = (id, nom, attendu) => appeler({ action: 'renommer_famille', id, nom, attendu });
export const activerFamille = (id, actif, attendu) => appeler({ action: 'activer_famille', id, actif, attendu });
export const poserFamillesDepart = () => appeler({ action: 'poser_familles_depart' });

// ———————————————————— articles (fiche « Ajouter un article » / « Modifier l'article », PR 3b-2)

/** Un article frais (valeurs et `modifieLe`, qui sert d'« attendu »). */
export const lireArticle = (id) => appeler({ action: 'lire_article', id });
/** La liste fermée des unités (la seule source du menu Unité). */
export const listerUnites = () => appeler({ action: 'lister_unites' });
/** `article` = les champs de la fiche (fiche-logique.js, articleACreer) : jamais `type`, `prixVenteForce`, `composants` ni `actif`. */
export const creerArticle = (article) => appeler({ action: 'creer_article', article });
/** `patch` = seulement les champs changés (fiche-logique.js, patchArticle) ; `attendu` = le `modifieLe` lu. */
export const modifierArticle = (id, patch, attendu) => appeler({ action: 'modifier_article', id, patch, attendu });
/** Désactiver (`actif: false`) ou réactiver un article. */
export const activerArticle = (id, actif, attendu) => appeler({ action: 'activer_article', id, actif, attendu });

// ———————————————————— ouvrages (bloc « Composants de l'ouvrage » de la fiche, PR 3c-2) : chaque réponse a la forme de lire_ouvrage
// ({ ok, article, composants, calcul }) ; `article.modifieLe` est l'« attendu » du geste suivant. Le prix est calculé par le service, jamais ici.

export const lireOuvrage = (id) => appeler({ action: 'lire_ouvrage', id });
/** `composantId` = l'id de l'ARTICLE composant ; `quantite` telle que tapée (« 2,5 » compris). */
export const ajouterComposant = (articleComposeId, composantId, quantite, attendu) => appeler({ action: 'ajouter_composant', articleComposeId, composantId, quantite, attendu });
export const modifierComposant = (articleComposeId, composantId, quantite, attendu) => appeler({ action: 'modifier_composant', articleComposeId, composantId, quantite, attendu });
export const retirerComposant = (articleComposeId, composantId, attendu) => appeler({ action: 'retirer_composant', articleComposeId, composantId, attendu });

// ———————————————————— prix d'achat réels (bloc « Prix d'achat réels » de la fiche, PR 5-2). Le service calcule tout (prix, écart, alerte) : l'écran affiche.

/** Articles internes ACTIFS des Achats dont le nom contient `recherche` (20 au plus) : { references: [{ id, nom, uniteReference }] }. */
export const listerReferences = (recherche) => appeler({ action: 'lister_references', recherche });
/** Prix réel d'un article : { article, liens, resume, lignes } (forme rendue aussi par les trois gestes ci-dessous). */
export const lirePrixReel = (id) => appeler({ action: 'lire_prix_reel', id });
/** Lier un article interne ; `quantite` = texte de la saisie (« 25 », « 1,44 ») ; `attendu` = le `modifieLe` de la fiche. */
export const lierReference = (articleId, referenceId, quantite, attendu) => appeler({ action: 'lier_reference', articleId, referenceId, quantite, attendu });
export const modifierLien = (articleId, referenceId, quantite, attendu) => appeler({ action: 'modifier_lien', articleId, referenceId, quantite, attendu });
export const delierReference = (articleId, referenceId, attendu) => appeler({ action: 'delier_reference', articleId, referenceId, attendu });
/** Une page des liens actifs, pour l'export (sans aucun identifiant) : { liens, total }. */
export const listerLiens = (limite, decalage) => appeler({ action: 'lister_liens', limite, decalage });

/** Nom de l'espace de la base d'après le badge (`forcer` : badge neuf, bouton « Revérifier ») ; null s'il manque ou n'a pas la forme d'un nom de document. */
export async function espaceDuBadge(forcer = false) {
  try {
    const { claims } = await obtenirBadge(forcer);
    const espace = claims?.espace_base;
    return typeof espace === 'string' && SEGMENT.test(espace) ? espace : null;
  } catch {
    return null;
  }
}

/** Suit le document du signal ; `surChangement()` à chaque instantané (le contenu n'est pas transmis), `surErreur()` en cas d'échec. Rend la fonction d'arrêt. */
export function ecouterSignal(espace, surChangement, surErreur) {
  return onSnapshot(doc(db, cheminCollection('', 'devisbase_signaux'), espace), () => surChangement(), () => surErreur());
}
