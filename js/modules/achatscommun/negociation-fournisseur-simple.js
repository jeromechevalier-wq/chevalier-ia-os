// Code partagé des modules Achats (fiche fournisseur, négociation simplifiée, PR N3, 11/12/2026, dessin validé « parcours complet » étapes 1 à 8) : la PARTIE PURE du cadre
// « Négociations chez ce fournisseur » : la phrase, les contacts, les lignes d'articles « en cours » et « nouvelle hausse », la note d'appel (avertissements, corps de la porte,
// résumé), l'historique regroupé par appel. Aucun DOM, aucun réseau, AUCUN calcul métier : les chiffres, les dates de relance (`a_relancer_le`) et les identifiants d'appel
// viennent de la base et de la porte (N1 : contacts, N2 : appel) ; ce fichier choisit, trie et met en mots. Testé par node (tests/achatscommun-negociation-simple.test.js).
// Règles de Jérôme : aucune notion de « refus » ni de « perdu » ; un prix plus cher qu'avant est accepté sans question ; une donnée manquante est DITE (« – » + ⓘ, raison entière) ;
// aucun prénom écrit en dur (seul le nom lu dans les données, pour l'historique).
import { formater, nombre } from './formats-prix.js';
import { TEXTES_ENVOI, envoiDe } from './negociation-envoi-email.js';
import { jourParis, prixEnvoye, prenomDe } from './qui-quand.js';
import { sansContactsAnnules } from './negociations.js';
import { nomArticle, jourMois, phraseEvenement } from './negociation-fournisseur.js';
import { lireSaisie, enDiscussion } from './a-negocier.js';
import { prixParUnite } from './unite-achat.js';

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const prix = (v) => formater(v, 'prix');

export const TEXTES_SIMPLE = Object.freeze({
  phraseDebut: 'Leurs hausses te coûtent environ ',
  phraseFin: ' par an.',
  hausseIllisible: 'Le coût de leurs hausses n’a pas pu être calculé : pas assez de données.',
  contacter: 'Contacter le fournisseur',
  contactsTitre: 'Contacts',
  aucunContact: 'Aucun contact saisi pour ce fournisseur.',
  contactsIllisibles: 'Pas disponible pour l’instant : les contacts n’ont pas pu être lus.',
  ajouterContact: '+ Ajouter un contact',
  principal: 'principal',
  rendrePrincipal: 'Rendre principal',
  copierEmail: 'copier',
  pourToi: 'Pour toi seulement, jamais envoyé',
  copierPourMoi: 'Copier pour moi',
  messageTitre: 'Message à envoyer',
  messageSansHausse: 'Clique d’abord « Négocier » sur une hausse : le message se prépare ensuite.',
  contacteNote: '✓ C’est noté : on considère que tu as contacté le fournisseur.',
  copieImpossible: 'Copie impossible ici : copie le texte sélectionné avec Cmd+C.',
  jaiCopie: 'C’est noté, je l’ai copié',
  annuler: 'Annuler',
  pasDisponible: 'Pas disponible pour l’instant.',
  enCours: 'En cours',
  pasContacte: 'pas encore contacté',
  aRelancer: '⚠ à relancer',
  nouvelleHausse: 'nouvelle hausse',
  negocier: 'Négocier',
  accepter: 'Ne pas négocier',
  detail: 'détail',
  noteQuestion: 'Qu’est-ce qu’il t’a dit ?',
  prixQuestion: 'Il t’a donné un prix ?',
  aidePrix: 'Pas de prix : laisse vide, la négociation continue.',
  enregistrer: 'Enregistrer',
  enregistrement: 'Enregistrement…',
  raisonVide: 'Écris ce qu’il t’a dit ou un prix.',
  enregistre: '✓ Enregistré.',
  prixIllisible: 'Un prix doit être un nombre plus grand que 0.',
  terminees: 'Négociations terminées',
  changerPrix: 'Changer le prix',
  historique: 'Historique',
  voirAutres: (n) => `voir les ${n} autres`,
  vide: 'Aucune hausse à décider ni négociation chez ce fournisseur.',
  messageCopie: 'Message copié : fournisseur contacté.',
  bullePayeInconnu: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  bulleAncienInconnu: 'Prix d’avant inconnu : aucun achat plus ancien retrouvé.',
  bulleNouveauInconnu: 'Prix actuel inconnu : aucun achat de cet article n’a été retrouvé.',
});

