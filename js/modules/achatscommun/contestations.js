// Code partagé des modules Achats (négociation des hausses, partie 2, 02/12/2026, dessins v2 7 à 9 et v3b validés par Jérôme) : la LOGIQUE PURE de l'alarme
// « plus cher que le prix de référence » d'une facture et de la CONTESTATION. Aucun réseau, aucun écran : testée par node (tests/achatscommun-contestations.test.js).
// La règle (quelle ligne dépasse quel prix) est celle de la base (v_lignes_prix_reference, migration 051) : ce fichier ne la recalcule pas, il range et met en mots.
// Règle de Jérôme du 02/12/2026 : UNE alarme par ARTICLE sur une facture (pas une par ligne). Si le même article est sur plusieurs lignes au-dessus du prix : une seule
// alarme, une seule contestation, le montant demandé est la somme des lignes.
// Le mot « Contester » ne sert que pour un prix NÉGOCIÉ (un prix avait été convenu) ; un prix seulement accepté ne se conteste pas (un seul bouton : accepter le nouveau prix).
import { formater, nombre } from './formats-prix.js';
import { ecartFort } from './ecarts.js';
import { jjmm, parQui, prixEnvoye } from './qui-quand.js';
import { LIBELLES_ETAT_CONTESTATION, LIBELLES_RESULTAT_CONTESTATION, RESULTATS_CONTESTATION } from './negociations.js';

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const prix = (v) => formater(v, 'prix');
const signe = (v) => `+${prix(v)}`;
const arrondi2 = (n) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ Les textes fixes
export const TEXTES_CONTESTATION = Object.freeze({
  pourquoiContester: 'On « conteste » (et non « négocie ») parce qu’un prix avait déjà été convenu avec ce fournisseur.',
  pourNegocier: 'Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ».',
  pourNegocierDejaDecidee: 'Pour négocier ce prix : va dans « Hausses de prix ».',
  controleEnCours: 'Contrôle du prix en cours…',
  pasBloquee: 'La facture n’est pas bloquée : tu peux l’accepter ou la refuser comme d’habitude.',
  controleImpossible: 'Le contrôle du prix négocié n’a pas pu être fait : recharge la page.',
  rienEnvoye: 'Rien n’est envoyé : copie le texte et envoie-le toi-même.',
  lettreUtilisee: 'Lettre utilisée :',
  contester: 'Contester',
  accepterPrix: '✓ Accepter le nouveau prix',
  noterResultat: 'Noter le résultat de la contestation',
  noterContestation: '✓ Noter la contestation',
  copier: 'Copier le texte',
  copie: 'Texte copié',
  copieImpossible: 'Le texte n’a pas pu être copié : sélectionne-le et copie-le à la main.',
  enregistrer: '✓ Enregistrer le résultat',
  changer: 'changer',
  montantManquant: 'Indique le montant obtenu, ou choisis « Refusé ».',
  resultatManquant: 'Choisis le résultat de la contestation.',
  agencePasChoisie: 'L’agence se choisit dans « Ta décision ».',
  sansExpediteur: 'Facture ajoutée à la main : pas d’expéditeur.',
  contestationsIllisibles: 'Les contestations n’ont pas pu être lues : recharge la page.',
  naissance: 'Une contestation naît du bouton « Contester » d’une facture.',
});

