// Module Trésorerie, PR 10 : les QUATRE portes de la reprise du classeur. Aucune règle métier ici : la règle est derrière les deux fonctions de la base (migration 087). Ici seulement : la FORME
// de la demande (le lot est RELU et recalculé par le moteur : empreinte et totaux), la PHRASE DE CONFIRMATION calculée côté serveur (jamais crue sur parole), puis l'appel avec des paramètres.
// Réservées à la personne qui administre l'espace (liste « titulaires » : le service du fichier tresorerie-base.js les refuse aux autres, avant d'ouvrir la base).
// Un lot est un fichier de lignes PROPRES fabriqué par le programme de lecture du classeur (scripts/tresorerie-reprise.js) : jamais le classeur lui-même, jamais un nom ni un montant dans le journal.
import { DemandeInvalide } from './tresorerie-ecritures.js';
import { ErreurPorte } from './porte-requetes.js';
import { validerLot, phraseDeConfirmation, identifiantReprise, LotInvalide } from './tresorerie-reprise.js';

export const ACTIONS_REPRISE_LECTURE = Object.freeze(['tresorerie_reprise_apercu', 'tresorerie_reprise_lire']);
export const ACTIONS_REPRISE_ECRITURE = Object.freeze(['tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler']);
export const ACTIONS_REPRISE = Object.freeze([...ACTIONS_REPRISE_LECTURE, ...ACTIONS_REPRISE_ECRITURE]);
export const LIGNES_REPRISE_MAX = 5000;
const non = () => { throw new DemandeInvalide(); };

/** Le lot reçu : relu et recalculé ; toute anomalie = une demande invalide (la phrase précise est dite par l'écran, qui connaît le fichier). */
export function lotDeDemande(v) {
  try { return validerLot(v); } catch (e) { if (e instanceof LotInvalide) return non(); throw e; }
}
const phraseAnnulation = (lot) => `ANNULER LA REPRISE ${lot}`;

export const SQL_REPRISE = Object.freeze({
  appliquer: 'select public.tresorerie_reprise_appliquer($1::jsonb, $2::boolean, $3::text) as r',
  annuler: 'select public.tresorerie_reprise_annuler($1::text, $2::text) as r',
  // Le lot est d'abord regroupé (g), PUIS on compte ses lignes retirées : une sous-requête corrélée sur h.apres, absent du « group by », est refusée par PostgreSQL (42803).
  lots: 'select g.lot, g.nb, g.quand, g.qui, '
    + '(select count(distinct a.ligne_id)::int from public.tresorerie_historique a join public.tresorerie_lignes x on x.id = a.ligne_id '
    + 'where a.action = \'retirer\' and a.apres ->> \'reprise_annulee\' = g.lot and x.archive_le is not null) as retirees '
    + 'from (select h.apres ->> \'lot\' as lot, count(*)::int as nb, min(to_char(h.quand at time zone \'Europe/Paris\', \'YYYY-MM-DD HH24:MI\')) as quand, min(h.qui) as qui, min(h.quand) as premier '
    + 'from public.tresorerie_historique h where h.action = \'reprise\' group by h.apres ->> \'lot\') g order by g.premier desc limit 200',
});
const SQL = SQL_REPRISE;
const resultat = (rows) => {
  const r = rows?.[0]?.r;
  if (r === null || typeof r !== 'object' || Array.isArray(r) || r.ok !== true) throw new Error('résultat inattendu de la base');
  return r;
};
const entierOu0 = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const liste = (v, max = 200) => (Array.isArray(v) ? v.slice(0, max) : []);
const texte = (v) => (typeof v === 'string' ? v.slice(0, 200) : null);
const GENRES = ['presente', 'conflit_sens', 'retiree_annulation', 'retiree_a_la_main'];
const CHAMPS = ['montant', 'echeance', 'paiement'];
/**
 * Des nombres, et pour ce qui demande un geste de la personne (une différence, un conflit de sens, une ligne retirée) la société et le numéro : c'est la réponse à une personne autorisée, jamais
 * le journal (le journal de la porte ne garde ni nom ni montant).
 */