// ------------------------------------------------------------------ La phrase du haut
/** Le montant de la phrase « Leurs hausses te coûtent environ 600 € par an. » : le même arrondi que Prix en hausse (`texteHausse`), sans le « ≈ » (le mot « environ » le dit). */
export const montantPhrase = (total) => formater(Math.round(total), 'euros0');

// ------------------------------------------------------------------ Les contacts (N1 : v_contacts_fournisseur)
/** Une ligne de v_contacts_fournisseur, rendue sûre. */
export function enContact(x) {
  if (!x || typeof x !== 'object' || !texte(x.id)) return null;
  const c = { id: String(x.id), fournisseur_id: texte(x.fournisseur_id), nom: texte(x.nom), telephone: texte(x.telephone), email: texte(x.email), principal: x.principal === true };
  // 234 (E5) : l'agence du contact, seulement quand la lecture la donne (vue v_contacts_fournisseur_agence).
  if ('etablissement_id' in x) Object.assign(c, { etablissement_id: texte(x.etablissement_id), agenceNom: texte(x.agence_nom), agenceVille: texte(x.agence_ville), agenceActive: x.agence_active !== false });
  return c;
}
/** `tel:` avec les chiffres et le + seulement (comme les fiches du CRM) ; null sans chiffre. */
// « +33 (0)6 … » : après un indicatif, le 0 entre parenthèses ne se compose pas (même règle que les fiches des personnes).
export const lienTel = (t) => { const c = String(t ?? '').replace(/^(\s*(?:\+|00)[\d\s.-]*)\(0\)/, '$1').replace(/[^\d+]/g, ''); return /\d/.test(c) ? `tel:${c}` : null; };
/** `mailto:` seulement si l'adresse a la forme d'une adresse ; sinon null (le texte reste affiché). */
export const lienMail = (m) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(m ?? '').trim()) ? `mailto:${String(m).trim()}` : null);
/** Le principal d'abord, puis les autres dans l'ordre de la base. */
export function modeleContacts(lecture) {
  if (!lecture || lecture.lecture !== 'ok') return { lu: false, contacts: [] };
  const liste = (lecture.lignes ?? []).map(enContact).filter(Boolean);
  return { lu: true, contacts: [...liste.filter((c) => c.principal), ...liste.filter((c) => !c.principal)] };
}
/** Le corps de `ajouter_contact_fournisseur` : seulement ce qui est rempli ; refus avant la porte quand rien n'est rempli. */
export function corpsAjoutContact(fournisseurId, { nom = '', telephone = '', email = '', principal = false } = {}) {
  const c = { nom: String(nom).trim(), telephone: String(telephone).trim(), email: String(email).trim() };
  if (!c.nom && !c.telephone && !c.email) return null;
  return { fournisseur_id: fournisseurId, ...(c.nom ? { nom: c.nom } : {}), ...(c.telephone ? { telephone: c.telephone } : {}), ...(c.email ? { email: c.email } : {}), principal: principal === true };
}
/** Les `champs` de `modifier_contact_fournisseur` : seulement ce qui a changé (une valeur vidée devient null) ; null quand rien n'a changé. */
export function champsModifContact(origine, saisie) {
  const champs = {};
  for (const k of ['nom', 'telephone', 'email']) {
    const nouveau = String(saisie?.[k] ?? '').trim();
    if (nouveau !== String(origine?.[k] ?? '').trim()) champs[k] = nouveau || null;
  }
  // 234 (E5) : l'agence, seulement si le formulaire la propose (`etablissement_id` dans la saisie) ; « Aucune agence » ('') retire le lien (null).
  if (saisie && 'etablissement_id' in saisie) {
    const nouvelle = String(saisie.etablissement_id ?? '').trim();
    if (nouvelle !== String(origine?.etablissement_id ?? '').trim()) champs.etablissement_id = nouvelle || null;
  }
  return Object.keys(champs).length ? champs : null;
}

