-- 066 : « AVOIR ENVISAGEABLE » : ce que le client pourrait demander au fournisseur sur une négociation de prix OUVERTE (« À négocier » ou « En discussion »).
-- Installée nulle part (à installer APRÈS 065, avec l'accord de Jérôme ; l'écran marche sans elle : « – » avec un ⓘ).
-- UNE seule vue NOUVELLE, v_avoirs_envisageables : aucune table, aucune fonction, aucune ligne touchée.
--
-- LE CALCUL (une ligne de facture à la fois) : (prix unitaire facturé − prix de référence) × quantité de la ligne.
--   - prix de référence = le prix d'AVANT la hausse gardé par la négociation (v_prix_reference, le même que « Prix de référence » à l'écran) ; sans lui : raison 'sans_reference' ;
--   - départ : la facture d'origine, COMPRISE ; sans facture d'origine : le premier achat au-dessus du prix de référence de la série sans interruption qui précède la décision ;
--     toujours après la date du prix de référence (la facture d'origine mise à part) ;
--   - un achat au prix de référence ou en dessous compte 0 et ne retire rien ;
--   - unité et conversion : celles de la décision (coefficient) ;
--   - factures « à valider » et acceptées ; les factures REFUSÉES ne comptent pas (rien à demander sur une facture non due) ;
--   - un avoir reçu (document « avoir », ou ligne négative) daté du départ ou après retire son montant ENTIER (prudence : on ne surestime jamais) ; le total ne descend pas sous 0.
-- Une ligne par ligne de facture comptée (genre 'achat' ou 'avoir'), et une ligne sans détail pour une négociation sans rien à compter. total, nb_factures et depuis sont
-- répétés sur chaque ligne de la négociation. Prouvée par le test 67_avoir_envisageable.sql. Retour arrière : scripts/066-revenir.sql.

do $$ begin
  if to_regclass('public.v_prix_reference') is null or to_regclass('public.v_hausses_etat') is null or to_regclass('public.resultats_decisions') is null then
    raise exception '066 demande les migrations 051 et 052 (prix de référence)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

create or replace view public.v_avoirs_envisageables with (security_invoker = true) as
with ouvertes as materialized (
  select d.id as decision_id, d.article_fournisseur_id, d.date_vue, d.facture_origine_id,
         case when d.article_reference_id is not null then d.coefficient_decision end as coefficient,
         d.article_reference_id, p.prix_reference, p.date_reference,
         coalesce(fo.date_facture, (fo.created_at at time zone 'Europe/Paris')::date) as date_origine
    from public.decisions_hausses d
    left join public.v_prix_reference p on p.decision_id = d.id
    left join public.factures fo on fo.id = d.facture_origine_id
   where d.decision = 'a_negocier' and d.archive_le is null
     and not exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null)
), lignes as materialized (
  -- Les lignes des factures et des avoirs ; l'article est retrouvé comme dans v_lignes_prix_reference quand la ligne n'est pas encore reliée.
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht,
         case when vf.type_document = 'avoir' or l.quantite < 0 or l.montant_ht < 0 then 'avoir' else 'achat' end as genre
    from public.v_td_factures vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id offset 0) l
    left join public.fournisseurs fs on fs.siren = f.fournisseur_siren and l.article_fournisseur_id is null
    left join lateral (select a.id
                         from public.articles_fournisseur a
                        where a.fournisseur_id = fs.id
                          and ((public.normaliser_reference(l.reference_fournisseur) is not null
                                and a.reference_normalisee = public.normaliser_reference(l.reference_fournisseur))
                               or (public.normaliser_reference(l.reference_fournisseur) is null and a.reference_normalisee is null
                                   and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee))
                        order by a.id
                        limit 1) ab on l.article_fournisseur_id is null
   where vf.type_document in ('facture', 'avoir') and vf.statut in ('a_valider', 'acceptee') and not vf.date_future
     and exists (select 1 from ouvertes)
), chiffres as materialized (
  select o.decision_id, x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture, x.genre,
         abs(x.montant_ht) / nullif(abs(x.quantite), 0) * coalesce(o.coefficient, 1) as prix_facture,
         abs(x.quantite) / coalesce(o.coefficient, 1) as quantite,
         abs(x.montant_ht) as montant_ht
    from ouvertes o
    join lignes x on x.article_fournisseur_id = o.article_fournisseur_id
   where o.prix_reference is not null
), departs as materialized (
  select o.decision_id,
         case when o.facture_origine_id is not null then o.date_origine else (
           select min(c.date_facture) from chiffres c
            where c.decision_id = o.decision_id and c.genre = 'achat' and round(c.prix_facture, 2) > round(o.prix_reference, 2)
              and c.date_facture > o.date_reference
              and c.date_facture > coalesce((select max(b.date_facture) from chiffres b
                                              where b.decision_id = o.decision_id and b.genre = 'achat' and b.date_facture <= o.date_vue
                                                and round(b.prix_facture, 2) <= round(o.prix_reference, 2)), '-infinity'::date)) end as depuis
    from ouvertes o
), detail as materialized (
  select c.decision_id, c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.genre, c.prix_facture, c.quantite,
         case when c.genre = 'achat' then round(c.prix_facture - o.prix_reference, 4) end as ecart_unitaire,
         case when c.genre = 'achat' then round((c.prix_facture - o.prix_reference) * c.quantite, 2) else -round(c.montant_ht, 2) end as montant
    from chiffres c
    join ouvertes o on o.decision_id = c.decision_id
    join departs s on s.decision_id = c.decision_id
   where case when c.genre = 'avoir' then c.date_facture >= s.depuis
              else round(c.prix_facture, 2) > round(o.prix_reference, 2)
                   and (c.facture_id = o.facture_origine_id or (c.date_facture >= s.depuis and c.date_facture > o.date_reference)) end
), totaux as (
  -- Sans aucun achat compté, pas de total (les avoirs seuls ne disent rien).
  select t.decision_id, greatest(sum(t.montant), 0) as total, count(distinct t.facture_id) filter (where t.genre = 'achat')::integer as nb_factures
    from detail t
   group by t.decision_id
  having count(*) filter (where t.genre = 'achat') > 0
)
select o.decision_id, o.article_fournisseur_id, af.fournisseur_id,
       case when o.coefficient is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite) else af.unite end as unite_prix,
       o.prix_reference, s.depuis,
       case when o.prix_reference is null then 'sans_reference' when t.decision_id is null then 'sans_ligne' end as raison,
       t.total, t.nb_factures,
       d.ligne_id, d.facture_id, d."position", d.numero, d.date_facture, d.statut_facture, d.genre, d.prix_facture, d.quantite, d.ecart_unitaire, d.montant
  from ouvertes o
  join departs s on s.decision_id = o.decision_id
  join public.articles_fournisseur af on af.id = o.article_fournisseur_id
  left join public.articles_reference ar on ar.id = o.article_reference_id
  left join totaux t on t.decision_id = o.decision_id
  left join detail d on d.decision_id = o.decision_id and t.decision_id is not null;

revoke all on public.v_avoirs_envisageables from public, porte, robot_reflets, indicateurs;
grant select on public.v_avoirs_envisageables to porte, robot_reflets, indicateurs;
