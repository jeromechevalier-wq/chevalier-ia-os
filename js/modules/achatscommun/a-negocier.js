// Code partagé des modules Achats (« À négocier », une seule notion, PR 2 : l'écran d'une facture, 03/12/2026, spec « À négocier » v2 validée par le propriétaire) :
// la LOGIQUE PURE du bandeau « plus cher que le prix de référence » d'une facture et de la fenêtre « Résultat ». Aucun réseau, aucun écran : testée par node
// (tests/achatscommun-a-negocier.test.js). Aucune règle métier n'est recalculée ici : l'état d'une négociation vient de la vue v_discussions, le dépassement de la vue
// v_lignes_prix_reference ; ce fichier range et met en mots. La fenêtre « Résultat » est COMMUNE (elle sert aussi à la table des négociations, PR 3).
import { formater, nombre } from './formats-prix.js';
import { jjmm, parQui, jourParis } from './qui-quand.js';
import { dateCourte } from './cout-hausses-mots.js';
import { alarmesParArticle, nomArticle, articleAvecReference, numeroFacture, quantiteUnite, articleUnite, depassementsParLigne, enDepassement } from './contestations.js';
import { ETATS_DISCUSSION, LIBELLES_ETAT_DISCUSSION, NEGOCIATION_TERMINEE } from './negociations.js';
import { arrondiSurcout } from './ecarts.js';
import { libelleUniteAchat } from './unite-achat.js';

export { alarmesParArticle, nomArticle, articleAvecReference, numeroFacture, quantiteUnite, depassementsParLigne, enDepassement };

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const prix = (v) => formater(v, 'prix');
const signe = (v) => `+${prix(v)}`;
const arrondi2 = (n) => Math.round(n * 100) / 100;
const arrondi4 = (n) => Math.round(n * 10000) / 10000; // les prix unitaires se comparent à 4 décimales, comme dans la base

// ------------------------------------------------------------------ Les textes fixes (les seuls mots que le client voit)
export const TEXTES = Object.freeze({
  titre: 'Plus cher que le prix de référence',
  titreConvenu: 'Au-dessus du prix convenu de',
  avoirDemande: 'Avoir demandé',
  controleEnCours: 'Contrôle du prix en cours…',
  controleImpossible: 'Le contrôle du prix de référence n’a pas pu être fait : recharge la page.',
  pasBloquee: 'La facture n’est pas bloquée : tu peux l’accepter ou la refuser comme d’habitude.',
  lettreUtilisee: 'Lettre utilisée :',
  accepterPrix: '✓ Accepter la hausse du prix',
  aNegocier: 'À négocier',
  noterResultat: 'Noter le résultat',
  changer: 'changer',
  ficheFournisseur: 'Fiche du fournisseur',
  negociationsFournisseur: 'Négociations de ce fournisseur →', // 20/12/2026 : le lien du bandeau mène là où l'on contacte et décide
  misDeCote: 'Mis de côté : tu contacteras le fournisseur depuis ses négociations.', // 20/12/2026 : « Contacter le fournisseur » vit dans l'écran Négociations du fournisseur (plus dans sa fiche)
  contacte: 'Fournisseur contacté : note le résultat quand il aura répondu.',
  refuseeAide: 'Terminé sans nouveau prix : le prix de référence reste celui d’avant.',
  clore: '✓ Clore la négociation', // clore est toujours explicite : le bouton principal dit le prix
  corrigerPrix: '✓ Corriger le prix', // la même fenêtre sur une négociation déjà terminée
  garderNote: 'Garder la note, on négocie encore',
  boutonCloreAuPrix: '✓ Accepter le prix et clore la négociation',
  resultatEnregistre: 'Résultat enregistré',
  noteEnregistree: 'Note enregistrée',
  titreResultat: 'Résultat de la négociation',
  questionPrix: 'À quel prix la négociation a-t-elle abouti ?',
  prixDecisionNonLu: 'Prix de la décision non lu : négociation ancienne.',
  etatLabel: 'État de la négociation',
  negociationsFacture: 'Négociations de cette facture',
});

/** Pourquoi l'état de la négociation d'un article ne peut pas être montré (« – » suivi d'un ⓘ) : une phrase vraie pour chaque cas, jamais une autre. */
export const RAISONS_ETAT = Object.freeze({
  pasInstalle: 'Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison. Tu peux quand même accepter le nouveau prix.',
  panne: 'Pas disponible pour l’instant : l’état de la négociation n’a pas pu être lu. Recharge la page pour réessayer.',
});
/** La ligne d'état sous le titre du bandeau : { type: 'rien' | 'chargement' | 'manque', texte } selon la lecture de v_discussions ('ok' | 'chargement' | 'absente' | 'panne'). */
export function ligneEtatNegociation(lecture) {
  if (lecture === 'chargement') return { type: 'chargement', texte: '…' };
  if (lecture === 'absente') return { type: 'manque', texte: RAISONS_ETAT.pasInstalle };
  if (lecture === 'panne') return { type: 'manque', texte: RAISONS_ETAT.panne };
  return { type: 'rien', texte: '' };
}

// ------------------------------------------------------------------ Une ligne de v_discussions, rendue sûre
const ETATS = ETATS_DISCUSSION;
export function enDiscussion(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    decision_id: texte(x.decision_id), article_fournisseur_id: texte(x.article_fournisseur_id), etat: ETATS.includes(x.etat) ? x.etat : 'a_negocier',
    decision_archivee_le: texte(x.decision_archivee_le), decide_par: texte(x.decide_par), decide_le: texte(x.decide_le), prix_decision: nombre(x.prix_decision),
    contacte_le: texte(x.contacte_le), contacte_par: texte(x.contacte_par), facture_origine_id: texte(x.facture_origine_id), facture_origine_numero: texte(x.facture_origine_numero),
    facture_origine_date: jourSeul(x.facture_origine_date), ligne_origine_id: texte(x.ligne_origine_id), prix_facture_origine: nombre(x.prix_facture_origine),
    quantite_origine: nombre(x.quantite_origine), ecart_demande: nombre(x.ecart_demande), prix_reference_garde: nombre(x.prix_reference_garde), resultat_id: texte(x.resultat_id),
    resultat: x.resultat === 'obtenu' || x.resultat === 'refuse' ? x.resultat : null, prix_obtenu: nombre(x.prix_obtenu), somme_remboursee: nombre(x.somme_remboursee),
    note_suivi: texte(x.note_suivi), note_suivi_le: texte(x.note_suivi_le), note_suivi_par: texte(x.note_suivi_par),
  };
}
/** La négociation EN COURS d'un article (la dernière : non remplacée). Les lignes « terminée » (remplacées) ne comptent pas. */
export function discussionEnCours(discussions, articleId) {
  return (discussions ?? []).find((d) => d && d.article_fournisseur_id === articleId && !d.decision_archivee_le && d.etat !== 'terminee') ?? null;
}

