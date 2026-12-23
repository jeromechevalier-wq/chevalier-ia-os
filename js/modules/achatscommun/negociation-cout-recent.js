// Code partagé des modules Achats (noms validés le 23/12/2026) : « Coût de la hausse récente » = ce que coûtent les hausses PAS RÉGLÉES d'un fournisseur, dans les écrans de négociation (Kanban, liste
// « Négociations », export). AUCUN calcul nouveau : les deux totaux de l'écran de négociation du fournisseur (totauxEnCours et totauxADecider, negociation-carnets-ecran.js), additionnés.
// Exemple : 200 € d'avoir demandé en négociation et 100 € de hausses à décider : 300,00 €. Une valeur inconnue reste vide avec sa raison, jamais 0.
// Quand le prix négocié deviendra le départ de « À décider » (tâche à part), totauxADecider changera et ce montant suivra ; la bulle (`info`) sera à réécrire à ce moment-là.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { MOTS_COUT_HAUSSES, dateCourte } from './cout-hausses-mots.js';
import { lireCarnetsAnnuels } from './negociation-carnets-donnees.js';
import { texteMontant, totauxADecider, totauxEnCours } from './negociation-carnets-ecran.js';
import { decisionsDesArticles, lireCarnetsOuverts } from './negociation-carnets-ouverts.js';
import { ANNEE_COUT, debutAnnee } from './cout-hausses-liste.js';

export const TEXTES_COUT_RECENT = Object.freeze({
  libelle: 'Coût de la hausse récente',
  info: `Ce que les hausses pas encore réglées de ce fournisseur ont coûté : « À décider », depuis le ${dateCourte(debutAnnee(ANNEE_COUT))} ; en négociation, l’avoir demandé depuis la date de référence de chaque article.`,
  infoArticle: `Ce que la hausse pas encore réglée de cet article a coûté : « À décider », depuis le ${dateCourte(debutAnnee(ANNEE_COUT))} ; en négociation, l’avoir demandé depuis sa date de référence.`,
  rien: 'Aucune hausse à décider ni en négociation : rien à compter.',
  enLecture: 'Coût de la hausse récente en cours de lecture',
  pasEncoreLu: 'Le coût de la hausse récente n’est pas encore lu : le filtre s’appliquera dans un instant.',
});
export const texteSansCalculRecent = (n) => `${n} article${n > 1 ? 's' : ''} sans calcul`;

/** Les coûts des hausses « à décider » (les mêmes que l'écran du fournisseur, sans les enjeux). Ne lève jamais. */
export async function lireAnnuelsListe(articles, client = null) {
  let c = client;
  try { if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); } } catch { return { lecture: 'panne', parArticle: new Map() }; }
  return lireCarnetsAnnuels(articles, c, new Date(), { avecEnjeux: false });
}

/**
 * Les carnets des négociations ouvertes (`ouverts()`) et les coûts « à décider » (`lus()`) d'une liste, lus ensemble à la demande : `assurer(source, ids)` lit une fois par `source` (la Map des statuts affichés) ; les montants déjà lus restent pendant une relecture des mêmes
 * articles. `lus()` : undefined tant que rien n'est lu. `perimer()` : relire au prochain dessin ; `oublier()` : pareil, sans garder les anciens montants (« Réessayer »).
 */
export function suiviADecider({ lire = lireAnnuelsListe, lireOuverts = lireCarnetsOuverts, surLu }) {
  let annuels, ouverts, source = null, lecture = null, demandes = new Set();
  return {
    lus: () => annuels, ouverts: () => (annuels === undefined ? undefined : ouverts), aJour: (s) => source === s && annuels !== undefined,
    perimer() { source = null; }, oublier() { source = null; annuels = undefined; },
    assurer(s, ids) {
      if (source === s) return lecture;
      source = s;
      if (annuels?.lecture !== 'ok' || ids.some((id) => !demandes.has(String(id)))) annuels = undefined;
      lecture = (async () => {
        const panne = () => ({ lecture: 'panne', parDecision: new Map(), parArticle: new Map(), lignes: new Map() });
        const [o, r] = await Promise.all([() => lireOuverts(), () => lire(ids)].map(async (f) => { try { return await f(); } catch { return panne(); } }));
        if (source !== s) return;
        annuels = r; ouverts = o; demandes = new Set(ids.map(String));
        surLu();
      })();
      return lecture;
    },
  };
}

