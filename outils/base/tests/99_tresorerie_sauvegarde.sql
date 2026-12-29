-- 99 : Trésorerie, T1a : la SAUVEGARDE COMPLÈTE (migration 099) : le robot de copie LIT l'historique et les dépenses qui reviennent de SON espace, n'y écrit rien. Données INVENTÉES seulement
-- (espaces espace-a et espace-b, alice@exemple.test dans la liste, bob@exemple.test hors liste, « Société A », 100 €). Chaque message d'erreur commence par le numéro du critère (T1.B1…).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
-- Ce test lit le texte des règles d'accès : il se joue sans 240 (le test 240 prouve ce qu'elle ajoute, et rien d'autre).
\ir ../scripts/240-revenir.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.copie(p_espace text) returns void language plpgsql as $$
begin perform pg_temp.devant(p_espace, 'robot:copie', 'robot:copie'); end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
-- « lignes:N » ou « erreur:<code> » (jamais un texte qui citerait une valeur).
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- Les SIX règles de lecture avec le robot (quatre de 085, deux de 099) sont-elles en place ? (la même question que le serveur pose avant la sauvegarde complète, tresorerie-base.js SQL_SAUVEGARDE_INSTALLEE)
create or replace function pg_temp.regles_099() returns integer language sql as $$
  select count(*)::int from pg_policies where schemaname = 'public' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%'
     and tablename in ('tresorerie_societes', 'tresorerie_soldes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_repetitions') $$;
create or replace function pg_temp.texte_regles() returns text language sql as $$
  select string_agg(tablename || '|' || coalesce(qual, '') || '|' || coalesce(with_check, '') || '|' || permissive || '|' || cmd, E'\n' order by tablename)
    from pg_policies where schemaname = 'public' and tablename in ('tresorerie_historique', 'tresorerie_repetitions') $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : alice listée dans a et b ; une société, une ligne et une dépense qui revient dans chaque espace
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t99 (cle text primary key, n integer);
grant select, insert, update on t99 to public;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare s uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  perform public.tresorerie_ajouter_ligne(s, 'A-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false);
  perform public.tresorerie_creer_repetition(s, 'mois', 15, 100, null, false);
  -- Ce que la personne de l'écran voit dans l'espace a : la référence de ce que le robot doit lire.
  insert into t99 values ('historique_a', (select count(*)::int from public.tresorerie_historique)), ('repetitions_a', (select count(*)::int from public.tresorerie_repetitions));
end $$;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
declare s uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'client'));
  perform public.tresorerie_ajouter_ligne(s, 'B-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false);
  perform public.tresorerie_creer_repetition(s, 'trimestre', 1, 100, null, false);
  perform public.tresorerie_creer_repetition(s, 'annee', 2, 100, null, false);
end $$;
reset role;
select pg_temp.egal((select n from t99 where cle = 'historique_a') > 0, true, 'T1.B1 : mise en place : l''espace a a un historique');
select pg_temp.egal((select n from t99 where cle = 'repetitions_a'), 1, 'T1.B1 : mise en place : l''espace a a une dépense qui revient');

-- ------------------------------------------------------------------ T1.B1 : le robot de copie lit l'historique et les dépenses qui reviennent de SON espace
set role porte;
select pg_temp.copie('espace-a');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), (select n from t99 where cle = 'historique_a'), 'T1.B1 : le robot lit TOUT l''historique de l''espace a (autant que l''écran)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 1, 'T1.B1 : le robot lit la dépense qui revient de l''espace a');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where espace_id <> 'espace-a'), 0, 'T1.B1 : rien de l''espace b dans l''historique');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions where espace_id <> 'espace-a'), 0, 'T1.B1 : rien de l''espace b dans les dépenses qui reviennent');
  -- La jointure de la sauvegarde (historique → ligne → société) se lit en entier par le robot.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h left join public.tresorerie_lignes l on l.id = h.ligne_id
                         left join public.tresorerie_repetitions r on r.id = h.repetition_id
                         left join public.tresorerie_societes s on s.id = coalesce(l.societe_id, h.societe_id, r.societe_id) where s.nom = 'Société A') > 0, true,
                       'T1.B1 : la société de chaque changement se retrouve (lignes, sociétés, dépenses qui reviennent lisibles ensemble)');
end $$;
select pg_temp.copie('espace-b');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 2, 'T1.B1 : dans l''espace b, le robot lit les 2 dépenses qui reviennent de b');
end $$;
-- Sans entrer par sa porte (pas de drapeau), la voie seule ne suffit pas : rien.
select pg_temp.copie('espace-a');
select pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.B1 : sans entrer (pas de drapeau), 0 ligne d''historique');
select pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'T1.B1 : sans entrer, 0 dépense qui revient');
reset role;

