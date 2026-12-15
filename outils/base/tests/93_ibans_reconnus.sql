-- 93 : les IBAN RECONNUS (migration 093, PR A2-1). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes alice@exemple.test et bob@exemple.test, Fournisseur A). IBAN d'exemple publics. Exemples à 100 €.
-- Chaque message d'erreur commence par le numéro du critère (A21.1 à A21.12). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

-- Le test COMMENCE par rejouer 007 : 007 redonne des droits à n8n et aux indicateurs sur TOUT (sinon les tests de droits ne prouveraient rien). 093 est rejouée plus bas, APRÈS les essais « sans 093 ».
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- Le detail de l'erreur d'une requête qui doit échouer (« ok » si elle passe ; « sqlstate:… » si l'erreur n'a pas de detail).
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
-- L'état SQL (sqlstate) d'une requête qui doit échouer, ou « ok » : pour les refus des contraintes et des clés, dont le detail n'est pas un code à nous.
create or replace function pg_temp.etat_de(p_sql text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return 'sqlstate:' || sqlstate;
  end;
  return 'ok';
end $$;
-- hors(sql) : joue une requête DE PRÉPARATION avec les déclencheurs des tables de factures coupés (propriétaire seulement : une base d'essai jetable) : fabrique un IBAN de format impossible, un avoir,
-- une facture de test ou archivée ; rien d'autre. Le rôle, la personne et la voie d'avant sont remis.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  reset role;
  alter table public.factures_scans disable trigger user;
  alter table public.factures_identite disable trigger user;
  begin
    execute p_sql;
  exception when others then
    alter table public.factures_scans enable trigger user;
    alter table public.factures_identite enable trigger user;
    execute format('set role %I', v_role);
    raise;
  end;
  alter table public.factures_scans enable trigger user;
  alter table public.factures_identite enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- fa(nom, iban) : une facture « à valider » du Fournisseur A de l'espace courant, lue par le robot (un scan avec extraction) ; p_iban vide = pas d'IBAN lu.
create or replace function pg_temp.fa(p_nom text, p_iban text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7300001' else '7300002' end)))
          || case when p_iban is null then '{}'::jsonb else jsonb_build_object('iban', p_iban) end)
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_f;
end $$;
-- ri(facture, siren, tva) : reconnaître, au nom d'alice (ou de la personne de la session).
create or replace function pg_temp.ri(p_f uuid, p_siren text, p_tva text default null) returns jsonb language sql as $$
  select public.reconnaitre_iban(p_f, p_siren, p_tva, current_setting('app.utilisateur'))
$$;
create temp table t93 (nom text primary key, id uuid, txt text);
grant select, insert, update on t93 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t93 where nom = p $$;
create or replace function pg_temp.txt(p text) returns text language sql as $$ select txt from t93 where nom = p $$;
-- La base retire le droit d'exécuter par défaut (007) : on le redonne aux aides de CE test, et à elles seules (comme aides.inc).
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces, chacun avec ses factures (peupler : F-1 acceptée avec IBAN, F-2 refusée)
reset role;
set role porte;   -- comme le test 02 : la sécurité par ligne s'applique (peupler écrit dans deux espaces)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
select pg_temp.entrer('espace-b', 'bob@exemple.test');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
grant select on ids_a, ids_b to public;
reset role;
do $$
declare v_a text := pg_temp.siren('7300001'); v_b text := pg_temp.siren('7300002');
begin
  insert into t93 values ('SIREN_A', null, v_a), ('SIREN_B', null, v_b), ('IBAN_FR', null, 'FR7630006000011234567890189'), ('IBAN_DE', null, 'DE89370400440532013000'), ('IBAN_FR2', null, 'FR7619901000010000000000113');
end $$;

-- ------------------------------------------------------------------ A21.8 (avant 093 rejouée) : après un rejeu de 007, n8n a des droits sur la table, mais la BASE refuse tout de même
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.ibans_reconnus', 'insert') and has_table_privilege('indicateurs', 'public.v_ibans_reconnus', 'select')
                       and has_function_privilege('robot_reflets', 'public.reconnaitre_iban(uuid, text, text, text, uuid)', 'execute'), true,
                       'A21.9 : (le rejeu de 007 a bien redonné des droits à n8n : les essais qui suivent ne prouvent quelque chose que si c''est vrai)');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := (select facture_id from ids_a); v_siren text := pg_temp.txt('SIREN_A');
begin
  -- n8n (après 007), sa voie : refusée par la fonction.
  set role robot_reflets;
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', v_f, v_siren, 'alice@exemple.test')), 'voie_refusee', 'A21.8 : n8n (voie n8n), fonction : voie refusée même avec le droit rendu');
  -- n8n qui se fait passer pour l'écran : la fonction passe la voie, le CADENAS refuse le robot lui-même.
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', v_f, v_siren, 'alice@exemple.test')), 'iban_hors_fonction', 'A21.8 : un robot qui se dit « écran » est refusé par le cadenas (rôle de robot)');
  -- Écriture directe de n8n, avec ou sans la marque de la fonction posée à la main.
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', v_siren, pg_temp.txt('IBAN_FR'), v_f)), 'iban_hors_fonction',
                       'A21.7 : n8n, insertion directe');
  perform set_config('app.ibans_reconnus_fonction', '1', false);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', v_siren, pg_temp.txt('IBAN_FR'), v_f)), 'iban_hors_fonction',
                       'A21.7 : n8n, insertion directe même avec la marque de la fonction posée à la main');
  perform set_config('app.ibans_reconnus_fonction', '', false);
  reset role;
  foreach v_siren in array array['robot_courrier', 'robot_lecture', 'indicateurs'] loop
    execute format('set role %I', v_siren);
    perform set_config('app.par_ou', 'ecran', false);
    perform set_config('app.ibans_reconnus_fonction', '1', false);
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', pg_temp.txt('SIREN_A'), pg_temp.txt('IBAN_FR'), v_f)) in ('iban_hors_fonction', 'sqlstate:42501'), true,
                         'A21.7 : le rôle ' || v_siren || ' ne peut pas écrire (cadenas ou droit refusé)');
    perform set_config('app.ibans_reconnus_fonction', '', false);
    reset role;
  end loop;
