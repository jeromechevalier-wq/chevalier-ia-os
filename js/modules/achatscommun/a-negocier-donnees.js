// Code partagé des modules Achats (« À négocier », PR 2, 03/12/2026) : LIRE l'état des négociations d'une facture (v_discussions, migration 052) et les gestes « À négocier » et
// « Noter le résultat » par la porte (une porte par action : la personne vient du jeton, jamais du corps). Lecture seule, colonnes nommées, tri obligatoire.
// Vue absente (base sans 052) : { lignes: [], absente: true }, SANS erreur (l'écran dit « – » suivi d'un ⓘ et reste utilisable) ; une panne ou une lecture tronquée lève une erreur.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
import { vueAbsente } from './negociations-donnees.js';
import { TEXTES_CONTACT, texteAgence } from './a-negocier.js';
// Les lignes d'UNE facture au-dessus du prix de référence (vue de 051, lue toujours avec facture_id) : la lecture existe déjà, elle est seulement redonnée ici.
export { lireDepassementsFacture } from './contestations-donnees.js';

const acces = () => import('../../os/acces-base.js');
export const MESSAGE_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base de cette maison (la mise à jour « À négocier » n’est pas encore faite). Tu peux quand même choisir « Ne pas négocier ».';
export const MESSAGE_SUIVI_PAS_INSTALLE = 'La note seule n’est pas encore installée dans la base de cette maison. Ta note n’est pas perdue : réessaie plus tard, ou clos la négociation avec un prix.';
export const VUE_DISCUSSIONS = 'v_discussions';
/** Les notes de suivi (053) : la dernière note écrite sans résultat sur une négociation. Vue NOUVELLE (aucune colonne n'est ajoutée à v_discussions) : absente ou en panne, les notes valent null et rien ne casse. */
export const VUE_DISCUSSIONS_SUIVI = 'v_discussions_suivi';
export const COLONNES_SUIVI = Object.freeze(['decision_id', 'article_fournisseur_id', 'facture_origine_id', 'note_suivi', 'note_suivi_le', 'note_suivi_par']);
export const COLONNES_DISCUSSIONS = Object.freeze(['decision_id', 'article_fournisseur_id', 'etat', 'decision_archivee_le', 'decide_par', 'decide_le', 'prix_decision', 'contacte_le', 'contacte_par',
  'facture_origine_id', 'facture_origine_numero', 'facture_origine_date', 'ligne_origine_id', 'prix_facture_origine', 'quantite_origine', 'ecart_demande', 'prix_reference_garde',
  'resultat_id', 'resultat', 'prix_obtenu', 'somme_remboursee']);

/**
 * Les notes de suivi (v_discussions_suivi, mêmes filtres que la lecture de v_discussions qu'elles accompagnent). NE LÈVE JAMAIS : vue absente (base sans 053), panne ou lecture tronquée donnent une liste vide ;
 * l'écran n'affiche alors simplement pas de note (aucune phrase fausse, aucune page cassée). Rend une Map decision_id → { note_suivi, note_suivi_le, note_suivi_par }.
 */
async function lireSuivis(c, filtres) {
  try {
    const r = await c.lire(VUE_DISCUSSIONS_SUIVI, { colonnes: [...COLONNES_SUIVI], ...(filtres ? { filtres } : {}), tri: ['decision_id'] });
    if (!r || r.tronque) return new Map();
    return suivisDeLignes(r.lignes);
  } catch { return new Map(); }
}
/** Les notes de suivi lues (lignes de v_discussions_suivi) : Map decision_id → { note_suivi, note_suivi_le, note_suivi_par }. Exportée pour le plan de la page d'une facture (PERF1 · P5). */
export const suivisDeLignes = (lignes) => new Map((lignes ?? []).filter((x) => x?.decision_id && x.note_suivi).map((x) => [String(x.decision_id), { note_suivi: x.note_suivi, note_suivi_le: x.note_suivi_le ?? null, note_suivi_par: x.note_suivi_par ?? null }]));
/** Pose les trois champs de la note de suivi sur les lignes de v_discussions qui en ont une (les autres n'ont pas ces champs : l'écran lit null). Exportée pour le plan (PERF1 · P5). */
export const avecSuivis = (lignes, suivis) => (lignes ?? []).map((x) => {
  const s = suivis.get(String(x?.decision_id));
  return s ? { ...x, note_suivi: s.note_suivi, note_suivi_le: s.note_suivi_le, note_suivi_par: s.note_suivi_par } : x; // sans note : la ligne reste telle que la base l'a rendue
});

