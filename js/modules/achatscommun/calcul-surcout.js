// Code partagé des modules Achats ET de l'assistant (C12, 01/12/2026) : « ⓘ voir le calcul » du surcoût sur un an, en DEUX montants. LOGIQUE PURE : aucune base,
// aucun écran, seulement ./formats-prix.js et ./ecarts.js ; copié tel quel vers le serveur (functions/partage/achats-calcul-surcout.js, imports réécrits).
// Règle de Jérôme : les calculs métier vivent dans la BASE (migration 047 : v_hausses_calcul_surcout, v_hausses_surcout_lignes) ; ici, on ne fait que
// mettre en mots et arrondir pour l'affichage. Une seule source pour les mots, les raisons et les arrondis : la carte de Prix et hausses, la bulle, la
// fenêtre du groupe, le détail, l'export ET l'assistant disent la même chose.
//   (a) « au dernier prix » : surcout_an de v_hausses_cartes (046), inchangé ;
//   (b) « au prix moyen sur N mois » : surcout_an_moyen (047) ; prix moyen = total payé ÷ quantité ; chaque montant a SON moins cher.
// Règle « on ne cache jamais une ligne » (01/12/2026) : un montant absent garde sa place et dit pourquoi (RAISONS_SURCOUT, cas C1 à C5 du brief).
// Lettres : jamais ici (l'écran passe les noms à montrer, avec ou sans lettre ; l'assistant passe les noms des fournisseurs). Les lettres du groupe sont
// dans lettres.js (écrans seulement).
import { nombre } from './formats-prix.js';
import { arrondiSurcout } from './ecarts.js';

const NBSP = '\u00a0'; // espace insécable avant « € »
const MOINS = '\u2212'; // signe moins des étapes

/**
 * Les raisons d'un montant absent (cas du brief C12, section 6.6) : le texte qui remplace le montant, mot pour mot sur la carte, dans la bulle, dans la
 * fenêtre du groupe et dans la réponse de l'assistant. `explication` : la ligne courte qui remplace les 3 étapes dans la bulle.
 */
export const RAISONS_SURCOUT = Object.freeze({
  C1: Object.freeze({ code: 'C1', texte: '0 € (le moins cher)', explication: 'C’est le dernier prix le plus bas de l’article interne : pas de surcoût.' }),
  C2: Object.freeze({ code: 'C2', texte: '0 € (au prix du moins cher)', explication: 'Même dernier prix que le moins cher, à moins d’un centime près.' }),
  // C12 (relecture Fable de la PR 892) : un écart réel dont le montant sur un an s'arrondit à 0 € n'est pas « au prix du moins cher » (la phrase au-dessus dit
  // « 25 % plus cher ») : un texte à part. C2 et C3b restent réservés à l'écart nul.
  C2b: Object.freeze({ code: 'C2b', texte: 'moins de 1 €', explication: 'Il y a un écart de prix, mais sur un an au même volume il fait moins de 1 €.' }),
  C3: Object.freeze({ code: 'C3', texte: '0 € (le moins cher)', explication: 'C’est le prix moyen le plus bas de l’article interne : pas de surcoût.' }),
  // Décision prise seul (C12) : le prix moyen égal à celui du moins cher (égalité, ou écart arrondi à 0) suit la règle de C2.
  C3b: Object.freeze({ code: 'C3b', texte: '0 € (au prix du moins cher)', explication: 'Même prix moyen que le moins cher, à moins d’un centime près.' }),
  C4: Object.freeze({ code: 'C4', texte: 'pas assez de données pour le calculer (quantités manquantes)', explication: 'Les quantités achetées manquent : le prix moyen ne peut pas être calculé.' }),
  C5: Object.freeze({ code: 'C5', texte: 'pas disponible pour l’instant', explication: 'Le calcul au prix moyen n’est pas encore installé dans la base.' }),
});
/** Pendant la lecture du calcul (vue 047) : le même texte sur la carte de Prix et hausses et dans la fenêtre « Groupe » des Articles (RAISONS_GROUPE.lecture). */
export const TEXTE_SURCOUT_LECTURE = 'Surcoût sur un an : …';
/** La phrase grise : la partie fixe, et la phrase neutre quand on ne peut pas dire que le moins cher a baissé ou monté (texte proposé, à confirmer par Jérôme). */
export const PHRASE_CALCUL_FIXE = 'Le dernier prix suit la situation d’aujourd’hui ; le prix moyen ne bouge pas à chaque facture.';
export const PHRASE_PRIX_ONT_BOUGE = 'Les prix ont bougé pendant la période.';
/** Le titre de la bulle « ⓘ voir le calcul ». */
export const TITRE_CALCUL_SURCOUT = 'Comment on arrive à ces deux montants';
/** Les colonnes lues dans v_hausses_calcul_surcout (047) : nommées, jamais « * ». */
export const COLONNES_CALCUL_SURCOUT = Object.freeze(['article_fournisseur_id', 'article_reference_id', 'fournisseur_id', 'fournisseur', 'quantite_periode', 'montant_periode',
  'nb_achats_periode', 'periode_mois', 'mois_couverts', 'article_moins_cher_id', 'fournisseur_moins_cher', 'prix_dernier', 'date_dernier', 'prix_moins_cher', 'date_moins_cher',
  'ecart_unitaire', 'surcout_periode', 'surcout_an', 'prix_moyen', 'article_moins_cher_moyen_id', 'fournisseur_moins_cher_moyen', 'montant_periode_moins_cher_moyen',
  'quantite_periode_moins_cher_moyen', 'prix_moyen_moins_cher', 'ecart_unitaire_moyen', 'surcout_periode_moyen', 'surcout_an_moyen', 'unite']);
