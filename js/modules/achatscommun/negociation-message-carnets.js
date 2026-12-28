// Code partagé des modules Achats (machine à calculer les hausses, étape 4, partie sans écran) : le MESSAGE au fournisseur composé d'après les CARNETS de négociation (migration 137).
// LOGIQUE PURE : aucun réseau, aucun écran. Branché sur l’écran de négociation (étape 4) ; `texteMessage` (negociation-message.js) reste pour une négociation sans carnet.
// Aucun coût recalculé : montants, écarts et total d'un article viennent du carnet ; ici on range, on met en mots, et on additionne les avoirs demandés des articles cités.
// Exemple à 100 € : prix de référence 100 €, 50 unités achetées à 104 € : avoir demandé 200 €. Jamais dans le message : un montant « par an », le nom ou le prix d'un autre fournisseur.
import { formater, nombre } from './formats-prix.js';
import { articleUnite, quantiteUnite } from './contestations.js';
import { nomArticle } from './a-negocier.js';
import { libelleUniteAchat } from './unite-achat.js';

export const TEXTES_MESSAGE_CARNETS = Object.freeze({
  pasDAvoir: 'Pas d’avoir demandé',
  factureAbsente: 'facture non retrouvée',
  titreDetail: '*** Détail du calcul des avoirs ***',
  questionReference: 'Pouvons-nous revenir à ces prix de référence ?',
  questionReferenceSeule: 'Pouvons-nous revenir à ce prix de référence ?',
});

const ESPACE_CHIFFRE = '\u2007'; // de la largeur d'un chiffre : aligne les prix, sans tableau
const texte = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const centimes = (n) => Math.round(n * 100);
/** Le vrai signe moins « − », comme dans le modèle validé. */
const moins = (s) => s.replace(/^-/, '−');
const montant = (v) => moins(formater(v, 'euros2'));
/** « JJ/MM/AA » (le jour écrit, jamais décalé). */
const jourCourt = (v) => formater(v, 'date').replace(/\d\d(\d\d)$/, '$1');

/** « +4,0 % » ; deux décimales si une seule écrirait « 0,0 » ; null si même deux n'y suffisent pas. */
function pourcent(v) {
  for (const decimales of [1, 2]) {
    if (Number(Math.abs(v).toFixed(decimales)) === 0) continue;
    return `${v > 0 ? '+' : '−'}${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(Math.abs(v))}\u00a0%`;
  }
  return null;
}

/** Complète les prix à gauche pour que leurs virgules tombent l'une sous l'autre (« 95,00 € » sous « 104,00 € ») ; le séparateur des milliers garde sa propre largeur. */
function aligner(prix) {
  const entiers = prix.map((p) => p.split(',')[0]);
  const plusLong = entiers.reduce((a, b) => (b.length > a.length ? b : a), '');
  return prix.map((p, i) => plusLong.slice(0, plusLong.length - entiers[i].length).replace(/\d/g, ESPACE_CHIFFRE) + p);
}

const comparer = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Les achats comptés du carnet, du plus ancien au plus récent (même ordre que la base : jour, arrivée de la facture, facture). Une autre unité ou une ligne archivée n'y est pas. */
function achatsComptes(lignes) {
  return (lignes ?? []).filter((l) => l.compte === true && !l.archive_le)
    .map((l) => ({ jour: texte(l.date_achat), arrivee: texte(l.facture_arrivee_le), facture: texte(l.facture_id), ligne: texte(l.ligne_id), quantite: nombre(l.quantite), prix: nombre(l.prix_paye), ecart: nombre(l.ecart_unitaire), montant: nombre(l.montant) }))
    .sort((a, b) => comparer(a.jour, b.jour) || comparer(a.arrivee, b.arrivee) || comparer(a.facture, b.facture) || comparer(a.ligne, b.ligne));
}