// ------------------------------------------------------------------ Les jours
const jourDe = (v) => { const j = jourParis(v); return /^\d{4}-\d{2}-\d{2}$/.test(j) ? j : null; };
const ecartJours = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));
/** « aujourd'hui », « il y a 1 jour », « il y a 7 jours » (le jour de Paris). */
export const textePasse = (jours) => (jours === 0 ? 'aujourd’hui' : `il y a ${jours} jour${jours > 1 ? 's' : ''}`);
/** « 18/12 » d'un jour AAAA-MM-JJ, ou null. */
export const jjmmDe = (jour) => jourMois(typeof jour === 'string' ? jour : '');

/**
 * Le dernier contact d'un article (jour de Paris) : le plus récent contact NON annulé du journal de sa décision, sinon la date de v_discussions (`contacte_le`), sinon null.
 * Un contact annulé ne compte pas (079 : sansContactsAnnules, sans lire de colonne nouvelle).
 */
export function dernierContact(d, evenementsDecision) {
  const valides = sansContactsAnnules(evenementsDecision ?? []).filter((e) => e?.type === 'contact' && e.annule !== true);
  const jours = valides.map((e) => jourDe(e.ecrit_le)).filter(Boolean).sort();
  if (jours.length) return jours.at(-1);
  // Journal vide (ou contact annulé) : la date de la discussion ne vaut que si la base dit encore « contacté ».
  return d?.etat === 'en_discussion' ? jourDe(d.contacte_le) : null;
}

// ------------------------------------------------------------------ Les lignes d'articles
/**
 * Les articles « En cours » du fournisseur, dans l'ordre : à relancer d'abord (le plus ancien contact en tête), puis en cours. Chaque ligne :
 * { id (décision), articleId, nom, unite, ancien, nouveau, paye, contacteJour, contacteJours, contacte (texte), aRelancer (vrai | faux | null : non calculable), inactivite,
 *   note, d, ligne, r (la rangée du modèle : dernier prix, moins cher, surcoût…) }.
 * `inactivite` : { jours, le, quoi, aRelancer } de modeleFournisseur (7 jours, N2), calculée sur le journal lu en entier.
 */
export function lignesEnCours({ modele, lignes, discussions, details, evenementsDe = () => [], maintenant = new Date() } = {}) {
  const aujourdhui = jourDe(maintenant);
  const parDecision = new Map((discussions?.lecture === 'ok' ? discussions.lignes ?? [] : []).map(enDiscussion).filter(Boolean).map((x) => [String(x.decision_id), x]));
  const rangs = (modele?.aNegocier ?? []).map((r) => {
    const ligne = lignes?.get?.(r.id) ?? null;
    const d = parDecision.get(String(r.id)) ?? null;
    const prixArticle = details?.prix?.get?.(String(r.articleId)) ?? null;
    // La dernière nouvelle : un contact OU une note d'appel (`inactivite.le`, la même date que « à relancer ») ; sans nouvelle depuis la décision : « pas encore contacté ».
    const jour = r.inactivite && r.inactivite.quoi !== 'decision' ? r.inactivite.le : dernierContact(d, evenementsDe(r.id));
    const contacteJours = jour && aujourdhui ? ecartJours(jour, aujourdhui) : null;
    // 132 : « ancien » = le PRIX D'AVANT (le dernier prix différent du dernier, v_hausses_passage) : le même que la zone de décision de « Prix et hausses », jamais le premier prix de la période.
    const ancien = nombre(d?.prix_reference_garde) ?? nombre(prixArticle?.prix_avant);
    const nouveau = nombre(ligne?.prix_avant) ?? nombre(prixArticle?.prix_dernier);
    return {
      id: r.id, articleId: r.articleId, nom: r.nom, unite: r.unite, ancien, nouveau, paye: nombre(prixArticle?.prix_dernier) ?? nombre(ligne?.prix_avant),
      contacteJour: jour, contacteJours, contacte: jour ? textePasse(contacteJours ?? 0) : TEXTES_SIMPLE.pasContacte,
      aRelancer: r.inactivite ? r.inactivite.aRelancer === true : null, inactivite: r.inactivite,
      note: texte(d?.note_suivi), d, ligne, r,
    };
  });
  const ancienneté = (x) => (x.inactivite?.jours ?? -1);
  const relancer = rangs.filter((x) => x.aRelancer === true).sort((a, b) => ancienneté(b) - ancienneté(a) || a.nom.localeCompare(b.nom, 'fr'));
  return [...relancer, ...rangs.filter((x) => x.aRelancer !== true)];
}

