-- Retour arrière de 229 : les lecteurs de prix reprennent leurs textes d'avant (045, 137, 164, 155, 066, 043, 226), la règle est éteinte et plus rien n'est « à vérifier ».
-- Rien n'est supprimé : les fonctions et la vue ajoutées par 229 restent, sans effet. Les carnets se refont ensuite (passage du jour, ou « call public.carnets_reprendre() » hors transaction).
-- Généré à partir des migrations citées. Rejouable ; rejouer 229 rallume tout.
create or replace function public.carnets_achats_article(p_article_fournisseur_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_espace text := public.espace_courant(); v_factures uuid[]; v_lignes uuid[]; v_achats jsonb;
begin
  select coalesce(array_agg(distinct ll.facture_id), '{}'), coalesce(array_agg(ll.id), '{}') into v_factures, v_lignes
    from public.lignes_facture_articles la
    join public.lignes_facture_lues ll on ll.id = la.ligne_id and ll.espace_id = la.espace_id and ll.archive_le is null
   where la.espace_id = v_espace and la.article_fournisseur_id = p_article_fournisseur_id and la.archive_le is null;
  if cardinality(v_factures) = 0 then return '[]'::jsonb; end if;
  -- Trois petits morceaux RANGÉS (materialized) puis assemblés : sans cela, PostgreSQL relit toutes les lignes des factures de l'article pour CHAQUE facture
  -- (mesuré : 10 s pour un article acheté sur 200 factures de 30 lignes).
  with f as materialized (
    select v.facture_id, v.date_ref
      from public.v_td_factures v
     where v.facture_id = any (v_factures)
       and v.statut = 'acceptee' and v.type_document = 'facture' and not v.date_future   -- recopié de v_td_prix_lignes (045)
  ), l as materialized (
    select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee
      from public.lignes_facture l0
     where l0.id = any (v_lignes)
       and l0.quantite > 0 and l0.montant_ht > 0                                         -- recopié de v_td_prix_lignes (045)
       and l0.article_fournisseur_id = p_article_fournisseur_id
  ), i as materialized (
    select i0.id, i0.cree_le from public.factures_identite i0 where i0.id = any (v_factures) and i0.espace_id = v_espace
  )
  select coalesce(jsonb_agg(jsonb_build_object('ligne_id', l.id, 'facture_id', f.facture_id, 'date_achat', f.date_ref, 'arrivee', i.cree_le, 'position', l."position",
                                               'quantite', l.quantite, 'montant_ht', l.montant_ht, 'unite', l.unite_normalisee)
                            order by f.date_ref, i.cree_le, f.facture_id, l."position"), '[]'::jsonb)
    into v_achats
    from l join f on f.facture_id = l.facture_id join i on i.id = f.facture_id;
  return v_achats;
end $$;

create or replace function public.negociation_achats_article(p_article_fournisseur_id uuid, p_facture_id uuid default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_espace text := public.espace_courant(); v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_choisies uuid[]; v_factures uuid[]; v_plus jsonb;
begin
  if p_facture_id is not null and public.statut_de_facture(p_facture_id) = 'refusee'
     and exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.espace_id = v_espace) then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  select coalesce(array_agg(n.facture_id), '{}') || p_facture_id into v_choisies
    from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
   where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id and n.facture_id is not null;
  select coalesce(array_agg(i.id), '{}') into v_factures
    from public.factures_identite i
   where i.espace_id = v_espace and public.statut_de_facture(i.id) = 'a_valider'
     -- Jamais en double : une facture en attente qui porte le numéro d'une AUTRE facture non rejetée du même fournisseur (v_factures_doublons_possibles, 074) ne compte pas.
     and not exists (select 1 from public.v_factures_doublons_possibles x where x.facture_id = i.id and public.statut_de_facture(x.autre_facture_id) <> 'refusee')
     and i.id = any (array(select ll.facture_id
                             from public.lignes_facture_articles la
                             join public.lignes_facture_lues ll on ll.id = la.ligne_id and ll.espace_id = la.espace_id and ll.archive_le is null
                            where la.espace_id = v_espace and la.article_fournisseur_id = p_article_fournisseur_id and la.archive_le is null) || v_choisies);
  -- 164 : début. Une facture en attente qui PORTE la clé du numéro, alors qu'une facture déjà comptée la RÉCLAME (fiches_reclamant_cle, 160), est la même facture : elle ne compte pas.
  -- Seulement si cette facture comptée est dans les achats comptés de l'article (v_achats) : sinon l'achat ne compterait plus du tout.
  -- Un premier tri, en une seule lecture : une facture comptée a-t-elle une lecture ou une correction qui dit CE numéro ? Il ne décide rien : il évite seulement d'appeler
  -- fiches_reclamant_cle, qui relit toutes les factures au numéro corrigé, pour chaque facture en attente.
  -- VITESSE (23/12/2026) : le tri ne lit que les lectures et les corrections des factures des achats comptés de l'article (v_achats), par leur index : la dernière condition du bloc
  -- ne retient qu'elles. Lire celles de tout l'espace, pour chaque article, rendait le même résultat bien plus lentement (mesures : scripts/164-volume.sql et 165-volume.sql).
  if cardinality(v_factures) > 0 then
    with comptees as materialized (
      select array(select distinct (x ->> 'facture_id')::uuid from jsonb_array_elements(v_achats) x) as ids
    ), dits as materialized (
      select s.facture_id, s.numero_normalise as numero from public.factures_scans s
       where s.espace_id = v_espace and s.facture_id = any ((select c.ids from comptees c)::uuid[]) and s.numero_normalise is not null
      union all
      select co.facture_id, (public.cles_facture('{}'::jsonb, co.valeur)).numero_normalise from public.factures_corrections co
       where co.espace_id = v_espace and co.facture_id = any ((select c.ids from comptees c)::uuid[]) and co.champ = 'numero'
    ), attente as materialized (
      select i.id, i.numero_normalise as numero from public.factures_identite i where i.id = any (v_factures)
    ), paires as materialized (   -- à part : le statut n'est cherché que pour les mêmes numéros, jamais pour toutes les factures
      select distinct a.id, d.facture_id from attente a join dits d on d.numero = a.numero and d.facture_id <> a.id
    ), suspectes as materialized (
      select distinct p.id from paires p where public.statut_de_facture(p.facture_id) = 'acceptee'
    )
    select coalesce(array_agg(f.id), '{}') into v_factures from unnest(v_factures) f(id)
     where not exists (select 1 from suspectes x cross join lateral public.fiches_reclamant_cle(x.id) r where x.id = f.id and public.statut_de_facture(r.facture_id) = 'acceptee'
                         and v_achats @> jsonb_build_array(jsonb_build_object('facture_id', r.facture_id)));
  end if;
  -- 164 : fin.
  if cardinality(v_factures) = 0 then return v_achats; end if;
  with f as materialized (
    select v.facture_id, v.date_ref from public.v_td_factures v
     where v.facture_id = any (v_factures) and v.type_document = 'facture' and not v.date_future
  ), l as materialized (
    select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee, l0.article_fournisseur_id
      from public.lignes_facture l0
     where l0.facture_id = any (v_factures) and l0.quantite > 0 and l0.montant_ht > 0
       and (l0.article_fournisseur_id = p_article_fournisseur_id or (l0.article_fournisseur_id is null and l0.facture_id = any (v_choisies)))
  )
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'facture_id', f.facture_id, 'date_achat', f.date_ref, 'arrivee', i.cree_le, 'position', l."position",
                                      'quantite', l.quantite, 'montant_ht', l.montant_ht, 'unite', l.unite_normalisee))
    into v_plus
    from l join f on f.facture_id = l.facture_id join public.factures_identite i on i.id = f.facture_id
   where l.article_fournisseur_id is not null
      or exists (select 1 from public.v_lignes_prix_reference x where x.facture_id = l.facture_id and x.ligne_id = l.id and x.article_fournisseur_id = p_article_fournisseur_id);
  return v_achats || coalesce(v_plus, '[]'::jsonb);