end $$;
-- Le robot n'a rien écrit.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*) from public.ibans_reconnus), 0::bigint, 'A21.8 : aucune ligne écrite par les essais des robots');
end $$;
-- La voie et la personne, côté porte : une voie autre que « ecran », une personne qui n'est pas une adresse.
set role porte;
do $$
declare v_f uuid := (select facture_id from ids_a); v_siren text := pg_temp.txt('SIREN_A'); v_v text;
begin
  foreach v_v in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'n8n', 'base', 'migration', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_v);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', v_f, v_siren, 'alice@exemple.test')), 'voie_refusee', 'A21.8 : la voie « ' || v_v || ' » est refusée par la fonction');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', gen_random_uuid(), 'alice@exemple.test')), 'voie_refusee', 'A21.8 : retirer, la voie « ' || v_v || ' » est refusée');
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', v_f, v_siren, 'n8n')), 'personne_obligatoire', 'A21.8 : « n8n » n''est pas une personne');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', v_f, v_siren, '')), 'personne_obligatoire', 'A21.8 : une personne vide est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', gen_random_uuid(), 'robot:lecture')), 'personne_obligatoire', 'A21.8 : retirer, une personne qui n''est pas une adresse est refusée');
  -- Le cadenas refuse aussi, quand la fonction est contournée (marque posée à la main) : voie, puis personne de la session.
  perform set_config('app.ibans_reconnus_fonction', '1', false);
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', v_siren, pg_temp.txt('IBAN_FR'), v_f)), 'voie_refusee', 'A21.8 : le cadenas refuse la voie assistant');
  perform pg_temp.devant('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', v_siren, pg_temp.txt('IBAN_FR'), v_f)), 'personne_obligatoire', 'A21.8 : le cadenas refuse une session sans personne');
  perform set_config('app.ibans_reconnus_fonction', '', false);
end $$;
reset role;

