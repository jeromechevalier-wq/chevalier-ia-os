// Données du module Achats « Factures » (25/11/2026, PR 8a) : les LECTURES passent seulement par le client de la base (js/os/supabase.js : tables nommées, colonnes nommées,
// tri obligatoire, plafond de pages dit à l'écran) ; les ACTIONS qui comptent (rejeter, marquer comme test…) seulement par la couche des actions (js/os/actions-metier.js : ticket neuf
// à usage unique, n8n garde les règles) ; les FAVORIS par les deux fonctions de la base (lister_favoris_os, basculer_favori_os). Aucun appel réseau n'est écrit ici.
// Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés (l'écran les prend dans js/os/acces-base.js ; les tests, un faux réseau).
//
// Écart avec l'appli d'origine : elle lisait les factures AVEC leurs jointures (`chantiers(nom)`, `etablissements_fournisseur(siret)`) ; le client de la base ne lit que des colonnes nommées
// d'une seule table : les chantiers et les agences sont lus à part, puis rattachés ici (même résultat : `f.chantiers = { nom }`, `f.etablissements_fournisseur = { siret }`).
// De même, « combien de lignes par facture à valider » se lit sur `lignes_facture` filtrée par identifiants (par paquets), sans la jointure `factures!inner(statut)`.
import { avecSirenAffiche, reconnusValables, ibanReconnuDeLigne } from './controles.js';
import { favorisDeReponse } from '../achatscommun/favoris.js'; // directement : ce fichier est lu au démarrage, un relais de plus y compterait
import { filtresBaseDeLaVue, appliquerVue, VUE_A_VALIDER } from './vues.js';
import { compterAExaminer } from './compteur-menu.js';
import { lireAvancement, lireAvancementListe, lireAvancementBl, ETATS_AVANCEMENT, poserAvancement, poserComptage, VUE_COMPTAGE, COLONNES_COMPTAGE, marquerAttenteLecture, TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, TABLE_LIGNES, COLONNES_LIGNES_CONTENU, PAQUET_LIGNES, VUE_IBANS_RECONNUS, COLONNES_VUE_RECONNUS, PAQUET_ORIGINES_IBAN, COLONNES_ORIGINES_IBAN, VUE_POINTS_ACQUITTES, COLONNES_POINTS_ACQUITTES, VUE_BONS_DEJA, COLONNES_BONS_DEJA, VUE_A_RECLAMER, TABLE_MEME_REFUS, lectureEnEchec } from './logique.js';
import { peutAvoirRefusMeme, refusDe } from './controles.js';
import { MAXIMUM_FACTURES } from './pastilles.js';
import { lireEssais, lireFacturesTest } from '../achatscommun/base-supabase.js';
import { attendreNomsCourts, nomFournisseurParSiren, nomFournisseurParAgence } from '../achatscommun/noms-courts.js';
import { factureDeFournisseurEssai } from './controles.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
/** 235 : la fonction de la base qui rend toute la liste « Bons de livraison » en un appel (écrite ici : ce fichier est chargé au démarrage, bons-logique.js seulement avec son écran). */
export const FONCTION_BONS = 'bl_liste';
/** 242 : ce que la liste ajoute pour les bons en double ou rejetés (à côté de bl_liste, qui ne change pas). */
export const FONCTION_BONS_DOUBLONS = 'bl_liste_doublons';
/** 246 : tout ce que montre la fiche d'un bon, en un appel. */
export const FONCTION_FICHE_BON = 'bl_fiche';