/**
 * La note de suivi À MONTRER d'une négociation (053) : la note écrite sans résultat, tant qu'aucun résultat n'est noté. Dès qu'un résultat existe (accord, refus, y compris une ligne remplacée qui en garde un),
 * seule la note du résultat se montre (pas de doublon). `x` : une ligne d'enDiscussion, ou une ligne de la table (qui porte `discussion`, `resultat_id`, `resultat`). Rend le texte, ou null.
 */
export function noteSuiviVisible(x) {
  if (!x) return null;
  const note = texte(x.note_suivi ?? x.discussion?.note_suivi);
  if (!note) return null;
  if (x.resultat_id || x.resultat || x.discussion?.resultat_id || x.discussion?.resultat || x.etat === 'accord' || x.etat === 'refusee' || x.etat_discussion === 'accord' || x.etat_discussion === 'refusee') return null;
  return note;
}

// ------------------------------------------------------------------ Le bandeau d'un article
/**
 * Les bandeaux d'une facture, un par article, dans l'ordre de la facture. Chaque bandeau : { cle, genre, variante, alarme, discussion } :
 *  - genre 'rouge' : aucune négociation en cours, ou un accord noté et la facture sonne encore (la pastille de l'accord reste visible) : « Accepter la hausse du prix » ET « À négocier » ;
 *  - genre 'orange' : variante 'ici' (à négocier ou en discussion, née de CETTE facture), 'ailleurs' (déjà dans la table depuis une autre facture, ou sans facture : pas de second « À négocier »),
 *    'refus' (le fournisseur a refusé : « Accepter la hausse du prix » et « À négocier » restent proposés).
 * `factureId` : la facture de la page. `discussions` : lignes de enDiscussion (peut être vide).
 */
export function bandeauxFacture(depassements, discussions, factureId) {
  return alarmesParArticle(depassements).map((a) => {
    const d = discussionEnCours(discussions, a.article_fournisseur_id);
    const cle = a.article_fournisseur_id;
    // `accordIci` : un accord né de CETTE facture alors qu'elle sonne encore.
    if (!d || d.etat === 'accord') return { cle, genre: 'rouge', variante: null, alarme: a, discussion: d, accordIci: Boolean(d && d.facture_origine_id && d.facture_origine_id === factureId) };
    if (d.etat === 'refusee') return { cle, genre: 'orange', variante: 'refus', alarme: a, discussion: d };
    return { cle, genre: 'orange', variante: d.facture_origine_id && d.facture_origine_id === factureId ? 'ici' : 'ailleurs', alarme: a, discussion: d };
  });
}
/**
 * Les PETITS bandeaux d'une facture qui ne sonne plus pour un article : la négociation née de cette facture (la dernière de l'article) reste visible avec sa pastille.
 * `discussionsFacture` : lignes de enDiscussion nées de cette facture ; `alarmes` : les bandeaux rouges/orange déjà montrés (leurs articles sont écartés) ; `negociations` : lignes de
 * v_negociations (même decision_id : désignation, fournisseur, unité). Rend [{ cle, discussion, article }] ; `article` vaut null si la ligne de v_negociations manque.
 */
export function petitsBandeaux(discussionsFacture, alarmes, negociations) {
  const pris = new Set((alarmes ?? []).map((b) => b.cle));
  const parArticle = new Map();
  for (const d of discussionsFacture ?? []) if (d?.article_fournisseur_id && !pris.has(d.article_fournisseur_id)) parArticle.set(d.article_fournisseur_id, d);
  const lignes = new Map((negociations ?? []).filter(Boolean).map((n) => [String(n.decision_id), n]));
  return [...parArticle.values()].map((d) => ({ cle: d.article_fournisseur_id, discussion: d, article: lignes.get(String(d.decision_id)) ?? null }));
}
/** « À négocier » : sans négociation ouverte. Après une négociation TERMINÉE (accord ou refus, née de cette facture ou non), il en crée une NOUVELLE (étape 3c, 23/12/2026). */
export const peutMettreANegocier = (b) => b.genre === 'rouge' || b.variante === 'refus';
export const peutNoterResultat = (b) => b.genre === 'orange' && b.variante !== 'refus';
export const peutChanger = (b) => Boolean(b.discussion) && (b.discussion.etat === 'accord' || b.discussion.etat === 'refusee');
/** Accepter le prix clôt une négociation ouverte. */
export const negociationEnCoursOuverte = (d) => Boolean(d) && (d.etat === 'a_negocier' || d.etat === 'en_discussion');
/** Un résultat est noté : la fenêtre « Ouvrir la négociation » dit que l'ancienne reste dans l'historique. */
export const discussionTerminee = (d) => Boolean(d) && (d.etat === 'accord' || d.etat === 'refusee');
/** Base sans la migration 163 : la même facture rendrait la négociation terminée, sans rien ouvrir (052). */
export const sansNouvelleNegociation = (d, factureId) => discussionTerminee(d) && Boolean(d.facture_origine_id) && d.facture_origine_id === factureId;
/** « La facture n’est pas bloquée… » ne se dit que sur une facture encore « à valider ». */
export const direPasBloquee = (statut) => statut === 'a_valider';

/** Le fournisseur tel qu'on l'écrit dans une phrase : sa lettre si elle est connue, sinon son nom entier. */
export const fournisseurCourt = (x, lettre) => (lettre || x?.fournisseur || 'ce fournisseur');

