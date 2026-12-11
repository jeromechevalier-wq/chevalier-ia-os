// Module Achats « Fournisseurs » : règles pures (aucun réseau, aucun écran). Refonte PR A15-2 (29/11/2026) : UNE ligne par fournisseur, l'état de chacun de ses IBAN
// calculé par LA fonction commune `etatIban` (js/modules/achatsfactures/controles.js), avec les mots du lexique IBAN de docs/consignes-ui.md.
// « IBAN vérifié » ne veut JAMAIS dire « fournisseur sûr » : une vérification dit seulement qu'une personne a vérifié cet IBAN pour ce fournisseur.
import { STATUTS_FOURNISSEUR, STATUTS_EN_COURS, STATUTS_VUE_NEGOCIATIONS, LIBELLES_STATUT, articlesAuxStatuts } from '../achatscommun/statuts-fournisseurs.js';
export { STATUTS_FOURNISSEUR, STATUTS_EN_COURS, STATUTS_VUE_NEGOCIATIONS, LIBELLES_STATUT, articlesAuxStatuts };
import { ETATS_IBAN, etatIban, ibanValide, normaliserIban } from '../achatsfactures/controles.js';
import { aVerifier, cibleIban, nomVerifieAilleurs } from '../achatscommun/gestes-iban.js';
import { moisAvant } from '../achatscommun/periode.js';
import { etatAvecBase, etatBaseConnu } from '../achatscommun/ibans-saisis.js';

export { ibanValide, normaliserIban };

// ------------------------------------------------------------------ outils de texte et de date

/** Minuscules, sans accents ni ligatures courantes : « Électro » et « electro » se valent. */
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

const FUSEAU = 'Europe/Paris';

/** Date sans heure (AAAA-MM-JJ) : écrite telle quelle, jamais convertie en fuseau (sinon décalage d'un jour). Un horodatage complet est converti en date de Paris. */
export const dateFr = (valeur) => {
  if (!valeur) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valeur).toLocaleDateString('fr-FR', { timeZone: FUSEAU });
};

/** Date du jour au format AAAA-MM-JJ, en heure de Paris (nom des fichiers exportés). */
export const dateJourFichier = (quand = new Date()) => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(quand).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
};

/** IBAN affiché par groupes de 4 (lecture facile au téléphone). */
export const ibanLisible = (iban) => (normaliserIban(iban) ?? String(iban ?? '')).replace(/(.{4})/g, '$1 ').trim();

// ------------------------------------------------------------------ les états (mots du lexique)

/** Les états, du plus risqué au moins risqué : c'est l'ordre du tri et celui qui choisit la pastille d'un fournisseur (son IBAN le plus à risque).
 *  11/12/2026 : « IBAN masqué (prélèvement) » et « IBAN connu par l'historique » (sans alerte), entre « Ancien IBAN » et « IBAN vérifié ». */
export const ETATS_FOURNISSEUR = Object.freeze(['faux', 'suspect', 'a_verifier', 'ancien', 'masque', 'connu', 'verifie']);
export const LIBELLE_ETAT_FOURNISSEUR = Object.freeze(Object.fromEntries(ETATS_FOURNISSEUR.map((e) => [e, ETATS_IBAN[e].mot])));
const RANG = Object.fromEntries(ETATS_FOURNISSEUR.map((e, i) => [e, i]));
export const rangEtat = (e) => RANG[e] ?? ETATS_FOURNISSEUR.length;

const instant = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isNaN(t) ? -Infinity : t; };
const plusRecente = (a, b) => (instant(a) >= instant(b) ? a : b);

// ------------------------------------------------------------------ une ligne par IBAN
// Une « ligne à vérifier » vient de la vue `fournisseurs_a_verifier` : { fournisseur_id, siren, nom, iban, nb_factures, derniere_facture_le, a_une_facture_acceptee,
//   vu_seulement_sur_refusee, facture_a_confirmer, revoque_le, motif_revocation, confirme_pour_autre_siren, vu_chez_autre_siren }.
// Une « vérification » vient de la table `ibans_confirmes` (avec le nom du fournisseur) ; une « déclaration » de la table `ibans_faux` (019 ; avec le nom).

const cleCouple = (fournisseurId, iban) => `${fournisseurId}|${normaliserIban(iban) ?? iban}`;

/**
 * Une ligne par couple (fournisseur, IBAN), vu sur une facture (vue), vérifié un jour (vérifications) ou déclaré faux (déclarations).
 * Ligne : { cle, fournisseurId, nom, siren, iban, etat, code, raison, nbFactures (null si l'IBAN n'est connu que par une vérification ou une déclaration),
 *           derniere (dernière facture), vuLe (le plus récent : facture, vérification ou déclaration), verifieLe (vérification active), factureId, verificationId }.
 * `verifications` : TOUTES les vérifications lues (celles des autres fournisseurs servent à dire « vérifié pour un autre fournisseur »). `faux` : les IBAN déclarés faux.
 * A78 (037) : `surRefusee` (la vue dit `vu_seulement_sur_refusee` et aucune facture à vérifier n'existe pour ce couple), `fauxAilleurs` (en plus, déclaré faux pour un
 * AUTRE SIREN) et `nomAilleurs` (le nom du fournisseur pour qui il est déjà vérifié, ou null) : la fenêtre en tire ses avertissements.
 * `historique` (11/12/2026) : l'historique de l'espace (achatscommun/ibans-faux.js) ; null = pas de mise en service réglée ou lecture impossible (comme avant).
 */
