-- 066 : « AVOIR ENVISAGEABLE » : ce que le client pourrait demander au fournisseur sur une négociation de prix OUVERTE (« À négocier » ou « En discussion »).
-- Installée nulle part (à installer APRÈS 065, avec l'accord de Jérôme ; l'écran marche sans elle : « – » avec un ⓘ).
-- UNE seule vue NOUVELLE, v_avoirs_envisageables : aucune table, aucune fonction, aucune ligne touchée.
--
-- LE CALCUL (une ligne de facture à la fois) : (prix unitaire facturé − prix d'avant) × quantité de la ligne ; le total est la somme de ces écarts.
--   - prix d'avant = le prix de référence ENREGISTRÉ (v_prix_reference, le même que « Prix de référence » à l'écran) ; sans lui, il est retrouvé dans les factures non
--     refusées : le dernier prix unitaire payé strictement inférieur au prix en cause (celui de la facture d'origine, sinon le prix vu à la décision) ;
--     aucun prix plus bas : raison 'sans_reference' ;
--   - départ : la série d'achats au-dessus du prix d'avant, sans interruption, qui précède la facture d'origine (sinon la décision), toujours après la date du prix
--     d'avant ; la facture d'origine compte toujours ;
--   - un achat au prix d'avant ou en dessous compte 0 et ne retire rien ;
--   - les avoirs reçus (documents « avoir », lignes négatives) ne sont PAS déduits (décision du 07/12/2026) ;
--   - une facture REFUSÉE ne compte jamais, facture d'origine comprise (rien n'a été payé) : si elle est la seule en hausse, raison 'refusee' ;
--   - unité et conversion : celles de la décision (coefficient).
-- Une ligne par ligne de facture comptée, et une ligne sans détail pour une négociation sans rien à compter. total, nb_factures, depuis et le prix d'avant sont répétés sur
-- chaque ligne ; « rang » = 1 sur une seule ligne par négociation (l'écran lit les totaux par là, à part du détail).
-- Seules les factures des articles (ou des fournisseurs, pour les lignes pas encore reliées) qui ont une négociation ouverte sont lues.
-- Prouvée par le test 67_avoir_envisageable.sql. Retour arrière : scripts/066-revenir.sql.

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
         coalesce(d.prix_facture_origine, d.prix_decision) as prix_cause,
         coalesce(fo.date_facture, (fo.created_at at time zone 'Europe/Paris')::date, d.date_vue) as date_ancre
    from public.decisions_hausses d
    left join public.v_prix_reference p on p.decision_id = d.id
    left join public.factures fo on fo.id = d.facture_origine_id
   where d.decision = 'a_negocier' and d.archive_le is null
     and not exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null)
), candidates as materialized (
  -- Les seules factures à lire : celles qui ont une ligne reliée à un article en négociation, et celles de son fournisseur (lignes pas encore reliées).
  select l.facture_id
    from public.lignes_facture_articles a
    join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
   where a.archive_le is null and a.article_fournisseur_id in (select o.article_fournisseur_id from ouvertes o)
  union
  select i.id
    from public.factures_identite i
   where i.fournisseur_siren in (select fs.siren
                                   from ouvertes o
                                   join public.articles_fournisseur a on a.id = o.article_fournisseur_id
                                   join public.fournisseurs fs on fs.id = a.fournisseur_id
                                  where fs.siren is not null)
), lignes as materialized (
  -- L'article est retrouvé comme dans v_lignes_prix_reference quand la ligne n'est pas encore reliée.
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht
    from candidates k
    cross join lateral (select v.facture_id, v.numero, v.date_ref, v.statut
                          from public.v_td_factures v
                         where v.facture_id = k.facture_id and v.type_document = 'facture' and v.statut in ('a_valider', 'acceptee', 'refusee')
                           and not v.date_future offset 0) vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 offset 0) l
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
), chiffres as materialized (
  select o.decision_id, x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture,
         x.montant_ht / x.quantite * coalesce(o.coefficient, 1) as prix_facture,
         x.quantite / coalesce(o.coefficient, 1) as quantite
    from ouvertes o
    join lignes x on x.article_fournisseur_id = o.article_fournisseur_id
), avant as materialized (
  -- Le prix d'avant : enregistré, sinon retrouvé dans les factures.
  select o.decision_id,
         coalesce(o.prix_reference, h.prix_facture) as prix,
         case when o.prix_reference is not null then o.date_reference else h.date_facture end as date_prix,
         case when o.prix_reference is not null then 'enregistree' when h.prix_facture is not null then 'factures' end as source,
         case when o.prix_reference is null then h.numero end as numero
    from ouvertes o
    left join lateral (select c.prix_facture, c.date_facture, c.numero
                         from chiffres c
                        where c.decision_id = o.decision_id and o.prix_reference is null and c.statut_facture <> 'refusee'
                          and c.date_facture <= o.date_ancre and round(c.prix_facture, 2) < round(o.prix_cause, 2)
                        order by c.date_facture desc, c.prix_facture desc, c.ligne_id
                        limit 1) h on true
), departs as materialized (
  select o.decision_id,
         (select min(c.date_facture) from chiffres c
           where c.decision_id = o.decision_id and c.statut_facture <> 'refusee' and round(c.prix_facture, 2) > round(v.prix, 2)
             and c.date_facture > v.date_prix
             and c.date_facture > coalesce((select max(b.date_facture) from chiffres b
                                             where b.decision_id = o.decision_id and b.statut_facture <> 'refusee' and b.date_facture <= o.date_ancre
                                               and round(b.prix_facture, 2) <= round(v.prix, 2)), '-infinity'::date)) as depart
    from ouvertes o
    join avant v on v.decision_id = o.decision_id
), detail as materialized (
  select c.decision_id, c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.prix_facture, c.quantite,
         round(c.prix_facture - v.prix, 4) as ecart_unitaire,
         round((c.prix_facture - v.prix) * c.quantite, 2) as montant
    from chiffres c
    join ouvertes o on o.decision_id = c.decision_id
    join avant v on v.decision_id = c.decision_id
    join departs s on s.decision_id = c.decision_id
   where c.statut_facture <> 'refusee' and round(c.prix_facture, 2) > round(v.prix, 2)
     and (c.facture_id = o.facture_origine_id or c.date_facture >= s.depart)
), totaux as (
  select t.decision_id, sum(t.montant) as total, count(distinct t.facture_id)::integer as nb_factures, min(t.date_facture) as depuis
    from detail t
   group by t.decision_id
)
select o.decision_id, o.article_fournisseur_id, af.fournisseur_id,
       case when o.coefficient is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite) else af.unite end as unite_prix,
       v.prix as prix_reference, v.source as reference_source, v.date_prix as reference_date, v.numero as reference_numero,
       t.depuis,
       case when v.prix is null then 'sans_reference'
            when t.decision_id is not null then null
            when exists (select 1 from chiffres c where c.decision_id = o.decision_id and c.statut_facture = 'refusee' and round(c.prix_facture, 2) > round(v.prix, 2)
                            and (c.facture_id = o.facture_origine_id or c.date_facture > v.date_prix)) then 'refusee'
            else 'sans_ligne' end as raison,
       t.total, t.nb_factures,
       (row_number() over (partition by o.decision_id order by d.date_facture, d.ligne_id))::integer as rang,
       d.ligne_id, d.facture_id, d."position", d.numero, d.date_facture, d.statut_facture, d.prix_facture, d.quantite, d.ecart_unitaire, d.montant
  from ouvertes o
  join avant v on v.decision_id = o.decision_id
  join public.articles_fournisseur af on af.id = o.article_fournisseur_id
  left join public.articles_reference ar on ar.id = o.article_reference_id
  left join totaux t on t.decision_id = o.decision_id
  left join detail d on d.decision_id = o.decision_id;

revoke all on public.v_avoirs_envisageables from public, porte, robot_reflets, indicateurs;
grant select on public.v_avoirs_envisageables to porte, robot_reflets, indicateurs;
