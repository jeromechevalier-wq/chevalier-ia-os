-- 226 (les bons) : bons_de_extraction et bons_de_facture en plpgsql rendent EXACTEMENT ce que rendaient les fonctions de 100. Données INVENTÉES (espace-a, @exemple.test).
-- B-1 : des analyses de toutes les formes (rien, pas de bons, liste vide, texte à la place, lecture qui ne colle pas, plages fausses) : mêmes lignes, même ordre.
-- B-2 : facture par facture, sous le rôle porte, mêmes bons ; il y a bien des factures avec bons et des factures sans.
-- B-3 : volatilité, chemin de recherche et droits inchangés ; 226 rejouée : mêmes textes.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

\ir aides_bl.inc

select public.preparer_espace('espace-a');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
do $$ begin
  perform pg_temp.fa('F1', pg_temp.bons('BL-101'));
  perform pg_temp.fa('F2', pg_temp.bons('102', '103'));
  perform pg_temp.fa('F3', null);
  perform pg_temp.fa('F4', pg_temp.bons('104', '104'));
  perform pg_temp.fa('F5', pg_temp.bons('105'), '7100001', 'avoir');
  perform pg_temp.fa('F6', pg_temp.bons('106'), '7100001', 'facture', false);
  perform pg_temp.fa('F7', '[]'::jsonb);
end $$;
reset role;

create temp table cas (n int primary key, extraction jsonb, lignes jsonb);
insert into cas
select row_number() over (), e.v::jsonb, l.v::jsonb
  from (values (null), ('{}'), ('{"bons":[]}'), ('{"bons":null}'), ('{"bons":"x"}'), ('{"bons":{}}'), ('null'),
               ('{"lignes_lues":[1,2],"bons":[{"numero":"A","premiere_ligne":1,"derniere_ligne":1},{"numero":"B","premiere_ligne":2,"derniere_ligne":2}]}'),
               ('{"lignes_lues":[1,2],"bons":[{"numero":"A","premiere_ligne":1,"derniere_ligne":2},{"numero":"V","premiere_ligne":2,"derniere_ligne":1}]}'),
               ('{"lignes_lues":[1,2],"bons":[{"numero":"A","premiere_ligne":1,"derniere_ligne":9}]}'),
               ('{"lignes_lues":[1,3],"bons":[{"numero":"A","premiere_ligne":1,"derniere_ligne":2}]}'),
               ('{"lignes_lues":[1,"abc"],"bons":[{"numero":"A","premiere_ligne":1,"derniere_ligne":2}]}'),
               ('{"lignes_lues":[1,2],"bons":[{"numero":"","premiere_ligne":1,"derniere_ligne":2}]}'),
               ('{"lignes_lues":[1,2],"bons":["x"]}')) e(v)
 cross join (values (null), ('[]'), ('{}'),
               ('[{"position":1,"valeur_lue_montant_ht":1,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":2,"ajoutee_a_la_main":false}]'),
               ('[{"position":1,"valeur_lue_montant_ht":1},{"position":2,"valeur_lue_montant_ht":2},{"position":3,"valeur_lue_montant_ht":5,"ajoutee_a_la_main":true}]')) l(v);
grant select on cas to public;
create temp table photo (quand text, quoi text, cle text, rendu text);
grant select, insert on photo to public;
create function pg_temp.photographier(p_quand text) returns void language plpgsql as $$
begin
  insert into photo select p_quand, 'extraction', c.n::text, coalesce((select jsonb_agg(to_jsonb(b) order by o)::text from public.bons_de_extraction(c.extraction, c.lignes) with ordinality b(numero, premiere_ligne, derniere_ligne, rang, o)), '-') from cas c;
  insert into photo select p_quand, 'facture', p.nom, coalesce((select jsonb_agg(to_jsonb(b) order by o)::text from public.bons_de_facture(p.id) with ordinality b(numero, premiere_ligne, derniere_ligne, rang, o)), '-')
    from (select nom, id from p157 union all select 'aucune', gen_random_uuid()) p;
end $$;
grant execute on function pg_temp.photographier(text) to public;
create temp table droits as select proname, provolatile::text || proconfig::text || coalesce(proacl::text, '') as d from pg_proc where proname in ('bons_de_facture', 'bons_de_extraction') and pronamespace = 'public'::regnamespace;

\ir ../scripts/226-revenir.sql
do $$ begin perform pg_temp.egal((select count(*)::int from pg_proc p join pg_language l on l.oid = p.prolang where proname in ('bons_de_facture', 'bons_de_extraction') and lanname = 'sql'), 2, 'B-0 : revenu aux fonctions de 100'); end $$;
set role porte;
select pg_temp.photographier('avant');
reset role;
\ir ../migrations/226_surcout_plus_rapide.sql
set role porte;
select pg_temp.photographier('apres');
reset role;
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_proc p join pg_language l on l.oid = p.prolang where proname in ('bons_de_facture', 'bons_de_extraction') and lanname = 'plpgsql'), 2, 'B-0 : 226 installée');
  perform pg_temp.egal((select count(*)::int from photo a join photo b using (quoi, cle) where a.quand = 'avant' and b.quand = 'apres' and a.rendu is distinct from b.rendu), 0, 'B-1 et B-2 : mêmes lignes');
  perform pg_temp.egal((select count(*) from photo where quand = 'apres'), (select count(*) from photo where quand = 'avant'), 'B-1 : même nombre de cas');
  perform pg_temp.egal((select count(*) >= 3 from photo where quand = 'apres' and quoi = 'extraction' and rendu <> '-'), true, 'B-1 : des cas avec des bons');
  perform pg_temp.egal((select count(*) >= 4 from photo where quand = 'apres' and quoi = 'facture' and rendu <> '-'), true, 'B-2 : des factures avec bons');
  perform pg_temp.egal((select count(*) >= 3 from photo where quand = 'apres' and quoi = 'facture' and rendu = '-'), true, 'B-2 : des factures sans bons');
  perform pg_temp.egal((select count(*)::int from droits d join pg_proc p on p.proname = d.proname and p.pronamespace = 'public'::regnamespace
                         where d.d = p.provolatile::text || p.proconfig::text || coalesce(p.proacl::text, '')), 2, 'B-3 : volatilité, chemin et droits inchangés');
end $$;
