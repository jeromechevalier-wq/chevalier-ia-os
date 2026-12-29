-- 128 : LE « OUI, C'EST LA MÊME FACTURE » ET LA COMPARAISON DE LA SAISIE AVEC LE PDF (migration 128, brief A1b). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère du brief (A1b-n). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
-- Ce que ce fichier ne peut pas jouer (un seul processus) : deux « Oui » vraiment simultanés (les verrous sont dans l'ordre des identifiants : lus dans le texte de la fonction par tests/facture-meme-oui.test.js).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ A1b-24 : la migration se rejoue (second passage sans erreur) ; les prérequis sont là
-- 189 : ce fichier prouve le « Oui » sur une saisie qui ne compte pas encore (espace éteint) ; sur une saisie qui compte, voir le test 191 (A1b-4).
reset role;
\ir interrupteur-eteint.inc
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' else 'alice-marqb@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p128 (nom text primary key, v text);
grant select, insert, update on p128 to public;
create or replace function pg_temp.garder(p text, v text) returns text language sql as $$
  insert into p128 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set v = excluded.v returning v
$$;
create or replace function pg_temp.lu(p text) returns text language sql as $$ select v from p128 where nom = current_setting('app.espace_id') || '/' || p $$;
-- Les comptages de TOUTES les tables de l'espace de la séance, lus par le compte d'administration (sécurité par ligne : seules les lignes de l'espace), puis la liste des tables qui ont changé.
create or replace function pg_temp.compter() returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r record; v_n bigint; v_j jsonb := '{}'::jsonb;
begin
  reset role;
  for v_r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1 loop
    execute format('select count(*) from public.%I', v_r.relname) into v_n;
    v_j := v_j || jsonb_build_object(v_r.relname, v_n);
  end loop;
  execute format('set role %I', v_role);
  return v_j;
end $$;
create or replace function pg_temp.changes(p_avant jsonb, p_apres jsonb) returns text language sql as $$
  select coalesce(string_agg(k, ',' order by k), '') from jsonb_object_keys(p_apres) k where p_avant -> k is distinct from p_apres -> k
$$;
-- saisie(fournisseur, TTC, date, HT) : un appel à la porte (voie de la séance).
create or replace function pg_temp.saisie(p_four uuid, p_ttc numeric, p_date date, p_ht numeric default null) returns uuid language plpgsql as $$
declare v_role text := current_user; v_id uuid;
begin
  set role porte;   -- comme en production : la saisie passe par la porte
  begin v_id := (public.factures_saisir_main(p_four, p_ttc, p_date, null, p_ht) ->> 'facture_id')::uuid; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_id;
end $$;
-- lire_scan(scan, SIREN, numéro, TTC, date, HT, type, échéance, erreur, essai, lignes) : ce que fait la routine de lecture (rôle robot_lecture) : le scan « lecture:courrier » du scan donné, et ses lignes.
create or replace function pg_temp.lire_scan(p_scan uuid, p_siren text, p_num text, p_ttc numeric, p_date date, p_ht numeric default null, p_type text default 'facture',
                                             p_echeance text default null, p_erreur text default null, p_essai integer default 1, p_lignes boolean default false) returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_par text := current_setting('app.par_ou', true); v_n uuid; v_f uuid;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'lecture:courrier', s.id || '/' || p_essai, s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur lu', p_num, p_date, p_ht, case when p_ht is not null then p_ttc - p_ht end, p_ttc, p_type,
         case when p_erreur is null then jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', p_siren))) end, p_erreur
    from public.factures_scans s where s.id = p_scan returning id, facture_id into v_n, v_f;
  if p_lignes then
    perform public.remplacer_lignes_facture(v_f, '[{"designation":"Ciment (inventé)","quantite":2,"unite":"sac","prix_unitaire_ht":50,"montant_ht":100},{"designation":"Sable (inventé)","quantite":1,"montant_ht":50}]'::jsonb, 'robot:lecture');
  end if;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
  perform set_config('app.par_ou', coalesce(v_par, ''), false);
  return v_n;
end $$;
-- arrivee(début de SIREN du fournisseur, TTC, date, numéro, type, échéance, lire ?) : une facture qui ARRIVE par Courrier (le scan « courriel:courrier » rangé par la porte), puis (si lire) sa lecture. Rend la fiche, le scan, la lecture.
create or replace function pg_temp.arrivee(p_siren_debut text, p_ttc numeric, p_date date, p_num text, p_type text default 'facture', p_echeance text default null, p_lire boolean default true)
returns table (facture_id uuid, scan_id uuid, lecture_id uuid) language plpgsql as $$
declare v_role text := current_user; v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid; v_l uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, public.factures_scans.facture_id into v_s, v_f;
  execute format('set role %I', v_role);
  if p_lire then v_l := pg_temp.lire_scan(v_s, pg_temp.siren(p_siren_debut), p_num, p_ttc, p_date, null, p_type, p_echeance); end if;
  return query select v_f, v_s, v_l;
end $$;
-- oui / trancher : l'appel fait SOUS LE RÔLE DE LA PORTE (comme en production : les fonctions ne sont pas « security definer »), puis retour au rôle d'avant.
create or replace function pg_temp.oui(p_m uuid, p_a uuid) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r jsonb;
begin
  set role porte;
  begin v_r := public.factures_confirmer_meme(p_m, p_a); exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_r;
end $$;
-- nombre(requête) : un comptage lu SOUS LE RÔLE DE LA PORTE (la sécurité par ligne ne s'applique pas au compte d'administration des tests).
create or replace function pg_temp.nombre(p_sql text) returns integer language plpgsql as $$
declare v_role text := current_user; v_n integer;
begin
  set role porte;
  begin execute p_sql into v_n; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_n;
end $$;
create or replace function pg_temp.trancher(p_f uuid, p_champ text, p_choix text) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r jsonb;
begin
  set role porte;
  begin v_r := public.factures_trancher_ecart_saisie(p_f, p_champ, p_choix); exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_r;
end $$;
-- marquer_acceptee(facture) : une décision d'acceptation (agence créée pour l'essai), par le compte d'administration comme peupler().
create or replace function pg_temp.marquer_acceptee(p_facture uuid, p_agence uuid) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true);
begin
  reset role;
  update public.factures set statut = 'acceptee', etablissement_id = p_agence, decide_par = 'alice-marqa@exemple.test', decide_par_id = gen_random_uuid() where id = p_facture;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces (un fournisseur, une facture arrivée F-1 acceptée avec son fichier). espace-a lit ses factures lui-même ; espace-b non (lecture par n8n).
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7121001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7121002');
grant select on ids_a, ids_b to public;
reset role;
select pg_temp.devant('espace-a');
set role porte;
select public.regler_lecture_factures_moteur('notre_code', 'alice-marqa@exemple.test');
reset role;
select pg_temp.devant('espace-b');
select pg_temp.egal(public.moteur_lecture_factures(), 'notre_code', 'A1b-28 : sans ligne, espace-b lit par notre code (217)');
-- 217 ferme la liste : rouverte le temps de poser l'ancien réglage, comme scripts/217-revenir.sql.
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['n8n','notre_code']::text[] $$;
-- L'ancien réglage posé à la main (comme scripts/217-revenir.sql) : le refus « lecture_n8n » de la fonction du « Oui » reste vérifié.
do $$ begin
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  insert into public.reglages_lecture_factures (lecture_factures_moteur) values ('n8n');
  perform set_config('app.reglage_lecture_par_fonction', '', true);
