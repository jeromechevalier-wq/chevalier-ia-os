-- LECTURE SEULE (C4, 15/12/2026) : les suggestions de l'IA EN ATTENTE dont le coefficient n'est pas 1, avec le bon calcul à côté. Rien n'est écrit, rien n'est recalculé.
-- Poser d'abord l'espace : select set_config('app.espace_id', '<espace>', false);
-- À lancer AVANT la reprise des suggestions existantes, reprise décidée par Jérôme (une par une à l'écran, avec le chiffre de ce rapport).
--
-- Le SENS (écran et base) : prix par unité de l'article interne = prix du fournisseur × coefficient. Un sac de 25 kg, article interne en kg : coefficient 0,04.
-- Avant C4, l'IA écrivait parfois le CONTENU (25) à la place du coefficient : le prix ramené était alors 625 fois trop grand.
-- Colonnes : article interne (nom, unité), article du fournisseur (désignation, unité), coefficient actuel et son inverse, dernier prix net,
--   prix ramené actuel (prix × coefficient), prix ramené si le coefficient était inversé (prix ÷ coefficient),
--   médiane des prix ramenés des articles VALIDÉS du même article interne (null s'il n'y en a pas), et le verdict :
--   inverse_probable : le prix « inversé » est à ×5 au plus de la médiane des validés ET le prix actuel en est au-delà ;
--   semble_juste     : le prix actuel est à ×5 au plus de la médiane ET le prix « inversé » en est au-delà ;
--   a_verifier       : tout le reste (aucun validé pour comparer, aucun prix connu, ou les deux calculs également plausibles).
with dernier_prix as (
  select distinct on (l.article_fournisseur_id) l.article_fournisseur_id as aid, l.prix_net
    from public.v_td_prix_lignes l
   where l.article_fournisseur_id is not null
   order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
), valides as (
  select distinct on (l.article_fournisseur_id) l.article_reference_id as rid, l.prix_unite_reference as prix_ramene
    from public.v_td_prix_lignes l
   where l.origine_rapprochement = 'valide' and l.prix_unite_reference > 0
   order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
), mediane as (
  select v.rid, percentile_cont(0.5) within group (order by v.prix_ramene) as m
    from valides v
   group by v.rid
), s as (
  select ar.nom as article_interne, ar.unite_reference as unite_interne,
         a.designation as article_fournisseur, a.unite as unite_fournisseur,
         r.coefficient as coefficient_actuel, round(1 / r.coefficient, 6) as coefficient_si_inverse,
         dp.prix_net as dernier_prix_net,
         round(dp.prix_net * r.coefficient, 4) as prix_ramene_actuel,
         round(dp.prix_net / r.coefficient, 4) as prix_ramene_si_inverse,
         round(md.m::numeric, 4) as mediane_valides,
         case when dp.prix_net > 0 and md.m > 0
              then greatest(dp.prix_net * r.coefficient / md.m::numeric, md.m::numeric / (dp.prix_net * r.coefficient)) end as ecart_actuel,
         case when dp.prix_net > 0 and md.m > 0
              then greatest(dp.prix_net / r.coefficient / md.m::numeric, md.m::numeric / (dp.prix_net / r.coefficient)) end as ecart_si_inverse
    from public.rapprochements_articles r
    join public.articles_fournisseur a on a.id = r.article_fournisseur_id
    join public.articles_reference ar on ar.id = r.article_reference_id
    left join dernier_prix dp on dp.aid = r.article_fournisseur_id
    left join mediane md on md.rid = r.article_reference_id
   where r.valide_le is null and r.suggere_par_ia and r.coefficient <> 1
)
select s.article_interne, s.unite_interne, s.article_fournisseur, s.unite_fournisseur, s.coefficient_actuel, s.coefficient_si_inverse,
       s.dernier_prix_net, s.prix_ramene_actuel, s.prix_ramene_si_inverse, s.mediane_valides,
       case when s.ecart_si_inverse <= 5 and s.ecart_actuel > 5 then 'inverse_probable'
            when s.ecart_actuel <= 5 and s.ecart_si_inverse > 5 then 'semble_juste'
            else 'a_verifier' end as verdict
  from s
 order by verdict, s.article_interne, s.article_fournisseur;
