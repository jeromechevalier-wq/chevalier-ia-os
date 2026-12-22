-- 142 : ACQUITTER UN POINT DES CONTRÔLES D'UNE FACTURE (migration 142, PR « Acquitter 1 : base et porte »). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- « Fournisseur MARQA », adresses en exemple.test). Chaque message commence par le numéro du critère du brief (AB-1 à AB-9).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- AB-9 (début) : la migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/142_points_acquittes.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
-- devant(espace, voie) : la personne de l'espace, la voie donnée (comme la porte les pose).
create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' else 'alice-marqb@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
-- acq(...) / ann(...) : l'appel fait SOUS LE RÔLE DE LA PORTE (comme en production : les fonctions ne sont pas « security definer »), puis retour au rôle d'avant.
create or replace function pg_temp.acq(p_f uuid, p_controle text, p_etat text, p_constat text, p_autre uuid default null, p_raison text default null) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r jsonb;
begin
  set role porte;
  begin v_r := public.factures_acquitter_point(p_f, p_controle, p_etat, p_constat, p_autre, p_raison); exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_r;
end $$;
create or replace function pg_temp.ann(p_f uuid, p_controle text) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r jsonb;
begin
  set role porte;
  begin v_r := public.factures_annuler_acquittement(p_f, p_controle); exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_r;
end $$;
-- nombre(requête) : un comptage lu SOUS LE RÔLE DE LA PORTE (sécurité par ligne de l'espace posé).
create or replace function pg_temp.nombre(p_sql text) returns integer language plpgsql as $$
declare v_role text := current_user; v_n integer;
begin
  set role porte;
  begin execute p_sql into v_n; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v_n;
end $$;
-- refus(requête) : le code « detail » du refus (ou « ok »), la requête jouée sous le rôle de la porte.
create or replace function pg_temp.refus(p_sql text) returns text language plpgsql as $$
declare v_role text := current_user; v_d text; v_etat text;
begin
  set role porte;
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail, v_etat = returned_sqlstate;
    execute format('set role %I', v_role);
    return coalesce(nullif(v_d, ''), 'sqlstate:' || v_etat);
  end;
  execute format('set role %I', v_role);
  return 'ok';
end $$;
-- demandes(facture) : les demandes « point_acquitte » de la file de 138 pour cette facture (espace posé ; lues par le compte d'administration).
create or replace function pg_temp.demandes(p_f uuid) returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where facture_id = p_f and raison = 'point_acquitte' $$;
create temp table p142 (nom text primary key, id uuid);
grant select, insert, update on p142 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p142 where nom = p $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : deux espaces peuplés (F-1 acceptée, F-2 rejetée dans chacun)
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7142001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7142002');
grant select on ids_a, ids_b to public;
reset role;
insert into p142 select 'fa', facture_id from ids_a;
insert into p142 select 'fa_rejetee', facture_refusee_id from ids_a;
insert into p142 select 'fb', facture_id from ids_b;
-- Une seconde facture de l'espace A (à valider, arrivée par n8n) : l'« autre facture » d'un doublon.
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
with x as (
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'F-100', date '2032-03-01', 100, 20, 120, '{}'::jsonb) returning id)
insert into p142 select 'fa2', id from x;
reset role;

-- ------------------------------------------------------------------ Cas vide : la table est vide, les deux vues rendent zéro ligne
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_factures_points_acquittes'), 0, 'cas vide : aucune ligne en vigueur');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_factures_points_acquittes_journal'), 0, 'cas vide : journal vide');
end $$;