export function lignesIban(file, verifications, faux = [], saisis = [], historique = null) {
  const couples = new Map();
  const ajouter = (fournisseurId, siren, nom, iban) => {
    const k = cleCouple(fournisseurId, iban);
    if (!couples.has(k)) couples.set(k, { cle: k, fournisseurId, siren, nom: nom ?? null, iban: normaliserIban(iban) ?? iban, nbFactures: null, derniere: null, vuLe: null, factureId: null, vuAilleurs: false, saisi: false, saisies: [], refusee: false });
    const c = couples.get(k);
    if (!c.nom && nom) c.nom = nom;
    return c;
  };
  for (const l of file ?? []) {
    const c = ajouter(l.fournisseur_id, l.siren, l.nom, l.iban);
    c.nbFactures = (c.nbFactures ?? 0) + (Number(l.nb_factures) || 0);
    c.derniere = plusRecente(c.derniere, l.derniere_facture_le);
    c.vuLe = plusRecente(c.vuLe, l.derniere_facture_le);
    if (!c.factureId && l.facture_a_confirmer) c.factureId = l.facture_a_confirmer;
    if (l.vu_chez_autre_siren) c.vuAilleurs = true;
    if (l.vu_seulement_sur_refusee === true) c.refusee = true; // A78
  }
  for (const v of verifications ?? []) {
    const c = ajouter(v.fournisseur_id, v.siren, v.nom, v.iban);
    c.vuLe = plusRecente(c.vuLe, v.confirme_le);
  }
  for (const d of faux ?? []) {
    const c = ajouter(d.fournisseur_id, d.siren, d.nom, d.iban);
    c.vuLe = plusRecente(c.vuLe, d.declare_le);
  }
  // A48 (028) : les IBAN saisis à la main (RIB reçu à part, ou donnés à la création du fournisseur) : même état qu'un IBAN lu, jamais vérifiés d'office.
  for (const x of saisis ?? []) {
    const c = ajouter(x.fournisseur_id, x.siren, x.nom, x.iban);
    c.vuLe = plusRecente(c.vuLe, x.saisi_le);
    c.saisi = true;
    c.saisies.push(x);
  }
  // Relecture Fable PR 831 : un IBAN seulement saisi (aucune facture de ce fournisseur ne le porte) est « vu ailleurs » s'il est lu sur une facture
  // d'un AUTRE SIREN (les autres lignes de la file), comme un IBAN lu : il devient « suspect ».
  const sirensParIban = new Map();
  for (const l of file ?? []) {
    const i = normaliserIban(l.iban) ?? l.iban;
    if (!sirensParIban.has(i)) sirensParIban.set(i, new Set());
    sirensParIban.get(i).add(l.siren);
  }
  for (const c of couples.values()) {
    // A71 (033) : si la base a écrit l'état de cet IBAN saisi (vue v_ibans_saisis_etat), on ne le recalcule pas : on prend le sien (etatAvecBase).
    if (c.saisi && c.nbFactures === null && !etatBaseConnu(c.saisies) && [...(sirensParIban.get(c.iban) ?? [])].some((s) => s && s !== c.siren)) c.vuAilleurs = true;
  }
  return [...couples.values()].map(({ vuAilleurs, saisies, refusee, ...c }) => {
    const calcule = etatIban({ iban: c.iban, siren: c.siren, verifications, faux, vuAilleurs, historique });
    const e = c.saisi && etatBaseConnu(saisies) ? etatAvecBase(calcule, saisies) : calcule;
    const surRefusee = refusee && !c.factureId; // A78
    return { ...c, etat: e.etat, code: e.code, raison: e.raison, verifieLe: e.verification?.confirme_le ?? null, verificationId: e.verification?.id ?? null,
      surRefusee, fauxAilleurs: surRefusee && (faux ?? []).some((d) => normaliserIban(d.iban) === c.iban && d.siren !== c.siren),
      nomAilleurs: e.code === 'verifie_ailleurs' ? nomVerifieAilleurs(c.iban, c.siren, verifications) : null };
  });
}

// ------------------------------------------------------------------ une ligne par fournisseur

/** Ordre des IBAN d'un fournisseur : le plus à risque d'abord, puis le plus récent. */
const ordreIbans = (a, b) => rangEtat(a.etat) - rangEtat(b.etat) || instant(b.vuLe) - instant(a.vuLe) || a.iban.localeCompare(b.iban);

/**
 * Une ligne par fournisseur : { cle, fournisseurId, nom, siren, etat (celui de son IBAN le plus à risque), raison, ibans (du plus à risque au moins risqué),
 * montre (le dernier IBAN vérifié, sinon le plus récent vu), autres (nombre d'IBAN en plus), aVerifier (IBAN suspects ou à vérifier), nbFactures, derniere }.
 * `fiches` (A35, 29/11/2026) : les fiches de la table des fournisseurs ({ id, siren, nom }). Un fournisseur qui n'a encore AUCUN IBAN y figure aussi :
 * etat null, ibans [], montre null (l'écran écrit « Aucun IBAN lu »). Il est rangé après tous les autres dans l'ordre par défaut.
 * Défaut d'affichage : le plus à risque d'abord, puis la dernière facture la plus récente, puis le nom.
 */