// PERF1 · P5 : les tables et colonnes lues par la page d'une facture vivent dans logique.js (lu aussi par le serveur) ; réexportées ici telles quelles.
export { TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, TABLE_LIGNES, COLONNES_LIGNES_CONTENU, PAQUET_LIGNES, VUE_IBANS_RECONNUS, COLONNES_VUE_RECONNUS };
/** Colonnes légères de la liste : pas le texte brut du PDF ni l'analyse (`extraction`, lourde : lue à part, seulement pour les factures « à valider »). */
export const COLONNES_FACTURES = ['id', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'statut', 'motif_refus', 'date_decision', 'decide_par', 'created_at',
  'extraction_erreur', 'acceptee_malgre_alerte', 'type_document', 'fournisseur_siren', 'numero_normalise', 'iban_normalise', 'lignes_etat', 'lignes_somme_ht',
  'chantier_id', 'etablissement_id', 'fichier_path' /* A4 : une facture avec son PDF n'est jamais « saisie sans PDF » */]; // PR A d'Achats (03/12/2026) : plus de lecture de l'e-mail d'origine côté Factures (D36, D37, D38)
export const COLONNES_ANALYSES = ['id', 'extraction'];
/** Colonnes des factures à valider : juste de quoi ordonner les factures à valider. */
export const COLONNES_PILE = ['id', 'statut', 'created_at'];
export const COLONNES_CHANTIERS = ['id', 'nom'];
export const COLONNES_AGENCES = ['id', 'siret', 'fournisseur_id', 'nom_agence', 'ville', 'actif', 'fusionne_dans']; // B1a : les quatre dernières pour le contrôle « Agence du fournisseur »
/** Fiches fournisseurs : seulement pour regrouper le filtre « Fournisseur » par fiche (A38, 29/11/2026). Affichage et filtrage seulement : rien n'est écrit. */
export const TABLE_FICHES_FOURNISSEURS = 'fournisseurs';
export const COLONNES_FICHES_FOURNISSEURS = ['id', 'siren', 'nom'];
export const COLONNES_LIGNES = ['facture_id', 'position'];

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

/** Rattache le nom du chantier, le SIRET de l'agence et la fiche fournisseur aux factures (les jointures de l'appli d'origine), et normalise `extraction`. */
export function rattacher(factures, chantiers, agences, fiches = [], nomsCourts = null) {
  const nomDe = new Map(chantiers.map((c) => [c.id, c.nom]));
  const siretDe = new Map(agences.map((a) => [a.id, a.siret ?? null]));
  return factures.map((f) => ({
    ...f,
    extraction: null,
    chantiers: f.chantier_id && nomDe.has(f.chantier_id) ? { nom: nomDe.get(f.chantier_id) } : null,
    etablissements_fournisseur: f.etablissement_id && siretDe.has(f.etablissement_id) ? { siret: siretDe.get(f.etablissement_id) } : null,
    fiche_fournisseur: ficheDeFacture(f, fiches, agences),
    ...nomCourtDeFacture(f, fiches, agences, nomsCourts),
  }));
}

/** Les rangées de `v_factures_comptage` de tout l'espace ; null si la vue est illisible ou coupée (la colonne dit alors « – ⓘ », jamais une fausse date). */
async function lireComptages(c) {
  try { const r = await c.lire(VUE_COMPTAGE, { colonnes: COLONNES_COMPTAGE, tri: ['facture_id'] }); return r.tronque ? null : r.lignes; } catch (e) {
    console.warn('Factures : comptage illisible', e?.codeServeur ?? e?.code ?? e?.message);
    return null;
  }
}

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
/** Lève si la base n'a pas la migration 189 (saisie sans PDF qui compte) : sa fonction de lecture, interrogée sur une facture qui n'existe pas. Aucune écriture. */
export const sonderSaisieQuiCompte = (client) => client.appeler('facture_meme_a_trancher', { p_facture_id: '00000000-0000-0000-0000-000000000000' });