end $$;

create or replace view public.v_td_prix_lignes WITH (security_invoker='true') AS
 WITH ponts AS MATERIALIZED (
         SELECT p0.article_source_id, p0.article_reference_id, p0.coefficient
           FROM public.v_td_prix_ponts p0
          WHERE p0.applique
        )
 SELECT l.id AS ligne_id,
    l.facture_id,
    vf.numero,
    vf.date_ref AS date_prix,
    vf.fournisseur_affiche AS fournisseur,
    COALESCE(fo.siren, f.fournisseur_siren) AS siren,
    e.id AS etablissement_id,
    e.nom_agence,
    e.ville,
    vf.chantier_id,
    vf.chantier,
    l.article_fournisseur_id,
    l.reference_fournisseur,
    l.designation,
    l.designation_normalisee,
    l.unite,
    l.unite_normalisee,
    l.quantite,
    l.montant_ht,
    (l.montant_ht / NULLIF(l.quantite, (0)::numeric)) AS prix_net,
    l.remise_pct,
    COALESCE(rv.article_reference_id, p.article_reference_id) AS article_reference_id,
    ar.nom AS libelle_reference,
    ar.unite_reference,
    COALESCE(rv.coefficient, p.coefficient) AS coefficient,
    ((l.montant_ht / NULLIF(l.quantite, (0)::numeric)) * COALESCE(rv.coefficient, p.coefficient)) AS prix_unite_reference,
    (COALESCE(rv.article_reference_id, p.article_reference_id) IS NOT NULL) AS rapproche,
        CASE
            WHEN (rv.article_fournisseur_id IS NOT NULL) THEN 'valide'::text
            WHEN (p.article_source_id IS NOT NULL) THEN 'automatique'::text
            ELSE NULL::text
        END AS origine_rapprochement
   FROM public.v_td_factures vf
     CROSS JOIN LATERAL ( SELECT i.fournisseur_siren, i.etablissement_id, i.fournisseur_id
            FROM public.factures_identite i WHERE i.id = vf.facture_id OFFSET 0) f
     CROSS JOIN LATERAL ( SELECT l0.id, l0.facture_id, l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation, l0.designation_normalisee, l0.unite, l0.unite_normalisee, l0.quantite, l0.montant_ht, l0.remise_pct FROM public.lignes_facture l0
            WHERE l0.facture_id = vf.facture_id AND l0.quantite > 0 AND l0.montant_ht > 0 OFFSET 0) l
     LEFT JOIN public.etablissements_fournisseur e0 ON e0.id = f.etablissement_id
     LEFT JOIN public.etablissements_fournisseur e ON e.id = COALESCE(e0.fusionne_dans, e0.id)
     LEFT JOIN public.fournisseurs fo ON fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id)
     LEFT JOIN LATERAL ( SELECT r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient FROM public.rapprochements_articles r0
            WHERE r0.article_fournisseur_id = l.article_fournisseur_id AND r0.valide_le IS NOT NULL OFFSET 0) rv ON true
     LEFT JOIN ponts p ON p.article_source_id = l.article_fournisseur_id AND rv.article_fournisseur_id IS NULL
     LEFT JOIN public.articles_reference ar ON ar.id = COALESCE(rv.article_reference_id, p.article_reference_id)
  WHERE vf.statut = 'acceptee' AND vf.type_document = 'facture' AND NOT vf.date_future;

