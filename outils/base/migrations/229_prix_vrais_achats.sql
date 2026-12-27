-- 229 : SEULS LES VRAIS ACHATS DONNENT UN PRIX (26/12/2026). PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS 173 et 226 (avant ou après 230 à 235).
--
-- Règle 1 : une ligne dont le libellé COMMENCE par une éco-contribution, une annulation d'avoir, une erreur de tarif ou une régularisation n'est jamais un prix (ni prix, ni
--   quantité, ni date d'achat). La ligne reste sur sa facture, avec son montant et son article. La règle est à UN SEUL endroit : public.ligne_est_un_prix(designation).
--   Le début du libellé seulement : « … dont éco-contribution … », « … (régul. du … au …) », « régulateur … », « … rectifié … » restent des prix.
-- Règle 2 : une hausse dont les libellés du jour « avant » et du jour du dernier prix n'ont AUCUN mot en commun est « à vérifier » (vue v_hausses_a_verifier) :
--   elle sort des compteurs et des totaux. Une vue à part, pas une colonne de v_hausses_etat (le rejeu de 173 refuserait une vue avec une colonne de plus).
--
-- APRÈS 230 à 235 (vérifié le 27/12/2026) : s'installe après elles. Elle ne redéfinit aucun de leurs objets (v_negociations, bons_de_facture, v_bl_facture,
--   v_comptes_montants, v_courriels_envois, v_bl_liste, contacts d'agence) et aucune d'elles ne redéfinit les siens : les deux ordres donnent le même schéma. Aucune n'est exigée.
--   v_negociations (230) lit v_hausses_cartes, enveloppée ici : mêmes colonnes, et une hausse « à vérifier » n'y a plus de surcoût.
-- Reprise automatique, à la fin : les carnets (coût des hausses) des articles qui ont une ligne écartée sont refaits, espace par espace. Aucune facture, ligne ni décision modifiée.
-- PIÈGE DU REJEU : rejouer 045, 046, 047, 066, 137, 155, 161, 164, 165 ou 226 seule remet l'ancienne règle : REJOUER 229 (tout rejeu va jusqu'à la DERNIÈRE).
-- Retour arrière : scripts/229-revenir.sql. Rejouable. Application : compte propriétaire des tables, une transaction (lock_timeout=5s), sauvegarde avant, répétition à blanc.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_prix') is null or to_regclass('public.v_hausses_surcout_lignes') is null then
    raise exception '229 demande les migrations 047, 173 et 226';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La règle, à un seul endroit
-- Fonction SQL « immutable » SANS « set » : PostgreSQL la déplie dans les vues (aucun coût d'appel). Le premier motif est MOTIF_ECO (functions/src/base/lecture-factures/
-- eco-contribution.js), recopié à l'identique (test tests/base-prix-vrais-achats.test.js). Les trois autres se lisent sur le libellé SANS accents.
create or replace function public.ligne_est_un_prix(p_designation text) returns boolean
language sql immutable as $f$
  select coalesce(p_designation !~* '^\s*(?:(?:e\u0301?|[éÉ\uFFFD])co(?:\s|-)*(?:contributions?|participations?|taxes?|part\.?)|d(?:eee|3e)|taxe\s+activit(?:e\u0301?|[éÉ\uFFFD])\s+polluante\s+(?:e\u0301?|[éÉ\uFFFD])co)(?![0-9A-Za-zÀ-ÿ])', true)
     and coalesce(regexp_replace(normalize(p_designation, NFD), '[\u0300-\u036f]', '', 'g')
                  !~* '^\s*(annul(e|ation)|erreur\s+((de|sur)\s+)?(tarifs?|prix|facturation)(?![a-z0-9])|regularisation|regul\.)', true)
