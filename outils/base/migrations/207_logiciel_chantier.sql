-- 207 : LA COPIE DU LOGICIEL DE CHANTIER, côté base : les miroirs (chantiers, tâches, heures, personnes), les liens entre nos chantiers et les leurs, l'historique de connexion,
-- la voie du robot et les vues. Aucun écran, aucun serveur : ils viennent ensuite. Brief L3, partie A (specs privées).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 187 (garde en tête ; 187 demande 100, 103, 108 et 177) et après 058 et 088 : sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après : `chantiers` inchangée (nombre de lignes et contenu), 0 ligne dans les tables neuves.
-- Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Aucune ligne existante n'est écrite. Elle redéfinit DEUX vues de 187 (v_chantiers_vendu, v_rentabilite_chantiers) SANS changer leurs colonnes
-- ni leurs types (en mode autonome elles rendent la même chose), et pose un déclencheur sur `chantiers` qui refuse une création à la main EN MODE RELIÉ seulement.
-- Aucune fonction « security definer ».
--
-- GESTE HORS MIGRATION, une fois par base (comme 058) : grant robot_tiers to <compte de connexion> with inherit false, set true. Sans lui, la copie échoue (une panne visible).
--   Le garde-fou « rejeu avec la variable email_jerome refusé » de 058 couvre déjà les lignes écrites par robot:tiers (il se déclenche dès que robot_lecture existe).
--
-- LES RÈGLES :
--   - un miroir n'est écrit que par le robot, après tiers_entrer_copie(), en ajout seul ; rien n'est jamais effacé ;
--   - une ligne d'heures n'a pas de numéro là-bas : on remplace le JOUR entier par une version de plus, seulement s'il a changé (tiers_ranger_heures, un seul endroit) ;
--     la base trie les lignes d'un jour dans un ordre fixe avant d'en prendre l'empreinte ; deux lignes identiques restent deux ;
--   - une liste coupée ou vide ne « retire » jamais rien ;
--   - l'historique de connexion ne se modifie pas : une ligne de début, une ligne de fin ;
--   - aucune fiche n'est créée toute seule : « créer ici » est le geste d'une personne.
-- CALCUL COMPLIQUÉ, à un seul endroit : « quel mode valait ce jour-là ? » = rentabilite_mode_au(jour), la dernière ligne (par `ordre`) de rentabilite_modes dont la date est
-- arrivée ce jour-là. Lue par v_heures (un jour d'un mode autonome ne donne aucune heure « reçue »).
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS UN REJEU DE 187 (ou de 100, 103, 108) : REJOUER 207 dans la même transaction (187 remet ses deux vues et reprend à n8n la lecture du mode).
--   (2) APRÈS TOUT REJEU DE 007 : rejouer 187 PUIS 207 (007 redonne des droits sur toutes les tables et fonctions à porte, robot_reflets et indicateurs ; la partie 7 les retire).
--   (3) APRÈS UN REJEU DE 009, 054, 058, 083, 085 ou 088 : rejouer 207 (chacune redéfinit les listes fermées « qui », « par où » ou « source » sans robot:tiers).
--   (4) Voir « Un passage ou un rejeu : la même base » dans outils/base/REGLES.md.
--   (5) Retour arrière : scripts/207-revenir.sql (les lignes restent).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.chantiers_vendus') is null or to_regprocedure('public.rentabilite_mode()') is null or to_regprocedure('public.geste_d_une_personne()') is null
     or not ('robot:regles' = any (public.acteurs_sans_personne())) or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '207 demande les migrations 058, 088 et 187';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 187).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La voie du robot : un acteur, une source de miroir, un rôle
-- Dernière définition des listes « qui » et « par où » : 088, plus robot:tiers. « source » : 009, plus logiciel_chantier.
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles', 'robot:tiers']::text[] $$;

create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:(courrier|lecture|routine|copie|regles|tiers))$' $$;

create or replace function public.est_source_nom_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and char_length(p) <= 200 and p ~ '^(courriel|depot|lecture|relecture|openrouter|reprise|n8n|logiciel_chantier)(:[^[:cntrl:][:space:]][^[:cntrl:]]*)?$' $$;

do $$
declare r record;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in select c.relname::text as t, k.conname::text as nom
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
            order by 1, 2 loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.nom);
    exception when check_violation then
      raise notice '207 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
end $$;

-- Modèle : robot_lecture (058). Membre de robot_reflets SANS héritage et SANS « set » : il passe les cadenas des reflets sans avoir aucun droit de robot_reflets.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_tiers') then
    create role robot_tiers nologin nobypassrls nosuperuser nocreatedb nocreaterole;
  end if;
end $$;
grant robot_reflets to robot_tiers with inherit false, set false;
grant usage on schema public to robot_tiers;

-- ------------------------------------------------------------------ 2. Les miroirs (ajout seul) et l'historique
create table if not exists public.chantiers_tiers (
  id uuid primary key default gen_random_uuid(),
  chantier_ref text not null,                          -- leur identifiant
  version integer not null,                            -- un état de plus = une ligne de plus
  etat text not null,                                  -- present | retire
  nom text,
  client text,
  statut_origine text,                                 -- leur mot, tel quel
  statut text not null,                                -- traduit : en_preparation | en_cours | termine | archive | inconnu
  date_debut date,
  date_fin date,
  cree_la_bas_le date,
  vendu_ht numeric(12,2),
  lot_id uuid not null
);
create table if not exists public.taches_tiers (
  id uuid primary key default gen_random_uuid(),
  tache_ref text not null,
  version integer not null,
  etat text not null,
  chantier_ref text not null,
  nom text,
  statut_origine text,
  debut_prevu date,
  fin_prevue date,
  debut_reel date,
  fin_reelle date,
  heures_estimees numeric(12,2),
  lot_id uuid not null
);
create table if not exists public.heures_tiers_jours (
  id uuid primary key default gen_random_uuid(),
  jour date not null,
  version integer not null,
  nb_lignes integer not null,
  total_heures numeric(12,2) not null,
  total_cout_ht numeric(12,2) not null,
  empreinte text not null,
  lot_id uuid not null
);
create table if not exists public.heures_tiers (
  id uuid primary key default gen_random_uuid(),
  jour date not null,
  version integer not null,
  rang integer not null,
  chantier_ref text,                                   -- vide : des heures sans chantier (à regarder), jamais additionnées à un chantier
  personne_ref text not null,
  tache_ref text,
  heures numeric(12,2) not null,
  cout_ht numeric(12,2) not null,
  lot_id uuid not null
);
create table if not exists public.ouvriers_tiers (
  id uuid primary key default gen_random_uuid(),
  personne_ref text not null,
  version integer not null,
  nom text not null,
  lot_id uuid not null
);
create table if not exists public.tiers_echanges (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  echange_id uuid not null,                            -- le même pour la ligne de début et la ligne de fin
  moment text not null,                                -- debut | fin
  quand timestamptz not null default clock_timestamp(),
  systeme text not null,                               -- le code du connecteur
  genre text not null,
  lance_par text not null,                             -- nuit | personne
  qui text,
  resultat text not null,
  raison text,
  duree_ms bigint,
  nb_appels integer,
  nb_lus integer,
  nb_ajoutes integer,
  nb_retires integer,
  nb_ignores integer,
  detail jsonb not null default '{}'::jsonb
);
create table if not exists public.chantiers_correspondances (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  chantier_ref text not null,
  chantier_id uuid not null,
  geste text not null,                                 -- relie | cree_ici | delie
  qui text not null
);

