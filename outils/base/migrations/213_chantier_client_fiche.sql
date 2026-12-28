-- 213 : LE CLIENT D'UN CHANTIER EST UNE FICHE DU RÉPERTOIRE (spec « bloc Client », étape CL-B). Aucun écran : il vient ensuite.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 025 et 120 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après : `chantiers` au même nombre de lignes et au même contenu hors les colonnes neuves, toutes vides.
-- Le code marche sans elle (la vue manque : l'écran garde le nom seul ; les trois clés neuves sont refusées par la base, « champ inconnu »). Rejouable.
-- Modifie des données existantes : NON. Trois colonnes neuves sur `chantiers`, vides ; aucune ligne écrite à l'installation. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - le client est UNE organisation ou UNE personne, jamais les deux ; le contact n'existe qu'avec une organisation, et c'est une de ses personnes ;
--   - `chantiers.client` reste : c'est la copie du nom de la fiche, posée par la base et tenue à jour quand la fiche est renommée ;
--   - sur un chantier relié, le nom ne s'écrit pas à la main (« chantier_client_relie ») ; une fiche archivée ne se pose pas ;
--   - aucun ancien chantier n'est relié tout seul ;
--   - poser, changer ou retirer une fiche ou un contact est un geste de personne : n8n et les robots sont refusés par la base (« personne_obligatoire »).
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS TOUT REJEU DE 005 : REJOUER 213 (005 remet l'ancien corps de modifier_chantier, qui refuse les trois clés neuves ; les déclencheurs restent).
--   (2) APRÈS TOUT REJEU DE 007 : REJOUER 120 (jusqu'à 129, jamais 120 seule : voir 129), PUIS 213 (007 redonne des droits larges ; la partie 6 les retire).
--   (3) Retour arrière : scripts/213-revenir.sql (aucune colonne ni ligne effacée).
--   (4) APRÈS UNE RÉINSTALLATION (213-revenir puis 213) : COMPTER, espace par espace (set app.espace_id), les noms qui ont divergé entre-temps ; rien n'est corrigé tout seul :
--         select count(*) from public.chantiers c
--           left join public.crmsql_organisations o on o.espace_id = c.espace_id and o.id = c.organisation_id
--           left join public.crmsql_personnes p on p.espace_id = c.espace_id and p.id = c.personne_id
--          where c.espace_id = public.espace_courant() and (c.organisation_id is not null or c.personne_id is not null) and c.client is distinct from coalesce(o.nom, p.nom);
--       Un résultat autre que 0 : arrêt et question avant de toucher aux données.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.crmsql_personnes') is null or to_regclass('public.crmsql_organisations') is null
     or to_regprocedure('public.modifier_chantier(uuid, jsonb, text, uuid)') is null
     or not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.chantiers') and tgname = 'ac_cle_metier') then
    raise exception '213 demande les migrations 025 et 120';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Les trois liens
alter table public.chantiers add column if not exists organisation_id uuid;
alter table public.chantiers add column if not exists personne_id uuid;
alter table public.chantiers add column if not exists contact_personne_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.chantiers'::regclass and conname = 'chantiers_organisation_fk') then
    alter table public.chantiers add constraint chantiers_organisation_fk foreign key (espace_id, organisation_id) references public.crmsql_organisations (espace_id, id);
    alter table public.chantiers add constraint chantiers_personne_fk foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
    alter table public.chantiers add constraint chantiers_contact_fk foreign key (espace_id, contact_personne_id) references public.crmsql_personnes (espace_id, id);
    alter table public.chantiers add constraint chantiers_client_une_fiche check (organisation_id is null or personne_id is null);
    alter table public.chantiers add constraint chantiers_contact_avec_organisation check (contact_personne_id is null or organisation_id is not null);
  end if;
end $$;
create index if not exists chantiers_organisation_idx on public.chantiers (espace_id, organisation_id) where organisation_id is not null;
create index if not exists chantiers_personne_idx on public.chantiers (espace_id, personne_id) where personne_id is not null;

-- ------------------------------------------------------------------ 2. La base reste la dernière barrière (toutes les voies, écriture directe comprise)
-- Ne lit les fiches QUE si le chantier est relié : une voie sans droit sur le répertoire écrit les autres chantiers comme avant.
create or replace function public.chantier_client_fiche() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_nom text; v_archive timestamptz; v_lien boolean; v_contact boolean;
begin
  if tg_op = 'INSERT' then
    v_lien := true; v_contact := true;
  else
    v_lien := new.organisation_id is distinct from old.organisation_id or new.personne_id is distinct from old.personne_id;
    v_contact := v_lien or new.contact_personne_id is distinct from old.contact_personne_id;
  end if;
  -- Geste de personne (comme geste_d_une_personne, 177, mais le propriétaire qui installe ou répare reste permis) : ni n8n ni un robot, même en SQL direct.
  if v_contact and (tg_op = 'UPDATE' or new.organisation_id is not null or new.personne_id is not null or new.contact_personne_id is not null)
     and (coalesce(public.par_ou_courant(), '') like 'n8n%'
          or current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier', 'robot_tiers'])
          or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
              and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                     and pg_has_role(current_user, r.oid, 'USAGE')))) then
    raise exception 'Chantier : la fiche du client se choisit par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if new.organisation_id is not null and new.personne_id is not null then
    raise exception 'Chantier : le client est une seule fiche' using errcode = 'P0001', detail = 'chantier_client_deux_fiches';
  end if;
  if new.contact_personne_id is not null and new.organisation_id is null then
    raise exception 'Chantier : un contact n''existe que pour une organisation' using errcode = 'P0001', detail = 'chantier_contact_sans_client';
  end if;
  if new.organisation_id is not null or new.personne_id is not null then
    if v_lien then
      -- « for share » : un renommage en même temps attend, puis met aussi ce chantier à jour.
      if new.organisation_id is not null then
        select o.nom, o.archive_le into v_nom, v_archive from public.crmsql_organisations o where o.espace_id = new.espace_id and o.id = new.organisation_id for share;
      else
        select p.nom, p.archive_le into v_nom, v_archive from public.crmsql_personnes p where p.espace_id = new.espace_id and p.id = new.personne_id for share;
      end if;
      if v_nom is null then
        raise exception 'Chantier : cette fiche n''existe pas' using errcode = 'P0001', detail = 'fiche_introuvable';
      end if;
      if v_archive is not null then
        raise exception 'Chantier : cette fiche est archivée' using errcode = 'P0001', detail = 'fiche_archivee';
      end if;
      new.client := v_nom;
    elsif new.client is distinct from old.client then
      begin
        if new.organisation_id is not null then
          select o.nom into v_nom from public.crmsql_organisations o where o.espace_id = new.espace_id and o.id = new.organisation_id;
        else
          select p.nom into v_nom from public.crmsql_personnes p where p.espace_id = new.espace_id and p.id = new.personne_id;
        end if;
      exception when insufficient_privilege then
        v_nom := null;
      end;
      if new.client is distinct from v_nom then
        raise exception 'Chantier : le nom du client vient de sa fiche' using errcode = 'P0001', detail = 'chantier_client_relie';
      end if;
    end if;
  end if;
  if new.contact_personne_id is not null and v_contact then
    if not exists (select 1 from public.crmsql_personnes k where k.espace_id = new.espace_id and k.id = new.contact_personne_id
                     and k.organisation_id = new.organisation_id and k.archive_le is null) then
      raise exception 'Chantier : ce contact n''est pas une personne de ce client' using errcode = 'P0001', detail = 'chantier_contact_invalide';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ae_chantier_client_fiche on public.chantiers;
create trigger ae_chantier_client_fiche before insert or update on public.chantiers for each row execute function public.chantier_client_fiche();

-- ------------------------------------------------------------------ 3. Une fiche renommée, par n'importe quelle porte : la copie du nom suit (chantiers archivés compris)
create or replace function public.chantier_client_renomme() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'crmsql_organisations' then
    update public.chantiers c set client = new.nom where c.espace_id = new.espace_id and c.organisation_id = new.id and c.client is distinct from new.nom;
  else
    update public.chantiers c set client = new.nom where c.espace_id = new.espace_id and c.personne_id = new.id and c.client is distinct from new.nom;
  end if;
  return null;
end $$;
drop trigger if exists ac_chantier_client_renomme on public.crmsql_organisations;
create trigger ac_chantier_client_renomme after update on public.crmsql_organisations for each row
  when (old.nom is distinct from new.nom) execute function public.chantier_client_renomme();
drop trigger if exists ac_chantier_client_renomme on public.crmsql_personnes;
create trigger ac_chantier_client_renomme after update on public.crmsql_personnes for each row
  when (old.nom is distinct from new.nom) execute function public.chantier_client_renomme();

-- ------------------------------------------------------------------ 4. modifier_chantier : le corps de 005, plus les trois clés et les règles du client
create or replace function public.modifier_chantier(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_inconnue text; v_code text;
  v_org uuid; v_pers uuid; v_contact uuid; v_change boolean; v_etait_relie boolean; v_relie boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Chantier : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Chantier : un objet JSON est attendu' using errcode = 'P0001', detail = 'chantier_champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k
    where k <> all (array['nom', 'code', 'client', 'adresse', 'budget_ht', 'statut', 'date_debut', 'date_fin_prevue', 'date_fin_reelle', 'archive',
                         'organisation_id', 'personne_id', 'contact_personne_id']) limit 1;   -- 213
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
    if p_champs ? 'organisation_id' then perform (p_champs ->> 'organisation_id')::uuid; end if;
    if p_champs ? 'personne_id' then perform (p_champs ->> 'personne_id')::uuid; end if;
    if p_champs ? 'contact_personne_id' then perform (p_champs ->> 'contact_personne_id')::uuid; end if;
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
  -- 213 : la fiche du client. Poser une fiche remplace l'autre ; changer de client vide le contact ; retirer la fiche vide le nom.
  if p_champs ->> 'organisation_id' is not null and p_champs ->> 'personne_id' is not null then
    raise exception 'Chantier : le client est une seule fiche' using errcode = 'P0001', detail = 'chantier_client_deux_fiches';
  end if;
  v_org := (v_avant ->> 'organisation_id')::uuid;
  v_pers := (v_avant ->> 'personne_id')::uuid;
  v_etait_relie := v_org is not null or v_pers is not null;
  if p_champs ? 'organisation_id' then
    v_org := (p_champs ->> 'organisation_id')::uuid;
    if v_org is not null then v_pers := null; end if;
  end if;
  if p_champs ? 'personne_id' then
    v_pers := (p_champs ->> 'personne_id')::uuid;
    if v_pers is not null then v_org := null; end if;
  end if;
  v_relie := v_org is not null or v_pers is not null;
  v_change := v_org is distinct from (v_avant ->> 'organisation_id')::uuid or v_pers is distinct from (v_avant ->> 'personne_id')::uuid;
  v_contact := case when p_champs ? 'contact_personne_id' then (p_champs ->> 'contact_personne_id')::uuid
                    when v_change then null
                    else (v_avant ->> 'contact_personne_id')::uuid end;
  if p_champs ? 'client' and v_relie then
    raise exception 'Chantier : le nom du client vient de sa fiche' using errcode = 'P0001', detail = 'chantier_client_relie';
  end if;
  update public.chantiers c set
    organisation_id     = v_org,
    personne_id         = v_pers,
    contact_personne_id = v_contact,
    nom             = case when p_champs ? 'nom' then btrim(p_champs ->> 'nom') else c.nom end,
    code            = case when p_champs ? 'code' then v_code else c.code end,
    client          = case when p_champs ? 'client' then nullif(btrim(coalesce(p_champs ->> 'client', '')), '')
                           when v_etait_relie and not v_relie then null
                           else c.client end,   -- relié à une fiche : le déclencheur ae_chantier_client_fiche copie son nom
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

-- ------------------------------------------------------------------ 5. La lecture des liens, à part (chantiers reliés seulement)
create or replace view public.v_chantiers_fiche_client with (security_invoker = true) as
select c.espace_id, c.id as chantier_id, c.organisation_id, c.personne_id, c.contact_personne_id,
       case when c.organisation_id is not null then 'organisation' else 'personne' end as genre,
       coalesce(o.nom, p.nom) as nom, coalesce(o.telephone, p.telephone) as telephone, coalesce(o.email, p.email) as email,
       coalesce(o.archive_le, p.archive_le) is not null as archivee,
       k.nom as contact_nom, k.telephone as contact_telephone, k.email as contact_email, k.archive_le is not null as contact_archive
  from public.chantiers c
  left join public.crmsql_organisations o on o.espace_id = c.espace_id and o.id = c.organisation_id
  left join public.crmsql_personnes p on p.espace_id = c.espace_id and p.id = c.personne_id
  left join public.crmsql_personnes k on k.espace_id = c.espace_id and k.id = c.contact_personne_id and k.organisation_id = c.organisation_id
 where c.organisation_id is not null or c.personne_id is not null;
comment on view public.v_chantiers_fiche_client is 'La fiche du client de chaque chantier relié (et son contact, s''il travaille toujours chez ce client).';

-- ------------------------------------------------------------------ 6. Mode d'emploi et droits (à CHAQUE passage)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();
select public.preparer_espaces();

do $$
declare v_roles text := 'public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
begin
  if exists (select 1 from pg_roles where rolname = 'robot_tiers') then v_roles := v_roles || ', robot_tiers'; end if;
  execute 'revoke all on public.v_chantiers_fiche_client from ' || v_roles;
  execute 'revoke all on function public.chantier_client_fiche(), public.chantier_client_renomme() from ' || v_roles;
end $$;
grant select on public.v_chantiers_fiche_client to porte;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