/** Le montant d'une hausse arrondi au centime (« 49,99 » reste petit, « 50 » est gros) ; null quand il n'est pas calculable. */
const montantPerdu = (l) => (l?.perdu?.montant !== undefined && l.perdu.montant !== null ? Math.round(l.perdu.montant * 100) / 100 : null);
/**
 * NG3 : trie les hausses à décider par « Perdu / an » décroissant (les plus grosses en haut), à égalité par nom (ordre alphabétique français) ; une hausse SANS montant calculable vient en bas,
 * triée par nom. Chaque ligne porte `perdu` : { montant } ou { raison }. Rend une NOUVELLE liste.
 */
export function trierParPerdu(lignes) {
  return [...(lignes ?? [])].sort((x, y) => {
    const mx = montantPerdu(x), my = montantPerdu(y);
    if (mx !== null && my !== null) return my - mx || String(x.nom).localeCompare(String(y.nom), 'fr');
    if (mx !== null) return -1;
    if (my !== null) return 1;
    return String(x.nom).localeCompare(String(y.nom), 'fr');
  });
}

/**
 * Les « nouvelles hausses » : les articles « à décider » du fournisseur (statuts de la liste des fournisseurs), chacun avec sa ligne de v_hausses_etat (`hausseEtat`, Map article → ligne).
 * « obtenu 28,00 € → facturé 30,00 € » quand une négociation terminée avait donné un prix (étape 8 du dessin) ; sinon « ancien → nouveau » (prix d'avant le dernier changement de prix, v_hausses_passage). Sans la ligne de v_hausses_etat, les boutons sont grisés (rien à envoyer) : `etat` null.
 */
export function lignesNouvellesHausses({ statuts, hausseEtat, lignes, noms, articles, perduDe = null } = {}) {
  const unites = new Map((articles ?? []).filter((a) => a?.id).map((a) => [String(a.id), texte(a.unite)]));
  const references = new Map((articles ?? []).filter((a) => a?.id && texte(a.designation) && texte(a.reference)).map((a) => [String(a.id), texte(a.reference)]));
  const ids = (statuts?.a_decider ?? []).map((a) => String(a.id));
  const obtenus = new Map();
  const terminees = new Map(); // la dernière négociation terminée de l'article, de n'importe quelle issue (pour la règle « remplacer »)
  for (const l of lignes ?? []) {
    if (l?.etat !== 'negociee') continue;
    const cle = String(l.article_fournisseur_id);
    const derniere = terminees.get(cle);
    if (!derniere || String(l.saisi_le ?? '') > String(derniere.saisi_le ?? '')) terminees.set(cle, l);
    if (l.resultat !== 'obtenu' || l.prix_obtenu === null || l.prix_obtenu === undefined) continue;
    const avant = obtenus.get(cle);
    if (!avant || String(l.saisi_le ?? '') > String(avant.saisi_le ?? '')) obtenus.set(cle, l);
  }
  return trierParPerdu(ids.map((id) => {
    const etat = hausseEtat?.get?.(id) ?? null;
    const fin = obtenus.get(id) ?? null;
    const avant = nombre(etat?.prix_avant); // 132 : le prix d'avant (v_hausses_passage), jamais le premier prix de la période
    const nouveau = nombre(etat?.prix_dernier);
    const nom = noms?.get?.(id) ?? fin?.designation ?? fin?.reference_fournisseur ?? 'Article fournisseur sans nom';
    return {
      articleId: id, nom, reference: references.get(id) ?? null, etat, unite: fin?.unite_prix ?? unites.get(id) ?? null,
      obtenu: fin ? nombre(fin.prix_obtenu) : null,
      ancien: fin ? null : avant, nouveau,
      // NG3 : « Perdu / an » de l'article, { montant } ou { raison } (calculé par hausse-an.js et donné par la vue : ce fichier ne calcule rien).
      perdu: perduDe ? perduDe(id) : { raison: null },
      terminee: terminees.has(id), // étape 3 : la fenêtre dit que l'ancienne reste dans l'historique
    };
  }));
}

