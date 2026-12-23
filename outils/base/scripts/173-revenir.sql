-- 173 : RETOUR ARRIÈRE (pas une migration ; joué par le test 173). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire. Rejouable. À jouer AVANT ceux de 170, 165, 163, 161 et 132. Aucune ligne écrite : la colonne reference_au et ses valeurs restent (rejouer 173 les relit).
-- Remet mot pour mot les vues de 132 et les fonctions de 161, 163, 165 et 170. ATTENTION : une négociation ouverte réglée PAR 173 (reference_au remplie) prend, à son prochain recalcul, le prix
-- juste avant sa date de référence : son avoir peut changer. Les compter : select count(*) from public.negociations_references where reference_au is not null and archive_le is null;
create or replace view public.v_hausses_passage with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours0 as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour, sum(l.quantite) as quantite_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), jours as (
  -- 132 : par fonction de fenêtre (une seule passe triée) : le jour d'achat SUIVANT et le prix du DERNIER jour de l'article, sur chaque ligne.
  select j.*, lead(j.date_prix) over w as date_suivant, last_value(j.prix_jour) over wt as prix_dernier, last_value(j.quantite_jour) over wt as quantite_dernier
    from jours0 j window w as (partition by j.article_fournisseur_id order by j.date_prix),
                        wt as (partition by j.article_fournisseur_id order by j.date_prix rows between unbounded preceding and unbounded following)
), bornes as materialized (
  select j.article_fournisseur_id, count(*)::integer as nb_dates from jours j group by j.article_fournisseur_id
), avant as materialized (
  -- Le DERNIER jour dont le prix diffère du dernier prix (au sens de la tolérance d'un centime : écart × la plus petite des deux quantités >= 0,01 €, écrit pareil dans v_hausses_etat) : c'est le prix d'avant le dernier changement ; le jour suivant est le jour du changement.
  select distinct on (j.article_fournisseur_id) j.article_fournisseur_id, j.date_prix as date_avant, j.prix_jour as prix_avant, j.date_suivant as date_passage
    from jours j
   where round(abs(j.prix_jour - j.prix_dernier) * least(j.quantite_jour, j.quantite_dernier), 6) >= 0.01
   order by j.article_fournisseur_id, j.date_prix desc
)
select b.article_fournisseur_id, b.nb_dates, a.date_avant, a.prix_avant, a.date_passage
  from bornes b
  left join avant a on a.article_fournisseur_id = b.article_fournisseur_id;

create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours0 as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour, sum(l.quantite) as quantite_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), jours as (
  -- 132 : le prix du DERNIER jour de l'article sur chaque ligne (fonction de fenêtre : une seule passe triée).
  select j.*, last_value(j.prix_jour) over wt as prix_dernier, last_value(j.quantite_jour) over wt as quantite_dernier
    from jours0 j window wt as (partition by j.article_fournisseur_id order by j.date_prix rows between unbounded preceding and unbounded following)
), bornes as materialized (
  -- 132 (VITESSE) : le premier et le dernier jour avec leur prix, et la quantité du dernier jour, en UNE passe par article (agrégats triés). Avant : jours relu deux fois par article (jointures j1 et j2 sur une CTE
  -- sans index : 49 millions de lignes écartées, 3 s pour 1 500 articles et 33 000 jours, et v_hausses_a_traiter, qui lit cette vue, jusqu'à 68 s).
  select j.article_fournisseur_id, min(j.date_prix) as date_premier, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates,
         (array_agg(j.prix_jour order by j.date_prix))[1] as prix_premier, (array_agg(j.prix_jour order by j.date_prix desc))[1] as prix_dernier,
         (array_agg(j.quantite_jour order by j.date_prix desc))[1] as quantite_dernier
    from jours j group by j.article_fournisseur_id
), avant as materialized (
  -- 132 : le DERNIER jour dont le prix diffère du dernier prix (même arrondi que les décisions) : le prix d'avant le dernier changement de prix (même règle que v_hausses_passage).
  select distinct on (j.article_fournisseur_id) j.article_fournisseur_id, j.prix_jour as prix_avant
    from jours j
   where round(abs(j.prix_jour - j.prix_dernier) * least(j.quantite_jour, j.quantite_dernier), 6) >= 0.01
   order by j.article_fournisseur_id, j.date_prix desc
), rapprochement as (
  -- Le rapprochement EN COURS (v_td_prix_lignes le joint à chaque ligne) : celui de la ligne la plus récente.
  select l.article_fournisseur_id,
         (array_agg(l.article_reference_id order by l.date_prix desc, l.ligne_id))[1] as article_reference_id,
         (array_agg(l.coefficient order by l.date_prix desc, l.ligne_id))[1] as coefficient
    from l group by l.article_fournisseur_id
), chiffres as (
  select b.article_fournisseur_id, b.nb_dates, b.date_premier, b.date_dernier,
         b.prix_premier, b.prix_dernier,
         case when b.nb_dates >= 2 then round(100 * (b.prix_dernier - b.prix_premier) / nullif(b.prix_premier, 0), 2) end as variation_pct,
         r.article_reference_id, r.coefficient,
         -- 132 : « en hausse » = au moins 2 dates de prix ET le prix du dernier jour dépasse le prix d'AVANT le dernier changement de prix (a.prix_avant : le prix du dernier jour d'achat dont le prix diffère du
         -- dernier prix), sans seuil en pourcentage : une hausse réelle, même petite, est signalée, et elle le reste tant qu'elle n'est pas décidée (10 -> 12 -> 12 : avant 10, dernier 12 : en hausse).
         -- Seule TOLÉRANCE : le bruit d'arrondi au centime du fournisseur (décision de la session du 19/12/2026) : l'écart de prix multiplié par la quantité du dernier jour doit valoir au moins 0,01 €
         -- (7 u = 10,00 € puis 3 u = 4,29 € : 0,004 € d'écart, pas une hausse). Même arrondi à 6 décimales que les décisions ; un prix d'avant nul ou négatif (avoir) ne compte pas.
         coalesce(b.nb_dates >= 2 and a.prix_avant > 0 and round(b.prix_dernier, 6) > round(a.prix_avant, 6)
                  and round((b.prix_dernier - a.prix_avant) * b.quantite_dernier, 6) >= 0.01, false) as est_hausse
    from bornes b
    left join avant a on a.article_fournisseur_id = b.article_fournisseur_id
    left join rapprochement r on r.article_fournisseur_id = b.article_fournisseur_id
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
                       or c.date_premier > d.date_vue
                       or (r.id is not null and c.date_dernier > (r.saisi_le at time zone 'Europe/Paris')::date
                           and c.article_reference_id is not distinct from d.article_reference_id
                           and c.coefficient is not distinct from d.coefficient_decision
                           and round(c.prix_dernier, 2) > round(r.prix_obtenu, 2))))) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu'
  -- 065 : le résultat en cours QUEL QU'IL SOIT (obtenu ou refusé) : sans lui, la négociation est ouverte. Un seul par décision (index unique de 048).
  left join public.resultats_decisions rc on rc.decision_id = d.id and rc.archive_le is null;

