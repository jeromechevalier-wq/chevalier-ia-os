// Données du module Achats « Factures » (25/11/2026, PR 8a) : les LECTURES passent seulement par le client de la base (js/os/supabase.js : tables nommées, colonnes nommées,
// tri obligatoire, plafond de pages dit à l'écran) ; les ACTIONS qui comptent (archiver, désarchiver) seulement par la couche des actions (js/os/actions-metier.js : ticket neuf
// à usage unique, n8n garde les règles) ; les FAVORIS par les deux fonctions de la base (lister_favoris_os, basculer_favori_os). Aucun appel réseau n'est écrit ici.
// Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés (l'écran les prend dans js/os/acces-base.js ; les tests, un faux réseau).
//
// Écart avec l'appli d'origine : elle lisait les factures AVEC leurs jointures (`chantiers(nom)`, `etablissements_fournisseur(siret)`) ; le client de la base ne lit que des colonnes nommées
// d'une seule table : les chantiers et les agences sont lus à part, puis rattachés ici (même résultat : `f.chantiers = { nom }`, `f.etablissements_fournisseur = { siret }`).
// De même, « combien de lignes par facture à valider » se lit sur `lignes_facture` filtrée par identifiants (par paquets), sans la jointure `factures!inner(statut)`.
import { avecSirenAffiche, reconnusValables, ibanReconnuDeLigne } from './controles.js';
import { favorisDeReponse } from './favoris.js';
import { vueParId, filtresBaseDeLaVue, appliquerVue } from './vues.js';
import { MAXIMUM_FACTURES } from './pastilles.js';
import { lireEssais, lireFacturesTest } from '../achatscommun/essai.js';
import { attendreNomsCourts, nomFournisseurParSiren, nomFournisseurParAgence } from '../achatscommun/noms-courts.js';
import { factureDeFournisseurEssai } from './controles.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { marquerAttenteLecture } from './logique.js';

export const TABLE_FACTURES = 'factures';
/** Colonnes légères de la liste : pas le texte brut du PDF ni l'analyse (`extraction`, lourde : lue à part, seulement pour les factures « à valider »). */
export const COLONNES_FACTURES = ['id', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'statut', 'motif_refus', 'date_decision', 'decide_par', 'created_at',
  'extraction_erreur', 'acceptee_malgre_alerte', 'type_document', 'fournisseur_siren', 'numero_normalise', 'iban_normalise', 'lignes_etat', 'lignes_somme_ht', 'archivee_le',
  'chantier_id', 'etablissement_id']; // PR A d'Achats (03/12/2026) : plus de lecture de l'e-mail d'origine côté Factures (D36, D37, D38)