-- PAS DE JOURNAL AUTOMATIQUE sur les miroirs et l'historique (exception NOMMÉE à la règle 7, test 01) : journal_modifications est lu par d'autres rôles (dont n8n) et y
-- copierait les heures, les coûts et les noms. Ces six tables sont en ajout seul : elles sont leur propre histoire. Les liens, posés par une personne, restent journalisés.
select public.poser_socle(t, true, false) from unnest(array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges']) t;
select public.poser_socle('chantiers_correspondances');
do $$
declare t text;
begin
  foreach t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges'] loop
    execute format('drop trigger if exists zz_socle_journal on public.%I', t);
  end loop;
end $$;

-- Les heures, leurs coûts et les noms : une règle de sécurité par ligne EN PLUS de celle de l'espace (modèle : 081). Seuls porte (l'écran, par les vues) et robot_tiers (la copie)
-- voient ou écrivent ces lignes, même si un rejeu de 007 redonne la lecture des tables aux autres rôles.
do $$
declare t text;
begin
  foreach t in array array['heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers'] loop
    execute format('drop policy if exists tiers_lecture_reservee on public.%I', t);
    execute format($p$create policy tiers_lecture_reservee on public.%I as restrictive for all to public
      using (current_user in ('porte', 'robot_tiers')) with check (current_user in ('porte', 'robot_tiers'))$p$, t);
  end loop;
end $$;
select public.poser_reflet(t) from unnest(array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers']) t;

create unique index if not exists chantiers_tiers_source_unique on public.chantiers_tiers (espace_id, source_nom, source_ref);
create unique index if not exists chantiers_tiers_version_unique on public.chantiers_tiers (espace_id, chantier_ref, version);
create unique index if not exists taches_tiers_source_unique on public.taches_tiers (espace_id, source_nom, source_ref);
create unique index if not exists taches_tiers_version_unique on public.taches_tiers (espace_id, tache_ref, version);
create unique index if not exists heures_tiers_jours_source_unique on public.heures_tiers_jours (espace_id, source_nom, source_ref);
create unique index if not exists heures_tiers_jours_version_unique on public.heures_tiers_jours (espace_id, jour, version);
create unique index if not exists heures_tiers_source_unique on public.heures_tiers (espace_id, source_nom, source_ref);
create unique index if not exists heures_tiers_rang_unique on public.heures_tiers (espace_id, jour, version, rang);
create unique index if not exists ouvriers_tiers_source_unique on public.ouvriers_tiers (espace_id, source_nom, source_ref);
create unique index if not exists ouvriers_tiers_version_unique on public.ouvriers_tiers (espace_id, personne_ref, version);
create unique index if not exists tiers_echanges_moment_unique on public.tiers_echanges (espace_id, echange_id, moment);
create index if not exists tiers_echanges_ordre_idx on public.tiers_echanges (espace_id, ordre desc);
create index if not exists chantiers_correspondances_idx on public.chantiers_correspondances (espace_id, chantier_ref, ordre desc);
-- La ligne de début d'un échange porte son identifiant comme clé (id = echange_id) : la ligne de fin et chaque ligne de miroir (lot_id = la copie) la visent.
do $$
declare t text; c text;
begin
  foreach t in array array['tiers_echanges', 'chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers'] loop
    c := case t when 'tiers_echanges' then 'echange_id' else 'lot_id' end;
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_echange_fk');
    execute format('alter table public.%I add constraint %I foreign key (espace_id, %I) references public.tiers_echanges (espace_id, id)', t, t || '_echange_fk', c);
  end loop;
end $$;
alter table public.chantiers_correspondances drop constraint if exists chantiers_correspondances_chantier_fk;
alter table public.chantiers_correspondances add constraint chantiers_correspondances_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);

-- Le filet contre les secrets : aucune clé de ce genre, à aucune profondeur. Le vrai nettoyage est fait par le serveur.
create or replace function public.tiers_detail_propre(p jsonb) returns boolean
language sql immutable parallel safe as
$$ select p is not null and jsonb_typeof(p) = 'object'
      and not jsonb_path_exists(p, '$.** ? (@.type() == "object").keyvalue() ? (@.key like_regex "^(api_token|api_key|apikey|cle|key|token|jeton|bearer|secret|mot_de_passe|authorization|password)$" flag "i")') $$;

select public.poser_contrainte_liste(t, t || '_etat_liste', 'etat = any (array[''present'', ''retire''])') from unnest(array['chantiers_tiers', 'taches_tiers']) t;
select public.poser_contrainte_liste('chantiers_tiers', 'chantiers_tiers_statut_liste', 'statut = any (array[''en_preparation'', ''en_cours'', ''termine'', ''archive'', ''inconnu''])');
select public.poser_contrainte_liste(t, t || '_source_nom_liste', 'public.est_source_nom_valide(source_nom)')
  from unnest(array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers']) t;
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_moment_liste', 'moment = any (array[''debut'', ''fin''])');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_genre_liste',
  'genre = any (array[''connexion'', ''reconnexion'', ''renouvellement'', ''copie_nuit'', ''mise_a_jour'', ''envoi'', ''verification''])');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_lance_par_liste', 'lance_par = any (array[''nuit'', ''personne''])');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_qui_liste', 'qui is null or public.est_personne_valide(qui)');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_resultat_liste', 'resultat = any (array[''en_cours'', ''reussi'', ''partiel'', ''echec''])');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_raison_liste',
  'raison is null or raison = any (array[''cle_absente'', ''cle_refusee_ou_introuvable'', ''injoignable'', ''delai_depasse'', ''trop_d_appels'', ''reponse_illisible'', ''refus_du_logiciel'', ''reglage_illisible'', ''base'', ''interrompu'', ''autre''])');
select public.poser_contrainte_liste('tiers_echanges', 'tiers_echanges_detail_propre', 'public.tiers_detail_propre(detail)');
select public.poser_contrainte_liste('chantiers_correspondances', 'chantiers_correspondances_geste_liste', 'geste = any (array[''relie'', ''cree_ici'', ''delie''])');
select public.poser_contrainte_liste('chantiers_correspondances', 'chantiers_correspondances_qui_liste', 'public.est_personne_valide(qui)');

do $$
declare t text;
begin
  foreach t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'chantiers_correspondances'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ajout_seul', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.ajout_seul()', t || '_ajout_seul', t);
  end loop;
  foreach t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers'] loop
    execute format('drop trigger if exists ab_reflet_copie_le on public.%I', t);
    execute format('create trigger ab_reflet_copie_le before insert on public.%I for each row execute function public.reflet_copie_le()', t);
  end loop;
end $$;

comment on table public.chantiers_tiers is 'Miroir : les états successifs de chaque chantier du logiciel de chantier (une ligne par état observé, ou « retiré »). Ajout seul.';
comment on table public.taches_tiers is 'Miroir : les états successifs de chaque tâche du logiciel de chantier. Ajout seul.';
comment on table public.heures_tiers_jours is 'Miroir : une ligne par version d''un jour d''heures. La dernière version d''un jour fait foi.';
comment on table public.heures_tiers is 'Miroir : les lignes d''heures validées, rangées dans une version d''un jour. Deux lignes identiques restent deux.';
comment on table public.ouvriers_tiers is 'Miroir : les personnes vues dans les heures (un nom nouveau ou changé = une ligne). Jamais « retirées ».';
comment on table public.tiers_echanges is 'L''historique de connexion avec le logiciel de chantier : une ligne de début et une ligne de fin par échange. Jamais modifié ni effacé.';
comment on table public.chantiers_correspondances is 'Le lien entre un chantier d''ici et un chantier du logiciel de chantier. Ajout seul : la dernière ligne d''un chantier de là-bas fait foi.';

-- ------------------------------------------------------------------ 3. Les cadenas : écrit seulement par la voie prévue (propriétaire compris)
create or replace function public.tiers_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.tiers_copie', true), '') <> '1' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:tiers' then
    raise exception '% ne s''écrit que par la copie du logiciel de chantier', tg_table_name using errcode = 'P0001', detail = 'tiers_par_fonction';
  end if;
  return new;
end $$;
create or replace function public.tiers_lien_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.tiers_lien', true), '') <> '1' then
    raise exception '% ne s''écrit que par son bouton', tg_table_name using errcode = 'P0001', detail = 'tiers_par_fonction';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges'] loop
    execute format('drop trigger if exists ab_tiers_garde on public.%I', t);
    execute format('create trigger ab_tiers_garde before insert on public.%I for each row execute function public.tiers_garde()', t);
  end loop;
