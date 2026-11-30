-- 39 : « L'IBAN est exact » sur un IBAN vu seulement sur une facture REFUSÉE de ce fournisseur (migration 037, sujet A78 du 30/11/2026).
-- Données INVENTÉES : SIREN de test valides (pg_temp.siren), IBAN d'essai inventés de la banque 199xx, espaces espace-a / espace-b, e-mails @exemple.test.
-- A78-1 : sans « facture_refusee » dans les raisons vues, rien ne change : facture_obligatoire (confirmer_iban, confirmer_iban_alerte), rien d'écrit.
-- A78-2 : avec « facture_refusee » : vérifié ; la base note la facture refusée la PLUS RÉCENTE de ce fournisseur qui porte l'IBAN ; journal ; 2e appel = existait.
-- A78-3 : les garde-fous restent (vérifié ailleurs, faux ailleurs, faux ici, facture non refusée, facture refusée donnée, autre SIREN, autre espace, clé fausse,
--         IBAN saisi, n8n, raison inconnue) ; décision de Jérôme du 30/11/2026 : « déjà vérifié pour un autre fournisseur » passe sur CE chemin avec
--         « verifie_ailleurs » accepté (le chemin « saisi sans facture » d'A71 reste refusé) ; droits ; rejeu de 037 sur une base remplie.
-- Chaque refus est vérifié par son « detail » exact.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7800001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7800002');
grant select on ids_a, ids_b to public;

-- IBAN d'essai inventés (banque 199xx, clés justes) ; 99 : clé fausse (format juste).
create temp table ibans (n int primary key, iban text);
insert into ibans values (1, 'FR3919901000010000000000100'), (2, 'FR6019902000020000000000200'), (3, 'FR8119903000030000000000300'),
                         (4, 'FR0519904000040000000000400'), (5, 'FR2619905000050000000000500'), (6, 'FR4719906000060000000000600'),
                         (7, 'FR6819907000070000000000700'), (8, 'FR8919908000080000000000800'), (9, 'FR1319909000090000000000900'),
                         (10, 'FR3419910000100000000001000'), (11, 'FR5519911000110000000001100'), (99, 'FR3919901000010000000000101');
grant select on ibans to public;
create or replace function pg_temp.ib(p int) returns text language sql as $$ select iban from ibans where n = p $$;
-- Un fournisseur créé avant sa première facture (sans IBAN) ; rend son identifiant.
create or replace function pg_temp.nouveau(p_debut text, p_nom text) returns uuid language sql as $$
  select f.fournisseur_id from public.creer_fournisseur(pg_temp.siren(p_debut), p_nom, null, null, null, false, current_setting('app.utilisateur')) f
$$;
-- Une facture lue (écrite par le robot, comme n8n) pour le SIREN et l'IBAN donnés ; refusée ensuite par la personne si p_refusee. Rend son identifiant.
create or replace function pg_temp.facture(p_siren text, p_iban text, p_refusee boolean) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Lue A78', 'F-' || left(gen_random_uuid()::text, 8), 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', p_siren), 'iban', p_iban))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  if p_refusee then
    update public.factures set statut = 'refusee', motif_refus = 'Refusée pour le test A78', decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
  end if;
  return v_f;
end $$;
create or replace function pg_temp.siren_de(p uuid) returns text language sql as $$ select siren from public.fournisseurs where id = p $$;
-- « L'IBAN est exact » malgré l'alerte, sans facture, raisons données.
create or replace function pg_temp.exact(p_four uuid, p_iban text, p_raisons text) returns text language sql as $$
  select format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', p_four, p_iban, 'Appel au 04 00 00 00 78', p_raisons, current_setting('app.utilisateur'))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Les fournisseurs du test (espace A) et leurs factures. Chaque facture refusée de X1 est écrite par une commande à part : deux heures différentes.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
create temp table fo (nom text primary key, id uuid);
insert into fo values ('x1', pg_temp.nouveau('7800011', 'Refusé MARQA')), ('x2', pg_temp.nouveau('7800012', 'Ailleurs MARQA')), ('y2', pg_temp.nouveau('7800013', 'Titulaire MARQA')),
  ('x3', pg_temp.nouveau('7800014', 'Faux ailleurs MARQA')), ('y3', pg_temp.nouveau('7800015', 'Victime MARQA')), ('x4', pg_temp.nouveau('7800016', 'Faux ici MARQA')),
  ('x5', pg_temp.nouveau('7800017', 'À valider MARQA')), ('x6', pg_temp.nouveau('7800018', 'Autre SIREN MARQA')), ('x7', pg_temp.nouveau('7800019', 'Autre espace MARQA')),
  ('x8', pg_temp.nouveau('7800020', 'Clé fausse MARQA')), ('x9', pg_temp.nouveau('7800021', 'Saisi MARQA')), ('x10', pg_temp.nouveau('7800022', 'Rejeu MARQA'));