/** Un article prêt à être mis en mots. `total` : l'avoir du carnet, null s'il est inconnu (jamais 0 à la place). */
function preparer(article, numeros) {
  const c = article.carnet ?? {};
  const achats = achatsComptes(article.lignes);
  const reference = nombre(c.prix_reference);
  const total = nombre(c.total_euros);
  const sansAvoir = total !== null && total <= 0;
  // Le dernier prix payé : celui du carnet, sinon celui du dernier achat compté.
  const dernier = nombre(c.dernier_prix) ?? achats.at(-1)?.prix ?? null;
  let probleme = null;
  if (total === null) probleme = 'sans_montant';
  else if (achats.reduce((s, a) => s + centimes(a.montant ?? NaN), 0) !== centimes(total)) probleme = 'detail_incomplet';
  // Deux prix différents ne s'écrivent jamais pareil : jusqu'à 4 décimales pour tout l'article si 2 ne suffisent pas.
  const ambigu = reference !== null && achats.some((a) => a.montant !== 0 && a.prix !== null && a.prix !== reference && formater(a.prix, 'prix') === formater(reference, 'prix'));
  const format = ambigu ? 'prix4' : 'prix';
  return {
    id: article.id, nom: texte(nomArticle(article.ligne ?? {})), ref: texte(article.ligne?.designation) ? texte(article.ligne?.reference_fournisseur) : '',
    unite: c.unite_normalisee, achats, reference, total, sansAvoir, probleme, format,
    demande: total !== null && total > 0,
    tape: c.origine_reference === 'tape', convenu: c.origine_reference === 'prix_convenu',
    // La question sur le prix ne vaut que pour un article ENCORE plus cher que sa référence (décision du 22/12/2026), avoir demandé ou non : sinon elle réclamerait une hausse.
    // Dernier prix inconnu : on la pose seulement si un avoir est demandé.
    prixAObtenir: reference !== null && (dernier === null ? total !== null && total > 0 : dernier > reference),
    // Au moins un achat plus cher que la référence ; sans achat connu, on ne sait pas : la négociation a été ouverte pour une hausse.
    hausse: !achats.length || achats.some((a) => a.montant > 0 || a.ecart > 0),
    factureReference: c.reference_facture_id ? { numero: texte(numeros?.get(c.reference_facture_id)), jour: c.reference_date } : null,
  };
}

const citerFacture = (numero) => (numero ? `facture ${numero}` : TEXTES_MESSAGE_CARNETS.factureAbsente);

function ligneReference(r) {
  if (r.reference === null) return [];
  const prix = `${formater(r.reference, r.format)} ${articleUnite(r.unite)}`;
  if (r.tape) return [`Prix demandé : ${prix}`];
  if (r.convenu) return [`Prix de référence : ${prix} (prix convenu)`];
  const f = r.factureReference;
  return [`Prix de référence : ${prix}, ${citerFacture(f?.numero)}${f?.numero && f.jour ? ` du ${jourCourt(f.jour)}` : ''}`];
}

/** « soit +4,0 % » par rapport au prix de référence (jamais à la facture précédente) ; « pas d'écart » quand l'achat ne coûte rien de plus ni de moins. */
function motEcart(a, reference) {
  if (a.montant === 0 || (!a.ecart && a.montant === null)) return 'pas d’écart';
  // Référence nulle ou inconnue : pas de pourcentage (jamais d'infini), l'écart en euros.
  if (!(reference > 0)) return a.ecart ? `soit ${a.ecart > 0 ? '+' : ''}${moins(formater(a.ecart, 'prix4'))}` : 'pas d’écart';
  const p = pourcent((Math.round((a.ecart ?? 0) * 1e6) * 100) / Math.round(reference * 1e6)); // multiplier avant de diviser (demi exact)
  return p ? `soit ${p}` : 'écart de moins de 0,01\u00a0%';
}

function blocArticle(r, prefixe, numeros) {
  const prix = aligner(r.achats.map((a) => formater(a.prix, r.format)));
  const out = [`${prefixe}${r.nom}${r.ref ? ` (réf. ${r.ref})` : ''}`, ...ligneReference(r),
    ...r.achats.map((a, i) => `${jourCourt(a.jour)} : ${prix[i]} ${articleUnite(r.unite)}, ${citerFacture(texte(numeros?.get(a.facture)))}, ${motEcart(a, r.reference)}`)];
  if (r.demande) out.push(`Avoir demandé : ${montant(r.total)} HT`);
  else if (r.sansAvoir) out.push(TEXTES_MESSAGE_CARNETS.pasDAvoir);
  if (r.tape && r.prixAObtenir) out.push(`Pouvons-nous passer, pour cet article, à ${formater(r.reference, r.format)} ${articleUnite(r.unite)} ?`);
  return out;
}