end $$;
drop trigger if exists ab_tiers_lien_garde on public.chantiers_correspondances;
create trigger ab_tiers_lien_garde before insert on public.chantiers_correspondances for each row execute function public.tiers_lien_garde();

-- ------------------------------------------------------------------ 4. Les fonctions de la copie (voie robot:tiers seulement)
create or replace function public.tiers_entrer_copie() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'robot_tiers' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:tiers'
     or coalesce(public.utilisateur_courant(), '') <> 'robot:tiers' or coalesce(public.espace_courant(), '') = '' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tiers_copie', '1', true);
  return public.utilisateur_courant();
end $$;

create or replace function public.tiers_exiger_copie() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'robot_tiers' or coalesce(current_setting('app.tiers_copie', true), '') <> '1' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:tiers' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  return public.espace_obligatoire();
end $$;

-- « lot » = l'identifiant rendu par tiers_commencer_echange, tant que l'échange n'est pas fini. Rend la source des lignes : logiciel_chantier:<code>.
create or replace function public.tiers_source_du_lot(p_lot uuid) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_systeme text;
begin
  select d.systeme into v_systeme from public.tiers_echanges d
   where d.espace_id = public.espace_courant() and d.echange_id = p_lot and d.moment = 'debut'
     and not exists (select 1 from public.tiers_echanges f where f.espace_id = d.espace_id and f.echange_id = p_lot and f.moment = 'fin');
  if not found then
    raise exception 'Cette copie n''est pas en cours' using errcode = 'P0001', detail = 'lot_inconnu';
  end if;
  return 'logiciel_chantier:' || v_systeme;
end $$;

