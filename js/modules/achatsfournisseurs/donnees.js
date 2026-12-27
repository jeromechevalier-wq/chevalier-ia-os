// Module Achats « Fournisseurs » : lectures dans la base de l'espace et écritures par les actions métier.
// Lecture : UNIQUEMENT par `clientBase().lire(...)` (vues ou tables nommées, colonnes nommées, tri, plafond de 20 pages DIT à l'écran).
// Écritures : UNIQUEMENT par les actions métier (`actionsBase()`, porte de la base). L'IBAN n'est plus qu'une information lue (12/12/2026). Aucun appel réseau n'est écrit ici.
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { creerGestesFournisseur } from '../achatscommun/nouveau-fournisseur.js';
import { creerDonneesFiche, lecturesFiche, COLONNES_FACTURES_FICHE, TABLE_AGENCES_FICHE } from '../achatscommun/fiche-fournisseur-donnees.js';
import { compterFactures, ibansLusSurLesFactures } from './logique.js';
import { lireEssais } from '../achatscommun/essai.js';
import { attendreNomsCourts } from '../achatscommun/noms-courts.js';
import { VUE_FACTURES_FOURNISSEURS } from '../achatscommun/negociation-fournisseur-donnees.js';
import { lireDetailsHausse } from '../achatscommun/hausse-an.js';
import { lireStatutsFournisseurs, lireTout } from '../achatscommun/statuts-fournisseurs.js';
import { VUE_HAUSSES } from '../achatscommun/hausses-etat-lecture.js';
import { lireAVerifier } from '../achatscommun/a-verifier.js';
import { lettresFournisseurs } from '../achatscommun/lettres.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { lirePeriodeAchats } from '../achatscommun/periode-base.js';
import { lettresSecours } from '../achatscommun/negociations-lignes.js';

export const TABLE_FACTURES = 'factures';
export const TABLE_FOURNISSEURS = 'fournisseurs';

export const COLONNES_FOURNISSEUR = ['id', 'siren', 'nom']; // A35 : le SIREN sert aux fournisseurs qui n'ont encore aucun IBAN (ils sont aussi dans la liste)
/**
 * Lit les factures (d'où viennent les IBAN, calculés par ibansLusSurLesFactures) et les fiches des fournisseurs.
 * Renvoie { file, fournisseurs, essais, nomsCourts, message } (`file` : une ligne par couple fournisseur/IBAN ; `fournisseurs` : les fiches { id, siren, nom } : celles sans IBAN sont aussi montrées).
 * Lève l'erreur de la couche d'accès (« reconnexion », « connexion », « reseau », « refus »…) : jamais une liste coupée présentée comme complète.
 */
export async function lireFournisseurs() {
  await connexionPrete();
  const base = clientBase();
  const [facturesLues, noms, essais, nomsCourts, agences] = await Promise.all([
    base.lire(TABLE_FACTURES, { colonnes: COLONNES_FACTURES_FICHE, tri: [{ col: 'created_at', asc: false }, 'id'] }),
    base.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEUR, tri: ['id'] }),
    lireEssais(base), // A41 : jamais en échec (null = aucun fournisseur d'essai connu)
    attendreNomsCourts(base), // 062 : le dictionnaire des noms courts (lu en parallèle ; jamais d'exception ; vrais noms après un délai court)
    // F2 : les agences rattachent à sa fiche une facture sans SIREN ; illisibles : le SIREN seul.
    base.lire(TABLE_AGENCES_FICHE, { colonnes: ['id', 'siret', 'fournisseur_id'], tri: ['id'] }).then((r) => r.lignes, () => []),
  ]);
  const file = { lignes: ibansLusSurLesFactures(facturesLues.lignes, noms.lignes), message: facturesLues.message };
  return {
    file: file.lignes,
    fournisseurs: noms.lignes,
    comptes: compterFactures(facturesLues.lignes, noms.lignes, agences),
    essais,
    nomsCourts,
    message: [...new Set([file, noms].map((r) => r.message).filter(Boolean))].join(' '),
  };
}

/** A49 : les gestes de « + Fournisseur » (créer, annuaire officiel), branchés sur les actions métier de cette connexion (porte seulement). */
export async function gestesFournisseur() {
  await connexionPrete();
  return creerGestesFournisseur({ actions: actionsBase(), supabase: estBaseSupabase(clientBase()) });
}

/**
 * A53 (29/11/2026) : les données de LA fiche fournisseur commune des Achats (achatscommun/fiche-fournisseur-donnees.js), la même que dans le volet de l'application Factures.
 * Ses lectures (fournisseurs, agences, vérifications d'IBAN, factures, IBAN faux, e-mails, mode d'emploi) ne partent qu'à l'ouverture d'une fiche ; ses écritures (Modifier,
 * agences, gestes IBAN) passent par les actions métier existantes. Aucune porte nouvelle.
 */
export async function donneesFiche() {
  await connexionPrete();
  return creerDonneesFiche({ client: () => clientBase(), actions: () => actionsBase(), ...lecturesFiche(() => clientBase()) });
}

