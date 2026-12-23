// Code partagé des modules Achats (machine à calculer les hausses, étape 4) : la PARTIE PURE de l'écran de négociation qui lit les carnets : « Avoir demandé », « Enjeu par an (estimation) », les
// deux cases du haut, les factures citées, « Montant changé depuis la copie ». Aucun DOM, aucun réseau. Aucun coût calculé : les montants viennent de la base ; seules additions, celles des
// articles d'un même fournisseur (la même règle que `messageCarnets` : un avoir négatif n'enlève rien aux autres). Une valeur inconnue reste vide avec sa raison, jamais 0.
// Exemple à 100 € : 50 unités achetées à 104 € : avoir demandé 200 € ; 165 unités sur 12 mois : enjeu 660 € par an.
import { formater, nombre } from './formats-prix.js';
import { MOTS_COUT_HAUSSES, dateCourte, raisonCarnet } from './cout-hausses-mots.js';
import { TEXTES_CHAMPS } from './champs-reference.js';
import { FORMULE_ENJEU, PHRASE_ESTIMATION, RAISONS_ENJEU, expliquerEnjeu, expliquerLigneEnjeu, precisionReference } from './enjeu-mots.js';
import { TEXTES_MESSAGE_CARNETS } from './negociation-message-carnets.js';
import { jourParis } from './qui-quand.js';
import { libelleUniteAchat } from './unite-achat.js';

export const TEXTES_CARNETS_ECRAN = Object.freeze({
  avoir: TEXTES_CHAMPS.avoir, enjeu: TEXTES_CHAMPS.enjeu, pasDAvoir: TEXTES_CHAMPS.pasDAvoir,
  titreCours: 'En négociation : avoir demandé',
  titreADecider: 'À décider : coût de la hausse récente', // nom validé le 23/12/2026 ; la date de départ est dans la bulle
  bulleAvoir: 'Ce que tu as payé en plus depuis la date de référence de chaque article : (prix payé − prix de référence) × quantité. Un article sans avoir à demander n’enlève rien aux autres.',
  bulleCout: 'Ce que ces hausses ont coûté depuis le début de l’année : (prix payé − prix en vigueur au 1er janvier) × quantité.',
  enjeuPasInstalle: RAISONS_ENJEU.pas_installe,
  bulleEnjeuCours: `Pour chaque article : (prix d’aujourd’hui − son prix de référence) × la quantité achetée en 12 mois. Puis on additionne. Le ⓘ de chaque article montre ses chiffres. ${PHRASE_ESTIMATION}`,
  bulleEnjeuDecider: `Pour chaque article : ${FORMULE_ENJEU}. Puis on additionne. Clique sur le calcul d’une ligne pour voir ses chiffres. ${PHRASE_ESTIMATION}`,
  montantInconnu: 'montant inconnu, l’article est cité sans montant.',
  detailIncomplet: 'détail incomplet, les achats cités ne font pas le total de l’avoir.',
  ancienCalcul: 'négociation ouverte avant le nouveau calcul : le message garde l’ancien. Écris sa date de référence pour passer au nouveau.',
});

const centimes = (n) => Math.round(n * 100);
const somme = (valeurs) => valeurs.reduce((t, v) => t + centimes(v), 0) / 100;
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
/** « 200,00 € », « −60,00 € », « 0 € ». */
export const texteMontant = (v) => (v === 0 ? formater(0, 'euros0') : formater(v, 'euros2').replace(/^-/, '−'));
/** « ≈ 660 € », « moins de 1 € », « 0 € ». */
export const texteEnjeu = (v) => (v === 0 ? formater(0, 'euros0') : Math.abs(v) < 1 ? 'moins de 1 €' : `≈ ${formater(v, 'euros0')}`);
/** Pourquoi rien n'est là quand les carnets ne sont pas lus ; null quand ils le sont. */
export const raisonLecture = (lus) => (lus?.lecture === 'ok' ? null : lus?.lecture === 'absente' ? MOTS_COUT_HAUSSES.pas_installe : MOTS_COUT_HAUSSES.lecture_impossible);

/** Un montant à écrire : { valeur (nombre ou null), texte (null si inconnu), raison (à la place du montant, ou à côté : `aCote`) }. */
const connu = (valeur, texte, aCote = null) => ({ valeur, texte, raison: null, aCote });
const inconnu = (raison) => ({ valeur: null, texte: null, raison, aCote: null });

