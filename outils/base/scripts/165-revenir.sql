-- 165 : RETOUR ARRIÈRE (pas une migration ; joué par le test 165). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 163-revenir.sql, 162-revenir.sql, 161-revenir.sql et 137-revenir.sql.
-- Remet MOT POUR MOT negociation_repere_propose (163) et les deux vues de 162, rend leur réglage d'avant à carnets_achats_article (137) et negociation_achats_article (161) (leur texte
-- n'a pas changé), puis retire la fonction neuve. Aucune ligne écrite. Les droits ne changent pas. Résultats identiques, plus lents.
create or replace function public.negociation_repere_propose(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid, p_plancher date) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_facture uuid := p_facture_id; v_date_facture date; v_date date;
begin
  if v_facture is null then
    select a.facture_id into v_facture
      from public.v_hausses_passage p
      join public.v_hausses_etat e on e.article_fournisseur_id = p.article_fournisseur_id and e.en_hausse
      join lateral jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz) on a.date_achat = p.date_passage
     where p.article_fournisseur_id = p_article_fournisseur_id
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

create or replace view public.v_carnets_hausses with (security_invoker = true) as
select c.id as carnet_id, c.article_fournisseur_id, a.fournisseur_id, a.designation, a.reference, c.sorte, c.date_depart, c.decision_id, c.date_arret,
       c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat, c.total_euros, c.total_quantite, c.depense_ht,
       c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       case when c.prix_reference is null then null
            when c.sorte = 'negociation' then case when c.date_arret is null then public.carnets_quantite_12_mois(public.negociation_achats_article(c.article_fournisseur_id), c.unite_normalisee) end
            when c.date_depart = date_trunc('year', now() at time zone 'Europe/Paris')::date then public.carnets_quantite_12_mois(public.carnets_achats_article(c.article_fournisseur_id), c.unite_normalisee) end as quantite_12_mois,   -- 162
       public.carnets_enjeu_an(case when c.prix_reference is null then null
            when c.sorte = 'negociation' then case when c.date_arret is null then public.carnets_quantite_12_mois(public.negociation_achats_article(c.article_fournisseur_id), c.unite_normalisee) end
            when c.date_depart = date_trunc('year', now() at time zone 'Europe/Paris')::date then public.carnets_quantite_12_mois(public.carnets_achats_article(c.article_fournisseur_id), c.unite_normalisee) end, c.prix_reference, c.dernier_prix) as enjeu_an   -- 162
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null;

create or replace view public.v_carnets_negociations with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, a.fournisseur_id, c.id as carnet_id, coalesce(c.etat, 'sans_carnet') as etat,
       c.date_depart as date_reference, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_facture_id, c.reference_date,
       c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       n.facture_id, n.facture_reliee_par,
       (select k.copie_le from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_le,   -- 162
       (select k.total_euros from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_total_euros,   -- 162
       case when c.date_arret is null and c.prix_reference is not null
            then public.carnets_quantite_12_mois(public.negociation_achats_article(d.article_fournisseur_id), c.unite_normalisee) end as quantite_12_mois,   -- 162
       public.carnets_enjeu_an(case when c.date_arret is null and c.prix_reference is not null
            then public.carnets_quantite_12_mois(public.negociation_achats_article(d.article_fournisseur_id), c.unite_normalisee) end,
                               c.prix_reference, c.dernier_prix) as enjeu_an   -- 162
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  left join public.carnets_hausses c on c.decision_id = d.id and c.sorte = 'negociation' and c.archive_le is null
  left join public.negociations_references n on n.decision_id = d.id and n.archive_le is null and c.id is not null
 where d.decision = 'a_negocier' and d.archive_le is null;

alter function public.carnets_achats_article(uuid) set plan_cache_mode = force_custom_plan;
alter function public.negociation_achats_article(uuid, uuid) set plan_cache_mode = force_custom_plan;
drop function if exists public.negociation_date_passage(uuid);
