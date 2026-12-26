// Les personnes lues sur un bon (migration 220) : proposer le chantier d'un bon d'après « Pris par » et les heures. Ces vues disent quelles personnes ont des heures où : elles ne sont
// JAMAIS lues en direct (ni navigateur, ni assistant, ni n8n) ; seules les actions gardées des Achats les lisent, après avoir contrôlé le module « rentabilite » par l'identité.
// Rien n'en sort d'autre que : le fait, l'ordre des chantiers du jour et la raison (jamais un nombre d'heures, un coût, un taux ni une absence). Aucun nom dans les journaux.

import { sqlLecture, analyserRequete, LIMITE_MAX } from './porte-requetes.js';

export const VUE_PERSONNES_BONS = 'v_personnes_lues_bons';
export const VUE_PERSONNES_FACTURES = 'v_personnes_lues_factures';
export const VUE_PERSONNES_HEURES = 'v_personnes_heures';
export const VUE_PERSONNES_RETENUES = 'v_personnes_lues_retenues';

export const MESSAGE_PERSONNES_RESERVEES = 'Les personnes des heures ne sont pas ouvertes pour ton compte.';
export const MESSAGE_PERSONNES_PAS_INSTALLEES = 'Dire qui est ce texte n’est pas encore installé dans la base de cette maison.';

/** Les raisons, en mots (spec validée le 26/12) : les mêmes que l'écran. */
export const MOTS_RAISON_PERSONNE = Object.freeze({
  personne_inconnue: 'Qui est cette personne n’a pas encore été dit.',
  personne_un_chantier: 'Cette personne a des heures sur ce chantier le jour du bon.',
  personne_plusieurs: 'Plusieurs chantiers possibles ce jour-là : rien n’est choisi.',
  personne_sans_heure: 'Aucune heure ce jour-là.',
  personne_chantier_ferme: 'Son chantier de ce jour-là est terminé.',
  personne_chantier_non_relie: 'Un de ses chantiers de ce jour-là n’est pas relié.',
  personne_heures_pas_copiees: 'Heures pas encore copiées pour ce jour.',
  personne_sans_date: 'Le bon n’a pas de date : aucun chantier proposé.',
  personne_sans_heures_connues: 'Pas d’heures connues pour cette personne.',
  sans_ia: 'Ce texte est réglé sur « ne pas utiliser l’IA ».',
});

/** Ce que l'assistant rend pour un texte de personne (jamais d'heures) : la raison, la personne (son nom) et les chantiers du jour. */
export const personnePourAssistant = (r, chantierDe) => ({
  raison: r.raison, explication: MOTS_RAISON_PERSONNE[r.raison] ?? null,
  ...(r.personne?.nom ? { personne: r.personne.nom, confirmee: r.lien_id !== null } : {}),
  ...(r.chantiers_du_jour.length ? { chantiersDuJour: r.chantiers_du_jour.map(chantierDe) } : {}),
});

/** Les gestes qui posent le chantier d'une facture : les compteurs d'une personne ne comptent que si l'appelant voyait la proposition (réglage de transaction posé par le serveur). */
export const ACTIONS_QUI_CHOISISSENT_UN_CHANTIER = Object.freeze(['affecter_facture', 'relier_chantier', 'changer_chantier']);
/** Les gestes sur un lien : réservés de même quand le lien désigne une personne. */
export const ACTIONS_SUR_UN_LIEN = Object.freeze(['retirer_nom_chantier_lu', 'regler_mode_choix_ia']);

/** La base de cette maison a-t-elle la migration 220 ? (catalogue de la transaction) */
export const personnesInstallees = (catalogue) => catalogue?.relations?.has(VUE_PERSONNES_BONS) === true;

/** Le lien `id` désigne-t-il une personne ? (faux sans la migration 220 : la colonne n'existe pas, et aucune requête n'est jouée) */
export async function lienDePersonne(cx, catalogue, id) {
  if (catalogue?.relations?.get('noms_chantiers_lus')?.has('personne_ref') !== true) return false;
  const r = await cx.interroger('select case_code from public.noms_chantiers_lus where id = $1', [id]);
  return r?.rows?.[0]?.case_code === 'personne';
}