/** « Avoir demandé » d'une négociation, lu dans son carnet. Négatif ou nul : « Pas d'avoir demandé » (les mêmes mots que le message). */
export function avoirDe(carnets, decisionId) {
  const pourquoi = raisonLecture(carnets);
  if (pourquoi) return inconnu(pourquoi);
  const c = carnets.parDecision.get(String(decisionId));
  if (!c) return inconnu(MOTS_COUT_HAUSSES.sans_carnet);
  const total = nombre(c.total_euros);
  // Le pourcentage n'est pas montré sur cet écran : son absence ne se dit pas.
  const { pourcentage: _p, ...sansPourcentage } = c;
  const autre = (carnets.lignes.get(String(c.carnet_id)) ?? []).find((l) => l.compte === false && l.unite_normalisee !== c.unite_normalisee) ?? null;
  const enMot = (l) => ({ ...l, unite_normalisee: libelleUniteAchat(l.unite_normalisee) || null }); // la base range « u », « m2 » : à l'écran, « unité », « m² »
  const raison = raisonCarnet(enMot(sansPourcentage), { ligneHorsUnite: autre && enMot(autre) })?.replace(' de unité ', ' d’unité ');
  if (total === null) return inconnu(raison || TEXTES_CHAMPS.avoirInconnu);
  return connu(total, total > 0 ? texteMontant(total) : TEXTES_MESSAGE_CARNETS.pasDAvoir, raison);
}
/** « Enjeu par an (estimation) » d'une négociation : il part du prix de référence de la négociation. La bulle (`aCote`) garde une phrase par ligne. */
export function enjeuDe(lus, decisionId) {
  const pourquoi = raisonLecture(lus);
  if (pourquoi) return inconnu(pourquoi);
  const c = lus.parDecision.get(String(decisionId));
  if (!c) return inconnu(MOTS_COUT_HAUSSES.sans_carnet);
  const v = nombre(c.enjeu_an);
  if (v !== null) {
    const x = expliquerEnjeu({ prixAvant: c.prix_reference, prixActuel: c.dernier_prix, quantite: c.quantite_12_mois, enjeu: v, unite: c.unite_normalisee, nomAvant: 'Prix de référence',
      precisionAvant: precisionReference({ origine: c.origine_reference, date: c.reference_date, numero: lus.factures?.get(String(c.reference_facture_id))?.numero }) });
    return connu(v, texteEnjeu(v), x ? x.lignes.join('\n') : TEXTES_CARNETS_ECRAN.bulleEnjeuCours);
  }
  if (c.etat === 'sans_carnet' || c.etat === 'sans_prix') return inconnu(raisonCarnet(c));
  return inconnu(lus.complet ? TEXTES_CHAMPS.enjeuInconnu : TEXTES_CARNETS_ECRAN.enjeuPasInstalle);
}
/**
 * « Enjeu par an (estimation) » d'une hausse à décider : il part du prix d'AVANT LA HAUSSE (v_enjeux_hausses, 170), jamais du prix au 1er janvier : une vieille hausse garde son enjeu tant qu'elle
 * n'est pas réglée. `court` : le calcul en quelques mots, écrit sous le montant ; `aCote` : l'explication complète, une phrase par ligne.
 */
export function enjeuADecider(annuels, articleId) {
  const lus = annuels?.enjeux;
  if (lus?.lecture !== 'ok') return inconnu(lus?.lecture === 'absente' ? RAISONS_ENJEU.pas_installe : RAISONS_ENJEU.illisible);
  const l = lus.parArticle.get(String(articleId));
  const v = nombre(l?.enjeu_an);
  if (v === null) return inconnu(RAISONS_ENJEU[l?.etat] ?? RAISONS_ENJEU.sans_achat);
  const x = expliquerLigneEnjeu(l);
  return { ...connu(v, texteEnjeu(v), x ? x.lignes.join('\n') : TEXTES_CARNETS_ECRAN.bulleEnjeuDecider), court: x?.court ?? null };
}

/** Le total de plusieurs montants : { valeur, texte, raison, sans (nombre sans montant), raisons }. Aucun article : 0 ; aucun montant connu : la raison. */
function reunir(montants, { ajouter = (v) => v, ecrire }) {
  const connus = montants.filter((m) => m.valeur !== null);
  const raisons = [...new Set(montants.filter((m) => m.valeur === null).map((m) => m.raison))];
  if (montants.length && !connus.length) return { valeur: null, texte: null, raison: raisons.join(' '), sans: montants.length, raisons };
  const valeur = somme(connus.map((m) => ajouter(m.valeur)));
  return { valeur, texte: ecrire(valeur, connus.length), raison: null, sans: montants.length - connus.length, raisons };
}
/** Les deux montants de la case de gauche (et de « Pour toi seulement ») : les négociations en cours. */
export const totauxEnCours = (carnets, ids) => ({
  nb: ids.length,
  montant: reunir(ids.map((id) => avoirDe(carnets, id)), { ajouter: (v) => Math.max(v, 0), ecrire: (v, n) => (n && v === 0 ? TEXTES_MESSAGE_CARNETS.pasDAvoir : texteMontant(v)) }),
  enjeu: reunir(ids.map((id) => enjeuDe(carnets, id)), { ecrire: texteEnjeu }),
});
/** Les deux montants de la case de droite : les hausses à décider, depuis le 1er janvier. */
export const totauxADecider = (annuels, articles) => ({
  nb: articles.length,
  montant: reunir(articles.map((id) => {
    const pourquoi = raisonLecture(annuels);
    const c = annuels?.parArticle?.get(String(id));
    const v = pourquoi || !c ? null : nombre(c.total_euros);
    return v !== null ? connu(v, texteMontant(v)) : inconnu(pourquoi ?? (c ? raisonCarnet(c) || TEXTES_CHAMPS.avoirInconnu : MOTS_COUT_HAUSSES.article_sans_carnet));
  }), { ecrire: texteMontant }),
  enjeu: reunir(articles.map((id) => enjeuADecider(annuels, id)), { ecrire: texteEnjeu }),
});
/**
 * Ce que résume la carte « Négociations » de la fiche d'un fournisseur (23/12/2026) : l'« Avoir demandé » des négociations en cours (étape 7 des hausses) et l'« Enjeu par an (estimation) » des DEUX cases
 * de l'écran Négociations, jamais un autre calcul. `avoir` : le montant de la case de gauche, tel quel.
 * `lu` : les statuts des hausses ont été lus. Rend { lu, enCours, aDecider }, chacun { nb, total (null : aucun montant connu), sansCalcul, raisons (sans point final) }.
 */
