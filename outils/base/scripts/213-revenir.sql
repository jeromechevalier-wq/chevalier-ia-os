-- 213 : RETOUR ARRIÈRE (pas une migration ; joué par le test 213). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable ; ne casse rien si 213 n'est pas là. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les trois colonnes de `chantiers` et leurs valeurs restent
-- (avec leurs clés), `chantiers.client` garde le nom. Retire la vue, les déclencheurs et leurs fonctions ; modifier_chantier revient à son corps de 005 mot pour mot (les trois clés sont refusées).
-- Pour tout remettre : migrations/213_chantier_client_fiche.sql (les noms des fiches renommées entre-temps ne sont pas rattrapés).
drop view if exists public.v_chantiers_fiche_client;
drop trigger if exists ae_chantier_client_fiche on public.chantiers;
drop function if exists public.chantier_client_fiche();
do $$ begin
  if to_regclass('public.crmsql_organisations') is not null then
    drop trigger if exists ac_chantier_client_renomme on public.crmsql_organisations;
  end if;
  if to_regclass('public.crmsql_personnes') is not null then
    drop trigger if exists ac_chantier_client_renomme on public.crmsql_personnes;
  end if;
end $$;
drop function if exists public.chantier_client_renomme();

create or replace function public.modifier_chantier(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_inconnue text; v_code text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Chantier : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Chantier : un objet JSON est attendu' using errcode = 'P0001', detail = 'chantier_champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k
    where k <> all (array['nom', 'code', 'client', 'adresse', 'budget_ht', 'statut', 'date_debut', 'date_fin_prevue', 'date_fin_reelle', 'archive']) limit 1;
  if v_inconnue is not null then
    raise exception 'Chantier : champ inconnu (%)', v_inconnue using errcode = 'P0001', detail = 'chantier_champ_inconnu';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('chantiers:code:' || public.espace_obligatoire(), 0));
  select to_jsonb(c) into v_avant from public.chantiers c where c.id = p_id for update;
  if v_avant is null then
    raise exception 'Chantier introuvable : %', p_id using errcode = 'P0001', detail = 'chantier_introuvable';
  end if;
  begin
    if p_champs ? 'budget_ht' then perform (p_champs ->> 'budget_ht')::numeric; end if;
    if p_champs ? 'archive' then perform (p_champs ->> 'archive')::boolean; end if;
    if p_champs ? 'date_debut' then perform (p_champs ->> 'date_debut')::date; end if;
    if p_champs ? 'date_fin_prevue' then perform (p_champs ->> 'date_fin_prevue')::date; end if;
    if p_champs ? 'date_fin_reelle' then perform (p_champs ->> 'date_fin_reelle')::date; end if;
  exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
    raise exception 'Chantier : une valeur n''a pas le bon format (nombre, vrai/faux ou date AAAA-MM-JJ attendus)'
      using errcode = 'P0001', detail = 'chantier_champs_invalides';
  end;
  if p_champs ? 'nom' and char_length(btrim(coalesce(p_champs ->> 'nom', ''))) = 0 then
    raise exception 'Chantier : le nom est obligatoire' using errcode = 'P0001', detail = 'chantier_nom_obligatoire';
  end if;
  if p_champs ? 'budget_ht' and (p_champs ->> 'budget_ht' is null or (p_champs ->> 'budget_ht')::numeric < 0) then
    raise exception 'Chantier : le budget est obligatoire et ne peut pas être négatif' using errcode = 'P0001', detail = 'chantier_budget_invalide';
  end if;
  if p_champs ? 'statut' and coalesce(p_champs ->> 'statut', '') not in ('en_preparation', 'en_cours', 'termine', 'suspendu') then
    raise exception 'Chantier : statut inconnu (%)', p_champs ->> 'statut' using errcode = 'P0001', detail = 'chantier_statut_invalide';
  end if;
  if p_champs ? 'date_fin_reelle' and p_champs ->> 'date_fin_reelle' is not null
     and coalesce(p_champs ->> 'statut', v_avant ->> 'statut') <> 'termine' then
    raise exception 'Chantier : la date de fin réelle n''a de sens que pour un chantier terminé'
      using errcode = 'P0001', detail = 'chantier_date_fin_incoherente';
  end if;
  if p_champs ? 'archive' and p_champs ->> 'archive' is null then
    raise exception 'Chantier : « archive » doit être vrai ou faux' using errcode = 'P0001', detail = 'chantier_champs_invalides';
  end if;
  if p_champs ? 'code' then
    v_code := nullif(btrim(coalesce(p_champs ->> 'code', '')), '');
    if v_code is null then
      raise exception 'Chantier : le code ne peut pas être vide' using errcode = 'P0001', detail = 'chantier_code_obligatoire';
    end if;
    if exists (select 1 from public.chantiers c where upper(c.code) = upper(v_code) and c.id <> p_id) then
      raise exception 'Chantier : le code % est déjà pris', v_code using errcode = 'P0001', detail = 'chantier_code_deja_pris';
    end if;
  end if;
  update public.chantiers c set
    nom             = case when p_champs ? 'nom' then btrim(p_champs ->> 'nom') else c.nom end,
    code            = case when p_champs ? 'code' then v_code else c.code end,
    client          = case when p_champs ? 'client' then nullif(btrim(coalesce(p_champs ->> 'client', '')), '') else c.client end,
    adresse         = case when p_champs ? 'adresse' then nullif(btrim(coalesce(p_champs ->> 'adresse', '')), '') else c.adresse end,
    budget_ht       = case when p_champs ? 'budget_ht' then (p_champs ->> 'budget_ht')::numeric else c.budget_ht end,
    statut          = case when p_champs ? 'statut' then (p_champs ->> 'statut')::public.statut_chantier else c.statut end,
    date_debut      = case when p_champs ? 'date_debut' then (p_champs ->> 'date_debut')::date else c.date_debut end,
    date_fin_prevue = case when p_champs ? 'date_fin_prevue' then (p_champs ->> 'date_fin_prevue')::date else c.date_fin_prevue end,
    date_fin_reelle = case when p_champs ? 'date_fin_reelle' then (p_champs ->> 'date_fin_reelle')::date
                           when p_champs ? 'statut' and (p_champs ->> 'statut') <> 'termine' and c.statut = 'termine' then null
                           else c.date_fin_reelle end,
    archive         = case when p_champs ? 'archive' then (p_champs ->> 'archive')::boolean else c.archive end
  where c.id = p_id;
  perform public.journaliser_modification('chantiers', p_id, 'modification', p_qui, p_qui_id, v_avant,
    (select to_jsonb(c) from public.chantiers c where c.id = p_id));
end $$;
