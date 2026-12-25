-- 121 : LA FACTURE SAISIE « À LA MAIN » (migration 121, brief A1a). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère du brief (A1-n). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- 189 : allumé, une saisie sans PDF compte tout de suite (prouvé par le test 189). Ce fichier prouve la saisie d'un espace ÉTEINT ; 121 rejouée est toujours suivie de 189.
reset role;
\ir interrupteur-eteint.inc
-- A1-1 : la migration se rejoue (second passage sans erreur, aucune ligne de plus).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir aides.inc

create temp table p121 (nom text primary key, v text);
grant select, insert, update on p121 to public;
create or replace function pg_temp.garder(p text, v text) returns text language sql as $$
  insert into p121 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set v = excluded.v returning v
$$;
create or replace function pg_temp.lu(p text) returns text language sql as $$ select v from p121 where nom = current_setting('app.espace_id') || '/' || p $$;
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
-- saisir(fournisseur, ttc, date, ht) : un appel à la porte, rend le jsonb en texte.
create or replace function pg_temp.saisir(p_four uuid, p_ttc numeric, p_date date, p_ht numeric default null, p_facture uuid default null) returns jsonb language sql as $$
  select public.factures_saisir_main(p_four, p_ttc, p_date, p_facture, p_ht)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, avec leur fournisseur, leur facture arrivée (F-1, 120 € TTC, 02/11/2026, avec fichier)
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7121001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7121002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ A1-2 : saisie sans HT : une facture « À valider », cases posées, TTC / date / fournisseur lus par la vue factures, HT et TVA vides
do $$
declare e text; v_four uuid; v_r jsonb; v_f uuid; x record; v_n int;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    v_four := case e when 'espace-a' then (select fournisseur_id from ids_a) else (select fournisseur_id from ids_b) end;
    v_r := pg_temp.saisir(v_four, 77.50, date '2026-12-01');
    v_f := (v_r ->> 'facture_id')::uuid;
    perform pg_temp.garder('SANS_HT', v_f::text);
    perform pg_temp.egal((v_r ->> 'ok')::boolean, true, 'A1-2 ok');
    perform pg_temp.egal(v_r -> 'avertissements', '[]'::jsonb, 'A1-2 aucun avertissement');
    select f.statut::text as statut, f.montant_ttc, f.montant_ht, f.montant_tva, f.date_facture, f.fournisseur into x from public.factures f where f.id = v_f;
    perform pg_temp.egal(x.statut, 'a_valider', 'A1-2 statut');
    perform pg_temp.egal(x.montant_ttc, 77.50::numeric, 'A1-2 TTC');
    perform pg_temp.egal(x.date_facture, date '2026-12-01', 'A1-2 date');
    perform pg_temp.egal(x.fournisseur, 'Fournisseur ' || case e when 'espace-a' then 'MARQA' else 'MARQB' end, 'A1-2 fournisseur = nom de la fiche');
    perform pg_temp.egal(x.montant_ht is null, true, 'A1-2 HT vide');
    perform pg_temp.egal(x.montant_tva is null, true, 'A1-2 TVA vide');
    select count(*) into v_n from public.factures_corrections c where c.facture_id = v_f;
    perform pg_temp.egal(v_n, 3, 'A1-2 trois corrections');
    select count(*) into v_n from public.factures_corrections c where c.facture_id = v_f and c.motif_type <> 'information_du_fournisseur';
    perform pg_temp.egal(v_n, 0, 'A1-3 motif information_du_fournisseur partout (jamais erreur_de_lecture)');
    select count(*) into v_n from public.factures_scans s where s.facture_id = v_f;
    perform pg_temp.egal(v_n, 0, 'A1-2 aucun scan');
    select count(*) into v_n from public.propositions_ia p where p.objet_cle = v_f::text;
    perform pg_temp.egal(v_n >= 2, true, 'A1-2 cases posées');
    perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = v_f), true, 'A1-4 à réclamer');
    perform pg_temp.egal(public.facture_est_a_reclamer(v_f), true, 'A1-4 fonction à réclamer');
  end loop;
end $$;

