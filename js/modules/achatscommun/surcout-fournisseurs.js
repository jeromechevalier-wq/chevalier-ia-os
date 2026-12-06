// Code partagé des modules Achats ET de l'assistant (idée 33, 01/12/2026) : le surcoût sur un an PAR FOURNISSEUR et MOIS PAR MOIS, en DEUX montants (au dernier
// prix, puis au prix moyen sur N mois). LOGIQUE PURE : aucune base, aucun écran, seulement ./calcul-surcout.js, ./formats-prix.js et ./ecarts.js ; copié tel quel
// vers le serveur (functions/partage/achats-surcout-fournisseurs.js, imports réécrits par scripts/preparer-fonctions.js).
// Règle de Jérôme : les calculs vivent dans la BASE (migration 049 : v_hausses_surcout_fournisseurs, v_hausses_surcout_mois, sommes des chiffres de 047) ; ici on ne
// fait que mettre en mots, arrondir pour l'affichage et poser les mois sur l'axe du graphique (addition de chiffres déjà calculés par la base).
// La somme par fournisseur = la somme des montants EXACTS de v_hausses_calcul_surcout de ses articles plus chers (même règle que montantsSurcout de
// calcul-surcout.js) ; ce n'est PAS la somme des cartes affichées dans Prix et hausses (qui ne montre que les articles en hausse, en montants arrondis).
// Règle « on ne cache jamais une ligne » (01/12/2026) : un montant absent garde sa place et dit pourquoi (RAISONS_SURCOUT_FOURNISSEUR, cas F1 à F5).
// Lettres : jamais ici (l'écran passe les lettres des fournisseurs, l'assistant leurs noms ; lettres.js n'est jamais copié au serveur).
import { RAISONS_SURCOUT, TITRE_CALCUL_SURCOUT, eurosCalcul, quantiteCalcul, moisExacts, lireCalcul, raisonsSurcout } from './calcul-surcout.js';
import { nombre } from './formats-prix.js';
import { arrondiSurcout } from './ecarts.js';

const NBSP = ' '; // espace insécable avant « € » et après « ≈ »
const MOINS = '−'; // signe moins des étapes

/** Les colonnes lues dans v_hausses_surcout_fournisseurs (049) : nommées, jamais « * ». */
export const COLONNES_SURCOUT_FOURNISSEURS = Object.freeze(['fournisseur_id', 'fournisseur', 'nb_articles', 'nb_articles_groupe', 'nb_articles_compares', 'nb_plus_chers',
  'nb_plus_chers_moyen', 'surcout_periode', 'surcout_an', 'surcout_periode_moyen', 'surcout_an_moyen', 'periode_mois', 'mois_couverts']);
/** Les colonnes lues dans v_hausses_surcout_mois (049) : une ligne par fournisseur × article × mois. */
export const COLONNES_SURCOUT_MOIS = Object.freeze(['fournisseur_id', 'fournisseur', 'article_fournisseur_id', 'article_reference_id', 'mois', 'nb_achats', 'quantite', 'unite',
  'ecart_unitaire', 'ecart_unitaire_moyen', 'surcout_mois', 'surcout_mois_moyen', 'periode_mois', 'mois_couverts']);

/**
 * Les raisons d'un montant absent (brief idée 33, A5 et relecture Fable B-5), mot pour mot dans la colonne, la fiche et la réponse de l'assistant.
 * F3 dépend de la période : raisonAucunAchat(N). F4 = le texte de C5, F5 = celui de C2b (mêmes mots que la carte de Prix et hausses).
 */
