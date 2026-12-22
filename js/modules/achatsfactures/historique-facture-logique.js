// Brique A (15/12/2026, migration 105) : les MOTS et les CALCULS du bloc « Historique » d'une facture (lectures de l'IA, jour, modèle, coût). Fichier pur, SANS import : il est copié tel quel
// vers le serveur (functions/partage/achats-historique-facture.js, scripts/preparer-fonctions.js) pour que l'assistant (lire_facture_achat) dise EXACTEMENT les mêmes phrases que l'écran.
// Une seule source : les vues de la base (v_historique_facture, v_historique_facture_total). Aucun calcul d'argent ici, sauf l'arrondi d'affichage et le compte des lectures par l'IA.

export const VUE_HISTORIQUE_FACTURE = 'v_historique_facture';
export const VUE_HISTORIQUE_TOTAL = 'v_historique_facture_total';
/** PERF1 · P5 : le tri de la lecture de l'historique (exporté : le plan de la page d'une facture le lit aussi). */
export const TRI_HISTORIQUE_FACTURE = Object.freeze([Object.freeze({ col: 'quand', asc: false }), Object.freeze({ col: 'rang', asc: false })]);
export const COLONNES_HISTORIQUE_FACTURE = Object.freeze(['facture_id', 'quand', 'genre', 'chemin', 'modeles', 'resultat', 'raison', 'cout_eur', 'nb_appels', 'nb_appels_sans_cout', 'cout_relie', 'document_suivant', 'rang']);
export const COLONNES_HISTORIQUE_TOTAL = Object.freeze(['facture_id', 'cout_eur', 'nb_appels', 'nb_appels_sans_cout', 'cout_non_relie_eur', 'cout_ancien_circuit_eur', 'nb_factures_meme_courriel']);

// ------------------------------------------------------------------ cas vide, cas d'erreur
export const PHRASE_AUCUNE_LECTURE = 'Aucune lecture par l’IA pour l’instant.';
export const RESUME_AUCUNE_LECTURE = 'Aucune lecture';
export const PHRASE_HISTORIQUE_FACTURE_ABSENT = 'L’historique de la facture n’est pas encore installé dans la base de cette maison.';
export const PHRASE_HISTORIQUE_FACTURE_PANNE = 'L’historique de la facture n’a pas pu être lu : recharge la page.';

// ------------------------------------------------------------------ donnée manquante : les bulles (« – ⓘ »)
export const BULLE_COUT_NON_RELIE = 'Aucun coût n’est relié à cette lecture : elle date d’avant le suivi lecture par lecture, ou l’IA n’a pas été appelée.';   // M1
export const BULLE_MODELE_ANCIEN = 'Le modèle n’était pas noté par l’ancien circuit de lecture.';   // M2
export const BULLE_MODELE_NON_RELIE = 'Le modèle n’est pas relié à cette lecture (lecture ancienne).';   // M2, lecture sans lien
export const MODELE_SANS_BULLE = 'Modèle : –';   // M9 : la bulle du total dit déjà la cause (un seul ⓘ)
export const BULLE_PRIX_INCONNU = 'Le prix de cet appel n’est pas connu.';   // M3 (tous les appels)
export const bullePrixPartiel = (n) => `Le prix de ${n} appel${n > 1 ? 's' : ''} n’est pas connu.`;   // M3 (une partie)
export const BULLE_CHEMIN_INCONNU = 'Le chemin d’arrivée n’a pas été noté pour cette facture (facture ancienne).';   // M4
export const BULLE_TOTAL_INCONNU = 'Aucun coût connu pour cette facture : les appels n’ont pas été notés avec leur prix.';   // M5
export const bulleNonRelie = (montant) => `Comprend ${montant} d’appels à l’IA qu’on ne sait pas rattacher à une lecture précise (lectures anciennes).`;   // M6
export const BULLE_RAISON_INCONNUE = 'La raison de l’échec n’a pas été notée en clair.';   // M7
export const BULLE_DOCUMENT_SUIVANT = 'Cette facture vient d’un PDF de plusieurs factures : le coût de la lecture est compté sur la première.';   // M8
export const BULLE_TOUT_NON_RELIE = 'Coût total des lectures de cette facture. Elles ont été faites avant que le coût soit noté lecture par lecture : il n’est pas réparti entre elles.';   // M9
export const bulleCourrielPartage = (montant, n) => `Comprend ${montant} de lecture du courriel entier, partagé avec ${n} factures : ce montant est compté sur chacune.`;   // M10
export const COMPTE_DANS_TOTAL = 'compté dans le total';

