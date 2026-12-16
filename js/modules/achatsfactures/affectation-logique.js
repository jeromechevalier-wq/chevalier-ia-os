// AF3b (16/12/2026) : la logique PURE de l'étape « Chantiers » (testée en Node : tests/achatsfactures-affectation-logique.test.js). AUCUNE règle d'héritage ici : ce que
// chaque ligne reçoit vient de la vue v_affectation_lignes (migration 100) ; ce qui est posé vient de v_affectation_endroits. On ne fait que compter, grouper et nommer.
import { MOTS_OU } from './affectation-mots.js';
import { chantierAcceptable } from './agences.js';

const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Les endroits « Où » posés : { facture, bons: Map(numéro → endroit), lignes: Map(id → endroit) }. `ordre` en nombre. */
export function endroitsOu(endroits) {
  const r = { facture: null, bons: new Map(), lignes: new Map() };
  for (const e of endroits ?? []) {
    if (e.question && e.question !== 'ou') continue;
    const x = { ...e, ordre: num(e.ordre) };
    if (x.niveau === 'facture') r.facture = x;
    else if (x.niveau === 'bon') r.bons.set(String(x.bon_numero ?? '').trim(), x);
    else if (x.niveau === 'ligne') r.lignes.set(String(x.ligne_id), x);
  }
  return r;
}

/**
 * La valeur de la case « Toute la facture » : lue sur une rangée de la vue qui la reprend (d'où vient = facture, cadre « Chantier » ou rien) ; si aucune rangée ne la
 * reprend (toutes les lignes ont un choix plus proche), la réponse posée par une personne, sinon le cadre « Chantier » lu sur la fiche, sinon « à choisir ».
 * `vient` : 'facture' (posée à l'étape) | 'cadre_chantier' | 'rien'.
 * Ce n'est PAS la règle d'héritage : la vue v_affectation_lignes donne déjà la réponse de toute la facture sur chaque rangée qui la reprend. Les deux replis ne servent
 * que quand aucune rangée ne la reprend (chaque ligne a un choix plus bas) ; ils lisent ce qui est posé, sans rien déduire. À remplacer par une colonne de la vue
 * (`.github/A-FAIRE.md` : « exposer la réponse de toute la facture dans une vue »). Les trois cas sont verrouillés par le test AF3b.3b.
 */
export function valeurFacture(lignes, endroitFacture, chantierIdCadre) {
  const r = (lignes ?? []).find((x) => ['facture', 'cadre_chantier', 'rien'].includes(x.ou_vient_de));
  if (r) return { reponse: r.ou, chantier_id: r.chantier_id ?? null, vient: r.ou_vient_de };
  if (endroitFacture && endroitFacture.origine === 'personne') return { reponse: endroitFacture.reponse, chantier_id: endroitFacture.chantier_id ?? null, vient: 'facture' };
  if (chantierIdCadre) return { reponse: 'chantier', chantier_id: chantierIdCadre, vient: 'cadre_chantier' };
  return { reponse: 'a_choisir', chantier_id: null, vient: 'rien' };
}

/** Le style d'une case : 'afaire' (« À choisir », trait plein jaune + le mot), 'ici' (choisie ici, trait plein), 'dessus' (reprise d'au-dessus, pointillé gris). */
export function etatCaseFacture(v) {
  return { reponse: v.reponse, chantier_id: v.chantier_id, style: v.reponse === 'a_choisir' ? 'afaire' : 'ici' };
}
/** Un bon dont le choix ne s'applique à aucune ligne (`endroit_existe === false`, bon plus sur la facture) se lit « comme au-dessus » : son choix est dit sous le tableau. */
export function etatCaseBon(endroitBon, vFacture) {
  if (endroitBon && endroitBon.reponse !== 'comme_au_dessus' && endroitBon.endroit_existe !== false) return { reponse: endroitBon.reponse, chantier_id: endroitBon.chantier_id ?? null, style: 'ici', propre: true };
  return { reponse: vFacture.reponse, chantier_id: vFacture.chantier_id, style: vFacture.reponse === 'a_choisir' ? 'afaire' : 'dessus', propre: false };
}

