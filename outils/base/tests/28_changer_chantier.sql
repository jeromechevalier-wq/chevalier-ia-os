-- 28 : changer le chantier d'une facture déjà reliée, sans la rouvrir (migration 026, A32 du 29/11/2026). Données INVENTÉES (espaces espace-a /
-- espace-b, e-mails @exemple.test, SIREN de test).
-- A32-2 : le chantier change ; statut, décideur, date de décision, agence et nombre de décisions restent les mêmes ; par où = ecran.
-- A32-3 : le journal métier note l'ancien et le nouveau chantier, la personne et par où (action « relier_chantier » avec un « avant » non vide).
-- A32-4 : refus : facture sans chantier, même chantier, chantier inconnu (ou d'un autre espace), terminé, suspendu, archivé, facture refusée,
--         archivée, introuvable (ou d'un autre espace), sans personne, sans chantier ; le garde-fou de la table ne laisse pas retirer le chantier
--         ni le changer sans la fonction. relier_facture_chantier refuse toujours une facture déjà reliée.
-- Droits : porte seulement (jamais robot_reflets, indicateurs ni public), même après le 2e passage des migrations (tester.js les joue deux fois).
-- A66 (034) : la fonction reçoit en plus l'ancien chantier attendu (2e argument) ; le refus « chantier périmé » est testé par 36_ancien_chantier_attendu.sql.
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
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
create temp table f28 (nom text primary key, id uuid);
grant select, insert on ids_a, ids_b, f28 to public;

-- Des factures ajoutées par le robot (comme n8n), puis acceptées par une personne, dans l'espace A ; un 2e chantier ouvert.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_siren text; v_n text; v_id uuid; v_ag uuid := (select agence_id from ids_a);
begin
  v_siren := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
  perform pg_temp.robot(null);
  foreach v_n in array array['C-1', 'C-2', 'C-3', 'C-4'] loop
    insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur MARQA', v_n, 100, 20, 120, jsonb_build_object('numero', v_n, 'fournisseur', jsonb_build_object('siren', v_siren)))
    returning id into v_id;
    insert into f28 values (v_n, v_id);
  end loop;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  -- C-1 : acceptée avec le chantier de peupler ; C-2 : acceptée sans chantier ; C-3 : refusée ; C-4 : acceptée avec chantier puis archivée.
  perform public.decider_facture((select id from f28 where nom = 'C-1'), 'accepter', v_ag, (select chantier_id from ids_a), null, null, 'alice-marqa@exemple.test');
  perform public.decider_facture((select id from f28 where nom = 'C-2'), 'accepter', v_ag, null, null, null, 'alice-marqa@exemple.test');
  perform public.decider_facture((select id from f28 where nom = 'C-3'), 'refuser', null, null, 'Pas pour nous', null, 'alice-marqa@exemple.test');
  perform public.decider_facture((select id from f28 where nom = 'C-4'), 'accepter', v_ag, (select chantier_id from ids_a), null, null, 'alice-marqa@exemple.test');
  perform public.archiver_facture((select id from f28 where nom = 'C-4'), 'alice-marqa@exemple.test');
  insert into f28 values ('chantier-2', public.creer_chantier('Deuxième chantier MARQA', null, null, null, 0, 'en_cours', null, null, 'alice-marqa@exemple.test'));
end $$;

-- ------------------------------------------------------------------ A32-2 : le chantier change, la décision ne bouge pas
do $$
declare v_f uuid := (select id from f28 where nom = 'C-1'); v_ch1 uuid := (select chantier_id from ids_a); v_ch2 uuid := (select id from f28 where nom = 'chantier-2');
  avant record; apres record; v_dec int;
begin
  select f.statut::text as statut, f.decide_par, f.decide_par_id, f.date_decision, f.etablissement_id, f.chantier_id into avant from public.factures f where f.id = v_f;
  perform pg_temp.egal(avant.chantier_id, v_ch1, 'A32-2 : chantier de départ');
  v_dec := (select count(*)::int from public.factures_decisions where facture_id = v_f);
  perform public.changer_chantier_facture(v_f, v_ch1, v_ch2, 'bob-marqa@exemple.test');
  select f.statut::text as statut, f.decide_par, f.decide_par_id, f.date_decision, f.etablissement_id, f.chantier_id into apres from public.factures f where f.id = v_f;
  perform pg_temp.egal(apres.chantier_id, v_ch2, 'A32-2 : nouveau chantier');
  perform pg_temp.egal(apres.statut, 'acceptee', 'A32-2 : toujours acceptée');
  perform pg_temp.egal(apres.decide_par, avant.decide_par, 'A32-2 : même décideur');
  perform pg_temp.egal(apres.decide_par_id, avant.decide_par_id, 'A32-2 : même identifiant du décideur');
  perform pg_temp.egal(apres.date_decision, avant.date_decision, 'A32-2 : même date de décision');
  perform pg_temp.egal(apres.etablissement_id, avant.etablissement_id, 'A32-2 : même agence');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where facture_id = v_f), v_dec, 'A32-2 : aucune décision ajoutée (pas de réouverture)');
  perform pg_temp.egal((select par_ou from public.factures_identite where id = v_f), 'ecran', 'A32-2 : par où = ecran');
  -- Et on peut revenir au premier chantier.
  perform public.changer_chantier_facture(v_f, v_ch2, v_ch1, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_ch1, 'A32-2 : retour au premier chantier');