export function fournisseursDepuis(lignes, fiches = [], nomsCourts = null) {
  const parFournisseur = new Map();
  for (const l of lignes) {
    if (!parFournisseur.has(l.fournisseurId)) parFournisseur.set(l.fournisseurId, []);
    parFournisseur.get(l.fournisseurId).push(l);
  }
  const resultat = [...parFournisseur.entries()].map(([fournisseurId, ibans]) => {
    const tries = [...ibans].sort(ordreIbans);
    const verifies = ibans.filter((x) => x.etat === 'verifie').sort((a, b) => instant(b.verifieLe) - instant(a.verifieLe));
    const montre = verifies[0] ?? [...ibans].sort((a, b) => instant(b.vuLe) - instant(a.vuLe) || a.iban.localeCompare(b.iban))[0];
    const comptes = ibans.filter((x) => x.nbFactures !== null);
    return {
      cle: fournisseurId, fournisseurId, nom: ibans.find((x) => x.nom)?.nom ?? null, siren: ibans[0].siren, nomCourt: nomsCourts?.fournisseurs?.get(fournisseurId) ?? null, // 062 : à côté du vrai nom
      etat: tries[0].etat, raison: tries[0].raison, ibans: tries, montre, autres: ibans.length - 1,
      aVerifier: tries.filter((x) => aVerifier(x.etat)),
      nbFactures: comptes.length ? comptes.reduce((s, x) => s + x.nbFactures, 0) : null,
      derniere: ibans.reduce((m, x) => plusRecente(m, x.derniere), null),
    };
  });
  for (const fiche of fiches ?? []) {
    if (fiche?.id === undefined || fiche.id === null || parFournisseur.has(fiche.id)) continue;
    resultat.push({
      cle: fiche.id, fournisseurId: fiche.id, nom: fiche.nom ?? null, siren: fiche.siren ?? null, nomCourt: nomsCourts?.fournisseurs?.get(fiche.id) ?? null,
      etat: null, raison: null, ibans: [], montre: null, autres: 0, aVerifier: [], nbFactures: null, derniere: null,
    });
  }
  return resultat.sort((a, b) => rangEtat(a.etat) - rangEtat(b.etat) || instant(b.derniere) - instant(a.derniere) || (a.nom ?? '').localeCompare(b.nom ?? '', 'fr') || String(a.cle).localeCompare(String(b.cle)));
}

/** Les IBAN suspects, pour le cadre « IBAN suspects » en haut de l'écran (un par IBAN, avec sa raison). */

/** Ligne de résumé du cadre replié ou déplié (A34) : « 5 IBAN suspects : voir » ; « … : masquer » une fois déplié. */
export const texteResumeSuspects = (n, deplie) => `${n} IBAN suspect${n > 1 ? 's' : ''} : ${deplie ? 'masquer' : 'voir'}`;
export const ibansSuspects = (fournisseurs) => fournisseurs.flatMap((f) => f.ibans.filter((x) => x.etat === 'suspect').map((x) => ({ fournisseur: f, ligne: x })));

/** « + N autres » (rien pour un seul IBAN). */
export const texteAutres = (n) => (n > 0 ? `+ ${n} autre${n > 1 ? 's' : ''}` : '');

/** La cible de la fenêtre « J'ai vérifié / J'ai appelé » pour un IBAN d'une ligne (voir achatscommun/gestes-iban.js). */
export const cibleDe = (f, l) => cibleIban(f, l);

// ------------------------------------------------------------------ filtres, recherche

// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne du tableau se filtre selon son type, dans la fenêtre « Filtres », un groupe par colonne,
// dans l'ordre des colonnes : Fournisseur (valeurs), IBAN (contient), État (valeurs : le filtre d'avant, gardé tel quel), Factures (nombre, de … à …).
export const CRITERES_FOURNISSEURS_VIDES = Object.freeze({ recherche: '', fournisseurs: [], iban: '', etats: [], facturesDe: '', facturesA: '', surcoutDe: '', surcoutA: '', periodeDe: '', periodeA: '', periodeToutes: false, statuts: [] });

const plein = (v) => typeof v === 'string' && v.trim() !== '';