-- ------------------------------------------------------------------ AB-1 : un « acquitter » écrit une ligne ; qui, quand, par où posés par la base
select pg_temp.devant('espace-a');
do $$
declare v jsonb; v_l record; v_avant int := pg_temp.demandes(pg_temp.id('fa'));
begin
  v := pg_temp.acq(pg_temp.id('fa'), 'lignes', 'alerte', 'Somme des lignes ≠ total HT (écart 2,00 €)', null, 'Vu avec le fournisseur');
  perform pg_temp.egal(v ->> 'deja_acquitte', 'false', 'AB-1 : écrit (pas déjà acquitté)');
  select a.* into v_l from public.factures_points_acquittes a where a.id = (v ->> 'id')::uuid;
  perform pg_temp.egal(v_l.cree_par, 'alice-marqa@exemple.test', 'AB-1 : cree_par = la personne de la requête');
  perform pg_temp.egal(v_l.par_ou, 'ecran', 'AB-1 : par_ou = la voie de la requête');
  perform pg_temp.egal(v_l.cree_le > now() - interval '1 minute', true, 'AB-1 : cree_le posé par la base');
  perform pg_temp.egal(v_l.geste, 'acquitter', 'AB-1 : geste');
  perform pg_temp.egal(v_l.raison, 'Vu avec le fournisseur', 'AB-1 : raison gardée');
  perform pg_temp.egal(v_l.espace_id, 'espace-a', 'AB-1 : espace de la requête');
  -- AB-7 : le geste ajoute une demande « point_acquitte » dans la file de 138, dans la même transaction.
  perform pg_temp.egal(pg_temp.demandes(pg_temp.id('fa')), v_avant + 1, 'AB-7 : une demande point_acquitte de plus dans la file de 138');