-- ------------------------------------------------------------------ 093 est (re)jouée (091 et 092 d'abord, comme en production : 007 leur a redonné des droits) ; A21.1 : rejouée deux fois, rien ne change
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/093_ibans_reconnus.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create or replace function pg_temp.empreinte() returns text language sql as $$
  select md5(coalesce((select string_agg(pg_get_functiondef(p.oid), '|' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu', 'ibans_reconnus_garde')), '')
          || coalesce((select string_agg(pg_get_triggerdef(t.oid), '|' order by t.tgname) from pg_trigger t where t.tgrelid = 'public.ibans_reconnus'::regclass and not t.tgisinternal), '')
          || coalesce((select string_agg(pg_get_constraintdef(c.oid), '|' order by c.conname) from pg_constraint c where c.conrelid = 'public.ibans_reconnus'::regclass), '')
          || coalesce((select string_agg(indexdef, '|' order by indexname) from pg_indexes where schemaname = 'public' and tablename = 'ibans_reconnus'), '')
          || coalesce((select pg_get_viewdef('public.v_ibans_reconnus'::regclass)), '')
          || coalesce((select relacl::text from pg_class where oid = 'public.ibans_reconnus'::regclass), '') || coalesce((select relacl::text from pg_class where oid = 'public.v_ibans_reconnus'::regclass), '')
          || coalesce((select string_agg(coalesce(p.proacl::text, ''), '|' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu', 'ibans_reconnus_garde')), ''))
$$;
grant execute on function pg_temp.empreinte() to public;
do $$
begin
  perform pg_temp.egal(to_regclass('public.ibans_reconnus') is not null and to_regclass('public.v_ibans_reconnus') is not null
                       and to_regprocedure('public.reconnaitre_iban(uuid, text, text, text, uuid)') is not null and to_regprocedure('public.retirer_iban_reconnu(uuid, text, uuid)') is not null, true,
                       'A21.1 : la table, la vue et les deux fonctions existent');
  insert into t93 values ('EMPREINTE', null, pg_temp.empreinte());
end $$;
\ir ../migrations/093_ibans_reconnus.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.empreinte(), pg_temp.txt('EMPREINTE'), 'A21.1 : 093 rejouée une deuxième fois : rien ne change (fonctions, déclencheur, contraintes, index, vue, droits)');
  perform pg_temp.egal((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu')), 2::bigint, 'A21.1 : une seule version de chaque fonction');
  perform pg_temp.egal((select count(*) from pg_proc p, unnest(p.proargnames) n where p.proname = 'reconnaitre_iban' and n = 'p_iban'), 0::bigint, 'A21.2 : reconnaitre_iban n''a aucun paramètre p_iban (aucun IBAN ne voyage)');
  perform pg_temp.egal((select count(*) from pg_proc p, unnest(p.proargnames) n where p.proname = 'reconnaitre_iban' and n in ('p_cree_le', 'p_reconnu_le', 'p_le')), 0::bigint, 'A21.2 : aucun paramètre ne permet d''imposer la date');
  perform pg_temp.egal((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu', 'ibans_reconnus_garde') and p.prosecdef), 0::bigint, 'A21.1 : aucune fonction « security definer »');
end $$;

-- ------------------------------------------------------------------ A21.2 : reconnaître écrit l'IBAN LU sur la facture ; la date vient de la base ; la valeur lue n'est pas touchée
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table avant_lu as select f.id, f.iban_normalise, f.extraction::text as extraction, f.statut::text as statut from public.factures f;
grant select on avant_lu to public;
set role porte;
do $$
declare v_f uuid := (select facture_id from ids_a); v_r jsonb; v_l record;
begin
  v_r := pg_temp.ri(v_f, pg_temp.txt('SIREN_A'));
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.2 : première reconnaissance : pas « déjà reconnu »');
  select * into v_l from public.ibans_reconnus where id = (v_r ->> 'id')::uuid;
  perform pg_temp.egal(v_l.iban_normalise, (select iban_normalise from public.factures where id = v_f), 'A21.2 : l''IBAN écrit est celui LU sur la facture');
  perform pg_temp.egal(v_l.iban_normalise, pg_temp.txt('IBAN_FR'), 'A21.2 : (l''IBAN de la facture d''essai)');
  perform pg_temp.egal(v_l.fournisseur_siren, pg_temp.txt('SIREN_A'), 'A21.2 : la clé du fournisseur est le SIREN donné');
  perform pg_temp.egal(v_l.fournisseur_tva_ue is null, true, 'A21.2 : pas de numéro de TVA de l''UE');
  perform pg_temp.egal(v_l.facture_id, v_f, 'A21.2 : la facture qui a servi est notée');
  perform pg_temp.egal(v_l.cree_par, 'alice@exemple.test', 'A21.2 : reconnu par la personne de la requête');
  perform pg_temp.egal(v_l.par_ou, 'ecran', 'A21.2 : par où = écran');
  perform pg_temp.egal(v_l.cree_le > now() - interval '5 minutes' and v_l.cree_le <= now(), true, 'A21.2 : la date vient de l''horloge de la base');
  perform pg_temp.egal(v_l.archive_le is null and v_l.archive_par is null, true, 'A21.2 : active (ni retirée)');
  insert into t93 values ('RECO1', v_l.id, null);
  -- La valeur lue n'a pas bougé (extraction, IBAN lu, statut).
  perform pg_temp.egal((select count(*) from public.factures f join avant_lu a on a.id = f.id where f.iban_normalise is distinct from a.iban_normalise or f.extraction::text is distinct from a.extraction or f.statut::text is distinct from a.statut), 0::bigint,
                       'A21.2 : factures.iban_normalise, extraction et statut n''ont pas changé (la valeur lue n''est jamais écrasée)');
  perform pg_temp.egal((select count(*) >= 1 from public.journal_modifications j where j.table_nom = 'ibans_reconnus' and j.enregistrement_id = v_l.id and j.qui = 'alice@exemple.test'), true, 'A21.2 : le journal garde qui a reconnu');
end $$;
-- La date ne s'impose pas par la table : refusé (écriture directe) ; même avec la marque de la fonction, le socle remet l'heure de la base.
do $$
declare v_f uuid := (select facture_id from ids_b);
begin
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_tva_ue, iban_normalise, facture_id, cree_le) values (%L, %L, %L, %L)', 'FR12345678901', pg_temp.txt('IBAN_DE'), (select facture_id from ids_a), '2020-01-01')),
                       'iban_hors_fonction', 'A21.2 : imposer cree_le par la table est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set cree_le = %L where id = %L', '2020-01-01', pg_temp.id('RECO1'))), 'iban_hors_fonction', 'A21.2 : modifier cree_le par la table est refusé');
end $$;
reset role;

-- ------------------------------------------------------------------ A21.3 : les refus (aucune ligne écrite)
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_sans_iban uuid := pg_temp.fa('F-SANS-IBAN', null); v_mauvais uuid := pg_temp.fa('F-IBAN-FAUX', 'FR7630006000011234567890189'); v_test uuid := pg_temp.fa('F-TEST', 'FR7630006000011234567890189');
  v_avoir uuid := pg_temp.fa('F-AVOIR', 'FR7630006000011234567890189'); v_bon uuid := pg_temp.fa('F-A-VALIDER', 'FR7630006000011234567890189');
begin
  insert into t93 values ('F_SANS_IBAN', v_sans_iban, null), ('F_MAUVAIS', v_mauvais, null), ('F_TEST', v_test, null), ('F_AVOIR', v_avoir, null), ('F_BON', v_bon, null);
  perform pg_temp.hors(format('update public.factures_scans set iban_normalise = %L where facture_id = %L', 'FR76', v_mauvais));
  perform pg_temp.hors(format('update public.factures_identite set test = true where id = %L', v_test));
  perform pg_temp.hors(format('update public.factures_scans set type_document = %L where facture_id = %L', 'avoir', v_avoir));
  perform pg_temp.egal((select iban_normalise is null from public.factures where id = v_sans_iban), true, 'A21.3 : (la facture sans IBAN est bien sans IBAN)');
end $$;
set role porte;
do $$
declare n_avant bigint := (select count(*) from public.ibans_reconnus); v_siren text := pg_temp.txt('SIREN_A');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', gen_random_uuid(), v_siren, 'alice@exemple.test')), 'facture_introuvable', 'A21.3 : facture introuvable');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_SANS_IBAN'), v_siren, 'alice@exemple.test')), 'iban_non_reconnaissable', 'A21.3 : IBAN absent');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_MAUVAIS'), v_siren, 'alice@exemple.test')), 'iban_non_reconnaissable', 'A21.3 : IBAN de format impossible');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, null, null, %L)', pg_temp.id('F_BON'), 'alice@exemple.test')), 'fournisseur_non_identifie', 'A21.3 : fournisseur non identifié (aucune clé)');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, %L, %L)', pg_temp.id('F_BON'), '', '   ', 'alice@exemple.test')), 'fournisseur_non_identifie', 'A21.3 : fournisseur non identifié (clés vides)');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, %L, %L)', pg_temp.id('F_BON'), v_siren, 'FR12345678901', 'alice@exemple.test')), 'cle_fournisseur_invalide', 'A21.3 : les deux clés à la fois sont refusées');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_BON'), '12AB', 'alice@exemple.test')), 'cle_fournisseur_invalide', 'A21.3 : un SIREN qui n''a pas 9 chiffres est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, null, %L, %L)', pg_temp.id('F_BON'), 'F', 'alice@exemple.test')), 'cle_fournisseur_invalide', 'A21.3 : un numéro de TVA mal formé est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', (select facture_refusee_id from ids_a), v_siren, 'alice@exemple.test')), 'facture_refusee', 'A21.3 : facture refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_TEST'), v_siren, 'alice@exemple.test')), 'facture_de_test', 'A21.3 : facture de test');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_AVOIR'), v_siren, 'alice@exemple.test')), 'facture_avoir', 'A21.3 : avoir');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus), n_avant, 'A21.3 : aucun refus n''a écrit une ligne');
  -- Un refus du CADENAS dans le bloc d'écriture (session « n8n », voie écran, p_qui = une adresse : la fonction passe jusqu'à l'insertion) : la marque est bien reposée à vide.
  perform pg_temp.devant('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_BON'), v_siren, 'alice@exemple.test')), 'personne_obligatoire', 'A21.3 : la personne donnée n''est pas celle de la session : refusée');
  perform pg_temp.egal((select current_setting('app.ibans_reconnus_fonction', true)), '', 'A21.3 : aucune marque de la fonction ne reste posée après un refus');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- Le SIREN reçu doit être celui de la facture (I2).
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', pg_temp.id('F_BON'), pg_temp.txt('SIREN_B'), 'alice@exemple.test')), 'cle_fournisseur_differente', 'A21.3 : le SIREN d''un autre fournisseur est refusé par la base');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus), n_avant, 'A21.3 : (toujours aucune ligne écrite)');
end $$;
reset role;