/**
 * Les groupes du tableau de l'étape, dans l'ordre de la facture : un groupe par bon (`bons` = bonsDe(...), positions 1 à n), puis « Autres lignes (sans bon) » ;
 * sans bon lisible, un seul groupe « Lignes de la facture ». Chaque ligne garde sa position d'affichage (index + 1), comme le tableau « Les lignes ».
 */
export function groupesEtape(lignes, bons) {
  const liste = (lignes ?? []).map((l, i) => ({ l, rang: i + 1 }));
  if (!bons?.length) return liste.length ? [{ type: 'toutes', lignes: liste }] : [];
  const pris = new Set();
  const groupes = bons.map((b) => {
    const dedans = liste.filter((x) => !pris.has(x.rang) && x.rang >= b.premiere_ligne && x.rang <= b.derniere_ligne);
    dedans.forEach((x) => pris.add(x.rang));
    return { type: 'bon', bon: b, numero: b.numero, lignes: dedans };
  });
  const autres = liste.filter((x) => !pris.has(x.rang));
  return autres.length ? [...groupes, { type: 'autres', lignes: autres }] : groupes;
}

/** Les parts d'une ligne (une rangée par part, dans l'ordre de la vue). */
export const partsDeLigne = (lignes, ligneId) => (lignes ?? []).filter((x) => x.rangee === 'ligne' && String(x.ligne_id) === String(ligneId));

/**
 * Le rond « Chantiers » : part du montant HT dont la destination n'est pas « à choisir » (somme des `part_montant_ht`, avec leur signe : une remise en ligne
 * négative compte en moins, comme sur la facture), arrondie en dessous et bornée entre 0 et 99 tant qu'il reste quelque chose ; 100 seulement s'il ne reste rien.
 * `pct` null si aucun montant n'est lu ou si le total n'est pas positif (l'écran dit « – ⓘ »). `complet` : plus rien à choisir.
 */
export function pourcentageChantiers(lignes) {
  const rangs = lignes ?? [];
  const reste = rangs.some((x) => x.ou === 'a_choisir');
  const montants = rangs.filter((x) => num(x.part_montant_ht) !== null);
  const total = montants.reduce((s, x) => s + num(x.part_montant_ht), 0);
  if (!montants.length || !(total > 0)) return { pct: null, complet: rangs.length > 0 && !reste };
  if (!reste) return { pct: 100, complet: true };
  const fait = montants.filter((x) => x.ou !== 'a_choisir').reduce((s, x) => s + num(x.part_montant_ht), 0);
  return { pct: Math.max(0, Math.min(99, Math.floor((fait / total) * 100))), complet: false };
}

/**
 * « Reste : N lignes à choisir » : N = lignes dont une part est « à choisir », plus 1 si le reste non réparti de la facture (ou la facture sans ligne) l'est.
 * `premiere` : la première à montrer ({ type: 'ligne', ligneId } par position, sinon { type: 'facture' }), null si N = 0.
 */
export function resteAChoisir(lignes) {
  const rangs = lignes ?? [];
  const parLigne = new Map();
  for (const x of rangs) if (x.rangee === 'ligne' && x.ou === 'a_choisir' && !parLigne.has(String(x.ligne_id))) parLigne.set(String(x.ligne_id), num(x.position) ?? Infinity);
  const facture = rangs.some((x) => x.rangee !== 'ligne' && x.ou === 'a_choisir');
  const n = parLigne.size + (facture ? 1 : 0);
  if (!n) return { n: 0, premiere: null };
  if (!parLigne.size) return { n, premiere: { type: 'facture' } };
  const [ligneId] = [...parLigne.entries()].sort((a, b) => a[1] - b[1])[0];
  return { n, premiere: { type: 'ligne', ligneId } };
}

/** Les choix faits plus bas (bon ou ligne, hors « Comme au-dessus »), sur un endroit encore présent : leurs clés ('bon:<numéro>', 'ligne:<id>'). */
export function choixPlusBas(endroits) {
  return (endroits ?? []).filter((e) => (!e.question || e.question === 'ou') && (e.niveau === 'bon' || e.niveau === 'ligne') && e.reponse !== 'comme_au_dessus' && e.endroit_existe !== false)
    .map((e) => (e.niveau === 'bon' ? `bon:${String(e.bon_numero ?? '').trim()}` : `ligne:${e.ligne_id}`));
}
/** Les choix posés sur un bon qui n'est plus sur la facture (lecture seule, une ligne sous le tableau). */
export const choixOrphelins = (endroits) => (endroits ?? []).filter((e) => (!e.question || e.question === 'ou') && e.niveau === 'bon' && e.reponse !== 'comme_au_dessus' && e.endroit_existe === false);

