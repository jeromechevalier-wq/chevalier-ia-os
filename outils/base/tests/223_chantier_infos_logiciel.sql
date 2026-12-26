-- 223 : CLIENT, DATES ET ADRESSE D'UN CHANTIER RELIÉ SUIVENT LE LOGICIEL DE CHANTIER. Critères 1 à 10 du brief. Données INVENTÉES seulement, montants à partir de 100 €.
\ir aides.inc
reset role;
\ir interrupteur-eteint.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
create or replace function pg_temp.personne(p_espace text default 'espace-a') returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
-- La copie, par la voie du robot : un chantier de là-bas. `p_complet` : la liste entière a été lue.
create or replace function pg_temp.copie(p_champs jsonb, p_complet boolean default true) returns void language plpgsql as $$
declare v_id uuid;
begin
  set role robot_tiers;
  perform pg_temp.entrer('espace-a', 'robot:tiers');
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform public.tiers_entrer_copie();
  v_id := public.tiers_commencer_echange('essai', 'mise_a_jour', 'personne', 'alice@exemple.test');
  perform public.tiers_ranger_objets(v_id, 'chantiers', null, jsonb_build_array(jsonb_build_object('ref', 'ref-1', 'nom', 'Maison des Pins', 'statut', 'en_cours') || p_champs), false);
  perform public.tiers_finir_echange(v_id, 'reussi', null, '{}', case when p_complet then '{"chantiers_lus": true}'::jsonb else '{}'::jsonb end);
  perform pg_temp.personne();
end $$;
create temp table g223 (nom text primary key, id uuid);
grant select, insert, update on g223 to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
create or replace function pg_temp.id(p text default 'A') returns uuid language sql as $$ select id from g223 where nom = p $$;
-- « ce qui est montré / ce qui est écrit dans notre fiche »
create or replace function pg_temp.etat(t jsonb) returns text language sql as $$
  select concat_ws('|', t ->> 'client', t ->> 'adresse', t ->> 'date_debut', t ->> 'date_fin_prevue') $$;
create or replace function pg_temp.montre() returns text language sql as $$ select pg_temp.etat(to_jsonb(v)) from public.v_chantiers_en_vigueur v where v.id = pg_temp.id() $$;
create or replace function pg_temp.fiche() returns text language sql as $$ select pg_temp.etat(to_jsonb(c)) from public.chantiers c where c.id = pg_temp.id() $$;
grant execute on function pg_temp.id(text), pg_temp.etat(jsonb), pg_temp.montre(), pg_temp.fiche() to public;

do $$
declare v_code text; v_org uuid;
  ICI constant text := 'Client d''ici|1 rue des Exemples|2026-01-05|2026-02-05';
  LA_BAS constant text := 'Client de là-bas|9 chemin Inventé|2026-03-02|2026-04-02';
  LEURS constant jsonb := '{"client":"Client de là-bas","adresse":"9 chemin Inventé","date_debut":"2026-03-02","date_fin":"2026-04-02"}';