end $$;

-- ------------------------------------------------------------------ A32-3 : le journal note l'ancien et le nouveau chantier, qui et par où
do $$
declare v_f uuid := (select id from f28 where nom = 'C-1'); v_ch1 uuid := (select chantier_id from ids_a); v_ch2 uuid := (select id from f28 where nom = 'chantier-2');
  j record;
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null), 2, 'A32-3 : deux changements notés');
  select qui, avant, apres, par_ou into j from public.journal_modifications where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null and qui = 'bob-marqa@exemple.test';
  perform pg_temp.egal(j.avant, jsonb_build_object('chantier_id', v_ch1), 'A32-3 : ancien chantier');
  perform pg_temp.egal(j.apres, jsonb_build_object('chantier_id', v_ch2), 'A32-3 : nouveau chantier');
  perform pg_temp.egal(j.par_ou, 'ecran', 'A32-3 : par où');
  perform pg_temp.egal((select table_nom from public.journal_modifications where enregistrement_id = v_f and action = 'relier_chantier' and avant ->> 'chantier_id' is not null limit 1), 'factures', 'A32-3 : table');
end $$;

-- ------------------------------------------------------------------ A32-4 : refus
do $$
declare v_f uuid := (select id from f28 where nom = 'C-1'); v_ch1 uuid := (select chantier_id from ids_a); v_ch uuid; v_n int;
begin
  v_n := (select count(*)::int from public.journal_modifications where action = 'relier_chantier' and avant ->> 'chantier_id' is not null);
  -- Forme.
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), (select id from f28 where nom = 'chantier-2'), ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, null)', v_f, (select chantier_id from ids_a), (select id from f28 where nom = 'chantier-2')), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, null, %L)', v_f, (select chantier_id from ids_a), 'alice-marqa@exemple.test'), 'chantier_obligatoire');
  -- La facture.
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', gen_random_uuid(), (select chantier_id from ids_a), v_ch1, 'alice-marqa@exemple.test'), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select facture_id from ids_b), (select chantier_id from ids_a), v_ch1, 'alice-marqa@exemple.test'), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select id from f28 where nom = 'C-2'), (select chantier_id from ids_a), v_ch1, 'alice-marqa@exemple.test'), 'facture_sans_chantier');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select id from f28 where nom = 'C-3'), (select chantier_id from ids_a), v_ch1, 'alice-marqa@exemple.test'), 'liaison_facture_non_acceptee');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select id from f28 where nom = 'C-4'), (select chantier_id from ids_a), (select id from f28 where nom = 'chantier-2'), 'alice-marqa@exemple.test'), 'liaison_facture_archivee');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), v_ch1, 'alice-marqa@exemple.test'), 'meme_chantier');
  -- Le chantier : inconnu, d'un autre espace (invisible : inconnu), terminé, suspendu, archivé.
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), gen_random_uuid(), 'alice-marqa@exemple.test'), 'chantier_introuvable');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), (select chantier_id from ids_b), 'alice-marqa@exemple.test'), 'chantier_introuvable');
  v_ch := public.creer_chantier('Chantier terminé 28', null, null, null, 0, 'termine', null, null, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), v_ch, 'alice-marqa@exemple.test'), 'chantier_termine');
  v_ch := public.creer_chantier('Chantier suspendu 28', null, null, null, 0, 'suspendu', null, null, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), v_ch, 'alice-marqa@exemple.test'), 'chantier_suspendu');
  v_ch := public.creer_chantier('Chantier archivé 28', null, null, null, 0, 'en_cours', null, null, 'alice-marqa@exemple.test');
  perform public.modifier_chantier(v_ch, '{"archive": true}', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.changer_chantier_facture(%L, %L, %L, %L)', v_f, (select chantier_id from ids_a), v_ch, 'alice-marqa@exemple.test'), 'chantier_archive');
  perform pg_temp.egal((select chantier_id from public.factures where id = v_f), v_ch1, 'A32-4 : un refus ne change rien');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where action = 'relier_chantier' and avant ->> 'chantier_id' is not null), v_n, 'A32-4 : un refus n''écrit rien au journal');
  -- relier_facture_chantier refuse toujours une facture déjà reliée (inchangé).
  perform pg_temp.doit_echouer(format('select public.relier_facture_chantier(%L, %L, %L)', v_f, (select id from f28 where nom = 'chantier-2'), 'alice-marqa@exemple.test'), 'facture_deja_reliee');
  -- Le garde-fou de la table : sans la fonction, le chantier d'une facture décidée ne change pas ; même avec le réglage, il ne se retire pas.
  perform pg_temp.doit_echouer(format('update public.factures_identite set chantier_id = %L where id = %L', (select id from f28 where nom = 'chantier-2'), v_f), 'facture_decidee_figee');
  perform set_config('app.changement_chantier_facture', v_f::text, true);
  perform pg_temp.doit_echouer(format('update public.factures_identite set chantier_id = null where id = %L', v_f), 'facture_decidee_figee');
  perform pg_temp.doit_echouer(format('update public.factures_identite set etablissement_id = null where id = %L', v_f), 'facture_decidee_figee');
  perform set_config('app.changement_chantier_facture', '', true);
end $$;

-- ------------------------------------------------------------------ Droits : porte seulement, même après le 2e passage des migrations
reset role;
do $$
declare f text := 'public.changer_chantier_facture(uuid, uuid, uuid, text, uuid)'; -- A66 (034) : l'ancien chantier attendu en 2e argument
begin
  if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'Droits : % refusée à porte', f; end if;
  if has_function_privilege('robot_reflets', f, 'EXECUTE') then raise exception 'Droits : % ouverte à robot_reflets (n8n ne change pas de chantier)', f; end if;
  if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'Droits : % ouverte à indicateurs', f; end if;
  if has_function_privilege('public', f, 'EXECUTE') then raise exception 'Droits : % ouverte à tous', f; end if;
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'aucune fonction security definer');
end $$;
-- Le robot (n8n) ne peut pas lancer changer_chantier_facture.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.changer_chantier_facture(%L, %L, %L, %L)', (select id from f28 where nom = 'C-1'), (select chantier_id from ids_a), (select id from f28 where nom = 'chantier-2'), 'n8n')),
                       '42501', 'le robot ne lance pas changer_chantier_facture');
end $$;
reset role;