-- ------------------------------------------------------------------ A21.4 : permis sur « à valider » et sur « acceptée » archivée ; A21.10 : clés et espaces
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_r jsonb;
begin
  -- « à valider » : la facture F_BON a le même IBAN que F-1 pour le MÊME fournisseur : déjà reconnu (rien d'écrit) ; avec un autre IBAN de l'espace, une nouvelle reconnaissance.
  perform pg_temp.egal(pg_temp.ri(pg_temp.id('F_BON'), pg_temp.txt('SIREN_A')) ->> 'deja_reconnu', 'true', 'A21.5 : le même fournisseur et le même IBAN, par une autre facture : déjà reconnu');
  perform pg_temp.egal((select statut::text from public.factures where id = pg_temp.id('F_BON')), 'a_valider', 'A21.4 : (la facture d''essai est à valider)');
end $$;
reset role;
do $$
declare v_dif uuid;
begin
  -- Une autre facture à valider, d'un autre IBAN (DE) : reconnue pour la même clé de fournisseur.
  v_dif := pg_temp.fa('F-IBAN-DE', 'DE89370400440532013000');
  insert into t93 values ('F_DE', v_dif, null);
end $$;
set role porte;
do $$
declare v_r jsonb;
begin
  v_r := pg_temp.ri(pg_temp.id('F_DE'), pg_temp.txt('SIREN_A'));
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.4 : permis sur une facture « à valider »');
  insert into t93 values ('RECO_DE', (v_r ->> 'id')::uuid, null);
  perform pg_temp.egal((select iban_normalise from public.ibans_reconnus where id = (v_r ->> 'id')::uuid), pg_temp.txt('IBAN_DE'), 'A21.4 : l''IBAN reconnu est celui de CETTE facture');
end $$;
reset role;
-- A21.10 : le même IBAN (celui de F-1) pour un AUTRE fournisseur (numéro de TVA de l'UE) : une autre reconnaissance, qui n'apparaît pas pour le premier.
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_r jsonb;
begin
  v_r := pg_temp.ri((select facture_id from ids_a), null, 'fr 12 345678901');
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.10 : le même IBAN pour un autre fournisseur est une nouvelle reconnaissance');
  insert into t93 values ('RECO_TVA', (v_r ->> 'id')::uuid, null);
  perform pg_temp.egal((select fournisseur_tva_ue from public.ibans_reconnus where id = (v_r ->> 'id')::uuid), 'FR12345678901', 'A21.10 : le numéro de TVA est rangé en majuscules, sans espace');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where fournisseur_siren = pg_temp.txt('SIREN_A') and iban_normalise = pg_temp.txt('IBAN_FR')), 1::bigint, 'A21.10 : pour le fournisseur X (SIREN), une reconnaissance de cet IBAN');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where fournisseur_tva_ue = 'FR12345678901' and iban_normalise = pg_temp.txt('IBAN_FR')), 1::bigint, 'A21.10 : pour le fournisseur Y (TVA), une autre');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where fournisseur_siren = pg_temp.txt('SIREN_A') and iban_normalise = pg_temp.txt('IBAN_DE')), 1::bigint, 'A21.10 : l''IBAN DE n''est reconnu que pour la facture qui l''a porté');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where fournisseur_tva_ue = 'FR12345678901' and iban_normalise = pg_temp.txt('IBAN_DE')), 0::bigint, 'A21.10 : un IBAN reconnu pour X n''apparaît pas pour Y');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus), 3::bigint, 'A21.10 : trois reconnaissances actives dans l''espace A');
  -- La même clé avec deux écritures du numéro de TVA est une seule reconnaissance (idempotence sur la clé normalisée).
  perform pg_temp.egal(pg_temp.ri((select facture_id from ids_a), null, 'FR12345678901') ->> 'deja_reconnu', 'true', 'A21.5 : la clé normalisée est la même : déjà reconnu');