/** Les colonnes lues dans v_hausses_surcout_lignes (047), au clic sur « Voir les achats » seulement. */
export const COLONNES_DETAIL_SURCOUT = Object.freeze(['article_fournisseur_id', 'article_reference_id', 'fournisseur_id', 'fournisseur', 'ligne_id', 'facture_id', 'numero',
  'date_prix', 'quantite', 'montant_ht', 'unite', 'ecart_unitaire', 'surcout_ligne', 'ecart_unitaire_moyen', 'surcout_ligne_moyen', 'article_moins_cher_id',
  'article_moins_cher_moyen_id', 'mois_couverts']);

// ------------------------------------------------------------------ Formats (affichage seulement)
const format = (min, max) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max });
const FORMATS = [format(0, 0), null, format(2, 2), null, format(4, 4)];
const QUANTITE = format(0, 3);
const MOIS = format(0, 2);
/** Décimales d'un prix, d'un écart ou d'un montant : aucune s'il est entier, 2 s'il est rond au centime, sinon 4 (un prix moyen de 33,3333 €). */
const decimales = (n) => (Number.isInteger(n) ? 0 : Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? 2 : 4);
/** « 1 500 € », « 33,34 € », « 33,3333 € ». */
export const eurosCalcul = (n) => `${FORMATS[decimales(n)].format(n)}${NBSP}€`;
const QUANTITE_PETITE = new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 3 });
/** « 150 », « 0,333 » (3 décimales au plus) ; sous 0,001, 3 chiffres significatifs (« 0,000333 », jamais « 0 »). */
export const quantiteCalcul = (n) => (n !== 0 && Math.abs(n) < 0.001 ? QUANTITE_PETITE.format(n) : QUANTITE.format(n));
/** Mois exacts pour les étapes : « 9 », « 6,47 ». */
export const moisExacts = (n) => MOIS.format(n);
/** Mois pour une puce ou un titre de bloc : au mois entier, avec « ≈ » s'ils ne sont pas entiers (« 9 mois », « ≈ 6 mois » pour 6,47). */
export const moisLibelle = (n) => (Number.isInteger(n) ? `${n} mois` : `≈${NBSP}${Math.round(n)} mois`);
/** Unité affichée : la vraie unité quand on la connaît (m², kg…), sinon « unités » (décision de Jérôme, Q2). */
const UNITES = { m2: 'm²', m3: 'm³', u: '' };
function unites(unite) {
  const u = String(unite ?? '').trim();
  const montree = Object.hasOwn(UNITES, u) ? UNITES[u] : u;
  return montree ? { pluriel: montree, singulier: montree } : { pluriel: 'unités', singulier: 'unité' };
}
/** Un montant exact, suivi de « (≈ X €) » seulement s'il diffère de son arrondi. */
const exactEtArrondi = (exact) => { const a = arrondiSurcout(exact); return a === exact ? eurosCalcul(exact) : `${eurosCalcul(exact)} (≈${NBSP}${eurosCalcul(a)})`; };

