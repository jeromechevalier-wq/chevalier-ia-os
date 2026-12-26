-- 219 : CRÉER UN CHANTIER CHEZ LE LOGICIEL DE CHANTIER, côté base. Données INVENTÉES seulement, montants à partir de 100 €.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.personne(p_espace text default 'espace-a') returns void language plpgsql as $$
begin
  set role porte;
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.champs(p_nom text) returns jsonb language sql as $$
  select jsonb_build_object('nom', p_nom, 'client', 'Client inventé', 'date_debut', '2027-01-11', 'date_fin', '2027-02-26', 'adresse', '1 rue des Exemples', 'vendu_ht', 1500, 'budget_ht', 900) $$;
create or replace function pg_temp.partir(p_id uuid, p_nom text, p_vu boolean default false, p_renvoi boolean default false) returns text language sql as $$
  select format('select public.creation_tiers_partir(%L, ''essai'', %L::jsonb, %L, %L, ''alice@exemple.test'')', p_id, pg_temp.champs(p_nom), p_vu, p_renvoi) $$;
create temp table p219 (nom text primary key, id uuid);
grant select, insert on p219 to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
insert into p219 values ('A', gen_random_uuid()), ('B', gen_random_uuid()), ('C', gen_random_uuid());

set role porte;
do $$
declare a uuid; b uuid; c uuid; v_id uuid;
begin
  select id into a from p219 where nom = 'A'; select id into b from p219 where nom = 'B'; select id into c from p219 where nom = 'C';
  perform pg_temp.personne();
  -- Mode autonome : rien ne part.
  perform pg_temp.doit_echouer(pg_temp.partir(a, 'Chantier Z'), 'creation_mode');
  perform public.regler_mode_rentabilite('relie', (now() at time zone 'Europe/Paris')::date, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('insert into public.creations_tiers (connecteur, nom, client, date_debut, date_fin, qui) values (''essai'', ''x'', ''y'', current_date, current_date, ''alice@exemple.test'')'), 'tiers_par_fonction');
  perform pg_temp.egal(public.creation_tiers_partir(a, 'essai', pg_temp.champs('Chantier Z'), false, false, 'alice@exemple.test'), 1, 'premier envoi');
  -- Double clic, et un second onglet pendant qu'il est à vérifier.
  perform pg_temp.doit_echouer(pg_temp.partir(a, 'Chantier Z'), 'creation_deja_partie');
  perform pg_temp.doit_echouer(pg_temp.partir(b, '  chantier   z ', true), 'creation_deja_demandee');
  perform pg_temp.egal((select etat from public.v_creations_tiers where creation_id = a), 'a_verifier', 'à vérifier');
  -- Trop tôt pour compter ; ni renvoi ni abandon.
  perform pg_temp.egal(public.creation_tiers_noter(a, 'verification_vide', null, 'alice@exemple.test'), 'trop_tot', 'vide trop tôt');
  perform pg_temp.doit_echouer(pg_temp.partir(a, 'Chantier Z', false, true), 'creation_renvoi_refuse');
  perform pg_temp.doit_echouer(format('select public.creation_tiers_noter(%L, ''abandonne'', null, ''alice@exemple.test'')', a), 'creation_renvoi_refuse');
  perform pg_temp.doit_echouer(format('select public.creation_tiers_noter(%L, ''verification_vide'', null, ''alice@exemple.test'')', c), 'creation_pas_partie');
  perform pg_temp.egal(public.creation_tiers_noter(a, 'accepte', 'ref-1', 'alice@exemple.test'), 'ok', 'accepté');
  perform pg_temp.doit_echouer(format('select public.creation_tiers_noter(%L, ''refuse'', null, ''alice@exemple.test'')', a), 'creation_renvoi_refuse');
  perform pg_temp.doit_echouer(format('select public.creation_tiers_enregistrer(%L, ''ref-2'', ''alice@exemple.test'')', a), 'creation_identifiant');
  perform pg_temp.doit_echouer(format('select public.creation_tiers_enregistrer(%L, ''ref-1'', ''alice@exemple.test'')', a), 'chantier_tiers_introuvable');
  perform pg_temp.egal((select count(*)::integer from public.chantiers where nom = 'Chantier Z'), 0, 'rien chez nous avant le miroir');

  perform pg_temp.egal(public.creation_tiers_noter(a, 'ferme_main', null, 'alice@exemple.test'), 'trop_tot', 'fermeture trop tôt');

  -- La ligne miroir, par la voie du robot.
  set role robot_tiers;
  perform pg_temp.entrer('espace-a', 'robot:tiers');
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform public.tiers_entrer_copie();
  v_id := public.tiers_commencer_echange('essai', 'verification', 'personne', 'alice@exemple.test');
  perform public.tiers_ranger_objets(v_id, 'chantiers', null, '[{"ref":"ref-1","nom":"Chantier Z","client":"Client inventé","statut":"en_preparation","vendu_ht":1500}]'::jsonb, false);
  perform public.tiers_finir_echange(v_id, 'reussi');

  perform pg_temp.personne();
  v_id := public.creation_tiers_enregistrer(a, 'ref-1', 'alice@exemple.test');
  perform pg_temp.egal(public.creation_tiers_enregistrer(a, 'ref-1', 'alice@exemple.test'), v_id, 'rejouable');
  perform pg_temp.egal((select nom || '|' || client || '|' || adresse || '|' || budget_ht || '|' || statut || '|' || date_debut || '|' || date_fin_prevue from public.chantiers where id = v_id),
    'Chantier Z|Client inventé|1 rue des Exemples|900.00|en_preparation|2027-01-11|2027-02-26', 'toutes les valeurs');
  perform pg_temp.egal((select count(*)::integer from public.v_chantiers_tiers where chantier_ref = 'ref-1' and chantier_id = v_id), 1, 'relié');
  perform pg_temp.egal((select etat from public.v_creations_tiers where creation_id = a), 'cree', 'créé');
  -- Second onglet APRÈS la réussite du premier : refusé tant que l'homonyme n'a pas été montré.
  perform pg_temp.doit_echouer(pg_temp.partir(b, 'CHANTIER Z'), 'creation_homonyme');
  perform pg_temp.egal(public.creation_tiers_partir(b, 'essai', pg_temp.champs('CHANTIER Z'), true, false, 'alice@exemple.test'), 1, 'homonyme vu');
  perform public.creation_tiers_noter(b, 'refuse', null, 'alice@exemple.test');
  perform pg_temp.egal((select etat from public.v_creations_tiers where creation_id = b), 'refuse', 'refusé');
  -- Un autre espace ne voit rien.
  perform pg_temp.personne('espace-b');
  perform pg_temp.egal((select count(*)::integer from public.v_creations_tiers), 0, 'isolement');
end $$;
reset role;
\ir ../migrations/219_creer_chantier_tiers.sql
\ir ../scripts/219-revenir.sql
\ir ../migrations/219_creer_chantier_tiers.sql
