// Module Trésorerie, PR 10 : les QUATRE portes de la reprise du classeur. Aucune règle métier ici : la règle est derrière les deux fonctions de la base (migration 087). Ici seulement : la FORME
// de la demande (le lot est RELU et recalculé par le moteur : empreinte et totaux), la PHRASE DE CONFIRMATION calculée côté serveur (jamais crue sur parole), puis l'appel avec des paramètres.
// Réservées à la personne qui administre l'espace (liste « titulaires » : le service du fichier tresorerie-base.js les refuse aux autres, avant d'ouvrir la base).
// Un lot est un fichier de lignes PROPRES fabriqué par le programme de lecture du classeur (scripts/tresorerie-reprise.js) : jamais le classeur lui-même, jamais un nom ni un montant dans le journal.
import { DemandeInvalide } from './tresorerie-ecritures.js';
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

const SQL = Object.freeze({
  appliquer: 'select public.tresorerie_reprise_appliquer($1::jsonb, $2::boolean) as r',
  annuler: 'select public.tresorerie_reprise_annuler($1::text, $2::text) as r',
  lots: 'select h.apres ->> \'lot\' as lot, count(*)::int as nb, min(to_char(h.quand at time zone \'Europe/Paris\', \'YYYY-MM-DD HH24:MI\')) as quand, min(h.qui) as qui, '
    + 'count(*) filter (where l.archive_le is not null)::int as retirees from public.tresorerie_historique h left join public.tresorerie_lignes l on l.id = h.ligne_id '
    + 'where h.action = \'reprise\' group by h.apres ->> \'lot\' order by min(h.quand) desc limit 200',
});
const resultat = (rows) => {
  const r = rows?.[0]?.r;
  if (r === null || typeof r !== 'object' || Array.isArray(r) || r.ok !== true) throw new Error('résultat inattendu de la base');
  return r;
};
const entierOu0 = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const liste = (v) => (Array.isArray(v) ? v.slice(0, 500) : []);
/** Seulement des nombres et des clés : jamais un nom de société, jamais un montant isolé, jamais un texte venu de la base. */
function bilan(r) {
  const t = r.totaux_nouvelles ?? {};
  return {
    a_blanc: r.a_blanc === true, lot: typeof r.lot === 'string' ? r.lot : null, nb: entierOu0(r.nb), nouvelles: entierOu0(r.nouvelles), deja: entierOu0(r.deja), presentes: entierOu0(r.presentes),
    societes_creees: entierOu0(r.societes_creees), societes_sens_different: entierOu0(r.societes_sens_different),
    totaux_nouvelles: { a_payer: entierOu0(Number(t.a_payer)), a_recevoir: entierOu0(Number(t.a_recevoir)), delegation: entierOu0(Number(t.delegation)), nb_payees: entierOu0(t.nb_payees) },
    differences: liste(r.differences).filter((d) => d && typeof d.cle === 'string').map((d) => ({ cle: d.cle, champs: Array.isArray(d.champs) ? d.champs.filter((c) => ['montant', 'echeance', 'paiement'].includes(c)) : [] })),
    cles_presentes: liste(r.cles_presentes).filter((c) => typeof c === 'string'),
  };
}

export const ECRITURES_REPRISE = Object.freeze({
  tresorerie_reprise_appliquer: {
    cles: ['lot', 'confirmation'],
    valider: (d) => {
      const lot = lotDeDemande(d.lot);
      if (lot.lignes.length > LIGNES_REPRISE_MAX) non();
      if (typeof d.confirmation !== 'string' || d.confirmation !== phraseDeConfirmation(lot)) { const e = new DemandeInvalide(); e.code = 'confirmation_obligatoire'; throw e; }
      return { lot };
    },
    executer: async (cx, p) => ({ reprise: bilan(resultat((await cx.interroger(SQL.appliquer, [JSON.stringify(p.lot), false])).rows)) }),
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
      const r = resultat((await cx.interroger(SQL.annuler, [p.lot, p.raison])).rows);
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
    async lire(cx, p) { return { r: resultat((await cx.interroger(SQL.appliquer, [JSON.stringify(p.lot), true])).rows) }; },
    construire(lu, p) { return { ok: true, apercu: bilan(lu.r), phrase_confirmation: phraseDeConfirmation(p.lot), identifiant: identifiantReprise(p.lot.empreinte), totaux_fichier: p.lot.totaux }; },
  },
  // Les reprises déjà faites (une ligne par lot) et la phrase de retour de chacune.
  tresorerie_reprise_lire: {
    cles: [],
    valider: () => ({}),
    async lire(cx) { return { lots: (await cx.interroger(SQL.lots)).rows }; },
    construire(lu) {
      return { ok: true, reprises: lu.lots.filter((x) => typeof x.lot === 'string' && /^[0-9a-f]{12}$/.test(x.lot)).map((x) => ({
        lot: x.lot, nb: entierOu0(x.nb), retirees: entierOu0(x.retirees), quand: typeof x.quand === 'string' ? x.quand : null, qui: typeof x.qui === 'string' ? x.qui : null, phrase_annulation: phraseAnnulation(x.lot) })) };
    },
  },
});