drop view if exists public.v_hausses_prix;

create or replace function public.enjeu_hausse_article(p_article_fournisseur_id uuid)
returns table (etat text, unite_normalisee text, origine_avant text, prix_avant numeric, date_avant date, facture_avant_id uuid, facture_avant_numero text, nb_factures_avant integer,
               prix_actuel numeric, date_actuel date, quantite_12_mois numeric, enjeu_an numeric)
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_debut date; v_coefficient numeric; v_obtenu numeric; v_obtenu_le date;
begin
  etat := 'sans_achat';
  v_debut := ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date;
  -- L'unité du dernier achat (même ordre que les carnets : date, arrivée, facture, position).
  select a.unite, a.date_achat into unite_normalisee, date_actuel
    from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
   where a.date_achat >= v_debut
   order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" desc limit 1;
  if not found then return next; return; end if;

  -- Le coefficient ne sert qu'à la tolérance d'un centime, pour tomber sur le MÊME jour que v_hausses_passage (qui compare des prix ramenés à l'unité du groupe).
  select r.coefficient into v_coefficient from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id and r.valide_le is not null;
  if not found then
    select p.coefficient into v_coefficient from public.v_td_prix_ponts p where p.article_source_id = p_article_fournisseur_id and p.applique;
  end if;
  v_coefficient := case when v_coefficient > 0 then v_coefficient else 1 end;

  -- Recopié de v_hausses_passage (132) : le prix de chaque jour d'achat, puis le dernier jour dont le prix diffère du dernier.
  with jours as materialized (
    select a.date_achat as jour, sum(a.montant_ht) / sum(a.quantite) as prix, sum(a.quantite) as quantite
      from jsonb_to_recordset(v_achats) a(date_achat date, quantite numeric, montant_ht numeric, unite text)
     where a.date_achat >= v_debut and a.unite is not distinct from unite_normalisee
     group by a.date_achat
  ), dernier as (
    select j.prix, j.quantite from jours j where j.jour = date_actuel
  )
  select round(d.prix, 4), round(v.prix, 4), v.jour into prix_actuel, prix_avant, date_avant
    from dernier d
    left join lateral (select j.prix, j.jour from jours j where round(abs(j.prix - d.prix) * v_coefficient * least(j.quantite, d.quantite), 6) >= 0.01 order by j.jour desc limit 1) v on true;
  if prix_avant is not null then origine_avant := 'achat'; end if;

  -- Un prix obtenu par une négociation, puis une facture datée d'APRÈS : le prix d'avant est le prix obtenu (la même condition de date que v_hausses_etat).
  select r.prix_obtenu / case when d.article_reference_id is not null and d.coefficient_decision > 0 then d.coefficient_decision else 1 end, (r.saisi_le at time zone 'Europe/Paris')::date
    into v_obtenu, v_obtenu_le
    from public.decisions_hausses d
    join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu'
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null and r.prix_obtenu > 0 limit 1;
  if v_obtenu is not null and date_actuel > v_obtenu_le then
    prix_avant := round(v_obtenu, 4); date_avant := v_obtenu_le; origine_avant := 'prix_obtenu';
  end if;

  if origine_avant = 'achat' then
    -- La facture d'avant : la plus récente du jour (arrivée, identifiant).
    select a.facture_id into facture_avant_id
      from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, unite text)
     where a.date_achat = date_avant and a.unite is not distinct from unite_normalisee order by a.arrivee desc, a.facture_id desc limit 1;
    select count(distinct a.facture_id)::integer into nb_factures_avant
      from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, unite text) where a.date_achat = date_avant and a.unite is not distinct from unite_normalisee;
    select nullif(btrim(f.numero), '') into facture_avant_numero from public.v_td_factures f where f.facture_id = facture_avant_id;
  end if;

  quantite_12_mois := public.carnets_quantite_12_mois(v_achats, unite_normalisee);
  enjeu_an := public.carnets_enjeu_an(quantite_12_mois, prix_avant, prix_actuel);   -- 162 : la MÊME formule que partout
  etat := case when prix_avant is null then 'sans_prix_avant' when quantite_12_mois is null then 'sans_quantite' when prix_actuel > prix_avant then 'hausse' else 'pas_en_hausse' end;
  return next;
