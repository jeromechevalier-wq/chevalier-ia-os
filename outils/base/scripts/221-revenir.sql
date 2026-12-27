-- 221 : RETOUR ARRIÈRE (pas une migration ; joué par le test 221). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable ; ne casse rien si 221 n'est pas là. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Remet les vues et les fonctions sur la table
-- `chantiers`, puis retire le refus, la reprise et les deux vues. Les noms déjà repris restent. ORDRE : AVANT 210-revenir et 207-revenir (qui le jouent tout seuls).
-- Depuis 223 : si 223 est installée, son retour arrière est joué D'ABORD (sa vue lit celles de 221).
select (to_regclass('public.v_chantiers_infos_recues') is not null) as revenir_223_d_abord \gset
\if :revenir_223_d_abord
\ir 223-revenir.sql
\endif
drop trigger if exists ad_chantier_nom_relie on public.chantiers;
drop trigger if exists ac_chantier_nom_reprise on public.chantiers_correspondances;
drop trigger if exists ac_chantier_nom_reprise on public.rentabilite_modes;
do $$
declare v record; f record;
begin
  if to_regclass('public.v_chantiers_en_vigueur') is null then return; end if;
  perform set_config('search_path', 'public, pg_temp', true);
  for v in
    select distinct c.oid, c.relname, c.reloptions from pg_depend d
      join pg_rewrite w on w.oid = d.objid
      join pg_class c on c.oid = w.ev_class and c.relkind = 'v'
     where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.v_chantiers_en_vigueur'::regclass
       and c.relname <> 'v_chantiers_en_vigueur'
  loop
    execute format('create or replace view public.%I %s as %s', v.relname,
                   case when v.reloptions is null then '' else 'with (' || array_to_string(v.reloptions, ', ') || ')' end,
                   regexp_replace(pg_get_viewdef(v.oid), '(?:public\.)?v_chantiers_en_vigueur\M', 'public.chantiers', 'g'));
  end loop;
  for f in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'v_chantiers_en_vigueur' loop
    execute replace(f.def, 'public.v_chantiers_en_vigueur', 'public.chantiers');
  end loop;
end $$;
drop function if exists public.chantier_nom_relie_refus();
drop function if exists public.chantier_nom_reprendre();
drop view if exists public.v_chantiers_en_vigueur;
drop view if exists public.v_chantiers_nom_recu;
-- Les droits donnés par 221 : « porte » garde ses droits de table (207) ; n8n garde les colonnes de 207 et de 210.
do $$
declare r text;
begin
  if to_regclass('public.chantiers_tiers') is null then return; end if;
  revoke select (nom) on public.chantiers_tiers from robot_reflets;
  foreach r in array array['porte', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    execute format('revoke select (espace_id, ordre, chantier_ref, chantier_id, geste) on public.chantiers_correspondances from %I', r);
    execute format('revoke select (espace_id, chantier_ref, version, nom) on public.chantiers_tiers from %I', r);
    continue when r = 'porte';
    execute format('revoke select (espace_id, ordre, mode, depuis_le) on public.rentabilite_modes from %I', r);
    execute format('revoke execute on function public.rentabilite_mode_au(date) from %I', r);
  end loop;
end $$;