// ------------------------------------------------------------------ Lecture d'une ligne de la base
/** Une ligne de v_hausses_calcul_surcout en nombres (la porte rend les numeric en texte). null sans ligne ou sans les colonnes de 047. */
export function lireCalcul(c) {
  if (!c || typeof c !== 'object' || !('surcout_an_moyen' in c) || !('ecart_unitaire' in c)) return null;
  const n = (k) => nombre(c[k]);
  return {
    id: c.article_fournisseur_id ?? null, groupe: c.article_reference_id ?? null, fournisseur: c.fournisseur ?? '',
    quantite: n('quantite_periode'), montant: n('montant_periode'), nbAchats: n('nb_achats_periode'), periode: n('periode_mois'), mois: n('mois_couverts'),
    moinsCherId: c.article_moins_cher_id ?? null, fournisseurMoinsCher: c.fournisseur_moins_cher ?? '', prixDernier: n('prix_dernier'), prixMoinsCher: n('prix_moins_cher'), dateMoinsCher: c.date_moins_cher ?? null,
    ecart: n('ecart_unitaire'), surcoutPeriode: n('surcout_periode'), surcoutAn: n('surcout_an'),
    prixMoyen: n('prix_moyen'), moinsCherMoyenId: c.article_moins_cher_moyen_id ?? null, fournisseurMoinsCherMoyen: c.fournisseur_moins_cher_moyen ?? '',
    montantMoinsCherMoyen: n('montant_periode_moins_cher_moyen'), quantiteMoinsCherMoyen: n('quantite_periode_moins_cher_moyen'), prixMoyenMoinsCher: n('prix_moyen_moins_cher'),
    ecartMoyen: n('ecart_unitaire_moyen'), surcoutPeriodeMoyen: n('surcout_periode_moyen'), surcoutAnMoyen: n('surcout_an_moyen'),
    // L'unité des quantités du calcul (unité de référence quand le prix est ramené), lue dans la base (relecture Fable de la PR 889).
    unite: c.unite ?? null,
  };
}

/**
 * Pourquoi un montant manque (null si le montant est là et vaut au moins 1 € une fois arrondi). Cas : C1 (le moins cher au dernier prix), C2 (écart nul ou
 * arrondi à 0), C2b (écart réel, montant arrondi à 0 € : « moins de 1 € », au dernier prix comme au prix moyen), C3 (le moins cher au prix moyen), C3b (même prix moyen que le moins cher), C4 (prix moyen impossible), C5 (pas de ligne de la base).
 */
export function raisonsSurcout(calcul) {
  const c = calcul && 'surcoutAnMoyen' in calcul ? calcul : lireCalcul(calcul);
  if (!c) return { dernier: null, moyen: RAISONS_SURCOUT.C5 };
  let dernier = null;
  if (c.ecart === null || c.surcoutAn === null) dernier = c.moinsCherId ? RAISONS_SURCOUT.C2 : RAISONS_SURCOUT.C1;
  else if (arrondiSurcout(c.surcoutAn) === 0) dernier = c.ecart > 0 ? RAISONS_SURCOUT.C2b : RAISONS_SURCOUT.C2;
  let moyen = null;
  if (c.ecartMoyen === null || c.surcoutAnMoyen === null) {
    if (c.prixMoyen === null || c.prixMoyenMoinsCher === null || !c.moinsCherMoyenId) moyen = RAISONS_SURCOUT.C4;
    else if (c.moinsCherMoyenId === c.id) moyen = RAISONS_SURCOUT.C3;
    else moyen = RAISONS_SURCOUT.C3b;
  } else if (arrondiSurcout(c.surcoutAnMoyen) === 0) moyen = c.ecartMoyen > 0 ? RAISONS_SURCOUT.C2b : RAISONS_SURCOUT.C3b;
  return { dernier, moyen };
}

/**
 * Un article d'un groupe ABSENT de v_hausses_calcul_surcout alors que la vue répond (elle ne garde que les articles plus chers en (a) OU en (b)) : il n'est plus
 * cher dans aucun des deux calculs. (a) : C1, ou C2 s'il a un moins cher au dernier prix (`aUnMoinsCher`, lu dans v_hausses_cartes) ; (b) : C3 (décision prise
 * seul : la vue ne dit pas s'il est le moins cher au prix moyen ou à égalité). Un article hors groupe n'a rien à comparer : à ne pas appeler.
 */
