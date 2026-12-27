-- 231 : la BASE des e-mails envoyés depuis l'appli (spec « gabarit fenêtre e-mail », PR E2, § 6.5 et § 17.3). Deux tables NEUVES, sans écran ni serveur : ils viennent ensuite.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 001, 009, 012, 013, 050, 054, 058 et 207 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après (0 ligne dans les deux tables neuves, rien d'autre ne change). Rejouable.
-- Modifie des données existantes : NON. Aucune table, vue ni fonction existante n'est modifiée.
-- Aucune fonction « security definer ».
--
-- CE QUE LA BASE TIENT (le serveur ne contrôle que le reste : droits de l'usage, sujet, pièces, envoi) :
--   - `courriels_envois` : la RÉSERVATION d'un envoi, une ligne par numéro de demande (unique par espace : l'anti double envoi). Ajout seul.
--     Ni objet, ni texte, ni nom de fichier : seulement qui, quand, l'usage, le sujet, les adresses, les identifiants des factures et des nombres.
--   - `courriels_envois_issues` : l'ISSUE d'un envoi (« parti », ou « echec » avec son code), UNE au plus par envoi. Ajout seul.
--   - RIEN N'EST JAMAIS MODIFIÉ (modèle 209) : l'état se CALCULE dans `v_courriels_envois` : pas d'issue depuis moins de 10 minutes = en_cours ; au-delà = incertain ;
--     sinon parti ou echec. Une coupure ne fait donc jamais oublier ni doubler un envoi.
--   - « parti, geste métier non joué » : c'est une issue « parti » avec `geste_joue = false`, écrite SEULE (troisième transaction du serveur) quand la
--     transaction qui portait l'issue et le geste métier a été annulée.
--   - le plafond du jour (jour de Paris) compte les envois « parti », « incertain » ET « en_cours » de l'espace, sous un verrou par espace ;
--   - même usage, même sujet, mêmes destinataires « parti » ou « en_cours » depuis moins de 10 minutes : la réservation rend « à confirmer » sans rien écrire,
--     sauf avec l'accord « Renvoyer quand même ».
-- LES VERROUS :
--   - une écriture passe seulement par les fonctions `courriel_…` (cadenas `ab_courriel_garde`, marque `app.courriel_par_fonction`) ;
--   - une règle de sécurité par ligne RESTRICTIVE, `courriels_ecran_seulement` : rôle porte ET voie « écran ». L'assistant, n8n et les robots ne lisent ni
--     n'écrivent rien, même après un rejeu de 007 ;
--   - PAS DE JOURNAL automatique (modèles 211 et 214) : journal_modifications est lu par d'autres rôles et y recopierait les adresses. Chaque ligne garde qui, quand, par où ;
--   - droits : porte seul (lecture et ajout), aucune modification, aucune suppression.
-- APRÈS TOUT REJEU DE 007 : REJOUER 231 (007 redonne des droits sur toutes les tables ; la partie 7 les retire).
-- Ajouter un usage : une petite migration qui refait `liste_courriels_usages()` (la contrainte la relit), en plus de la PR du serveur.
-- Retour arrière : scripts/231-revenir.sql (retire les droits de porte ; tables et lignes restent). Prouvé par le test 231_courriels_envois.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.ajout_seul()') is null or to_regprocedure('public.est_email(text)') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null
     or to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null
     or to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture')
     or not exists (select 1 from pg_roles where rolname = 'robot_tiers') then
    raise exception '231 demande les migrations 001, 009, 012, 013, 050, 054, 058 et 207';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 211 et 214).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes fermées et les formes
create or replace function public.liste_courriels_usages() returns text[] language sql immutable parallel safe as
$$ select array['hausse_fournisseur', 'essai']::text[] $$;
create or replace function public.liste_courriels_issues() returns text[] language sql immutable parallel safe as
$$ select array['parti', 'echec']::text[] $$;
-- Les états calculés par la vue (aucune colonne de table ne les porte).
create or replace function public.liste_courriels_etats() returns text[] language sql immutable parallel safe as
$$ select array['en_cours', 'incertain', 'parti', 'echec']::text[] $$;

-- Une liste d'adresses : un tableau simple, p_max adresses au plus, chacune une adresse valide (la règle de la base, est_email) de 254 caractères au plus.
create or replace function public.courriel_adresses_valides(p text[], p_max integer) returns boolean
language sql immutable parallel safe as
$$ select p is not null and coalesce(array_ndims(p), 1) = 1 and cardinality(p) <= p_max
          and not exists (select 1 from unnest(p) a where a is null or char_length(a) > 254 or not public.est_email(a)) $$;

