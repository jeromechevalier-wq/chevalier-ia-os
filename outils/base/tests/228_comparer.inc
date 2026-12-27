-- 228 : la comparaison, incluse par les trois fichiers 228_* APRÈS leur jeu (repris d'un test existant). Espace par espace, sous le rôle porte, chaque ligne
-- (toutes colonnes, nombre d'exemplaires compris) des vues touchées et de bons_de_facture : textes d'avant (scripts/228-revenir.sql) = textes de 228.
reset role;
set statement_timeout = '300s';
\ir ../migrations/226_surcout_plus_rapide.sql
create temp table photo228 (quand text, vue text, espace text, ligne text);
grant select, insert on photo228 to public;
create function pg_temp.photo228(p_quand text) returns void language plpgsql as $$
declare e text; v text;
begin
  foreach e in array (select array_agg('espace-' || chr(n)) from generate_series(97, 122) n) loop
    perform set_config('app.espace_id', e, false), set_config('app.utilisateur', 'photo@exemple.test', false);
    foreach v in array array['v_negociations', 'v_negociations_totaux', 'v_bl_facture', 'v_comptes_montants'] loop
      execute format('insert into photo228 select %L, %L, %L, to_jsonb(x)::text from public.%I x', p_quand, v, e, v);
    end loop;
    insert into photo228 select p_quand, 'bons_de_facture', e, f.id::text || coalesce((select jsonb_agg(to_jsonb(b) order by o)::text
      from public.bons_de_facture(f.id) with ordinality b(numero, premiere_ligne, derniere_ligne, rang, o)), '-') from public.factures f;
  end loop;
end $$;
grant execute on function pg_temp.photo228(text) to public;
\ir ../scripts/228-revenir.sql
set role porte;
select pg_temp.photo228('avant');
reset role;
\ir ../migrations/228_vues_plus_rapides.sql
\ir ../migrations/228_vues_plus_rapides.sql
set role porte;
select pg_temp.photo228('apres');
reset role;
select vue, count(*) as lignes from photo228 where quand = 'avant' group by vue order by vue;
do $$
declare n int;
begin
  select count(*) into n from (
    (select vue, espace, ligne from photo228 where quand = 'avant' except all select vue, espace, ligne from photo228 where quand = 'apres')
    union all
    (select vue, espace, ligne from photo228 where quand = 'apres' except all select vue, espace, ligne from photo228 where quand = 'avant')) d;
  if n <> 0 then raise exception '228 : % ligne(s) différente(s) entre avant et après', n; end if;
end $$;