// ------------------------------------------------------------------ les raisons d'échec → une phrase (le texte brut n'est jamais affiché à l'écran)
export const PHRASES_RAISONS = Object.freeze({
  'Lecture impossible : la réponse de l\'IA est illisible.': 'la réponse de l’IA était illisible',
  'Lecture impossible : la réponse de l\'IA est coupée (facture trop longue).': 'la facture est trop longue pour une seule réponse de l’IA',
  'Lecture impossible : rien de lisible sur la facture.': 'rien de lisible sur la facture',
  'Lecture impossible : trois essais sans résultat.': 'trois essais sans résultat, la lecture est abandonnée',
  'Relevé de factures, pas une facture : rien à saisir.': 'c’est un relevé de factures, pas une facture',
  'Lecture IA impossible (aucune réponse) (après une seconde lecture)': 'l’IA n’a pas répondu, même à la seconde lecture',
});
export const PHRASE_FORMAT_NON_LU = 'format de fichier non lu';
/** La phrase d'une raison d'échec, ou null quand elle n'est pas dans la table (l'écran dit alors « en échec » + ⓘ, M7). Comparaison sur le texte exact (espaces des bords retirés). */
export function phraseRaison(raison) {
  const t = String(raison ?? '').trim();
  if (!t) return null;
  if (Object.prototype.hasOwnProperty.call(PHRASES_RAISONS, t)) return PHRASES_RAISONS[t];
  if (t.startsWith('Lecture impossible : ')) return PHRASE_FORMAT_NON_LU;
  return null;
}

// ------------------------------------------------------------------ formats
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const eurosCourants = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
/** « 0,03 € » ; sous le centime : « moins de 0,01 € » (une valeur connue n'est jamais « – ») ; zéro : « 0 € » ; absent : null (l'écran met « – ⓘ »). */
export function coutIa(n) {
  const v = nombre(n);
  if (v === null) return null;
  if (v === 0) return '0 €';
  if (v > 0 && v < 0.005) return `moins de ${eurosCourants(0.01)}`;
  return eurosCourants(v);
}
const deuxChiffres = (n) => String(n).padStart(2, '0');
/** La date d'un événement, heure de Paris : « JJ/MM HH:MM » ; « JJ/MM/AA HH:MM » si ce n'est pas l'année en cours ; `complet` pour le survol. Date illisible : null. */
export function dateHistorique(valeur, maintenant = new Date()) {
  const d = new Date(valeur ?? '');
  if (!valeur || Number.isNaN(d.getTime())) return null;
  const parts = (x) => Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(x).map((p) => [p.type, p.value]));
  const p = parts(d);
  const annee = parts(maintenant).year;
  const heure = `${deuxChiffres(p.hour)}:${deuxChiffres(p.minute)}`;
  return {
    court: p.year === annee ? `${p.day}/${p.month} ${heure}` : `${p.day}/${p.month}/${String(p.year).slice(-2)} ${heure}`,
    complet: `${p.day}/${p.month}/${p.year} à ${heure}`,
  };
}

// ------------------------------------------------------------------ les événements et le total
const liste = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : typeof v === 'string' && v.startsWith('{') ? v.slice(1, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).filter(Boolean) : []);
const instant = (q) => { const t = new Date(q ?? '').getTime(); return Number.isFinite(t) ? t : 0; };
const GENRES = new Set(['arrivee', 'lecture', 'relecture_fond', 'relecture_code', 'relecture_identite', 'relecture_depot', 'essai_sans_resultat']);   // relecture_identite : migration 111 ; relecture_depot : migration 151
/** Les lignes de la vue → événements (le plus récent d'abord ; à égalité d'heure, le rang le plus grand d'abord). Une ligne d'un genre inconnu est ignorée (une brique future l'affichera). */
export function evenementsHistorique(lignes) {
  return (Array.isArray(lignes) ? lignes : []).filter((l) => l && GENRES.has(l.genre)).map((l) => ({
    quand: l.quand instanceof Date ? l.quand.toISOString() : l.quand ?? null, genre: l.genre, chemin: l.chemin ?? null, modeles: liste(l.modeles), resultat: l.resultat ?? null,
    raison: l.raison ?? null, raisonPhrase: l.resultat === 'echec' ? phraseRaison(l.raison) : null,
    coutEur: nombre(l.cout_eur), nbAppels: nombre(l.nb_appels) ?? 0, nbAppelsSansCout: nombre(l.nb_appels_sans_cout) ?? 0,
    coutRelie: l.cout_relie === true, documentSuivant: l.document_suivant === true, rang: nombre(l.rang) ?? 0,
  })).sort((a, b) => (instant(b.quand) - instant(a.quand)) || (b.rang - a.rang));
}
/** Vrai quand l'événement est une lecture PAYÉE (décision du 15/12 : tous les appels payés comptent, essais ratés et lectures complétées par l'IA compris). */
export const estLectureIa = (e) => (e.genre === 'lecture' && ['lue', 'echec', 'code_et_ia'].includes(e.resultat)) || e.genre === 'relecture_fond' || e.genre === 'relecture_identite'
  || (e.genre === 'relecture_depot' && e.resultat === 'lue') || e.genre === 'essai_sans_resultat';
