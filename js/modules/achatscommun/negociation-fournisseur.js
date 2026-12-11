// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026, dessins v2 validés par Jérôme : diapos 3 à 6) : LA PARTIE PURE du cadre « À négocier chez
// ce fournisseur » (fiche du fournisseur), des quatre ⓘ (surcoût et économies, au dernier prix et au prix moyen), de la fiche d'appel à imprimer et de la case « Économies obtenues »
// de l'onglet Dirigeant. Aucun DOM, aucun réseau : testée par node (tests/achatscommun-negociation-fournisseur.test.js).
// AUCUN calcul métier ici : les chiffres viennent de la base (v_negociations, v_negociations_totaux : migration 048 ; v_hausses_calcul_surcout : 047). Ce fichier ne fait que choisir, trier,
// arrondir pour l'affichage (arrondiSurcout, comme Prix et hausses) et mettre en mots. La somme des lignes d'une bulle est comparée au total de la base par les tests.
// Règles de Jérôme : fournisseurs désignés par des lettres A, B, C… classées par dépense (la même lettre sur tous les écrans) ; deux montants partout (au dernier prix, au prix moyen sur
// N mois, N = la vraie période) ; une donnée manquante est DITE (jamais une case vide ni une ligne cachée) ; aucun prénom ; prix en euros.
import { CORRECTION_IMPOSSIBLE } from './negociations.js';
import { formater, nombre } from './formats-prix.js';
import { arrondiSurcout } from './ecarts.js';
import { nomFournisseurParNom } from './noms-courts.js';
import { eurosCalcul, quantiteCalcul, moisLibelle, moisExacts, lireCalcul, RAISONS_SURCOUT } from './calcul-surcout.js';
import { TEXTES_MANQUANTS, raisonEnJeu, estPasDEconomie, inactiviteNegociation } from './negociations.js';
import { prenomDe } from './qui-quand.js';
import { TEXTES as TEXTES_NEGOCIER, enDiscussion, phraseResultat } from './a-negocier.js';

const NBSP = ' ';
const MOINS = '−';
const prix = (v) => formater(v, 'prix');
const environ = (n) => `≈${NBSP}${eurosCalcul(n)}`;

/** Les textes fixes (cadre, bulles, fiche d'appel, case Dirigeant). */
export const TEXTES = Object.freeze({
  titreCadre: 'Négociations chez ce fournisseur',
  aideCadre: 'Les articles de ce fournisseur que tu négocies, et ceux dont la hausse reste à décider. Les montants sont les mêmes que dans Prix en hausse et Négociations.',
  videANegocier: 'Aucun article en négociation chez ce fournisseur.',
  videTout: 'Aucune hausse à décider ni négociation chez ce fournisseur.',
  bulleHausse: 'Ce que les hausses de prix coûtent en plus par an : (prix d’aujourd’hui − prix du début de la période) × ce que tu achètes en un an.',
  introSurcout: 'Ce que tu paies en trop par rapport au fournisseur le moins cher. Ce n’est pas la hausse.',
  rienAComparerTous: 'Rien à comparer : aucun de ces articles n’est rapproché d’un article d’un autre fournisseur.',
  rienAComparerArticle: 'Rien à comparer : cet article n’est rapproché d’aucun article d’un autre fournisseur. Le surcoût sur un an ne peut donc pas se calculer.',
  videNegocie: 'Aucun prix convenu chez ce fournisseur pour l’instant.',
  erreurCadre: 'Les négociations n’ont pas pu être lues.',
  lectureCadre: 'Lecture des négociations…',
  reessayer: 'Réessayer',
  lettresSansDepense: 'Les dépenses des fournisseurs n’ont pas pu être lues : les lettres sont rangées par ordre alphabétique, pas par dépense.',
  aucunMoinsCher: 'aucun : c’est le moins cher',
  rienAComparer: 'rien à comparer (article pas rapproché)',
  moinsCherIndisponible: 'pas disponible pour l’instant',
  indisponible: 'Pas disponible pour l’instant.',
  // Cas 8 tranché par Jérôme (02/12/2026) : dans une bulle de calcul ou une phrase, pas de ⓘ ni de tiret seul : la raison en toutes lettres.
  sansRaison: 'pas assez de données pour le calculer',
  prixInconnu: 'prix inconnu',
  titreCase: 'Économies obtenues',
  videCase: 'Aucun prix convenu pour l’instant.',
  erreurCase: 'Économies illisibles pour l’instant.',
});

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/** « 20/11 » d'une date AAAA-MM-JJ (ou d'un horodatage : le jour écrit), null sinon. */
export const jourMois = (v) => { const j = jourSeul(typeof v === 'string' ? v : ''); return j ? `${j.slice(8, 10)}/${j.slice(5, 7)}` : null; };
/** Le jour de Paris d'un horodatage (AAAA-MM-JJ), pour « obtenu le 02/12 » (un horodatage de 23 h UTC est déjà le lendemain à Paris). */
export function jourParis(v) {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
}
const jjmmParis = (v) => jourMois(jourParis(v) ?? '');

