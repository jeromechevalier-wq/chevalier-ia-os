-- 165-volume.sql : LA MESURE DE VITESSE de 165, avant et après (pas une migration, pas dans la coche des tests). À jouer À LA MAIN sur une base JETABLE NEUVE où toutes les migrations sont
-- installées :  psql -X -v ON_ERROR_STOP=1 -d <base « plan… » ou « …essai… »> -f outils/base/scripts/165-volume.sql     (environ 2 minutes)
-- Il charge l'espace « espace-volume » : 8 fournisseurs, 100 factures de 12 lignes chacun (800 factures, 9 600 lignes), des articles achetés jusqu'à 300 fois, 80 négociations ouvertes ; puis il
-- mesure SANS 165 (165-revenir.sql) et AVEC. Chaque mesure est la deuxième d'une même connexion. Données INVENTÉES seulement. Il REFUSE toute autre base.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
end $$;
\ir ../tests/aides.inc
\ir ../tests/165_banc.inc
select pg_temp.regler_periode('espace-volume', 24);
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select format('select pg_temp.lot(%s, 100, 12, 60, 200)', s), 'reset role', 'analyze', 'set role porte' from generate_series(1, 8) s
\gexec
select pg_temp.rapprocher();
reset role;
select public.relier_lignes_en_attente(20000) is not null;
analyze;
set role porte;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.negocier(80) as negociations_ouvertes;
reset role;
analyze;
create or replace function pg_temp.mesurer(p_quand text) returns void language plpgsql as $$
declare v_n uuid[]; v_a uuid[]; v_gros uuid; v_max int; t timestamptz; v_ms numeric[]; i int; v_an date := date_trunc('year', now() at time zone 'Europe/Paris')::date;
begin
  select array_agg(v.article_fournisseur_id order by v.nb_achats desc nulls last) into v_n from public.v_carnets_negociations v;
  select array_agg(x.article_fournisseur_id) into v_a from (select v.article_fournisseur_id from public.v_carnets_hausses v where v.sorte = 'annuel' and v.date_depart = v_an order by v.nb_achats desc nulls last limit 80) x;
  select x, jsonb_array_length(public.negociation_achats_article(x)) into v_gros, v_max from unnest(v_n) x order by 2 desc limit 1;
  for i in 1..2 loop
    t := clock_timestamp(); perform public.suggerer_negociation(v_gros);
    v_ms[1] := extract(epoch from clock_timestamp() - t) * 1000;
    t := clock_timestamp(); perform public.suggerer_negociation(x) from unnest(v_n) x;
    v_ms[2] := extract(epoch from clock_timestamp() - t) * 1000 / cardinality(v_n);
    t := clock_timestamp(); perform sum(v.quantite_12_mois), sum(v.enjeu_an) from public.v_carnets_hausses v where v.article_fournisseur_id = any (v_a) and v.sorte = 'annuel' and v.date_depart = v_an;
    v_ms[3] := extract(epoch from clock_timestamp() - t) * 1000;
    t := clock_timestamp(); perform sum(v.quantite_12_mois), sum(v.enjeu_an) from public.v_carnets_negociations v;
    v_ms[4] := extract(epoch from clock_timestamp() - t) * 1000;
  end loop;
  raise warning 'MESURE % : proposition d''un article de % achats : % ms ; en moyenne sur % articles : % ms ; quantité et enjeu de % carnets permanents : % ms ; de % négociations : % ms',
    p_quand, v_max, round(v_ms[1], 1), cardinality(v_n), round(v_ms[2], 1), cardinality(v_a), round(v_ms[3], 1), cardinality(v_n), round(v_ms[4], 1);
end $$;
grant execute on function pg_temp.mesurer(text) to public;
\ir 165-revenir.sql
set role porte;
select pg_temp.mesurer('AVANT 165');
reset role;
\ir ../migrations/165_vitesse_negociation.sql
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
set role porte;
select pg_temp.mesurer('APRÈS 165');
reset role;