-- ------------------------------------------------------------------ A1-5 : avec HT : HT, TVA = TTC - HT (calculée), cinq corrections
do $$
declare v_r jsonb; v_f uuid; x record; v_n int;
begin
  perform pg_temp.devant('espace-a');
  v_r := pg_temp.saisir((select fournisseur_id from ids_a), 240, date '2026-12-02', 200);
  v_f := (v_r ->> 'facture_id')::uuid;
  select f.montant_ttc, f.montant_ht, f.montant_tva into x from public.factures f where f.id = v_f;
  perform pg_temp.egal(x.montant_ttc, 240::numeric, 'A1-5 TTC');
  perform pg_temp.egal(x.montant_ht, 200::numeric, 'A1-5 HT');
  perform pg_temp.egal(x.montant_tva, 40::numeric, 'A1-5 TVA calculée');
  select count(*) into v_n from public.factures_corrections c where c.facture_id = v_f;
  perform pg_temp.egal(v_n, 5, 'A1-5 cinq corrections');
  -- HT égal au TTC : permis (TVA nulle) ; HT à zéro : permis.
  v_r := pg_temp.saisir((select fournisseur_id from ids_a), 55, date '2026-12-03', 55);
  perform pg_temp.egal((select f.montant_tva from public.factures f where f.id = (v_r ->> 'facture_id')::uuid), 0::numeric, 'A1-5 HT = TTC : TVA zéro');
end $$;

-- ------------------------------------------------------------------ A1-6 : les refus (rien n'est écrit)
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_av int; v_ap int;
begin
  perform pg_temp.devant('espace-a');
  select count(*) into v_av from public.factures_identite;
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 0, date ''2026-12-01'')', v_four)), 'montant_invalide', 'A1-6 TTC zéro');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, -5, date ''2026-12-01'')', v_four)), 'montant_invalide', 'A1-6 TTC négatif');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 10.123, date ''2026-12-01'')', v_four)), 'montant_invalide', 'A1-6 trois décimales');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, null, date ''2026-12-01'')', v_four)), 'montant_invalide', 'A1-6 TTC absent');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'', -1)', v_four)), 'montant_ht_invalide', 'A1-6 HT négatif');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'', 50.01)', v_four)), 'montant_ht_superieur_ttc', 'A1-6 HT > TTC');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, null)', v_four)), 'date_obligatoire', 'A1-6 date absente');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''1999-12-31'')', v_four)), 'date_invalide', 'A1-6 date avant 2000');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, current_date + 500)', v_four)), 'date_invalide', 'A1-6 date trop lointaine');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'')', gen_random_uuid())), 'fournisseur_introuvable', 'A1-6 fournisseur inconnu');
  -- Le fournisseur de l'AUTRE espace est introuvable (sécurité par ligne).
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'')', (select fournisseur_id from ids_b))), 'fournisseur_introuvable', 'A1-6 fournisseur d''un autre espace');
  select count(*) into v_ap from public.factures_identite;
  perform pg_temp.egal(v_ap, v_av, 'A1-6 aucune identité écrite par un refus');
  -- Pas de personne connue.
  perform pg_temp.entrer('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'')', v_four)), 'qui_obligatoire', 'A1-6 sans personne');
end $$;

-- ------------------------------------------------------------------ A1-7 : la voie (liste positive) et les rôles
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v text;
begin
  perform pg_temp.devant('espace-a');
  foreach v in array array['n8n', 'n8n:wf#12', 'robot:routine', 'migration', 'base', ''] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'')', v_four)), 'voie_refusee', 'A1-7 voie « ' || v || ' » refusée');
  end loop;
  foreach v in array array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'')', v_four)), 'ok', 'A1-7 voie « ' || v || ' » permise');
  end loop;
end $$;
reset role;
do $$
declare r text;
begin
  perform pg_temp.devant('espace-a');
  foreach r in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', r);
    perform pg_temp.doit_echouer(format('select public.factures_saisir_main(%L, 50, date ''2026-12-01'', null, null)', (select fournisseur_id from ids_a)), null);
    perform pg_temp.doit_echouer('select public.factures_refuser_meme(gen_random_uuid(), gen_random_uuid())', null);
    perform pg_temp.doit_echouer('select count(*) from public.v_factures_meme_possible', null);
    reset role;
  end loop;