end $$;
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['notre_code']::text[] $$;
select pg_temp.devant('espace-a');
select pg_temp.egal(public.moteur_lecture_factures(), 'notre_code', 'A1b-28 : espace-a lit ses factures lui-même');

-- ------------------------------------------------------------------ A1b-1, A1b-2 : « Oui », cas normal (cas 1)
-- M : saisie à la main, 1 200,00 € TTC, 16/12/2026. A : arrivée avec son PDF, même fournisseur, 1 200,00 €, lue le 16/12.
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_m uuid; a record; v_av jsonb; v_ap jsonb; v_r jsonb; v_n int; v_s record; v_corr_av int; v_changes text;
begin
  perform pg_temp.devant('espace-a');
  v_m := pg_temp.saisie(v_four, 1200, date '2026-12-16');
  select * into a from pg_temp.arrivee('7121001', 1200, date '2026-12-16', 'FA-1200');
  perform pg_temp.garder('M1', v_m::text); perform pg_temp.garder('A1', a.facture_id::text); perform pg_temp.garder('SCAN_A1', a.scan_id::text);
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = v_m and autre_id = a.facture_id), 1, 'A1b-1 : le couple est proposé avant le « Oui »');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_m), true, 'A1b-1 : M est « à réclamer » avant');
  select count(*) into v_corr_av from public.factures_corrections c where c.facture_id = v_m;
  v_av := pg_temp.compter();
  v_r := pg_temp.oui(v_m, a.facture_id);
  v_ap := pg_temp.compter();
  perform pg_temp.egal((v_r ->> 'ok')::boolean, true, 'A1b-1 : ok');
  perform pg_temp.egal((v_r ->> 'facture_id')::uuid, v_m, 'A1b-1 : la réponse rend M');
  perform pg_temp.egal((v_r ->> 'rejetee_id')::uuid, a.facture_id, 'A1b-1 : la réponse rend A (rejetée)');
  perform pg_temp.egal(v_r ->> 'lecture', 'en_attente', 'A1b-1 : la lecture est en attente (le « Oui » ne l''attend pas)');
  perform pg_temp.egal(v_r ->> 'autre_ancien_statut', 'a_valider', 'A1b-1 : l''ancien statut de A est rendu');
  perform pg_temp.egal((v_r ->> 'autre_suivis_en_cours')::int, 0, 'A1b-1 : aucun suivi en cours sur A');
  -- M a un scan neuf de forme « voie G », le même fichier que celui de A (aucune copie).
  select s.* into v_s from public.factures_scans s where s.facture_id = v_m;
  perform pg_temp.egal(v_s.source_nom, 'courriel:courrier', 'A1b-1 : le scan de M vient de Courrier');
  perform pg_temp.egal(v_s.source_ref, v_m::text || '/' || a.scan_id::text, 'A1b-1 : sa référence désigne le scan de A');
  perform pg_temp.egal(v_s.fichier_path, (select fichier_path from public.factures_scans where id = a.scan_id), 'A1b-1 : le même fichier (aucune copie)');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_m), false, 'A1b-1 : M n''est plus « à réclamer »');
  perform pg_temp.egal(public.statut_de_facture(v_m)::text, 'a_valider', 'A1b-1 : M reste « à valider »');
  perform pg_temp.egal(public.statut_de_facture(a.facture_id)::text, 'refusee', 'A1b-1 : A est rejetée');
  perform pg_temp.egal((select r.motif_type from public.factures_rejets r where r.facture_id = a.facture_id), 'doublon', 'A1b-1 : motif doublon');
  perform pg_temp.egal((select r.original_id from public.factures_rejets r where r.facture_id = a.facture_id), v_m, 'A1b-1 : l''original est M');
  perform pg_temp.egal((select count(*)::int from public.factures_meme_confirmes c where c.manuelle_id = v_m and c.autre_id = a.facture_id and c.scan_id = v_s.id), 1, 'A1b-1 : une ligne de trace');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = v_m), 0, 'A1b-1 : le couple n''est plus proposé');
  -- Les corrections de la saisie ne bougent pas, sauf UNE de plus : le type « facture ».
  perform pg_temp.egal((select count(*)::int from public.factures_corrections c where c.facture_id = v_m), v_corr_av + 1, 'A1b-1 : une seule correction de plus sur M');
  perform pg_temp.egal((select c.valeur from public.factures_corrections c where c.facture_id = v_m and c.champ = 'type_document'), 'facture', 'A1b-1 : le type de M est verrouillé « facture »');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = v_m), 1200::numeric, 'A1b-1 : le TTC saisi reste');
  perform pg_temp.egal((select f.date_facture from public.factures f where f.id = v_m), date '2026-12-16', 'A1b-1 : la date saisie reste');
  -- A1b-2 : rien d'autre n'est écrit ; aucune table de la Trésorerie.
  v_changes := pg_temp.changes(v_av, v_ap);
  -- 138 : la file des re-contrôles (factures_controles_a_refaire) reçoit les demandes des déclencheurs : elle change aussi.
  perform pg_temp.egal(v_changes, 'factures_controles_a_refaire,factures_corrections,factures_decisions,factures_meme_confirmes,factures_scans,journal_modifications', 'A1b-2 : seules ces tables changent (trace, scan, rejet, correction de type, journal ; 138 : file des re-contrôles)');
  perform pg_temp.egal((select count(*)::int from jsonb_object_keys(v_ap) k where k like 'tresorerie\_%' and v_av -> k is distinct from v_ap -> k), 0, 'A1b-2 : aucune table de la Trésorerie n''est écrite');
  perform pg_temp.egal((v_ap ->> 'factures_identite')::int, (v_av ->> 'factures_identite')::int, 'A1b-2 : aucune identité de facture écrite ou créée');
  -- 250 (décision du 29/12/2026) : la saisie prend tout de suite les clés de la facture reçue, qui les perd.
  perform pg_temp.egal((select i.fournisseur_siren is not null and i.numero_normalise is not null from public.factures_identite i where i.id = v_m), true, 'A1b-2 : M a pris le numéro du PDF (250)');