export const COLONNES_ANALYSES = ['id', 'extraction'];
/** Colonnes de la pile « Valider à la suite » (pile.js) : juste de quoi ordonner les factures à valider. */
export const COLONNES_PILE = ['id', 'statut', 'archivee_le', 'created_at'];
export const TABLE_CHANTIERS = 'chantiers';
export const COLONNES_CHANTIERS = ['id', 'nom'];
export const TABLE_AGENCES = 'etablissements_fournisseur';
export const COLONNES_AGENCES = ['id', 'siret', 'fournisseur_id'];
/** Fiches fournisseurs : seulement pour regrouper le filtre « Fournisseur » par fiche (A38, 29/11/2026). Affichage et filtrage seulement : rien n'est écrit. */
export const TABLE_FICHES_FOURNISSEURS = 'fournisseurs';
export const COLONNES_FICHES_FOURNISSEURS = ['id', 'siren', 'nom'];
export const TABLE_LIGNES = 'lignes_facture';
export const COLONNES_LIGNES = ['facture_id', 'position'];
/** « Même contenu » (13/12/2026) : ce qu'il faut lire des lignes des factures à comparer (référence, quantité, montant), jamais celles de tout l'historique. */
export const COLONNES_LIGNES_CONTENU = ['facture_id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'montant_ht', 'prix_unitaire_ht'];
/** Nombre d'identifiants de factures par requête pour compter les lignes (l'adresse de la requête reste courte). */
export const PAQUET_LIGNES = 80;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** Ajoute les analyses (`extraction`) lues à part ; une facture sans analyse lue garde `extraction: null`. */
export const fusionnerExtractions = (liste, extractions) => liste.map((f) => (f.id in extractions ? { ...f, extraction: extractions[f.id] } : f));

/**
 * Fiche fournisseur d'une facture ({ id, nom }) ou null : d'abord par le SIREN (celui lu sur la facture, sinon celui du SIRET de son agence), sinon par l'agence reliée (agence → fiche).
 * Même ordre que `fournisseurDeFacture` (logique-appli.js), sans le rattrapage par le nom : une facture sans fiche garde le nom lu sur la facture.
 */
export function ficheDeFacture(f, fiches, agences) {
  if (!fiches.length) return null;
  const agence = f.etablissement_id ? agences.find((a) => a.id === f.etablissement_id) : null;
  const siretAgence = agence?.siret && /^\d{14}$/.test(agence.siret.trim()) ? agence.siret.trim().slice(0, 9) : null;
  const siren = (f.fournisseur_siren && /^\d{9}$/.test(String(f.fournisseur_siren).trim()) ? String(f.fournisseur_siren).trim() : null) ?? siretAgence;
  const fiche = (siren ? fiches.find((x) => x.siren === siren) : null) ?? (agence?.fournisseur_id ? fiches.find((x) => x.id === agence.fournisseur_id) : null);
  return fiche && fiche.nom?.trim() ? { id: fiche.id, nom: fiche.nom.trim() } : null;
}

/**
 * A64 (30/11/2026) : pose `test: true` sur les factures de test (et `testParFournisseur: true` dès que leur fournisseur est de test, marquées ou non : le menu ne peut
 * alors pas les démarquer). `tests` : Map lue dans v_factures_test (036), ou null (vue absente, Supabase, lecture en échec) : on retombe alors sur les fournisseurs
 * de test (`essais`, affichage seulement). Fonction pure : une facture sans repère reste telle quelle.
 */
export function marquerTests(liste, tests, essais = null) {
  return liste.map((f) => {
    if (tests) {
      const t = tests.get(f.id);
      if (!t) return f;
      // Fournisseur de test : jamais démarquable par le menu, même marquée aussi à la main (la base refuserait : test_par_fournisseur).
      return t.parFournisseur ? { ...f, test: true, testParFournisseur: true } : { ...f, test: true };
    }
    return factureDeFournisseurEssai(f, essais) ? { ...f, test: true, testParFournisseur: true } : f;
  });
}

/**
 * 062 : le nom court du fournisseur d'une facture (vues sans identifiant : par la FICHE reconnue, puis par le SIREN de l'agence, puis par l'agence ; jamais par le nom seul, jamais une fausse application).
 * Rend { nom_court_fournisseur } seulement s'il existe : une facture sans nom court garde exactement la même forme qu'avant.
 */
export function nomCourtDeFacture(f, fiches, agences, nomsCourts) {
  if (!nomsCourts || nomsCourts.fournisseurs.size === 0) return {};
  const fiche = ficheDeFacture(f, fiches, agences);
  const agence = f.etablissement_id ? agences.find((a) => a.id === f.etablissement_id) : null;
  // Fiche reconnue : SON nom court ou aucun (jamais celui d'un autre fournisseur à la place de son nom). Sans fiche lue : par le SIREN de l'agence, puis par l'agence.
  const court = fiche ? nomsCourts.fournisseurs.get(fiche.id) : nomFournisseurParSiren(agence?.siret ?? f.fournisseur_siren, nomsCourts, '') || nomFournisseurParAgence(f.etablissement_id, nomsCourts, '');
  return court ? { nom_court_fournisseur: court } : {};
}

/** Rattache le nom du chantier, le SIRET de l'agence et la fiche fournisseur aux factures (les jointures de l'appli d'origine), et normalise `archivee_le` / `extraction`. */
export function rattacher(factures, chantiers, agences, fiches = [], nomsCourts = null) {
  const nomDe = new Map(chantiers.map((c) => [c.id, c.nom]));
  const siretDe = new Map(agences.map((a) => [a.id, a.siret ?? null]));
  return factures.map((f) => ({
    ...f,
    archivee_le: f.archivee_le ?? null,
    extraction: null,
    chantiers: f.chantier_id && nomDe.has(f.chantier_id) ? { nom: nomDe.get(f.chantier_id) } : null,
    etablissements_fournisseur: f.etablissement_id && siretDe.has(f.etablissement_id) ? { siret: siretDe.get(f.etablissement_id) } : null,
    fiche_fournisseur: ficheDeFacture(f, fiches, agences),
    ...nomCourtDeFacture(f, fiches, agences, nomsCourts),
  }));
}

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonnees({ client, actions }) {
  /**
   * Toutes les factures (archivées comprises : l'écran sépare les vues), avec le nom du chantier et le SIRET de l'agence, puis les analyses des factures « à valider ».
   * Renvoie { liste, complete, analysesLues, message, fichesLues }. `complete` = false si le plafond de lecture est atteint (la liste est dite incomplète à l'écran) ;
   * `analysesLues` = false si la 2e lecture (analyses) échoue : la liste reste utilisable, les pastilles des factures à valider restent grises.
   * A64 : `testsLus` = true si la vue des factures de test (036) a été lue : le menu « Marquer comme test » et le filtre « Tests » n'existent qu'alors.
   * Une lecture des tests en échec ne casse jamais la liste.
   */
  async function chargerFactures() {
    const c = valeur(client);
    const lue = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_FACTURES, tri: [{ col: 'created_at', asc: false }, 'id'] });
    const chantiers = await c.lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['id'] }); // une erreur ici est celle de la liste : on ne montre pas des factures sans leur chantier
    let agences = [];
    let agencesLues = false; // P6 : faux si la lecture des agences échoue ou est coupée
    try { const ag = await c.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES, tri: ['id'] }); agences = ag.lignes; agencesLues = !ag.tronque; } catch { agences = []; } // seulement pour l'étoile des fournisseurs : sans elle, la clé vient du SIREN de la facture
    // Fiches fournisseurs : seulement pour regrouper le filtre « Fournisseur » (A38). Illisibles ou coupées : le filtre garde le nom lu sur chaque facture, comme avant.
    let fiches = [];
    let fichesLues = false; // P6 : faux quand la lecture des fiches échoue ou est coupée (une panne n'est pas « aucun fournisseur reconnu » : le clic d'une ligne le sait)
    try { const fo = await c.lire(TABLE_FICHES_FOURNISSEURS, { colonnes: COLONNES_FICHES_FOURNISSEURS, tri: ['id'] }); fiches = fo.tronque ? [] : fo.lignes; fichesLues = !fo.tronque; } catch { fiches = []; }
    const complete = !lue.tronque && lue.lignes.length < MAXIMUM_FACTURES;
    const nomsCourts = await attendreNomsCourts(c); // 062 : jamais d'exception ; vrais noms si illisible ou trop lent
    const { liste, limite: limiteLecture } = await marquerAttenteLecture(rattacher(lue.lignes, chantiers.lignes, agences, fiches, nomsCourts), actions);
    const message = [lue.message, chantiers.message].filter(Boolean).join(' ');
    const tests = await lireFacturesTest(c);
    const essais = tests ? null : await lireEssais(c);
    const testsLus = tests !== null;
    // M16 : les SIREN saisis à la main (liste vide si la base ne connaît pas la correction à la main).
    // Chargé à la demande : rien de plus au démarrage de l'application. Échec de chargement : la liste reste, avec la lecture d'origine.
    const sirens = await import('./corrections-sirens.js').then((m) => m.lireSirensCorriges(c)).catch(() => new Map());
    // Analyses : seulement les factures à valider ; lecture incomplète ou en échec = liste sans analyses (jamais de contrôle sans l'analyse).
    try {
      const a = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_ANALYSES, filtres: [['statut', 'eq', 'a_valider']], tri: ['id'] });
      if (a.tronque) throw new Error('Lecture des analyses incomplète');
      const par = {};
      for (const l of a.lignes) par[l.id] = l.extraction;
      // M16 : un SIREN ou un SIRET saisi à la main remplace la lecture, comme sur la fiche (pastilles de contrôle, agence proposée).
      const corrigee = fusionnerExtractions(liste, par).map((f) => (sirens.has(f.id) ? avecSirenAffiche(f, sirens.get(f.id)) : f));
      return { liste: marquerTests(corrigee, tests, essais), complete, analysesLues: true, testsLus, message, fichesLues: fichesLues && agencesLues, limiteLecture };
    } catch {
      return { liste: marquerTests(liste, tests, essais), complete, analysesLues: false, testsLus, message, fichesLues: fichesLues && agencesLues, limiteLecture };
    }
  }

  /**
   * Nombre de lignes lues par facture, pour les factures À VALIDER seulement (par paquets d'identifiants).
   * Renvoie null si la lecture échoue ou n'est pas complète : la pastille écarte alors le contrôle « Lignes » (jamais vert, jamais de faux danger).
   */
  async function chargerNombreLignes(liste) {
    const ids = liste.filter((f) => f.statut === 'a_valider').map((f) => f.id);
    const nombres = {};
    try {
      for (let i = 0; i < ids.length; i += PAQUET_LIGNES) {
        const r = await valeur(client).lire(TABLE_LIGNES, { colonnes: COLONNES_LIGNES, filtres: [['facture_id', 'in', ids.slice(i, i + PAQUET_LIGNES)]], tri: ['facture_id', 'position'] });
        if (r.tronque) return null;
        for (const l of r.lignes) nombres[l.facture_id] = (nombres[l.facture_id] ?? 0) + 1;
      }
      return nombres;
    } catch { return null; }
  }

  /**
   * Lignes des factures `ids` (celles que `idsAComparerContenu` désigne : les factures à valider qui ont une voisine de même total, et ces voisines), par paquets.
   * Renvoie Map(identifiant → lignes dans l'ordre) ; null si la lecture échoue ou est coupée (le contrôle « même contenu » est alors gris, jamais vert).
   */
  async function chargerLignesContenu(ids) {
    const liste = [...ids];
    const lues = new Map();
    try {
      for (let i = 0; i < liste.length; i += PAQUET_LIGNES) {
        const r = await valeur(client).lire(TABLE_LIGNES, { colonnes: COLONNES_LIGNES_CONTENU, filtres: [['facture_id', 'in', liste.slice(i, i + PAQUET_LIGNES)]], tri: ['facture_id', 'position'] });
        if (r.tronque) return null;
        for (const l of r.lignes) (lues.get(l.facture_id) ?? lues.set(l.facture_id, []).get(l.facture_id)).push(l);
      }
      return lues;
    } catch { return null; }
  }

  /** A41 : les fournisseurs d'essai ({ ids, sirens }), ou null (027 pas installée, Supabase, lecture en échec : aucun). */
  const chargerEssais = () => lireEssais(valeur(client));
  /** A2-2 : les lignes de v_ibans_reconnus de l'espace (une seule lecture pour toute la liste) ; [] si la vue est absente ou illisible. */
  const chargerIbansReconnus = () => lireIbansReconnusEspace(valeur(client));
  /** Favoris (chantier, entreprise) de la personne connectée. */
  async function chargerFavoris() {
    return favorisDeReponse(await valeur(client).appeler('lister_favoris_os', {}));
  }

  /** Met ou retire le favori ; renvoie l'état APRÈS (true = en favori). */
  async function basculerFavori(genre, cle) {
    const r = await valeur(client).appeler('basculer_favori_os', { p_genre: genre, p_cle: cle });
    return r === true;
  }

  /** Archive une facture déjà décidée (le serveur refuse une facture « à valider »). Corps : `{ action, facture_id }`, rien d'autre. */
  /**
   * Nombre de factures « à valider » non archivées (accueil « village » d'une maison, compteur `factures_a_valider` : js/os/village-compteurs.js).
   * Même lecture que la liste (table `factures`, colonnes nommées) ; renvoie null si la lecture est incomplète (jamais de chiffre inventé). Une erreur de lecture est levée.
   */
  async function compterFacturesAValider() {
    const vue = vueParId('a-controler');
    const filtres = filtresBaseDeLaVue(vue);
    if (filtres) { // cas normal : la base filtre, le nombre = les lignes lues
      const lue = await valeur(client).lire(TABLE_FACTURES, { colonnes: ['id'], filtres, tri: ['id'] });
      return lue.tronque ? null : lue.lignes.length;
    }
    // Garde-fou « filtres null » : la base ne sait pas filtrer cette vue (ou elle est absente) : jamais `filtres: null`, on lit sans filtre et la vue est appliquée ici.
    const lue = await valeur(client).lire(TABLE_FACTURES, { colonnes: ['id', 'statut', 'archivee_le'], filtres: [], tri: ['id'] });
    return lue.tronque || !vue ? null : appliquerVue(lue.lignes, vue).length;
  }

  /** Fiche rendue par « + Facture » (statut, date d'ajout, archivage) : sert à reconnaître une facture déjà ajoutée. null si elle est introuvable. */
  async function lireFicheAjoutee(id) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: ['id', 'statut', 'created_at', 'archivee_le'], filtres: [['id', 'eq', id]], tri: ['id'] });
    return r.lignes[0] ?? null;
  }

  const archiver = (id) => valeur(actions).appelerActionMetier('archiver', { facture_id: id });
  const desarchiver = (id) => valeur(actions).appelerActionMetier('desarchiver', { facture_id: id });
  /** A64 : marquer (`test` vrai) ou démarquer une facture de test, par la porte (actions-metier : marquer_test_facture / demarquer_test_facture). */
  const marquerTest = (id, test) => valeur(actions).appelerActionMetier(test ? 'marquer_test_facture' : 'demarquer_test_facture', { facture_id: id });
  /** A2-3 : « Je reconnais ce nouvel IBAN » (la facture seule : aucun IBAN dans le corps, la base le lit elle-même) et son retrait (l'identifiant de la reconnaissance). */
  const reconnaitreIban = (id) => valeur(actions).appelerActionMetier('reconnaitre_iban', { facture_id: id });
  const retirerIbanReconnu = (reconnaissanceId) => valeur(actions).appelerActionMetier('retirer_iban_reconnu', { id: reconnaissanceId });

  /**
   * Pile « Valider à la suite » : les factures « à valider » non archivées, de la plus ancienne à la plus récente (date d'arrivée).
   * Renvoie { ids, complete } ; `complete` = false si le plafond de lecture est atteint (le compteur dit alors « au moins »).
   */
  async function listerAValider() {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_PILE, filtres: filtresBaseDeLaVue(vueParId('a-controler')) ?? [] /* garde-fou : jamais `filtres: null` (la vue est ré-appliquée ensuite) */, tri: [{ col: 'created_at', asc: true }, 'id'] });
    return { ids: appliquerVue(r.lignes, vueParId('a-controler')).map((f) => f.id), complete: !r.tronque };
  }

  return { listerAValider, chargerFactures, chargerNombreLignes, chargerLignesContenu, chargerEssais, chargerIbansReconnus, chargerFavoris, basculerFavori, compterFacturesAValider, lireFicheAjoutee, archiver, desarchiver, marquerTest, reconnaitreIban, retirerIbanReconnu };
}

