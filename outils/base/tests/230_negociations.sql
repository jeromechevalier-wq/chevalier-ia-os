-- 230 : MÊMES RÉSULTATS sur les négociations. Le jeu (données inventées) est celui du test 53_a_negocier, rejoué en entier, puis la comparaison avant / après.
\ir 53_a_negocier.sql
\ir 230_comparer.inc
do $$ begin
  if (select count(*) from photo230 where quand = 'avant' and vue = 'v_negociations') < 1 then raise exception '230 : le jeu ne contient rien à comparer dans v_negociations'; end if;
end $$;
-- Sans aucune négociation, le surcoût n'est plus calculé : le plan dit « never executed ».
select set_config('app.espace_id', 'espace-z', false);
set role porte;
do $$
declare l record; tout text := '';
begin
  for l in execute 'explain (analyze, costs off, timing off) select * from public.v_negociations' loop tout := tout || l."QUERY PLAN" || E'\n'; end loop;
  if strpos(tout, 'never executed') = 0 or strpos(tout, 'One-Time Filter') = 0 then raise exception '230 : le surcoût est encore calculé sans négociation : %', tout; end if;
end $$;
reset role;