// ------------------------------------------------------------------ Les lignes de la base, rendues sûres
/** Une ligne de v_lignes_prix_reference (une ligne de facture au-dessus du prix de référence de son article) : nombres en nombres (ou null), textes en textes (ou null). */
export function enDepassement(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    ligne_id: texte(x.ligne_id), facture_id: texte(x.facture_id), position: nombre(x.position), numero: texte(x.numero), date_facture: jourSeul(x.date_facture), statut_facture: texte(x.statut_facture),
    article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '', designation: texte(x.designation),
    reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix), genre: x.genre === 'accepte' ? 'accepte' : 'negocie',
    prix_reference: nombre(x.prix_reference), fixe_le: jourSeul(x.fixe_le), fixe_par: texte(x.fixe_par), date_fin: jourSeul(x.date_fin),
    prix_facture: nombre(x.prix_facture), quantite_facturee: nombre(x.quantite_facturee), ecart_unitaire: nombre(x.ecart_unitaire), ecart_montant: nombre(x.ecart_montant), ecart_pct: nombre(x.ecart_pct),
  };
}
/** Une ligne de v_contestations (les chiffres sont ceux COPIÉS le jour du geste). */
export function enContestation(x) {
  if (!x || typeof x !== 'object') return null;
  const etat = Object.hasOwn(LIBELLES_ETAT_CONTESTATION, x.etat) ? x.etat : 'contestee';
  return {
    contestation_id: texte(x.contestation_id), ligne_id: texte(x.ligne_id), facture_id: texte(x.facture_id), numero: texte(x.numero), date_facture: jourSeul(x.date_facture),
    article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '', designation: texte(x.designation),
    reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix), prix_negocie: nombre(x.prix_negocie), negocie_le: jourSeul(x.negocie_le),
    prix_facture: nombre(x.prix_facture), quantite: nombre(x.quantite), ecart_unitaire: nombre(x.ecart_unitaire), ecart_pct: nombre(x.ecart_pct), montant_demande: nombre(x.montant_demande),
    conteste_par: texte(x.conteste_par), conteste_le: texte(x.conteste_le), depuis: jourSeul(x.depuis), jours_depuis: nombre(x.jours_depuis),
    resultat_id: texte(x.resultat_id), resultat: RESULTATS_CONTESTATION.includes(x.resultat) ? x.resultat : null, montant_obtenu: nombre(x.montant_obtenu), note: texte(x.note),
    saisi_par: texte(x.saisi_par), saisi_le: texte(x.saisi_le), etat,
  };
}

/** Le nom d'un article : la désignation, sinon la référence (jamais une case vide). */
export const nomArticle = (x) => x?.designation ?? x?.reference_fournisseur ?? 'Article sans nom';
/** « Ciment CEM II 35 kg (réf. CIM35) » ; sans référence : la désignation seule. */
export const articleAvecReference = (x) => (x?.designation && x?.reference_fournisseur ? `${x.designation} (réf. ${x.reference_fournisseur})` : nomArticle(x));
/** « FA-1042 », ou « sans numéro » (jamais un trou). */
export const numeroFacture = (n) => texte(n) ?? 'sans numéro';

// ------------------------------------------------------------------ Les unités, en mots
const FEMININES = new Set(['palette', 'tonne', 'pièce', 'piece', 'unité', 'unite', 'boîte', 'boite', 'barre', 'plaque', 'heure', 'journée', 'journee', 'bobine', 'benne', 'livraison']);
const MASCULINES = new Set(['sac', 'kg', 'g', 't', 'm', 'ml', 'm2', 'm²', 'm3', 'm³', 'l', 'litre', 'rouleau', 'seau', 'carton', 'lot', 'colis', 'paquet', 'bidon', 'pot', 'tube', 'jour', 'forfait', 'mètre', 'metre', 'kilo']);
/** « la palette », « le sac », « l’unité » (sans unité connue), sinon « par <unité> » (le genre d'une unité inconnue ne se devine pas). */
export function articleUnite(unite) {
  const u = texte(unite)?.trim();
  if (!u) return 'l’unité';
  const b = u.toLowerCase();
  if (b === 'u' || b === 'unité' || b === 'unite') return 'l’unité';
  if (FEMININES.has(b)) return `la ${u}`;
  if (MASCULINES.has(b)) return `le ${u}`;
  return `par ${u}`;
}
/** « par palette », « par unité ». */
export const parUnite = (unite) => `par ${texte(unite)?.trim() || 'unité'}`;
const nombreSimple = (q) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(q);
/** « 10 palettes », « 1 palette », « 250 kg », « 10 » (sans unité) : un mot d'au moins 3 lettres prend un « s » à partir de 2. */
export function quantiteUnite(q, unite) {
  const u = texte(unite)?.trim();
  if (!Number.isFinite(q)) return u ?? '';
  if (!u) return nombreSimple(q);
  const pluriel = q >= 2 && /^[a-zà-ÿ]{3,}$/i.test(u) && !/[sxz]$/i.test(u);
  return `${nombreSimple(q)} ${u}${pluriel ? 's' : ''}`;
}

