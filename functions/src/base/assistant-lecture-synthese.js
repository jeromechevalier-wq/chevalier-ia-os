// « /assistant », PR 4 (seconde partie, 26/12/2026) : tableau de bord des achats (A1), dépenses (A2), fournisseurs (A23, A24). Lecture seule : tout passe par la
// `transaction` « lecture seule » et le `lecteur` de assistant-lecture.js (liste de vues fermée, colonnes interdites). Les CALCULS sont ceux de l'écran : les fichiers
// de js/modules/ copiés tels quels par scripts/preparer-fonctions.js. Aucune somme ni pourcentage refait quand l'écran a la fonction.
import { calculerAControler, calculerAchats, calculerBudgets, calculerRangement, calculerHausses } from '../../partage/modules/tableauachats/une-page-logique.js';
import { VUE_FACTURES, VUE_CHANTIERS, VUE_FACTURES_CHANTIERS, VUE_FOURN_FICHES, VUE_FOURN_FACTURES, VUE_A_TRAITER, COLONNES_FACTURES, COLONNES_CHANTIERS, COLONNES_DESTINATIONS, COLONNES_A_TRAITER, enFactureTableau, enDestination } from '../../partage/modules/tableauachats/colonnes.js';
import { filtrerFacturesParParts } from '../../partage/modules/tableauachats/filtrage.js';
import { sansChantier } from '../../partage/modules/tableauachats/calculs.js';
import { totauxPeriode, celluleTotal, compterFactures, STATUTS_FOURNISSEUR, articlesAuxStatuts } from '../../partage/modules/achatsfournisseurs/logique.js';
import { lireStatutsFournisseurs } from '../../partage/modules/achatscommun/statuts-fournisseurs.js';
import { idFicheDeFacture } from '../../partage/modules/achatscommun/fiche-de-facture.js';
import { ibansDuFournisseur } from '../../partage/modules/achatscommun/fiche-fournisseur-logique.js';
import { seriesGroupe, fenetrePeriode } from '../../partage/modules/achatscommun/courbe-prix.js';
import { correspondSaisie, exact } from '../../partage/recherche-texte.js';
import { listerRapport } from './rapport-categories-assistant.js';
import { LIMITE_MAX } from './porte-requetes.js';
import { ErreurAssistant } from '../mcp/assistant/erreurs.js';

export const MESSAGE_FOURNISSEUR_INTROUVABLE = 'Fournisseur introuvable.';
export const PAGES_MAX = 20;
const PAS_INSTALLE = 'Ce n’est pas encore installé dans cet espace.';

const MORCEAU = 500;
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Le client de lecture que les fichiers de l'écran attendent (`lire(vue, { colonnes, filtres, tri })` → { lignes, tronque }), posé sur le `lecteur` de « /assistant » :
 * une requête à la fois, chacune dans son point de reprise (une lecture facultative en panne ne casse pas la transaction), pages de 1 000, 20 au plus.
 */
export function clientDeLecture(cx, catalogue, lecteur) {
  const lire = lecteur(cx, catalogue);
  let file = Promise.resolve();
  const liste = (v) => `(${v.map((x) => `"${String(x).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')})`;
  async function une(vue, { colonnes, filtres = [], tri = [] }) {
    if (!catalogue?.relations?.get(vue)) throw Object.assign(new Error('Table ou vue inconnue.'), { statut: 404, codeServeur: 'relation_inconnue' });
    const paires = filtres.map(([col, op, v]) => [col, `${op}.${op === 'in' ? liste(v) : String(v)}`]);
    const cles = tri.map((t) => (typeof t === 'string' ? t : `${t.col}.${t.asc === false ? 'desc' : 'asc'}`));
    await cx.interroger('savepoint synthese');
    try {
      const lignes = [];
      let plein = true;
      for (let p = 0; plein && p < PAGES_MAX; p += 1) {
        const r = await lire(vue, { colonnes, filtres: paires, tri: cles, limite: LIMITE_MAX, decalage: p * LIMITE_MAX });
        lignes.push(...r);
        plein = r.length >= LIMITE_MAX;
      }
      await cx.interroger('release savepoint synthese');
      return { lignes, tronque: plein };
    } catch (e) {
      await cx.interroger('rollback to savepoint synthese');
      await cx.interroger('release savepoint synthese');
      // Une vue pas ouverte à l'assistant vaut « absente » : l'écran a son repli (v_negociations à la place de la vue allégée).
      if (e?.code === 'lecture_refusee') e.codeServeur = 'lecture_refusee';
      throw e;
    }
  }
  return {
    lire: (vue, options) => { const p = file.then(() => une(vue, options)); file = p.catch(() => {}); return p; },
    fonctions: catalogue?.fonctions,
  };
}