// ------------------------------------------------------------------ Au-dessus d'un prix CONVENU (étape 8 des hausses, dessin validé le 21/12/2026)
/** Le prix de référence vient d'une négociation réussie et aucune négociation n'est ouverte : le bandeau prend la forme « Au-dessus du prix convenu ». Genre « accepte » : l’ancienne forme. */
export const estConvenuDepasse = (b) => b?.genre === 'rouge' && b.alarme?.genre === 'negocie';
/** « Au-dessus du prix convenu de 100,00 € : 40,00 € » ; plusieurs lignes à des prix différents : « jusqu’à 40,00 € ». `avecNom` : le nom de l'article à la suite (le bandeau n'est pas sous sa ligne). */
export const titreConvenu = (a, { avecNom = false } = {}) => `${TEXTES.titreConvenu} ${prix(a.prix_reference)} : ${a.nbLignes > 1 && !a.memePrix ? 'jusqu’à ' : ''}${prix(a.ecart_unitaire)}${avecNom ? ` · ${articleAvecReference(a)}` : ''}`;
/** La bulle : « Prix convenu le 03/09/26 après négociation. Soit 400,00 € de plus sur cette facture (10 unités). » ; la date de fin d'un accord, quand il y en a une, est dite à la suite. */
export function bulleConvenu(a) {
  const quantite = a.quantite > 0 ? ` (${quantiteUnite(a.quantite, libelleUniteAchat(a.unite_prix) || 'unité')})` : '';
  return [`Prix convenu${a.fixe_le ? ` le ${dateCourte(a.fixe_le)}` : ''} après négociation.`, `Soit ${prix(a.ecart_montant)} de plus sur cette facture${quantite}.`,
    a.date_fin ? `Accord valable jusqu’au ${dateCourte(a.date_fin)}.` : null].filter(Boolean).join(' ');
}

// ------------------------------------------------------------------ Les phrases du bandeau
export const titreAlarme = (a) => `${TEXTES.titre} · ${articleAvecReference(a)}`;
/** « Le prix de référence est de 95,00 € chez A (fixé par toi le 02/12). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture. » */
export function phraseAlarme(a, { lettre = '', moi = '' } = {}) {
  const qui = a.fixe_par ? parQui(a.fixe_par, moi) : '';
  const fixe = qui || a.fixe_le ? `fixé ${[qui, a.fixe_le ? `le ${jjmm(a.fixe_le)}` : ''].filter(Boolean).join(' ')}` : '';
  const fin = a.date_fin ? `valable jusqu’au ${formater(a.date_fin, 'date')}` : '';
  const entre = [fixe, fin].filter(Boolean);
  const debut = `Le prix de référence est de ${prix(a.prix_reference)} chez ${fournisseurCourt(a, lettre)}${entre.length ? ` (${entre.join(', ')})` : ''}.`;
  const plusieurs = a.nbLignes > 1;
  const jusqua = plusieurs && !a.memePrix ? 'jusqu’à ' : '';
  const compte = `${jusqua}${prix(a.prix_facture)}${plusieurs ? ` sur ${a.nbLignes} lignes` : ''}`;
  const ecart = `${jusqua}${signe(a.ecart_unitaire)} par ${libelleUniteAchat(a.unite_prix) || 'unité'}`;
  return `${debut} Cette facture compte ${compte} : ${ecart}, ${signe(a.ecart_montant)} sur la facture.`;
}
/** La phrase du bandeau orange : « Ciment CEM II 35 kg : prix de référence 95,00 € chez A, facturé 100,00 € · +50,00 € sur cette facture. » */
export const phraseSuivie = (a, { lettre = '' } = {}) => `${nomArticle(a)} : prix de référence ${prix(a.prix_reference)} chez ${fournisseurCourt(a, lettre)}, facturé ${a.nbLignes > 1 && !a.memePrix ? 'jusqu’à ' : ''}${prix(a.prix_facture)} · ${signe(a.ecart_montant)} sur cette facture.`;

/**
 * Ce qu'a donné une négociation terminée, en une phrase (les mêmes mots sur la fiche, la carte et le bandeau d'une facture). `prixAvant` : le dernier prix au moment de la décision.
 * Prix plus bas : « Négocié à 3,90 € / kg (−0,44 € par kg, environ 880 € sur un an) » (le montant annuel vient de la base, jamais recalculé ici) ; sinon « Prix retenu : … ».
 * Rend { texte, baisse, manque } : `manque` vrai quand aucun prix ne peut être dit (ancien refus sans prix de décision).
 */
export function phraseResultat({ resultat, prixObtenu = null, prixAvant = null, unite = '', economiesAn = null } = {}) {
  const obtenu = nombre(prixObtenu), avant = nombre(prixAvant), annuel = nombre(economiesAn);
  const u = texte(unite)?.trim() ?? '';
  const retenu = resultat === 'obtenu' ? obtenu : avant;
  if (retenu === null) return { texte: 'Prix retenu : –', baisse: false, manque: true };
  const montant = `${prix(retenu)}${u ? ` / ${u}` : ''}`;
  if (resultat !== 'obtenu' || avant === null || !(arrondi4(retenu) < arrondi4(avant))) return { texte: `Prix retenu : ${montant}`, baisse: false, manque: false };
  const an = annuel !== null && annuel > 0 && arrondiSurcout(annuel) > 0 ? `, environ ${formater(arrondiSurcout(annuel), 'euros0')} sur un an` : '';
  return { texte: `Négocié à ${montant} (−${prix(arrondi4(avant - retenu))} par ${u || 'unité'}${an})`, baisse: true, manque: false };
}

const suite = (par, le, moi) => { const q = par ? parQui(par, moi) : ''; const d = jjmm(le); return `${q}${d ? ` le ${d}` : ''}`.trim(); };
/**
 * La pastille de l'état d'une négociation : { etat, classe, libelle, detail }. La pastille ne dit que le statut (« À négocier », « En négociation », « Terminé ») pour les trois fins ;
 * pour À négocier elle garde « · par toi le 04/12 ». `detail` (écrit à côté de la pastille, jamais dedans quand la négociation est ouverte ou finie) : « contacté par toi le 05/12 »,
 * « Négocié à 97,00 € (−3,00 € par unité) · remboursé 50,00 € · depuis la facture n° FA-0987 ». `moi` : l'adresse de la personne connectée.
 * `options` : { unite, economiesAn, prixAvant } quand la page les connaît.
 */