/** Le nom des articles d'un fournisseur par identifiant (v_negociations), pour nommer une « nouvelle hausse » qui n'a pas de négociation. */
export function nomsDesArticles(lignes, articles) {
  const m = new Map();
  for (const l of lignes ?? []) if (l?.article_fournisseur_id && !m.has(String(l.article_fournisseur_id))) m.set(String(l.article_fournisseur_id), nomArticle(l));
  for (const a of articles ?? []) if (a?.id && texte(a.designation ?? a.reference) && !m.has(String(a.id))) m.set(String(a.id), String(a.designation ?? a.reference));
  return m;
}

// ------------------------------------------------------------------ Le message à envoyer : les articles « en cours » seulement (D24)
/** Les lignes qui entrent dans le message : seulement une négociation lue « à négocier » ou « en discussion » (la base refuse le contact d'une hausse pas encore décidée). */
export const articlesDuMessage = (enCours) => enCours.filter((x) => x.d && (x.d.etat === 'a_negocier' || x.d.etat === 'en_discussion'));

// ------------------------------------------------------------------ La note d'appel
/** Le prix tapé dans la case d'un article : { vide } | { prix } | { invalide }. */
export function lirePrixSaisi(valeur) {
  const n = lireSaisie(valeur);
  if (n === null) return { vide: true };
  if (!Number.isFinite(n) || !(n > 0)) return { invalide: true };
  return { prix: prixEnvoye(n) };
}
/** Une phrase par article qui a un prix : « ⚠ En enregistrant, la négociation du Parpaing creux sera fermée à 28,00 €. Il ne sera plus dans tes négociations. » (aucune confirmation en plus). */
export function avertissementsPrix(rangees, saisies) {
  return rangees.flatMap((r) => {
    const p = lirePrixSaisi(saisies?.get?.(r.id) ?? saisies?.[r.id] ?? '');
    return p.prix !== undefined ? [{ id: r.id, nom: r.nom, prix: p.prix, prixTexte: prix(p.prix), texte: `⚠ En enregistrant, la négociation du ${r.nom} sera fermée à ${prix(p.prix)}. Il ne sera plus dans tes négociations.` }] : [];
  });
}
/**
 * L'état du bouton « Enregistrer » : { actif, raison, invalide }. Grisé tant qu'il n'y a ni note ni prix (la raison est écrite dessous) ; un prix illisible le grise aussi.
 */
