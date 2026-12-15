// PERF1 · P1 (15/12/2026) : « revenir à un onglet = affichage immédiat ». Code commun des écrans des Achats (jamais de donnée ici : chaque module crée SA mémoire,
// dans son propre fichier `memoire.js`, et la vide à l'arrêt du module : déconnexion, changement d'espace).
// Un écran quitté est détruit (onglets à deux niveaux) ; sa mémoire garde le dernier état LU de ses données (l'« instantané »), rangé sous une clé = la base visée
// (`client.cleBase()`, adresse et espace, jamais de secret) + la page. Au retour, l'écran l'affiche tout de suite (aucun rond de chargement), puis relit en arrière-plan
// et ne redessine que si quelque chose a changé ; une relecture ratée garde le dernier état, avec la phrase « Données de HH:MM, relecture impossible ».
// Toute écriture (signal de js/os/supabase.js : action de la porte, geste vers n8n) vide TOUTES les mémoires abonnées : un écran rouvert après une écriture relit ses
// données comme avant (jamais l'ancien état montré pour rien). Les écritures venues d'ailleurs (autre personne, n8n, assistant) sont rattrapées par la relecture d'arrière-plan.
import { surEcritureFaite } from '../../os/supabase.js';

/** Au plus ce nombre d'instantanés par module (les plus anciens sont oubliés) : quelques onglets ouverts, jamais toute l'histoire de la session. */
export const INSTANTANES_MAX = 12;

/** Relecture Fable (PR 1158) : chaque mémoire compte ses vidages par écriture (son « époque »). Un écran note l'époque au départ de sa lecture et `garder`
 *  refuse de ranger une lecture partie AVANT une écriture (sinon une lecture lente rangerait un état périmé juste après le vidage). */
/** Une mémoire d'instantanés (une par module). `abonner` : se remplace dans les tests. */
export function creerMemoire({ abonner = surEcritureFaite, maintenant = () => Date.now() } = {}) {
  const entrees = new Map();
  let desabonner = null;
  let epoqueLocale = 0; // les vidages vus par CETTE mémoire (abonnement remplacé dans les tests)
  const brancher = () => { if (!desabonner) desabonner = abonner(() => { entrees.clear(); epoqueLocale += 1; }); };
  brancher();
  return {
    /** L'instantané rangé sous `cle` ({ valeur, quand }), ou null (aucun, ou clé inconnue). */
    retrouver(cle) {
      if (typeof cle !== 'string' || !cle) return null;
      return entrees.get(cle) ?? null;
    },
    /** L'époque à noter au départ d'une lecture (à rendre à `garder`). */
    epoque() { return epoqueLocale; },
    /** Range le dernier état lu (remplace le précédent). Sans clé (base non réglée) : rien. `epoque` (facultatif) : l'époque notée au départ de la lecture ;
     *  si une écriture a eu lieu depuis, rien n'est rangé (rend false). `lueA` : l'heure de la lecture principale (affichée par « Données de HH:MM »). */
    garder(cle, valeur, { epoque: epoqueLue, lueA } = {}) {
      if (typeof cle !== 'string' || !cle || valeur === undefined || valeur === null) return false;
      if (epoqueLue !== undefined && epoqueLue !== epoqueLocale) return false;
      entrees.delete(cle);
      entrees.set(cle, { valeur, quand: Number.isFinite(lueA) ? lueA : maintenant() }); // l'heure de la lecture principale, pas du dernier rangement
      while (entrees.size > INSTANTANES_MAX) entrees.delete(entrees.keys().next().value);
      return true;
    },
    /** Oublie l'instantané d'une page (reconnexion, écriture faite par l'écran). */
    oublier(cle) { if (typeof cle === 'string') entrees.delete(cle); },
    /** Oublie tout (arrêt du module, écriture). */
    vider() { entrees.clear(); },
    taille() { return entrees.size; },
  };
}

/** Clé d'un instantané : la base visée + la page. null si la base n'est pas réglée (rien n'est gardé). */
export function cleInstantane(client, page) {
  let base = null;
  try { base = typeof client?.cleBase === 'function' ? client.cleBase() : null; } catch { base = null; }
  return base ? `${base}#${page}` : null;
}

/** L'heure d'un instantané, « 14:05 ». */
export function heureInstantane(quand) {
  const d = new Date(quand);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** La phrase affichée quand la relecture d'arrière-plan échoue : le dernier état reste à l'écran. */
export function texteRelectureImpossible(quand) {
  const heure = heureInstantane(quand);
  return heure ? `Données de ${heure}, relecture impossible.` : 'Relecture impossible : les données affichées ne sont peut-être pas à jour.';
}

/** Vrai si deux lectures portent les mêmes données (comparaison du contenu ; un contenu illisible compte comme différent). Les Map deviennent des listes de paires. */
export function memesDonnees(a, b) {
  if (a === b) return true;
  try { return JSON.stringify(a, remplacer) === JSON.stringify(b, remplacer); } catch { return false; }
}
function remplacer(_cle, v) {
  if (v instanceof Map) return { __map: [...v.entries()] };
  if (v instanceof Set) return { __set: [...v] };
  return v;
}