/**
 * Le total d'une facture : l'argent vient de la vue de total (ligne absente = aucune ligne de coût) ; le nombre de lectures par l'IA se compte sur les événements.
 * `toutNonRelie` : la facture a des coûts connus, tous « non reliés », et aucune lecture n'a de coût relié (cas M9 : toutes les factures d'avant la migration).
 */
export function totalHistorique(evenements, ligne) {
  const nbLecturesIa = (evenements ?? []).filter(estLectureIa).length;
  const coutEur = ligne ? nombre(ligne.cout_eur) : null;
  const nbAppels = ligne ? nombre(ligne.nb_appels) ?? 0 : 0;
  const coutNonRelieEur = ligne ? nombre(ligne.cout_non_relie_eur) ?? 0 : 0;
  const toutNonRelie = Boolean(ligne) && coutEur !== null && coutEur > 0 && Math.abs(coutNonRelieEur - coutEur) < 1e-9 && !(evenements ?? []).some((e) => e.genre !== 'arrivee' && e.nbAppels > 0);
  return {
    coutEur, nbLecturesIa, nbAppels, nbAppelsSansCout: ligne ? nombre(ligne.nb_appels_sans_cout) ?? 0 : 0, coutNonRelieEur,
    coutAncienCircuitEur: ligne ? nombre(ligne.cout_ancien_circuit_eur) ?? 0 : 0, nbFacturesMemeCourriel: ligne ? nombre(ligne.nb_factures_meme_courriel) : null, toutNonRelie,
  };
}

// ------------------------------------------------------------------ ce que l'écran écrit, ligne par ligne (sans DOM : l'écran pose les ⓘ)
export const texteLectures = (n) => `${n} lecture${n > 1 ? 's' : ''} par l’IA`;
/** « Modèle : X » ; deux modèles : « Modèle : X, puis Y » (les répétitions qui se suivent ne sont écrites qu'une fois). null = aucun modèle noté. */
export function texteModeles(modeles) {
  const uniques = (modeles ?? []).filter((m, i, t) => i === 0 || m !== t[i - 1]);
  return uniques.length ? `Modèle : ${uniques.join(', puis ')}` : null;
}
/**
 * Une ligne du tableau : { texte, mot (le mot en gras ou en couleur), etat ('lue' | 'echec' | null), suite (phrase de la raison entre parenthèses), bulleResultat (M7),
 * sousLigne (texte) ou bulleSousLigne (M2 : « Modèle : – ⓘ »), bulleTexte (M4), cout : { texte } | { manque: bulle } | { auMoins: texte, bulle } | { gris: texte } | null }.
 */