end $$;
-- Un rôle de robot qui hérite des droits de la porte n'écrit pas non plus : la fonction le refuse par le rôle, pas seulement par les droits.
-- ÉTAT « APRÈS UN REJEU DE 007 » : 007 redonne à robot_reflets et indicateurs le droit d'exécuter toutes les fonctions et de lire toutes les vues. Le refus doit alors venir de la FONCTION (voie_refusee)
-- et du cadenas (facture_main_hors_porte), pas des droits ; puis rejouer 121 reprend les droits.
create temp table avant007 as select (select count(*) from public.factures_a_la_main) as a, (select count(*) from public.factures_meme_refus) as r, (select count(*) from public.factures_identite) as i;
grant select on avant007 to public;
\ir ../migrations/007_droits_et_registre.sql
do $$
declare r text; v_four uuid := (select fournisseur_id from ids_a);
begin
  perform pg_temp.devant('espace-a');
  foreach r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)', 'execute'), true, 'A1-19 après 007 : ' || r || ' a retrouvé le droit d''exécuter (le refus doit venir de la fonction)');
    execute format('set role %I', r);
    perform set_config('app.par_ou', 'ecran', false);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_saisir_main(%L, 50, date ''2026-12-01'', null, null)', v_four)), 'voie_refusee', 'A1-19 après 007 : saisie refusée par la fonction (' || r || ')');
    perform pg_temp.egal(pg_temp.detail_de('select public.factures_refuser_meme(gen_random_uuid(), gen_random_uuid())'), 'voie_refusee', 'A1-19 après 007 : refus de couple refusé par la fonction (' || r || ')');
    perform set_config('app.facture_main_porte', '1', true);
    perform pg_temp.doit_echouer(format('insert into public.factures_a_la_main (facture_id) values (%L)', (select facture_id from ids_a)), null);
    perform set_config('app.facture_main_porte', '', true);
    reset role;
  end loop;
end $$;
do $$
declare x record;
begin
  select * into x from avant007;
  perform pg_temp.egal((select count(*) from public.factures_a_la_main), x.a, 'A1-19 après 007 : aucune saisie ajoutée');
  perform pg_temp.egal((select count(*) from public.factures_meme_refus), x.r, 'A1-19 après 007 : aucun refus ajouté');
  perform pg_temp.egal((select count(*) from public.factures_identite), x.i, 'A1-19 après 007 : aucune identité ajoutée');
end $$;
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)', 'execute'), false, 'A1-19 rejeu de 121 : ' || r || ' n''exécute plus la saisie');
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_refuser_meme(uuid, uuid)', 'execute'), false, 'A1-19 rejeu de 121 : ' || r || ' n''exécute plus le refus');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_meme_possible', 'select'), false, 'A1-19 rejeu de 121 : ' || r || ' ne lit plus la vue');
  end loop;
end $$;
set role porte;

-- ------------------------------------------------------------------ A1-8 : écriture directe refusée (cadenas), ajout seul
do $$
declare v_f uuid := pg_temp.lu('SANS_HT')::uuid;
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.doit_echouer(format('insert into public.factures_a_la_main (facture_id) values (%L)', (select facture_id from ids_a)), 'facture_main_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_meme_refus (manuelle_id, autre_id) values (%L, %L)', v_f, (select facture_id from ids_a)), 'facture_main_hors_porte');
  perform pg_temp.doit_echouer(format('update public.factures_a_la_main set par_ou = ''ecran'' where facture_id = %L', v_f), null);
  perform pg_temp.doit_echouer(format('delete from public.factures_a_la_main where facture_id = %L', v_f), null);
  perform pg_temp.doit_echouer(format('delete from public.factures_meme_refus where manuelle_id = %L', v_f), null);
  -- Même avec la marque posée à la main, une fois la facture déjà marquée : une seule ligne par facture.
  perform set_config('app.facture_main_porte', '1', true);
  perform pg_temp.doit_echouer(format('insert into public.factures_a_la_main (facture_id) values (%L)', v_f), null);
  perform set_config('app.facture_main_porte', '', true);
  -- Facture reprise d'un scan : « déjà à la main ».
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'', null, %L)', (select fournisseur_id from ids_a), v_f)), 'deja_a_la_main', 'A1-8 déjà à la main');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'', null, %L)', (select fournisseur_id from ids_a), gen_random_uuid())), 'facture_introuvable', 'A1-8 facture inconnue');
  -- Une facture arrivée par courriel (déjà connue, avec fournisseur) ne se reprend pas.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-01'', null, %L)', (select fournisseur_id from ids_a), (select facture_id from ids_a))), 'facture_introuvable', 'A1-8 facture arrivée non reprenable');
