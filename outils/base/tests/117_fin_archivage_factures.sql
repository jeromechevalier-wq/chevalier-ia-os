-- 117 : fin de l'archivage des factures (décision de Jérôme du 18/12/2026). Données INVENTÉES (espaces espace-a et espace-b, e-mails @exemple.test).
-- Le test remet d'abord l'ancien archivage (scripts/117-revenir.sql), archive des factures dans les DEUX espaces, puis rejoue 117 :
--   117-1 : toutes les factures archivées sont désarchivées, sans changer leur statut ; une ligne de journal « desarchiver » par facture ;
--   117-2 : les fonctions archiver_facture et desarchiver_facture n'existent plus ; les colonnes restent ;
--   117-3 : plus aucune écriture de archive_le / archive_par (vue, table, propriétaire) : refus archivage_supprime ; les autres colonnes s'écrivent ;
--   117-4 : rejouable (rien n'écrit au second passage) ; le mode d'emploi dit « non » ;
--   117-5 : le retour arrière remet les deux fonctions, retire le déclencheur, ne ré-archive rien ; rejouer 117 remet tout.
set lock_timeout = '20s';
set statement_timeout = '120s';
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'FINAA', '7500001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'FINAB', '7500002');
create temp table c117 (nom text primary key, n bigint, t text);
grant select, insert, update on ids_a, ids_b, c117 to public;
reset role;

\ir ../scripts/117-revenir.sql

select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare e text; v_a uuid; v_r uuid;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, case e when 'espace-a' then 'alice-finaa@exemple.test' else 'alice-finab@exemple.test' end);
    v_a := case e when 'espace-a' then (select facture_id from ids_a) else (select facture_id from ids_b) end;
    v_r := case e when 'espace-a' then (select facture_refusee_id from ids_a) else (select facture_refusee_id from ids_b) end;
    perform public.archiver_facture(v_a, 'alice@exemple.test');
    perform public.archiver_facture(v_r, 'alice@exemple.test');
    perform pg_temp.egal((select count(*)::int from public.factures where archivee_le is not null), 2, '117-0 : deux factures archivées dans ' || e);
    insert into c117 values ('statuts-' || e, null, (select string_agg(statut::text, ',' order by id) from public.factures));
    insert into c117 values ('total-' || e, (select count(*) from public.factures), null);
  end loop;
end $$;
reset role;

\ir ../migrations/117_fin_archivage_factures.sql
select set_config('app.par_ou', 'ecran', false);

set role porte;
do $$
declare e text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, case e when 'espace-a' then 'alice-finaa@exemple.test' else 'alice-finab@exemple.test' end);
    perform pg_temp.egal((select count(*)::int from public.factures where archivee_le is not null or archivee_par is not null), 0, '117-1 : plus aucune facture archivée dans ' || e);
    perform pg_temp.egal((select count(*) from public.factures), (select n from c117 where nom = 'total-' || e), '117-1 : le nombre de factures ne change pas dans ' || e);
    perform pg_temp.egal((select string_agg(statut::text, ',' order by id) from public.factures), (select t from c117 where nom = 'statuts-' || e), '117-1 : les statuts ne changent pas dans ' || e);
    perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and action = 'desarchiver' and qui = 'migration'
                           and apres ->> 'par_ou' = 'migration' and apres ->> 'motif' = 'fin de l''archivage 18/12/2026' and avant ? 'archivee_le' and avant ? 'archivee_par'), 2,
                         '117-1 : une ligne de journal « desarchiver » par facture dans ' || e);
  end loop;
end $$;

do $$
begin
  perform pg_temp.egal(to_regprocedure('public.archiver_facture(uuid,text,uuid)') is null, true, '117-2 : archiver_facture n''existe plus');
  perform pg_temp.egal(to_regprocedure('public.desarchiver_facture(uuid,text,uuid)') is null, true, '117-2 : desarchiver_facture n''existe plus');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'factures' and column_name in ('archivee_le', 'archivee_par')), 2, '117-2 : les colonnes de la vue restent');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'factures_identite' and column_name in ('archive_le', 'archive_par')), 2, '117-2 : les colonnes de la table restent');