begin
  perform pg_temp.personne();
  insert into g223 select 'A', public.creer_chantier('Atelier Sud', null, 'Client d''ici', '1 rue des Exemples', 900, 'en_cours', '2026-01-05', '2026-02-05', 'alice@exemple.test');
  select code into v_code from public.chantiers where id = pg_temp.id();
  perform public.regler_mode_rentabilite('relie', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
  perform pg_temp.egal((select concat_ws('|', mode, depuis_le) from public.v_rentabilite_depuis), 'relie|' || (now() at time zone 'Europe/Paris')::date, '9 : date du mode');
  perform pg_temp.egal(pg_temp.montre(), ICI, '4 : non relié, le nôtre');
  -- 2 : lier montre les leurs, la fiche n'est pas réécrite.
  perform pg_temp.copie(LEURS, false);
  perform public.relier_chantier_tiers('ref-1', pg_temp.id()::text, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), LA_BAS, '2 : lié');
  perform pg_temp.egal(pg_temp.fiche(), ICI, '2 : fiche non réécrite');
  perform pg_temp.egal((select code from public.v_chantiers_en_vigueur where id = pg_temp.id()), v_code, '2 : numéro');
  perform pg_temp.egal((select a_jour_au is null from public.v_chantiers_recus where chantier_id = pg_temp.id()), true, '8 : pas encore de liste entière');
  -- 1 : modifié là-bas.
  perform pg_temp.copie(LEURS || '{"date_fin":"2026-05-02"}');
  perform pg_temp.egal(pg_temp.montre(), replace(LA_BAS, '2026-04-02', '2026-05-02'), '1 : modifié là-bas');
  perform pg_temp.egal((select a_jour_au is not null from public.v_chantiers_recus where chantier_id = pg_temp.id()), true, '8 : à jour au');
  perform pg_temp.egal((select to_jsonb(t) ->> 'client' from public.v_td_chantiers t where chantier_id = pg_temp.id()), 'Client de là-bas', '1 : tableau des chantiers');
  -- 3 : refus champ par champ, les autres passent ; écrire leur valeur passe.
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"client":"Autre"}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"adresse":null}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"date_debut":"2026-01-09"}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('update public.chantiers set date_fin_prevue = ''2026-07-01'' where id = %L', pg_temp.id()), 'chantier_infos_relie');
  perform public.modifier_chantier(pg_temp.id(), '{"budget_ht":1200}', 'alice@exemple.test');
  set role robot_reflets;
  perform pg_temp.doit_echouer(format('update public.chantiers set client = ''Autre'' where id = %L', pg_temp.id()), 'chantier_infos_relie');
  -- n8n ne lit pas la copie : il voit nos valeurs, sans erreur et sans droit de plus.
  perform pg_temp.egal(pg_temp.montre() = replace(LA_BAS, '2026-04-02', '2026-05-02'), false, 'n8n voit les nôtres');
  perform pg_temp.egal(has_column_privilege('public.chantiers_tiers', 'client', 'select'), false, 'n8n ne lit pas le client de la copie');
  set role indicateurs;
  perform pg_temp.egal((select count(*)::integer from public.v_td_chantiers where chantier_id = pg_temp.id()), 1, 'indicateurs lit encore');
  perform pg_temp.personne('espace-b');
  perform pg_temp.egal((select count(*)::integer from public.v_chantiers_recus) + (select count(*)::integer from public.v_rentabilite_depuis), 0, 'isolement');
  -- 4 : MIROIR : vide là-bas, montré vide et non modifiable ; notre valeur reste dans la table.
  perform pg_temp.personne();
  perform pg_temp.copie('{"client":"  ","adresse":""}');
  perform pg_temp.egal(pg_temp.montre(), '', '4 : vide là-bas, montré vide');
  perform pg_temp.egal(pg_temp.fiche(), ICI, '4 : nos valeurs restent');
  perform pg_temp.egal((select concat_ws('|', client, adresse) from public.v_chantiers_recus where chantier_id = pg_temp.id()), '|', '4 : l’écran sait que c’est vide');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"client":"Autre"}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"client":null}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"adresse":null}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, ''{"date_debut":null}'', ''alice@exemple.test'')', pg_temp.id()), 'chantier_infos_relie');
  -- 4 : adresse jamais lue (leur réponse ne la porte pas) : la nôtre, modifiable.
  perform pg_temp.copie('{"client":"  "}');
  perform pg_temp.egal(pg_temp.montre(), '1 rue des Exemples', '4 : adresse jamais lue');
  perform public.modifier_chantier(pg_temp.id(), '{"adresse":"2 rue des Exemples"}', 'alice@exemple.test');
  -- 5 : délier quand c'est vide là-bas : le vide n'écrase pas nos valeurs.
  perform pg_temp.copie('{"client":"","adresse":""}');
  perform public.delier_chantier_tiers('ref-1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), 'Client d''ici|2 rue des Exemples|2026-01-05|2026-02-05', '5 : vide non repris');
  perform public.relier_chantier_tiers('ref-1', pg_temp.id()::text, 'alice@exemple.test');
  -- 6 : client relié à une fiche : leur nom montré, la fiche gouverne notre copie ; renommer et retirer marchent.
  perform pg_temp.copie(LEURS);
  perform public.crmsql_poser_etiquettes_protegees();
  v_org := public.crmsql_creer_organisation('Fiche Inventée', null, null, null, null, null, null, null, null,
    array[(select id from public.crmsql_etiquettes where code = 'client_entreprise')], false, 'alice@exemple.test', null);
  perform public.modifier_chantier(pg_temp.id(), jsonb_build_object('organisation_id', v_org), 'alice@exemple.test');
  perform pg_temp.egal((select v.client || '/' || c.client from public.v_chantiers_en_vigueur v join public.chantiers c using (id) where c.id = pg_temp.id()), 'Client de là-bas/Fiche Inventée', '6 : leur nom, fiche gardée');
  perform public.crmsql_modifier_organisation(v_org, '{"nom":"Fiche Renommée"}', (select modifie_le from public.crmsql_organisations where id = v_org), false, 'alice@exemple.test', null);
  perform pg_temp.egal((select client from public.chantiers where id = pg_temp.id()), 'Fiche Renommée', '6 : renommer la fiche');
  -- 5 : délier reprend les dernières valeurs ; le client d'un chantier à fiche reste celui de la fiche.
  perform public.delier_chantier_tiers('ref-1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.fiche(), replace(LA_BAS, 'Client de là-bas', 'Fiche Renommée'), '5 : délié');
  perform public.relier_chantier_tiers('ref-1', pg_temp.id()::text, 'alice@exemple.test');
  perform public.modifier_chantier(pg_temp.id(), '{"organisation_id":null}', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.montre(), LA_BAS, '6 : retirer la fiche');
  -- 5 : passer en autonome aussi, client compris (plus de fiche).
  perform pg_temp.copie(LEURS || '{"client":"Dernier client","adresse":"3 allée Inventée"}');
  perform public.regler_mode_rentabilite('autonome', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.fiche(), 'Dernier client|3 allée Inventée|2026-03-02|2026-04-02', '5 : autonome');
  perform pg_temp.egal((select count(*) > 0 from public.journal_modifications where avant::text like '%9 chemin Inventé%'), true, '5 : ancienne valeur au journal');
  perform public.modifier_chantier(pg_temp.id(), '{"client":"Après autonome","date_debut":"2026-03-09"}', 'alice@exemple.test');
end $$;
reset role;
-- 10 : retour arrière rejouable, puis réinstallation.
\ir ../scripts/223-revenir.sql
\ir ../scripts/223-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_infos_recues') is null and to_regclass('public.v_chantiers_en_vigueur') is not null, true, 'retiré, 221 reste');
\ir ../scripts/221-revenir.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\ir ../scripts/221-revenir.sql
select pg_temp.egal(to_regclass('public.v_chantiers_infos_recues') is null and to_regclass('public.v_chantiers_en_vigueur') is null, true, '221-revenir joue 223-revenir');
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
-- 221 rejouée SEULE retire les valeurs reçues de la vue « en vigueur » sans erreur (la garde de 01_structure le voit) ; 223 rejouée les remet.
\ir ../migrations/221_nom_chantier_logiciel.sql
select pg_temp.egal(position('v_chantiers_infos_recues' in pg_get_viewdef('public.v_chantiers_en_vigueur'::regclass)), 0, '221 seule : la garde se déclenche');
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(position('v_chantiers_infos_recues' in pg_get_viewdef('public.v_chantiers_en_vigueur'::regclass)) > 0, true, '221 puis 223 : rétabli');