/** Pose, pour LA transaction en cours, que la personne qui choisit voyait la proposition. */
export const marquerPropositionVue = (cx) => cx.interroger("select set_config('app.personnes_lues_vues', '1', true)");

async function lire(cx, catalogue, table, { colonnes, filtres = [], tri }) {
  const a = analyserRequete([['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(LIMITE_MAX)], ['offset', '0'], ...filtres], catalogue, table);
  const l = sqlLecture(table, a);
  return (await cx.interroger(l.sql, l.valeurs)).rows;
}

const COLONNES_LUES = Object.freeze(['bon_numero', 'texte_lu', 'raison', 'lien_id', 'personne_source', 'personne_ref', 'personne_nom', 'candidats', 'chantier_propose_id', 'chantiers_du_jour']);

const rangee = (r) => ({
  bon: r.bon_numero ?? null,
  texte: r.texte_lu,
  raison: r.raison,
  lien_id: r.lien_id ?? null,
  personne: r.personne_ref ? { source: r.personne_source, ref: r.personne_ref, nom: r.personne_nom ?? null } : null,
  candidats: (Array.isArray(r.candidats) ? r.candidats : []).map((c) => ({ source: c.source, ref: c.ref })),
  chantier_propose_id: r.chantier_propose_id ?? null,
  chantiers_du_jour: Array.isArray(r.chantiers_du_jour) ? r.chantiers_du_jour : [],
});

/** La proposition d'UNE facture : `{ ok }` seul quand il n'y a rien (base sans 220, aucune heure, aucun texte de personne) ; sinon les bons, le texte de tête et la liste « Qui est-ce ? ». */
export async function lirePersonnesFacture(cx, catalogue, factureId) {
  if (!personnesInstallees(catalogue)) return { ok: true };
  const filtres = [['facture_id', `eq.${factureId}`]];
  const bons = await lire(cx, catalogue, VUE_PERSONNES_BONS, { colonnes: COLONNES_LUES, filtres, tri: ['bon_numero'] });
  const tete = await lire(cx, catalogue, VUE_PERSONNES_FACTURES, { colonnes: COLONNES_LUES, filtres, tri: ['texte_lu'] });
  if (!bons.length && !tete.length) return { ok: true };
  const personnes = await lire(cx, catalogue, VUE_PERSONNES_HEURES, { colonnes: ['source', 'ref', 'nom'], tri: ['nom', 'source', 'ref'] });
  return {
    ok: true,
    personnes: personnes.map((p) => ({ source: p.source, ref: p.ref, nom: p.nom })),
    bons: bons.map(rangee),
    ...(tete.length ? { facture: rangee(tete[0]) } : {}),
  };
}

/** Les liens « texte → personne » (Réglages) : `{ ok }` seul quand il n'y en a pas. */
export async function lirePersonnesRetenues(cx, catalogue) {
  if (!personnesInstallees(catalogue)) return { ok: true };
  const l = await lire(cx, catalogue, VUE_PERSONNES_RETENUES, {
    colonnes: ['id', 'ecrit', 'fournisseur_id', 'fournisseur_nom', 'personne_source', 'personne_ref', 'personne_nom', 'mode_ia', 'retenu_le', 'nb_valides', 'nb_autres'], tri: ['ecrit', 'id'],
  });
  if (!l.length) return { ok: true };
  return {
    ok: true,
    liens: l.map((r) => ({
      id: r.id, ecrit: r.ecrit, fournisseur_id: r.fournisseur_id, fournisseur_nom: r.fournisseur_nom ?? null,
      personne: { source: r.personne_source, ref: r.personne_ref, nom: r.personne_nom ?? null },
      mode_ia: r.mode_ia, retenu_le: r.retenu_le, nb_valides: r.nb_valides, nb_autres: r.nb_autres,
    })),
  };
}
