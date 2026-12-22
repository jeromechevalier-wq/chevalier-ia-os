-- 150 : LE REGROUPEMENT SUIT LA RÉFÉRENCE CORRIGÉE (A18, module Achats ; base seule : aucun écran). Décision du propriétaire du 22/12/2026 (9 h 45), mot pour mot dans l'esprit :
--   « Quand une relecture corrige une référence mal lue, le regroupement de l'ancien article en article interne suit tout seul vers le nouvel article, SEULEMENT si l'ancien article
--     n'a plus aucune ligne et si sa référence fausse contenait la référence imprimée. Sinon rien ne bouge tout seul. »
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (scripts/150-comptage.sql).
-- Le serveur marche SANS elle (il demande d'abord si la fonction est là ; sinon rien ne bouge, comme avant) : pas d'ordre entre installation et mise en ligne.
-- AJOUT SEUL À L'INSTALLATION : aucune ligne existante écrite, aucune table ni colonne neuve, aucune fonction « security definer », rien ne se lance à l'installation. Rejouable.
-- Absent chez les clients de la plateforme (pas de base de données).
--
-- Qui l'appelle : le serveur, APRÈS relier_lignes_relues (140), dans la MÊME transaction (porte, voie routine, au nom de la personne qui a lancé la relecture), et SEULEMENT pour une
-- facture relue par la règle de lecture d'un fournisseur qui l'a demandé (aujourd'hui : un seul fournisseur de visserie, `regroupementSuitReferenceCorrigee` dans son fichier de règles).
-- Le choix du fournisseur est fait par le serveur ; la base, elle, juge chaque déplacement et refuse tout cas douteux.
--
-- Ce que fait regroupement_suit_reference(facture) :
--   « Ancien article » = un article relié à une ligne ARCHIVÉE de cette facture (lien archivé : la relecture a remplacé la ligne).
--   « Nouvel article » = un article relié à une ligne EN COURS de cette facture.
--   Un ancien article A suit vers un nouvel article B, seulement si TOUT est vrai :
--     1. A et B sont du même fournisseur, tous deux avec une référence, différentes ;
--     2. la référence (normalisée) de A CONTIENT celle de B (la référence imprimée, relue par le code) ;
--     3. B est le SEUL nouvel article de la facture dont la référence est contenue dans celle de A, et A est le SEUL ancien article qui vise B (sinon : rien, raison `plusieurs`) ;
--     4. A n'a plus AUCUNE ligne (aucun lien d'article en cours, toutes factures confondues) (sinon : rien, raison `ancien_a_des_lignes`) ;
--     5. A a un regroupement en cours (validé ou suggéré) (sinon : il n'y a rien à faire, rien n'est dit) ;
--     6. B n'a AUCUN regroupement en cours (sinon : rien, raison `nouveau_deja_regroupe`) et aucun refus de suggestion en cours (sinon : rien, raison `refus_sur_nouveau`) :
--        jamais un choix d'une personne écrasé.
--   Le déplacement : le regroupement de A est ARCHIVÉ (jamais effacé) et le MÊME regroupement est posé sur B (même article interne, même coefficient, même « validé par / le »,
--   même trace de l'IA). Le nombre d'articles du groupe ne change pas. Deux lignes au journal (rapprochements_articles : « archiver » pour A, « modification » pour B), avec la facture,
--   les deux articles et le motif. Rend { suivis, regroupements: [{ ancien, nouveau, article_reference_id }], laisses: [{ ancien, nouveau, raison }] }. Idempotente : un second appel ne
--   déplace rien de plus (A n'a plus de regroupement).
-- Refus (errcode P0001, code dans « detail ») : appel_refuse (pas la porte voie routine), facture_introuvable. Facture rejetée : rien (raison facture_rejetee), pas d'erreur.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 002, 004, 005 et 140 (garde ci-dessous).
--   (2) Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 150 (ses « revoke » reprennent ce que 007 redonne).
--   (3) Retour arrière : scripts/150-revenir.sql (retire la fonction et le repère ; les regroupements déjà déplacés restent, avec leur trace au journal).
--   (4) Comptage avant / après : scripts/150-comptage.sql (lecture seule ; mêmes nombres avant et après, la migration n'écrit aucune ligne).
-- Prouvée par le test 150_regroupement_suit_reference.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_fournisseur') is null or to_regclass('public.rapprochements_articles_tous') is null or to_regclass('public.suggestions_refusees_tous') is null
     or to_regclass('public.lignes_facture_lues') is null or to_regclass('public.lignes_facture_articles') is null or to_regclass('public.factures_identite') is null
     or to_regprocedure('public.statut_de_facture(uuid)') is null or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.relier_lignes_relues(uuid)') is null then
    raise exception '150 demande les migrations 002, 004, 005 et 140';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. regroupement_suit_reference
create or replace function public.regroupement_suit_reference(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');
        v_statut public.statut_facture; v_p record; v_r public.rapprochements_articles_tous%rowtype; v_four uuid;
        v_suivis jsonb := '[]'::jsonb; v_laisses jsonb := '[]'::jsonb;
        v_motif constant text := 'regroupement suit la reference corrigee';
begin
  if not pg_has_role(current_user, 'porte', 'member') or current_user in ('robot_lecture', 'robot_reflets', 'robot_courrier', 'indicateurs')
     or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine' then
    raise exception 'Regroupement après relecture : seulement par la porte, voie routine' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  select i.fournisseur_id into v_four from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Regroupement après relecture : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    return jsonb_build_object('suivis', 0, 'regroupements', '[]'::jsonb, 'laisses', '[]'::jsonb, 'raison', 'facture_rejetee');
  end if;

  for v_p in
    with anciens as (
      select distinct a.article_fournisseur_id as id
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is not null
       where l.facture_id = p_facture_id and l.archive_le is not null),
    nouveaux as (
      select distinct a.article_fournisseur_id as id
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
       where l.facture_id = p_facture_id and l.archive_le is null),
    paires as (
      select ao.id as ancien, an.id as nouveau, ao.fournisseur_id
        from anciens o
        join public.articles_fournisseur ao on ao.id = o.id
        join nouveaux n on n.id <> o.id
        join public.articles_fournisseur an on an.id = n.id
       where an.fournisseur_id = ao.fournisseur_id
         and ao.reference_normalisee is not null and an.reference_normalisee is not null
         and ao.reference_normalisee <> an.reference_normalisee
         and strpos(ao.reference_normalisee, an.reference_normalisee) > 0
         -- 5 : seulement un ancien article qui a un regroupement en cours (sinon il n'y a rien à faire suivre, et rien n'est dit).
         and exists (select 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = ao.id and r.archive_le is null))
    select p.ancien, p.nouveau, p.fournisseur_id,
           (select count(*) from paires p2 where p2.ancien = p.ancien)::int as nb_nouveaux,
           (select count(*) from paires p3 where p3.nouveau = p.nouveau)::int as nb_anciens
      from paires p
     order by p.ancien, p.nouveau
  loop
    if v_p.nb_nouveaux <> 1 or v_p.nb_anciens <> 1 then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'plusieurs');
      continue;
    end if;
    -- Verrous : le catalogue du fournisseur (même verrou que relier_lignes_relues), puis les regroupements en cours des deux articles (ordre des identifiants).
    perform pg_advisory_xact_lock(hashtextextended('articles:' || v_p.fournisseur_id::text, 0));
    perform 1 from public.rapprochements_articles_tous r
     where r.archive_le is null and r.article_fournisseur_id in (v_p.ancien, v_p.nouveau)
     order by r.article_fournisseur_id for update;
    -- 4 : l'ancien article n'a plus AUCUNE ligne (toutes factures confondues).
    if exists (select 1 from public.lignes_facture_articles a where a.article_fournisseur_id = v_p.ancien and a.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'ancien_a_des_lignes');
      continue;
    end if;
    -- 6 : jamais un choix d'une personne écrasé sur le nouvel article.
    if exists (select 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = v_p.nouveau and r.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'nouveau_deja_regroupe');
      continue;
    end if;
    if exists (select 1 from public.suggestions_refusees_tous s where s.article_fournisseur_id = v_p.nouveau and s.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'refus_sur_nouveau');
      continue;
    end if;
    -- Relu sous verrou (5) : le regroupement en cours de l'ancien article.
    select r.* into v_r from public.rapprochements_articles_tous r where r.article_fournisseur_id = v_p.ancien and r.archive_le is null;
    if not found then continue; end if;
    -- Le déplacement : archiver (jamais effacer), puis poser le MÊME regroupement sur le nouvel article.
    update public.rapprochements_articles_tous set archive_le = now() where id = v_r.id;
    insert into public.rapprochements_articles_tous
      (article_fournisseur_id, article_reference_id, coefficient, valide_par, valide_le, suggere_par_ia, raison_ia, confiance_ia, passe_ia_id)
    values (v_p.nouveau, v_r.article_reference_id, v_r.coefficient, v_r.valide_par, v_r.valide_le, v_r.suggere_par_ia, v_r.raison_ia, v_r.confiance_ia, v_r.passe_ia_id);
    perform public.journaliser_modification('rapprochements_articles', v_p.ancien, 'archiver', v_qui, null, to_jsonb(v_r),
      jsonb_build_object('quoi', v_motif, 'facture_id', p_facture_id, 'vers_article', v_p.nouveau, 'article_reference_id', v_r.article_reference_id));
    perform public.journaliser_modification('rapprochements_articles', v_p.nouveau, 'modification', v_qui, null, null,
      jsonb_build_object('quoi', v_motif, 'facture_id', p_facture_id, 'depuis_article', v_p.ancien, 'article_reference_id', v_r.article_reference_id,
                         'coefficient', v_r.coefficient, 'valide_par', v_r.valide_par, 'valide_le', v_r.valide_le, 'suggere_par_ia', v_r.suggere_par_ia));
    v_suivis := v_suivis || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'article_reference_id', v_r.article_reference_id);
  end loop;
  return jsonb_build_object('suivis', jsonb_array_length(v_suivis), 'regroupements', v_suivis, 'laisses', v_laisses);
end $$;
comment on function public.regroupement_suit_reference(uuid) is 'A18 (150) : après une relecture qui corrige une référence mal lue, le regroupement en article interne de l''ancien article suit vers le nouveau, seulement si l''ancien n''a plus aucune ligne et si sa référence fausse contenait la référence imprimée. Porte, voie routine.';

-- ------------------------------------------------------------------ 2. Le repère
create or replace function public.regroupement_suit_reference_installee() returns boolean
language sql immutable as $$ select true $$;

-- ------------------------------------------------------------------ 3. Droits (revoke puis grant, à chaque passage : 007 redonne tout)
revoke all on function public.regroupement_suit_reference(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.regroupement_suit_reference(uuid) to porte;
revoke all on function public.regroupement_suit_reference_installee() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.regroupement_suit_reference_installee() to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
