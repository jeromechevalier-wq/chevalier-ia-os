// Lecture de la base pour la sauvegarde du client : une seule photo (repeatable read), en lecture seule, avec le rôle `robot_sauvegarde` (migrations 240 et 241)
// et l'espace posé. La liste des tables vient du CATALOGUE : une table ou un module nouveau entre tout seul.
// `interroger(sql, valeurs?)` → { rows } : UNE connexion, celle du compte propre à la sauvegarde (ou d'un essai). Jamais celle de la
// porte : la migration 240 interdit qu'elle puisse prendre ce rôle.
import { classerColonne } from './secrets.js';

export const SQL_COLONNES = `
  select c.relname as table, a.attname as colonne, format_type(a.atttypid, null) as type,
         coalesce(array_position(i.indkey::int2[], a.attnum), -1) >= 0 as cle_primaire
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_index i on i.indrelid = c.oid and i.indisprimary
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname, a.attnum`;

const NOMBRES = new Set(['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']);
const ident = (n) => `"${String(n).replace(/"/g, '""')}"`;

// Les règles restrictives d'accès (« for all », tous rôles) qui n'ont pas reçu « ou robot_sauvegarde » : leurs tables sortiraient VIDES, sans erreur (240 à rejouer).
export const SQL_REGLES_OUBLIEES = `
  select count(*)::int as n from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relnamespace = 'public'::regnamespace and not p.polpermissive and p.polcmd = '*' and p.polroles = '{0}'::oid[]
     and p.polqual is not null and position('robot_sauvegarde' in pg_get_expr(p.polqual, p.polrelid)) = 0`;

export const SQL_FACTURES = `
  select id::text, fournisseur, numero, date_facture::text as date_facture, type_document, montant_ht::text as montant_ht,
         montant_tva::text as montant_tva, montant_ttc::text as montant_ttc, chantier, statut
    from public.v_factures_detail order by date_facture nulls last, fournisseur, numero`;
export const SQL_PDF_DES_FACTURES = `
  select facture_id::text as facture_id, fichier_path from (
    select facture_id, fichier_path, rang from public.factures_scans where espace_id = $1
    union all
    select j.facture_id, s.fichier_path, s.rang from public.factures_pdf_joints j
      join public.factures_scans s on s.espace_id = j.espace_id and s.id = j.scan_id where j.espace_id = $1
  ) x where facture_id is not null and fichier_path is not null order by rang`;

/**
 * Rend { tables: [{ nom, colonnes: [{ nom, type, nombre, json }], clePrimaire, lignes: [{colonne: texte|null}] }], factures, pdfs, ecartees, nonClassees }.
 * Tout est lu EN TEXTE (ce que la base écrit), la transaction est finie avant le moindre envoi.
 */
export async function lireBase(interroger, espace) {
  if (typeof espace !== 'string' || !espace.trim()) throw new Error('Sauvegarde : espace obligatoire.');
  await interroger('begin isolation level repeatable read read only');
  try {
    await interroger('set local role robot_sauvegarde');
    if ((await interroger(SQL_REGLES_OUBLIEES)).rows[0]?.n !== 0) throw Object.assign(new Error('Sauvegarde : règles d’accès à mettre à jour (rejouer la migration 240).'), { code: 'regles_a_rejouer' });
    await interroger('select set_config(\'app.espace_id\', $1, true), set_config(\'app.utilisateur\', \'\', true)', [espace]);
    const parTable = new Map();
    const ecartees = [];
    const nonClassees = [];
    for (const r of (await interroger(SQL_COLONNES)).rows) {
      if (!parTable.has(r.table)) parTable.set(r.table, { nom: r.table, colonnes: [], clePrimaire: [], aEspace: false, lignes: [] });
      const t = parTable.get(r.table);
      if (r.colonne === 'espace_id') t.aEspace = true;
      const classe = classerColonne(r.table, r.colonne);
      if (classe !== 'gardee') {
        ecartees.push(`${r.table}.${r.colonne}`);
        if (classe === 'non_classee') nonClassees.push(`${r.table}.${r.colonne}`);
        continue;
      }
      t.colonnes.push({ nom: r.colonne, type: r.type, nombre: NOMBRES.has(r.type), json: r.type === 'json' || r.type === 'jsonb' });
      if (r.cle_primaire && r.colonne !== 'espace_id') t.clePrimaire.push(r.colonne);
    }
    for (const t of parTable.values()) {
      if (!t.colonnes.length) continue;
      const choix = t.colonnes.map((c) => `${ident(c.nom)}::text as ${ident(c.nom)}`).join(', ');
      const ordre = t.clePrimaire.length ? ` order by ${t.clePrimaire.map((n) => `t.${ident(n)}`).join(', ')}` : '';
      // Deux ceintures : la sécurité par ligne ET le filtre sur l'espace.
      const ou = t.aEspace ? ' where t.espace_id = $1' : '';
      t.lignes = (await interroger(`select ${choix} from public.${ident(t.nom)} as t${ou}${ordre}`, t.aEspace ? [espace] : [])).rows;
    }
    const factures = parTable.has('factures_identite') ? (await interroger(SQL_FACTURES)).rows : [];
    const pdfs = parTable.has('factures_scans') ? (await interroger(SQL_PDF_DES_FACTURES, [espace])).rows : [];
    await interroger('commit');
    return { tables: [...parTable.values()], factures, pdfs, ecartees, nonClassees };
  } catch (e) {
    await interroger('rollback').catch(() => {});
    throw e;
  }
}
