// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : LOGIQUE PURE de la zone de décision
// d'une carte (boutons « Accepter la hausse du prix », « À négocier » ; pastilles d'état « Hausse acceptée », « À négocier » ; « Changer de fournisseur » retiré à la demande de Jérôme le 30/11/2026 : on gère des achats, pas des commandes). Aucun réseau, aucun écran : testée par node. L'écriture est dans hausses.js (seul fichier qui écrit).
// La règle (« en hausse », « à décider ») est celle de la base (v_hausses_etat, migration 043 ; 131 : dernier prix au-dessus du prix d'avant, sans seuil) : ce fichier ne la recalcule pas, il dit quoi montrer.
import { formater } from './formats.js';
import { filtresParDefaut, dateJourFichier } from './filtrage.js';
import { moisAvant, periodeAchats } from '../achatscommun/periode.js';
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { negociationOuverte } from '../achatscommun/etat-articles.js';
import { discussionDeNegociation, PHRASE_CLOTURE, remplaceNegociation } from '../achatscommun/a-negocier.js';
import { libelleCarte } from './mots-hausses.js';
import { aTraiter } from '../achatscommun/a-decider.js';
import { prixEnvoye, memePrix, jourParis, jjmm, prenomDe, parQui } from '../achatscommun/qui-quand.js';
import { prixParUnite } from '../achatscommun/unite-achat.js';

/** Les deux décisions proposées, dans l'ordre des boutons. « ⇄ Changer de fournisseur » est RETIRÉ à la demande de Jérôme (30/11/2026 : on gère des achats, pas des
 * commandes) : plus jamais proposé ; la base garde la valeur (aucune migration) et une ancienne décision de ce type se lit toujours (LIBELLES_DECISION, pastille, export). */
// C13 (Jérôme, 01/12/2026) : le bouton dit l'ACTION, la pastille dit l'ÉTAT. 20/12/2026 : « À négocier » TOUJOURS à gauche (tous les « À négocier » alignés dans la fiche), puis « Accepter la hausse du prix » (hausse seulement) ; l'état accepté se lit « Hausse acceptée ».
export const BOUTONS_DECISION = Object.freeze([
  Object.freeze({ decision: 'a_negocier', libelle: 'À négocier' }),
  Object.freeze({ decision: 'acceptee', libelle: 'Accepter la hausse du prix' }),
]);
/** Libellés d'ÉTAT (pastille après décision) : les décisions proposées ET l'ancienne « changer_fournisseur » (jamais un trou si la base en a une). */
export const LIBELLES_DECISION = Object.freeze({ acceptee: '✓ Hausse acceptée', a_negocier: 'À négocier', changer_fournisseur: '⇄ Changer de fournisseur' });
/** Une couleur par décision (jetons du thème dans css/tableauachats.css) : Hausse acceptée vert (--succes), À négocier orange (--attention), Changer rouge (--retard). */
export const CLASSES_PASTILLE = Object.freeze({ acceptee: 'ta-hausse-acceptee', a_negocier: 'ta-hausse-negocier', changer_fournisseur: 'ta-hausse-changer' });
export const TEXTE_RETIRE_FILTRES = 'Retire les filtres pour décider';
/** Aucun achat de l'article sur la période de l'espace (aucune ligne dans v_hausses_etat) : « – ⓘ » et cette bulle ; le bouton reste visible, grisé (la base refuserait : aucun_achat). */
export const TEXTE_SANS_ACHAT_BULLE = 'Aucun achat de cet article sur la période de l’espace : il n’y a pas de prix à négocier pour l’instant.';
export const TEXTE_SANS_ACHAT_LIBELLE = 'Prix à négocier : ';
export const TEXTE_CHANGER = 'changer';
export const TEXTE_EN_COURS = 'Enregistrement…';