end $$;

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

create or replace function public.suggerer_negociation(p_article_fournisseur_id uuid, p_facture_id uuid default null, p_date_reference date default null,
                                                       p_prix_tape numeric default null, p_origine_tape text default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_achats jsonb; v_facture uuid; v_date_facture date; v_date date; v_par text; v_origine text; v_e jsonb;
  v_plancher date; v_p jsonb; v_unite text; v_numero text; v_q numeric;   -- 163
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
  v_e := public.carnets_calculer(v_achats, 'negociation', v_date, null, p_prix_tape, v_origine, v_facture) -> 'entete';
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

create or replace function public.regler_reference_negociation(p_decision_id uuid, p_facture_id uuid, p_date_reference date, p_prix_tape numeric,
                                                               p_origine_tape text, p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_d public.decisions_hausses%rowtype; v_achats jsonb; v_date date; v_facture uuid; v_par text;
  v_date_facture date; v_origine text; v_avant public.negociations_references%rowtype; v_trouve boolean; v_id uuid; v_c public.carnets_hausses%rowtype;
  v_plancher date; v_p jsonb;   -- 163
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

  select n.* into v_avant from public.negociations_references n where n.decision_id = p_decision_id and n.espace_id = v_espace and n.archive_le is null for update;
  v_trouve := found;
  if v_trouve then
    perform set_config('app.archivage_reference', v_avant.id::text, true);
    update public.negociations_references set archive_le = now() where id = v_avant.id;
    perform set_config('app.archivage_reference', '', true);
  end if;
  perform set_config('app.reference_par_fonction', 'oui', true);
  insert into public.negociations_references (decision_id, date_reference, prix_tape, origine_tape, facture_id, facture_reliee_par, decide_par, decide_par_id, remplace_id)
  values (p_decision_id, v_date, p_prix_tape, v_origine, v_facture, v_par, btrim(p_qui), p_qui_id, case when v_trouve then v_avant.id end)
  returning id into v_id;
  perform set_config('app.reference_par_fonction', '', true);

  perform set_config('app.negociation_reglage', p_decision_id::text, true);   -- 161 : le réglage d'une personne refait le carnet, même figé (CH-54 de 137)
  perform public.refaire_carnets_article(v_d.article_fournisseur_id);
  perform set_config('app.negociation_reglage', '', true);   -- 161
  select c.* into v_c from public.carnets_hausses c where c.espace_id = v_espace and c.sorte = 'negociation' and c.decision_id = p_decision_id and c.archive_le is null;
  return jsonb_build_object('carnet_id', v_c.id, 'date_reference', v_date, 'facture_id', v_facture, 'facture_reliee_par', v_par, 'prix_reference', v_c.prix_reference,
                            'origine_reference', v_c.origine_reference, 'total_euros', v_c.total_euros, 'etat', v_c.etat);
end $$;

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
             null::numeric as prix_tape, null::text as origine_tape, null::uuid as facture_id
        from generate_series(v_debut, v_annee) y
       where v_debut is not null
      union all
      select 'negociation', n.date_reference, n.decision_id, public.carnets_date_arret(n.decision_id), n.prix_tape, n.origine_tape, n.facture_id   -- règle T2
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
      v_calc := public.carnets_calculer(case when r.sorte = 'negociation' then v_negociation else v_achats end, r.sorte, r.date_depart, r.date_arret, r.prix_tape, r.origine_tape, r.facture_id);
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

drop function if exists public.negociation_prix_regle(uuid, jsonb, uuid, date, date, jsonb);
drop function if exists public.carnets_calculer_prix_du(jsonb, date, date, uuid, date);
drop function if exists public.prix_reference_article(uuid, jsonb, uuid);