end $$;
-- AB-1 : même si la ligne d'essai donne qui, quand et par où (marque de la fonction posée à la main, rôle de la porte), la base les remplace par ceux de la requête. Annulé ensuite.
do $$
declare v_l record;
begin
  begin
    set local role porte;
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, cree_par, cree_le, par_ou)
    values (pg_temp.id('fa'), 'totaux', 'acquitter', 'alerte', 'Essai remplacé', 'autre@exemple.test', now() - interval '10 days', 'n8n')
    returning cree_par, cree_le, par_ou into v_l;
    perform pg_temp.egal(v_l.cree_par, 'alice-marqa@exemple.test', 'AB-1 : cree_par donné par l''appelant remplacé par la base');
    perform pg_temp.egal(v_l.par_ou, 'ecran', 'AB-1 : par_ou donné par l''appelant remplacé par la base');
    perform pg_temp.egal(v_l.cree_le > now() - interval '1 minute', true, 'AB-1 : cree_le donné par l''appelant remplacé par la base');
    raise exception 'annuler' using errcode = 'P0001', detail = 'essai_annule';
  exception when others then
    if coalesce((select 1 where sqlerrm = 'annuler'), 0) <> 1 then raise; end if;
  end;
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.factures_points_acquittes where constat = ''Essai remplacé'''), 0, 'AB-1 : l''essai est bien annulé');
end $$;

-- ------------------------------------------------------------------ AB-2 : le même geste deux fois : rien d'écrit ; une raison différente : une ligne de plus
do $$
declare v jsonb; v_n int := pg_temp.nombre('select count(*)::int from public.factures_points_acquittes'); v_d int := pg_temp.demandes(pg_temp.id('fa'));
begin
  v := pg_temp.acq(pg_temp.id('fa'), 'lignes', 'alerte', 'Somme des lignes ≠ total HT (écart 2,00 €)', null, 'Vu avec le fournisseur');
  perform pg_temp.egal(v ->> 'deja_acquitte', 'true', 'AB-2 : même constat, même raison : déjà acquitté');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.factures_points_acquittes'), v_n, 'AB-2 : rien d''écrit');
  perform pg_temp.egal(pg_temp.demandes(pg_temp.id('fa')), v_d, 'AB-2 : aucune demande de plus dans la file');
  v := pg_temp.acq(pg_temp.id('fa'), 'lignes', 'alerte', 'Somme des lignes ≠ total HT (écart 2,00 €)', null, 'Avoir de 2 € attendu');
  perform pg_temp.egal(v ->> 'deja_acquitte', 'false', 'AB-2 : une raison différente : un nouveau geste');
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.factures_points_acquittes'), v_n + 1, 'AB-2 : une ligne de plus');
  -- Une raison vide vaut « pas de raison » (une ligne de plus : la raison change).
  v := pg_temp.acq(pg_temp.id('fa'), 'lignes', 'alerte', 'Somme des lignes ≠ total HT (écart 2,00 €)', null, '');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.factures_points_acquittes where id = %L and raison is null', v ->> 'id')), 1, 'AB-2 : raison vide = pas de raison');
  -- « L'alerte revient » : le même point avec un AUTRE constat est un nouveau geste (l'ancien acquittement ne vaut plus pour ce constat).
  v := pg_temp.acq(pg_temp.id('fa'), 'lignes', 'alerte', 'Somme des lignes ≠ total HT (écart 3,00 €)', null, null);
  perform pg_temp.egal(v ->> 'deja_acquitte', 'false', 'AB-2 : un autre constat : un nouveau geste');
end $$;

-- ------------------------------------------------------------------ AB-3 : annuler recopie le constat ; sans acquittement en vigueur : rien_a_annuler
do $$
declare v jsonb; v_l record;
begin
  v := pg_temp.ann(pg_temp.id('fa'), 'lignes');
  select a.* into v_l from public.factures_points_acquittes a where a.id = (v ->> 'id')::uuid;
  perform pg_temp.egal(v_l.geste, 'annuler', 'AB-3 : une ligne « annuler »');
  perform pg_temp.egal(v_l.constat, 'Somme des lignes ≠ total HT (écart 3,00 €)', 'AB-3 : le constat rallumé est recopié');
  perform pg_temp.egal(v_l.etat_constate, 'alerte', 'AB-3 : l''état est recopié');
  perform pg_temp.egal(v_l.raison, null::text, 'AB-3 : jamais de raison sur un « annuler »');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''lignes'')', pg_temp.id('fa'))), 'rien_a_annuler', 'AB-3 : deux fois : rien à annuler');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''iban'')', pg_temp.id('fa'))), 'rien_a_annuler', 'AB-3 : jamais acquitté : rien à annuler');
end $$;

-- ------------------------------------------------------------------ AB-4 : chaque refus
do $$
declare f text := pg_temp.id('fa')::text; r text := pg_temp.id('fa_rejetee')::text; f2 text := pg_temp.id('fa2')::text;
  appel text := 'select public.factures_acquitter_point(%L, %L, %L, %L, %L, %L)';
begin
  perform pg_temp.egal(pg_temp.refus(format(appel, gen_random_uuid(), 'totaux', 'alerte', 'HT, TVA ou TTC non lu', null, null)), 'facture_introuvable', 'AB-4 : facture inconnue');
  perform pg_temp.egal(pg_temp.refus(format(appel, (select facture_id from ids_b), 'totaux', 'alerte', 'HT, TVA ou TTC non lu', null, null)), 'facture_introuvable', 'AB-4 : facture d''un autre espace : introuvable');
  perform pg_temp.egal(pg_temp.refus(format(appel, r, 'totaux', 'alerte', 'HT, TVA ou TTC non lu', null, null)), 'facture_rejetee', 'AB-4 : facture rejetée');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''totaux'')', r)), 'facture_rejetee', 'AB-4 : annuler sur une facture rejetée');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'montant', 'alerte', 'HT, TVA ou TTC non lu', null, null)), 'controle_invalide', 'AB-4 : contrôle hors liste');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, null, 'alerte', 'HT, TVA ou TTC non lu', null, null)), 'controle_invalide', 'AB-4 : contrôle vide');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''montant'')', f)), 'controle_invalide', 'AB-4 : annuler un contrôle hors liste');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'ok', 'Tout va bien', null, null)), 'etat_invalide', 'AB-4 : un point vert ne s''acquitte pas');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'indisponible', 'Contrôle non fait : recharge la page', null, null)), 'etat_invalide', 'AB-4 : indisponible refusé hors de « document »');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'document', 'indisponible', 'Ce document ne semble pas être une facture', null, null)), 'ok', 'AB-4 : indisponible permis pour « document »');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', '', null, null)), 'constat_invalide', 'AB-4 : constat vide');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', null, null, null)), 'constat_invalide', 'AB-4 : constat absent');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', repeat('a', 701), null, null)), 'constat_invalide', 'AB-4 : constat de 701 caractères');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', repeat('a', 700), null, null)), 'ok', 'AB-4 : constat de 700 caractères permis');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', ' HT non lu', null, null)), 'constat_invalide', 'AB-4 : constat pas mis au propre (bord)');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', 'HT  non lu', null, null)), 'constat_invalide', 'AB-4 : constat pas mis au propre (deux espaces)');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'totaux', 'alerte', 'HT' || chr(10) || 'non lu', null, null)), 'constat_invalide', 'AB-4 : constat avec un retour à la ligne');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'doublon', 'anomalie', 'N° F-1 déjà accepté', f, null)), 'constat_invalide', 'AB-4 : l''autre facture est la facture elle-même');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'doublon', 'anomalie', 'N° F-1 déjà accepté', gen_random_uuid(), null)), 'constat_invalide', 'AB-4 : l''autre facture est inconnue');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'doublon', 'anomalie', 'N° F-1 déjà accepté', (select facture_id from ids_b), null)), 'constat_invalide', 'AB-4 : l''autre facture est d''un autre espace');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'doublon', 'anomalie', 'N° F-1 déjà accepté', f2, null)), 'ok', 'AB-4 : doublon avec son autre facture');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'iban', 'alerte', 'IBAN différent', null, repeat('r', 101))), 'raison_trop_longue', 'AB-4 : raison de 101 caractères');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'iban', 'alerte', 'IBAN différent', null, repeat('r', 100))), 'ok', 'AB-4 : raison de 100 caractères permise');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'iban', 'alerte', 'IBAN différent', null, 'Appel  au fournisseur')), 'raison_invalide', 'AB-4 : raison pas mise au propre');
  perform pg_temp.egal(pg_temp.refus(format(appel, f, 'iban', 'alerte', 'IBAN différent', null, 'Appel' || chr(1))), 'raison_invalide', 'AB-4 : raison avec un caractère de contrôle');
end $$;
-- Voie et personne.
select pg_temp.devant('espace-a', 'n8n');
do $$ begin
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_acquitter_point(%L, ''totaux'', ''alerte'', ''HT, TVA ou TTC non lu'')', pg_temp.id('fa'))), 'voie_refusee', 'AB-4 : voie n8n refusée');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''doublon'')', pg_temp.id('fa'))), 'voie_refusee', 'AB-4 : annuler par n8n refusé');
end $$;
select pg_temp.devant('espace-a', 'robot:routine');
do $$ begin
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_acquitter_point(%L, ''totaux'', ''alerte'', ''HT, TVA ou TTC non lu'')', pg_temp.id('fa'))), 'voie_refusee', 'AB-4 : voie de la routine refusée');
end $$;
select pg_temp.devant('espace-a', '');
do $$ begin
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_acquitter_point(%L, ''totaux'', ''alerte'', ''HT, TVA ou TTC non lu'')', pg_temp.id('fa'))), 'voie_refusee', 'AB-4 : sans voie : refusé');
end $$;
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'ecran', false);
do $$ begin
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_acquitter_point(%L, ''totaux'', ''alerte'', ''HT, TVA ou TTC non lu'')', pg_temp.id('fa'))), 'personne_obligatoire', 'AB-4 : personne obligatoire (n8n)');
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_annuler_acquittement(%L, ''doublon'')', pg_temp.id('fa'))), 'personne_obligatoire', 'AB-4 : annuler : personne obligatoire');
end $$;
select pg_temp.entrer('espace-a', '');
select set_config('app.par_ou', 'ecran', false);
do $$ begin
  perform pg_temp.egal(pg_temp.refus(format('select public.factures_acquitter_point(%L, ''totaux'', ''alerte'', ''HT, TVA ou TTC non lu'')', pg_temp.id('fa'))), 'personne_obligatoire', 'AB-4 : personne obligatoire (vide)');
end $$;

-- ------------------------------------------------------------------ AB-5 : aucune écriture directe, aucune modification, aucune suppression ; robots refusés ; écran et assistants passent
select pg_temp.devant('espace-a');
do $$
declare v_un uuid := (select a.id from public.factures_points_acquittes a order by a.rang limit 1);
begin
  perform pg_temp.egal(pg_temp.refus(format('insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat) values (%L, ''totaux'', ''acquitter'', ''alerte'', ''Direct'')', pg_temp.id('fa'))),
    'acquittement_hors_fonction', 'AB-5 : écriture directe par la porte refusée');
  perform pg_temp.egal(pg_temp.refus(format('update public.factures_points_acquittes set raison = ''Changée'' where id = %L', v_un)), 'sqlstate:42501', 'AB-5 : la porte n''a pas le droit de modifier');
  perform pg_temp.egal(pg_temp.refus(format('delete from public.factures_points_acquittes where id = %L', v_un)), 'sqlstate:42501', 'AB-5 : la porte n''a pas le droit de supprimer');
  -- Même le propriétaire des tables (compte d'administration des tests) : ni modification (ajout seul) ni suppression (socle).
  perform pg_temp.doit_echouer(format('update public.factures_points_acquittes set raison = ''Changée'' where id = %L', v_un), 'ajout_seul');
  perform pg_temp.doit_echouer(format('delete from public.factures_points_acquittes where id = %L', v_un), null);
end $$;
-- Les rôles de robot : aucun droit sur la table, les vues et les fonctions (n8n, indicateurs, Courrier, lecture).
do $$
declare r text; o text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach o in array array['public.factures_points_acquittes', 'public.v_factures_points_acquittes', 'public.v_factures_points_acquittes_journal'] loop
      perform pg_temp.egal(has_table_privilege(r, o, 'SELECT') or has_table_privilege(r, o, 'INSERT') or has_table_privilege(r, o, 'UPDATE') or has_table_privilege(r, o, 'DELETE'), false,
        'AB-5 : ' || r || ' n''a aucun droit sur ' || o);
    end loop;
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_acquitter_point(uuid, text, text, text, uuid, text)', 'EXECUTE')
                      or has_function_privilege(r, 'public.factures_annuler_acquittement(uuid, text)', 'EXECUTE'), false, 'AB-5 : ' || r || ' ne peut appeler aucune des deux fonctions');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_acquitter_point(uuid, text, text, text, uuid, text)', 'EXECUTE')
                   and has_function_privilege('porte', 'public.factures_annuler_acquittement(uuid, text)', 'EXECUTE'), true, 'AB-5 : la porte appelle les deux fonctions');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_points_acquittes', 'UPDATE') or has_table_privilege('porte', 'public.factures_points_acquittes', 'DELETE'), false,
    'AB-5 : la porte ne modifie ni ne supprime');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                         and p.proname in ('factures_acquitter_point', 'factures_annuler_acquittement', 'factures_points_acquittes_garde')), 0, 'AB-5 : aucune fonction « security definer »');
end $$;
-- Un robot (n8n) qui pose lui-même la marque de la fonction : refusé (pas de droit ; et la garde le refuserait aussi).
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'n8n', false);
do $$
declare v_d text; v_etat text;
begin
  begin
    set local role robot_reflets;
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat) values (pg_temp.id('fa'), 'totaux', 'acquitter', 'alerte', 'Robot');
    raise exception 'AB-5 : un robot a écrit un acquittement';
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail, v_etat = returned_sqlstate;
    if v_etat not in ('42501', 'P0001') or (v_etat = 'P0001' and v_d <> 'acquittement_hors_fonction') then raise; end if;
  end;
end $$;
reset role;
-- La garde, seule : un rôle de robot est refusé même avec la marque (vérifié en appelant la garde comme le ferait un robot qui aurait reçu le droit : on lui donne le droit le temps de l'essai).
do $$
declare v_d text;
begin
  begin
    grant select, insert on public.factures_points_acquittes to robot_reflets;
    grant execute on function public.facture_main_appelant_robot(), public.facture_main_voie_permise() to robot_reflets;
    set local role robot_reflets;
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat) values (pg_temp.id('fa'), 'totaux', 'acquitter', 'alerte', 'Robot');
    raise exception 'AB-5 : la garde a laissé passer un robot';
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    if v_d is distinct from 'acquittement_hors_fonction' then raise; end if;
  end;
end $$;
reset role;
-- Le droit donné le temps de l'essai a été annulé avec le bloc.
do $$ begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.factures_points_acquittes', 'INSERT'), false, 'AB-5 : le droit d''essai n''est pas resté');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.facture_main_appelant_robot()', 'EXECUTE'), false, 'AB-5 : le droit d''essai (fonction) n''est pas resté');
end $$;
-- Les voies d'une personne passent, et par_ou dit laquelle.
do $$
declare v_voie text; v jsonb;
begin
  foreach v_voie in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'ecran'] loop
    perform pg_temp.devant('espace-a', v_voie);
    v := pg_temp.acq(pg_temp.id('fa'), 'destinataire', 'alerte', 'Destinataire non lu', null, 'Par ' || v_voie);
    perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.factures_points_acquittes where id = %L and par_ou = %L', v ->> 'id', v_voie)), 1, 'AB-5 : voie ' || v_voie || ' : passe, par_ou dit laquelle');
  end loop;
end $$;

-- ------------------------------------------------------------------ AB-6 : la vue « en vigueur » (le dernier geste gagne) ; la vue « journal » montre tout, dans l'ordre
select pg_temp.devant('espace-a');
do $$
declare v1 jsonb; v2 jsonb; v_n int;
begin
  v1 := pg_temp.acq(pg_temp.id('fa'), 'numero_date', 'alerte', 'N° de facture non lu : obligatoire', null, null);
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes where facture_id = %L and controle = ''numero_date'' and id = %L', pg_temp.id('fa'), v1 ->> 'id')), 1,
    'AB-6 : l''acquittement est en vigueur');
  v2 := pg_temp.acq(pg_temp.id('fa'), 'numero_date', 'alerte', 'N° de facture non lu : obligatoire', null, 'Facture sans numéro');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes where facture_id = %L and controle = ''numero_date''', pg_temp.id('fa'))), 1,
    'AB-6 : une seule ligne en vigueur par point');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes where facture_id = %L and controle = ''numero_date'' and id = %L and raison = ''Facture sans numéro''', pg_temp.id('fa'), v2 ->> 'id')), 1,
    'AB-6 : le dernier geste gagne');
  perform pg_temp.ann(pg_temp.id('fa'), 'numero_date');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes where facture_id = %L and controle = ''numero_date''', pg_temp.id('fa'))), 0,
    'AB-6 : après « annuler », plus de ligne en vigueur');
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes where facture_id = %L and controle = ''lignes''', pg_temp.id('fa'))), 0,
    'AB-6 : le point « lignes » annulé plus haut n''est plus en vigueur');
  -- Le journal : les trois gestes du point, dans l'ordre de rang.
  perform pg_temp.egal(pg_temp.nombre(format($q$select (string_agg(geste, ',' order by rang) = 'acquitter,acquitter,annuler')::int from public.v_factures_points_acquittes_journal where facture_id = %L and controle = 'numero_date'$q$, pg_temp.id('fa'))), 1,
    'AB-6 : le journal montre tout, dans l''ordre');
  v_n := pg_temp.nombre('select count(*)::int from public.v_factures_points_acquittes_journal');
  perform pg_temp.egal(v_n, pg_temp.nombre('select count(*)::int from public.factures_points_acquittes'), 'AB-6 : le journal = toutes les lignes');
end $$;
-- L'autre espace ne voit rien de l'espace A (sécurité par ligne), et l'espace A ne voit rien de B.
select pg_temp.devant('espace-b');
do $$ begin
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_factures_points_acquittes_journal'), 0, 'AB-6 : l''espace B ne voit aucun geste de A');
  perform pg_temp.acq((select facture_id from ids_b), 'totaux', 'alerte', 'HT, TVA ou TTC non lu', null, null);
  perform pg_temp.egal(pg_temp.nombre('select count(*)::int from public.v_factures_points_acquittes'), 1, 'AB-6 : l''espace B voit son geste');
end $$;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.nombre(format('select count(*)::int from public.v_factures_points_acquittes_journal where facture_id = %L', (select facture_id from ids_b))), 0, 'AB-6 : l''espace A ne voit rien de B');
end $$;

-- ------------------------------------------------------------------ AB-7 : chaque geste (acquitter, annuler) ajoute une demande « point_acquitte » ; la liste des demandes la connaît
do $$
declare v_avant int := pg_temp.demandes(pg_temp.id('fa2'));
begin
  perform pg_temp.egal('point_acquitte' = any (public.liste_controles_demandes()), true, 'AB-7 : la liste des demandes de 138 connaît point_acquitte');
  perform pg_temp.acq(pg_temp.id('fa2'), 'siret', 'alerte', 'Fournisseur non lu : obligatoire', null, null);
  perform pg_temp.egal(pg_temp.demandes(pg_temp.id('fa2')), v_avant + 1, 'AB-7 : acquitter : une demande de plus');
  perform pg_temp.ann(pg_temp.id('fa2'), 'siret');
  perform pg_temp.egal(pg_temp.demandes(pg_temp.id('fa2')), v_avant + 2, 'AB-7 : annuler : une demande de plus');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire where facture_id = pg_temp.id('fa2') and raison = 'point_acquitte' and portee <> 'facture'), 0,
    'AB-7 : portée « facture »');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and g.tgname = 'zy_controles_ajout' and not g.tgisinternal), 1,
    'AB-7 : le déclencheur vers la file est posé');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and g.tgname = 'zy_controles_modification'), 0,
    'AB-7 : pas de déclencheur de modification (la table ne se modifie pas)');
end $$;

-- ------------------------------------------------------------------ AB-9 : rejeu : 142 deux fois, puis 138 puis 142 ; et le retour arrière puis 142 : mêmes objets, aucune ligne perdue
reset role;
create temp table avant142 as
select (select count(*) from public.factures_points_acquittes) as lignes,
       (select count(*) from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and not g.tgisinternal) as declencheurs,
       (select string_agg(c.conname, ',' order by c.conname) from pg_constraint c where c.conrelid = 'public.factures_points_acquittes'::regclass) as contraintes,
       (select count(*) from pg_policy p where p.polrelid = 'public.factures_points_acquittes'::regclass) as regles,
       has_function_privilege('porte', 'public.factures_acquitter_point(uuid, text, text, text, uuid, text)', 'EXECUTE') as droit;
grant select on avant142 to public;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/138_factures_controles.sql
-- Après le rejeu de 138 seule, « point_acquitte » a quitté la liste (en-tête (1) de 142) : on rejoue 142.
do $$ begin
  if 'point_acquitte' = any (public.liste_controles_demandes()) then raise exception 'AB-9 : 138 rejouée devrait remettre sa liste sans point_acquitte (en-tête (1))'; end if;
  -- La file a des demandes « point_acquitte » (AB-7) : 138 rejouée seule laisse sa contrainte de liste NON VALIDÉE (relecture Fable du 22/12, constat 3) ; 142 la revalide (plus bas).
  if (select convalidated from pg_constraint where conrelid = 'public.factures_controles_a_refaire'::regclass and conname = 'factures_controles_a_refaire_raison_liste') then
    raise exception 'AB-9 : la contrainte de la file devrait être non validée après 138 rejouée seule (le cas que 142 répare)';
  end if;
end $$;
\ir ../migrations/142_points_acquittes.sql
\ir ../scripts/142-revenir.sql
do $$ begin
  if has_function_privilege('porte', 'public.factures_acquitter_point(uuid, text, text, text, uuid, text)', 'EXECUTE') then raise exception 'AB-9 : 142-revenir retire le droit de la porte'; end if;
  if exists (select 1 from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and g.tgname = 'zy_controles_ajout') then raise exception 'AB-9 : 142-revenir retire le déclencheur'; end if;
end $$;
\ir ../migrations/142_points_acquittes.sql
\ir aides.inc
reset role;
do $$
declare a record;
begin
  select * into a from avant142;
  perform pg_temp.egal((select count(*) from public.factures_points_acquittes), a.lignes, 'AB-9 : aucune ligne perdue');
  perform pg_temp.egal((select count(*) from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and not g.tgisinternal), a.declencheurs, 'AB-9 : mêmes déclencheurs');
  perform pg_temp.egal((select string_agg(c.conname, ',' order by c.conname) from pg_constraint c where c.conrelid = 'public.factures_points_acquittes'::regclass), a.contraintes, 'AB-9 : mêmes contraintes');
  perform pg_temp.egal((select count(*) from pg_policy p where p.polrelid = 'public.factures_points_acquittes'::regclass), a.regles, 'AB-9 : même règle de sécurité par ligne');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_acquitter_point(uuid, text, text, text, uuid, text)', 'EXECUTE'), a.droit, 'AB-9 : mêmes droits');
  perform pg_temp.egal('point_acquitte' = any (public.liste_controles_demandes()), true, 'AB-9 : la liste des demandes connaît de nouveau point_acquitte');
  -- Toutes les contraintes de liste validées après le dernier rejeu (celle de la file comprise), comme sur une base neuve.
  perform pg_temp.egal((select string_agg(c.conrelid::regclass::text || '.' || c.conname, ', ') from pg_constraint c
                         where c.connamespace = 'public'::regnamespace and c.contype = 'c' and c.conname like '%\_liste' and not c.convalidated), null::text,
    'AB-9 : aucune contrainte de liste non validée après 138 puis 142');
  -- Les deux clés étrangères : une seule fois chacune, validées.
  perform pg_temp.egal((select count(*)::int from pg_constraint c where c.conrelid = 'public.factures_points_acquittes'::regclass and c.contype = 'f' and c.convalidated), 2,
    'AB-9 : deux clés étrangères validées');
end $$;
-- Le script de comptage : refusé sans espace (la sécurité par ligne forcée compterait zéro), puis joué pour l'espace A.
select pg_temp.entrer(null, 'migration');
do $$ begin
  if public.espace_courant() is not null then raise exception 'AB-9 : l''espace devrait être vide ici'; end if;
end $$;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/142-comptage.sql
-- Après le rejeu, un geste marche encore et ajoute sa demande.
select pg_temp.devant('espace-a');
do $$
declare v_avant int := pg_temp.demandes(pg_temp.id('fa2'));
begin
  perform pg_temp.acq(pg_temp.id('fa2'), 'iban', 'alerte', 'IBAN différent', null, null);
  perform pg_temp.egal(pg_temp.demandes(pg_temp.id('fa2')), v_avant + 1, 'AB-9 : après le rejeu, un geste ajoute encore sa demande');
end $$;
reset role;
