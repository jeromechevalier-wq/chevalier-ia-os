-- 062 : RETOUR ARRIÈRE. Remet `modifier_fournisseur` À L'IDENTIQUE du texte de 027 (mot pour mot), supprime `modifier_article_fournisseur` et ses droits.
-- Les colonnes `nom_court` et leurs contraintes ne sont retirées QUE si l'installateur le demande (variable psql `retirer_colonnes` = oui) ET si aucun nom court n'est saisi :
-- une colonne remplie ne se supprime jamais en silence (le script refuse). Sans la variable, les colonnes restent (inoffensives) et les noms courts aussi.
-- Ce n'est PAS une migration. Rejouable.
-- ORDRE : CE fichier d'abord, puis 060-revenir, etc.
-- Utilisation : compte propriétaire des fonctions, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/062-revenir.sql                       (ajouter  -v retirer_colonnes=oui  pour retirer aussi les colonnes, si elles sont vides)
--   commit;

select (to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null) as revenir_062_sans_027 \gset
\if :revenir_062_sans_027
do $$ begin raise exception '062-revenir : la migration 027 n''est pas installée (modifier_fournisseur) : rien n''a été fait.'; end $$;
\quit
\endif

create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
  v_essai boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if p_champs ? 'essai' then
    if jsonb_typeof(p_champs -> 'essai') <> 'boolean' then
      raise exception 'Fournisseur : « essai » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
      raise exception 'Fournisseur : seul l''écran marque un fournisseur d''essai' using errcode = 'P0001', detail = 'essai_reserve';
    end if;
  end if;
  select * into v_avant from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_nom := v_avant.nom;
  v_email := v_avant.email;
  v_essai := v_avant.essai;
  if p_champs ? 'nom' then
    if jsonb_typeof(p_champs -> 'nom') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if char_length(v_nom) = 0 then
      raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
    end if;
    if char_length(v_nom) > 200 then
      raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
    end if;
  end if;
  if p_champs ? 'email' then
    if jsonb_typeof(p_champs -> 'email') not in ('string', 'null') then
      raise exception 'Fournisseur : l''e-mail doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_email := nullif(btrim(coalesce(p_champs ->> 'email', '')), '');
    if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
      raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end);
end $$;

do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

drop function if exists public.modifier_article_fournisseur(uuid, jsonb, text, uuid);

select public.structure_debut();
delete from public.mode_emploi_champs where objet in ('fournisseurs', 'articles_fournisseur') and champ = 'nom_court';
select public.structure_fin();

\if :{?retirer_colonnes}
\else
\set retirer_colonnes non
\endif
select (:'retirer_colonnes' = 'oui') as retirer_62 \gset
\if :retirer_62
do $$ begin
  if exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'nom_court' and not attisdropped)
     and exists (select 1 from public.fournisseurs where nom_court is not null) then
    raise exception '062-revenir : des fournisseurs ont un nom court : colonne gardée, rien n''a été retiré';
  end if;
  if exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'nom_court' and not attisdropped)
     and exists (select 1 from public.articles_fournisseur where nom_court is not null) then
    raise exception '062-revenir : des articles fournisseur ont un nom court : colonne gardée, rien n''a été retiré';
  end if;
  alter table public.fournisseurs drop constraint if exists fournisseurs_nom_court_valide;
  alter table public.articles_fournisseur drop constraint if exists articles_fournisseur_nom_court_valide;
  alter table public.fournisseurs drop column if exists nom_court;
  alter table public.articles_fournisseur drop column if exists nom_court;
end $$;
\endif