/** Le montant d'un article (`statut` : le sien, ou null) : le même calcul que pour un fournisseur d'un seul article. */
export const coutRecentArticle = (id, statut, avoirs, annuels) => coutRecent(statut ? { statuts: { [statut]: [{ id }] } } : null, avoirs, annuels);

/** Le montant d'un fournisseur : { total (ou null), texte, nbSans, pourquoi (la raison du manque, ou des articles sans calcul) }. `ligne` : sa ligne de la Map des statuts. */
export function coutRecent(ligne, avoirs, annuels) {
  const ids = (s) => (ligne?.statuts?.[s] ?? []).map((a) => a.id);
  const ouverts = [...ids('a_negocier'), ...ids('en_negociation')], aDecider = ids('a_decider');
  if (!ouverts.length && !aDecider.length) return { total: null, texte: null, nbSans: 0, pourquoi: TEXTES_COUT_RECENT.rien };
  const parts = [...(ouverts.length ? [totauxEnCours(avoirs, decisionsDesArticles(ouverts, avoirs)).montant] : []), ...(aDecider.length ? [totauxADecider(annuels, aDecider).montant] : [])];
  const connus = parts.filter((p) => p.valeur !== null);
  const raisons = [...new Set(parts.flatMap((p) => p.raisons))].filter(Boolean).join(' ');
  if (!connus.length) return { total: null, texte: null, nbSans: 0, pourquoi: raisons || MOTS_COUT_HAUSSES.lecture_impossible };
  const total = connus.reduce((t, p) => t + Math.round(p.valeur * 100), 0) / 100;
  return { total, texte: texteMontant(total), nbSans: parts.reduce((t, p) => t + p.sans, 0), pourquoi: raisons || null };
}

/** Le contenu d'une case : « … » (`c` null : en lecture), « 300,00 € », « 300,00 € · 1 article sans calcul ⓘ », ou « – ⓘ ». `avecInfo` (cartes) : l'ⓘ dit aussi ce qu'est le montant. */
export function celluleCoutRecent(c, { avecInfo = false } = {}) {
  if (c === null) return h('span', { class: 'aide', role: 'status', title: TEXTES_COUT_RECENT.enLecture, dataset: { role: 'recent-lecture' } }, '…');
  if (c.total === null) return valeurManquante(c.pourquoi, TEXTES_COUT_RECENT.libelle);
  const bulle = [avecInfo ? TEXTES_COUT_RECENT.info : null, c.nbSans ? `${texteSansCalculRecent(c.nbSans)} : ${c.pourquoi}` : null].filter(Boolean).join(' ');
  return h('span', { dataset: { role: 'recent-montant' } }, h('span', { class: 'cout-partie' }, c.texte),
    c.nbSans ? [' ', h('span', { class: 'aide cout-partie', dataset: { role: 'recent-sans-calcul' } }, `· ${c.nbSans} sans calcul`)] : null, bulle ? [' ', iconeInfo(bulle, TEXTES_COUT_RECENT.libelle)] : null);
}
/** « Coût de la hausse récente » dans le fichier exporté : { valeur, remarque }. */
export const exportCoutRecent = (c) => ({ valeur: c?.total ?? null, remarque: !c || c.pourquoi === TEXTES_COUT_RECENT.rien || (c.total !== null && !c.nbSans) ? ''
  : `${TEXTES_COUT_RECENT.libelle} : ${c.total === null ? c.pourquoi : `${texteSansCalculRecent(c.nbSans)} (${c.pourquoi})`}` });
