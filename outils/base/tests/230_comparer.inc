-- 230 : la comparaison, incluse par les trois fichiers 230_* APRÈS leur jeu (repris d'un test existant). Espace par espace, sous le rôle porte, chaque ligne
-- (toutes colonnes, nombre d'exemplaires compris) des vues touchées et de bons_de_facture : textes d'avant (scripts/230-revenir.sql) = textes de 230.
reset role;
set statement_timeout = '300s';
\ir ../migrations/226_surcout_plus_rapide.sql
create temp table photo230 (quand text, vue text, espace text, ligne text);
grant select, insert on photo230 to public;
create function pg_temp.photo230(p_quand text) returns void language plpgsql as $$
declare e text; v text;
begin
  foreach e in array (select array_agg('espace-' || chr(n)) from generate_series(97, 122) n) loop
    perform set_config('app.espace_id', e, false), set_config('app.utilisateur', 'photo@exemple.test', false);
    foreach v in array array['v_negociations', 'v_negociations_totaux', 'v_bl_facture', 'v_comptes_montants'] loop
      execute format('insert into photo230 select %L, %L, %L, to_jsonb(x)::text from public.%I x', p_quand, v, e, v);
    end loop;
    insert into photo230 select p_quand, 'bons_de_facture', e, f.id::text || coalesce((select jsonb_agg(to_jsonb(b) order by o)::text
      from public.bons_de_facture(f.id) with ordinality b(numero, premiere_ligne, derniere_ligne, rang, o)), '-') from public.factures f;
  end loop;
end $$;
grant execute on function pg_temp.photo230(text) to public;
\ir ../scripts/230-revenir.sql
set role porte;
select pg_temp.photo230('avant');
reset role;
\ir ../migrations/230_vues_plus_rapides.sql
\ir ../migrations/230_vues_plus_rapides.sql
set role porte;
select pg_temp.photo230('apres');
reset role;
select vue, count(*) as lignes from photo230 where quand = 'avant' group by vue order by vue;
do $$
declare n int;
begin
  select count(*) into n from (
    (select vue, espace, ligne from photo230 where quand = 'avant' except all select vue, espace, ligne from photo230 where quand = 'apres')
    union all
    (select vue, espace, ligne from photo230 where quand = 'apres' except all select vue, espace, ligne from photo230 where quand = 'avant')) d;
  if n <> 0 then raise exception '230 : % ligne(s) différente(s) entre avant et après', n; end if;
end $$;