end $$;

-- ------------------------------------------------------------------ A1-9 : doublon probable (même fournisseur, même TTC, même date) : avertit sans bloquer
do $$
declare v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  v_r := pg_temp.saisir((select fournisseur_id from ids_a), 120, date '2026-11-02');
  perform pg_temp.egal(v_r -> 'avertissements', '["doublon_probable"]'::jsonb, 'A1-9 doublon probable');
  perform pg_temp.garder('DOUBLON', v_r ->> 'facture_id');
  perform pg_temp.egal((v_r ->> 'ok')::boolean, true, 'A1-9 enregistrée malgré tout');
  v_r := pg_temp.saisir((select fournisseur_id from ids_a), 120, date '2026-11-03');
  perform pg_temp.egal(v_r -> 'avertissements', '[]'::jsonb, 'A1-9 autre date : pas de doublon');
  perform pg_temp.garder('MEME', v_r ->> 'facture_id');
end $$;

-- ------------------------------------------------------------------ A1-10 : « C'est la même facture ? » : les couples (même fournisseur, même TTC au centime)
do $$
declare v_f uuid; v_a uuid := (select facture_id from ids_a); n int;
begin
  perform pg_temp.devant('espace-a');
  -- Deux saisies à 120 € (DOUBLON, MEME) face à F-1 (120 €, avec fichier) : deux couples ; la saisie à 77,50 € : aucun.
  select count(*) into n from public.v_factures_meme_possible where autre_id = v_a;
  perform pg_temp.egal(n, 2, 'A1-10 deux couples avec F-1');
  select count(*) into n from public.v_factures_meme_possible where manuelle_id = pg_temp.lu('SANS_HT')::uuid;
  perform pg_temp.egal(n, 0, 'A1-10 pas de couple si le TTC diffère');
  -- Autre espace : rien de A.
  perform pg_temp.devant('espace-b');
  select count(*) into n from public.v_factures_meme_possible;
  perform pg_temp.egal(n, 0, 'A1-10 espace B : aucun couple (et rien de A)');
  perform pg_temp.devant('espace-a');
  -- Une facture à réclamer jamais proposée à elle-même ni face à une autre saisie à la main.
  select count(*) into n from public.v_factures_meme_possible where autre_id in (select facture_id from public.factures_a_la_main);
  perform pg_temp.egal(n, 0, 'A1-10 jamais deux saisies à la main face à face');
  -- Une facture rejetée n'est pas proposée (rejet de la saisie MEME).
  v_f := pg_temp.lu('MEME')::uuid;
  perform public.rejeter_facture(v_f, 'doublon', null, null, 'a_valider', current_setting('app.utilisateur'), null);
  select count(*) into n from public.v_factures_meme_possible where manuelle_id = v_f;
  perform pg_temp.egal(n, 0, 'A1-10 saisie rejetée : plus proposée');
end $$;

-- ------------------------------------------------------------------ A1-11 : « Non, ce sont deux factures » : refus mémorisé, une seule fois
do $$
declare v_f uuid := pg_temp.lu('DOUBLON')::uuid; v_a uuid := (select facture_id from ids_a); n int;
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', v_f, gen_random_uuid())), 'couple_inconnu', 'A1-11 couple inconnu');
  perform pg_temp.egal((public.factures_refuser_meme(v_f, v_a) ->> 'ok')::boolean, true, 'A1-11 refus écrit');
  select count(*) into n from public.v_factures_meme_possible where manuelle_id = v_f;
  perform pg_temp.egal(n, 0, 'A1-11 le couple refusé n''est plus proposé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', v_f, v_a)), 'couple_inconnu', 'A1-11 refus déjà écrit : plus un couple');
  perform pg_temp.egal((select count(*) from public.factures_meme_refus where manuelle_id = v_f)::int, 1, 'A1-11 une ligne de refus');
  -- Voie et rôle.
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', v_f, v_a)), 'voie_refusee', 'A1-11 n8n refusé');
  perform set_config('app.par_ou', 'ecran', false);