-- La forme comparable d'une liste d'adresses : minuscules, sans doublon, triées, puis réduites à une empreinte courte (pour l'index de la règle des 10 minutes).
create or replace function public.courriel_cle_adresses(p text[]) returns text
language sql immutable parallel safe as
$$ select md5(coalesce((select string_agg(s.a, ',' order by s.a) from (select distinct lower(x) as a from unnest(p) x where x is not null) s), '')) $$;

-- ------------------------------------------------------------------ 2. Les deux tables (« source », poser_socle SANS journal automatique)
-- La réservation. Qui et quand : cree_par et cree_le du socle (toujours remplis par la base).
create table if not exists public.courriels_envois (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null,
  usage text not null,
  cible jsonb not null,
  destinataires text[] not null,
  copies text[] not null default '{}'::text[],
  destinataires_cle text not null,
  factures uuid[] not null default '{}'::uuid[],
  nb_pieces_proposees integer not null default 0,
  nb_pieces_ajoutees integer not null default 0,
  poids_total bigint,
  renvoi_accorde boolean not null default false
);
-- L'issue.
create table if not exists public.courriels_envois_issues (
  id uuid primary key default gen_random_uuid(),
  envoi_id uuid not null,
  issue text not null,
  code text,
  parti_le timestamptz,
  nb_refusees integer not null default 0,
  geste_joue boolean not null default false,
  reference_metier uuid,
  poids_total bigint
);
select public.poser_socle('courriels_envois', true, false);
select public.poser_socle('courriels_envois_issues', true, false);
drop trigger if exists zz_socle_journal on public.courriels_envois;          -- jamais de journal automatique
drop trigger if exists zz_socle_journal on public.courriels_envois_issues;

alter table public.courriels_envois_issues drop constraint if exists courriels_envois_issues_envoi_fk;
alter table public.courriels_envois_issues add constraint courriels_envois_issues_envoi_fk
  foreign key (espace_id, envoi_id) references public.courriels_envois (espace_id, id);

-- L'anti double envoi : un numéro de demande ne sert qu'une fois dans un espace.
create unique index if not exists courriels_envois_demande_un on public.courriels_envois (espace_id, demande_id);
-- La règle des 10 minutes : même usage, mêmes destinataires, récents.
create index if not exists courriels_envois_memes_idx on public.courriels_envois (espace_id, usage, destinataires_cle, cree_le);
-- Le plafond du jour.
create index if not exists courriels_envois_jour_idx on public.courriels_envois (espace_id, cree_le);
-- Une issue au plus par envoi.
create unique index if not exists courriels_envois_issues_un on public.courriels_envois_issues (espace_id, envoi_id);

select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_usage_liste', 'usage = any (public.liste_courriels_usages())');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_cible_regle', 'jsonb_typeof(cible) = ''object'' and octet_length(cible::text) <= 4000');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_destinataires_regle',
  'cardinality(destinataires) >= 1 and public.courriel_adresses_valides(destinataires, 10)');
-- 11 : dix adresses en copie, plus la boîte d'envoi mise en copie par le serveur.
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_copies_regle', 'public.courriel_adresses_valides(copies, 11)');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_cle_regle', 'destinataires_cle = public.courriel_cle_adresses(destinataires)');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_factures_regle',
  'coalesce(array_ndims(factures), 1) = 1 and cardinality(factures) <= 10 and array_position(factures, null) is null');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_pieces_regle',
  'nb_pieces_proposees between 0 and 10 and nb_pieces_ajoutees between 0 and 10 and cardinality(factures) <= nb_pieces_proposees');
select public.poser_contrainte_liste('courriels_envois', 'courriels_envois_poids_regle', 'poids_total is null or poids_total between 0 and 104857600');