/** « 50 unités », « 80 sacs » : la base range l'unité en code court (« u »), le fournisseur lit un mot. */
export const quantiteDite = (quantite, unite) => quantiteUnite(quantite, libelleUniteAchat(unite));
/** « 50 unités × 4,00 € = 200,00 € » ; l'écart prend jusqu'à 4 décimales quand 2 ne redonnent pas le montant. */
function ligneCalcul(a, unite) {
  const q = quantiteDite(a.quantite, unite);
  if (!a.ecart) return `${jourCourt(a.jour)} : ${q}, arrondi = ${montant(a.montant)}`;
  const deuxSuffisent = centimes((a.quantite * centimes(a.ecart)) / 100) === centimes(a.montant);
  return `${jourCourt(a.jour)} : ${q} × ${moins(formater(a.ecart, deuxSuffisent ? 'euros2' : 'prix4'))} = ${montant(a.montant)}`;
}
const blocCalcul = (r, prefixe) => [`${prefixe}${r.nom}`, ...r.achats.filter((a) => a.montant !== 0).map((a) => ligneCalcul(a, r.unite)), `Total : ${montant(r.total)} HT`];

/**
 * Le message (texte simple, modifiable) pour les articles cochés.
 *  - `articles` : [{ id (la décision), ligne: { designation, reference_fournisseur }, carnet (une ligne de v_carnets_negociations), lignes (celles de carnets_hausses_lignes) }] ;
 *  - `numeros` : Map identifiant de facture → numéro ; `entreprise` : le nom des réglages (inconnu : rien après « Cordialement, »).
 * Rend { texte, total, aVerifier } :
 *  - `total` : la somme des avoirs demandés ; un avoir négatif ou nul (« Pas d'avoir demandé ») n'en retire rien ; null si le montant d'un article est inconnu ;
 *  - `aVerifier` : [{ id, raison }] : `sans_montant` (pas de carnet, ou carnet sans total) ou `detail_incomplet` (les achats reçus ne font pas le total du carnet). L'écran devra le dire
 *    avant « Copier » : l'article reste cité, sans montant inventé.
 */
export function messageCarnets(articles, { entreprise = '', numeros = null } = {}) {
  const T = TEXTES_MESSAGE_CARNETS;
  const tous = (articles ?? []).map((a) => preparer(a, numeros));
  const aVerifier = tous.filter((r) => r.probleme).map((r) => ({ id: r.id, raison: r.probleme }));
  if (!tous.length) return { texte: '', total: null, aVerifier };
  const seul = tous.length === 1;
  const prefixe = (i) => (seul ? '' : `${i + 1}. `);
  const demandes = tous.filter((r) => r.demande);
  const total = tous.some((r) => r.total === null) ? null : demandes.reduce((s, r) => s + centimes(r.total), 0) / 100;

  // « Nous avons relevé une hausse » n'est écrit que si c'est vrai : pas pour un article dont tous les achats sont au prix de référence ou en dessous.
  const enHausse = tous.filter((r) => r.hausse).length;
  const ces = seul ? 'cet article' : `ces ${tous.length} articles`;
  const out = ['Bonjour,', !enHausse ? `Voici les prix relevés sur ${ces}.` : enHausse === tous.length ? `Nous avons relevé une hausse sur ${ces}.` : `Nous avons relevé une hausse sur ${enHausse} de ${ces}.`];
  if (demandes.length) out.push(`Voir ci-dessous pour le détail du calcul ${demandes.length === 1 ? 'de l’avoir' : 'des avoirs'}.`);
  tous.forEach((r, i) => out.push('', ...blocArticle(r, prefixe(i), numeros)));
  if (!seul && total) out.push('', `Total de l’avoir demandé : ${montant(total)} HT`);
  const aRevenir = tous.filter((r) => r.prixAObtenir && !r.tape).length;
  if (aRevenir) out.push('', aRevenir === 1 ? T.questionReferenceSeule : T.questionReference);
  out.push('', 'Cordialement,');
  if (texte(entreprise)) out.push(texte(entreprise));
  if (demandes.length) {
    out.push('', T.titreDetail);
    tous.forEach((r, i) => { if (r.demande) out.push('', ...blocCalcul(r, prefixe(i))); });
  }
  return { texte: out.join('\n'), total, aVerifier };
}
