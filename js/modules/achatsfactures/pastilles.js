// Pastille de contrôle des cartes de factures (module Achats « Factures », 25/11/2026, PR 8a) : calcul PUR, sans appel réseau.
// Une seule vérité : on appelle exactement `controlerFacture` (celle de l'écran Examiner) ; aucune règle n'est recopiée ici.
// Les factures « liées » (doublon, IBAN du fournisseur) sont retrouvées dans la liste COMPLÈTE déjà chargée, avec les mêmes règles que l'écran Examiner.
import { marquerIbanAcquittes, pointsAffiches, controlerFacture, factureDeFournisseurEssai, problemeLecture, sirenDe, PHRASE_PANNE, PHRASE_PAS_ENCORE_LUE, tvaUeDe, candidatsContenu, cleNomFournisseur, ibansReconnusDe, cleDoublon, numerosDe, ttcDateDeVoisine, numerosSansSiren, nombreAcquittes, suiteAcquittes, saisieSansNumero, memesSaisie, sansNumeroNiRib, controlesApresDecision } from './controles.js';
import { TEXTES_NON_FACTURE, lecturePasFinie } from './logique.js';

/** Nombre maximal de factures lues pour le même fournisseur : au-delà, l'historique est incomplet (contrôles « indisponibles », jamais verts). */
export const LIMITE_HISTORIQUE = 500;
/** Garde-fou de la liste des factures : au-delà, la liste est incomplète et les factures liées sont inconnues. */
export const MAXIMUM_FACTURES = 10000;

const GRISE_ILLISIBLE = Object.freeze({ niveau: 'neutre', rouge: false, texte: 'Contrôles non faits : à regarder à la main' });
export const PASTILLE_INCONNUE = GRISE_ILLISIBLE;
/** La pastille grise d'une liste dont les lignes n'ont pas pu être comptées (voir calculerPastilles). */
const TEXTE_LIGNES_NON_VERIFIEES = 'Lignes non vérifiées dans la liste : ouvre la facture';

/** Niveau et phrase d'après les contrôles de l'Examiner (Contrôles 1, 22/12/2026, « obligatoire ou non ») :
 *  1. au moins un point orange ou rouge (IBAN compris) → `danger` ;
 *  2. sinon, au moins un contrôle non fait (`nonFait`) → `neutre` (tiret gris), `nonFait` recopié, texte : « Facture pas encore lue » (lecture différée) ou la phrase du problème (« PDF trop gros : non lu »…), « Contrôle non fait : recharge la page » ou la phrase du réglage ;
 *  3. sinon → `ok` (coche verte). Les gris sans marque (information pas obligatoire) et les gris « même cause » (`suit`) n'empêchent pas le vert. */