const arrondi = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
// Négociation des hausses, partie 2 (02/12/2026) : prixEnvoye, memePrix, jourParis, jjmm, prenomDe et parQui sont DÉPLACÉS dans achatscommun/qui-quand.js (la page d'une
// facture s'en sert aussi) ; ils sont redonnés ici à l'identique (aucun appelant ne change).
export { prixEnvoye, memePrix, jourParis, jjmm, prenomDe, parQui };

/** Vrai si un filtre du haut empêche de décider : une Période autre que celle par défaut de l'onglet (« 24 mois glissants » à 24 mois, plan C8), ou un filtre Chantier. */
export function filtresBloquent(filtres, t = undefined) {
  const f = filtres ?? {};
  if (f.chantier) return true;
  const d = filtresParDefaut(t, 'prix').periode, p = f.periode;
  if (!p) return false;
  return !(p.type === d.type && p.du === d.du && p.au === d.au);
}

const prix = (v, unite) => prixParUnite(v, unite);
/**
 * « Accepter » clôt-il une négociation ouverte ? `neg` : la négociation de la décision en cours. Inconnue (pas encore lue, illisible, ou décision toute neuve) :
 * prudence, une décision « À négocier » est tenue pour ouverte (comme remplaceNegociation, on demande plutôt que de clore sans le dire).
 */
export const clotNegociation = (hausse, neg = null) => (neg ? negociationOuverte(neg) : hausse?.decision === 'a_negocier');
/**
 * « À négocier » remplace-t-il une négociation terminée (accord ou refus) ? Seulement quand l'article est à revoir : sinon la base ne fait rien (060, double clic).
 */
export { remplaceNegociation };
/** Étape 3 : la négociation de la décision en cours est finie (un résultat est noté) : « À négocier » en crée une NOUVELLE, même si le prix n'a pas changé. */
export const negociationFinie = (neg) => neg?.etat_discussion === 'accord' || neg?.etat_discussion === 'refusee';
/** La confirmation d'« Accepter le prix et clore la négociation » depuis une carte. */
export const confirmationCarte = (hausse, unite = '') => `${prix(hausse.prix_dernier, unite)} devient le prix de référence de cet article. ${PHRASE_CLOTURE}`;

/**
 * La phrase au-dessus des boutons quand une décision existe mais que l'article est de nouveau « à décider » : le prix a remonté (dessin validé), sinon le
 * rapprochement a changé (autre référence ou autre coefficient), sinon la décision parle d'un prix sorti de la période de l'espace. Avant elles (partie 2) : le dernier prix
 * dépasse le prix de référence (« Le dernier prix (100,00 € / palette) dépasse le prix de référence du 02/12 (95,00 €) »).
 */