// ------------------------------------------------------------------ Une alarme par ARTICLE
/**
 * Range les lignes au-dessus du prix de référence par ARTICLE (règle de Jérôme du 02/12/2026 : un bandeau par article, pas par ligne), dans l'ordre de la facture.
 * Chaque alarme : l'article, le fournisseur, le genre (negocie | accepte), le prix de référence, ses lignes, et les chiffres de l'ensemble :
 * `prix_facture` = le prix le plus haut (c'est celui que « Accepter le nouveau prix » envoie : après lui, plus aucune ligne ne dépasse) ; `memePrix` = toutes les lignes au même
 * prix (au centime) ; `quantite` et `ecart_montant` = les sommes ; `ecart_unitaire` et `ecart_pct` = ceux de la ligne la plus chère ; `ligne` = cette ligne-là.
 */
export function alarmesParArticle(depassements) {
  const parArticle = new Map();
  for (const d of [...(depassements ?? [])].filter(Boolean).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.ligne_id).localeCompare(String(b.ligne_id)))) {
    if (!d.article_fournisseur_id || !d.ligne_id) continue;
    if (!parArticle.has(d.article_fournisseur_id)) parArticle.set(d.article_fournisseur_id, []);
    parArticle.get(d.article_fournisseur_id).push(d);
  }
  return [...parArticle.values()].map((lignes) => {
    const haute = lignes.reduce((m, l) => ((l.prix_facture ?? 0) > (m.prix_facture ?? 0) ? l : m), lignes[0]);
    const somme = (cle) => arrondi2(lignes.reduce((t, l) => t + (l[cle] ?? 0), 0));
    return {
      article_fournisseur_id: haute.article_fournisseur_id, facture_id: haute.facture_id, numero: haute.numero, date_facture: haute.date_facture,
      fournisseur_id: haute.fournisseur_id, fournisseur: haute.fournisseur, designation: haute.designation, reference_fournisseur: haute.reference_fournisseur, unite_prix: haute.unite_prix,
      genre: haute.genre, prix_reference: haute.prix_reference, fixe_le: haute.fixe_le, fixe_par: haute.fixe_par, date_fin: haute.date_fin,
      lignes, nbLignes: lignes.length, ligne: haute, prix_facture: haute.prix_facture,
      memePrix: lignes.every((l) => arrondi2(l.prix_facture ?? 0) === arrondi2(haute.prix_facture ?? 0)),
      quantite: Math.round(lignes.reduce((t, l) => t + (l.quantite_facturee ?? 0), 0) * 1000) / 1000,
      ecart_unitaire: haute.ecart_unitaire, ecart_montant: somme('ecart_montant'), ecart_pct: haute.ecart_pct,
    };
  });
}

/** Le fournisseur tel qu'on l'écrit dans une phrase : sa lettre (« A ») si elle est connue, sinon son nom entier (jamais une lettre inventée). */
export const fournisseurCourt = (x, lettre) => (lettre ? lettre : x?.fournisseur || 'ce fournisseur');

// ------------------------------------------------------------------ Le bandeau rouge (dessin v2 7b ; prix accepté : variante sans dessin, X7)
/** Le titre : « Plus cher que le prix négocié · Ciment CEM II 35 kg (réf. CIM35) » (l'icône d'alerte est posée par l'écran). */
export const titreAlarme = (a) => `Plus cher que le prix ${a.genre === 'accepte' ? 'accepté' : 'négocié'} · ${articleAvecReference(a)}`;
/**
 * La phrase du bandeau rouge : le prix obtenu (ou accepté), quand, avec qui, puis le prix facturé et l'écart. `lettre` : la lettre du fournisseur (ou rien : son nom) ;
 * `moi` : l'adresse de la personne connectée (« Tu avais… » si c'est elle, sinon « Un prix de … avait été … (par <nom lu dans les données>) »).
 * Une date de fin est une simple information : « (accord valable jusqu’au 31/03/2027) », passée ou non.
 */
