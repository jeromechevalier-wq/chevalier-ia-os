-- 083 : RETOUR ARRIÈRE. REFERME LA ROUTINE du pont : les deux fonctions de la porte reprennent leur corps de 082 (la règle restrictive ne s'ouvre plus qu'à l'écran, « par où » = ecran,
-- personne listée) et la porte n'a plus le droit d'exécuter tresorerie_entrer_pont ni les fonctions tresorerie_pont_*. Ce n'est PAS une migration (joué par le test 83).
-- GARDÉ exprès : « robot:routine » dans est_par_ou_valide et acteurs_sans_personne (des lignes d'historique portent cette valeur), la liste étendue des actions de l'historique, les colonnes
-- retrait_auto et pont_fige, la table tresorerie_reglages (le jour J) avec la fonction tresorerie_regler_depart, la vue tresorerie_v_dates_lues et TOUTES les lignes (rien n'est effacé).
-- ATTENTION APRÈS CE RETOUR ARRIÈRE : la routine du serveur (toutes les 5 minutes) continue de tourner ; la base lui répond « acces_refuse », et elle écrit donc une ligne ERREUR « acces_refuse »
-- dans le journal du serveur toutes les 5 minutes tant que 083 n'est pas réinstallée (ou que la routine n'est pas coupée). C'est voulu : un refus n'est jamais silencieux.
-- Pour réinstaller : migrations/083_tresorerie_pont.sql (rejouable). Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base,
-- en une transaction (set local lock_timeout = '5s'). Rejouable.

create or replace function public.tresorerie_acces_ouvert() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_espace text; v_qui text;
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then return false; end if;
  v_espace := public.espace_courant();
  v_qui := public.utilisateur_courant();
  if coalesce(v_espace, '') = '' or coalesce(btrim(v_qui), '') = '' then return false; end if;
  return exists (select 1 from public.tresorerie_acces a
                  where a.espace_id = v_espace and lower(a.utilisateur) = lower(v_qui) and a.actif and a.archive_le is null);
end $$;

create or replace function public.tresorerie_entrer() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.tresorerie_acces_ouvert() then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_porte', '1', true);
  return public.utilisateur_courant();
end $$;

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p
            where p.pronamespace = 'public'::regnamespace and (p.proname like 'tresorerie\_pont\_%' or p.proname = 'tresorerie_entrer_pont') loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke all on function %s from porte', f);
  end loop;
end $$;
