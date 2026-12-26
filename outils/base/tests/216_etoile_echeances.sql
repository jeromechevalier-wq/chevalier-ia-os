-- 216 : L'ÉTOILE DU MODULE « ÉCHÉANCES ». Données INVENTÉES seulement. « node outils/base/tester.js --seul 216 ». Messages : EF-n.
-- EF-1 poser, lister, retirer (ligne, salarié, objet) ; EF-2 la ligne garde son étoile après renouvellement ; EF-3 par personne ; EF-4 clés refusées ;
-- EF-5 un autre espace ; EF-6 voies et droits ; EF-7 les autres genres comme avant ; EF-8 rejeu (216 et 174), retour arrière sans étoile perdue.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '120s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', p_par_ou, false);
end $$;
create temp table p216 (nom text primary key, id uuid);
grant select, insert on p216 to public;
create or replace function pg_temp.id(p_nom text) returns uuid language sql as $$ select id from p216 where nom = p_nom $$;
create or replace function pg_temp.cle(p_doc text, p_cible text default null) returns text language sql as $$
  select replace(pg_temp.id(p_doc)::text, '-', '') || coalesce(replace(pg_temp.id(p_cible)::text, '-', ''), '') $$;
create or replace function pg_temp.nb() returns integer language sql as $$ select count(*)::integer from public.lister_favoris_os() f where f.genre like 'echeance%' $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
do $$
declare v_sal uuid; v_cli uuid; v_fam uuid;
begin
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_sal from public.crmsql_etiquettes e where e.code = 'salarie';
  select e.id into v_cli from public.crmsql_etiquettes e where e.code = 'client_particulier';
  insert into p216 values ('sal', public.crmsql_creer_personne('Salarié A', null, null, null, null, null, null, null, array[v_sal], false, 'alice@exemple.test'));
  insert into p216 values ('client', public.crmsql_creer_personne('Client A', null, null, null, null, null, null, null, array[v_cli], false, 'alice@exemple.test'));
  perform public.echeances_poser_listes_de_depart();
  select f.id into v_fam from public.echeances_familles f order by f.ordre limit 1;
  insert into p216 select 'docsal', (public.echeances_creer_document(v_fam, 'Papier inventé salarié', 'salarie') ->> 'id')::uuid;
  insert into p216 select 'docobj', (public.echeances_creer_document(v_fam, 'Papier inventé véhicule', 'vehicule_engin') ->> 'id')::uuid;
  insert into p216 select 'docst', (public.echeances_creer_document(v_fam, 'Papier inventé sous-traitant', 'sous_traitant') ->> 'id')::uuid;
  insert into public.fournisseurs (siren, nom, statut) values ('216000018', 'Sous-traitant A', 'a_verifier');
  insert into p216 select 'st', f.id from public.fournisseurs f where f.nom = 'Sous-traitant A';
  perform public.modifier_fournisseur((select id from p216 where nom = 'st'), '{"sous_traitant": true}', 'alice@exemple.test');
  insert into p216 select 'docent', (public.echeances_creer_document(v_fam, 'Papier inventé entreprise', 'entreprise') ->> 'id')::uuid;
end $$;
insert into p216 select 'objet', (public.echeances_creer_objet('Utilitaire 1', 'vehicule') ->> 'id')::uuid;
select public.echeances_ajouter(pg_temp.id('docobj'), pg_temp.id('objet'), public.echeances_jour() + 10);
select public.echeances_ajouter(pg_temp.id('docst'), pg_temp.id('st'), public.echeances_jour() + 10);
insert into p216 select 'fsal', (public.echeances_ajouter(pg_temp.id('docsal'), pg_temp.id('sal'), public.echeances_jour() + 10) ->> 'id')::uuid;
insert into p216 select 'fent', (public.echeances_ajouter(pg_temp.id('docent'), null, public.echeances_jour() + 10) ->> 'id')::uuid;