export function pastilleEtat(d, moi = '', factureId = '', { unite = '', economiesAn = null, prixAvant = null } = {}) {
  // Un résultat né d'une AUTRE facture le dit : « depuis la facture n° FA-0987 » (factureId = la facture de la page ; vide : rien n'est ajouté).
  const depuis = factureId && d.facture_origine_id && d.facture_origine_id !== factureId ? `depuis la facture n° ${numeroFacture(d.facture_origine_numero)}` : '';
  const phrase = () => phraseResultat({ resultat: d.etat === 'accord' ? 'obtenu' : 'refuse', prixObtenu: d.prix_obtenu, prixAvant: prixAvant ?? d.prix_decision, unite, economiesAn }).texte;
  const joindre = (...t) => t.filter(Boolean).join(' · ');
  const fini = (detail) => ({ etat: d.etat, classe: 'acceptee', libelle: NEGOCIATION_TERMINEE, detail });
  if (d.etat === 'accord') return fini(joindre(phrase(), d.somme_remboursee ? `remboursé ${prix(d.somme_remboursee)}` : '', depuis));
  if (d.etat === 'refusee') return fini(joindre(phrase(), depuis));
  if (d.etat === 'terminee') return fini('');
  if (d.etat === 'en_discussion') { const s = suite(d.contacte_par, d.contacte_le, moi); return { etat: d.etat, classe: 'discussion', libelle: LIBELLES_ETAT_DISCUSSION.en_discussion, detail: s ? `contacté ${s}` : '' }; }
  const s = suite(d.decide_par, d.decide_le, moi);
  return { etat: 'a_negocier', classe: 'negocier', libelle: `À négocier${s ? ` · ${s}` : ''}`, detail: '' };
}
/** F3 : « Déjà à négocier depuis la facture n° FA-0987 du 01/12 » ; « En négociation depuis le 05/12 » ; sans facture d'origine : « Déjà à négocier depuis le 01/12 ». */
export function phraseDeja(d) {
  const origine = d.facture_origine_numero || d.facture_origine_date ? `la facture n° ${numeroFacture(d.facture_origine_numero)}${d.facture_origine_date ? ` du ${jjmm(d.facture_origine_date)}` : ''}` : '';
  if (d.etat === 'en_discussion') {
    const depuis = jjmm(d.contacte_le);
    return `En négociation depuis ${depuis ? `le ${depuis}` : 'peu'}${origine ? ` (négociation ouverte avec ${origine})` : ''}.`;
  }
  const depuis = origine || (jjmm(d.decide_le) ? `le ${jjmm(d.decide_le)}` : '');
  return `Déjà à négocier${depuis ? ` depuis ${depuis}` : ''}.`;
}

// ------------------------------------------------------------------ Le prix en rouge dans « Les lignes »
/**
 * La mention sous le prix unitaire d'une ligne au-dessus du prix de référence : « réf. 95,00 € ». Quand le prix unitaire affiché n'est pas le prix comparé (remise, ou prix ramené
 * à l'unité du groupe) : « net 100,00 € · réf. 95,00 € », avec l'unité du prix si ce n'est pas celle de la ligne. `ligne` : { prix_unitaire_ht, unite }.
 */
export function mentionLigne(d, ligne = {}) {
  const affiche = nombre(ligne.prix_unitaire_ht);
  const meme = affiche !== null && d.prix_facture !== null && arrondi2(affiche) === arrondi2(d.prix_facture);
  if (meme) return `réf. ${prix(d.prix_reference)}`;
  const autreUnite = d.unite_prix && String(d.unite_prix).trim().toLowerCase() !== String(ligne.unite ?? '').trim().toLowerCase() ? ` / ${libelleUniteAchat(d.unite_prix)}` : '';
  return `net ${prix(d.prix_facture)}${autreUnite} · réf. ${prix(d.prix_reference)}${autreUnite}`;
}

// ------------------------------------------------------------------ « Accepter la hausse du prix » et « À négocier » : les corps et les messages
export const TITRE_ACCEPTER_PRIX = 'Accepter la hausse du prix';
export const confirmationAccepter = (a) => `${prix(a.prix_facture)} devient le prix de référence de cet article, à la place de ${prix(a.prix_reference)}. Tu seras prévenu si une facture le dépasse.`;
// Clore une négociation est toujours explicite : accepter le prix se confirme en le disant. (Une négociation terminée n'est jamais remplacée : la fenêtre « Ouvrir la négociation » le dit.)
export const PHRASE_CLOTURE = 'La négociation sera close, sans retour possible.';
export const TITRE_CLORE = 'Accepter le prix et clore la négociation';
/**
 * « À négocier » remplace-t-il une négociation terminée (accord ou refus) ? Seulement quand l'article est à revoir : sinon la base ne fait rien (060, double clic).
 * (Déplacée de tableauachats/hausses-logique.js : la carte de Prix en hausse et la fiche du fournisseur suivent la même règle.)
 */
export const remplaceNegociation = (hausse, neg = null) => hausse?.decision === 'a_negocier' && hausse.a_traiter === true
  && (!neg || neg.etat_discussion === 'accord' || neg.etat_discussion === 'refusee');
export const messagePrixAccepte =(a) => `Nouveau prix de référence : ${prix(a.prix_facture)}`;
export const MESSAGE_A_NEGOCIER = 'Article fournisseur mis à négocier';
export const MESSAGE_DEJA_A_NEGOCIER = 'Cet article est déjà dans les négociations.';
/**
 * Étape 3c (ON-13) : le prix convenu que le bandeau montre, { prix, le, plafond }, à proposer dans la fenêtre « Ouvrir la négociation » ; null si le prix de référence n'est pas négocié, ou si le
 * bandeau compte dans une autre unité que la facture (article rapproché : la quantité du bandeau n'est alors plus celle de la ligne). `lignes` : les lignes de la facture ; ligne introuvable : null.
 */