end $$;

-- ------------------------------------------------------------------ A1-12 : un PDF rattaché fait tomber « à réclamer » et le couple (calculé, rien n'est rangé)
reset role;
do $$
declare v_f uuid; n int;
begin
  perform pg_temp.devant('espace-a');
  set role porte;
  v_f := (pg_temp.saisir((select fournisseur_id from ids_a), 120, date '2026-11-04') ->> 'facture_id')::uuid;
  perform pg_temp.garder('AVEC_PDF', v_f::text);
  select count(*) into n from public.v_factures_meme_possible where manuelle_id = v_f;
  perform pg_temp.egal(n, 1, 'A1-12 avant le PDF : un couple');
  reset role;
end $$;
set role robot_reflets;
select set_config('app.utilisateur', 'n8n', false);
insert into public.factures_scans (facture_id, source_nom, source_ref, fichier_path)
  select pg_temp.lu('AVEC_PDF')::uuid, 'depot', 'essai-121', 'factures/essai-121.pdf';
reset role;
set role porte;
do $$
declare v_f uuid := pg_temp.lu('AVEC_PDF')::uuid; n int;
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_f), false, 'A1-12 plus à réclamer');
  perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = v_f), false, 'A1-12 vue : plus à réclamer');
  select count(*) into n from public.v_factures_meme_possible where manuelle_id = v_f;
  perform pg_temp.egal(n, 0, 'A1-12 le couple tombe avec le PDF');
end $$;

-- ------------------------------------------------------------------ A1-13 : isolement entre espaces, registre, mode d'emploi, rejeu sans effet
do $$
declare n int;
begin
  perform pg_temp.devant('espace-b');
  select count(*) into n from public.factures_a_la_main;
  perform pg_temp.egal(n, 1, 'A1-13 B ne voit que sa saisie');
  select count(*) into n from public.factures_meme_refus;
  perform pg_temp.egal(n, 0, 'A1-13 B ne voit aucun refus de A');
  perform pg_temp.devant('espace-a');
  select count(*) into n from public.factures_a_la_main where facture_id in (select facture_id from public.factures_a_la_main where espace_id <> 'espace-a');
  perform pg_temp.egal(n, 0, 'A1-13 aucune ligne d''un autre espace');
  perform pg_temp.egal((select count(*) from pg_temp.registre() where nom_table in ('factures_a_la_main', 'factures_meme_refus'))::int, 2, 'A1-13 registre');
  perform pg_temp.egal((select count(*) from pg_temp.mode_objets() where objet in ('factures_a_la_main', 'factures_meme_refus') and not creer)::int, 2, 'A1-13 mode d''emploi : pas de « + »');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table avant121 as select (select count(*) from public.factures_a_la_main) as a, (select count(*) from public.factures_meme_refus) as r,
                                      (select count(*) from public.factures_corrections) as c, (select count(*) from public.factures_identite) as i;
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir aides.inc
do $$
declare x record; y record;
begin
  select * into x from avant121;
  select (select count(*) from public.factures_a_la_main) as a, (select count(*) from public.factures_meme_refus) as r,
         (select count(*) from public.factures_corrections) as c, (select count(*) from public.factures_identite) as i into y;
  perform pg_temp.egal(y.a, x.a, 'A1-14 rejeu : saisies inchangées');
  perform pg_temp.egal(y.r, x.r, 'A1-14 rejeu : refus inchangés');
  perform pg_temp.egal(y.c, x.c, 'A1-14 rejeu : corrections inchangées');
  perform pg_temp.egal(y.i, x.i, 'A1-14 rejeu : identités inchangées');