/** Une ligne brute de v_negociations rendue sûre : les nombres sont des nombres (ou null), les textes des textes (ou null). */
export function enLigne(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    decision_id: texte(x.decision_id), article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '',
    designation: texte(x.designation), reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix), decision_archivee_le: texte(x.decision_archivee_le),
    resultat: texte(x.resultat), prix_obtenu: nombre(x.prix_obtenu), date_fin: jourSeul(x.date_fin), note: texte(x.note), saisi_le: texte(x.saisi_le),
    etat: ['a_negocier', 'negociee', 'terminee', 'refusee'].includes(x.etat) ? x.etat : 'a_negocier', terminee_sans_resultat: x.terminee_sans_resultat === true, fin_le: jourSeul(x.fin_le),
    depuis: jourSeul(x.depuis), jours_depuis: nombre(x.jours_depuis), en_retard: x.en_retard === true,
    prix_avant: nombre(x.prix_avant), date_avant: jourSeul(x.date_avant), prix_moyen_avant: nombre(x.prix_moyen_avant), mois_couverts_avant: nombre(x.mois_couverts_avant),
    quantite_periode: nombre(x.quantite_periode), mois_couverts: nombre(x.mois_couverts), quantite_an: nombre(x.quantite_an),
    surcout_an: nombre(x.surcout_an), surcout_an_moyen: nombre(x.surcout_an_moyen), economies_an: nombre(x.economies_an), economies_an_moyen: nombre(x.economies_an_moyen),
    en_jeu_an: nombre(x.en_jeu_an), en_jeu_an_moyen: nombre(x.en_jeu_an_moyen), reference_decision_id: texte(x.reference_decision_id),
  };
}
/** Le nom d'un article : la désignation, sinon la référence du fournisseur (jamais une case vide). */
export const nomArticle = (l) => l.designation ?? l.reference_fournisseur ?? 'Article fournisseur sans nom';

/** Un total ou un montant à l'euro près, « ≈ 700 € » (arrondi de Prix et hausses) ; « moins de 1 € » quand l'arrondi tombe à 0 ; null sans montant. */
export function montantTexte(n) {
  const v = nombre(n);
  if (v === null) return null;
  if (v <= 0) return `0${NBSP}€`;
  const a = arrondiSurcout(v);
  return a > 0 ? environ(a) : 'moins de 1 €';
}
/** « 1 200 € » exact, suivi de « (≈ 1 200 €) » seulement s'il diffère de son arrondi. */
const exactEtArrondi = (n) => { const a = arrondiSurcout(n); return a === n || a === 0 ? eurosCalcul(n) : `${eurosCalcul(n)} (${environ(a)})`; };
/** Somme au centime (jamais 2 839,9999999 €). */
export const sommeCentimes = (valeurs) => Math.round(valeurs.reduce((t, v) => t + v * 100, 0)) / 100;
/** « au prix moyen sur 12 mois » ; sans les mois : « au prix moyen ». */
export const libelleMoyenTexte = (mois) => (mois !== null && mois !== undefined ? `au prix moyen sur ${moisLibelle(mois)}` : 'au prix moyen');
/** « Prix moyen sur 12 mois » (en-tête de colonne). */
export const enteteMoyen = (mois) => (mois !== null && mois !== undefined ? `Prix moyen sur ${moisLibelle(mois)}` : 'Prix moyen');
const UNITES = { m2: 'm²', m3: 'm³', u: '' };
/** Le pluriel d'un nom d'unité en toutes lettres (« palette » → « palettes », « panneau » → « panneaux ») ; une abréviation (kg, m, ml) ne change pas. */
const auPluriel = (u) => (/^[a-zàâçéèêëîïôûù]{3,}$/i.test(u) && !/[sxz]$/i.test(u) ? (/(au|eu)$/i.test(u) ? `${u}x` : `${u}s`) : u);
/** La quantité écrite avec son unité, comme sur les dessins : « 50 palettes », « 80 tonnes » ; une seule : « 1 palette » ; unité inconnue : « unités ». */
export function quantiteAvecUnite(q, unite) {
  const u = String(unite ?? '').trim();
  const montree = Object.hasOwn(UNITES, u) ? UNITES[u] : u;
  if (!montree) return `${quantiteCalcul(q ?? 0)} unités`;
  return `${quantiteCalcul(q ?? 0)} ${Math.abs(Number(q)) > 1 ? auPluriel(montree) : montree}`;
}

// ------------------------------------------------------------------ Les lettres des fournisseurs
/** La lettre d'un fournisseur (Map identifiant → { lettre, nom, depense }), ou null. `parNom` : repli quand l'identifiant manque (nom de la ligne du moins cher). */
export function lettreDe(lettres, id, nom = null) {
  if (!(lettres instanceof Map)) return null;
  if (id && lettres.has(String(id))) return { id: String(id), ...lettres.get(String(id)) };
  if (nom) {
    const cle = String(nom).trim().toLowerCase();
    for (const [i, v] of lettres) if (String(v.nom ?? '').trim().toLowerCase() === cle) return { id: i, ...v };
  }
  return null;
}
/** Le nom écrit après « chez » dans le cadre d'un fournisseur (décisions des 07/12 et 09/12 : le nom court, jamais une lettre) ; sans nom court : le vrai nom. */
function nomEcrit(nomsCourts, id, nom) {
  return (id && nomsCourts?.fournisseurs?.get(String(id))) || nomFournisseurParNom(nom, nomsCourts) || 'un autre fournisseur';
}
const depenseTexte = (n) => (Number.isFinite(n) && n > 0 ? `${formater(n, 'euros0').replace(/[  ]/g, NBSP)}${NBSP}HT` : null);

