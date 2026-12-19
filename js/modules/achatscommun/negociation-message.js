// Code partagé des modules Achats (Négociations, PR NGmsg, 19/12/2026) : le MESSAGE de négociation envoyé au fournisseur (fiche du fournisseur › « Message à envoyer »), d'après le dessin validé
// « NGmsg v2 » : facture avant et après par article, référence du fournisseur, demande précise de retour au prix d'avant, demande d'avoir. LOGIQUE PURE : aucun réseau, aucun écran.
// AUCUN calcul de l'avoir ici : les montants viennent de `modeleAvoirs` (negociation-fournisseur-avoir.js, vue v_avoirs_envisageables), le même modèle que « Avoir possible » du bloc
// « Pour toi seulement » ; ce fichier les range et les met en mots. Pas de bon de livraison (non rattaché à la ligne de prix). Jamais de prix de concurrent.
import { formater, nombre } from './formats-prix.js';
import { articleUnite, quantiteUnite, numeroFacture } from './contestations.js';
import { hausseUtilisable, nomArticle, texteContact } from './a-negocier.js';
import { TEXTES_AVOIR } from './negociation-fournisseur-avoir.js';

export const TEXTES_MESSAGE = Object.freeze({
  refAbsente: 'Référence non lue sur la facture.',
  factureAbsente: 'Facture non retrouvée : le prix ou le numéro de la facture « avant » ou « après » n’a pas été lu.',
  quantiteAbsente: 'Quantité non lue sur la facture « après » : le montant de l’avoir ne peut pas être calculé pour cet article.',
  avoirNul: 'Aucun montant d’avoir à demander pour cet article.',
  legendeTableau: 'Prix en € HT l’unité × quantité facturée. Avoir = écart de prix × quantité facturée, sur les factures émises depuis la hausse.',
  demandeAvoir: 'Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse',
});