end $$;

-- ------------------------------------------------------------------ A1b-3 : les refus (cas 5, 25, 27, 32), chacun avec son code ; aucune ligne écrite après un refus
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_av jsonb; v_ap jsonb; v text; f_acc uuid := (select facture_id from ids_a);
begin
  perform pg_temp.devant('espace-a');
  -- Couples valables à refuser plus loin : m (1 300 €) face à a (1 300 €).
  m := pg_temp.saisie(v_four, 1300, date '2026-12-10');
  select * into a from pg_temp.arrivee('7121001', 1300, date '2026-12-10', 'FA-1300');
  perform pg_temp.garder('M_REFUS', m::text); perform pg_temp.garder('A_REFUS', a.facture_id::text);
  v_av := pg_temp.compter();
  -- la voie (liste positive) : n8n, la routine, la migration, rien : refusés ; l'assistant : permis (voir plus bas).
  foreach v in array array['n8n', 'n8n:wf#12', 'robot:routine', 'migration', 'base', ''] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a.facture_id)), 'voie_refusee', 'A1b-3 : voie « ' || v || ' » refusée');
  end loop;
  perform pg_temp.devant('espace-a');
  -- pas de personne connue
  perform pg_temp.entrer('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a.facture_id)), 'qui_obligatoire', 'A1b-3 : sans personne connue');
  perform pg_temp.devant('espace-a');
  -- couples inconnus : identités absentes, la même deux fois, rien, une facture qui n'est pas une saisie à la main
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', gen_random_uuid(), gen_random_uuid())), 'couple_inconnu', 'A1b-3 : identités absentes');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, m)), 'couple_inconnu', 'A1b-3 : la même facture deux fois');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(null, %L)', m)), 'couple_inconnu', 'A1b-3 : rien');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', a.facture_id, m)), 'couple_inconnu', 'A1b-3 : sens inverse (A n''est pas une saisie à la main)');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, gen_random_uuid())), 'couple_inconnu', 'A1b-3 : A absente');
  -- l'autre espace : un couple de B, vu depuis A
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, (select facture_id from ids_b))), 'couple_inconnu', 'A1b-6 : une facture d''un autre espace est introuvable');
  -- un autre TTC, un centime d'écart (cas 32)
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, f_acc)), 'couple_inconnu', 'A1b-3 : autre TTC (1 300 € contre 120 €)');
  declare m2 uuid := pg_temp.saisie(v_four, 1300.01, date '2026-12-10'); begin
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m2, a.facture_id)), 'couple_inconnu', 'A1b-3 : un centime d''écart : couple inconnu (cas 32)');
    perform pg_temp.garder('M_CENTIME', m2::text);
  end;
  v_ap := pg_temp.compter();
  perform pg_temp.egal(pg_temp.changes(v_av, v_ap), 'factures_a_la_main,factures_controles_a_refaire,factures_corrections,factures_identite,journal_modifications,propositions_ia', 'A1b-3 : seul m2 (saisi pour le cas du centime) a écrit, aucun refus n''écrit') ;
end $$;

