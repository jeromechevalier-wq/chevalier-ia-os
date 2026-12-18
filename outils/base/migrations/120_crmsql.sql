-- 120 : le RÉPERTOIRE CŒUR du socle, préfixe « crmsql_ » (décisions 42 à 61 de la spec « fusion fournisseurs / clients », brief C1). Cinq tables NEUVES, sans écran :
-- les personnes, les organisations, les étiquettes, et qui porte quelle étiquette (une table de liens pour les personnes, une pour les organisations).
-- Ce n'est pas un module : c'est le socle sur lequel Trésorerie et Devis s'appuieront (colonnes de lien « personne_id » / « organisation_id »). Rien ne s'affiche.
-- Prérequis : 001 (socle), 002 (luhn_valide), 009 (est_email, listes fermées), 012 (par_ou), 013 (mode d'emploi), 020 (raison_sans_cle_metier), 050 (espaces) et 087
-- (tresorerie_reprise_nom : la règle de comparaison des noms, sans accents ni majuscules ; elle sert aux index et aux doublons). Ne dépend ni de 078 ni de 119.
--
-- Ce que fait ce fichier :
--   1. crmsql_organisations (SIREN facultatif, unique par espace archivées comprises ; numéro de TVA), crmsql_personnes (un seul champ « nom » ; « travaille chez » = une
--      organisation), crmsql_etiquettes (une seule liste pour les deux), crmsql_personnes_etiquettes et crmsql_organisations_etiquettes (un lien par couple, retirer =
--      « actif » à faux, jamais d'effacement). Toute clé étrangère passe par (espace_id, id) : une fiche d'un autre espace est refusée par la base.
--   2. Le CADENAS (crmsql_garde, déclencheur ab_crmsql_garde sur les cinq tables) : rien ne s'écrit hors des fonctions ci-dessous (marque « app.crmsql_porte » posée par
--      elles), jamais par un rôle de robot (n8n, indicateurs, robots de lecture et de courrier), même si ce rôle pose la marque lui-même. Une étiquette protégée (code rempli)
--      ne se renomme pas, ne s'archive pas, ne change pas de code. Un lien ne change ni de fiche ni d'étiquette et n'est jamais archivé (c'est « actif » qui dit l'état).
--   3. Les fonctions (droits de l'appelant, qui s'exécutent avec les droits de celui qui appelle) : crmsql_creer_organisation / crmsql_creer_personne, crmsql_modifier_organisation / _personne
--      (garde « modifié entre-temps » à la milliseconde), crmsql_archiver_* et crmsql_remettre_* (une fiche ne se supprime jamais), crmsql_poser_etiquettes_organisation /
--      _personne (remplace la liste des étiquettes de la fiche), crmsql_poser_etiquettes_protegees (les six étiquettes de l'espace). Le doublon de nom est tenu par la base
--      (verrou court par espace) ; le refus « doublon_nom » se confirme par p_confirmer_doublon. Chaque geste écrit une ligne de journal explicite (avant / après).
--      Fonctions internes : crmsql_nettoyer_champs, crmsql_etiquettes_valides, crmsql_doublon_nom, crmsql_verrou_nom, crmsql_refuser, crmsql_assurer_etiquettes_interne,
--      crmsql_poser_etiquettes_interne. Pas de fonction de lecture : la lecture se fait par requêtes (rôle porte).
--   4. Les SIX étiquettes protégées (Client, Prospect, Salarié, Tiers, Cotisations, TVA ; code client, prospect, salarie, tiers, cotisations, tva) sont posées dans chaque espace
--      connu en fin de fichier, et « à la première utilisation » dans un espace créé plus tard (chaque fonction de création les assure). Jamais en double.
--   5. Droits : porte lit, insère, met à jour (le cadenas refuse tout hors des fonctions) ; robot_reflets (n8n) et indicateurs LISENT seulement ; robot_lecture et robot_courrier :
--      rien ; personne n'efface ni ne vide. Posés en fin de fichier, un par un.
--
-- Refus : errcode P0001 et un code dans « detail » (le service les traduit) : qui_obligatoire, nom_obligatoire, nom_invalide, texte_trop_long, siren_invalide, siren_en_double,
-- tva_invalide, email_invalide, telephone_invalide, doublon_nom, organisation_introuvable, fiche_introuvable, fiche_archivee, champ_inconnu, champs_invalides, modifie_entre_temps,
-- etiquette_introuvable, nom_deja_pris ; posés par le cadenas : fiche_par_bouton, etiquette_protegee, cle_metier_figee. Le « hint » ne porte qu'un identifiant, jamais un nom.
--
-- CONTRAINTE À RETENIR : trois index (crmsql_organisations_nom_idx, crmsql_personnes_nom_idx, crmsql_etiquettes_nom_un) s'appuient sur tresorerie_reprise_nom (087), qui appelle
-- elle-même tresorerie_nom_simple (082). Le corps de ces DEUX fonctions ne change plus et aucune des deux ne se retire : PostgreSQL bloque le retrait de la première, PAS celui de la
-- seconde (sans elle, plus aucune fiche ne s'écrit). Le retour arrière de 087 garde donc tresorerie_reprise_nom. La Trésorerie garde ces deux fonctions (ou les cède au répertoire).
-- LIMITE : un nom sans aucune lettre latine ni chiffre (cyrillique, par exemple) est refusé (nom_invalide), à cause de la règle de comparaison de 087.
-- Palette des couleurs d'étiquette = js/modules/crm/logique.js (COULEURS_ETIQUETTES) ; un changement de palette = une petite migration.
-- REJEU : rejouable (create or replace, if not exists, contraintes retirées puis reposées, étiquettes jamais doublées). Tout rejeu va jusqu'à la DERNIÈRE migration.
-- Après un rejeu de 007 (qui redonne l'écriture à robot_reflets et l'exécution à tous), REJOUER 120 ; en attendant, c'est le cadenas qui refuse.
-- Retour arrière : scripts/120-revenir.sql (retire seulement les droits de porte ; tables, lignes, cadenas et fonctions restent).
-- Prouvée par le test 120_crmsql.sql (et 01, 02, 14, 51, 56) et par tests/base-crmsql.test.js.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.espace_modele()') is null or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '120 demande la migration 050';
  end if;
  if to_regprocedure('public.luhn_valide(text)') is null or to_regprocedure('public.est_email(text)') is null or to_regprocedure('public.tresorerie_reprise_nom(text)') is null then
    raise exception '120 demande luhn_valide (002), est_email et tresorerie_reprise_nom (087)';
  end if;
  if to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null then
    raise exception '120 demande les migrations 012 et 013';
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.registre_tables'::regclass and attname = 'raison_sans_cle_metier' and not attisdropped) then
    raise exception '120 demande la migration 020';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les tables
create table if not exists public.crmsql_organisations (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  siren text,
  numero_tva text,
  email text,
  telephone text,
  adresse text,
  code_postal text,
  ville text,
  note text
);
select public.poser_socle('crmsql_organisations');
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_nom_valide;
alter table public.crmsql_organisations add constraint crmsql_organisations_nom_valide check (char_length(nom) between 1 and 200 and nom = btrim(nom));
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_siren_valide;
alter table public.crmsql_organisations add constraint crmsql_organisations_siren_valide check (siren is null or (siren ~ '^[0-9]{9}$' and public.luhn_valide(siren)));
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_tva_valide;
alter table public.crmsql_organisations add constraint crmsql_organisations_tva_valide check (numero_tva is null or numero_tva ~ '^[A-Z]{2}[A-Z0-9]{2,13}$');
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_email_valide;
alter table public.crmsql_organisations add constraint crmsql_organisations_email_valide check (email is null or (char_length(email) <= 254 and public.est_email(email)));
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_telephone_valide;
alter table public.crmsql_organisations add constraint crmsql_organisations_telephone_valide
  check (telephone is null or (char_length(telephone) between 1 and 40 and telephone ~ '^[0-9 +.()-]+$' and telephone ~ '[0-9]'));
alter table public.crmsql_organisations drop constraint if exists crmsql_organisations_longueurs;
alter table public.crmsql_organisations add constraint crmsql_organisations_longueurs
  check (char_length(coalesce(adresse, '')) <= 500 and char_length(coalesce(code_postal, '')) <= 10 and char_length(coalesce(ville, '')) <= 120 and char_length(coalesce(note, '')) <= 2000);
create unique index if not exists crmsql_organisations_siren_un on public.crmsql_organisations (espace_id, siren) where siren is not null;
create index if not exists crmsql_organisations_nom_idx on public.crmsql_organisations (espace_id, (public.tresorerie_reprise_nom(nom)));

create table if not exists public.crmsql_personnes (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  organisation_id uuid,
  email text,
  telephone text,
  adresse text,
  code_postal text,
  ville text,
  note text
);
select public.poser_socle('crmsql_personnes');
alter table public.crmsql_personnes drop constraint if exists crmsql_personnes_nom_valide;
alter table public.crmsql_personnes add constraint crmsql_personnes_nom_valide check (char_length(nom) between 1 and 200 and nom = btrim(nom));
alter table public.crmsql_personnes drop constraint if exists crmsql_personnes_organisation_fk;
alter table public.crmsql_personnes add constraint crmsql_personnes_organisation_fk
  foreign key (espace_id, organisation_id) references public.crmsql_organisations (espace_id, id);
alter table public.crmsql_personnes drop constraint if exists crmsql_personnes_email_valide;
alter table public.crmsql_personnes add constraint crmsql_personnes_email_valide check (email is null or (char_length(email) <= 254 and public.est_email(email)));
alter table public.crmsql_personnes drop constraint if exists crmsql_personnes_telephone_valide;
alter table public.crmsql_personnes add constraint crmsql_personnes_telephone_valide
  check (telephone is null or (char_length(telephone) between 1 and 40 and telephone ~ '^[0-9 +.()-]+$' and telephone ~ '[0-9]'));
alter table public.crmsql_personnes drop constraint if exists crmsql_personnes_longueurs;
alter table public.crmsql_personnes add constraint crmsql_personnes_longueurs
  check (char_length(coalesce(adresse, '')) <= 500 and char_length(coalesce(code_postal, '')) <= 10 and char_length(coalesce(ville, '')) <= 120 and char_length(coalesce(note, '')) <= 2000);
create index if not exists crmsql_personnes_nom_idx on public.crmsql_personnes (espace_id, (public.tresorerie_reprise_nom(nom)));
create index if not exists crmsql_personnes_organisation_idx on public.crmsql_personnes (espace_id, organisation_id);

create table if not exists public.crmsql_etiquettes (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  couleur text,
  code text
);
select public.poser_socle('crmsql_etiquettes');
alter table public.crmsql_etiquettes drop constraint if exists crmsql_etiquettes_nom_valide;
alter table public.crmsql_etiquettes add constraint crmsql_etiquettes_nom_valide check (char_length(nom) between 1 and 40 and nom = btrim(nom));
select public.poser_contrainte_liste('crmsql_etiquettes', 'crmsql_etiquettes_couleur_liste',
  'couleur is null or couleur = any (array[''#b98ee0'', ''#fd6455'', ''#ecbc06'', ''#3fbf7f'', ''#8a9bb4'', ''#e3cdee''])');
select public.poser_contrainte_liste('crmsql_etiquettes', 'crmsql_etiquettes_code_liste',
  'code is null or code = any (array[''client'', ''prospect'', ''salarie'', ''tiers'', ''cotisations'', ''tva''])');
create unique index if not exists crmsql_etiquettes_code_un on public.crmsql_etiquettes (espace_id, code) where code is not null;
create unique index if not exists crmsql_etiquettes_nom_un on public.crmsql_etiquettes (espace_id, (public.tresorerie_reprise_nom(nom))) where archive_le is null;

create table if not exists public.crmsql_personnes_etiquettes (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null,
  etiquette_id uuid not null,
  actif boolean not null default true
);
select public.poser_socle('crmsql_personnes_etiquettes');
alter table public.crmsql_personnes_etiquettes drop constraint if exists crmsql_personnes_etiquettes_personne_fk;
alter table public.crmsql_personnes_etiquettes add constraint crmsql_personnes_etiquettes_personne_fk
  foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
alter table public.crmsql_personnes_etiquettes drop constraint if exists crmsql_personnes_etiquettes_etiquette_fk;
alter table public.crmsql_personnes_etiquettes add constraint crmsql_personnes_etiquettes_etiquette_fk
  foreign key (espace_id, etiquette_id) references public.crmsql_etiquettes (espace_id, id);
create unique index if not exists crmsql_personnes_etiquettes_un on public.crmsql_personnes_etiquettes (espace_id, personne_id, etiquette_id);
create index if not exists crmsql_personnes_etiquettes_etiquette_idx on public.crmsql_personnes_etiquettes (espace_id, etiquette_id);
create index if not exists crmsql_personnes_etiquettes_personne_idx on public.crmsql_personnes_etiquettes (espace_id, personne_id);

create table if not exists public.crmsql_organisations_etiquettes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  etiquette_id uuid not null,
  actif boolean not null default true
);
select public.poser_socle('crmsql_organisations_etiquettes');
alter table public.crmsql_organisations_etiquettes drop constraint if exists crmsql_organisations_etiquettes_organisation_fk;
alter table public.crmsql_organisations_etiquettes add constraint crmsql_organisations_etiquettes_organisation_fk
  foreign key (espace_id, organisation_id) references public.crmsql_organisations (espace_id, id);
alter table public.crmsql_organisations_etiquettes drop constraint if exists crmsql_organisations_etiquettes_etiquette_fk;
alter table public.crmsql_organisations_etiquettes add constraint crmsql_organisations_etiquettes_etiquette_fk
  foreign key (espace_id, etiquette_id) references public.crmsql_etiquettes (espace_id, id);
create unique index if not exists crmsql_organisations_etiquettes_un on public.crmsql_organisations_etiquettes (espace_id, organisation_id, etiquette_id);
create index if not exists crmsql_organisations_etiquettes_etiquette_idx on public.crmsql_organisations_etiquettes (espace_id, etiquette_id);
create index if not exists crmsql_organisations_etiquettes_organisation_idx on public.crmsql_organisations_etiquettes (espace_id, organisation_id);

-- ------------------------------------------------------------------ 2. Le cadenas (modèle : contacts_fournisseur_garde, 078)
create or replace function public.crmsql_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits. Le compte propriétaire (la migration) n'en est pas un, même superutilisateur
  -- (pour lui, pg_has_role répond toujours vrai) ou créateur des rôles (membre sans héritage, comme dans Cloud SQL).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_porte boolean := coalesce(current_setting('app.crmsql_porte', true), '') = '1' and not v_robot;
begin
  if not v_porte then
    raise exception 'Une fiche se saisit par « + Créer » ou par l''assistant' using errcode = 'P0001', detail = 'fiche_par_bouton';
  end if;
  if tg_table_name = 'crmsql_etiquettes' and tg_op = 'UPDATE' then
    if old.code is not null and (new.code is distinct from old.code or new.nom is distinct from old.nom or new.archive_le is distinct from old.archive_le) then
      raise exception 'Cette étiquette est protégée : elle ne se renomme pas, ne s''archive pas et ne change pas de code' using errcode = 'P0001', detail = 'etiquette_protegee';
    end if;
    if old.code is null and new.code is not null then
      raise exception 'Une étiquette libre ne devient pas une étiquette protégée' using errcode = 'P0001', detail = 'etiquette_protegee';
    end if;
  elsif tg_table_name = 'crmsql_personnes_etiquettes' then
    if new.archive_le is not null or (tg_op = 'UPDATE' and (new.personne_id is distinct from old.personne_id or new.etiquette_id is distinct from old.etiquette_id)) then
      raise exception 'Un lien d''étiquette ne change ni de fiche ni d''étiquette et ne s''archive pas : on le retire (actif à faux)' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
  elsif tg_table_name = 'crmsql_organisations_etiquettes' then
    if new.archive_le is not null or (tg_op = 'UPDATE' and (new.organisation_id is distinct from old.organisation_id or new.etiquette_id is distinct from old.etiquette_id)) then
      raise exception 'Un lien d''étiquette ne change ni de fiche ni d''étiquette et ne s''archive pas : on le retire (actif à faux)' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'] loop
    execute format('drop trigger if exists ab_crmsql_garde on public.%I', t);
    execute format('create trigger ab_crmsql_garde before insert or update on public.%I for each row execute function public.crmsql_garde()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Les fonctions
-- Un refus : un message en français, un code dans « detail », au besoin un identifiant dans « hint » (jamais un nom).
create or replace function public.crmsql_refuser(p_message text, p_detail text, p_hint text default null) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_hint is null then
    raise exception '%', p_message using errcode = 'P0001', detail = p_detail;
  end if;
  raise exception '%', p_message using errcode = 'P0001', detail = p_detail, hint = p_hint;
end $$;

-- Le verrou court du doublon de nom : UNE clé par espace, pour les deux tables de fiches (deux créations du même nom au même instant passent l'une après l'autre).
create or replace function public.crmsql_verrou_nom() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('crmsql_nom:' || public.espace_obligatoire(), 0));
end $$;

-- Contrôle et range les champs reçus (seulement ceux qui sont présents) : espaces du bord retirés, vide = absent, SIREN et TVA sans espaces, TVA en majuscules.
-- Rend les valeurs rangées (null JSON pour « absent »). p_genre : 'organisation' ou 'personne'.
create or replace function public.crmsql_nettoyer_champs(p_genre text, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_permis text[] := case p_genre
    when 'organisation' then array['nom', 'siren', 'numero_tva', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note']
    else array['nom', 'organisation_id', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note'] end;
  v_inconnu text; k text; v jsonb; t text; r jsonb := '{}'::jsonb; v_max integer;
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    perform public.crmsql_refuser('Un objet JSON de champs est attendu', 'champs_invalides');
  end if;
  select x into v_inconnu from jsonb_object_keys(p_champs) x where x <> all (v_permis) order by x limit 1;
  if v_inconnu is not null then
    perform public.crmsql_refuser(format('Ce champ ne se modifie pas ici (%s)', v_inconnu), 'champ_inconnu');
  end if;
  foreach k in array v_permis loop
    if not (p_champs ? k) then continue; end if;
    v := p_champs -> k;
    if jsonb_typeof(v) not in ('string', 'null') then
      perform public.crmsql_refuser(format('Le champ %s est un texte', k), 'champs_invalides');
    end if;
    t := case when jsonb_typeof(v) = 'string' then p_champs ->> k end;
    if k = 'nom' then
      t := btrim(regexp_replace(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201) || chr(8195) || chr(8203) || chr(65279), '    '), '\s+', ' ', 'g'));
      if t = '' then perform public.crmsql_refuser('Le nom est obligatoire', 'nom_obligatoire'); end if;
      if char_length(t) > 200 then perform public.crmsql_refuser('Le nom est trop long (200 caractères au plus)', 'texte_trop_long'); end if;
      if public.tresorerie_reprise_nom(t) = '' then perform public.crmsql_refuser('Le nom doit contenir au moins une lettre ou un chiffre', 'nom_invalide'); end if;
    elsif k = 'siren' then
      t := nullif(regexp_replace(replace(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201) || chr(8195) || chr(8203) || chr(65279), '    '), chr(8239), ' '), '\s', '', 'g'), '');
      if t is not null and (t !~ '^[0-9]{9}$' or not public.luhn_valide(t)) then perform public.crmsql_refuser('Ce numéro SIREN n''est pas valide', 'siren_invalide'); end if;
    elsif k = 'numero_tva' then
      t := nullif(upper(regexp_replace(replace(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201) || chr(8195) || chr(8203) || chr(65279), '    '), chr(8239), ' '), '\s', '', 'g')), '');
      if t is not null and t !~ '^[A-Z]{2}[A-Z0-9]{2,13}$' then perform public.crmsql_refuser('Ce numéro de TVA n''est pas valide', 'tva_invalide'); end if;
    elsif k = 'email' then
      t := nullif(btrim(coalesce(t, '')), '');
      if t is not null and (char_length(t) > 254 or not public.est_email(t)) then perform public.crmsql_refuser('Cette adresse e-mail n''est pas valide', 'email_invalide'); end if;
    elsif k = 'telephone' then
      t := nullif(btrim(regexp_replace(replace(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201) || chr(8195) || chr(8203) || chr(65279), '    '), chr(8239), ' '), '\s+', ' ', 'g')), '');
      if t is not null and (char_length(t) > 40 or t !~ '^[0-9 +.()-]+$' or t !~ '[0-9]') then
        perform public.crmsql_refuser('Ce numéro de téléphone n''est pas valide (chiffres, espaces et + . - ( ) seulement)', 'telephone_invalide');
      end if;
    elsif k in ('code_postal', 'ville') then
      t := nullif(btrim(regexp_replace(translate(coalesce(t, ''), chr(160) || chr(8239) || chr(8201) || chr(8195) || chr(8203) || chr(65279), '    '), '\s+', ' ', 'g')), '');
      v_max := case k when 'code_postal' then 10 else 120 end;
      if char_length(coalesce(t, '')) > v_max then perform public.crmsql_refuser(format('Le champ %s est trop long', k), 'texte_trop_long'); end if;
    elsif k in ('adresse', 'note') then
      t := nullif(btrim(coalesce(t, '')), '');
      v_max := case k when 'adresse' then 500 else 2000 end;
      if char_length(coalesce(t, '')) > v_max then perform public.crmsql_refuser(format('Le champ %s est trop long', k), 'texte_trop_long'); end if;
    elsif k = 'organisation_id' then
      t := nullif(btrim(coalesce(t, '')), '');
      if t is not null then
        begin
          t := t::uuid::text;
        exception when others then
          perform public.crmsql_refuser('L''identifiant de l''organisation n''est pas valide', 'champs_invalides');
        end;
      end if;
    end if;
    r := r || jsonb_build_object(k, t);
  end loop;
  return r;
