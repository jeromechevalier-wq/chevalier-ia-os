-- 202 : une AGENCE créée ou modifiée redemande le contrôle des factures (PR A1b du statut des contrôles). Données INVENTÉES (espace-a, « MARQA »).
-- Pas dans la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

reset role;
select pg_temp.entrer('espace-a', 'migration');
-- La migration se rejoue (deux fois : aucune erreur).
\ir ../migrations/202_controles_agence.sql
\ir ../migrations/202_controles_agence.sql
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids as select * from pg_temp.peupler('espace-a', 'MARQA', '7202001');
grant select on ids to public;
reset role;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select set_config('app.par_ou', 'ecran', false);
create or replace function pg_temp.demandes_agence() returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and portee = 'toutes' and raison = 'fournisseur' $$;
grant execute on function pg_temp.demandes_agence() to public;
set role porte;

do $$
declare v_f uuid; v_a uuid; v_n int;
begin
  insert into public.fournisseurs (nom) values ('Fournisseur 202') returning id into v_f;
  v_n := pg_temp.demandes_agence();
  insert into public.etablissements_fournisseur (fournisseur_id, nom_agence, ville) values (v_f, 'Agence 202', 'Essaiville') returning id into v_a;
  perform pg_temp.egal(pg_temp.demandes_agence(), v_n + 1, '202 : une agence créée : une demande « toutes »');
  v_n := pg_temp.demandes_agence();
  update public.etablissements_fournisseur set ville = 'Autreville' where id = v_a;
  perform pg_temp.egal(pg_temp.demandes_agence(), v_n + 1, '202 : ville changée : une demande de plus');
  v_n := pg_temp.demandes_agence();
  update public.etablissements_fournisseur set actif = false where id = v_a;
  perform pg_temp.egal(pg_temp.demandes_agence(), v_n + 1, '202 : agence désactivée : une demande de plus');
  v_n := pg_temp.demandes_agence();
  update public.etablissements_fournisseur set ville = ville where id = v_a;
  perform pg_temp.egal(pg_temp.demandes_agence(), v_n, '202 : agence retouchée sans rien changer : aucune demande');
end $$;

-- Retour arrière, puis remise : sans les déclencheurs, plus de demande.
reset role;
\ir ../scripts/202-revenir.sql
select pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.etablissements_fournisseur'::regclass and tgname like 'zy_controles_agence%'), 0, '202 : retour arrière : aucun déclencheur');
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/202_controles_agence.sql
\ir aides.inc
select pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.etablissements_fournisseur'::regclass and tgname like 'zy_controles_agence%'), 2, '202 : rejouée : deux déclencheurs');