grant select on fo to public;
create or replace function pg_temp.fo(p text) returns uuid language sql as $$ select id from fo where nom = p $$;
grant execute on function pg_temp.fo(text) to public;
create temp table fx (nom text primary key, id uuid);
grant select on fx to public;
insert into fx select 'x1_ancienne', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x1')), pg_temp.ib(1), true);
insert into fx select 'x1_recente', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x1')), pg_temp.ib(1), true);
insert into fx select 'x2', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x2')), pg_temp.ib(2), true);
insert into fx select 'x3', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x3')), pg_temp.ib(3), true);
insert into fx select 'x4', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x4')), pg_temp.ib(4), true);
insert into fx select 'x5_refusee', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x5')), pg_temp.ib(5), true);
insert into fx select 'x5_a_valider', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x5')), pg_temp.ib(5), false);
insert into fx select 'autre_siren', pg_temp.facture(pg_temp.siren('7800031'), pg_temp.ib(6), true);
insert into fx select 'x8', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x8')), pg_temp.ib(99), true);
insert into fx select 'x9', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x9')), pg_temp.ib(9), true);
insert into fx select 'x10', pg_temp.facture(pg_temp.siren_de(pg_temp.fo('x10')), pg_temp.ib(10), true);
-- La facture ACCEPTÉE de peupler (IBAN FR76…0189, déjà vérifié pour son fournisseur) : une facture refusée du même fournisseur porte le même IBAN.
insert into fx select 'acceptee_refusee', pg_temp.facture((select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)), 'FR7630006000011234567890189', true);
-- Une facture refusée de l'espace B, pour le SIREN de X7 et ib(7) : elle ne doit jamais servir dans l'espace A.
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
insert into fx select 'x7_espace_b', pg_temp.facture(pg_temp.siren('7800019'), pg_temp.ib(7), true);
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ A78-1 : sans « facture_refusee », rien ne change
do $$
declare v_n int; v_j int;
begin
  perform pg_temp.egal((select count(*)::int from public.factures where id in (select id from fx where nom in ('x1_ancienne', 'x1_recente')) and statut = 'refusee'), 2, 'A78-1 : deux factures refusées');
  perform pg_temp.egal((select count(distinct created_at)::int from public.factures where id in (select id from fx where nom in ('x1_ancienne', 'x1_recente'))), 2, 'A78-1 : à deux heures différentes');
  v_n := (select count(*)::int from public.ibans_confirmes);
  v_j := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', pg_temp.fo('x1'), pg_temp.ib(1), 'Appel', 'alice-marqa@exemple.test'), 'facture_obligatoire');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x1'), pg_temp.ib(1), '{}'), 'facture_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, null, %L)', pg_temp.fo('x1'), pg_temp.ib(1), 'Appel', 'alice-marqa@exemple.test'), 'facture_obligatoire');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x1'), pg_temp.ib(1), '{cle_fausse}'), 'facture_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-1 : rien de vérifié');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_j, 'A78-1 : rien au journal');
end $$;