/**
 * La légende des lettres : une entrée par fournisseur présent, du A au Z : { id, lettre, nom, depense (« 38 400 € HT » ou null), ceFournisseur }.
 * `ids` : les identifiants à montrer.
 */
export function legendeLettres(ids, lettres, { fournisseurId = null } = {}) {
  if (!(lettres instanceof Map)) return [];
  const vus = new Set();
  const liste = [];
  for (const id of ids ?? []) {
    const cle = id === null || id === undefined ? '' : String(id);
    if (!cle || vus.has(cle) || !lettres.has(cle)) continue;
    vus.add(cle);
    const l = lettres.get(cle);
    liste.push({ id: cle, lettre: l.lettre, rang: l.rang ?? 0, nom: l.nom || 'Fournisseur sans nom', depense: depenseTexte(l.depense), ceFournisseur: fournisseurId !== null && cle === String(fournisseurId) });
  }
  return liste.sort((a, b) => a.rang - b.rang || a.lettre.localeCompare(b.lettre));
}
/** « A = Établissements … · B = … » (la dernière ligne des bulles de la case Dirigeant). */
export const phraseLegende = (legende) => legende.map((e) => `${e.lettre} = ${e.nom}${e.ceFournisseur ? ' (ce fournisseur)' : ''}`).join(' · ');

// ------------------------------------------------------------------ Le modèle d'un fournisseur
const parNom = (a, b) => nomArticle(a).localeCompare(nomArticle(b), 'fr') || String(a.decision_id).localeCompare(String(b.decision_id));
const premier = (liste, champ) => { for (const l of liste) if (l[champ] !== null && l[champ] !== undefined) return l[champ]; return null; };

/**
 * « Le moins cher ailleurs » d'une ligne (au dernier prix ou au prix moyen) : { texte, qui (nom écrit), fournisseurId, prix, nom (vrai nom), raison }. `calcul` : la ligne lue (lireCalcul) ou undefined (l'article n'est pas dans la
 * vue : il n'est plus cher dans aucun des deux calculs) ; `lecture` : faux quand v_hausses_calcul_surcout n'a pas pu être lue (« pas disponible pour l'instant »).
 */
function moinsCher({ calcul, lecture, moyen, lettres, fournisseurDe, nomsCourts = null, rapproche = true }) {
  const sans = (t, pasRapproche = false) => ({ texte: t, qui: null, fournisseurId: null, prix: null, raison: true, pasRapproche });
  if (!lecture) return sans(TEXTES.moinsCherIndisponible);
  // Un article pas rapproché n'a rien à comparer : ce n'est PAS « le moins cher » (relecture Fable de la PR 899, bloquant 1).
  if (!rapproche) return sans(TEXTES.rienAComparer, true);
  const id = calcul ? (moyen ? calcul.moinsCherMoyenId : calcul.moinsCherId) : null;
  const p = calcul ? (moyen ? calcul.prixMoyenMoinsCher : calcul.prixMoinsCher) : null;
  if (!calcul || !id || p === null) return sans(TEXTES.aucunMoinsCher);
  const nom = (moyen ? calcul.fournisseurMoinsCherMoyen : calcul.fournisseurMoinsCher) || '';
  const fid = typeof fournisseurDe === 'function' ? fournisseurDe(id) : (fournisseurDe instanceof Map ? fournisseurDe.get(id) : null);
  const connu = lettreDe(lettres, fid, nom)?.id ?? fid ?? null;
  const qui = nomEcrit(nomsCourts, connu, nom || lettres?.get?.(String(connu))?.nom);
  return { texte: `${prix(p)} chez ${qui}`, qui, fournisseurId: connu, prix: p, nom, raison: false };
}

/**
 * Les deux montants d'une ligne « à négocier » : { montant (texte ≈ …), brut, raison (texte quand il manque) }, d'après les chiffres de v_negociations (raisons de negociations.js).
 */
function montantLigne(l, moyen) {
  const brut = moyen ? l.surcout_an_moyen : l.surcout_an;
  const montant = montantTexte(brut);
  if (montant !== null && brut > 0 && arrondiSurcout(brut) > 0) return { montant, brut, raison: null };
  if (montant !== null && brut > 0) return { montant, brut, raison: null };
  // Un surcoût à 0 exact s'écrit comme dans Prix et hausses : « 0 € (au prix du moins cher) » (C2 au dernier prix, C3b au prix moyen), jamais « — ».
  if (brut === 0) return { montant: null, brut, raison: (moyen ? RAISONS_SURCOUT.C3b : RAISONS_SURCOUT.C2).texte };
  return { montant: null, brut, raison: raisonEnJeu({ ...l, en_jeu_an: moyen ? l.en_jeu_an_moyen : l.en_jeu_an, en_jeu_an_moyen: l.en_jeu_an_moyen }, moyen) ?? TEXTES.sansRaison };
}

/**
 * Le modèle du cadre d'un fournisseur (et de sa fiche d'appel). Entrées : `lignes` (lignes de v_negociations déjà passées par enLigne), `totaux` (la ligne de v_negociations_totaux du
 * fournisseur, ou null), `calculs` (Map article → ligne brute de v_hausses_calcul_surcout, ou null si la lecture a échoué), `fournisseurDe` (article → identifiant du fournisseur, pour la
 * fournisseur du moins cher), `lettres` (Map identifiant → { lettre, rang, depense, nom }, ou null : la dépense de chacun), `lettresFiables` (faux : les dépenses n'ont pas pu être lues),
 * `nomsCourts` (le dictionnaire de noms-courts.js, ou null : les vrais noms).
 */
