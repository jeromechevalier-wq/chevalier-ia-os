-- 35 : IBAN saisi à la main, trois durcissements anti-fraude (migration 033, sujet A71 du 29/11/2026).
-- Données INVENTÉES : SIREN de test valides (pg_temp.siren), IBAN d'essai inventés de la banque 199xx, espaces espace-a / espace-b, e-mails @exemple.test.
-- A71-1 : sans facture, un IBAN déclaré faux pour un AUTRE fournisseur ne se vérifie qu'avec l'avertissement accepté (« faux_ailleurs ») :
--         confirmer_iban, confirmer_iban_alerte sans la raison et l'insertion directe sont refusés (malgre_alerte_refuse) ; avec la raison : vérifié,
--         journal « malgre_alerte » ; n8n jamais ; un IBAN non saisi garde « facture obligatoire » ; le chemin avec facture ne change pas.
-- A71-2 : un IBAN saisi seulement VU sur la facture d'un autre SIREN est « suspect » dans la base (etat_iban_saisi, saisir_iban, creer_fournisseur :
--         jamais vérifié d'office) ; la vue v_ibans_saisis_etat rend l'état et la raison de chaque IBAN saisi, cloisonnée par espace.
-- A71-3 : déjà vérifié pour un autre fournisseur ET sans facture : refusé (iban_deja_confirme_ailleurs), même avec l'avertissement accepté.
-- Puis : droits, rejeu de 033 sur une base remplie.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7500001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7500002');
grant select on ids_a, ids_b to public;

-- IBAN d'essai inventés (banque 199xx, clés justes ; 1 à 5 comme le test 30, chaque test part d'une base neuve).
create temp table ibans (n int primary key, iban text);
insert into ibans values (1, 'FR7619901000010000000000113'), (2, 'FR7619902000020000000000203'), (3, 'FR7619903000030000000000390'),
                         (4, 'FR7619904000040000000000480'), (5, 'FR7619905000050000000000570'), (6, 'FR7619906000060000000000660');
grant select on ibans to public;
create or replace function pg_temp.ib(p int) returns text language sql as $$ select iban from ibans where n = p $$;
grant execute on function pg_temp.ib(int) to public;
-- Un fournisseur créé avant sa première facture (sans IBAN) ; rend son identifiant.
create or replace function pg_temp.nouveau(p_debut text, p_nom text) returns uuid language sql as $$
  select f.fournisseur_id from public.creer_fournisseur(pg_temp.siren(p_debut), p_nom, null, null, null, false, 'alice-marqa@exemple.test') f
$$;
grant execute on function pg_temp.nouveau(text, text) to public;

-- ------------------------------------------------------------------ A71-1 : déclaré faux pour un AUTRE fournisseur, sans facture
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_x uuid := pg_temp.nouveau('7500011', 'Saisi MARQA'); v_y uuid := pg_temp.nouveau('7500012', 'Victime MARQA'); r record; v_n int; v_j int;
begin
  -- ib(1) déclaré faux pour Y, puis saisi pour X : « suspect », raison « faux_ailleurs ».
  perform public.declarer_iban_faux(v_y, pg_temp.ib(1), null, 'Pas son compte MARQA', 'alice-marqa@exemple.test');
  select * into r from public.saisir_iban(v_x, pg_temp.ib(1), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat, 'suspect', 'A71-1 : déclaré faux ailleurs = suspect à la saisie');
  perform pg_temp.egal((select etat || '|' || code from public.v_ibans_saisis_etat where id = r.saisie_id), 'suspect|faux_ailleurs', 'A71-1 : la vue dit pourquoi');
  -- Sans l'avertissement accepté : refusé par les trois chemins, rien d'écrit.
  v_n := (select count(*)::int from public.ibans_confirmes);
  v_j := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_x, pg_temp.ib(1), 'Appel au 04 00 00 00 01', 'alice-marqa@exemple.test'), 'malgre_alerte_refuse');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, null, %L)', v_x, pg_temp.ib(1), 'Appel au 04 00 00 00 01', 'alice-marqa@exemple.test'), 'malgre_alerte_refuse');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_x, pg_temp.ib(1), 'Appel au 04 00 00 00 01', '{verifie_ailleurs}', 'alice-marqa@exemple.test'), 'malgre_alerte_refuse');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L)',
    v_x, (select siren from public.fournisseurs where id = v_x), pg_temp.ib(1), 'À la main', 'alice-marqa@exemple.test'), 'malgre_alerte_refuse');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_x, pg_temp.ib(1), 'Appel', '{autre}', 'alice-marqa@exemple.test'), 'raison_alerte_inconnue');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A71-1 : rien de vérifié');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_j, 'A71-1 : un refus n''écrit rien au journal');
  -- Avec l'avertissement accepté : vérifié, sans facture, la raison au journal.
  select * into r from public.confirmer_iban_alerte(v_x, pg_temp.ib(1), null, 'IBAN suspect (déclaré faux ailleurs) : M. Martin au 04 00 00 00 01', '{faux_ailleurs}', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A71-1 : vérifié malgré l''alerte');
  perform pg_temp.egal((select (facture_id is null)::text || '|' || confirme_par || '|' || par_ou || '|' || malgre_cle_fausse::text || '|' || malgre_verifie_ailleurs::text
                          from public.ibans_confirmes where id = r.iban_id), 'true|alice-marqa@exemple.test|ecran|false|false', 'A71-1 : la ligne');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["faux_ailleurs"]'::jsonb, 'A71-1 : journal « malgre_alerte »');
  -- Une seconde fois : déjà vérifié pour lui.
  perform pg_temp.egal((select existait from public.confirmer_iban_alerte(v_x, pg_temp.ib(1), null, 'Encore', '{faux_ailleurs}', 'alice-marqa@exemple.test')), true, 'A71-1 : existait');
  -- Un IBAN jamais saisi pour ce fournisseur : la facture reste obligatoire, avec ou sans l'avertissement.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_y, pg_temp.ib(4), 'Appel', '{faux_ailleurs}', 'alice-marqa@exemple.test'), 'facture_obligatoire');
end $$;

-- A71-1 : n8n (robot_reflets) ne passe jamais, ni par la fonction ni par l'insertion directe.
do $$
declare v_x uuid := pg_temp.nouveau('7500013', 'Saisi n8n MARQA'); v_y uuid := pg_temp.nouveau('7500014', 'Victime n8n MARQA'); v_n int;
begin
  perform public.declarer_iban_faux(v_y, pg_temp.ib(2), null, 'Pas son compte MARQA', 'alice-marqa@exemple.test');
  perform public.saisir_iban(v_x, pg_temp.ib(2), 'alice-marqa@exemple.test');
  v_n := (select count(*)::int from public.ibans_confirmes);
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_x, pg_temp.ib(2), 'Appel', '{faux_ailleurs}', 'n8n'), null); -- pas le droit d'exécuter
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_x, pg_temp.ib(2), 'Appel', 'n8n'), 'sans_facture_personne_seulement');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L)',
    v_x, pg_temp.siren('7500013'), pg_temp.ib(2), 'Par n8n', 'n8n'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A71-1 : n8n n''a rien vérifié');