const prix = (v) => formater(v, 'prix');
const euroHt = (v, unite) => `${prix(v)} HT ${articleUnite(unite)}`;
const pourcentSigne = (v) => `${v > 0 ? '+' : ''}${formater(v, 'pourcent1')}`;
const jour = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const arrondi2 = (n) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ Les factures « avant » et « après »
/** Compare deux identifiants de facture : numériquement s'ils le sont, sinon comme du texte. Positif : `a` est plus grand que `b`. */
function comparerId(a, b) {
  const x = String(a ?? ''), y = String(b ?? '');
  const nx = Number(x), ny = Number(y);
  if (x !== '' && y !== '' && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
  return x < y ? -1 : x > y ? 1 : 0;
}
/**
 * La facture d'un article au jour donné : numéro, date, prix HT à l'unité (prix_net, sinon montant ÷ quantité), quantité. PLUSIEURS factures le même jour : la plus récente (le plus grand
 * identifiant de facture, puis de ligne). Rien de lisible (ni prix ni numéro) : null, jamais une valeur inventée.
 */
export function factureDuJour(lignes, articleId, jourVoulu) {
  const j = jour(jourVoulu);
  if (!j) return null;
  const retenues = (lignes ?? []).filter((x) => String(x.article_fournisseur_id) === String(articleId) && jour(String(x.date_prix ?? '')) === j)
    .sort((a, b) => comparerId(b.facture_id, a.facture_id) || comparerId(b.ligne_id, a.ligne_id));
  for (const x of retenues) {
    const quantite = nombre(x.quantite);
    const net = nombre(x.prix_net);
    const montant = nombre(x.montant_ht);
    const p = net !== null ? net : montant !== null && quantite ? montant / quantite : null;
    const numero = texte(x.numero);
    if (p !== null && numero) return { numero, date: j, prix: p, quantite: quantite !== null && quantite > 0 ? quantite : null, factureId: x.facture_id ?? null };
  }
  return null;
}
/** { avant, apres } d'un article d'après les lignes de prix lues et les deux jours de la hausse (chacun peut être null : facture non retrouvée). */
export const facturesDeHausse = (lignes, articleId, hausse) => ({ avant: factureDuJour(lignes, articleId, hausse?.date_premier), apres: factureDuJour(lignes, articleId, hausse?.date_dernier) });

// ------------------------------------------------------------------ Ce que le message dit de chaque article
/** L'avoir d'un article d'après le modèle `modeleAvoirs` : { montant (null : pas de montant), pourquoi, lignes }. */
function avoirDe(a, avoirs) {
  const m = avoirs?.parDecision?.get(a.id);
  if (!m) return { montant: null, pourquoi: avoirs ? TEXTES_AVOIR.nonLu : null, lignes: [], unite: null };
  if (m.pourquoi) return { montant: null, pourquoi: m.pourquoi, lignes: [], unite: m.unite };
  if (m.total === null) return { montant: null, pourquoi: null, lignes: [], unite: m.unite };
  if (!(m.total > 0)) return { montant: null, pourquoi: TEXTES_MESSAGE.avoirNul, lignes: [], unite: m.unite };
  return { montant: m.total, pourquoi: null, lignes: m.lignes ?? [], unite: m.unite };
}
const avecFactureOrigine = (l) => Boolean(l.facture_origine_id) && l.prix_facture_origine !== null && l.prix_facture_origine !== undefined;
/** « Enduit de façade gris (Réf. EF-2504) » ; sans référence : la désignation seule (jamais de tiret ni de trou). */
const nomAvecRef = (l) => (texte(l.reference_fournisseur) && texte(l.designation) ? `${nomArticle(l)} (Réf. ${texte(l.reference_fournisseur)})` : nomArticle(l));

/**
 * Le classement d'un article cité : `hausse` (une hausse lue sans facture d'origine : voie nouvelle) ou `autre` (facture d'origine, baisse, hausse nulle ou illisible : phrase d'avant).
 * `a` : { id (la décision), ligne, hausse, factures: { avant, apres } | null }.
 */
export function classerArticle(a, avoirs) {
  const l = a.ligne;
  const bouts = avecFactureOrigine(l) ? null : hausseUtilisable(a.hausse);
  const avoir = avoirDe(a, avoirs);
  const reference = texte(l.reference_fournisseur);
  if (bouts && bouts.pct > 0) {
    const f = a.factures ?? { avant: null, apres: null };
    return { genre: 'hausse', a, l, bouts, avoir, reference, nom: nomArticle(l), avant: f.avant ?? null, apres: f.apres ?? null };
  }
  return { genre: 'autre', a, l, bouts: null, avoir, reference, nom: nomArticle(l), origine: avecFactureOrigine(l), avant: null, apres: null };
}

// ------------------------------------------------------------------ Le tableau en texte simple (colonnes alignées)
const tronque = (s, n) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s);
const NB_MAX_NOM = 30;
const detailFacture = (f) => (f ? `${formater(f.date, 'date')} · ${prix(f.prix)}${f.quantite !== null ? ` × ${quantiteUnite(f.quantite, null)}` : ''}` : '');
/** Les lignes de texte du tableau : en-tête, filet, deux lignes par article, ligne « Total de l'avoir demandé » (seulement s'il y a un total). */
export function tableauTexte(rangees, { avecAvoir, total }) {
  const entetes = ['Article (réf.)', 'Facture avant', 'Facture après', 'Var.', ...(avecAvoir ? ['Avoir'] : [])];
  const lignes = rangees.flatMap((r) => {
    const premiere = [tronque(r.nom, NB_MAX_NOM), r.avant.numero, r.apres.numero, pourcentSigne(r.bouts.pct), ...(avecAvoir ? [r.avoir.montant !== null ? prix(r.avoir.montant) : ''] : [])];
    const seconde = [r.reference ?? '', detailFacture(r.avant), detailFacture(r.apres), '', ...(avecAvoir ? [r.avoir.montant !== null && r.avoir.lignes.length > 1 ? `(${r.avoir.lignes.length} factures)` : ''] : [])];
    return [premiere, ...(seconde.some(Boolean) ? [seconde] : [])];
  });
  const nb = entetes.length;
  const largeurs = entetes.map((e, i) => Math.max(e.length, ...lignes.map((l) => l[i].length)));
  const aDroite = (i) => avecAvoir && i === nb - 1;
  const cellule = (s, i) => (aDroite(i) ? s.padStart(largeurs[i]) : s.padEnd(largeurs[i]));
  const ligne = (l) => l.map(cellule).join('  ').trimEnd();
  const filet = largeurs.map((w) => '-'.repeat(w)).join('  ');
  const out = [ligne(entetes), filet, ...lignes.map(ligne)];
  if (avecAvoir && total !== null) {
    const libelle = 'Total de l’avoir demandé :';
    const largeurTotale = largeurs.reduce((s, w) => s + w, 0) + 2 * (nb - 1);
    out.push(filet, `${libelle} ${prix(total)} HT`.padStart(largeurTotale));
  }
  return out;
}