-- Lit des « lignes » reçues : un tableau d'objets, aux seules clés de `p_forme`, chacune d'un type connu. Au moindre défaut, TOUT l'appel est refusé. Le message
-- ne recopie jamais une valeur reçue. Types : ref (texte obligatoire), texte, date (AAAA-MM-JJ), nombre (au centime, positif ou nul) ; « ! » = obligatoire.
create or replace function public.tiers_lire_lignes(p_lignes jsonb, p_forme jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_res jsonb := '[]'::jsonb; v_ligne jsonb; v_obj jsonb; v_cle text; v_type text; v_oblig boolean; v_val jsonb; v_txt text; v_n numeric; v_i integer := 0;
begin
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau est attendu' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  if jsonb_array_length(p_lignes) > 2000 then
    raise exception 'Lignes : 2000 au plus par appel' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  for v_ligne in select value from jsonb_array_elements(p_lignes) loop
    v_i := v_i + 1;
    if jsonb_typeof(v_ligne) <> 'object' or exists (select 1 from jsonb_object_keys(v_ligne) k where not (p_forme ? k)) then
      raise exception 'Ligne % : objet attendu, sans clé inconnue', v_i using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
    v_obj := '{}'::jsonb;
    for v_cle, v_type in select key, value from jsonb_each_text(p_forme) loop
      v_oblig := right(v_type, 1) = '!';
      v_type := rtrim(v_type, '!');
      v_val := v_ligne -> v_cle;
      v_txt := null;
      if v_val is null or jsonb_typeof(v_val) = 'null' or v_val = '""'::jsonb then
        v_val := 'null'::jsonb;
      elsif v_type = 'nombre' then
        if jsonb_typeof(v_val) <> 'number' then
          raise exception 'Ligne % : % doit être un nombre', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
        end if;
        v_n := (v_val #>> '{}')::numeric;
        if v_n < 0 or v_n >= 10000000000 or v_n <> round(v_n, 2) then
          raise exception 'Ligne % : % doit être positif ou nul, au centime', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
        end if;
        v_val := to_jsonb(round(v_n, 2));
      else
        if jsonb_typeof(v_val) <> 'string' then
          raise exception 'Ligne % : % doit être un texte', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
        end if;
        v_txt := nullif(btrim(v_val #>> '{}'), '');
        if v_txt is null then
          v_val := 'null'::jsonb;
        elsif v_type = 'date' then
          begin
            if v_txt !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'date' using errcode = '22007'; end if;
            v_val := to_jsonb(to_char(v_txt::date, 'YYYY-MM-DD'));
          exception when invalid_datetime_format or datetime_field_overflow then
            raise exception 'Ligne % : % n''est pas une date AAAA-MM-JJ', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
          end;
        else
          if char_length(v_txt) > (case when v_type = 'ref' then 200 else 500 end) then
            raise exception 'Ligne % : % est trop long', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
          end if;
          v_val := to_jsonb(v_txt);
        end if;
      end if;
      if v_oblig and jsonb_typeof(v_val) = 'null' then
        raise exception 'Ligne % : % est obligatoire', v_i, v_cle using errcode = 'P0001', detail = 'lignes_invalides';
      end if;
      v_obj := v_obj || jsonb_build_object(v_cle, v_val);
    end loop;
    v_res := v_res || v_obj;
  end loop;
  return v_res;
end $$;

create or replace function public.tiers_commencer_echange(p_systeme text, p_genre text, p_lance_par text, p_qui text default null) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); v_id uuid := gen_random_uuid();
begin
  if coalesce(p_systeme, '') !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'Code de connecteur invalide' using errcode = 'P0001', detail = 'systeme_invalide';
  end if;
  if p_genre is null or p_genre not in ('connexion', 'reconnexion', 'renouvellement', 'copie_nuit', 'mise_a_jour', 'envoi', 'verification') then
    raise exception 'Genre d''échange inconnu' using errcode = 'P0001', detail = 'genre_inconnu';
  end if;
  if p_lance_par is null or p_lance_par not in ('nuit', 'personne')
     or (p_lance_par = 'nuit' and p_qui is not null) or (p_lance_par = 'personne' and not coalesce(public.est_personne_valide(p_qui), false)) then
    raise exception 'Lancé par : la nuit (sans personne) ou une personne (son adresse e-mail)' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tiers_echanges:' || v_espace, 0));
  -- Une copie à la fois ; sans fin depuis 10 minutes, elle est considérée comme interrompue. Un test de connexion n'est jamais refusé.
  if p_genre in ('copie_nuit', 'mise_a_jour') and exists (
       select 1 from public.tiers_echanges d
        where d.espace_id = v_espace and d.moment = 'debut' and d.genre in ('copie_nuit', 'mise_a_jour') and d.quand > clock_timestamp() - interval '10 minutes'
          and not exists (select 1 from public.tiers_echanges f where f.espace_id = d.espace_id and f.echange_id = d.echange_id and f.moment = 'fin')) then
    raise exception 'Une copie est déjà en cours' using errcode = 'P0001', detail = 'copie_en_cours';
  end if;
  insert into public.tiers_echanges (id, echange_id, moment, systeme, genre, lance_par, qui, resultat)
  values (v_id, v_id, 'debut', p_systeme, p_genre, p_lance_par, p_qui, 'en_cours');
  return v_id;
end $$;

-- p_nombres : un objet aux seules clés duree_ms, nb_appels, nb_lus, nb_ajoutes, nb_retires, nb_ignores (entiers positifs ou nuls) ; sans duree_ms, la base la calcule.
create or replace function public.tiers_finir_echange(p_id uuid, p_resultat text, p_raison text default null, p_nombres jsonb default '{}'::jsonb, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); d public.tiers_echanges%rowtype; v_n jsonb := coalesce(p_nombres, '{}'::jsonb); v_detail jsonb := coalesce(p_detail, '{}'::jsonb);
begin
  perform pg_advisory_xact_lock(hashtextextended('tiers_echanges:' || v_espace, 0));
  select * into d from public.tiers_echanges e where e.espace_id = v_espace and e.echange_id = p_id and e.moment = 'debut';
  if not found then
    raise exception 'Échange introuvable' using errcode = 'P0001', detail = 'echange_introuvable';
  end if;
  if exists (select 1 from public.tiers_echanges e where e.espace_id = v_espace and e.echange_id = p_id and e.moment = 'fin') then
    raise exception 'Cet échange est déjà fini' using errcode = 'P0001', detail = 'echange_deja_fini';
  end if;
  if p_resultat is null or p_resultat not in ('reussi', 'partiel', 'echec') or (p_resultat = 'echec' and p_raison is null) then
    raise exception 'Résultat : reussi, partiel, ou echec avec sa raison' using errcode = 'P0001', detail = 'resultat_invalide';
  end if;
  if jsonb_typeof(v_n) <> 'object' or exists (select 1 from jsonb_each(v_n) x
       where x.key not in ('duree_ms', 'nb_appels', 'nb_lus', 'nb_ajoutes', 'nb_retires', 'nb_ignores') or jsonb_typeof(x.value) <> 'number' or x.value #>> '{}' !~ '^\d{1,9}$') then
    raise exception 'Nombres invalides' using errcode = 'P0001', detail = 'nombres_invalides';
  end if;
  if not public.tiers_detail_propre(v_detail) then
    raise exception 'Détail refusé : un objet sans aucune clé secrète' using errcode = 'P0001', detail = 'detail_secret';
  end if;
  insert into public.tiers_echanges (echange_id, moment, systeme, genre, lance_par, qui, resultat, raison, duree_ms, nb_appels, nb_lus, nb_ajoutes, nb_retires, nb_ignores, detail)
  values (p_id, 'fin', d.systeme, d.genre, d.lance_par, d.qui, p_resultat, p_raison,
          coalesce((v_n ->> 'duree_ms')::bigint, greatest(0, round(extract(epoch from clock_timestamp() - d.quand) * 1000))::bigint),
          (v_n ->> 'nb_appels')::integer, (v_n ->> 'nb_lus')::integer, (v_n ->> 'nb_ajoutes')::integer, (v_n ->> 'nb_retires')::integer, (v_n ->> 'nb_ignores')::integer, v_detail);
end $$;

-- Chantiers et tâches : une ligne pour chaque état nouveau ou changé. « retire » seulement si la liste est complète ET non vide.
create or replace function public.tiers_ranger_objets(p_lot uuid, p_quoi text, p_portee text, p_lignes jsonb, p_complet boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); v_source text; v_l jsonb; v_portee text := nullif(btrim(coalesce(p_portee, '')), '');
        v_lus integer; v_ajoutes integer := 0; v_retires integer := 0;
begin
  if p_quoi = 'chantiers' and v_portee is null then
    v_l := public.tiers_lire_lignes(p_lignes, '{"ref":"ref!","nom":"texte","client":"texte","statut_origine":"texte","statut":"texte!","date_debut":"date","date_fin":"date","cree_le":"date","vendu_ht":"nombre"}');
    if exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'statut' not in ('en_preparation', 'en_cours', 'termine', 'archive', 'inconnu')) then
      raise exception 'Statut de chantier inconnu' using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
  elsif p_quoi = 'taches' and v_portee is not null then
    v_l := public.tiers_lire_lignes(p_lignes, '{"ref":"ref!","chantier_ref":"ref!","nom":"texte","statut_origine":"texte","debut_prevu":"date","fin_prevue":"date","debut_reel":"date","fin_reelle":"date","heures_estimees":"nombre"}');
    if exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'chantier_ref' <> v_portee) then
      raise exception 'Une tâche d''un autre chantier que la portée' using errcode = 'P0001', detail = 'lignes_invalides';
    end if;
  else
    raise exception 'Quoi : « chantiers » (sans portée) ou « taches » (avec le chantier)' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  v_lus := jsonb_array_length(v_l);
  if (select count(distinct x ->> 'ref') from jsonb_array_elements(v_l) x) <> v_lus then
    raise exception 'Le même identifiant deux fois dans la liste' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tiers_miroirs:' || v_espace, 0));
  v_source := public.tiers_source_du_lot(p_lot);

  if p_quoi = 'chantiers' then
    with n as (
      select * from jsonb_to_recordset(v_l) as x(ref text, nom text, client text, statut_origine text, statut text, date_debut date, date_fin date, cree_le date, vendu_ht numeric)
    ), d as (
      select distinct on (c.chantier_ref) c.* from public.chantiers_tiers c where c.espace_id = v_espace order by c.chantier_ref, c.version desc
    )
    insert into public.chantiers_tiers (chantier_ref, version, etat, nom, client, statut_origine, statut, date_debut, date_fin, cree_la_bas_le, vendu_ht, lot_id, source_nom, source_ref)
    select n.ref, coalesce(d.version, 0) + 1, 'present', n.nom, n.client, n.statut_origine, n.statut, n.date_debut, n.date_fin, n.cree_le, nullif(n.vendu_ht, 0), p_lot,
           v_source, n.ref || ':' || (coalesce(d.version, 0) + 1)
      from n left join d on d.chantier_ref = n.ref
     where d.chantier_ref is null or d.etat = 'retire'
        or (d.nom, d.client, d.statut_origine, d.statut, d.date_debut, d.date_fin, d.cree_la_bas_le, d.vendu_ht)
           is distinct from (n.nom, n.client, n.statut_origine, n.statut, n.date_debut, n.date_fin, n.cree_le, nullif(n.vendu_ht, 0)::numeric(12,2));
    get diagnostics v_ajoutes = row_count;
    if coalesce(p_complet, false) and v_lus > 0 then
      with d as (
        select distinct on (c.chantier_ref) c.* from public.chantiers_tiers c where c.espace_id = v_espace order by c.chantier_ref, c.version desc
      )
      insert into public.chantiers_tiers (chantier_ref, version, etat, nom, client, statut_origine, statut, date_debut, date_fin, cree_la_bas_le, vendu_ht, lot_id, source_nom, source_ref)
      select d.chantier_ref, d.version + 1, 'retire', d.nom, d.client, d.statut_origine, d.statut, d.date_debut, d.date_fin, d.cree_la_bas_le, d.vendu_ht, p_lot,
             v_source, d.chantier_ref || ':' || (d.version + 1)
        from d where d.etat = 'present' and not exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'ref' = d.chantier_ref);
      get diagnostics v_retires = row_count;
    end if;
  else
    with n as (
      select * from jsonb_to_recordset(v_l) as x(ref text, chantier_ref text, nom text, statut_origine text, debut_prevu date, fin_prevue date, debut_reel date, fin_reelle date, heures_estimees numeric)
    ), d as (
      select distinct on (t.tache_ref) t.* from public.taches_tiers t where t.espace_id = v_espace order by t.tache_ref, t.version desc
    )
    insert into public.taches_tiers (tache_ref, version, etat, chantier_ref, nom, statut_origine, debut_prevu, fin_prevue, debut_reel, fin_reelle, heures_estimees, lot_id, source_nom, source_ref)
    select n.ref, coalesce(d.version, 0) + 1, 'present', n.chantier_ref, n.nom, n.statut_origine, n.debut_prevu, n.fin_prevue, n.debut_reel, n.fin_reelle, n.heures_estimees, p_lot,
           v_source, n.ref || ':' || (coalesce(d.version, 0) + 1)
      from n left join d on d.tache_ref = n.ref
     where d.tache_ref is null or d.etat = 'retire'
        or (d.chantier_ref, d.nom, d.statut_origine, d.debut_prevu, d.fin_prevue, d.debut_reel, d.fin_reelle, d.heures_estimees)
           is distinct from (n.chantier_ref, n.nom, n.statut_origine, n.debut_prevu, n.fin_prevue, n.debut_reel, n.fin_reelle, n.heures_estimees::numeric(12,2));
    get diagnostics v_ajoutes = row_count;
    if coalesce(p_complet, false) and v_lus > 0 then
      with d as (
        select distinct on (t.tache_ref) t.* from public.taches_tiers t where t.espace_id = v_espace order by t.tache_ref, t.version desc
      )
      insert into public.taches_tiers (tache_ref, version, etat, chantier_ref, nom, statut_origine, debut_prevu, fin_prevue, debut_reel, fin_reelle, heures_estimees, lot_id, source_nom, source_ref)
      select d.tache_ref, d.version + 1, 'retire', d.chantier_ref, d.nom, d.statut_origine, d.debut_prevu, d.fin_prevue, d.debut_reel, d.fin_reelle, d.heures_estimees, p_lot,
             v_source, d.tache_ref || ':' || (d.version + 1)
        from d where d.etat = 'present' and d.chantier_ref = v_portee and not exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'ref' = d.tache_ref);
      get diagnostics v_retires = row_count;
    end if;
  end if;
  return jsonb_build_object('lus', v_lus, 'ajoutes', v_ajoutes, 'retires', v_retires);