end $$;
reset role;
-- Un autre espace : il ne voit rien de A, reconnaît pour lui, et la facture de A lui est introuvable.
select pg_temp.devant('espace-b', 'bob@exemple.test');
set role porte;
do $$
declare v_r jsonb;
begin
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus), 0::bigint, 'A21.10 : l''espace B ne voit aucune reconnaissance de l''espace A');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, %L, null, %L)', (select facture_id from ids_a), pg_temp.txt('SIREN_B'), 'bob@exemple.test')), 'facture_introuvable', 'A21.10 : la facture de l''espace A est introuvable depuis l''espace B');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', pg_temp.id('RECO1'), 'bob@exemple.test')), 'introuvable', 'A21.10 : la reconnaissance de l''espace A est introuvable depuis l''espace B');
  v_r := pg_temp.ri((select facture_id from ids_b), pg_temp.txt('SIREN_B'));
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.10 : le même IBAN, dans l''espace B : une reconnaissance à lui');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus), 1::bigint, 'A21.10 : l''espace B voit la sienne seulement');
  perform pg_temp.egal((select cree_par from public.v_ibans_reconnus), 'bob@exemple.test', 'A21.10 : reconnue par bob');
end $$;
reset role;

-- ------------------------------------------------------------------ A21.4 (suite) : une facture « acceptée » ARCHIVÉE permet de reconnaître
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.hors(format('update public.factures_identite set archive_le = now(), archive_par = %L where id = %L', 'alice@exemple.test', (select facture_id from ids_a)));
  perform pg_temp.egal((select archivee_le is not null and statut::text = 'acceptee' from public.factures where id = (select facture_id from ids_a)), true, 'A21.4 : (la facture F-1 est acceptée et archivée)');
end $$;
set role porte;
do $$
declare v_r jsonb;
begin
  -- Un fournisseur Z (autre numéro de TVA) : la reconnaissance est écrite à partir d'une facture acceptée archivée.
  v_r := pg_temp.ri((select facture_id from ids_a), null, 'BE0123456789');
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.4 : permis sur une facture « acceptée » archivée');
  insert into t93 values ('RECO_BE', (v_r ->> 'id')::uuid, null);
end $$;
reset role;

-- ------------------------------------------------------------------ A21.5 : idempotence et unicité
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_a jsonb; v_b jsonb; n bigint;
begin
  select count(*) into n from public.ibans_reconnus;
  v_a := pg_temp.ri(pg_temp.id('F_BON'), pg_temp.txt('SIREN_A'));
  v_b := pg_temp.ri(pg_temp.id('F_BON'), pg_temp.txt('SIREN_A'));
  perform pg_temp.egal(v_a ->> 'deja_reconnu', 'true', 'A21.5 : deux appels : le premier dit déjà reconnu (F-1 l''a reconnu)');
  perform pg_temp.egal((v_a ->> 'id')::uuid, pg_temp.id('RECO1'), 'A21.5 : il rend la reconnaissance existante');
  perform pg_temp.egal(v_b, v_a, 'A21.5 : le deuxième appel rend la même chose');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus), n, 'A21.5 : rien n''est écrit par un appel répété');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where fournisseur_siren = pg_temp.txt('SIREN_A') and iban_normalise = pg_temp.txt('IBAN_FR')), 1::bigint, 'A21.5 : une seule reconnaissance active');
