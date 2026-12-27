-- 226 : le surcoût sur un an et les bons de livraison d'une facture se calculent PLUS VITE, MÊME RÉSULTAT (26/12/2026). Deux « create or replace view » et deux
-- « create or replace function », rien d'autre (aucune table, colonne, index, droit ni donnée). PLAN : installée le 27/12/2026 dans les deux maisons qui ont Achats. Ailleurs : à installer APRÈS 047 et 100.
-- Les BONS (v_bons_facture, v_bl_rapprochement, v_bl_facture, la fiche facture) : voir la section 3.
--
-- Le problème : PostgreSQL ne sait pas estimer le statut calculé des factures, il croit n'avoir qu'UNE ligne à traiter. Il joint alors les résultats
-- intermédiaires par boucles imbriquées : le total des volumes refait pour CHAQUE carte, chaque achat comparé à chaque article (des millions de
-- comparaisons). Sur une petite instance, la processeur bridé, la lecture dépasse le délai de la porte (10 s). Aucun index n'y change rien.
--
-- Le remède, dans v_hausses_cartes (046) et v_hausses_surcout_lignes (047), textes recopiés mot pour mot sauf :
--   1. les jointures en cause s'écrivent « full join » + « offset 0 », puis un filtre qui redonne la jointure d'avant : un « full join » ne peut se faire
--      qu'en une passe (hachage ou fusion). NE PAS « simplifier » en « join » ni retirer « offset 0 » : la lenteur reviendrait (sans erreur) ;
--   2. le moins cher au prix moyen de chaque groupe se lit par une fenêtre sur la ligne elle-même (même tri, même départage), au lieu d'une jointure.
-- Mêmes colonnes, mêmes noms, mêmes types, mêmes lignes, mêmes montants : test 226 (les textes de 046 et 047 rejoués à côté, comparés ligne à ligne).
-- Les vues qui les lisent (v_hausses_calcul_surcout, v_negociations…) ne sont pas touchées ; droits et propriétaire survivent à « create or replace view ».
-- Retour arrière : scripts/226-revenir.sql. Rejouable. Tout rejeu va jusqu'à la DERNIÈRE migration (rejouer 046, 047 ou 100 seule remet la version lente).
-- Application sur la vraie base : compte propriétaire des tables, une transaction (lock_timeout=5s), sauvegarde avant, répétition à blanc.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_surcout_lignes') is null or to_regclass('public.v_hausses_cartes') is null
     or pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'couverture' then
    raise exception '226 demande les migrations 046 et 047 (v_hausses_cartes et v_hausses_surcout_lignes)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Les cartes (046)
do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_cartes with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.montant_ht, x.date_prix,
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
), couverture as materialized (
  -- 046 : les mois vraiment couverts par les achats de l'espace, entre 3 et la période (mois entiers + jours ÷ 30). « materialized » : calculé UNE
  -- fois par lecture (sinon PostgreSQL recopie la CTE dans la requête et refait le « exists » pour CHAQUE carte avec surcoût).
  select case when exists (select 1 from public.v_td_prix_lignes x
                            where x.article_fournisseur_id is not null
                              and x.date_prix < (((now() at time zone 'Europe/Paris')::date - make_interval(months => p.mois))::date))
              then p.mois::numeric
              else least(p.mois::numeric, greatest(3::numeric, coalesce(
                     (select extract(year from a.age) * 12 + extract(month from a.age) + extract(day from a.age) / 30.0
                        from (select age((now() at time zone 'Europe/Paris')::date, min(l.date_prix)) as age from l) a), p.mois::numeric)))
         end as mois_couverts
    from periode p
)
select e.article_fournisseur_id, p.mois as periode_mois, e.groupe_id as article_reference_id, e.prix_dernier, e.date_dernier,
       coalesce(e.quantite_periode, 0)::numeric as quantite_periode, coalesce(e.montant_periode, 0)::numeric as montant_periode,
       coalesce(e.nb_achats_periode, 0) as nb_achats_periode,
       m.article_fournisseur_id as article_moins_cher_id, m.fournisseur_id as fournisseur_moins_cher_id, m.fournisseur as fournisseur_moins_cher,
       m.prix_dernier as prix_moins_cher, m.date_dernier as date_moins_cher,
       case when m.article_fournisseur_id is not null then round(100 * (e.prix_dernier - m.prix_dernier) / m.prix_dernier, 2) end as ecart_moins_cher_pct,
       case when m.article_fournisseur_id is not null then round(coalesce(e.quantite_periode, 0) * (e.prix_dernier - m.prix_dernier) * 12 / c.mois_couverts, 2) end as surcout_an
  from (
    -- Chaque carte et ses volumes : FULL JOIN + « offset 0 » + filtre APRÈS. La jointure se fait en UNE passe ; avec « left join », PostgreSQL (qui croit
    -- n'avoir qu'une ligne) refaisait le total des volumes pour CHAQUE carte.
    select e0.*, v0.article_fournisseur_id as v_id, v0.quantite_periode, v0.montant_periode, v0.nb_achats_periode
      from etat e0
      full join volumes v0 on v0.article_fournisseur_id = e0.article_fournisseur_id
    offset 0
  ) e
  cross join periode p
  cross join couverture c
  left join moins_cher m on m.groupe_id = e.groupe_id and m.article_fournisseur_id <> e.article_fournisseur_id and e.prix_dernier > m.prix_dernier
 where e.article_fournisseur_id is not null
