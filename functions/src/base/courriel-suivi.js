// Gabarit « fenêtre e-mail », PR E5 : la LECTURE `courriel_suivi` du service d'écran `courriel_`. Pour l'écran d'un usage : parmi ces références de gestes métier (pour une hausse : les `appel_id`
// des contacts notés), lesquelles viennent d'un e-mail PARTI, quand et à qui. Le fil d'un article écrit alors « (e-mail envoyé) » au lieu de « (message copié) ».
// UNE lecture, par la vue `v_courriels_envois` de la migration 231 (droit de lecture du rôle de la porte, sécurité par ligne : cet espace, écran seulement). Rien n'est écrit, aucune table n'est touchée.
// Les gardes (écran seulement, compte autorisé, usage connu et permis à ce compte) sont dans courriel-app.js, qui joue cette lecture dans une transaction en lecture seule.

/** Nombre maximum de références demandées d'un coup. */
export const MAX_REFERENCES_SUIVI = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Vrai si `references` est une liste d'au plus 200 identifiants. */
export const referencesValides = (references) => Array.isArray(references) && references.length <= MAX_REFERENCES_SUIVI && references.every((x) => typeof x === 'string' && UUID.test(x));

const SQL_SUIVI = `select v.reference_metier::text as reference, v.parti_le, v.destinataires
  from public.v_courriels_envois v
 where v.usage = $1::text and v.etat = 'parti' and v.reference_metier = any($2::uuid[])
 order by v.parti_le, v.envoi_id`;

const date = (v) => { const t = v instanceof Date ? v : new Date(v); return Number.isNaN(t.getTime()) ? null : t.toISOString(); };

/** Les e-mails partis de l'usage `nomUsage` dont le geste métier a rendu l'une de ces références : [{ reference, parti_le (ISO), destinataires }]. */
export async function lireSuivi(cx, nomUsage, references) {
  const lignes = (await cx.interroger(SQL_SUIVI, [nomUsage, [...new Set(references.map((x) => x.toLowerCase()))]])).rows ?? [];
  return lignes.map((l) => ({ reference: String(l.reference), parti_le: date(l.parti_le), destinataires: Array.isArray(l.destinataires) ? l.destinataires.map(String) : [] }));
}
