// Code partagé des modules Achats (C12, PR 2, 01/12/2026) : l'AFFICHAGE du surcoût sur un an en DEUX montants (dessin validé par Jérôme le 01/12, diapos 1 à 3,
// et panneau « Voir les achats » de verif2.png). Utilisé par la carte de Prix et hausses (tableauachats/onglet-prix.js) et par la fenêtre « Groupe » des
// Articles (achatsarticles/ecran-association.js). AUCUN CALCUL ici : les chiffres viennent de la base (migration 047, lue par calcul-surcout-donnees.js), les
// mots, les raisons et les arrondis de calcul-surcout.js (une seule source, la même que l'assistant). Ce fichier ne fait que construire les éléments de la page.
// Règle « on ne cache jamais une ligne » (01/12/2026) : une puce dont le montant manque reste, avec le texte de son cas (RAISONS_SURCOUT).
import { h, valeurManquante } from '../../os/ui.js';
import { estUnManque, manqueDeRaison, BULLE_NON_LUE } from './donnee-manquante.js';
import { feuilleCommune } from './feuille-commune.js';
import { TEXTE_SURCOUT_LECTURE, eurosCalcul, moisExacts, moisLibelle, lignesDetail, totauxDetail, fichierDetail } from './calcul-surcout.js';
import { construireCsv } from './csv.js';
import { telechargerCsv } from './telecharger-csv.js';

const NBSP = ' ';
export const TITRE_DEUX_MONTANTS = 'Surcoût sur un an au même volume :';
export const TITRE_DEUX_MONTANTS_GROUPE = 'Surcoût de l’article interne sur un an au même volume :';
export const TEXTE_LECTURE_ACHATS = 'Lecture des achats…';
export { TEXTE_SURCOUT_LECTURE };
export const TEXTE_ACHATS_ILLISIBLES = 'Les achats n’ont pas pu être lus.';
export const TEXTE_EXPORTER_DETAIL = '⬇ Exporter le détail (Excel)';
export const TEXTE_VOIR_CALCUL = 'Voir le calcul';
export const TEXTE_TOTAL_NON_LU = 'pas disponible pour l’instant';

/** « ≈ 2 000 € » (arrondi de la carte et de la bande) ou « 2 840 € » (euros exacts de la boîte jaune du groupe, Q12). */
const texteMontant = (m, exact) => (exact ? eurosCalcul(m.exact) : `≈${NBSP}${eurosCalcul(m.arrondi)}`);
/** « au prix moyen sur 9 mois » ; sans les mois quand ils sont inconnus ou que le calcul n'est pas disponible (C5). */
export const libelleMoyen = (mois, raison) => (mois !== null && mois !== undefined && raison?.code !== 'C5' ? `au prix moyen sur ${moisLibelle(mois)}` : 'au prix moyen');

/**
 * Les deux puces (diapo 1) : « Surcoût sur un an au même volume : », puis « • au dernier prix : ≈ X € » (toujours la première) et « • au prix moyen sur N mois :
 * ≈ Y € » suivie de `info` (le ⓘ). Les deux puces ont la même couleur. `montants` : { dernier, moyen } de montantsSurcout (null pour un montant absent) ;
 * `raisons` : { dernier, moyen } (texte du cas quand le montant manque) ; `exact` : euros exacts, sans « ≈ » (boîte jaune du groupe) ; `suites` : { dernier, moyen },
 * un texte ajouté après le montant (« (A 2 000 € + C 840 €) »).
 */
export function lignesDeuxMontants({ montants, mois = null, raisons = {}, info = null, exact = false, suites = {}, titre = TITRE_DEUX_MONTANTS } = {}) {
  feuilleCommune();
  const puce = (cle, libelle, extra) => {
    const m = montants?.[cle] ?? null;
    const r = raisons?.[cle] ?? null;
    // Règle du 02/12/2026 : un montant qui MANQUE (C4, C5, non lu) s'écrit « – ⓘ », la raison dans la bulle ; une valeur connue (« 0 € (le moins cher) », « moins de 1 € ») reste écrite.
    const libelleCase = `Surcoût ${libelle}`;
    const valeur = m && !r ? h('strong', { class: 'cs-montant' }, texteMontant(m, exact))
      : h('span', { class: 'cs-raison-courte', dataset: { raison: r?.code ?? '' } }, !r ? valeurManquante(BULLE_NON_LUE, libelleCase) : estUnManque(r) ? manqueDeRaison(r, libelleCase) : r.texte);
    return h('li', { class: 'cs-puce', dataset: { role: `puce-${cle}` } }, `${libelle} : `, valeur, m && !r && suites[cle] ? ` ${suites[cle]}` : '', extra);
  };
  return h('div', { class: 'cs-montants', dataset: { role: 'deux-montants' } },
    h('span', { class: 'cs-montants-titre' }, titre),
    h('ul', { class: 'cs-puces' }, puce('dernier', 'au dernier prix'), puce('moyen', libelleMoyen(mois, raisons?.moyen), info ? [' ', info] : null)));
}