$sql$, v_coll);
end $vue$;

-- ------------------------------------------------------------------ 2. Les achats du calcul (047)
do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_surcout_lignes with (security_invoker = true) as
with l as materialized (
  -- 1. Les lignes de la période : le filtre et la forme de la CTE l de 046, avec en plus la facture, son numéro et l'unité. Quantité NON arrondie.
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.facture_id, x.numero, x.montant_ht, x.date_prix,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then x.quantite / x.coefficient else x.quantite end as quantite,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then coalesce(nullif(btrim(x.unite_reference), ''), x.unite) else x.unite end as unite
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), periode as (
  select public.periode_mois() as mois
), couverture as materialized (
  -- 2. RECOPIE MOT POUR MOT de la CTE couverture de 046 (v_hausses_cartes), lue sur la CTE l NON restreinte. Si 046 change, 047 change aussi.
  select case when exists (select 1 from public.v_td_prix_lignes x
                            where x.article_fournisseur_id is not null
                              and x.date_prix < (((now() at time zone 'Europe/Paris')::date - make_interval(months => p.mois))::date))
              then p.mois::numeric
              else least(p.mois::numeric, greatest(3::numeric, coalesce(
                     (select extract(year from a.age) * 12 + extract(month from a.age) + extract(day from a.age) / 30.0
                        from (select age((now() at time zone 'Europe/Paris')::date, min(l.date_prix)) as age from l) a), p.mois::numeric)))
         end as mois_couverts
    from periode p
), moyennes as (
  -- 3. Par article : quantités (non arrondies) et dépense de la période ; prix moyen = total ÷ quantité, arrondi à 4 décimales (somme nulle : vide).
  select l.article_fournisseur_id, sum(l.quantite) as quantite_periode, sum(l.montant_ht) as montant_periode,
         round(sum(l.montant_ht) / nullif(sum(l.quantite), 0), 4) as prix_moyen
    from l group by l.article_fournisseur_id
), cartes as (
  -- 4. Le calcul (a) de 046 : le groupe, le moins cher au dernier prix et surcout_an, tels quels.
  select c.article_fournisseur_id, c.periode_mois, c.article_reference_id, c.prix_dernier, c.date_dernier, c.article_moins_cher_id,
         c.fournisseur_moins_cher, c.prix_moins_cher, c.date_moins_cher, c.surcout_an
    from public.v_hausses_cartes c
), noms as (
  select af.id as article_fournisseur_id, af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur
    from public.articles_fournisseur af
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
), joint as materialized (
  -- 5. Moyennes, cartes et noms : une ligne par article. FULL JOIN + « offset 0 » + filtre APRÈS : la jointure se fait en UNE passe (hachage ou fusion).
  select * from (
    select mc.*, n.article_fournisseur_id as n_id, n.fournisseur_id, n.fournisseur
      from (
        select m.article_fournisseur_id, m.quantite_periode, m.montant_periode, m.prix_moyen,
               c.article_fournisseur_id as c_id, c.periode_mois, c.article_reference_id, c.prix_dernier, c.date_dernier, c.article_moins_cher_id,
               c.fournisseur_moins_cher, c.prix_moins_cher, c.date_moins_cher, c.surcout_an
          from moyennes m
          full join cartes c on c.article_fournisseur_id = m.article_fournisseur_id
        offset 0
      ) mc
      full join noms n on n.article_fournisseur_id = mc.article_fournisseur_id
    offset 0
  ) x
  where x.article_fournisseur_id is not null and x.c_id is not null and x.n_id is not null
), classes as (
  -- 6. Le moins cher AU PRIX MOYEN de chaque groupe, lu sur la ligne même (première de son groupe) : le plus petit prix moyen strictement positif ;
  --    à égalité, le nom du fournisseur (tri français), puis l'identifiant.
  select j.*,
         first_value(j.article_fournisseur_id) over w as mm_id, first_value(j.fournisseur) over w as mm_fournisseur,
         first_value(j.montant_periode) over w as mm_montant, first_value(j.quantite_periode) over w as mm_quantite, first_value(j.prix_moyen) over w as mm_prix
    from joint j
  window w as (partition by j.article_reference_id order by (j.prix_moyen > 0) desc nulls last, j.prix_moyen, j.fournisseur collate %1$s, j.article_fournisseur_id)
), articles as (
  -- 7. Par article : les deux écarts par unité (null si pas strictement positifs après arrondi).
  select c.article_fournisseur_id, c.periode_mois, c.article_reference_id, c.fournisseur_id, c.fournisseur, c.quantite_periode,
         c.article_moins_cher_id, c.fournisseur_moins_cher, round(c.prix_dernier, 4) as prix_dernier, c.date_dernier,
         round(c.prix_moins_cher, 4) as prix_moins_cher, c.date_moins_cher, c.surcout_an,
         case when c.article_moins_cher_id is not null and round(c.prix_dernier, 4) - round(c.prix_moins_cher, 4) > 0
              then round(c.prix_dernier, 4) - round(c.prix_moins_cher, 4) end as ecart_unitaire,
         c.prix_moyen,
         case when g.groupe then c.mm_id end as article_moins_cher_moyen_id, case when g.groupe then c.mm_fournisseur end as fournisseur_moins_cher_moyen,
         case when g.groupe then c.mm_montant end as montant_periode_moins_cher_moyen, case when g.groupe then c.mm_quantite end as quantite_periode_moins_cher_moyen,
         case when g.groupe then c.mm_prix end as prix_moyen_moins_cher,
         case when g.groupe and c.mm_id <> c.article_fournisseur_id and c.prix_moyen - c.mm_prix > 0
              then c.prix_moyen - c.mm_prix end as ecart_unitaire_moyen
    from classes c
   cross join lateral (select c.article_reference_id is not null and c.mm_prix > 0 as groupe) g
)
-- Ensuite seulement : les articles qui ont (a) OU (b), une ligne par achat.
select a.article_fournisseur_id, a.article_reference_id, a.fournisseur_id, a.fournisseur, a.ligne_id, a.facture_id, a.numero, a.date_prix,
       round(a.quantite, 6) as quantite, a.montant_ht, a.unite,
       a.ecart_unitaire, case when a.ecart_unitaire is not null then round(a.quantite * a.ecart_unitaire, 2) end as surcout_ligne,
       a.ecart_unitaire_moyen, case when a.ecart_unitaire_moyen is not null then round(a.quantite * a.ecart_unitaire_moyen, 2) end as surcout_ligne_moyen,
       a.article_moins_cher_id, a.article_moins_cher_moyen_id,
       -- Chiffres PAR ARTICLE, répétés sur chaque ligne (la vue v_hausses_calcul_surcout les regroupe).
       a.periode_mois, round(cv.mois_couverts, 2) as mois_couverts, round(a.quantite_periode, 6) as quantite_periode,
       a.fournisseur_moins_cher, a.prix_dernier, a.date_dernier, a.prix_moins_cher, a.date_moins_cher, a.surcout_an,
       a.prix_moyen, a.fournisseur_moins_cher_moyen, a.montant_periode_moins_cher_moyen,
       round(a.quantite_periode_moins_cher_moyen, 6) as quantite_periode_moins_cher_moyen, a.prix_moyen_moins_cher
  from (
    -- Les achats et leur article : FULL JOIN + « offset 0 » (même raison qu'à l'étape 5).
    select l0.ligne_id, l0.facture_id, l0.numero, l0.date_prix, l0.quantite, l0.montant_ht, l0.unite, l0.article_fournisseur_id as l_id, a0.*
      from l l0
      full join (select * from articles where ecart_unitaire is not null or ecart_unitaire_moyen is not null) a0 on a0.article_fournisseur_id = l0.article_fournisseur_id
    offset 0
  ) a
  cross join couverture cv
 where a.l_id is not null and a.article_fournisseur_id is not null