end $$;

-- Les heures : le JOUR entier, et seulement s'il a changé. p_du et p_au sont des jours ENTIÈREMENT couverts par la lecture ; toutes les lignes d'un jour arrivent dans le même appel.
create or replace function public.tiers_ranger_heures(p_lot uuid, p_du date, p_au date, p_lignes jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); v_source text; v_l jsonb; v_jour date; v_nouveau jsonb; v_empreinte text; v_avant record; v_version integer;
        v_inchanges integer := 0; v_reecrits integer := 0; v_lignes integer := 0;
begin
  if p_du is null or p_au is null or not isfinite(p_du) or not isfinite(p_au) or p_du > p_au then
    raise exception 'Période invalide' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  v_l := public.tiers_lire_lignes(p_lignes, '{"jour":"date!","chantier_ref":"ref","personne_ref":"ref!","personne_nom":"texte","tache_ref":"ref","heures":"nombre!","cout_ht":"nombre!"}');
  if exists (select 1 from jsonb_array_elements(v_l) x where (x ->> 'jour')::date not between p_du and p_au) then
    raise exception 'Une ligne hors de la période' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  if exists (select 1 from jsonb_array_elements(v_l) x where x ->> 'chantier_ref' is null and (x ->> 'heures')::numeric = 0) then
    raise exception 'Une ligne sans chantier et sans heures ne se range pas' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tiers_miroirs:' || v_espace, 0));
  v_source := public.tiers_source_du_lot(p_lot);

  -- Les jours reçus, plus les jours de la période déjà vus (un jour qui s'est vidé donne une version à 0 ligne ; un jour vide jamais vu n'écrit rien).
  for v_jour in
    select s.j from (select (x ->> 'jour')::date as j from jsonb_array_elements(v_l) x
                     union select h.jour from public.heures_tiers_jours h where h.espace_id = v_espace and h.jour between p_du and p_au) s order by s.j
  loop
    -- L'ordre FIXE (jamais l'ordre d'arrivée) : il donne le rang et l'empreinte.
    select coalesce(jsonb_agg(jsonb_build_array(x.chantier_ref, x.personne_ref, x.tache_ref, x.heures, x.cout_ht)
             order by x.chantier_ref collate "C" nulls first, x.personne_ref collate "C", x.tache_ref collate "C" nulls first, x.heures, x.cout_ht), '[]'::jsonb)
      into v_nouveau
      from jsonb_to_recordset(v_l) as x(jour date, chantier_ref text, personne_ref text, tache_ref text, heures numeric(12,2), cout_ht numeric(12,2))
     where x.jour = v_jour;
    v_empreinte := md5(v_nouveau::text);
    select h.version, h.empreinte into v_avant from public.heures_tiers_jours h where h.espace_id = v_espace and h.jour = v_jour order by h.version desc limit 1;
    if found and v_avant.empreinte = v_empreinte then
      v_inchanges := v_inchanges + 1;
      continue;
    end if;
    v_version := coalesce(v_avant.version, 0) + 1;
    insert into public.heures_tiers_jours (jour, version, nb_lignes, total_heures, total_cout_ht, empreinte, lot_id, source_nom, source_ref)
    select v_jour, v_version, count(*), coalesce(sum((e.v ->> 3)::numeric), 0), coalesce(sum((e.v ->> 4)::numeric), 0), v_empreinte, p_lot, v_source, v_jour::text || ':' || v_version
      from jsonb_array_elements(v_nouveau) e(v);
    insert into public.heures_tiers (jour, version, rang, chantier_ref, personne_ref, tache_ref, heures, cout_ht, lot_id, source_nom, source_ref)
    select v_jour, v_version, e.rang, e.v ->> 0, e.v ->> 1, e.v ->> 2, (e.v ->> 3)::numeric, (e.v ->> 4)::numeric, p_lot, v_source, v_jour::text || ':' || v_version || ':' || e.rang
      from jsonb_array_elements(v_nouveau) with ordinality e(v, rang);
    v_reecrits := v_reecrits + 1;
    v_lignes := v_lignes + jsonb_array_length(v_nouveau);
  end loop;

  -- Les personnes vues : un nom nouveau ou changé (le nom du jour le plus récent).
  with n as (
    select distinct on (x.personne_ref) x.personne_ref, x.personne_nom
      from jsonb_to_recordset(v_l) as x(jour date, personne_ref text, personne_nom text)
     where x.personne_nom is not null order by x.personne_ref, x.jour desc, x.personne_nom collate "C"
  ), d as (
    select distinct on (o.personne_ref) o.* from public.ouvriers_tiers o where o.espace_id = v_espace order by o.personne_ref, o.version desc
  )
  insert into public.ouvriers_tiers (personne_ref, version, nom, lot_id, source_nom, source_ref)
  select n.personne_ref, coalesce(d.version, 0) + 1, n.personne_nom, p_lot, v_source, n.personne_ref || ':' || (coalesce(d.version, 0) + 1)
    from n left join d on d.personne_ref = n.personne_ref
   where d.personne_ref is null or d.nom is distinct from n.personne_nom;

  return jsonb_build_object('jours_inchanges', v_inchanges, 'jours_reecrits', v_reecrits, 'lignes_rangees', v_lignes);
end $$;