export function modeleFournisseur({ fournisseurId, lignes, totaux = null, calculs = null, fournisseurDe = null, lettres = null, lettresFiables = true, nomsCourts = null, periode = null, journal = null, maintenant = new Date() } = {}) {
  // « Sans nouvelles depuis » : seulement avec un journal lu en entier (jamais un retard calculé sur des données partielles).
  const evenements = journal && journal.lu !== false && !journal.tronque ? journal.evenements ?? [] : null;
  const id = fournisseurId === null || fournisseurId === undefined ? null : String(fournisseurId);
  const miennes = (lignes ?? []).filter((l) => l && (id === null || l.fournisseur_id === id));
  const aNegocier = miennes.filter((l) => l.etat === 'a_negocier').sort(parNom);
  const negociees = miennes.filter((l) => l.etat === 'negociee').sort(parNom);
  const lecture = calculs instanceof Map;
  const mois = premier(aNegocier, 'mois_couverts') ?? premier(negociees, 'mois_couverts') ?? premier(aNegocier, 'mois_couverts_avant') ?? premier(negociees, 'mois_couverts_avant');
  const rangees = aNegocier.map((l) => {
    const calcul = lecture ? lireCalcul(calculs.get(l.article_fournisseur_id)) ?? undefined : undefined;
    return {
      id: l.decision_id, articleId: l.article_fournisseur_id, nom: nomArticle(l), reference: l.reference_fournisseur, unite: l.unite_prix,
      inactivite: inactiviteNegociation({ decideLe: l.depuis, evenements: evenements?.filter((e) => String(e.decision_id) === l.decision_id) ?? null }, maintenant),
      depuis: l.depuis ? `depuis le ${jourMois(l.depuis)}` : null, depuisLe: l.depuis,
      dernier: { prix: l.prix_avant !== null ? prix(l.prix_avant) : null, quand: l.date_avant ? `le ${jourMois(l.date_avant)}` : '' },
      moyen: { prix: l.prix_moyen_avant !== null ? prix(l.prix_moyen_avant) : null, manque: l.prix_moyen_avant === null ? 'prix moyen inconnu' : null },
      moinsCher: Object.fromEntries(['dernier', 'moyen'].map((cle) => [cle, moinsCher({ calcul, lecture, moyen: cle === 'moyen', lettres, fournisseurDe, nomsCourts, rapproche: Boolean(l.reference_decision_id) })])),
      surcout: { dernier: montantLigne(l, false), moyen: montantLigne(l, true) },
      quantiteAn: l.quantite_an !== null ? quantiteAvecUnite(l.quantite_an, l.unite_prix) : null,
      calcul: calcul ?? null,
    };
  });
  // Les totaux viennent de la base ; sans la ligne de totaux (vue illisible), la somme des lignes (au centime) la remplace.
  const total = (champTotal, champLigne) => {
    const base = totaux ? nombre(totaux[champTotal]) : null;
    if (base !== null) return base;
    const valeurs = aNegocier.map((l) => l[champLigne]).filter((v) => v !== null);
    return valeurs.length ? sommeCentimes(valeurs) : null;
  };
  const surcoutDernier = total('surcout_a_negocier_an', 'surcout_an');
  const surcoutMoyen = total('surcout_a_negocier_an_moyen', 'surcout_an_moyen');
  const raisonTotal = (moyen) => {
    const raisons = [...new Set(rangees.map((r) => (moyen ? r.surcout.moyen : r.surcout.dernier).raison).filter(Boolean))];
    return raisons.length === 1 ? raisons[0] : 'pas assez de données pour le calculer';
  };
  const economiesDernier = totaux ? nombre(totaux.economies_an) : (negociees.some((l) => l.economies_an !== null) ? sommeCentimes(negociees.map((l) => l.economies_an).filter((v) => v !== null)) : null);
  const economiesMoyen = totaux ? nombre(totaux.economies_an_moyen) : (negociees.some((l) => l.economies_an_moyen !== null) ? sommeCentimes(negociees.map((l) => l.economies_an_moyen).filter((v) => v !== null)) : null);
  const sansMontant = rangees.filter((r) => !r.surcout.dernier.montant || !r.surcout.moyen.montant).length;
  const idsLegende = [id, ...rangees.flatMap((r) => [r.moinsCher.dernier.fournisseurId, r.moinsCher.moyen.fournisseurId])];
  // « Préparer l'appel » : les AUTRES fournisseurs de ces articles et leur dépense (ils étaient dans la légende du cadre), le plus gros d'abord.
  const autres = new Map();
  for (const mc of rangees.flatMap((r) => [r.moinsCher.dernier, r.moinsCher.moyen])) {
    const cle = mc.raison ? null : mc.fournisseurId ?? mc.qui;
    if (!cle || cle === id || autres.has(cle)) continue;
    const brut = lettres?.get?.(cle)?.depense;
    // Sans identifiant, sa dépense ne peut pas être retrouvée : « non lue », jamais « aucune ».
    autres.set(cle, { nom: mc.qui, nomComplet: mc.nom, brut: Number.isFinite(brut) ? brut : 0, depense: depenseTexte(brut), nonLue: !lettresFiables || !mc.fournisseurId });
  }
  return {
    fournisseurId: id, mois, periode, lettresFiables, avecLettres: lettres instanceof Map && lettres.size > 0,
    autres: [...autres.values()].sort((a, b) => b.brut - a.brut || a.nom.localeCompare(b.nom, 'fr')),
    nbANegocier: aNegocier.length, aNegocier: rangees, lignesANegocier: aNegocier,
    surcout: { dernier: montantTexte(surcoutDernier), moyen: montantTexte(surcoutMoyen), brutDernier: surcoutDernier, brutMoyen: surcoutMoyen,
      nbSansMontant: surcoutDernier !== null || surcoutMoyen !== null ? sansMontant : 0,
      raisonDernier: aNegocier.length && surcoutDernier === null ? raisonTotal(false) : null, raisonMoyen: aNegocier.length && surcoutMoyen === null ? raisonTotal(true) : null },
    nbNegociees: negociees.length, negociees: negociees.map((l) => ({
      id: l.decision_id, nom: nomArticle(l), prixAvant: l.prix_avant !== null ? prix(l.prix_avant) : null, prixObtenu: l.prix_obtenu !== null ? prix(l.prix_obtenu) : null,
      quand: jjmmParis(l.saisi_le), fin: l.date_fin ? jourMois(l.date_fin) : null,
    })), lignesNegociees: negociees,
    economies: { dernier: montantTexte(economiesDernier), moyen: montantTexte(economiesMoyen), brutDernier: economiesDernier, brutMoyen: economiesMoyen },
    legende: legendeLettres(idsLegende.filter(Boolean), lettres, { fournisseurId: id }),
  };
}

