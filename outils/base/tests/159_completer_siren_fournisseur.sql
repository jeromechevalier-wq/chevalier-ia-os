-- Tests 159 : COMPLÉTER LE SIREN D'UNE FICHE FOURNISSEUR (migration 159, PR AG1b). Données INVENTÉES seulement (espaces espace-a et espace-b, « Fournisseur A », SIREN fabriqués par
-- le code, adresses en exemple.test, 100 €). Chaque message commence par le numéro du critère (SV-1 à SV-9) ou par « R » (rejeu, retour arrière, aucune donnée touchée), « V » (vues, IBAN).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- R1 (début) : la migration se rejoue, après 007 qui redonne des droits à d'autres rôles (159 doit les reprendre). Aucune fiche n'est touchée.
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table photo_159 as select count(*) as nb, count(siren) as avec, md5(coalesce(string_agg(id::text || coalesce(siren, '-'), ',' order by id), '')) as emp from public.fournisseurs;
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/159_completer_siren_fournisseur.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p159 (nom text primary key, id uuid);
grant select, insert, update on p159 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p159 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p159 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
-- s(n) : le n-ième SIREN fabriqué de ce fichier.
create or replace function pg_temp.s(p_n int) returns text language sql as $$ select pg_temp.siren('71590' || lpad(p_n::text, 2, '0')) $$;
-- fiche(nom) : une fiche SANS SIREN et son agence sans SIRET, par le chemin normal (005).
create or replace function pg_temp.fiche(p_nom text) returns uuid language plpgsql as $$
declare x record;
begin
  select y.* into x from public.creer_agence_et_fournisseur(null, null, 'Fournisseur ' || p_nom, 'Agence ' || p_nom, 'Ville ' || p_nom, current_setting('app.utilisateur')) y;
  perform pg_temp.garder('agence ' || p_nom, x.agence_id);
  return pg_temp.garder(p_nom, x.entreprise_id);
end $$;
create or replace function pg_temp.siren_fiche(p_nom text) returns text language sql as $$ select coalesce(f.siren, '-') from public.fournisseurs f where f.id = pg_temp.id(p_nom) $$;
create or replace function pg_temp.nb_journal(p_nom text) returns int language sql as $$
  select count(*)::int from public.journal_modifications j where j.table_nom = 'fournisseurs' and j.enregistrement_id = pg_temp.id(p_nom) and j.action = 'modification' and j.apres ? 'siren'
$$;
-- geste(nom, siren) : la fonction ; rend « siren|existait », ou le code du refus.
create or replace function pg_temp.geste(p_id uuid, p_siren text, p_qui text default 'alice@exemple.test') returns text language plpgsql as $$
declare r record; v_d text;
begin
  begin
    select * into r from public.completer_siren_fournisseur(p_id, p_siren, p_qui);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate || ' ' || sqlerrm);
  end;
  return r.siren || '|' || r.existait;
end $$;
-- fa(nom, SIREN lu) : une facture de 100 € « à traiter » lue par le robot.
create or replace function pg_temp.fa(p_nom text, p_siren text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 3, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ R1 et SV-7 : rien de touché, droits
do $$
declare r text;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal((select nb || '|' || avec || '|' || emp from photo_159),
    (select count(*) || '|' || count(siren) || '|' || md5(coalesce(string_agg(id::text || coalesce(siren, '-'), ',' order by id), '')) from public.fournisseurs), 'R1 : la migration ne touche aucune fiche');
  perform pg_temp.egal(has_function_privilege('porte', 'public.completer_siren_fournisseur(uuid, text, text, uuid)', 'execute'), true, 'SV-7 : la porte exécute');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.completer_siren_fournisseur(uuid, text, text, uuid)', 'execute'), false, 'SV-7 : jamais ' || r || ' (après un rejeu de 007)');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.completer_siren_fournisseur(uuid, text, text, uuid)'::regprocedure and a.grantee = 0), 0, 'SV-7 : jamais public');
end $$;

set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ SV-1, SV-2, SV-3 et SV-9 : remplir une fois
do $$
declare v_f uuid; v_autre uuid; v_reliee uuid; v_ib text := 'FR7619901000010000000000113';
        v_td int; v_ident text; v_toutes int;