end $$;
reset role;
-- Deux appels simultanés : la base les fait passer l'un après l'autre (verrou) ; et, en dernier recours, l'index unique refuse une deuxième ligne active (essayé par le propriétaire avec la marque de la fonction).
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform set_config('app.ibans_reconnus_fonction', '1', false);
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', pg_temp.txt('SIREN_A'), pg_temp.txt('IBAN_FR'), (select facture_id from ids_a))), 'sqlstate:23505',
                       'A21.5 : l''index unique refuse une deuxième reconnaissance active du même IBAN pour le même fournisseur');
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (fournisseur_tva_ue, iban_normalise, facture_id) values (%L, %L, %L)', 'FR12345678901', pg_temp.txt('IBAN_FR'), (select facture_id from ids_a))), 'sqlstate:23505',
                       'A21.5 : l''index unique vaut aussi pour la clé « numéro de TVA » (deux clés vides ne se confondent pas)');
  -- Les contraintes de la table (par le propriétaire, marque posée, voie et personne justes : seul le contrôle de la table parle).
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (fournisseur_siren, fournisseur_tva_ue, iban_normalise, facture_id) values (%L, %L, %L, %L)', pg_temp.txt('SIREN_A'), 'FR12345678901', pg_temp.txt('IBAN_FR2'), (select facture_id from ids_a))), 'sqlstate:23514', 'A21.5 : les deux clés à la fois : refusé par la table');
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (iban_normalise, facture_id) values (%L, %L)', pg_temp.txt('IBAN_FR2'), (select facture_id from ids_a))), 'sqlstate:23514', 'A21.5 : aucune clé : refusé par la table');
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', pg_temp.txt('SIREN_A'), 'pas un iban', (select facture_id from ids_a))), 'sqlstate:23514', 'A21.5 : un IBAN de forme impossible : refusé par la table');
  perform pg_temp.egal(pg_temp.etat_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', pg_temp.txt('SIREN_A'), pg_temp.txt('IBAN_FR2'), gen_random_uuid())), 'sqlstate:23503', 'A21.5 : une facture qui n''existe pas : refusé par la clé étrangère');
  perform set_config('app.ibans_reconnus_fonction', '', false);
end $$;

-- ------------------------------------------------------------------ A21.6 : retirer ; retirer deux fois ; reconnaître à nouveau
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_n bigint; v_l record; v_r jsonb;
begin
  select count(*) into v_n from public.ibans_reconnus;
  perform pg_temp.egal(public.retirer_iban_reconnu(pg_temp.id('RECO_BE'), 'alice@exemple.test'), pg_temp.id('RECO_BE'), 'A21.6 : retirer rend l''identifiant');
  select * into v_l from public.ibans_reconnus where id = pg_temp.id('RECO_BE');
  perform pg_temp.egal(v_l.archive_le is not null and v_l.archive_par = 'alice@exemple.test', true, 'A21.6 : archive_le et archive_par sont remplis (posés par la base)');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus), v_n, 'A21.6 : la ligne est conservée (aucun effacement)');
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus where id = pg_temp.id('RECO_BE')), 0::bigint, 'A21.6 : la vue ne la montre plus');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', pg_temp.id('RECO_BE'), 'alice@exemple.test')), 'deja_retire', 'A21.6 : retirer deux fois : déjà retiré');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', gen_random_uuid(), 'alice@exemple.test')), 'introuvable', 'A21.6 : retirer une reconnaissance qui n''existe pas : introuvable');
  perform pg_temp.egal((select count(*) from public.journal_modifications j where j.table_nom = 'ibans_reconnus' and j.enregistrement_id = pg_temp.id('RECO_BE') and j.action = 'desactivation' and j.qui = 'alice@exemple.test'), 1::bigint, 'A21.6 : le journal garde qui a retiré');
  -- Reconnaître à nouveau après le retrait : une NOUVELLE ligne active, l'ancienne reste.
  v_r := pg_temp.ri((select facture_id from ids_a), null, 'BE0123456789');
  perform pg_temp.egal((v_r ->> 'deja_reconnu')::boolean, false, 'A21.6 : reconnaître à nouveau après un retrait écrit une reconnaissance');
  perform pg_temp.egal((v_r ->> 'id')::uuid <> pg_temp.id('RECO_BE'), true, 'A21.6 : c''est une NOUVELLE ligne');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus where fournisseur_tva_ue = 'BE0123456789'), 2::bigint, 'A21.6 : l''ancienne ligne reste, avec la nouvelle');
  perform pg_temp.egal((select count(*) from public.ibans_reconnus where fournisseur_tva_ue = 'BE0123456789' and archive_le is null), 1::bigint, 'A21.6 : une seule est active');
  update t93 set id = (v_r ->> 'id')::uuid where nom = 'RECO_BE';
end $$;
reset role;

-- ------------------------------------------------------------------ A21.7 : le cadenas (insert, update, delete directs ; identité figée ; retrait une fois)
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_f uuid := (select facture_id from ids_a); v_id uuid := pg_temp.id('RECO1');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ibans_reconnus (fournisseur_siren, iban_normalise, facture_id) values (%L, %L, %L)', pg_temp.txt('SIREN_A'), pg_temp.txt('IBAN_FR2'), v_f)), 'iban_hors_fonction', 'A21.7 : insert direct refusé (porte)');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set archive_le = now() where id = %L', v_id)), 'iban_hors_fonction', 'A21.7 : update direct (retrait) refusé (porte)');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set iban_normalise = %L where id = %L', pg_temp.txt('IBAN_FR2'), v_id)), 'iban_hors_fonction', 'A21.7 : update direct de l''IBAN refusé (porte)');
  perform pg_temp.egal(pg_temp.detail_de(format('delete from public.ibans_reconnus where id = %L', v_id)), 'sqlstate:42501', 'A21.7 : delete direct refusé (porte n''a pas ce droit)');
  perform pg_temp.egal(pg_temp.detail_de('truncate public.ibans_reconnus'), 'sqlstate:42501', 'A21.7 : truncate refusé (porte)');