export function raisonsHorsCalcul({ aUnMoinsCher = false } = {}) {
  return { dernier: aUnMoinsCher ? RAISONS_SURCOUT.C2 : RAISONS_SURCOUT.C1, moyen: RAISONS_SURCOUT.C3 };
}

/**
 * Les deux montants d'un article : { dernier: { exact, arrondi } | null, moyen: { exact, arrondi, mois } | null } (arrondi = arrondiSurcout, celui de la carte et
 * de la fenêtre). Un montant absent : null (sa raison : raisonsSurcout). null sans la ligne de la base (047 pas installée, panne).
 */
export function montantsSurcout(calcul) {
  const c = calcul && 'surcoutAnMoyen' in calcul ? calcul : lireCalcul(calcul);
  if (!c) return null;
  return {
    dernier: c.ecart !== null && c.surcoutAn !== null ? { exact: c.surcoutAn, arrondi: arrondiSurcout(c.surcoutAn) } : null,
    moyen: c.ecartMoyen !== null && c.surcoutAnMoyen !== null ? { exact: c.surcoutAnMoyen, arrondi: arrondiSurcout(c.surcoutAnMoyen), mois: c.mois } : null,
  };
}

/** Titre d'un bloc ou texte d'une puce : « Au dernier prix : ≈ 2 000 € », « Au prix moyen sur 9 mois : 0 € (le moins cher) ». */
function titreBloc(cle, c, montant, raison) {
  const debut = cle === 'dernier' ? 'Au dernier prix' : c && c.mois !== null && raison?.code !== 'C5' ? `Au prix moyen sur ${moisLibelle(c.mois)}` : 'Au prix moyen';
  if (raison) return `${debut} : ${raison.texte}`;
  return `${debut} : ≈${NBSP}${eurosCalcul(montant.arrondi)}`;
}

/**
 * Les étapes de la bulle « ⓘ voir le calcul » d'un article (dessin validé du 01/12, diapo 2) : { titre, blocs, phrase, raisons }. `blocs` : toujours DEUX
 * ({ cle: 'dernier' | 'moyen', titre, etapes, raison }), le dernier prix d'abord ; un montant absent garde son bloc (son titre dit la raison, une seule ligne
 * courte au lieu des 3 étapes). Noms : `nomCarte` (l'article de la carte), `nomMoinsCher` (le moins cher au dernier prix), `nomMoinsCherMoyen` (au prix moyen) ;
 * sans nom donné, le fournisseur lu dans la base. `unite` : l'unité des quantités ; par défaut celle de la base (colonne unite de 047), « unités » si inconnue. null sans la ligne de la base (pas de ⓘ).
 */