export function prixConvenuDuBandeau(a, lignes) {
  if (a?.genre !== 'negocie' || !(a.prix_reference > 0) || !(a.prix_facture > 0)) return null;
  const q = nombre((lignes ?? []).find((l) => String(l.id) === String(a.ligne.ligne_id))?.quantite), vue = a.ligne.quantite_facturee;
  if (!(q > 0) || !(vue > 0) || Math.abs(q - vue) > q * 1e-6) return null;
  return { prix: arrondi4(a.prix_reference), le: a.fixe_le ?? null, plafond: arrondi4(a.prix_facture) };
}
/** Corps de `mettre_a_negocier_ligne` et `accepter_prix_ligne` : la ligne la plus chère de l'article et SON prix, lus dans la base (jamais d'identité). */
export const corpsLigne = (a) => ({ ligne_id: a.ligne.ligne_id, prix_facture: Math.round(a.ligne.prix_facture * 10000) / 10000 });

// ------------------------------------------------------------------ La fenêtre « Résultat » (spec § 8, une seule pour tout)
/** Un nombre saisi à la française (« 97,50 », « 1 200 € ») : null si vide, NaN si illisible. */
export function lireSaisie(v) {
  const s = String(v ?? '').trim().replace(/[\s  €]/g, '').replace(',', '.');
  if (s === '') return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}
/** Un prix dans une case de saisie : 2 décimales, jusqu'à 4 quand le prix en a plus (jamais arrondi à « 0,00 »). */
export const francais = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '' : n.toFixed(4).replace(/(\.\d\d\d*?)0+$/, '$1').replace('.', ','));
/**
 * Le contexte de la fenêtre pour une négociation `d` (enDiscussion) et, si on l'a, son alarme `a` (unité, écart, noms). Rend :
 * { unite, ecart, dernierPrix, prixPropose, avecFacture, entete, resultatEnCours }.
 * Prix proposé (décision du 06/12/2026) : le prix actuel, c'est-à-dire le dernier prix payé (`dernierPaye`, lu à l'ouverture) ; sans lui le prix du jour de la décision ; jamais le prix de référence. En correction, la fenêtre reprend le prix déjà noté.
 */
export function contexteResultat(d, a = null, factureId = '', details = null, dernierPaye = null) {
  const dernierPrix = dernierPaye ?? d.prix_decision ?? null;
  // « ici » : la négociation est née de la facture de la page (la somme se rembourse « sur cette facture ») ; sinon l'écart rappelé est celui de la facture d'origine, nommée en clair.
  const avecFacture = Boolean(d.facture_origine_id) && d.facture_origine_id === factureId;
  const ecart = d.ecart_demande ?? (avecFacture ? a?.ecart_montant ?? null : null);
  const nomOrigine = d.facture_origine_id ? `la facture n° ${numeroFacture(d.facture_origine_numero)}${d.facture_origine_date ? ` du ${jjmm(d.facture_origine_date)}` : ''}` : '';
  const origine = d.facture_origine_id ? `Facture ${numeroFacture(d.facture_origine_numero)}${d.facture_origine_date ? ` du ${jjmm(d.facture_origine_date)}` : ''}` : '';
  const rappel = ecart === null ? '' : `${avecFacture ? 'Écart sur la facture' : nomOrigine ? `Écart sur ${nomOrigine}` : 'Écart demandé'} : +${prix(ecart)}`;
  return {
    // Note seule : possible tant que la ligne est « À négocier » ou « En discussion » (la porte refuse dès qu'un résultat existe). `noteSuivi` pré-remplit la case « Note » d'une ligne sans résultat.
    noteSeule: d.etat === 'a_negocier' || d.etat === 'en_discussion', noteSuivi: noteSuiviVisible(d) ?? '',
    unite: libelleUniteAchat(a?.unite_prix) || 'unité', ecart, rappel, dernierPrix, prixPropose: francais(d.etat === 'accord' && d.prix_obtenu !== null ? d.prix_obtenu : dernierPrix), avecFacture,
    entete: [origine, a ? articleAvecReference(a) : '', a?.fournisseur ?? ''].filter(Boolean).join(' · '),
    resultatEnCours: d.etat === 'accord' || d.etat === 'refusee'
      ? { resultat: d.etat === 'accord' ? 'obtenu' : 'refuse', prix: francais(d.prix_obtenu), somme: francais(d.somme_remboursee), dateFin: jourSeul(details?.date_fin) ?? '', note: texte(details?.note) ?? '' } : null,
  };
}
export const libelleSomme = (avecFacture) => (avecFacture ? 'Somme remboursée sur cette facture (€ HT)' : 'Somme remboursée (€ HT)');
export const libellePrixConvenu = (unite) => `Prix convenu pour les prochaines factures (€ HT / ${unite})`;

export const MESSAGES_CHAMPS = Object.freeze({
  choix: 'Choisis le résultat, ou écris une note.',
  noteVide: 'Écris la note à enregistrer.',
  prixManquant: 'Indique le prix convenu (un nombre plus grand que 0).',
  prixIllisible: 'Ce prix n’est pas lisible : écris un nombre, par exemple 97,50.',
  prixNul: 'Le prix convenu doit être plus grand que 0.',
  sommeNegative: 'La somme remboursée ne peut pas être négative.',
  sommeIllisible: 'Cette somme n’est pas lisible : écris un nombre, par exemple 50,00, ou laisse la case vide.',
});
/** Aucun résultat choisi + une note écrite + une ligne qui n'a pas encore de résultat : la fenêtre enregistre la note seule. */
export const modeNoteSeule = (etat, contexte) => etat.resultat !== 'obtenu' && etat.resultat !== 'refuse' && String(etat.note ?? '').trim() !== '' && contexte?.noteSeule === true;
/**
 * Le contrôle de la fenêtre. `etat` : { resultat, prix, somme, dateFin } (textes saisis) ; `contexte` : de contexteResultat ; `aujourdhui` : « AAAA-MM-JJ » (jour de Paris).
 * Rend { erreurs: { choix?, prix?, somme? } (refus : rien n'est envoyé), avertissements: { prix?, somme?, date? } (jamais un refus : « Enregistrer » enregistre sans clic de plus) }.
 * Seuls refus : case illisible, prix nul ou négatif, somme négative. Une somme vide ou à 0 n'est pas un refus : la clé n'est simplement pas envoyée.
 */