end $$;

-- ------------------------------------------------------------------ A1-14 bis : la saisie AVEC PDF (le serveur insère le scan, puis appelle la fonction dans la MÊME transaction)
set role porte;
do $$
declare v_ref text := '00000000-0000-0000-0000-000000000000/' || gen_random_uuid()::text; v_f uuid; v_r jsonb; x record; n int;
begin
  perform pg_temp.devant('espace-a');
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  values ('courriel:courrier', v_ref, 'courrier/' || v_ref, 'essai.pdf', 'lecture non branchée') returning facture_id into v_f;
  perform public.assurer_cases_facture(v_f, 'arrivee');
  v_r := pg_temp.saisir((select fournisseur_id from ids_a), 310.40, date '2026-12-05', 258.67, v_f);
  perform pg_temp.egal((v_r ->> 'facture_id')::uuid, v_f, 'A1-14 bis : la fiche du scan est reprise');
  select f.statut::text as statut, f.montant_ttc, f.montant_ht, f.montant_tva, f.fournisseur into x from public.factures f where f.id = v_f;
  perform pg_temp.egal(x.statut, 'a_valider', 'A1-14 bis statut');
  perform pg_temp.egal(x.montant_ttc, 310.40::numeric, 'A1-14 bis TTC');
  perform pg_temp.egal(x.montant_tva, 51.73::numeric, 'A1-14 bis TVA calculée');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_f), false, 'A1-14 bis : avec son PDF, jamais « à réclamer »');
  select count(*) into n from public.propositions_ia p where p.objet_cle = v_f::text and p.case_code = 'agence';
  perform pg_temp.egal(n, 1, 'A1-14 bis : les cases ne sont posées qu''une fois');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-05'', null, %L)', (select fournisseur_id from ids_a), v_f)), 'deja_a_la_main', 'A1-14 bis : déjà à la main');
  perform pg_temp.garder('SCAN_PDF', v_f::text);
end $$;
-- Une fiche de scan créée dans une AUTRE transaction (déjà là avant) n'est pas reprise : la saisie ne s'accroche qu'à la fiche qui vient d'être créée.
do $$
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-05'', null, %L)', (select fournisseur_id from ids_a), pg_temp.lu('SCAN_PDF')::uuid)), 'deja_a_la_main', 'A1-14 bis : déjà à la main (autre transaction)');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 50, date ''2026-12-05'', null, %L)', (select fournisseur_id from ids_a), (select facture_id from ids_a))), 'facture_introuvable', 'A1-14 bis : une facture arrivée avant n''est jamais reprise');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-15 : le retour arrière retire les droits de la porte et ne touche à aucune ligne ; rejouer 121 remet tout
reset role;
select pg_temp.entrer('espace-a', 'migration');
drop table avant121;
create temp table avant121 as select (select count(*) from public.factures_a_la_main) as a, (select count(*) from public.factures_meme_refus) as r;
\ir ../scripts/194-revenir.sql   -- 194 s'appuie sur 191 : le retour de 191 s'arrête tant qu'elle est en place
\ir ../scripts/191-revenir.sql
\ir ../scripts/189-revenir.sql
\ir ../scripts/121-revenir.sql
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.doit_echouer(format('select public.factures_saisir_main(%L, 50, date ''2026-12-01'', null, null)', (select fournisseur_id from ids_a)), null);
select pg_temp.doit_echouer('select count(*) from public.v_factures_meme_possible', null);
reset role;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare x record; y record;
begin
  select * into x from avant121;
  select (select count(*) from public.factures_a_la_main) as a, (select count(*) from public.factures_meme_refus) as r into y;
  perform pg_temp.egal(y.a, x.a, 'A1-15 retour arrière : aucune ligne retirée (saisies)');
  perform pg_temp.egal(y.r, x.r, 'A1-15 retour arrière : aucune ligne retirée (refus)');
end $$;
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir aides.inc
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.egal((select count(*) from public.v_factures_a_reclamer)::int >= 1, true, 'A1-15 rejouer 121 remet les droits');
reset role;
select set_config('app.par_ou', '', false);