export function phraseRetour(hausse, unite = '', negociation = null) {
  if (!hausse || !hausse.decision || !hausse.a_traiter) return null;
  // Partie 2 (règle unique du 02/12/2026) : le prix NÉGOCIÉ est le prix de référence ; un dernier prix au-dessus (au centime, comme la base) fait revenir l'article « à décider ».
  // `negociation` : la ligne de v_negociations de la décision en cours (facultative).
  // Correction C3 (02/12/2026) : les MÊMES conditions que la base (v_hausses_etat, 051) : le dernier achat est daté APRÈS le jour (Paris) du résultat, et le
  // rapprochement d'aujourd'hui est celui de la décision (même article de référence, même coefficient). Sinon cette phrase serait fausse (un vieux prix d'avant la
  // négociation, ou des unités qui ne se comparent plus) : on laisse la raison existante (prix remonté, rapprochement changé, prix sorti de la période).
  const jourResultat = negociation ? jourParis(negociation.saisi_le) : '';
  const memeRapprochement = (hausse.article_reference_id ?? null) === (hausse.reference_decision ?? null) && (hausse.coefficient ?? null) === (hausse.coefficient_decision ?? null);
  if (negociation && negociation.etat_discussion === 'accord' && Number.isFinite(negociation.prix_obtenu) && Number.isFinite(hausse.prix_dernier)
    && jourResultat && typeof hausse.date_dernier === 'string' && hausse.date_dernier.slice(0, 10) > jourResultat && memeRapprochement
    && arrondi(hausse.prix_dernier, 2) > arrondi(negociation.prix_obtenu, 2)) {
    const le = jjmm(negociation.saisi_le);
    return `Le dernier prix (${prix(hausse.prix_dernier, unite)}) dépasse le prix de référence${le ? ` du ${le}` : ''} (${formater(negociation.prix_obtenu, 'prix')})`;
  }
  const quand = jjmm(hausse.decide_le);
  // (2) Hausse acceptée (le prix de référence est alors le prix accepté) : la même phrase, avec le prix accepté et sa date ; elle remplace « Le prix a remonté depuis la décision du… » pour ce cas.
  if (hausse.decision === 'acceptee' && Number.isFinite(hausse.prix_dernier) && Number.isFinite(hausse.prix_decision) && arrondi(hausse.prix_dernier, 6) > arrondi(hausse.prix_decision, 6)) {
    return `Le dernier prix (${prix(hausse.prix_dernier, unite)}) dépasse le prix de référence${quand ? ` du ${quand}` : ''} (${formater(hausse.prix_decision, 'prix')})`;
  }
  if (Number.isFinite(hausse.prix_dernier) && Number.isFinite(hausse.prix_decision) && arrondi(hausse.prix_dernier, 6) > arrondi(hausse.prix_decision, 6)) {
    return `Le prix a remonté depuis la décision du ${quand} (${formater(hausse.prix_decision, 'prix')} → ${prix(hausse.prix_dernier, unite)})`;
  }
  if (hausse.article_reference_id !== hausse.reference_decision || hausse.coefficient !== hausse.coefficient_decision) {
    return `Le rapprochement de l’article a changé depuis la décision du ${quand} : le prix comparé n’est plus le même`;
  }
  return `La décision du ${quand} portait sur un prix sorti de la période`;
}

/** 131 (132 : prix d'avant = le dernier prix DIFFÉRENT du dernier) : la hausse du prix d'avant au dernier prix, en % (null si un prix manque ou si le prix d'avant n'est pas positif). Pure, testée : la phrase du passage s'en sert. */
export function variationAvant(hausse) {
  const a = hausse?.prix_avant, d = hausse?.prix_dernier;
  if (!Number.isFinite(a) || !Number.isFinite(d) || !(a > 0)) return null;
  return (100 * (d - a)) / a;
}
/** « +21,1 % » ; sous 0,1 % deux décimales (« +0,01 % ») pour ne jamais écrire « +0,0 % » sur une hausse d'un centime. */
export const texteVariation = (pct) => `${pct < 0 ? '−' : '+'}${formater(Math.abs(pct), Math.abs(pct) >= 0.1 ? 'pourcent1' : 'pourcent2')}`;
/**
 * 131 (dessin SIMPLIF-FICHE, page 5) : la phrase sous « Accepter la hausse du prix » : « Le prix est passé de 0,38 € (le 31/07) à 0,46 € (le 30/09) : +21,1 %. Accepter en fait ton prix
 * de référence. » Prix d'avant, date du passage et dernier prix de la base (v_hausses_passage, v_hausses_etat). Les prix s'écrivent avec 4 décimales quand les deux, arrondis à 2 décimales, seraient
 * égaux (une hausse d'un centime ne doit jamais se lire « 0,34 € à 0,34 € »). null si l'article n'est pas en hausse ou si le prix d'avant manque (base sans 131).
 */