begin
  perform pg_temp.fiche('A');
  perform pg_temp.egal(pg_temp.siren_fiche('A'), '-', 'SV-1 : la fiche part sans SIREN');
  v_f := pg_temp.fa('F1', pg_temp.s(1));                  -- n'a que le SIREN lu
  v_reliee := pg_temp.fa('F2', pg_temp.s(1));             -- reliée à la fiche par son agence, même SIREN lu
  v_autre := pg_temp.fa('F3', pg_temp.s(2));              -- reliée par son agence, UN AUTRE SIREN lu
  perform public.decider_facture(v_reliee, 'accepter', pg_temp.id('agence A'), null, null, null, 'alice@exemple.test');
  perform public.decider_facture(v_autre, 'accepter', pg_temp.id('agence A'), null, null, null, 'alice@exemple.test');
  perform pg_temp.egal(public.fournisseur_facture_ia(v_f) is null, true, 'SV-9 : avant, la facture n''a pas de fiche');
  perform pg_temp.egal(public.fournisseur_facture_ia(v_reliee), pg_temp.id('A'), 'V1 : la facture acceptée est reliée par son agence');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', pg_temp.id('A'), v_ib, 'alice@exemple.test'), 'fournisseur_sans_siren');
  select count(*) into v_td from public.v_td_fournisseurs_factures v where v.facture_id in (v_f, v_reliee, v_autre);
  select string_agg(to_jsonb(i)::text, ',' order by i.id) into v_ident from public.factures_identite i where i.id in (v_f, v_reliee, v_autre);
  select coalesce(max(d.ordre_test), 0) into v_toutes from (select count(*)::int as ordre_test from public.factures_controles_a_refaire where portee = 'toutes' and raison = 'fournisseur') d;

  perform pg_temp.egal(pg_temp.geste(pg_temp.id('A'), pg_temp.s(1)), pg_temp.s(1) || '|false', 'SV-1 : le SIREN est écrit');
  perform pg_temp.egal(pg_temp.siren_fiche('A'), pg_temp.s(1), 'SV-1 : la fiche porte le SIREN');
  perform pg_temp.egal(pg_temp.nb_journal('A'), 1, 'SV-1 : une ligne de journal');
  perform pg_temp.egal((select coalesce(j.avant ->> 'siren', 'vide') || '|' || (j.apres ->> 'siren') from public.journal_modifications j
                         where j.table_nom = 'fournisseurs' and j.enregistrement_id = pg_temp.id('A') and j.apres ? 'siren' and j.action = 'modification'), 'vide|' || pg_temp.s(1), 'SV-1 : avant vide, après');

  perform pg_temp.egal(public.fournisseur_facture_ia(v_f), pg_temp.id('A'), 'SV-9 : la facture qui n''avait que ce SIREN lu est rattachée à la fiche');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire where portee = 'toutes' and raison = 'fournisseur') > v_toutes, true, 'SV-9 : une demande de recalcul des contrôles (portée toutes) existe');
  perform pg_temp.egal(public.fournisseur_facture_ia(v_autre), pg_temp.id('A'), 'V2 : une facture reliée dont le SIREN lu est un autre reste à la fiche');
  perform pg_temp.egal((select string_agg(to_jsonb(i)::text, ',' order by i.id) from public.factures_identite i where i.id in (v_f, v_reliee, v_autre)), v_ident, 'V2 : aucune facture n''est réécrite');
  perform pg_temp.egal((select count(*)::int from public.v_td_fournisseurs_factures v where v.facture_id in (v_f, v_reliee, v_autre)), v_td, 'V3 : ni doublon ni ligne en moins (factures des fournisseurs)');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures v where v.facture_id in (v_f, v_reliee, v_autre)), 3, 'V3 : une ligne par facture (tableau de bord)');
  perform pg_temp.egal((select count(*)::int from public.v_td_fournisseurs_fiches v where v.fournisseur_id = pg_temp.id('A')), 1, 'V3 : une seule fiche');
  perform pg_temp.egal((select etat from public.saisir_iban(pg_temp.id('A'), v_ib, 'alice@exemple.test')) is not null, true, 'V4 : les fonctions d''IBAN acceptent la fiche ensuite');

  perform pg_temp.egal(pg_temp.geste(pg_temp.id('A'), pg_temp.s(1)), pg_temp.s(1) || '|true', 'SV-2 : le même appel une 2e fois : existait');
  perform pg_temp.egal(pg_temp.nb_journal('A'), 1, 'SV-2 : aucun journal de plus');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('A'), pg_temp.s(2)), 'cle_metier_figee', 'SV-3 : un autre SIREN est refusé');
  perform pg_temp.egal(pg_temp.siren_fiche('A') || '|' || pg_temp.nb_journal('A'), pg_temp.s(1) || '|1', 'SV-3 : rien d''écrit');
