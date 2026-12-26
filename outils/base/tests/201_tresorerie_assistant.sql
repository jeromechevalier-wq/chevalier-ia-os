-- 201 : la Trésorerie LUE par l'assistant (migration 201, M1). Données INVENTÉES seulement (espace-a et espace-b, alice@exemple.test dans la liste, bob@exemple.test hors liste, « Société A », 100 / 1 000 €).
-- Chaque message d'erreur commence par le numéro du critère (M1.17 à M1.19, M1.33). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js --seul 201 ».
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.nb(p_table text) returns integer language plpgsql as $$
declare n integer;
begin execute format('select count(*)::int from public.%I', p_table) into n; return n; end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place
select pg_temp.entrer('espace-a', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice@exemple.test');
select pg_temp.entrer('espace-b', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice@exemple.test');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare s uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  perform public.tresorerie_ajouter_ligne(s, 'A-1', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 10, null, false);
  perform public.tresorerie_saisir_solde(1000, public.tresorerie_aujourdhui());
  perform public.tresorerie_regler_depart(public.tresorerie_aujourdhui());
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select set_config('app.tresorerie_porte', '1', false);
insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant, avoir, prochaine_le, arretee_le)
  values ((select id from public.tresorerie_societes limit 1), 'mois', 15, 100, false, null, now());
select set_config('app.tresorerie_porte', '', false);
select pg_temp.devant('espace-a', 'robot:copie', 'robot:copie');
select public.tresorerie_noter_copie(true, 'ok');
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
declare s uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'client'));
  perform public.tresorerie_ajouter_ligne(s, 'B-1', public.tresorerie_aujourdhui(), 999, false, public.tresorerie_aujourdhui() + 10, null, false);
end $$;
reset role;

-- ------------------------------------------------------------------ M1.17 : assistant autorisé, lecture seule : il lit les 5 tables et les 3 vues de SON espace ; le reste est vide
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
begin read only;
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_assistant(), false, 'M1.17 : sans entrer (la voie seule), rien n''est ouvert');
  perform pg_temp.egal(pg_temp.nb('tresorerie_societes'), 0, 'M1.17 : sans entrer, aucune société');
  perform pg_temp.egal(public.tresorerie_entrer_assistant(), 'alice@exemple.test', 'M1.17 : l''assistant entre');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'M1.17 : tresorerie_acces_ouvert(), qui garde les écritures, reste fermé');
  perform pg_temp.egal(pg_temp.nb(t), 1, 'M1.17 : une ligne lue dans ' || t)
     from unnest(array['tresorerie_societes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_repetitions', 'tresorerie_v_echeances', 'tresorerie_v_prevision']) t;
  perform pg_temp.egal(pg_temp.nb('tresorerie_v_semaines'), 5, 'M1.17 : les 5 semaines');
  perform pg_temp.egal(pg_temp.nb('tresorerie_v_ecarts_payes'), 0, 'M1.17 : la vue des écarts (199) se lit sans erreur');
  perform pg_temp.egal(pg_temp.nb(t), 0, 'M1.17 : fermé à l''assistant : ' || t)
     from unnest(array['tresorerie_historique', 'tresorerie_pas_doublons', 'tresorerie_copies', 'tresorerie_reglages']) t;
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_copie), 0, 'M1.17 : fermé à l''assistant : la vue des copies');
end $$;
commit;
-- ChatGPT, pareil ; et le drapeau ne survit pas à la transaction.
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:chatgpt');
begin read only;
do $$
begin
  perform pg_temp.egal(pg_temp.nb('tresorerie_lignes'), 0, 'M1.17 : le drapeau de la transaction d''avant ne reste pas');
  perform public.tresorerie_entrer_assistant();
  perform pg_temp.egal(pg_temp.nb('tresorerie_lignes'), 1, 'M1.17 : ChatGPT lit aussi');
end $$;
commit;