end $$;

do $$
declare v_g uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice-finaa@exemple.test');
  v_g := (select facture_refusee_id from ids_a);
  perform pg_temp.doit_echouer(format('update public.factures set archivee_le = now(), archivee_par = %L where id = %L', 'alice@exemple.test', v_g), 'archivage_supprime');
  perform pg_temp.doit_echouer(format('update public.factures_identite set archive_le = now() where id = %L', v_g), 'archivage_supprime');
  perform pg_temp.doit_echouer(format('update public.factures_identite set archive_par = %L where id = %L', 'alice@exemple.test', v_g), 'archivage_supprime');
  perform pg_temp.egal((select count(*)::int from public.factures where archivee_le is not null), 0, '117-3 : rien n''a été archivé par les tentatives');
  perform public.marquer_test_facture(v_g, true, 'alice@exemple.test');
  perform pg_temp.egal((select test from public.factures_identite where id = v_g), true, '117-3 : les autres colonnes s''écrivent (marquer « test »)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice-finaa@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer(format('update public.factures_identite set archive_le = now() where id = %L', (select facture_refusee_id from ids_a)), 'archivage_supprime');
end $$;

select count(*) as journal_a from public.journal_modifications where table_nom = 'factures' and action = 'desarchiver' \gset
select pg_temp.entrer('espace-b', 'alice-finab@exemple.test');
select count(*) as journal_b from public.journal_modifications where table_nom = 'factures' and action = 'desarchiver' \gset
\ir ../migrations/117_fin_archivage_factures.sql
select set_config('app.par_ou', 'ecran', false);
select pg_temp.entrer('espace-a', 'alice-finaa@exemple.test');
select pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and action = 'desarchiver'), :journal_a, '117-4 : un second passage n''écrit rien (espace A)');
select pg_temp.entrer('espace-b', 'alice-finab@exemple.test');
select pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and action = 'desarchiver'), :journal_b, '117-4 : un second passage n''écrit rien (espace B)');
-- Le mode d'emploi se lit dans l'espace modèle (sécurité par ligne forcée en « --comme-cloudsql ») ; l'espace courant est remis ensuite.
create or replace function pg_temp.mode_archive_le() returns text language plpgsql as $f$
declare v_avant text := current_setting('app.espace_id', true); v_r text;
begin
  perform set_config('app.espace_id', public.espace_modele(), false);
  select modifiable into v_r from public.mode_emploi_champs where objet = 'factures_identite' and champ = 'archive_le' limit 1;
  perform set_config('app.espace_id', v_avant, false);
  return v_r;
end $f$;
select pg_temp.egal(pg_temp.mode_archive_le(), 'non', '117-4 : le mode d''emploi dit « non »');

\ir ../scripts/117-revenir.sql
select pg_temp.entrer('espace-a', 'alice-finaa@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.archiver_facture(uuid,text,uuid)') is not null and to_regprocedure('public.desarchiver_facture(uuid,text,uuid)') is not null, true, '117-5 : les deux fonctions sont revenues');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'aa_fin_archivage' and not tgisinternal), 0, '117-5 : le déclencheur est retiré');
  perform pg_temp.egal((select count(*)::int from public.factures where archivee_le is not null), 0, '117-5 : le retour arrière ne ré-archive rien');
  perform pg_temp.egal(pg_temp.mode_archive_le(), 'apres_decision', '117-5 : le mode d''emploi de 013 est revenu');
end $$;
\ir ../migrations/117_fin_archivage_factures.sql
select set_config('app.par_ou', 'ecran', false);
select pg_temp.entrer('espace-a', 'alice-finaa@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.archiver_facture(uuid,text,uuid)') is null, true, '117-5 : 117 rejouée retire de nouveau les fonctions');
  perform pg_temp.doit_echouer(format('update public.factures_identite set archive_le = now() where id = %L', (select facture_refusee_id from ids_a)), 'archivage_supprime');
end $$;