export function etatEnregistrer({ note, rangees, saisies, envoi = false, disponible = true }) {
  if (!disponible) return { actif: false, raison: TEXTES_SIMPLE.pasDisponible, invalide: false };
  const prixTapes = rangees.map((r) => lirePrixSaisi(saisies?.get?.(r.id) ?? saisies?.[r.id] ?? ''));
  const invalide = prixTapes.some((p) => p.invalide);
  const aUnPrix = prixTapes.some((p) => p.prix !== undefined);
  const aNote = Boolean(String(note ?? '').trim());
  if (invalide) return { actif: false, raison: TEXTES_SIMPLE.prixIllisible, invalide: true };
  if (!aNote && !aUnPrix) return { actif: false, raison: TEXTES_SIMPLE.raisonVide, invalide: false };
  return { actif: !envoi, raison: '', invalide: false };
}
/** Le corps de `noter_appel_fournisseur` : la note (si écrite) et un prix par article qui en a un. */
export function corpsAppel({ fournisseurId, note, rangees, saisies }) {
  const prixListe = rangees.flatMap((r) => { const p = lirePrixSaisi(saisies?.get?.(r.id) ?? saisies?.[r.id] ?? ''); return p.prix !== undefined ? [{ decision_id: r.id, prix: p.prix }] : []; });
  const n = String(note ?? '').trim();
  return { fournisseur_id: fournisseurId, ...(n ? { note: n } : {}), ...(prixListe.length ? { prix: prixListe } : {}) };
}
/**
 * Le résumé après « Enregistrer » (D19) : une phrase par article de la réponse de la porte. « Parpaing creux : fermé à 28,00 €. » ; « Ciment 35 kg : en cours ; à relancer le 18/12
 * s'il ne rappelle pas. » (la date vient de `a_relancer_le`, jamais recalculée ici) ; « Plus rien en cours chez <fournisseur>. » quand tout est fermé.
 */
export function resumeAppel(reponse, rangees, nomFournisseur) {
  const noms = new Map(rangees.map((r) => [String(r.id), r.nom]));
  const phrases = (reponse?.articles ?? []).map((a) => {
    const nom = noms.get(String(a.decision_id)) ?? 'Article';
    if (a.ferme) return a.prix !== null && a.prix !== undefined ? `${nom} : fermé à ${prix(a.prix)}.` : `${nom} : fermé.`;
    const le = jjmmDe(a.a_relancer_le);
    return le ? `${nom} : en cours ; à relancer le ${le} s’il ne rappelle pas.` : `${nom} : en cours.`;
  });
  const articles = reponse?.articles ?? [];
  const plusRien = articles.length > 0 && articles.every((a) => a.ferme);
  return { phrases, plusRien, texteRien: plusRien ? `Plus rien en cours chez ${nomFournisseur || 'ce fournisseur'}.` : null };
}

// ------------------------------------------------------------------ L'historique, une seule fois par appel
const JOURS_COURT = (v) => { const j = jourDe(v); return j ? `${j.slice(8, 10)}/${j.slice(5, 7)}` : null; };
/**
 * L'historique du fournisseur : une ligne par appel (la note d'un appel qui touche 2 articles n'est écrite qu'UNE fois, regroupée par `appel_id`), une ligne « Message copié :
 * fournisseur contacté. » par copie, les anciennes lignes (sans `appel_id`) une par une ; les contacts annulés et les lignes `contact_annule` sont ignorés (jamais un type brut).
 * Le contact écrit par un appel (même `appel_id` qu'une note ou un résultat) n'a pas de ligne à part : la note le dit déjà. Du plus récent au plus ancien.
 * `envois` (E5, facultatif) : Map `appel_id` → { destinataires } des contacts notés par un E-MAIL PARTI (lecture `courriel_suivi`) : la ligne dit « E-mail envoyé à … » au lieu de
 * « Message copié », et elle RESTE quand le contact a été remis à « À contacter » (l'e-mail, lui, est parti : l'historique le garde).
 * Rend [{ cle, quand (JJ/MM), jour, auteur (prénom lu dans les données), type, phrase }].
 */