export function ligneHistorique(e, { toutNonRelie = false } = {}) {
  if (e.genre === 'arrivee') {
    if (e.chemin === 'courriel') return { texte: 'Arrivée par courriel', cout: null };
    if (e.chemin === 'depot') return { texte: 'Arrivée par dépôt du fichier', cout: null };
    return { texte: 'Arrivée : ', bulleTexte: BULLE_CHEMIN_INCONNU, cout: null };
  }
  const modele = () => {
    const t = texteModeles(e.modeles);
    if (t) return { sousLigne: t };
    if (toutNonRelie) return { sousLigne: MODELE_SANS_BULLE };
    return { bulleSousLigne: e.coutRelie ? BULLE_MODELE_ANCIEN : BULLE_MODELE_NON_RELIE };
  };
  const cout = () => {
    if (!e.coutRelie) {
      if (toutNonRelie) return { gris: COMPTE_DANS_TOTAL };
      return { manque: e.documentSuivant ? BULLE_DOCUMENT_SUIVANT : BULLE_COUT_NON_RELIE };
    }
    if (e.nbAppels === 0) return { texte: coutIa(e.coutEur ?? 0) };
    if (e.nbAppelsSansCout >= e.nbAppels || e.coutEur === null) return { manque: BULLE_PRIX_INCONNU };
    if (e.nbAppelsSansCout > 0) return { auMoins: `au moins ${coutIa(e.coutEur)}`, bulle: bullePrixPartiel(e.nbAppelsSansCout) };
    return { texte: coutIa(e.coutEur) };
  };
  if (e.genre === 'relecture_code') return { texte: 'Relecture par notre code, sans IA', cout: { texte: coutIa(0) } };
  if (e.genre === 'essai_sans_resultat') return { texte: { sans_resultat_fond: 'Relecture à fond sans résultat', sans_resultat_identite: 'Relecture du SIREN sans résultat', sans_resultat_depot: 'Relecture du dépôt sans résultat' }[e.resultat] ?? 'Essai de lecture sans résultat', ...modele(), cout: cout() };
  if (e.genre === 'relecture_fond') return { texte: 'Relecture à fond par l’IA : ', mot: 'lue', etat: 'lue', ...modele(), cout: cout() };
  // Migration 111 : la relecture d'identité n'ajoute que le SIREN (et le SIRET) du fournisseur.
  if (e.genre === 'relecture_identite') return { texte: 'Relecture du SIREN par l’IA : ', mot: 'lue', etat: 'lue', ...modele(), cout: cout() };
  // Migration 151 : la relecture du dépôt n'ajoute que le dépôt (l'endroit où la marchandise a été prise) ; par le code (0 €) ou par l'IA (modèle et coût).
  if (e.genre === 'relecture_depot') {
    if (e.resultat === 'lue') return { texte: 'Relecture du dépôt par l’IA : ', mot: 'lue', etat: 'lue', ...modele(), cout: cout() };
    return { texte: 'Relecture du dépôt par notre code, sans IA', cout: { texte: coutIa(0) } };
  }
  // genre « lecture »
  if (e.resultat === 'par_code') return { texte: 'Lecture par notre code, sans IA : ', mot: 'lue', etat: 'lue', sousLigne: 'Lu par notre code, sans appel à l’IA', cout: cout() };
  if (e.resultat === 'code_et_ia') return { texte: 'Lecture par notre code, complétée par l’IA : ', mot: 'lue', etat: 'lue', ...modele(), cout: cout() };
  if (e.resultat === 'echec') {
    const phrase = phraseRaison(e.raison);
    return { texte: 'Lecture par l’IA : ', mot: 'en échec', etat: 'echec', ...(phrase ? { suite: ` (${phrase})` } : { bulleResultat: BULLE_RAISON_INCONNUE }), ...modele(), cout: cout() };
  }
  return { texte: 'Lecture par l’IA : ', mot: 'lue', etat: 'lue', ...modele(), cout: cout() };
}
/**
 * La ligne de total : null quand il n'y a aucune lecture par l'IA (cas vide). Sinon { texte: « N lectures par l'IA », valeur (texte) ou null, bulle (M5, M6, M9, M10 ; null si rien à dire), manque (vrai : « – ⓘ ») }.
 * Une seule bulle par ligne (« une cause, un seul ⓘ ») : M9 d'abord, puis M10, puis M6 ; M5 quand aucun prix n'est connu ; « au moins » quand une partie des prix manque (M3).
 */
export function ligneTotal(total) {
  if (!total || total.nbLecturesIa === 0) return null;
  const texte = texteLectures(total.nbLecturesIa);
  if (total.coutEur === null) return { texte, valeur: null, bulle: BULLE_TOTAL_INCONNU, manque: true };
  // Un prix inconnu rend le montant partiel : « au moins » reste écrit, quelle que soit la bulle choisie (M3).
  const valeur = total.nbAppelsSansCout > 0 ? `au moins ${coutIa(total.coutEur)}` : coutIa(total.coutEur);
  if (total.toutNonRelie) return { texte, valeur, bulle: BULLE_TOUT_NON_RELIE, manque: false };
  if (total.nbFacturesMemeCourriel > 1 && total.coutAncienCircuitEur > 0) return { texte, valeur, bulle: bulleCourrielPartage(coutIa(total.coutAncienCircuitEur), total.nbFacturesMemeCourriel), manque: false };
  if (total.coutNonRelieEur > 0) return { texte, valeur, bulle: bulleNonRelie(coutIa(total.coutNonRelieEur)), manque: false };
  if (total.nbAppelsSansCout > 0) return { texte, valeur, bulle: bullePrixPartiel(total.nbAppelsSansCout), manque: false };
  return { texte, valeur, bulle: null, manque: false };
}
/** Le résumé de la ligne de titre (bloc replié) : « 2 lectures par l'IA · 0,03 € » ; « Aucune lecture » ; le coût inconnu est posé par l'écran (« – ⓘ »). */
export function resumeHistorique(total) {
  const t = ligneTotal(total);
  if (!t) return { texte: RESUME_AUCUNE_LECTURE, valeur: null, manque: false };
  return { texte: t.texte, valeur: t.valeur, manque: t.manque, bulle: t.manque ? t.bulle : null };
}
