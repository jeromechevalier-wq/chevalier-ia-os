-- 164-volume.sql : LA MESURE DE VITESSE de negociation_achats_article avec 164 (pas une migration, pas dans la coche des tests). À jouer À LA MAIN sur une base JETABLE où toutes les
-- migrations sont installées :  psql -X -v ON_ERROR_STOP=1 -d <base « plan… » ou « …essai… »> -f outils/base/scripts/164-volume.sql
-- Il charge le jeu de 137-volume.sql par 162-volume.sql (qui refuse toute autre base) : 7 700 factures ; puis 60 factures en attente sur un même article, 300 factures au numéro corrigé et 5 vraies copies
-- (le cas lent : chacune est relue pour chaque facture en attente), et mesure la fonction sans 164, puis avec. Données INVENTÉES seulement.
\ir 162-volume.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../tests/aides.inc
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
select count(pg_temp.facture('Fournisseur banc VIT', pg_temp.siren('7420099'), 'VITA-' || n, (select j from jour) - n, jsonb_build_array(pg_temp.ligne('VIT-01', 'Produit VIT numero 1', 1, 12, 'sac')), 'facture')) as en_attente
  from generate_series(1, 60) n;
select set_config('app.par_ou', 'robot:routine', false);
select sum(public.relier_lignes_en_attente(500)) from generate_series(1, 6);
select set_config('app.par_ou', 'ecran', false);
select count(public.corriger_champ(f.id, 'numero', 'CORRIGE-' || f.numero)) as numeros_corriges
  from (select id, numero from public.factures where statut = 'acceptee' order by id limit 300) f;
-- Cinq vraies copies : cinq factures comptées dont le numéro est corrigé sur celui d'une facture en attente.
select count(public.corriger_champ(f.id, 'numero', 'VITA-' || f.n)) as copies
  from (select id, row_number() over (order by id) as n from public.factures where statut = 'acceptee' and numero like 'VIT-1%' and fournisseur = 'Fournisseur banc VIT' order by id limit 5) f;
reset role;
analyze;
create or replace function pg_temp.mesurer(p_quoi text) returns void language plpgsql as $$
declare v_a uuid; t timestamptz; v_n int; i int;
begin
  select a.id into v_a from public.articles_fournisseur a where a.reference = 'VIT-01';
  perform public.negociation_achats_article(v_a);
  t := clock_timestamp();
  for i in 1..5 loop v_n := jsonb_array_length(public.negociation_achats_article(v_a)); end loop;
  raise notice 'MESURE 164 : % : % achats, % ms par appel', p_quoi, v_n, round(extract(epoch from clock_timestamp() - t)::numeric * 200, 1);
end $$;
grant execute on function pg_temp.mesurer(text) to public;
\ir 164-revenir.sql
set role porte;
select pg_temp.mesurer('sans 164');
reset role;
\ir ../migrations/164_copie_comptee_hors_avoir.sql
\ir ../tests/aides.inc
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
set role porte;
select pg_temp.mesurer('avec 164');
reset role;
