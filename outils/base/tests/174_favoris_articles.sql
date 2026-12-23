-- 174 : UN ARTICLE EN FAVORI (migration 174). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- « node outils/base/tester.js --seul 174 », et avec --comme-cloudsql. Chaque message d'erreur commence par le numéro du critère (FA-n).
-- FA-1 poser et retirer l'étoile d'un article de fournisseur et d'un article interne ; FA-2 par personne ; FA-3 clé inconnue, mal formée, d'un autre genre, genre inconnu ;
-- FA-4 un autre espace ; FA-5 chantier, entreprise et agence comme avant ; FA-6 droits ; FA-7 rejeu, retour arrière (aucune étoile perdue), réinstallation.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '120s';
reset role;
select set_config('app.par_ou', 'ecran', false);
set role porte;   -- comme les autres tests : sous les règles d'accès, un espace ne voit pas l'autre
create temp table jeu_a as select * from pg_temp.peupler('espace-a', 'FAVA', '7340001');
create temp table jeu_b as select * from pg_temp.peupler('espace-b', 'FAVB', '7340002');
grant select on jeu_a, jeu_b to public;
create or replace function pg_temp.nb(p_genre text) returns integer language sql as $$ select count(*)::integer from public.lister_favoris_os() f where f.genre = p_genre $$;
grant execute on function pg_temp.nb(text) to public;

set role porte;
select pg_temp.entrer('espace-a', 'lea@exemple.test');
-- ------------------------------------------------------------------ FA-1
select pg_temp.egal(public.basculer_favori_os('article', article_id::text), true, 'FA-1 : article mis en favori') from jeu_a;
select pg_temp.egal(public.basculer_favori_os('article_interne', upper(reference_id::text)), true, 'FA-1 : article interne mis en favori (majuscules acceptées)') from jeu_a;
select pg_temp.egal((select count(*)::integer from public.lister_favoris_os() f, jeu_a j where (f.genre, f.cle) in (('article', j.article_id::text), ('article_interne', j.reference_id::text))), 2, 'FA-1 : les deux sont listés');
select pg_temp.egal(public.basculer_favori_os('article', article_id::text), false, 'FA-1 : second clic : retiré') from jeu_a;
select pg_temp.egal(pg_temp.nb('article'), 0, 'FA-1 : plus listé');
select pg_temp.egal(public.basculer_favori_os('article', article_id::text), true, 'FA-1 : remis') from jeu_a;
-- ------------------------------------------------------------------ FA-2
select pg_temp.entrer('espace-a', 'marc@exemple.test');
select pg_temp.egal(pg_temp.nb('article') + pg_temp.nb('article_interne'), 0, 'FA-2 : une autre personne ne voit pas ces étoiles');
-- ------------------------------------------------------------------ FA-3
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', gen_random_uuid()), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', 'pas-un-identifiant'), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, null)', 'article_interne'), 'favori_cle_inconnue');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', reference_id), 'favori_cle_inconnue') from jeu_a;
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article_interne', article_id), 'favori_cle_inconnue') from jeu_a;
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'facture', facture_id), 'favori_genre_inconnu') from jeu_a;
select pg_temp.doit_echouer(format('select public.basculer_favori_os(null, %L)', article_id), 'favori_genre_inconnu') from jeu_a;
-- ------------------------------------------------------------------ FA-4
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', article_id), 'favori_cle_inconnue') from jeu_b;
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article_interne', reference_id), 'favori_cle_inconnue') from jeu_b;
select pg_temp.entrer('espace-b', 'lea@exemple.test');
select pg_temp.egal(pg_temp.nb('article') + pg_temp.nb('article_interne'), 0, 'FA-4 : la même personne dans un autre espace');
select pg_temp.entrer('', 'lea@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', article_id), 'acces_base_refuse') from jeu_a;
-- ------------------------------------------------------------------ FA-5
select pg_temp.entrer('espace-a', 'lea@exemple.test');
select pg_temp.egal(public.basculer_favori_os('chantier', chantier_id::text), true, 'FA-5 : chantier') from jeu_a;
select pg_temp.egal(public.basculer_favori_os('entreprise', f.siren), true, 'FA-5 : entreprise') from jeu_a j join public.fournisseurs f on f.id = j.fournisseur_id;
select pg_temp.egal(public.basculer_favori_os('agence', e.siret), true, 'FA-5 : agence') from jeu_a j join public.etablissements_fournisseur e on e.id = j.agence_id;
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'chantier', gen_random_uuid()), 'favori_cle_inconnue');
-- ------------------------------------------------------------------ FA-6
reset role;
do $$ declare r text; begin
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.favori_article_verifie(text, text)', 'execute'), false, 'FA-6 : ' || r);
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.favori_article_verifie(text, text)', 'execute'), true, 'FA-6 : la porte');
  perform pg_temp.egal((select count(*)::integer from pg_proc p where p.proname in ('favori_article_verifie', 'basculer_favori_os') and p.pronamespace = 'public'::regnamespace and p.prosecdef), 0, 'FA-6 : jamais « security definer »');
end $$;
-- ------------------------------------------------------------------ FA-7
create or replace function pg_temp.forme() returns text language sql as $$
  select md5((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace)
      || (select string_agg(c.conname || pg_get_constraintdef(c.oid), '|' order by c.conname) from pg_constraint c where c.conrelid = 'public.favoris_os'::regclass))
$$;
create or replace function pg_temp.etoiles() returns text language sql as $$ select count(*) || ':' || md5(string_agg(f::text, '|' order by f.id)) from public.favoris_os f $$;
select pg_temp.entrer('espace-a', 'migration');
create temp table avant174 as select pg_temp.forme() as f, pg_temp.etoiles() as e;
\ir ../migrations/174_favoris_articles.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.forme() || pg_temp.etoiles(), (select f || e from avant174), 'FA-7 : rejouée : rien ne change');
\ir ../scripts/174-revenir.sql
\ir ../scripts/174-revenir.sql
select pg_temp.egal(pg_temp.etoiles(), (select e from avant174), 'FA-7 : retour arrière : aucune étoile perdue');
select pg_temp.entrer('espace-a', 'lea@exemple.test');
select pg_temp.doit_echouer(format('select public.basculer_favori_os(%L, %L)', 'article', article_id), 'favori_genre_inconnu') from jeu_a;
select pg_temp.egal(public.basculer_favori_os('chantier', chantier_id::text), false, 'FA-7 : retour arrière : le chantier marche toujours') from jeu_a;
reset role;
\ir ../migrations/174_favoris_articles.sql
select pg_temp.egal(pg_temp.forme(), (select f from avant174), 'FA-7 : réinstallée : comme avant');