export function niveauPastille(controles, facture) {
  const p = niveauSeul(controles, facture);
  // « Même contenu » gris (lignes non lues, rien de comparable, trop de factures) : jamais un point, mais la liste le dit (« – » et son ⓘ), pas un faux « Aucune alerte ».
  const gris = facture.statut === 'a_valider' ? controles.find((c) => c.id === 'doublon_contenu' && c.etat === 'indisponible' && c.aSavoir) : null;
  const avec = gris && p.niveau !== 'danger' ? { ...p, remarque: gris.phrase } : p;
  // Acquitter 2 : le nombre de points acquittés (détail et filtre de la liste) ; champ absent quand il n'y en a pas. `documentAcquitte` : « C'est bien une facture ».
  const n = facture.statut === 'a_valider' ? nombreAcquittes(controles) : 0;
  return n === 0 ? avec : { ...avec, acquittes: n, ...(controles.some((c) => c.id === 'document' && c.acquitte) ? { documentAcquitte: true } : {}) };
}
function niveauSeul(controles, facture) {
  if (facture.statut !== 'a_valider') return { niveau: 'neutre', rouge: false, texte: 'Facture déjà décidée : rien à contrôler' };
  if (controles.length === 1 && controles[0].nonFacture) return { niveau: 'neutre', rouge: false, texte: TEXTES_NON_FACTURE.phrase, remarque: TEXTES_NON_FACTURE.bulle, nonFacture: true }; // document qui n'est pas une facture : une ligne grise, aucune alerte
  const points = pointsAffiches(controles); // les alertes qui demandent un motif, plus les avertissements sans blocage (même contenu qu'une autre facture : orange ou rouge, aucun motif exigé)
  if (points.length > 0) {
    const rouge = controles.some((c) => c.etat === 'anomalie');
    const cites = points.slice(0, 2).map((p) => p.message).join(' ; ');
    const reste = points.length > 2 ? ` (et ${points.length - 2} autre${points.length - 2 > 1 ? 's' : ''})` : '';
    // `points` : toutes les alertes, avec leur niveau et leur phrase, pour la colonne « Détail des contrôles » de la liste (aucun calcul de plus).
    return { niveau: 'danger', rouge, texte: `${rouge ? 'Anomalie' : 'À vérifier'} : ${cites}${reste}`, points: points.map((p) => ({ rouge: p.niveau === 'rouge', message: p.message, ...(p.autre ? { autre: p.autre } : {}) })) };
  }
  if (!Array.isArray(controles) || controles.length === 0) return { ...GRISE_ILLISIBLE }; // aucun contrôle calculé : jamais vert par défaut
  const nonFait = ORDRE_NON_FAIT.map((code) => controles.find((c) => c.etat === 'indisponible' && c.nonFait === code)).find(Boolean);
  if (nonFait) return { niveau: 'neutre', rouge: false, texte: texteNonFait(nonFait, facture), nonFait: nonFait.nonFait };
  if (problemeLecture(facture) && facture.sans_pdf !== true) return { niveau: 'neutre', rouge: false, texte: textePasLue(facture), nonFait: 'pas_lue' }; // garde : jamais vert pour une facture pas lue (A4 : une saisie sans PDF n'a rien à lire)
  return { niveau: 'ok', rouge: false, texte: `Contrôles automatiques : tout va bien${suiteAcquittes(nombreAcquittes(controles))}` };
}
/**
 * « Cette facture compte, mais un contrôle est allumé » (29/12/2026) : la MÊME règle pour le bandeau de la fiche et le triangle de la liste. Rend { niveau: 'danger', rouge, texte, points }
 * pour une facture qui compte (`acceptee`) dont un point au moins est orange ou rouge, non acquitté ; null sinon (à traiter, rejetée, pas lue, contrôles non faits, calcul impossible).
 * `controles` doit venir des VRAIES lignes de la facture : sans elles, des débours ou une taxe hors total HT donneraient de faux rouges.
 */
export function alerteComptee(facture, controles) {
  if (facture?.statut !== 'acceptee' || !Array.isArray(controles)) return null;
  try {
    if (facture.sans_pdf !== true && problemeLecture(facture)) return null;
    const p = niveauPastille(controlesApresDecision(controles), { ...facture, statut: 'a_valider' });
    return p.niveau === 'danger' ? { niveau: 'danger', rouge: p.rouge, texte: p.texte, points: p.points } : null;
  } catch { return null; }
}
/** Un seul texte par pastille grise : la facture pas lue d'abord, puis la panne, puis le réglage vide. */
const ORDRE_NON_FAIT = Object.freeze(['pas_lue', 'panne', 'reglage']);
const texteNonFait = (c, facture) => (c.nonFait === 'pas_lue' ? textePasLue(facture, c.phrase) : c.nonFait === 'panne' ? PHRASE_PANNE : c.phrase);
/** « Facture pas encore lue » seulement pour la lecture différée (`lecturePasFinie`) ; sinon la phrase du problème (« PDF trop gros : non lu », « Facture non analysée »…). */
function textePasLue(facture, repli = null) {
  if (lecturePasFinie(facture)) return PHRASE_PAS_ENCORE_LUE;
  return problemeLecture(facture) ?? repli ?? PHRASE_PAS_ENCORE_LUE;
}

const versLiee = (f) => ({
  id: f.id, statut: f.statut, numero: f.numero, numero_normalise: f.numero_normalise ?? null, montant_ttc: f.montant_ttc, montant_ht: f.montant_ht ?? null, type_document: f.type_document ?? null, test: f.test === true, date_facture: f.date_facture,
  fournisseur: f.fournisseur, fournisseur_siren: f.fournisseur_siren ?? null, iban_normalise: f.iban_normalise ?? null, date_decision: f.date_decision,
  ...(f.iban_acquitte !== undefined ? { iban_acquitte: f.iban_acquitte } : {}), // 29/12/2026 : jamais une preuve pour son IBAN
  etablissement_id: f.etablissement_id ?? null, // B1a : la dernière agence utilisée (règle 4 de preselectionAgence), comme les voisines de la fiche
  // N° de TVA de l'UE d'un fournisseur sans SIREN : connu seulement des factures dont l'analyse est lue (undefined = inconnu, jamais « aucun »).
  ...tvaUeConnue(f),
});
/** Une analyse illisible ne casse jamais l'index de la liste : le n° est alors inconnu (champ absent), la pastille de cette facture passe en gris plus loin. */
function tvaUeConnue(f) {
  try { return f.extraction ? { tva_ue: tvaUeDe(f.extraction) } : {}; } catch { return {}; }
}