export function etapesCalculSurcout(calcul, { nomCarte, nomMoinsCher, nomMoinsCherMoyen, unite } = {}) {
  const c = calcul && 'surcoutAnMoyen' in calcul ? calcul : lireCalcul(calcul);
  if (!c) return null;
  const m = montantsSurcout(c);
  const r = raisonsSurcout(c);
  const carte = nomCarte || c.fournisseur || 'cet article';
  const moinsCher = nomMoinsCher || c.fournisseurMoinsCher || 'le moins cher';
  const moinsCherMoyen = nomMoinsCherMoyen || c.fournisseurMoinsCherMoyen || 'le moins cher';
  const u = unites(unite ?? c.unite);
  const q = `${quantiteCalcul(c.quantite ?? 0)} ${u.pluriel}`;
  const mois = c.mois !== null ? moisExacts(c.mois) : '';
  const blocs = [];
  if (r.dernier || !m.dernier) {
    const raison = r.dernier ?? RAISONS_SURCOUT.C1;
    blocs.push({ cle: 'dernier', titre: titreBloc('dernier', c, m.dernier, raison), etapes: [raison.explication], raison });
  } else {
    blocs.push({
      cle: 'dernier', titre: titreBloc('dernier', c, m.dernier, null), raison: null,
      etapes: [
        `Écart : ${eurosCalcul(c.prixDernier)} (dernier prix chez ${carte}) ${MOINS} ${eurosCalcul(c.prixMoinsCher)} (dernier prix chez ${moinsCher}) = ${eurosCalcul(c.ecart)} par ${u.singulier}`,
        `${q} sur ${mois} mois × ${eurosCalcul(c.ecart)} = ${eurosCalcul(c.surcoutPeriode)}`,
        `Ramené à un an : ${eurosCalcul(c.surcoutPeriode)} × 12 ÷ ${mois} = ${exactEtArrondi(c.surcoutAn)}`,
      ],
    });
  }
  if (r.moyen || !m.moyen) {
    const raison = r.moyen ?? RAISONS_SURCOUT.C4;
    blocs.push({ cle: 'moyen', titre: titreBloc('moyen', c, m.moyen, raison), etapes: [raison.explication], raison });
  } else {
    blocs.push({
      cle: 'moyen', titre: titreBloc('moyen', c, m.moyen, null), raison: null,
      etapes: [
        `Prix moyen = total payé ÷ quantité. ${carte} : ${eurosCalcul(c.montant)} ÷ ${quantiteCalcul(c.quantite)} = ${eurosCalcul(c.prixMoyen)}. `
          + `${moinsCherMoyen} : ${eurosCalcul(c.montantMoinsCherMoyen)} ÷ ${quantiteCalcul(c.quantiteMoinsCherMoyen)} = ${eurosCalcul(c.prixMoyenMoinsCher)}`,
        `Écart : ${eurosCalcul(c.prixMoyen)} ${MOINS} ${eurosCalcul(c.prixMoyenMoinsCher)} = ${eurosCalcul(c.ecartMoyen)} par ${u.singulier}`,
        `${q} × ${eurosCalcul(c.ecartMoyen)} = ${eurosCalcul(c.surcoutPeriodeMoyen)}, ramené à un an : ${eurosCalcul(c.surcoutPeriodeMoyen)} × 12 ÷ ${mois} = ${exactEtArrondi(c.surcoutAnMoyen)}`,
      ],
    });
  }
  return { titre: TITRE_CALCUL_SURCOUT, blocs, phrase: phraseCalcul(c, m), raisons: { dernier: r.dernier, moyen: r.moyen } };
}

/**
 * La phrase grise de la bulle (Q11 : SEULEMENT dans la bulle, jamais affichée en permanence) : la phrase fixe ; puis, quand les deux montants sont là,
 * « Ici, le moins cher a baissé récemment. » (ou « a monté ») SEULEMENT si le moins cher est le même article aux deux calculs et que son dernier prix est
 * sous (ou au-dessus de) son prix moyen, sinon PHRASE_PRIX_ONT_BOUGE ; puis la période : « 9 mois = depuis le premier achat. » ou « 24 mois = la période de
 * l'espace. ». Un montant manque : pas de comparaison.
 */
export function phraseCalcul(calcul, montants = montantsSurcout(calcul)) {
  const c = calcul && 'surcoutAnMoyen' in calcul ? calcul : lireCalcul(calcul);
  const morceaux = [PHRASE_CALCUL_FIXE];
  if (montants?.dernier && montants?.moyen) {
    // « Le moins cher a baissé / monté » seulement si c'est le MÊME article des deux côtés et que son dernier prix est sous / au-dessus de son prix moyen ;
    // sinon (deux moins chers différents, ou c'est l'article lui-même qui a bougé) la phrase neutre (relecture Fable de la PR 889).
    const meme = c && c.moinsCherId && c.moinsCherId === c.moinsCherMoyenId && c.prixMoinsCher !== null && c.prixMoyenMoinsCher !== null;
    if (meme && c.prixMoinsCher < c.prixMoyenMoinsCher) morceaux.push('Ici, le moins cher a baissé récemment.');
    else if (meme && c.prixMoinsCher > c.prixMoyenMoinsCher) morceaux.push('Ici, le moins cher a monté récemment.');
    else morceaux.push(PHRASE_PRIX_ONT_BOUGE);
  }
  if (c && c.mois !== null) {
    morceaux.push(c.periode !== null && c.mois >= c.periode ? `${moisExacts(c.mois)} mois = la période de l’espace.` : `${moisExacts(c.mois)} mois = depuis le premier achat.`);
  }
  return morceaux.join(' ');
}