// ------------------------------------------------------------------ Le message
/** Les puces d'une facture : « • Facture avant : FA-1 du 12/02/2026 · 21,95 € HT l'unité · 40 unités » (la quantité absente est omise). */
const puce = (mot, f, unite) => `• Facture ${mot} : ${numeroFacture(f.numero)} du ${formater(f.date, 'date')} · ${euroHt(f.prix, unite)}${f.quantite !== null ? ` · ${quantiteUnite(f.quantite, unite)}` : ''}`;
function blocArticleSeul(r) {
  const unite = r.l.unite_prix;
  return [r.nom + (r.reference ? ` (Réf. ${r.reference})` : ''),
    ...(r.avant ? [puce('avant', r.avant, unite)] : []), ...(r.apres ? [puce('après', r.apres, unite)] : []),
    `Soit ${pourcentSigne(r.bouts.pct)} (de ${prix(r.bouts.premier)} à ${euroHt(r.bouts.dernier, unite)}).`];
}
const lignePhrase = (r) => `• ${r.nom}${r.reference ? ` (Réf. ${r.reference})` : ''} : de ${prix(r.bouts.premier)} à ${euroHt(r.bouts.dernier, r.l.unite_prix)} (${pourcentSigne(r.bouts.pct)})`;

/** Les phrases d'un article « autre » : celles de `texteContact` (sans salutation, question ni signature), la référence ajoutée au nom. */
function phrasesAutre(r) {
  const l = { ...r.l, designation: r.l.designation ? nomAvecRef(r.l) : r.l.designation };
  const lignes = texteContact(l, { hausse: r.a.hausse }).split('\n');
  const fin = lignes.indexOf('Cordialement,');
  return lignes.slice(1, fin).map((x) => (x.endsWith(' Pouvons-nous en parler ?') ? x.slice(0, -' Pouvons-nous en parler ?'.length) : x === 'Pouvons-nous en parler ?' ? '' : x)).filter(Boolean);
}

/**
 * UN seul texte pour tous les articles cochés (texte simple, modifiable). `articles` : [{ id (décision), ligne, hausse, factures: { avant, apres } }] ; `avoirs` : ce que rend `modeleAvoirs`
 * pour ces mêmes articles ; `entreprise` : le nom lu dans les réglages (inconnu : rien après « Cordialement, »).
 *  - un seul article en hausse : texte à puces (facture avant, facture après, « Soit … », retour au prix d'avant, avoir et son calcul) ;
 *  - deux articles en hausse ou plus : un tableau aligné (une ligne par article), UNE demande de retour aux prix d'avant, UNE demande d'avoir avec le total ;
 *  - une donnée manquante est omise sans trou ; AUCUN total si un montant d'avoir manque ; une facture introuvable fait sortir l'article du tableau (il reste cité, sa demande de retour aussi).
 */