$f$;
comment on function public.ligne_est_un_prix(text) is 'Une ligne de facture donne-t-elle un prix d''achat ? Non si son libellé commence par une éco-contribution, une annulation, une erreur de tarif ou une régularisation.';
-- Droits : ceux qui lisent les prix, personne d'autre (les robots du courrier et de la lecture n'ont que leur socle, tests 55 et 60).
revoke all on function public.ligne_est_un_prix(text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.ligne_est_un_prix(text) to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. Tous les lecteurs de prix (textes de 045, 137, 164, 155 et 066, avec la seule condition « 229 »)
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
            WHERE l0.facture_id = vf.facture_id AND l0.quantite > 0 AND l0.montant_ht > 0 AND public.ligne_est_un_prix(l0.designation) OFFSET 0   -- 229
           ) l
     LEFT JOIN public.etablissements_fournisseur e0 ON e0.id = f.etablissement_id
     LEFT JOIN public.etablissements_fournisseur e ON e.id = COALESCE(e0.fusionne_dans, e0.id)
     LEFT JOIN public.fournisseurs fo ON fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id)
     LEFT JOIN LATERAL ( SELECT r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient FROM public.rapprochements_articles r0
            WHERE r0.article_fournisseur_id = l.article_fournisseur_id AND r0.valide_le IS NOT NULL OFFSET 0) rv ON true
     LEFT JOIN ponts p ON p.article_source_id = l.article_fournisseur_id AND rv.article_fournisseur_id IS NULL
     LEFT JOIN public.articles_reference ar ON ar.id = COALESCE(rv.article_reference_id, p.article_reference_id)
  WHERE vf.statut = 'acceptee' AND vf.type_document = 'facture' AND NOT vf.date_future;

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
       and public.ligne_est_un_prix(l0.designation)                                       -- 229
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
     where l0.facture_id = any (v_factures) and l0.quantite > 0 and l0.montant_ht > 0 and public.ligne_est_un_prix(l0.designation)   -- 229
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
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 and public.ligne_est_un_prix(l0.designation) offset 0) l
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
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 and public.ligne_est_un_prix(l0.designation) offset 0) l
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

-- ------------------------------------------------------------------ 3. « À vérifier »
-- Les mots d'un libellé : lettres seulement, 3 lettres ou plus, sans les unités ni les petits mots, ramenés à leurs 4 premières lettres.
create or replace function public.libelle_mots(p_libelle text) returns text[]
language sql immutable
set search_path = public, pg_temp as $f$
  select coalesce(array_agg(distinct left(m, 4)), '{}')
    from regexp_split_to_table(lower(regexp_replace(normalize(coalesce(p_libelle, ''), NFD), '[\u0300-\u036f]', '', 'g')), '[^a-z]+') as m
   where length(m) >= 3
     and m <> all (array['des', 'les', 'aux', 'une', 'par', 'pour', 'sur', 'avec', 'sans', 'dans', 'son', 'ses', 'est', 'pas', 'que', 'qui', 'ces', 'cet', 'cette',
                         'metre', 'metres', 'mtr', 'litre', 'litres', 'lot', 'lots', 'pce', 'pces', 'pcs', 'piece', 'pieces', 'boite', 'boites', 'bte', 'sac', 'sacs',
                         'rouleau', 'rouleaux', 'paquet', 'paquets', 'jour', 'jours', 'heure', 'heures', 'mois', 'semaine', 'semaines', 'unite', 'unites',
                         'forfait', 'ref', 'ttc', 'eur', 'euro', 'euros', 'mmm'])
$f$;
comment on function public.libelle_mots(text) is 'Les mots qui disent de quoi parle un libellé (4 premières lettres, sans chiffres, unités ni petits mots).';

-- Les libellés des deux jours comparés d'UN article (achats comptés de carnets_achats_article). Rend une ligne seulement s'ils n'ont AUCUN mot en commun.
create or replace function public.hausse_libelles_sans_rapport(p_article_fournisseur_id uuid, p_date_avant date, p_date_dernier date)
returns table (libelle_avant text, libelle_dernier text, facture_avant_id uuid, facture_dernier_id uuid)
language sql stable
set search_path = public, pg_temp as $f$
  with a as materialized (
    select x.ligne_id, x.facture_id, x.date_achat, x.arrivee
      from jsonb_to_recordset(public.carnets_achats_article(p_article_fournisseur_id)) x(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz)
  ), jours as (
    -- Le jour « avant » : le dernier jour d'achat à cette date ou avant (un prix négocié peut être daté d'un jour sans achat).
    select (select max(a.date_achat) from a where a.date_achat <= p_date_avant) as avant
  ), t as materialized (
    select a.date_achat = p_date_dernier as dernier, a.facture_id, a.arrivee, coalesce(l.designation, '') as designation
      from a join jours j on a.date_achat in (j.avant, p_date_dernier)
      join public.lignes_facture l on l.id = a.ligne_id and l.facture_id = a.facture_id
     where j.avant < p_date_dernier
  ), c as (
    select t.dernier, string_agg(t.designation, ' ') as tout, (array_agg(t.designation order by t.arrivee desc))[1] as libelle,
           (array_agg(t.facture_id order by t.arrivee desc))[1] as facture_id
      from t group by t.dernier
  )
  select v.libelle, d.libelle, v.facture_id, d.facture_id
    from c v join c d on d.dernier and not v.dernier
   where cardinality(public.libelle_mots(v.tout)) > 0 and cardinality(public.libelle_mots(d.tout)) > 0
     and not (public.libelle_mots(v.tout) && public.libelle_mots(d.tout))
$f$;