/** Les analyses lues (`analyses`) posées sur les factures de `liste`, avec ce qui les complète (SIREN saisi à la main, saisie sans PDF, « ce sont deux factures ») pour celles du `statut` donné. */
async function poserAnalyses(c, liste, analyses, sirens, statut, ordreSeul = false) {
  const par = {};
  for (const l of analyses) par[l.id] = l.extraction;
  // M16 : un SIREN ou un SIRET saisi à la main remplace la lecture, comme sur la fiche (pastilles de contrôle, agence proposée).
  let corrigee = fusionnerExtractions(liste, par).map((f) => (sirens.has(f.id) ? avecSirenAffiche(f, sirens.get(f.id)) : f));
  // A4 : une saisie sans PDF n'a aucune analyse. La vue n'est lue que s'il y en a une de ce statut sans PDF, sans analyse ni erreur de lecture.
  const muettes = new Set(liste.filter((f) => !ordreSeul && f.statut === statut && !f.fichier_path && !par[f.id] && !f.extraction_erreur).map((f) => f.id));
  const sansPdf = muettes.size ? await lireSansPdf(c) : new Set();
  if (sansPdf?.size) corrigee = corrigee.map((f) => (muettes.has(f.id) && sansPdf.has(f.id) ? { ...f, sans_pdf: true } : f));
  // R13 (194) : une saisie à la main dont le PDF joint est illisible se contrôle aussi sur ce qui a été tapé. Lue seulement s'il y a un échec de lecture.
  const echecs = new Set(liste.filter((f) => !ordreSeul && f.statut === statut && f.fichier_path && lectureEnEchec(f)).map((f) => f.id));
  const illisibles = echecs.size ? await lireSansPdf(c, null, false) : new Set();
  if (illisibles?.size) corrigee = corrigee.map((f) => (echecs.has(f.id) && illisibles.has(f.id) ? { ...f, sans_pdf: true } : f));
  // Les « Non, ce sont deux factures » ne sont lus que s'il y a une facture sans numéro.
  if (corrigee.some((f) => f.statut === statut && peutAvoirRefusMeme(f))) {
    const couples = await lireRefusMeme(c);
    if (couples.length) corrigee = corrigee.map((f) => { const r = refusDe(couples, f.id); return r.length ? { ...f, refus_meme: r } : f; });
  }
  return { corrigee, sansPdfLu: sansPdf !== null && illisibles !== null };
}

