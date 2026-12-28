// AF3b (16/12/2026) : la logique PURE de l'étape « Chantier » (testée en Node : tests/achatsfactures-affectation-logique.test.js). AUCUNE règle d'héritage ici : ce que
// chaque ligne reçoit vient de la vue v_affectation_lignes (migration 100) ; ce qui est posé vient de v_affectation_endroits. On ne fait que compter, grouper et nommer.
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { MOTS_OU } from './affectation-mots.js';
import { chantierAcceptable } from './agences.js';

import { pourcentDeSommes, centimes } from './logique.js';

const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Les endroits posés pour UNE question : { facture, bons: Map(numéro → endroit), lignes: Map(id → endroit) }. `ordre` en nombre. Une rangée sans `question` (anciens jeux d'essai) compte pour « ou ». */
function endroitsDe(endroits, question) {
  const r = { facture: null, bons: new Map(), lignes: new Map() };
  for (const e of endroits ?? []) {
    if ((e.question ?? 'ou') !== question) continue;
    const x = { ...e, ordre: num(e.ordre) };
    if (x.niveau === 'facture') r.facture = x;
    else if (x.niveau === 'bon') r.bons.set(String(x.bon_numero ?? '').trim(), x);
    else if (x.niveau === 'ligne') r.lignes.set(String(x.ligne_id), x);
  }
  return r;
}
/** Les endroits « Où » posés. */
export const endroitsOu = (endroits) => endroitsDe(endroits, 'ou');
/** AF4 : les endroits « Quoi » posés (catégories), même forme. */
export const endroitsQuoi = (endroits) => endroitsDe(endroits, 'quoi');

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
  const montants = rangs.filter((x) => num(x.part_montant_ht) !== null);
  // La règle d'arrondi est celle de la liste des factures (logique.js, pourcentDeSommes : une seule fonction) ; les montants sont additionnés en centimes entiers.
  return pourcentDeSommes({
    nombre: rangs.length, reste: rangs.filter((x) => x.ou === 'a_choisir').length, montants: montants.length,
    total: montants.reduce((t, x) => t + centimes(x.part_montant_ht), 0),
    fait: montants.filter((x) => x.ou !== 'a_choisir').reduce((t, x) => t + centimes(x.part_montant_ht), 0),
  });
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
const chantiersQuiCollent = (chantiers, saisie, garde) => {
  return [...(chantiers ?? [])].filter(garde)
    .filter((c) => correspondSaisie(saisie, [c.nom, exact(c.code), c.client, c.adresse]))
    .sort((a, b) => sansAccents(a.nom).localeCompare(sansAccents(b.nom), 'fr'));
};
export function chantiersOuverts(chantiers, saisie = '') { return chantiersQuiCollent(chantiers, saisie, chantierAcceptable); }

// ------------------------------------------------------------------ AF5a (20/12/2026, migration 136) : le chantier lu sur le bon, proposé
// AUCUNE règle de rapprochement ici : la base dit, pour chaque bon, le chantier à proposer (vue v_chantiers_lus_bons : nom exact ou écriture retenue, jamais « dépôt »,
// jamais un texte qui vise deux chantiers). L'écran ne fait que montrer : à valider, en rappel sous un autre choix, en tête de la liste.
/** Les chantiers FERMÉS (terminés ou suspendus ; un chantier archivé n'est pas montré) qui collent à la saisie : barrés dans la liste, jamais choisissables. */
export function chantiersFermes(chantiers, saisie = '') { return chantiersQuiCollent(chantiers, saisie, (c) => !chantierAcceptable(c) && c.archive !== true); }
/** Les propositions par numéro de bon : Map(numéro → identifiant du chantier proposé). Une rangée sans chantier proposé (dépôt, inconnu, ambigu, fermé) ne propose rien. */
export function propositionsParBon(rangees) {
  const m = new Map();
  for (const r of rangees ?? []) {
    const numero = String(r?.bon_numero ?? '').trim();
    if (numero && r.chantier_propose_id && !m.has(numero)) m.set(numero, String(r.chantier_propose_id));
  }
  return m;
}
/** Le chantier proposé, s'il est dans la liste lue et encore ouvert (sinon null : on ne propose jamais un chantier qu'on ne peut pas choisir). */
export function chantierPropose(chantierId, chantiers) {
  if (!chantierId || !Array.isArray(chantiers)) return null;
  const c = chantiers.find((x) => String(x.id) === String(chantierId));
  return c && chantierAcceptable(c) ? c : null;
}
/**
 * Ce que la case d'un bon montre de sa proposition : null (rien), { mode: 'a_valider' } (la case est « À choisir » : ✨ en pointillés et « ✓ Valider ») ou
 * { mode: 'rappel' } (un autre choix s'applique : « ✨ Proposé : … · Reprendre » dessous). Le chantier proposé déjà en place : rien.
 */
export function etatProposition(chantierId, etatCase, chantiers) {
  const c = chantierPropose(chantierId, chantiers);
  if (!c || !etatCase) return null;
  if (etatCase.reponse === 'a_choisir') return { mode: 'a_valider', chantier: c };
  if (etatCase.reponse === 'chantier' && String(etatCase.chantier_id) === String(c.id)) return null;
  return { mode: 'rappel', chantier: c };
}
/** La liste des chantiers d'un menu : la proposition en premier (si elle colle à la saisie), puis les autres chantiers ouverts, puis les fermés (barrés). */
export function chantiersDuMenu(chantiers, saisie = '', chantierId = null) {
  const propose = chantierPropose(chantierId, chantiers);
  const ouverts = chantiersOuverts(chantiers, saisie);
  const enTete = propose ? ouverts.find((c) => String(c.id) === String(propose.id)) ?? null : null;
  return { propose: enTete, ouverts: enTete ? ouverts.filter((c) => c !== enTete) : ouverts, fermes: chantiersFermes(chantiers, saisie) };
}

/** Les entrées fixes du menu d'une case, dans l'ordre : « À choisir » (toute la facture) ou « ↺ Comme au-dessus » (un bon), puis « Aucun chantier », « Stock ». */
export const entreesFixes = (niveau) => [niveau === 'facture' ? 'a_choisir' : 'comme_au_dessus', 'aucun', 'stock'];

/**
 * Le corps de l'action affecter_facture. `ordreVu` : l'ordre lu de CET endroit (vide si rien n'était posé) ; `chantierIdVu` : le cadre lu (toute la facture, question « ou »).
 * AF3b-2 : une ligne (`ligneId`, `lignePosition` si c'est un entier positif) et un partage (`parts`, déjà mis en forme par partsPourLaPorte).
 * AF4 : `question` = 'ou' (défaut) ou 'quoi' ; une catégorie (`reponse: 'categorie'`, `categorie` = un des huit codes). Le corps « ou » ne change pas.
 */
export function corpsAffectation({ factureId, question = 'ou', niveau, bonNumero = null, ligneId = null, lignePosition = null, reponse, chantierId = null, categorie = null, parts = null, ordreVu = null, chantierIdVu = null }) {
  const corps = { facture_id: factureId, question, niveau, reponse, ordre_vu: Number.isSafeInteger(ordreVu) && ordreVu > 0 ? ordreVu : null };
  if (niveau === 'bon') corps.bon_numero = String(bonNumero ?? '').trim();
  if (niveau === 'ligne') {
    corps.ligne_id = ligneId;
    const pos = num(lignePosition);
    if (Number.isSafeInteger(pos) && pos > 0) corps.ligne_position = pos;
  }
  if (reponse === 'chantier') corps.chantier_id = chantierId;
  if (reponse === 'categorie') corps.categorie = categorie;
  if (reponse === 'partage') corps.parts = parts;
  if (niveau === 'facture' && question === 'ou') corps.chantier_id_vu = chantierIdVu ?? null;
  return corps;
}

/** Pourquoi les cases sont grisées (refus que la porte ferait) : 'facture_refusee' (rejetée), ou null. */
export const blocageAffectation = (f) => (f?.statut === 'refusee' ? 'facture_refusee' : null);

/** La case qui porte la ligne `ligneId` dans les groupes de l'étape : 'bon:<numéro>' si la ligne est dans un bon, sinon 'facture' (« Reste » surligne cette rangée). */
export function caseDeLaLigne(groupes, ligneId) {
  for (const g of groupes ?? []) if (g.type === 'bon' && g.lignes.some((x) => String(x.l.id) === String(ligneId))) return `bon:${String(g.numero ?? '').trim()}`;
  return 'facture';
}

// ------------------------------------------------------------ AF3b-2 (16/12/2026) : ligne par ligne et partage d'une ligne en quantités
// Toujours AUCUNE règle d'héritage : ce qu'une ligne reçoit vient de la vue ; on lit seulement ce qui est posé sur la ligne elle-même.

/** Une ligne a son propre choix (ou un partage) : posé à son niveau, autre que « Comme au-dessus », sur une ligne encore présente. */
export const ligneDifferente = (endroitLigne) => Boolean(endroitLigne && endroitLigne.reponse !== 'comme_au_dessus' && endroitLigne.endroit_existe !== false);
/** Combien de lignes d'un groupe ont leur propre choix ou un partage (« N lignes différentes »). `posesLignes` : endroitsOu(...).lignes ; `posesQuoi` (24/12/2026) : endroitsQuoi(...).lignes, une réponse propre à l'une OU l'autre question compte une fois. */
export const lignesDifferentes = (groupe, posesLignes, posesQuoi = null, autre = () => false) => (groupe?.lignes ?? []).filter((x) => x.l?.id && (ligneDifferente(posesLignes?.get(String(x.l.id))) || ligneDifferente(posesQuoi?.get(String(x.l.id))) || autre(String(x.l.id)))).length; // `autre` (245) : sa propre tâche
/** La clé d'un groupe : 'bon:<numéro>', 'toutes' (sans bon lisible) ou 'autres' (lignes hors bon). */
export const cleGroupe = (g) => (g.type === 'bon' ? `bon:${String(g.numero ?? '').trim()}` : g.type);
/**
 * Un groupe montre-t-il les deux cases sur TOUTES ses lignes ? Seulement quand la personne l'a demandé (« … » / « Replier »). 24/12/2026 : plus jamais tout seul ; une ligne différente
 * montre sa propre liste sans ouvrir les autres, qui disent « comme le bon » (ou « comme la facture »).
 */
export const groupeOuvert = (g, choixPersonne) => choixPersonne?.get(cleGroupe(g)) === true;

/**
 * La case d'une ligne. Choix propre : « ici » (un partage : « N parts », ou « À choisir » + ⓘ s'il est à refaire). Sinon la valeur LUE dans la vue (première rangée de la
 * ligne) : « comme au-dessus », ou « à faire » quand elle est à choisir ; sans rangée, la valeur de la case du dessus (`vDessus`).
 */
export function etatCaseLigne(endroitLigne, parts, vDessus) {
  const rangs = parts ?? [];
  if (ligneDifferente(endroitLigne)) {
    if (endroitLigne.reponse === 'partage') {
      const aRevoir = Boolean(rangs[0]?.partage_a_revoir);
      const nbParts = Array.isArray(endroitLigne.parts) ? endroitLigne.parts.length : rangs.length;
      return { reponse: 'partage', chantier_id: null, style: aRevoir ? 'afaire' : 'ici', propre: true, nbParts, aRevoir };
    }
    return { reponse: endroitLigne.reponse, chantier_id: endroitLigne.chantier_id ?? null, style: 'ici', propre: true, nbParts: 0, aRevoir: false };
  }
  const v = rangs[0] ? { reponse: rangs[0].ou, chantier_id: rangs[0].chantier_id ?? null } : { reponse: vDessus?.reponse ?? 'a_choisir', chantier_id: vDessus?.chantier_id ?? null };
  return { ...v, style: v.reponse === 'a_choisir' ? 'afaire' : 'dessus', propre: false, nbParts: 0, aRevoir: false };
}

/**
 * Ce que « Reste » surligne pour la ligne `ligneId` : la ligne elle-même si son groupe montre ses cases (`estOuvert(groupe)`), sinon la case de son bon replié, sinon
 * « Toute la facture ».
 */
export function cibleReste(groupes, ligneId, estOuvert) {
  for (const g of groupes ?? []) {
    if (!g.lignes.some((x) => String(x.l.id) === String(ligneId))) continue;
    if (estOuvert(g)) return `ligne:${ligneId}`;
    return g.type === 'bon' ? cleGroupe(g) : 'facture';
  }
  return 'facture';
}

// ---- La fenêtre de partage (quantités) : petites règles de saisie, sans aucun montant (les montants des parts viennent de la vue, au centime).
const arrondi = (n) => Math.round(n * 1e6) / 1e6;
/** Une quantité tapée : « 2,5 » ou « 2.5 » ; vide ou illisible : null. */
export function lireQuantite(texte) {
  const t = String(texte ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!t || !/^-?\d*\.?\d+$|^-?\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
/** La destination d'une part dans la fenêtre : 'aucun' | 'stock' | 'chantier:<id>' | '' (à choisir). */
export const codeDestination = (ou, chantierId) => (ou === 'chantier' ? (chantierId ? `chantier:${chantierId}` : '') : ou === 'stock' || ou === 'aucun' ? ou : '');
/** Une seule part se remplit seule : la dernière, tant qu'on ne l'a pas tapée. */
export function remplirDerniere(parts, cible) {
  const d = parts.length - 1;
  if (d < 1 || parts[d].touchee) return parts;
  const autres = parts.slice(0, d).reduce((s, p) => s + (Number(p.quantite) || 0), 0);
  parts[d] = { ...parts[d], quantite: arrondi(Math.max(0, cible - autres)) };
  return parts;
}
/**
 * Les parts au départ. Partage déjà posé : ses parts, la dernière se remet à suivre le reste. Sinon 2 parts : la moitié arrondie en dessous sur la destination actuelle de
 * la ligne (si elle est permise dans la fenêtre : `permises`, liste des codes), le reste sur la 2e (à choisir).
 */
export function partsDeDepart({ quantite, partsPosees = null, destination = null, permises = null }) {
  const permis = (code) => (code && (!permises || permises.includes(code)) ? code : '');
  if (Array.isArray(partsPosees) && partsPosees.length >= 2) {
    const parts = partsPosees.map((p) => ({ quantite: Number(p.quantite) || 0, destination: permis(codeDestination(p.ou, p.chantier_id)), touchee: true }));
    parts[parts.length - 1].touchee = false;
    return remplirDerniere(parts, quantite);
  }
  const moitie = quantite >= 2 ? Math.floor(quantite / 2) : arrondi(quantite / 2);
  return [{ quantite: moitie, destination: permis(destination), touchee: true }, { quantite: arrondi(quantite - moitie), destination: '', touchee: false }];
}
/** « + Ajouter une part » : une dernière part qui se remplissait seule est coupée en deux ; sinon une part vide est ajoutée (la dernière suit le reste). 20 parts au plus. */
export function ajouterPart(parts, cible) {
  if (parts.length >= PARTS_MAX_ECRAN) return parts;
  const der = parts[parts.length - 1];
  if (der && !der.touchee && parts.length > 1) {
    const tout = Number(der.quantite) || 0;
    const a = tout >= 2 && Number.isInteger(tout) ? Math.floor(tout / 2) : arrondi(tout / 2);
    return [...parts.slice(0, -1), { ...der, quantite: a, touchee: true }, { quantite: arrondi(tout - a), destination: '', touchee: false }];
  }
  return remplirDerniere([...parts, { quantite: 0, destination: '', touchee: false }], cible);
}
/** Retirer une part : la nouvelle dernière se remet à suivre le reste. */
export function retirerPart(parts, i, cible) {
  const reste = parts.filter((_, k) => k !== i).map((p) => ({ ...p }));
  if (reste.length) reste[reste.length - 1].touchee = false;
  return remplirDerniere(reste, cible);
}
export const PARTS_MAX_ECRAN = 20;
/**
 * Le partage peut-il s'enregistrer ? { somme, ok, raison } ; `raison` : la clé de MOTS_ETAPE ou { manque | trop: écart } (phrase écrite par l'écran).
 * Ordre : nombre de parts, part à 0, total, destination manquante, destination en double (la base refait tout).
 */
export function verifierPartage(parts, cible) {
  const somme = arrondi(parts.reduce((s, p) => s + (Number(p.quantite) || 0), 0));
  if (parts.length < 2) return { somme, ok: false, raison: 'partUneSeule' };
  if (parts.length > PARTS_MAX_ECRAN) return { somme, ok: false, raison: 'partTropDeParts' };
  if (parts.some((p) => !(Number(p.quantite) > 0))) return { somme, ok: false, raison: 'partNulle' };
  if (Math.abs(somme - cible) > 1e-9) return { somme, ok: false, raison: somme < cible ? { manque: arrondi(cible - somme) } : { trop: arrondi(somme - cible) } };
  if (parts.some((p) => !p.destination)) return { somme, ok: false, raison: 'partSansDestination' };
  if (new Set(parts.map((p) => p.destination)).size !== parts.length) return { somme, ok: false, raison: 'partEnDouble' };
  return { somme, ok: true, raison: null };
}
/** Les parts envoyées à la porte : { ou, chantier_id (seulement pour un chantier), quantite (nombre) }. */
export function partsPourLaPorte(parts) {
  return parts.map((p) => {
    const code = p.destination ?? codeDestination(p.ou, p.chantier_id);
    const quantite = Number(p.quantite);
    if (code.startsWith('chantier:')) return { ou: 'chantier', chantier_id: code.slice('chantier:'.length), quantite };
    return { ou: code, quantite };
  });
}

// ------------------------------------------------------------ AF4 (18/12/2026) : l'étape « Catégories » (« Quoi ? »)
// Toujours AUCUNE règle d'héritage : `categorie`, `categorie_vient_de` et `categorie_utile` viennent de v_affectation_lignes. On compte, on nomme, on affiche.

/** Les « morceaux » à catégoriser : une ligne (toutes ses parts comptent ensemble) ou, sur une facture sans ligne, toute la facture. Le « reste non réparti » n'est pas une ligne. */
function morceauxCategories(lignes) {
  const m = new Map();
  for (const x of lignes ?? []) {
    if (x.rangee !== 'ligne' && x.rangee !== 'toute_la_facture') continue;
    const cle = x.rangee === 'ligne' ? `ligne:${x.ligne_id}` : 'facture';
    let g = m.get(cle);
    if (!g) { g = { cle, ligneId: x.rangee === 'ligne' ? String(x.ligne_id) : null, position: num(x.position) ?? Infinity, montant: null, faite: false }; m.set(cle, g); }
    // La valeur de la ligne est la même sur toutes ses parts : une seule suffit ; les montants des parts s'additionnent.
    g.faite = Boolean(x.categorie) || x.categorie_utile === false;
    const mt = centimes(x.part_montant_ht); // en centimes entiers (même somme que la base, migration 135)
    if (mt !== null) g.montant = (g.montant ?? 0) + mt;
  }
  return [...m.values()];
}

/**
 * Une ligne est « faite » pour les catégories si elle a une catégorie (la sienne, ou reprise d'un bon ou de la facture) OU si elle n'en a pas besoin (toutes ses parts vont
 * sur « Aucun chantier » : `categorie_utile` faux). Une ligne dont le chantier est encore « À choisir » n'est PAS faite tant qu'elle n'a pas de catégorie.
 */
export const categorieFaite = (rangee) => Boolean(rangee?.categorie) || rangee?.categorie_utile === false;

/** Le rond « Catégories » : même règle (arrondi en dessous, 99 au plus tant qu'il reste quelque chose, 100 seulement s'il ne reste rien, `pct` null sans montant lu) que `pourcentageChantiers`, par ligne. */
export function pourcentageCategories(lignes) {
  // AF4c (18/12/2026) : une facture sans aucune ligne lue n'a pas de catégorie à choisir : donnée manquante (« – ⓘ »), jamais « 0 % ». La raison passe avant « pas de montant ».
  if (!(lignes ?? []).some((x) => x.rangee === 'ligne')) return { pct: null, complet: false, raison: 'sans_ligne' };
  const morceaux = morceauxCategories(lignes);
  const montants = morceaux.filter((g) => g.montant !== null);
  const r = pourcentDeSommes({
    nombre: morceaux.length, reste: morceaux.filter((g) => !g.faite).length, montants: montants.length,
    total: montants.reduce((t, g) => t + g.montant, 0), fait: montants.filter((g) => g.faite).reduce((t, g) => t + g.montant, 0),
  });
  return r.pct === null ? { ...r, raison: 'sans_montant' } : r;
}

/** « Reste : N lignes à choisir » pour les catégories : N = lignes pas faites ; `premiere` : la première par position ({ type: 'ligne', ligneId }), ou { type: 'facture' } (facture sans ligne). */
export function resteACategoriser(lignes) {
  const afaire = morceauxCategories(lignes).filter((g) => !g.faite);
  if (!afaire.length) return { n: 0, premiere: null };
  const lignesAFaire = afaire.filter((g) => g.ligneId !== null).sort((a, b) => a.position - b.position);
  return { n: afaire.length, premiere: lignesAFaire.length ? { type: 'ligne', ligneId: lignesAFaire[0].ligneId } : { type: 'facture' } };
}

/** La case « Quoi » de toute la facture : la catégorie posée à son niveau, sinon « à choisir ». `categorie` : le code. */
export function etatCaseQuoiFacture(endroitFacture) {
  const code = endroitFacture?.reponse === 'categorie' ? endroitFacture.categorie ?? null : null;
  return { categorie: code, style: code ? 'ici' : 'afaire' };
}
/** La case « Quoi » d'un bon : sa catégorie propre (« ici »), sinon celle de toute la facture reprise (« dessus »), sinon « à choisir ». Un bon qui n'est plus sur la facture se lit comme au-dessus. */
export function etatCaseQuoiBon(endroitBon, etatFacture) {
  if (endroitBon && endroitBon.reponse === 'categorie' && endroitBon.endroit_existe !== false && endroitBon.categorie) return { categorie: endroitBon.categorie, style: 'ici', propre: true };
  return { categorie: etatFacture.categorie, style: etatFacture.categorie ? 'dessus' : 'afaire', propre: false };
}
/**
 * La case « Quoi » d'une ligne, LUE dans la vue (première rangée de la ligne) : `categorie_vient_de` ligne = choisie ici, bon ou facture = reprise d'au-dessus, rien = à choisir.
 * `sans: true` : la ligne n'a pas de catégorie utile (« – ⓘ »). `manque: true` : la ligne n'a aucune rangée dans la vue.
 */
export function etatCaseQuoiLigne(parts) {
  const r = (parts ?? [])[0];
  if (!r) return { manque: true, sans: false, categorie: null, style: 'afaire', propre: false };
  if (r.categorie_utile === false) return { manque: false, sans: true, categorie: r.categorie ?? null, style: 'afaire', propre: false };
  if (r.categorie && r.categorie_vient_de === 'ligne') return { manque: false, sans: false, categorie: r.categorie, style: 'ici', propre: true };
  if (r.categorie) return { manque: false, sans: false, categorie: r.categorie, style: 'dessus', propre: false };
  return { manque: false, sans: false, categorie: null, style: 'afaire', propre: false };
}

// ------------------------------------------------------------ 24/12/2026 : une seule étape, « 3 · Chantier » (le chantier puis la catégorie)
/**
 * Les morceaux de la facture et ce qu'il leur manque, lus dans v_affectation_lignes :
 *  - une ligne (toutes ses parts ensemble) : `ou` tant qu'une part est « à choisir », sinon `quoi` tant qu'elle n'a pas de catégorie (`categorie_utile` faux : aucune à choisir) ;
 *  - le reste non réparti (`reste`) et la facture sans ligne (`toute_la_facture`) : `ou` seulement, aucune catégorie n'est demandée.
 * `manque` : 'ou' | 'quoi' | null (fait). `montant` en centimes entiers, null si rien n'est lu.
 */
export function morceauxEtape(lignes) {
  const m = new Map();
  for (const x of lignes ?? []) {
    const ligne = x.rangee === 'ligne';
    const cle = ligne ? `ligne:${x.ligne_id}` : String(x.rangee);
    let g = m.get(cle);
    if (!g) { g = { cle, ligneId: ligne ? String(x.ligne_id) : null, position: ligne ? num(x.position) ?? Infinity : Infinity, montant: null, manque: null }; m.set(cle, g); }
    if (x.ou === 'a_choisir') g.manque = 'ou';
    else if (ligne && g.manque === null && !categorieFaite(x)) g.manque = 'quoi';
    const mt = centimes(x.part_montant_ht);
    if (mt !== null) g.montant = (g.montant ?? 0) + mt;
  }
  return [...m.values()];
}

/** Le rond « 3 · Chantier » : la part du montant des morceaux FAITS, avec la règle d'arrondi commune (jamais 100 tant qu'il reste quelque chose). Sans montant lu : `pct` null, raison `sans_montant`. */
export function pourcentageEtape(lignes) {
  const morceaux = morceauxEtape(lignes);
  const montants = morceaux.filter((g) => g.montant !== null);
  const somme = (liste) => liste.reduce((t, g) => t + g.montant, 0);
  const r = pourcentDeSommes({ nombre: morceaux.length, reste: morceaux.filter((g) => g.manque).length, montants: montants.length, total: somme(montants), fait: somme(montants.filter((g) => !g.manque)) });
  return r.pct === null ? { ...r, raison: 'sans_montant' } : r;
}

/** « Reste : N lignes à choisir » : N = morceaux pas faits ; `premiere` : la première par position ({ type: 'ligne', ligneId, question } ou { type: 'facture', question }), null si N = 0. */
export function resteEtape(lignes) {
  const afaire = morceauxEtape(lignes).filter((g) => g.manque);
  if (!afaire.length) return { n: 0, premiere: null };
  const [p] = afaire.filter((g) => g.ligneId !== null).sort((a, b) => a.position - b.position);
  return { n: afaire.length, premiere: p ? { type: 'ligne', ligneId: p.ligneId, question: p.manque } : { type: 'facture', question: 'ou' } };
}

/**
 * Pourquoi la case catégorie d'un endroit est grisée : 'choisir' (pas de chantier, ni ici ni au-dessus ; ligne partagée : une part à choisir), 'valider' (un chantier est proposé ici et pas
 * encore validé), 'sans' (« Aucun chantier » : pas de catégorie), ou null (la case s'ouvre ; « Stock » compte comme choisi). `reponses` : la réponse « où » de l'endroit, ou celles des parts.
 * Règle d'écran : la base n'interdit pas une catégorie sans chantier.
 */
export function griseCategorie(reponses, { aValider = false } = {}) {
  const r = [reponses].flat();
  if (!r.length || r.includes('a_choisir')) return aValider ? 'valider' : 'choisir';
  return r.every((x) => x === 'aucun') ? 'sans' : null;
}

/** Une étape gardée dans un onglet : l'ancienne étape « Catégories » s'ouvre comme « Chantier ». */
export const etapeGardee = (quelle) => (quelle === 'categories' ? 'chantiers' : quelle);

/** Le message sous les ronds : 'reste' (il reste des morceaux à faire), 'tout' (tout est affecté), ou null (aucune ligne : rien à dire). Les bons de livraison (rond 2) ne comptent pas. */
export function etatSousRonds({ reste, vide = false }) {
  if (vide) return null;
  return reste > 0 ? 'reste' : 'tout';
}