end $$;
reset role;
-- Un rôle de robot (n8n, rendu des droits par 007) qui se dit « écran » ne peut pas retirer : refusé (cadenas), la ligne reste active.
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role robot_reflets;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_iban_reconnu(%L, %L)', pg_temp.id('RECO1'), 'alice@exemple.test')) in ('iban_hors_fonction', 'sqlstate:42501'), true, 'A21.8 : un robot ne peut pas retirer une reconnaissance (cadenas ou droit refusé)');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select archive_le is null from public.ibans_reconnus where id = pg_temp.id('RECO1')), true, 'A21.8 : (la reconnaissance est toujours active après la tentative du robot)');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
-- Le propriétaire lui-même : delete et truncate refusés par le socle ; update direct refusé par le cadenas.
do $$
declare v_id uuid := pg_temp.id('RECO1');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('delete from public.ibans_reconnus where id = %L', v_id)), 'suppression_interdite', 'A21.7 : delete refusé même pour le propriétaire (le socle)');
  perform pg_temp.egal(pg_temp.detail_de('truncate public.ibans_reconnus'), 'suppression_interdite', 'A21.7 : truncate refusé même pour le propriétaire (le socle)');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set iban_normalise = %L where id = %L', pg_temp.txt('IBAN_FR2'), v_id)), 'iban_hors_fonction', 'A21.7 : update direct refusé, propriétaire compris');
  -- Les colonnes d'identité ne changent JAMAIS, même par un chemin qui a la marque de la fonction et la bonne voie.
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.ibans_reconnus_fonction', '1', false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set iban_normalise = %L where id = %L', pg_temp.txt('IBAN_FR2'), v_id)), 'cle_metier_figee', 'A21.7 : l''IBAN ne change jamais');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set fournisseur_siren = %L where id = %L', pg_temp.txt('SIREN_B'), v_id)), 'cle_metier_figee', 'A21.7 : le SIREN ne change jamais');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set fournisseur_siren = null, fournisseur_tva_ue = %L where id = %L', 'FR12345678901', v_id)), 'cle_metier_figee', 'A21.7 : la clé du fournisseur ne change jamais');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set facture_id = %L where id = %L', pg_temp.id('F_BON'), v_id)), 'cle_metier_figee', 'A21.7 : la facture ne change jamais');
  perform pg_temp.egal((select cree_par from public.ibans_reconnus where id = v_id), 'alice@exemple.test', 'A21.7 : cree_par est intact');
  -- Un retrait ne se défait jamais, ne se refait jamais.
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set archive_le = null, archive_par = null where id = %L', (select id from public.ibans_reconnus where fournisseur_tva_ue = 'BE0123456789' and archive_le is not null))), 'iban_retrait_seul', 'A21.7 : un retrait ne se défait pas');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set archive_le = now() where id = %L', (select id from public.ibans_reconnus where fournisseur_tva_ue = 'BE0123456789' and archive_le is not null))), 'iban_retrait_seul', 'A21.7 : un retrait ne se refait pas');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.ibans_reconnus set par_ou = %L where id = %L', 'ecran', v_id)), 'iban_retrait_seul', 'A21.7 : aucun autre changement que le retrait (pas de modification sans retrait)');
  perform set_config('app.ibans_reconnus_fonction', '', false);
  perform set_config('app.par_ou', '', false);
end $$;