export function controlerResultat(etat, contexte, aujourdhui = jourParis(new Date())) {
  const erreurs = {};
  const avertissements = {};
  if (etat.resultat !== 'obtenu' && etat.resultat !== 'refuse') {
    // Aucun résultat choisi : une note écrite sur une ligne « À négocier » ou « En discussion » s'enregistre seule (aucune erreur) ; sans note, ou sur une autre ligne, on le dit.
    if (modeNoteSeule(etat, contexte)) return { erreurs, avertissements };
    erreurs.choix = MESSAGES_CHAMPS.choix; return { erreurs, avertissements };
  }
  if (etat.resultat === 'refuse') return { erreurs, avertissements };
  const p = lireSaisie(etat.prix);
  if (p === null) erreurs.prix = MESSAGES_CHAMPS.prixManquant;
  else if (Number.isNaN(p)) erreurs.prix = MESSAGES_CHAMPS.prixIllisible;
  else if (p <= 0) erreurs.prix = MESSAGES_CHAMPS.prixNul;
  else if (contexte.dernierPrix !== null && arrondi4(p) > arrondi4(contexte.dernierPrix)) avertissements.prix = 'Attention, le prix que tu renseignes est plus haut que le dernier prix payé.';
  const s = lireSaisie(etat.somme);
  if (s !== null && Number.isNaN(s)) erreurs.somme = MESSAGES_CHAMPS.sommeIllisible;
  else if (s !== null && s < 0) erreurs.somme = MESSAGES_CHAMPS.sommeNegative;
  else if (s !== null && s > 0 && contexte.ecart !== null && arrondi2(s) > arrondi2(contexte.ecart)) avertissements.somme = `Attention, la somme remboursée est plus grande que l’écart (${prix(contexte.ecart)}).`;
  const f = jourSeul(etat.dateFin);
  if (f && aujourdhui && f < aujourdhui) avertissements.date = 'Attention, cette date est déjà passée.';
  return { erreurs, avertissements };
}
/**
 * Le corps de `noter_resultat_decision` (jamais d'identité). Refuse : ni prix, ni date de fin, ni somme. Accord : le prix ; la date de fin et la note si elles sont données ;
 * la somme SEULEMENT si elle est strictement positive (vide ou 0 : la clé n'existe pas, la porte refuserait 0).
 */
export function corpsResultat({ decisionId, resultat, prix: prixSaisi, somme, dateFin, note }) {
  const corps = { decision_id: decisionId, resultat };
  const n = String(note ?? '').trim();
  if (resultat === 'obtenu') {
    corps.prix_obtenu = Math.round(lireSaisie(prixSaisi) * 10000) / 10000;
    const f = jourSeul(dateFin);
    if (f) corps.date_fin = f;
    const s = lireSaisie(somme);
    if (s !== null && Number.isFinite(s) && arrondi2(s) > 0) corps.somme_remboursee = arrondi2(s);
  }
  if (n) corps.note = n;
  return corps;
}

/** Le corps de `noter_suivi_decision` (la note seule ; jamais d'identité). */
export const corpsSuivi = ({ decisionId, note }) => ({ decision_id: decisionId, note: String(note ?? '').trim() });

// ------------------------------------------------------------------ La fenêtre « Contacter le fournisseur » (PR 3a, 03/12/2026, dessin validé : table des négociations)
export const TEXTES_CONTACT = Object.freeze({
  titre: 'Contacter le fournisseur',
  bouton: 'Contacter le fournisseur',
  rienEnvoye: 'Rien n’est envoyé : copie le texte et envoie-le toi-même, ou sers-t’en pour l’appel.',
  libelleTexte: 'Texte à copier (tu peux le modifier)',
  copier: 'Copier le texte',
  copie: 'Texte copié',
  copieImpossible: 'La copie n’a pas marché : le texte est sélectionné, copie-le avec Ctrl+C.',
  annuler: 'Annuler',
  fait: '✓\u2002C’est fait, je l’ai contacté', // une vraie espace (demi-cadratin) après la coche : l'espace simple se voit à peine avec cette police
  messageFait: 'Fournisseur contacté : la ligne passe « En négociation »',
  sansFacture: 'Mis à négocier depuis Prix et hausses.',
  agenceSansFacture: 'Pas de facture d’origine : l’agence n’est pas connue.',
  agencePasChoisie: 'L’agence n’est pas encore choisie sur cette facture.',
  agenceIllisible: 'L’agence n’a pas pu être lue pour l’instant.',
  sansReference: 'Pas de prix de référence avant cette négociation.',
  ecartSansReference: 'Pas de prix de référence : l’écart ne peut pas être calculé.',
  prixInconnu: 'Le prix facturé n’est pas connu.',
  libellePremier: 'Premier prix', libelleDernier: 'Dernier prix', libelleHausse: 'Hausse',
});
/**
 * Retouche R7 (03/12/2026), UNE seule règle pour la table, la fenêtre « Contacter le fournisseur » et l'export : le prix de référence ACTUEL d'une ligne.
 * « Accord obtenu » avec un prix convenu : c'est le prix convenu (il est le prix de référence depuis l'accord) ; `avant` garde le prix de référence d'AVANT (v_discussions.prix_reference_garde), ou null.
 * Les autres états (À négocier, En discussion, Refusée, Terminée) : le prix de référence gardé, inchangé par la négociation. Rend { montant, avant } (montant null : pas de prix de référence).
 * Aucune vue ne donne le prix de référence actuel à l'écran (v_prix_reference n'est pas ouverte) : il est déduit ici de v_discussions (état accord : prix_obtenu, sinon prix_reference_garde).
 */
export function prixReferenceActuel(l) {
  const garde = nombre(l?.prix_reference_garde);
  const gardeOk = garde !== null && Number.isFinite(garde) ? garde : null;
  const etat = l?.etat_discussion ?? l?.etat;
  const obtenu = nombre(l?.discussion?.prix_obtenu ?? l?.prix_obtenu);
  // « Terminée » : la ligne est remplacée par une décision plus récente ; le prix gardé n'est plus le prix actuel (C2, relecture).
  if (etat === 'terminee') return { montant: null, avant: null };
  if (etat === 'accord' && obtenu !== null && Number.isFinite(obtenu)) return { montant: obtenu, avant: gardeOk };
  return { montant: gardeOk, avant: null };
}
const nombreOuNull = (v) => { const n = nombre(v); return n === null || !Number.isFinite(n) ? null : n; };
/**
 * Les deux bouts de la hausse (carte « Premier / Dernier / Variation ») quand ils servent le texte et les cases d'une ligne SANS facture d'origine : les deux prix et leurs dates connus et
 * différents (au centime). Sinon null : la fenêtre garde alors ses cases et sa phrase d'avant (« Le dernier prix de … est de … »).
 */
