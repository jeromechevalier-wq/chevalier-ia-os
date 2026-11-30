// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (043, idée 13, proposition A validée par Jérôme le 30/11/2026) : LOGIQUE PURE de la zone de décision
// d'une carte (Acceptée, À négocier, Changer de fournisseur). Aucun réseau, aucun écran : testée par node. L'écriture est dans hausses.js (seul fichier qui écrit).
// La règle (« en hausse », « à traiter ») est celle de la base (v_hausses_etat, migration 043) : ce fichier ne la recalcule pas, il dit quoi montrer.
import { formater } from './formats.js';
import { filtresParDefaut } from './filtrage.js';

/** Les trois décisions, dans l'ordre des boutons, avec leurs libellés (ceux du dessin validé). */
export const BOUTONS_DECISION = Object.freeze([
  Object.freeze({ decision: 'acceptee', libelle: '✓ Acceptée' }),
  Object.freeze({ decision: 'a_negocier', libelle: '☎ À négocier' }),
  Object.freeze({ decision: 'changer_fournisseur', libelle: '⇄ Changer de fournisseur' }),
]);
export const LIBELLES_DECISION = Object.freeze(Object.fromEntries(BOUTONS_DECISION.map((b) => [b.decision, b.libelle])));
/** Une couleur par décision (jetons du thème dans css/tableauachats.css) : Acceptée vert (--succes), À négocier orange (--attention), Changer rouge (--retard). */
export const CLASSES_PASTILLE = Object.freeze({ acceptee: 'ta-hausse-acceptee', a_negocier: 'ta-hausse-negocier', changer_fournisseur: 'ta-hausse-changer' });
export const TEXTE_RETIRE_FILTRES = 'Retire les filtres pour décider';
export const TEXTE_CHANGER = 'changer';
export const TEXTE_EN_COURS = 'Enregistrement…';

const arrondi = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
/** Le prix envoyé à la porte (relecture Fable B3) : arrondi à 4 décimales ; la base compare avec une tolérance de 0,0001. */
export const prixEnvoye = (n) => arrondi(n, 4);
/** Même prix à 4 décimales près (0,0001 de tolérance, comme la base). */
export const memePrix = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(arrondi(a, 4) - arrondi(b, 4)) <= 0.0001 + 1e-9;

/** Jour de Paris d'un horodatage (AAAA-MM-JJ) ; une date sans heure reste telle quelle. */
export function jourParis(v) {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
}
/** « JJ/MM » d'un horodatage, à l'heure de Paris. */
export const jjmm = (v) => { const j = jourParis(v); return j ? `${j.slice(8, 10)}/${j.slice(5, 7)}` : ''; };

/** Prénom tiré d'une adresse : la partie avant « @ », coupée au premier point, tiret ou chiffre, avec une majuscule (« alice.martin@… » → « Alice »). */
export function prenomDe(email) {
  const e = String(email ?? '').trim().toLowerCase();
  const local = e.includes('@') ? e.slice(0, e.indexOf('@')) : '';
  const debut = local.split(/[._\-+0-9]/)[0];
  return debut ? debut.charAt(0).toUpperCase() + debut.slice(1) : 'quelqu’un';
}
/** « par toi » si c'est la personne connectée (sans tenir compte des majuscules), sinon « par <prénom> ». */
export function parQui(decidePar, moi) {
  const q = String(decidePar ?? '').trim().toLowerCase();
  if (moi && q && q === String(moi).trim().toLowerCase()) return 'par toi';
  return `par ${prenomDe(q)}`;
}

/** Vrai si un filtre du haut empêche de décider : une Période autre que « 12 mois glissants », ou un filtre Chantier. */
export function filtresBloquent(filtres, t = undefined) {
  const f = filtres ?? {};
  if (f.chantier) return true;
  const d = filtresParDefaut(t).periode, p = f.periode;
  if (!p) return false;
  return !(p.type === d.type && p.du === d.du && p.au === d.au);
}

const prix = (v, unite) => `${formater(v, 'prix')}${unite ? ` / ${unite}` : ''}`;
/**
 * La phrase au-dessus des boutons quand une décision existe mais que l'article est de nouveau « à traiter » : le prix a remonté (dessin validé), sinon le
 * rapprochement a changé (autre référence ou autre coefficient), sinon la décision parle d'une période sortie des 12 mois.
 */
export function phraseRetour(hausse, unite = '') {
  if (!hausse || !hausse.decision || !hausse.a_traiter) return null;
  const quand = jjmm(hausse.decide_le);
  if (Number.isFinite(hausse.prix_dernier) && Number.isFinite(hausse.prix_decision) && arrondi(hausse.prix_dernier, 6) > arrondi(hausse.prix_decision, 6)) {
    return `Le prix a remonté depuis la décision du ${quand} (${formater(hausse.prix_decision, 'prix')} → ${prix(hausse.prix_dernier, unite)})`;
  }
  if (hausse.article_reference_id !== hausse.reference_decision || hausse.coefficient !== hausse.coefficient_decision) {
    return `Le rapprochement de l’article a changé depuis la décision du ${quand} : le prix comparé n’est plus le même`;
  }
  return `La décision du ${quand} portait sur un prix sorti des 12 derniers mois`;
}

/**
 * Ce que montre la zone d'une carte. `hausse` : la ligne de v_hausses_etat de l'article (ou rien) ; `carte` : les chiffres de la carte (date et prix du dernier achat) ;
 * `ouvert` : la personne a cliqué « changer » sur la pastille. Rend :
 *  - { genre: 'rien' } : pas de ligne dans la base, ou pas en hausse ;
 *  - { genre: 'pastille', pastille } : décision en cours, rien à revoir ;
 *  - { genre: 'filtres', phrase } : il faudrait décider, mais un filtre ou un écart entre la carte et la base l'empêche (« Retire les filtres pour décider ») ;
 *  - { genre: 'boutons', phrase, actuelle } : les trois boutons (actuelle : la décision en cours quand on change d'avis).
 */
export function etatZone({ hausse, carte, filtres, moi = '', ouvert = false, t = undefined } = {}) {
  if (!hausse || hausse.en_hausse !== true) return { genre: 'rien' };
  const pastille = hausse.decision && Object.hasOwn(LIBELLES_DECISION, hausse.decision)
    ? { decision: hausse.decision, libelle: LIBELLES_DECISION[hausse.decision], classe: CLASSES_PASTILLE[hausse.decision], qui: parQui(hausse.decide_par, moi), quand: jjmm(hausse.decide_le) }
    : null;
  if (!hausse.a_traiter && pastille && !ouvert) return { genre: 'pastille', pastille };
  const phrase = phraseRetour(hausse, carte?.unite ?? '');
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
