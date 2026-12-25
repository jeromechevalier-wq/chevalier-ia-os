-- 108 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord de Jérôme et une sauvegarde avant. Rejouable, et sans effet si 108 n'est pas installée (tout est en « if exists »).
-- Il retire EXACTEMENT ce que 108 ajoute, sauf la table : (1) les sept déclencheurs D1 à D7 et leurs trois fonctions ; (2) les fonctions de rangement
-- (ranger_repartition_facture, ranger_repartitions) ; (3) la vue de contrôle v_affectations_reparties_ecarts (elle dépend de v_affectation_lignes et de
-- v_factures_affectees : sans cela, 103-revenir.sql ne pourrait plus retirer ses vues) ; (4) le repère repartition_rangee() (le serveur et les retours arrière
-- voient alors « 108 pas installée ») ; (5) chaque droit que 108 a donné à la lecture IA (robot_lecture) et les droits des rôles sur la table ; (6) il remet
-- v_factures_destinations et v_depense_article_chantier dans leur texte de 103, MOT POUR MOT (recopié de migrations/103_chiffres_par_parts.sql ; le test AF3a.7
-- compare les définitions).
-- La table affectations_reparties et ses rangées RESTENT (rien n'est effacé), avec son cadenas (fonction affectations_reparties_garde et son déclencheur) qui la
-- protège : sans les déclencheurs, le rangé vieillit ; rejouer migrations/108_repartition_rangee.sql le répare (remplissage initial).
-- Les chiffres reviennent au calcul de 103 (v_affectation_lignes lue à chaque lecture) : mêmes résultats, plus lents.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, EN UNE TRANSACTION :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/108-revenir.sql
--   commit;
-- Joué d'abord par scripts/103-revenir.sql et scripts/100-revenir.sql quand 108 est installée (repère repartition_rangee()).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

drop trigger if exists zz_repartition_d1_ajout on public.affectations_achats;
drop trigger if exists zz_repartition_d2_modification on public.factures_identite;
drop trigger if exists zz_repartition_d3_ajout on public.lignes_facture_lues;
drop trigger if exists zz_repartition_d3_modification on public.lignes_facture_lues;
drop trigger if exists zz_repartition_d4_ajout on public.lignes_facture_corrigees;
drop trigger if exists zz_repartition_d4_modification on public.lignes_facture_corrigees;
drop trigger if exists zz_repartition_d5_ajout on public.factures_scans;
drop trigger if exists zz_repartition_d6_ajout on public.factures_decisions;
drop trigger if exists zz_repartition_d7_ajout on public.factures_corrections;
-- 206 (s'il est installé) : son déclencheur utilise la même fonction ; après un retour à 108, rejouer 206.
do $$ begin
  if to_regclass('public.achats_suppressions') is not null then drop trigger if exists zz_repartition_d8_ajout on public.achats_suppressions; end if;
end $$;
drop function if exists public.repartition_apres_ajout();
drop function if exists public.repartition_apres_modification();
drop function if exists public.repartition_apres_identite();
drop function if exists public.ranger_repartitions();
drop function if exists public.ranger_repartition_facture(uuid);
drop view if exists public.v_affectations_reparties_ecarts;
drop function if exists public.repartition_rangee();

-- Les deux vues de chiffres : le texte de 103, mot pour mot (seulement si 103 est là : sinon il n'y a rien à remettre).
do $$ begin
  if to_regclass('public.v_factures_affectees') is null or to_regclass('public.v_affectation_lignes') is null then
    raise notice '108-revenir : 103 n''est pas installée, les vues de chiffres ne sont pas touchées.';
  end if;
end $$;
select (to_regclass('public.v_factures_affectees') is not null and to_regclass('public.v_affectation_lignes') is not null) as revenir_108_vues \gset
\if :revenir_108_vues
create or replace view public.v_factures_destinations with (security_invoker = true) as
select i.id as facture_id,
       (case when i.chantier_id is null then 'a_choisir' else 'chantier' end)::text as ou,
       i.chantier_id,
       null::numeric as part_montant_ht,
       true as entiere,
       1::integer as nb_destinations
  from public.factures_identite i
 where not exists (select 1 from public.v_factures_affectees m where m.facture_id = i.id)
union all
select g.facture_id,
       g.ou::text,
       g.chantier_id,
       g.montant::numeric,
       false,
       n.nb::integer
  from (select v.facture_id, v.ou, v.chantier_id, sum(v.part_montant_ht) as montant
          from public.v_affectation_lignes v
         where v.facture_id in (select m.facture_id from public.v_factures_affectees m)
         group by v.facture_id, v.ou, v.chantier_id) g
  join (select e.facture_id, count(*) as nb
          from (select distinct v.facture_id, v.ou, v.chantier_id
                  from public.v_affectation_lignes v
                 where v.facture_id in (select m.facture_id from public.v_factures_affectees m)) e
         group by e.facture_id) n on n.facture_id = g.facture_id;
comment on view public.v_factures_destinations is 'Où va chaque facture : une rangée par endroit (chantier, stock, aucun, a_choisir). entiere = vrai : toute la facture sur le chantier de la fiche, au montant de la vue qui compte (l''ancien calcul) ; sinon part_montant_ht = la somme de ses parts (v_affectation_lignes), au signe de l''en-tête.';

create or replace view public.v_depense_article_chantier WITH (security_invoker='true') AS
 SELECT x.chantier_id,  -- 103
    c.nom AS chantier,
    ar.id AS article_reference_id,
    ar.nom AS article_reference,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END AS article_fournisseur_id,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END AS designation_fournisseur,
    count(DISTINCT x.ligne_id) AS nb_lignes,  -- 103 : une ligne partagée sur deux chantiers compte une fois dans chacun (sans partage : count(*))
    sum(
        CASE
            WHEN (x.type_document = 'avoir'::text) THEN ((- x.montant_ht) * x.signe_lignes)  -- 103 : bras 1, COALESCE(NULLIF(sign(f.lignes_somme_ht), 0), 1) ; bras 2, 1
            ELSE x.montant_ht
        END) AS depense_ht,
    sum(
        CASE
            WHEN (ar.id IS NULL) THEN NULL::numeric
            WHEN (x.type_document = 'avoir'::text) THEN ((- (x.quantite / r.coefficient)) * x.signe_quantite)  -- 103 : quantité de la part (bras 2)
            ELSE (x.quantite / r.coefficient)
        END) AS quantite_unite_reference
   FROM ((((( SELECT f.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, l.montant_ht, l.quantite, f.type_document,  -- 103 : bras 1, l'ancien calcul
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM (public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
              WHERE (NOT (EXISTS ( SELECT 1 FROM public.v_factures_affectees m WHERE (m.facture_id = f.id))))
            UNION ALL
             SELECT p.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, p.part_montant_ht, p.part_quantite, f.type_document,  -- 103 : bras 2, une rangée par part
                (1)::numeric AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM ((public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
                 JOIN public.v_affectation_lignes p ON (((p.facture_id = f.id) AND (p.rangee = 'ligne'::text) AND (p.ligne_id = l.id))))
              WHERE (EXISTS ( SELECT 1 FROM public.v_factures_affectees m WHERE (m.facture_id = f.id)))) x
     LEFT JOIN public.chantiers c ON ((c.id = x.chantier_id)))  -- 103
     LEFT JOIN public.articles_fournisseur af ON ((af.id = x.article_fournisseur_id)))  -- 103
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
  GROUP BY x.chantier_id, c.nom, ar.id, ar.nom,  -- 103
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END;
\endif

-- Les droits que 108 a donnés : la lecture IA (robot_lecture) et les rôles sur la table (la table reste, lisible par le propriétaire seul).
do $$ begin
  if to_regclass('public.affectations_reparties') is not null then
    execute 'revoke all on public.affectations_reparties from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  end if;
  if to_regclass('public.v_factures_affectees') is not null then
    execute 'revoke select on public.v_factures_affectees from robot_lecture';
  end if;
  if to_regclass('public.v_affectation_lignes') is not null then
    execute 'revoke select on public.v_affectation_lignes from robot_lecture';
  end if;
  execute 'revoke select on public.factures from robot_lecture';
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