// ------------------------------------------------------------------ Le groupe (fenêtre « Groupe » des Articles, boîte jaune)
const lettreDe = (lettres, id) => { const v = lettres instanceof Map ? lettres.get(id) : lettres?.[id]; return typeof v === 'string' ? v : v?.lettre ?? ''; };
const rangDe = (lettres, id) => { const v = lettres instanceof Map ? lettres.get(id) : lettres?.[id]; return typeof v === 'object' && v && Number.isFinite(v.rang) ? v.rang : null; };
const parLettre = (lettres) => (x, y) => (rangDe(lettres, x) ?? 1e9) - (rangDe(lettres, y) ?? 1e9) || lettreDe(lettres, x).localeCompare(lettreDe(lettres, y)) || String(x).localeCompare(String(y));

/**
 * Les deux montants d'un GROUPE (boîte jaune de la fenêtre, Q12 : en euros EXACTS, pour que l'addition tombe juste) : { dernier, moyen }, chacun
 * { total, arrondi, detail, lignes, sans } ou null s'il n'y a aucun montant. total = Σ des surcout_an (ou surcout_an_moyen) de la base, jamais recalculé ;
 * detail = « 2 840 € = A 2 000 € + C 840 € » ; lignes = une par article (plus cher : « A : 2 000 € » ; le moins cher : « B est le moins cher : 0 € » ; deux moins
 * chers différents → deux lignes ; sans montant : sa ligne reste avec la raison) ; sans = lettres des articles sans montant faute de données (« (sans C : pas
 * assez de données) » dans detail). `calculs` : les lignes de v_hausses_calcul_surcout du groupe ; `lettres` : Map identifiant → lettre (ou { lettre, rang }).
 */
export function etapesCalculSurcoutGroupe(calculs, { lettres = new Map() } = {}) {
  const liste = (calculs ?? []).map((x) => (x && 'surcoutAnMoyen' in x ? x : lireCalcul(x))).filter(Boolean);
  const bloc = (cle) => {
    const champ = cle === 'dernier' ? 'surcoutAn' : 'surcoutAnMoyen';
    const ecart = cle === 'dernier' ? 'ecart' : 'ecartMoyen';
    const presents = [], moinsChers = new Set(), sans = [], lignes = [];
    for (const c of liste) {
      const raison = raisonsSurcout(c)[cle];
      const mc = cle === 'dernier' ? c.moinsCherId : c.moinsCherMoyenId;
      if (mc) moinsChers.add(mc);
      if (c[ecart] !== null && c[champ] !== null) presents.push(c);
      else if (raison?.code === 'C1' || raison?.code === 'C3') moinsChers.add(c.id);
      // Relecture Fable de la PR 892 : seules les vraies données manquantes (C4) vont dans « sans … pas assez de données » ; un article au prix du moins cher
      // (C2, C3b) garde sa ligne avec sa raison (« 0 € (au prix du moins cher) ») et compte pour 0 €.
      else if (raison?.code === 'C4') { sans.push(c.id); lignes.push({ id: c.id, texte: `${lettreDe(lettres, c.id)} : ${raison.texte}`, raison }); }
      else if (raison) lignes.push({ id: c.id, texte: `${lettreDe(lettres, c.id)} : ${raison.texte}`, raison });
    }
    for (const id of moinsChers) if (!presents.some((c) => c.id === id)) lignes.push({ id, texte: `${lettreDe(lettres, id)} est le moins cher : 0${NBSP}€`, raison: null });
    for (const c of presents) lignes.push({ id: c.id, texte: `${lettreDe(lettres, c.id)} : ${eurosCalcul(c[champ])}`, raison: null, montant: c[champ] });
    const ordre = parLettre(lettres);
    lignes.sort((x, y) => ordre(x.id, y.id));
    if (presents.length === 0) return { total: null, arrondi: null, detail: null, lignes, sans: sans.map((id) => lettreDe(lettres, id)) };
    // Somme au centime (les montants de la base ont 2 décimales) : jamais 2 839,9999999 €.
    const total = Math.round(presents.reduce((t, c) => t + c[champ] * 100, 0)) / 100;
    const termes = [...presents].sort((x, y) => ordre(x.id, y.id)).map((c) => `${lettreDe(lettres, c.id)} ${eurosCalcul(c[champ])}`);
    const lettresSans = sans.sort(ordre).map((id) => lettreDe(lettres, id));
    const suite = lettresSans.length ? ` (sans ${lettresSans.join(', ')} : pas assez de données)` : '';
    return { total, arrondi: arrondiSurcout(total), detail: `${eurosCalcul(total)} = ${termes.join(' + ')}${suite}`, lignes, sans: lettresSans };
  };
  const premier = liste[0];
  return { dernier: bloc('dernier'), moyen: bloc('moyen'), mois: premier?.mois ?? null, periode: premier?.periode ?? null };
}

