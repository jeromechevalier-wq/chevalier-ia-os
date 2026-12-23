// Code partagé des modules Achats (machine à calculer les hausses, étape 4) : la PARTIE PURE de l'écran de négociation qui lit les carnets : « Avoir demandé », « Enjeu par an (estimation) », les
// deux cases du haut, les factures citées, « Montant changé depuis la copie ». Aucun DOM, aucun réseau. Aucun coût calculé : les montants viennent de la base ; seules additions, celles des
// articles d'un même fournisseur (la même règle que `messageCarnets` : un avoir négatif n'enlève rien aux autres). Une valeur inconnue reste vide avec sa raison, jamais 0.
// Exemple à 100 € : 50 unités achetées à 104 € : avoir demandé 200 € ; 165 unités sur 12 mois : enjeu 660 € par an.
import { formater, nombre } from './formats-prix.js';
import { MOTS_COUT_HAUSSES, dateCourte, raisonCarnet } from './cout-hausses-mots.js';
import { TEXTES_CHAMPS, bulleEnjeu } from './champs-reference.js';
import { TEXTES_MESSAGE_CARNETS } from './negociation-message-carnets.js';
import { jourParis } from './qui-quand.js';
import { libelleUniteAchat } from './unite-achat.js';

export const TEXTES_CARNETS_ECRAN = Object.freeze({
  avoir: TEXTES_CHAMPS.avoir, enjeu: TEXTES_CHAMPS.enjeu, pasDAvoir: TEXTES_CHAMPS.pasDAvoir,
  titreCours: 'En négociation : avoir demandé',
  titreADecider: (depuis) => `Hausses à décider depuis le ${dateCourte(depuis)}`,
  bulleAvoir: 'Ce que tu as payé en plus depuis la date de référence de chaque article : (prix payé − prix de référence) × quantité. Un article sans avoir à demander n’enlève rien aux autres.',
  bulleCout: 'Ce que ces hausses ont coûté depuis le début de l’année : (prix payé − dernier prix payé avant) × quantité.',
  enjeuPasInstalle: 'L’enjeu par an n’est pas encore installé dans la base de cette maison.',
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
function enjeuDUneLigne(lus, c, sansLigne) {
  const pourquoi = raisonLecture(lus);
  if (pourquoi) return inconnu(pourquoi);
  if (!c) return inconnu(sansLigne);
  const v = nombre(c.enjeu_an);
  if (v !== null) return connu(v, texteEnjeu(v), bulleEnjeu({ enjeu: v, quantite: c.quantite_12_mois, unite: c.unite_normalisee }));
  if (c.etat === 'sans_carnet' || c.etat === 'sans_prix') return inconnu(raisonCarnet(c));
  return inconnu(lus.complet ? TEXTES_CHAMPS.enjeuInconnu : TEXTES_CARNETS_ECRAN.enjeuPasInstalle);
}
/** « Enjeu par an (estimation) » d'une négociation. */
export const enjeuDe = (carnets, decisionId) => enjeuDUneLigne(carnets, carnets?.parDecision?.get(String(decisionId)), MOTS_COUT_HAUSSES.sans_carnet);
/** « Enjeu par an (estimation) » d'un article à décider (son carnet de l'année). */
export const enjeuADecider = (annuels, articleId) => enjeuDUneLigne(annuels, annuels?.parArticle?.get(String(articleId)), MOTS_COUT_HAUSSES.article_sans_carnet);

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