-- ------------------------------------------------------------------ A78-2 : avec « facture_refusee », vérifié
do $$
declare r record; v_n int; v_j int;
begin
  perform pg_temp.egal((select statut from public.fournisseurs where id = pg_temp.fo('x1')), 'a_verifier', 'A78-2 : statut avant');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x1'), pg_temp.ib(1), null, 'M. Martin au 04 00 00 00 78', '{facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A78-2 : vérifié');
  perform pg_temp.egal((select facture_id from public.ibans_confirmes where id = r.iban_id), (select id from fx where nom = 'x1_recente'), 'A78-2 : la facture refusée la plus récente');
  perform pg_temp.egal((select confirme_par || '|' || par_ou || '|' || moyen_verification || '|' || malgre_cle_fausse::text || '|' || malgre_verifie_ailleurs::text || '|' || siren
                          from public.ibans_confirmes where id = r.iban_id),
                       'alice-marqa@exemple.test|ecran|M. Martin au 04 00 00 00 78|false|false|' || pg_temp.siren_de(pg_temp.fo('x1')), 'A78-2 : la ligne');
  perform pg_temp.egal((select (apres -> 'malgre_alerte')::text || '|' || (apres ->> 'facture_id') from public.journal_modifications
                          where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["facture_refusee"]|' || (select id from fx where nom = 'x1_recente')::text, 'A78-2 : journal');
  perform pg_temp.egal((select statut from public.fournisseurs where id = pg_temp.fo('x1')), 'verifie', 'A78-2 : statut recalculé');
  -- Une seconde fois : existait, rien de plus.
  v_n := (select count(*)::int from public.ibans_confirmes);
  v_j := (select count(*)::int from public.journal_modifications);
  perform pg_temp.egal((select existait from public.confirmer_iban_alerte(pg_temp.fo('x1'), pg_temp.ib(1), null, 'Encore', '{facture_refusee}', 'alice-marqa@exemple.test')), true, 'A78-2 : existait');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-2 : pas de 2e ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_j, 'A78-2 : pas de 2e journal');
end $$;

-- ------------------------------------------------------------------ A78-3 : les garde-fous
-- Déjà vérifié pour un autre fournisseur (Y2) : sans « verifie_ailleurs », refusé ; avec (décision de Jérôme du 30/11/2026), vérifié et tracé.
do $$
declare r record; v_n int;
begin
  perform public.saisir_iban(pg_temp.fo('y2'), pg_temp.ib(2), 'alice-marqa@exemple.test');
  perform public.confirmer_iban(pg_temp.fo('y2'), pg_temp.ib(2), null, 'Appel au titulaire', 'alice-marqa@exemple.test');
  v_n := (select count(*)::int from public.ibans_confirmes);
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x2'), pg_temp.ib(2), '{facture_refusee}'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x2'), pg_temp.ib(2), '{verifie_ailleurs}'), 'facture_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-3 : vérifié ailleurs, rien sans l''avertissement');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x2'), pg_temp.ib(2), null, 'IBAN suspect (vérifié ailleurs) : Mme Durand au 04 00 00 00 79', '{verifie_ailleurs,facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A78-3 : vérifié ailleurs + facture refusée, avec les deux avertissements');
  perform pg_temp.egal((select (facture_id = (select id from fx where nom = 'x2'))::text || '|' || malgre_verifie_ailleurs::text || '|' || malgre_cle_fausse::text
                          from public.ibans_confirmes where id = r.iban_id), 'true|true|false', 'A78-3 : la ligne porte malgre_verifie_ailleurs');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["verifie_ailleurs", "facture_refusee"]'::jsonb, 'A78-3 : journal vérifié ailleurs');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(2) and revoque_le is null), 2, 'A78-3 : la vérification de Y2 reste');
end $$;
-- A71 inchangé : un IBAN SAISI à la main, vérifié ailleurs, sans facture : toujours refusé, même avec les deux avertissements.
do $$
begin
  perform public.saisir_iban(pg_temp.fo('x6'), pg_temp.ib(2), 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x6'), pg_temp.ib(2), '{verifie_ailleurs,facture_refusee}'), 'iban_deja_confirme_ailleurs');
end $$;
-- Déclaré faux pour un AUTRE fournisseur (Y3) : « faux_ailleurs » exigé.
do $$
declare r record;
begin
  perform public.declarer_iban_faux(pg_temp.fo('y3'), pg_temp.ib(3), null, 'Pas son compte MARQA', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x3'), pg_temp.ib(3), '{facture_refusee}'), 'malgre_alerte_refuse');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x3'), pg_temp.ib(3), null, 'Appel au 04 00 00 00 80', '{faux_ailleurs,facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A78-3 : faux ailleurs, avec les deux avertissements');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["faux_ailleurs", "facture_refusee"]'::jsonb, 'A78-3 : journal faux ailleurs');
end $$;
-- Déclaré faux pour CE fournisseur : refusé (déclencheur de 019).
do $$
begin
  perform public.declarer_iban_faux(pg_temp.fo('x4'), pg_temp.ib(4), null, 'Pas notre compte MARQA', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x4'), pg_temp.ib(4), '{facture_refusee}'), 'iban_declare_faux');
end $$;
-- Une facture NON refusée de ce fournisseur porte l'IBAN (à valider, ou acceptée) : l'IBAN se vérifie depuis elle.
do $$
declare v_n int := (select count(*)::int from public.ibans_confirmes);
begin
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x5'), pg_temp.ib(5), '{facture_refusee}'), 'facture_obligatoire');
  perform pg_temp.doit_echouer(pg_temp.exact((select fournisseur_id from ids_a), 'FR7630006000011234567890189', '{facture_refusee}'), 'facture_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-3 : facture non refusée, rien de vérifié');
end $$;
-- Une facture refusée DONNÉE explicitement : toujours « facture_refusee ».
do $$
begin
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', pg_temp.fo('x10'), pg_temp.ib(10), (select id from fx where nom = 'x10'),
    'Appel', '{facture_refusee}', 'alice-marqa@exemple.test'), 'facture_refusee');