/** Pendant la lecture de la vue 047 : à la place des deux puces, « Surcoût sur un an : … » (la boîte garde sa place, rien n'est caché). */
export function lectureDeuxMontants() {
  feuilleCommune();
  return h('p', { class: 'cs-montants', role: 'status', dataset: { role: 'deux-montants-lecture' } }, TEXTE_SURCOUT_LECTURE);
}

/** Le surcoût n'a pas pu être lu du tout : la boîte garde sa place et dit « Surcoût sur un an : – ⓘ » (`bulle` : pourquoi). */
export const TEXTE_SURCOUT_SANS_VALEUR = 'Surcoût sur un an : ';
export function surcoutNonLu(bulle) {
  feuilleCommune();
  return h('p', { class: 'cs-montants', dataset: { role: 'surcout-non-lu' } }, TEXTE_SURCOUT_SANS_VALEUR, valeurManquante(bulle, 'Surcoût sur un an'));
}

/** Le ⓘ rond, fixe (sans clignotement, Q3), accessible au clavier : un <details> dont le <summary> est le rond ; `contenu` : la bulle (diapo 2). */
export function boutonVoirCalcul({ contenu, role = 'voir-calcul', lien = null }) {
  feuilleCommune();
  return h('details', { class: lien ? 'cs-calcul cs-calcul-lien' : 'cs-calcul', dataset: { role } },
    lien ? h('summary', { class: 'cs-lien-detail', title: TEXTE_VOIR_CALCUL }, lien)
      : h('summary', { class: 'cs-info', 'aria-label': TEXTE_VOIR_CALCUL, title: TEXTE_VOIR_CALCUL }, h('span', { 'aria-hidden': 'true' }, 'i')),
    h('div', { class: 'cs-bulle', dataset: { role: 'bulle-calcul' } }, contenu));
}

/** Un bloc d'étapes (bordure gauche orange) : son titre, puis 3 étapes numérotées, ou une seule ligne de raison quand le montant manque (C6). */
const blocEtapes = (bloc) => h('section', { class: 'cs-bloc', dataset: { role: `bloc-${bloc.cle}` } },
  h('p', { class: 'cs-bloc-titre' }, bloc.titre),
  bloc.raison ? h('p', { class: 'cs-raison', dataset: { raison: bloc.raison.code } }, bloc.etapes[0])
    : h('ol', { class: 'cs-etapes' }, bloc.etapes.map((t) => h('li', { class: 'cs-etape' }, t))));

/**
 * La bulle d'une carte (diapo 2) : titre, les deux blocs d'étapes de etapesCalculSurcout, la phrase grise (Q11 : seulement ici) et « Voir les N achats → »
 * qui déplie le détail DANS la bulle. `detail` : le <details> rendu par detailAchats.
 */
export function bulleCalcul(etapes, detail) {
  return [
    h('p', { class: 'cs-bulle-titre' }, etapes.titre),
    ...etapes.blocs.map(blocEtapes),
    h('p', { class: 'cs-phrase', dataset: { role: 'phrase-grise' } }, etapes.phrase),
    detail,
  ];
}

/**
 * « Voir les N achats → » (ou « Voir les achats → » sans nombre pour le groupe, Q6) : un <details> qui lit les achats AU PREMIER CLIC seulement (« Lecture des
 * achats… » ; en échec : « Les achats n'ont pas pu être lus. » + « Réessayer », cas D1). `charger()` : promesse des lignes de v_hausses_surcout_lignes.
 * `calculs` : les lignes de v_hausses_calcul_surcout des articles du détail ; `lettres` : Map id → { lettre, rang } ; `articles` : Map id → libellé (export) ;
 * `titre` : « Détail du calcul · A · Fournisseur Bleu » ; `groupe` : colonne « Article » en tête ; `libelle` et `jour` : le nom du fichier.
 */