end $$;

-- ------------------------------------------------------------------ SV-4, SV-5, SV-6 : les refus
do $$
declare v_n int; v_faux text; v_b uuid;
begin
  perform pg_temp.fiche('B');
  select count(*) into v_n from public.fournisseurs;
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), pg_temp.s(1)), 'siren_deja_pris', 'SV-4 : le SIREN d''une autre fiche est refusé');
  perform pg_temp.egal(pg_temp.siren_fiche('B') || '|' || pg_temp.nb_journal('B') || '|' || (select count(*) from public.fournisseurs), '-|0|' || v_n, 'SV-4 : rien d''écrit, aucune fiche créée');
  v_faux := left(pg_temp.s(3), 8) || ((right(pg_temp.s(3), 1)::int + 1) % 10);
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), left(pg_temp.s(3), 8)), 'siren_invalide', 'SV-5 : 8 chiffres');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), pg_temp.s(3) || '0'), 'siren_invalide', 'SV-5 : 10 chiffres');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), left(pg_temp.s(3), 8) || 'A'), 'siren_invalide', 'SV-5 : une lettre');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), left(pg_temp.s(3), 3) || '.' || substr(pg_temp.s(3), 4)), 'siren_invalide', 'SV-5 : un point n''est pas retiré en silence');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), v_faux), 'siren_invalide', 'SV-5 : clé fausse');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), ''), 'siren_invalide', 'SV-5 : vide');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), null), 'siren_invalide', 'SV-5 : nul');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('B'), pg_temp.s(3), '  '), 'qui_obligatoire', 'SV-5 : sans personne');
  perform pg_temp.egal(pg_temp.geste(gen_random_uuid(), pg_temp.s(3)), 'fournisseur_introuvable', 'SV-6 : fiche inconnue');
  v_b := pg_temp.id('B');
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal(pg_temp.geste(v_b, pg_temp.s(3), 'bob@exemple.test'), 'fournisseur_introuvable', 'SV-6 : fiche d''un autre espace');
  perform pg_temp.fiche('A espace-b');
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('A espace-b'), pg_temp.s(1), 'bob@exemple.test'), pg_temp.s(1) || '|false', 'SV-4 : le même SIREN dans un AUTRE espace ne gêne pas');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.siren_fiche('B'), '-', 'SV-5 et SV-6 : la fiche est toujours sans SIREN');
  perform pg_temp.egal(pg_temp.geste(v_b, ' ' || left(pg_temp.s(3), 3) || ' ' || substr(pg_temp.s(3), 4, 3) || ' ' || right(pg_temp.s(3), 3) || ' '), pg_temp.s(3) || '|false', 'SV-5 : les espaces sont acceptés');
end $$;

-- ------------------------------------------------------------------ siret_agence_different : un état que la base refuse d'habitude (gardes coupées un instant par le compte des tests)
select pg_temp.fiche('C');
reset role;
begin;
alter table public.etablissements_fournisseur disable trigger user;
update public.etablissements_fournisseur set siret = pg_temp.s(4) || '00012' where id = pg_temp.id('agence C');
alter table public.etablissements_fournisseur enable trigger user;
set local role porte;
select pg_temp.egal(pg_temp.geste(pg_temp.id('C'), pg_temp.s(5)), 'siret_agence_different', 'SV-3 bis : une agence au SIRET d''un autre SIREN : refus avec son code');
select pg_temp.egal(pg_temp.siren_fiche('C'), '-', 'SV-3 bis : rien d''écrit');
rollback;

