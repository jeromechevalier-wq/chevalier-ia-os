// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : LOGIQUE PURE de la zone de décision
// d'une carte (boutons « Accepter le nouveau prix », « Prévoir une négociation » ; pastilles d'état « Prix accepté », « À négocier » ; « Changer de fournisseur » retiré à la demande de Jérôme le 30/11/2026 : on gère des achats, pas des commandes). Aucun réseau, aucun écran : testée par node. L'écriture est dans hausses.js (seul fichier qui écrit).
// La règle (« en hausse », « à traiter ») est celle de la base (v_hausses_etat, migration 043) : ce fichier ne la recalcule pas, il dit quoi montrer.
import { formater } from './formats.js';
import { filtresParDefaut, dateJourFichier } from './filtrage.js';
import { moisAvant, periodeAchats } from '../achatscommun/periode.js';
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { prixEnvoye, memePrix, jourParis, jjmm, prenomDe, parQui } from '../achatscommun/qui-quand.js';

/** Les deux décisions proposées, dans l'ordre des boutons. « ⇄ Changer de fournisseur » est RETIRÉ à la demande de Jérôme (30/11/2026 : on gère des achats, pas des
 * commandes) : plus jamais proposé ; la base garde la valeur (aucune migration) et une ancienne décision de ce type se lit toujours (LIBELLES_DECISION, pastille, export). */
// C13 (Jérôme, 01/12/2026) : le bouton dit l'ACTION (« Accepter le nouveau prix », « Prévoir une négociation »), la pastille dit l'ÉTAT (« Prix accepté », « À négocier »).
export const BOUTONS_DECISION = Object.freeze([
  Object.freeze({ decision: 'acceptee', libelle: '✓ Accepter le nouveau prix' }),
  Object.freeze({ decision: 'a_negocier', libelle: '⚑ Prévoir une négociation' }),
]);
/** Libellés d'ÉTAT (pastille après décision) : les décisions proposées ET l'ancienne « changer_fournisseur » (jamais un trou si la base en a une). */
export const LIBELLES_DECISION = Object.freeze({ acceptee: '✓ Prix accepté', a_negocier: '☎ À négocier', changer_fournisseur: '⇄ Changer de fournisseur' });
/** Une couleur par décision (jetons du thème dans css/tableauachats.css) : Prix accepté vert (--succes), À négocier orange (--attention), Changer rouge (--retard). */
export const CLASSES_PASTILLE = Object.freeze({ acceptee: 'ta-hausse-acceptee', a_negocier: 'ta-hausse-negocier', changer_fournisseur: 'ta-hausse-changer' });
export const TEXTE_RETIRE_FILTRES = 'Retire les filtres pour décider';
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

const prix = (v, unite) => `${formater(v, 'prix')}${unite ? ` / ${unite}` : ''}`;
/**
 * La phrase au-dessus des boutons quand une décision existe mais que l'article est de nouveau « à traiter » : le prix a remonté (dessin validé), sinon le
 * rapprochement a changé (autre référence ou autre coefficient), sinon la décision parle d'un prix sorti de la période de l'espace. Avant elles (partie 2) : le dernier prix
 * dépasse le prix NÉGOCIÉ (« Le dernier prix (100,00 € / palette) dépasse le prix négocié le 02/12 (95,00 €) »).
 */
export function phraseRetour(hausse, unite = '', negociation = null) {
  if (!hausse || !hausse.decision || !hausse.a_traiter) return null;
  // Partie 2 (règle unique du 02/12/2026) : le prix NÉGOCIÉ est le prix de référence ; un dernier prix au-dessus (au centime, comme la base) fait revenir l'article « à traiter ».
  // `negociation` : la ligne de v_negociations de la décision en cours (facultative).
  // Correction C3 (02/12/2026) : les MÊMES conditions que la base (v_hausses_etat, 051) : le dernier achat est daté APRÈS le jour (Paris) du résultat, et le
  // rapprochement d'aujourd'hui est celui de la décision (même article de référence, même coefficient). Sinon cette phrase serait fausse (un vieux prix d'avant la
  // négociation, ou des unités qui ne se comparent plus) : on laisse la raison existante (prix remonté, rapprochement changé, prix sorti de la période).
  const jourResultat = negociation ? jourParis(negociation.saisi_le) : '';
  const memeRapprochement = (hausse.article_reference_id ?? null) === (hausse.reference_decision ?? null) && (hausse.coefficient ?? null) === (hausse.coefficient_decision ?? null);
  if (negociation && negociation.etat === 'negociee' && Number.isFinite(negociation.prix_obtenu) && Number.isFinite(hausse.prix_dernier)
    && jourResultat && typeof hausse.date_dernier === 'string' && hausse.date_dernier.slice(0, 10) > jourResultat && memeRapprochement
    && arrondi(hausse.prix_dernier, 2) > arrondi(negociation.prix_obtenu, 2)) {
    const le = jjmm(negociation.saisi_le);
    return `Le dernier prix (${prix(hausse.prix_dernier, unite)}) dépasse le prix négocié${le ? ` le ${le}` : ''} (${formater(negociation.prix_obtenu, 'prix')})`;
  }
  const quand = jjmm(hausse.decide_le);
  if (Number.isFinite(hausse.prix_dernier) && Number.isFinite(hausse.prix_decision) && arrondi(hausse.prix_dernier, 6) > arrondi(hausse.prix_decision, 6)) {
    return `Le prix a remonté depuis la décision du ${quand} (${formater(hausse.prix_decision, 'prix')} → ${prix(hausse.prix_dernier, unite)})`;
  }
  if (hausse.article_reference_id !== hausse.reference_decision || hausse.coefficient !== hausse.coefficient_decision) {
    return `Le rapprochement de l’article a changé depuis la décision du ${quand} : le prix comparé n’est plus le même`;
  }
  return `La décision du ${quand} portait sur un prix sorti de la période`;
}

