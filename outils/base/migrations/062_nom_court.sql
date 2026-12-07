-- 062 : « NOM COURT » du fournisseur et de l'article fournisseur (Achats ; décision de Jérôme du 06/12/2026 ; brief .claude/briefs/brief-nom-court.md, version 3).
-- Installée sur la base de test et la base réelle de l'espace pilote : constatée le 07/12/2026. Ordre : base d'essai d'abord (répétition à blanc, une transaction, sauvegarde avant), puis la vraie base
-- avec l'accord de Jérôme et l'espace prévenu. L'écran marche AVANT l'installation (dictionnaire vide, champ grisé). Numéro : 061 est réservé à « Tous les articles ».
--
-- Ce que fait ce fichier :
--   1. fournisseurs.nom_court et articles_fournisseur.nom_court : texte facultatif, sans valeur par défaut (instantané, aucune ligne réécrite). Contrainte : vide interdit
--      (le vide est NULL), pas d'espace en bout, 14 caractères au plus (fournisseur) et 24 (article fournisseur) : limites validées par Jérôme le 06/12/2026.
--      Ce n'est PAS une clé métier (aucun cadenas) : la désignation reste figée, le nom court se règle à la main.
--   2. modifier_fournisseur : refaite depuis la version de 027 avec « nom_court » en plus (texte ou null ; vide ou espaces = null = retour au vrai nom ; plus de 14 caractères =
--      refus nom_court_trop_long). Garde « essai_reserve » de 027 gardée telle quelle ; « rien de changé = rien d'écrit » compare aussi nom_court ; journal : nom_court
--      seulement s'il change.
--   3. modifier_article_fournisseur(id, champs, qui) : fonction neuve, un seul champ permis (nom_court, 24 caractères au plus) ; tout autre champ (la désignation en
--      particulier) = champ_non_modifiable ; article introuvable = article_introuvable ; pas de garde d'archivage (comme modifier_fournisseur).
--   4. Le mode d'emploi : nom_court « oui » sans phrase (comme nom et e-mail).
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français, carte fermée).
-- L'espace insécable (U+00A0) est remplacé par une espace ordinaire AVANT btrim (fonctions de rangement), et la contrainte le refuse.
-- AVANT D'INSTALLER OU DE SAISIR : ne pas saisir de nom court avant la PR de suite qui branche Prix et hausses, Négociations et les autres onglets (cohérence entre écrans).
-- Écrans NON branchés par cette PR : Tableau des achats (Prix et hausses, Négociations, Contestations, Fournisseurs, Chantiers, courbes, surcoût, bandeau), Tous les articles (arbre), exports d'articles et du Tableau des achats, assistants.
--
-- Aucune vue recréée (le nom court est lu à part par l'application). Rejouable. Retour arrière : scripts/062-revenir.sql. Prouvée par le test 64_nom_court.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'essai' and not attisdropped) then
    raise exception '062 demande les migrations 013, 021 et 027';
  end if;
end $$;

-- Les verrous d'abord (le journal en premier), seulement à la 1re application.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'nom_court' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'nom_court' and not attisdropped) then
    lock table public.fournisseurs in share row exclusive mode;
    lock table public.articles_fournisseur in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les colonnes (facultatives : instantané, sans réécriture)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'nom_court' and not attisdropped) then
    alter table public.fournisseurs add column nom_court text;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'nom_court' and not attisdropped) then
    alter table public.articles_fournisseur add column nom_court text;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.fournisseurs'::regclass and conname = 'fournisseurs_nom_court_valide') then
    alter table public.fournisseurs add constraint fournisseurs_nom_court_valide
      check (nom_court is null or (char_length(nom_court) between 1 and 14 and nom_court = btrim(nom_court) and position(chr(160) in nom_court) = 0));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.articles_fournisseur'::regclass and conname = 'articles_fournisseur_nom_court_valide') then
    alter table public.articles_fournisseur add constraint articles_fournisseur_nom_court_valide
      check (nom_court is null or (char_length(nom_court) between 1 and 24 and nom_court = btrim(nom_court) and position(chr(160) in nom_court) = 0));
  end if;
end $$;

-- ------------------------------------------------------------------ 2. modifier_fournisseur : nom, e-mail, « essai » (écran seulement) et « nom_court »
create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
  v_essai boolean;
  v_court text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai', 'nom_court']) order by k limit 1;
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
  v_court := v_avant.nom_court;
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
  if p_champs ? 'nom_court' then
    if jsonb_typeof(p_champs -> 'nom_court') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom court doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_court := nullif(btrim(regexp_replace(replace(coalesce(p_champs ->> 'nom_court', ''), chr(160), ' '), '\s+', ' ', 'g')), '');
    if char_length(v_court) > 14 then
      raise exception 'Fournisseur : le nom court est trop long (14 caractères au plus)' using errcode = 'P0001', detail = 'nom_court_trop_long';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai
     and v_court is not distinct from v_avant.nom_court then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai, nom_court = v_court where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_avant.nom_court) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_court) else '{}'::jsonb end);
end $$;

-- Droits : les mêmes que 021 et 027 (create or replace les garde ; reposés ici pour que 062 se joue seule).
do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

-- ------------------------------------------------------------------ 3. modifier_article_fournisseur : le nom court seulement
create or replace function public.modifier_article_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.articles_fournisseur%rowtype;
  v_inconnue text;
  v_court text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Article fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Article fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom_court']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Article fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  select * into v_avant from public.articles_fournisseur a where a.id = p_id for update;
  if not found then
    raise exception 'Article fournisseur introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  v_court := v_avant.nom_court;
  if p_champs ? 'nom_court' then
    if jsonb_typeof(p_champs -> 'nom_court') not in ('string', 'null') then
      raise exception 'Article fournisseur : le nom court doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_court := nullif(btrim(regexp_replace(replace(coalesce(p_champs ->> 'nom_court', ''), chr(160), ' '), '\s+', ' ', 'g')), '');
    if char_length(v_court) > 24 then
      raise exception 'Article fournisseur : le nom court est trop long (24 caractères au plus)' using errcode = 'P0001', detail = 'nom_court_trop_long';
    end if;
  end if;
  if v_court is not distinct from v_avant.nom_court then
    return;   -- rien de changé : rien d'écrit
  end if;
  update public.articles_fournisseur set nom_court = v_court where id = p_id;
  perform public.journaliser_modification('articles_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom_court', v_avant.nom_court), jsonb_build_object('nom_court', v_court));
end $$;

do $$ begin
  execute 'revoke all on function public.modifier_article_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_article_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 4. Le mode d'emploi (écrit à la main, sans cadenas ni phrase : comme nom et e-mail)
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('fournisseurs', 'nom_court', 'saisi', 'oui', null, true),
       ('articles_fournisseur', 'nom_court', 'saisi', 'oui', null, true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;

select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
