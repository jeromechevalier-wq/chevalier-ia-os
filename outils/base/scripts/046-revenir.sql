-- 046 : RETOUR ARRIÈRE. Remet le texte de v_hausses_cartes de 044 (recopié MOT POUR MOT de migrations/044_periode_achats.sql, partie 7), et rien
-- d'autre : le surcoût redevient divisé par la période (12 ou 24 mois), même quand les achats couvrent moins de temps.
-- Ce n'est PAS une migration (le test 47 le joue sur une base jetable).
-- ORDRE : 046-revenir AVANT 044-revenir (044-revenir refuse de tourner tant que 046 est installée).
-- Refuse si 044 n'est pas installée (v_hausses_cartes absente) : il remettrait sinon une vue sans le reste de 044.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/046-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/046_surcout_mois_couverts.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 047 (01/12/2026) : refus tant que 047 est installée (047-revenir d'abord), sinon 044 reviendrait sous les vues de 047 sans rien dire.
select (to_regclass('public.v_hausses_surcout_lignes') is not null) as revenir_046_bloque_047 \gset
\if :revenir_046_bloque_047
do $$ begin raise exception '046-revenir : la migration 047 est installée : joue d''abord scripts/047-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif
select (to_regclass('public.v_hausses_cartes') is null or to_regprocedure('public.periode_mois()') is null) as revenir_046_bloque \gset
\if :revenir_046_bloque
do $$ begin raise exception '046-revenir : la migration 044 n''est pas installée (v_hausses_cartes absente) : rien n''a été fait.'; end $$;
\quit
\endif

do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_cartes with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.montant_ht,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then x.quantite / x.coefficient else x.quantite end as quantite
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), volumes as (
  select l.article_fournisseur_id, sum(l.quantite) as quantite_periode, sum(l.montant_ht) as montant_periode, count(*)::integer as nb_achats_periode
    from l group by l.article_fournisseur_id
), etat as (
  select e.article_fournisseur_id, e.date_dernier, e.prix_dernier,
         case when e.article_reference_id is not null and e.coefficient is not null then e.article_reference_id end as groupe_id,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur
    from public.v_hausses_etat e
    join public.articles_fournisseur af on af.id = e.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
), moins_cher as (
  select distinct on (t.groupe_id) t.groupe_id, t.article_fournisseur_id, t.fournisseur_id, t.fournisseur, t.prix_dernier, t.date_dernier
    from etat t
   where t.groupe_id is not null and t.prix_dernier > 0
   order by t.groupe_id, t.prix_dernier, t.fournisseur collate %1$s, t.article_fournisseur_id
), periode as (
  select public.periode_mois() as mois
)
select e.article_fournisseur_id, p.mois as periode_mois, e.groupe_id as article_reference_id, e.prix_dernier, e.date_dernier,
       coalesce(v.quantite_periode, 0)::numeric as quantite_periode, coalesce(v.montant_periode, 0)::numeric as montant_periode,
       coalesce(v.nb_achats_periode, 0) as nb_achats_periode,
       m.article_fournisseur_id as article_moins_cher_id, m.fournisseur_id as fournisseur_moins_cher_id, m.fournisseur as fournisseur_moins_cher,
       m.prix_dernier as prix_moins_cher, m.date_dernier as date_moins_cher,
       case when m.article_fournisseur_id is not null then round(100 * (e.prix_dernier - m.prix_dernier) / m.prix_dernier, 2) end as ecart_moins_cher_pct,
       case when m.article_fournisseur_id is not null then round(coalesce(v.quantite_periode, 0) * (e.prix_dernier - m.prix_dernier) * 12 / p.mois, 2) end as surcout_an
  from etat e
  cross join periode p
  left join volumes v on v.article_fournisseur_id = e.article_fournisseur_id
  left join moins_cher m on m.groupe_id = e.groupe_id and m.article_fournisseur_id <> e.article_fournisseur_id and e.prix_dernier > m.prix_dernier
$sql$, v_coll);
end $vue$;