/** « Économies obtenues chez ce fournisseur : … » : la liste des négociées d'une ligne par article : « Ciment CEM II 35 kg, 105,00 € → 95,00 € le 02/12. ». */
export function phraseNegociees(modele) {
  const n = modele.nbNegociees;
  if (n === 0) return null;
  const detail = modele.negociees.map((x) => `${x.nom}, ${x.prixAvant ?? TEXTES.prixInconnu} → ${x.prixObtenu ?? TEXTES.prixInconnu}${x.quand ? ` le ${x.quand}` : ''}`).join(' ; ');
  return `${n} ${n > 1 ? 'articles négociés' : 'article négocié'} : ${detail}.`;
}

// ------------------------------------------------------------------ Les statuts des articles (les mots du Kanban) : le résumé du titre, le détail de la hausse, la ligne « à décider »
const MOTS_STATUT = Object.freeze([['a_negocier', 'à négocier'], ['en_negociation', 'en négociation'], ['a_decider', 'à décider']]);
const nombreAu = (statuts, cle) => statuts?.[cle]?.length ?? 0;
const comptes = (statuts) => MOTS_STATUT.filter(([cle]) => nombreAu(statuts, cle)).map(([cle, mot]) => `${nombreAu(statuts, cle)} ${mot}`);
/** « 1 en négociation · 6 à décider » ; '' quand aucun article n'est en cours. */
export const resumeStatuts = (statuts) => comptes(statuts).join(' · ');
/** Sous « Hausse sur un an » : les articles que compte le montant, « 7 articles : 1 en négociation, 6 à décider » ; sans article en cours, les terminés ; sinon null. */
export function phraseArticlesHausse(statuts) {
  const enCours = MOTS_STATUT.reduce((n, [cle]) => n + nombreAu(statuts, cle), 0);
  const articles = (n) => `${n} article${n > 1 ? 's' : ''}`;
  if (enCours) return `${articles(enCours)} : ${comptes(statuts).join(', ')}`;
  const finis = nombreAu(statuts, 'termine');
  return finis ? `${articles(finis)} terminé${finis > 1 ? 's' : ''}` : null;
}
/** « 6 autres hausses sont à décider chez ce fournisseur. » (« autres » seulement quand le cadre montre déjà des articles). */
export function phraseADecider(n, { autres = false } = {}) {
  return n > 1 ? `${n} ${autres ? 'autres ' : ''}hausses sont à décider chez ce fournisseur.` : `1 ${autres ? 'autre ' : ''}hausse est à décider chez ce fournisseur.`;
}

// ------------------------------------------------------------------ Les ⓘ des calculs
/** Le texte de la ligne d'un article dans la bulle du surcoût (« Parpaing creux 20 : (108,00 € − 102,00 € chez B) × 50 palette × 12 ÷ 12 = 300 € »), ou sa raison. */
function ligneSurcout(r, moyen) {
  const c = r.calcul;
  const mc = r.moinsCher[moyen ? 'moyen' : 'dernier'];
  const m = r.surcout[moyen ? 'moyen' : 'dernier'];
  const ecart = c ? (moyen ? c.ecartMoyen : c.ecart) : null;
  const montant = c ? (moyen ? c.surcoutAnMoyen : c.surcoutAn) : null;
  if (!c || ecart === null || montant === null) return { texte: `${r.nom} : ${m.raison ?? mc.texte}`, brut: null, raison: true };
  const moisTexte = c.mois !== null ? moisExacts(c.mois) : '?';
  const a = moyen ? c.prixMoyen : c.prixDernier;
  const b = moyen ? c.prixMoyenMoinsCher : c.prixMoinsCher;
  const chez = mc.qui ? ` chez ${mc.qui}` : '';
  return { texte: `${r.nom} : (${prix(a)} ${MOINS} ${prix(b)}${chez}) × ${quantiteAvecUnite(c.quantite, c.unite ?? r.unite)} × 12 ÷ ${moisTexte} = ${eurosCalcul(montant)}`, brut: montant, raison: false };
}