/** Les factures de même fournisseur : même SIREN ; sans SIREN, même nom (espaces et majuscules mis à part) parmi les factures sans SIREN. Index fait une fois (jamais de boucle n × n). */
function indexerFournisseurs(toutes) {
  const parSiren = {};
  const parNom = {};
  const numerotesParNom = {}; // les factures qui ONT un SIREN, par nom : « fournisseur reconnu au seul nom »
  for (const f of toutes) {
    const l = versLiee(f);
    if (l.fournisseur_siren && cleNomFournisseur(l.fournisseur)) (numerotesParNom[cleNomFournisseur(l.fournisseur)] ??= []).push(l);
    if (l.fournisseur_siren) (parSiren[l.fournisseur_siren] ??= []).push(l);
    else if (cleNomFournisseur(l.fournisseur)) (parNom[cleNomFournisseur(l.fournisseur)] ??= []).push(l);
  }
  return { parSiren, parNom, numerotesParNom, doublon: new Map(), parNumero: null };
}
/**
 * FOU1 (22/12/2026) : les factures lues pour chaque numéro d'une facture sans SIREN (un groupe par numéro), réunies pour l'option `memesNumeroSansSiren`. Un groupe absent (lecture en
 * échec) ou de 500 factures ou plus : null (contrôle non fait, jamais vert). La MÊME règle pour la liste, la fiche et l'assistant.
 */
export function reunirMemesNumero(groupes) {
  if (groupes.some((g) => !Array.isArray(g) || g.length >= LIMITE_HISTORIQUE)) return null;
  return [...new Map(groupes.flat().map((a) => [a.id, a])).values()];
}
/** FOU1 : les factures de toute la liste (avec ou sans SIREN) dont la clé est un des numéros de `f`. Index fait une fois, à la première facture sans SIREN (jamais de boucle n × n). */
function memesNumeroDe(f, numeros, index, toutes) {
  if (!index.parNumero) {
    index.parNumero = new Map();
    for (const a of toutes) if (a.numero_normalise) (index.parNumero.get(a.numero_normalise) ?? index.parNumero.set(a.numero_normalise, []).get(a.numero_normalise)).push(a);
  }
  return reunirMemesNumero(numeros.map((n) => (index.parNumero.get(n) ?? []).filter((a) => a.id !== f.id)));
}
/** A4 : les factures de toute la liste de même TTC et de même date que `f`. Index fait une fois, à la première saisie sans PDF. */
function memeTtcDate(f, index, toutes) {
  if (!index.parTtcDate) {
    index.parTtcDate = new Map();
    for (const a of toutes) { const t = ttcDateDeVoisine(a); if (t) (index.parTtcDate.get(t) ?? index.parTtcDate.set(t, []).get(t)).push(a); }
  }
  return index.parTtcDate.get(ttcDateDeVoisine(f)) ?? [];
}
/** Le groupe BRUT du fournisseur de `f` (même SIREN, sinon même nom), avant tout filtre : la clé de l'index du doublon. */
const groupeDe = (f, index) => {
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (siren) return index.parSiren[siren] ?? [];
  const nom = cleNomFournisseur(f.fournisseur);
  return nom ? index.parNom[nom] ?? [] : [];
};
/**
 * Contrôles 0 (22/12/2026) : pour un fournisseur de 500 factures ou plus, les seules voisines que le contrôle « Doublon » compare (même numéro, sinon même TTC et même date).
 * Index fait UNE fois par groupe (Map numéro → factures, Map « TTC|date » → factures), dans l'ordre de la liste : le « Doublon » trouve la même facture qu'en lisant tout le groupe.
 * Jamais de boucle n × n : une facture coûte une recherche dans une Map.
 */