select public.poser_contrainte_liste('courriels_envois_issues', 'courriels_envois_issues_issue_liste', 'issue = any (public.liste_courriels_issues())');
-- « parti » : une heure de départ, pas de code. « echec » : un code (forme bornée, la liste des codes est tenue par le serveur), rien d'autre.
select public.poser_contrainte_liste('courriels_envois_issues', 'courriels_envois_issues_forme',
  'case issue when ''parti'' then parti_le is not null and code is null
              when ''echec'' then parti_le is null and code is not null and code ~ ''^[a-z_]{2,40}$'' and nb_refusees = 0 and not geste_joue
              else false end');
select public.poser_contrainte_liste('courriels_envois_issues', 'courriels_envois_issues_refusees_regle', 'nb_refusees between 0 and 21');
select public.poser_contrainte_liste('courriels_envois_issues', 'courriels_envois_issues_reference_regle', 'reference_metier is null or geste_joue');
select public.poser_contrainte_liste('courriels_envois_issues', 'courriels_envois_issues_poids_regle', 'poids_total is null or poids_total between 0 and 104857600');

-- Ajout seul : une ligne ne se modifie jamais (et le socle refuse toute suppression).
drop trigger if exists courriels_envois_ajout_seul on public.courriels_envois;
create trigger courriels_envois_ajout_seul before update on public.courriels_envois for each row execute function public.ajout_seul();
drop trigger if exists courriels_envois_issues_ajout_seul on public.courriels_envois_issues;
create trigger courriels_envois_issues_ajout_seul before update on public.courriels_envois_issues for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. Le cadenas et la règle par ligne
-- « Seulement par sa fonction » (modèle 211) : la fonction qui écrit lève la marque au nom de la table, et la rabaisse.
create or replace function public.courriel_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.courriel_par_fonction', true), '') <> tg_table_name::text then
    raise exception 'Cette table ne s''écrit que par les fonctions d''envoi d''e-mail' using errcode = 'P0001', detail = 'courriel_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_courriel_garde on public.courriels_envois;
create trigger ab_courriel_garde before insert or update on public.courriels_envois for each row execute function public.courriel_garde();
drop trigger if exists ab_courriel_garde on public.courriels_envois_issues;
create trigger ab_courriel_garde before insert or update on public.courriels_envois_issues for each row execute function public.courriel_garde();

-- « Écran seulement », en plus de la règle de l'espace (texte lu mot pour mot par le test 51).
drop policy if exists courriels_ecran_seulement on public.courriels_envois;
create policy courriels_ecran_seulement on public.courriels_envois as restrictive for all to public
  using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')
  with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran');
drop policy if exists courriels_ecran_seulement on public.courriels_envois_issues;
create policy courriels_ecran_seulement on public.courriels_envois_issues as restrictive for all to public
  using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')
  with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran');

-- ------------------------------------------------------------------ 4. La vue : le SEUL calcul de l'état d'un envoi
create or replace view public.v_courriels_envois with (security_invoker = true) as
select e.espace_id, e.id as envoi_id, e.demande_id, e.usage, e.cible, e.destinataires, e.copies, e.destinataires_cle, e.factures,
       e.nb_pieces_proposees, e.nb_pieces_ajoutees, coalesce(i.poids_total, e.poids_total) as poids_total, e.renvoi_accorde,
       e.cree_le as reserve_le, e.cree_par as reserve_par,
       case when i.issue = 'parti' then 'parti'
            when i.issue = 'echec' then 'echec'
            when e.cree_le > now() - interval '10 minutes' then 'en_cours'
            else 'incertain' end as etat,
       i.code, i.parti_le, coalesce(i.nb_refusees, 0) as nb_refusees, coalesce(i.geste_joue, false) as geste_joue, i.reference_metier, i.cree_le as issue_le
  from public.courriels_envois e
  left join public.courriels_envois_issues i on i.espace_id = e.espace_id and i.envoi_id = e.id;
comment on view public.v_courriels_envois is 'Chaque e-mail envoyé depuis l''appli avec son état calculé : en_cours, incertain, parti ou echec.';

-- ------------------------------------------------------------------ 5. Les petites briques (droits de l'appelant)
create or replace function public.courriel_refus(p_detail text) returns void
language plpgsql as $$
begin
  raise exception 'E-mail : %', p_detail using errcode = 'P0001', detail = p_detail;
end $$;

-- Une personne, par l'écran, sous le rôle de la porte. Rend l'espace.
create or replace function public.courriel_exiger_ecran() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'ecran'
     or not coalesce(public.est_personne_valide(public.utilisateur_courant()), false) or coalesce(public.espace_courant(), '') = '' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  return public.espace_obligatoire();
end $$;

-- Un verrou le temps de la transaction, propre à l'espace : réservations et issues passent l'une après l'autre.
create or replace function public.courriel_verrou() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('courriels:' || public.espace_obligatoire(), 231));
end $$;

-- Le plafond du jour donné par le serveur : vide = 50 ; borné de 1 à 200.
create or replace function public.courriel_plafond(p_plafond integer) returns integer
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_plafond is null then return 50; end if;
  if p_plafond < 1 or p_plafond > 200 then perform public.courriel_refus('plafond_invalide'); end if;
  return p_plafond;
end $$;

-- « Aujourd'hui » est le jour de Paris, calculé par la base.
create or replace function public.courriel_jour() returns date
language sql stable as $$ select (now() at time zone 'Europe/Paris')::date $$;

-- Le compte du jour de CET espace : les envois réservés aujourd'hui (jour de Paris) qui sont partis, incertains ou en cours. Un échec ne compte pas.
create or replace function public.courriel_compte_du_jour() returns integer
language sql stable
set search_path = public, pg_temp as $$
  select count(*)::integer from public.v_courriels_envois v
   where v.espace_id = public.espace_obligatoire()
     and v.reserve_le >= (public.courriel_jour()::timestamp at time zone 'Europe/Paris')
     and v.reserve_le < ((public.courriel_jour() + 1)::timestamp at time zone 'Europe/Paris')
     and v.etat in ('parti', 'incertain', 'en_cours')
$$;

-- Ce que les fonctions rendent d'un envoi.
create or replace function public.courriel_rendu(p_envoi uuid) returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('envoi_id', v.envoi_id, 'demande_id', v.demande_id, 'etat', v.etat, 'code', v.code, 'reserve_le', v.reserve_le, 'parti_le', v.parti_le,
                            'nb_refusees', v.nb_refusees, 'geste_joue', v.geste_joue, 'reference_metier', v.reference_metier)
    from public.v_courriels_envois v where v.espace_id = public.espace_obligatoire() and v.envoi_id = p_envoi
$$;

-- ------------------------------------------------------------------ 6. Les trois fonctions du service
-- RÉSERVER un envoi, avant d'envoyer. Rend :
--   { resultat: 'reserve', envoi_id, etat: 'en_cours', restant }                : la ligne est écrite, le serveur peut envoyer ;
--   { resultat: 'deja_vu', envoi_id, demande_id, etat, code, parti_le, … }      : ce numéro de demande a déjà servi : RIEN n'est écrit, le serveur n'envoie pas ;
--   { resultat: 'a_confirmer', minutes }                                        : même usage, même sujet, mêmes destinataires depuis moins de 10 minutes, sans accord : RIEN n'est écrit.
-- Refus (P0001, code dans detail) : acces_refuse, plafond_invalide, demande_invalide, usage_refuse, cible_invalide, adresse_refusee, pieces_invalides, plafond.
-- « Même sujet » compare le jsonb tel quel : le serveur range les identifiants du sujet dans un ordre stable.
create or replace function public.courriel_reserver(p_demande uuid, p_usage text, p_cible jsonb, p_destinataires text[], p_copies text[], p_factures uuid[],
                                                    p_nb_pieces_proposees integer, p_nb_pieces_ajoutees integer, p_poids_total bigint,
                                                    p_renvoi boolean default false, p_plafond integer default 50)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text; v_plafond integer; v_compte integer; v_cle text; v_deja uuid; v_dernier timestamptz; v_id uuid := gen_random_uuid();
  v_copies text[] := coalesce(p_copies, '{}'::text[]); v_factures uuid[] := coalesce(p_factures, '{}'::uuid[]);
  v_proposees integer := coalesce(p_nb_pieces_proposees, 0); v_ajoutees integer := coalesce(p_nb_pieces_ajoutees, 0); v_renvoi boolean := coalesce(p_renvoi, false);
begin
  v_espace := public.courriel_exiger_ecran();
  v_plafond := public.courriel_plafond(p_plafond);
  if p_demande is null then perform public.courriel_refus('demande_invalide'); end if;
  perform public.courriel_verrou();

  -- Numéro déjà vu : on rend l'envoi d'alors et son état, sans rien écrire (et sans regarder le reste de la demande).
  select e.id into v_deja from public.courriels_envois e where e.espace_id = v_espace and e.demande_id = p_demande;
  if found then
    return jsonb_build_object('resultat', 'deja_vu') || public.courriel_rendu(v_deja);
  end if;

  if p_usage is null or not (p_usage = any (public.liste_courriels_usages())) then perform public.courriel_refus('usage_refuse'); end if;
  if p_cible is null or jsonb_typeof(p_cible) <> 'object' or octet_length(p_cible::text) > 4000 then perform public.courriel_refus('cible_invalide'); end if;
  if p_destinataires is null or cardinality(p_destinataires) < 1 or not public.courriel_adresses_valides(p_destinataires, 10)
     or not public.courriel_adresses_valides(v_copies, 11) then
    perform public.courriel_refus('adresse_refusee');
  end if;
  if coalesce(array_ndims(v_factures), 1) <> 1 or cardinality(v_factures) > 10 or array_position(v_factures, null) is not null
     or v_proposees not between 0 and 10 or v_ajoutees not between 0 and 10 or cardinality(v_factures) > v_proposees
     or (p_poids_total is not null and p_poids_total not between 0 and 104857600) then
    perform public.courriel_refus('pieces_invalides');
  end if;

  -- Le plafond du jour : parti, incertain et en cours (une demande en cours compte, sinon 50 demandes en même temps passeraient toutes).
  v_compte := public.courriel_compte_du_jour();
  if v_compte >= v_plafond then perform public.courriel_refus('plafond'); end if;

  -- La règle des 10 minutes.
  v_cle := public.courriel_cle_adresses(p_destinataires);
  if not v_renvoi then
    select max(coalesce(v.parti_le, v.reserve_le)) into v_dernier from public.v_courriels_envois v
     where v.espace_id = v_espace and v.usage = p_usage and v.destinataires_cle = v_cle and v.cible = p_cible
       and v.reserve_le > now() - interval '1 day' and v.etat in ('parti', 'en_cours')
       and coalesce(v.parti_le, v.reserve_le) > now() - interval '10 minutes';
    if v_dernier is not null then
      return jsonb_build_object('resultat', 'a_confirmer', 'minutes', greatest(0, floor(extract(epoch from (now() - v_dernier)) / 60)::integer));
    end if;
  end if;

  perform set_config('app.courriel_par_fonction', 'courriels_envois', true);
  insert into public.courriels_envois (id, demande_id, usage, cible, destinataires, copies, destinataires_cle, factures, nb_pieces_proposees, nb_pieces_ajoutees,
                                       poids_total, renvoi_accorde)
  values (v_id, p_demande, p_usage, p_cible, p_destinataires, v_copies, v_cle, v_factures, v_proposees, v_ajoutees, p_poids_total, v_renvoi);
  perform set_config('app.courriel_par_fonction', '', true);
  return jsonb_build_object('resultat', 'reserve', 'envoi_id', v_id, 'etat', 'en_cours', 'restant', v_plafond - v_compte - 1);
end $$;

-- NOTER L'ISSUE d'un envoi réservé : « parti » (heure de départ, nombre d'adresses refusées, geste métier joué ou non, ce qu'il a rendu) ou « echec » (son code).
-- Une seule issue par envoi : une deuxième est refusée (issue_deja_notee). Le poids est celui recompté par le serveur, s'il le donne.
-- « parti, geste métier non joué » s'écrit seul : p_geste_joue = false, sans référence.
-- Rend { envoi_id, demande_id, etat, code, reserve_le, parti_le, nb_refusees, geste_joue, reference_metier }.
-- Refus : acces_refuse, envoi_introuvable, issue_deja_notee, issue_invalide, code_invalide, date_invalide, nombre_invalide, reference_invalide.
create or replace function public.courriel_noter_issue(p_envoi uuid, p_issue text, p_code text default null, p_parti_le timestamptz default null,
                                                       p_nb_refusees integer default 0, p_geste_joue boolean default false,
                                                       p_reference_metier uuid default null, p_poids_total bigint default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text; v_reserve timestamptz; v_parti timestamptz; v_refusees integer := coalesce(p_nb_refusees, 0); v_geste boolean := coalesce(p_geste_joue, false);
begin
  v_espace := public.courriel_exiger_ecran();
  perform public.courriel_verrou();
  select e.cree_le into v_reserve from public.courriels_envois e where e.espace_id = v_espace and e.id = p_envoi;
  if not found then perform public.courriel_refus('envoi_introuvable'); end if;
  if exists (select 1 from public.courriels_envois_issues i where i.espace_id = v_espace and i.envoi_id = p_envoi) then
    perform public.courriel_refus('issue_deja_notee');
  end if;
  if p_issue is null or not (p_issue = any (public.liste_courriels_issues())) then perform public.courriel_refus('issue_invalide'); end if;
  if p_poids_total is not null and p_poids_total not between 0 and 104857600 then perform public.courriel_refus('nombre_invalide'); end if;

  if p_issue = 'parti' then
    if p_code is not null then perform public.courriel_refus('code_invalide'); end if;
    v_parti := coalesce(p_parti_le, clock_timestamp());
    if v_parti < v_reserve - interval '5 minutes' or v_parti > clock_timestamp() + interval '5 minutes' then perform public.courriel_refus('date_invalide'); end if;
    if v_refusees not between 0 and 21 then perform public.courriel_refus('nombre_invalide'); end if;
    if p_reference_metier is not null and not v_geste then perform public.courriel_refus('reference_invalide'); end if;
  else
    if p_code is null or p_code !~ '^[a-z_]{2,40}$' then perform public.courriel_refus('code_invalide'); end if;
    -- un échec ne porte rien d'autre que son code : jamais « parti » pour un e-mail pas parti
    if p_parti_le is not null or v_geste or p_reference_metier is not null or v_refusees <> 0 then perform public.courriel_refus('issue_invalide'); end if;
  end if;

  perform set_config('app.courriel_par_fonction', 'courriels_envois_issues', true);
  begin
    insert into public.courriels_envois_issues (envoi_id, issue, code, parti_le, nb_refusees, geste_joue, reference_metier, poids_total)
    values (p_envoi, p_issue, p_code, v_parti, v_refusees, v_geste, p_reference_metier, p_poids_total);
  exception when unique_violation then
    perform public.courriel_refus('issue_deja_notee');
  end;
  perform set_config('app.courriel_par_fonction', '', true);
  return public.courriel_rendu(p_envoi);
end $$;

-- LIRE l'état du jour (pour l'action « courriel_etat » du serveur) : { jour, plafond, compte, restant }. N'écrit rien.
create or replace function public.courriel_lire_etat(p_plafond integer default 50) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_plafond integer; v_compte integer;
begin
  perform public.courriel_exiger_ecran();
  v_plafond := public.courriel_plafond(p_plafond);
  v_compte := public.courriel_compte_du_jour();
  return jsonb_build_object('jour', public.courriel_jour(), 'plafond', v_plafond, 'compte', v_compte, 'restant', greatest(0, v_plafond - v_compte));
end $$;

comment on table public.courriels_envois is 'La réservation d''un e-mail envoyé depuis l''appli : qui, quand, l''usage, le sujet, les adresses, des nombres. Ni objet ni texte. Ajout seul : l''état se calcule (v_courriels_envois).';
comment on column public.courriels_envois.demande_id is 'Le numéro de demande tiré par la fenêtre : il ne sert qu''une fois dans un espace (anti double envoi).';
comment on column public.courriels_envois.usage is 'L''usage déclaré par un module (liste fermée : liste_courriels_usages()).';
comment on column public.courriels_envois.cible is 'Les identifiants du sujet de l''e-mail, rangés par le serveur dans un ordre stable.';
comment on column public.courriels_envois.destinataires is 'Les adresses « À » (1 à 10).';
comment on column public.courriels_envois.copies is 'Les adresses « Cc » (10 au plus, plus la boîte d''envoi en copie).';
comment on column public.courriels_envois.destinataires_cle is 'La forme comparable des destinataires (minuscules, triés, en empreinte) : sert à la règle des 10 minutes.';
comment on column public.courriels_envois.factures is 'Les identifiants des factures jointes (aucun nom de fichier).';
comment on column public.courriels_envois.nb_pieces_proposees is 'Le nombre de pièces proposées par l''appli et gardées.';
comment on column public.courriels_envois.nb_pieces_ajoutees is 'Le nombre de pièces ajoutées par la personne (aucun nom, aucun contenu).';
comment on column public.courriels_envois.poids_total is 'Le poids en octets connu à la réservation (vide s''il n''est pas encore connu).';
comment on column public.courriels_envois.renvoi_accorde is 'Vrai après « Renvoyer quand même » (la règle des 10 minutes est alors passée).';
comment on table public.courriels_envois_issues is 'L''issue d''un e-mail réservé : parti, ou échec avec son code. Une au plus par envoi. Ajout seul.';
comment on column public.courriels_envois_issues.envoi_id is 'L''envoi réservé.';
comment on column public.courriels_envois_issues.issue is 'parti ou echec (liste fermée : liste_courriels_issues()).';
comment on column public.courriels_envois_issues.code is 'Le code de l''échec (minuscules et tirets bas ; la liste est tenue par le serveur). Vide pour « parti ».';
comment on column public.courriels_envois_issues.parti_le is 'L''heure de départ de l''e-mail. Vide pour un échec.';
comment on column public.courriels_envois_issues.nb_refusees is 'Le nombre d''adresses refusées par le serveur d''envoi.';
comment on column public.courriels_envois_issues.geste_joue is 'Le geste métier de l''usage a-t-il été joué avec cette issue ? Faux : « parti, geste métier non joué ».';
comment on column public.courriels_envois_issues.reference_metier is 'Ce que le geste métier a rendu (pour le rattacher à l''envoi). Vide s''il n''a rien rendu ou n''a pas été joué.';
comment on column public.courriels_envois_issues.poids_total is 'Le poids en octets recompté par le serveur, s''il le donne.';

-- ------------------------------------------------------------------ 7. Registre, listes du socle, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('courriels_envois', 'source', null, null, false,
   'Les e-mails envoyés depuis l''appli : la réservation de chaque envoi (qui, quand, usage, sujet, adresses, nombres). Ajout seul.',
   'Le numéro de demande est tiré au hasard par la fenêtre : un identifiant technique, pas une clé du métier.'),
  ('courriels_envois_issues', 'source', null, null, false,
   'L''issue de chaque e-mail envoyé depuis l''appli : parti, ou échec avec son code. Ajout seul, une au plus par envoi.',
   'Trace en ajout seul, rattachée à l''envoi : aucune clé du métier.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t) from unnest(array['courriels_envois', 'courriels_envois_issues']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
-- Rien ne s'écrit en direct : tout passe par les fonctions d'envoi.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un e-mail s''envoie par la fenêtre d''envoi de l''écran.'
 where objet in ('courriels_envois', 'courriels_envois_issues') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select c.relname::text, a.attname::text, 'saisi', 'non', 'La trace d''un e-mail envoyé ne se modifie jamais.', true
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'public'::regnamespace and c.relname in ('courriels_envois', 'courriels_envois_issues')
   and a.attname not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_par', 'par_ou')
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 8. Les droits (à CHAQUE passage) : porte seul, lecture et ajout ; rien pour n8n ni les robots
revoke all on public.courriels_envois, public.courriels_envois_issues, public.v_courriels_envois
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select, insert on public.courriels_envois, public.courriels_envois_issues to porte;
grant select on public.v_courriels_envois to porte;

revoke all on function public.courriel_garde(), public.courriel_refus(text), public.courriel_exiger_ecran(), public.courriel_verrou(), public.courriel_plafond(integer),
  public.courriel_jour(), public.courriel_compte_du_jour(), public.courriel_rendu(uuid), public.courriel_adresses_valides(text[], integer),
  public.courriel_cle_adresses(text[]),
  public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer),
  public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint), public.courriel_lire_etat(integer),
  public.liste_courriels_usages(), public.liste_courriels_issues(), public.liste_courriels_etats()
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
-- Le déclencheur du cadenas n'a besoin d'aucun droit d'exécution : rien pour personne.
grant execute on function public.courriel_refus(text), public.courriel_exiger_ecran(), public.courriel_verrou(), public.courriel_plafond(integer),
  public.courriel_jour(), public.courriel_compte_du_jour(), public.courriel_rendu(uuid), public.courriel_adresses_valides(text[], integer),
  public.courriel_cle_adresses(text[]),
  public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer),
  public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint), public.courriel_lire_etat(integer)
  to porte;
-- Test 11 : les listes fermées sont exécutables par porte et robot_reflets (aucune donnée : trois listes de mots).
grant execute on function public.liste_courriels_usages(), public.liste_courriels_issues(), public.liste_courriels_etats() to porte, robot_reflets;
-- Le rôle du comptage mensuel (228), s'il existe : rien non plus.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'robot_comptage') then
    revoke all on public.courriels_envois, public.courriels_envois_issues, public.v_courriels_envois from robot_comptage;
    revoke all on function public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer),
      public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint), public.courriel_lire_etat(integer) from robot_comptage;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
