-- 212 : APRÈS UN RETOUR EN AUTONOME, LES HEURES ET LE VENDU REÇUS RESTENT DANS LA MARGE, sans double compte. Données INVENTÉES, montants à partir de 100 €.
\ir aides.inc
reset role;
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir ../migrations/212_marge_retour_autonome.sql
\ir ../migrations/212_marge_retour_autonome.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', p_par_ou, false);
end $$;
create or replace function pg_temp.auj() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create temp table p212 (nom text primary key, id uuid);
grant select, insert, update on p212 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p212 where nom = p $$;
-- vendu | origine | main-d'oeuvre | heures | marge
create or replace function pg_temp.renta() returns text language sql as $$
  select concat_ws('|', coalesce(r.vendu_ht::text, '-'), coalesce(v.vendu_origine, '-'), r.main_oeuvre_ht, r.heures, coalesce(r.marge_ht::text, '-'))
    from public.v_rentabilite_chantiers r join public.v_chantiers_vendu v on v.chantier_id = r.chantier_id where r.chantier_id = pg_temp.id('UN') $$;
-- Une copie du robot : le vendu reçu, et les heures d'un jour (si données).
create or replace function pg_temp.copie(p_vendu numeric, p_jour date default null) returns void language plpgsql as $$
declare v_lot uuid;
begin
  set role robot_tiers;
  perform pg_temp.devant('espace-212', 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit', null);
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, jsonb_build_array(jsonb_build_object('ref', 'c1', 'nom', 'Leur chantier', 'statut', 'en_cours', 'vendu_ht', p_vendu)), true);
  if p_jour is not null then
    perform public.tiers_ranger_heures(v_lot, p_jour, p_jour, jsonb_build_array(jsonb_build_object('jour', p_jour, 'chantier_ref', 'c1', 'personne_ref', 'p1', 'personne_nom', 'Personne', 'heures', 10, 'cout_ht', 400)));
  end if;
  perform public.tiers_finir_echange(v_lot, 'reussi');
  reset role;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
do $$
declare v_s uuid;
begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_s from public.crmsql_etiquettes e where e.code = 'salarie';
  insert into p212 values ('A', public.crmsql_creer_personne('Ouvrier A', null, null, null, null, null, null, null, array[v_s], false, 'alice@exemple.test'));
  insert into p212 values ('UN', public.creer_chantier('Chantier UN', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  perform public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test');
  perform public.poser_taux_personne(pg_temp.id('A'), 50, 'alice@exemple.test');
end $$;
reset role;
-- La saisie date d'avant la période reliée.
set session_replication_role = replica;
update public.chantiers_vendus set depuis_le = pg_temp.auj() - 30 where chantier_id = pg_temp.id('UN');
set session_replication_role = origin;

-- Jamais relié : rien ne change.
set role porte;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_retour_autonome(), null::date, 'jamais relié');
  perform pg_temp.egal(pg_temp.renta(), '1000.00|saisie|0.00|0.00|1000.00', 'jamais relié : le saisi');
  perform public.regler_mode_rentabilite('relie', pg_temp.auj() - 10, 'alice@exemple.test');
end $$;
reset role;
select pg_temp.copie(6000, pg_temp.auj() - 5);
-- La copie date d'avant le retour.
set session_replication_role = replica;
update public.chantiers_tiers set copie_le = now() - interval '5 days' where espace_id = 'espace-212';
set session_replication_role = origin;
set role porte;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_retour_autonome(), null::date, 'relié : pas de retour');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'relié');
  perform public.regler_mode_rentabilite('autonome', pg_temp.auj() - 2, 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_retour_autonome(), pg_temp.auj() - 2, 'jour du retour');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'retour : le vendu et les heures reçus restent');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('UN') and h.en_cours), 0, 'aucune saisie en cours tant que le reçu vaut');
end $$;
reset role;
-- Une copie faite après le retour (nouveau vendu, heures sur un jour autonome) ne change rien.
select pg_temp.copie(9000, pg_temp.auj() - 1);
set role porte;
do $$
declare v_lundi date := date_trunc('week', pg_temp.auj())::date;
begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'copie après le retour : sans effet');
  -- Heures à la main ensuite (aujourd'hui, jour autonome) : elles s'ajoutent, sans double compte avec les reçues.
  perform public.enregistrer_heures_semaine(v_lundi, jsonb_build_array(jsonb_build_object('personne_id', pg_temp.id('A'), 'chantier_id', pg_temp.id('UN'), 'jour', pg_temp.auj(), 'heures', 4)), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|600.00|14.00|5400.00', 'reçues + saisies');
  -- « Modifier le vendu » reprend la main, même avec le montant déjà saisi autrefois.
  perform pg_temp.egal(public.changer_vendu_chantier(pg_temp.id('UN'), 6000, 'alice@exemple.test'), 'inchange', 'le même montant que le reçu');
  perform pg_temp.egal(public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test') <> 'inchange', true, 'l''ancien montant saisi est repris');
  perform pg_temp.egal(pg_temp.renta(), '1000.00|saisie|600.00|14.00|400.00', 'la saisie d''après le retour fait foi');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('UN') and h.en_cours), 1, 'la saisie est en cours');
  -- De nouveau relié : le reçu (dernier état), comme avant.
  perform public.regler_mode_rentabilite('relie', pg_temp.auj(), 'alice@exemple.test');
  perform pg_temp.egal((select v.vendu_ht::text || '|' || v.vendu_origine from public.v_chantiers_vendu v where v.chantier_id = pg_temp.id('UN')), '9000.00|tiers', 'relié de nouveau');
end $$;
reset role;

-- Droits, puis retour arrière joué deux fois et réinstallation.
select pg_temp.egal(has_function_privilege('porte', 'public.rentabilite_retour_autonome()', 'execute'), true, 'porte');
select pg_temp.egal(has_function_privilege('robot_reflets', 'public.rentabilite_retour_autonome()', 'execute'), false, 'n8n');
\ir ../scripts/212-revenir.sql
\ir ../scripts/212-revenir.sql
select pg_temp.egal(to_regprocedure('public.rentabilite_retour_autonome()') is null, true, 'retirée');
\ir ../migrations/212_marge_retour_autonome.sql
\ir ../scripts/208-revenir.sql
select pg_temp.egal(to_regprocedure('public.rentabilite_retour_autonome()') is null, true, '208-revenir joue 212-revenir');
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/212_marge_retour_autonome.sql
\echo 212 : marge après retour en autonome : vert