end $$;

-- Les identifiants d'étiquettes reçus : sans doublon, triés ; chacun doit exister dans l'espace et ne pas être archivé (sinon etiquette_introuvable). Rien reçu = liste vide.
create or replace function public.crmsql_etiquettes_valides(p_etiquettes uuid[]) returns uuid[]
language plpgsql
set search_path = public, pg_temp as $$
declare v uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(distinct e order by e), '{}') into v from unnest(coalesce(p_etiquettes, '{}')) e;
  if exists (select 1 from unnest(v) e where not exists (select 1 from public.crmsql_etiquettes q where q.id = e and q.espace_id = v_espace and q.archive_le is null)) then
    perform public.crmsql_refuser('Étiquette introuvable', 'etiquette_introuvable');
  end if;
  return v;
end $$;

-- Une autre fiche NON archivée de la MÊME table dont le nom simplifié est le même (sans majuscules, accents ni espaces en trop) ? Rend son identifiant, ou null.
create or replace function public.crmsql_doublon_nom(p_genre text, p_nom text, p_sauf uuid) returns uuid
language plpgsql stable
set search_path = public, pg_temp as $$
declare v uuid; v_espace text := public.espace_obligatoire(); v_cle text := public.tresorerie_reprise_nom(p_nom);
begin
  if p_genre = 'organisation' then
    select o.id into v from public.crmsql_organisations o
     where o.espace_id = v_espace and o.archive_le is null and o.id is distinct from p_sauf and public.tresorerie_reprise_nom(o.nom) = v_cle
     order by o.cree_le, o.id limit 1;
  else
    select p.id into v from public.crmsql_personnes p
     where p.espace_id = v_espace and p.archive_le is null and p.id is distinct from p_sauf and public.tresorerie_reprise_nom(p.nom) = v_cle
     order by p.cree_le, p.id limit 1;
  end if;
  return v;
