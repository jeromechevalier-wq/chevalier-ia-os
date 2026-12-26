-- 223 : RETOUR ARRIÈRE (pas une migration ; joué par le test 223). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable ; ne casse rien si 223 n'est pas là. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la vue « en vigueur » redevient celle de 221
-- (le nom seul), le refus, la reprise et les vues de 223 partent. La colonne `chantiers_tiers.adresse` et la copie qui la remplit restent. ORDRE : AVANT 221-revenir (qui le joue tout seul).
drop trigger if exists ad_chantier_infos_relie on public.chantiers;
drop trigger if exists ac_chantier_infos_reprise on public.chantiers_correspondances;
drop trigger if exists ac_chantier_infos_reprise on public.rentabilite_modes;
drop function if exists public.chantier_infos_relie_refus();
drop function if exists public.chantier_infos_reprendre();
drop view if exists public.v_chantiers_recus;
drop view if exists public.v_rentabilite_depuis;
do $$
declare v_colonnes text;
begin
  if to_regclass('public.v_chantiers_infos_recues') is null then return; end if;
  select string_agg(case when a.attname = 'nom' then 'coalesce(r.nom, c.nom) as nom' else format('c.%I', a.attname) end, ', ' order by a.attnum)
    into v_colonnes from pg_attribute a where a.attrelid = 'public.chantiers'::regclass and a.attnum > 0 and not a.attisdropped;
  execute format('create or replace view public.v_chantiers_en_vigueur with (security_invoker = true) as select %s from public.chantiers c '
              || 'left join public.v_chantiers_nom_recu r on r.espace_id = c.espace_id and r.chantier_id = c.id', v_colonnes);
  drop view public.v_chantiers_infos_recues;
  drop function public.chantier_infos_recues();
end $$;
