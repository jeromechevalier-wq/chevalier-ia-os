-- 173 : LES COMPTAGES, LECTURE SEULE (pas une migration). À jouer AVANT puis APRÈS 173, dans chaque espace (app.espace_id posé), par exemple dans un essai à blanc (begin … rollback).
-- Rend des nombres seulement, aucun nom. « a_decider » et « en_hausse » changent : c'est le but. « couts » et « negociations » doivent être IDENTIQUES avant et après.
select 'en_hausse' as quoi, count(*) filter (where e.en_hausse) as nombre, null::numeric as euros from public.v_hausses_etat e
union all
select 'a_decider', count(*) filter (where e.a_traiter), null from public.v_hausses_etat e
union all
select 'a_decider_poids_a (compteur du menu)', count(*), null from public.v_hausses_a_traiter
union all
select 'enjeu_par_an_a_decider', count(v.enjeu_an), sum(v.enjeu_an) from public.v_hausses_etat e
  cross join lateral (select x.enjeu_an from public.enjeu_hausse_article(e.article_fournisseur_id) x) v where e.a_traiter
union all
select 'couts (depuis le 1er janvier ' || extract(year from c.date_depart) || ')', count(*), sum(c.total_euros) from public.carnets_hausses c where c.sorte = 'annuel' and c.archive_le is null group by c.date_depart
union all
select 'negociations (avoir demandé)', count(*), sum(c.total_euros) from public.carnets_hausses c where c.sorte = 'negociation' and c.archive_le is null
order by 1;
