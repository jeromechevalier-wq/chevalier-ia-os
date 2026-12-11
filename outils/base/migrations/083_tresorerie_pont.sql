-- 083 : le PONT depuis les Achats vers la Trésorerie (PR 2 : une ligne de trésorerie pour chaque facture qui arrive dans les Achats, date lue, retrait des factures refusées ou d'essai,
-- jour J, contrôle de nuit). AUCUN écran, aucun déclencheur sur les tables des Achats : tout passe par une ROUTINE du serveur qui appelle les fonctions de ce fichier.
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu.
-- Prérequis : 082 (module Trésorerie), 058 (liste fermée « par où » et « qui »), 004 (factures_identite, statut_de_facture), 036 (v_factures_test), la vue public.factures (075).
-- APRÈS UN REJEU DE 007 OU DE 082 : REJOUER 082 PUIS 083 (082 redonne l'ancien corps de tresorerie_acces_ouvert() et de tresorerie_entrer() ; 007 redonne des droits). Tout rejeu
-- complet va jusqu'à la DERNIÈRE migration.
--
-- Ce que fait ce fichier :
--   1. Une voie neutre « robot:routine » (rôle porte, « par où » et « qui » = robot:routine, acteur sans personne) : listes fermées étendues puis REVALIDÉES (comme 058).
--   2. Deux colonnes sur tresorerie_lignes : retrait_auto (le dernier retrait vient de la routine) et pont_fige (une PERSONNE a retiré, remis ou défait : la routine n'y touche plus jamais).
--   3. Une table de réglage, tresorerie_reglages : le « jour J » (depart_le) : les factures arrivées AVANT ce jour n'entrent pas (leur reprise est la PR 10). Une ligne par espace, écrite
--      seulement par tresorerie_regler_depart() (voie écran, personne listée). Tant qu'il n'est pas posé, le pont n'ajoute rien.
--   4. Une porte de la routine, BORNÉE par la base (modèle : 071) : tresorerie_entrer_pont() exige rôle porte + « par où » robot:routine + personne robot:routine ; la règle restrictive
--      s'ouvre à elle seulement avec le drapeau app.tresorerie_pont ; tresorerie_entrer() (l'écran) exige désormais « par où » = ecran : aucune fonction de la PR 1 ne s'ouvre à la routine.
--      RELECTURE (11/12/2026) : les règles de sécurité par ligne sont PAR TABLE (sociétés, soldes, dépenses qui reviennent : écran seulement ; lignes, échéances, historique : la routine ne voit que
--      les lignes d'Achats ; jour J : lu par les deux, écrit par l'écran) et le cadenas tresorerie_garde() BORNE ce que la routine écrit (erreur « pont_borne »). Une ligne dont une échéance est
--      déjà réglée ou en délégation n'est jamais retirée par la routine (le contrôle la compte à part, clé « e »).
--   5. Quatre fonctions d'ÉCRITURE de la routine (tresorerie_pont_ajouter, _retirer, _remettre, _dater), quatre LISTES (tresorerie_pont_a_ajouter, _a_retirer, _a_remettre, _a_dater),
--      tresorerie_pont_depart() et tresorerie_pont_controle() (nombres du contrôle de nuit). Chaque écriture revérifie SA condition sous le verrou et n'écrit rien si elle n'est plus vraie.
--   6. Une vue tresorerie_v_dates_lues (la date lue de chaque échéance, remplacée ou non) : après un découpage, la date lue reste sur l'échéance remplacée (point M7 de la relecture de la PR 1).
--
-- Refus (P0001, « detail ») : acces_refuse, date_obligatoire, et ceux de 082. Aucune fonction SECURITY DEFINER ; clock_timestamp() et tresorerie_aujourdhui(), jamais current_date.
-- Prouvée par le test 83_tresorerie_pont.sql et tester-pont.mjs (la course de deux passes), et 01, 10, 11, 14, 51, 55, 56, 60 (listes et exceptions nommées).
-- Retour arrière : scripts/083-revenir.sql (referme la routine ; garde la voie, la liste des actions, les colonnes, le réglage et toutes les lignes).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_entrer()') is null or to_regclass('public.tresorerie_lignes') is null then
    raise exception '083 demande la migration 082 (module Trésorerie)';
  end if;
  if to_regprocedure('public.statut_de_facture(uuid)') is null or to_regclass('public.v_factures_test') is null then
    raise exception '083 demande les Achats (statut_de_facture, v_factures_test)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La voie « robot:routine »
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine']::text[] $$;

create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:(courrier|lecture|routine))$' $$;

-- Les listes fermées sont REVALIDÉES (009 remet l'ancienne liste à chaque rejeu complet ; même boucle que 058).
do $$
declare r record; v_n int := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in select c.relname::text as t, k.conname::text as nom
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
            order by 1, 2 loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.nom);
      v_n := v_n + 1;
    exception when check_violation then
      raise notice '083 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
  if v_n > 0 then raise notice '083 : % contrainte(s) de liste fermée revalidée(s).', v_n; end if;