function bilan(r) {
  const t = r.totaux_nouvelles ?? {};
  return {
    a_blanc: r.a_blanc === true, lot: typeof r.lot === 'string' ? r.lot : null, nb: entierOu0(r.nb), nouvelles: entierOu0(r.nouvelles), deja: entierOu0(r.deja), presentes: entierOu0(r.presentes),
    societes_creees: entierOu0(r.societes_creees), conflits_sens: entierOu0(r.conflits_sens), societes_sens_different: entierOu0(r.societes_sens_different),
    retirees_annulation: entierOu0(r.retirees_annulation), retirees_a_la_main: entierOu0(r.retirees_a_la_main),
    totaux_nouvelles: { a_payer: entierOu0(Number(t.a_payer)), a_recevoir: entierOu0(Number(t.a_recevoir)), delegation: entierOu0(Number(t.delegation)), nb_payees: entierOu0(t.nb_payees) },
    differences: liste(r.differences).filter((d) => d && typeof d.cle === 'string').map((d) => ({ cle: d.cle, societe: texte(d.societe), numero: texte(d.numero),
      champs: liste(d.champs, 5).filter((c) => c && CHAMPS.includes(c.champ)).map((c) => ({ champ: c.champ, base: texte(c.base), fichier: texte(c.fichier) })) })),
    details: liste(r.details).filter((d) => d && GENRES.includes(d.genre)).map((d) => ({ genre: d.genre, societe: texte(d.societe), numero: texte(d.numero),
      ...(d.genre === 'conflit_sens' ? { sens_fiche: texte(d.sens_fiche), sens_fichier: texte(d.sens_fichier) } : {}) })),
  };
}
/** Un titulaire qui n'est pas dans la liste des personnes autorisées DE LA BASE (tresorerie_acces) : la base refuse (acces_refuse) alors que la porte l'a laissé passer. Message à part, pas « réservé ». */
const ACCES_BASE = new ErreurPorte(403, 'reprise_acces_base', 'Tu administres l’espace mais tu n’es pas dans la liste des personnes autorisées de la trésorerie : demande à la personne qui gère la base de t’y ajouter.');
async function avecAcces(promesse) {
  try { return await promesse; } catch (e) { if (e?.code === 'P0001' && e?.detail === 'acces_refuse') throw ACCES_BASE; throw e; }
}

export const ECRITURES_REPRISE = Object.freeze({
  tresorerie_reprise_appliquer: {
    cles: ['lot', 'confirmation'],
    valider: (d) => {
      const lot = lotDeDemande(d.lot);
      if (lot.lignes.length > LIGNES_REPRISE_MAX) non();
      // La phrase est comparée PAR LA BASE (« REPRENDRE <n> LIGNES », n = les lignes réellement écrites : seule la base le sait, après avoir regardé ce qui existe déjà, sous le verrou).
      if (typeof d.confirmation !== 'string' || d.confirmation.length < 1 || d.confirmation.length > 40) { const e = new DemandeInvalide(); e.code = 'confirmation_obligatoire'; throw e; }
      return { lot, confirmation: d.confirmation };
    },
    executer: async (cx, p) => ({ reprise: bilan(resultat((await avecAcces(cx.interroger(SQL.appliquer, [JSON.stringify(p.lot), false, p.confirmation]))).rows)) }),
  },
  tresorerie_reprise_annuler: {
    cles: ['lot', 'raison', 'confirmation'],
    valider: (d) => {
      if (typeof d.lot !== 'string' || !/^[0-9a-f]{12}$/.test(d.lot)) non();
      if (typeof d.raison !== 'string' || d.raison.trim().length < 1 || d.raison.trim().length > 500) non();
      if (typeof d.confirmation !== 'string' || d.confirmation !== phraseAnnulation(d.lot)) { const e = new DemandeInvalide(); e.code = 'confirmation_obligatoire'; throw e; }
      return { lot: d.lot, raison: d.raison.trim() };
    },
    executer: async (cx, p) => {
      const r = resultat((await avecAcces(cx.interroger(SQL.annuler, [p.lot, p.raison]))).rows);
      return { annulation: { lot: p.lot, retirees: entierOu0(r.retirees), touchees: entierOu0(r.touchees), deja_retirees: entierOu0(r.deja_retirees) } };
    },
  },
});

export const LECTURES_REPRISE = Object.freeze({
  // L'aperçu : le MÊME calcul que la reprise, à blanc, dans une transaction en LECTURE SEULE (rien n'est écrit). Rend la phrase que la personne devra taper.
  tresorerie_reprise_apercu: {
    cles: ['lot'],
    valider: (d) => {
      const lot = lotDeDemande(d.lot);
      if (lot.lignes.length > LIGNES_REPRISE_MAX) non();
      return { lot };
    },
    async lire(cx, p) { return { r: resultat((await avecAcces(cx.interroger(SQL.appliquer, [JSON.stringify(p.lot), true, null]))).rows) }; },
    // La phrase porte le nombre de lignes RÉELLEMENT nouvelles (celui de la base), pas celui du fichier.
    construire(lu, p) { const a = bilan(lu.r); return { ok: true, apercu: a, phrase_confirmation: phraseDeConfirmation(a.nouvelles), identifiant: identifiantReprise(p.lot.empreinte), totaux_fichier: p.lot.totaux }; },
  },
  // Les reprises déjà faites (une ligne par lot) et la phrase de retour de chacune.
  tresorerie_reprise_lire: {
    cles: [],
    valider: () => ({}),
    async lire(cx) { return { lots: (await avecAcces(cx.interroger(SQL.lots))).rows }; },
    construire(lu) {
      return { ok: true, reprises: lu.lots.filter((x) => typeof x.lot === 'string' && /^[0-9a-f]{12}$/.test(x.lot)).map((x) => ({
        lot: x.lot, nb: entierOu0(x.nb), retirees: entierOu0(x.retirees), quand: typeof x.quand === 'string' ? x.quand : null, qui: typeof x.qui === 'string' ? x.qui : null, phrase_annulation: phraseAnnulation(x.lot) })) };
    },
  },
});