export function phraseAlarme(a, { lettre = '', moi = '' } = {}) {
  const accepte = a.genre === 'accepte';
  const qui = a.fixe_par ? parQui(a.fixe_par, moi) : '';
  const quand = a.fixe_le ? ` le ${jjmm(a.fixe_le)}` : '';
  const ou = `${accepte ? 'chez' : 'avec'} ${fournisseurCourt(a, lettre)}`;
  const fin = !accepte && a.date_fin ? `accord valable jusqu’au ${formater(a.date_fin, 'date')}` : '';
  // C8 (02/12/2026) : UNE seule parenthèse (« (par X, accord valable jusqu’au 30/11/2026) »), jamais deux à la suite.
  const entre = (...morceaux) => { const m = morceaux.filter(Boolean); return m.length ? ` (${m.join(', ')})` : ''; };
  const debut = qui === 'par toi'
    ? `Tu avais ${accepte ? 'accepté' : 'négocié'} ${prix(a.prix_reference)}${quand} ${ou}${entre(fin)}.`
    : `Un prix de ${prix(a.prix_reference)} avait été ${accepte ? 'accepté' : 'négocié'}${quand} ${ou}${entre(qui, fin)}.`;
  const plusieurs = a.nbLignes > 1;
  const compte = `${plusieurs && !a.memePrix ? 'jusqu’à ' : ''}${prix(a.prix_facture)}${plusieurs ? ` sur ${a.nbLignes} lignes` : ''}`;
  const ecart = `${plusieurs && !a.memePrix ? 'jusqu’à ' : ''}${signe(a.ecart_unitaire)} ${parUnite(a.unite_prix)}`;
  return `${debut} Cette facture compte ${compte} : ${ecart}, ${signe(a.ecart_montant)} sur la facture.`;
}
/**
 * La phrase grise sous le bandeau rouge : pourquoi « contester » (prix négocié), ou où négocier (prix accepté). `statut` : le statut de la facture ; une facture qui
 * n'est plus « à valider » ne dit pas « accepte d'abord la facture » (R3, 02/12/2026).
 */
export const aideAlarme = (a, statut = 'a_valider') => (a.genre !== 'accepte' ? TEXTES_CONTESTATION.pourquoiContester
  : statut === 'a_valider' ? TEXTES_CONTESTATION.pourNegocier : TEXTES_CONTESTATION.pourNegocierDejaDecidee);
/** « Contester » : seulement contre un prix NÉGOCIÉ. */
export const peutContester = (a) => a.genre === 'negocie';

// ------------------------------------------------------------------ Le prix en rouge dans « Les lignes » (dessin v2 7b)
/**
 * La mention sous le prix unitaire d'une ligne au-dessus du prix de référence : « négocié 95,00 € » (ou « accepté 104,00 € »). Quand le prix unitaire affiché n'est pas le
 * prix comparé (remise, ou prix ramené à l'unité du groupe) : « net 100,00 € · négocié 95,00 € », avec l'unité du prix si ce n'est pas celle de la ligne.
 * `ligne` : la ligne de la facture ({ prix_unitaire_ht, unite }).
 */
export function mentionLigne(d, ligne = {}) {
  const mot = d.genre === 'accepte' ? 'accepté' : 'négocié';
  const affiche = nombre(ligne.prix_unitaire_ht);
  const meme = affiche !== null && d.prix_facture !== null && arrondi2(affiche) === arrondi2(d.prix_facture);
  if (meme) return `${mot} ${prix(d.prix_reference)}`;
  const autreUnite = d.unite_prix && String(d.unite_prix).trim().toLowerCase() !== String(ligne.unite ?? '').trim().toLowerCase() ? ` / ${d.unite_prix}` : '';
  return `net ${prix(d.prix_facture)}${autreUnite} · ${mot} ${prix(d.prix_reference)}${autreUnite}`;
}