-- ------------------------------------------------------------------ A1b-4 : décidée / déjà rattachée / pas une facture / PDF introuvable ; A1b-5 : les robots et les autres voies ne peuvent pas écrire de scan « voie G »
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid := pg_temp.lu('M_REFUS')::uuid; a uuid := pg_temp.lu('A_REFUS')::uuid; m3 uuid; a3 record; a4 record; m4 uuid; v_av jsonb;
begin
  perform pg_temp.devant('espace-a');
  -- la saisie REJETÉE : refusée (« saisie_decidee ») ; 191 : une saisie qui compte ne l'est plus (test 191)
  m3 := pg_temp.saisie(v_four, 1400, date '2026-12-11');
  select * into a3 from pg_temp.arrivee('7121001', 1400, date '2026-12-11', 'FA-1400');
  perform public.rejeter_facture(m3, 'erreur', 'Essai du test', null, 'a_valider', 'alice-marqa@exemple.test', null);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m3, a3.facture_id)), 'saisie_decidee', 'A1b-4 : une saisie rejetée refuse le « Oui »');
  -- une arrivée qui n'est pas une facture (devis) : le couple n'est pas proposé
  m4 := pg_temp.saisie(v_four, 1500, date '2026-12-12');
  select * into a4 from pg_temp.arrivee('7121001', 1500, date '2026-12-12', 'AV-1500', 'avoir');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m4, a4.facture_id)), 'couple_inconnu', 'A1b-4 : une arrivée de type avoir est refusée');   -- 193 : un avoir n'est plus jamais proposé
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = m4), 0, 'A1b-4 : aucune question pour un avoir (193)');
  -- les voies de l'assistant sont permises : on confirme le couple (m, a) par l'assistant Claude
  perform pg_temp.devant('espace-a', 'assistant:claude');
  v_av := pg_temp.compter();
  perform pg_temp.egal((pg_temp.oui(m, a) ->> 'ok')::boolean, true, 'A1b-3 : l''assistant d''une personne peut confirmer');
  perform pg_temp.devant('espace-a');
  -- second « Oui » sur le même couple : déjà rattachée, rien d'écrit
  v_av := pg_temp.compter();
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a)), 'deja_rattachee', 'A1b-4 : second « Oui » : déjà rattachée');
  perform pg_temp.egal(pg_temp.changes(v_av, pg_temp.compter()), '', 'A1b-4 : rien d''écrit par le refus');
  -- le même PDF ne rattache pas deux saisies : l'arrivée A est déjà rejetée, donc plus proposée
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m4, a)), 'couple_inconnu', 'A1b-4 : une arrivée déjà rejetée n''est plus proposée');
end $$;

-- A1b-5 : le cadenas des scans. Seule la fonction du « Oui » écrit un scan de voie G ; ni n8n, ni un robot, ni un autre espace.
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_ref text; v_sql text; r text; v text; v_marque text;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1600, date '2026-12-13');
  select * into a from pg_temp.arrivee('7121001', 1600, date '2026-12-13', 'FA-1600');
  v_ref := m || '/' || a.scan_id;
  v_sql := format('insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur) select ''courriel:courrier'', %L, %L, fichier_path, piece_jointe, ''lecture non branchée'' from public.factures_scans where id = %L', v_ref, m, a.scan_id);
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  -- sans la marque : refusé
  perform pg_temp.egal(pg_temp.detail_de(v_sql), 'reflet_robot_seulement', 'A1b-5 : sans la marque de la fonction, la porte ne peut pas écrire ce scan');
  -- avec la marque mais depuis une voie qui n'est pas permise
  perform set_config('app.meme_facture_porte', m::text, false);
  foreach v in array array['n8n', 'robot:routine', 'migration', ''] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(v_sql), 'reflet_robot_seulement', 'A1b-5 : voie « ' || v || ' » refusée même avec la marque');
  end loop;
  perform set_config('app.par_ou', 'ecran', false);
  -- la marque d'une AUTRE facture
  perform set_config('app.meme_facture_porte', a.facture_id::text, false);
  perform pg_temp.egal(pg_temp.detail_de(v_sql), 'reflet_robot_seulement', 'A1b-5 : la marque d''une autre facture ne passe pas');
  perform set_config('app.meme_facture_porte', m::text, false);
  -- une saisie qui ne désigne pas un scan d'une autre facture
  perform pg_temp.egal(pg_temp.detail_de(replace(v_sql, v_ref, m::text || '/' || gen_random_uuid()::text)), 'reflet_robot_seulement', 'A1b-5 : un scan d''origine inconnu est refusé');
  -- (le type de document n'est pas une colonne que la porte peut écrire : 42501 si elle essaie)
  perform pg_temp.egal(pg_temp.detail_de(replace(replace(v_sql, 'extraction_erreur) select', 'extraction_erreur, type_document) select'), 'lecture non branchée'' from', 'lecture non branchée'', ''avoir'' from')), 'sqlstate:42501', 'A1b-5 : la porte n''écrit pas le type de document d''un scan');
  reset role;
  perform set_config('app.meme_facture_porte', '', false);
  -- les robots (rôles) ne peuvent pas écrire ce scan non plus, marque posée
  perform set_config('app.meme_facture_porte', m::text, false);
  foreach r in array array['robot_lecture', 'indicateurs'] loop
    execute format('set role %I', r);
    perform pg_temp.egal(pg_temp.detail_de(v_sql), case r when 'robot_lecture' then 'reflet_robot_seulement' else 'sqlstate:42501' end, 'A1b-5 : le rôle ' || r || ' n''écrit pas ce scan');
    reset role;
  end loop;
  perform set_config('app.meme_facture_porte', '', false);
end $$;

-- ------------------------------------------------------------------ A1b-6 : l'autre espace (lecture par n8n : le « Oui » est refusé, rien n'est écrit) ; deux espaces ne se voient pas
do $$
declare v_four uuid := (select fournisseur_id from ids_b); m uuid; a record; v_av jsonb;
begin
  perform pg_temp.devant('espace-b');
  m := pg_temp.saisie(v_four, 900, date '2026-12-09');
  select * into a from pg_temp.arrivee('7121002', 900, date '2026-12-09', 'FB-900', 'facture', null, false);
  v_av := pg_temp.compter();
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a.facture_id)), 'lecture_n8n', 'A1b-28 : espace-b (lecture par n8n) : « lecture_n8n »');
  perform pg_temp.egal(pg_temp.changes(v_av, pg_temp.compter()), '', 'A1b-28 : rien d''écrit par ce refus');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.factures_meme_confirmes'), 2, 'A1b-6 : espace-a ne voit que ses propres confirmations');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a.facture_id)), 'couple_inconnu', 'A1b-6 : espace-a ne voit pas le couple d''espace-b');
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.factures_meme_confirmes'), 0, 'A1b-6 : espace-b n''a aucune confirmation');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_factures_saisie_ecarts'), 0, 'A1b-6 : ni écart');
end $$;