/**
 * Les deux calculs du surcoût d'un fournisseur (dessin v2 4a) : { dernier, moyen }, chacun { titre, formule, lignes[{texte, brut}], total, legende (vide : noms écrits en clair), note, sommeLignes }.
 * `sommeLignes` : la somme des lignes (au centime), comparée au total de la base par les tests ; le « Total » écrit est celui de la base.
 */
export function bullesSurcout(modele) {
  const construire = (moyen) => {
    const lignes = modele.aNegocier.map((r) => ligneSurcout(r, moyen));
    const valeurs = lignes.map((l) => l.brut).filter((v) => v !== null);
    const brut = moyen ? modele.surcout.brutMoyen : modele.surcout.brutDernier;
    const montant = moyen ? modele.surcout.moyen : modele.surcout.dernier;
    const moisTexte = modele.mois !== null ? `ici ${moisExacts(modele.mois)} mois couverts` : 'mois couverts : pas encore connus';
    const titre = moyen
      ? `Surcoût ${libelleMoyenTexte(modele.mois)} ${montant ?? (modele.surcout.raisonMoyen ?? TEXTES.sansRaison)}${montant ? '/an' : ''}`
      : `Surcoût au dernier prix ${montant ?? (modele.surcout.raisonDernier ?? TEXTES.sansRaison)}${montant ? '/an' : ''}`;
    const formule = moyen
      ? `= (prix moyen ${MOINS} prix moyen du moins cher) × quantité achetée × 12 ÷ mois couverts (${moisTexte}). Prix moyen = total HT payé ÷ quantité.`
      : `= (dernier prix ${MOINS} dernier prix du moins cher) × quantité achetée × 12 ÷ mois couverts (${moisTexte}).`;
    const autres = moyen && modele.aNegocier.filter((r) => r.moinsCher.moyen.qui && r.moinsCher.dernier.qui && r.moinsCher.moyen.qui !== r.moinsCher.dernier.qui);
    const note = moyen
      ? `Au prix moyen, le moins cher peut être un autre fournisseur${autres && autres.length ? ` (ici ${autres.map((r) => `${r.moinsCher.moyen.qui} pour ${r.nom}`).join(', ')})` : ''}.`
      : 'Les mêmes chiffres que dans Prix en hausse.';
    return {
      cle: moyen ? 'moyen' : 'dernier', titre, formule, lignes, sommeLignes: valeurs.length ? sommeCentimes(valeurs) : null,
      total: brut !== null ? `Total : ${exactEtArrondi(brut)}.` : `Total : ${modele.surcout[moyen ? 'raisonMoyen' : 'raisonDernier'] ?? TEXTES.sansRaison}.`,
      note, legende: '',
    };
  };
  return { dernier: construire(false), moyen: construire(true) };
}

/** La ligne d'un article négocié dans la bulle des économies. `dates` : « 105,00 € le 18/11 − 95,00 € obtenu le 02/12 » (cadre) ou sans dates (case Dirigeant). */
function ligneEconomies(l, moyen, { avecDates = true, lettre = null } = {}) {
  const debut = lettre ? `${lettre} · ` : '';
  const nom = nomArticle(l);
  const montant = moyen ? l.economies_an_moyen : l.economies_an;
  const raison = raisonEnJeu({ ...l, en_jeu_an: l.economies_an, en_jeu_an_moyen: l.economies_an_moyen }, moyen);
  const avant = moyen ? l.prix_moyen_avant : l.prix_avant;
  if (montant === null || avant === null || l.prix_obtenu === null || l.mois_couverts === null || l.quantite_periode === null) {
    return { texte: `${debut}${nom} : ${raison ?? TEXTES_MANQUANTS.economiesSansAchat}`, brut: null, raison: true };
  }
  const quand = jjmmParis(l.saisi_le);
  const avantTexte = `${prix(avant)}${avecDates && !moyen && l.date_avant ? ` le ${jourMois(l.date_avant)}` : ''}`;
  const obtenuTexte = `${prix(l.prix_obtenu)}${avecDates && quand ? ` obtenu le ${quand}` : ''}`;
  return {
    texte: `${debut}${nom} : (${avantTexte} ${MOINS} ${obtenuTexte}) × ${quantiteAvecUnite(l.quantite_periode, l.unite_prix)} × 12 ÷ ${moisExacts(l.mois_couverts)} = ${eurosCalcul(montant)}`,
    brut: montant, raison: false,
  };
}

/**
 * Les deux bulles des économies : { dernier, moyen } { titre, formule, lignes, total, legende, sommeLignes }. `avecLettres` + `lettres` (case Dirigeant : « A · Ciment … ») ;
 * `totaux` : { dernier, moyen } les totaux de la base (le « Total » écrit).
 */
