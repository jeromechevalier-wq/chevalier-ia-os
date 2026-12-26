// Logiciel de chantier relié (L3-C) : le bandeau « Dernière copie » de la liste, et ce que la liste et les Réglages partagent (état lu, ligne d'historique à montrer, « quelque chose a changé »).
import { h, icone, remplir, toast } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { TEXTES_TIERS as T, ancienneteCopie, enRetard, phraseProbleme, problemeDernier } from './tiers-logique.js';

export const ID_CONNEXION = 'reglages-rentabilite-connexion';
export const ID_RELIER = 'reglages-rentabilite-relier';
export const ID_HISTORIQUE = 'reglages-rentabilite-historique';

/** La ligne d'historique à déplier à l'arrivée dans les Réglages (posée par le lien du bandeau, lue une fois). */
let cible = null;
export const viserEchange = (id) => { cible = id; };
export const prendreCible = () => { const id = cible; cible = null; return id; };

const abonnes = new Set();
export const abonner = (fn) => { abonnes.add(fn); return () => abonnes.delete(fn); };
export const prevenir = (source = null) => abonnes.forEach((fn) => fn(source));

/** Le serveur ou la base n'a pas encore la copie : on n'affiche rien, comme avant. */
export const tiersAbsent = (e) => e?.statut === 404 || e?.codeServeur === 'action_inconnue' || e?.codeServeur === 'pas_installe';

/** `{ absent }`, `{ panne }` ou `{ cle, illisible, connexion, probleme }` (`probleme` : la ligne d'historique du dernier échange raté, si elle a pu être lue). Ne lève jamais. */
export async function lireEtat(donnees) {
  let r;
  try { r = await donnees.lireEtatTiers(); } catch (e) {
    if (tiersAbsent(e)) return { absent: true };
    console.warn('Rentabilité : état de la connexion non lu', e?.code ?? e?.message);
    return { panne: true };
  }
  if (r.coffre_indisponible) return { panne: true };
  const etat = { cle: r.cle_posee === true, illisible: r.reglage_illisible === true, connexion: r.connexion ?? null, probleme: null };
  if (problemeDernier(etat.connexion)) {
    try {
      const { lignes } = await donnees.lireEchanges({ problemes: true });
      etat.probleme = lignes.find((l) => l.echange_id === etat.connexion.dernier_probleme_id) ?? lignes[0] ?? null;
    } catch (e) { console.warn('Rentabilité : dernier problème non lu', e?.code ?? e?.message); }
  }
  return etat;
}

/** Lance « Mettre à jour maintenant ». Rend `{ ok: true }` (avec le message à dire) ou `{ ok: false, message }` (refus, à montrer en rouge). */
export async function mettreAJour(donnees) {
  try {
    const r = await donnees.mettreAJourTiers();
    return { ok: true, message: r.resultat === 'reussi' && !r.phrase ? T.copieTerminee : r.phrase || T.copieTerminee, reussi: r.resultat === 'reussi', partiel: r.resultat === 'partiel' };
  } catch (e) {
    return { ok: false, message: e instanceof Error && e.message ? e.message : T.etatIllisible };
  }
}

/** La couleur d'un problème : une copie partielle reste à faire (orange) ; échec ou clé refusée : rouge. */
export const classeProbleme = (resultat, ligne) => (resultat === 'partiel' && ligne?.raison !== 'cle_refusee_ou_introuvable' ? 'rentabilite-a-faire' : 'rentabilite-erreur');

/** La date de la dernière copie et, si besoin, la phrase du retard. */
export function derniereCopie(connexion, { contenu = '', prefixe = T.derniere } = {}) {
  const a = ancienneteCopie(connexion?.derniere_copie_le);
  if (!a) return h('span', { dataset: { role: 'derniere-copie' } }, T.aucune);
  const retard = enRetard(connexion, a);
  return h('span', { dataset: { role: 'derniere-copie' } }, prefixe, h('strong', {}, a.texte), retard ? ['. ', h('span', { class: 'rentabilite-retard-copie' }, T.retard)] : contenu);
}

/**
 * Le bandeau de la liste, posé dans `zone`. `relie` : le mode en service (sans clé ni mode relié, rien : l'écran d'avant).
 * `apresCopie` : relire la liste.
 */
export function dessinerBandeau(zone, { etat, relie, lecteur, donnees, achats = false, refus = '', surRefus, apresCopie, reessayer }) {
  if (!etat || etat.absent) { remplir(zone); return; }
  if (etat.panne) {
    remplir(zone, relie ? h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'status', dataset: { role: 'etat-connexion-illisible' } }, T.etatIllisible, ' ',
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-connexion' }, onclick: reessayer }, T.reessayer)) : null);
    return;
  }
  if (!etat.cle && !etat.illisible) { remplir(zone); return; }
  const probleme = problemeDernier(etat.connexion);
  const alerte = etat.illisible ? T.illisible : probleme ? phraseProbleme(probleme, etat.probleme, etat.connexion?.dernier_echange_genre) : '';
  const bouton = !etat.cle || lecteur ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire', delaiOccupe: 130000, dataset: { action: 'mettre-a-jour' }, onclick: async () => {
    const r = await mettreAJour(donnees);
    if (!r.ok) { surRefus(r.message); return; }
    surRefus('');
    toast(r.message, { duree: DUREE_MESSAGE });
    prevenir();
    await apresCopie();
  } }, icone('refresh-cw', { taille: 16 }), T.majMaintenant);
  remplir(zone, h('section', { class: 'rentabilite-bandeau', 'aria-label': T.relie, dataset: { role: 'bandeau' } },
    h('div', { class: 'rentabilite-bandeau-ligne' },
      h('span', { class: 'rentabilite-pastille rentabilite-pastille-relie' }, T.relie),
      h('div', { class: 'rentabilite-bandeau-texte' }, derniereCopie(etat.connexion, { contenu: achats ? T.contenuAchats : T.contenu })),
      bouton),
    alerte ? h('p', { class: `rentabilite-avis ${etat.illisible ? 'rentabilite-erreur' : classeProbleme(probleme, etat.probleme)}`, role: 'alert', dataset: { role: 'bandeau-probleme' } }, alerte, etat.illisible ? null : [' ',
      h('a', { href: lien(`reglages/rentabilite/${ID_HISTORIQUE}`), dataset: { action: 'voir-historique' }, onclick: () => viserEchange(etat.probleme?.echange_id ?? etat.connexion?.dernier_probleme_id ?? null) }, T.voirHistorique)]) : null,
    refus ? h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert', dataset: { role: 'bandeau-refus' } }, refus) : null));
}