end $$;

-- A71-1 : le chemin AVEC facture ne change pas (024) : la facture de peupler, son IBAN déjà vérifié pour le fournisseur, rend « existait ».
do $$
declare c record;
begin
  select * into c from ids_a;
  perform pg_temp.egal((select existait from public.confirmer_iban_alerte(c.fournisseur_id, 'FR7630006000011234567890189', c.facture_id, 'Appel', '{faux_ailleurs}', 'alice-marqa@exemple.test')), true,
                       'A71-1 : avec facture, comme avant');
  perform pg_temp.egal((select existait from public.confirmer_iban(c.fournisseur_id, 'FR7630006000011234567890189', c.facture_id, 'Appel', 'alice-marqa@exemple.test')), true,
                       'A71-1 : confirmer_iban avec facture, comme avant');
end $$;

-- ------------------------------------------------------------------ A71-2 : seulement VU sur la facture d'un autre SIREN = suspect dans la base
do $$
declare v_autre text := pg_temp.siren('7500021'); v_z uuid := pg_temp.nouveau('7500022', 'Copieur MARQA'); v_role text := current_user; r record; v_siren_c text := pg_temp.siren('7500023');
begin
  -- Une facture d'un AUTRE SIREN (aucun fournisseur créé pour lui) porte ib(3) : écrite par le robot, comme une facture lue.
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Autre MARQA', 'F-A71', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_autre), 'iban', pg_temp.ib(3)));
  perform pg_temp.redevenir(v_role, 'alice-marqa@exemple.test');
  perform pg_temp.egal(public.code_iban_saisi((select siren from public.fournisseurs where id = v_z), pg_temp.ib(3)), 'vu_ailleurs', 'A71-2 : code_iban_saisi');
  perform pg_temp.egal(public.etat_iban_saisi((select siren from public.fournisseurs where id = v_z), pg_temp.ib(3)), 'suspect', 'A71-2 : etat_iban_saisi');
  perform pg_temp.egal(public.etat_iban_saisi(v_autre, pg_temp.ib(3)), 'a_verifier', 'A71-2 : pour le SIREN de la facture, rien de suspect');
  -- saisir_iban : « suspect », écrit au journal.
  select * into r from public.saisir_iban(v_z, pg_temp.ib(3), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat, 'suspect', 'A71-2 : saisi = suspect');
  perform pg_temp.egal((select apres ->> 'etat' from public.journal_modifications where table_nom = 'ibans_saisis' and enregistrement_id = r.saisie_id and action = 'creation'), 'suspect', 'A71-2 : journal');
  perform pg_temp.egal((select etat || '|' || code || '|' || iban || '|' || fournisseur_id::text from public.v_ibans_saisis_etat where id = r.saisie_id),
                       'suspect|vu_ailleurs|' || pg_temp.ib(3) || '|' || v_z::text, 'A71-2 : la vue');
  -- creer_fournisseur, case « vérifié au téléphone » cochée : jamais vérifié d'office.
  select * into r from public.creer_fournisseur(v_siren_c, 'Création MARQA', null, null, pg_temp.ib(3), true, 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'suspect', 'A71-2 : création = suspect');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(3)), 0, 'A71-2 : rien de vérifié d''office');
  -- Un IBAN saisi sans rien ailleurs : « à vérifier » dans la vue.
  select * into r from public.saisir_iban(v_z, pg_temp.ib(5), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etat || '|' || code from public.v_ibans_saisis_etat where id = r.saisie_id), 'a_verifier|a_verifier', 'A71-2 : à vérifier');
  -- Vérifié pour lui : la vue suit.
  perform public.confirmer_iban(v_z, pg_temp.ib(5), null, 'Appel au 04 00 00 00 05', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etat || '|' || code from public.v_ibans_saisis_etat where id = r.saisie_id), 'verifie|verifie', 'A71-2 : vérifié');