export const RAISONS_SURCOUT_FOURNISSEUR = Object.freeze({
  F1: Object.freeze({ code: 'F1', texte: '0 € (le moins cher)' }),
  F2: Object.freeze({ code: 'F2', texte: 'pas de comparaison (aucun article comparé à un autre fournisseur)' }),
  F4: Object.freeze({ code: 'F4', texte: RAISONS_SURCOUT.C5.texte }),
  F5: Object.freeze({ code: 'F5', texte: RAISONS_SURCOUT.C2b.texte }),
});
/** F3 : le fournisseur n'a aucun achat sur la période de l'espace (« aucun achat sur 24 mois »). */
export function raisonAucunAchat(periodeMois) {
  const n = Number(periodeMois);
  return Object.freeze({ code: 'F3', texte: Number.isFinite(n) && n > 0 ? `aucun achat sur ${n} mois` : 'aucun achat sur la période' });
}
/** La phrase grise de l'ⓘ du bloc (tutoiement, docs/consignes-ui.md). */
export const PHRASE_ESTIMATION = 'Estimation : ce que tu aurais payé en moins en achetant chez le moins cher.';

// ------------------------------------------------------------------ Lecture d'une ligne de la base
/** Une ligne de v_hausses_surcout_fournisseurs en nombres (la porte rend les numeric en texte). null sans ligne ou sans les colonnes de 049. */
export function lireSurcoutFournisseur(ligne) {
  if (!ligne || typeof ligne !== 'object' || !('surcout_an' in ligne) || !('nb_plus_chers' in ligne)) return null;
  const n = (k) => nombre(ligne[k]);
  const groupe = n('nb_articles_groupe');
  return {
    id: ligne.fournisseur_id ?? null, fournisseur: ligne.fournisseur ?? '',
    nbArticles: n('nb_articles') ?? 0, nbArticlesGroupe: groupe ?? 0, nbArticlesCompares: ('nb_articles_compares' in ligne ? n('nb_articles_compares') : groupe) ?? 0,
    nbPlusChers: n('nb_plus_chers') ?? 0, nbPlusChersMoyen: n('nb_plus_chers_moyen') ?? 0,
    surcoutPeriode: n('surcout_periode'), surcoutAn: n('surcout_an'), surcoutPeriodeMoyen: n('surcout_periode_moyen'), surcoutAnMoyen: n('surcout_an_moyen'),
    periode: n('periode_mois'), mois: n('mois_couverts'),
  };
}
const lu = (x) => (x && 'surcoutAnMoyen' in x && 'nbPlusChers' in x ? x : lireSurcoutFournisseur(x));

/**
 * Les deux montants d'un fournisseur : { dernier: { exact, arrondi } | null, moyen: { exact, arrondi, mois } | null } (arrondi = arrondiSurcout, le même que les
 * cartes). Un montant existe quand au moins un article est plus cher pour ce montant. null sans la ligne de la base (fournisseur absent, vue absente).
 */
export function montantsFournisseur(ligne) {
  const f = lu(ligne);
  if (!f) return null;
  return {
    dernier: f.nbPlusChers > 0 && f.surcoutAn !== null ? { exact: f.surcoutAn, arrondi: arrondiSurcout(f.surcoutAn) } : null,
    moyen: f.nbPlusChersMoyen > 0 && f.surcoutAnMoyen !== null ? { exact: f.surcoutAnMoyen, arrondi: arrondiSurcout(f.surcoutAnMoyen), mois: f.mois } : null,
  };
}

/**
 * Pourquoi un montant manque, pour chacun des deux : { dernier, moyen }, chacun une raison ({ code, texte }) ou null (le montant est là et vaut au moins 1 € arrondi).
 * F4 : vue absente ou lecture en échec (`vueLue` faux) ; F3 : fournisseur absent de la vue (aucun achat sur la période ; `periodeMois` = période de l'espace) ;
 * F5 : montant présent mais arrondi à 0 € (y compris une somme de 0,00 € avec un article plus cher) ; F2 : aucun article comparé à un autre fournisseur ;
 * F1 : des articles comparés, aucun plus cher pour ce montant. Un montant présent n'est jamais caché.
 */