export function hausseUtilisable(hausse) {
  if (!hausse) return null;
  const premier = nombreOuNull(hausse.prix_premier), dernier = nombreOuNull(hausse.prix_dernier);
  if (premier === null || dernier === null || arrondi2(premier) === arrondi2(dernier) || !jourSeul(hausse.date_premier) || !jourSeul(hausse.date_dernier)) return null;
  const pct = nombreOuNull(hausse.variation_pct);
  return { premier, dernier, datePremier: hausse.date_premier, dateDernier: hausse.date_dernier, pct: pct !== null ? pct : Math.round(((dernier - premier) / premier) * 1000) / 10 };
}
const pourcentSigne = (v) => `${v > 0 ? '+' : ''}${formater(v, 'pourcent1')}`;
const euroHt = (v, unite) => `${prix(v)} HT ${articleUnite(unite)}`;
/** L'agence en une ligne : « Agence Nord · Ville-A » (nom et ville si on les a). Jamais de téléphone. */
export const texteAgence = (a) => [texte(a?.nom_agence)?.trim(), texte(a?.ville)?.trim()].filter(Boolean).join(' · ') || null;
/**
 * Les champs de la fenêtre, dans l'ordre du dessin. `l` : la ligne de la table (négociation + discussion jointes) ; `lettre` : la lettre du fournisseur ; `agence` : { texte, raison }.
 * Une donnée manquante : `valeur` null et `pourquoi` (l'écran écrit « – » suivi d'un ⓘ). Sans facture d'origine : « Prix facturé » montre le dernier prix payé.
 */
export function champsContact(l, { lettre = '', agence = { texte: null, raison: TEXTES_CONTACT.agenceSansFacture }, hausse = null } = {}) {
  const avecFacture = Boolean(l.facture_origine_id);
  const bouts = avecFacture ? null : hausseUtilisable(hausse);
  // Sans facture d'origine (ligne venue de « Prix et hausses »), avec la hausse lue : les cases « Agence », « Facture d'origine » et « Écart » (toutes « – ⓘ ») cèdent la place à « Premier prix »,
  // « Dernier prix » (chacun avec sa date) et « Hausse » ; « Prix de référence » reste seulement s'il existe ; « Prix facturé » (le même dernier prix) n'est pas répété.
  if (bouts) {
    const champs = [
      { cle: 'fournisseur', libelle: 'Fournisseur', valeur: lettre ? `${lettre} · ${l.fournisseur}` : l.fournisseur || null, pourquoi: 'Le nom du fournisseur n’a pas été lu.' },
      { cle: 'article', libelle: 'Article fournisseur', valeur: articleAvecReference(l) },
      { cle: 'premier-prix', libelle: TEXTES_CONTACT.libellePremier, valeur: `${euroHt(bouts.premier, l.unite_prix)} (${formater(bouts.datePremier, 'mois_annee')})`, pourquoi: '' },
      { cle: 'dernier-prix', libelle: TEXTES_CONTACT.libelleDernier, valeur: `${euroHt(bouts.dernier, l.unite_prix)} (${formater(bouts.dateDernier, 'mois_annee')})`, pourquoi: '', attention: true },
      { cle: 'hausse', libelle: TEXTES_CONTACT.libelleHausse, valeur: pourcentSigne(bouts.pct), pourquoi: '', attention: true },
    ];
    if (prixReferenceActuel(l).montant !== null) champs.push({ cle: 'prix-reference', libelle: 'Prix de référence', valeur: euroHt(prixReferenceActuel(l).montant, l.unite_prix), pourquoi: TEXTES_CONTACT.sansReference });
    return champs;
  }
  const facturé = avecFacture && l.prix_facture_origine !== null ? l.prix_facture_origine : l.prix_avant;
  return [
    { cle: 'fournisseur', libelle: 'Fournisseur', valeur: lettre ? `${lettre} · ${l.fournisseur}` : l.fournisseur || null, pourquoi: 'Le nom du fournisseur n’a pas été lu.' },
    { cle: 'agence', libelle: 'Agence', valeur: agence?.texte ?? null, pourquoi: agence?.raison ?? TEXTES_CONTACT.agenceIllisible },
    { cle: 'article', libelle: 'Article fournisseur', valeur: articleAvecReference(l) },
    { cle: 'facture', libelle: 'Facture d’origine', valeur: avecFacture ? factureDe(l) : null, pourquoi: TEXTES_CONTACT.sansFacture },
    { cle: 'prix-reference', libelle: 'Prix de référence', valeur: prixReferenceActuel(l).montant !== null ? euroHt(prixReferenceActuel(l).montant, l.unite_prix) : null, pourquoi: TEXTES_CONTACT.sansReference },
    { cle: 'prix-facture', libelle: 'Prix facturé', valeur: facturé !== null && facturé !== undefined ? euroHt(facturé, l.unite_prix) : null, pourquoi: TEXTES_CONTACT.prixInconnu, attention: true },
    { cle: 'ecart', libelle: 'Écart', valeur: texteEcartContact(l), pourquoi: TEXTES_CONTACT.ecartSansReference },
  ];
}
/** « FA-1042 du 01/12 » (ou « FA-1042 » sans date) d'une ligne de la table. */
export const factureDe = (l) => `${numeroFacture(l.facture_origine_numero)}${l.facture_origine_date ? ` du ${jjmm(l.facture_origine_date)}` : ''}`;
/** « +5,00 € × 10 palettes = +50,00 € HT » ; sans quantité : « +5,00 € par palette » ; sans prix de référence : null. */
export function texteEcartContact(l) {
  const facturé = l.facture_origine_id && l.prix_facture_origine !== null ? l.prix_facture_origine : l.prix_avant;
  if (facturé === null || facturé === undefined || l.prix_reference_garde === null) return null;
  const unitaire = arrondi2(facturé - l.prix_reference_garde);
  const u = libelleUniteAchat(l.unite_prix) || 'unité';
  if (l.facture_origine_id && l.quantite_origine !== null && l.ecart_demande !== null) return `${signe(unitaire)} × ${quantiteUnite(l.quantite_origine, l.unite_prix)} = ${signe(l.ecart_demande)} HT`;
  return `${signe(unitaire)} par ${u}`;
}
/**
 * Le texte tout prêt (dessin validé, modifiable ; rien n'est enregistré). Avec facture d'origine : « Votre facture FA-1042 du 01/12 compte le … à 100,00 € HT la palette. »
 * Sans facture (ligne venue de Prix et hausses) : « Le dernier prix de … est de … ». « Jusqu'ici, cet article nous était facturé … » seulement s'il y a un prix de référence gardé.
 * `entreprise` : le nom de l'entreprise lu dans les réglages de l'espace ; inconnu : rien après « Cordialement, ».
 */