export function bullesEconomies(lignesNegociees, { mois = null, totaux = {}, lettres = null, avecLettres = false, avecDates = true } = {}) {
  const construire = (moyen) => {
    const lignes = lignesNegociees.map((l) => ligneEconomies(l, moyen, { avecDates, lettre: avecLettres ? lettreDe(lettres, l.fournisseur_id, l.fournisseur)?.lettre ?? null : null }));
    const valeurs = lignes.map((x) => x.brut).filter((v) => v !== null);
    const brut = moyen ? totaux.moyen ?? null : totaux.dernier ?? null;
    const libelle = moyen ? libelleMoyenTexte(mois) : 'au dernier prix';
    const jours = [...new Set(lignesNegociees.map((l) => jjmmParis(l.saisi_le)).filter(Boolean))];
    const jourUnique = jours.length === 1 ? jours[0] : null;
    const ids = avecLettres ? lignesNegociees.map((l) => l.fournisseur_id) : [];
    const legende = avecLettres ? legendeLettres(ids, lettres) : [];
    return {
      cle: moyen ? 'moyen' : 'dernier',
      titre: `Économies ${libelle} ${brut !== null ? `${montantTexte(brut)}/an` : `: ${TEXTES.sansRaison}`}`,
      formule: moyen
        ? `= (prix moyen${mois !== null ? ` sur ${moisLibelle(mois)}` : ''} au jour où le résultat a été noté${jourUnique ? ` (le ${jourUnique})` : ' (le jour de chaque ligne)'} ${MOINS} prix convenu) × quantité ramenée à un an.`
        : `= (dernier prix au moment de la décision ${MOINS} prix convenu) × quantité ramenée à un an.`,
      lignes, sommeLignes: valeurs.length ? sommeCentimes(valeurs) : null,
      total: brut !== null ? `Total : ${exactEtArrondi(brut)}.` : 'Total : pas assez de données pour le calculer.',
      legende: legende.length ? phraseLegende(legende) : '',
    };
  };
  return { dernier: construire(false), moyen: construire(true) };
}

// ------------------------------------------------------------------ La case « Économies obtenues » (onglet Dirigeant)
/**
 * Le modèle de la case Dirigeant : le gros chiffre (au dernier prix), le second (au prix moyen), « 2 articles négociés, chez 2 fournisseurs » et les deux bulles avec lettres.
 * `totaux` : la ligne « espace » de v_negociations_totaux (ou null) ; `lignes` : toutes les lignes de v_negociations (enLigne).
 */
export function modeleDirigeant({ lignes = [], totaux = null, lettres = null } = {}) {
  const negociees = (lignes ?? []).filter((l) => l && l.etat === 'negociee').sort(parNom);
  const nb = totaux ? (nombre(totaux.nb_negociees) ?? negociees.length) : negociees.length;
  const nbFournisseurs = totaux && nombre(totaux.nb_fournisseurs_negocies) !== null ? nombre(totaux.nb_fournisseurs_negocies) : new Set(negociees.map((l) => l.fournisseur_id)).size;
  const mois = premier(negociees, 'mois_couverts') ?? premier(negociees, 'mois_couverts_avant');
  const sommeBase = (champTotal, champLigne) => {
    const b = totaux ? nombre(totaux[champTotal]) : null;
    if (b !== null) return b;
    const v = negociees.map((l) => l[champLigne]).filter((x) => x !== null);
    return v.length ? sommeCentimes(v) : null;
  };
  const dernier = sommeBase('economies_an', 'economies_an');
  const moyen = sommeBase('economies_an_moyen', 'economies_an_moyen');
  // nb_sans_economies compte aussi les accords dont le prix convenu n'est pas plus bas : ils ont leur propre phrase (« pas d'économie… »), ils ne sont plus « sans montant ».
  const pasDEconomie = negociees.filter(estPasDEconomie).length;
  const manque = nb > 0 ? Math.max(0, (nombre(totaux?.nb_sans_economies) ?? 0) - pasDEconomie) : 0;
  return {
    vide: nb === 0, nb, nbFournisseurs, mois, nbSansEconomies: manque,
    dernier: { brut: dernier, texte: dernier !== null ? `${montantTexte(dernier)}/an` : null },
    moyen: { brut: moyen, texte: moyen !== null ? `${montantTexte(moyen)}/an` : null },
    libelleMoyen: libelleMoyenTexte(mois),
    sous: nb === 0 ? TEXTES.videCase : `${nb} ${nb > 1 ? 'articles négociés' : 'article négocié'}, chez ${nbFournisseurs} ${nbFournisseurs > 1 ? 'fournisseurs' : 'fournisseur'}`,
    raisonManque: manque > 0 ? `${manque} ${manque > 1 ? 'négociations sans montant' : 'négociation sans montant'} : pas assez de données pour le calculer` : null,
    bulles: bullesEconomies(negociees, { mois, totaux: { dernier, moyen }, lettres, avecLettres: true, avecDates: false }),
    lignes: negociees,
  };
}

// ------------------------------------------------------------------ L'historique (journal en ajout seul, migration 063)
const jjmmaaaa = (v) => { const j = jourParis(v); return j && /^\d{4}-\d{2}-\d{2}/.test(j) ? `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}` : null; };

