// Données de la page « Examiner » du module Achats « Factures » (PR 8b). Les LECTURES passent seulement par le client de la base (js/os/supabase.js : tables nommées, colonnes nommées, tri obligatoire, plafond de pages) ;
// les ÉCRITURES qui comptent (valider, rejeter, créer une agence, rouvrir, relier, ajouter une facture) seulement par la couche des actions (js/os/actions-metier.js : porte de la base,
// une porte par action depuis la PR A1 du 29/11/2026, ou webhook avec un ticket neuf pour une base Supabase ; la base garde les règles : rien n'est recopié ici). Le lien du PDF vient du client (`lienPdf` : adresse signée, jamais écrite en dur). Aucun appel réseau n'est écrit ici.
// Écart avec l'appli d'origine : elle lisait avec des jointures (`chantiers(nom)`, `fournisseurs(...)` dans les agences) ; le client ne lit qu'une table à la fois : les jointures sont refaites ici (même résultat).
import { lireLiensFacture } from './affectation-donnees.js';
import { LIMITE_HISTORIQUE, reunirMemesNumero } from './pastilles.js';
import { attendreNomsCourts } from '../achatscommun/noms-courts.js';
import { lireIbansReconnusDuFournisseur, lireIbansReconnusEtat, lirePointsAcquittesEspace, lireIbanAcquittes, lireBonsAilleurs, lireSansPdf, lireEstSaisie, lireRefusMeme, TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, COLONNES_LIGNES_CONTENU, PAQUET_LIGNES } from './donnees.js';
import { corpsCreationAgence } from './agences.js';
import { cleNomFournisseur, candidatsContenu, sirenDe, tvaUeDe, memesSaisie, peutAvoirRefusMeme, refusDe, sansNumeroNiRib, preuveNomSeul } from './controles.js';
import { marquerAttenteLecture, MARQUE_LECTURE_DIFFEREE, lectureEnEchec, documentNonFacture } from './logique.js';
import { corpsCreationChantier } from './logique-appli.js';
import { lireEssais, lireFacturesTest } from '../achatscommun/essai.js';
import { corpsLiaison, corpsRouverture, construireCorps, corpsChangementChantier, MOTIF_MAX } from './decision.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { motifEnTexte } from './rejet-logique.js';
import { lireDepassementsFacture, lireDiscussionsArticles, lireDiscussionsFacture, lireNegociationsDecisions, geste, noterSuivi as noterSuiviGeste } from '../achatscommun/a-negocier-donnees.js';
import { lireAvoirsDecisions } from '../achatscommun/negociation-carnets-donnees.js';
import { lireLettresFournisseurs } from '../achatscommun/negociation-fournisseur-donnees.js';
import { lireEtatCorrection, lireCorrections, factureAffichee } from './corrections-donnees.js';
import { COLONNES_FACTURE_EXAMINER, COLONNES_LIEES, COLONNES_CHANTIERS_EXAMINER, COLONNES_AGENCES_EXAMINER, TABLE_FOURNISSEURS, COLONNES_FOURNISSEURS, TABLE_LIGNES_FACTURE, COLONNES_LIGNE, VUE_REPRISE, COLONNES_REPRISE,
  COLONNES_CHANTIER_NOM, COLONNES_LIGNES_ARTICLES, VUE_ARTICLES_NATURE, COLONNES_ARTICLES_NATURE, TABLE_RAPPROCHEMENTS, COLONNES_RAPPROCHEMENTS, TABLE_ARTICLES_REFERENCE, COLONNES_ARTICLES_REFERENCE,
  VUE_LIENS_ARTICLES, COLONNES_LIENS_ARTICLES, VUE_ETAT_IA, COLONNES_ETAT_IA, VUE_REJETS, COLONNES_REJET, VUE_COMPTAGE, COLONNES_COMPTAGE, VUE_AGENCE_POSEE, COLONNES_AGENCE_POSEE, VUE_AGENCE_LUE, COLONNES_AGENCE_LUE, TABLE_REPERES, COLONNES_REPERES, TRI_REPERES } from './logique.js';
import { reperesLus } from './reperes-facture.js';
import { vueAbsente } from '../achatscommun/periode-base.js';
import { voisinesMemeTvaUe, voisinesMemeNom, lecturesDoublon, memesDoublonLues, lecturesMemeNumero, optionsDe, lectureNomPreuves, lectureNomAutres } from './lectures-page.js';

// PERF1 · P5 : les tables et colonnes lues par la page vivent dans logique.js (lu aussi par le serveur, action `page_facture`) ; réexportées ici telles quelles.
export { COLONNES_FACTURE_EXAMINER, COLONNES_LIEES, COLONNES_CHANTIERS_EXAMINER, COLONNES_AGENCES_EXAMINER, TABLE_FOURNISSEURS, COLONNES_FOURNISSEURS, TABLE_LIGNES_FACTURE, COLONNES_LIGNE, VUE_REPRISE, COLONNES_REPRISE };
export const DOSSIER_PDF = 'factures';
/** 113 (spec 10) : la vue des rejets (motif, original d'un doublon, `original_de`), ouverte au navigateur par la porte (nom dans logique.js, lu aussi par le plan de lectures). */
export { VUE_REJETS };
export const SECONDES_LIEN_PDF = 600;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */

export function creerDonneesExaminer({ client, actions }) {
  /** Une facture par son identifiant (null si introuvable), avec le nom de son chantier (jointure refaite ici). Lève une erreur si la lecture échoue. */
  async function lireFacture(id) {
    const c = valeur(client);
    // M16 : l'état des corrections part en même temps ; un SIREN ou un SIRET saisi à la main remplace la lecture (contrôles, IBAN, agence proposée).
    const etatCorrection = lireEtatCorrection(c, id);
    const r = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_FACTURE_EXAMINER, filtres: [['id', 'eq', id]], tri: ['id'] });
    if (!r.lignes[0]) return null;
    const correction = await etatCorrection;
    const f = factureAffichee(r.lignes[0], correction);
    let chantiers = null;
    if (f.chantier_id) {
      try { const ch = await c.lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIER_NOM, filtres: [['id', 'eq', f.chantier_id]], tri: ['id'] }); chantiers = ch.lignes[0] ? { nom: ch.lignes[0].nom } : null; } catch { chantiers = null; }
    }
    // 194 : une saisie à la main dont le PDF joint n'est pas encore lu (marque de lecture différée) : sa lecture est « en cours », même si elle compte déjà.
    const rattache = f.extraction_erreur === MARQUE_LECTURE_DIFFEREE && (await lireEstSaisie(c, id));
    const { liste: [lue] } = await marquerAttenteLecture([{ ...f, chantiers, ...(rattache ? { pdf_rattache: true } : {}) }], actions);
    // A4 : saisie sans PDF (aucune analyse, ou le seul numéro saisi à la main) : ses contrôles se font sur ce qui a été tapé. Lecture en échec : « pas encore lue ».
    // `saisie_sans_pdf` : quel que soit le statut (une saisie qui compte n'a pas non plus de PDF : pas de bandeau « non analysée ») ; `sans_pdf` : à traiter seulement (les contrôles).
    if (!lue.extraction_erreur && (!lue.extraction || lue.extraction.numero_saisi_a_la_main) && (await lireSansPdf(c, id))?.has(id)) {
      lue.saisie_sans_pdf = true;
      if (lue.statut === 'a_valider') lue.sans_pdf = true;
    }
    // R13 (194) : saisie à la main dont le PDF joint est illisible : la lecture ne bloque pas, contrôles sur ce qui a été tapé (le PDF reste affiché).
    if (lue.statut === 'a_valider' && lue.fichier_path && lectureEnEchec(lue) && (await lireSansPdf(c, id, false))?.has(id)) lue.sans_pdf = true;
    // Saisie à la main dont le PDF ne ressemble pas à une facture (relevé, trop gros, illisible, devis…) : la fiche l'avertit en jaune, sans bloquer.
    if (lue.fichier_path && (lectureEnEchec(lue) || documentNonFacture(lue)) && (await lireEstSaisie(c, id))) lue.saisie_pdf_douteux = true;
    if (lue.statut === 'a_valider' && peutAvoirRefusMeme(lue)) { const refus = refusDe(await lireRefusMeme(c, id), id); if (refus.length) lue.refus_meme = refus; }
    // Non énumérable : la facture garde la même forme qu'avant pour tous ses autres lecteurs.
    return Object.defineProperty(lue, 'etatCorrection', { value: correction, writable: true });
  }

  /** A4 : les voisines d'une saisie sans PDF et sans numéro (même TTC, même date, même fournisseur : `memesSaisie`) ; null si la liste est coupée. */
  async function listerMemeSaisie(f) {
    if (f.montant_ttc == null || !f.date_facture) return [];
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['montant_ttc', 'eq', f.montant_ttc], ['date_facture', 'eq', f.date_facture], ['id', 'neq', f.id]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 });
    return r.tronque || r.lignes.length >= LIMITE_HISTORIQUE ? null : memesSaisie(f, r.lignes);
  }

  /** Autres factures du même fournisseur (même SIREN). Renvoie null si la liste est incomplète (limite atteinte) ; lève une erreur si la lecture échoue (l'appelant passe alors null aux contrôles). */
  async function listerMemeFournisseur(siren, sauf) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['fournisseur_siren', 'eq', siren], ['id', 'neq', sauf]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 });
    return r.tronque || r.lignes.length >= LIMITE_HISTORIQUE ? null : r.lignes;
  }

  /**
   * Contrôles 0 (22/12/2026) : fournisseur de 500 factures ou plus (`listerMemeFournisseur` ou `listerMemeTvaUe` ont rendu null) : les seules factures que le « Doublon » compare
   * (même numéro, sinon même TTC et même date, plus les factures à clé vide de même numéro affiché ; `lecturesDoublon`, les mêmes requêtes que le plan de la page). Rend la liste (vide : rien à comparer), null si elle est encore
   * coupée (500 ou plus) ; lève une erreur si la lecture échoue (l'appelant passe alors null : contrôle non fait).
   */
  async function listerMemeCleDoublon(f) {
    const l = lecturesDoublon(f, f.id);
    if (!l.length) return [];
    const r = await Promise.all(l.map((x) => valeur(client).lire(x.table, optionsDe(x))));
    if (r.some((x) => x.tronque)) return null;
    // CO-21 : une lecture par numéro de la facture (clé, numéro affiché), réunies ; la lecture « clé vide » (`cleVide`) à part.
    return memesDoublonLues(r.filter((_, i) => !l[i].cleVide).flatMap((x) => x.lignes), f, r.find((_, i) => l[i].cleVide)?.lignes ?? []);
  }

  /**
   * FOU1 : facture sans SIREN ni n° de TVA de l'UE : les autres factures de l'espace au même numéro (`lecturesMemeNumero`, les mêmes requêtes que le plan de la page).
   * undefined : rien à chercher (comme avant) ; null : lecture coupée (500 ou plus) ; lève une erreur si la lecture échoue (l'appelant passe alors null : contrôle non fait).
   */
  async function listerMemeNumero(f) {
    const l = lecturesMemeNumero(f);
    if (!l.length) return undefined;
    const r = await Promise.all(l.map((x) => valeur(client).lire(x.table, optionsDe(x))));
    return reunirMemesNumero(r.map((x) => (x.tronque ? null : x.lignes)));
  }

  /**
   * Fournisseur de l'UE (sans SIREN) : les autres factures de même nom, sauf celles qui portent un AUTRE n° de TVA connu (`extraction.fournisseur.tva_ue`), pour « Doublon » et « IBAN ».
   * Une facture sans n° de TVA lu (lue avant ce contrôle) reste candidate, comme dans la liste : mieux vaut un doublon possible qu'un faux « Aucun ». Sans colonne dédiée en base
   * (migration à grouper plus tard, non installée), le nom réduit la lecture. Null si la liste est incomplète ; lève une erreur si la lecture échoue.
   */
  async function listerMemeTvaUe(tva, nom, sauf) {
    if (!cleNomFournisseur(nom)) return [];
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: [...COLONNES_LIEES, 'extraction'], filtres: [['fournisseur', 'ilike', String(nom)], ['id', 'neq', sauf]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 });
    if (r.tronque || r.lignes.length >= LIMITE_HISTORIQUE) return null;
    return voisinesMemeTvaUe(r.lignes, tva, nom);
  }

  /** « Même contenu » : les autres factures d'un fournisseur SANS SIREN, de même nom (majuscules et espaces mis à part) ; seulement celles qui n'ont pas non plus de SIREN. Null si la liste est incomplète ; lève une erreur si la lecture échoue. */
  /* `voir` (facultatif) : reçoit TOUTES les factures lues, avec et sans SIREN, de la même lecture (« fournisseur reconnu au seul nom ») ; null si la liste est coupée. */
  async function listerMemeNom(nom, sauf, voir) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['fournisseur', 'ilike', String(nom)], ['id', 'neq', sauf]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 }); // exact, sans joker : « _ » reste un joker de la base, la clé exacte est refaite dessous
    if (r.tronque || r.lignes.length >= LIMITE_HISTORIQUE) { voir?.(null); return null; }
    voir?.(r.lignes);
    return voisinesMemeNom(r.lignes, nom);
  }

  /** Lecture « même nom » coupée : les preuves possibles (acceptées, avec SIREN) ; 500 suffisent, coupée ou non. */
  async function listerNomPreuves(f) {
    const l = lectureNomPreuves(f);
    return (await valeur(client).lire(l.table, optionsDe(l))).lignes;
  }

  /** Puis les factures de ce nom qui portent un autre SIREN ; null si la liste est coupée (on ne sait pas : le point reste rouge). */
  async function listerNomAutres(f, siren) {
    const l = lectureNomAutres(f, siren);
    const r = await valeur(client).lire(l.table, optionsDe(l));
    return r.tronque || r.lignes.length >= LIMITE_HISTORIQUE ? null : r.lignes;
  }

  /** « Même contenu » : les lignes (référence, quantité, montant) de ces factures, par paquets. Renvoie Map(identifiant → lignes) ; lève une erreur si la lecture échoue ou est coupée. */
  async function lireLignesContenu(ids) {
    const liste = [...ids];
    const lues = new Map();
    for (let i = 0; i < liste.length; i += PAQUET_LIGNES) {
      const r = await valeur(client).lire(TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNES_CONTENU, filtres: [['facture_id', 'in', liste.slice(i, i + PAQUET_LIGNES)]], tri: ['facture_id', 'position'] });
      if (r.tronque) throw new Error(r.message);
      for (const l of r.lignes) (lues.get(l.facture_id) ?? lues.set(l.facture_id, []).get(l.facture_id)).push(l);
    }
    return lues;
  }

  /** Tous les chantiers (le tri se fait côté écran). Une lecture coupée par le plafond est une erreur (jamais une liste tronquée présentée comme complète). */
  async function listerChantiers() {
    const r = await valeur(client).lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS_EXAMINER, tri: ['id'] });
    if (r.tronque) throw new Error(r.message);
    return r.lignes;
  }

  /** Toutes les agences (actives ou non), avec leur entreprise (jointure refaite ici). Lecture coupée par le plafond : erreur. */
  async function listerAgences() {
    const c = valeur(client);
    const [ag, fo] = await Promise.all([
      c.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES_EXAMINER, tri: ['id'] }),
      c.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEURS, tri: ['id'] }),
    ]);
    if (ag.tronque || fo.tronque) throw new Error(ag.message || fo.message);
    const parId = new Map(fo.lignes.map((x) => [x.id, x]));
    const liste = ag.lignes.map((a) => ({ ...a, fournisseur: parId.get(a.fournisseur_id) ?? null }));
    // Toutes les fiches (même sans agence), pour nommer la facture comme dans la liste : portées à part, la liste des agences garde sa forme.
    return Object.defineProperty(liste, 'fiches', { value: fo.lignes });
  }

  /** Les noms courts (062) : jamais d'exception, dictionnaire vide si illisibles ou trop lents. */
  const lireNomsCourts = () => attendreNomsCourts(valeur(client));

  /** Lignes d'une facture, dans l'ordre de la facture. Lève une erreur si la lecture échoue : l'écran dit « lecture impossible », jamais un faux « aucune ligne ». */
  async function listerLignes(factureId) {
    const r = await valeur(client).lire(TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNE, filtres: [['facture_id', 'eq', factureId]], tri: ['position'] });
    if (r.tronque) throw new Error(r.message);
    return r.lignes;
  }

  /**
   * LF-a (16/12/2026) : l'étiquette « Article » de chaque ligne de cette facture. Lecture de secours : ne lève jamais.
   * Rend { etat: 'ok' | 'panne' | 'absente', parLigne: Map(id de ligne -> { articleId, article: true | false | null, origine, raison, rapproche: null | { nom } }), raisonLiens }
   * (`raisonLiens`, LF-d : la raison de la vue de 114 quand une ligne n'est reliée à aucun article, sinon null).
   * `article: null` = inconnu (ligne reliée à aucun article, ou article absent de la réponse) : jamais deviné. Toutes les natures sont lues (aucun filtre).
   * `rapproche` : l'article est rangé dans un article interne ou en suggestion de l'IA (lu à part, en secours : une panne laisse `null`). Base Supabase : 'absente'.
   */
  async function lireNaturesLignes(factureId) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return { etat: 'absente', parLigne: new Map() };
      const l = await c.lire(TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNES_ARTICLES, filtres: [['facture_id', 'eq', factureId]], tri: ['position'] });
      const lignes = (l.lignes ?? []).filter((x) => x.id);
      const articles = [...new Set(lignes.map((x) => x.article_fournisseur_id).filter(Boolean))];
      const parArticle = new Map();
      if (articles.length) {
        const n = await c.lire(VUE_ARTICLES_NATURE, { colonnes: COLONNES_ARTICLES_NATURE, filtres: [['article_fournisseur_id', 'in', articles]], tri: ['article_fournisseur_id'] });
        for (const x of n.lignes ?? []) parArticle.set(x.article_fournisseur_id, x);
      }
      const rapproches = await lireRapprochements(c, articles);
      const parLigne = new Map(lignes.map((x) => {
        const n = x.article_fournisseur_id ? parArticle.get(x.article_fournisseur_id) : null;
        return [x.id, { articleId: x.article_fournisseur_id ?? null, article: n ? n.nature === 'article' : null, origine: n?.origine ?? null, raison: n?.raison ?? null,
          rapproche: n ? rapproches.get(x.article_fournisseur_id) ?? null : null }];
      }));
      // LF-d (16/12/2026) : une ligne non reliée ? La raison précise vient de la vue de 114 (une ligne par facture), lue à part et en secours.
      const nonReliees = lignes.some((x) => !x.article_fournisseur_id);
      return { etat: 'ok', parLigne, raisonLiens: nonReliees ? await lireRaisonLiens(c, factureId) : null };
    } catch (e) {
      console.warn('Facture : étiquettes des lignes indisponibles', e?.code ?? e?.message);
      return { etat: 'panne', parLigne: new Map() };
    }
  }
  /**
   * LF-d (16/12/2026) : pourquoi des lignes de la facture ne sont reliées à aucun article, d'après la vue `v_factures_liens_articles` (migration 114) :
   * 'en_attente' | 'fournisseur_inconnu' | 'ligne_sans_designation' | 'facture_rejetee', ou null (tout est relié, vue absente ou illisible : la bulle de LF-a). Ne lève jamais.
   */
  async function lireRaisonLiens(c, factureId) {
    try {
      const r = await c.lire(VUE_LIENS_ARTICLES, { colonnes: COLONNES_LIENS_ARTICLES, filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] });
      const raison = (r.lignes ?? [])[0]?.raison;
      return typeof raison === 'string' && raison ? raison : null;
    } catch (e) {
      console.warn('Facture : raison des lignes non reliées indisponible', e?.code ?? e?.message);
      return null;
    }
  }
  /** Les articles de la facture rangés dans un article interne (ou en suggestion de l'IA) -> { nom } (nom vide s'il ne se lit pas). Une panne : Map vide (case non grisée). */
  async function lireRapprochements(c, articles) {
    if (!articles.length) return new Map();
    try {
      const r = await c.lire(TABLE_RAPPROCHEMENTS, { colonnes: COLONNES_RAPPROCHEMENTS, filtres: [['article_fournisseur_id', 'in', articles]], tri: ['article_fournisseur_id'] });
      const liens = (r.lignes ?? []).filter((x) => x.article_fournisseur_id);
      const refs = [...new Set(liens.map((x) => x.article_reference_id).filter(Boolean))];
      let noms = new Map();
      if (refs.length) {
        try {
          const a = await c.lire(TABLE_ARTICLES_REFERENCE, { colonnes: COLONNES_ARTICLES_REFERENCE, filtres: [['id', 'in', refs]], tri: ['id'] });
          noms = new Map((a.lignes ?? []).map((x) => [x.id, x.nom]));
        } catch (e) { console.warn('Facture : noms des articles internes indisponibles', e?.code ?? e?.message); }
      }
      return new Map(liens.map((x) => [x.article_fournisseur_id, { nom: String(noms.get(x.article_reference_id) ?? '').trim() }]));
    } catch (e) {
      console.warn('Facture : rapprochements indisponibles', e?.code ?? e?.message);
      return new Map();
    }
  }
  /** LF-a : la case « Article » du crayon (par la porte, comme tout geste) : `nature` = 'article' (étiquette posée) ou 'frais' (retirée ; valeur de stockage, jamais affichée). */
  const choisirNatureArticle = (articleId, nature) => valeur(actions).choisirNature(articleId, nature === 'frais' ? 'frais' : 'article');

  /** M16 : lignes détaillées, historique, doublons et suivis en cours d'une facture (voir corrections-donnees.js). Ne lève jamais. */
  const lireCorrectionsFacture = (f) => lireCorrections(valeur(client), f.id, f.etatCorrection ?? { disponible: 'absente', fiche: null });
  /** M16 : les gestes de la correction à la main, tous par la porte (la personne et le « par où » sont posés par le serveur). `lignes_semblables` ne fait que compter. */
  const corriger = (nom, corps) => valeur(actions).appelerActionMetier(nom, corps);
  const gestesDeCorrection = () => ({
    corrigerChamp: (factureId, champ, v) => corriger('corriger_champ', { facture_id: factureId, champ, valeur: v }),
    corrigerLigne: (ligneId, champ, v, memeCode = false) => corriger('corriger_ligne', { ligne_id: ligneId, champ, valeur: v, ...(memeCode ? { appliquer_meme_code: true } : {}) }),
    ajouterLigne: (factureId) => corriger('ajouter_ligne', { facture_id: factureId }),
    revenirChamp: (factureId, champ, ligneId = null) => corriger('revenir_valeur_lue', { facture_id: factureId, champ, ...(ligneId ? { ligne_id: ligneId } : {}) }),
    revenirLot: (factureId, lotId) => corriger('revenir_valeur_lue', { facture_id: factureId, lot_id: lotId }),
    lignesSemblables: (ligneId) => corriger('lignes_semblables', { ligne_id: ligneId }),
  });

  /** Agence et chantier d'avant la dernière réouverture (068), ou null (jamais rouverte). Lève une erreur si la vue est absente ou illisible : l'écran garde alors son comportement ordinaire. */
  async function lireReprise(factureId) {
    const r = await valeur(client).lire(VUE_REPRISE, { colonnes: COLONNES_REPRISE, filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] });
    return r.lignes[0] ?? null;
  }

  /** A2-2 : les IBAN reconnus du fournisseur de cette facture (SIREN affiché, sinon n° de TVA de l'UE), dans la forme du contrôle ; [] si aucun, vue absente ou lecture en échec (jamais d'erreur levée). */
  const listerIbansReconnus = (cle) => lireIbansReconnusDuFournisseur(valeur(client), cle);
  /** A2-3 : la même lecture, plus `lisible` (la vue a été lue sur une base qui la porte) : sans elle, aucun bouton « Je reconnais ce nouvel IBAN ». */
  const lireIbansReconnusAvecEtat = (cle) => lireIbansReconnusEtat(valeur(client), cle);

  /** Acquitter 2 : les points acquittés de cette facture : { liste, lisible } ; `lisible` faux (base Supabase, 142 pas installée, panne) : aucun bouton « Acquitter », les points restent allumés. */
  const lireBonsDejaFactures = (id) => lireBonsAilleurs(valeur(client), id); // 179
  const lirePointsAcquittes = async (id) => { const l = await lirePointsAcquittesEspace(valeur(client), id); return { liste: l ?? [], lisible: Array.isArray(l) }; };
  const lireIbansAcquittes = () => lireIbanAcquittes(valeur(client));

  /** A41 : les fournisseurs d'essai ({ ids, sirens }), ou null (aucun connu : contrôle SIRET normal). */
  const listerEssais = () => lireEssais(valeur(client));
  /** A64 : la facture est-elle une facture de test ? Map (vide si non) lue dans v_factures_test, ou null (036 pas installée, Supabase, échec : on ne sait pas). */
  const lireTestFacture = (id) => lireFacturesTest(valeur(client), id);

  /** Lien temporaire (10 minutes) vers le PDF, renvoyé par la couche d'accès (adresse signée par la base). Lève une erreur si le PDF est absent ou inaccessible. */
  const lienPdf = (chemin) => valeur(client).lienPdf(DOSSIER_PDF, chemin, SECONDES_LIEN_PDF);

  // ---------------------------------------------------------------- écritures (la base garde les règles ; le corps est fabriqué par la logique pure, jamais l'identité de la personne)
  /** Refuser (ancien geste ; « Accepter » n'existe plus, 23/12/2026). Lève ErreurAction (message du serveur, `code`) si refus ; lève une Error claire si un choix ou le motif manque (rien n'est envoyé). */
  const decider = (factureId, decision, motif) => valeur(actions).validerFacture(construireCorps(factureId, decision, motif));
  const creerAgence = (champs) => valeur(actions).appelerActionMetier('creer_agence', corpsCreationAgence(champs));
  /** Crée un chantier depuis la page Examiner (action `creer_chantier`, la même que l'écran Chantiers et le volet : aucune porte nouvelle). Réponse `{ ok, chantier_id }`. */
  const creerChantier = (champs) => valeur(actions).appelerActionMetier('creer_chantier', corpsCreationChantier(champs));
  /** A2-3 : « Je reconnais ce nouvel IBAN » (la facture seule : aucun IBAN dans le corps) et son retrait (identifiant de la reconnaissance). */
  const reconnaitreIban = (id) => valeur(actions).appelerActionMetier('reconnaitre_iban', { facture_id: id });
  const retirerIbanReconnu = (reconnaissanceId) => valeur(actions).appelerActionMetier('retirer_iban_reconnu', { id: reconnaissanceId });
  /** Acquitter 2 : acquitter UN point (`corps` : facture_id, controle, etat_constate, constat, autre_facture_id, raison) et annuler. La personne vient du jeton vérifié par la porte. */
  const acquitterPoint = (corps) => valeur(actions).appelerActionMetier('acquitter_point', corps);
  const annulerAcquittement = (factureId, controle) => valeur(actions).appelerActionMetier('annuler_acquittement', { facture_id: factureId, controle });
  const rouvrir = (id, motif) => valeur(actions).appelerActionMetier('rouvrir', corpsRouverture(id, motif));
  const relier = (id, chantierId) => valeur(actions).appelerActionMetier('relier_chantier', corpsLiaison(id, chantierId));
  // A32 : changer le chantier d'une facture déjà reliée (porte seulement : une base Supabase ne l'a pas, l'écran grise le bouton).
  const changerChantier = (id, ancienId, nouveauId) => valeur(actions).appelerActionMetier('changer_chantier', corpsChangementChantier(id, ancienId, nouveauId));
  const estSupabase = () => estBaseSupabase(valeur(client));
  // « À négocier » (051 et 052) : les lignes de CETTE facture au-dessus du prix de référence ({ lignes, absente } ; une panne lève une erreur), l'état des négociations de leurs articles
  // (v_discussions, { lignes, absente }), les lettres des fournisseurs ({ lettres, fiables }), et les gestes (une porte par action ; la personne vient du jeton vérifié par la porte).
  const lireDepassements = (factureId) => lireDepassementsFacture(factureId, valeur(client));
  const lireDiscussions = (articles) => lireDiscussionsArticles(articles, valeur(client));
  const lireDiscussionsDeFacture = (id) => lireDiscussionsFacture(id, valeur(client));
  const lireNegociations = (decisions) => lireNegociationsDecisions(decisions, valeur(client));
  const lireAvoirs = (decisions) => lireAvoirsDecisions(decisions, valeur(client)); // étape 8 des hausses : « Avoir demandé » d'une négociation ouverte (137) ; ne lève jamais
  const lireLettres = (presents) => lireLettresFournisseurs(presents, valeur(client));
  const mettreANegocier = (corps) => geste('mettre_a_negocier_ligne', corps, valeur(actions));
  const accepterPrix = (corps) => geste('accepter_prix_ligne', corps, valeur(actions));
  const noterResultat = (corps) => geste('noter_resultat_decision', corps, valeur(actions));
  // La note seule (053) : sa propre phrase quand la base ne l'a pas (celle de `geste` parle d'accepter le nouveau prix : fausse ici).
  const noterSuivi = (corps) => noterSuiviGeste(corps, valeur(actions));
  /**
   * Spec 10, PR 10c : rejeter (porte `rejeter_facture`, 113) et annuler le rejet (`annuler_rejet_facture`). Une base Supabase (maison d'avant, sans cette porte) garde l'ancien geste :
   * le refus avec le motif écrit en texte (« Fraude : … »), et l'annulation par la réouverture. Les deux passent par la couche des actions (l'écriture est annoncée : les instantanés sont oubliés).
   */
  // Relecture Fable (2) : une base Cloud SQL sans la migration 113 répond `pas_installe` : une facture « à valider » est alors refusée à l'ancienne, l'annulation passe par la réouverture.
  // Relecture Fable (15) : le motif écrit en texte ne dépasse jamais MOTIF_MAX.
  const ancienRefus = (corps) => decider(corps.facture_id, 'refuser', motifEnTexte(corps.motif_type, corps.phrase).slice(0, MOTIF_MAX).trim(), [], null);
  /**
   * A4 « fiche sans Rouvrir » (22/12/2026, dessin page 07) : changer l'agence d'une facture qui compte, sans la rouvrir (porte `changer_agence`, 143). `ancienneAgenceId` : l'agence
   * que la fiche montrait (la base refuse si elle a changé entre-temps). Le refus de la porte (phrase en français) est levé tel quel ; base sans 143 : « pas encore installé ».
   */
  async function changerAgence(factureId, ancienneAgenceId, agenceId) {
    return valeur(actions).appelerActionMetier('changer_agence', { facture_id: factureId, ancienne_agence_id: ancienneAgenceId ?? null, agence_id: agenceId });
  }
  /**
   * 175 (liste de choix unique) : enregistre TOUT DE SUITE l'agence d'une facture qui ne compte pas encore (la facture ne compte pas pour autant). `agenceVue` : l'agence que la fiche
   * montrait comme enregistrée (null : aucune). Rend { agence_id, deja } ; le refus de la porte est levé tel quel ; base sans 175 : code `pas_installe` (Supabase : `non_disponible`).
   */
  async function poserAgence(factureId, agenceVue, agenceId, proposee = null) { // `proposee` (177) : ce que la fiche proposait, un identifiant ou « aucune » ; null : pas dit
    return valeur(actions).appelerActionMetier('poser_agence', { facture_id: factureId, agence_vue: agenceVue ?? null, agence_id: agenceId, ...(proposee ? { agence_proposee: proposee } : {}) });
  }
  /** 175 : remet « À choisir » tout de suite l'agence (`agenceVue`) d'une facture qui ne compte pas encore. Mêmes refus que poserAgence. */
  async function retirerAgence(factureId, agenceVue) {
    return valeur(actions).appelerActionMetier('retirer_agence', { facture_id: factureId, agence_vue: agenceVue });
  }
  /**
   * PR B2 (145) : choisir l'agence d'une facture qui ne compte pas encore. La porte recalcule les contrôles : tous passés, la facture compte ; sinon rien n'est écrit (l'agence n'est PAS gardée).
   * Rend { comptee, deja, raison, message, points, avertissements } ; un vrai refus (droits, panne) est levé.
   */
  async function choisirAgence(factureId, agenceId) {
    return valeur(actions).appelerActionMetier('choisir_agence', { facture_id: factureId, agence_id: agenceId });
  }
  async function rejeter(corps) {
    if (estSupabase()) return ancienRefus(corps);
    try { return await valeur(actions).appelerActionMetier('rejeter', corps); } catch (e) {
      if (e?.code === 'pas_installe' && corps.ancien_statut_vu === 'a_valider') return ancienRefus(corps);
      throw e;
    }
  }
  /** Réponse { retour, raison } ; par l'ancienne réouverture (qui vide l'agence et le chantier) : `raison: 'reouverture'` si la facture en avait (`avaitChoix`), sinon null. */
  async function annulerRejet(id, phrase, { avaitChoix = false } = {}) {
    const parReouverture = async () => { await rouvrir(id, phrase); return { ok: true, retour: 'a_traiter', raison: avaitChoix ? 'reouverture' : null }; };
    if (estSupabase()) return parReouverture();
    try { return await valeur(actions).appelerActionMetier('annuler_rejet', { facture_id: id, phrase }); } catch (e) {
      if (e?.code === 'pas_installe') return parReouverture();
      throw e;
    }
  }
  /**
   * Spec 10, PR 10d (C8) : l'état calculé de la facture (une ligne de `factures_etat_ia`, 104). Rend { installe: true, etat: ligne | null } ; base Supabase, vue absente ou lecture
   * en panne : { installe: false, etat: null } (l'étiquette prend alors le mot de repli de R1, tiré du statut seul). Ne lève jamais : une panne ne bloque pas la fiche.
   */
  async function lireEtatIa(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return { installe: false, etat: null };
      const r = await c.lire(VUE_ETAT_IA, { colonnes: COLONNES_ETAT_IA, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      return { installe: true, etat: r.lignes?.[0] ?? null };
    } catch (e) {
      console.warn('Facture : état calculé indisponible', e?.code ?? e?.message);
      return { installe: false, etat: null };
    }
  }
  /**
   * Spec 10, PR 10d (C9) : le rejet d'une facture rejetée (une ligne de `factures_rejets`, 113 : motif, phrase, original d'un doublon et son numéro, date et auteur), ou null
   * (base Supabase, base sans 113, lecture en panne, ligne absente : le bandeau lit alors la facture seule, comme un ancien refus). Ne lève jamais.
   */
  async function lireRejet(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return null;
      const r = await c.lire(VUE_REJETS, { colonnes: COLONNES_REJET, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      return r.lignes?.[0] ?? null;
    } catch (e) {
      console.warn('Facture : rejet illisible', e?.code ?? e?.message);
      return null;
    }
  }
  /**
   * A4 « fiche sans Rouvrir » (22/12/2026) : la facture compte-t-elle, et depuis quand (vue `v_factures_comptage`, 145). Rend { etat: 'ok', comptee, comptee_le } ;
   * { etat: 'absente' } (base Supabase, base sans 145, vue pas ouverte) ; { etat: 'panne' } (lecture en échec). Ligne absente (facture rejetée) : comptee faux. Ne lève jamais.
   */
  async function lireComptage(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return { etat: 'absente' };
      const r = await c.lire(VUE_COMPTAGE, { colonnes: COLONNES_COMPTAGE, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      const l = r.lignes?.[0] ?? null;
      return { etat: 'ok', comptee: l?.comptee === true, comptee_le: l?.comptee_le ?? null };
    } catch (e) {
      if (vueAbsente(e)) return { etat: 'absente' };
      console.warn('Facture : comptage illisible', e?.code ?? e?.message);
      return { etat: 'panne' };
    }
  }
  /**
   * 198 (R9d) : le « Oui, c'est la même facture » qui empêche CETTE facture reçue de compter (vue `v_factures_meme_confirmees`, `a_defaire`), ou null : aucun, base sans 198,
   * base Supabase, lecture en panne (pas de bandeau). Ne lève jamais.
   */
  async function lireMemeConfirmee(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return null;
      const r = await c.lire('v_factures_meme_confirmees', { colonnes: ['manuelle_id', 'autre_id', 'confirme_le', 'a_defaire', 'date_facture', 'montant_ht', 'montant_ttc'], filtres: [['autre_id', 'eq', id]], tri: ['manuelle_id'] });
      return (r.lignes ?? []).find((l) => l.a_defaire === true) ?? null;
    } catch (e) {
      if (!vueAbsente(e)) console.warn('Facture : « même facture » illisible', e?.code ?? e?.message);
      return null;
    }
  }
  /** 198 : « Ce sont deux factures différentes » (porte `defaire_meme_facture`) ; le refus de la porte (phrase en français) est levé tel quel. */
  async function defaireMeme(manuelleId, autreId) {
    return valeur(actions).appelerActionMetier('defaire_meme', { manuelle_id: manuelleId, autre_id: autreId });
  }
  /** 175 : qui a posé l'agence actuelle : { etat: 'ok', ligne: { etablissement_id, pose_par, pose_le } | null } ; { etat: 'absente' } (Supabase, base sans 175) ; { etat: 'panne' }. Ne lève jamais. */
  async function lireAgencePosee(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return { etat: 'absente', ligne: null };
      const r = await c.lire(VUE_AGENCE_POSEE, { colonnes: COLONNES_AGENCE_POSEE, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      return { etat: 'ok', ligne: r.lignes?.[0] ?? null };
    } catch (e) {
      if (vueAbsente(e)) return { etat: 'absente', ligne: null };
      console.warn('Facture : auteur de l’agence illisible', e?.code ?? e?.message);
      return { etat: 'panne', ligne: null };
    }
  }
  /**
   * PR 12c-2 : les repères actifs de la facture (où est écrite chaque ligne lue sur le PDF), lus AVEC la page (une requête, indépendante du nombre de repères ; jamais au clic, jamais le fichier).
   * Rend la liste (même vide) ou null quand la lecture manque (table absente : base arrêtée avant 127 ; refus ; panne) : l'écran tient alors la liste pour vide, sans erreur et sans nouvel essai. Ne lève jamais.
   */
  async function lireReperes(factureId) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return null;
      const r = await c.lire(TABLE_REPERES, { colonnes: COLONNES_REPERES, filtres: [['facture_id', 'eq', factureId], ['archive_le', 'is', null]], tri: TRI_REPERES });
      return reperesLus(r.lignes);
    } catch { return null; }
  }
  /** Le numéro d'une facture déjà rejetée comme doublon de `id` (vue `factures_rejets`, 113 : `original_de`), ou null (aucune, base sans 113, lecture en panne). Ne lève jamais. */
  async function lireNumeroOriginalDe(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return null;
      const r = await c.lire(VUE_REJETS, { colonnes: ['facture_id', 'original_de'], filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      const autres = (r.lignes?.[0]?.original_de ?? []).filter((x) => typeof x === 'string' && x && x !== id);
      if (!autres.length) return null;
      const n = await c.lire(TABLE_FACTURES, { colonnes: ['id', 'numero'], filtres: [['id', 'in', autres]], tri: ['id'] });
      const numeros = (n.lignes ?? []).map((x) => x.numero).filter(Boolean);
      return numeros.length ? numeros.join(', ') : null;
    } catch (e) {
      console.warn('Rejet : factures déjà rejetées comme doublon illisibles', e?.code ?? e?.message);
      return null;
    }
  }

  /** 177 : l'agence que la mémoire propose pour cette facture : { etat: 'ok', ligne: { texte_lu, agence_proposee_id, raison } | null } ; 'absente' (base sans 177) ; 'panne'. Ne lève jamais. */
  async function lireAgenceLue(id) {
    try {
      const c = valeur(client);
      if (estBaseSupabase(c)) return { etat: 'absente', ligne: null };
      const r = await c.lire(VUE_AGENCE_LUE, { colonnes: COLONNES_AGENCE_LUE, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
      return { etat: 'ok', ligne: r.lignes?.[0] ?? null };
    } catch (e) {
      if (vueAbsente(e)) return { etat: 'absente', ligne: null };
      console.warn('Facture : agence retenue illisible', e?.code ?? e?.message);
      return { etat: 'panne', ligne: null };
    }
  }

  /** 178 : le lien et l'étoile du texte qui désigne l'agence de cette facture (liste de 0 ou 1 ligne) ; null : base sans la vue, ou panne. Ne lève jamais. */
  async function lireLiensAgence(id) {
    try { const c = valeur(client); return estBaseSupabase(c) ? null : await lireLiensFacture(c, id, 'agence'); } catch (e) { console.warn('Facture : étoile de l’agence illisible', e?.message); return null; }
  }
  /** 178 : l'étoile d'un lien (« auto », « manuel », « sans_ia ») ; `modeVu` : celle affichée. */
  const reglerModeLien = (id, mode, modeVu) => valeur(actions).appelerActionMetier('regler_mode_choix_ia', { id, mode, mode_vu: modeVu });

  return { lireMemeConfirmee, defaireMeme, choisirAgence, lireLiensAgence, reglerModeLien, poserAgence, retirerAgence, lireAgencePosee, lireAgenceLue, reconnaitreIban, retirerIbanReconnu, lirePointsAcquittes, lireIbansAcquittes, lireBonsDejaFactures, acquitterPoint, annulerAcquittement, lireFacture, listerMemeSaisie, listerMemeFournisseur, listerMemeCleDoublon, listerMemeNumero, listerMemeTvaUe, listerMemeNom, listerNomPreuves, listerNomAutres, lireLignesContenu, listerChantiers, listerAgences, lireNomsCourts, listerLignes, lireNaturesLignes, lireReperes, choisirNatureArticle, lireReprise, listerEssais, listerIbansReconnus, lireIbansReconnusAvecEtat, lireTestFacture, lienPdf, decider, creerAgence, creerChantier, rouvrir, relier,
    changerChantier, estSupabase, rejeter, annulerRejet, lireNumeroOriginalDe, lireEtatIa, lireRejet, lireComptage, changerAgence, lireCorrectionsFacture, gestesDeCorrection, lireDepassements, lireDiscussions, lireDiscussionsDeFacture, lireNegociations, lireAvoirs, lireLettres, mettreANegocier, accepterPrix, noterResultat, noterSuivi };
}

/** « Fournisseur reconnu au seul nom » : marque les factures de test parmi les acceptées ; liste des tests illisible : null. */
async function marquerTests(dn, factures, utile = factures.some((a) => a.statut === 'acceptee')) {
  if (!utile || typeof dn.lireTestFacture !== 'function') return factures;
  const tests = await dn.lireTestFacture(null).catch(() => null);
  return tests ? factures.map((a) => (tests.has(a.id) ? { ...a, test: true } : a)) : null;
}

/** La lecture « même nom » est coupée (500 ou plus) : les preuves, puis les factures d'un autre SIREN (lectures-page.js). Null : on ne sait pas. */
async function lireNomCoupe(dn, f) {
  if (typeof dn.listerNomPreuves !== 'function') return null;
  const preuves = await marquerTests(dn, await dn.listerNomPreuves(f));
  if (!preuves) return null;
  const p = preuveNomSeul(preuves, f.fournisseur, new Set(preuves.filter((a) => a.test).map((a) => a.id)));
  if (!p) return preuves;
  const autres = await dn.listerNomAutres(f, p.fournisseur_siren);
  const marquees = autres && await marquerTests(dn, autres, autres.length > 0);
  return marquees ? [...preuves, ...marquees] : null;
}

/**
 * « Même contenu » (13/12/2026) pour la fiche : les voisines du fournisseur (même SIREN, sinon même nom) et les lignes de celles qui ont le même total, comme dans la liste (pastilles.js).
 * `memeSiren` : le résultat de `listerMemeFournisseur` (null : plus de 500 factures) ; `memeEnEchec` : sa lecture a échoué. Jamais d'exception : une panne rend voisines ou lignes null (contrôle gris).
 * Renvoie undefined si l'accès n'a pas cette lecture (le contrôle n'est alors pas ajouté).
 */
export async function lireContenuFiche(dn, f, memeSiren, memeEnEchec) {
  if (typeof dn.lireLignesContenu !== 'function') return undefined;
  try {
    const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
    let voisines;
    let tousMemeNom; // undefined : pas lues ; null : liste coupée (500 ou plus)
    // Fournisseur de l'UE : `memeSiren` porte alors les factures de même n° de TVA (listerMemeTvaUe), comme le SIREN pour un fournisseur français.
    if (siren || tvaUeDe(f.extraction)) voisines = memeEnEchec ? null : memeSiren;
    else if (!cleNomFournisseur(f.fournisseur)) voisines = [];
    else voisines = (await dn.listerMemeNom?.(f.fournisseur, f.id, (lues) => { tousMemeNom = lues; }).catch(() => undefined)) ?? null;
    // Fournisseur reconnu au seul nom : les factures de même nom qui ont un SIREN, les factures de test marquées (liste illisible : null, le point reste rouge).
    let memesNom;
    if (tousMemeNom !== undefined && sansNumeroNiRib(f, f.extraction)) memesNom = tousMemeNom ? await marquerTests(dn, tousMemeNom.filter((a) => a.fournisseur_siren)) : await lireNomCoupe(dn, f).catch(() => null);
    const nomLu = memesNom === undefined ? {} : { memesNom };
    if (!Array.isArray(voisines)) return { voisines: null, lignesVoisines: null, ...nomLu, raison: !memeEnEchec && (siren || tvaUeDe(f.extraction)) && memeSiren === null ? 'trop' : 'illisible' };
    const avant = candidatsContenu(f, voisines);
    if (avant.length === 0) return { voisines, lignesVoisines: new Map(), ...nomLu };
    const [lignes, tests] = await Promise.allSettled([dn.lireLignesContenu(avant.map((a) => a.id)), typeof dn.lireTestFacture === 'function' ? dn.lireTestFacture(null) : Promise.resolve(null)]);
    if (tests.status === 'fulfilled' && tests.value) voisines = voisines.map((a) => (tests.value.has(a.id) ? { ...a, test: true } : a));
    return { voisines, lignesVoisines: lignes.status === 'fulfilled' ? lignes.value : null, ...nomLu };
  } catch { return { voisines: null, lignesVoisines: null, raison: 'illisible' }; }
}