export function texteContact(l, { entreprise = '', hausse = null } = {}) {
  const avecFacture = Boolean(l.facture_origine_id) && l.prix_facture_origine !== null;
  const nom = l.designation ?? nomArticle(l);
  const lignes = ['Bonjour,'];
  if (avecFacture) lignes.push(`Votre facture ${numeroFacture(l.facture_origine_numero)}${l.facture_origine_date ? ` du ${jjmm(l.facture_origine_date)}` : ''} compte le ${nom} à ${euroHt(l.prix_facture_origine, l.unite_prix)}.`);
  else if (hausseUtilisable(hausse)) {
    const b = hausseUtilisable(hausse);
    lignes.push(`Le prix de ${nom} est passé de ${prix(b.premier)} à ${euroHt(b.dernier, l.unite_prix)} entre ${formater(b.datePremier, 'mois_annee')} et ${formater(b.dateDernier, 'mois_annee')}, soit ${pourcentSigne(b.pct)}.`);
  } else lignes.push(`Le dernier prix de ${nom} est de ${l.prix_avant !== null && l.prix_avant !== undefined ? euroHt(l.prix_avant, l.unite_prix) : 'prix inconnu'}.`);
  if (l.prix_reference_garde !== null) lignes.push(`Jusqu’ici, cet article nous était facturé ${euroHt(l.prix_reference_garde, l.unite_prix)}.`);
  const unit = avecFacture && l.prix_reference_garde !== null ? arrondi2(l.prix_facture_origine - l.prix_reference_garde) : null;
  if (avecFacture && l.ecart_demande !== null && l.quantite_origine !== null && unit !== null) lignes.push(`L’écart est de ${prix(l.ecart_demande)} HT sur cette facture (${quantiteUnite(l.quantite_origine, l.unite_prix)} × ${prix(unit)}). Pouvons-nous en parler ?`);
  else lignes.push('Pouvons-nous en parler ?');
  lignes.push('Cordialement,');
  const societe = texte(entreprise)?.trim();
  if (societe) lignes.push(societe);
  return lignes.join('\n');
}
/** La hauteur de la zone de texte (en lignes) : celle du texte (une ligne écrite qui dépasse `largeur` caractères passe à la ligne), 6 lignes au moins, 12 au plus. */
export function lignesTexte(texteComplet, largeur = 70) {
  const n = String(texteComplet ?? '').split('\n').reduce((t, l) => t + Math.max(1, Math.ceil(l.length / largeur)), 0);
  return Math.min(12, Math.max(6, n));
}
/** Le corps de `noter_contact_decision` (jamais d'identité). */
export const corpsContact = (decisionId) => ({ decision_id: decisionId });

// ------------------------------------------------------------------ La fenêtre « Résultat » ouverte depuis la table ou une carte
/** L'« alarme » que la fenêtre commune attend pour l'en-tête et l'unité, fabriquée avec la ligne de v_negociations (la table et la carte n'ont pas d'alarme de facture). */
export const alarmeDeNegociation = (n) => ({ designation: n?.designation ?? null, reference_fournisseur: n?.reference_fournisseur ?? null, fournisseur: n?.fournisseur ?? '', unite_prix: n?.unite_prix ?? null });
/** « Dernier prix : 105,00 € / palette le 18/11 · prix moyen sur 12 mois : 101,00 € / palette » (une donnée manquante est dite) : gardé de l'ancienne fenêtre (spec § 10). */
export function lignePrixAvant(n, libelleMoyen = 'prix moyen') {
  const unite = libelleUniteAchat(n.unite_prix) ? ` / ${libelleUniteAchat(n.unite_prix)}` : '';
  const dernier = n.prix_avant !== null && n.prix_avant !== undefined ? `Dernier prix : ${prix(n.prix_avant)}${unite}${n.date_avant ? ` le ${jjmm(n.date_avant)}` : ''}` : 'Dernier prix : inconnu';
  const moyen = n.prix_moyen_avant !== null && n.prix_moyen_avant !== undefined ? `${libelleMoyen} : ${prix(n.prix_moyen_avant)}${unite}` : 'prix moyen inconnu';
  return `${dernier} · ${moyen}`;
}
/** La négociation d'une ligne de la table (négociation + discussion jointes) sous la forme que lit la fenêtre « Résultat » (enDiscussion) : sa ligne de v_discussions, ou, sans elle (base sans 052), reconstruite avec ce que v_negociations porte. */
export function discussionDeNegociation(l) {
  return l.discussion ?? enDiscussion({ decision_id: l.decision_id, article_fournisseur_id: l.article_fournisseur_id, etat: l.etat_discussion, decide_par: l.decide_par, decide_le: l.decide_le,
    prix_decision: l.prix_avant, contacte_le: l.contacte_le, contacte_par: l.contacte_par, resultat: l.resultat, prix_obtenu: l.prix_obtenu, somme_remboursee: l.somme_remboursee, prix_reference_garde: l.prix_reference_garde, note_suivi: l.note_suivi });
}
export const TEXTE_DATE_FIN_INFORMATION = 'Pour mémoire seulement : après cette date, le prix de référence ne change pas tout seul et les alertes continuent.';
export const LIBELLE_ACCORD_VALABLE = 'Accord valable jusqu’au';