// ------------------------------------------------------------------ « Accepter le nouveau prix » (pas de dessin : la confirmation commune de l'appli, X4)
export const TITRE_ACCEPTER_PRIX = 'Accepter le nouveau prix';
export const confirmationAccepter = (a) => `${prix(a.prix_facture)} devient le prix de référence de cet article, à la place de ${prix(a.prix_reference)}. Tu seras prévenu si une facture le dépasse.`;
export const messagePrixAccepte = (a) => `Nouveau prix accepté : ${prix(a.prix_facture)}`;
/** Corps des actions `contester_prix_ligne` et `accepter_prix_ligne` : la ligne la plus chère de l'article et SON prix, lus dans la base (jamais d'identité). */
export const corpsLigne = (a) => ({ ligne_id: a.ligne.ligne_id, prix_facture: prixEnvoye(a.ligne.prix_facture) });

// ------------------------------------------------------------------ La fenêtre « Contester la facture … » (dessin v2 8a)
export const titreContester = (a) => `Contester la facture ${numeroFacture(a.numero)}`;
/** « +5,00 € × 10 palettes = +50,00 € HT » ; plusieurs lignes à des prix différents : « +85,00 € HT sur 2 lignes (15 palettes) ». */
export function texteEcart(a) {
  if (a.nbLignes > 1 && !a.memePrix) return `${signe(a.ecart_montant)} HT sur ${a.nbLignes} lignes (${quantiteUnite(a.quantite, a.unite_prix)})`;
  return `${signe(a.ecart_unitaire)} × ${quantiteUnite(a.quantite, a.unite_prix)} = ${signe(a.ecart_montant)} HT`;
}
/** Les champs de la fenêtre, dans l'ordre du dessin. Une donnée manquante : `valeur` null et `pourquoi` (l'écran écrit « – » suivi d'un ⓘ). */
export function champsContester(a, { lettre = '', agence = null, expediteur = null } = {}) {
  return [
    { cle: 'fournisseur', libelle: 'Fournisseur', valeur: lettre ? `${lettre} · ${a.fournisseur}` : a.fournisseur || null, pourquoi: 'Le nom du fournisseur n’a pas été lu.' },
    { cle: 'agence', libelle: 'Agence', valeur: texte(agence), pourquoi: TEXTES_CONTESTATION.agencePasChoisie },
    { cle: 'expediteur', libelle: 'Envoyée par', valeur: texte(expediteur), pourquoi: TEXTES_CONTESTATION.sansExpediteur },
    { cle: 'article', libelle: 'Article', valeur: articleAvecReference(a) },
    { cle: 'prix-negocie', libelle: 'Prix négocié', valeur: `${prix(a.prix_reference)} HT${a.fixe_le ? ` le ${formater(a.fixe_le, 'date')}` : ''}` },
    { cle: 'prix-facture', libelle: 'Prix facturé', valeur: `${a.nbLignes > 1 && !a.memePrix ? 'jusqu’à ' : ''}${prix(a.prix_facture)} HT`, attention: true },
    { cle: 'ecart', libelle: 'Écart', valeur: texteEcart(a) },
  ];
}
/**
 * Le texte suggéré (dessin v2 8a, mot pour mot, avec les vraies valeurs). Rien n'est envoyé : la personne le copie. `entreprise` : le nom de l'entreprise lu dans les réglages
 * de l'espace ; inconnu : rien après « Cordialement, ».
 */
export function texteSuggere(a, { entreprise = '' } = {}) {
  const unite = articleUnite(a.unite_prix);
  const plusieurs = a.nbLignes > 1 && !a.memePrix;
  const quand = a.date_facture ? ` du ${formater(a.date_facture, 'date')}` : '';
  const detail = plusieurs ? `${quantiteUnite(a.quantite, a.unite_prix)}, ${a.nbLignes} lignes` : `${quantiteUnite(a.quantite, a.unite_prix)} × ${prix(a.ecart_unitaire)}`;
  const lignes = [
    'Bonjour,', '',
    `Votre facture ${numeroFacture(a.numero)}${quand} compte le ${articleAvecReference(a)} ${plusieurs ? 'jusqu’à' : 'à'} ${prix(a.prix_facture)} HT ${unite}.`,
    `${a.fixe_le ? `Le ${formater(a.fixe_le, 'date')}, n` : 'N'}ous avions convenu d’un prix de ${prix(a.prix_reference)} HT ${unite}.`, '',
    `L’écart est de ${prix(a.ecart_montant)} HT sur cette facture (${detail}).`,
    `Merci de nous envoyer un avoir de ${prix(a.ecart_montant)} HT ou une facture corrigée.`, '',
    'Cordialement,',
  ];
  const nom = texte(entreprise)?.trim();
  if (nom) lignes.push(nom);
  return lignes.join('\n');
}