export function phrasePassage(hausse) {
  if (!hausse || hausse.en_hausse !== true) return null;
  const pct = variationAvant(hausse);
  // 132 : la 2e date est celle du PASSAGE (le premier achat au nouveau prix : le jour où le prix a changé), pas celle du dernier achat (10 -> 12 -> 12 : « de 10 (le 31/07) à 12 (le 30/09) »).
  const avant = jjmm(hausse.date_avant), dernier = jjmm(hausse.date_passage ?? hausse.date_dernier);
  if (pct === null || !avant || !dernier) return null;
  const fin = arrondi(hausse.prix_avant, 2) === arrondi(hausse.prix_dernier, 2) ? 'prix4' : 'prix';
  return `Le prix est passé de ${formater(hausse.prix_avant, fin)} (le ${avant}) à ${formater(hausse.prix_dernier, fin)} (le ${dernier}) : ${texteVariation(pct)}. Accepter en fait ton prix de référence.`;
}

/**
 * Ce que montre la zone d'une carte. `hausse` : la ligne de v_hausses_etat de l'article (ou rien) ; `carte` : les chiffres de la carte (date et prix du dernier achat) ;
 * `ouvert` : la personne a cliqué « changer » sur la pastille. Rend :
 *  - { genre: 'rien' } : pas en hausse ET une négociation déjà lisible (sa pastille de résultat est montrée par hausses.js) ;
 *  - { genre: 'sans_achat' } : pas de ligne dans la base (aucun achat sur la période) : bouton « À négocier » grisé + « – ⓘ » ;
 *  - { genre: 'negocier_seul', phrase, actuelle, pastille } : pas en hausse (stable ou en baisse), pas de négociation : le bouton « À négocier » seul et son avertissement (060) ;
 *  - { genre: 'pastille', pastille } : décision en cours, rien à revoir ;
 *  - { genre: 'filtres', phrase } : il faudrait décider, mais un filtre ou un écart entre la carte et la base l'empêche (« Retire les filtres pour décider ») ;
 *  - { genre: 'boutons', phrase, passage, actuelle } : les trois boutons (actuelle : la décision en cours quand on change d'avis ; passage : la phrase « Le prix est passé de … à … », 131).
 */
export function etatZone({ hausse, carte, filtres, moi = '', ouvert = false, t = undefined, negociation = null } = {}) {
  // 060 : pas de ligne dans la base (aucun achat sur la période de l'espace) : la carte garde sa zone, le bouton « À négocier » grisé et « – ⓘ » (jamais une zone qui disparaît).
  if (!hausse) return { genre: 'sans_achat' };
  const pastille = hausse.decision && Object.hasOwn(LIBELLES_DECISION, hausse.decision)
    ? { decision: hausse.decision, libelle: LIBELLES_DECISION[hausse.decision], classe: CLASSES_PASTILLE[hausse.decision], qui: parQui(hausse.decide_par, moi), quand: jjmm(hausse.decide_le) }
    : null;
  // La carte et la base doivent voir les MÊMES deux bouts (premier et dernier prix) : sinon la carte pourrait montrer une baisse sous des boutons de hausse.
  // 131 : la règle « en hausse » compare au prix d'AVANT le dernier changement de prix : la carte doit voir aussi ce prix-là (tolérant quand la base n'en donne pas : vue v_hausses_passage absente).
  const memeAvant = () => hausse.date_avant === null || hausse.date_avant === undefined || (carte.date_avant === hausse.date_avant && memePrix(carte.prix_avant, hausse.prix_avant)
    && (hausse.date_passage === null || hausse.date_passage === undefined || carte.date_passage === hausse.date_passage));
  const memeCarte = () => !filtresBloquent(filtres, t) && carte && carte.date_dernier === hausse.date_dernier && memePrix(carte.prix_dernier, hausse.prix_dernier)
    && carte.date_premier === hausse.date_premier && memePrix(carte.prix_premier, hausse.prix_premier) && memeAvant();
  if (hausse.en_hausse !== true) {
    // 060 : « À négocier » est proposé sur tout article acheté (prix stable ou en baisse compris) ; « Accepter la hausse du prix » reste réservé aux hausses.
    // Une négociation déjà lisible (accord, refus, terminée, en discussion) garde la zone d'avant (« rien » : la pastille de son résultat, voir hausses.js).
    if (negociation) return { genre: 'rien' };
    if (pastille?.decision === 'a_negocier' && !ouvert) return { genre: 'pastille', pastille };
    const aussiAcceptee = pastille?.decision === 'a_negocier' ? null : pastille;
    if (!memeCarte()) return { genre: 'filtres', phrase: null, pastille: aussiAcceptee };
    return { genre: 'negocier_seul', phrase: null, actuelle: pastille?.decision === 'a_negocier' ? 'a_negocier' : null, pastille: aussiAcceptee };
  }
  // Règle d'état (065) : une négociation ouverte n'est jamais « à décider », même si la base d'avant 065 le dit encore (même règle que la colonne « État »).
  const aDecider = hausse.a_traiter && !(hausse.decision === 'a_negocier' && negociationOuverte(negociation));
  if (!aDecider && pastille && !ouvert) return { genre: 'pastille', pastille };
  const phrase = aDecider ? phraseRetour(hausse, carte?.unite ?? '', negociation) : null;
  if (!memeCarte()) return { genre: 'filtres', phrase, pastille: aDecider ? null : pastille };
  const passage = phrasePassage(hausse);
  // 131 : la vue des prix d'avant est lue (date_avant défini, ou null) mais n'a rien pour cet article en hausse : « – ⓘ » dit pourquoi (jamais une ligne qui disparaît).
  const passageManquant = !passage && hausse.en_hausse === true && hausse.date_avant === null;
  return { genre: 'boutons', phrase, passage, passageManquant, actuelle: aDecider ? null : hausse.decision };
}