-- ------------------------------------------------------------------ A1b-7 à A1b-12 : la comparaison de la saisie avec le PDF (constat I4)
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; l uuid; v_r jsonb; v_ecarts int; v_ttc_av numeric;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1700, date '2026-12-14');
  select * into a from pg_temp.arrivee('7121001', 1700, date '2026-12-14', 'FA-1700');
  perform pg_temp.oui(m, a.facture_id);
  perform pg_temp.garder('M_I4', m::text);
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_saisie_ecarts where facture_id = %L', m)), 0, 'A1b-7 : avant la lecture, aucun écart');
  -- la routine lit le nouveau scan de M : la date et le TTC diffèrent de la saisie
  l := pg_temp.lire_scan((select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1), pg_temp.siren('7121001'), 'FA-1700', 1750, date '2026-12-15', null, 'facture', null, null, 1, true);
end $$;
set role porte;
do $$
declare m uuid := pg_temp.lu('M_I4')::uuid; v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 2, 'A1b-7 : deux écarts (date et TTC)');
  perform pg_temp.egal((select valeur_lue from public.v_factures_saisie_ecarts where facture_id = m and champ = 'montant_ttc'), '1750.00', 'A1b-7 : valeur lue du TTC');
  perform pg_temp.egal((select valeur_saisie from public.v_factures_saisie_ecarts where facture_id = m and champ = 'montant_ttc')::numeric, 1700::numeric, 'A1b-7 : valeur saisie du TTC');
  perform pg_temp.egal((select valeur_lue from public.v_factures_saisie_ecarts where facture_id = m and champ = 'date_facture'), '2026-12-15', 'A1b-7 : valeur lue de la date');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = m), 1700::numeric, 'A1b-7 : la saisie reste le chiffre qui compte');
  -- « Garder ma saisie » sur la date : l'écart disparaît ; second clic : ok ; le montant reste
  v_r := pg_temp.trancher(m, 'date_facture', 'garder');
  perform pg_temp.egal(v_r ->> 'choix', 'garder', 'A1b-8 : garder rend le choix');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m and champ = 'date_facture'), 0, 'A1b-8 : l''écart de la date n''est plus rendu');
  perform pg_temp.egal((pg_temp.trancher(m, 'date_facture', 'garder') ->> 'ok')::boolean, true, 'A1b-8 : double clic : ok aussi');
  perform pg_temp.egal((select count(*)::int from public.factures_saisie_ecarts_gardes where facture_id = m), 1, 'A1b-8 : une seule ligne gardée');
  perform pg_temp.egal((select f.date_facture from public.factures f where f.id = m), date '2026-12-14', 'A1b-8 : la saisie de la date reste');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 1, 'A1b-8 : le TTC est toujours un écart');
  -- « Prendre la valeur du PDF » sur le TTC : le TTC lu remplace la saisie
  v_r := pg_temp.trancher(m, 'montant_ttc', 'pdf');
  perform pg_temp.egal(v_r ->> 'choix', 'pdf', 'A1b-9 : pdf rend le choix');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = m), 1750::numeric, 'A1b-9 : le TTC lu remplace la saisie');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 0, 'A1b-9 : plus aucun écart');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''pdf'')', m)), 'pas_d_ecart', 'A1b-9 : plus d''écart à trancher');
  -- refus : champ, choix, facture, voie, personne
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''numero'', ''pdf'')', m)), 'champ_invalide', 'A1b-10 : champ invalide');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''x'')', m)), 'choix_invalide', 'A1b-10 : choix invalide');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''pdf'')', gen_random_uuid())), 'facture_introuvable', 'A1b-10 : facture introuvable');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''pdf'')', m)), 'voie_refusee', 'A1b-10 : n8n ne tranche pas');
  perform pg_temp.devant('espace-a');
  perform pg_temp.entrer('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''pdf'')', m)), 'qui_obligatoire', 'A1b-10 : sans personne connue');
  perform pg_temp.devant('espace-a');
  -- l'autre espace ne voit pas cette facture
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.trancher(%L, ''montant_ttc'', ''pdf'')', m)), 'facture_introuvable', 'A1b-6 : espace-b ne peut pas trancher une facture d''espace-a');
  perform pg_temp.devant('espace-a');
  -- une lecture en erreur ne fait pas d'écart
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 0, 'A1b-11 : état final sans écart');
end $$;
reset role;

-- ------------------------------------------------------------------ A1b-12 : « Prendre la valeur du PDF » sur un montant remet HT, TVA et TTC ENSEMBLE ; « Garder » revient si la valeur lue change
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; l uuid; v_r jsonb; v_scan uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1800, date '2026-12-15', 1500);
  select * into a from pg_temp.arrivee('7121001', 1800, date '2026-12-15', 'FA-1800');
  perform pg_temp.oui(m, a.facture_id);
  v_scan := (select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1);
  l := pg_temp.lire_scan(v_scan, pg_temp.siren('7121001'), 'FA-1800', 1860, date '2026-12-15', 1550, 'facture', null, null, 1, true);
  perform pg_temp.garder('M_HT', m::text); perform pg_temp.garder('SCAN_HT', v_scan::text);
end $$;
set role porte;
do $$
declare m uuid := pg_temp.lu('M_HT')::uuid; v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 2, 'A1b-12 : écarts du HT et du TTC (la date est la même)');
  v_r := pg_temp.trancher(m, 'montant_ttc', 'pdf');
  perform pg_temp.egal(v_r -> 'champs_remis', '["montant_ht","montant_tva","montant_ttc"]'::jsonb, 'A1b-12 : HT, TVA et TTC remis ensemble');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = m), 1860::numeric, 'A1b-12 : TTC lu');
  perform pg_temp.egal((select f.montant_ht from public.factures f where f.id = m), 1550::numeric, 'A1b-12 : HT lu');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 0, 'A1b-12 : plus aucun écart (HT inclus)');
end $$;
reset role;

