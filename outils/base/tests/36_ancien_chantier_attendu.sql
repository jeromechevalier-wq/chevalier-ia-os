-- 36 : changer le chantier d'une facture refuse un « ancien chantier » périmé (migration 034, A66 du 30/11/2026). Données INVENTÉES (espace espace-a,
-- e-mails @exemple.test, SIREN de test).
-- A66-a : le bon ancien chantier : le changement passe, le journal note l'ancien (« avant ») et le nouveau (« après »).
-- A66-b : un ancien chantier périmé (la facture a été déplacée entre-temps) : refus chantier_a_change, rien ne change, aucune ligne de journal.
-- A66-c : ancien chantier absent ou null : refusé (null : ancien_chantier_obligatoire ; absent : aucune fonction à 3 arguments).
-- A66-d : robot_reflets et public ne lancent pas la fonction (porte seulement, même après le 2e passage des migrations).
-- A66-e : l'ancienne signature (uuid, uuid, text, uuid) de 026 n'existe plus.
\ir aides.inc

create or replace function pg_temp.code_erreur(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'aucune';
exception when others then
  return sqlstate;
end $$;
grant execute on function pg_temp.code_erreur(text) to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300036');
create temp table f36 (nom text primary key, id uuid);
grant select, insert on ids_a, f36 to public;

-- Une facture ajoutée par le robot (comme n8n), acceptée avec le chantier de peupler ; deux autres chantiers ouverts.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_siren text; v_id uuid; v_ag uuid := (select agence_id from ids_a);
begin
  v_siren := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
  perform pg_temp.robot(null);
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'D-1', 100, 20, 120, jsonb_build_object('numero', 'D-1', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_id;
  insert into f36 values ('D-1', v_id);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.decider_facture(v_id, 'accepter', v_ag, (select chantier_id from ids_a), null, null, 'alice-marqa@exemple.test');
  insert into f36 values ('chantier-B', public.creer_chantier('Chantier B 36', null, null, null, 0, 'en_cours', null, null, 'alice-marqa@exemple.test'));
  insert into f36 values ('chantier-C', public.creer_chantier('Chantier C 36', null, null, null, 0, 'en_cours', null, null, 'alice-marqa@exemple.test'));
end $$;

-- ------------------------------------------------------------------ A66-a : le bon ancien chantier
do $$
declare v_f uuid := (select id from f36 where nom = 'D-1'); v_a uuid := (select chantier_id from ids_a); v_b uuid := (select id from f36 where nom = 'chantier-B');
  v_n int; j record;
begin
  v_n := (select count(*)::int from public.journal_modifications where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null);
  perform public.changer_chantier_facture(v_f, v_a, v_b, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_b, 'A66-a : la facture est sur le chantier B');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null), v_n + 1, 'A66-a : une ligne de journal');
  select qui, avant, apres, par_ou into j from public.journal_modifications
   where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null and qui = 'bob-marqa@exemple.test';
  perform pg_temp.egal(j.avant, jsonb_build_object('chantier_id', v_a), 'A66-a : avant = ancien chantier');
  perform pg_temp.egal(j.apres, jsonb_build_object('chantier_id', v_b), 'A66-a : après = nouveau chantier');
  perform pg_temp.egal(j.par_ou, 'ecran', 'A66-a : par où');
end $$;

-- ------------------------------------------------------------------ A66-b : l'écran croit la facture encore sur A, elle est sur B
do $$
declare v_f uuid := (select id from f36 where nom = 'D-1'); v_a uuid := (select chantier_id from ids_a); v_b uuid := (select id from f36 where nom = 'chantier-B');
  v_c uuid := (select id from f36 where nom = 'chantier-C'); v_n int;