export function raisonsFournisseur(ligne, { vueLue = true, periodeMois = null } = {}) {
  if (!vueLue) return { dernier: RAISONS_SURCOUT_FOURNISSEUR.F4, moyen: RAISONS_SURCOUT_FOURNISSEUR.F4 };
  const f = lu(ligne);
  if (!f) { const r = raisonAucunAchat(periodeMois); return { dernier: r, moyen: r }; }
  const m = montantsFournisseur(f);
  const raison = (montant) => {
    if (montant) return montant.arrondi === 0 ? RAISONS_SURCOUT_FOURNISSEUR.F5 : null;
    return f.nbArticlesCompares > 0 ? RAISONS_SURCOUT_FOURNISSEUR.F1 : RAISONS_SURCOUT_FOURNISSEUR.F2;
  };
  return { dernier: raison(m.dernier), moyen: raison(m.moyen) };
}

// ------------------------------------------------------------------ L'axe des mois du graphique « Payé en trop, mois par mois »
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 2026-06 » → « juin » ; avec l'année : « juin 2026 ». */
export function libelleMois(mois, { avecAnnee = false } = {}) {
  const x = /^(\d{4})-(\d{2})/.exec(String(mois ?? ''));
  if (!x) return String(mois ?? '');
  const nom = MOIS_FR[Number(x[2]) - 1] ?? x[2];
  return avecAnnee ? `${nom} ${x[1]}` : nom;
}
const cleMois = (v) => { const x = /^(\d{4})-(\d{2})/.exec(String(v ?? '')); return x ? `${x[1]}-${x[2]}` : null; };
/** Le mois d'aujourd'hui (« AAAA-MM ») : une date « AAAA-MM-JJ », « AAAA-MM » ou un objet Date (lu en heure locale). */
function moisDuJour(aujourdhui) {
  if (aujourdhui instanceof Date && !Number.isNaN(aujourdhui.getTime())) return `${aujourdhui.getFullYear()}-${String(aujourdhui.getMonth() + 1).padStart(2, '0')}`;
  return cleMois(aujourdhui);
}
const indexMois = (cle) => { const [a, m] = cle.split('-').map(Number); return a * 12 + (m - 1); };
const moisDeIndex = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/** Le jour complet { a, m, d } d'une date « AAAA-MM-JJ » ou d'un objet Date (heure locale) ; null pour « AAAA-MM » (le jour est alors inconnu). */
function jourComplet(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return { a: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return x ? { a: Number(x[1]), m: Number(x[2]), d: Number(x[3]) } : null;
}
/**
 * Le mois (indice) du plus ancien achat : « mois couverts » = mois entiers + jours ÷ 30 depuis ce premier achat (migration 046). On remonte d'autant à partir d'aujourd'hui
 * (6,47 mois depuis le 15 décembre : le 1er juin). Sans le jour d'aujourd'hui (« AAAA-MM »), on arrondit au mois inférieur ; les mois présents dans `lignesMois` s'ajoutent de toute façon.
 */
function moisDuPremierAchat(aujourdhui, moisCouverts, jour) {
  const j = jourComplet(aujourdhui);
  if (!j) return indexMois(jour) - Math.floor(moisCouverts);
  const entier = Math.floor(moisCouverts);
  const jours = Math.round((moisCouverts - entier) * 30);
  const debutMois = new Date(Date.UTC(j.a, j.m - 1 - entier, 1));
  const dernier = new Date(Date.UTC(debutMois.getUTCFullYear(), debutMois.getUTCMonth() + 1, 0)).getUTCDate();
  const d = new Date(Date.UTC(debutMois.getUTCFullYear(), debutMois.getUTCMonth(), Math.min(j.d, dernier) - jours));
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}
const sommeCentimes = (valeurs) => Math.round(valeurs.reduce((t, v) => t + v * 100, 0)) / 100;

/**
 * Les mois de l'axe (relecture Fable A-3) : du plus ancien entre (a) le mois du plus ancien achat de l'espace (aujourd'hui − mois couverts, au jour près quand le jour est connu) et (b) le plus ancien mois
 * présent dans `lignesMois`, jusqu'au mois en cours (ou au dernier mois présent s'il est plus tard). 9 mois couverts en décembre : de mars à décembre (10 mois),
 * mars compris. Chaque mois : { mois: 'AAAA-MM', dernier, moyen, quantite, unite } ; dernier et moyen = sommes des lignes de ce mois (0 sans achat) ; quantite et
 * unite seulement si toutes les lignes du mois sont du même article ET de la même unité (on n'additionne jamais des m² et des kg), sinon null.
 */
export function moisDuGraphique(lignesMois, { moisCouverts = null, aujourdhui = new Date() } = {}) {
  const lignes = (lignesMois ?? []).map((l) => ({
    mois: cleMois(l.mois), article: l.article_fournisseur_id ?? null, unite: l.unite ?? null, quantite: nombre(l.quantite),
    dernier: nombre(l.surcout_mois), moyen: nombre(l.surcout_mois_moyen),
  })).filter((l) => l.mois);
  const jour = moisDuJour(aujourdhui);
  if (!jour) return [];
  const mc = nombre(moisCouverts);
  const debuts = [];
  if (mc !== null && mc > 0) debuts.push(moisDuPremierAchat(aujourdhui, mc, jour)); // le mois du plus ancien achat de l'espace, jamais un mois vide de plus (relecture Fable de la PR 895)
  for (const l of lignes) debuts.push(indexMois(l.mois));
  if (!debuts.length) return [];
  const debut = Math.min(...debuts);
  const fin = Math.max(indexMois(jour), ...lignes.map((l) => indexMois(l.mois)));
  const axe = [];
  for (let i = debut; i <= fin; i += 1) {
    const cle = moisDeIndex(i);
    const du = lignes.filter((l) => l.mois === cle);
    const articles = new Set(du.map((l) => l.article));
    const unites = new Set(du.map((l) => l.unite));
    const memes = du.length > 0 && articles.size === 1 && unites.size === 1 && !unites.has(null) && du.every((l) => l.quantite !== null);
    axe.push({
      mois: cle,
      dernier: sommeCentimes(du.map((l) => l.dernier).filter((v) => v !== null)),
      moyen: sommeCentimes(du.map((l) => l.moyen).filter((v) => v !== null)),
      quantite: memes ? Math.round(du.reduce((t, l) => t + l.quantite, 0) * 1e6) / 1e6 : null,
      unite: memes ? du[0].unite : null,
    });
  }
  return axe;
}

// ------------------------------------------------------------------ L'ⓘ du bloc : le calcul ligne par ligne (mêmes mots à l'écran et pour l'assistant)
const nomDans = (noms, id, defaut) => {
  const v = noms instanceof Map ? noms.get(id) : noms && typeof noms === 'object' ? noms[id] : undefined;
  return typeof v === 'string' && v ? v : defaut;
};
const UNITES = { m2: 'm²', m3: 'm³', u: 'u.' };
export const uniteCourte = (u) => { const t = String(u ?? '').trim(); return Object.hasOwn(UNITES, t) ? UNITES[t] : t; };
const environ = (n) => `≈${NBSP}${eurosCalcul(arrondiSurcout(n))}`;

/**
 * Les 3 étapes de l'ⓘ du bloc « Payé en trop, mois par mois » (brief idée 33, B6, et relecture Fable A-4) : { titre, etapes, lignesMois, parArticle, totaux, phrase }.
 *   1. « Écart d'aujourd'hui, article par article » : « Bloc béton 20 : B 100 € − A 90 € = 10 € (dernier prix) · B 100 € − A 94 € = 6 € (prix moyen) » ;
 *   2. « Chaque mois : quantité × écart » : « juin | Bloc béton 20 | 60 | × 10 € = 600 € | × 6 € = 360 € », puis « Total sur 9 mois : 1 500 € · 900 € » ;
 *   3. « Sur un an » : une ligne par article avec son montant exact sur un an (celui de la bulle ⓘ de sa carte dans Prix et hausses), puis le total.
 * `fournisseur` : la ligne de v_hausses_surcout_fournisseurs ; `lignesMois` : ses lignes de v_hausses_surcout_mois ; `calculs` : les lignes de
 * v_hausses_calcul_surcout de ses articles. Noms (relecture Fable B-8.4) : `noms` (Map ou objet : identifiant d'article → nom du fournisseur à écrire ; l'écran
 * passe des lettres, l'assistant les noms) ; sans nom donné, le fournisseur lu dans la base. `articles` : identifiant → désignation de l'article.
 * null sans la ligne du fournisseur.
 */
export function etapesSurcoutFournisseur(fournisseur, lignesMois, calculs, { noms = new Map(), articles = new Map() } = {}) {
  const f = lu(fournisseur);
  if (!f) return null;
  const cs = (calculs ?? []).map((x) => (x && 'surcoutAnMoyen' in x && 'ecart' in x ? x : lireCalcul(x))).filter(Boolean);
  const nomArticle = (id) => nomDans(articles, id, 'Article fournisseur');
  const m = montantsFournisseur(f);
  const r = raisonsFournisseur(f);
  const mois = f.mois !== null ? moisExacts(f.mois) : null;
  // Étape 1 : l'écart d'aujourd'hui, article par article (seulement les articles plus chers pour au moins un des deux montants).
  const plusChers = cs.filter((c) => c.ecart !== null || c.ecartMoyen !== null)
    .sort((x, y) => nomArticle(x.id).localeCompare(nomArticle(y.id), 'fr') || String(x.id).localeCompare(String(y.id)));
  const etape1 = plusChers.map((c) => {
    const lui = nomDans(noms, c.id, c.fournisseur || 'ce fournisseur');
    const rc = raisonsSurcout(c);
    const a = c.ecart !== null
      ? `${lui} ${eurosCalcul(c.prixDernier)} ${MOINS} ${nomDans(noms, c.moinsCherId, c.fournisseurMoinsCher || 'le moins cher')} ${eurosCalcul(c.prixMoinsCher)} = ${eurosCalcul(c.ecart)} (dernier prix)`
      : `dernier prix : ${(rc.dernier ?? RAISONS_SURCOUT.C1).texte}`;
    const b = c.ecartMoyen !== null
      ? `${lui} ${eurosCalcul(c.prixMoyen)} ${MOINS} ${nomDans(noms, c.moinsCherMoyenId, c.fournisseurMoinsCherMoyen || 'le moins cher')} ${eurosCalcul(c.prixMoyenMoinsCher)} = ${eurosCalcul(c.ecartMoyen)} (prix moyen)`
      : `prix moyen : ${(rc.moyen ?? RAISONS_SURCOUT.C3).texte}`;
    return `${nomArticle(c.id)} : ${a} · ${b}`;
  });
  // Étape 2 : chaque mois × article, quantité × écart (chiffres de v_hausses_surcout_mois, tels quels).
  const lm = (lignesMois ?? []).map((l) => ({
    mois: cleMois(l.mois), id: l.article_fournisseur_id ?? null, quantite: nombre(l.quantite), unite: l.unite ?? null,
    ecart: nombre(l.ecart_unitaire), ecartMoyen: nombre(l.ecart_unitaire_moyen), surcout: nombre(l.surcout_mois), surcoutMoyen: nombre(l.surcout_mois_moyen),
  })).filter((l) => l.mois).sort((x, y) => x.mois.localeCompare(y.mois) || nomArticle(x.id).localeCompare(nomArticle(y.id), 'fr') || String(x.id).localeCompare(String(y.id)));
  const annees = new Set(lm.map((l) => l.mois.slice(0, 4)));
  const tableau = lm.map((l) => {
    const libelle = libelleMois(l.mois, { avecAnnee: annees.size > 1 });
    const q = l.quantite !== null ? quantiteCalcul(l.quantite) : '?';
    const a = l.surcout !== null && l.ecart !== null ? `× ${eurosCalcul(l.ecart)} = ${eurosCalcul(l.surcout)}` : '—';
    const b = l.surcoutMoyen !== null && l.ecartMoyen !== null ? `× ${eurosCalcul(l.ecartMoyen)} = ${eurosCalcul(l.surcoutMoyen)}` : '—';
    return { ...l, libelleMois: libelle, article: nomArticle(l.id), cellules: [libelle, nomArticle(l.id), `${q}${l.unite ? ` ${uniteCourte(l.unite)}` : ''}`, a, b], texte: `${libelle} | ${nomArticle(l.id)} | ${q}${l.unite ? ` ${uniteCourte(l.unite)}` : ''} | ${a} | ${b}` };
  });
  const totalPeriode = (cle) => (cle === 'dernier' ? f.surcoutPeriode : f.surcoutPeriodeMoyen);
  const texteMontant = (montant, valeur, raison) => (montant && valeur !== null ? eurosCalcul(valeur) : raison ? raison.texte : '—');
  const totalMois = `Total sur ${mois ?? '?'} mois : ${texteMontant(m.dernier, totalPeriode('dernier'), r.dernier)} · ${texteMontant(m.moyen, totalPeriode('moyen'), r.moyen)}`;
  // Étape 3 : sur un an, article par article (le montant exact de la bulle de sa carte), puis le total.
  const parArticle = plusChers.map((c) => {
    const rc = raisonsSurcout(c);
    const a = c.ecart !== null && c.surcoutAn !== null ? eurosCalcul(c.surcoutAn) : (rc.dernier ?? RAISONS_SURCOUT.C1).texte;
    const b = c.ecartMoyen !== null && c.surcoutAnMoyen !== null ? eurosCalcul(c.surcoutAnMoyen) : (rc.moyen ?? RAISONS_SURCOUT.C3).texte;
    return { id: c.id, article: nomArticle(c.id), dernier: c.ecart !== null ? c.surcoutAn : null, moyen: c.ecartMoyen !== null ? c.surcoutAnMoyen : null,
      raisonDernier: c.ecart !== null ? null : (rc.dernier ?? RAISONS_SURCOUT.C1).texte, raisonMoyen: c.ecartMoyen !== null ? null : (rc.moyen ?? RAISONS_SURCOUT.C3).texte, texte: `${nomArticle(c.id)} : ${a} · ${b}` };
  });
  const surUnAn = (montant, periode, raison) => (montant && periode !== null && mois !== null
    ? `${eurosCalcul(periode)} × 12 ÷ ${mois} ${environ(montant.exact)}` : raison ? raison.texte : '—');
  const totalAn = `Sur un an : ${surUnAn(m.dernier, f.surcoutPeriode, r.dernier)} · ${surUnAn(m.moyen, f.surcoutPeriodeMoyen, r.moyen)}`;
  const etapes = [
    { titre: 'Écart d’aujourd’hui, article par article', lignes: etape1.length ? etape1 : ['Aucun article plus cher que le moins cher de son article interne.'] },
    { titre: 'Chaque mois : quantité × écart', lignes: [...tableau.map((t) => t.texte), totalMois] },
    { titre: 'Sur un an', lignes: [...parArticle.map((p) => p.texte), totalAn] },
  ];
  const fin = f.mois !== null ? (f.periode !== null && f.mois >= f.periode ? `${moisExacts(f.mois)} mois = la période de l’espace.` : `${moisExacts(f.mois)} mois = depuis le premier achat.`) : '';
  return {
    titre: TITRE_CALCUL_SURCOUT, etapes, lignesMois: tableau, parArticle,
    totaux: {
      dernier: { periode: m.dernier ? f.surcoutPeriode : null, an: m.dernier ? m.dernier.exact : null, arrondi: m.dernier ? m.dernier.arrondi : null, raison: r.dernier },
      moyen: { periode: m.moyen ? f.surcoutPeriodeMoyen : null, an: m.moyen ? m.moyen.exact : null, arrondi: m.moyen ? m.moyen.arrondi : null, raison: r.moyen },
      mois: f.mois,
    },
    phrase: [PHRASE_ESTIMATION, fin].filter(Boolean).join(' '),
  };
}