end $$;

-- A71-2 : cloisonnement. L'espace B ne voit aucune ligne de A ; une facture de B qui porte ib(4) ne rend pas suspect un IBAN de A.
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_role text := current_user;
begin
  perform pg_temp.egal((select count(*)::int from public.v_ibans_saisis_etat), 0, 'A71-2 : B ne voit rien de A');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Autre MARQB', 'F-A71-B', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren('7500031')), 'iban', pg_temp.ib(4)));
  perform pg_temp.redevenir(v_role, 'alice-marqb@exemple.test');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare r record;
begin
  select * into r from public.saisir_iban(pg_temp.nouveau('7500032', 'Cloison MARQA'), pg_temp.ib(4), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat, 'a_verifier', 'A71-2 : une facture d''un autre espace ne compte pas');
  perform pg_temp.egal((select count(*)::int from public.v_ibans_saisis_etat), (select count(*)::int from public.ibans_saisis), 'A71-2 : une ligne par IBAN saisi');
end $$;

-- ------------------------------------------------------------------ A71-3 : déjà vérifié pour un autre fournisseur ET sans facture
do $$
declare v_x uuid := pg_temp.nouveau('7500041', 'Saisi ailleurs MARQA'); v_y uuid := pg_temp.nouveau('7500042', 'Titulaire MARQA'); r record; v_n int;
begin
  perform public.saisir_iban(v_y, pg_temp.ib(6), 'alice-marqa@exemple.test');
  perform public.confirmer_iban(v_y, pg_temp.ib(6), null, 'Appel au titulaire', 'alice-marqa@exemple.test');
  select * into r from public.saisir_iban(v_x, pg_temp.ib(6), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select etat || '|' || code from public.v_ibans_saisis_etat where id = r.saisie_id), 'suspect|verifie_ailleurs', 'A71-3 : la vue');
  v_n := (select count(*)::int from public.ibans_confirmes);
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_x, pg_temp.ib(6), 'Appel', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_x, pg_temp.ib(6), 'Appel', '{verifie_ailleurs}', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, null, %L, %L, %L)', v_x, pg_temp.ib(6), 'Appel', '{verifie_ailleurs,faux_ailleurs}', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A71-3 : rien de vérifié');
end $$;

-- ------------------------------------------------------------------ Droits
reset role;
do $$
declare r text;
begin
  foreach r in array array['public', 'robot_reflets', 'indicateurs'] loop
    if has_function_privilege(r, 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE') then raise exception 'Droits : confirmer_iban_alerte ouverte à %', r; end if;
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'EXECUTE')
                       and has_function_privilege('porte', 'public.code_iban_saisi(text, text)', 'EXECUTE')
                       and not has_function_privilege('public', 'public.code_iban_saisi(text, text)', 'EXECUTE'), true, 'Droits des fonctions');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_ibans_saisis_etat', 'SELECT') and not has_table_privilege('porte', 'public.v_ibans_saisis_etat', 'INSERT')
                       and not has_table_privilege('public', 'public.v_ibans_saisis_etat', 'SELECT'), true, 'Droits de la vue');
  perform pg_temp.egal((select coalesce(reloptions::text, '') from pg_class where oid = 'public.v_ibans_saisis_etat'::regclass), '{security_invoker=true}', 'vue en security_invoker');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'aucune fonction security definer');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_sans_facture' and tgenabled = 'O'), 1, 'le déclencheur est toujours là');
end $$;

-- ------------------------------------------------------------------ 033 rejouée sur une base remplie ne change rien
create temp table avant_033 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || iban, ',' order by id) from public.ibans_saisis) as saisis,
         (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) as verifs;
\ir ../migrations/033_iban_saisi_antifraude.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || iban, ',' order by id) from public.ibans_saisis) is not distinct from saisis
                               and (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) is not distinct from verifs
                          from avant_033), true, '033 rejouée ne perd ni n''écrit rien');
end $$;