begin
  v_n := (select count(*)::int from public.journal_modifications where enregistrement_id = v_f);
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, v_a, v_c, 'alice-marqa@exemple.test'), 'chantier_a_change');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, v_a, v_c, 'alice-marqa@exemple.test'),
    'MESSAGE:Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.');
  -- Vers le chantier où elle est déjà (B), avec un ancien périmé (A) : le chantier périmé est dit d'abord (pas « même chantier »).
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, v_a, v_b, 'alice-marqa@exemple.test'), 'chantier_a_change');
  -- Un ancien chantier inventé : périmé aussi.
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, gen_random_uuid(), v_c, 'alice-marqa@exemple.test'), 'chantier_a_change');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_b, 'A66-b : rien n''a changé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_f), v_n, 'A66-b : aucune ligne de journal');
  -- Relue (B), la même demande passe.
  perform public.changer_chantier_facture(v_f, v_b, v_c, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_c, 'A66-b : relue, la demande passe');
end $$;

-- ------------------------------------------------------------------ A66-c : ancien chantier null ou absent
do $$
declare v_f uuid := (select id from f36 where nom = 'D-1'); v_b uuid := (select id from f36 where nom = 'chantier-B'); v_c uuid := (select id from f36 where nom = 'chantier-C'); v_n int;
begin
  v_n := (select count(*)::int from public.journal_modifications where enregistrement_id = v_f);
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, null, %L, %L)', v_f, v_b, 'alice-marqa@exemple.test'), 'ancien_chantier_obligatoire');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(p_facture_id => %L, p_ancien_chantier_id => null, p_chantier_id => %L, p_qui => %L)', v_f, v_b, 'alice-marqa@exemple.test'), 'ancien_chantier_obligatoire');
  -- Absent : un ancien appelant (3 arguments, ou noms sans l'ancien chantier) ne trouve aucune fonction (42883), il ne saute pas le contrôle.
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.changer_chantier_facture(%L::uuid, %L::uuid, %L::text)', v_f, v_b, 'alice-marqa@exemple.test')), '42883', 'A66-c : 3 arguments refusés');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.changer_chantier_facture(p_facture_id => %L, p_chantier_id => %L, p_qui => %L)', v_f, v_b, 'alice-marqa@exemple.test')), '42883', 'A66-c : sans l''ancien chantier nommé : refusé');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.changer_chantier_facture(%L::uuid, %L::uuid, %L::text, null::uuid)', v_f, v_b, 'alice-marqa@exemple.test')), '42883', 'A66-c : appel à l''ancienne forme (026) refusé');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_c, 'A66-c : rien n''a changé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_f), v_n, 'A66-c : aucune ligne de journal');
end $$;

-- ------------------------------------------------------------------ A66-d et A66-e : droits et ancienne signature
reset role;
do $$
declare f text := 'public.changer_chantier_facture(uuid, uuid, uuid, text, uuid)';
begin
  if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'A66-d : % refusée à porte', f; end if;
  if has_function_privilege('robot_reflets', f, 'EXECUTE') then raise exception 'A66-d : % ouverte à robot_reflets (n8n ne change pas de chantier)', f; end if;
  if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'A66-d : % ouverte à indicateurs', f; end if;
  if has_function_privilege('public', f, 'EXECUTE') then raise exception 'A66-d : % ouverte à tous', f; end if;
  perform pg_temp.egal(to_regprocedure('public.changer_chantier_facture(uuid, uuid, text, uuid)')::text, null::text, 'A66-e : l''ancienne signature (026) n''existe plus');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'changer_chantier_facture'), 1, 'A66-e : une seule fonction changer_chantier_facture');
  perform pg_temp.egal((select pronargdefaults::int from pg_proc where oid = to_regprocedure(f)), 1, 'A66-c : seul p_qui_id a une valeur par défaut (l''ancien chantier est obligatoire)');
end $$;
-- Le robot (n8n) ne peut pas lancer changer_chantier_facture.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select id from f36 where nom = 'D-1'),
    (select id from f36 where nom = 'chantier-C'), (select id from f36 where nom = 'chantier-B'), 'n8n')), '42501', 'A66-d : le robot ne lance pas changer_chantier_facture');
end $$;
reset role;