export function creerDonnees({ client, actions }) {
  /** Saisie à la main sans PDF : la porte unique `saisir_facture_main`. */
  const saisirFactureMain = (corps) => valeur(actions).appelerActionMetier('saisir_facture_main', corps);
  /** 233 : un bon de livraison saisi à la main (porte `saisir_bon_main`) ; « Annuler » juste après = le supprimer, avec sa trace (206). */
  const saisirBonMain = (corps) => valeur(actions).appelerActionMetier('saisir_bon_main', corps);
  const annulerBonMain = (id) => valeur(actions).appelerActionMetier('supprimer_bl', { bl_recu_id: id, raison: 'Saisie annulée' });
  /** 235 : toute la liste « Bons de livraison » en UN appel (fonction bl_liste : jamais la vue page par page, elle referait tout le rapprochement à chaque page). Rend les rangées de la base. */
  async function lireBons() {
    const r = await valeur(client).appeler(FONCTION_BONS);
    if (!Array.isArray(r)) throw new Error('Réponse inattendue : les bons de livraison ne sont pas une liste.');
    return r;
  }
  /** 246 : la fiche d'un bon (lecture). */
  const lireFicheBon = (id) => valeur(client).appeler(FONCTION_FICHE_BON, { p_bl_recu_id: id });
  /** 246 : les gestes de la fiche d'un bon, chacun par sa porte (corriger_bon, corriger_numero_bl, rejeter_bl, annuler_rejet_bl). */
  const gesteBon = (nom, corps) => valeur(actions).appelerActionMetier(nom, corps);
  /** 242 : les bons en double ou rejetés (une rangée par bon concerné). */
  async function lireBonsDoublons() {
    const r = await valeur(client).appeler(FONCTION_BONS_DOUBLONS);
    if (!Array.isArray(r)) throw new Error('Réponse inattendue : les bons en double ne sont pas une liste.');
    return r;
  }
  /**
   * Toutes les factures, avec le nom du chantier et le SIRET de l'agence, puis les analyses des factures « à valider ».
   * Renvoie { liste, complete, analysesLues, message, fichesLues, agences }. `complete` = false si le plafond de lecture est atteint (la liste est dite incomplète à l'écran) ;
   * `analysesLues` = false si la 2e lecture (analyses) échoue : la liste reste utilisable, les pastilles des factures à valider restent grises.
   * A64 : `testsLus` = true si la vue des factures de test (036) a été lue : le menu « Marquer comme test » et le filtre « Tests » n'existent qu'alors.
   * Une lecture des tests en échec ne casse jamais la liste.
   */
  // `ordreSeul` (25/12/2026) : l'appelant ne veut que les factures et leur ordre (navigateur « ‹ N sur M › ») : les saisies sans PDF, qui ne changent que les contrôles, ne sont pas lues.
  async function chargerFactures({ interrupteur = null, etape = true, ordreSeul = false, avecBl = !ordreSeul } = {}) {
    const c = valeur(client);
    // Liste des factures (20/12/2026) : l'avancement de chaque facture (vue 204, à défaut 135), lu EN MÊME TEMPS que les factures. LA règle du chiffre du menu (logique.js, lireAvancement) :
    // vue absente ou fermée par la porte : sans message (colonnes « – ⓘ », « Factures en cours » redevient « à valider ») ; panne ou lecture coupée : la liste RESTE ouverte
    // (21/12/2026), les colonnes d'avancement disent « – ⓘ » « Avancement indisponible pour l'instant » ; le menu, lui, ne montre pas de chiffre.
    // ne lèvent jamais ; vue 204 (25/12/2026), à défaut 135. `etape: false` (navigateur « ‹ N sur M › » qui ne trie pas sur la colonne « Chantier ») : 135 seule, une lecture.
    const avancementEnCours = etape ? lireAvancementListe(c) : lireAvancement(c);
    const blEnCours = avecBl ? lireAvancementBl(c) : null; // 222 : la colonne « BL » ; ne lève jamais
    const lue = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_FACTURES, tri: [{ col: 'created_at', asc: false }, 'id'] });
    const chantiers = await c.lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['id'] }); // une erreur ici est celle de la liste : on ne montre pas des factures sans leur chantier
    let agences = [];
    let agencesLues = false; // P6 : faux si la lecture des agences échoue ou est coupée
    try { const ag = await c.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES, tri: ['id'] }); agences = ag.lignes; agencesLues = !ag.tronque; } catch { agences = []; } // seulement pour l'étoile des fournisseurs : sans elle, la clé vient du SIREN de la facture
    // Fiches fournisseurs : seulement pour regrouper le filtre « Fournisseur » (A38). Illisibles ou coupées : le filtre garde le nom lu sur chaque facture, comme avant.
    let fiches = [];
    let fichesLues = false; // P6 : faux quand la lecture des fiches échoue ou est coupée (une panne n'est pas « aucun fournisseur reconnu » : le clic d'une ligne le sait)
    try { const fo = await c.lire(TABLE_FICHES_FOURNISSEURS, { colonnes: COLONNES_FICHES_FOURNISSEURS, tri: ['id'] }); fiches = fo.tronque ? [] : fo.lignes; fichesLues = !fo.tronque; } catch { fiches = []; }
    // B1a : les agences avec leur entreprise, pour le contrôle « Agence du fournisseur » (aucune lecture de plus) ; l'une des deux lectures en échec ou coupée : null (contrôle gris).
    const ficheDe = new Map(fiches.map((x) => [x.id, x]));
    const agencesDeLaListe = agencesLues && fichesLues ? agences.map((x) => ({ ...x, fournisseur: ficheDe.get(x.fournisseur_id) ?? null })) : null;
    // « Plus de validation » (PR B3) : `interrupteur` (promesse de lireInterrupteur) ; allumé SEULEMENT, la vue du comptage est lue (depuis quand chaque facture compte). Éteint : aucune lecture de plus.
    const allume = interrupteur ? (await interrupteur)?.allume === true : false;
    const comptages = allume ? await lireComptages(c) : null;
    const poser = (factures) => (allume ? poserComptage(factures, comptages) : factures);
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
    const av = await avancementEnCours;
    const avancement = av.etat === 'lue' ? av.lignes : av.etat === 'panne' ? ETATS_AVANCEMENT.panne : null;
    const avancementLu = av.etat === 'lue';
    const lueBl = await blEnCours;
    const bl = lueBl?.etat === 'lue' && lueBl.lignes.length ? lueBl.lignes : lueBl?.etat === 'panne' ? ETATS_AVANCEMENT.panne : null;
    const avancementEnPanne = av.etat === 'panne';
    // Analyses : seulement les factures à valider ; lecture incomplète ou en échec = liste sans analyses (jamais de contrôle sans l'analyse).
    try {
      const a = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_ANALYSES, filtres: [['statut', 'eq', 'a_valider']], tri: ['id'] });
      if (a.tronque) throw new Error('Lecture des analyses incomplète');
      const { corrigee, sansPdfLu } = await poserAnalyses(c, liste, a.lignes, sirens, 'a_valider', ordreSeul);
      return { sansPdfLu, liste: poser(poserAvancement(marquerTests(corrigee, tests, essais), avancement, { etape: av.etape, bl })), allume, complete, analysesLues: true, testsLus, message, fichesLues: fichesLues && agencesLues, agences: agencesDeLaListe, limiteLecture, avancementLu, avancementEnPanne };
    } catch {
      return { liste: poser(poserAvancement(marquerTests(liste, tests, essais), avancement, { etape: av.etape, bl })), allume, complete, analysesLues: false, testsLus, message, fichesLues: fichesLues && agencesLues, agences: agencesDeLaListe, limiteLecture, avancementLu, avancementEnPanne };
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
  async function chargerLignesContenu(ids, colonnes = COLONNES_LIGNES_CONTENU, estPerime = null) {
    const liste = [...ids];
    const lues = new Map();
    try {
      for (let i = 0; i < liste.length; i += PAQUET_LIGNES) {
        if (estPerime?.()) return null; // un balayage périmé ne lit pas le paquet suivant
        const r = await valeur(client).lire(TABLE_LIGNES, { colonnes, filtres: [['facture_id', 'in', liste.slice(i, i + PAQUET_LIGNES)]], tri: ['facture_id', 'position'] });
        if (r.tronque) return null;
        for (const l of r.lignes) (lues.get(l.facture_id) ?? lues.set(l.facture_id, []).get(l.facture_id)).push(l);
      }
      return lues;
    } catch { return null; }
  }

  /** Les vraies lignes des factures qui comptent (`idsDesComptees`), avec le taux de TVA (débours hors total HT) ; Map(identifiant → lignes), null si la lecture échoue ou est coupée. */
  const chargerLignesComptees = (ids, estPerime = null) => chargerLignesContenu(ids, [...COLONNES_LIGNES_CONTENU, 'taux_tva'], estPerime);

  /**
   * La liste ne lit les analyses que des factures à traiter ; pour le triangle des factures qui comptent, celles de ces factures-ci sont lues APRÈS l'affichage.
   * Rend la liste complétée ; null si la lecture échoue, est coupée (aucun triangle) ou n'est plus attendue (`estPerime`).
   */
  async function chargerAnalysesComptees(liste, estPerime = null) {
    const c = valeur(client);
    try {
      const a = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_ANALYSES, filtres: [['statut', 'eq', 'acceptee']], tri: ['id'] });
      if (a.tronque || estPerime?.()) return null;
      const sirens = await import('./corrections-sirens.js').then((m) => m.lireSirensCorriges(c)).catch(() => new Map());
      if (estPerime?.()) return null;
      const { corrigee } = await poserAnalyses(c, liste.filter((f) => f.statut === 'acceptee'), a.lignes, sirens, 'acceptee');
      const par = new Map(corrigee.map((f) => [f.id, f]));
      return liste.map((f) => par.get(f.id) ?? f);
    } catch { return null; }
  }

  /** A41 : les fournisseurs d'essai ({ ids, sirens }), ou null (027 pas installée, Supabase, lecture en échec : aucun). */
  const chargerEssais = () => lireEssais(valeur(client));
  /** A2-2 : les lignes de v_ibans_reconnus de l'espace (une seule lecture pour toute la liste) ; [] si la vue est absente ou illisible. */
  const chargerIbansReconnus = () => lireIbansReconnusEspace(valeur(client));
  /** Acquitter 2 : les points acquittés en vigueur de tout l'espace (une seule lecture pour toute la liste) ; null si la lecture a échoué, undefined si la vue est absente. */
  const chargerPointsAcquittes = () => lirePointsAcquittesEspace(valeur(client));
  /** 179 : les bons déjà sur une autre facture, de tout l'espace. */
  const chargerBonsAilleurs = () => lireBonsAilleurs(valeur(client));
  /** Favoris (chantier, entreprise) de la personne connectée. */
  async function chargerFavoris() {
    return favorisDeReponse(await valeur(client).appeler('lister_favoris_os', {}));
  }

  /** Met ou retire le favori ; renvoie l'état APRÈS (true = en favori). */
  async function basculerFavori(genre, cle) {
    const r = await valeur(client).appeler('basculer_favori_os', { p_genre: genre, p_cle: cle });
    return r === true;
  }

  /**
   * Nombre de factures « à valider » (accueil « village » d'une maison, compteur `factures_a_valider` : js/os/village-compteurs.js).
   * Même lecture que la liste (table `factures`, colonnes nommées) ; renvoie null si la lecture est incomplète (jamais de chiffre inventé). Une erreur de lecture est levée.
   */
  async function compterFacturesAValider() {
    return compterAExaminer(valeur(client)); // PERF1 · P2 : la lecture commune à l'écran et au serveur (compteur-menu.js)
  }

  /** Fiche rendue par « + Facture » (statut, date d'ajout) : sert à reconnaître une facture déjà ajoutée. null si elle est introuvable. */
  async function lireFicheAjoutee(id) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: ['id', 'statut', 'created_at'], filtres: [['id', 'eq', id]], tri: ['id'] });
    return r.lignes[0] ?? null;
  }

  /** A64 : marquer (`test` vrai) ou démarquer une facture de test, par la porte (actions-metier : marquer_test_facture / demarquer_test_facture). */
  /** 206 : les pièces supprimées (null : pas installé), « Supprimer » et « Remettre », par la porte. */
  const chargerSupprimes = () => lireSupprimes(valeur(client));
  const supprimerFacture = (id, corps = {}) => valeur(actions).appelerActionMetier('supprimer_facture', { facture_id: id, ...corps });
  const remettrePiece = (piece) => (piece.objet_type === 'bl'
    ? valeur(actions).appelerActionMetier('remettre_bl', { bl_recu_id: piece.objet_id })
    : valeur(actions).appelerActionMetier('remettre_facture', { facture_id: piece.objet_id }));
  const marquerTest = (id, test) => valeur(actions).appelerActionMetier(test ? 'marquer_test_facture' : 'demarquer_test_facture', { facture_id: id });
  /** A2-3 : « Je reconnais ce nouvel IBAN » (la facture seule : aucun IBAN dans le corps, la base le lit elle-même) et son retrait (l'identifiant de la reconnaissance). */
  const reconnaitreIban = (id) => valeur(actions).appelerActionMetier('reconnaitre_iban', { facture_id: id });
  const retirerIbanReconnu = (reconnaissanceId) => valeur(actions).appelerActionMetier('retirer_iban_reconnu', { id: reconnaissanceId });

  /**
   * Les factures « à valider », de la plus ancienne à la plus récente (date d'arrivée).
   * Renvoie { ids, complete } ; `complete` = false si le plafond de lecture est atteint (le compteur dit alors « au moins »).
   */
  async function listerAValider() {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_PILE, filtres: filtresBaseDeLaVue(VUE_A_VALIDER) ?? [] /* garde-fou : jamais `filtres: null` (la vue est ré-appliquée ensuite) */, tri: [{ col: 'created_at', asc: true }, 'id'] });
    return { ids: appliquerVue(r.lignes, VUE_A_VALIDER).map((f) => f.id), complete: !r.tronque };
  }

  /** H2 (18/12/2026) : une page de l'écran « Historique » des Achats, par la porte `historique_achats` (lecture seule). `avant` : le curseur rendu par la page d'avant. Le serveur décide « défaisable ». */
  const lireHistorique = ({ du, au, avant = null, limite = 100 }) => valeur(client).action('historique_achats', { du, au, ...(avant ? { avant } : {}), limite });
  return { saisirFactureMain, saisirBonMain, annulerBonMain, lireBons, lireBonsDoublons, lireFicheBon, gesteBon, lireHistorique, listerAValider, chargerFactures, chargerNombreLignes, chargerLignesContenu, chargerLignesComptees, chargerAnalysesComptees, chargerEssais, chargerIbansReconnus, chargerPointsAcquittes, chargerBonsAilleurs, chargerFavoris, basculerFavori, compterFacturesAValider, lireFicheAjoutee, marquerTest, chargerSupprimes, supprimerFacture, remettrePiece, reconnaitreIban, retirerIbanReconnu };
}