// ------------------------------------------------------------------ Le détail « Voir les achats » et son export
const lireLigne = (l) => ({
  id: l.article_fournisseur_id ?? null, fournisseur: l.fournisseur ?? '', ligneId: l.ligne_id ?? null, factureId: l.facture_id ?? null, numero: l.numero ?? '',
  date: String(l.date_prix ?? '').slice(0, 10), quantite: nombre(l.quantite), montant: nombre(l.montant_ht), unite: l.unite ?? '',
  ecart: nombre(l.ecart_unitaire), surcout: nombre(l.surcout_ligne), ecartMoyen: nombre(l.ecart_unitaire_moyen), surcoutMoyen: nombre(l.surcout_ligne_moyen),
});
const dateCourte = (d) => { const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return x ? `${x[3]}/${x[2]}` : d; };
const dateLongue = (d) => { const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return x ? `${x[3]}/${x[2]}/${x[1]}` : d; };
const somme = (valeurs) => (valeurs.length ? Math.round(valeurs.reduce((t, v) => t + v * 100, 0)) / 100 : null);

/**
 * Les lignes du tableau « Voir les achats » (lignes de v_hausses_surcout_lignes, déjà triées par la lecture) : { lettre, id, fournisseur, date (« 12/03 »),
 * numero, quantite, unite, texteQuantite (« 150 m² »), surcout, surcoutMoyen, texteSurcout et texteSurcoutMoyen (« — » quand l'achat n'a pas ce surcoût) }.
 */
export function lignesDetail(lignes, lettres = new Map()) {
  return (lignes ?? []).map(lireLigne).map((l) => ({
    ...l, lettre: lettreDe(lettres, l.id), dateCourte: dateCourte(l.date),
    texteQuantite: `${quantiteCalcul(l.quantite ?? 0)} ${unites(l.unite).pluriel}`,
    texteSurcout: l.surcout === null ? '—' : eurosCalcul(l.surcout), texteSurcoutMoyen: l.surcoutMoyen === null ? '—' : eurosCalcul(l.surcoutMoyen),
  }));
}

/**
 * Les totaux du détail, pour chaque montant (le dernier prix d'abord) : { titre (le même « ≈ X € » que la carte et la fenêtre), totalPeriode (Σ lignes = Σ
 * surcout_periode de la base), texteTotal (« Total sur 9 mois : 1 500 € »), an (Σ surcout_an de la base), texteAn (« Ramené à un an : 1 500 € × 12 ÷ 9 = ≈ 2 000 € »),
 * raison } ; et la note grise (les deux écarts et leurs prix, les mois). `calculs` : les lignes de v_hausses_calcul_surcout des articles du détail.
 */
