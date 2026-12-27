-- Module témoin, côté base : gestes, verrous, voies, espaces, pas de suppression. Joué par outils/base/tester-temoin.mjs (base jetable). Données INVENTÉES seulement.
\ir ../tests/aides.inc
select public.preparer_espace('temoa');
select public.preparer_espace('temob');
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', p_par_ou, false);
end $$;
create temp table ids (nom text primary key, id uuid);
grant select, insert on ids to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.devant('temoa', 'alice@exemple.test', 'ecran');
do $$
declare v uuid; l public.temoin_fiches%rowtype;
begin
  v := (public.temoin_ajouter('  Fiche A  ', date '2026-12-03', 1250.50) ->> 'id')::uuid;
  insert into ids values ('a', v);
  select * into l from public.temoin_fiches where id = v;
  perform pg_temp.egal(l.nom, 'Fiche A', 'nom rangé sans les blancs');
  perform pg_temp.egal(l.etat, 'a_faire', 'état de départ');
  perform pg_temp.egal(l.cree_par, 'alice@exemple.test', 'qui');
  perform pg_temp.egal(l.espace_id, 'temoa', 'espace');
end $$;
select pg_temp.doit_echouer($$select public.temoin_ajouter('', date '2026-12-03', 1)$$, 'saisie_invalide');
select pg_temp.doit_echouer($$select public.temoin_ajouter('B', null, 1)$$, 'saisie_invalide');
select pg_temp.doit_echouer($$select public.temoin_ajouter('B', date '2026-12-03', -1)$$, 'saisie_invalide');
select pg_temp.doit_echouer($$select public.temoin_retirer(gen_random_uuid())$$, 'fiche_introuvable');
-- Jamais d'écriture en direct, même par la porte ; jamais de suppression.
select pg_temp.doit_echouer($$insert into public.temoin_fiches (nom, jour, montant) values ('Direct', date '2026-12-03', 1)$$, 'temoin_par_fonction');
select pg_temp.doit_echouer($$delete from public.temoin_fiches$$, null);
-- Une autre voie (la routine, n8n) : aucun geste (la lecture en direct est refusée par la porte du serveur, préfixe `temoin_`).
select pg_temp.devant('temoa', 'alice@exemple.test', 'n8n');
select pg_temp.doit_echouer($$select public.temoin_ajouter('B', date '2026-12-03', 1)$$, 'personne_obligatoire');
-- Un autre espace : ne voit rien, ne retire rien.
select pg_temp.devant('temob', 'bob@exemple.test', 'ecran');
do $$ begin perform pg_temp.egal((select count(*)::int from public.temoin_fiches), 0, 'l''autre espace ne voit rien'); end $$;
select pg_temp.doit_echouer(format($$select public.temoin_retirer(%L)$$, (select id from ids where nom = 'a')), 'fiche_introuvable');
-- Retirer : une marque, la ligne reste ; une deuxième fois ne change rien.
select pg_temp.devant('temoa', 'alice@exemple.test', 'assistant:claude');
do $$
declare v uuid := (select id from ids where nom = 'a');
begin
  perform public.temoin_retirer(v);
  perform pg_temp.egal((select retire_par from public.temoin_fiches where id = v), 'alice@exemple.test', 'qui a retiré');
  perform pg_temp.egal(public.temoin_retirer(v) ->> 'inchange', 'true', 'déjà retirée');
  perform pg_temp.egal((select count(*)::int from public.temoin_fiches), 1, 'rien n''est supprimé');
end $$;
-- Ni robot, ni Pilotage : aucun droit.
set role robot_reflets;
select pg_temp.doit_echouer($$select * from public.temoin_fiches$$, null);
select pg_temp.doit_echouer($$select public.temoin_ajouter('B', date '2026-12-03', 1)$$, null);
set role indicateurs;
select pg_temp.doit_echouer($$select * from public.temoin_fiches$$, null);
reset role;
-- « espace_id » : la colonne obligatoire, la sécurité par ligne forcée et l'unicité par espace.
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.temoin_fiches'::regclass and attname = 'espace_id' and attnotnull) then
    raise exception 'temoin_fiches sans espace_id obligatoire';
  end if;
  if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.temoin_fiches'::regclass) then
    raise exception 'temoin_fiches sans sécurité par ligne forcée';
  end if;
end $$;