export function historiqueParAppel(evenements, lignes, envois = null) {
  const noms = new Map((lignes ?? []).filter((l) => l?.article_fournisseur_id).map((l) => [String(l.article_fournisseur_id), nomArticle(l)]));
  const tous = Array.isArray(evenements) ? evenements : [];
  const gardes = new Set(sansContactsAnnules(tous).filter((e) => e && e.type !== 'contact_annule' && e.annule !== true));
  // Un contact annulé ne se dit pas, sauf s'il vient d'un e-mail parti.
  const valides = tous.filter((e) => gardes.has(e) || (e?.type === 'contact' && envoiDe(envois, e)));
  const appelsAvecTexte = new Set(valides.filter((e) => (e.type === 'suivi' || e.type === 'resultat') && texte(e.appel_id)).map((e) => String(e.appel_id)));
  const appelsAvecNote = new Set(valides.filter((e) => e.type === 'suivi' && texte(e.appel_id)).map((e) => String(e.appel_id)));
  const entetes = new Set(); // les appels sans note dont la PREMIÈRE ligne de prix porte déjà la date et l'auteur
  const vus = new Set();
  const sortie = [];
  const auteurDe = (e) => (texte(e.auteur) ? prenomDe(e.auteur) : null);
  for (const e of valides) {
    const appel = texte(e.appel_id);
    const quand = JOURS_COURT(e.ecrit_le);
    const base = { quand, jour: jourDe(e.ecrit_le), auteur: auteurDe(e), type: e.type };
    if (e.type === 'suivi') {
      const cle = appel ? `suivi:${appel}` : `suivi:${e.id ?? sortie.length}`;
      if (appel && vus.has(cle)) continue;
      vus.add(cle);
      sortie.push({ ...base, cle, phrase: `« ${texte(e.texte) ?? 'note vide'} »` });
    } else if (e.type === 'contact') {
      if (appel && appelsAvecTexte.has(appel)) continue; // le contact d'un appel : la note ou le prix le disent déjà
      const cle = appel ? `contact:${appel}` : `contact:${e.id ?? sortie.length}`;
      if (appel && vus.has(cle)) continue;
      vus.add(cle);
      const envoi = envoiDe(envois, e);
      const phrase = envoi ? (gardes.has(e) ? TEXTES_ENVOI.historiqueEmail(envoi.destinataires) : TEXTES_ENVOI.historiqueEmailRemis(envoi.destinataires)) : appel ? TEXTES_SIMPLE.messageCopie : 'Fournisseur contacté.';
      sortie.push({ ...base, cle, phrase, ...(envoi ? { email: true } : {}) });
    } else if (e.type === 'resultat') {
      const nom = noms.get(String(e.article_fournisseur_id)) ?? 'Article';
      if (appel) { // le résultat d'un appel : « Nom : fermé à 28,00 € », sans répéter la note, la date ni l'auteur de la ligne de l'appel
        const prixObtenu = nombre(e.prix_obtenu);
        const porteLaDate = !appelsAvecNote.has(appel) && !entetes.has(appel); // sans note, la première ligne de prix dit quand et qui ; les suivantes non
        entetes.add(appel);
        sortie.push({ ...(porteLaDate ? base : { quand: null, jour: base.jour, auteur: null, type: e.type }), cle: `resultat:${e.id ?? sortie.length}`, phrase: prixObtenu !== null ? `${nom} : fermé à ${prix(prixObtenu)}` : `${nom} : fermé`, deAppel: true });
        continue;
      }
      const p = phraseEvenement(e);
      if (!p) continue;
      sortie.push({ ...base, cle: `resultat:${e.id ?? sortie.length}`, phrase: `${nom} : ${p}` });
    }
  }
  return sortie;
}

/** Les articles du journal de UNE décision (pour le calcul du dernier contact), à partir de la liste du fournisseur. */
export const evenementsDeDecision = (evenements, decisionId) => (Array.isArray(evenements) ? evenements.filter((e) => String(e?.decision_id) === String(decisionId)) : []);

/** « 10,00 € / sac » en texte (phrases, tests). */
export const prixTexte = (n, unite) => (n === null || n === undefined ? null : prixParUnite(n, unite));