export function texteMessage(articles, { entreprise = '', avoirs = null } = {}) {
  const societe = String(entreprise ?? '').trim();
  const tous = articles.map((a) => classerArticle(a, avoirs));
  const hausses = tous.filter((r) => r.genre === 'hausse');
  const autres = tous.filter((r) => r.genre === 'autre');
  // Un seul article sans hausse à citer (prix identique, baisse, prix illisible) : le texte d'aujourd'hui, mot pour mot (ni retour au prix, ni avoir).
  if (tous.length === 1 && autres.length === 1 && !autres[0].origine) return texteContact(autres[0].l, { entreprise, hausse: autres[0].a.hausse });
  const corps = [];
  if (hausses.length === 1) {
    corps.push('Nous avons relevé une hausse sur cet article :', ...blocArticleSeul(hausses[0]));
  } else if (hausses.length > 1) {
    corps.push('Nous avons relevé une hausse sur ces articles :', '');
    const rangees = hausses.filter((r) => r.avant && r.apres);
    const sans = hausses.filter((r) => !(r.avant && r.apres));
    const avecAvoir = rangees.some((r) => r.avoir.montant !== null) || false;
    const totalOk = avoirs && avoirs.nbSans === 0 && avoirs.total !== null ? avoirs.total : null;
    if (rangees.length >= 2) corps.push(...tableauTexte(rangees, { avecAvoir, total: totalOk }), '', TEXTES_MESSAGE.legendeTableau);
    else rangees.forEach((r, i) => corps.push(...(i ? [''] : []), ...blocArticleSeul(r)));
    if (sans.length) corps.push(...(rangees.length ? [''] : []), ...sans.map(lignePhrase));
  }
  // Les articles sans voie nouvelle (facture d'origine, baisse, hausse nulle ou illisible) gardent leurs phrases d'aujourd'hui.
  const phrases = autres.flatMap((r) => [...phrasesAutre(r), '']);
  if (phrases.length) corps.push(...(corps.length ? [''] : []), ...phrases.slice(0, -1));
  const demandes = [];
  if (hausses.length === 1) demandes.push(`Pouvons-nous revenir à ${euroHt(hausses[0].bouts.premier, hausses[0].l.unite_prix)} ?`);
  else if (hausses.length > 1) demandes.push(`Pouvons-nous revenir, pour ces ${hausses.length} articles, aux prix ${hausses.every((r) => r.avant) ? 'de la facture « avant »' : 'd’avant la hausse'} ?`);
  if (autres.length) demandes.push('Pouvons-nous en parler ?');
  // La demande d'avoir : toujours pour une hausse ; pour un article à facture d'origine seulement si son avoir se calcule.
  const avoirItems = tous.filter((r) => r.genre === 'hausse' || (r.origine && r.avoir.montant !== null));
  if (avoirItems.length) {
    const tousCalculables = avoirs && avoirs.nbSans === 0 && avoirs.total !== null && avoirItems.every((r) => r.avoir.montant !== null);
    if (!tousCalculables) demandes.push(`${TEXTES_MESSAGE.demandeAvoir} ?`);
    else if (avoirItems.length === 1 && tous.length === 1) {
      const r = avoirItems[0];
      const ligne = r.avoir.lignes.length === 1 ? r.avoir.lignes[0] : null;
      const calcul = ligne && ligne.ecart !== null && ligne.quantite !== null ? ` (écart de ${prix(ligne.ecart)} × ${quantiteUnite(ligne.quantite, r.avoir.unite ?? r.l.unite_prix)})` : '';
      demandes.push(`${TEXTES_MESSAGE.demandeAvoir} : ${prix(arrondi2(avoirs.total))} HT${calcul} ?`);
    } else if (avoirItems.length === 1) demandes.push(`${TEXTES_MESSAGE.demandeAvoir} : ${prix(arrondi2(avoirs.total))} HT ?`);
    else demandes.push(`Pouvez-vous établir un avoir de ${prix(arrondi2(avoirs.total))} HT correspondant à l’écart facturé depuis la hausse ?`);
  }
  return ['Bonjour,', '', ...corps, ...(corps.length ? [''] : []), ...demandes, '', 'Cordialement,', ...(societe ? [societe] : [])].join('\n');
}

// ------------------------------------------------------------------ Ce que l'écran dit sous la case de chaque article
/**
 * « Réf. EF-2504 · Avoir 416,80 € » : { reference (texte ou null : « Réf. – ⓘ »), avoir: { texte (montant) | null, pourquoi (la bulle) }, factureManque (le texte de la bulle « Facture non retrouvée », sinon null) }.
 * `a.factures` : { avant, apres }. La ligne reste toujours : une donnée manquante dit pourquoi.
 */
export function detailEcran(a, avoirs) {
  const r = classerArticle(a, avoirs);
  let avoirTexte = null;
  let pourquoi = r.avoir.pourquoi;
  if (r.avoir.montant !== null) avoirTexte = prix(r.avoir.montant);
  else if (r.genre === 'hausse' && r.apres && r.apres.quantite === null && (!pourquoi || pourquoi === TEXTES_AVOIR.sansLigne || pourquoi === TEXTES_AVOIR.nonLu)) pourquoi = TEXTES_MESSAGE.quantiteAbsente;
  if (avoirTexte === null && !pourquoi) pourquoi = 'Pas de montant d’avoir pour cet article : aucun écart facturé n’a été trouvé.';
  return {
    reference: r.reference, refPourquoi: TEXTES_MESSAGE.refAbsente,
    avoir: { texte: avoirTexte, pourquoi },
    factureManque: r.genre === 'hausse' && !(r.avant && r.apres) ? TEXTES_MESSAGE.factureAbsente : null,
  };
}