function memesDoublonDe(f, index, groupe) {
  const cle = cleDoublon(f);
  if (!cle) return [];
  let parCle = index.doublon.get(groupe);
  if (!parCle) {
    parCle = { numeros: new Map(), ttcDates: new Map() };
    for (const a of groupe) {
      for (const n of numerosDe(a)) (parCle.numeros.get(n) ?? parCle.numeros.set(n, []).get(n)).push(a); // CO-21 : clé et numéro affiché
      const t = ttcDateDeVoisine(a);
      if (t) (parCle.ttcDates.get(t) ?? parCle.ttcDates.set(t, []).get(t)).push(a);
    }
    index.doublon.set(groupe, parCle);
  }
  const trouvees = cle.numero
    ? [...new Set(numerosDe(f, f.extraction_erreur ? null : f.extraction).flatMap((n) => parCle.numeros.get(n) ?? []))] // CO-21 : une facture trouvée par ses deux numéros n'est comptée qu'une fois
    : parCle.ttcDates.get(ttcDateDeVoisine({ montant_ttc: cle.ttc, date_facture: cle.date }));
  return (trouvees ?? []).filter((a) => a.id !== f.id);
}
const voisinesDe = (f, index) => {
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (siren) return (index.parSiren[siren] ?? []).filter((a) => a.id !== f.id);
  const nom = cleNomFournisseur(f.fournisseur);
  // Fournisseur de l'UE (n° de TVA, sans SIREN) : mêmes factures de même nom, sauf celles qui ont un AUTRE n° de TVA ; un n° inconnu (analyse non lue) ne les écarte pas.
  const ue = tvaUeDe(f.extraction);
  return nom ? (index.parNom[nom] ?? []).filter((a) => a.id !== f.id && (!ue || a.tva_ue === undefined || a.tva_ue === ue)) : [];
};

/**
 * Identifiants dont il faut lire les lignes pour juger « même contenu » dans la liste : les factures à valider qui ont une voisine de même total, et ces voisines (jamais tout l'historique).
 * Ensemble vide si rien n'est à lire.
 */
export function idsAComparerContenu(toutes, statut = 'a_valider') {
  const index = indexerFournisseurs(toutes);
  const ids = new Set();
  for (const f of toutes) {
    if (f.statut !== statut) continue;
    const c = candidatsContenu({ ...versLiee(f), type_document: f.type_document ?? null }, voisinesDe(f, index));
    if (c.length) { ids.add(f.id); for (const a of c) ids.add(a.id); }
  }
  return ids;
}

/** Lecture des lignes à comparer pour la liste : Map (rien à lire : vide), null (lecture en échec : contrôle gris), undefined (accès sans cette lecture, analyses ou liste incomplètes : pas de contrôle). Ne lève jamais. */
export async function lignesContenuDeLaListe(d, liste, { analysesLues, complete }) {
  if (typeof d.chargerLignesContenu !== 'function' || !analysesLues || !complete) return undefined;
  const ids = idsAComparerContenu(liste);
  if (ids.size === 0) return new Map();
  try { return await d.chargerLignesContenu(ids); } catch { return null; }
}

/** Les factures dont il faut lire les lignes pour le triangle des factures qui comptent : toutes celles qui comptent, plus les voisines à comparer (« même contenu »). */
export const idsDesComptees = (toutes) => new Set([...toutes.filter((f) => f.statut === 'acceptee').map((f) => f.id), ...idsAComparerContenu(toutes, 'acceptee')]);

const lignesFactices = (n) => Array.from({ length: n }, (_, i) => ({ position: i + 1 }));