/** Les négociations des articles donnés (lignes brutes, y compris les remplacées : l'écran garde la dernière). Aucun article : rien lu. Vue absente : { lignes: [], absente: true }. */
export async function lireDiscussionsArticles(articles, client) {
  const ids = [...new Set((articles ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];
  if (!ids.length) return { lignes: [], absente: false };
  let c = client;
  if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
  let r;
  const lecture = (async () => c.lire(VUE_DISCUSSIONS, { colonnes: [...COLONNES_DISCUSSIONS], filtres: [['article_fournisseur_id', 'in', ids]], tri: ['decision_id'] }))(); // la lecture principale part la première, les notes de suivi en parallèle
  const suivis = lireSuivis(c, [['article_fournisseur_id', 'in', ids]]);
  try { r = await lecture; } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations incomplète');
  return { lignes: avecSuivis(r?.lignes, await suivis), absente: false };
}

/**
 * TOUTES les lignes de v_discussions (PR 3a : la table des négociations et les cartes de Prix et hausses les lisent en une fois, puis joignent par decision_id dans le navigateur ;
 * pas de lecture par centaines d'identifiants). Vue absente (base sans 052) : { lignes: [], absente: true }. Une panne ou une lecture tronquée lève une erreur.
 */
export async function lireToutesDiscussions(client) {
  let c = client;
  if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
  let r;
  const lecture = (async () => c.lire(VUE_DISCUSSIONS, { colonnes: [...COLONNES_DISCUSSIONS], tri: ['decision_id'] }))(); // la lecture principale part la première, les notes de suivi en parallèle
  const suivis = lireSuivis(c, null);
  try { r = await lecture; } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations incomplète');
  return { lignes: avecSuivis(r?.lignes, await suivis), absente: false };
}

/** v_discussions_resultats (052, ouverte à l'écran en PR 3a pour la sauvegarde) : la somme remboursée de CHAQUE résultat noté, archivés compris (id = l'id du résultat de v_resultats_decisions). */
export const VUE_DISCUSSIONS_RESULTATS = 'v_discussions_resultats';
export const COLONNES_DISCUSSIONS_RESULTATS = Object.freeze(['id', 'decision_id', 'somme_remboursee', 'archive_le']);
export async function lireSommesRemboursees(client) {
  let c = client;
  if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
  let r;
  try { r = await c.lire(VUE_DISCUSSIONS_RESULTATS, { colonnes: [...COLONNES_DISCUSSIONS_RESULTATS], tri: ['id'] }); } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des sommes remboursées incomplète');
  return { lignes: r?.lignes ?? [], absente: false };
}

async function clientDe(client) {
  if (client) return client;
  const a = await acces(); await a.connexionPrete();
  return a.clientBase();
}
/** Les négociations NÉES d'une facture (lignes de v_discussions dont facture_origine_id est cette facture) : les petits bandeaux d'une facture qui ne sonne plus. Vue absente : { lignes: [], absente: true }. */
export async function lireDiscussionsFacture(factureId, client) {
  if (factureId === null || factureId === undefined || String(factureId).trim() === '') return { lignes: [], absente: false };
  const c = await clientDe(client);
  let r;
  const lecture = (async () => c.lire(VUE_DISCUSSIONS, { colonnes: [...COLONNES_DISCUSSIONS], filtres: [['facture_origine_id', 'eq', String(factureId)]], tri: ['decision_id'] }))(); // la lecture principale part la première, les notes de suivi en parallèle
  const suivis = lireSuivis(c, [['facture_origine_id', 'eq', String(factureId)]]);
  try { r = await lecture; } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations de la facture incomplète');
  return { lignes: avecSuivis(r?.lignes, await suivis), absente: false };
}
/** Colonnes de v_negociations (048, déjà ouverte à l'écran) lues ici : le nom de l'article, le fournisseur, l'unité, et la date de fin et la note du résultat noté. */
export const COLONNES_DECISIONS_ECRAN = Object.freeze(['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation', 'reference_fournisseur', 'unite_prix', 'date_fin', 'note']);
/** Les lignes de v_negociations des décisions données (même decision_id que v_discussions). Aucune décision : rien lu. Vue absente : { lignes: [], absente: true }. */
export async function lireNegociationsDecisions(decisions, client) {
  const ids = [...new Set((decisions ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];
  if (!ids.length) return { lignes: [], absente: false };
  const c = await clientDe(client);
  let r;
  try { r = await c.lire('v_negociations', { colonnes: [...COLONNES_DECISIONS_ECRAN], filtres: [['decision_id', 'in', ids]], tri: ['decision_id'] }); } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations incomplète');
  return { lignes: r?.lignes ?? [], absente: false };
}

/** Les gestes de cet écran, par la porte. `actions` : la couche des actions métier (chargée à la demande sinon). */
export async function geste(nom, corps, actions) {
  let a = actions;
  if (!a) { const m = await acces(); await m.connexionPrete(); a = m.actionsBase(); }
  try {
    return await a.appelerActionMetier(nom, corps);
  } catch (e) {
    // Le serveur répond 503 `pas_installe` quand la migration 052 n'est pas faite ; la couche d'accès cache le texte d'une erreur 5xx : on le redit ici, vrai et utile.
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(MESSAGE_PAS_INSTALLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}

/**
 * « Noter le suivi » : la note seule, par la porte (noter_suivi_decision). Base sans 053 : la phrase VRAIE de cette note (pas celle de `geste`, qui parle d'accepter le nouveau prix) ; la saisie n'est pas perdue,
 * la fenêtre reste ouverte. `actions` : la couche des actions métier (chargée à la demande sinon).
 */
export async function noterSuivi(corps, actions) {
  let a = actions;
  if (!a) { const m = await acces(); await m.connexionPrete(); a = m.actionsBase(); }
  try {
    return await a.appelerActionMetier('noter_suivi_decision', corps);
  } catch (e) {
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(MESSAGE_SUIVI_PAS_INSTALLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}

/**
 * L'agence de la facture d'origine, lue À L'OUVERTURE de la fenêtre « Contacter le fournisseur » : factures (id → etablissement_id) puis etablissements_fournisseur (nom_agence, ville).
 * Jamais de téléphone. Rend toujours { texte, raison } : `texte` null et `raison` (la phrase du ⓘ) quand l'agence manque ou ne se lit pas. Ne lève jamais.
 */
export async function lireAgenceFacture(factureId, client) {
  if (factureId === null || factureId === undefined || String(factureId).trim() === '') return { texte: null, raison: TEXTES_CONTACT.agenceSansFacture };
  try {
    const c = await clientDe(client);
    const f = await c.lire('factures', { colonnes: ['id', 'etablissement_id'], filtres: [['id', 'eq', String(factureId)]], tri: ['id'] });
    const etablissement = f?.lignes?.[0]?.etablissement_id;
    if (!etablissement) return { texte: null, raison: TEXTES_CONTACT.agencePasChoisie };
    const e = await c.lire('etablissements_fournisseur', { colonnes: ['id', 'nom_agence', 'ville'], filtres: [['id', 'eq', String(etablissement)]], tri: ['id'] });
    const t = texteAgence(e?.lignes?.[0]);
    return t ? { texte: t, raison: '' } : { texte: null, raison: TEXTES_CONTACT.agencePasChoisie };
  } catch { return { texte: null, raison: TEXTES_CONTACT.agenceIllisible }; }
}

/**
 * La hausse d'un article telle que la carte « Premier / Dernier / Variation » la montre (v_hausses_etat), lue À L'OUVERTURE de la fenêtre « Contacter le fournisseur » d'une ligne sans facture
 * d'origine (retouche R3, 03/12/2026). Rend { prix_premier, date_premier, prix_dernier, date_dernier, variation_pct } ou null (vue absente, panne, article inconnu). Ne lève jamais.
 */
export async function lireHausseArticle(articleId, client) {
  if (articleId === null || articleId === undefined || String(articleId).trim() === '') return null;
  try {
    const c = await clientDe(client);
    const r = await c.lire('v_hausses_etat', { colonnes: ['article_fournisseur_id', 'prix_premier', 'date_premier', 'prix_dernier', 'date_dernier', 'variation_pct'], filtres: [['article_fournisseur_id', 'eq', String(articleId)]], tri: ['article_fournisseur_id'] });
    const x = (r?.lignes ?? []).find((l) => String(l.article_fournisseur_id) === String(articleId));
    return x ? { prix_premier: x.prix_premier ?? null, date_premier: x.date_premier ?? null, prix_dernier: x.prix_dernier ?? null, date_dernier: x.date_dernier ?? null, variation_pct: x.variation_pct ?? null } : null;
  } catch { return null; }
}