export function chiffresCarte({ lu, enCours, aDecider }) {
  const de = ({ nb, enjeu }) => ({ nb, total: enjeu.valeur, sansCalcul: enjeu.sans, raisons: enjeu.raisons.map((x) => String(x ?? '').replace(/\.$/, '')) });
  return { lu, enCours: de(enCours), aDecider: de(aDecider), avoir: enCours.montant };
}
/** La bulle d'un total : sa phrase, puis « 1 article sans calcul : … » s'il en manque. */
export const bulleTotal = (phrase, t) => (t.sans && t.valeur !== null ? `${phrase} ${pluriel(t.sans, 'article', 'articles')} sans calcul : ${t.raisons.join(' ')}` : phrase);

/** Les achats comptés d'une négociation, du plus ancien au plus récent. */
export const achatsComptes = (carnets, decisionId) => (carnets?.lignes?.get(String(carnets.parDecision.get(String(decisionId))?.carnet_id)) ?? []).filter((l) => l.compte === true && !l.archive_le)
  .sort((a, b) => String(a.date_achat).localeCompare(String(b.date_achat)) || String(a.facture_arrivee_le ?? '').localeCompare(String(b.facture_arrivee_le ?? '')));
/** A-t-elle un carnet lu (donc le nouveau message) ? */
export const aUnCarnet = (carnets, decisionId) => carnets?.lecture === 'ok' && Boolean(carnets.parDecision.get(String(decisionId))?.carnet_id);
/** Les factures que cite le message d'une négociation : ses achats comptés et la facture du prix de référence (jamais avec un prix tapé ou convenu : le message ne la cite pas). */
export function facturesDuCarnet(carnets, decisionId) {
  const c = carnets.parDecision.get(String(decisionId));
  const facture = (id, date) => ({ factureId: String(id), numero: carnets.factures.get(String(id))?.numero ?? null, date });
  return [...(c.reference_facture_id && c.origine_reference !== 'tape' && c.origine_reference !== 'prix_convenu' ? [facture(c.reference_facture_id, c.reference_date)] : []),
    ...achatsComptes(carnets, decisionId).filter((l) => l.facture_id).map((l) => facture(l.facture_id, l.date_achat))];
}

/**
 * « Montant changé depuis la copie du message du 22/12 : 500,00 € → 450,00 € » : une phrase par copie dont le total n'est plus le même. Les négociations copiées ensemble portent la même heure
 * (`copie_le`) : on compare leurs totaux ensemble, comme dans le message copié. Un montant inconnu d'un côté : rien n'est dit (on ne peut pas comparer).
 */
export function montantsChanges(carnets, ids) {
  if (carnets?.lecture !== 'ok') return [];
  const copies = new Map();
  for (const id of ids) {
    const c = carnets.parDecision.get(String(id));
    if (c?.copie_le) copies.set(c.copie_le, [...(copies.get(c.copie_le) ?? []), c]);
  }
  return [...copies].sort(([a], [b]) => String(a).localeCompare(String(b))).flatMap(([le, lignes]) => {
    const total = (cle) => (lignes.some((c) => nombre(c[cle]) === null) ? null : somme(lignes.map((c) => Math.max(nombre(c[cle]), 0))));
    const avant = total('copie_total_euros'), apres = total('total_euros');
    if (avant === null || apres === null || centimes(avant) === centimes(apres)) return [];
    const jour = jourParis(le);
    return [`Montant changé depuis la copie du message du ${jour.slice(8, 10)}/${jour.slice(5, 7)} : ${formater(avant, 'euros2')} → ${formater(apres, 'euros2')}`];
  });
}