/** Texte de la pastille : « À négocier · par toi le 30/11 » (le lien « changer » est ajouté par l'écran). */
export const textePastille = (p) => `${p.libelle} · ${p.qui}${p.quand ? ` le ${p.quand}` : ''}`;

/** Corps de l'action `decider_hausse` : l'article, le choix, et ce que la personne a VU (date et prix du dernier achat, lus dans la base). Jamais d'identité. */
/** La négociation que l'écran MONTRE (celle de la carte, sinon la décision « À négocier » lue) : envoyée avec « Accepter », le serveur refuse s'il y en a une autre. */
export const negociationVue = (hausse, neg = null) => neg?.decision_id ?? (hausse?.decision === 'a_negocier' ? hausse.decision_id ?? null : null);
export const corpsDecision = (hausse, decision, neg = null) => ({
  article_fournisseur_id: hausse.article_fournisseur_id, decision, date_prix_dernier: hausse.date_dernier, prix_dernier: prixEnvoye(hausse.prix_dernier),
  ...(decision === 'acceptee' && negociationVue(hausse, neg) ? { negociation_vue: negociationVue(hausse, neg) } : {}),
});

/** L'état de l'article après une décision réussie (sans relire la base) : décision en cours, plus « à décider ». */
export const apresDecision = (hausse, decision, { moi = '', id = null, maintenant = new Date() } = {}) => ({
  ...hausse, a_traiter: false, decision, decision_id: id ?? hausse.decision_id ?? null, prix_decision: hausse.prix_dernier, date_prix_decision: hausse.date_dernier,
  reference_decision: hausse.article_reference_id, coefficient_decision: hausse.coefficient, decide_par: moi || hausse.decide_par, decide_le: maintenant.toISOString(),
});

/** « À négocier » (pastille de la barre, règle 4 du dessin) : les articles en hausse dont la décision en cours est « À négocier » et qui ne sont pas à revoir. */
// 060 : « À négocier » se décide aussi sur un article qui n'est pas en hausse : il compte dans la pastille (même règle que la colonne « État », etat-articles.js).
export const aNegocier = (hausses) => new Set((hausses ?? []).filter((x) => !x.a_traiter && x.decision === 'a_negocier').map((x) => x.article_fournisseur_id));