// ——— Les IBAN reconnus par une personne (A2-2, 15/12/2026) : la LECTURE, pour l'écran Examiner et la liste (migration 093, vue v_ibans_reconnus). Aucun bouton, aucun texte : l'écran fait
// l'objet de A2-3. Même règle partout : une reconnaissance dont la facture d'origine est REFUSÉE ou de TEST est ignorée (I1 de la relecture de la PR 1142) ; la clé du fournisseur est
// son SIREN affiché (correction à la main comprise), sinon son n° de TVA de l'UE.
// Base sans la vue (093 pas installée), Supabase, refus ou lecture coupée : liste vide, comportement d'avant, jamais une erreur levée. Écriture : jamais ici (les deux portes
// reconnaitre_iban et retirer_iban_reconnu sont appelées par l'écran, A2-3). Le serveur (functions/src/base/assistant-achats.js) lit la même vue avec les mêmes règles.
const PAQUET = PAQUET_ORIGINES_IBAN;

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
      const r = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_ORIGINES_IBAN, filtres: [['id', 'in', ids.slice(i, i + PAQUET)]], tri: ['id'] });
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

// ——— Acquitter 2 (22/12/2026, migration 142) : les points acquittés EN VIGUEUR, pour la fiche et la liste. Base Supabase ou vue absente : undefined (aucun acquittement
// possible) ; panne ou lecture coupée : null (inconnu : aucune facture ne prouve un IBAN) ; dans les deux cas
// aucun point acquitté (les points restent allumés, jamais un faux vert) ; jamais une erreur levée. En remplissage, le serveur surveille cette lecture (controles-factures.js).
/** `factureId` : une facture ; absent : tout l'espace. Rend les lignes de la vue, null ou undefined. */
export async function lirePointsAcquittesEspace(c, factureId = null) {
  return lireAcquittements(c, COLONNES_POINTS_ACQUITTES, factureId ? [['facture_id', 'eq', factureId]] : []);
}