// ------------------------------------------------------------------ Le bandeau orange « Contestée » et le résultat (dessins v2 8b et 9a)
/** Les couleurs des pastilles : les mêmes que la partie 1 (orange « À négocier », vert « Prix accepté »). */
export const CLASSES_CONTESTATION = Object.freeze({ contestee: 'negocier', avoir_obtenu: 'acceptee', refusee: 'negocier' });
/**
 * La pastille d'une contestation sur la facture : « ⚑ Contestée · par toi le 04/12 », « 🤝 Avoir obtenu : 50,00 € · par toi le 09/12 »,
 * « ✗ Refusé · le fournisseur maintient 100,00 € · par toi le 09/12 ». `moi` : l'adresse de la personne connectée.
 */
export function pastilleContestation(c, moi = '') {
  const suite = (par, le) => { const q = par ? parQui(par, moi) : ''; const d = jjmm(le); return `${q}${d ? ` le ${d}` : ''}`.trim(); };
  if (c.etat === 'avoir_obtenu') { const s = suite(c.saisi_par, c.saisi_le); return { etat: c.etat, classe: CLASSES_CONTESTATION.avoir_obtenu, libelle: `🤝 Avoir obtenu : ${prix(c.montant_obtenu)}${s ? ` · ${s}` : ''}` }; }
  if (c.etat === 'refusee') { const s = suite(c.saisi_par, c.saisi_le); return { etat: c.etat, classe: CLASSES_CONTESTATION.refusee, libelle: `✗ Refusé · le fournisseur maintient ${prix(c.prix_facture)}${s ? ` · ${s}` : ''}` }; }
  const s = suite(c.conteste_par, c.conteste_le);
  return { etat: 'contestee', classe: CLASSES_CONTESTATION.contestee, libelle: `⚑ Contestée${s ? ` · ${s}` : ''}` };
}
/** La phrase du bandeau orange : « Ciment CEM II 35 kg : négocié 95,00 € avec A, facturé 100,00 € · +50,00 € sur cette facture. Résultat pas encore noté. » */
export function phraseContestee(c, { lettre = '' } = {}) {
  const base = `${nomArticle(c)} : négocié ${prix(c.prix_negocie)} avec ${fournisseurCourt(c, lettre)}, facturé ${prix(c.prix_facture)} · ${signe(c.montant_demande)} sur cette facture.`;
  return c.etat === 'contestee' ? `${base} Résultat pas encore noté.` : base;
}

