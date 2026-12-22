-- 121 (suite) : ce que la saisie à la main laisse INCHANGÉ ailleurs (preuves 0.2 et 0.3 du brief A1a). Données INVENTÉES (espace espace-p, personne alice-marqp@exemple.test).
--   A1-20 : le pont Achats -> Trésorerie (083, non modifié) donne UNE ligne de Trésorerie à une facture saisie à la main (échéance sans date), une seule même si la passe se répète ;
--   A1-21 : les écarts de lecture (091 / 107) ne comptent AUCUNE des corrections posées par une saisie à la main (cause « autre », jamais « l'IA s'est trompée »).
-- Espace à part : les réglages de la Trésorerie du test 83 (espace-a) ne sont pas touchés.
\ir aides.inc
-- Jour J = aujourd'hui et arrivées reculées de 11 minutes : jamais à cheval sur minuit (heure de Paris).
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

reset role;
set role porte;
select set_config('app.par_ou', 'ecran', false);
create temp table ids_p as select * from pg_temp.peupler('espace-p', 'MARQP', '7121003');
grant select on ids_p to public;
reset role;
select pg_temp.entrer('espace-p', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice-marqp@exemple.test');
create temp table f_p (cle text primary key, id uuid);
grant select, insert on f_p to public;
set role porte;
select pg_temp.entrer('espace-p', 'alice-marqp@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select public.tresorerie_regler_depart(public.tresorerie_aujourdhui()) is not null;
do $$
declare v_f uuid;
begin
  v_f := (public.factures_saisir_main((select fournisseur_id from ids_p), 100, date '2026-12-01', null, null) ->> 'facture_id')::uuid;
  insert into f_p values ('sans_ht', v_f);
  v_f := (public.factures_saisir_main((select fournisseur_id from ids_p), 240, date '2026-12-02', null, 200) ->> 'facture_id')::uuid;
  insert into f_p values ('avec_ht', v_f);
end $$;
-- Le pont ignore les factures arrivées depuis moins de 10 minutes : on recule l'heure d'arrivée (comme le test 83).
reset role;
alter table public.factures_identite disable trigger aa_socle_qui_et_quand;
update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id in (select id from f_p);
alter table public.factures_identite enable trigger aa_socle_qui_et_quand;

-- ------------------------------------------------------------------ A1-20 : le pont (la routine écrit ; la lecture de la Trésorerie se fait en personne listée, par l'écran)
set role porte;
select pg_temp.entrer('espace-p', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
do $$
declare r record; n int;
begin
  select count(*) into n from public.tresorerie_pont_a_ajouter(null, null, 500) where cible_id in (select id from f_p);
  perform pg_temp.egal(n, 2, 'A1-20 : le pont voit les deux factures saisies à la main');
  for r in select id from f_p loop
    perform pg_temp.egal((public.tresorerie_pont_ajouter(r.id) ->> 'fait')::boolean, true, 'A1-20 : le pont ajoute la facture saisie à la main');
  end loop;
  -- Une seconde passe : « existait », aucune ligne de plus.
  for r in select id from f_p loop
    perform pg_temp.egal((public.tresorerie_pont_ajouter(r.id) ->> 'existait')::boolean, true, 'A1-20 : une seconde passe n''ajoute rien');
  end loop;
  select count(*) into n from public.tresorerie_pont_a_ajouter(null, null, 500) where cible_id in (select id from f_p);
  perform pg_temp.egal(n, 0, 'A1-20 : plus rien à ajouter');
end $$;
select pg_temp.entrer('espace-p', 'alice-marqp@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare n int; l record;
begin
  select count(*) into n from public.tresorerie_lignes t where t.facture_id in (select id from f_p);
  perform pg_temp.egal(n, 2, 'A1-20 : une seule ligne de Trésorerie par facture saisie à la main');
  select t.id into l from public.tresorerie_lignes t where t.facture_id = (select id from f_p where cle = 'sans_ht');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances e where e.ligne_id = l.id and e.date_lue is not null), 0, 'A1-20 : échéance sans date lue (elle se complète plus tard)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances e where e.ligne_id = l.id), 1, 'A1-20 : une échéance');
end $$;

-- ------------------------------------------------------------------ A1-21 : les écarts de lecture
do $$
declare n int;
begin
  select count(*) into n from public.v_ecarts_lecture e where e.objet_id in (select id::text from f_p) and e.compte_dans_taux;
  perform pg_temp.egal(n, 0, 'A1-21 : aucune correction de saisie à la main ne compte dans le taux d''erreur de l''IA');
  select count(*) into n from public.v_ecarts_lecture e where e.objet_id in (select id::text from f_p) and e.motif_type is distinct from 'information_du_fournisseur';
  perform pg_temp.egal(n, 0, 'A1-21 : toutes ces corrections portent le motif « information du fournisseur »');
  select count(*) into n from public.v_ecarts_lecture e where e.objet_id in (select id::text from f_p) and e.cause <> 'autre';
  perform pg_temp.egal(n, 0, 'A1-21 : la cause est « autre », jamais « l''IA s''est trompée »');
end $$;
reset role;
select set_config('app.par_ou', '', false);