/** 29/12/2026 : les factures de l'espace au point « IBAN » acquitté (fiche) : mêmes réponses que `lirePointsAcquittesEspace`. */
export const lireIbanAcquittes = (c) => lireAcquittements(c, ['id', 'facture_id', 'controle'], [['controle', 'eq', 'iban']]);

async function lireAcquittements(c, colonnes, filtres) {
  if (!c || estBaseSupabase(c)) return undefined;
  try {
    const r = await c.lire(VUE_POINTS_ACQUITTES, { colonnes, filtres, tri: ['id'] });
    return r.tronque ? null : r.lignes;
  } catch (e) { return e?.statut === 404 || ['relation_inconnue', 'lecture_refusee'].includes(e?.codeServeur ?? e?.code) ? undefined : null; }
}

/**
 * A4 : les factures saisies à la main et encore sans PDF (`factureId` : cette facture seule) : Set d'identifiants ; vide sans la vue (base sans 121) ou sur une base Supabase ;
 * null quand la lecture a échoué ou est coupée : les saisies restent alors « pas encore lues » (grises, jamais vertes).
 */
export async function lireSansPdf(c, factureId = null, aReclamer = true) {
  if (!c || estBaseSupabase(c)) return new Set();
  try {
    const r = await c.lire(VUE_A_RECLAMER, { colonnes: ['facture_id'], filtres: [['a_reclamer', 'eq', aReclamer], ...(factureId ? [['facture_id', 'eq', factureId]] : [])], tri: ['facture_id'] });
    return r.tronque ? null : new Set(r.lignes.map((l) => l.facture_id));
  } catch (e) { return e?.statut === 404 || ['relation_inconnue', 'lecture_refusee'].includes(e?.codeServeur ?? e?.code) ? new Set() : null; }
}