export function totauxDetail(lignes, calculs) {
  const ls = (lignes ?? []).map(lireLigne);
  const cs = (calculs ?? []).map((x) => (x && 'surcoutAnMoyen' in x ? x : lireCalcul(x))).filter(Boolean);
  const mois = cs[0]?.mois ?? null;
  const total = (cle) => {
    const champLigne = cle === 'dernier' ? 'surcout' : 'surcoutMoyen';
    const champAn = cle === 'dernier' ? 'surcoutAn' : 'surcoutAnMoyen';
    const ecart = cle === 'dernier' ? 'ecart' : 'ecartMoyen';
    const totalPeriode = somme(ls.map((l) => l[champLigne]).filter((v) => v !== null));
    const avec = cs.filter((c) => c[ecart] !== null && c[champAn] !== null);
    const an = somme(avec.map((c) => c[champAn]));
    const raison = cs.length === 0 ? (cle === 'moyen' ? RAISONS_SURCOUT.C5 : null) : avec.length === 0 ? raisonsSurcout(cs[0])[cle] ?? RAISONS_SURCOUT.C4 : null;
    const libelle = cle === 'dernier' ? 'au dernier prix' : mois !== null ? `au prix moyen sur ${moisLibelle(mois)}` : 'au prix moyen';
    const titre = raison ? `Surcoût ${libelle} : ${raison.texte}` : an !== null ? `Surcoût ${libelle} : ≈${NBSP}${eurosCalcul(arrondiSurcout(an))}` : `Surcoût ${libelle} : —`;
    if (totalPeriode === null || an === null || mois === null) {
      return { cle, titre, totalPeriode, an, raison, texteTotal: `Total sur ${mois !== null ? moisExacts(mois) : '?'} mois (${libelle}) : ${raison ? raison.texte : '—'}`, texteAn: null };
    }
    return {
      cle, titre, totalPeriode, an, raison,
      texteTotal: `Total sur ${moisExacts(mois)} mois (${libelle}) : ${eurosCalcul(totalPeriode)}`,
      texteAn: `Ramené à un an (${libelle}) : ${eurosCalcul(totalPeriode)} × 12 ÷ ${moisExacts(mois)} = ≈${NBSP}${eurosCalcul(arrondiSurcout(an))}`,
    };
  };
  const notes = [];
  for (const c of cs) {
    const qui = c.fournisseur ? `${c.fournisseur} : ` : '';
    const a = c.ecart !== null ? `écart au dernier prix ${eurosCalcul(c.ecart)} par unité (${eurosCalcul(c.prixDernier)} contre ${eurosCalcul(c.prixMoinsCher)})` : null;
    const b = c.ecartMoyen !== null ? `écart au prix moyen ${eurosCalcul(c.ecartMoyen)} par unité (${eurosCalcul(c.prixMoyen)} contre ${eurosCalcul(c.prixMoyenMoinsCher)})` : null;
    if (a || b) notes.push(`${qui}${[a, b].filter(Boolean).join(' ; ')}.`);
  }
  if (mois !== null) notes.push(`${moisExacts(mois)} mois couverts.`);
  return { dernier: total('dernier'), moyen: total('moyen'), note: notes.join(' '), mois };
}

/**
 * Le fichier « ⬇ Exporter le détail (Excel) » (Q5 : CSV lisible par Excel) : { nom, entetes, lignes } pour achatscommun/csv.js. Colonnes : Lettre, Article,
 * Fournisseur, Date, Facture, Quantité, Unité, Écart au dernier prix (€), Surcoût au dernier prix (€), Écart au prix moyen (€), Surcoût au prix moyen (€) ;
 * puis les totaux et « Ramené à un an » des deux montants (une cellule absente reste vide ; la ligne des totaux dit la raison). Écarts à 4 décimales,
 * quantités à 3, montants à 2. `libelle` : l'article ou le groupe (dans le nom du fichier) ; `jour` : AAAA-MM-JJ ; `articles` : Map identifiant → libellé.
 */
export const ENTETES_DETAIL_SURCOUT = Object.freeze(['Lettre', 'Article fournisseur', 'Fournisseur', 'Date', 'Facture', 'Quantité', 'Unité', 'Écart au dernier prix (€)',
  'Surcoût au dernier prix (€)', 'Écart au prix moyen (€)', 'Surcoût au prix moyen (€)']);
const nomDeFichier = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'article';
export function fichierDetail(lignes, calculs, lettres = new Map(), { libelle = '', jour = '', articles = new Map() } = {}) {
  const ls = lignesDetail(lignes, lettres);
  const t = totauxDetail(lignes, calculs);
  const nb = (v, d) => (v === null ? null : { nombre: v, decimales: d });
  const corps = ls.map((l) => [l.lettre, (articles instanceof Map ? articles.get(l.id) : articles?.[l.id]) ?? '', l.fournisseur, dateLongue(l.date), l.numero,
    nb(l.quantite, 3), unites(l.unite).pluriel, nb(l.ecart, 4), nb(l.surcout, 2), nb(l.ecartMoyen, 4), nb(l.surcoutMoyen, 2)]);
  const cellule = (x, champ) => (x[champ] !== null ? nb(x[champ], 2) : x.raison ? x.raison.texte : null);
  const mois = t.mois !== null ? moisExacts(t.mois) : '?';
  corps.push(['', `Total sur ${mois} mois`, '', '', '', null, '', null, cellule(t.dernier, 'totalPeriode'), null, cellule(t.moyen, 'totalPeriode')]);
  corps.push(['', `Ramené à un an (× 12 ÷ ${mois})`, '', '', '', null, '', null, cellule(t.dernier, 'an'), null, cellule(t.moyen, 'an')]);
  return { nom: `calcul-surcout-${nomDeFichier(libelle)}${jour ? `-${jour}` : ''}.csv`, entetes: [...ENTETES_DETAIL_SURCOUT], lignes: corps };
}