// ——— Les IBAN reconnus par une personne (A2-2, 15/12/2026) : la LECTURE, pour l'écran Examiner et la liste (migration 093, vue v_ibans_reconnus). Aucun bouton, aucun texte : l'écran fait
// l'objet de A2-3. Même règle partout : une reconnaissance dont la facture d'origine est REFUSÉE ou de TEST est ignorée (I1 de la relecture de la PR 1142) ; la clé du fournisseur est
// son SIREN affiché (correction à la main comprise), sinon son n° de TVA de l'UE.
// Base sans la vue (093 pas installée), Supabase, refus ou lecture coupée : liste vide, comportement d'avant, jamais une erreur levée. Écriture : jamais ici (les deux portes
// reconnaitre_iban et retirer_iban_reconnu sont appelées par l'écran, A2-3). Le serveur (functions/src/base/assistant-achats.js) lit la même vue avec les mêmes règles.
export const VUE_IBANS_RECONNUS = 'v_ibans_reconnus';
export const COLONNES_VUE_RECONNUS = ['id', 'fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'cree_le', 'cree_par', 'par_ou'];
const PAQUET = 100;

/** Les lignes brutes de la vue pour tout l'espace, ou pour UN fournisseur (`cle` : { siren } ou { tvaUe }) ; [] si la lecture est impossible ou coupée (jamais d'erreur levée). */
export async function lireLignesReconnues(c, cle = null) {
  if (!c || estBaseSupabase(c)) return [];
  try {
    const filtres = cle?.siren ? [['fournisseur_siren', 'eq', cle.siren]] : cle?.tvaUe ? [['fournisseur_tva_ue', 'eq', cle.tvaUe]] : [];
    const r = await c.lire(VUE_IBANS_RECONNUS, { colonnes: COLONNES_VUE_RECONNUS, filtres, tri: ['id'] });
    return r.tronque ? [] : r.lignes;
  } catch { return []; }
}

/** Statut et « test » des factures d'origine des lignes : Map(identifiant → { statut, test }), ou null si la lecture échoue. */
async function lireOrigines(c, lignes) {
  const ids = [...new Set(lignes.map((l) => l.facture_id).filter(Boolean))];
  try {
    const origines = new Map();
    for (let i = 0; i < ids.length; i += PAQUET) {
      const r = await c.lire('factures', { colonnes: ['id', 'statut'], filtres: [['id', 'in', ids.slice(i, i + PAQUET)]], tri: ['id'] });
      if (r.tronque) return null;
      for (const f of r.lignes) origines.set(f.id, { statut: f.statut, test: false });
    }
    const tests = await lireFacturesTest(c); // null : vue des tests absente, on ne sait pas : aucune origine n'est alors marquée « test »
    if (tests) for (const [id, o] of origines) if (tests.has(id)) o.test = true;
    return origines;
  } catch { return null; }
}

/** Les reconnaissances valables d'UN fournisseur (clé : { siren } ou { tvaUe }), dans la forme du contrôle ([{ id, iban, reconnu_le, reconnu_par, par_ou }]) ; [] sans clé. */
export async function lireIbansReconnusDuFournisseur(c, cle) {
  return (await lireIbansReconnusEtat(c, cle)).liste;
}

/**
 * Comme `lireIbansReconnusDuFournisseur`, plus `lisible` (A2-3) : la vue a été lue sans erreur, sur une base qui sait la porter. Le bouton « Je reconnais ce nouvel IBAN » et son lien inverse ne
 * s'affichent que si `lisible` est vrai : base Supabase, vue absente (093 pas installée), refus ou lecture coupée → le contrôle reste celui d'avant, sans bouton. Sans clé de fournisseur : rien à lire.
 */
export async function lireIbansReconnusEtat(c, cle) {
  if (!c || estBaseSupabase(c)) return { liste: [], lisible: false };
  if (!cle?.siren && !cle?.tvaUe) return { liste: [], lisible: true };
  try {
    const filtres = cle.siren ? [['fournisseur_siren', 'eq', cle.siren]] : [['fournisseur_tva_ue', 'eq', cle.tvaUe]];
    const r = await c.lire(VUE_IBANS_RECONNUS, { colonnes: COLONNES_VUE_RECONNUS, filtres, tri: ['id'] });
    if (r.tronque) return { liste: [], lisible: false };
    if (!r.lignes.length) return { liste: [], lisible: true };
    const origines = await lireOrigines(c, r.lignes);
    return { liste: reconnusValables(r.lignes, origines).map(ibanReconnuDeLigne), lisible: origines !== null };
  } catch { return { liste: [], lisible: false }; }
}

/** Les lignes brutes de tout l'espace (la liste en calcule l'index avec les statuts qu'elle a déjà : `originesDeLaListe`). */
export const lireIbansReconnusEspace = (c) => lireLignesReconnues(c, null);

/** Les factures d'origine, lues dans la liste déjà chargée (aucune lecture de plus) : Map(identifiant → { statut, test }). */
export const originesDeLaListe = (toutes) => new Map((toutes ?? []).map((f) => [f.id, { statut: f.statut, test: f.test === true }]));