-- ------------------------------------------------------------------ T1.B2 : le robot n'écrit RIEN : insert, update et delete refusés sur les deux tables ; porte n'a pas le droit de supprimer
set role porte;
select pg_temp.copie('espace-a');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.doit_echouer('insert into public.tresorerie_historique (action, qui, quand) values (''solde'', ''robot:copie'', now())', null);
  perform pg_temp.doit_echouer('update public.tresorerie_historique set qui = ''robot:copie''', null);
  perform pg_temp.doit_echouer('delete from public.tresorerie_historique', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant) select societe_id, ''mois'', 1, 100 from public.tresorerie_repetitions limit 1', null);
  perform pg_temp.doit_echouer('update public.tresorerie_repetitions set jour = 2', null);
  perform pg_temp.doit_echouer('delete from public.tresorerie_repetitions', null);
  perform pg_temp.doit_echouer('select public.tresorerie_arreter_repetition((select id from public.tresorerie_repetitions limit 1))', 'acces_refuse');
end $$;
-- Même avec le drapeau de la porte du module posé (il lève la garde des déclencheurs), c'est la RÈGLE de sécurité par ligne qui refuse : 42501, sur les deux tables.
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform set_config('app.tresorerie_porte', '1', true);
  perform pg_temp.egal(pg_temp.essai('update public.tresorerie_historique set qui = ''robot:copie'''), 'erreur:42501', 'T1.B2 : drapeau posé, la règle refuse la modification de l''historique (42501)');
  perform pg_temp.egal(pg_temp.essai('insert into public.tresorerie_historique (action, qui, quand) values (''solde'', ''robot:copie'', now())'), 'erreur:42501', 'T1.B2 : drapeau posé, la règle refuse l''ajout dans l''historique (42501)');
  perform pg_temp.egal(pg_temp.essai('update public.tresorerie_repetitions set jour = 2'), 'erreur:42501', 'T1.B2 : drapeau posé, la règle refuse la modification d''une dépense qui revient (42501)');
  perform pg_temp.egal(pg_temp.essai('insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant) select societe_id, ''mois'', 1, 100 from public.tresorerie_repetitions limit 1'), 'erreur:42501',
    'T1.B2 : drapeau posé, la règle refuse l''ajout d''une dépense qui revient (42501)');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_historique', 'DELETE'), false, 'T1.B2 : porte ne supprime pas dans l''historique');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_repetitions', 'DELETE'), false, 'T1.B2 : porte ne supprime pas de dépense qui revient');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_historique', 'UPDATE'), false, 'T1.B2 : porte ne modifie pas l''historique (ajout seul, inchangé)');
end $$;
-- Rien n'a bougé : relu par la personne de l'écran.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.tresorerie_historique), (select n from t99 where cle = 'historique_a'), 'T1.B2 : l''historique de l''espace a n''a pas changé');
select pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 1, 'T1.B2 : toujours une dépense qui revient');
select pg_temp.egal((select jour from public.tresorerie_repetitions), 15, 'T1.B2 : son jour n''a pas changé');
select pg_temp.egal((select arretee_le from public.tresorerie_repetitions) is null, true, 'T1.B2 : elle n''est pas arrêtée');
reset role;

-- ------------------------------------------------------------------ T1.B3 : une personne non listée et un autre espace ne lisent rien ; les autres rôles non plus
set role porte;
select pg_temp.devant('espace-a', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.B3 : bob (hors liste) ne lit pas l''historique');
select pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'T1.B3 : bob ne lit pas les dépenses qui reviennent');
-- Le robot de copie d'un espace où personne n'a rien : rien.
select pg_temp.copie('espace-c');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.B3 : un autre espace (c) ne lit rien de a ni de b');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'T1.B3 : ni ses dépenses qui reviennent');
end $$;
-- Une personne de la liste, mais « par où » = robot:copie sans être le robot : refusée à l'entrée, et ne lit rien.
select pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:copie');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.B3 : alice déguisée en robot ne lit rien');
reset role;
do $$
declare v_role text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('set role %I', v_role);
      perform pg_temp.copie('espace-a');
      perform pg_temp.egal(left(pg_temp.essai('select count(*) from public.tresorerie_historique'), 12), 'erreur:42501', 'T1.B3 : ' || v_role || ' ne lit pas l''historique');
      perform pg_temp.egal(left(pg_temp.essai('select count(*) from public.tresorerie_repetitions'), 12), 'erreur:42501', 'T1.B3 : ' || v_role || ' ne lit pas les dépenses qui reviennent');
      reset role;
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ T1.B4 : les deux règles portent le robot de copie ; la règle d'écriture ne le porte pas ; rejeu sans effet ; refus sans 085
do $$
begin
  perform pg_temp.egal(pg_temp.regles_099(), 6, 'T1.B4 : les six règles de lecture contiennent tresorerie_acces_copie (quatre de 085, deux de 099)');
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('tresorerie_historique', 'tresorerie_repetitions')
                          and with_check like '%tresorerie_acces_copie%'), 0, 'T1.B4 : aucune règle d''ÉCRITURE ne contient le robot de copie');
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('tresorerie_historique', 'tresorerie_repetitions')
                          and policyname = 'tresorerie_acces_ouvert' and permissive = 'RESTRICTIVE'), 2, 'T1.B4 : les deux règles restent restrictives');