$sql$, v_coll);
end $vue$;

-- ------------------------------------------------------------------ 3. Les bons de livraison d'une facture (100)
-- bons_de_facture est appelée pour CHAQUE facture (deux fois par les vues du rapprochement) et faisait presque tout le temps de ces vues. Textes de 100, sauf :
--   - les deux fonctions passent en plpgsql : une fonction « sql » qui ne peut pas être dépliée est re-planifiée à CHAQUE appel ; plpgsql garde le plan ;
--   - bons_de_facture s'arrête tout de suite quand l'analyse du scan n'a aucun bon (inutile de relire les lignes de la facture : la réponse est vide).
-- Mêmes arguments, mêmes colonnes, mêmes lignes (test 226_bons).
create or replace function public.bons_de_extraction(p_extraction jsonb, p_lignes jsonb)
returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language plpgsql immutable parallel safe
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
 return query

  with lues as (
    select coalesce(case when jsonb_typeof(p_lignes) = 'array' then p_lignes end, '[]'::jsonb) as l
  ), retenues as (   -- les lignes lues par l'IA (sans celles ajoutées à la main), dans l'ordre des positions
    select (x.v ->> 'position') as pos, x.v -> 'valeur_lue_montant_ht' as m, row_number() over (order by (x.v ->> 'position')::numeric nulls last, x.o) as i
      from lues, jsonb_array_elements(lues.l) with ordinality x(v, o)
     where coalesce(x.v ->> 'ajoutee_a_la_main', 'false') <> 'true'
  ), montants as (
    select y.i, y.v from jsonb_array_elements(case when jsonb_typeof(p_extraction -> 'lignes_lues') = 'array' then p_extraction -> 'lignes_lues' else null end)
           with ordinality y(v, i)
  ), colle as (
    select jsonb_typeof(p_extraction -> 'lignes_lues') = 'array'
           and (select count(*) from retenues) = (select count(*) from montants)
           and not exists (
             select 1 from retenues r join montants m on m.i = r.i
              where r.pos is null or r.pos !~ '^-?[0-9]+(\.0+)?$' or r.pos::numeric <> r.i
                 or public.bons_centimes(r.m) is distinct from public.bons_centimes(m.v)
                 or public.bons_centimes(r.m) = -1   -- illisible d'un côté : jamais égal
           ) as ok
  ), n as (select count(*)::integer as n from retenues),
  bons as (
    select b.v, b.o::integer as rang from colle, jsonb_array_elements(case when colle.ok and jsonb_typeof(p_extraction -> 'bons') = 'array' then p_extraction -> 'bons' else '[]'::jsonb end) with ordinality b(v, o)
  ), nombres as (   -- les positions, seulement quand ce sont des nombres JSON (jamais de conversion d'un texte : un « abc » ne fait pas échouer la lecture)
    select bons.rang, bons.v,
           case when jsonb_typeof(bons.v -> 'premiere_ligne') = 'number' then (bons.v ->> 'premiere_ligne')::numeric end as p,
           case when jsonb_typeof(bons.v -> 'derniere_ligne') = 'number' then (bons.v ->> 'derniere_ligne')::numeric end as d
      from bons
  ), justes as (
    select x.rang, x.v ->> 'numero' as numero, x.p, x.d,
           coalesce(jsonb_typeof(x.v) = 'object' and jsonb_typeof(x.v -> 'numero') = 'string' and (x.v ->> 'numero') <> ''
                    and x.p = trunc(x.p) and x.d = trunc(x.d) and x.p >= 1 and x.d >= x.p - 1 and x.d <= (select n.n from n), false) as juste
      from nombres x
  )
  select j.numero, j.p::integer, j.d::integer, j.rang
    from justes j
   where not exists (select 1 from justes k where not k.juste)
     and j.d >= j.p
   order by j.rang;
end $$;

create or replace function public.bons_de_facture(p_facture_id uuid)
returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v jsonb;
begin
  select s0.extraction into v
    from (select 1) un
    left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
   cross join lateral (select x.extraction from public.factures_scans x
                        where x.facture_id = p_facture_id
                        order by (d.decision not in ('accepter', 'refuser') or d.decision is null or x.copie_le <= d.decide_le) desc, x.rang desc
                        limit 1) s0;
  -- sans aucun bon dans l'analyse, inutile de relire les lignes de la facture : la réponse est vide
  if jsonb_typeof(v -> 'bons') is distinct from 'array' or v -> 'bons' = '[]'::jsonb then return; end if;
  return query
  select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang
    from public.bons_de_extraction(v,
     (select coalesce(jsonb_agg(jsonb_build_object('position', l."position", 'valeur_lue_montant_ht', l.valeur_lue_montant_ht, 'ajoutee_a_la_main', l.ajoutee_a_la_main)
                                order by l."position"), '[]'::jsonb)
        from public.lignes_facture_detail l where l.facture_id = p_facture_id)) b;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