end $$;

-- Les six étiquettes protégées de l'espace COURANT. INTERNE : la marque du cadenas est déjà posée par l'appelant. Idempotente ; rend le nombre posé.
create or replace function public.crmsql_assurer_etiquettes_interne() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); r record; v_n integer := 0; v_i integer;
begin
  for r in select * from (values ('Client', 'client', '#b98ee0'), ('Prospect', 'prospect', '#fd6455'), ('Salarié', 'salarie', '#ecbc06'),
                                 ('Tiers', 'tiers', '#3fbf7f'), ('Cotisations', 'cotisations', '#8a9bb4'), ('TVA', 'tva', '#e3cdee')) as t (nom, code, couleur) loop
    if exists (select 1 from public.crmsql_etiquettes e where e.espace_id = v_espace and e.archive_le is null and e.code is distinct from r.code
                  and public.tresorerie_reprise_nom(e.nom) = public.tresorerie_reprise_nom(r.nom)) then
      perform public.crmsql_refuser('Une étiquette libre porte déjà le nom d''une étiquette protégée : renomme-la d''abord', 'nom_deja_pris');
    end if;
    insert into public.crmsql_etiquettes (nom, couleur, code) values (r.nom, r.couleur, r.code)
    on conflict (espace_id, code) where code is not null do nothing;
    get diagnostics v_i = row_count;
    v_n := v_n + v_i;
  end loop;
  return v_n;