-- ------------------------------------------------------------------ A1b-13 : « Garder » : si la valeur lue change plus tard (nouvelle lecture), l'écart revient
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_scan uuid; l uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1900, date '2026-12-16');
  select * into a from pg_temp.arrivee('7121001', 1900, date '2026-12-16', 'FA-1900');
  perform pg_temp.oui(m, a.facture_id);
  v_scan := (select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1);
  l := pg_temp.lire_scan(v_scan, pg_temp.siren('7121001'), 'FA-1900', 1950, date '2026-12-16', null, 'facture', null, null, 1, true);
  perform pg_temp.garder('M_REV', m::text); perform pg_temp.garder('SCAN_REV', v_scan::text);
end $$;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.trancher(pg_temp.lu('M_REV')::uuid, 'montant_ttc', 'garder');
select pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_saisie_ecarts where facture_id = %L', pg_temp.lu('M_REV'))), 0, 'A1b-13 : écart gardé : plus rendu');
reset role;
do $$
declare l uuid;
begin
  perform pg_temp.devant('espace-a');
  l := pg_temp.lire_scan(pg_temp.lu('SCAN_REV')::uuid, pg_temp.siren('7121001'), 'FA-1900', 1960, date '2026-12-16', null, 'facture', null, null, 2, true);
end $$;
set role porte;
select pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_saisie_ecarts where facture_id = %L', pg_temp.lu('M_REV'))), 1, 'A1b-13 : une nouvelle valeur lue : l''écart revient');
reset role;

-- ------------------------------------------------------------------ A1b-14 : l'ajout seul, la garde des insertions, les droits des rôles
do $$
declare v_f uuid := (select facture_id from ids_a); v_m uuid := pg_temp.lu('M_REV')::uuid; r text;
begin
  perform pg_temp.devant('espace-a');
  set role porte;
  perform pg_temp.egal(pg_temp.detail_de('update public.factures_meme_confirmes set autre_id = autre_id'), 'sqlstate:42501', 'A1b-14 : factures_meme_confirmes est en ajout seul');
  perform pg_temp.egal(pg_temp.detail_de('update public.factures_saisie_ecarts_gardes set champ = champ'), 'sqlstate:42501', 'A1b-14 : factures_saisie_ecarts_gardes est en ajout seul');
  perform pg_temp.egal(pg_temp.detail_de('delete from public.factures_meme_confirmes'), 'sqlstate:42501', 'A1b-14 : aucune suppression');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.factures_saisie_ecarts_gardes (facture_id, champ, valeur_lue) values (%L, ''montant_ttc'', ''1'')', v_m)), 'facture_main_hors_porte', 'A1b-14 : insertion directe refusée (écarts gardés)');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.factures_meme_confirmes (manuelle_id, autre_id, scan_id) values (%L, %L, gen_random_uuid())', v_m, v_f)), 'facture_main_hors_porte', 'A1b-14 : insertion directe refusée (confirmations)');
  reset role;
  -- les robots : lecture seule des deux tables pour robot_reflets et indicateurs ; rien pour robot_courrier et robot_lecture ; aucune exécution des deux fonctions
  foreach r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_meme_confirmes', 'select'), true, 'A1b-14 : ' || r || ' lit les confirmations');
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_meme_confirmes', 'insert'), false, 'A1b-14 : ' || r || ' n''y écrit pas');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_saisie_ecarts', 'select'), false, 'A1b-14 : ' || r || ' ne lit pas la vue des écarts');
  end loop;
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      perform pg_temp.egal(has_table_privilege(r, 'public.factures_meme_confirmes', 'select'), false, 'A1b-14 : ' || r || ' ne lit pas les confirmations');
    end if;
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), true, 'A1b-14 : la porte exécute le « Oui »');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), false, 'A1b-14 : robot_reflets n''exécute pas le « Oui »');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.factures_trancher_ecart_saisie(uuid, text, text)', 'execute'), false, 'A1b-14 : indicateurs ne tranche pas');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), false, 'A1b-14 : robot_lecture n''exécute pas le « Oui »');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_confirmer_meme', 'factures_trancher_ecart_saisie') and p.prosecdef), 0, 'A1b-14 : aucune des deux fonctions n''est « security definer »');
end $$;

-- ------------------------------------------------------------------ I1 (relecture Fable) : « Prendre la valeur du PDF » sur le HT ne remet un champ frère QUE si le PDF l'a lu
-- Saisie : TTC 1 200, HT 1 000. Le PDF lit HT 1 004,17 et RIEN pour le TTC : le TTC saisi reste 1 200 (jamais remplacé par du vide).
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_scan uuid; v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1200, date '2026-12-14', 1000);
  select * into a from pg_temp.arrivee('7121001', 1200, date '2026-12-14', 'FA-I1');
  perform pg_temp.oui(m, a.facture_id);
  v_scan := (select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1);
  perform pg_temp.lire_scan(v_scan, pg_temp.siren('7121001'), 'FA-I1', null, date '2026-12-14', 1004.17, 'facture', null, null, 1, true);
  v_r := pg_temp.trancher(m, 'montant_ht', 'pdf');
  perform pg_temp.egal((select f.montant_ht from public.factures f where f.id = m), 1004.17::numeric, 'I1 : le HT lu est repris');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = m), 1200::numeric, 'I1 : le TTC saisi reste 1 200 (le PDF ne l''a pas lu)');
  perform pg_temp.egal(v_r -> 'champs_remis', '["montant_ht"]'::jsonb, 'I1 : seul le HT est remis (les frères non lus gardent la saisie)');
end $$;