// « À décider » (pastille de la barre) : la règle vit dans le code commun (la liste des fournisseurs la lit aussi).
export { aTraiter };

/**
 * Plan C8 (décision 2) : les chiffres d'une carte LUS DANS LA BASE, avec les filtres par défaut : Premier, Dernier, leurs dates et Variation de v_hausses_etat ; Dépense et
 * nombre d'achats de v_hausses_cartes (la période de l'espace). `unite` : celle de la courbe (prix en unité de référence quand l'article est rapproché, comme la base).
 * null si l'article manque dans l'une des deux vues (vue absente, base en 043, article sans achat sur la période) : l'écran garde alors son calcul d'avant.
 */
export function chiffresDeLaBase(etat, carteBase, unite = '') {
  if (!etat || !carteBase || !etat.date_dernier || !Number.isFinite(etat.prix_dernier)) return null;
  // Relecture Fable (mineur 2) : la carte de la base doit porter sur la période que l'écran affiche (sinon le calcul d'avant, jamais deux fenêtres mélangées).
  if (Number(carteBase.periode_mois) !== periodeAchats()) return null;
  return {
    depense: carteBase.montant_periode, nb_achats: carteBase.nb_achats_periode, prix_premier: etat.prix_premier, prix_dernier: etat.prix_dernier,
    date_premier: etat.date_premier, date_dernier: etat.date_dernier, variation_pct: etat.variation_pct, unite: unite ?? '',
    // 131 : le prix d'avant le dernier jour (joindreAvant), quand la base le donne.
    ...(etat.date_avant !== undefined ? { prix_avant: etat.prix_avant ?? null, date_avant: etat.date_avant, date_passage: etat.date_passage ?? null, en_hausse: etat.en_hausse === true } : {}),
  };
}

// Surcoût arrondi pour la phrase : C9, dans le code commun des Achats (achatscommun/ecarts.js), le même que la ligne du surcoût de la fenêtre « Groupe ».
export { arrondiSurcout } from '../achatscommun/ecarts.js';

/**
 * Plan C8 (dessin validé, point 5) : la phrase sous la carte d'un article en hausse quand un article de son groupe est moins cher sur le dernier prix :
 * « Aujourd’hui 16 % plus cher que A (5,05 € contre 4,35 €). Surcoût sur un an au même volume : ≈ 1 000 € ». Tous les chiffres viennent de la base (v_hausses_cartes) :
 * l'écran ne calcule que les arrondis. `lettre` : la lettre du moins cher dans la liste du groupe ('' s'il n'y est pas, par ex. caché par le filtre Fournisseur : on
 * nomme alors son fournisseur ; « ton autre article chez X » si c'est le même fournisseur que la carte). Le prix du moins cher porte sa date (« le 10/11/2026 ») s'il a
 * plus d'un mois. Rien (null) : pas de moins cher, ou un écart qui s'arrondit à 0 %. Un surcoût qui s'arrondit à 0 € : la première phrase seule.
 * C12 (PR 2) : `premiereSeule` : seulement la première phrase ; la carte écrit ensuite les deux montants en puces (achatscommun/calcul-surcout-vue.js).
 */