end $$;
create temp table t99_regles (quoi text primary key, texte text);
insert into t99_regles values ('avant', pg_temp.texte_regles());
-- Rejeu : mêmes règles, mot pour mot.
\ir ../migrations/099_tresorerie_sauvegarde.sql
\ir ../migrations/201_tresorerie_assistant.sql   -- APRÈS un rejeu de 084, 085 ou 099 : rejouer 201 (elle ajoute la lecture de l'assistant aux mêmes règles)
select pg_temp.egal(pg_temp.texte_regles(), (select texte from t99_regles where quoi = 'avant'), 'T1.B4 : rejouée, la migration ne change rien aux règles');
set role porte;
select pg_temp.copie('espace-a');
do $$ begin perform public.tresorerie_entrer_copie(); perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 1, 'T1.B4 : après le rejeu, le robot lit toujours'); end $$;
reset role;
-- Sans 085 : la fonction du robot est cachée le temps de l'essai ; la migration s'arrête avec son message et NE CHANGE RIEN. (Une seule erreur attendue : ON_ERROR_STOP est coupé pour ce seul fichier.)
\ir ../scripts/099-revenir.sql
select pg_temp.egal(pg_temp.regles_099(), 4, 'T1.B4 : le retour arrière repose les deux règles de 084, sans le robot (restent les quatre de 085)');
alter function public.tresorerie_acces_copie() rename to tresorerie_acces_copie_cachee_t99;
\set ON_ERROR_STOP 0
\ir ../migrations/099_tresorerie_sauvegarde.sql
\set ON_ERROR_STOP 1
select pg_temp.egal(strpos(:'LAST_ERROR_MESSAGE', '099 demande la migration 085') > 0, true, 'T1.B4 : sans 085, la migration s''arrête avec une erreur claire');
alter function public.tresorerie_acces_copie_cachee_t99() rename to tresorerie_acces_copie;
select pg_temp.egal(pg_temp.regles_099(), 4, 'T1.B4 : sans 085, aucune règle n''a été changée');
-- Retour arrière : le robot ne lit plus (mais l'écran, oui) ; rejouer 099 remet tout.
set role porte;
select pg_temp.copie('espace-a');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.B4 : après le retour arrière, le robot ne lit plus l''historique (0 ligne, sans erreur : d''où la vérification du serveur)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'T1.B4 : ni les dépenses qui reviennent');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 1, 'T1.B4 : l''écran lit toujours (rien n''est effacé)');
reset role;
\ir ../migrations/099_tresorerie_sauvegarde.sql
\ir ../migrations/201_tresorerie_assistant.sql   -- APRÈS un rejeu de 084, 085 ou 099 : rejouer 201 (elle ajoute la lecture de l'assistant aux mêmes règles)
select pg_temp.egal(pg_temp.texte_regles(), (select texte from t99_regles where quoi = 'avant'), 'T1.B4 : rejouée après le retour arrière, la migration remet les mêmes règles');

-- ------------------------------------------------------------------ T1.B5 : un rejeu de 084 (qui repose les règles sans le robot) puis de 099 : le test 85 passe dans les deux états
\ir ../migrations/084_tresorerie_societes_repetitions.sql
select pg_temp.egal(pg_temp.regles_099(), 2, 'T1.B5 : un rejeu de 084 retire le robot de quatre règles (lignes, échéances, historique, dépenses qui reviennent) : restent sociétés et soldes (d''où « à rejouer après 084, puis 085 »)');
\ir ../migrations/099_tresorerie_sauvegarde.sql
select pg_temp.egal(pg_temp.regles_099(), 4, 'T1.B5 : 099 seule ne remet que ses deux règles : le compte n''est pas 6 (lignes et échéances fermées au robot), le serveur refuserait la sauvegarde (jamais incomplète en silence)');
\ir ../migrations/085_tresorerie_copie.sql
select pg_temp.egal(pg_temp.regles_099(), 6, 'T1.B5 : 085 rejouée ensuite : les six règles portent le robot');
\ir ../migrations/201_tresorerie_assistant.sql   -- APRÈS un rejeu de 084, 085 ou 099 : rejouer 201 (elle ajoute la lecture de l'assistant aux mêmes règles)