end $$;

-- ------------------------------------------------------------------ 2. Les deux colonnes de la ligne
alter table public.tresorerie_lignes add column if not exists retrait_auto boolean not null default false;
alter table public.tresorerie_lignes add column if not exists pont_fige boolean not null default false;
comment on column public.tresorerie_lignes.retrait_auto is 'Vrai si le DERNIER retrait de la ligne vient de la routine du pont (facture refusée ou d''essai dans les Achats).';
comment on column public.tresorerie_lignes.pont_fige is 'Vrai dès qu''une PERSONNE a retiré, remis ou défait un retrait : la routine ne retire ni ne remet plus jamais cette ligne (la personne a le dernier mot).';

-- La liste des actions de l'historique : celle de 082 plus les quatre du pont.
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue''])');

-- ------------------------------------------------------------------ 3. Le jour J (huitième table du module, septième de données : garde, règle restrictive, pas de journal automatique)
create table if not exists public.tresorerie_reglages (
  id uuid primary key default gen_random_uuid(),
  depart_le date not null
);
select public.poser_socle('tresorerie_reglages', true, false);
comment on table public.tresorerie_reglages is 'Le réglage du pont depuis les Achats : depart_le = le « jour J ». Les factures arrivées avant ce jour n''entrent pas. Une ligne par espace.';
create unique index if not exists tresorerie_reglages_un_par_espace on public.tresorerie_reglages (espace_id);
select public.poser_listes_socle('tresorerie_reglages');

drop trigger if exists ab_tresorerie_garde on public.tresorerie_reglages;
create trigger ab_tresorerie_garde before insert or update on public.tresorerie_reglages for each row execute function public.tresorerie_garde();
drop policy if exists tresorerie_acces_ouvert on public.tresorerie_reglages;
create policy tresorerie_acces_ouvert on public.tresorerie_reglages as restrictive for all to public using (public.tresorerie_acces_ouvert()) with check (public.tresorerie_acces_ouvert());

-- ------------------------------------------------------------------ 4. La porte de la routine
-- tresorerie_acces_ouvert() : inchangé pour l'écran ; ouvert à la routine SEULEMENT avec rôle porte, « par où » robot:routine, personne robot:routine, drapeau app.tresorerie_pont
-- (posé par tresorerie_entrer_pont) et un espace posé : le drapeau seul, ou la voie seule, ne suffit pas.
create or replace function public.tresorerie_acces_ecran() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_espace text; v_qui text;
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then return false; end if;
  v_espace := public.espace_courant();
  v_qui := public.utilisateur_courant();
  if coalesce(v_espace, '') = '' or coalesce(btrim(v_qui), '') = '' then return false; end if;
  return exists (select 1 from public.tresorerie_acces a
                  where a.espace_id = v_espace and lower(a.utilisateur) = lower(v_qui) and a.actif and a.archive_le is null);
end $$;

create or replace function public.tresorerie_acces_pont() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine' then return false; end if;
  if coalesce(public.espace_courant(), '') = '' or coalesce(public.utilisateur_courant(), '') <> 'robot:routine' then return false; end if;
  return coalesce(current_setting('app.tresorerie_pont', true), '') = '1';
end $$;

create or replace function public.tresorerie_acces_ouvert() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  return public.tresorerie_acces_ecran() or public.tresorerie_acces_pont();
end $$;

-- LES RÈGLES PAR TABLE (point C1 de la relecture) : la routine n'est PAS un passe-partout. Sociétés, dépenses qui reviennent et soldes : l'écran seulement ; le jour J : lu par les deux,
-- écrit par l'écran ; lignes : la routine ne voit que celles d'Achats ; échéances et historique : seulement ceux d'une ligne d'Achats.
do $$
declare t text;
begin
  foreach t in array array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_soldes'] loop
    execute format('drop policy if exists tresorerie_acces_ouvert on public.%I', t);
    execute format('create policy tresorerie_acces_ouvert on public.%I as restrictive for all to public using (public.tresorerie_acces_ecran()) with check (public.tresorerie_acces_ecran())', t);
  end loop;
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_reglages;
  create policy tresorerie_acces_ouvert on public.tresorerie_reglages as restrictive for all to public using (public.tresorerie_acces_ouvert()) with check (public.tresorerie_acces_ecran());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_lignes;
  create policy tresorerie_acces_ouvert on public.tresorerie_lignes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine = 'achats'))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine = 'achats'));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_echeances;
  create policy tresorerie_acces_ouvert on public.tresorerie_echeances as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine = 'achats')))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine = 'achats')));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_historique;
  create policy tresorerie_acces_ouvert on public.tresorerie_historique as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine = 'achats')))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine = 'achats')));
end $$;