/** Pastille de chaque facture, calculée une seule fois pour toute la liste (index par SIREN et par IBAN, pas de boucle n × n).
 *  `toutes` : la liste COMPLÈTE, jamais la liste filtrée. `analysesLues` : false si la lecture des analyses a échoué : les factures à valider restent grises (« Contrôles non faits »). `complete` : false si la liste lue est incomplète (factures liées inconnues : contrôles indisponibles, jamais verts).
 *  `nombreLignes` : null si leur lecture a échoué : le contrôle « Lignes » est alors écarté (jamais vert, jamais de faux danger), et seul un vrai point des 5 autres contrôles donne un danger.
 *  `identite` : identité de l'espace pour le contrôle « Destinataire » (null = non vérifié, voir controles.js).
 *  `lignesContenu` : Map(identifiant → lignes lues) des factures de `idsAComparerContenu(toutes)`, ou null (lecture échouée) ; absent : pas de contrôle « même contenu » (comme avant).
 *  `essais` (A41) : { sirens: Set } des fournisseurs d'essai (achatscommun/essai.js), ou null (depuis le 12/12/2026 le contrôle SIRET ne consulte plus l'annuaire : sans effet sur lui).
 *  `ibansReconnus` (A2-2) : l'index des IBAN reconnus (Map clé du fournisseur → reconnaissances, `indexerIbansReconnus`), ou null : même contrôle qu'avant. Une reconnaissance ne change aucune pastille (le vert n'ajoute rien).
 *  `agences` (B1a) : toutes les agences avec leur entreprise (lues UNE fois avec la liste), ou null (illisibles : contrôle « Agence » gris) ; absent : pas de contrôle de l'agence.
 *  `retenue` : `agenceRetenue` d'agences.js, OBLIGATOIRE avec `agences`, donnée par l'appelant : ce fichier est chargé au démarrage de l'appli, agences.js ne l'est pas (plafond 4B.4).
 *  `pointsAcquittes` (Acquitter 2) : Map(identifiant → acquittements en vigueur, `indexerPointsAcquittes`), ou null (vue absente ou illisible : les points restent allumés).
 *  `bonsAilleurs` (179) : Map(identifiant → bons déjà sur une autre facture), null (illisible : contrôle non fait) ou absent (vue absente : pas de contrôle).
 *  `comptees` : Map(identifiant → VRAIES lignes) lues pour `idsDesComptees` ; donnée, le résultat ne porte QUE les factures qui comptent avec un point allumé (`alerteComptee`).
 */