/** 194 : cette facture est-elle une saisie à la main (avec ou sans son PDF) ? Lecture impossible ou base sans 121 : non (la fiche reste celle d'avant). */
export async function lireEstSaisie(c, factureId) {
  if (!c || estBaseSupabase(c)) return false;
  try { return (await c.lire(VUE_A_RECLAMER, { colonnes: ['facture_id'], filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] })).lignes.length > 0; } catch { return false; }
}

/** Les couples « Non, ce sont deux factures » (`factureId` : ceux d'une facture). Lecture impossible ou base sans 121 : aucun (le « Doublon » reste alors allumé, jamais caché à tort). */
export async function lireRefusMeme(c, factureId = null) {
  if (!c || estBaseSupabase(c)) return [];
  const lire = async (filtres) => (await c.lire(TABLE_MEME_REFUS, { colonnes: ['manuelle_id', 'autre_id'], filtres, tri: ['manuelle_id', 'autre_id'] })).lignes;
  try {
    if (!factureId) return await lire([]);
    return (await Promise.all(['manuelle_id', 'autre_id'].map((colonne) => lire([[colonne, 'eq', factureId]])))).flat();
  } catch { return []; }
}

/** 206 : la trace des pièces supprimées. */
export const COLONNES_SUPPRIMES = Object.freeze(['objet_type', 'objet_id', 'supprime_le', 'supprime_par', 'raison', 'fournisseur', 'numero', 'date_piece', 'montant_ttc', 'nom_fichier', 'type_document']);