export function phraseSurcout(carteBase, { lettre = '', fournisseurCarte = '', jour = dateJourFichier(), premiereSeule = false } = {}) {
  const c = carteBase;
  if (!c || !c.article_moins_cher_id || !Number.isFinite(c.prix_moins_cher) || !Number.isFinite(c.prix_dernier) || !Number.isFinite(c.ecart_moins_cher_pct)) return null;
  const pct = Math.round(c.ecart_moins_cher_pct);
  if (pct < 1) return null;
  const memeFournisseur = Boolean(c.fournisseur_moins_cher) && String(c.fournisseur_moins_cher).trim().toLowerCase() === String(fournisseurCarte ?? '').trim().toLowerCase();
  const qui = lettre || (memeFournisseur ? `ton autre article chez ${c.fournisseur_moins_cher}` : c.fournisseur_moins_cher || 'un autre article de l’article interne');
  const vieux = c.date_moins_cher && c.date_moins_cher < moisAvant(jour, 1);
  const quand = vieux ? ` le ${formater(c.date_moins_cher, 'date')}` : '';
  const debut = `Aujourd’hui ${formater(pct, 'pourcent0')} plus cher que ${qui} (${formater(c.prix_dernier, 'prix')} contre ${formater(c.prix_moins_cher, 'prix')}${quand}).`;
  if (premiereSeule) return debut;
  const montant = arrondiSurcout(c.surcout_an);
  return montant > 0 ? `${debut} Surcoût sur un an au même volume : ≈ ${formater(montant, 'euros0')}` : debut;
}

// ------------------------------------------------------------------ « À négocier » (PR 3a, 03/12/2026) : l'ÉTAT d'une négociation sur la carte
/** Les couleurs : accord = vert (comme « Hausse acceptée »), sans nouveau prix = orange (comme « À négocier »), En discussion = bleu (classe commune des Achats), décision remplacée = gris. */
export const CLASSES_RESULTAT = Object.freeze({ accord: 'ta-hausse-acceptee', refusee: 'ta-hausse-negocier', en_discussion: 'ct-pastille-discussion', terminee: 'ta-hausse-terminee' });
/**
 * La pastille de l'état d'une négociation (ligne de l'écran : v_negociations jointe à v_discussions) ; null quand la pastille de la décision suffit (« À négocier ») ou quand rien n'a été noté
 * (« terminée sans résultat »). `moi` : l'adresse de la personne connectée (« par toi »). Les cinq mots viennent de la base ; rien n'est recalculé ici.
 *  - En discussion : « En discussion · contacté par toi le 05/12 » ; résultat noté : « Négociation terminée · Négocié à 95,00 € / palette (…) · remboursé 50,00 € · par toi le 02/12 » ;
 *  - décision remplacée : « Négociation terminée · 99,00 € · fin le 30/11 » (gris).
 */
export function pastilleResultat(l, moi = '') {
  if (!l || l.etat_discussion === 'a_negocier' || l.terminee_sans_resultat) return null;
  const e = l.etat_discussion;
  if (e === 'terminee') {
    const fin = jjmm(l.fin_le);
    return { resultat: e, classe: CLASSES_RESULTAT[e], libelle: `Négociation terminée${Number.isFinite(l.prix_obtenu) ? ` · ${formater(l.prix_obtenu, 'prix')}` : ''}${fin ? ` · fin le ${fin}` : ''}` };
  }
  if (!CLASSES_RESULTAT[e]) return null;
  // Les mots et les montants sont ceux du bandeau d'une facture (pastilleEtat commune) ; la carte garde en plus la fin « · par toi le 02/12 » de l'accord et du refus (spec § 10).
  const libelle = libelleCarte(discussionDeNegociation(l), moi, '', { unite: l.unite_prix, prixAvant: l.prix_avant });
  const qui = l.saisi_par ? parQui(l.saisi_par, moi) : '';
  const quand = jjmm(l.saisi_le);
  const suite = e === 'en_discussion' ? '' : `${qui}${quand ? ` le ${quand}` : ''}`.trim();
  return { resultat: e, classe: CLASSES_RESULTAT[e], libelle: `${libelle}${suite ? ` · ${suite}` : ''}` };
}
/** Le bouton « Noter le résultat » de la carte : visible tant que la négociation attend un résultat (À négocier ou En discussion), état lu dans la base, pas recalculé ici. */
export const peutNoter = (l) => Boolean(l) && (l.etat_discussion === 'a_negocier' || l.etat_discussion === 'en_discussion');
export const TEXTE_NOTER = 'Noter le résultat';