/**
 * Ce que montre la zone d'une carte. `hausse` : la ligne de v_hausses_etat de l'article (ou rien) ; `carte` : les chiffres de la carte (date et prix du dernier achat) ;
 * `ouvert` : la personne a cliqué « changer » sur la pastille. Rend :
 *  - { genre: 'rien' } : pas de ligne dans la base, ou pas en hausse ;
 *  - { genre: 'pastille', pastille } : décision en cours, rien à revoir ;
 *  - { genre: 'filtres', phrase } : il faudrait décider, mais un filtre ou un écart entre la carte et la base l'empêche (« Retire les filtres pour décider ») ;
 *  - { genre: 'boutons', phrase, actuelle } : les trois boutons (actuelle : la décision en cours quand on change d'avis).
 */
export function etatZone({ hausse, carte, filtres, moi = '', ouvert = false, t = undefined, negociation = null } = {}) {
  if (!hausse || hausse.en_hausse !== true) return { genre: 'rien' };
  const pastille = hausse.decision && Object.hasOwn(LIBELLES_DECISION, hausse.decision)
    ? { decision: hausse.decision, libelle: LIBELLES_DECISION[hausse.decision], classe: CLASSES_PASTILLE[hausse.decision], qui: parQui(hausse.decide_par, moi), quand: jjmm(hausse.decide_le) }
    : null;
  if (!hausse.a_traiter && pastille && !ouvert) return { genre: 'pastille', pastille };
  const phrase = phraseRetour(hausse, carte?.unite ?? '', negociation);
  // La carte et la base doivent voir les MÊMES deux bouts (premier et dernier prix) : sinon la carte pourrait montrer une baisse sous des boutons de hausse.
  const pret = !filtresBloquent(filtres, t) && carte && carte.date_dernier === hausse.date_dernier && memePrix(carte.prix_dernier, hausse.prix_dernier)
    && carte.date_premier === hausse.date_premier && memePrix(carte.prix_premier, hausse.prix_premier);
  if (!pret) return { genre: 'filtres', phrase, pastille: hausse.a_traiter ? null : pastille };
  return { genre: 'boutons', phrase, actuelle: hausse.a_traiter ? null : hausse.decision };
}

/** Texte de la pastille : « ☎ À négocier · par toi le 30/11 » (le lien « changer » est ajouté par l'écran). */
export const textePastille = (p) => `${p.libelle} · ${p.qui}${p.quand ? ` le ${p.quand}` : ''}`;

/** Corps de l'action `decider_hausse` : l'article, le choix, et ce que la personne a VU (date et prix du dernier achat, lus dans la base). Jamais d'identité. */
export const corpsDecision = (hausse, decision) => ({
  article_fournisseur_id: hausse.article_fournisseur_id, decision, date_prix_dernier: hausse.date_dernier, prix_dernier: prixEnvoye(hausse.prix_dernier),
});

/** L'état de l'article après une décision réussie (sans relire la base) : décision en cours, plus « à traiter ». */
export const apresDecision = (hausse, decision, { moi = '', id = null, maintenant = new Date() } = {}) => ({
  ...hausse, a_traiter: false, decision, decision_id: id ?? hausse.decision_id ?? null, prix_decision: hausse.prix_dernier, date_prix_decision: hausse.date_dernier,
  reference_decision: hausse.article_reference_id, coefficient_decision: hausse.coefficient, decide_par: moi || hausse.decide_par, decide_le: maintenant.toISOString(),
});

