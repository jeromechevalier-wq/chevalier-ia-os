// Tableau de bord des achats « une page » : les LECTURES dans la base de l'espace. AUCUNE écriture. Uniquement des vues déjà ouvertes à l'écran par la porte
// (v_td_factures, v_td_chantiers, v_factures_avancement, v_bl_facture, v_carnets_hausses_fournisseurs, v_carnets_hausses_mois, v_hausses_a_traiter, v_negociations, v_td_fournisseurs_fiches).
// Les factures et les chantiers sont LA lecture principale : si elle échoue, l'écran dit l'erreur. Toutes les autres sont des lectures de secours : une vue absente ou en panne
// laisse sa case dire « pas disponible » (jamais un faux 0), sans toucher aux autres cases.
import { clientBase, connexionPrete } from '../../os/acces-base.js';
import { lireDonnees, compterHaussesATraiter, VUE_FOURN_FICHES } from './donnees.js';
import { filtrerFacturesParParts } from './filtrage.js';
import { sansChantier as compterSansChantier } from './calculs.js';
import { lireCouts, VUE_COUTS_FOURNISSEURS, COLONNES_COUTS_FOURNISSEURS } from '../achatscommun/cout-hausses-liste-donnees.js';
import { ANNEE_COUT, ANNEE_COUT_DEFAUT, debutAnnee } from '../achatscommun/cout-hausses-liste.js';
import { lireNegociations } from '../achatscommun/negociations-donnees.js';
import { attendreNomsCourts, nomFournisseurAffiche } from '../achatscommun/noms-courts.js';
import { poserNomsCourts } from './une-page-logique.js';

export const VUE_AVANCEMENT = 'v_factures_avancement';
export const COLONNES_AVANCEMENT = Object.freeze(['facture_id', 'chantiers_reste', 'chantiers_montants', 'chantiers_total_ht', 'chantiers_fait_ht']);
export const VUE_BONS = 'v_bl_facture';
export const COLONNES_BONS = Object.freeze(['facture_id', 'cites', 'recus']);
export const VUE_COUTS_MOIS = 'v_carnets_hausses_mois';
export const COLONNES_COUTS_MOIS = Object.freeze(['fournisseur_id', 'date_depart', 'mois', 'total_euros']);

/** Une lecture de secours : les lignes, ou null (vue absente, panne ou liste coupée : jamais un résultat partiel). Ne lève jamais. */
async function secours(quoi, lire) {
  try { const r = await lire(); return r?.tronque || !Array.isArray(r?.lignes) ? null : r.lignes; } catch (e) {
    console.warn(`Tableau de bord : ${quoi} indisponible`, e?.codeServeur ?? e?.code ?? e?.message);
    return null;
  }
}

/** Les achats non rejetés sans chantier : { nb, montant } (le calcul de calculs.js, avec les noms de cette page). */
export function achatsSansChantier(parts) { const x = compterSansChantier(parts); return { nb: x.nb, montant: x.montant_ht }; }

/**
 * Tout ce que la page montre, en une fois. Lève l'erreur de la couche d'accès si les factures ou les chantiers ne se lisent pas.
 * Rend { factures, chantiers, sansChantier, avancement, bons, couts, coutsMois, aDecider, negociations, noms, vraisNoms, anneeDepart, anneeCourante, message }.
 */
export async function lireTableauDeBord() {
  await connexionPrete();
  const base = clientBase();
  const depart = debutAnnee(ANNEE_COUT_DEFAUT);
  const [principal, avancement, bons, couts, coutsMois, aDecider, negociations, fiches, dico] = await Promise.all([
    lireDonnees(),
    secours('avancement des factures', () => base.lire(VUE_AVANCEMENT, { colonnes: [...COLONNES_AVANCEMENT], tri: ['facture_id'] })),
    secours('bons de livraison des factures', () => base.lire(VUE_BONS, { colonnes: [...COLONNES_BONS], tri: ['facture_id'] })),
    lireCouts(VUE_COUTS_FOURNISSEURS, { colonnes: [...COLONNES_COUTS_FOURNISSEURS], filtres: [['date_depart', 'eq', depart]], tri: ['fournisseur_id'] }, base),
    lireCouts(VUE_COUTS_MOIS, { colonnes: [...COLONNES_COUTS_MOIS], filtres: [['date_depart', 'eq', depart]], tri: ['fournisseur_id', 'mois'] }, base),
    compterHaussesATraiter().catch((e) => { console.warn('Tableau de bord : hausses à décider indisponibles', e?.code ?? e?.message); return null; }),
    lireNegociations({}, base).catch((e) => { console.warn('Tableau de bord : négociations indisponibles', e?.code ?? e?.message); return null; }),
    secours('fiches des fournisseurs', () => base.lire(VUE_FOURN_FICHES, { colonnes: ['fournisseur_id', 'fournisseur'], tri: ['fournisseur_id'] })),
    attendreNomsCourts(base).catch(() => null),
  ]);
  const noms = new Map((fiches ?? []).map((f) => [String(f.fournisseur_id), nomFournisseurAffiche({ id: String(f.fournisseur_id), nom: f.fournisseur }, dico)]));
  const vraisNoms = new Map((fiches ?? []).map((f) => [String(f.fournisseur_id), f.fournisseur ?? '']));   // la liste des prix filtre sur le nom de la fiche, pas sur le nom court
  // Sans chantier : comme l'ancien écran, les parts des factures affectées à la main remplacent la facture (une facture sans chantier dans son cadre peut avoir été rangée).
  const { parts } = filtrerFacturesParParts(principal.factures, principal.destinations ?? [], {});
  return {
    factures: poserNomsCourts(principal.factures, dico), chantiers: principal.chantiers, sansChantier: achatsSansChantier(parts), avancement, bons, couts, coutsMois,
    aDecider: Number.isInteger(aDecider) ? aDecider : null, negociations, noms, vraisNoms, anneeDepart: ANNEE_COUT_DEFAUT, anneeCourante: ANNEE_COUT, message: principal.message || '',
  };
}