-- Les hausses (la règle de v_hausses_etat et v_hausses_passage, 173 : UNE seule lecture de v_hausses_prix) dont les libellés n'ont aucun rapport.
-- La lecture passe par une fonction : la vue ne DÉPEND pas de v_hausses_prix ni de v_prix_reference, que les retours arrière plus anciens (173, 132…) retirent ; sans elles, rien n'est à vérifier.
-- VITESSE (27/12/2026), mêmes résultats :
--   1. D'abord les seuls articles qui PEUVENT être à vérifier : deux de leurs libellés n'ont aucun mot en commun (les mots d'un jour sont la réunion des mots de ses
--      libellés : sans une telle paire, aucun couple de jours n'est sans rapport). Aucun : ni hausse ni carnet n'est calculé. Sinon le détail, pour eux seuls.
--   2. Calculé UNE fois par lecture : une lecture (v_negociations) traverse plusieurs vues qui demandent chacune la liste. Elle est gardée le temps de la transaction,
--      et seulement tant que celle-ci N'A RIEN ÉCRIT (pas de numéro de transaction) : sans écriture à soi, le même instantané montre les mêmes données. La clé dit
--      l'instantané, le rôle, l'espace, la personne et le jour. Après une écriture, tout est recalculé à chaque fois.
create or replace function public.hausses_a_verifier()
returns table (article_fournisseur_id uuid, date_avant date, date_dernier date, libelle_avant text, libelle_dernier text, facture_avant_id uuid, facture_dernier_id uuid)
language plpgsql stable
set search_path = public, pg_temp as $f$
#variable_conflict use_column
declare v_cle text; v_memo text; v_liste jsonb; v_possibles uuid[];
begin
  if to_regclass('public.v_hausses_prix') is null or to_regclass('public.v_prix_reference') is null then return; end if;
  if pg_current_xact_id_if_assigned() is null then
    v_cle := concat_ws('|', pg_current_snapshot(), current_user, public.espace_courant(), current_setting('app.utilisateur', true), (now() at time zone 'Europe/Paris')::date);
    v_memo := current_setting('app.hausses_a_verifier', true);
    if v_memo <> '' then
      if v_memo::jsonb ->> 'cle' = v_cle then v_liste := v_memo::jsonb -> 'liste'; end if;
    end if;
  end if;
  if v_liste is null then
    with libelles as materialized (
      select distinct l.article_fournisseur_id as article, l.designation from public.lignes_facture l where l.article_fournisseur_id is not null and l.designation is not null
    ), mots as materialized (
      select l.article, public.libelle_mots(l.designation) as mots from libelles l
       where l.article in (select p.article from libelles p group by p.article having count(*) > 1)
    )
    select coalesce(array_agg(distinct x.article), '{}') into v_possibles
      from mots x join mots y on y.article = x.article and not (x.mots && y.mots)
     where cardinality(x.mots) > 0 and cardinality(y.mots) > 0;
    v_liste := '[]';
    if cardinality(v_possibles) > 0 then
      select coalesce(jsonb_agg(jsonb_build_object('article_fournisseur_id', h.article_fournisseur_id, 'date_avant', h.date_avant, 'date_dernier', h.date_dernier,
               'libelle_avant', x.libelle_avant, 'libelle_dernier', x.libelle_dernier, 'facture_avant_id', x.facture_avant_id, 'facture_dernier_id', x.facture_dernier_id)), '[]')
        into v_liste
        from (select p0.article_fournisseur_id, p0.date_dernier, case when n.depasse then n.date_reference else p0.date_prix_janvier end as date_avant
                from public.v_hausses_prix p0
                left join lateral (select r.date_reference,
                                          p0.date_dernier > r.date_reference and case when r.genre = 'negocie' then round(p0.prix_dernier, 2) > round(r.prix_reference, 2)
                                                                                      else round(p0.prix_dernier, 6) > round(r.prix_reference, 6) end as depasse
                                     from public.v_prix_reference r
                                    where r.article_fournisseur_id = p0.article_fournisseur_id
                                      and r.article_reference_id is not distinct from p0.article_reference_id and r.coefficient_decision is not distinct from p0.coefficient) n on true
               where p0.article_fournisseur_id = any (v_possibles) and (p0.hausse_janvier or coalesce(n.depasse, false))
              offset 0) h
       cross join lateral public.hausse_libelles_sans_rapport(h.article_fournisseur_id, h.date_avant, h.date_dernier) x;
    end if;
    if v_cle is not null then perform set_config('app.hausses_a_verifier', jsonb_build_object('cle', v_cle, 'liste', v_liste)::text, true); end if;
  end if;
  return query
  select r.article_fournisseur_id, r.date_avant, r.date_dernier, r.libelle_avant, r.libelle_dernier, r.facture_avant_id, r.facture_dernier_id
    from jsonb_to_recordset(v_liste) r(article_fournisseur_id uuid, date_avant date, date_dernier date, libelle_avant text, libelle_dernier text, facture_avant_id uuid, facture_dernier_id uuid);
end $f$;
create or replace view public.v_hausses_a_verifier with (security_invoker = true) as
select article_fournisseur_id, date_avant, date_dernier, libelle_avant, libelle_dernier, facture_avant_id, facture_dernier_id from public.hausses_a_verifier();
comment on view public.v_hausses_a_verifier is 'Les hausses à vérifier : les libellés du jour d''avant et du dernier jour n''ont aucun mot en commun. Elles sortent des compteurs et des totaux.';

-- ------------------------------------------------------------------ 4. Hors des compteurs et des totaux
-- Le compteur « Prix en hausse » (043), texte d'avant avec la seule condition « 229 ».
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
 where e.a_traiter and p.poids = 'A'
   and e.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x));   -- 229