/** Les pièces supprimées, la plus récente d'abord ; null = pas encore installé (aucun bouton n'est montré) ; une autre panne remonte. */
export async function lireSupprimes(client) {
  try {
    const r = await client.lire('v_achats_supprimes', { colonnes: COLONNES_SUPPRIMES, tri: [{ col: 'supprime_le', asc: false }, 'objet_id'] });
    return r.lignes ?? [];
  } catch (e) {
    if ((e?.statut === 404 || e?.codeServeur === 'relation_inconnue' || e?.codeServeur === 'lecture_refusee') /* vue absente (206 pas installée) */) return null;
    throw e;
  }
}

/** 179 : les bons déjà sur une autre facture (`factureId` : ceux d'une facture). Vue absente ou base Supabase : undefined (pas de contrôle) ; panne ou lecture coupée : null (contrôle non fait). */
export async function lireBonsAilleurs(c, factureId = null) {
  if (!c || estBaseSupabase(c)) return undefined;
  try {
    const r = await c.lire(VUE_BONS_DEJA, { colonnes: COLONNES_BONS_DEJA, filtres: factureId ? [['facture_id', 'eq', factureId]] : [], tri: ['facture_id', 'bon_numero', 'bl_recu_id'] });
    return r.tronque ? null : r.lignes;
  } catch (e) { return e?.statut === 404 || ['relation_inconnue', 'lecture_refusee'].includes(e?.codeServeur ?? e?.code) ? undefined : null; }
}

/** Les factures d'origine, lues dans la liste déjà chargée (aucune lecture de plus) : Map(identifiant → { statut, test }). */
export const originesDeLaListe = (toutes) => new Map((toutes ?? []).map((f) => [f.id, { statut: f.statut, test: f.test === true }]));
