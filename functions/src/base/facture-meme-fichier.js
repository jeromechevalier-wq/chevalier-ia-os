// « Le même fichier est-il déjà une facture ? » (07/12/2026 : une même facture arrivée par Courrier ET par « + Facture » avait fait deux fiches).
// Quelle que soit la voie d'arrivée, un PDF d'Achats est rangé sous `factures/` : on cherche les fichiers de CONTENU identique, puis le scan qui les désigne.
// `cx` : la connexion de la transaction de l'appelant (rôle `porte`). Le verrou sur l'empreinte du fichier dure jusqu'à la fin de la transaction : deux arrivées au même instant passent l'une après l'autre.
import { createHash } from 'node:crypto';

const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended(\'facture_fichier:\' || coalesce(current_setting(\'app.espace_id\', true), \'\') || \':\' || $1, 0))';
const SQL_SCAN = 'select s.id, s.facture_id, s.cree_le from public.factures_scans s where s.fichier_path = any($1::text[]) and s.facture_id is not null order by s.rang limit 1';

/** Rend { id (du scan), facture_id, cree_le } ou null. Un stockage qui ne sait pas comparer les contenus : null, sans aucune requête. */
export async function factureDuMemeFichier(cx, { stockage, bucket, contenu }) {
  if (typeof stockage?.memeContenu !== 'function') return null;
  await cx.interroger(SQL_VERROU, [createHash('sha256').update(contenu).digest('hex')]);
  const chemins = (await stockage.memeContenu(bucket, 'factures/', contenu)).map((n) => n.slice('factures/'.length));
  if (!chemins.length) return null;
  return (await cx.interroger(SQL_SCAN, [chemins])).rows[0] ?? null;
}
