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
create or replace function pg_temp.renta(p_ch text default 'UN') returns text language sql as $$
  select concat_ws('|', coalesce(r.vendu_ht::text, '-'), coalesce(v.vendu_origine, '-'), r.main_oeuvre_ht, r.heures, coalesce(r.marge_ht::text, '-'))
    from public.v_rentabilite_chantiers r join public.v_chantiers_vendu v on v.chantier_id = r.chantier_id where r.chantier_id = pg_temp.id(p_ch) $$;
-- Une copie du robot : le vendu reçu, et les heures d'un jour (si données).
create or replace function pg_temp.copie(p_vendu numeric, p_jour date default null, p_heures numeric default 10, p_cout numeric default 400, p_espace text default 'espace-212') returns void language plpgsql as $$
declare v_lot uuid;
begin
  set role robot_tiers;
  perform pg_temp.devant(p_espace, 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit', null);
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, jsonb_build_array(jsonb_build_object('ref', 'c1', 'nom', 'Leur chantier', 'statut', 'en_cours', 'vendu_ht', p_vendu)), true);
  if p_jour is not null then
    perform public.tiers_ranger_heures(v_lot, p_jour, p_jour, jsonb_build_array(jsonb_build_object('jour', p_jour, 'chantier_ref', 'c1', 'personne_ref', 'p1', 'personne_nom', 'Personne', 'heures', p_heures, 'cout_ht', p_cout)));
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
  -- Le deuxième espace : mêmes références là-bas, jamais relié.
  perform pg_temp.devant('espace-212b', 'alice@exemple.test');
  insert into p212 values ('B', public.creer_chantier('Chantier B', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  perform public.changer_vendu_chantier(pg_temp.id('B'), 2000, 'alice@exemple.test');
end $$;

-- Jamais relié : rien ne change.
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_moment_retour(), null::timestamptz, 'jamais relié');
  perform pg_temp.egal(pg_temp.renta(), '1000.00|saisie|0.00|0.00|1000.00', 'jamais relié : le saisi');
  perform public.regler_mode_rentabilite('relie', pg_temp.auj() - 20, 'alice@exemple.test');
end $$;
reset role;
select pg_temp.copie(6000, pg_temp.auj() - 18);
set role porte;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_moment_retour(), null::timestamptz, 'relié : pas de retour');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'relié');
end $$;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.regler_mode_rentabilite('autonome', pg_temp.auj() - 15, 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_moment_retour() is not null, true, 'retour noté');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'retour : le vendu et les heures reçus restent');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('UN') and h.en_cours), 0, 'aucune saisie en cours tant que le reçu vaut');
end $$;
reset role;
-- Une copie faite après le retour, le jour même : nouveau vendu, heures changées d'un jour relié. Rien ne bouge.
select pg_temp.copie(9000, pg_temp.auj() - 18, 20, 800);
set role porte;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'copie après le retour : sans effet');
  -- Répéter « autonome » ne déplace pas le moment du retour.
  perform public.regler_mode_rentabilite('autonome', pg_temp.auj() - 14, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '6000.00|tiers|400.00|10.00|5600.00', 'autonome répété : toujours figé');
  -- Deuxième aller : relié de nouveau, le dernier état reçu revient.
  perform public.regler_mode_rentabilite('relie', pg_temp.auj() - 10, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '9000.00|tiers|800.00|20.00|8200.00', 'relié de nouveau : le dernier reçu');
end $$;
reset role;
select pg_temp.copie(7000, pg_temp.auj() - 5, 6, 300);
set role porte;
do $$ begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.regler_mode_rentabilite('autonome', pg_temp.auj() - 2, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '7000.00|tiers|1100.00|26.00|5900.00', 'deuxième retour : figé au nouvel état, les deux périodes');
end $$;
reset role;
select pg_temp.copie(8000, pg_temp.auj() - 5, 12, 900);
set role porte;
do $$
declare v_lundi date := date_trunc('week', pg_temp.auj())::date;
begin
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '7000.00|tiers|1100.00|26.00|5900.00', 'copie après le deuxième retour : sans effet');
  -- Heures à la main ensuite (aujourd'hui, jour autonome) : elles s'ajoutent, sans double compte avec les reçues.
  perform public.enregistrer_heures_semaine(v_lundi, jsonb_build_array(jsonb_build_object('personne_id', pg_temp.id('A'), 'chantier_id', pg_temp.id('UN'), 'jour', pg_temp.auj(), 'heures', 4)), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '7000.00|tiers|1300.00|30.00|5700.00', 'reçues + saisies');
  -- Délié : le reçu quitte le chantier, le saisi revient ; relié de nouveau : il revient, toujours figé.
  perform public.delier_chantier_tiers('c1', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '1000.00|saisie|200.00|4.00|800.00', 'délié : le saisi seul');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta(), '7000.00|tiers|1300.00|30.00|5700.00', 'relié à la fiche de nouveau : figé');
  -- « Modifier le vendu » reprend la main, même avec le montant déjà saisi autrefois.
  perform pg_temp.egal(public.changer_vendu_chantier(pg_temp.id('UN'), 7000, 'alice@exemple.test'), 'inchange', 'le même montant que le reçu');
  perform pg_temp.egal(public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test') <> 'inchange', true, 'l''ancien montant saisi est repris');
  perform pg_temp.egal(pg_temp.renta(), '1000.00|saisie|1300.00|30.00|-300.00', 'la saisie d''après le retour fait foi');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_vendus_historique h where h.chantier_id = pg_temp.id('UN') and h.en_cours), 1, 'la saisie est en cours');
  -- Le deuxième espace n'a rien vu de tout cela.
  perform pg_temp.devant('espace-212b', 'alice@exemple.test');
  perform pg_temp.egal(public.rentabilite_moment_retour(), null::timestamptz, 'deuxième espace : pas de retour');
  perform pg_temp.egal(pg_temp.renta('B'), '2000.00|saisie|0.00|0.00|2000.00', 'deuxième espace : inchangé');
  perform pg_temp.egal((select count(*)::int from public.v_heures), 0, 'deuxième espace : aucune heure reçue');
  perform pg_temp.egal(pg_temp.renta('UN'), null::text, 'deuxième espace : ne voit pas le premier');
  -- De nouveau relié dans le premier : le reçu (dernier état), comme avant.
  perform pg_temp.devant('espace-212', 'alice@exemple.test');
  perform public.regler_mode_rentabilite('relie', pg_temp.auj(), 'alice@exemple.test');
  perform pg_temp.egal((select v.vendu_ht::text || '|' || v.vendu_origine from public.v_chantiers_vendu v where v.chantier_id = pg_temp.id('UN')), '8000.00|tiers', 'relié de nouveau');
end $$;
reset role;

-- Droits, puis retour arrière joué deux fois et réinstallation.
select pg_temp.egal(has_function_privilege('porte', 'public.rentabilite_moment_retour()', 'execute'), true, 'porte');
select pg_temp.egal(has_function_privilege('robot_reflets', 'public.rentabilite_moment_retour()', 'execute'), false, 'n8n');
\ir ../scripts/212-revenir.sql
\ir ../scripts/212-revenir.sql
select pg_temp.egal(to_regprocedure('public.rentabilite_moment_retour()') is null, true, 'retirée');
\ir ../migrations/212_marge_retour_autonome.sql
\ir ../scripts/208-revenir.sql
select pg_temp.egal(to_regprocedure('public.rentabilite_moment_retour()') is null, true, '208-revenir joue 212-revenir');
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/212_marge_retour_autonome.sql
\echo 212 : marge après retour en autonome : vert
