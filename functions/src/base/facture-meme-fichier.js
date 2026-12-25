// « Le même fichier est-il déjà une facture ? » (07/12/2026 : une même facture arrivée par Courrier ET par « + Facture » avait fait deux fiches).
// Quelle que soit la voie d'arrivée, un PDF d'Achats est rangé sous `factures/` : on cherche les fichiers de CONTENU identique, puis le scan qui les désigne.
// `cx` : la connexion de la transaction de l'appelant (rôle `porte`). Le verrou sur l'empreinte du fichier dure jusqu'à la fin de la transaction : deux arrivées au même instant passent l'une après l'autre.
import { createHash } from 'node:crypto';

const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended(\'facture_fichier:\' || coalesce(current_setting(\'app.espace_id\', true), \'\') || \':\' || $1, 0))';
const SQL_SCAN = 'select s.id, s.facture_id, s.cree_le, not exists (select 1 from public.factures f where f.id = s.facture_id) as supprimee from public.factures_scans s where s.fichier_path = any($1::text[]) and s.facture_id is not null order by s.rang limit 1';

const signaler = (e) => process.stderr.write(`${JSON.stringify({ severity: 'ERROR', evenement: 'facture_meme_fichier', code: 'stockage_illisible', cause: String(e?.code ?? e?.name ?? 'inconnue').slice(0, 30) })}\n`);

/**
 * Rend { id (du scan), facture_id, cree_le } ou null. Le fichier est désigné par son `contenu`, ou sans lui par `{ taille, empreinte }` (SHA-256 en hexadécimal : la question posée avant l'envoi).
 * Un stockage qui ne sait pas comparer, ou qui ÉCHOUE : null (l'échec est journalisé). Ce contrôle n'empêche jamais « Valider » du Courrier ni « + Facture ».
 */
export async function factureDuMemeFichier(cx, { stockage, bucket, contenu = null, taille = null, empreinte = null, journal = signaler }) {
  const comparer = contenu ? stockage?.memeContenu : stockage?.memeEmpreinte;
  if (typeof comparer !== 'function') return null;
  await cx.interroger(SQL_VERROU, [empreinte ?? createHash('sha256').update(contenu).digest('hex')]);
  let noms;
  try {
    noms = contenu ? await stockage.memeContenu(bucket, 'factures/', contenu) : await stockage.memeEmpreinte(bucket, 'factures/', { taille, empreinte });
  } catch (e) { journal(e); return null; }
  const chemins = noms.map((n) => n.slice('factures/'.length));
  if (!chemins.length) return null;
  return (await cx.interroger(SQL_SCAN, [chemins])).rows[0] ?? null;
}