/** « À négocier » (pastille de la barre, règle 4 du dessin) : les articles en hausse dont la décision en cours est « À négocier » et qui ne sont pas à revoir. */
export const aNegocier = (hausses) => new Set((hausses ?? []).filter((x) => x.en_hausse && !x.a_traiter && x.decision === 'a_negocier').map((x) => x.article_fournisseur_id));

/**
 * Plan C8 (dessin validé, point 1) : « À traiter » (pastille de la barre) : les articles de v_hausses_a_traiter (en hausse, sans décision à jour, Poids € A : le MÊME
 * nombre que le compteur du menu), moins ceux décidés depuis la lecture (leur ligne de v_hausses_etat n'est plus « à traiter »). `ids` : null si la vue est illisible.
 */
export function aTraiter(ids, hausses) {
  if (!ids) return new Set();
  const etats = new Map((hausses ?? []).map((x) => [x.article_fournisseur_id, x]));
  return new Set([...ids].filter((id) => etats.get(id)?.a_traiter !== false));
}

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
  const qui = lettre || (memeFournisseur ? `ton autre article chez ${c.fournisseur_moins_cher}` : c.fournisseur_moins_cher || 'un autre article du groupe');
  const vieux = c.date_moins_cher && c.date_moins_cher < moisAvant(jour, 1);
  const quand = vieux ? ` le ${formater(c.date_moins_cher, 'date')}` : '';
  const debut = `Aujourd’hui ${formater(pct, 'pourcent0')} plus cher que ${qui} (${formater(c.prix_dernier, 'prix')} contre ${formater(c.prix_moins_cher, 'prix')}${quand}).`;
  if (premiereSeule) return debut;
  const montant = arrondiSurcout(c.surcout_an);
  return montant > 0 ? `${debut} Surcoût sur un an au même volume : ≈ ${formater(montant, 'euros0')}` : debut;
}

// ------------------------------------------------------------------ Négociation des hausses (048, PR B1, 01/12/2026) : le RÉSULTAT d'une négociation sur la carte
/** Les couleurs : Négocié = vert (comme « Prix accepté »), Refusé = orange (comme « À négocier »), Terminé = gris (bordure forte du thème, validé en v3b). */
export const CLASSES_RESULTAT = Object.freeze({ negociee: 'ta-hausse-acceptee', refusee: 'ta-hausse-negocier', terminee: 'ta-hausse-terminee' });
/**
 * La pastille du résultat d'une négociation (ligne de v_negociations) ; null quand il n'y a pas de résultat à montrer : « À négocier » (la pastille de la décision suffit)
 * ou « terminée sans résultat » (rien n'a été noté). `moi` : l'adresse de la personne connectée (« par toi »).
 *  - Négociée : « 🤝 Négocié à 95,00 € · par toi le 02/12 » ;
 *  - Refusée : « ✗ Refusé · le prix reste à 105,00 € · par toi le 02/12 » ;
 *  - Terminée : « Terminé · 99,00 € · fin le 30/11 » (gris).
 */
export function pastilleResultat(l, moi = '') {
  if (!l || l.etat === 'a_negocier' || l.terminee_sans_resultat) return null;
  const qui = l.saisi_par ? parQui(l.saisi_par, moi) : '';
  const quand = jjmm(l.saisi_le);
  const suite = `${qui}${quand ? ` le ${quand}` : ''}`.trim();
  if (l.etat === 'negociee') return { resultat: 'negociee', classe: CLASSES_RESULTAT.negociee, libelle: `🤝 Négocié${Number.isFinite(l.prix_obtenu) ? ` à ${formater(l.prix_obtenu, 'prix')}` : ''}${suite ? ` · ${suite}` : ''}` };
  if (l.etat === 'refusee') return { resultat: 'refusee', classe: CLASSES_RESULTAT.refusee, libelle: `✗ Refusé${Number.isFinite(l.prix_avant) ? ` · le prix reste à ${formater(l.prix_avant, 'prix')}` : ''}${suite ? ` · ${suite}` : ''}` };
  if (l.etat === 'terminee') {
    const fin = jjmm(l.fin_le);
    return { resultat: 'terminee', classe: CLASSES_RESULTAT.terminee, libelle: `Terminé${Number.isFinite(l.prix_obtenu) ? ` · ${formater(l.prix_obtenu, 'prix')}` : ''}${fin ? ` · fin le ${fin}` : ''}` };
  }
  return null;
}
/** Le bouton « Noter le résultat de la négociation » de la carte : visible quand la décision en cours est « À négocier » ET que la base dit « à négocier » (état lu dans v_negociations, pas recalculé ici). */
export const peutNoter = (l) => Boolean(l) && l.etat === 'a_negocier';
export const TEXTE_NOTER = 'Noter le résultat de la négociation';
