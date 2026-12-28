-- 213 : le client d'un chantier est une fiche du répertoire. Données INVENTÉES seulement, montants à partir de 100 €.
\ir aides.inc
set lock_timeout = '20s';
create temp table t213 (nom text primary key, id uuid);
grant select, insert on t213 to public;
create or replace function pg_temp.id(p_nom text) returns uuid language sql as $$ select id from t213 where nom = p_nom $$;
create or replace function pg_temp.modifier(p_ch text, p_champs jsonb) returns void language sql as $$
  select public.modifier_chantier(pg_temp.id(p_ch), p_champs, 'alice@exemple.test') $$;
create or replace function pg_temp.refus(p_champs jsonb, p_detail text, p_ch text default 'ch1') returns void language plpgsql as $$
begin
  perform pg_temp.doit_echouer(format('select pg_temp.modifier(%L, %L::jsonb)', p_ch, p_champs), p_detail);
end $$;
-- « client | organisation | personne | contact » d'un chantier.
create or replace function pg_temp.etat(p_ch text) returns text language sql as $$
  select coalesce(c.client, '-') || '|' || coalesce((select nom from t213 where id = c.organisation_id), '-') || '|' || coalesce((select nom from t213 where id = c.personne_id), '-')
         || '|' || coalesce((select nom from t213 where id = c.contact_personne_id), '-') from public.chantiers c where c.id = pg_temp.id(p_ch) $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.entrer('espace-a', 'alice@exemple.test');
set app.par_ou = 'ecran';
set role porte;
select public.crmsql_poser_etiquettes_protegees();
do $$
declare v_ent uuid; v_part uuid; q text := 'alice@exemple.test';
begin
  select id into v_ent from public.crmsql_etiquettes where code = 'client_entreprise';
  select id into v_part from public.crmsql_etiquettes where code = 'client_particulier';
  insert into t213 values ('org1', public.crmsql_creer_organisation('Société Alpha', null, null, null, '01 02 03 04 05', null, null, null, null, array[v_ent], false, q, null));
  insert into t213 values ('org2', public.crmsql_creer_organisation('Société Beta', null, null, null, null, null, null, null, null, array[v_ent], false, q, null));
  insert into t213 values ('per1', public.crmsql_creer_personne('Camille Test', null, null, null, null, null, null, null, array[v_part], false, q, null));
  insert into t213 values ('contact1', public.crmsql_creer_personne('Dominique Test', pg_temp.id('org1'), null, null, null, null, null, null, array[v_part], false, q, null));
  insert into t213 values ('ch1', public.creer_chantier('Chantier Un', null, 'Nom à la main', null, 100, null, null, null, q));
  insert into t213 values ('ch2', public.creer_chantier('Chantier Deux', null, null, null, 200, null, null, null, q));
end $$;

-- Non relié : rien ne change, le nom s'écrit encore ; la vue est vide.
select pg_temp.egal(pg_temp.etat('ch1'), 'Nom à la main|-|-|-', 'non relié');
select pg_temp.egal((select count(*)::int from public.v_chantiers_fiche_client), 0, 'vue vide');
select pg_temp.modifier('ch1', '{"client": "Autre nom"}');
select pg_temp.modifier('ch1', '{"organisation_id": null}');
select pg_temp.egal(pg_temp.etat('ch1'), 'Autre nom|-|-|-', 'retirer un lien absent ne vide pas le nom');

-- Poser une fiche copie son nom ; contact ; lecture par la vue.
select pg_temp.modifier('ch1', jsonb_build_object('organisation_id', pg_temp.id('org1')));
select pg_temp.egal(pg_temp.etat('ch1'), 'Société Alpha|org1|-|-', 'fiche posée');
select pg_temp.modifier('ch1', jsonb_build_object('contact_personne_id', pg_temp.id('contact1')));
select pg_temp.egal((select genre || '|' || nom || '|' || contact_nom || '|' || (telephone is not null) from public.v_chantiers_fiche_client where chantier_id = pg_temp.id('ch1')),
  'organisation|Société Alpha|Dominique Test|true', 'vue');

-- Refus.
select pg_temp.refus('{"client": "Écrit à la main"}', 'chantier_client_relie');
select pg_temp.doit_echouer(format('update public.chantiers set client = ''Direct'' where id = %L', pg_temp.id('ch1')), 'chantier_client_relie');
select pg_temp.refus(jsonb_build_object('organisation_id', pg_temp.id('org1'), 'personne_id', pg_temp.id('per1')), 'chantier_client_deux_fiches');
select pg_temp.refus('{"organisation_id": "00000000-0000-4000-8000-0000000000ff"}', 'fiche_introuvable');
select pg_temp.refus('{"organisation_id": "pas-un-identifiant"}', 'chantier_champs_invalides');
select pg_temp.refus(jsonb_build_object('contact_personne_id', pg_temp.id('per1')), 'chantier_contact_invalide');
select pg_temp.refus(jsonb_build_object('contact_personne_id', pg_temp.id('contact1')), 'chantier_contact_sans_client', 'ch2');

-- Renommer la fiche : tous ses chantiers suivent, archivés compris.
select pg_temp.modifier('ch2', jsonb_build_object('organisation_id', pg_temp.id('org1')));
select pg_temp.modifier('ch2', '{"archive": true}');
select public.crmsql_modifier_organisation(pg_temp.id('org1'), '{"nom": "Société Alpha Neuve"}', (select modifie_le from public.crmsql_organisations where id = pg_temp.id('org1')), false, 'alice@exemple.test', null);
select pg_temp.egal((select string_agg(client, ',') from public.chantiers where organisation_id = pg_temp.id('org1')), 'Société Alpha Neuve,Société Alpha Neuve', 'renommage');

