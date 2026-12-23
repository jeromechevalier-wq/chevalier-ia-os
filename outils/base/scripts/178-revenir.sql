-- 178 : RETOUR ARRIÈRE (pas une migration ; joué par le test 178). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les étoiles et la suite restent (une étoile « auto » propose comme « manuel »).
--   Il ferme la vue à `porte` (la fiche revient au réglage par fournisseur) et remet mot pour mot regler_mode_choix_ia et case_sans_ia de 177.
--   ORDRE : AVANT 177-revenir. Pour tout remettre : migrations/178_etoile_par_lien.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.v_liens_ia_facture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke update (suite_depuis) on public.noms_chantiers_lus from porte;
revoke all on function public.validations_de_suite(uuid) from public, porte;
create or replace function public.case_sans_ia(p_case text, p_fournisseur_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = p_case and r.cible_type = 'fournisseur'
                      and r.cible_cle = p_fournisseur_id::text order by r.ordre desc limit 1), 'manuel') = 'sans_ia'
$$;
create or replace function public.regler_mode_choix_ia(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Le réglage d''un lien se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then
    raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide';
  end if;
  if p_mode = 'auto' then
    raise exception 'La validation automatique n''existe pas encore' using errcode = 'P0001', detail = 'auto_indisponible';
  end if;
  select n.mode_ia into v_mode from public.noms_chantiers_lus n where n.id = p_id and n.archive_le is null for update;
  if not found then
    raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable';
  end if;
  if v_mode is distinct from p_mode_vu then
    raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_mode <> p_mode then
    perform set_config('app.noms_chantiers_lus_porte', '1', true);
    update public.noms_chantiers_lus set mode_ia = p_mode where id = p_id;
    perform set_config('app.noms_chantiers_lus_porte', '', true);
  end if;
  return p_id;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
