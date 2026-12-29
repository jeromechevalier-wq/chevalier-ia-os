-- gabarit:verrou-debut
-- Module témoin (gabarit 2C, 27/12/2026) : la BASE des « fiches témoin » (un nom, une date, un montant, un état). C'est le MODÈLE de la base d'un module neuf.
-- HORS DES MIGRATIONS NUMÉROTÉES, À DESSEIN : ce fichier n'est installé dans AUCUNE vraie base. Seul outils/base/tester-temoin.mjs le joue, sur une base jetable,
-- APRÈS toutes les migrations. Test : temoin-test.sql ; retour arrière : temoin-revenir.sql. Rejouable. Aucune fonction « security definer ».
-- gabarit:verrou-sinon
-- -- Module « Fiches témoin » : sa base (un nom, une date, un montant, un état). Rejouable. Aucune fonction « security definer ».
-- gabarit:verrou-fin
--
-- CE QUE LA BASE TIENT (le serveur ne contrôle que la forme des demandes) :
--   - une table, avec `espace_id` et le socle commun (qui, quand, journal) ; jamais de suppression : « retirer » pose une marque ;
--   - la sécurité par ligne par espace du socle ; seul le rôle de la porte a des droits (la porte du serveur refuse toute lecture en direct des tables `temoin_*`) ;
--     pas de règle en plus : une règle RESTRICTIVE est réservée aux données sensibles et se déclare dans le test 01 ;
--   - une écriture passe seulement par les fonctions du module (cadenas `temoin_garde`) et commence par « le geste d'une personne » (177).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.geste_d_une_personne()') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null then
    raise exception 'temoin demande toutes les migrations (dont 177) avant lui';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée et la table
create or replace function public.liste_temoin_etats() returns text[] language sql immutable parallel safe as
$$ select array['a_faire', 'fait']::text[] $$;

create table if not exists public.temoin_fiches (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (char_length(btrim(nom)) between 1 and 120 and nom !~ '[\x01-\x1f\x7f]'),
  jour date not null check (jour between date '1900-01-01' and date '2200-12-31'),
  montant numeric(12, 2) not null check (montant between 0 and 1000000),
  etat text not null default 'a_faire',
  retire_le timestamptz,
  retire_par text,
  ordre bigint generated always as identity
);
select public.poser_socle('temoin_fiches', true, true);
create index if not exists temoin_fiches_en_cours_idx on public.temoin_fiches (espace_id, jour desc, ordre desc) where retire_le is null;

-- ------------------------------------------------------------------ 2. Les verrous
-- « Seulement par sa fonction » : la fonction qui écrit lève la marque au nom de la table, et la rabaisse.
create or replace function public.temoin_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.temoin_par_fonction', true), '') <> tg_table_name::text then
    raise exception 'Cette table ne s''écrit que par les fonctions du module' using errcode = 'P0001', detail = 'temoin_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_temoin_garde on public.temoin_fiches;
create trigger ab_temoin_garde before insert or update on public.temoin_fiches for each row execute function public.temoin_garde();

-- ------------------------------------------------------------------ 3. Les deux gestes
create or replace function public.temoin_refus(p_detail text) returns void
language plpgsql as $$
begin
  raise exception 'Fiches témoin : %', p_detail using errcode = 'P0001', detail = p_detail;
end $$;

create or replace function public.temoin_ajouter(p_nom text, p_jour date, p_montant numeric) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.geste_d_une_personne() then perform public.temoin_refus('personne_obligatoire'); end if;
  if p_nom is null or char_length(btrim(p_nom)) not between 1 and 120 or p_jour is null or p_montant is null or p_montant not between 0 and 1000000 then
    perform public.temoin_refus('saisie_invalide');
  end if;
  perform set_config('app.temoin_par_fonction', 'temoin_fiches', true);
  insert into public.temoin_fiches (nom, jour, montant) values (btrim(p_nom), p_jour, p_montant) returning id into v_id;
  perform set_config('app.temoin_par_fonction', '', true);
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.temoin_retirer(p_fiche uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.temoin_fiches%rowtype;
begin
  if not public.geste_d_une_personne() then perform public.temoin_refus('personne_obligatoire'); end if;
  select * into v from public.temoin_fiches f where f.id = p_fiche for update;
  if not found then perform public.temoin_refus('fiche_introuvable'); end if;
  if v.retire_le is not null then return jsonb_build_object('inchange', true, 'id', v.id); end if;
  perform set_config('app.temoin_par_fonction', 'temoin_fiches', true);
  update public.temoin_fiches set retire_le = now(), retire_par = public.utilisateur_courant() where id = v.id;
  perform set_config('app.temoin_par_fonction', '', true);
  return jsonb_build_object('id', v.id);
end $$;

-- ------------------------------------------------------------------ 4. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('temoin_fiches', 'source', null, null, false, 'Les fiches du module d''exemple : un nom, une date, un montant, un état.', 'Module d''exemple : deux fiches identiques sont permises.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_contrainte_liste('temoin_fiches', 'temoin_fiches_etat_liste', 'etat = any (public.liste_temoin_etats())');
select public.poser_contrainte_liste('temoin_fiches', 'temoin_fiches_retire_par_liste', 'retire_par is null or public.est_personne_valide(retire_par)');
select public.poser_listes_socle('temoin_fiches'), public.poser_par_ou('temoin_fiches'), public.poser_id_fige('temoin_fiches');
select public.poser_liste_tables_journal();

select public.remplir_mode_emploi();
update public.mode_emploi_champs set categorie = 'saisi', modifiable = 'non', phrase_cadenas = 'Se change dans le module Fiches témoin.', ecrit_a_la_main = true
 where espace_id = public.espace_courant() and objet = 'temoin_fiches' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 5. Les droits (reposés à chaque passage)
do $$
declare r record; v_roles text := 'public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
begin
  if exists (select 1 from pg_roles where rolname = 'robot_tiers') then v_roles := v_roles || ', robot_tiers'; end if;
  execute format('revoke all on public.temoin_fiches from %s', v_roles);
  for r in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like 'temoin\_%' or p.proname like 'liste\_temoin\_%') loop
    execute format('revoke all on function %s from %s', r.sig, v_roles);
    execute format('grant execute on function %s to porte', r.sig);
  end loop;
end $$;
-- test 11 : les listes fermées sont exécutables par porte et robot_reflets.
grant execute on function public.liste_temoin_etats() to robot_reflets;
grant select, insert on public.temoin_fiches to porte;
grant update (retire_le, retire_par) on public.temoin_fiches to porte;

-- Comme chaque migration : rien ne reste posé sur la session (le test 51 le vérifie quand la base d’un module neuf est rejouée avec les autres).
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