// ------------------------------------------------------------------ La fenêtre « Résultat de la contestation » (dessin v2 9a + la note, décision Q51)
export const TITRE_RESULTAT_CONTESTATION = 'Résultat de la contestation';
/** « Facture FA-1042 · Ciment CEM II 35 kg · Établissements Marchand Matériaux du Sud » (le nom entier du fournisseur, comme le dessin). */
export const enteteResultat = (c) => [`Facture ${numeroFacture(c.numero)}`, nomArticle(c), c.fournisseur].filter(Boolean).join(' · ');
/** « Contestée par toi le 04/12 · négocié 95,00 €, facturé 100,00 € · écart +50,00 € HT ». */
export function ligneResultat(c, moi = '') {
  const qui = c.conteste_par ? ` ${parQui(c.conteste_par, moi)}` : '';
  const quand = jjmm(c.conteste_le);
  return `Contestée${qui}${quand ? ` le ${quand}` : ''} · négocié ${prix(c.prix_negocie)}, facturé ${prix(c.prix_facture)} · écart ${signe(c.montant_demande)} HT`;
}
export const phrasePrixReste = (c) => `Le prix négocié (${prix(c.prix_negocie)}) reste le même dans les deux cas. Pour le remplacer, utilise « Accepter le nouveau prix ».`;
const nombreSaisi = (v) => { const s = String(v ?? '').trim().replace(/[\s  €]/g, '').replace(',', '.'); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
/** Le montant proposé d'office : l'écart demandé, écrit à la française (« 50,00 »). */
export const montantPropose = (c) => (c.montant_demande !== null && c.montant_demande > 0 ? c.montant_demande.toFixed(2).replace('.', ',') : '');
/** Le contrôle AVANT l'envoi (la base reste seule juge) : le texte de l'erreur, ou null. Montant vide ou 0 avec « Avoir obtenu » : refusé. */
export function erreurResultatContestation({ resultat, montant }) {
  if (!RESULTATS_CONTESTATION.includes(resultat)) return TEXTES_CONTESTATION.resultatManquant;
  if (resultat === 'refuse') return null;
  const n = nombreSaisi(montant);
  return n === null || n <= 0 ? TEXTES_CONTESTATION.montantManquant : null;
}
/** L'avertissement (l'enregistrement reste permis) : un montant plus grand que l'écart demandé → « Plus grand que l’écart (50,00 €) : vérifie ». Sinon null. */
export function avertissementMontant({ resultat, montant }, c) {
  if (resultat !== 'avoir_obtenu' || c.montant_demande === null) return null;
  const n = nombreSaisi(montant);
  return n !== null && arrondi2(n) > arrondi2(c.montant_demande) ? `Plus grand que l’écart (${prix(c.montant_demande)}) : vérifie` : null;
}
/** Le corps de l'action `noter_resultat_contestation` (jamais d'identité). Refusé : pas de montant. Note vide : rien. */
export function corpsResultatContestation({ contestationId, resultat, montant, note }) {
  const corps = { contestation_id: contestationId, resultat };
  if (resultat === 'avoir_obtenu') corps.montant_obtenu = arrondi2(nombreSaisi(montant));
  const n = String(note ?? '').trim();
  if (n) corps.note = n;
  return corps;
}
export { LIBELLES_RESULTAT_CONTESTATION };

// ------------------------------------------------------------------ L'état de la page d'une facture : quel bandeau pour quel article
/**
 * Les bandeaux d'une facture, un par article, dans l'ordre de la facture. `depassements` : les lignes de v_lignes_prix_reference de la facture (enDepassement) ;
 * `contestations` : celles de v_contestations de la facture (enContestation), retrouvées par facture ET article (elles survivent à une relecture des lignes) ;
 * `statut` : le statut de la facture. Chaque bandeau : { cle, genre, alarme, contestation } avec `genre` :
 *  - 'rouge'  : une alarme sans contestation (boutons « Contester » si le prix est négocié, et « Accepter le nouveau prix ») ;
 *  - 'orange' : une contestation notée (pastille « Contestée » ou son résultat) ; `alarme` présente : « Accepter le nouveau prix » reste proposé, SAUF après
 *    « Avoir obtenu » (C6, décision de Jérôme du 02/12/2026 : le bandeau montre seulement le résultat ; voir proposeAccepter) ;
 *  - 'petit'  : une contestation notée dont le prix n'est plus dépassé sur une facture non refusée (le nouveau prix a été accepté) : sa pastille seule.
 * Une facture refusée garde le bandeau orange de sa contestation (la base ne compte plus ses lignes : pas de bouton « Accepter le nouveau prix »).
 */
export function bandeauxFacture(depassements, contestations, statut = 'a_valider') {
  const alarmes = alarmesParArticle(depassements);
  const parArticle = new Map((contestations ?? []).filter(Boolean).map((c) => [c.article_fournisseur_id, c]));
  const sortie = alarmes.map((a) => {
    const c = parArticle.get(a.article_fournisseur_id) ?? null;
    parArticle.delete(a.article_fournisseur_id);
    return { cle: a.article_fournisseur_id, genre: c ? 'orange' : 'rouge', alarme: a, contestation: c };
  });
  for (const c of parArticle.values()) sortie.push({ cle: c.article_fournisseur_id, genre: statut === 'refusee' ? 'orange' : 'petit', alarme: null, contestation: c });
  return sortie;
}
/**
 * C6 (décision de Jérôme du 02/12/2026) : « ✓ Accepter le nouveau prix » est-il proposé sur ce bandeau ? Oui tant qu'une ligne dépasse le prix, SAUF après un résultat
 * « Avoir obtenu » (le fournisseur a corrigé : le bandeau montre seulement le résultat et « changer »). Après « Refusée », le bouton reste (il faut accepter ou renégocier).
 */
export const proposeAccepter = (b) => Boolean(b?.alarme) && b?.contestation?.etat !== 'avoir_obtenu';
/** C5 (02/12/2026) : « La facture n’est pas bloquée : tu peux l’accepter ou la refuser… » ne se dit que sur une facture encore « à valider ». */
export const direPasBloquee = (statut) => statut === 'a_valider';
/** Les lignes de facture au-dessus du prix, par identifiant de ligne (pour colorer « Les lignes »). */
export const depassementsParLigne = (depassements) => new Map((depassements ?? []).filter((d) => d && d.ligne_id).map((d) => [d.ligne_id, d]));

// ------------------------------------------------------------------ Les contestations dans l'écran « Négociations » (dessins v3b 2b, 6a)
/** « +5,3 % » (une décimale, comme le dessin) et s'il est fort (rouge à partir de 5 %, le même seuil que partout : ecarts.js). */
export const ecartPourcent = (pct) => (pct === null || pct === undefined ? null : { texte: `+${(Math.round(pct * 10) / 10).toFixed(1).replace('.', ',')}\u00a0%`, fort: ecartFort(Math.round(pct * 10) / 10) });
/** La pastille d'une contestation dans le tableau : « ⚑ Contestée », « Avoir obtenu · 40,00 € » (vert), « ✗ Refusée » (orange). */
export function pastilleTableau(c) {
  if (c.etat === 'avoir_obtenu') return { classe: 'ta-hausse-acceptee', libelle: `${LIBELLES_ETAT_CONTESTATION.avoir_obtenu}${c.montant_obtenu !== null ? ` · ${prix(c.montant_obtenu)}` : ''}` };
  if (c.etat === 'refusee') return { classe: 'ta-hausse-negocier', libelle: `✗ ${LIBELLES_ETAT_CONTESTATION.refusee}` };
  return { classe: 'ta-hausse-negocier', libelle: `⚑ ${LIBELLES_ETAT_CONTESTATION.contestee}` };
}
/** Sous la pastille : « avoir demandé : 50,00 € » (contestée), « le 30/11 » (résultat noté). */
export function sousPastilleTableau(c) {
  if (c.etat === 'contestee') return c.montant_demande !== null ? `avoir demandé : ${prix(c.montant_demande)}` : null;
  const quand = jjmm(c.saisi_le);
  return quand ? `le ${quand}` : null;
}
/** Sous le nom de l'article : « facture FA-1042 du 04/12 ». */
export const factureDe = (c) => `facture ${numeroFacture(c.numero)}${c.date_facture ? ` du ${jjmm(c.date_facture)}` : ''}`;
/** « Prix avant » d'une contestation : le prix facturé et sa date, le prix négocié et sa date, l'écart en %. */
export function textesPrixContestation(c) {
  return {
    facture: c.prix_facture !== null ? prix(c.prix_facture) : 'prix facturé inconnu', quandFacture: c.date_facture ? `facturé le ${jjmm(c.date_facture)}` : 'facturé',
    negocie: c.prix_negocie !== null ? prix(c.prix_negocie) : 'prix négocié inconnu', quandNegocie: c.negocie_le ? `négocié le ${jjmm(c.negocie_le)}` : 'négocié',
    ecart: ecartPourcent(c.ecart_pct),
  };
}
/** « Prix obtenu » d'une contestation : « pas encore de résultat », « avoir 40,00 € », « refusée : le prix facturé reste 100,00 € ». */
export function textePrixObtenuContestation(c) {
  if (c.etat === 'avoir_obtenu') return `avoir ${prix(c.montant_obtenu)}`;
  if (c.etat === 'refusee') return `refusée : le prix facturé reste ${c.prix_facture !== null ? prix(c.prix_facture) : 'le même'}`;
  return 'pas encore de résultat';
}