export function calculerPastilles(toutes, nombreLignes, complete, analysesLues, identite = null, essais = null, lignesContenu = undefined, ibansReconnus = null, agences = undefined, retenue = undefined, pointsAcquittes = undefined, bonsAilleurs = undefined, testsIllisibles = false, comptees = undefined) {
  const resultat = {};
  const incomplete = !complete || toutes.length >= MAXIMUM_FACTURES;
  // 29/12/2026 : une facture au point « IBAN » acquitté ne prouve jamais son IBAN pour les autres (acquittements illisibles : aucune ne prouve).
  const marquees = marquerIbanAcquittes(toutes, pointsAcquittes && [...pointsAcquittes.values()].flat());
  const index = indexerFournisseurs(marquees);
  for (const f of marquees) {
    const comptee = comptees !== undefined;
    if (comptee && (f.statut !== 'acceptee' || !analysesLues)) continue;
    try {
      if (!comptee && f.statut !== 'a_valider') { resultat[f.id] = niveauPastille([], f); continue; }
      if (!analysesLues) { resultat[f.id] = { ...GRISE_ILLISIBLE }; continue; }
      const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
      // Mêmes cas que l'Examiner : sans SIREN, liste vide ; groupe trop grand (ou liste incomplète) : null (contrôles indisponibles, jamais verts).
      let memes = [];
      let voisines = []; // pour « même contenu » : même SIREN, sinon même nom ; `memes` (doublon, IBAN) ne regarde que le SIREN
      let raison = 'illisible';
      if (siren || cleNomFournisseur(f.fournisseur)) { const g = voisinesDe(f, index); if (!incomplete && g.length >= LIMITE_HISTORIQUE) raison = 'trop'; voisines = incomplete || g.length >= LIMITE_HISTORIQUE ? null : g; }
      if (siren || tvaUeDe(f.extraction)) memes = voisines;
      const options = { testsIllisibles, fournisseurEssai: factureDeFournisseurEssai(f, essais), ibansReconnus: ibansReconnusDe(ibansReconnus, f), pointsAcquittes: pointsAcquittes?.get(f.id), bonsAilleurs: bonsAilleurs && (bonsAilleurs.get(f.id) ?? []) };
      if (sansNumeroNiRib(f, f.extraction)) options.memesNom = incomplete ? null : (index.numerotesParNom[cleNomFournisseur(f.fournisseur)] ?? []);
      if (agences !== undefined) { options.agences = agences; options.agenceChoisie = comptee ? f.etablissement_id ?? null : retenue(f, agences, memes); } // qui compte : l'agence enregistrée, comme la fiche
      // Contrôles 0 : fournisseur de 500 factures ou plus, liste complète : « Doublon » ne compare que les factures de même numéro (ou même TTC et même date), tirées de l'index.
      // « IBAN » et « Doublon probable » gardent la limite (null : gris, sans effet sur le vert). Liste incomplète : `memes` reste null pour tous (vraie limite).
      if (raison === 'trop' && (siren || tvaUeDe(f.extraction))) options.memesDoublon = memesDoublonDe(f, index, groupeDe(f, index));
      // A4 : une saisie sans PDF compare le TTC et la date avec toute la liste, avec ou sans SIREN ; liste incomplète : null (non fait).
      if (saisieSansNumero(f)) options.memesDoublon = incomplete ? null : memesSaisie(f, memeTtcDate(f, index, toutes));
      // FOU1 : sans SIREN, les factures de toute la liste au même numéro ; liste incomplète : null (non fait).
      const numeros = numerosSansSiren(f);
      if (numeros.length) options.memesNumeroSansSiren = incomplete ? null : memesNumeroDe(f, numeros, index, toutes);
      // « Même contenu » : seulement quand l'écran a lu les lignes à comparer (`lignesContenu` : Map(identifiant → lignes), ou null si leur lecture a échoué : le contrôle est alors gris).
      if (lignesContenu !== undefined) options.contenu = { lignes: lignesContenu?.get(f.id) ?? [], lignesVoisines: lignesContenu, voisines, raison };
      if (comptee) {
        const lignes = comptees.get(f.id) ?? [];
        options.contenu = { lignes, lignesVoisines: comptees, voisines, raison };
        const alerte = alerteComptee(f, controlerFacture(f, memes, lignes, identite, options));
        if (alerte) resultat[f.id] = alerte;
        continue;
      }
      if (nombreLignes === null) {
        // Lignes illisibles : on ne passe pas `null` (cela compterait comme une alerte partout) ; on retire ce contrôle et on juge les 5 autres.
        const cinq = controlerFacture(f, memes, [], identite, options).filter((c) => c.id !== 'lignes');
        const p = niveauPastille(cinq, f);
        resultat[f.id] = p.niveau === 'danger' ? p : { niveau: 'neutre', rouge: false, texte: TEXTE_LIGNES_NON_VERIFIEES };
        continue;
      }
      resultat[f.id] = niveauPastille(controlerFacture(f, memes, lignesFactices(nombreLignes[f.id] ?? 0), identite, options), f);
    } catch {
      if (!comptee) resultat[f.id] = { ...GRISE_ILLISIBLE }; // un calcul qui échoue ne casse jamais la liste, et n'est jamais vert
    }
  }
  return resultat;
}

/**
 * 138 (statut des contrôles, A1a) : l'état rangé dans la base pour une pastille, et ses nombres. Aucune règle de plus : on lit seulement la pastille déjà calculée.
 *  - danger rouge → « anomalie » ; danger non rouge → « a_verifier » (nombres : points rouges, autres points) ;
 *  - pastille grise « contrôles non faits » (calcul en échec, analyses illisibles), « lignes non vérifiées » ou portant `nonFait` (Contrôles 1) → « non_controle » (regardé AVANT « aucun » : jamais un faux « rien à signaler ») ;
 *  - tout le reste (vert, neutre, déjà décidée, pas une facture) → « aucun ».
 */
export function etatDePastille(p) {
  if (p?.niveau === 'danger') {
    const points = Array.isArray(p.points) ? p.points : [];
    const nbAnomalies = points.filter((x) => x.rouge === true).length;
    return { etat: p.rouge === true ? 'anomalie' : 'a_verifier', nb_anomalies: nbAnomalies, nb_a_verifier: points.length - nbAnomalies };
  }
  if (!p || typeof p !== 'object' || p.nonFait || p.texte === GRISE_ILLISIBLE.texte || p.texte === TEXTE_LIGNES_NON_VERIFIEES) return { etat: 'non_controle', nb_anomalies: 0, nb_a_verifier: 0 };
  return { etat: 'aucun', nb_anomalies: 0, nb_a_verifier: 0 };
}

