-- 211 : RETOUR ARRIÈRE (pas une migration ; joué par le test 211). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les tables `echeances_*`, leurs lignes et la colonne fournisseurs.sous_traitant restent,
-- avec leurs cadenas et leurs règles de sécurité par ligne. Les droits de porte sur les tables, les vues et les fonctions du module sont retirés (les tables sont donc fermées à tous) ;
-- modifier_fournisseur revient à son corps de 110 mot pour mot (le champ « sous_traitant » est de nouveau refusé). Les fichiers du stockage ne sont pas touchés.
-- Restent aussi les fonctions que citent les règles par ligne, les cadenas et les contraintes (listes fermées). Pour tout remettre : migrations/211_echeances.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.echeances_fiches') is null then raise exception '211-revenir : la migration 211 n''est pas installée'; end if;
end $$;

drop view if exists public.v_echeances_sous_traitants;
drop view if exists public.v_echeances_objets;
drop view if exists public.v_echeances_salaries;
drop view if exists public.v_echeances_manquants;
drop view if exists public.v_echeances_etats;
drop view if exists public.v_echeances_gens;

do $$
declare r record;
begin
  for r in select c.relname as nom from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'echeances\_%' loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', r.nom);
    -- « revoke all » sur la table retire aussi les droits donnés colonne par colonne.
  end loop;
  for r in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'echeances\_%'
             and p.proname not in ('echeances_garde', 'echeances_acces_personne', 'echeances_acces_courriel', 'echeances_acces_envoi') loop
    execute format('drop function if exists %s', r.sig);
  end loop;
end $$;

-- modifier_fournisseur : le corps de 110, mot pour mot.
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
  v_vend text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai', 'nom_court', 'vend']) order by k limit 1;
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
  v_vend := v_avant.vend;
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
  -- 110 : ce que vend le fournisseur. null = retour à « inconnu ». Le cadenas fournisseurs_vend_garde (090) refuse ensuite tout appelant qui n'est pas une personne.
  if p_champs ? 'vend' then
    if jsonb_typeof(p_champs -> 'vend') = 'null' then
      v_vend := null;
    elsif jsonb_typeof(p_champs -> 'vend') = 'string' and (p_champs ->> 'vend') = any (array['materiaux', 'services', 'les_deux']) then
      v_vend := p_champs ->> 'vend';
    else
      raise exception 'Fournisseur : ce que vend le fournisseur est « materiaux », « services » ou « les_deux »' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai
     and v_court is not distinct from v_avant.nom_court and v_vend is not distinct from v_avant.vend then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai, nom_court = v_court, vend = v_vend where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_avant.nom_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_avant.vend) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_vend) else '{}'::jsonb end);
end $$;

do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
  perform set_config('app.utilisateur', '', false);
end $$;