/** Nombre entier saisi dans un filtre « de … à … » (« 3 », « 1 000 ») ou null s'il ne se lit pas. */
export function nombreSaisi(texte) {
  if (!plein(texte)) return null;
  const n = Number(String(texte).replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Nom du fournisseur tel que le filtre « Fournisseur » le propose (un fournisseur sans nom a un libellé, jamais une case vide). */
export const TEXTE_SANS_NOM = 'Fournisseur sans nom';
export const nomFiltreFournisseur = (f) => f.nom?.trim() || TEXTE_SANS_NOM;

/** Valeurs proposées dans le groupe « Fournisseur » : celles qui existent vraiment, triées sans accents. */
export const valeursFournisseurs = (fournisseurs) => [...new Set(fournisseurs.map(nomFiltreFournisseur))].sort((a, b) => normaliser(a).localeCompare(normaliser(b), 'fr'));

/** Nombre de filtres actifs de la fenêtre « Filtres » (la recherche a son propre champ). Un critère absent (ancienne forme) compte pour rien. */
export const nombreFiltresFournisseurs = (c) => (c.fournisseurs?.length ?? 0) + (plein(c.iban) ? 1 : 0) + (c.etats?.length ?? 0)
  + [c.facturesDe, c.facturesA, c.surcoutDe, c.surcoutA].filter((v) => nombreSaisi(v) !== null).length
  + [c.periodeDe, c.periodeA].filter((v) => jourSaisi(v) !== null).length + (c.periodeToutes === true ? 1 : 0) + (c.statuts?.length ?? 0);
/** Jour saisi dans un filtre « du … au … » (AAAA-MM-JJ, comme le champ date du navigateur) ou null s'il ne se lit pas. */
export const jourSaisi = (t) => (typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.trim()) ? t.trim() : null);

export const criteresFournisseursActifs = (c) => nombreFiltresFournisseurs(c) > 0 || normaliser(c.recherche) !== '';

const sansEspaces = (t) => String(t ?? '').replace(/\s+/g, '').toLowerCase();

/** Colonne du tableau → vrai quand un filtre est posé sur elle (l'entonnoir de l'en-tête est alors en couleur). */
export function colonneFiltreeFournisseur(c, colonne) {
  switch (colonne) {
    case 'fournisseur': return (c.fournisseurs?.length ?? 0) > 0;
    case 'iban': return plein(c.iban);
    case 'etat': return (c.etats?.length ?? 0) > 0;
    case 'factures': return nombreSaisi(c.facturesDe) !== null || nombreSaisi(c.facturesA) !== null;
    case 'surcout': return nombreSaisi(c.surcoutDe) !== null || nombreSaisi(c.surcoutA) !== null;
    case 'negociation': return (c.statuts?.length ?? 0) > 0;
    case 'total': return jourSaisi(c.periodeDe) !== null || jourSaisi(c.periodeA) !== null || c.periodeToutes === true; // « Total dépensé » : le filtre de la colonne est la période des factures
    default: return false;
  }
}

/** Recherche : nom, SIREN ou un de ses IBAN, avec ou sans espaces. Chaque mot saisi doit se trouver quelque part (sans casse ni accents), ou toute la saisie dans un IBAN. */
export function correspondRechercheFournisseur(f, recherche, articles = []) {
  const q = normaliser(recherche);
  if (!q) return true;
  const ibans = f.ibans.map((x) => x.iban);
  if (sansEspaces(recherche).length >= 2 && ibans.some((i) => sansEspaces(i).includes(sansEspaces(recherche)))) return true;
  // N4 (D3) : on trouve aussi un fournisseur par le nom ou la référence d'un de ses articles en négociation (`articles` : { designation, reference }).
  const texte = normaliser(`${f.nom ?? ''} ${f.nomCourt ?? ''} ${f.siren ?? ''} ${ibans.join(' ')} ${articles.map((a) => `${a.designation ?? ''} ${a.reference ?? ''}`).join(' ')}`); // 062 : on trouve par le nom court ET par le vrai nom
  return q.split(/\s+/).filter(Boolean).every((m) => texte.includes(m));
}

/**
 * Un filtre par colonne, puis la recherche. Fournisseur : son nom (plusieurs possibles) ; IBAN : un de ses IBAN contient le texte (avec ou sans espaces ; un fournisseur
 * sans IBAN ne passe pas) ; État : l'état du fournisseur (celui de sa pastille) ; Factures : son nombre de factures, bornes comprises (inconnu : ne passe pas).
 */
export function filtrerFournisseurs(fournisseurs, c, valeurSurcout = () => null, ligneNegociation = () => null, lectureNegociations = 'lues', articlesDe = () => []) {
  const iban = sansEspaces(c.iban);
  const de = nombreSaisi(c.facturesDe);
  const a = nombreSaisi(c.facturesA);
  const surDe = nombreSaisi(c.surcoutDe);
  const surA = nombreSaisi(c.surcoutA);
  return fournisseurs.filter((f) => {
    if ((c.fournisseurs?.length ?? 0) > 0 && !c.fournisseurs.includes(nomFiltreFournisseur(f))) return false;
    if (iban && !f.ibans.some((x) => sansEspaces(x.iban).includes(iban))) return false;
    if ((c.etats?.length ?? 0) > 0 && !c.etats.includes(f.etat)) return false;
    if (de !== null || a !== null) {
      if (f.nbFactures === null || f.nbFactures === undefined) return false;
      if ((de !== null && f.nbFactures < de) || (a !== null && f.nbFactures > a)) return false;
    }
    // Idée 33 : le montant au dernier prix (exact) ; un fournisseur sans montant (F1 à F4 : « le moins cher », pas de comparaison, aucun achat, pas encore lu) n'est jamais gardé par un « de … ».
    if (surDe !== null || surA !== null) {
      const v = valeurSurcout(f);
      if (v === null || v === undefined) return false;
      if ((surDe !== null && v < surDe) || (surA !== null && v > surA)) return false;
    }
    // Statuts de négociation : gardé s'il a au moins un article dans un des statuts cochés. Pas encore lu ('attente') : aucun fournisseur n'est gardé pour l'instant (l'écran le dit) ;
    // lecture en échec ('echec') : le critère ne s'applique pas, la liste reste complète (jamais une liste vide qui laisserait croire qu'il n'y a rien).
    if ((c.statuts?.length ?? 0) > 0 && lectureNegociations !== 'echec' && articlesAuxStatuts(ligneNegociation(f), c.statuts) === 0) return false;
    return correspondRechercheFournisseur(f, c.recherche, articlesDe(f));
  });
}

/** Les articles d'un fournisseur qu'on peut chercher par leur nom ou leur référence : tous ceux qui ont une négociation (`ligne` de la Map des statuts). */
export const articlesCherchables = (ligne) => STATUTS_FOURNISSEUR.flatMap((s) => ligne?.statuts?.[s] ?? []).filter((a) => a.designation || a.reference);

/** « article : … » : l'article qui a fait trouver le fournisseur quand son nom (ou son SIREN, son IBAN) ne correspond pas à la recherche ; null sinon. */
export function articleTrouve(f, recherche, articles) {
  const q = normaliser(recherche);
  if (!q || correspondRechercheFournisseur(f, recherche)) return null;
  // Les mots que le fournisseur couvre déjà (« trois » dans « Fournisseur trois ») ne comptent pas : l'article est celui qui porte les AUTRES mots (« ciment »).
  const mots = q.split(/\s+/).filter(Boolean).filter((m) => !correspondRechercheFournisseur(f, m));
  if (!mots.length) return null;
  const a = (articles ?? []).find((x) => { const t = normaliser(`${x.designation ?? ''} ${x.reference ?? ''}`); return mots.every((m) => t.includes(m)); });
  return a ? (a.designation ?? a.reference) : null;
}

/** Pastilles des filtres actifs, dans l'ordre des colonnes : [{ cle, valeur, libelle }]. */
const eurosSaisi = (t) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(nombreSaisi(t))} €`;
export function pastillesFournisseurs(c) {
  return [
    ...(c.fournisseurs ?? []).map((v) => ({ cle: 'fournisseur', valeur: v, libelle: `Fournisseur : ${v}` })),
    ...(plein(c.iban) ? [{ cle: 'iban', valeur: c.iban, libelle: `IBAN contient « ${c.iban.trim()} »` }] : []),
    ...(c.etats ?? []).map((e) => ({ cle: 'etat', valeur: e, libelle: `État : ${LIBELLE_ETAT_FOURNISSEUR[e]}` })),
    ...(nombreSaisi(c.facturesDe) !== null ? [{ cle: 'facturesDe', valeur: c.facturesDe, libelle: `Au moins ${nombreSaisi(c.facturesDe)} facture${nombreSaisi(c.facturesDe) > 1 ? 's' : ''}` }] : []),
    ...(nombreSaisi(c.facturesA) !== null ? [{ cle: 'facturesA', valeur: c.facturesA, libelle: `Au plus ${nombreSaisi(c.facturesA)} facture${nombreSaisi(c.facturesA) > 1 ? 's' : ''}` }] : []),
    ...(nombreSaisi(c.surcoutDe) !== null ? [{ cle: 'surcoutDe', valeur: c.surcoutDe, libelle: `Surcoût d’au moins ${eurosSaisi(c.surcoutDe)}` }] : []),
    ...(nombreSaisi(c.surcoutA) !== null ? [{ cle: 'surcoutA', valeur: c.surcoutA, libelle: `Surcoût d’au plus ${eurosSaisi(c.surcoutA)}` }] : []),
    ...(jourSaisi(c.periodeDe) !== null ? [{ cle: 'periodeDe', valeur: c.periodeDe, libelle: `Total dépensé : depuis le ${dateFr(jourSaisi(c.periodeDe))}` }] : []),
    ...(jourSaisi(c.periodeA) !== null ? [{ cle: 'periodeA', valeur: c.periodeA, libelle: `Total dépensé : jusqu’au ${dateFr(jourSaisi(c.periodeA))}` }] : []),
    ...(c.periodeToutes === true ? [{ cle: 'periodeToutes', valeur: 'oui', libelle: 'Total dépensé : toutes les factures' }] : []),
    ...(c.statuts ?? []).map((v) => ({ cle: 'statut', valeur: v, libelle: `Statut : ${LIBELLES_STATUT[v]}` })),
  ];
}
export function retirerCritereFournisseur(c, p) {
  switch (p.cle) {
    case 'fournisseur': return { ...c, fournisseurs: (c.fournisseurs ?? []).filter((v) => v !== p.valeur) };
    case 'iban': case 'facturesDe': case 'facturesA': case 'surcoutDe': case 'surcoutA': case 'periodeDe': case 'periodeA': return { ...c, [p.cle]: '' };
    case 'periodeToutes': return { ...c, periodeToutes: false };
    case 'statut': return { ...c, statuts: (c.statuts ?? []).filter((v) => v !== p.valeur) };
    default: return { ...c, etats: (c.etats ?? []).filter((e) => e !== p.valeur) };
  }
}

// ------------------------------------------------------------------ négociations (colonne « Négociations »)

export const TEXTE_NEGOCIATIONS_PAS_ENCORE_LUES = 'Les négociations ne sont pas encore lues : le filtre s’appliquera dans un instant.';
export const TEXTE_NEGOCIATIONS_ECHEC = 'Les négociations n’ont pas pu être lues : le filtre « Statut » ne peut pas s’appliquer.';
export const TEXTE_VIDE_NEGOCIATION = 'Aucun fournisseur à décider, à négocier ou en négociation.';
export const TEXTE_VOIR_TOUS = 'Voir tous les fournisseurs';
export const TEXTE_EXPORT_ATTENTE_NEGOCIATIONS = 'Les négociations sont en cours de lecture : l’export sera possible dans un instant.';
export const TEXTE_NEGOCIATIONS_EN_LECTURE = 'Négociations en cours de lecture';
export const TEXTE_INFO_NEGOCIATION = 'Articles de ce fournisseur par statut : à décider (hausse de prix sans décision, articles au poids « Fort » seulement), à négocier, en négociation (fournisseur contacté) ou terminé.';
export const BULLES_NEGOCIATION = Object.freeze({
  aucune: 'Aucun article à décider, à négocier, en négociation ou terminé chez ce fournisseur.',
  echec: 'Pas disponible pour l’instant : les négociations n’ont pas pu être lues.',
  rienARelancer: 'Rien à relancer : aucune décision prise.',
});

/** N4 : « fermé le … » d'une carte ou d'une ligne sans date lisible (le journal des résultats n'a pas donné le jour). */
export const BULLES_FERMETURE = Object.freeze({ inconnue: 'Date de fermeture inconnue : le jour où la négociation s’est fermée n’a pas pu être lu.' });
export const TEXTE_OUVRIR_HAUSSES = 'Ouvrir les hausses de prix';
export const ROUTE_HAUSSES = 'tableauachats/prix-en-hausse';
export const TEXTE_EXPORT_LISTE = 'Exporter la liste';
export const TEXTE_EXPORT_DETAIL = 'Exporter le détail par article (toutes les négociations)'; // ignore la recherche et les filtres
export const LIBELLE_OU = 'Où on en est';
export const BULLE_OU_ILLISIBLE = 'Pas disponible pour l’instant : les négociations n’ont pas pu être lues.';
/** « 02/12 » d'un jour AAAA-MM-JJ. */
export const jjmmDe = (jour) => (typeof jour === 'string' && /^\d{4}-\d{2}-\d{2}/.test(jour) ? `${jour.slice(8, 10)}/${jour.slice(5, 7)}` : null);
/**
 * N4 : le contenu de la colonne « Où on en est » d'un fournisseur (`ligne` de la Map des statuts) : { relancer: jours | null (à relancer à partir de 7 jours), pastilles: [{ statut, texte }]
 * (« N à décider », « N à négocier », « N en négociation »), ferme: { le } | null (« fermé le jj/mm » seulement quand tout est réglé) }. Aucun article : null.
 */
export function ouOnEnEst(ligne) {
  if (!ligne || !STATUTS_FOURNISSEUR.some((s) => ligne.statuts?.[s]?.length)) return null;
  const pastilles = ['a_decider', 'a_negocier', 'en_negociation'].filter((s) => ligne.statuts[s].length).map((s) => ({ statut: s, texte: `${ligne.statuts[s].length} ${LIBELLES_STATUT[s].toLowerCase()}` }));
  return { relancer: ligne.inactivite?.aRelancer === true ? ligne.inactivite.jours : null, pastilles, ferme: pastilles.length ? null : { le: ligne.fermeLe ?? null } };
}

/** Les lignes de la case « Négociations » : une par statut présent (« 2 à négocier », « 1 en négociation », « 2 terminés »). */
export const lignesStatuts = (ligne) => STATUTS_FOURNISSEUR.map((s) => {
  const n = ligne?.statuts?.[s]?.length ?? 0;
  return n > 0 ? { statut: s, texte: `${n} ${s === 'termine' && n > 1 ? 'terminés' : LIBELLES_STATUT[s].toLowerCase()}` } : null;
}).filter(Boolean);

/** L'entrée de menu « Négociations » : la MÊME liste, avec le filtre « Négociations en cours » (l'adresse décide du filtre). */
export const ROUTE_NEGOCIATIONS = 'achatsfournisseurs/liste/negociations';
/** Les segments d'une adresse du module (après `achatsfournisseurs`) : { valide, negociation, fiche }. `negociations` n'est JAMAIS pris pour un identifiant de fournisseur (un identifiant est un UUID). */
export function lireAdresseFournisseurs(segs) {
  const s = Array.isArray(segs) ? segs : [];
  const negociation = s[1] === 'negociations';
  const rang = negociation ? 2 : 1;
  const fiche = s[rang] ? String(s[rang]) : null;
  return { valide: s[0] === 'liste' && s.length <= rang + 1, negociation, fiche };
}

// ------------------------------------------------------------------ tri

export const CRITERES_TRI_FOURNISSEURS = Object.freeze([
  { id: 'defaut', libelle: 'À vérifier d’abord', sens: 'asc' },
  { id: 'nom', libelle: 'Nom', sens: 'asc' },
  { id: 'factures', libelle: 'Nombre de factures', sens: 'desc' },
  { id: 'derniere', libelle: 'Dernière facture', sens: 'desc' },
  // Idée 33 : le fournisseur qui coûte le plus en trop (au dernier prix) d'abord ; les lignes sans montant restent en dernier, dans les deux sens.
  { id: 'surcout', libelle: 'Surcoût sur un an', sens: 'desc' },
  // Total dépensé : le fournisseur qui a le plus dépensé d'abord ; les lignes sans montant restent en dernier, dans les deux sens.
  { id: 'total', libelle: 'Total dépensé', sens: 'desc' },
  // Négociations : le fournisseur qui a le plus d'articles à décider, à négocier ou en négociation d'abord ; sans négociation ou nombre inconnu : en dernier, dans les deux sens. Critère de colonne seulement.
  { id: 'negociation', libelle: 'Négociations', sens: 'desc', menu: false },
  // « Sans nouvelles depuis » (07/12/2026) : le silence le plus long d'abord ; sans négociation ou date illisible : en dernier, dans les deux sens.
  { id: 'nouvelles', libelle: 'Sans nouvelles depuis', sens: 'desc', menu: false },
  { id: 'hausse', libelle: 'Hausse sur un an', sens: 'desc', menu: false },
  // N4 (11/12/2026) : « Où on en est » et le tri de départ de la vue « Négociations » : à relancer d'abord (le plus de jours en premier), puis les fournisseurs avec une hausse à décider, puis la hausse sur un an.
  { id: 'priorite', libelle: 'À relancer d’abord', sens: 'desc', menu: true },
  // « Avoir envisageable » : le plus gros montant d'abord ; sans montant : en dernier, dans les deux sens.
  { id: 'avoir', libelle: 'Avoir envisageable', sens: 'desc', menu: false },
  // A39 : critères de colonne seulement (absents du menu « Trier par », sauf quand ils sont le critère courant). État : le plus à risque d'abord.
  { id: 'iban', libelle: 'IBAN', sens: 'asc', menu: false },
  { id: 'etat', libelle: 'État', sens: 'asc', menu: false },
]);

/** Clic sur l'en-tête d'une colonne : le même critère inverse le sens ; un autre critère prend son sens de départ. */
export function triApresClicColonneFournisseur(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere, sens: CRITERES_TRI_FOURNISSEURS.find((c) => c.id === critere)?.sens ?? 'asc' };
}
export const TRI_FOURNISSEURS_DEFAUT = Object.freeze({ critere: 'defaut', sens: 'asc' });

/** Relit le tri mémorisé « critere:sens » ; tout ce qui est inconnu redonne le tri par défaut. */
export function lireTriFournisseurs(texte) {
  const [critere, sens] = String(texte ?? '').split(':');
  return CRITERES_TRI_FOURNISSEURS.some((c) => c.id === critere) && (sens === 'asc' || sens === 'desc') ? { critere, sens } : { ...TRI_FOURNISSEURS_DEFAUT };
}

/**
 * N4 : la clé du tri « à relancer d'abord » d'un fournisseur (`ligne` de la Map des statuts, `hausse` : son montant sur un an ou null). Un nombre : à relancer (le plus de jours d'abord)
 * > a au moins une hausse à décider > le montant de la hausse sur un an. null : négociations non lues.
 */
export function prioriteFournisseur(ligne, hausse = null) {
  if (!ligne) return 0;
  const relancer = ligne.inactivite?.aRelancer === true;
  return (relancer ? 1e15 + Math.min(ligne.inactivite.jours, 9999) * 1e10 : 0) + ((ligne.statuts?.a_decider?.length ?? 0) > 0 ? 1e9 : 0) + Math.min(Math.max(Number(hausse) || 0, 0), 999999999);
}

/** Tri stable. `defaut` : l'ordre de `fournisseursDepuis` (inversable). Une valeur absente est rangée en dernier dans les deux sens. */
export function trierFournisseurs(lignes, tri, valeurSurcout = () => null, valeurTotal = () => null, valeurNegociation = () => null, valeurNouvelles = () => null, valeurAvoir = () => null, valeurHausse = () => null, valeurPriorite = () => null) {
  const signe = tri.sens === 'asc' ? 1 : -1;
  const cle = (l) => {
    switch (tri.critere) {
      case 'nom': return (l.nomCourt || l.nom)?.trim() ? normaliser(l.nomCourt || l.nom) : null; // 062 : le tri suit ce qu'on voit
      case 'factures': return l.nbFactures;
      case 'derniere': return l.derniere;
      case 'surcout': return valeurSurcout(l) ?? null; // sans montant (F1 à F4) : en dernier
      case 'total': return valeurTotal(l) ?? null; // montant non lu : en dernier
      case 'negociation': { const n = valeurNegociation(l); return typeof n === 'number' && n > 0 ? n : null; } // aucun article en négociation, ou nombre inconnu : en dernier
      case 'nouvelles': return valeurNouvelles(l) ?? null; // aucune négociation, ou date illisible : en dernier
      case 'avoir': return valeurAvoir(l) ?? null; // sans montant : en dernier
      case 'hausse': return valeurHausse(l) ?? null; // sans montant : en dernier
      case 'priorite': return valeurPriorite(l) ?? null; // négociations non lues : en dernier
      case 'iban': return l.montre?.iban ?? null;
      case 'etat': return l.etat ? rangEtat(l.etat) : null; // sans IBAN : en dernier
      default: return null;
    }
  };
  if (!['nom', 'factures', 'derniere', 'surcout', 'total', 'negociation', 'nouvelles', 'avoir', 'hausse', 'priorite', 'iban', 'etat'].includes(tri.critere)) return tri.sens === 'asc' ? [...lignes] : [...lignes].reverse();
  return lignes
    .map((l, i) => ({ l, i, k: cle(l) }))
    .sort((a, b) => {
      if (a.k === null && b.k === null) return a.i - b.i;
      if (a.k === null) return 1;
      if (b.k === null) return -1;
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k).localeCompare(String(b.k), 'fr', { numeric: true });
      return c !== 0 ? c * signe : a.i - b.i;
    })
    .map((x) => x.l);
}

// ------------------------------------------------------------------ compteur

/** « 4 fournisseurs · 1 IBAN suspect · 2 IBAN à vérifier » : les IBAN sont comptés un par un, comme dans le cadre rouge (relecture Fable PR 808). Avec un filtre actif : « 2 sur 4 fournisseurs · … ». */
export function texteCompteur(fournisseurs, visibles) {
  const n = fournisseurs.length;
  const compter = (etat) => fournisseurs.reduce((s, f) => s + f.ibans.filter((x) => x.etat === etat).length, 0);
  const suspects = compter('suspect');
  const aVerif = compter('a_verifier');
  const partiel = visibles !== undefined && visibles !== n ? `${visibles} sur ` : '';
  return `${partiel}${n} fournisseur${n > 1 ? 's' : ''} · ${suspects} IBAN suspect${suspects > 1 ? 's' : ''} · ${aVerif} IBAN à vérifier`;
}

// ------------------------------------------------------------------ total dépensé (colonne « Total dépensé »)

/** Les mots de la colonne. Le total ne compte que les factures ACCEPTÉES, HT, un avoir en négatif (la règle de « Dépensé » des autres écrans Achats : vue v_td_fournisseurs_factures). */
export const TEXTE_INFO_TOTAL = 'Somme des montants HT des factures acceptées de ce fournisseur, avoirs déduits. Par défaut : les 12 derniers mois ; choisis « Toutes les factures » ou des dates dans l’entonnoir pour changer la période. Les factures non reliées à une fiche fournisseur ne sont pas comptées.';
export const BULLE_TOTAL_NON_LU = 'Montants non lus : réessaie.';
export const BULLE_TOTAL_NON_CALCULABLE = 'Montant manquant sur une facture : corrige-le dans la facture.';
export const BULLE_TOTAL_TROP = 'Trop de factures pour calculer le total (plus de 20 000).';
export const BULLE_TOTAL_BORNES = 'La date de début est après la date de fin : le total ne peut pas être calculé.';
export const TEXTE_BORNES_TOTAL = 'La date de début est après la date de fin';
export const TEXTE_TOTAL_EN_LECTURE = 'Montants en cours de lecture';
export const TEXTE_12_MOIS = '12 derniers mois';
export const TEXTE_TOUTES_FACTURES = 'toutes les factures';
/** Bulle du ⓘ : des factures sans date lisible ne peuvent pas entrer dans une période (12 derniers mois ou dates choisies). */
const bulleSansDate = (n) => `${n} facture${n > 1 ? 's' : ''} de ce fournisseur sans date lisible ${n > 1 ? 'ne sont pas comptées' : 'n’est pas comptée'} dans cette période : corrige la date dans la facture, ou choisis « Toutes les factures ».`;
const bulleApres = (n) => `${n} facture${n > 1 ? 's' : ''} de ce fournisseur datée${n > 1 ? 's' : ''} après aujourd’hui ${n > 1 ? 'ne sont pas comptées' : 'n’est pas comptée'} dans cette période : vérifie la date dans la facture, ou choisis « Toutes les factures ».`;
/** Bulle du ⓘ d'une case : factures laissées de côté (sans date lisible, ou datées après aujourd'hui) ; `c` = { sansDate, apres }. */
export const bulleNonComptees = (c) => [c.sansDate > 0 ? bulleSansDate(c.sansDate) : '', c.apres > 0 ? bulleApres(c.apres) : ''].filter(Boolean).join(' ');
export const TEXTE_TOTAL_PANNE = 'Les totaux dépensés n’ont pas pu être lus.';

/** Période du total posée à l'envers (début après fin) : aucun total n'est calculé (« – ⓘ »), jamais un 0,00 € trompeur. */
export const periodeInversee = (c) => { const du = jourSaisi(c?.periodeDe); const au = jourSaisi(c?.periodeA); return du !== null && au !== null && du > au; };

/**
 * La période réellement comptée par la colonne « Total dépensé » : { mode: 'choisie' | 'toutes' | 'defaut', de, a } (de / a : AAAA-MM-JJ ou '').
 * Des dates choisies dans l'entonnoir remplacent tout ; sinon « Toutes les factures » (choix explicite) ; sinon, PAR DÉFAUT, les 12 derniers mois glissants (aujourd'hui − 12 mois à aujourd'hui, heure de Paris).
 */
export function periodeTotalEffective(c, quand = new Date()) {
  const du = jourSaisi(c?.periodeDe);
  const au = jourSaisi(c?.periodeA);
  if (du || au) return { mode: 'choisie', de: du ?? '', a: au ?? '' };
  if (c?.periodeToutes === true) return { mode: 'toutes', de: '', a: '' };
  const aujourdhui = dateJourFichier(quand);
  return { mode: 'defaut', de: moisAvant(aujourdhui, 12), a: aujourdhui };
}

/** « 12 derniers mois » (défaut), « toutes les factures » (choix explicite) ou « du 01/12/2025 au 06/12/2026 » (une seule borne : « depuis le … » ou « jusqu’au … »). */
export function textePeriodeTotal(c, quand = new Date()) {
  const p = periodeTotalEffective(c, quand);
  if (p.mode === 'defaut') return TEXTE_12_MOIS;
  if (p.mode === 'toutes') return TEXTE_TOUTES_FACTURES;
  if (p.de && p.a) return `du ${dateFr(p.de)} au ${dateFr(p.a)}`;
  if (p.de) return `depuis le ${dateFr(p.de)}`;
  return `jusqu’au ${dateFr(p.a)}`;
}

const arrondi2 = (n) => Math.round(n * 100) / 100; // même arrondi que tableauachats/fournisseurs.js (total_ht)

/**
 * Le total dépensé de chaque fournisseur : somme des `montant_ht` des factures données (déjà acceptées, avoirs en négatif), dans la période (bornes comprises, sur le jour de
 * `date_ref`). Rend une Map identifiant du fournisseur (texte) → total arrondi au centime, ou null si un montant de ce fournisseur ne se lit pas (jamais un 0 inventé).
 * Un fournisseur sans facture sur la période n'est pas dans la Map (l'écran écrit alors 0 €). Sans date lisible, une facture n'entre pas dans une période posée.
 */
export function totauxDepenses(factures, { periodeDe = '', periodeA = '', futur = false } = {}) {
  const du = jourSaisi(periodeDe);
  const au = jourSaisi(periodeA);
  const somme = new Map();
  const apres = new Map(); // fournisseur → nombre de factures datées après la borne de fin « aujourd'hui » (période par défaut seulement)
  const sansDate = new Map(); // fournisseur → nombre de factures laissées de côté faute de date lisible (seulement quand une période est posée)
  for (const f of factures ?? []) {
    if (f?.fournisseur_id === null || f?.fournisseur_id === undefined || f.fournisseur_id === '') continue;
    const id = String(f.fournisseur_id);
    if (du || au) {
      const jour = /^(\d{4}-\d{2}-\d{2})/.exec(String(f.date_ref ?? ''))?.[1] ?? null;
      if (!jour) { sansDate.set(id, (sansDate.get(id) ?? 0) + 1); continue; }
      if (au && jour > au) { if (futur) apres.set(id, (apres.get(id) ?? 0) + 1); continue; }
      if (du && jour < du) continue;
    }
    const m = f.montant_ht === null || f.montant_ht === undefined || f.montant_ht === '' ? NaN : Number(f.montant_ht);
    if (!Number.isFinite(m) || somme.get(id) === null) { somme.set(id, null); continue; }
    somme.set(id, (somme.get(id) ?? 0) + m);
  }
  const rendu = new Map([...somme].map(([id, t]) => [id, t === null ? null : arrondi2(t)]));
  rendu.sansDate = sansDate;
  rendu.apres = apres;
  return rendu;
}

/** Totaux sur la période de la colonne (voir periodeTotalEffective) : 12 derniers mois par défaut, dates choisies, ou toutes les factures. */
export const totauxPeriode = (factures, criteres, quand = new Date()) => {
  const p = periodeTotalEffective(criteres, quand);
  return totauxDepenses(factures, { periodeDe: p.de, periodeA: p.a, futur: p.mode === 'defaut' }); // une date de fin posée par l'utilisateur n'est pas un « futur » à signaler
};

/**
 * Ce que montre la case d'un fournisseur : { etat: 'lecture' | 'non-lu' | 'trop' | 'bornes' | 'non-calculable' | 'montant', montant }.
 * `totaux` : undefined (en lecture), 'panne' ou null (lecture en échec), 'trop' (plafond de pages), 'bornes' (période à l'envers) ou la Map de totauxDepenses.
 */
export function celluleTotal(totaux, fournisseurId) {
  if (totaux === undefined) return { etat: 'lecture', montant: null };
  if (totaux === 'trop' || totaux === 'bornes') return { etat: totaux, montant: null };
  if (!(totaux instanceof Map)) return { etat: 'non-lu', montant: null };
  const id = String(fournisseurId ?? '');
  const apres = totaux.apres?.get(id) ?? 0;
  const sansDate = totaux.sansDate?.get(id) ?? 0; // factures non comptées faute de date lisible (le ⓘ de la case le dit)
  if (!totaux.has(id)) return { etat: 'montant', montant: 0, sansDate, apres };
  const t = totaux.get(id);
  return t === null ? { etat: 'non-calculable', montant: null } : { etat: 'montant', montant: t, sansDate, apres };
}

/** Le montant d'un fournisseur pour le tri, le fichier : un nombre, ou null si non lu / non calculable / en lecture. */
export const valeurTotal = (totaux, fournisseurId) => celluleTotal(totaux, fournisseurId).montant;