end $$;
-- La seule facture refusée est celle d'un AUTRE SIREN, ou d'un autre espace : facture_obligatoire, rien d'écrit.
do $$
declare v_n int := (select count(*)::int from public.ibans_confirmes);
begin
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x6'), pg_temp.ib(6), '{facture_refusee}'), 'facture_obligatoire');
  perform pg_temp.egal(pg_temp.siren_de(pg_temp.fo('x7')), pg_temp.siren('7800019'), 'A78-3 : même SIREN que la facture de l''espace B');
  perform pg_temp.egal((select count(*)::int from public.factures where id = (select id from fx where nom = 'x7_espace_b')), 0, 'A78-3 : A ne voit pas la facture de B');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x7'), pg_temp.ib(7), '{facture_refusee}'), 'facture_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-3 : autre SIREN, autre espace : rien de vérifié');
end $$;
-- Clé fausse sur une facture refusée : les deux avertissements ; « facture_refusee » seul : iban_invalide.
do $$
declare r record;
begin
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x8'), pg_temp.ib(99), '{facture_refusee}'), 'iban_invalide');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x8'), pg_temp.ib(99), null, 'Appel au 04 00 00 00 81', '{cle_fausse,facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select malgre_cle_fausse::text || '|' || (facture_id = (select id from fx where nom = 'x8'))::text from public.ibans_confirmes where id = r.iban_id), 'true|true', 'A78-3 : clé fausse, la ligne');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["cle_fausse", "facture_refusee"]'::jsonb, 'A78-3 : journal clé fausse');
end $$;
-- IBAN saisi à la main ici + « facture_refusee » : le chemin « saisi » joue (sans facture), « facture_refusee » n'est PAS écrit au journal.
do $$
declare r record;
begin
  perform public.saisir_iban(pg_temp.fo('x9'), pg_temp.ib(9), 'alice-marqa@exemple.test');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x9'), pg_temp.ib(9), null, 'Appel au 04 00 00 00 82', '{facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select (facture_id is null)::text from public.ibans_confirmes where id = r.iban_id), 'true', 'A78-3 : saisi, sans facture');
  perform pg_temp.egal((select (apres ? 'malgre_alerte')::text from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       'false', 'A78-3 : saisi, rien de « malgré l''alerte » au journal');
end $$;
-- Raison inconnue : toujours refusée.
do $$
begin
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x10'), pg_temp.ib(10), '{autre}'), 'raison_alerte_inconnue');
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x10'), pg_temp.ib(10), '{facture_refusee,autre}'), 'raison_alerte_inconnue');
end $$;
-- n8n (robot_reflets) : pas le droit d'exécuter la fonction (42501, insufficient_privilege), rien d'écrit.
do $$
declare v_n int := (select count(*)::int from public.ibans_confirmes); v_etat text := '';
begin
  perform pg_temp.robot('n8n');
  begin
    perform * from public.confirmer_iban_alerte(pg_temp.fo('x10'), pg_temp.ib(10), null, 'Appel', '{facture_refusee}', 'n8n');
  exception when others then v_etat := sqlstate;
  end;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal(v_etat, '42501', 'A78-3 : n8n refusé (pas le droit d''exécuter)');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A78-3 : n8n n''a rien vérifié');
end $$;

-- ------------------------------------------------------------------ Droits
reset role;
do $$
declare r text;
begin
  foreach r in array array['public', 'robot_reflets', 'indicateurs'] loop
    if has_function_privilege(r, 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE') then raise exception 'Droits : confirmer_iban_alerte ouverte à %', r; end if;
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE'), true, 'Droits : porte exécute');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'aucune fonction security definer');
end $$;

-- ------------------------------------------------------------------ 037 rejouée sur une base remplie ne change rien ; la règle tient APRÈS le rejeu
create temp table avant_037 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) as verifs;
\ir ../migrations/037_iban_facture_refusee.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) is not distinct from verifs
                          from avant_037), true, '037 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE')
                       or has_function_privilege('indicateurs', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE')
                       or has_function_privilege('public', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE'), false, 'Droits après le rejeu');
end $$;
-- Après le rejeu : un refus, puis une réussite.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare r record;
begin
  perform pg_temp.doit_echouer(pg_temp.exact(pg_temp.fo('x10'), pg_temp.ib(10), '{}'), 'facture_obligatoire');
  select * into r from public.confirmer_iban_alerte(pg_temp.fo('x10'), pg_temp.ib(10), null, 'Appel au 04 00 00 00 83', '{facture_refusee}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select facture_id from public.ibans_confirmes where id = r.iban_id), (select id from fx where nom = 'x10'), 'Après le rejeu : vérifié depuis la facture refusée');
end $$;