-- ------------------------------------------------------------------ A1b-10 : l'annulation du rejet de A (cas 14) : A revient, M garde son PDF, aucune nouvelle proposition
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_fichier text; v_n_scans int;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1250, date '2026-12-10');
  select * into a from pg_temp.arrivee('7121001', 1250, date '2026-12-10', 'FA-1250');
  perform pg_temp.oui(m, a.facture_id);
  perform pg_temp.egal(public.statut_de_facture(a.facture_id)::text, 'refusee', 'A1b-10 : A est rejetée avant l''annulation');
  v_n_scans := (select count(*)::int from public.factures_scans where facture_id = m);
  set role porte;
  perform public.annuler_rejet_facture(a.facture_id, 'Essai : annulation du rejet', 'alice-marqa@exemple.test', null);
  reset role;
  perform pg_temp.egal(public.statut_de_facture(a.facture_id)::text, 'a_valider', 'A1b-10 : A revient « à valider »');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = m), v_n_scans, 'A1b-10 : M garde son scan (aucun ajouté, aucun retiré)');
  perform pg_temp.egal(public.facture_est_a_reclamer(m), false, 'A1b-10 : M a toujours son PDF (n''est pas « à réclamer »)');
  perform pg_temp.egal((select count(*)::int from public.factures_meme_confirmes c where c.manuelle_id = m and c.autre_id = a.facture_id), 1, 'A1b-10 : la trace du « Oui » reste (ajout seul)');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_meme_possible where manuelle_id = %L', m)), 0, 'A1b-10 : aucune nouvelle proposition pour M');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_meme_possible where autre_id = %L', a.facture_id)), 0, 'A1b-10 : A n''est plus proposée contre une saisie');
end $$;

-- ------------------------------------------------------------------ A1b-21 : pas de pollution des écarts de lecture (091, 107) : ni la saisie, ni le « Oui », ni l'arbitrage ne comptent
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_scan uuid; v_av jsonb; v_taux_av int;
begin
  perform pg_temp.devant('espace-a');
  v_taux_av := pg_temp.nombre('select count(*)::int from public.v_ecarts_lecture where compte_dans_taux');
  v_av := pg_temp.compter();
  m := pg_temp.saisie(v_four, 1350, date '2026-12-09', 1100);
  select * into a from pg_temp.arrivee('7121001', 1350, date '2026-12-09', 'FA-1350');
  perform pg_temp.oui(m, a.facture_id);
  v_scan := (select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1);
  perform pg_temp.lire_scan(v_scan, pg_temp.siren('7121001'), 'FA-1350', 1360, date '2026-12-08', 1110, 'facture', null, null, 1, true);
  perform pg_temp.trancher(m, 'date_facture', 'pdf');
  perform pg_temp.trancher(m, 'montant_ttc', 'garder');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_ecarts_lecture where objet_id::text = %L and compte_dans_taux', m::text)), 0, 'A1b-21 : aucune ligne de la saisie ne compte dans le taux d''erreurs de l''IA');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_ecarts_lecture where objet_id::text = %L and source_ecart <> ''factures_corrections''', m::text)), 0, 'A1b-21 : rien n''est écrit dans la table des écarts déclarés (091)');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_ecarts_lecture where compte_dans_taux'), v_taux_av, 'A1b-21 : les statistiques d''erreurs de l''IA ne bougent pas');
  perform pg_temp.egal((pg_temp.compter() ->> 'ecarts_lecture')::int, (v_av ->> 'ecarts_lecture')::int, 'A1b-21 : la table des écarts n''est pas écrite');
end $$;

-- ------------------------------------------------------------------ A1b-27 (seconde moitié) : après un « Oui » valide, une relecture qui rend « avoir » ne change pas le type de la saisie
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; v_scan uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1450, date '2026-12-07');
  select * into a from pg_temp.arrivee('7121001', 1450, date '2026-12-07', 'FA-1450');
  perform pg_temp.oui(m, a.facture_id);
  v_scan := (select id from public.factures_scans where facture_id = m and source_nom = 'courriel:courrier' order by rang desc limit 1);
  perform pg_temp.lire_scan(v_scan, pg_temp.siren('7121001'), 'FA-1450', 1450, date '2026-12-07', null, 'avoir', null, null, 1, true);
  perform pg_temp.egal((select f.type_document from public.factures f where f.id = m), 'facture', 'A1b-27 : une relecture « avoir » ne change pas le type de la saisie');
  perform pg_temp.egal((select f.montant_ttc from public.factures f where f.id = m), 1450::numeric, 'A1b-27 : le montant (donc le signe) de la saisie ne change pas');
end $$;

-- ------------------------------------------------------------------ A1b-14 (état « juste après un rejeu de 007 »), A1b-24 (retour arrière puis rejeu de 111), A1b-15 d (après 121-revenir, un scan de Courrier entre encore)
-- Les TROIS ÉTATS des droits : (1) 128 posée (tout ce qui précède) ; (2) juste après un rejeu de 007 : les robots retrouvent l'exécution, le refus doit venir des FONCTIONS ; (3) après 128-revenir puis 111 : la voie G est refusée.
reset role;
select pg_temp.devant('espace-a');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record;
begin
  m := pg_temp.saisie(v_four, 1550, date '2026-12-06');
  select * into a from pg_temp.arrivee('7121001', 1550, date '2026-12-06', 'FA-1550');
  perform pg_temp.garder('M_ETATS', m::text); perform pg_temp.garder('A_ETATS', a.facture_id::text); perform pg_temp.garder('SCAN_ETATS', a.scan_id::text);