/** Le nom d'une destination : le chantier (nom de la liste, sinon « Chantier inconnu »), « Stock », « Aucun chantier », « À choisir » (ou « à choisir » en gris). */
export function libelleDestination(reponse, chantierId, nomChantier, { minuscule = false } = {}) {
  if (reponse === 'chantier') return nomChantier(chantierId);
  if (reponse === 'stock') return MOTS_OU.stock;
  if (reponse === 'aucun') return MOTS_OU.aucun;
  return minuscule ? MOTS_OU.a_choisir.toLowerCase() : MOTS_OU.a_choisir;
}

/** Les destinations de toute la facture, sans doublon : les chantiers dans l'ordre de la facture, puis Stock, Aucun chantier, À choisir. */
export function destinationsFacture(lignes) {
  const vues = new Map();
  for (const x of lignes ?? []) {
    const cle = x.ou === 'chantier' ? `chantier:${x.chantier_id}` : x.ou;
    if (!vues.has(cle)) vues.set(cle, { reponse: x.ou, chantier_id: x.ou === 'chantier' ? x.chantier_id : null });
  }
  const rang = (d) => ({ chantier: 0, stock: 1, aucun: 2 }[d.reponse] ?? 3);
  return [...vues.values()].sort((a, b) => rang(a) - rang(b));
}

/** Les chantiers proposés dans le menu : seulement ceux qui acceptent une facture (ouverts, non archivés), triés par nom, filtrés par la saisie (chaque mot). */
export function chantiersOuverts(chantiers, saisie = '') {
  const mots = sansAccents(saisie).split(/\s+/).filter(Boolean);
  return [...(chantiers ?? [])].filter(chantierAcceptable)
    .filter((c) => mots.every((m) => sansAccents(`${c.nom ?? ''} ${c.code ?? ''} ${c.client ?? ''} ${c.adresse ?? ''}`).includes(m)))
    .sort((a, b) => sansAccents(a.nom).localeCompare(sansAccents(b.nom), 'fr'));
}

/** Les entrées fixes du menu d'une case, dans l'ordre : « À choisir » (toute la facture) ou « ↺ Comme au-dessus » (un bon), puis « Aucun chantier », « Stock ». */
export const entreesFixes = (niveau) => [niveau === 'facture' ? 'a_choisir' : 'comme_au_dessus', 'aucun', 'stock'];

/** Le corps de l'action affecter_facture (question « Où »). `ordreVu` : l'ordre lu de CET endroit (vide si rien n'était posé) ; `chantierIdVu` : le cadre lu (toute la facture). */
export function corpsAffectation({ factureId, niveau, bonNumero = null, reponse, chantierId = null, ordreVu = null, chantierIdVu = null }) {
  const corps = { facture_id: factureId, question: 'ou', niveau, reponse, ordre_vu: Number.isSafeInteger(ordreVu) && ordreVu > 0 ? ordreVu : null };
  if (niveau === 'bon') corps.bon_numero = String(bonNumero ?? '').trim();
  if (reponse === 'chantier') corps.chantier_id = chantierId;
  if (niveau === 'facture') corps.chantier_id_vu = chantierIdVu ?? null;
  return corps;
}

/** Pourquoi les cases sont grisées (refus que la porte ferait) : 'facture_refusee' (rejetée), 'facture_archivee', ou null. */
export const blocageAffectation = (f) => (f?.statut === 'refusee' ? 'facture_refusee' : f?.archivee_le ? 'facture_archivee' : null);

/** La case qui porte la ligne `ligneId` dans les groupes de l'étape : 'bon:<numéro>' si la ligne est dans un bon, sinon 'facture' (« Reste » surligne cette rangée). */
export function caseDeLaLigne(groupes, ligneId) {
  for (const g of groupes ?? []) if (g.type === 'bon' && g.lignes.some((x) => String(x.l.id) === String(ligneId))) return `bon:${String(g.numero ?? '').trim()}`;
  return 'facture';
}
