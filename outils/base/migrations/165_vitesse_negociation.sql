-- 165 : LA PROPOSITION DE NÉGOCIATION ET L'ENJEU PAR AN PLUS RAPIDES, MÊMES RÉSULTATS (machine à calculer les hausses, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- Mesuré après la mise en ligne, sur un gros espace : la proposition (suggerer_negociation, 163) prend 2,4 à 2,8 s par article ; lire quantite_12_mois et enjeu_an (162) de 80 articles
-- prend 9 s, pour une coupure à 10 s. Les causes, trouvées sur une base jetable (scripts/165-volume.sql) :
--   1. negociation_repere_propose (163) lisait v_hausses_passage et v_hausses_etat (132) pour UN article : ces vues calculent d'abord les prix de TOUS les articles de l'espace.
--      Une fonction neuve, negociation_date_passage(article), fait le même calcul avec les seuls achats de l'article (carnets_achats_article, 137).
--   2. negociation_achats_article (161) et carnets_achats_article (137) étaient réglées pour refaire le PLAN de leurs requêtes à chaque appel (force_custom_plan) : préparer la lecture
--      coûte plus cher que lire (jusqu'à 15 ms de préparation pour 2 ms de lecture, à cause de v_lignes_prix_reference). Le plan est maintenant gardé pour la connexion.
--      SEUL LE RÉGLAGE change (« alter function ... set ») : le TEXTE des deux fonctions n'est pas touché, celui qu'une autre migration écrit est gardé.
--      Le plan gardé reste bon : les listes de factures et de lignes passent toujours par un index, et chaque morceau est rangé (« materialized »), voir 137.
--   3. Les deux vues de 162 calculaient la quantité DEUX fois par ligne (une fois pour la quantité, une fois pour l'enjeu). Une seule maintenant, dans un « lateral ... offset 0 » :
--      PostgreSQL ne calcule pas une colonne de cette sorte de sous-requête quand personne ne la demande. Lire les vues SANS ces colonnes ne les calcule donc toujours pas (test VN-3).
--
-- LA RÈGLE DE LA HAUSSE EST RECOPIÉE de v_hausses_passage et v_hausses_etat (132) : si l'une des deux change, changer aussi negociation_date_passage. Le test 165 compare les deux.
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 132, 137, 161, 162 et 163. Marche avec ou sans 164. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 137, 161, 162, 163, de toute migration qui réécrit negociation_achats_article, ou de 007 (droits) : REJOUER 165. Sinon : juste, mais lent.
-- Retour arrière : scripts/165-revenir.sql, à jouer AVANT ceux de 163, 162, 161 et 137.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_passage') is null then
    raise exception '165 demande la migration 132 (hausse persistante)';
  end if;
  if to_regprocedure('public.carnets_achats_article(uuid)') is null then
    raise exception '165 demande la migration 137 (carnets du coût des hausses)';
  end if;
  if to_regprocedure('public.negociation_achats_article(uuid, uuid)') is null then
    raise exception '165 demande la migration 161 (négocier toute facture non rejetée)';
  end if;
  if to_regprocedure('public.carnets_quantite_12_mois(jsonb, text)') is null then
    raise exception '165 demande la migration 162 (enjeu par an)';
  end if;
  if to_regprocedure('public.negociation_repere_propose(uuid, jsonb, uuid, date)') is null then
    raise exception '165 demande la migration 163 (proposition complète)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le jour où le prix est passé au prix d'aujourd'hui, pour UN article
create or replace function public.negociation_date_passage(p_article_fournisseur_id uuid) returns date
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_coefficient numeric; v_date date;
begin
  if jsonb_array_length(v_achats) = 0 then return null; end if;
  -- Le coefficient de l'article, comme v_td_prix_lignes (045) : son rapprochement validé ; sinon seulement, le pont automatique appliqué. Aucun des deux : prix net.
  select r.coefficient into v_coefficient from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id and r.valide_le is not null;
  if not found then
    select p.coefficient into v_coefficient from public.v_td_prix_ponts p where p.article_source_id = p_article_fournisseur_id and p.applique;
  end if;
  -- Recopié de v_hausses_passage et v_hausses_etat (132) : mêmes prix, mêmes arrondis, même période ; un seul article, donc ni « partition » ni « group by article ».
  -- Les achats de carnets_achats_article (137) sont les lignes de v_td_prix_lignes de l'article (quantité et montant plus grands que 0).
  with l as materialized (
    select a.date_achat as date_prix, a.quantite,
           case when a.montant_ht / a.quantite * v_coefficient > 0 then a.montant_ht / a.quantite * v_coefficient else a.montant_ht / a.quantite end as prix
      from jsonb_to_recordset(v_achats) a(date_achat date, quantite numeric, montant_ht numeric)
     where a.date_achat >= ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date
  ), jours0 as (
    select l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour, sum(l.quantite) as quantite_jour
      from l where l.prix is not null and l.quantite > 0 group by l.date_prix
  ), jours as materialized (
    select j.date_prix, j.prix_jour, j.quantite_jour, lead(j.date_prix) over (order by j.date_prix) as date_suivant from jours0 j
  ), dernier as (
    select j.prix_jour as prix, j.quantite_jour as quantite from jours j order by j.date_prix desc limit 1
  )
  select j.date_suivant into v_date
    from (select j0.*, d.prix as prix_dernier, d.quantite as quantite_dernier
            from jours j0 cross join dernier d
           where round(abs(j0.prix_jour - d.prix) * least(j0.quantite_jour, d.quantite), 6) >= 0.01
           order by j0.date_prix desc limit 1) j
   where j.prix_jour > 0 and round(j.prix_dernier, 6) > round(j.prix_jour, 6)                      -- en_hausse
     and round((j.prix_dernier - j.prix_jour) * j.quantite_dernier, 6) >= 0.01;
  return v_date;
end $$;
comment on function public.negociation_date_passage(uuid) is 'Lecture seule : pour un article en hausse, le jour où son prix est passé au prix d''aujourd''hui (date_passage de v_hausses_passage quand v_hausses_etat dit en_hausse), sans lire les autres articles. Pas en hausse : vide.';

-- La facture et la date proposées (163) : seule la première lecture change (lignes « 165 »).
create or replace function public.negociation_repere_propose(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid, p_plancher date) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_facture uuid := p_facture_id; v_date_facture date; v_date date;
begin
  if v_facture is null then
    v_date := public.negociation_date_passage(p_article_fournisseur_id);   -- 165
    select a.facture_id into v_facture
      from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)   -- 165
     where a.date_achat = v_date   -- 165
     order by a.arrivee desc, a.facture_id desc limit 1;
    if not found then return null; end if;
  end if;
  select a.date_achat into v_date_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
  if not found then return null; end if;
  v_date := coalesce((public.carnets_suggestion_negociation(p_achats, v_facture) ->> 'date_reference')::date, v_date_facture);   -- règle T5
  if v_date < p_plancher then
    if p_facture_id is not null then
      v_date := least(v_date_facture, p_plancher);   -- facture choisie avant le plancher : sa date ; du plancher ou après : le plancher
    else
      v_date := p_plancher;
      select a.facture_id into v_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
       where a.date_achat >= p_plancher order by a.date_achat, a.arrivee, a.facture_id limit 1;
      if not found then return null; end if;
    end if;
  end if;
  return jsonb_build_object('facture_id', v_facture, 'date_reference', v_date);
end $$;

-- ------------------------------------------------------------------ 2. Le plan gardé : le RÉGLAGE seulement, jamais le texte
alter function public.carnets_achats_article(uuid) set plan_cache_mode = force_generic_plan;
alter function public.negociation_achats_article(uuid, uuid) set plan_cache_mode = force_generic_plan;

-- ------------------------------------------------------------------ 3. Les vues de 162 : MÊMES colonnes, même ordre ; la quantité calculée une seule fois, et seulement si on la demande
create or replace view public.v_carnets_hausses with (security_invoker = true) as
select c.id as carnet_id, c.article_fournisseur_id, a.fournisseur_id, a.designation, a.reference, c.sorte, c.date_depart, c.decision_id, c.date_arret,
       c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat, c.total_euros, c.total_quantite, c.depense_ht,
       c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       q.quantite as quantite_12_mois,   -- 165
       public.carnets_enjeu_an(q.quantite, c.prix_reference, c.dernier_prix) as enjeu_an   -- 165
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
  cross join lateral (select case when c.prix_reference is null then null   -- 165 : « offset 0 » garde la sous-requête entière, donc un seul calcul
            when c.sorte = 'negociation' then case when c.date_arret is null then public.carnets_quantite_12_mois(public.negociation_achats_article(c.article_fournisseur_id), c.unite_normalisee) end
            when c.date_depart = date_trunc('year', now() at time zone 'Europe/Paris')::date then public.carnets_quantite_12_mois(public.carnets_achats_article(c.article_fournisseur_id), c.unite_normalisee) end as quantite
            offset 0) q   -- 165
 where c.archive_le is null;

create or replace view public.v_carnets_negociations with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, a.fournisseur_id, c.id as carnet_id, coalesce(c.etat, 'sans_carnet') as etat,
       c.date_depart as date_reference, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_facture_id, c.reference_date,
       c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       n.facture_id, n.facture_reliee_par,
       (select k.copie_le from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_le,   -- 162
       (select k.total_euros from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_total_euros,   -- 162
       q.quantite as quantite_12_mois,   -- 165
       public.carnets_enjeu_an(q.quantite, c.prix_reference, c.dernier_prix) as enjeu_an   -- 165
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  left join public.carnets_hausses c on c.decision_id = d.id and c.sorte = 'negociation' and c.archive_le is null
  left join public.negociations_references n on n.decision_id = d.id and n.archive_le is null and c.id is not null
  cross join lateral (select case when c.date_arret is null and c.prix_reference is not null
            then public.carnets_quantite_12_mois(public.negociation_achats_article(d.article_fournisseur_id), c.unite_normalisee) end as quantite
            offset 0) q   -- 165
 where d.decision = 'a_negocier' and d.archive_le is null;

-- ------------------------------------------------------------------ 4. Les droits (refaits à CHAQUE passage : 007 redonne tout). La porte seule.
revoke all on public.v_carnets_hausses, public.v_carnets_negociations from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_carnets_hausses, public.v_carnets_negociations to porte;
revoke all on function public.negociation_date_passage(uuid), public.negociation_repere_propose(uuid, jsonb, uuid, date) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociation_date_passage(uuid), public.negociation_repere_propose(uuid, jsonb, uuid, date) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