-- Le cadenas des tables (reprend celui de 082) + les BORNES de la routine (point C1) : la routine écrit seulement l'insertion d'une ligne d'Achats et de son échéance de rang 1 sans montant,
-- la mise à jour de archive_le / commentaire_retrait / retrait_auto d'une ligne, la date lue d'une échéance, et quatre actions de l'historique. Tout le reste : refusé par la base.
create or replace function public.tresorerie_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'];
  v_robot boolean := current_user::text = any (v_roles)
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (v_roles) and pg_has_role(current_user, r.oid, 'USAGE')));
  v_pont boolean := coalesce(current_setting('app.par_ou', true), '') = 'robot:routine';
  v_socle text[] := array['modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou'];
  v_ok boolean := false;
begin
  if v_robot or coalesce(current_setting('app.tresorerie_porte', true), '') <> '1' then
    raise exception 'La trésorerie ne s''écrit que par ses boutons' using errcode = 'P0001', detail = 'tresorerie_par_fonction';
  end if;
  if v_pont then
    if tg_table_name = 'tresorerie_lignes' and tg_op = 'INSERT' then
      v_ok := new.origine = 'achats' and new.facture_id is not null and new.societe_id is null and new.repetition_id is null and new.numero is null and new.date_piece is null
              and new.montant_ttc is null and not new.avoir and not new.urgent and not new.a_confirmer and new.commentaire_retrait is null
              and not new.retrait_auto and not new.pont_fige and new.archive_le is null;
    elsif tg_table_name = 'tresorerie_lignes' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['commentaire_retrait', 'retrait_auto'])) = (to_jsonb(old) - (v_socle || array['commentaire_retrait', 'retrait_auto']));
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'INSERT' then
      v_ok := new.rang = 1 and new.montant is null and new.date_saisie is null and new.moyen is null and new.regle_le is null and new.coche_le is null and new.coche_par is null
              and not new.delegation and new.delegation_payee_le is null and new.remplacee_le is null;
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['date_lue'])) = (to_jsonb(old) - (v_socle || array['date_lue']));
    elsif tg_table_name = 'tresorerie_historique' and tg_op = 'INSERT' then
      v_ok := new.action = any (array['creer_ligne', 'retrait_auto', 'remise_auto', 'date_lue']);
    end if;
    if not v_ok then
      raise exception 'La routine du pont ne peut pas écrire cela' using errcode = 'P0001', detail = 'pont_borne';
    end if;
  end if;
  if tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
    if old.date_lue is not null and new.date_lue is distinct from old.date_lue then
      raise exception 'La date lue sur la facture ne s''écrase pas : la nouvelle date s''écrit à côté' using errcode = 'P0001', detail = 'date_lue_figee';
    end if;
  end if;
  return new;
end $$;

-- L'écran : « par où » = ecran exigé (aucune fonction de la PR 1 ne s'ouvre à la routine, même si le drapeau traîne).
create or replace function public.tresorerie_entrer() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' or not public.tresorerie_acces_ouvert() then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_porte', '1', true);
  return public.utilisateur_courant();
end $$;

create or replace function public.tresorerie_sortir() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform set_config('app.tresorerie_porte', '', true);
  perform set_config('app.tresorerie_pont', '', true);
end $$;

-- La routine : porte + robot:routine + robot:routine + espace posé, sinon refus. Les deux drapeaux sont locaux à la transaction.
create or replace function public.tresorerie_entrer_pont() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine'
     or coalesce(public.utilisateur_courant(), '') <> 'robot:routine' or coalesce(public.espace_courant(), '') = '' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_pont', '1', true);
  perform set_config('app.tresorerie_porte', '1', true);
  return public.utilisateur_courant();
end $$;

-- ------------------------------------------------------------------ 5. Les aides de lecture (sans marque : elles ne font que lire)
-- Une date écrite « AAAA-MM-JJ » et possible ; tout le reste (absente, mal formée, 2026-02-30) rend nul, sans erreur.
create or replace function public.tresorerie_date_sure(p text) returns date
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  begin
    return p::date;
  exception when others then
    return null;
  end;
end $$;

