-- 173 : LE PRIX DE RÉFÉRENCE = LE PRIX NÉGOCIÉ, SINON LE PRIX AU 1er JANVIER DE L'ANNÉE PRÉCÉDENTE (décision du propriétaire, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- LA RÈGLE : le prix de référence d'un article est le prix NÉGOCIÉ avec ce fournisseur (prix convenu, ou hausse acceptée), à partir de sa date ; sinon le prix au 1er janvier de l'année
-- PRÉCÉDENTE. Elle vaut pour les hausses « À décider » et pour la négociation (où date et prix restent modifiables à la main). Elle remplace « le dernier prix différent » (132) et
-- « le dernier prix plus bas » (règle T5 de 137, qui garde seulement le choix de la date).
-- Et : une hausse pas réglée reste affichée tant que l'article est acheté, même après 24 mois.
--   Exemple : 100 € au 01/01 de l'an dernier, puis 102 €, puis 104 €. Avant : référence 102 €. Maintenant : 100 €.
--
-- CE QUE LA DÉCISION NE DIT PAS, choisi ici (à relire par le propriétaire) :
--   (a) « Le prix au 1er janvier » est celui des carnets permanents (137) : le prix du dernier jour d'achat strictement avant cette date, facture la plus récente du jour ; article acheté pour
--       la première fois après cette date : son premier prix.
--   (b) Le 1er janvier avance chaque année : une vieille hausse pas réglée serait alors déjà dans le prix de référence, et disparaîtrait. Donc : si le prix d'aujourd'hui ne dépasse pas celui
--       de ce 1er janvier, on remonte au 1er janvier plus ancien le plus proche dont le prix était plus bas (jusqu'au premier achat). Un prix négocié arrête tout : on ne remonte pas avant lui.
--   (c) « Tant que l'article est acheté » = au moins un achat sur la période de l'espace (12 ou 24 mois), comme avant.
--   (d) Un prix négocié ne compte que si l'article a gardé le même rapprochement et la même unité (sinon les prix ne se comparent pas).
--   (e) La personne choisit elle-même une facture qui n'est pas plus chère que ces 1ers janvier : la suggestion d'avant (T5) reste. Elle change la date à la main : le prix suit la date
--       (décision Q9), sauf si un prix négocié vaut déjà à cette date.
--
-- Ce que fait ce fichier :
--   1. negociations_references.reference_au, colonne NEUVE et vide pour toutes les lignes existantes : « le prix de référence est le prix en vigueur à cette date ». Sans elle, le prix d'une
--      négociation ne pouvait venir que de l'achat juste avant sa date de référence.
--   2. v_hausses_prix, vue NEUVE : le prix au 1er janvier de chaque article (la règle, pour tous les articles à la fois). v_hausses_passage et v_hausses_etat (132) la lisent : MÊMES colonnes.
--      prix_reference_article(article, achats, facture), NEUVE : la même règle pour UN article (rapide). Le test 173 compare les deux.
--   3. enjeu_hausse_article (170), negociation_repere_propose (165) : le prix de la règle.
--   4. suggerer_negociation, regler_reference_negociation (163) et refaire_carnets_article (161) : MOT POUR MOT sauf les lignes « 173 ».
-- NE CHANGENT PAS : le coût des hausses depuis le 1er janvier (carnets permanents, 137) ; une négociation déjà réglée (reference_au vide : son prix et son avoir restent) ; une négociation
-- terminée reste figée (161) ; l'alarme d'une facture au-dessus du prix négocié (v_lignes_prix_reference) ; v_avoirs_envisageables (066).
--
-- MODIFIE DES DONNÉES EXISTANTES : NON (une colonne ajoutée, vide). Aucun « security definer ». Le NOMBRE de hausses à décider change : scripts/173-comptage.sql, avant et après.
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 132, 161, 163, 165 et 170. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 132, 137, 161, 163, 165, 170 ou 007 (droits) : REJOUER 173.
-- Retour arrière : scripts/173-revenir.sql, à jouer AVANT ceux de 170, 165, 163, 161 et 132.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_passage') is null then
    raise exception '173 demande la migration 132 (hausse persistante)';
  end if;
  if to_regprocedure('public.negociation_achats_article(uuid, uuid)') is null then
    raise exception '173 demande la migration 161 (négocier toute facture non rejetée)';
  end if;
  if to_regprocedure('public.negociation_repere_propose(uuid, jsonb, uuid, date)') is null then
    raise exception '173 demande la migration 163 (proposition complète)';
  end if;
  if to_regprocedure('public.negociation_date_passage(uuid)') is null then
    raise exception '173 demande la migration 165 (vitesse de la proposition)';
  end if;
  if to_regprocedure('public.enjeu_hausse_article(uuid)') is null then
    raise exception '173 demande la migration 170 (enjeu par an)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La date dont une négociation prend le prix
alter table public.negociations_references add column if not exists reference_au date;
comment on column public.negociations_references.reference_au is 'Le prix de référence est le prix en vigueur à cette date (le 1er janvier de la règle, ou le lendemain d''une hausse acceptée). Vide : le prix tapé ou convenu, sinon le prix qui suit la date de référence.';
select public.poser_contrainte_liste('negociations_references', 'negociations_references_reference_au_liste', 'reference_au is null or prix_tape is null');

-- ------------------------------------------------------------------ 2. La règle pour TOUS les articles à la fois
-- Une ligne par article acheté sur la période. Les colonnes d'avant (nb_dates, premier et dernier prix) gardent la période ; le prix au 1er janvier se cherche dans TOUS les achats.
-- hausse_janvier : le prix d'aujourd'hui dépasse un prix au 1er janvier (celui de l'année précédente, sinon un plus ancien : point b). prix_janvier : ce prix-là ; sinon celui de l'année précédente.
-- prix_different, date_different, date_passage : le dernier prix différent d'aujourd'hui, et le premier jour au prix d'aujourd'hui (132).
create or replace view public.v_hausses_prix with (security_invoker = true) as
with bornes_dates as materialized (
  select ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date as debut,
         extract(year from (now() at time zone 'Europe/Paris'))::integer - 1 as annee
), l0 as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.facture_id, x.article_fournisseur_id, x.date_prix, x.quantite, x.unite_normalisee,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
   order by x.ligne_id
), l as (
  -- Le rapprochement EN COURS et l'unité du dernier achat, posés sur chaque ligne. (Des fenêtres, jamais une jointure d'une étape avec une autre : PostgreSQL ne sait pas estimer leur
  -- taille et comparerait chaque article à tous les autres.)
  select l0.*, i.cree_le,
         first_value(l0.article_reference_id) over a as reference_derniere, first_value(l0.coefficient) over a as coefficient_dernier,
         first_value(l0.unite_normalisee) over (partition by l0.article_fournisseur_id order by l0.date_prix desc, i.cree_le desc, l0.facture_id desc, l0.ligne_id) as unite_derniere
    from l0 join public.factures_identite i on i.id = l0.facture_id
  window a as (partition by l0.article_fournisseur_id order by l0.date_prix desc, l0.ligne_id)
), par_facture as (
  select l.article_fournisseur_id, l.date_prix, l.facture_id, l.cree_le, l.reference_derniere, l.coefficient_dernier, sum(l.prix * l.quantite) as montant, sum(l.quantite) as quantite,
         sum(l.prix * l.quantite) filter (where l.unite_normalisee is not distinct from l.unite_derniere)
           / nullif(sum(l.quantite) filter (where l.unite_normalisee is not distinct from l.unite_derniere), 0) as prix_unite,
         sum(l.quantite) filter (where l.unite_normalisee is not distinct from l.unite_derniere) as quantite_unite
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix, l.facture_id, l.cree_le, l.reference_derniere, l.coefficient_dernier
), par_jour as (
  -- prix_jour : la moyenne du jour (132), pour le prix d'aujourd'hui. prix : celui de la facture la plus récente du jour, dans l'unité du dernier achat (Q2, comme les carnets).
  select f.article_fournisseur_id, f.date_prix, f.reference_derniere, f.coefficient_dernier, sum(f.montant) / nullif(sum(f.quantite), 0) as prix_jour, sum(f.quantite) as quantite_jour,
         (array_agg(f.prix_unite order by f.cree_le desc, f.facture_id desc) filter (where f.prix_unite is not null))[1] as prix,
         (array_agg(f.quantite_unite order by f.cree_le desc, f.facture_id desc) filter (where f.prix_unite is not null))[1] as quantite
    from par_facture f group by f.article_fournisseur_id, f.date_prix, f.reference_derniere, f.coefficient_dernier
), jours as (
  select j.*, first_value(j.prix_jour) over a as prix_dernier, first_value(j.quantite_jour) over a as quantite_dernier,
         lead(j.date_prix) over u as date_suivant, row_number() over u as rang
    from par_jour j
  window a as (partition by j.article_fournisseur_id order by j.date_prix desc),
         u as (partition by j.article_fournisseur_id, (j.prix is null) order by j.date_prix)
), compares as (
  select j.*, b.debut,
         j.prix is not null and round(abs(j.prix - j.prix_dernier) * least(j.quantite, j.quantite_dernier), 6) >= 0.01 as differe,   -- la tolérance d'un centime de 132
         -- Un prix en vigueur à un 1er janvier (au plus celui de l'année précédente), ou le premier achat.
         j.prix is not null and (j.rang = 1 or (extract(year from j.date_prix) < b.annee
                                                and (j.date_suivant is null or extract(year from j.date_suivant) > extract(year from j.date_prix)))) as a_janvier
    from jours j cross join bornes_dates b
), notes as (
  select c.*, c.differe and c.prix > 0 and round(c.prix_dernier, 6) > round(c.prix, 6) as plus_bas from compares c
)
-- Au 1er janvier : d'abord un prix plus bas qu'aujourd'hui, le plus récent ; sinon le plus récent.
select n.article_fournisseur_id, (count(*) filter (where n.date_prix >= n.debut))::integer as nb_dates,
       min(n.date_prix) filter (where n.date_prix >= n.debut) as date_premier, max(n.date_prix) as date_dernier,
       (array_agg(n.prix_jour order by n.date_prix) filter (where n.date_prix >= n.debut))[1] as prix_premier, (array_agg(n.prix_jour order by n.date_prix desc))[1] as prix_dernier,
       n.reference_derniere as article_reference_id, n.coefficient_dernier as coefficient,
       (array_agg(n.prix order by n.plus_bas desc, n.date_prix desc) filter (where n.a_janvier))[1] as prix_janvier,
       (array_agg(n.date_prix order by n.plus_bas desc, n.date_prix desc) filter (where n.a_janvier))[1] as date_prix_janvier,
       coalesce((array_agg(n.differe order by n.plus_bas desc, n.date_prix desc) filter (where n.a_janvier))[1], false) as janvier_different,
       coalesce(bool_or(n.plus_bas) filter (where n.a_janvier), false) as hausse_janvier,
       (array_agg(n.prix order by n.date_prix desc) filter (where n.differe))[1] as prix_different,
       max(n.date_prix) filter (where n.differe) as date_different,
       (array_agg(n.date_suivant order by n.date_prix desc) filter (where n.differe))[1] as date_passage
  from notes n
 group by n.article_fournisseur_id, n.reference_derniere, n.coefficient_dernier
having count(*) filter (where n.date_prix >= n.debut) > 0;
comment on view public.v_hausses_prix is 'Pour chaque article acheté sur la période : son dernier prix et son prix au 1er janvier de l''année précédente (ou d''avant, si la hausse est plus vieille). Le prix négocié, lui, est dans v_prix_reference.';

-- 2.1 v_hausses_passage (132) : MÊMES colonnes. prix_avant et date_avant = le prix de référence de la règle et sa date :
--   prix négocié dépassé par un achat daté APRÈS lui ; sinon le prix au 1er janvier ; sans hausse : le dernier prix différent s'il était plus haut (une baisse se lit comme avant).
create or replace view public.v_hausses_passage with (security_invoker = true) as
select h.article_fournisseur_id, h.nb_dates,
       case when n.depasse then n.date_reference when h.hausse_janvier then h.date_prix_janvier when h.prix_different > h.prix_dernier then h.date_different
            when h.janvier_different then h.date_prix_janvier end as date_avant,
       case when n.depasse then n.prix_reference when h.hausse_janvier then h.prix_janvier when h.prix_different > h.prix_dernier then h.prix_different
            when h.janvier_different then h.prix_janvier end as prix_avant,
       h.date_passage
  from public.v_hausses_prix h
  left join lateral (select p.prix_reference, p.date_reference,
                            h.date_dernier > p.date_reference and case when p.genre = 'negocie' then round(h.prix_dernier, 2) > round(p.prix_reference, 2)
                                                                       else round(h.prix_dernier, 6) > round(p.prix_reference, 6) end as depasse
                       from public.v_prix_reference p
                      where p.article_fournisseur_id = h.article_fournisseur_id
                        and p.article_reference_id is not distinct from h.article_reference_id and p.coefficient_decision is not distinct from h.coefficient) n on true;

-- 2.2 v_hausses_etat (132) : MÊMES colonnes. « En hausse » : au-dessus du prix au 1er janvier, OU au-dessus du prix négocié. « À traiter » : les conditions de 132 mot pour mot, sauf une :
-- « la décision est sortie de la période » ne fait plus revenir un article dont le prix est négocié (le prix négocié reste la référence, quel que soit son âge).
create or replace view public.v_hausses_etat with (security_invoker = true) as
with chiffres as (
  select h.article_fournisseur_id, h.nb_dates, h.date_premier, h.date_dernier, h.prix_premier, h.prix_dernier,
         case when h.nb_dates >= 2 then round(100 * (h.prix_dernier - h.prix_premier) / nullif(h.prix_premier, 0), 2) end as variation_pct,
         h.article_reference_id, h.coefficient,
         h.hausse_janvier or coalesce(n.depasse, false) as est_hausse
    from public.v_hausses_prix h
    left join lateral (select h.date_dernier > p.date_reference and case when p.genre = 'negocie' then round(h.prix_dernier, 2) > round(p.prix_reference, 2)
                                                                         else round(h.prix_dernier, 6) > round(p.prix_reference, 6) end as depasse
                         from public.v_prix_reference p
                        where p.article_fournisseur_id = h.article_fournisseur_id
                          and p.article_reference_id is not distinct from h.article_reference_id and p.coefficient_decision is not distinct from h.coefficient) n on true
)
select c.article_fournisseur_id, c.nb_dates, c.date_premier, c.date_dernier, c.prix_premier, c.prix_dernier, c.variation_pct,
       c.article_reference_id, c.coefficient,
       c.est_hausse as en_hausse,
       d.id as decision_id, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id as reference_decision, d.coefficient_decision,
       d.decide_par, d.decide_le, d.par_ou as decide_par_ou,
       c.est_hausse
         and (d.id is null
              or (not (d.decision = 'a_negocier' and rc.id is null)
                  and ((r.id is null and round(c.prix_dernier, 6) > round(d.prix_decision, 6) and c.date_dernier >= d.date_vue)
                       or c.article_reference_id is distinct from d.article_reference_id
                       or c.coefficient is distinct from d.coefficient_decision
                       or (c.date_premier > d.date_vue and d.decision <> 'acceptee' and r.id is null)   -- 173
                       or (r.id is not null and c.date_dernier > (r.saisi_le at time zone 'Europe/Paris')::date
                           and c.article_reference_id is not distinct from d.article_reference_id
                           and c.coefficient is not distinct from d.coefficient_decision
                           and round(c.prix_dernier, 2) > round(r.prix_obtenu, 2))))) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu'
  left join public.resultats_decisions rc on rc.decision_id = d.id and rc.archive_le is null;

-- ------------------------------------------------------------------ 3. La règle pour UN article (rapide : elle ne lit que ses achats)
-- p_achats : carnets_achats_article (137) ou negociation_achats_article (161). Prix dans l'unité de la FACTURE (jamais ramenés à l'unité d'un groupe).
-- p_facture_id vide : on compare le prix du dernier jour d'achat. Rempli : le prix de cette facture ; seuls les achats d'avant elle comptent.
-- Rend : unite ; date_actuel, prix_actuel ; origine (« prix_convenu », « prix_accepte », « janvier » ; vide si aucun prix) ; prix (exact) ; date_reference (date du prix négocié ou de l'achat) ;
--   facture_id (« janvier ») ; date_prix (la date à enregistrer pour retrouver ce prix : 1er janvier, ou lendemain d'une hausse acceptée) ; en_hausse ;
--   date_hausse (la première facture au-dessus du prix de référence, depuis sa date : le choix de date de la règle T5) ; date_passage (le premier jour au prix d'aujourd'hui). Aucun achat : vide.
create or replace function public.prix_reference_article(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare
  v_annee integer := extract(year from (now() at time zone 'Europe/Paris'))::integer - 1;
  v_unite text; v_date date; v_arrivee timestamptz; v_facture uuid; v_prix numeric; v_quantite numeric; v_reference uuid; v_coefficient numeric; v_k numeric;
  n record; j record; v_origine text; v_ref numeric; v_ref_date date; v_ref_facture uuid; v_date_prix date; v_depuis date; v_hausse boolean := false; v_date_hausse date; v_passage date;
begin
  if p_facture_id is null then
    select a.unite, a.date_achat, a.arrivee, a.facture_id into v_unite, v_date, v_arrivee, v_facture
      from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
     order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" limit 1;
  else
    select a.unite, a.date_achat, a.arrivee, a.facture_id into v_unite, v_date, v_arrivee, v_facture
      from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
     where a.facture_id = p_facture_id order by a."position" limit 1;
  end if;
  if not found then return null; end if;
  select sum(a.montant_ht) / nullif(sum(a.quantite), 0), sum(a.quantite) into v_prix, v_quantite
    from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, quantite numeric, montant_ht numeric, unite text)
   where a.date_achat = v_date and a.unite is not distinct from v_unite and (p_facture_id is null or a.facture_id = p_facture_id);

  -- Le rapprochement d'aujourd'hui, comme v_td_prix_lignes (045). Le coefficient sert à comparer au prix négocié et à la tolérance d'un centime (même jour que la vue).
  select r.article_reference_id, r.coefficient into v_reference, v_coefficient from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id and r.valide_le is not null;
  if not found then
    select p.article_reference_id, p.coefficient into v_reference, v_coefficient from public.v_td_prix_ponts p where p.article_source_id = p_article_fournisseur_id and p.applique;
  end if;
  v_k := case when v_coefficient > 0 then v_coefficient else 1 end;

  -- 3.1 Le prix négocié, à partir de sa date (v_prix_reference, 052) : même rapprochement, et même unité que le dernier achat fait jusqu'à cette date.
  select p.genre, p.prix_reference, p.date_reference into n
    from public.v_prix_reference p
   where p.article_fournisseur_id = p_article_fournisseur_id and p.date_reference < v_date
     and p.article_reference_id is not distinct from v_reference and p.coefficient_decision is not distinct from v_coefficient
     and v_unite is not distinct from coalesce((select coalesce(a.unite, '') from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
           where a.date_achat <= p.date_reference order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" limit 1), v_unite)
   limit 1;
  if found then
    v_ref := n.prix_reference / v_k; v_ref_date := n.date_reference; v_depuis := n.date_reference + 1;
    v_origine := case when n.genre = 'accepte' then 'prix_accepte' else 'prix_convenu' end;
    v_hausse := case when n.genre = 'negocie' then round(v_prix * v_k, 2) > round(n.prix_reference, 2) else round(v_prix * v_k, 6) > round(n.prix_reference, 6) end;
    if n.genre = 'accepte' then
      -- Une hausse acceptée est le prix d'un achat : on cite cette facture si son prix est bien celui-là ; sinon on garde le prix accepté.
      select a.facture_id into v_ref_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, unite text)
       where a.date_achat = n.date_reference and a.unite is not distinct from v_unite order by a.arrivee desc, a.facture_id desc limit 1;
      if round(public.carnets_prix_facture(p_achats, v_ref_facture, v_unite), 4) is distinct from round(v_ref, 4) then v_ref_facture := null; end if;
      if v_ref_facture is not null then v_date_prix := n.date_reference + 1; end if;
    end if;
  else
    -- 3.2 Le prix au 1er janvier : la même recherche que v_hausses_prix.
    select t.* into j from (
      select d.*, (d.prix > 0 and round(v_prix * v_k, 6) > round(d.prix * v_k, 6) and round(abs(d.prix - v_prix) * v_k * least(d.quantite, v_quantite), 6) >= 0.01) as plus_bas,
             least(v_annee, case when d.suivant is null then extract(year from v_date)::integer else extract(year from d.suivant)::integer end) as annee_prix
        from (select x.*, lead(x.date_achat) over (order by x.date_achat) as suivant, row_number() over (order by x.date_achat) as rang
                from (select distinct on (f.date_achat) f.date_achat, f.facture_id, f.prix, f.quantite
                        from (select a.date_achat, a.arrivee, a.facture_id, sum(a.montant_ht) / nullif(sum(a.quantite), 0) as prix, sum(a.quantite) as quantite
                                from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, quantite numeric, montant_ht numeric, unite text)
                               where a.unite is not distinct from v_unite and (a.date_achat, a.arrivee, a.facture_id) <= (v_date, v_arrivee, v_facture)
                               group by a.date_achat, a.arrivee, a.facture_id) f
                       order by f.date_achat, f.arrivee desc, f.facture_id desc) x) d
       where d.rang = 1 or (extract(year from d.date_achat) < v_annee and (d.suivant is null or extract(year from d.suivant) > extract(year from d.date_achat)))
    ) t order by t.plus_bas desc, t.date_achat desc limit 1;
    v_origine := 'janvier'; v_ref := j.prix; v_ref_date := j.date_achat; v_ref_facture := j.facture_id; v_hausse := coalesce(j.plus_bas, false);
    -- Le 1er janvier où ce prix était en vigueur ; un premier achat fait dans l'année : le 1er janvier de cette année-là (aucun achat avant : le premier prix, comme les carnets).
    v_date_prix := make_date(case when j.annee_prix > extract(year from j.date_achat) then j.annee_prix else least(v_annee, extract(year from j.date_achat)::integer) end, 1, 1);
    v_depuis := j.date_achat;
  end if;

  if v_hausse then
    select min(f.date_achat) into v_date_hausse
      from (select a.date_achat, a.facture_id, a.arrivee, sum(a.montant_ht) / nullif(sum(a.quantite), 0) as prix
              from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, quantite numeric, montant_ht numeric, unite text)
             where a.unite is not distinct from v_unite and a.date_achat between v_depuis and v_date group by a.date_achat, a.facture_id, a.arrivee) f
     where round(f.prix, 4) > round(v_ref, 4);
    -- Le premier jour au prix d'aujourd'hui (132) : le jour d'après le dernier prix différent.
    select min(a.date_achat) into v_passage from jsonb_to_recordset(p_achats) a(date_achat date, unite text)
     where a.unite is not distinct from v_unite and a.date_achat <= v_date
       and a.date_achat > coalesce((select max(f.date_achat)
              from (select b.date_achat, sum(b.montant_ht) / nullif(sum(b.quantite), 0) as prix, sum(b.quantite) as quantite
                      from jsonb_to_recordset(p_achats) b(date_achat date, quantite numeric, montant_ht numeric, unite text)
                     where b.unite is not distinct from v_unite and b.date_achat < v_date group by b.date_achat) f
             where round(abs(f.prix - v_prix) * v_k * least(f.quantite, v_quantite), 6) >= 0.01), '-infinity'::date);
  end if;
  return jsonb_build_object('unite', v_unite, 'date_actuel', v_date, 'prix_actuel', v_prix, 'origine', v_origine, 'prix', v_ref, 'date_reference', v_ref_date, 'facture_id', v_ref_facture,
                            'date_prix', v_date_prix, 'en_hausse', v_hausse, 'date_hausse', coalesce(v_date_hausse, case when v_hausse then v_date end), 'date_passage', v_passage);
end $$;
comment on function public.prix_reference_article(uuid, jsonb, uuid) is 'Lecture seule : le prix de référence d''un article = le prix négocié à partir de sa date, sinon le prix au 1er janvier de l''année précédente (ou d''avant, si la hausse est plus vieille). Même règle que v_hausses_etat, pour un seul article.';

-- 3.3 L'enjeu par an (170) : MÊMES colonnes, même formule ; seul le prix d'avant change. origine_avant garde ses deux valeurs : « prix_obtenu » (aucune facture) ou « achat » (une facture à citer).
create or replace function public.enjeu_hausse_article(p_article_fournisseur_id uuid)
returns table (etat text, unite_normalisee text, origine_avant text, prix_avant numeric, date_avant date, facture_avant_id uuid, facture_avant_numero text, nb_factures_avant integer,
               prix_actuel numeric, date_actuel date, quantite_12_mois numeric, enjeu_an numeric)
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); r jsonb;
begin
  etat := 'sans_achat';
  r := public.prix_reference_article(p_article_fournisseur_id, v_achats);
  if r is null or (r ->> 'date_actuel')::date < ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date then return next; return; end if;
  unite_normalisee := r ->> 'unite'; date_actuel := (r ->> 'date_actuel')::date; prix_actuel := round((r ->> 'prix_actuel')::numeric, 4);
  -- Un seul prix connu (le premier achat est le dernier, ou le même prix partout) : rien à comparer, comme avant.
  if r ->> 'origine' <> 'janvier' or (r ->> 'en_hausse')::boolean or round((r ->> 'prix')::numeric, 4) <> prix_actuel then
    prix_avant := round((r ->> 'prix')::numeric, 4); date_avant := (r ->> 'date_reference')::date;
    facture_avant_id := (r ->> 'facture_id')::uuid;
    origine_avant := case when facture_avant_id is not null then 'achat' else 'prix_obtenu' end;
  end if;
  if facture_avant_id is not null then
    nb_factures_avant := 1;   -- 173 : le prix est celui d'UNE facture (la plus récente du jour)
    select nullif(btrim(f.numero), '') into facture_avant_numero from public.v_td_factures f where f.facture_id = facture_avant_id;
  end if;
  quantite_12_mois := public.carnets_quantite_12_mois(v_achats, unite_normalisee);
  enjeu_an := public.carnets_enjeu_an(quantite_12_mois, prix_avant, prix_actuel);
  etat := case when prix_avant is null then 'sans_prix_avant' when quantite_12_mois is null then 'sans_quantite' when prix_actuel > prix_avant then 'hausse' else 'pas_en_hausse' end;
  return next;
end $$;

-- ------------------------------------------------------------------ 4. La négociation
-- 4.1 Le carnet d'une négociation dont le prix est « le prix en vigueur au p_date_prix » (carnets_calculer, 137, avec ce prix) : dernier achat strictement avant cette date dans l'unité de la
-- facture reliée ; aucun : le premier achat dans cette unité (comme les carnets permanents). L'achat est cité (origine « achat »). Introuvable : le prix suit la date, comme avant.
create or replace function public.carnets_calculer_prix_du(p_achats jsonb, p_date_depart date, p_date_arret date, p_facture_reliee_id uuid, p_date_prix date) returns jsonb
language plpgsql immutable
set search_path = public, pg_temp as $$
declare v_unite text; v_ligne uuid; v_facture uuid; v_jour date; v_c jsonb;
begin
  select a.unite into v_unite from jsonb_to_recordset(p_achats) a(facture_id uuid, "position" integer, unite text) where a.facture_id = p_facture_reliee_id order by a."position" limit 1;
  if found then
    select a.ligne_id, a.facture_id, a.date_achat into v_ligne, v_facture, v_jour
      from jsonb_to_recordset(p_achats) a(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
     where a.unite is not distinct from v_unite and a.date_achat < p_date_prix order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" limit 1;
    if not found then
      -- Le premier jour d'achat ; plusieurs factures ce jour-là : la plus récente (la même que prix_reference_article).
      select a.ligne_id, a.facture_id, a.date_achat into v_ligne, v_facture, v_jour
        from jsonb_to_recordset(p_achats) a(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
       where a.unite is not distinct from v_unite order by a.date_achat, a.arrivee desc, a.facture_id desc, a."position" limit 1;
    end if;
  end if;
  if v_facture is null then return public.carnets_calculer(p_achats, 'negociation', p_date_depart, p_date_arret, null, null, p_facture_reliee_id); end if;
  v_c := public.carnets_calculer(p_achats, 'negociation', p_date_depart, p_date_arret, public.carnets_prix_facture(p_achats, v_facture, v_unite), 'achat', p_facture_reliee_id);
  return jsonb_set(v_c, '{entete}', (v_c -> 'entete') || jsonb_build_object('reference_ligne_id', v_ligne, 'reference_facture_id', v_facture, 'reference_date', v_jour));
end $$;
comment on function public.carnets_calculer_prix_du(jsonb, date, date, uuid, date) is 'Lecture seule : le calcul du carnet d''une négociation dont le prix de référence est le prix en vigueur à une date donnée (pas à la date de référence).';

-- 4.2 La facture, la date et le PRIX proposés (165). Clés en plus : prix_convenu (prix négocié) ou date_prix (la date dont on prend le prix) ; ni l'une ni l'autre : le prix suit la date.
create or replace function public.negociation_repere_propose(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid, p_plancher date) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_facture uuid := p_facture_id; v_date_facture date; v_date date; v_comptes jsonb; r jsonb;
begin
  if v_facture is null then
    -- Sans facture donnée : l'article doit être en hausse, sur les seuls achats comptés (comme « À décider »).
    v_comptes := public.carnets_achats_article(p_article_fournisseur_id);
    r := public.prix_reference_article(p_article_fournisseur_id, v_comptes);
    if r is null or not (r ->> 'en_hausse')::boolean
       or (r ->> 'date_actuel')::date < ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date then return null; end if;
    -- La plus récente des factures du jour où le prix est passé au prix d'aujourd'hui (156), jamais avant la première hausse depuis le prix de référence.
    v_date_facture := greatest((r ->> 'date_passage')::date, (r ->> 'date_hausse')::date);
    select a.facture_id into v_facture from jsonb_to_recordset(v_comptes) a(facture_id uuid, date_achat date, arrivee timestamptz)
     where a.date_achat = v_date_facture order by a.arrivee desc, a.facture_id desc limit 1;
    if not found then return null; end if;
    v_date := (r ->> 'date_hausse')::date;
  else
    select a.date_achat into v_date_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
    if not found then return null; end if;
    r := public.prix_reference_article(p_article_fournisseur_id, p_achats, v_facture);
    if (r ->> 'en_hausse')::boolean then
      v_date := (r ->> 'date_hausse')::date;
    elsif r ->> 'origine' = 'janvier' then
      r := null;   -- pas plus chère qu'aux 1ers janvier : la suggestion d'avant (règle T5), le prix suit la date
      v_date := coalesce((public.carnets_suggestion_negociation(p_achats, v_facture) ->> 'date_reference')::date, v_date_facture);
    else
      v_date := v_date_facture;   -- au prix négocié ou en dessous : le prix négocié reste la référence
    end if;
  end if;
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
  return jsonb_build_object('facture_id', v_facture, 'date_reference', v_date, 'date_prix', r -> 'date_prix',
                            'prix_convenu', case when r ->> 'date_prix' is null then r -> 'prix' end);
end $$;
comment on function public.negociation_repere_propose(uuid, jsonb, uuid, date) is 'Lecture seule : la facture, la date et le prix de référence proposés quand la personne ne donne pas de date (prix négocié, sinon prix au 1er janvier ; jamais avant le plancher). Rien à proposer : vide.';

-- 4.3 Le prix de la règle pour CE réglage : { prix_convenu } ou { date_prix } ; vide : le prix suit la date (Q9). La fenêtre confirme en renvoyant la facture et la date AFFICHÉES : quand ce sont
-- celles de la proposition, son prix vaut toujours. p_repere : la proposition déjà calculée par l'appelant, s'il l'a.
create or replace function public.negociation_prix_regle(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid, p_date date, p_plancher date, p_repere jsonb) returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_p jsonb := p_repere; r jsonb;
begin
  if v_p is null then
    v_p := public.negociation_repere_propose(p_article_fournisseur_id, p_achats, p_facture_id, p_plancher);
    if p_date is not null and (v_p ->> 'date_reference')::date is distinct from p_date then
      v_p := public.negociation_repere_propose(p_article_fournisseur_id, p_achats, null, p_plancher);
      if (v_p ->> 'facture_id')::uuid is distinct from p_facture_id or (v_p ->> 'date_reference')::date is distinct from p_date then v_p := null; end if;
    end if;
  end if;
  if v_p is null then
    -- Une autre date, choisie à la main : le prix négocié s'il vaut déjà à cette date ; sinon rien.
    r := public.prix_reference_article(p_article_fournisseur_id, p_achats, p_facture_id);
    if r ->> 'origine' in ('prix_convenu', 'prix_accepte') and (r ->> 'date_reference')::date < p_date then
      v_p := jsonb_build_object('date_prix', r -> 'date_prix', 'prix_convenu', case when r ->> 'date_prix' is null then r -> 'prix' end);
    end if;
  end if;
  return jsonb_build_object('date_prix', v_p -> 'date_prix', 'prix_convenu', v_p -> 'prix_convenu');
end $$;
comment on function public.negociation_prix_regle(uuid, jsonb, uuid, date, date, jsonb) is 'Lecture seule : le prix de référence de la règle pour la facture et la date d''un réglage (prix négocié, ou date dont on prend le prix). Vide : le prix suit la date.';

-- 4.4 Proposer (163)
create or replace function public.suggerer_negociation(p_article_fournisseur_id uuid, p_facture_id uuid default null, p_date_reference date default null,
                                                       p_prix_tape numeric default null, p_origine_tape text default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_achats jsonb; v_facture uuid; v_date_facture date; v_date date; v_par text; v_origine text; v_e jsonb;
  v_plancher date; v_p jsonb; v_unite text; v_numero text; v_q numeric;   -- 163
  v_r jsonb;   -- 173
begin
  if p_prix_tape is not null and p_prix_tape <= 0 then
    raise exception 'Le prix de référence tapé doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  v_origine := case when p_prix_tape is null then null else coalesce(nullif(btrim(p_origine_tape), ''), 'tape') end;
  if v_origine is not null and v_origine not in ('tape', 'prix_convenu') then
    raise exception 'Origine du prix inconnue (tape ou prix_convenu)' using errcode = 'P0001', detail = 'origine_invalide';
  end if;
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id and a.espace_id = v_espace;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  v_achats := public.negociation_achats_article(p_article_fournisseur_id, p_facture_id);   -- 161
  v_plancher := public.negociation_date_plancher(p_article_fournisseur_id);   -- 163

  if p_facture_id is not null then
    v_facture := p_facture_id;
    v_par := 'personne';
  elsif p_date_reference is not null then
    select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
     where a.date_achat >= p_date_reference order by a.date_achat, a.arrivee, a.facture_id limit 1;
    if not found then
      raise exception 'Aucun achat de cet article depuis le %', to_char(p_date_reference, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
    end if;
    v_par := 'date';
  else
    v_p := public.negociation_repere_propose(p_article_fournisseur_id, v_achats, null, v_plancher);   -- 163
    if v_p is null then   -- 163
      return jsonb_build_object('cas', 'aucune_hausse', 'facture_id', null, 'facture_reliee_par', null, 'date_reference', null, 'prix_reference', null, 'origine_reference', null,
                                'reference_date', null, 'unite', null, 'total_euros', null, 'etat', null, 'nb_achats', null, 'nb_hors_unite', null,
                                'facture_numero', null, 'facture_date', null, 'facture_prix', null, 'quantite_12_mois', null, 'enjeu_an', null, 'date_plancher', v_plancher);   -- 163
    end if;
    v_facture := (v_p ->> 'facture_id')::uuid;   -- 163
  end if;

  select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
  if not found then
    raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
  end if;
  if p_date_reference > v_date_facture then
    raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
  end if;
  -- 163 : la date donnée est toujours respectée ; sinon la règle T5 et le plancher (une seule fonction).
  v_date := coalesce(p_date_reference, (coalesce(v_p, public.negociation_repere_propose(p_article_fournisseur_id, v_achats, v_facture, v_plancher)) ->> 'date_reference')::date);   -- 163
  -- 173 : sans prix tapé, le prix de la règle (prix négocié, sinon prix au 1er janvier) ; aucune règle pour cette date : le prix suit la date, comme avant.
  if p_prix_tape is null then v_r := public.negociation_prix_regle(p_article_fournisseur_id, v_achats, v_facture, p_date_reference, v_plancher, v_p); end if;   -- 173
  if v_r ->> 'date_prix' is not null then   -- 173
    v_e := public.carnets_calculer_prix_du(v_achats, v_date, null, v_facture, (v_r ->> 'date_prix')::date) -> 'entete';   -- 173
  else   -- 173
    v_e := public.carnets_calculer(v_achats, 'negociation', v_date, null, coalesce(p_prix_tape, (v_r ->> 'prix_convenu')::numeric),   -- 173
                                   case when v_r ->> 'prix_convenu' is not null then 'prix_convenu' else v_origine end, v_facture) -> 'entete';   -- 173
  end if;   -- 173
  -- 163 : ce que la fenêtre affiche, dans l'unité du calcul. Sans prix avant la date, le calcul n'a pas d'unité : celle de la facture.
  v_unite := v_e ->> 'unite_normalisee';   -- 163
  if v_e ->> 'etat' = 'sans_prix' then   -- 163
    select a.unite into v_unite from jsonb_to_recordset(v_achats) a(facture_id uuid, "position" integer, unite text) where a.facture_id = v_facture order by a."position" limit 1;   -- 163
  end if;   -- 163
  select nullif(btrim(f.numero), '') into v_numero from public.v_td_factures f where f.facture_id = v_facture;   -- 163
  if v_e ->> 'prix_reference' is not null then v_q := public.carnets_quantite_12_mois(v_achats, v_unite); end if;   -- 163 : vide sans prix de référence, comme les vues de 162
  return jsonb_build_object('cas', 'proposition', 'facture_id', v_facture, 'facture_reliee_par', v_par, 'date_reference', v_date,
                            'prix_reference', v_e -> 'prix_reference', 'origine_reference', v_e -> 'origine_reference', 'reference_date', v_e -> 'reference_date',
                            'unite', v_unite, 'total_euros', v_e -> 'total_euros', 'etat', v_e -> 'etat',
                            'nb_achats', v_e -> 'nb_achats', 'nb_hors_unite', v_e -> 'nb_hors_unite',
                            'facture_numero', v_numero, 'facture_date', v_date_facture, 'facture_prix', round(public.carnets_prix_facture(v_achats, v_facture, v_unite), 4),   -- 163
                            'quantite_12_mois', v_q, 'enjeu_an', public.carnets_enjeu_an(v_q, (v_e ->> 'prix_reference')::numeric, (v_e ->> 'dernier_prix')::numeric),   -- 163
                            'date_plancher', v_plancher);   -- 163
end $$;

-- 4.5 Régler (163)
create or replace function public.regler_reference_negociation(p_decision_id uuid, p_facture_id uuid, p_date_reference date, p_prix_tape numeric,
                                                               p_origine_tape text, p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_d public.decisions_hausses%rowtype; v_achats jsonb; v_date date; v_facture uuid; v_par text;
  v_date_facture date; v_origine text; v_avant public.negociations_references%rowtype; v_trouve boolean; v_id uuid; v_c public.carnets_hausses%rowtype;
  v_plancher date; v_p jsonb;   -- 163
  v_r jsonb; v_prix numeric := p_prix_tape;   -- 173
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce réglage se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 or not public.est_personne_valide(btrim(p_qui)) then
    raise exception 'Réglage d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_prix_tape is not null and p_prix_tape <= 0 then
    raise exception 'Le prix de référence tapé doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  v_origine := case when p_prix_tape is null then null else coalesce(nullif(btrim(p_origine_tape), ''), 'tape') end;
  if v_origine is not null and v_origine not in ('tape', 'prix_convenu') then
    raise exception 'Origine du prix inconnue (tape ou prix_convenu)' using errcode = 'P0001', detail = 'origine_invalide';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.id = p_decision_id and d.espace_id = v_espace and d.decision = 'a_negocier' and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  -- Même verrou que decider_hausse (060), pris AVANT celui des carnets.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || v_espace || ':' || v_d.article_fournisseur_id::text, 0));
  perform 1 from public.decisions_hausses d where d.id = p_decision_id and d.espace_id = v_espace and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  v_achats := public.negociation_achats_article(v_d.article_fournisseur_id, p_facture_id);   -- 161
  v_plancher := public.negociation_date_plancher(v_d.article_fournisseur_id, p_decision_id);   -- 163 : jamais le carnet de cette négociation elle-même
  if p_facture_id is not null then
    select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = p_facture_id limit 1;
    if not found then
      raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
    end if;
    if p_date_reference is not null and p_date_reference > v_date_facture then
      raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
    end if;
    -- 163 : sans date donnée, la règle T5 et le plancher (la même fonction que la proposition).
    v_date := coalesce(p_date_reference, (public.negociation_repere_propose(v_d.article_fournisseur_id, v_achats, p_facture_id, v_plancher) ->> 'date_reference')::date);   -- 163
    v_facture := p_facture_id;
    v_par := 'personne';
  else
    -- 163 : ni facture ni date, après une négociation terminée : la proposition ; aucun achat depuis le plancher : aucun_achat_depuis. Sans plancher : date_obligatoire, comme avant.
    v_date := p_date_reference;   -- 163
    if p_date_reference is null and v_plancher is not null then   -- 163
      v_p := public.negociation_repere_propose(v_d.article_fournisseur_id, v_achats, null, v_plancher);   -- 163
      v_date := (v_p ->> 'date_reference')::date;   -- 163
      if v_p is null and not exists (select 1 from jsonb_to_recordset(v_achats) a(date_achat date) where a.date_achat >= v_plancher) then v_date := v_plancher; end if;   -- 163
    end if;   -- 163
    if v_date is null then   -- 163
      raise exception 'Une date de référence ou une facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
    end if;
    if v_p is not null then   -- 163
      v_facture := (v_p ->> 'facture_id')::uuid;   -- 163 : la facture de la proposition
    else   -- 163
      select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
       where a.date_achat >= v_date order by a.date_achat, a.arrivee, a.facture_id limit 1;
      if not found then
        raise exception 'Aucun achat de cet article depuis le %', to_char(v_date, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
      end if;
    end if;   -- 163
    v_par := 'date';
  end if;

  -- 173 : sans prix tapé, la MÊME règle que la proposition ; le prix convenu, ou la date dont on prend le prix, est enregistré avec le réglage.
  if p_prix_tape is null then   -- 173
    v_r := public.negociation_prix_regle(v_d.article_fournisseur_id, v_achats, v_facture, p_date_reference, v_plancher, v_p);   -- 173
    v_prix := (v_r ->> 'prix_convenu')::numeric;   -- 173
    if v_prix is not null then v_origine := 'prix_convenu'; end if;   -- 173
  end if;   -- 173

  select n.* into v_avant from public.negociations_references n where n.decision_id = p_decision_id and n.espace_id = v_espace and n.archive_le is null for update;
  v_trouve := found;
  if v_trouve then
    perform set_config('app.archivage_reference', v_avant.id::text, true);
    update public.negociations_references set archive_le = now() where id = v_avant.id;
    perform set_config('app.archivage_reference', '', true);
  end if;
  perform set_config('app.reference_par_fonction', 'oui', true);
  insert into public.negociations_references (decision_id, date_reference, prix_tape, origine_tape, reference_au, facture_id, facture_reliee_par, decide_par, decide_par_id, remplace_id)   -- 173
  values (p_decision_id, v_date, v_prix, v_origine, (v_r ->> 'date_prix')::date, v_facture, v_par, btrim(p_qui), p_qui_id, case when v_trouve then v_avant.id end)
  returning id into v_id;
  perform set_config('app.reference_par_fonction', '', true);

  perform set_config('app.negociation_reglage', p_decision_id::text, true);   -- 161 : le réglage d'une personne refait le carnet, même figé (CH-54 de 137)
  perform public.refaire_carnets_article(v_d.article_fournisseur_id);
  perform set_config('app.negociation_reglage', '', true);   -- 161
  select c.* into v_c from public.carnets_hausses c where c.espace_id = v_espace and c.sorte = 'negociation' and c.decision_id = p_decision_id and c.archive_le is null;
  return jsonb_build_object('carnet_id', v_c.id, 'date_reference', v_date, 'facture_id', v_facture, 'facture_reliee_par', v_par, 'prix_reference', v_c.prix_reference,
                            'origine_reference', v_c.origine_reference, 'total_euros', v_c.total_euros, 'etat', v_c.etat);
end $$;

-- 4.6 Refaire les carnets d'un article (161)
create or replace function public.refaire_carnets_article(p_article_fournisseur_id uuid) returns text
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_courant();
  v_achats jsonb; v_negociation jsonb; v_calc jsonb; v_change boolean := false; r record; e record;
  v_annee integer := extract(year from (now() at time zone 'Europe/Paris'))::integer;
  v_premier integer; v_ancien integer; v_debut integer; v_id uuid; v_maj integer; v_arch integer; v_ajout integer; v_neuf boolean;
  v_etat text; v_message text; v_detail text;
begin
  begin
    perform pg_advisory_xact_lock(hashtextextended('carnets_hausses|' || coalesce(v_espace, '') || '|' || coalesce(p_article_fournisseur_id::text, ''), 0));
    if p_article_fournisseur_id is null or v_espace is null
       or not exists (select 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id and a.espace_id = v_espace) then
      raise exception 'Carnets : l''article % n''est pas dans l''espace posé (%)', p_article_fournisseur_id, coalesce(v_espace, 'aucun') using errcode = 'P0001';
    end if;
    v_achats := public.carnets_achats_article(p_article_fournisseur_id);
    perform set_config('app.carnets_rangement', '1', true);

    if public.carnets_archiver_negociation(p_article_fournisseur_id) > 0 then v_change := true; end if;   -- règle T7

    -- Complément de T3 : un achat daté avant le plancher (date sans doute mal lue) ne fait naître aucun carnet permanent ; la vue de contrôle le montre.
    select min(extract(year from a.date_achat))::integer into v_premier from jsonb_to_recordset(v_achats) a(date_achat date)
     where extract(year from a.date_achat) >= public.carnets_annee_plancher();
    select min(extract(year from c.date_depart))::integer into v_ancien
      from public.carnets_hausses c
     where c.espace_id = v_espace and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'annuel' and c.archive_le is null;
    v_debut := case when v_premier is null then v_ancien else least(public.carnets_premiere_annee(v_premier), v_ancien) end;   -- règle T3 ; least ignore un vide

    for r in
      select 'annuel'::text as sorte, make_date(y, 1, 1) as date_depart, null::uuid as decision_id, null::date as date_arret,
             null::numeric as prix_tape, null::text as origine_tape, null::uuid as facture_id, null::date as reference_au   -- 173
        from generate_series(v_debut, v_annee) y
       where v_debut is not null
      union all
      select 'negociation', n.date_reference, n.decision_id, public.carnets_date_arret(n.decision_id), n.prix_tape, n.origine_tape, n.facture_id, n.reference_au   -- règle T2 ; 173
        from public.negociations_references n
        join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
       where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id
       order by 1, 2, 3
    loop
      -- 161 : FIGÉ. Une négociation terminée (son carnet porte déjà sa date d'arrêt) n'est plus recalculée, sauf par le réglage d'une personne. On regarde le CARNET, pas
      -- le résultat : pendant qu'un résultat est remplacé (l'ancien archivé, le nouveau pas encore écrit), le carnet reste figé.   -- 161
      if r.sorte = 'negociation'   -- 161
         and coalesce(current_setting('app.negociation_reglage', true), '') <> r.decision_id::text   -- 161
         and exists (select 1 from public.carnets_hausses c   -- 161
                      where c.espace_id = v_espace and c.archive_le is null and c.sorte = 'negociation' and c.decision_id = r.decision_id and c.date_arret is not null) then   -- 161
        continue;   -- 161
      end if;   -- 161
      -- 161 : l'avoir d'une négociation compte toutes les factures non rejetées ; les carnets permanents gardent leurs achats d'avant.
      if r.sorte = 'negociation' and v_negociation is null then v_negociation := public.negociation_achats_article(p_article_fournisseur_id); end if;
      if r.reference_au is not null then   -- 173 : le prix en vigueur à une date enregistrée (il ne suit pas la date de référence)
        v_calc := public.carnets_calculer_prix_du(v_negociation, r.date_depart, r.date_arret, r.facture_id, r.reference_au);   -- 173
      else   -- 173
        v_calc := public.carnets_calculer(case when r.sorte = 'negociation' then v_negociation else v_achats end, r.sorte, r.date_depart, r.date_arret, r.prix_tape, r.origine_tape, r.facture_id);
      end if;   -- 173
      select x.* into e from jsonb_to_record(v_calc -> 'entete') x(
        unite_normalisee text, prix_reference numeric, origine_reference text, reference_ligne_id uuid, reference_facture_id uuid, reference_date date, etat text, total_euros numeric,
        total_quantite numeric, depense_ht numeric, dernier_prix numeric, date_dernier_achat date, pourcentage numeric, nb_achats integer, nb_hors_unite integer);
      v_id := null;
      select c.id into v_id from public.carnets_hausses c
       where c.espace_id = v_espace and c.archive_le is null and c.sorte = r.sorte
         and ((r.sorte = 'annuel' and c.article_fournisseur_id = p_article_fournisseur_id and c.date_depart = r.date_depart)
              or (r.sorte = 'negociation' and c.decision_id = r.decision_id));
      v_neuf := v_id is null;
      v_maj := 0;
      if v_neuf then
        insert into public.carnets_hausses (article_fournisseur_id, sorte, date_depart, decision_id, date_arret, unite_normalisee, prix_reference, origine_reference,
                                            reference_ligne_id, reference_facture_id, reference_date, etat, total_euros, total_quantite, depense_ht, dernier_prix, date_dernier_achat,
                                            pourcentage, nb_achats, nb_hors_unite, refait_le)
        values (p_article_fournisseur_id, r.sorte, r.date_depart, r.decision_id, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference,
                e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat, e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat,
                e.pourcentage, e.nb_achats, e.nb_hors_unite, clock_timestamp())
        returning id into v_id;
      else
        update public.carnets_hausses c
           set date_depart = r.date_depart, date_arret = r.date_arret, unite_normalisee = e.unite_normalisee, prix_reference = e.prix_reference,
               origine_reference = e.origine_reference, reference_ligne_id = e.reference_ligne_id, reference_facture_id = e.reference_facture_id, reference_date = e.reference_date, etat = e.etat,
               total_euros = e.total_euros, total_quantite = e.total_quantite, depense_ht = e.depense_ht, dernier_prix = e.dernier_prix,
               date_dernier_achat = e.date_dernier_achat, pourcentage = e.pourcentage, nb_achats = e.nb_achats, nb_hors_unite = e.nb_hors_unite,
               refait_le = clock_timestamp()
         where c.id = v_id and c.espace_id = v_espace
           and (c.date_depart, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat,
                c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite)
               is distinct from
               (r.date_depart, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference, e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat,
                e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat, e.pourcentage::numeric(12,2), e.nb_achats, e.nb_hors_unite);
        get diagnostics v_maj = row_count;
      end if;
      -- Les lignes : on archive d'abord celles qui ne sont plus dans le calcul, on ajoute ensuite celles qui manquent (cet ordre respecte l'index unique).
      update public.carnets_hausses_lignes l set archive_le = now()
       where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null
         and not exists (select 1 from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
                                  quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
                          where x.ligne_id = l.ligne_id
                            and (x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison, x.ecart_unitaire, x.montant)
                                is not distinct from
                                (l.facture_id, l.date_achat, l.facture_arrivee_le, l.quantite, l.montant_ht, l.prix_paye, l.unite_normalisee, l.compte, l.raison, l.ecart_unitaire, l.montant));
      get diagnostics v_arch = row_count;
      insert into public.carnets_hausses_lignes (carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, unite_normalisee,
                                                 compte, raison, ecart_unitaire, montant)
      select v_id, x.ligne_id, x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison,
             x.ecart_unitaire, x.montant
        from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
               quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
       where not exists (select 1 from public.carnets_hausses_lignes l
                          where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null and l.ligne_id = x.ligne_id);
      get diagnostics v_ajout = row_count;
      if v_arch + v_ajout > 0 and v_maj = 0 and not v_neuf then
        update public.carnets_hausses c set refait_le = clock_timestamp() where c.id = v_id and c.espace_id = v_espace;
      end if;
      if v_neuf or v_maj > 0 or v_arch + v_ajout > 0 then v_change := true; end if;
    end loop;
    perform set_config('app.carnets_rangement', '', true);
    return case when v_change then 'refait' else 'inchange' end;
  exception when others then
    perform set_config('app.carnets_rangement', '', true);
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
    -- Interblocage, sérialisation, verrou non obtenu, annulation, délai dépassé : rendus tels quels (l'appelant recommence).
    if v_etat like '40%' or v_etat in ('55P03', '57014') or v_detail = 'carnet_non_refait' then
      raise;
    end if;
    raise exception 'Les carnets du coût des hausses n''ont pas pu être refaits (%) : l''écriture est annulée', v_message
      using errcode = 'P0001', detail = 'carnet_non_refait', hint = 'cause : ' || v_etat || ' ; article ' || coalesce(p_article_fournisseur_id::text, '?');
  end;
end $$;

-- ------------------------------------------------------------------ 5. Le mode d'emploi de la colonne neuve, puis les droits (refaits à CHAQUE passage : 007 redonne tout)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();

revoke all on public.v_hausses_prix, public.v_hausses_passage, public.v_hausses_etat from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_hausses_prix, public.v_hausses_passage, public.v_hausses_etat to porte, robot_reflets, indicateurs;
do $$
declare f text;
begin
  foreach f in array array['prix_reference_article(uuid, jsonb, uuid)', 'enjeu_hausse_article(uuid)', 'carnets_calculer_prix_du(jsonb, date, date, uuid, date)',
    'negociation_repere_propose(uuid, jsonb, uuid, date)', 'negociation_prix_regle(uuid, jsonb, uuid, date, date, jsonb)', 'suggerer_negociation(uuid, uuid, date, numeric, text)',
    'regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)', 'refaire_carnets_article(uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