create or replace view public.v_lignes_prix_reference with (security_invoker = true) as
with ponts as materialized (
  select p0.article_source_id, p0.article_reference_id, p0.coefficient
    from public.v_td_prix_ponts p0
   where p0.applique
), ref as materialized (
  select p.article_fournisseur_id, p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id,
         p.coefficient_decision, p.date_reference
    from public.v_prix_reference p
), lignes as (
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht
    from public.v_td_factures vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 offset 0) l
    left join public.fournisseurs fs on fs.siren = f.fournisseur_siren and l.article_fournisseur_id is null
    left join lateral (select a.id
                         from public.articles_fournisseur a
                        where a.fournisseur_id = fs.id
                          and ((public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is not null
                                and a.reference_normalisee = public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee))
                               or (public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is null and a.reference_normalisee is null
                                   and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee))
                        order by a.id
                        limit 1) ab on l.article_fournisseur_id is null
   where vf.type_document = 'facture' and vf.statut in ('a_valider', 'acceptee') and not vf.date_future
), chiffres as (
  select x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture, x.article_fournisseur_id,
         p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id, p.coefficient_decision,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.montant_ht / x.quantite * p.coefficient_decision else x.montant_ht / x.quantite end as prix_facture,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.quantite / p.coefficient_decision else x.quantite end as quantite_facturee
    from lignes x
    join ref p on p.article_fournisseur_id = x.article_fournisseur_id
    left join lateral (select r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient
                         from public.rapprochements_articles r0
                        where r0.article_fournisseur_id = x.article_fournisseur_id and r0.valide_le is not null offset 0) rv on true
    left join ponts po on po.article_source_id = x.article_fournisseur_id and rv.article_fournisseur_id is null
   where (x.statut_facture = 'a_valider'
          or x.date_facture > p.date_reference
          or (p.genre = 'accepte' and x.date_facture = p.date_reference
              and round(p.prix_reference, 6) = (select min(round(case when t.prix_unite_reference > 0 then t.prix_unite_reference else t.prix_net end, 6))
                                                  from public.v_td_prix_lignes t
                                                 where t.article_fournisseur_id = x.article_fournisseur_id and t.date_prix = x.date_facture)))
     and coalesce(rv.article_reference_id, po.article_reference_id) is not distinct from p.article_reference_id
     and coalesce(rv.coefficient, po.coefficient) is not distinct from p.coefficient_decision
)
select c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.article_fournisseur_id,
       af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
       case when c.article_reference_id is not null and c.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
            else af.unite end as unite_prix,
       c.decision_id, c.resultat_id, c.genre, c.prix_reference, c.fixe_le, c.fixe_par, c.date_fin,
       c.prix_facture, c.quantite_facturee,
       round(c.prix_facture - c.prix_reference, 4) as ecart_unitaire,
       round((c.prix_facture - c.prix_reference) * c.quantite_facturee, 2) as ecart_montant,
       round(100 * (c.prix_facture - c.prix_reference) / c.prix_reference, 2) as ecart_pct
  from chiffres c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = c.article_reference_id
 where round(c.prix_facture, 2) > round(c.prix_reference, 2);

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
                          and ((public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is not null
                                and a.reference_normalisee = public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee))
                               or (public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is null and a.reference_normalisee is null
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

create or replace view public.v_hausses_a_traiter with (security_invoker = true) as
select e.article_fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.reference as reference_fournisseur,
       af.designation, af.unite, e.date_premier, e.date_dernier, e.prix_premier, e.prix_dernier, e.variation_pct,
       e.article_reference_id, ar.nom as libelle_reference, ar.unite_reference, e.coefficient,
       e.decision_id, e.decision, e.prix_decision, e.date_prix_decision, e.decide_par, e.decide_le,
       p.achete_ht_12_mois, p.poids
  from public.v_hausses_etat e
  join public.v_td_articles_poids p on p.article_fournisseur_id = e.article_fournisseur_id
  join public.articles_fournisseur af on af.id = e.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = e.article_reference_id
 where e.a_traiter and p.poids = 'A';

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

create or replace view public.v_carnets_hausses_fournisseurs with (security_invoker = true) as
select a.fournisseur_id, c.date_depart,
       sum(c.total_euros) filter (where c.etat in ('calcule', 'premier_achat')) as total_euros,
       sum(c.depense_ht) filter (where c.etat in ('calcule', 'premier_achat')) as depense_ht,
       round(sum(c.pourcentage * c.depense_ht) filter (where c.pourcentage is not null and c.depense_ht is not null)
             / nullif(sum(c.depense_ht) filter (where c.pourcentage is not null and c.depense_ht is not null), 0), 2) as pourcentage,
       (count(*) filter (where c.etat in ('calcule', 'premier_achat')))::integer as nb_articles_calcules,
       (count(*) filter (where c.etat in ('un_seul_achat', 'aucun_achat', 'sans_prix', 'hors_unite')))::integer as nb_articles_sans_calcul
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null and c.sorte = 'annuel'
 group by a.fournisseur_id, c.date_depart;

create or replace view public.v_carnets_hausses_mois with (security_invoker = true) as
select a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date as mois,
       sum(l.montant) as total_euros, sum(l.quantite) as total_quantite, (count(*))::integer as nb_achats
  from public.carnets_hausses_lignes l
  join public.carnets_hausses c on c.id = l.carnet_id
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where l.archive_le is null and l.compte and c.archive_le is null and c.sorte = 'annuel' and c.etat in ('calcule', 'premier_achat')
 group by a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date;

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

-- Les droits de 137 sur carnets_achats_article : la porte seule.
revoke execute on function public.carnets_achats_article(uuid) from robot_reflets, indicateurs;
create or replace function public.ligne_est_un_prix(p_designation text) returns boolean language sql immutable as 'select true';
create or replace function public.hausses_a_verifier()
returns table (article_fournisseur_id uuid, date_avant date, date_dernier date, libelle_avant text, libelle_dernier text, facture_avant_id uuid, facture_dernier_id uuid)
language plpgsql stable
set search_path = public, pg_temp as $f$ begin return; end $f$;