-- ------------------------------------------------------------------ 5. Les liens : les deux gestes d'une personne, à l'écran
-- p_notre : l'identifiant d'un chantier d'ici, ou « creer ». Rend l'identifiant du chantier d'ici, ou « inchange ».
create or replace function public.relier_chantier_tiers(p_chantier_ref text, p_notre text, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v_c public.chantiers_tiers%rowtype; v_id uuid; v_archive boolean; v_lien record; v_geste text := 'relie'; v_ligne uuid;
begin
  if not public.geste_d_une_personne() or coalesce(current_setting('app.par_ou', true), '') <> 'ecran' or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Un chantier se relie par une personne, à l''écran' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('chantiers_correspondances:' || v_espace, 0));
  select * into v_c from public.chantiers_tiers c where c.espace_id = v_espace and c.chantier_ref = p_chantier_ref order by c.version desc limit 1;
  if not found then
    raise exception 'Chantier du logiciel de chantier introuvable' using errcode = 'P0001', detail = 'chantier_tiers_introuvable';
  end if;
  if v_c.etat = 'retire' then
    raise exception 'Ce chantier n''est plus dans le logiciel de chantier' using errcode = 'P0001', detail = 'chantier_tiers_retire';
  end if;
  select l.chantier_id, l.geste into v_lien from public.chantiers_correspondances l
   where l.espace_id = v_espace and l.chantier_ref = p_chantier_ref order by l.ordre desc limit 1;
  if found and v_lien.geste <> 'delie' then
    if p_notre = v_lien.chantier_id::text then return 'inchange'; end if;
    raise exception 'Ce chantier de là-bas est déjà relié' using errcode = 'P0001', detail = 'chantier_tiers_deja_relie';
  end if;
  if p_notre = 'creer' then
    -- La fonction de toujours (code CH suivant, trace). Le drapeau ouvre la création même en mode relié.
    perform set_config('app.tiers_creer', '1', true);
    v_id := public.creer_chantier(coalesce(v_c.nom, 'Chantier sans nom'), null, v_c.client, null, null,
      case v_c.statut when 'archive' then 'termine' when 'inconnu' then null else v_c.statut end, null, null, btrim(p_qui), p_qui_id);
    perform set_config('app.tiers_creer', '', true);
    v_geste := 'cree_ici';
  else
    if p_notre is null or p_notre !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Chantier introuvable' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    v_id := p_notre::uuid;
    select c.archive into v_archive from public.chantiers c where c.id = v_id and c.espace_id = v_espace;
    if not found then
      raise exception 'Chantier introuvable' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_archive then
      raise exception 'Chantier archivé : lecture seule' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
    if exists (select 1 from (select distinct on (l.chantier_ref) l.chantier_id, l.geste from public.chantiers_correspondances l
                               where l.espace_id = v_espace order by l.chantier_ref, l.ordre desc) x where x.geste <> 'delie' and x.chantier_id = v_id) then
      raise exception 'Ce chantier est déjà relié' using errcode = 'P0001', detail = 'chantier_deja_relie';
    end if;
  end if;
  perform set_config('app.tiers_lien', '1', true);
  insert into public.chantiers_correspondances (chantier_ref, chantier_id, geste, qui) values (p_chantier_ref, v_id, v_geste, btrim(p_qui)) returning id into v_ligne;
  perform set_config('app.tiers_lien', '', true);
  perform public.journaliser_modification('chantiers_correspondances', v_ligne, 'creation', btrim(p_qui), p_qui_id, null,
    jsonb_build_object('chantier_ref', p_chantier_ref, 'chantier_id', v_id, 'geste', v_geste));
  return v_id::text;
end $$;

create or replace function public.delier_chantier_tiers(p_chantier_ref text, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v_lien record; v_ligne uuid;
begin
  if not public.geste_d_une_personne() or coalesce(current_setting('app.par_ou', true), '') <> 'ecran' or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Un chantier se délie par une personne, à l''écran' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('chantiers_correspondances:' || v_espace, 0));
  select l.chantier_id, l.geste into v_lien from public.chantiers_correspondances l
   where l.espace_id = v_espace and l.chantier_ref = p_chantier_ref order by l.ordre desc limit 1;
  if not found or v_lien.geste = 'delie' then return 'inchange'; end if;
  perform set_config('app.tiers_lien', '1', true);
  insert into public.chantiers_correspondances (chantier_ref, chantier_id, geste, qui) values (p_chantier_ref, v_lien.chantier_id, 'delie', btrim(p_qui)) returning id into v_ligne;
  perform set_config('app.tiers_lien', '', true);
  perform public.journaliser_modification('chantiers_correspondances', v_ligne, 'creation', btrim(p_qui), p_qui_id,
    jsonb_build_object('chantier_ref', p_chantier_ref, 'chantier_id', v_lien.chantier_id), jsonb_build_object('geste', 'delie'));
  return v_ligne::text;
end $$;

-- ------------------------------------------------------------------ 6. Le mode ce jour-là, et le refus de créer un chantier à la main en mode relié
-- Sans « set search_path » : lue par v_heures.
create or replace function public.rentabilite_mode_au(p_jour date) returns text
language sql stable as $$
  select coalesce((select m.mode from public.rentabilite_modes m
                    where m.espace_id = public.espace_courant() and m.depuis_le <= p_jour
                    order by m.ordre desc limit 1), 'autonome')
$$;

-- creer_chantier (005) n'est pas redéfinie (un rejeu de 005 la remettrait) : le refus est un déclencheur, donc sur toutes les voies.
create or replace function public.tiers_refus_chantier_relie() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.tiers_creer', true), '') = '1' or coalesce(public.utilisateur_courant(), '') = 'migration' then
    return new;
  end if;
  begin
    if public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date) = 'relie' then
      raise exception 'Les chantiers viennent du logiciel de chantier' using errcode = 'P0001', detail = 'chantier_mode_relie';
    end if;
  exception when insufficient_privilege then
    -- 187 rejouée SEULE reprend à n8n la lecture du mode : la création reste possible (comme avant 207) jusqu'au rejeu de 207, au lieu de tomber en panne.
    null;
  end;
  return new;
end $$;
drop trigger if exists ac_tiers_refus_chantier_relie on public.chantiers;
create trigger ac_tiers_refus_chantier_relie before insert on public.chantiers for each row execute function public.tiers_refus_chantier_relie();

-- ------------------------------------------------------------------ 7. Les vues (le contrat lu par le serveur et l'écran)
-- Le lien en cours de chaque chantier de là-bas (interne : les autres vues s'en servent).
create or replace view public.v_chantiers_liens with (security_invoker = true) as
select x.espace_id, x.chantier_ref, x.chantier_id, x.geste
  from (select distinct on (l.espace_id, l.chantier_ref) l.espace_id, l.chantier_ref, l.chantier_id, l.geste
          from public.chantiers_correspondances l order by l.espace_id, l.chantier_ref, l.ordre desc) x
 where x.geste <> 'delie';
comment on view public.v_chantiers_liens is 'Le lien en cours entre un chantier de là-bas et un chantier d''ici.';

create or replace view public.v_chantiers_tiers with (security_invoker = true) as
select d.espace_id, d.chantier_ref, d.etat, d.nom, d.client, d.statut_origine, d.statut, d.date_debut, d.date_fin, d.cree_la_bas_le as cree_le, d.vendu_ht,
       (d.copie_le at time zone 'Europe/Paris')::date as observe_le, l.chantier_id, l.geste, c.code as chantier_code, c.nom as chantier_nom
  from (select distinct on (t.espace_id, t.chantier_ref) t.espace_id, t.chantier_ref, t.etat, t.nom, t.client, t.statut_origine, t.statut, t.date_debut, t.date_fin, t.cree_la_bas_le, t.vendu_ht, t.copie_le
          from public.chantiers_tiers t order by t.espace_id, t.chantier_ref, t.version desc) d
  left join public.v_chantiers_liens l on l.espace_id = d.espace_id and l.chantier_ref = d.chantier_ref
  left join public.chantiers c on c.espace_id = l.espace_id and c.id = l.chantier_id;
comment on view public.v_chantiers_tiers is 'Le dernier état de chaque chantier du logiciel de chantier, avec notre chantier s''il est relié.';

create or replace view public.v_chantiers_a_relier with (security_invoker = true) as
select t.espace_id, 'tiers'::text as cote, t.chantier_ref, null::uuid as chantier_id, null::text as code, t.nom, t.client, t.statut
  from public.v_chantiers_tiers t where t.chantier_id is null and t.etat = 'present'
union all
select c.espace_id, 'ici'::text, null::text, c.id, c.code::text, c.nom::text, c.client::text, c.statut::text
  from public.chantiers c
 where not c.archive and not exists (select 1 from public.v_chantiers_liens l where l.espace_id = c.espace_id and l.chantier_id = c.id);
comment on view public.v_chantiers_a_relier is 'Les deux côtés sans lien : les chantiers de là-bas (cote « tiers ») et les nôtres non archivés (cote « ici »).';

create or replace view public.v_taches_tiers with (security_invoker = true) as
select d.espace_id, l.chantier_id, d.chantier_ref, d.tache_ref, d.nom, d.statut_origine, d.debut_prevu, d.fin_prevue, d.debut_reel, d.fin_reelle, d.heures_estimees
  from (select distinct on (t.espace_id, t.tache_ref) t.espace_id, t.tache_ref, t.etat, t.chantier_ref, t.nom, t.statut_origine, t.debut_prevu, t.fin_prevue, t.debut_reel, t.fin_reelle, t.heures_estimees
          from public.taches_tiers t order by t.espace_id, t.tache_ref, t.version desc) d
  join public.v_chantiers_liens l on l.espace_id = d.espace_id and l.chantier_ref = d.chantier_ref
 where d.etat = 'present';
comment on view public.v_taches_tiers is 'Les tâches présentes du logiciel de chantier, par chantier d''ici.';

-- Une ligne par jour, chantier d'ici et personne : la DERNIÈRE version de chaque jour, et seulement les jours où le mode en vigueur était « relie ».
create or replace view public.v_heures with (security_invoker = true) as
select h.espace_id, h.jour, l.chantier_id, h.personne_ref, h.heures, h.cout_ht, h.lignes_cout_zero, 'tiers'::text as origine
  from (
    -- Les lignes sont additionnées AVANT le lien avec nos chantiers : sinon PostgreSQL relit les lignes d'un jour une fois par chantier relié (mesuré à 100 000 lignes).
    select e.espace_id, e.jour, e.chantier_ref, e.personne_ref,
           sum(e.heures)::numeric(12,2) as heures, sum(e.cout_ht)::numeric(12,2) as cout_ht,
           (count(*) filter (where e.heures > 0 and e.cout_ht = 0))::integer as lignes_cout_zero
      from public.heures_tiers e
      -- Le mode se regarde UNE fois par jour (sur les versions des jours), jamais à chaque ligne d'heures.
      join (select d.espace_id, d.jour, d.version
              from (select j.espace_id, j.jour, max(j.version) as version from public.heures_tiers_jours j group by j.espace_id, j.jour) d
             where public.rentabilite_mode_au(d.jour) = 'relie') j
        on j.espace_id = e.espace_id and j.jour = e.jour and j.version = e.version
     group by e.espace_id, e.jour, e.chantier_ref, e.personne_ref
  ) h
  join public.v_chantiers_liens l on l.espace_id = h.espace_id and l.chantier_ref = h.chantier_ref;
comment on view public.v_heures is 'Les heures par jour, chantier d''ici et personne (origine « tiers » : reçues du logiciel de chantier).';

create or replace view public.v_rentabilite_heures with (security_invoker = true) as
select l.espace_id, l.chantier_id, coalesce(sum(h.heures), 0)::numeric(12,2) as heures, coalesce(sum(h.cout_ht), 0)::numeric(12,2) as main_oeuvre_ht,
       coalesce(sum(h.lignes_cout_zero), 0)::integer as heures_cout_zero, max(h.jour) filter (where h.heures > 0) as dernier_jour
  from public.v_chantiers_liens l
  left join public.v_heures h on h.espace_id = l.espace_id and h.chantier_id = l.chantier_id
 group by l.espace_id, l.chantier_id;
comment on view public.v_rentabilite_heures is 'Par chantier relié : heures, main-d''œuvre, nombre de lignes d''heures sans coût, dernier jour reçu.';

create or replace view public.v_tiers_echanges with (security_invoker = true) as
select d.espace_id, d.echange_id, d.ordre, d.quand, f.quand as fini_le, d.systeme, d.genre, d.lance_par, d.qui,
       case when f.id is not null then f.resultat when d.quand > now() - interval '10 minutes' then 'en_cours' else 'echec' end as resultat,
       case when f.id is not null then f.raison when d.quand > now() - interval '10 minutes' then null else 'interrompu' end as raison,
       f.duree_ms, f.nb_appels, f.nb_lus, f.nb_ajoutes, f.nb_retires, f.nb_ignores, coalesce(f.detail, '{}'::jsonb) as detail
  from public.tiers_echanges d
  left join public.tiers_echanges f on f.espace_id = d.espace_id and f.echange_id = d.echange_id and f.moment = 'fin'
 where d.moment = 'debut'
 order by d.ordre desc;
comment on view public.v_tiers_echanges is 'L''historique de connexion, le plus récent d''abord. Sans fin depuis 10 minutes : echec, raison « interrompu ».';

-- etat : en_panne (l'échange terminé le plus récemment, ou interrompu, a échoué), jamais (aucune copie), en_retard (dernière copie réussie de plus de 36 h, ou seulement des copies partielles), a_jour.
create or replace view public.v_tiers_connexion with (security_invoker = true) as
select u.espace_id,
       case when der.resultat = 'echec' then 'en_panne'
            when ok.fini_le is not null then case when ok.fini_le > now() - interval '36 hours' then 'a_jour' else 'en_retard' end
            when exists (select 1 from public.v_tiers_echanges p where p.espace_id = u.espace_id and p.genre in ('copie_nuit', 'mise_a_jour') and p.resultat = 'partiel') then 'en_retard'
            else 'jamais' end as etat,
       ok.fini_le as derniere_copie_le, ok.duree_ms as derniere_copie_duree_ms, ok.nb_lus, ok.nb_ajoutes, ok.nb_retires, ok.nb_ignores,
       der.quand as dernier_echange_le, der.genre as dernier_echange_genre, der.resultat as dernier_echange_resultat,
       pb.echange_id as dernier_probleme_id,
       (select max(j.jour) from public.heures_tiers_jours j where j.espace_id = u.espace_id and j.nb_lignes > 0) as dernier_jour_heures
  from (select public.espace_courant() as espace_id) u
  left join lateral (select e.fini_le, e.duree_ms, e.nb_lus, e.nb_ajoutes, e.nb_retires, e.nb_ignores from public.v_tiers_echanges e
                      where e.espace_id = u.espace_id and e.genre in ('copie_nuit', 'mise_a_jour') and e.resultat = 'reussi' order by e.ordre desc limit 1) ok on true
  left join lateral (select e.quand, e.genre, e.resultat from public.v_tiers_echanges e
                      where e.espace_id = u.espace_id and e.resultat <> 'en_cours' order by coalesce(e.fini_le, e.quand) desc, e.ordre desc limit 1) der on true
  left join lateral (select e.echange_id from public.v_tiers_echanges e
                      where e.espace_id = u.espace_id and e.resultat in ('echec', 'partiel') order by e.ordre desc limit 1) pb on true
 where u.espace_id is not null;
comment on view public.v_tiers_connexion is 'L''état de la connexion avec le logiciel de chantier (une seule ligne).';

-- Les deux vues de 187 : MÊMES colonnes, même ordre, mêmes types. En mode autonome : exactement comme 187.
create or replace view public.v_chantiers_vendu with (security_invoker = true) as
select c.espace_id, c.id as chantier_id,
       (case when r.chantier_id is null then case when m.mode = 'relie' then null else nullif(d.montant_ht, 0) end else r.vendu_ht end)::numeric(12,2) as vendu_ht,
       case when m.mode = 'relie' then r.observe_le else d.depuis_le end as vendu_depuis_le,
       case when m.mode = 'relie' then case when r.chantier_id is null then null else 'tiers' end else d.origine end as vendu_origine,
       case when m.mode = 'relie' then coalesce(r.nb, 0) else coalesce(n.nb, 0) end as nb_changements
  from public.chantiers c
  cross join (select public.rentabilite_mode() as mode) m
  left join lateral (select v.montant_ht, v.depuis_le, v.origine from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id order by v.ordre desc limit 1) d on true
  left join lateral (select count(*)::integer as nb from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id) n on true
  left join lateral (
    select l.chantier_id, t.vendu_ht, t.observe_le, t.nb
      from public.v_chantiers_liens l
      cross join lateral (
        select (array_agg(e.vendu_ht order by e.version desc))[1] as vendu_ht, max((e.copie_le at time zone 'Europe/Paris')::date) as observe_le,
               (count(*) filter (where e.vendu_ht is distinct from e.avant))::integer as nb
          from (select x.version, x.vendu_ht, x.copie_le, lag(x.vendu_ht) over (order by x.version) as avant
                  from public.chantiers_tiers x where x.espace_id = l.espace_id and x.chantier_ref = l.chantier_ref) e) t
     where m.mode = 'relie' and l.espace_id = c.espace_id and l.chantier_id = c.id) r on true;
comment on view public.v_chantiers_vendu is 'Le vendu en cours de chaque chantier (une rangée par chantier). En mode relié : celui du logiciel de chantier (origine « tiers »). vendu_ht est vide s''il n''est pas renseigné ou vaut 0.';

create or replace view public.v_rentabilite_chantiers with (security_invoker = true) as
select x.chantier_id, x.code, x.chantier, x.client, x.statut, x.statut_fr, x.archive, x.mode, x.vendu_ht, x.achats_ht, x.nb_factures_comptees, x.main_oeuvre_ht, x.heures,
       x.vendu_ht - x.achats_ht - x.main_oeuvre_ht as marge_ht,
       round(100 * (x.vendu_ht - x.achats_ht - x.main_oeuvre_ht) / x.vendu_ht, 1) as marge_pct,
       case when x.vendu_ht is null then 'vendu_absent' when x.achats_ht = 0 and x.main_oeuvre_ht = 0 then 'aucun_cout' else 'ok' end as marge_etat
  from (
    select t.chantier_id, c.code, t.chantier, t.client,
           -- Le statut reçu, au type de la colonne (un texte, comme v_td_chantiers) : « archive » de là-bas = « termine » (et archive vrai) ; « inconnu » = le nôtre.
           coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), t.statut) as statut,
           case coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), '')
                when 'en_preparation' then 'En préparation' when 'en_cours' then 'En cours' when 'termine' then 'Terminé' else t.statut_fr end as statut_fr,
           (t.archive or coalesce(r.statut = 'archive', false)) as archive,
           md.mode,
           v.vendu_ht,
           t.accepte_ht as achats_ht,                  -- lu tel quel, jamais recalculé
           coalesce(f.nb, 0) as nb_factures_comptees,
           (case when md.mode = 'relie' then coalesce(h.main_oeuvre_ht, 0) else 0 end)::numeric(12,2) as main_oeuvre_ht,
           (case when md.mode = 'relie' then coalesce(h.heures, 0) else 0 end)::numeric(12,2) as heures
      from public.v_td_chantiers t
      join public.chantiers c on c.id = t.chantier_id
      cross join (select public.rentabilite_mode() as mode) md
      join public.v_chantiers_vendu v on v.chantier_id = t.chantier_id
      left join (select fc.chantier_id, count(distinct fc.facture_id)::integer as nb from public.v_td_factures_chantiers fc where fc.statut = 'acceptee' group by fc.chantier_id) f
        on f.chantier_id = t.chantier_id
      left join public.v_chantiers_tiers r on md.mode = 'relie' and r.chantier_id = t.chantier_id
      left join public.v_rentabilite_heures h on h.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (reçue du logiciel de chantier en mode relié, sinon 0), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout ou ok.';

-- ------------------------------------------------------------------ 8. Les droits (à CHAQUE passage)
do $$
declare t text;
begin
  foreach t in array array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'chantiers_correspondances',
                           'v_chantiers_liens', 'v_chantiers_tiers', 'v_chantiers_a_relier', 'v_taches_tiers', 'v_heures', 'v_rentabilite_heures', 'v_tiers_echanges', 'v_tiers_connexion'] loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', t);
    execute format('grant select on public.%I to porte', t);
  end loop;