/**
 * 138 : la clé du groupe de fournisseur d'une facture dans la file des re-contrôles : « s:<SIREN> » (même SIREN), sinon « n:<nom> » (même nom, majuscules mises à part : cleNomFournisseur),
 * sinon « f:<identifiant> » (la facture seule). Le MÊME regroupement que les voisines des contrôles (voisinesDe) : une écriture sur une facture re-contrôle tout son groupe.
 */
export function cleFournisseurControles(f) {
  let siren = f?.fournisseur_siren ?? null;
  if (!siren) { try { siren = sirenDe(f?.extraction) ?? null; } catch { siren = null; } }
  if (siren) return `s:${siren}`;
  const nom = cleNomFournisseur(f?.fournisseur);
  return nom ? `n:${nom}` : `f:${f?.id}`;
}

// ------------------------------------------------------------------ « Plus de validation » (brief du 22/12/2026, PR 1) : deux fonctions PURES, partagées par l'écran, l'assistant
// et le serveur (ce fichier est copié tel quel dans functions/partage/). Rien ne les appelle encore à l'écran. Elles ne contiennent AUCUNE règle de contrôle : elles lisent la pastille.
/**
 * Une facture « à traiter » PASSE-t-elle ses contrôles ? Vrai seulement si sa pastille est verte (`niveauPastille(…).niveau === 'ok'`) : la même règle que la liste, jamais une
 * seconde. Faux pour un document qui ne semble pas être une facture, une facture pas encore lue, un contrôle non fait, un point orange ou rouge (dont « même contenu qu'une autre
 * facture »), un avertissement. Faux aussi pour une facture déjà décidée (rien à compter). Une liste de contrôles absente ou illisible : faux (jamais vert par défaut).
 */
export function passeLesControles(controles, facture) {
  if (!Array.isArray(controles) || !facture || typeof facture !== 'object') return false;
  try { return niveauPastille(controles, facture).niveau === 'ok'; } catch { return false; }
}

/** Les phrases de « pourquoi cette facture ne se range pas encore » (bulle des étapes grisées, colonnes « – ⓘ » de la liste, réponse de l'assistant) : UNE seule source. */
export const PHRASES_PAS_ENCORE = Object.freeze({
  points: (n) => (n > 1
    ? `D’abord les contrôles : ${n} points à vérifier dans l’étape « Contrôles ». Corrige la facture ou acquitte chaque point, et tu pourras la ranger.`
    : 'D’abord les contrôles : 1 point à vérifier dans l’étape « Contrôles ». Corrige la facture ou acquitte ce point, et tu pourras la ranger.'),
  controle_non_fait: 'D’abord les contrôles : un contrôle n’a pas pu être fait. Recharge la page.',
  pas_lue: 'Cette facture n’est pas encore lue : les contrôles se font après la lecture.',
  non_facture: 'Ce document ne semble pas être une facture. Si c’en est une, dis-le dans l’étape « Contrôles ».',
});

/**
 * Pourquoi une facture « à traiter » ne se range pas encore : null si elle passe ses contrôles ou si elle est déjà décidée (rien à dire) ; sinon { code, phrase, points } :
 *  - non_facture : le document ne semble pas être une facture ;
 *  - pas_lue : la lecture n'est pas finie (ou a échoué) ;
 *  - points : N points à vérifier (`points` = leur nombre) ;
 *  - controle_non_fait : tout autre cas (contrôle gris, avertissement, liste de contrôles absente) : jamais vert par défaut.
 */
export function pourquoiPasEncore(facture, controles) {
  if (!facture || typeof facture !== 'object' || facture.statut !== 'a_valider') return null;
  if (passeLesControles(controles, facture)) return null;
  const liste = Array.isArray(controles) ? controles : [];
  if (liste.length === 1 && liste[0]?.nonFacture) return { code: 'non_facture', phrase: PHRASES_PAS_ENCORE.non_facture, points: 0 };
  let pasLue = false;
  try { pasLue = Boolean((facture.sans_pdf !== true && problemeLecture(facture))); } catch { pasLue = true; }
  if (pasLue) return { code: 'pas_lue', phrase: PHRASES_PAS_ENCORE.pas_lue, points: 0 };
  let n = 0;
  try { n = pointsAffiches(liste).length; } catch { n = 0; }
  if (n > 0) return { code: 'points', phrase: PHRASES_PAS_ENCORE.points(n), points: n };
  return { code: 'controle_non_fait', phrase: PHRASES_PAS_ENCORE.controle_non_fait, points: 0 };
}