-- Les surcoûts (cartes, 226 ; détail et totaux, 047 et 226) : la définition en place est ENVELOPPÉE, sans la recopier. « <> all (array(...)) » : la liste est lue UNE fois.
-- Rejouer 229 seule ne l'enveloppe pas deux fois ; un rejeu de 226 remet la définition nue, puis 229 l'enveloppe à nouveau.
do $vue$
declare d text;
begin
  d := rtrim(btrim(pg_get_viewdef('public.v_hausses_surcout_lignes'::regclass)), ';');
  if position('v_hausses_a_verifier' in d) = 0 then
    execute 'create or replace view public.v_hausses_surcout_lignes with (security_invoker = true) as select q.* from (' || d
      || ') q where q.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x))';
  end if;
  d := rtrim(btrim(pg_get_viewdef('public.v_hausses_cartes'::regclass)), ';');
  if position('v_hausses_a_verifier' in d) = 0 then
    execute 'create or replace view public.v_hausses_cartes with (security_invoker = true) as select q.article_fournisseur_id, q.periode_mois, q.article_reference_id, q.prix_dernier, q.date_dernier, '
      || 'q.quantite_periode, q.montant_periode, q.nb_achats_periode, q.article_moins_cher_id, q.fournisseur_moins_cher_id, q.fournisseur_moins_cher, q.prix_moins_cher, q.date_moins_cher, q.ecart_moins_cher_pct, '
      || 'case when q.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x)) then q.surcout_an end as surcout_an from (' || d || ') q';
  end if;
  d := rtrim(btrim(pg_get_viewdef('public.v_carnets_hausses'::regclass)), ';');
  if position('v_hausses_a_verifier' in d) = 0 then
    execute 'create or replace view public.v_carnets_hausses with (security_invoker = true) as select q.* from (' || d
      || ') q where q.sorte <> ''annuel'' or q.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x))';
  end if;
end $vue$;

-- Le coût des hausses, totaux par fournisseur et par mois (textes de 137 ; article par article : enveloppé ci-dessus).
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
   and c.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x))   -- 229
 group by a.fournisseur_id, c.date_depart;
create or replace view public.v_carnets_hausses_mois with (security_invoker = true) as
select a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date as mois,
       sum(l.montant) as total_euros, sum(l.quantite) as total_quantite, (count(*))::integer as nb_achats
  from public.carnets_hausses_lignes l
  join public.carnets_hausses c on c.id = l.carnet_id
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where l.archive_le is null and l.compte and c.archive_le is null and c.sorte = 'annuel' and c.etat in ('calcule', 'premier_achat')
   and c.article_fournisseur_id <> all (array(select x.article_fournisseur_id from public.v_hausses_a_verifier x))   -- 229
 group by a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date;

revoke all on public.v_hausses_a_verifier from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_hausses_a_verifier to porte, robot_reflets, indicateurs;
revoke all on function public.libelle_mots(text), public.hausse_libelles_sans_rapport(uuid, date, date) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.libelle_mots(text), public.hausse_libelles_sans_rapport(uuid, date, date), public.hausses_a_verifier() to porte, robot_reflets, indicateurs;
grant execute on function public.carnets_achats_article(uuid) to porte, robot_reflets, indicateurs;

select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();

-- ------------------------------------------------------------------ 5. Reprise : les carnets des articles qui ont une ligne écartée (quelques articles seulement)
do $reprise$
declare v_e text; v_a uuid; v_n integer := 0; v_espace_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.utilisateur', 'migration', true);
    for v_a in select distinct l.article_fournisseur_id from public.lignes_facture l
                 join public.articles_fournisseur a on a.id = l.article_fournisseur_id and a.espace_id = v_e
                where l.quantite > 0 and l.montant_ht > 0 and not public.ligne_est_un_prix(l.designation)
                order by 1 loop
      if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
    end loop;
  end loop;
  perform set_config('app.espace_id', v_espace_avant, true);
  raise notice '229 reprise : % article(s) aux carnets refaits', v_n;
end $reprise$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
