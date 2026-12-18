-- 119 : la table de suivi des migrations (outillage.suivi_migrations). Aucune donnée métier : seulement des lignes INVENTÉES de suivi, annulées à la fin (rollback).
-- Chaque message d'erreur commence par le numéro du critère (SM-n). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » (puis « --comme-cloudsql »).
\ir aides.inc

begin;
do $$
declare v_h64 text := repeat('a', 64); v_h64b text := repeat('b', 64); r record; v_role text;
begin
  -- SM-1 : la table est dans le schéma « outillage », PAS dans « public » (les règles d'espace du plan ne la concernent pas).
  perform pg_temp.egal(to_regclass('outillage.suivi_migrations') is not null, true, 'SM-1 : la table existe dans outillage');
  perform pg_temp.egal(to_regclass('public.suivi_migrations') is null, true, 'SM-1 : rien dans public');
  perform pg_temp.egal((select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema = 'outillage' and table_name = 'suivi_migrations'),
    'numero,fichier,empreinte_sha256,installe_le,installateur,version_outil,duree_ms,nb_installations,rejouee_le,note,enregistre_le', 'SM-1 : les colonnes (aucune donnée métier)');

  -- SM-2 : AUCUN droit pour les rôles de l'application (porte, robots, indicateurs), ni pour « public ».
  foreach v_role in array array['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'indicateurs'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      perform pg_temp.egal(has_schema_privilege(v_role, 'outillage', 'usage'), false, 'SM-2 : ' || v_role || ' n''a pas l''usage du schéma');
      perform pg_temp.egal(has_table_privilege(v_role, 'outillage.suivi_migrations', 'select'), false, 'SM-2 : ' || v_role || ' ne lit pas la table');
      perform pg_temp.egal(has_table_privilege(v_role, 'outillage.suivi_migrations', 'insert'), false, 'SM-2 : ' || v_role || ' n''écrit pas');
      perform pg_temp.egal(has_function_privilege(v_role, 'outillage.suivi_enregistrer(integer,text,text,timestamptz,text,text)', 'execute'), false, 'SM-2 : ' || v_role || ' n''enregistre pas');
      perform pg_temp.egal(has_function_privilege(v_role, 'outillage.suivi_rattraper(integer,text,text,text)', 'execute'), false, 'SM-2 : ' || v_role || ' ne rattrape pas');
    end if;
  end loop;
  perform pg_temp.egal((select count(*)::int from information_schema.table_privileges where table_schema = 'outillage' and grantee not in (current_user, (select pg_get_userbyid(relowner) from pg_class where oid = 'outillage.suivi_migrations'::regclass))), 0,
    'SM-2 : aucun droit accordé à quiconque d''autre que le propriétaire');

  -- SM-3 : première installation. La date est posée, la durée est positive ou nulle, un seul passage.
  perform outillage.suivi_enregistrer(9001, '9001_essai.sql', v_h64, clock_timestamp() - interval '2 seconds', 'abc1234');
  select * into r from outillage.suivi_migrations where numero = 9001;
  perform pg_temp.egal(r.installateur, 'installateur', 'SM-3 : installateur');
  perform pg_temp.egal(r.installe_le is not null, true, 'SM-3 : la date est posée');
  perform pg_temp.egal(r.duree_ms >= 2000, true, 'SM-3 : durée mesurée (au moins 2 s ici)');
  perform pg_temp.egal(r.nb_installations, 1, 'SM-3 : une installation');
  perform pg_temp.egal(r.rejouee_le is null, true, 'SM-3 : pas de rejeu');
  perform pg_temp.egal(r.version_outil, 'abc1234', 'SM-3 : version');

  -- SM-4 : un REJEU garde la première date et la clé, compte une installation de plus, met l'empreinte à jour.
  perform outillage.suivi_enregistrer(9001, '9001_essai.sql', v_h64b, clock_timestamp(), null);
  select * into r from outillage.suivi_migrations where numero = 9001;
  perform pg_temp.egal((select count(*)::int from outillage.suivi_migrations where numero = 9001), 1, 'SM-4 : toujours une seule ligne');
  perform pg_temp.egal(r.nb_installations, 2, 'SM-4 : deux installations');
  perform pg_temp.egal(r.empreinte_sha256, v_h64b, 'SM-4 : empreinte mise à jour');
  perform pg_temp.egal(r.rejouee_le is not null, true, 'SM-4 : date du rejeu');
  perform pg_temp.egal(r.installe_le < r.rejouee_le, true, 'SM-4 : la première date est gardée');

  -- SM-5 : le RATTRAPAGE : date NULL, jamais écrasé, rend vrai la première fois et faux ensuite.
  perform pg_temp.egal(outillage.suivi_rattraper(9002, '9002_essai.sql', v_h64, 'note'), true, 'SM-5 : première fois : écrit');
  perform pg_temp.egal(outillage.suivi_rattraper(9002, '9002_essai.sql', v_h64b, 'autre'), false, 'SM-5 : deuxième fois : rien (idempotent)');
  select * into r from outillage.suivi_migrations where numero = 9002;
  perform pg_temp.egal(r.installe_le is null, true, 'SM-5 : date inconnue, pas inventée');
  perform pg_temp.egal(r.installateur, 'rattrapage', 'SM-5 : installateur');
  perform pg_temp.egal(r.empreinte_sha256, v_h64, 'SM-5 : la ligne d''origine n''a pas bougé');
  perform pg_temp.egal(r.duree_ms is null, true, 'SM-5 : pas de durée');
  -- Un rejeu d'une ligne de rattrapage garde sa date VIDE (inconnue) et sa source : seule la date du rejeu est remplie (on n'invente rien).
  perform outillage.suivi_enregistrer(9002, '9002_essai.sql', v_h64b, clock_timestamp(), null);
  select * into r from outillage.suivi_migrations where numero = 9002;
  perform pg_temp.egal(r.installateur || '|' || (r.installe_le is null)::text || '|' || (r.rejouee_le is not null)::text || '|' || r.nb_installations,
                       'rattrapage|true|true|2', 'SM-5 : rejeu d''une ligne de rattrapage : date toujours inconnue, date du rejeu remplie');

  -- SM-9 : la source « manuel » (installation à la main) : datée, durée inconnue ; une source inconnue est refusée ; le rattrapage a sa propre fonction.
  perform outillage.suivi_enregistrer(9005, '9005_essai.sql', v_h64, null, 'abc1234+modifie', 'manuel');
  select * into r from outillage.suivi_migrations where numero = 9005;
  perform pg_temp.egal(r.installateur || '|' || (r.installe_le is not null)::text || '|' || (r.duree_ms is null)::text || '|' || r.version_outil,
                       'manuel|true|true|abc1234+modifie', 'SM-9 : ligne « manuel » datée, durée inconnue');
  perform pg_temp.doit_echouer(format('select outillage.suivi_enregistrer(9006, ''9006_x.sql'', %L, null, null, ''rattrapage'')', v_h64), null);
  perform pg_temp.doit_echouer(format('select outillage.suivi_enregistrer(9006, ''9006_x.sql'', %L, null, null, ''machin'')', v_h64), null);

  -- SM-6 : les contrôles de la table.
  perform pg_temp.doit_echouer(format('insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur) values (9003, ''9003_x.sql'', %L, null, ''installateur'')', v_h64), null);   -- date NULL réservée au rattrapage
  perform pg_temp.doit_echouer(format('insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur) values (9003, ''9003_x.sql'', %L, now(), ''machin'')', v_h64), null);      -- installateur : liste fermée
  perform pg_temp.doit_echouer('insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur) values (9003, ''9003_x.sql'', ''pas-un-sha'', now(), ''installateur'')', null);        -- empreinte : 64 hexadécimaux
  perform pg_temp.doit_echouer(format('insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur) values (9003, ''9004_x.sql'', %L, now(), ''installateur'')', v_h64), null);  -- le fichier porte son numéro
  perform pg_temp.doit_echouer(format('insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur) values (9003, ''9003_X y.sql'', %L, now(), ''installateur'')', v_h64), null);   -- nom de fichier de la forme des migrations

  -- SM-7 : pas de suppression ni de vidage, même pour le propriétaire.
  perform pg_temp.doit_echouer('delete from outillage.suivi_migrations where numero = 9001', 'MESSAGE:ne se supprime pas');
  perform pg_temp.doit_echouer('truncate outillage.suivi_migrations', 'MESSAGE:ne se supprime pas');
end $$;

-- SM-8 : « public » n'a pas gagné de table : la règle « espace_id partout » (test 01) reste vraie sans exception pour cette table.
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and relname like '%suivi_migration%'), 0, 'SM-8 : aucune table de suivi dans public');
end $$;
rollback;