-- L'échéance LUE d'une facture : celle de la vue factures (le scan que l'écran des Achats affiche), jamais « le scan le plus récent ».
create or replace function public.tresorerie_echeance_lue(p_facture_id uuid) returns date
language sql stable
set search_path = public, pg_temp as $$
  select public.tresorerie_date_sure(f.extraction ->> 'echeance') from public.factures f where f.id = p_facture_id $$;

-- L'échéance d'ORIGINE d'une ligne : celle que cite la première ligne d'historique « creer_ligne » (jamais une part née d'un découpage).
create or replace function public.tresorerie_origine_echeance(p_ligne_id uuid) returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select h.echeance_id from public.tresorerie_historique h where h.ligne_id = p_ligne_id and h.action = 'creer_ligne' order by h.ordre limit 1 $$;

-- Une ligne ENGAGÉE : une de ses échéances est déjà réglée ou en délégation. La routine n'y touche pas (décision prise seul, M4) : le contrôle de nuit la compte à part.
create or replace function public.tresorerie_ligne_engagee(p_ligne_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and (e.regle_le is not null or e.delegation)) $$;

-- Une facture refusée, ou d'essai : sa ligne n'a pas sa place dans la trésorerie.
create or replace function public.tresorerie_facture_a_ecarter(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select public.statut_de_facture(p_facture_id) = 'refusee' or exists (select 1 from public.v_factures_test t where t.facture_id = p_facture_id) $$;

-- ------------------------------------------------------------------ 6. Le jour J : le geste (écran, personne listée)
create or replace function public.tresorerie_regler_depart(p_date date) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_r public.tresorerie_reglages%rowtype; v_id uuid; v_av jsonb := '[]'::jsonb;
begin
  if p_date is null then perform public.tresorerie_refuser('date_obligatoire', 'Donne le jour de départ'); end if;
  if p_date < public.tresorerie_aujourdhui() - 90 then
    v_av := public.tresorerie_avertir(v_av, 'depart_ancien', 'Ce jour est très ancien : beaucoup de factures vont s''ajouter à la trésorerie');
  end if;
  -- Deux premiers réglages en même temps : l'index unique tranche (on conflict), le perdant relit la ligne du gagnant et la met à jour.
  insert into public.tresorerie_reglages (depart_le) values (p_date) on conflict (espace_id) do nothing returning id into v_id;
  if v_id is not null then
    perform public.tresorerie_historiser('regler_depart', null, null, null, null, null, null, jsonb_build_object('depart_le', p_date));
  else
    select * into v_r from public.tresorerie_reglages for update;
    v_id := v_r.id;
    if v_r.depart_le is distinct from p_date then
      -- Avancer le jour J à une date plus ancienne ajoute les lignes des factures arrivées entre les deux dates (voulu) : on le dit. Le repousser n'efface rien.
      if p_date < v_r.depart_le then
        v_av := public.tresorerie_avertir(v_av, 'depart_avance', 'Les factures arrivées depuis cette date vont s''ajouter à la trésorerie');
      end if;
      update public.tresorerie_reglages set depart_le = p_date where id = v_id;
      perform public.tresorerie_historiser('regler_depart', null, null, null, null, null, jsonb_build_object('depart_le', v_r.depart_le), jsonb_build_object('depart_le', p_date));
    end if;
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, v_av);
end $$;

-- ------------------------------------------------------------------ 7. Les fonctions de l'écran qui changent (083 ne les remplace que pour ce qui suit)
-- tresorerie_ajouter_ligne_facture : la date lue est posée à la création quand elle est déjà lisible (jamais dans date_saisie).
create or replace function public.tresorerie_ajouter_ligne_facture(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l uuid; v_e uuid; v_lue date;
begin
  if not exists (select 1 from public.factures_identite i where i.id = p_facture_id) then perform public.tresorerie_refuser('facture_introuvable', 'Facture introuvable'); end if;
  -- Une seule ligne par facture, même si deux appels arrivent en même temps : l'index unique tranche, le perdant relit la ligne du gagnant.
  insert into public.tresorerie_lignes (facture_id, origine) values (p_facture_id, 'achats')
    on conflict (espace_id, facture_id) where facture_id is not null do nothing
    returning id into v_l;
  if v_l is null then
    select l.id into v_l from public.tresorerie_lignes l where l.facture_id = p_facture_id;
    perform public.tresorerie_sortir();
    return public.tresorerie_resultat(v_l, '[]'::jsonb) || jsonb_build_object('existait', true);
  end if;
  v_lue := public.tresorerie_echeance_lue(p_facture_id);
  insert into public.tresorerie_echeances (ligne_id, rang, date_lue) values (v_l, 1, v_lue) returning id into v_e;
  perform public.tresorerie_historiser('creer_ligne', v_l, v_e, null, null, null, null,
    jsonb_build_object('facture_id', p_facture_id, 'origine', 'achats', 'date_lue', v_lue));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_l, '[]'::jsonb) || jsonb_build_object('echeance_id', v_e, 'existait', false);
end $$;

-- Retirer et remettre PAR UNE PERSONNE : la ligne est « figée » (la routine n'y touche plus) et le retrait n'est plus « automatique ».
create or replace function public.tresorerie_retirer_ligne(p_ligne_id uuid, p_raison text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype; v_raison text := btrim(coalesce(p_raison, ''));
begin
  if v_raison = '' then perform public.tresorerie_refuser('raison_obligatoire', 'Dis pourquoi tu retires cette ligne'); end if;
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is null or v_l.retrait_auto then
    -- Une ligne déjà retirée PAR LA ROUTINE : la personne l'adopte (sa raison remplace celle de la routine, la ligne est figée).
    update public.tresorerie_lignes set archive_le = coalesce(archive_le, now()), commentaire_retrait = v_raison, retrait_auto = false, pont_fige = true where id = p_ligne_id;
    perform public.tresorerie_historiser('retirer', p_ligne_id, null, null, null, null,
      jsonb_build_object('archive', v_l.archive_le is not null, 'commentaire_retrait', v_l.commentaire_retrait, 'retrait_auto', v_l.retrait_auto, 'pont_fige', v_l.pont_fige),
      jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', false, 'pont_fige', true));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_remettre_ligne(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then
    update public.tresorerie_lignes set archive_le = null, retrait_auto = false, pont_fige = true where id = p_ligne_id;
    perform public.tresorerie_historiser('remettre', p_ligne_id, null, null, null, null,
      jsonb_build_object('archive', true, 'commentaire_retrait', v_l.commentaire_retrait, 'retrait_auto', v_l.retrait_auto, 'pont_fige', v_l.pont_fige),
      jsonb_build_object('archive', false, 'retrait_auto', false, 'pont_fige', true));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, '[]'::jsonb);
end $$;

-- « Défaire » : le dernier changement d'une ligne. Défaire un retrait ou une remise fige la ligne (une personne a agi). Une date lue posée ensuite par la routine
-- n'empêche pas de défaire (elle ne change rien à ce que la personne a choisi).
create or replace function public.tresorerie_defaire(p_historique_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_h public.tresorerie_historique%rowtype; v_a jsonb; v_e jsonb; v_hid uuid; v_apres jsonb;
begin
  select * into v_h from public.tresorerie_historique where id = p_historique_id;
  if not found or v_h.ligne_id is null or v_h.action <> all (array['changer_date', 'regler', 'remettre_a_payer', 'urgent', 'delegation', 'corriger', 'retirer', 'remettre']) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement ne peut pas être défait');
  end if;
  -- Verrou de la ligne AVANT les deux contrôles : deux « Défaire » du même changement ne passent pas tous les deux.
  perform 1 from public.tresorerie_lignes where id = v_h.ligne_id for update;
  if exists (select 1 from public.tresorerie_historique d where d.annule_id = v_h.id) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement est déjà défait');
  end if;
  if exists (select 1 from public.tresorerie_historique x
              where x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre and x.action not in ('defaire', 'date_lue') and not exists (select 1 from public.tresorerie_historique d where d.annule_id = x.id)) then
    perform public.tresorerie_refuser('defaire_impossible', 'Seul le dernier changement de la ligne peut être défait');
  end if;
  v_a := v_h.avant;
  if v_h.action = 'changer_date' then
    update public.tresorerie_echeances set date_saisie = (v_a ->> 'date_saisie')::date where id = v_h.echeance_id;
  elsif v_h.action in ('regler', 'remettre_a_payer') then
    update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen'
     where id = v_h.echeance_id;
  elsif v_h.action = 'urgent' then
    update public.tresorerie_lignes set urgent = (v_a ->> 'urgent')::boolean where id = v_h.ligne_id;
  elsif v_h.action = 'delegation' then
    update public.tresorerie_echeances set delegation = (v_a ->> 'delegation')::boolean, delegation_payee_le = (v_a ->> 'delegation_payee_le')::date where id = v_h.echeance_id;
  elsif v_h.action = 'corriger' then
    update public.tresorerie_lignes set numero = v_a -> 'ligne' ->> 'numero', date_piece = (v_a -> 'ligne' ->> 'date_piece')::date,
           montant_ttc = (v_a -> 'ligne' ->> 'montant_ttc')::numeric, societe_id = (v_a -> 'ligne' ->> 'societe_id')::uuid, avoir = (v_a -> 'ligne' ->> 'avoir')::boolean,
           urgent = (v_a -> 'ligne' ->> 'urgent')::boolean, a_confirmer = (v_a -> 'ligne' ->> 'a_confirmer')::boolean
     where id = v_h.ligne_id;
    for v_e in select * from jsonb_array_elements(v_a -> 'echeances') loop
      update public.tresorerie_echeances set date_saisie = (v_e ->> 'date_saisie')::date, moyen = v_e ->> 'moyen' where id = (v_e ->> 'id')::uuid;
    end loop;
  elsif v_h.action = 'retirer' then
    -- Si la ligne était DÉJÀ retirée avant (par la routine, que la personne avait adoptée), « Défaire » rend l'état d'avant : toujours retirée (jamais visible par erreur).
    if coalesce((v_a ->> 'archive')::boolean, false) then
      update public.tresorerie_lignes set commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = coalesce((v_a ->> 'retrait_auto')::boolean, false),
             pont_fige = coalesce((v_a ->> 'pont_fige')::boolean, false) where id = v_h.ligne_id;
    else
      update public.tresorerie_lignes set archive_le = null, commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
    end if;
  elsif v_h.action = 'remettre' then
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
  end if;
  -- L'« après » de « Défaire » est l'état RELU de la ligne (jamais une copie de l'« avant » de l'action défaite).
  if v_h.action in ('retirer', 'remettre') then
    select jsonb_build_object('archive', l.archive_le is not null, 'commentaire_retrait', l.commentaire_retrait, 'retrait_auto', l.retrait_auto, 'pont_fige', l.pont_fige)
      into v_apres from public.tresorerie_lignes l where l.id = v_h.ligne_id;
  else
    v_apres := v_h.avant;
  end if;
  v_hid := public.tresorerie_historiser('defaire', v_h.ligne_id, v_h.echeance_id, v_h.societe_id, null, null, v_h.apres, v_apres, v_h.id);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_hid, '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 8. Les quatre écritures de la routine (et seulement elles)
-- Chacune : entre par la porte de la routine, prend son verrou, REVÉRIFIE sa condition sous le verrou, n'écrit rien si elle n'est plus vraie ({ok: true, fait: false}).
create or replace function public.tresorerie_pont_ajouter(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_depart date; v_arrivee timestamptz; v_l uuid; v_e uuid; v_lue date;
begin
  select r.depart_le into v_depart from public.tresorerie_reglages r;
  select i.cree_le into v_arrivee from public.factures_identite i where i.id = p_facture_id;
  -- Éligible : arrivée (heure de Paris) à partir du jour J, pas une facture d'essai. La date écrite sur la facture ne sert JAMAIS à ce choix.
  if v_depart is null or v_arrivee is null or (v_arrivee at time zone 'Europe/Paris')::date < v_depart
     or exists (select 1 from public.v_factures_test t where t.facture_id = p_facture_id) then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  insert into public.tresorerie_lignes (facture_id, origine) values (p_facture_id, 'achats')
    on conflict (espace_id, facture_id) where facture_id is not null do nothing
    returning id into v_l;
  if v_l is null then
    select l.id into v_l from public.tresorerie_lignes l where l.facture_id = p_facture_id;
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false, 'id', v_l, 'existait', true);
  end if;
  v_lue := public.tresorerie_echeance_lue(p_facture_id);
  insert into public.tresorerie_echeances (ligne_id, rang, date_lue) values (v_l, 1, v_lue) returning id into v_e;
  perform public.tresorerie_historiser('creer_ligne', v_l, v_e, null, null, null, null,
    jsonb_build_object('facture_id', p_facture_id, 'origine', 'achats', 'date_lue', v_lue));
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', true, 'id', v_l, 'echeance_id', v_e, 'existait', false);
end $$;

-- Retirer (facture refusée ou d'essai) : seulement une ligne d'Achats visible, que personne n'a touchée (pont_fige faux).
create or replace function public.tresorerie_pont_retirer(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_l public.tresorerie_lignes%rowtype; v_raison constant text := 'facture refusée ou d''essai dans les Achats';
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found or v_l.origine <> 'achats' or v_l.facture_id is null or v_l.archive_le is not null or v_l.pont_fige
     or not public.tresorerie_facture_a_ecarter(v_l.facture_id) or public.tresorerie_ligne_engagee(v_l.id) then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison, retrait_auto = true where id = p_ligne_id;
  perform public.tresorerie_historiser('retrait_auto', p_ligne_id, null, null, null, null,
    jsonb_build_object('archive', false, 'commentaire_retrait', v_l.commentaire_retrait, 'retrait_auto', v_l.retrait_auto, 'pont_fige', v_l.pont_fige),
    jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', true, 'pont_fige', false));
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', true, 'id', p_ligne_id);
end $$;

-- Remettre (facture redevenue valable) : seulement une ligne retirée PAR LA ROUTINE que personne n'a touchée depuis.
create or replace function public.tresorerie_pont_remettre(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_l public.tresorerie_lignes%rowtype;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found or v_l.origine <> 'achats' or v_l.facture_id is null or v_l.archive_le is null or not v_l.retrait_auto or v_l.pont_fige
     or public.tresorerie_facture_a_ecarter(v_l.facture_id) then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  update public.tresorerie_lignes set archive_le = null, retrait_auto = false where id = p_ligne_id;
  perform public.tresorerie_historiser('remise_auto', p_ligne_id, null, null, null, null,
    jsonb_build_object('archive', true, 'commentaire_retrait', v_l.commentaire_retrait, 'retrait_auto', true, 'pont_fige', false),
    jsonb_build_object('archive', false, 'retrait_auto', false, 'pont_fige', false));
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', true, 'id', p_ligne_id);
end $$;

-- Dater : la lecture est arrivée APRÈS la ligne. La date lue va sur l'échéance d'ORIGINE (celle que cite l'historique « creer_ligne »), et sur elle seule, même remplacée par un
-- découpage ou réglée entre-temps. Une fois posée, elle ne bouge plus (garde 082) ; les parts d'un découpage n'en reçoivent jamais.
create or replace function public.tresorerie_pont_dater(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_l public.tresorerie_lignes%rowtype; v_e uuid; v_lue date; v_n bigint;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found or v_l.origine <> 'achats' or v_l.facture_id is null then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  v_e := public.tresorerie_origine_echeance(p_ligne_id);
  v_lue := public.tresorerie_echeance_lue(v_l.facture_id);
  if v_e is null or v_lue is null then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  update public.tresorerie_echeances set date_lue = v_lue where id = v_e and date_lue is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false);
  end if;
  perform public.tresorerie_historiser('date_lue', p_ligne_id, v_e, null, null, null, jsonb_build_object('date_lue', null), jsonb_build_object('date_lue', v_lue));
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', true, 'id', p_ligne_id, 'echeance_id', v_e);
end $$;

-- ------------------------------------------------------------------ 9. Les quatre listes (curseur : ordre d'arrivée puis identifiant) et le contrôle
-- Le curseur rend l'heure d'arrivée en TEXTE à la microseconde (un Date de JavaScript la tronquerait à la milliseconde et la même ligne reviendrait à la page suivante).
-- Volatiles, en plpgsql : la règle restrictive vaut pour la LECTURE, la routine entre par sa porte, lit, puis sort. Le serveur ne lit AUCUNE table tresorerie_* directement.
-- Poids : elles ne lisent PAS la vue factures (trop lourde pour un balayage) ; seules pont_ajouter et pont_dater la lisent, une facture à la fois.
create or replace function public.tresorerie_pont_depart() returns date
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_d date;
begin
  select r.depart_le into v_d from public.tresorerie_reglages r;
  perform public.tresorerie_sortir();
  return v_d;
end $$;

create or replace function public.tresorerie_pont_a_ajouter(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  return query
    select i.id, to_char(i.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.factures_identite i, public.tresorerie_reglages r
     where i.cree_le >= (r.depart_le::timestamp at time zone 'Europe/Paris')
       and (p_apres_le is null or (i.cree_le, i.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
       and not exists (select 1 from public.tresorerie_lignes l where l.facture_id = i.id)
       and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)
     order by i.cree_le, i.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

create or replace function public.tresorerie_pont_a_retirer(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  return query
    select l.id, to_char(l.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.tresorerie_lignes l
     where l.origine = 'achats' and l.facture_id is not null and l.archive_le is null and not l.pont_fige
       and (p_apres_le is null or (l.cree_le, l.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
       and public.tresorerie_facture_a_ecarter(l.facture_id) and not public.tresorerie_ligne_engagee(l.id)
     order by l.cree_le, l.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

create or replace function public.tresorerie_pont_a_remettre(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  return query
    select l.id, to_char(l.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.tresorerie_lignes l
     where l.origine = 'achats' and l.facture_id is not null and l.archive_le is not null and l.retrait_auto and not l.pont_fige
       and (p_apres_le is null or (l.cree_le, l.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
       and not public.tresorerie_facture_a_ecarter(l.facture_id)
     order by l.cree_le, l.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

-- Les lignes d'Achats dont l'échéance d'origine n'a pas de date lue ET dont un scan porte une échéance valide (approximation sans la vue factures : pont_dater revérifie sur la vue).
create or replace function public.tresorerie_pont_a_dater(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  return query
    select l.id, to_char(l.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.tresorerie_lignes l
     where l.origine = 'achats' and l.facture_id is not null
       and (p_apres_le is null or (l.cree_le, l.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
       and exists (select 1 from public.tresorerie_echeances e where e.id = public.tresorerie_origine_echeance(l.id) and e.date_lue is null)
       and exists (select 1 from public.factures_scans s where s.facture_id = l.facture_id and public.tresorerie_date_sure(s.extraction ->> 'echeance') is not null)
       and public.tresorerie_echeance_lue(l.facture_id) is not null
     order by l.cree_le, l.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

-- Les nombres du contrôle de nuit : (a) factures éligibles sans ligne ; (c) lignes visibles de facture refusée ou d'essai ; (d) lignes retirées par la routine dont la facture est valable ;
-- (g) lignes dont l'échéance d'origine n'a pas de date lue alors que la facture en a une valide ; (f) date lue différente de l'échéance de la facture (information seulement).
-- Sans jour J : { jour_j: false } et des zéros. Ne lit que : aucune écriture.
create or replace function public.tresorerie_pont_controle() returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_depart date; v_a integer; v_c integer; v_d integer; v_e integer; v_g integer; v_f integer;
begin
  select r.depart_le into v_depart from public.tresorerie_reglages r;
  if v_depart is null then
    perform public.tresorerie_sortir();
    return jsonb_build_object('jour_j', false, 'a', 0, 'c', 0, 'd', 0, 'e', 0, 'g', 0, 'f', 0);
  end if;
  -- (a) : une facture arrivée depuis moins de 10 minutes n'est pas encore un écart (la routine passe toutes les 5 minutes).
  select count(*)::int into v_a from public.factures_identite i
   where i.cree_le >= (v_depart::timestamp at time zone 'Europe/Paris') and i.cree_le < clock_timestamp() - interval '10 minutes'
     and not exists (select 1 from public.tresorerie_lignes l where l.facture_id = i.id)
     and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id);
  select count(*)::int into v_c from public.tresorerie_lignes l
   where l.origine = 'achats' and l.facture_id is not null and l.archive_le is null and not l.pont_fige and public.tresorerie_facture_a_ecarter(l.facture_id)
     and not public.tresorerie_ligne_engagee(l.id);
  -- (e) information : facture refusée ou d'essai dont une échéance est déjà réglée ou en délégation (la routine n'y touche pas : à voir par une personne).
  select count(*)::int into v_e from public.tresorerie_lignes l
   where l.origine = 'achats' and l.facture_id is not null and l.archive_le is null and not l.pont_fige and public.tresorerie_facture_a_ecarter(l.facture_id)
     and public.tresorerie_ligne_engagee(l.id);
  select count(*)::int into v_d from public.tresorerie_lignes l
   where l.origine = 'achats' and l.facture_id is not null and l.archive_le is not null and l.retrait_auto and not l.pont_fige and not public.tresorerie_facture_a_ecarter(l.facture_id);
  -- (g) : seulement les lignes dont l'échéance d'origine n'a pas de date lue (la vue lourde « factures » n'est lue que pour celles-là).
  select count(*)::int into v_g from public.tresorerie_lignes l
   where l.origine = 'achats' and l.facture_id is not null
     and exists (select 1 from public.tresorerie_echeances e where e.id = public.tresorerie_origine_echeance(l.id) and e.date_lue is null)
     and public.tresorerie_echeance_lue(l.facture_id) is not null;
  -- (f) information seulement, BORNÉE aux 200 lignes d'Achats les plus récentes qui ont une date lue.
  select count(*)::int into v_f from (
    select e.date_lue, public.tresorerie_echeance_lue(l.facture_id) as lue
      from public.tresorerie_lignes l join public.tresorerie_echeances e on e.id = public.tresorerie_origine_echeance(l.id)
     where l.origine = 'achats' and l.facture_id is not null and e.date_lue is not null
     order by l.cree_le desc, l.id limit 200) x
   where x.lue is not null and x.lue <> x.date_lue;
  perform public.tresorerie_sortir();
  return jsonb_build_object('jour_j', true, 'depart_le', v_depart, 'a', v_a, 'c', v_c, 'd', v_d, 'e', v_e, 'g', v_g, 'f', v_f);
end $$;

-- ------------------------------------------------------------------ 10. La vue des dates lues (security_invoker)
-- Une ligne par échéance qui porte une date lue, REMPLACÉE OU NON : la vue des échéances ne montre que les non remplacées, la date lue d'une échéance remplacée par un découpage resterait
-- en base mais invisible. Lue plus tard par l'écran (ⓘ « date lue à vérifier »).
create or replace view public.tresorerie_v_dates_lues with (security_invoker = true) as
select e.id as echeance_id, e.ligne_id, l.facture_id, e.rang, e.date_lue, (e.remplacee_le is not null) as remplacee, (l.archive_le is not null) as ligne_retiree
  from public.tresorerie_echeances e
  join public.tresorerie_lignes l on l.id = e.ligne_id
 where e.date_lue is not null;

-- ------------------------------------------------------------------ 11. Droits (comme 082 §6 : retirer tout, donner à porte seulement ; 007 redonne tout à chaque rejeu)
do $$
declare t text; f text; r text; v_donnees text[] := array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_reglages'];
        v_ajout text[] := array['tresorerie_soldes', 'tresorerie_historique'];
        v_vues text[] := array['tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines', 'tresorerie_v_dates_lues'];
        v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  foreach t in array array['tresorerie_acces'] || v_donnees || v_ajout || v_vues loop
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['porte'] || v_roles loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.%I from %I', t, r); end if;
    end loop;
  end loop;
  grant select on public.tresorerie_acces to porte;
  foreach t in array v_donnees loop execute format('grant select, insert, update on public.%I to porte', t); end loop;
  foreach t in array v_ajout loop execute format('grant select, insert on public.%I to porte', t); end loop;
  foreach t in array v_vues loop execute format('grant select on public.%I to porte', t); end loop;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 12. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('tresorerie_reglages', 'source', null, null, false,
   'Le réglage du pont depuis les Achats : le « jour J » (les factures arrivées avant ce jour n''entrent pas dans la trésorerie). Une ligne par espace, écrite par un bouton du module seulement.',
   'Une ligne par espace (index unique sur l''espace), sans clé naturelle déclarée ; écrite par la fonction du module.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_par_ou(t) from unnest(array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances',
                                                'tresorerie_soldes', 'tresorerie_historique', 'tresorerie_reglages']) t;
select public.poser_id_fige(t) from unnest(array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances',
                                                 'tresorerie_soldes', 'tresorerie_historique', 'tresorerie_reglages']) t;

-- Les droits d'abord (remplir_mode_emploi lit ceux de la porte pour décider « modifiable »), puis toutes les colonnes hors socle passent à « non » : rien ne se saisit
-- dans une table, tout passe par une fenêtre (les fonctions).
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données.'
 where objet like 'tresorerie\_%';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet like 'tresorerie\_%' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