-- ------------------------------------------------------------------ SV-8 : deux appels en même temps
-- Les verrous sont pris et tenus (vaut dans tous les modes de tester.js).
set role porte;
select pg_temp.fiche('D');
select pg_temp.fiche('E');
begin;
do $$
declare k bigint; c text;
begin
  perform pg_temp.egal(pg_temp.geste(pg_temp.id('C'), pg_temp.s(6)), pg_temp.s(6) || '|false', 'SV-8 : premier appel');
  foreach c in array array['fournisseur:espace-a:' || pg_temp.s(6), 'fournisseur:espace-a:id:' || pg_temp.id('C')] loop
    k := hashtextextended(c, 0);
    perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()
                            and classid::bigint = ((k >> 32) & 4294967295) and objid::bigint = (k & 4294967295)), 1, 'SV-8 : verrou tenu ' || left(c, 24));
  end loop;
end $$;
commit;
-- Deux connexions pour de vrai (extension dblink, seulement si le compte des tests peut l'installer : pas en mode « comme Cloud SQL »).
reset role;
create temp table deux159 (possible boolean, pid_c2 int);
grant select, update on deux159 to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux159 values (true);
  exception when others then
    insert into deux159 values (false);
    raise notice 'SV-8 (deux connexions) sauté : dblink ne peut pas s''installer ici (%), les verrous tenus prouvent la clé', sqlerrm;
  end;
end $$;
do $$ begin
  if (select possible from deux159) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''alice@exemple.test''');
    perform essai_dblink.dblink_exec('c2', 'set app.par_ou = ''ecran''');
    perform essai_dblink.dblink_exec('c2', 'set role porte');
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux159 set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
create or replace function pg_temp.c2_attend_verrou() returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux159); i int;
begin
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and locktype = 'advisory' and not granted) then return true; end if;
    if essai_dblink.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;
begin;
do $$
declare v_attend boolean;
begin
  if not (select possible from deux159) then return; end if;
  set local role porte;
  perform public.completer_siren_fournisseur(pg_temp.id('D'), pg_temp.s(7), 'alice@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('select siren from public.completer_siren_fournisseur(%L, %L, %L)', pg_temp.id('E'), pg_temp.s(7), 'alice@exemple.test'));
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'SV-8 : le 2e appel pour le même SIREN ATTEND le 1er');
end $$;
commit;
do $$
declare v_n int;
begin
  if not (select possible from deux159) then return; end if;
  select count(*)::int into v_n from essai_dblink.dblink_get_result('c2', false) as t(siren text);
  perform pg_temp.egal(strpos(coalesce(essai_dblink.dblink_error_message('c2'), ''), 'siren_deja_pris') > 0, true, 'SV-8 : puis il reçoit siren_deja_pris (pas une erreur brute d''index)');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.siren_fiche('D') || '|' || pg_temp.siren_fiche('E'), pg_temp.s(7) || '|-', 'SV-8 : un seul des deux a réussi');
end $$;

-- ------------------------------------------------------------------ R : comptages, retour arrière réel (les SIREN remplis restent), réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/159-comptage.sql
\ir ../scripts/159-revenir.sql
\ir ../scripts/159-revenir.sql
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regprocedure('public.completer_siren_fournisseur(uuid, text, text, uuid)') is null, true, 'R2 : la fonction est retirée (deux fois sans erreur)');
  perform pg_temp.egal(pg_temp.siren_fiche('A'), pg_temp.s(1), 'R2 : un SIREN déjà rempli reste');
end $$;
\ir ../migrations/159_completer_siren_fournisseur.sql
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(has_function_privilege('porte', 'public.completer_siren_fournisseur(uuid, text, text, uuid)', 'execute'), true, 'R3 : réinstallée, avec ses droits');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.completer_siren_fournisseur(uuid, text, text, uuid)', 'execute'), false, 'R3 : toujours pas n8n');
end $$;
