-- Empreinte du SCHÉMA public d'une base (PR 7a, 28/11/2026) : une ligne par élément, triée, à comparer entre deux bases (diff).
-- Sert à prouver qu'une ancienne base installée par le flux de renommage (018 puis le rejeu de toutes les migrations) est IDENTIQUE à
-- une base neuve (critère A2 ; outils/base/tester-renommage.mjs). Réutilisable pour toute migration future du même genre.
-- Lecture seule (catalogue de PostgreSQL, registre et mode d'emploi) ; aucune donnée d'un espace n'y entre.
-- Utilisation : psql -X -q -At -v ON_ERROR_STOP=1 -f outils/base/empreinte-schema.sql   (sortie : lignes « genre|… »)
-- Couvre : tables et colonnes (y compris les colonnes des index ; type, non-nul, défaut, ordre), sécurité par ligne (activée, forcée), contraintes (définition, validée),
-- index, déclencheurs (définition, activé), règles de sécurité, fonctions (arguments, résultat, md5 du corps, réglages, volatilité,
-- security definer), vues (md5 de la définition), types (énumérations), extensions, droits des quatre rôles (tables, colonnes visibles
-- par has_table_privilege, fonctions), registre des tables, mode d'emploi. Pas l'heure ni l'identifiant des lignes de structure.
-- Depuis 050 : le registre et le mode d'emploi lus ici sont ceux de l'espace MODÈLE (les copies des espaces n'entrent pas dans l'empreinte).
-- La sécurité par ligne forcée vaut aussi pour le compte qui lit : l'espace modèle est posé pour la séance (aucune ligne de sortie).
do $$ begin perform set_config('app.espace_id', public.espace_modele(), false); end $$;
with
roles(r) as (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_tiers')),   -- robot_courrier : 054 (Courrier PR 1) ; robot_tiers : 207
privs(p) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')),
lignes(l) as (
  select format('table|%s|%s|rls=%s|force=%s', c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity)
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select format('colonne|%s|%s|%s|%s|notnull=%s|defaut=%s|genere=%s', c.relname,
                lpad(row_number() over (partition by c.oid order by a.attnum)::text, 3, '0'), a.attname,
                format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attgenerated)
    from pg_attribute a join pg_class c on c.oid = a.attrelid
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'i') and a.attnum > 0 and not a.attisdropped
  union all
  select format('contrainte|%s|%s|%s|valide=%s', c.relname, k.conname, pg_get_constraintdef(k.oid), k.convalidated)
    from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace
  union all
  select format('index|%s|%s', i.tablename, i.indexdef) from pg_indexes i where i.schemaname = 'public'
  union all
  select format('declencheur|%s|%s|active=%s', c.relname, pg_get_triggerdef(g.oid), g.tgenabled)
    from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal
  union all
  select format('regle|%s|%s|%s|%s|%s|%s', c.relname, p.polname, p.polcmd, p.polpermissive,
                pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
    from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace
  union all
  select format('fonction|%s(%s)|retour=%s|md5=%s|definer=%s|volatilite=%s|config=%s|langue=%s', p.proname,
                pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid), md5(p.prosrc), p.prosecdef, p.provolatile,
                p.proconfig, l.lanname)
    from pg_proc p join pg_language l on l.oid = p.prolang
   where p.pronamespace = 'public'::regnamespace
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
  union all
  select format('vue|%s|md5=%s', c.relname, md5(pg_get_viewdef(c.oid))) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
  union all
  select format('enum|%s|%s', t.typname, (select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid))
    from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'
  union all
  select format('extension|%s', e.extname) from pg_extension e
  union all
  select format('droit_table|%s|%s|%s|%s', c.relname, r.r, pv.p, has_table_privilege(r.r, c.oid, pv.p))
    from pg_class c cross join roles r cross join privs pv
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select format('droit_fonction|%s(%s)|%s|%s', p.proname, pg_get_function_identity_arguments(p.oid), r.r, has_function_privilege(r.r, p.oid, 'execute'))
    from pg_proc p cross join roles r
   where p.pronamespace = 'public'::regnamespace
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
  union all
  select format('registre|%s|%s|%s|%s|%s|%s', t.nom_table, t.nature, t.verite_ou, t.robot, t.a_valider_par_jerome, t.explication)
    from public.registre_tables t where t.espace_id = public.espace_modele()
  union all
  select format('mode_emploi_objet|%s|%s|%s', o.objet, o.creer, o.phrase_sans_creer) from public.mode_emploi_objets o
   where o.espace_id = public.espace_modele()
  union all
  select format('mode_emploi_champ|%s|%s|%s|%s|%s|main=%s|archive=%s', m.objet, m.champ, m.categorie, m.modifiable, m.phrase_cadenas,
                m.ecrit_a_la_main, m.archive_le is not null)
    from public.mode_emploi_champs m where m.espace_id = public.espace_modele()
  union all
  -- 119 (suivi des migrations) : la STRUCTURE du schéma « outillage » (colonnes, contraintes, déclencheurs, fonctions) et les droits des quatre rôles de la liste « roles » ci-dessus (porte, robot_reflets, indicateurs, robot_courrier ; robot_lecture n'y figure pas, déjà avant 119), qui n'en ont AUCUN. Jamais les lignes.
  select format('outillage_colonne|%s|%s|%s|notnull=%s|defaut=%s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid))
    from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where c.relnamespace = (select oid from pg_namespace where nspname = 'outillage') and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all
  select format('outillage_contrainte|%s|%s|%s', c.relname, k.conname, pg_get_constraintdef(k.oid))
    from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = (select oid from pg_namespace where nspname = 'outillage')
  union all
  select format('outillage_declencheur|%s|%s|active=%s', c.relname, pg_get_triggerdef(g.oid), g.tgenabled)
    from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = (select oid from pg_namespace where nspname = 'outillage') and not g.tgisinternal
  union all
  select format('outillage_fonction|%s(%s)|md5=%s', p.proname, pg_get_function_identity_arguments(p.oid), md5(p.prosrc)) from pg_proc p where p.pronamespace = (select oid from pg_namespace where nspname = 'outillage')
  union all
  select format('outillage_droit|%s|schema=%s|table=%s', r.r, has_schema_privilege(r.r, 'outillage', 'usage'), has_table_privilege(r.r, 'outillage.suivi_migrations', 'select'))
    from roles r where to_regclass('outillage.suivi_migrations') is not null
)
select l from lignes order by l collate "C";