-- ------------------------------------------------------------------ M1.18 : transaction d'ÉCRITURE : rien n'est lisible, rien ne s'écrit, même drapeau forcé à la main
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
do $$
begin
  perform set_config('app.tresorerie_assistant', '1', true);
  perform pg_temp.egal(public.tresorerie_acces_assistant(), false, 'M1.18 : en écriture, l''accès est fermé');
  perform pg_temp.egal(pg_temp.nb(t), 0, 'M1.18 : en écriture, aucune ligne : ' || t)
     from unnest(array['tresorerie_societes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_repetitions', 'tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_historique']) t;
  perform pg_temp.doit_echouer('select public.tresorerie_entrer_assistant()', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_creer_societe(''Société X'', ''client'')', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_saisir_solde(5, current_date)', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_regler_depart(current_date)', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_regler(gen_random_uuid(), current_date, ''cheque'')', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_retirer_ligne(gen_random_uuid(), ''x'')', 'acces_refuse');
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société X'', ''client'')', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_soldes (montant, date_solde, saisi_le) values (1, current_date, now())', null);
end $$;
with touchees as (update public.tresorerie_lignes set urgent = true returning 1) select pg_temp.egal((select count(*)::int from touchees), 0, 'M1.18 : une écriture directe ne touche rien');
-- Lecture seule : après l'entrée, la base refuse toute écriture (25006).
begin read only;
select public.tresorerie_entrer_assistant();
do $$
begin
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set urgent = true', null);
end $$;
commit;

-- ------------------------------------------------------------------ M1.19 : hors liste, autre « par où », autre rôle : refus (jamais un résultat vide à la place)
select pg_temp.devant('espace-a', 'bob@exemple.test', 'assistant:claude');
begin read only;
select pg_temp.doit_echouer('select public.tresorerie_entrer_assistant()', 'acces_refuse');
do $$
begin
  perform set_config('app.tresorerie_assistant', '1', true);
  perform pg_temp.egal(pg_temp.nb('tresorerie_lignes'), 0, 'M1.19 : même drapeau forcé, une personne hors liste ne lit rien');
end $$;
commit;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant');
begin read only;
select pg_temp.doit_echouer('select public.tresorerie_entrer_assistant()', 'acces_refuse');
commit;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
begin read only;
select pg_temp.doit_echouer('select public.tresorerie_entrer_assistant()', 'acces_refuse');
commit;
select pg_temp.devant('', 'alice@exemple.test', 'assistant:claude');
begin read only;
select pg_temp.doit_echouer('select public.tresorerie_entrer_assistant()', 'acces_refuse');
commit;
reset role;
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.tresorerie_entrer_assistant()', 'execute'), false, 'M1.19 : ' || r || ' ne peut pas entrer');
    perform pg_temp.egal(has_function_privilege(r, 'public.tresorerie_acces_assistant()', 'execute'), false, 'M1.19 : ' || r || ' n''a pas la fonction d''accès');
  end loop;
end $$;

-- ------------------------------------------------------------------ M1.33 : les règles (lecture seulement, 5 tables), puis le retour arrière (annulé à la fin)
do $$
begin
  perform pg_temp.egal((select string_agg(tablename, ',' order by tablename) from pg_policies where schemaname = 'public' and qual like '%tresorerie_acces_assistant%'),
    'tresorerie_echeances,tresorerie_lignes,tresorerie_repetitions,tresorerie_societes,tresorerie_soldes', 'M1.33 : la lecture de 5 tables s''ouvre, pas une de plus');
  -- 218 (postérieure) : ses trois règles des visites sont les SEULES règles d'écriture qui citent l'assistant, nommées une à une.
  perform pg_temp.egal((select string_agg(tablename || '.' || policyname, ',' order by tablename) from pg_policies where schemaname = 'public' and with_check like '%assistant%'),
    'crmsql_affaires.visites_voies,visites.visites_voies,visites_elements.visites_voies', 'M1.33 : aucune autre règle d''écriture ne cite l''assistant');
end $$;
begin;
-- La nouvelle migration est retirée avant de comparer (annulé à la fin) : sans 218, aucune règle d'écriture ne cite l'assistant.
\ir ../scripts/218-revenir.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and with_check like '%assistant%'), 0, 'M1.33 : aucune règle d''écriture ne cite l''assistant');
end $$;
\ir ../scripts/201-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.tresorerie_entrer_assistant()') is null and to_regprocedure('public.tresorerie_acces_assistant()') is null, true, 'M1.33 : retour : les fonctions sont retirées');
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and qual like '%assistant%'), 0, 'M1.33 : retour : plus aucune règle ne cite l''assistant');
  perform pg_temp.egal(position('assistant' in pg_get_viewdef('public.tresorerie_v_prevision'::regclass)), 0, 'M1.33 : retour : la vue est celle d''avant');
end $$;
rollback;