-- ------------------------------------------------------------------ A21.9 : droits, rôle par rôle (093 vient d'être rejouée APRÈS 007)
do $$
declare v_r text; v_o text; v_acl text; v_vue text;
begin
  select string_agg((case a.grantee when 0 then 'public' else a.grantee::regrole::text end) || ':' || a.privilege_type, ',' order by a.privilege_type) into v_acl
    from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.ibans_reconnus'::regclass and a.grantee <> c.relowner;
  perform pg_temp.egal(v_acl, 'porte:INSERT,porte:SELECT,porte:UPDATE', 'A21.9 : la table : porte lit, insère et modifie (par les fonctions) ; personne d''autre ; jamais de delete');
  select string_agg((case a.grantee when 0 then 'public' else a.grantee::regrole::text end) || ':' || a.privilege_type, ',' order by a.privilege_type) into v_vue
    from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.v_ibans_reconnus'::regclass and a.grantee <> c.relowner;
  perform pg_temp.egal(v_vue, 'porte:SELECT', 'A21.9 : la vue : porte seulement, en lecture');
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_o in array array['ibans_reconnus', 'v_ibans_reconnus'] loop
      perform pg_temp.egal(has_table_privilege(v_r, 'public.' || v_o, 'select') or has_table_privilege(v_r, 'public.' || v_o, 'insert') or has_table_privilege(v_r, 'public.' || v_o, 'update')
                           or has_table_privilege(v_r, 'public.' || v_o, 'delete'), false, 'A21.9 : après 093 rejouée, ' || v_r || ' n''a aucun droit sur ' || v_o);
    end loop;
    perform pg_temp.egal(has_function_privilege(v_r, 'public.reconnaitre_iban(uuid, text, text, text, uuid)', 'execute') or has_function_privilege(v_r, 'public.retirer_iban_reconnu(uuid, text, uuid)', 'execute')
                         or has_function_privilege(v_r, 'public.ibans_reconnus_garde()', 'execute'), false, 'A21.9 : après 093 rejouée, ' || v_r || ' n''a aucun droit sur les fonctions');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.reconnaitre_iban(uuid, text, text, text, uuid)', 'execute') and has_function_privilege('porte', 'public.retirer_iban_reconnu(uuid, text, uuid)', 'execute'), true, 'A21.9 : porte exécute les deux fonctions');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ibans_reconnus_garde()', 'execute'), false, 'A21.9 : porte n''exécute pas la fonction du cadenas');
  perform pg_temp.egal((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu', 'ibans_reconnus_garde')
                          and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')), 0::bigint, 'A21.9 : « public » n''exécute aucune des trois fonctions');
end $$;
-- Les robots, rôle par rôle, ne lisent ni la vue ni la table (droit refusé, pas une liste vide).
do $$
declare v_r text;
begin
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    execute format('set role %I', v_r);
    perform pg_temp.egal(pg_temp.detail_de('select count(*) from public.v_ibans_reconnus'), 'sqlstate:42501', 'A21.9 : ' || v_r || ' ne lit pas la vue');
    perform pg_temp.egal(pg_temp.detail_de('select count(*) from public.ibans_reconnus'), 'sqlstate:42501', 'A21.9 : ' || v_r || ' ne lit pas la table');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.reconnaitre_iban(%L, null, %L, %L)', (select facture_id from ids_a), 'FR12345678901', 'alice@exemple.test')), 'sqlstate:42501', 'A21.9 : ' || v_r || ' n''appelle pas la fonction');
    reset role;
  end loop;
end $$;

-- ------------------------------------------------------------------ A21.11 : le mode d'emploi est rempli (le test 14 l'essaie colonne par colonne)
do $$
declare v_manque text;
begin
  perform pg_temp.egal((select count(*) from pg_temp.registre() r where r.nom_table = 'ibans_reconnus' and r.explication is not null and char_length(r.explication) > 20), 1::bigint, 'A21.11 : la table est au registre, avec son explication');
  perform pg_temp.egal((select count(*) from pg_temp.mode_objets() o where o.objet = 'ibans_reconnus' and not o.creer and o.phrase_sans_creer is not null), 1::bigint, 'A21.11 : le mode d''emploi dit qu''on ne crée pas à la main, avec sa phrase');
  select string_agg(a.attname, ', ') into v_manque
    from pg_attribute a where a.attrelid = 'public.ibans_reconnus'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_temp.mode_champs() c where c.objet = 'ibans_reconnus' and c.champ = a.attname);
  perform pg_temp.egal(v_manque, null, 'A21.11 : chaque colonne a sa ligne du mode d''emploi (manque : ' || coalesce(v_manque, '') || ')');
  perform pg_temp.egal((select string_agg(c.champ || '=' || c.modifiable, ', ') from pg_temp.mode_champs() c where c.objet = 'ibans_reconnus' and c.modifiable <> 'non'), null, 'A21.11 : aucune colonne ne se modifie à la main');
end $$;

-- ------------------------------------------------------------------ A21.12 : le retour arrière ne retire que les droits de porte ; aucune ligne perdue ; rejouer 093 remet tout
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table avant_revenir as select count(*)::bigint as n, count(*) filter (where archive_le is null)::bigint as actives from public.ibans_reconnus where espace_id = public.espace_courant();
grant select on avant_revenir to public;
\ir ../scripts/093-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_acl text;
begin
  select string_agg((case a.grantee when 0 then 'public' else a.grantee::regrole::text end) || ':' || a.privilege_type, ',' order by a.privilege_type) into v_acl
    from pg_class c, aclexplode(c.relacl) a where c.oid in ('public.ibans_reconnus'::regclass, 'public.v_ibans_reconnus'::regclass) and a.grantee <> c.relowner;
  perform pg_temp.egal(v_acl, null, 'A21.12 : après le retour arrière, plus aucun droit pour porte (ni personne) sur la table et la vue');
  perform pg_temp.egal(has_function_privilege('porte', 'public.reconnaitre_iban(uuid, text, text, text, uuid)', 'execute') or has_function_privilege('porte', 'public.retirer_iban_reconnu(uuid, text, uuid)', 'execute'), false, 'A21.12 : porte n''exécute plus les fonctions');
  perform pg_temp.egal((select n from avant_revenir), (select count(*) from public.ibans_reconnus where espace_id = public.espace_courant()), 'A21.12 : aucune ligne perdue');
  perform pg_temp.egal((select actives from avant_revenir), (select count(*) from public.ibans_reconnus where archive_le is null and espace_id = public.espace_courant()), 'A21.12 : aucune reconnaissance n''a changé d''état');
  perform pg_temp.egal(to_regclass('public.ibans_reconnus') is not null and to_regprocedure('public.reconnaitre_iban(uuid, text, text, text, uuid)') is not null, true, 'A21.12 : la table et les fonctions sont toujours là (jamais « retirer la table »)');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de('select count(*) from public.v_ibans_reconnus'), 'sqlstate:42501', 'A21.12 : porte ne lit plus la vue après le retour arrière');
end $$;
reset role;
\ir ../migrations/093_ibans_reconnus.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*) from public.v_ibans_reconnus), (select actives from avant_revenir), 'A21.12 : rejouer 093 remet les droits : la vue relit les reconnaissances');
  perform pg_temp.egal(pg_temp.ri((select facture_id from ids_a), pg_temp.txt('SIREN_A')) ->> 'deja_reconnu', 'true', 'A21.12 : et la fonction marche de nouveau');
end $$;
reset role;
select pg_temp.entrer(null, null);