export function detailAchats({ resume, titre, charger, calculs, lettres = new Map(), articles = new Map(), groupe = false, libelle = '', jour = '' }) {
  feuilleCommune();
  const corps = h('div', { class: 'cs-detail-corps', dataset: { role: 'detail-calcul' } });
  let etat = 'rien'; // 'rien' | 'lecture' | 'lu' | 'erreur'
  const lire = async () => {
    etat = 'lecture';
    corps.replaceChildren(h('p', { class: 'cs-note', role: 'status' }, TEXTE_LECTURE_ACHATS));
    try {
      const lignes = await charger();
      etat = 'lu';
      corps.replaceChildren(...tableauDetail({ titre, lignes, calculs, lettres, articles, groupe, libelle, jour }));
    } catch (e) {
      console.warn('Calcul du surcoût : achats illisibles', e?.code ?? e?.message);
      etat = 'erreur';
      corps.replaceChildren(h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'detail-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTE_ACHATS_ILLISIBLES, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-detail' }, onclick: () => { void lire(); } }, 'Réessayer')));
    }
  };
  const d = h('details', { class: 'cs-detail', dataset: { role: 'voir-achats' } }, h('summary', { class: 'cs-lien' }, resume), corps);
  d.addEventListener('toggle', () => { if (d.open && etat === 'rien') void lire(); });
  return d;
}

/** Le contenu du détail : titre, tableau (Date | Qté | Surcoût (dernier prix) | Surcoût (prix moyen)), totaux, « Ramené à un an », note grise, export. */
function tableauDetail({ titre, lignes, calculs, lettres, articles, groupe, libelle, jour }) {
  const ls = lignesDetail(lignes, lettres);
  const t = totauxDetail(lignes, calculs);
  // Dans la bulle du calcul (cas 8 tranché par Jérôme) : pas de ⓘ dans une bulle ; un total absent écrit sa raison en toutes lettres, jamais un tiret seul.
  const cellTotal = (x) => (x.totalPeriode !== null ? eurosCalcul(x.totalPeriode) : x.raison ? x.raison.texte : TEXTE_TOTAL_NON_LU);
  const mois = t.mois !== null ? `${moisExacts(t.mois)} mois` : '';
  const exporter = () => {
    const f = fichierDetail(lignes, calculs, lettres, { libelle, jour, articles });
    telechargerCsv(f.nom, construireCsv(f.entetes, f.lignes));
  };
  return [
    h('p', { class: 'cs-detail-titre' }, titre),
    h('div', { class: 'cs-defile' }, h('table', { class: 'cs-table', dataset: { role: 'detail-table' } },
      h('thead', {}, h('tr', {}, groupe ? h('th', { scope: 'col' }, 'Article fournisseur') : null, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col', class: 'cs-droite' }, 'Qté'),
        h('th', { scope: 'col', class: 'cs-droite' }, 'Surcoût (dernier prix)'), h('th', { scope: 'col', class: 'cs-droite' }, 'Surcoût (prix moyen)'))),
      h('tbody', {}, ls.map((l) => h('tr', { dataset: { ligne: l.ligneId ?? '' } },
        groupe ? h('td', {}, h('span', { class: 'cg-lettre' }, l.lettre)) : null, h('td', { title: l.date }, l.dateCourte), h('td', { class: 'cs-droite' }, l.texteQuantite),
        h('td', { class: 'cs-droite', dataset: { role: 'surcout-ligne' } }, l.texteSurcout), h('td', { class: 'cs-droite', dataset: { role: 'surcout-ligne-moyen' } }, l.texteSurcoutMoyen)))),
      h('tfoot', {}, h('tr', { dataset: { role: 'detail-total' } }, h('th', { scope: 'row', colspan: groupe ? 3 : 2 }, `Total sur ${mois}`),
        h('td', { class: 'cs-droite', dataset: { role: 'total-dernier' } }, cellTotal(t.dernier)), h('td', { class: 'cs-droite', dataset: { role: 'total-moyen' } }, cellTotal(t.moyen)))))),
    h('p', { class: 'cs-an', dataset: { role: 'an-dernier' } }, t.dernier.texteAn ?? t.dernier.titre),
    h('p', { class: 'cs-an', dataset: { role: 'an-moyen' } }, t.moyen.texteAn ?? t.moyen.titre),
    t.note ? h('p', { class: 'cs-note' }, t.note) : null,
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'exporter-detail-calcul' }, onclick: exporter }, TEXTE_EXPORTER_DETAIL),
  ].filter(Boolean);
}