end $$;
select public.poser_cadenas_reflet(t) from unnest(array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers']) t;
grant insert on public.chantiers_correspondances to porte;
-- Le robot : lecture et ajout sur ses miroirs et son historique, et rien d'autre.
grant select, insert on public.chantiers_tiers, public.taches_tiers, public.heures_tiers_jours, public.heures_tiers, public.ouvriers_tiers, public.tiers_echanges to robot_tiers;
grant select on public.chantiers_correspondances, public.rentabilite_modes to robot_tiers;
-- Aucune écriture au journal : ses tables ne sont pas journalisées.
revoke all on public.journal_modifications from robot_tiers;
-- Le refus de 6 lit le mode sous la voie de celui qui crée : n8n ne reçoit QUE ces quatre colonnes (jamais la table ni rentabilite_mode()).
grant select (espace_id, ordre, mode, depuis_le) on public.rentabilite_modes to robot_reflets;

do $$
declare f text;
begin
  foreach f in array array['tiers_entrer_copie()', 'tiers_exiger_copie()', 'tiers_source_du_lot(uuid)', 'tiers_lire_lignes(jsonb, jsonb)', 'tiers_commencer_echange(text, text, text, text)',
                           'tiers_finir_echange(uuid, text, text, jsonb, jsonb)', 'tiers_ranger_objets(uuid, text, text, jsonb, boolean)', 'tiers_ranger_heures(uuid, date, date, jsonb)',
                           'relier_chantier_tiers(text, text, text, uuid)', 'delier_chantier_tiers(text, text, uuid)', 'tiers_detail_propre(jsonb)', 'tiers_garde()', 'tiers_lien_garde()',
                           'tiers_refus_chantier_relie()', 'rentabilite_mode_au(date)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
  end loop;
  foreach f in array array['tiers_entrer_copie()', 'tiers_exiger_copie()', 'tiers_source_du_lot(uuid)', 'tiers_lire_lignes(jsonb, jsonb)', 'tiers_commencer_echange(text, text, text, text)',
                           'tiers_finir_echange(uuid, text, text, jsonb, jsonb)', 'tiers_ranger_objets(uuid, text, text, jsonb, boolean)', 'tiers_ranger_heures(uuid, date, date, jsonb)',
                           'tiers_detail_propre(jsonb)',
                           -- les fonctions du socle qu'une écriture traverse (même liste que robot_lecture, 058)
                           'espace_courant()', 'utilisateur_courant()', 'espace_obligatoire()', 'utilisateur_obligatoire()', 'socle_qui_et_quand()', 'socle_pas_de_suppression()', 'ajout_seul()',
                           'socle_journal()', 'journal_modifications_avant()', 'est_email(text)', 'acteurs_sans_personne()', 'est_qui_valide(text)', 'est_personne_valide(text)', 'est_par_ou_valide(text)',
                           'est_source_nom_valide(text)', 'liste_actions_journal()', 'par_ou_courant()', 'socle_par_ou()', 'socle_id_fige()', 'journal_qui_verifie()', 'qui_verifie()'] loop
    execute format('grant execute on function public.%s to robot_tiers', f);
  end loop;
  foreach f in array array['relier_chantier_tiers(text, text, text, uuid)', 'delier_chantier_tiers(text, text, uuid)', 'rentabilite_mode_au(date)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
grant execute on function public.rentabilite_mode_au(date) to robot_reflets;

-- ------------------------------------------------------------------ 9. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('chantiers_tiers', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Les états successifs de chaque chantier du logiciel de chantier : une ligne par état observé.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).'),
  ('taches_tiers', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Les états successifs de chaque tâche du logiciel de chantier.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).'),
  ('heures_tiers_jours', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Une ligne par version d''un jour d''heures : la dernière version d''un jour fait foi.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).'),
  ('heures_tiers', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Les lignes d''heures validées et leur coût, rangées dans une version d''un jour.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).'),
  ('ouvriers_tiers', 'reflet', 'Le logiciel de chantier', 'robot:tiers (copie du logiciel de chantier)', false,
   'Les personnes vues dans les heures du logiciel de chantier.', 'Un miroir en ajout seul : le même identifiant revient à chaque version, sa clé est (source_nom, source_ref).'),
  ('tiers_echanges', 'source', null, null, false,
   'L''historique de connexion avec le logiciel de chantier : quand, quoi, lancé par qui, avec quel résultat. Jamais effacé.',
   'Un historique en ajout seul : une ligne de début et une ligne de fin par échange.'),
  ('chantiers_correspondances', 'source', null, null, false,
   'Le lien entre un chantier d''ici et un chantier du logiciel de chantier, posé par une personne.',
   'Un historique en ajout seul : plusieurs lignes par chantier (la dernière fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t)
  from unnest(array['chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'chantiers_correspondances']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes arrivent du logiciel de chantier : on ne les crée pas à la main.'
 where objet in ('chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers') and espace_id = public.espace_courant();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'L''historique de connexion s''écrit tout seul.'
 where objet = 'tiers_echanges' and espace_id = public.espace_courant();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les chantiers se relient dans la liste « Chantiers à relier ».'
 where objet = 'chantiers_correspondances' and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
