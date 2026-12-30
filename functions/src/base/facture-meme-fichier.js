// « Le même fichier est-il déjà une facture ? » (07/12/2026 : une même facture arrivée par Courrier ET par « + Facture » avait fait deux fiches).
// Quelle que soit la voie d'arrivée, un PDF d'Achats est rangé sous `factures/` : on cherche les fichiers de CONTENU identique, puis le scan qui les désigne.
// `cx` : la connexion de la transaction de l'appelant (rôle `porte`). Le verrou sur l'empreinte du fichier dure jusqu'à la fin de la transaction : deux arrivées au même instant passent l'une après l'autre.
import { createHash } from 'node:crypto';

const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended(\'facture_fichier:\' || coalesce(current_setting(\'app.espace_id\', true), \'\') || \':\' || $1, 0))';
const SQL_SCAN = 'select s.id, s.facture_id, s.cree_le, not exists (select 1 from public.factures f where f.id = s.facture_id) as supprimee from public.factures_scans s where s.fichier_path = any($1::text[]) and s.facture_id is not null order by s.rang limit 1';

// 250 (décision du 29/12/2026) : un PDF renvoyé après un REJET revient comme une nouvelle facture « à traiter ». La facture rejetée ne compte donc plus comme « déjà là ».
// 251 : une facture supprimée (absente de la vue factures) non plus, dès que son numéro est libre. Supprimée avant 251 et numéro encore gardé : toujours annoncée comme supprimée (une fiche neuve
// rejoindrait la fiche cachée à la lecture du numéro).
export const SQL_SUPPRIMEE_LIBRE = 'exists (select 1 from public.factures_identite i where i.id = s.facture_id and i.numero_normalise is null and not exists (select 1 from public.factures v where v.id = i.id))';
const SQL_SCAN_SANS_REJETEES = SQL_SCAN.replace(' order by s.rang', ` and not exists (select 1 from public.factures r where r.id = s.facture_id and r.statut = 'refusee') and not ${SQL_SUPPRIMEE_LIBRE} order by s.rang`);

const signaler = (e) => process.stderr.write(`${JSON.stringify({ severity: 'ERROR', evenement: 'facture_meme_fichier', code: 'stockage_illisible', cause: String(e?.code ?? e?.name ?? 'inconnue').slice(0, 30) })}\n`);

/**
 * Rend { id (du scan), facture_id, cree_le } ou null. Le fichier est désigné par son `contenu`, ou sans lui par `{ taille, empreinte }` (SHA-256 en hexadécimal : la question posée avant l'envoi).
 * `sansRejetees` : une facture rejetée, ou supprimée dont le numéro est libre, est ignorée (les arrivées : « + Facture », Courrier) ; sans lui, elle est rendue comme les autres (« Joindre le PDF »).
 * Un stockage qui ne sait pas comparer, ou qui ÉCHOUE : null (l'échec est journalisé). Ce contrôle n'empêche jamais « Valider » du Courrier ni « + Facture ».
 */
export async function factureDuMemeFichier(cx, { stockage, bucket, contenu = null, taille = null, empreinte = null, sansRejetees = false, journal = signaler }) {
  const comparer = contenu ? stockage?.memeContenu : stockage?.memeEmpreinte;
  if (typeof comparer !== 'function') return null;
  await cx.interroger(SQL_VERROU, [empreinte ?? createHash('sha256').update(contenu).digest('hex')]);
  let noms;
  try {
    noms = contenu ? await stockage.memeContenu(bucket, 'factures/', contenu) : await stockage.memeEmpreinte(bucket, 'factures/', { taille, empreinte });
  } catch (e) { journal(e); return null; }
  const chemins = noms.map((n) => n.slice('factures/'.length));
  if (!chemins.length) return null;
  return (await cx.interroger(sansRejetees ? SQL_SCAN_SANS_REJETEES : SQL_SCAN, [chemins])).rows[0] ?? null;
}

// Le même contrôle pour un BON DE LIVRAISON (spec « bons en double » §2.1, 28/12/2026). Seuls les bons comptent : un fichier déjà rangé comme facture n'empêche pas de le ranger comme bon.
const SQL_VERROU_BL = 'select pg_advisory_xact_lock(hashtextextended(\'bl_fichier:\' || coalesce(current_setting(\'app.espace_id\', true), \'\') || \':\' || $1, 0))';
// 206 : une base sans 206 n'a pas la vue (aucun bon n'y est supprimé).
const SQL_SUPPRIMES_INSTALLES = 'select to_regclass(\'public.v_achats_supprimes\') is not null as ok';
// Plusieurs exemplaires (doubles d'avant ce contrôle) : un bon non supprimé d'abord, puis le premier rangé.
const SQL_BL = 'select b.id, false as supprime from public.achats_bl_recus b where b.fichier_path = any($1::text[]) order by b.cree_le, b.id limit 1';
const SQL_BL_AVEC_SUPPRIMES = 'select b.id, exists (select 1 from public.v_achats_supprimes z where z.bl_recu_id = b.id) as supprime from public.achats_bl_recus b where b.fichier_path = any($1::text[]) order by supprime, b.cree_le, b.id limit 1';

/**
 * Rend { id (du bon), supprime } ou null. `supprime` n'est vrai que si TOUS les bons de ce fichier sont supprimés.
 * Même règle que les factures : un stockage qui ne sait pas comparer, ou qui ÉCHOUE, rend null (l'échec est journalisé) et le bon est créé comme avant.
 */
export async function bonDuMemeFichier(cx, { stockage, bucket, contenu, journal = signaler }) {
  if (typeof stockage?.memeContenu !== 'function') return null;
  await cx.interroger(SQL_VERROU_BL, [createHash('sha256').update(contenu).digest('hex')]);
  let noms;
  try { noms = await stockage.memeContenu(bucket, 'factures/', contenu); } catch (e) { journal(e); return null; }
  const chemins = noms.map((n) => n.slice('factures/'.length));
  if (!chemins.length) return null;
  const supprimes = (await cx.interroger(SQL_SUPPRIMES_INSTALLES)).rows[0]?.ok === true;
  return (await cx.interroger(supprimes ? SQL_BL_AVEC_SUPPRIMES : SQL_BL, [chemins])).rows[0] ?? null;
}