end $$;

-- Pose, dans l'espace courant, les six étiquettes protégées qui manquent (rien à faire = aucune écriture). Appelée par la migration (un espace à la fois) ET au début de chaque
-- fonction de création (« à la première utilisation »). Pose et retire elle-même la marque du cadenas (celle d'avant est remise).
create or replace function public.crmsql_poser_etiquettes_protegees() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_marque text := coalesce(current_setting('app.crmsql_porte', true), ''); v_n integer;
begin
  if (select count(*) from public.crmsql_etiquettes e where e.espace_id = v_espace and e.code is not null) >= 6 then
    return 0;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  v_n := public.crmsql_assurer_etiquettes_interne();
  perform set_config('app.crmsql_porte', v_marque, true);
  return v_n;
end $$;

create or replace function public.crmsql_creer_organisation(p_nom text, p_siren text, p_numero_tva text, p_email text, p_telephone text, p_adresse text, p_code_postal text,
                                                            p_ville text, p_note text, p_etiquettes uuid[], p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v jsonb; v_etiq uuid[]; v_id uuid; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v := public.crmsql_nettoyer_champs('organisation', jsonb_build_object('nom', p_nom, 'siren', p_siren, 'numero_tva', p_numero_tva, 'email', p_email, 'telephone', p_telephone,
                                                                         'adresse', p_adresse, 'code_postal', p_code_postal, 'ville', p_ville, 'note', p_note));
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  perform public.crmsql_poser_etiquettes_protegees();
  v_etiq := public.crmsql_etiquettes_valides(p_etiquettes);
  if v ->> 'siren' is not null then
    select o.id into v_autre from public.crmsql_organisations o where o.espace_id = v_espace and o.siren = v ->> 'siren';
    if v_autre is not null then
      perform public.crmsql_refuser('Une organisation porte déjà ce SIREN', 'siren_en_double', v_autre::text);
    end if;
  end if;
  v_autre := public.crmsql_doublon_nom('organisation', v ->> 'nom', null);
  if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
    perform public.crmsql_refuser('Une organisation porte déjà ce nom', 'doublon_nom', v_autre::text);
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  insert into public.crmsql_organisations (nom, siren, numero_tva, email, telephone, adresse, code_postal, ville, note)
  values (v ->> 'nom', v ->> 'siren', v ->> 'numero_tva', v ->> 'email', v ->> 'telephone', v ->> 'adresse', v ->> 'code_postal', v ->> 'ville', v ->> 'note')
  returning id into v_id;
  insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) select v_id, e from unnest(v_etiq) e;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_organisations', v_id, 'creation', p_qui, p_qui_id, null, v || jsonb_build_object('etiquettes', to_jsonb(v_etiq))
    || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return v_id;
end $$;

create or replace function public.crmsql_creer_personne(p_nom text, p_organisation_id uuid, p_email text, p_telephone text, p_adresse text, p_code_postal text, p_ville text,
                                                        p_note text, p_etiquettes uuid[], p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v jsonb; v_etiq uuid[]; v_id uuid; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v := public.crmsql_nettoyer_champs('personne', jsonb_build_object('nom', p_nom, 'organisation_id', p_organisation_id::text, 'email', p_email, 'telephone', p_telephone,
                                                                     'adresse', p_adresse, 'code_postal', p_code_postal, 'ville', p_ville, 'note', p_note));
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  perform public.crmsql_poser_etiquettes_protegees();
  v_etiq := public.crmsql_etiquettes_valides(p_etiquettes);
  if p_organisation_id is not null and not exists (select 1 from public.crmsql_organisations o where o.id = p_organisation_id and o.espace_id = v_espace and o.archive_le is null for share) then
    perform public.crmsql_refuser('Organisation introuvable', 'organisation_introuvable');
  end if;
  v_autre := public.crmsql_doublon_nom('personne', v ->> 'nom', null);
  if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
    perform public.crmsql_refuser('Une personne porte déjà ce nom', 'doublon_nom', v_autre::text);
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  insert into public.crmsql_personnes (nom, organisation_id, email, telephone, adresse, code_postal, ville, note)
  values (v ->> 'nom', p_organisation_id, v ->> 'email', v ->> 'telephone', v ->> 'adresse', v ->> 'code_postal', v ->> 'ville', v ->> 'note')
  returning id into v_id;
  insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) select v_id, e from unnest(v_etiq) e;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_personnes', v_id, 'creation', p_qui, p_qui_id, null, v || jsonb_build_object('etiquettes', to_jsonb(v_etiq))
    || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return v_id;
end $$;

-- Modifier : p_champs = les seuls champs à changer. Garde « quelqu'un a modifié entre-temps » : le pilote JS tronque à la milliseconde alors que la base garde la microseconde,
-- donc la valeur reçue est acceptée si elle est la date de modification arrondie à la milliseconde (règle de devis-base.js). p_modifie_le nul = pas de garde.
create or replace function public.crmsql_modifier_organisation(p_id uuid, p_champs jsonb, p_modifie_le timestamptz, p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.crmsql_organisations%rowtype; v_new jsonb; v_chg jsonb := '{}'::jsonb; v_old jsonb := '{}'::jsonb; v_ancien jsonb; k text; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then
    perform public.crmsql_refuser('Un objet JSON avec au moins un champ est attendu', 'champs_invalides');
  end if;
  v_new := public.crmsql_nettoyer_champs('organisation', p_champs);
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  select * into v_avant from public.crmsql_organisations o where o.id = p_id and o.espace_id = v_espace for update;
  if not found then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_avant.archive_le is not null then
    perform public.crmsql_refuser('Cette fiche est archivée : remets-la avant de la modifier', 'fiche_archivee');
  end if;
  if p_modifie_le is not null and not (v_avant.modifie_le >= p_modifie_le and v_avant.modifie_le < p_modifie_le + interval '1 millisecond') then
    perform public.crmsql_refuser('Quelqu''un a modifié cette fiche entre-temps', 'modifie_entre_temps');
  end if;
  v_ancien := to_jsonb(v_avant);
  for k in select x from jsonb_object_keys(v_new) x loop
    if v_ancien -> k is distinct from v_new -> k then
      v_chg := v_chg || jsonb_build_object(k, v_new -> k);
      v_old := v_old || jsonb_build_object(k, v_ancien -> k);
    end if;
  end loop;
  if v_chg = '{}'::jsonb then
    return p_id;   -- rien de changé : rien d'écrit
  end if;
  if v_chg ? 'siren' and v_chg ->> 'siren' is not null then
    select o.id into v_autre from public.crmsql_organisations o where o.espace_id = v_espace and o.siren = v_chg ->> 'siren' and o.id <> p_id;
    if v_autre is not null then
      perform public.crmsql_refuser('Une organisation porte déjà ce SIREN', 'siren_en_double', v_autre::text);
    end if;
  end if;
  v_autre := null;
  if v_chg ? 'nom' and public.tresorerie_reprise_nom(v_chg ->> 'nom') <> public.tresorerie_reprise_nom(v_avant.nom) then
    v_autre := public.crmsql_doublon_nom('organisation', v_chg ->> 'nom', p_id);
    if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
      perform public.crmsql_refuser('Une organisation porte déjà ce nom', 'doublon_nom', v_autre::text);
    end if;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_organisations set
    nom = case when v_chg ? 'nom' then v_chg ->> 'nom' else nom end,
    siren = case when v_chg ? 'siren' then v_chg ->> 'siren' else siren end,
    numero_tva = case when v_chg ? 'numero_tva' then v_chg ->> 'numero_tva' else numero_tva end,
    email = case when v_chg ? 'email' then v_chg ->> 'email' else email end,
    telephone = case when v_chg ? 'telephone' then v_chg ->> 'telephone' else telephone end,
    adresse = case when v_chg ? 'adresse' then v_chg ->> 'adresse' else adresse end,
    code_postal = case when v_chg ? 'code_postal' then v_chg ->> 'code_postal' else code_postal end,
    ville = case when v_chg ? 'ville' then v_chg ->> 'ville' else ville end,
    note = case when v_chg ? 'note' then v_chg ->> 'note' else note end
   where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_organisations', p_id, 'modification', p_qui, p_qui_id, v_old,
    v_chg || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return p_id;
end $$;

create or replace function public.crmsql_modifier_personne(p_id uuid, p_champs jsonb, p_modifie_le timestamptz, p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.crmsql_personnes%rowtype; v_new jsonb; v_chg jsonb := '{}'::jsonb; v_old jsonb := '{}'::jsonb; v_ancien jsonb; k text; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then
    perform public.crmsql_refuser('Un objet JSON avec au moins un champ est attendu', 'champs_invalides');
  end if;
  v_new := public.crmsql_nettoyer_champs('personne', p_champs);
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  select * into v_avant from public.crmsql_personnes p where p.id = p_id and p.espace_id = v_espace for update;
  if not found then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_avant.archive_le is not null then
    perform public.crmsql_refuser('Cette fiche est archivée : remets-la avant de la modifier', 'fiche_archivee');
  end if;
  if p_modifie_le is not null and not (v_avant.modifie_le >= p_modifie_le and v_avant.modifie_le < p_modifie_le + interval '1 millisecond') then
    perform public.crmsql_refuser('Quelqu''un a modifié cette fiche entre-temps', 'modifie_entre_temps');
  end if;
  v_ancien := to_jsonb(v_avant);
  for k in select x from jsonb_object_keys(v_new) x loop
    if v_ancien -> k is distinct from v_new -> k then
      v_chg := v_chg || jsonb_build_object(k, v_new -> k);
      v_old := v_old || jsonb_build_object(k, v_ancien -> k);
    end if;
  end loop;
  if v_chg = '{}'::jsonb then
    return p_id;   -- rien de changé : rien d'écrit
  end if;
  if v_chg ? 'organisation_id' and v_chg ->> 'organisation_id' is not null
     and not exists (select 1 from public.crmsql_organisations o where o.id = (v_chg ->> 'organisation_id')::uuid and o.espace_id = v_espace and o.archive_le is null for share) then
    perform public.crmsql_refuser('Organisation introuvable', 'organisation_introuvable');
  end if;
  if v_chg ? 'nom' and public.tresorerie_reprise_nom(v_chg ->> 'nom') <> public.tresorerie_reprise_nom(v_avant.nom) then
    v_autre := public.crmsql_doublon_nom('personne', v_chg ->> 'nom', p_id);
    if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
      perform public.crmsql_refuser('Une personne porte déjà ce nom', 'doublon_nom', v_autre::text);
    end if;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_personnes set
    nom = case when v_chg ? 'nom' then v_chg ->> 'nom' else nom end,
    organisation_id = case when v_chg ? 'organisation_id' then (v_chg ->> 'organisation_id')::uuid else organisation_id end,
    email = case when v_chg ? 'email' then v_chg ->> 'email' else email end,
    telephone = case when v_chg ? 'telephone' then v_chg ->> 'telephone' else telephone end,
    adresse = case when v_chg ? 'adresse' then v_chg ->> 'adresse' else adresse end,
    code_postal = case when v_chg ? 'code_postal' then v_chg ->> 'code_postal' else code_postal end,
    ville = case when v_chg ? 'ville' then v_chg ->> 'ville' else ville end,
    note = case when v_chg ? 'note' then v_chg ->> 'note' else note end
   where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_personnes', p_id, 'modification', p_qui, p_qui_id, v_old,
    v_chg || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return p_id;
end $$;

-- Archiver : on pose archive_le (la base y met l'heure et la personne) ; jamais de suppression ; les personnes d'une organisation archivée restent. Rejouable : déjà archivée = rien d'écrit.
create or replace function public.crmsql_archiver_organisation(p_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_arch boolean; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v_espace := public.espace_obligatoire();
  select o.archive_le is not null into v_arch from public.crmsql_organisations o where o.id = p_id and o.espace_id = v_espace for update;
  if v_arch is null then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_arch then
    return p_id;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_organisations set archive_le = now() where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_organisations', p_id, 'archiver', p_qui, p_qui_id, jsonb_build_object('archivee', false), jsonb_build_object('archivee', true));
  return p_id;
end $$;

create or replace function public.crmsql_archiver_personne(p_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_arch boolean; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v_espace := public.espace_obligatoire();
  select p.archive_le is not null into v_arch from public.crmsql_personnes p where p.id = p_id and p.espace_id = v_espace for update;
  if v_arch is null then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_arch then
    return p_id;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_personnes set archive_le = now() where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_personnes', p_id, 'archiver', p_qui, p_qui_id, jsonb_build_object('archivee', false), jsonb_build_object('archivee', true));
  return p_id;
end $$;

-- Remettre : vider archive_le. Refusé (doublon_nom) si une autre fiche active de la même table porte le même nom simplifié, sauf p_confirmer_doublon. Le SIREN ne peut pas avoir
-- été repris entre-temps (unique, archivées comprises). Rejouable : déjà active = rien d'écrit.
create or replace function public.crmsql_remettre_organisation(p_id uuid, p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.crmsql_organisations%rowtype; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  select * into v_avant from public.crmsql_organisations o where o.id = p_id and o.espace_id = v_espace for update;
  if not found then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_avant.archive_le is null then
    return p_id;
  end if;
  v_autre := public.crmsql_doublon_nom('organisation', v_avant.nom, p_id);
  if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
    perform public.crmsql_refuser('Une organisation active porte déjà ce nom', 'doublon_nom', v_autre::text);
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_organisations set archive_le = null where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_organisations', p_id, 'desarchiver', p_qui, p_qui_id, jsonb_build_object('archivee', true),
    jsonb_build_object('archivee', false) || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return p_id;
end $$;

create or replace function public.crmsql_remettre_personne(p_id uuid, p_confirmer_doublon boolean, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.crmsql_personnes%rowtype; v_autre uuid; v_espace text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  v_espace := public.espace_obligatoire();
  perform public.crmsql_verrou_nom();
  select * into v_avant from public.crmsql_personnes p where p.id = p_id and p.espace_id = v_espace for update;
  if not found then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_avant.archive_le is null then
    return p_id;
  end if;
  v_autre := public.crmsql_doublon_nom('personne', v_avant.nom, p_id);
  if v_autre is not null and not coalesce(p_confirmer_doublon, false) then
    perform public.crmsql_refuser('Une personne active porte déjà ce nom', 'doublon_nom', v_autre::text);
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  update public.crmsql_personnes set archive_le = null where id = p_id and espace_id = v_espace;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification('crmsql_personnes', p_id, 'desarchiver', p_qui, p_qui_id, jsonb_build_object('archivee', true),
    jsonb_build_object('archivee', false) || case when v_autre is not null then jsonb_build_object('raison', 'doublon de nom confirmé') else '{}'::jsonb end);
  return p_id;
end $$;

-- Les étiquettes d'une fiche : la liste reçue REMPLACE celle de la fiche (celles de la liste passent ou restent actives, les autres passent « actif » à faux ; rien n'est effacé,
-- une seule ligne par couple). Une étiquette archivée ou d'un autre espace est refusée. Une ligne de journal par geste, avec la liste avant / après. Interne : les deux fonctions
-- publiques ci-dessous l'appellent.
create or replace function public.crmsql_poser_etiquettes_interne(p_genre text, p_id uuid, p_etiquettes uuid[], p_qui text, p_qui_id uuid)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_fiches text := case p_genre when 'personne' then 'crmsql_personnes' else 'crmsql_organisations' end;
  v_liens text := case p_genre when 'personne' then 'crmsql_personnes_etiquettes' else 'crmsql_organisations_etiquettes' end;
  v_col text := case p_genre when 'personne' then 'personne_id' else 'organisation_id' end;
  v_espace text; v_arch boolean; v_avant uuid[]; v_new uuid[];
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  if p_etiquettes is null then
    perform public.crmsql_refuser('Une liste d''étiquettes est attendue (vide pour les retirer toutes)', 'champs_invalides');
  end if;
  v_espace := public.espace_obligatoire();
  execute format('select archive_le is not null from public.%I where id = $1 and espace_id = $2 for update', v_fiches) into v_arch using p_id, v_espace;
  if v_arch is null then
    perform public.crmsql_refuser('Fiche introuvable', 'fiche_introuvable');
  end if;
  if v_arch then
    perform public.crmsql_refuser('Cette fiche est archivée : remets-la avant de changer ses étiquettes', 'fiche_archivee');
  end if;
  v_new := public.crmsql_etiquettes_valides(p_etiquettes);
  execute format('select coalesce(array_agg(etiquette_id order by etiquette_id), ''{}'') from public.%I where espace_id = $1 and %I = $2 and actif', v_liens, v_col)
    into v_avant using v_espace, p_id;
  if v_avant = v_new then
    return p_id;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  execute format('update public.%I set actif = false where espace_id = $1 and %I = $2 and actif and etiquette_id <> all ($3)', v_liens, v_col) using v_espace, p_id, v_new;
  execute format('insert into public.%I (%I, etiquette_id) select $1, e from unnest($2) e on conflict (espace_id, %I, etiquette_id) do update set actif = true where %I.actif = false',
                 v_liens, v_col, v_col, v_liens) using p_id, v_new;
  perform set_config('app.crmsql_porte', '', true);
  perform public.journaliser_modification(v_fiches, p_id, 'modification', p_qui, p_qui_id, jsonb_build_object('etiquettes', to_jsonb(v_avant)), jsonb_build_object('etiquettes', to_jsonb(v_new)));
  return p_id;
end $$;

create or replace function public.crmsql_poser_etiquettes_personne(p_id uuid, p_etiquettes uuid[], p_qui text, p_qui_id uuid default null) returns uuid
language sql
set search_path = public, pg_temp as $$ select public.crmsql_poser_etiquettes_interne('personne', p_id, p_etiquettes, p_qui, p_qui_id) $$;

create or replace function public.crmsql_poser_etiquettes_organisation(p_id uuid, p_etiquettes uuid[], p_qui text, p_qui_id uuid default null) returns uuid
language sql
set search_path = public, pg_temp as $$ select public.crmsql_poser_etiquettes_interne('organisation', p_id, p_etiquettes, p_qui, p_qui_id) $$;

-- ------------------------------------------------------------------ 4. Droits (posés un par un : 007 les redonne à chaque rejeu, voir « REJEU » plus haut)
revoke all on public.crmsql_organisations from public, porte, robot_reflets, indicateurs;
revoke all on public.crmsql_personnes from public, porte, robot_reflets, indicateurs;
revoke all on public.crmsql_etiquettes from public, porte, robot_reflets, indicateurs;
revoke all on public.crmsql_personnes_etiquettes from public, porte, robot_reflets, indicateurs;
revoke all on public.crmsql_organisations_etiquettes from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.crmsql_organisations to porte;   -- écrites par les fonctions (droits de l'appelant) ; le cadenas refuse le reste
grant select, insert, update on public.crmsql_personnes to porte;
grant select, insert, update on public.crmsql_etiquettes to porte;
grant select, insert, update on public.crmsql_personnes_etiquettes to porte;
grant select, insert, update on public.crmsql_organisations_etiquettes to porte;
grant select on public.crmsql_organisations to robot_reflets, indicateurs;   -- n8n et les indicateurs LISENT seulement
grant select on public.crmsql_personnes to robot_reflets, indicateurs;
grant select on public.crmsql_etiquettes to robot_reflets, indicateurs;
grant select on public.crmsql_personnes_etiquettes to robot_reflets, indicateurs;
grant select on public.crmsql_organisations_etiquettes to robot_reflets, indicateurs;
do $$
declare t text; f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      foreach t in array array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'] loop
        execute format('revoke all on public.%I from %I', t, r);
      end loop;
    end if;
  end loop;
  foreach f in array array['crmsql_garde()', 'crmsql_refuser(text, text, text)', 'crmsql_verrou_nom()', 'crmsql_nettoyer_champs(text, jsonb)', 'crmsql_etiquettes_valides(uuid[])',
                           'crmsql_doublon_nom(text, text, uuid)', 'crmsql_assurer_etiquettes_interne()', 'crmsql_poser_etiquettes_protegees()',
                           'crmsql_creer_organisation(text, text, text, text, text, text, text, text, text, uuid[], boolean, text, uuid)',
                           'crmsql_creer_personne(text, uuid, text, text, text, text, text, text, uuid[], boolean, text, uuid)',
                           'crmsql_modifier_organisation(uuid, jsonb, timestamptz, boolean, text, uuid)', 'crmsql_modifier_personne(uuid, jsonb, timestamptz, boolean, text, uuid)',
                           'crmsql_archiver_organisation(uuid, text, uuid)', 'crmsql_archiver_personne(uuid, text, uuid)',
                           'crmsql_remettre_organisation(uuid, boolean, text, uuid)', 'crmsql_remettre_personne(uuid, boolean, text, uuid)',
                           'crmsql_poser_etiquettes_interne(text, uuid, uuid[], text, uuid)', 'crmsql_poser_etiquettes_personne(uuid, uuid[], text, uuid)',
                           'crmsql_poser_etiquettes_organisation(uuid, uuid[], text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('crmsql_organisations', 'source', null, null, false,
   'Les entreprises et organismes (client, caisse, banque, notaire, bailleur...) du répertoire cœur ; un SIREN facultatif, unique par espace ; une fiche archivée reste.',
   'Une fiche par organisation, sans clé naturelle obligatoire (le SIREN est facultatif et modifiable) ; écrite seulement par les fonctions du répertoire.'),
  ('crmsql_personnes', 'source', null, null, false,
   'Les personnes (particuliers, salariés, contacts) du répertoire cœur ; un nom complet, éventuellement rattachée à une organisation ; une fiche archivée reste.',
   'Un nom complet, sans clé naturelle ; écrite seulement par les fonctions du répertoire.'),
  ('crmsql_etiquettes', 'source', null, null, false,
   'La liste des étiquettes des fiches (personnes et organisations) ; six sont protégées (code rempli : client, prospect, salarie, tiers, cotisations, tva).',
   'Un nom et un code facultatif ; écrite seulement par les fonctions du répertoire.'),
  ('crmsql_personnes_etiquettes', 'source', null, null, false,
   'Qui porte quelle étiquette (personnes) ; retirer une étiquette = actif à faux, rien n''est effacé.',
   'Un lien fiche + étiquette, unique par couple ; écrit seulement par les fonctions du répertoire.'),
  ('crmsql_organisations_etiquettes', 'source', null, null, false,
   'Qui porte quelle étiquette (organisations) ; retirer une étiquette = actif à faux, rien n''est effacé.',
   'Un lien fiche + étiquette, unique par couple ; écrit seulement par les fonctions du répertoire.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t) from unnest(array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes']) t;
select public.poser_liste_tables_journal();
select public.poser_par_ou(t) from unnest(array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes']) t;
select public.poser_id_fige(t) from unnest(array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes']) t;

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Une fiche se saisit par « + Créer » ou par l''assistant.'
 where objet in ('crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes');
create or replace function pg_temp.cas_120(p_objet text, p_champ text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, 'saisi', 'non', 'Une fiche se modifie par « + Créer » ou par l''assistant.', true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_120(c.relname::text, a.attname::text)
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'public'::regnamespace and c.relname in ('crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes')
   and a.attname not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_par', 'par_ou');
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 6. Les six étiquettes protégées dans CHAQUE espace connu : un espace à la fois (la sécurité par ligne forcée vaut aussi pour le propriétaire)
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.crmsql_porte', '1', true);
    perform public.crmsql_poser_etiquettes_protegees();
    perform set_config('app.crmsql_porte', '', true);
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
