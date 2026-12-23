-- 162-volume.sql : LA MESURE DE VITESSE des colonnes quantite_12_mois et enjeu_an (pas une migration, pas dans la coche des tests). À jouer À LA MAIN sur une base JETABLE où toutes
-- les migrations sont installées :  psql -X -v ON_ERROR_STOP=1 -d <base « plan… » ou « …essai… »> -f outils/base/scripts/162-volume.sql
-- Il charge le jeu de 137-volume.sql (qui refuse toute autre base, et qui retire puis rejoue 137), remet 161 et 162, puis lit v_carnets_hausses filtrée sur UN fournisseur et l'année,
-- sans puis avec les deux colonnes, pour le fournisseur qui a le plus d'articles et pour celui qui a le plus d'achats par article. Données INVENTÉES seulement.
\ir 162-revenir.sql
\ir 137-volume.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../tests/aides.inc
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
set role porte;
do $$
declare v_f record; t timestamptz; v_n int; v_ms numeric; v_ms2 numeric; v_ms3 numeric; v_x numeric; v_y numeric; v_an date := date_trunc('year', now() at time zone 'Europe/Paris')::date;
begin
  for v_f in (select v.fournisseur_id, count(*) as n from public.v_carnets_hausses v where v.date_depart = v_an and v.sorte = 'annuel' group by 1 order by 2 desc, 1 limit 1)
             union all (select v.fournisseur_id, count(*) from public.v_carnets_hausses v where v.date_depart = v_an and v.sorte = 'annuel' group by 1 order by max(v.nb_achats) desc nulls last limit 1) loop
    t := clock_timestamp();
    select count(*), sum(v.total_euros) into v_n, v_x from public.v_carnets_hausses v where v.fournisseur_id = v_f.fournisseur_id and v.date_depart = v_an and v.sorte = 'annuel';
    v_ms := round(extract(epoch from clock_timestamp() - t)::numeric * 1000, 1);
    t := clock_timestamp();
    select sum(v.quantite_12_mois), sum(v.enjeu_an) into v_x, v_y from public.v_carnets_hausses v where v.fournisseur_id = v_f.fournisseur_id and v.date_depart = v_an and v.sorte = 'annuel';
    v_ms2 := round(extract(epoch from clock_timestamp() - t)::numeric * 1000, 1);
    t := clock_timestamp();
    select sum(public.carnets_quantite_12_mois(public.carnets_achats_article(v.article_fournisseur_id), v.unite_normalisee)) into v_y
      from public.v_carnets_hausses v where v.fournisseur_id = v_f.fournisseur_id and v.date_depart = v_an and v.sorte = 'annuel';
    v_ms3 := round(extract(epoch from clock_timestamp() - t)::numeric * 1000, 1);
    raise notice 'MESURE 162 : fournisseur de % articles : sans les colonnes % ms ; avec les deux % ms ; témoin, les factures relues par carnets_achats_article UNE fois par article : % ms (quantités : % et %)',
      v_n, v_ms, v_ms2, v_ms3, v_x, v_y;
  end loop;
end $$;
reset role;