// Colonne « Total dépensé » : les factures ACCEPTÉES de tous les fournisseurs (avoirs en négatif), la MÊME vue que « Dépensé » des autres écrans Achats (Négociations, lettres A, B, C).
export const COLONNES_FACTURES_DEPENSE = ['facture_id', 'fournisseur_id', 'date_ref', 'montant_ht'];

/**
 * Les factures acceptées { facture_id, fournisseur_id, date_ref, montant_ht } de tous les fournisseurs ; 'panne' si la lecture échoue, 'trop' si elle est coupée par le plafond de pages
 * (20 pages de 1 000 lignes : jamais un total faux présenté comme complet). Lue À PART, après l'affichage de la liste ; la période se choisit ensuite à l'écran (aucune relecture).
 * Ne lève JAMAIS d'erreur.
 */
export async function lireFacturesDepense() {
  try {
    await connexionPrete();
    const r = await clientBase().lire(VUE_FACTURES_FOURNISSEURS, { colonnes: COLONNES_FACTURES_DEPENSE, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] });
    return r.tronque ? 'trop' : (r.lignes ?? []);
  } catch (e) {
    console.warn('Fournisseurs : total dépensé indisponible', e?.code ?? e?.message);
    return 'panne';
  }
}

/**
 * Colonnes « Négociations » et « Sans nouvelles depuis » : les statuts par fournisseur (achatscommun/statuts-fournisseurs.js, le MÊME calcul que le chiffre du menu).
 * Map identifiant du fournisseur → { statuts, nombre, inactivite } ; null si une source ne se lit pas. Lue À PART, après l'affichage de la liste. Lecture seule.
 */
export async function lireNegociationsFournisseurs(client, { frais = false, aDeciderIds = null } = {}) {
  return lireStatutsFournisseurs(client ?? null, new Date(), aDeciderIds ? { aDeciderIds } : client || frais ? {} : { consommateur: 'liste' });
}

/**
 * « Poids € » de la vue « Négociations » : les hausses sans décision à jour de TOUS les poids (v_hausses_etat.a_traiter) et la classe de chacune (v_td_articles_poids, comme
 * Hausses de prix : absente de la vue = C). Rend { etat: 'ok' | 'absent' | 'erreur', classes: Map article → 'A' | 'B' | 'C' }. Ne lève jamais. Vue lente : lue à part.
 */
export async function lirePoidsADecider() {
  try {
    await connexionPrete();
    const base = clientBase();
    const [candidats, poids, aVerifier] = await Promise.all([
      lireTout(base, VUE_HAUSSES, { colonnes: ['article_fournisseur_id'], filtres: [['a_traiter', 'eq', true]], tri: ['article_fournisseur_id'] }),
      lireTout(base, 'v_td_articles_poids', { colonnes: ['article_fournisseur_id', 'poids'], tri: ['article_fournisseur_id'] }),
      lireAVerifier(base.lire.bind(base)), // 229 : une hausse à vérifier n'est pas « à décider »
    ]);
    const de = new Map(poids.map((x) => [String(x.article_fournisseur_id), ['A', 'B', 'C'].includes(x.poids) ? x.poids : 'C']));
    return { etat: 'ok', classes: new Map(candidats.filter((x) => !aVerifier.has(String(x.article_fournisseur_id))).map((x) => [String(x.article_fournisseur_id), de.get(String(x.article_fournisseur_id)) ?? 'C'])) };
  } catch (e) {
    console.warn('Fournisseurs : « Poids € » indisponible', e?.code ?? e?.message);
    return { etat: e?.statut === 404 || e?.codeServeur === 'relation_inconnue' || e?.codeServeur === 'lecture_refusee' ? 'absent' : 'erreur', classes: new Map() };
  }
}

/** Kanban : les négociations et les contacts (« contacté le ») des articles des cartes (achatscommun/hausse-an.js). `statuts` : la Map de lireStatutsFournisseurs. */
export const lireDetailsKanban = (statuts) => lireDetailsHausse([...statuts.values()].flatMap((f) => Object.values(f.statuts).flatMap((articles) => articles.map((a) => a.id))));

/**
 * N4 (D2) : de quoi fabriquer « Exporter le détail par article » du menu « Négociations » : les lignes de l'ancien écran (v_negociations jointe à v_discussions) et les lettres des fournisseurs
 * (la dépense range A, B, C… ; sans les factures : l'ordre alphabétique). Lève l'erreur de lecture (le bouton dit « Export impossible »). N5 : quand l'ancien écran part, `lireEcranNegociations`
 * (tableauachats/donnees.js) reste, ou se déplace ici avec ce fichier.
 */
export async function lireDetailNegociations() {
  const { lireEcranNegociations } = await import('../tableauachats/donnees.js');
  const r = await lireEcranNegociations();
  try { await lirePeriodeAchats(); } catch (e) { console.warn('Export du détail : période illisible (12 mois)', e?.code ?? e?.message); }
  const lettres = r.factures === null ? lettresSecours(r.negociations)
    : lettresFournisseurs(r.factures, fenetrePeriode(), r.negociations.map((l) => ({ fournisseur_id: l.fournisseur_id, fournisseur: l.fournisseur })).filter((p) => p.fournisseur_id));
  return { negociations: r.negociations, lettres };
}
