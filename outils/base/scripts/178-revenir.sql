-- 178 : RETOUR ARRIÈRE (pas une migration ; joué par le test 178). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les étoiles et la suite restent (une étoile « auto » propose alors comme « manuel »).
--   Il ferme la vue à `porte` (la fiche revient au réglage par fournisseur) et remet mot pour mot case_sans_ia, regler_mode_choix_ia et choix_ia_agence_posee de 177, et le cadenas des réponses de 100. Le moteur s'arrête ; ce qu'il a posé reste.
--   ORDRE : AVANT 177-revenir. Pour tout remettre : migrations/178_etoile_par_lien.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.v_liens_ia_facture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke update (suite_depuis, auto_depuis) on public.noms_chantiers_lus from porte;
revoke all on function public.validations_de_suite(uuid) from public, porte;
revoke all on function public.valider_choix_auto(integer), public.valider_choix_auto_facture(uuid), public.agence_posee_en_auto(uuid, uuid) from public, porte;
create or replace function public.case_sans_ia(p_case text, p_fournisseur_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = p_case and r.cible_type = 'fournisseur'
                      and r.cible_cle = p_fournisseur_id::text order by r.ordre desc limit 1), 'manuel') = 'sans_ia'
$$;
create or replace function public.affectations_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits (même règle que 093 ; le compte propriétaire n'en est pas un).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.affectation_fonction', true), '') = '1' and not v_robot;
  v_miroir boolean := coalesce(current_setting('app.affectation_miroir', true), '') = 'oui' and not v_robot;
begin
  if tg_op <> 'INSERT' then
    raise exception 'affectations_achats : une réponse posée ne se modifie jamais (on en ajoute une nouvelle ; l''effacement est refusé par le socle)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if not (v_fonction or v_miroir) or not public.est_personne_valide(v_qui) then
    raise exception 'affectations_achats : une facture s''affecte par la fiche de la facture (jamais par une écriture directe)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if v_fonction and (new.origine <> 'personne' or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt')) then
    raise exception 'affectations_achats : une personne affecte par l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_miroir and not v_fonction and new.origine <> 'cadre_chantier' then
    raise exception 'affectations_achats : le miroir du cadre « Chantier » n''écrit que sa copie' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  return new;
end $$;
create or replace function public.choix_ia_agence_posee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_dit text := coalesce(current_setting('app.agence_proposee', true), '');   -- ce que l'écran proposait : un identifiant, « aucune », ou vide (pas dit)
  v_p record; v_four uuid; v_lien uuid; v_voulue uuid; v_gardee boolean;
begin
  if not has_function_privilege('public.geste_d_une_personne()', 'execute') then return null; end if;   -- un rôle de robot : rien à retenir
  if not public.geste_d_une_personne() then return null; end if;
  select * into v_p from public.proposition_agence_lue(new.id);
  if not found then return null; end if;
  v_four := public.fournisseur_lu_facture(new.id);
  v_voulue := public.agence_effective(new.etablissement_id);
  -- Un lien existe : on compte, on n'y touche JAMAIS.
  if v_p.lien_id is not null then
    perform public.noter_verdict_choix(v_p.lien_id, new.id, 'facture',
      case when new.etablissement_id is null then 'aucun' when v_voulue = v_p.lien_agence_id then 'valide' else 'autre' end,
      -- Était-il proposé ? L'écran le dit ; sinon : la facture n'avait pas d'agence, le lien en proposait une, et l'IA n'est pas éteinte pour cette case.
      case when v_dit <> '' then v_dit = v_p.agence_id::text
           else old.etablissement_id is null and v_p.agence_id is not null and not public.case_sans_ia('agence', v_four) end);
    return null;
  end if;
  -- Aucun lien : ce choix en crée un, vers une agence du fournisseur de la facture.
  if v_voulue is null or v_four is null or not exists (select 1 from public.etablissements_fournisseur e where e.id = v_voulue and e.fournisseur_id = v_four) then return null; end if;
  v_gardee := v_dit not in ('', 'aucune') and public.agence_effective(case when v_dit not in ('', 'aucune') then v_dit::uuid end) is not distinct from v_voulue;
  v_lien := public.retenir_choix_ia('agence', v_p.texte_lu, v_four, v_voulue);
  if v_lien is not null then perform public.noter_verdict_choix(v_lien, new.id, 'facture', case when v_gardee then 'valide' else 'appris' end, true); end if;
  return null;
end $$;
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