-- Changer de client vide le contact ; une personne remplace l'organisation ; retirer vide le lien et le nom.
select pg_temp.modifier('ch1', jsonb_build_object('organisation_id', pg_temp.id('org2')));
select pg_temp.egal(pg_temp.etat('ch1'), 'Société Beta|org2|-|-', 'contact vidé');
select pg_temp.modifier('ch1', jsonb_build_object('personne_id', pg_temp.id('per1')));
select pg_temp.egal(pg_temp.etat('ch1'), 'Camille Test|-|per1|-', 'personne');
select pg_temp.modifier('ch1', '{"personne_id": null}');
select pg_temp.egal(pg_temp.etat('ch1'), '-|-|-|-', 'client retiré');

-- Fiche archivée : refus à la pose ; un chantier déjà relié se modifie toujours.
select public.crmsql_archiver_organisation(pg_temp.id('org2'), 'alice@exemple.test', null);
select pg_temp.refus(jsonb_build_object('organisation_id', pg_temp.id('org2')), 'fiche_archivee');
select public.crmsql_archiver_organisation(pg_temp.id('org1'), 'alice@exemple.test', null);
select pg_temp.modifier('ch2', '{"nom": "Chantier Deux bis"}');
select pg_temp.egal((select archivee from public.v_chantiers_fiche_client where chantier_id = pg_temp.id('ch2')), true, 'fiche archivée lue');

-- Un autre espace ne peut pas poser la fiche.
reset role;
select pg_temp.entrer('espace-b', 'alice@exemple.test');
set role porte;
do $$ begin insert into t213 values ('chb', public.creer_chantier('Chantier B', null, null, null, 100, null, null, null, 'alice@exemple.test')); end $$;
select pg_temp.refus(jsonb_build_object('personne_id', pg_temp.id('per1')), 'fiche_introuvable', 'chb');
reset role;

-- n8n et les robots : refusés par la base elle-même (voie « n8n » ou rôle robot), même en SQL direct ; le reste de leurs écritures passe.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set app.par_ou = 'n8n';
set role porte;
select pg_temp.refus('{"organisation_id": null}', 'personne_obligatoire', 'ch2');
select pg_temp.doit_echouer(format('select public.modifier_chantier(%L, %L::jsonb, %L)', pg_temp.id('ch1'), jsonb_build_object('personne_id', pg_temp.id('per1')), 'n8n'), 'personne_obligatoire');
reset role;
set app.par_ou = '';
set role robot_reflets;
set app.utilisateur = 'n8n';
select pg_temp.doit_echouer(format('update public.chantiers set personne_id = %L where id = %L', pg_temp.id('per1'), pg_temp.id('ch1')), 'personne_obligatoire');
update public.chantiers set adresse = 'Adresse inventée' where id = pg_temp.id('ch1');
reset role;

-- Droits, retour arrière (rien d'effacé), puis retour.
select pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_chantiers_fiche_client', 'select'), false, 'n8n sans la vue');
\ir ../scripts/213-revenir.sql
\ir ../scripts/213-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set app.par_ou = 'ecran';
set role porte;
select pg_temp.refus('{"organisation_id": null}', 'chantier_champ_inconnu', 'ch2');
reset role;
select pg_temp.egal((select count(*)::int from public.chantiers where organisation_id is not null), 1, 'lien gardé');
\ir ../migrations/213_chantier_client_fiche.sql
\ir ../migrations/213_chantier_client_fiche.sql

-- Rejeu de 005 puis 007 (ancien modifier_chantier, droits larges), puis 213 : les trois clés reviennent et les droits sont retirés.
select pg_temp.egal(has_table_privilege('porte', 'public.v_chantiers_fiche_client', 'select'), true, 'porte lit la vue');
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/213_chantier_client_fiche.sql
select pg_temp.egal((select string_agg(r || ' ' || o, ', ') from unnest(array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers']) r,
    unnest(array['public.v_chantiers_fiche_client']) o where has_table_privilege(r, o, 'select, insert, update, delete')), null, 'après rejeu : aucun robot sur la vue');
select pg_temp.egal((select string_agg(r || ' ' || f, ', ') from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers']) r,
    unnest(array['public.chantier_client_fiche()', 'public.chantier_client_renomme()']) f where has_function_privilege(r, f, 'execute')), null, 'après rejeu : fonctions fermées');
select pg_temp.egal(has_table_privilege('porte', 'public.v_chantiers_fiche_client', 'select') and not has_table_privilege('porte', 'public.v_chantiers_fiche_client', 'insert, update, delete'),
  true, 'après rejeu : porte lit seulement');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set app.par_ou = 'ecran';
set role porte;
select pg_temp.modifier('ch1', jsonb_build_object('personne_id', pg_temp.id('per1')));
select pg_temp.egal(pg_temp.etat('ch1'), 'Camille Test|-|per1|-', 'après rejeu : les clés sont acceptées');
reset role;
set role robot_reflets;
set app.utilisateur = 'n8n';
set app.par_ou = '';
select pg_temp.doit_echouer(format('update public.chantiers set personne_id = null where id = %L', pg_temp.id('ch1')), 'personne_obligatoire');
reset role;