end $$;
-- État « après 128-revenir puis 111 » (A1b-24) : la voie G est refusée de nouveau, rien n'est retiré
reset role;
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform set_config('app.espace_id', 'espace-a', false);
end $$;
create temp table avant_revenir as select (select count(*) from public.factures_meme_confirmes) as c, (select count(*) from public.factures_saisie_ecarts_gardes) as g, (select count(*) from public.factures_scans) as s;
grant select on avant_revenir to public;
-- 140 redéfinit aussi le cadenas : son retour arrière d'abord (128-revenir s'arrête si 140 est installée) ; 140 est remise à la fin de ce fichier.
-- 151 aussi (140-revenir s'arrête si 151 est installée) : 151 est remise à la fin de ce fichier, après 140.
-- 194 aussi (151-revenir s'arrête si 194 est installée) : remise à la fin de ce fichier.
\ir ../scripts/194-revenir.sql
\ir ../scripts/191-revenir.sql
\ir ../scripts/151-revenir.sql
\ir ../scripts/140-revenir.sql
\ir ../scripts/128-revenir.sql
\ir ../migrations/111_relecture_identite.sql
do $$
declare v_four uuid := (select fournisseur_id from ids_a); m uuid; a record; x record; v_ref text; v_sql text;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.saisie(v_four, 1650, date '2026-12-05');
  select * into a from pg_temp.arrivee('7121001', 1650, date '2026-12-05', 'FA-1650');
  v_ref := m || '/' || a.scan_id;
  v_sql := format('insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur) select ''courriel:courrier'', %L, %L, fichier_path, piece_jointe, ''lecture non branchée'' from public.factures_scans where id = %L', v_ref, m, a.scan_id);
  select * into x from avant_revenir;
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), false, 'A1b-24 : la porte n''exécute plus le « Oui »');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_trancher_ecart_saisie(uuid, text, text)', 'execute'), false, 'A1b-24 : la porte n''exécute plus l''arbitrage');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_saisie_ecarts', 'select'), false, 'A1b-24 : la porte ne lit plus la vue des écarts');
  perform pg_temp.egal(has_column_privilege('porte', 'public.factures_scans', 'facture_id', 'insert'), false, 'A1b-24 : la porte n''écrit plus facture_id');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_meme_confirmes', 'insert'), false, 'A1b-24 : la porte n''écrit plus les confirmations');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.oui(%L, %L)', m, a.facture_id)), 'sqlstate:42501', 'A1b-24 : le « Oui » est refusé (droit retiré)');
  -- la voie G elle-même : refusée par les droits (porte) et par le cadenas de 111 (même la marque posée, même le compte propriétaire)
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.meme_facture_porte', m::text, false);
  set role porte;
  perform pg_temp.egal(pg_temp.detail_de(v_sql), 'sqlstate:42501', 'A1b-24 : la porte ne peut plus écrire le scan de voie G');
  reset role;
  -- le cadenas SEUL (on redonne la colonne à la porte le temps de l'essai) : la marque ne suffit plus
  grant insert (facture_id) on public.factures_scans to porte;
  set role porte;
  perform pg_temp.egal(pg_temp.detail_de(v_sql), 'reflet_robot_seulement', 'A1b-24 : le cadenas de 111 refuse la voie G, marque posée');
  reset role;
  revoke insert (facture_id) on public.factures_scans from porte;
  perform set_config('app.meme_facture_porte', '', false);
  perform pg_temp.egal(strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '128 : début de la branche'), 0, 'A1b-24 : le cadenas redit celui de 111 (plus de branche 128)');
  -- aucune ligne retirée
  perform pg_temp.egal((select count(*) from public.factures_meme_confirmes), x.c, 'A1b-24 : aucune confirmation retirée');
  perform pg_temp.egal((select count(*) from public.factures_saisie_ecarts_gardes), x.g, 'A1b-24 : aucun écart gardé retiré');
  perform pg_temp.egal((select count(*) from public.factures_scans), x.s + 2, 'A1b-24 : aucun scan retiré (les deux de la nouvelle arrivée et de sa lecture seulement)');
end $$;
-- A1b-15 d : après 121-revenir, un scan de Courrier entre encore (la porte garde ses cinq colonnes d'ajout)
\ir ../scripts/189-revenir.sql
\ir ../scripts/121-revenir.sql
do $$
declare a record;
begin
  perform pg_temp.devant('espace-a');
  select * into a from pg_temp.arrivee('7121001', 1700, date '2026-12-04', 'FA-1700', 'facture', null, false);
  perform pg_temp.egal(a.scan_id is not null, true, 'A1b-15 d : après 121-revenir, un scan de Courrier entre encore');
end $$;
-- remise en état pour la suite : 121 puis 128 (et 189)
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/189_facture_main_compte.sql
select pg_temp.devant('espace-a');
select pg_temp.egal(has_function_privilege('porte', 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), true, 'A1b-24 : rejouer 128 rend le « Oui » à la porte');
select pg_temp.egal(strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '128 : début de la branche') > 0, true, 'A1b-24 : rejouer 128 remet la branche du cadenas');

-- État « après 007 »
\ir ../migrations/007_droits_et_registre.sql
do $$
declare r text; v_m uuid := pg_temp.lu('M_ETATS')::uuid; v_a uuid := pg_temp.lu('A_ETATS')::uuid; v text;
begin
  perform pg_temp.devant('espace-a');
  foreach r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_confirmer_meme(uuid, uuid)', 'execute'), true, 'A1b-14 après 007 : ' || r || ' a retrouvé le droit d''exécuter (le refus doit venir de la fonction)');
    execute format('set role %I', r);
    perform set_config('app.par_ou', 'ecran', false);
    v := pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', v_m, v_a));
    perform pg_temp.egal(v in ('voie_refusee', 'acces_refuse'), true, 'A1b-14 après 007 : le « Oui » est refusé par la fonction (' || r || ') : ' || v);
    v := pg_temp.detail_de(format('select public.factures_trancher_ecart_saisie(%L, ''montant_ttc'', ''garder'')', v_m));
    perform pg_temp.egal(v in ('voie_refusee', 'acces_refuse'), true, 'A1b-14 après 007 : l''arbitrage est refusé par la fonction (' || r || ') : ' || v);
    reset role;
  end loop;
  perform pg_temp.egal((select count(*)::int from public.factures_meme_confirmes c where c.manuelle_id = v_m), 0, 'A1b-14 après 007 : aucune confirmation écrite');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_m), 0, 'A1b-14 après 007 : aucun scan joint à la saisie');
end $$;
\ir ../migrations/128_meme_facture_oui.sql
select pg_temp.devant('espace-a');
select pg_temp.egal((pg_temp.oui(pg_temp.lu('M_ETATS')::uuid, pg_temp.lu('A_ETATS')::uuid) ->> 'ok')::boolean, true, 'A1b-14 : rejouer 128 après 007 rend le « Oui » à la porte');
-- Remise en état pour la suite : 140 (retirée plus haut avant 128-revenir).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/194_joindre_pdf_facture_main.sql