/** La lecture principale : une vue absente est dite, une liste coupée aussi (jamais un total sur une partie). */
async function obligatoire(c, vue, colonnes, tri) {
  let r;
  try { r = await c.lire(vue, { colonnes, tri }); } catch (e) {
    if (e?.codeServeur === 'relation_inconnue') throw new ErreurAssistant(PAS_INSTALLE, 'pas_installe');
    throw e;
  }
  if (r.tronque) throw new ErreurAssistant('Trop de lignes pour calculer un total juste : à voir à l’écran.', 'trop_long');
  return r.lignes;
}
/** Une lecture de secours : les lignes, ou null (vue absente, panne ou liste coupée). */
async function secours(c, vue, demande) {
  try { const r = await c.lire(vue, demande); return r.tronque ? null : r.lignes; } catch { return null; }
}

export function creerLecturesSynthese({ transaction, lecteur, journal = () => {} }) {
  const dans = (email, action, travail) => transaction(email, action, (cx, cat) => travail(clientDeLecture(cx, cat, lecteur), cx, cat));
  const lireFactures = async (c) => (await obligatoire(c, VUE_FACTURES, COLONNES_FACTURES, ['date_ref.desc', 'facture_id'])).map(enFactureTableau);

  /** A1 : les cases de l'écran « Tableau de bord », celles dont le module est visible. */
  const tableau = (email, { jour, factures: avecFactures, chantiers: avecChantiers }) => dans(email, 'tableau_de_bord_achats', async (c) => {
    const annee = Number(jour.slice(0, 4));
    const depart = `${annee - 1}-01-01`;
    const factures = avecFactures ? await lireFactures(c) : [];
    const rendu = {};
    if (avecFactures) {
      rendu.aControler = calculerAControler(factures);
      rendu.achats = calculerAchats(factures, jour);
      const mois = rendu.achats.mois;
      const avancement = await secours(c, 'v_factures_avancement', { colonnes: ['facture_id', 'chantiers_reste', 'chantiers_montants', 'chantiers_total_ht', 'chantiers_fait_ht'], tri: ['facture_id'] });
      const bons = await secours(c, 'v_bl_factures_avancement', { colonnes: ['facture_id', 'reste', 'montants', 'total_ht', 'fait_ht'], tri: ['facture_id'] }); // la colonne « BL »
      rendu.rangees = calculerRangement(factures, mois, { avancement, bons });
    }
    if (avecChantiers) {
      const lus = await obligatoire(c, VUE_CHANTIERS, COLONNES_CHANTIERS, ['chantier', 'chantier_id']);
      let sans = null;
      if (avecFactures) {
        let destinations = [];
        try {
          const r = await c.lire(VUE_FACTURES_CHANTIERS, { colonnes: COLONNES_DESTINATIONS, filtres: [['affectee', 'eq', 'true']], tri: ['date_ref.desc', 'facture_id', 'ou', 'chantier_id'] });
          destinations = r.tronque ? null : r.lignes.filter((x) => x.affectee === true).map(enDestination);
        } catch (e) { destinations = e?.codeServeur === 'relation_inconnue' ? [] : null; }
        if (destinations) { const x = sansChantier(filtrerFacturesParParts(factures, destinations, {}).parts); sans = { nb: x.nb, montant: x.montant_ht }; }
      }
      rendu.budgets = calculerBudgets(lus, sans);
    }
    const couts = async (vue, colonnes, tri) => {
      try {
        const r = await c.lire(vue, { colonnes, filtres: [['date_depart', 'eq', depart]], tri });
        return r.tronque ? { lecture: 'trop', lignes: [] } : { lecture: 'ok', lignes: r.lignes };
      } catch (e) { return { lecture: e?.codeServeur === 'relation_inconnue' ? 'absente' : 'panne', lignes: [] }; }
    };
    const parFournisseur = await couts('v_carnets_hausses_fournisseurs', ['fournisseur_id', 'date_depart', 'total_euros', 'pourcentage', 'nb_articles_sans_calcul'], ['fournisseur_id']);
    const parMois = await couts('v_carnets_hausses_mois', ['fournisseur_id', 'date_depart', 'mois', 'total_euros'], ['fournisseur_id', 'mois']);
    const aTraiter = await secours(c, VUE_A_TRAITER, { colonnes: COLONNES_A_TRAITER, tri: ['article_fournisseur_id'] });
    // Seulement les colonnes que le compte regarde (jamais « qui a décidé » ni « qui a saisi »).
    const negociations = await secours(c, 'v_negociations', { colonnes: ['decision_id', 'etat', 'decision_archivee_le', 'jours_depuis'], tri: ['decision_id'] });
    const fiches = await secours(c, VUE_FOURN_FICHES, { colonnes: ['fournisseur_id', 'fournisseur'], tri: ['fournisseur_id'] });
    const noms = new Map((fiches ?? []).map((f) => [String(f.fournisseur_id), f.fournisseur ?? '']));
    rendu.hausses = calculerHausses({ couts: parFournisseur, parMois, aDecider: aTraiter ? aTraiter.length : null, negociations, noms, vraisNoms: noms, anneeDepart: annee - 1, anneeCourante: annee });
    return rendu;
  });

  /** Ce que la liste et la fiche des Fournisseurs montrent, pour toutes les fiches (mêmes fonctions que l'écran). */
  // `suivi` faux (Tableau de bord éteint pour la personne) : ni négociations, ni coût des hausses, ni jours sans nouvelles, et rien n'est lu pour eux.
  async function chargerFournisseurs(c, { maintenant, criteres, suivi = false, avecIban = false }) {
    const fiches = await obligatoire(c, 'fournisseurs', ['id', 'siren', 'nom'], ['id']);
    const factures = await obligatoire(c, 'factures', ['id', 'fournisseur_siren', 'etablissement_id', 'numero', 'date_facture', 'montant_ttc', 'statut', 'type_document', 'created_at', ...(avecIban ? ['iban_normalise'] : [])], ['id']);
    const agences = (await secours(c, 'etablissements_fournisseur', { colonnes: ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'], tri: ['id'] }));
    const depenses = await secours(c, VUE_FOURN_FACTURES, { colonnes: ['facture_id', 'fournisseur_id', 'date_ref', 'montant_ht'], tri: ['date_ref.desc', 'facture_id'] });
    const totaux = depenses ? totauxPeriode(depenses, criteres, maintenant) : null;
    const annee = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(maintenant)) - 1;
    const couts = !suivi ? null : await secours(c, 'v_carnets_hausses_fournisseurs', { colonnes: ['fournisseur_id', 'date_depart', 'total_euros', 'pourcentage', 'nb_articles_sans_calcul'], filtres: [['date_depart', 'eq', `${annee}-01-01`]], tri: ['fournisseur_id'] });
    const coutDe = new Map((couts ?? []).map((x) => [String(x.fournisseur_id), x]));
    const statuts = suivi ? await lireStatutsFournisseurs(c, maintenant) : null;
    const comptes = compterFactures(factures, fiches, agences ?? []);
    const ligne = (f) => {
      const compte = comptes.get(f.id);
      const total = celluleTotal(totaux, f.id);
      const cout = coutDe.get(String(f.id));
      const s = statuts?.get(String(f.id));
      return {
        id: f.id, nom: f.nom ?? null, siren: f.siren ?? null,
        nbFactures: compte?.nb ?? 0, derniereFacture: compte?.derniere ? String(compte.derniere).slice(0, 10) : null,
        totalDepenseHt: total.montant,
        ...(suivi ? {
          coutDesHaussesHt: cout ? nombre(cout.total_euros) : null, coutDepuis: `${annee}-01-01`,
          negociations: statuts ? Object.fromEntries(STATUTS_FOURNISSEUR.map((k) => [k, s?.statuts[k].length ?? 0])) : null,
          joursSansNouvelles: s?.inactivite?.jours ?? null,
          enNegociation: statuts ? articlesAuxStatuts(s, STATUTS_FOURNISSEUR) > 0 : null,
        } : {}),
        nonComptees: (total.sansDate ?? 0) + (total.apres ?? 0),
      };
    };
    return { fiches, factures, agences, totaux, statuts, ligne };
  }

  /** A23 : une ligne par fiche fournisseur ; le tri, la vue et la page se font dans l'action. */
  /** `texte` : partie du nom ou SIREN, comparée comme la recherche des écrans. */
  const fournisseurs = (email, { texte = '', ...options }) => dans(email, 'lister_fournisseurs', async (c) => {
    const d = await chargerFournisseurs(c, options);
    const fiches = texte ? d.fiches.filter((f) => correspondSaisie(texte, [f.nom, exact(f.siren)])) : d.fiches;
    return { lignes: fiches.map(d.ligne), totauxLus: d.totaux !== null, negociationsLues: d.statuts !== null };
  });

  /** A24 : la fiche d'un fournisseur. `avecFactures` : les dernières factures (module Factures). */
  const fournisseur = (email, id, { avecFactures = false, ...options }) => dans(email, 'lire_fournisseur', async (c) => {
    const d = await chargerFournisseurs(c, { ...options, avecIban: true });
    const f = d.fiches.find((x) => String(x.id) === String(id));
    if (!f) throw new ErreurAssistant(MESSAGE_FOURNISSEUR_INTROUVABLE, 'introuvable');
    const siennes = d.factures.filter((x) => String(idFicheDeFacture(x, d.fiches, d.agences ?? [])) === String(f.id));
    const jour = (x) => String(x.date_facture ?? x.created_at ?? '');
    const etat = { a_valider: 'à valider', acceptee: 'comptée', refusee: 'rejetée' };
    return {
      fournisseur: d.ligne(f),
      agences: d.agences ? d.agences.filter((a) => String(a.fournisseur_id) === String(f.id) && !a.fusionne_dans).map((a) => ({ nomAgence: a.nom_agence ?? null, ville: a.ville ?? null, siret: a.siret ?? null })) : null,
      ibans: ibansDuFournisseur(siennes).map((x) => ({ iban: x.iban, vuLe: x.vuLe ? String(x.vuLe).slice(0, 10) : null })),
      ...(avecFactures ? {
        dernieresFactures: [...siennes].sort((a, b) => jour(b).localeCompare(jour(a))).slice(0, 10).map((x) => ({
          id: x.id, numero: x.numero ?? null, date: x.date_facture ?? null, etat: etat[x.statut] ?? null,
          montantTtc: nombre(x.montant_ttc) === null ? null : x.type_document === 'avoir' ? -Math.abs(Number(x.montant_ttc)) : Number(x.montant_ttc),
        })),
      } : {}),
    };
  });

  /** A2 par fournisseur : la colonne « Total dépensé » de l'écran Fournisseurs, pour la période choisie. */
  const depensesFournisseurs = (email, { maintenant, criteres }) => dans(email, 'depenses_achats', async (c) => {
    const fiches = await obligatoire(c, 'fournisseurs', ['id', 'nom'], ['id']);
    const factures = await obligatoire(c, VUE_FOURN_FACTURES, ['facture_id', 'fournisseur_id', 'date_ref', 'montant_ht'], ['date_ref.desc', 'facture_id']);
    const totaux = totauxPeriode(factures, criteres, maintenant);
    const groupes = fiches.map((f) => ({ id: f.id, nom: f.nom ?? null, totalHt: celluleTotal(totaux, f.id).montant }));
    return { groupes, nonComptees: [...totaux.sansDate.values(), ...totaux.apres.values()].reduce((s, n) => s + n, 0) };
  });

  /** A2 par mois : la courbe « Achats HT » du tableau de bord (les 12 derniers mois complets et le cumul). */
  const depensesMois = (email, { jour }) => dans(email, 'depenses_achats', async (c) => {
    const a = calculerAchats(await lireFactures(c), jour);
    return { mois: a.mois, arreteAu: a.arreteAu, serie: a.serie, cumul: a.cumul, aucuneFacture: a.aucuneFacture };
  });

  /** A2 par catégorie : le rapport de l'écran « Rapports » (la fonction de la base), un mois à la fois. */
  const depensesCategories = (email, { mois, maintenant }) => transaction(email, 'depenses_achats', (cx, cat) => listerRapport({ cx, cat, mois, maintenant: () => maintenant.getTime(), journal, avertissement: undefined }));

  /**
   * A36 : la courbe de la fiche d'un article interne (les articles validés, la période de l'espace), avec la fonction de l'écran (seriesGroupe).
   * L'écran part de la vue des lignes d'achat, fermée ici : mêmes factures (v_td_factures : comptées, ni avoir ni date future), seulement pour CET article.
   * Ne sort qu'un prix par jour et par article : ni quantité, ni montant, ni facture, ni chantier. Une lecture manquante ou coupée = pas de courbe.
   */
  const courbeArticle = (email, articleInterneId, { maintenant }) => dans(email, 'lire_article_achat', async (c) => {
    const liens = await secours(c, 'rapprochements_articles', { colonnes: ['article_fournisseur_id', 'coefficient'], filtres: [['article_reference_id', 'eq', articleInterneId], ['valide_le', 'not.is', 'null']], tri: ['article_fournisseur_id'] });
    const reglage = await secours(c, 'v_reglages_achats', { colonnes: ['periode_mois'], tri: ['periode_mois'] });
    const mois = Number(reglage?.[0]?.periode_mois);
    const periodeMois = Number.isInteger(mois) && mois > 0 ? mois : 12;
    if (!liens) return null;
    const lignes = liens.length ? await secours(c, 'lignes_facture', { colonnes: ['id', 'article_fournisseur_id', 'facture_id', 'quantite', 'montant_ht'], filtres: [['article_fournisseur_id', 'in', liens.map((l) => l.article_fournisseur_id)], ['quantite', 'gt', 0], ['montant_ht', 'gt', 0]], tri: ['id'] }) : [];
    if (!lignes) return null;
    const ids = [...new Set(lignes.map((l) => l.facture_id).filter(Boolean))];
    const dates = new Map();
    for (let i = 0; i < ids.length; i += MORCEAU) {
      const factures = await secours(c, VUE_FACTURES, { colonnes: ['facture_id', 'date_ref', 'date_future'], filtres: [['facture_id', 'in', ids.slice(i, i + MORCEAU)], ['statut', 'eq', 'acceptee'], ['type_document', 'eq', 'facture']], tri: ['facture_id'] });
      if (!factures) return null;
      for (const f of factures) if (f.date_future !== true && f.date_ref) dates.set(String(f.facture_id), String(f.date_ref).slice(0, 10));
    }
    const achats = lignes.filter((l) => dates.has(String(l.facture_id)))
      .map((l) => ({ article_fournisseur_id: l.article_fournisseur_id, date_prix: dates.get(String(l.facture_id)), quantite: Number(l.quantite), montant_ht: Number(l.montant_ht) }));
    const fenetre = fenetrePeriode(periodeMois, maintenant);
    const series = seriesGroupe(achats, liens.map((l) => ({ article_fournisseur_id: l.article_fournisseur_id, coefficient: Number(l.coefficient) })));
    return {
      periodeMois, du: fenetre.du, au: fenetre.au,
      series: series.map((s) => ({ articleFournisseurId: s.id, points: s.points.filter((p) => p.date >= fenetre.du && p.date <= fenetre.au).map((p) => ({ date: p.date, prixHt: p.prix })) })),
    };
  });

  return Object.freeze({ tableau, fournisseurs, fournisseur, depensesFournisseurs, depensesMois, depensesCategories, courbeArticle });
}
