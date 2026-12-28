// L'usage « hausse_fournisseur » de l'envoi d'un e-mail depuis l'écran (gabarit « fenêtre e-mail », E5) : le message d'une hausse de prix, envoyé au fournisseur depuis la fenêtre « Contacter ».
// Qui : un compte qui peut faire les gestes des Achats (compte autorisé : contrôlé par le cœur ; un module des Achats allumé ; Achats pas réservés à un autre compte).
// Sujet : UN fournisseur et les négociations cochées (identifiants triés : deux demandes du même sujet rendent le même objet, pour la règle des 10 minutes).
// Pièces proposées par l'appli : des factures de CET espace ET de CE fournisseur, par leur identifiant seulement (le chemin du fichier est lu dans la base, jamais dans la demande).
// Pièces ajoutées par la personne : permises. Geste métier : `noter_contacts_groupes` (la fonction de la base que « Copier » joue déjà), dans la transaction de l'issue « parti ».
// La forme d'un usage est décrite dans courriel-usages.js.
import { RefusUsage } from './courriel-usages.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Nombre maximum de négociations d'un même e-mail (un fournisseur a rarement plus de quelques articles en hausse à la fois). */
export const MAX_NEGOCIATIONS_COURRIEL = 50;

// Les négociations demandées, avec le fournisseur de leur article. La sécurité par ligne de la base ne montre que celles de l'espace de l'appelant.
const SQL_NEGOCIATIONS = `select d.id::text as id, a.fournisseur_id::text as fournisseur_id, d.decision, d.archive_le
  from public.decisions_hausses d join public.articles_fournisseur a on a.id = d.article_fournisseur_id
 where d.id = any($1::uuid[])`;
// Les factures demandées : de cet espace (sécurité par ligne) ET de ce fournisseur, non supprimées : une facture supprimée (206) est cachée de la vue `factures`, et une ancienne archivée est écartée par `archivee_le`.
const SQL_FACTURES = `select f.id::text as id, f.numero, f.fichier_path
  from public.factures f
 where f.id = any($1::uuid[]) and f.fournisseur_id = $2::uuid and f.archivee_le is null`;
const SQL_GESTE = 'select public.noter_contacts_groupes($1::uuid[], $2::text) as r';

/** Le nom de la pièce dans l'e-mail : « Facture FA-2026-0412.pdf » (le cœur le nettoie et le borne) ; sans numéro lisible : « Facture.pdf ». */
export function nomPieceFacture(numero) {
  const n = String(numero ?? '').replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return n ? `Facture ${n}.pdf` : 'Facture.pdf';
}

export const usageHausseFournisseur = Object.freeze({
  nom: 'hausse_fournisseur',
  /** Les mêmes gardes que les gestes des Achats : `outils.achatsFermes(qui)` doit répondre « non » (faux). Outil absent, panne, ou toute autre réponse : refus. */
  async peutEnvoyer({ qui, outils }) {
    return typeof outils?.achatsFermes === 'function' && (await outils.achatsFermes(qui)) === false;
  },
  /** { fournisseur_id, decision_ids } : un fournisseur, 1 à 50 négociations, sans doublon ; rendu en minuscules, identifiants triés. Toute autre clé : refus. */
  cible(cible) {
    if (cible === null || typeof cible !== 'object' || Array.isArray(cible)) return null;
    const cles = Object.keys(cible);
    if (cles.length !== 2 || !cles.includes('fournisseur_id') || !cles.includes('decision_ids')) return null;
    const { fournisseur_id: f, decision_ids: ids } = cible;
    if (typeof f !== 'string' || !UUID.test(f)) return null;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_NEGOCIATIONS_COURRIEL || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return null;
    const tries = [...new Set(ids.map((x) => x.toLowerCase()))].sort();
    if (tries.length !== ids.length) return null;
    return { fournisseur_id: f.toLowerCase(), decision_ids: tries };
  },
  /**
   * Le sujet : chaque négociation existe dans cet espace, est encore « à négocier » (ni archivée ni terminée) et son article est de CE fournisseur ; sinon `usage_refuse`.
   * Les pièces : chaque facture est de cet espace et de ce fournisseur, et a un fichier ; sinon `piece_refusee`. Rendues dans l'ordre demandé.
   */
  async controler(cx, { cible, pieces }) {
    const lues = (await cx.interroger(SQL_NEGOCIATIONS, [cible.decision_ids])).rows;
    const parId = new Map(lues.map((l) => [String(l.id).toLowerCase(), l]));
    for (const id of cible.decision_ids) {
      const l = parId.get(id);
      if (!l || String(l.fournisseur_id ?? '').toLowerCase() !== cible.fournisseur_id || l.decision !== 'a_negocier' || l.archive_le !== null) throw new RefusUsage('usage_refuse');
    }
    if (!pieces.length) return { pieces: [] };
    const factures = (await cx.interroger(SQL_FACTURES, [pieces, cible.fournisseur_id])).rows;
    const parFacture = new Map(factures.map((f) => [String(f.id).toLowerCase(), f]));
    return {
      pieces: pieces.map((id) => {
        const f = parFacture.get(String(id).toLowerCase());
        const chemin = typeof f?.fichier_path === 'string' ? f.fichier_path.trim() : '';
        if (!f || !chemin) throw new RefusUsage('piece_refusee');
        return { id, nom: nomPieceFacture(f.numero), chemin };
      }),
    };
  },
  piecesAjoutees: true,
  /** Le contact est noté par la fonction de la base que « Copier » joue déjà ; elle rend la référence de cet envoi (`appel_id`), ou rien si le contact du jour était déjà noté. */
  async geste(cx, { cible, qui }) {
    const r = (await cx.interroger(SQL_GESTE, [cible.decision_ids, qui])).rows[0]?.r;
    return typeof r === 'string' && UUID.test(r) ? r : null;
  },
});