-- EF-1
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docsal', 'sal')), true, 'EF-1 : ligne d''un salarié');
select pg_temp.egal(public.basculer_favori_os('echeance', upper(pg_temp.cle('docent'))), true, 'EF-1 : ligne de l''entreprise (majuscules)');
select pg_temp.egal(public.basculer_favori_os('echeance_salarie', pg_temp.id('sal')::text), true, 'EF-1 : salarié');
select pg_temp.egal(public.basculer_favori_os('echeance_objet', pg_temp.id('objet')::text), true, 'EF-1 : objet');
select pg_temp.egal(pg_temp.nb(), 4, 'EF-1 : listées');
select pg_temp.egal(public.basculer_favori_os('echeance_objet', pg_temp.id('objet')::text), false, 'EF-1 : retirée');
select pg_temp.egal(pg_temp.nb(), 3, 'EF-1 : plus listée');
-- EF-2
select public.echeances_renouveler(pg_temp.id('fsal'), public.echeances_jour() + 400);
select pg_temp.egal((select count(*)::integer from public.lister_favoris_os() f where f.genre = 'echeance' and f.cle = pg_temp.cle('docsal', 'sal')), 1, 'EF-2 : toujours là après renouvellement');
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docsal', 'sal')), false, 'EF-2 : se retire après renouvellement');
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docsal', 'sal')), true, 'EF-2 : se repose');
-- EF-2 bis : la ligne d'un véhicule et celle d'un sous-traitant
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docobj', 'objet')), true, 'EF-2 : ligne d''un véhicule');
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docst', 'st')), true, 'EF-2 : ligne d''un sous-traitant');
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docobj', 'objet')), false, 'EF-2 : véhicule retirée');
select pg_temp.egal(public.basculer_favori_os('echeance', pg_temp.cle('docst', 'st')), false, 'EF-2 : sous-traitant retirée');
-- EF-3
select pg_temp.devant('echea', 'marc@exemple.test');
select pg_temp.egal(pg_temp.nb(), 0, 'EF-3 : une autre personne ne les voit pas');
-- EF-4
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.cle('docsal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.cle('docent', 'sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.id('fsal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, null)', 'echeance'), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_salarie', pg_temp.id('client')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_objet', pg_temp.id('sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_autre', pg_temp.id('sal')), 'favori_genre_inconnu');
-- EF-5
select pg_temp.devant('echeb', 'alice@exemple.test');
select pg_temp.egal(pg_temp.nb(), 0, 'EF-5 : autre espace');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.cle('docsal', 'sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_salarie', pg_temp.id('sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_objet', pg_temp.id('objet')), 'favori_cle_inconnue');
-- EF-6
select pg_temp.devant('echea', 'alice@exemple.test', 'n8n');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.cle('docsal', 'sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_salarie', pg_temp.id('sal')), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_objet', pg_temp.id('objet')), 'favori_cle_inconnue');
reset role;
do $$ declare r text; begin
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs', 'robot_tiers'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.favori_echeance_verifie(text, text)', 'execute'), false, 'EF-6 : ' || r);
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.favori_echeance_verifie(text, text)', 'execute'), true, 'EF-6 : la porte');
  perform pg_temp.egal((select count(*)::integer from pg_proc p where p.proname in ('favori_echeance_verifie', 'favori_cle_verifiee') and p.pronamespace = 'public'::regnamespace and p.prosecdef), 0, 'EF-6 : jamais « security definer »');
end $$;
-- EF-7
set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'chantier', gen_random_uuid()), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', gen_random_uuid()), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'facture', gen_random_uuid()), 'favori_genre_inconnu');
-- EF-7 bis : l'ancien geste refuse proprement les genres du module, et n'écrit rien
select pg_temp.doit_echouer(format('select public.basculer_favori(%L, %L)', 'echeance', pg_temp.cle('docsal', 'sal')), 'favori_genre_inconnu');
select pg_temp.doit_echouer(format('select public.basculer_favori(%L, %L)', 'echeance_salarie', pg_temp.id('sal')), 'favori_genre_inconnu');
select pg_temp.doit_echouer(format('select public.basculer_favori(%L, %L)', 'echeance_objet', pg_temp.id('objet')), 'favori_genre_inconnu');
select pg_temp.egal((select count(*)::integer from public.favoris f where f.genre like 'echeance%'), 0, 'EF-7 : rien d''écrit dans l''ancienne table');
-- EF-8
reset role;
create or replace function pg_temp.forme() returns text language sql as $$
  select md5((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace)
      || (select string_agg(c.conname || pg_get_constraintdef(c.oid), '|' order by c.conname) from pg_constraint c where c.conrelid = 'public.favoris_os'::regclass))
$$;
create or replace function pg_temp.etoiles() returns text language sql as $$ select count(*) || ':' || md5(string_agg(f::text, '|' order by f.id)) from public.favoris_os f $$;
select pg_temp.devant('echea', 'migration');
create temp table avant216 as select pg_temp.forme() as f, pg_temp.etoiles() as e;
\ir ../migrations/216_etoile_echeances.sql
\ir ../migrations/174_favoris_articles.sql
select pg_temp.devant('echea', 'migration');
select pg_temp.egal(pg_temp.forme() || pg_temp.etoiles(), (select f || e from avant216), 'EF-8 : 216 puis 174 rejouées : rien ne change');
\ir ../scripts/216-revenir.sql
\ir ../scripts/216-revenir.sql
select pg_temp.egal(pg_temp.etoiles(), (select e from avant216), 'EF-8 : retour arrière : aucune étoile perdue');
set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance', pg_temp.cle('docsal', 'sal')), 'favori_genre_inconnu');
reset role;
\ir ../migrations/216_etoile_echeances.sql
select pg_temp.egal(pg_temp.forme(), (select f from avant216), 'EF-8 : réinstallée : comme avant');

-- EF-9 : le salarié part (étiquette retirée) : son étoile se retire quand même, mais ne se repose pas ; par n8n, toujours refusé
set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
select public.crmsql_poser_etiquettes_personne(pg_temp.id('sal'), array(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier'), 'alice@exemple.test');
select pg_temp.devant('echea', 'alice@exemple.test', 'n8n');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_salarie', pg_temp.id('sal')), 'favori_cle_inconnue');
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.egal(public.basculer_favori_os('echeance_salarie', pg_temp.id('sal')::text), false, 'EF-9 : salarié parti : l''étoile se retire');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_salarie', pg_temp.id('sal')), 'favori_cle_inconnue');
-- EF-10 : rejeu de 005 (les genres du module tombent), puis 174 et 216 : tout revient
reset role;
select pg_temp.devant('echea', 'migration');
\ir ../migrations/005_fonctions_metier.sql
set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'echeance_objet', pg_temp.id('objet')), 'favori_genre_inconnu');
reset role;
select pg_temp.devant('echea', 'migration');
\ir ../migrations/174_favoris_articles.sql
\ir ../migrations/216_etoile_echeances.sql
set role porte;
select pg_temp.devant('echea', 'alice@exemple.test');
select pg_temp.egal(public.basculer_favori_os('echeance_objet', pg_temp.id('objet')::text), true, 'EF-10 : 005 puis 216 : l''étoile revient');