/** La phrase d'un événement du journal (v_journal_negociation), sans calcul ni mot tranchant ; l'auteur est lu dans les données ; null pour un type inconnu. */
export function phraseEvenement(e) {
  const auteur = texte(e?.auteur) ? prenomDe(e.auteur) : 'quelqu’un';
  const date = jjmmaaaa(e?.ecrit_le);
  const le = date ? ` le ${date}` : '';
  if (e?.type === 'contact') return `${auteur} a contacté le fournisseur${le}`;
  if (e?.type === 'suivi') return `Note de ${auteur}${le} : ${texte(e.texte) ?? 'note vide'}`;
  if (e?.type !== 'resultat') return null;
  const obtenu = nombre(e.prix_obtenu);
  const rembourse = nombre(e.somme_remboursee);
  const fin = jjmmaaaa(jourSeul(e.date_fin) ?? '');
  const details = [
    obtenu !== null ? `prix retenu ${prix(obtenu)}` : 'pas de nouveau prix',
    fin ? `jusqu’au ${fin}` : null,
    rembourse !== null && rembourse !== 0 ? `somme remboursée ${prix(rembourse)}` : null,
    texte(e.texte) ? `note : ${texte(e.texte)}` : null,
  ].filter(Boolean);
  return `Résultat noté par ${auteur}${le} : ${details.join(' · ')}`;
}

/**
 * L'historique du cadre, rangé par article : [{ articleId, nom, evenements: [{ type, phrase }] }], les événements du plus récent au plus ancien (l'ordre de la lecture),
 * les articles rangés par leur événement le plus récent. Un journal absent ou vide rend [] : le cadre n'affiche alors rien de plus (M17).
 */
export function modeleHistorique(journal, lignes) {
  const noms = new Map((lignes ?? []).filter((l) => l.article_fournisseur_id).map((l) => [l.article_fournisseur_id, nomArticle(l)]));
  const groupes = new Map();
  for (const e of journal ?? []) {
    const id = texte(e?.article_fournisseur_id);
    const phrase = phraseEvenement(e);
    if (!id || !noms.has(id) || !phrase) continue;
    if (!groupes.has(id)) groupes.set(id, { articleId: id, nom: noms.get(id), evenements: [] });
    groupes.get(id).evenements.push({ type: e.type, phrase });
  }
  return [...groupes.values()];
}

// ------------------------------------------------------------------ Les négociations terminées (fiche du fournisseur : une négociation ne disparaît jamais d'un écran)
export const TEXTES_TERMINEES = Object.freeze({
  titre: 'Négociations terminées',
  vide: 'Aucune négociation terminée chez ce fournisseur.',
  changer: 'Changer le prix',
  sansResultat: 'Décision remplacée sans qu’un résultat ait été noté.',
  anNonCompte: 'Pas assez de données pour le calculer.',
  contactNonLu: 'Date du contact non lue : le détail des négociations n’a pas pu être lu.',
  sommeNonLue: 'Somme remboursée non lue : le détail des négociations n’a pas pu être lu.',
});

/**
 * Une entrée par négociation finie (v_negociations : negociee, refusee, terminee), la plus récente en tête. `discussions` : { lecture, lignes } (v_discussions brute) : le contact et la somme
 * remboursée. `manque` : pourquoi le prix retenu ne peut pas être dit ; `anManque` : pourquoi le montant sur un an manque.
 */
export function modeleTerminees(lignes, discussions = null) {
  const detailLu = discussions?.lecture === 'ok';
  const parDecision = new Map((detailLu ? discussions.lignes ?? [] : []).map(enDiscussion).filter(Boolean).map((d) => [d.decision_id, d]));
  const quandTri = (l) => String(l.saisi_le ?? l.fin_le ?? '');
  return (lignes ?? []).filter((l) => l && l.etat !== 'a_negocier')
    .sort((a, b) => quandTri(b).localeCompare(quandTri(a)) || parNom(a, b))
    .map((l) => {
      const d = parDecision.get(l.decision_id) ?? null;
      const resultat = l.resultat === 'obtenu' || l.resultat === 'refuse' ? l.resultat : null;
      const p = phraseResultat({ resultat, prixObtenu: l.prix_obtenu, prixAvant: l.prix_avant ?? d?.prix_decision ?? null, unite: l.unite_prix, economiesAn: l.economies_an });
      const manque = !resultat ? TEXTES_TERMINEES.sansResultat : p.manque ? TEXTES_NEGOCIER.prixDecisionNonLu : null;
      const remplacee = l.etat === 'terminee' || Boolean(l.decision_archivee_le);
      return {
        id: l.decision_id, nom: nomArticle(l), ligne: l, discussion: d, detailLu, resultat,
        phrase: manque ? 'Prix retenu :' : p.texte, manque,
        anManque: p.baisse && !(l.economies_an > 0) && !remplacee ? TEXTES_TERMINEES.anNonCompte : null,
        quand: jjmmaaaa(l.saisi_le), contacte: jjmmaaaa(d?.contacte_le), note: l.note, somme: d?.somme_remboursee ? prix(d.somme_remboursee) : null,
        finAccord: jjmmaaaa(l.date_fin ?? ''), remplaceeLe: remplacee ? jjmmaaaa(l.fin_le ?? '') : null,
        modifiable: !remplacee && resultat !== null && d !== null,
        correctionBloquee: !remplacee && resultat !== null && d === null ? CORRECTION_IMPOSSIBLE : null,
      };
    });
}

export { RAISONS_SURCOUT };
