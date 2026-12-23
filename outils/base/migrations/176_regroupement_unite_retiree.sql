-- 176 : LE REGROUPEMENT SUIT AUSSI QUAND LA RELECTURE RETIRE UNE UNITÉ MAL LUE (suite de 150, A18 ; base seule : aucun écran, aucun changement du serveur).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, scripts/150-comptage.sql avant et après.
--
-- Le défaut : la première lecture avait inventé une unité (« QU », que le papier n'imprime pas) ; la relecture par le code corrige la référence ET retire l'unité, car la facture
--   n'en imprime pas. 150 exigeait la même unité : un regroupement validé par une personne restait sur l'ancien article, sans ligne (raison `unite_differente`).
-- La règle (condition 8 de 150, les sept autres ne changent pas) : A et B ont la même unité normalisée, OU BIEN le nouvel article n'a PAS d'unité et, sur chaque ligne appariée, la quantité
--   (plus grande que 0) et le montant HT sont les mêmes avant et après. La quantité compte alors la même chose : le coefficient reste juste.
--   Deux unités écrites et différentes, une quantité ou un montant changé, ou une unité AJOUTÉE par la relecture : rien ne bouge (`unite_differente`), comme avant.
--   Le journal du nouvel article dit l'unité retirée (`unite_retiree`).
--
-- Ce que fait ce fichier, et RIEN d'autre : il remplace la fonction regroupement_suit_reference(facture) de 150 (mêmes droits, même réponse).
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucun « security definer » ; un regroupement déjà laissé par 150 ne bouge pas à l'installation.
-- MIGRATION DEMANDÉE (refus clair sinon) : 150. Rejouable. Après un rejeu de 150 (ancienne règle) ou de 007 (droits) : rejouer 176.
-- Retour arrière : scripts/176-revenir.sql. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 176_regroupement_unite_retiree.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.regroupement_suit_reference_installee()') is null then
    raise exception '176 demande la migration 150 (le regroupement suit la référence corrigée)';
  end if;
end $$;

create or replace function public.regroupement_suit_reference(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_unite_avant text; v_unite_apres text;
        v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');
        v_statut public.statut_facture; v_p record; v_r public.rapprochements_articles_tous%rowtype; v_four uuid; v_interne uuid;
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
    with anciennes as (   -- les lignes archivées de la facture et leur ancien article (lien archivé)
      select l.position, l.designation_normalisee, l.quantite, l.montant_ht, a.article_fournisseur_id as article
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is not null
       where l.facture_id = p_facture_id and l.archive_le is not null),
    nouvelles as (        -- les lignes en cours de la facture et leur article (lien en cours)
      select l.position, l.designation_normalisee, l.quantite, l.montant_ht, a.article_fournisseur_id as article
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
       where l.facture_id = p_facture_id and l.archive_le is null),
    paires as (           -- 1, 2, 3 : même fournisseur, référence contenue, MÊME ligne ; SANS regarder les regroupements (4 compte tout le monde)
      select ao.id as ancien, an.id as nouveau, ao.fournisseur_id,
             -- 176 : la quantité et le montant sont-ils les mêmes avant et après, sur CHAQUE ligne appariée ? (une valeur vide, ou une quantité nulle ou négative : non)
             bool_and(coalesce(o.quantite > 0 and n.quantite = o.quantite and n.montant_ht = o.montant_ht, false)) as meme_compte
        from anciennes o
        join nouvelles n on n.article <> o.article
                        and (n.position = o.position or (n.designation_normalisee = o.designation_normalisee and n.montant_ht = o.montant_ht))
        join public.articles_fournisseur ao on ao.id = o.article
        join public.articles_fournisseur an on an.id = n.article
       where an.fournisseur_id = ao.fournisseur_id
         and ao.reference_normalisee is not null and an.reference_normalisee is not null
         and char_length(an.reference_normalisee) >= 6
         and ao.reference_normalisee <> an.reference_normalisee
         and strpos(ao.reference_normalisee, an.reference_normalisee) > 0
       group by ao.id, an.id, ao.fournisseur_id),
    comptees as (
      select p.ancien, p.nouveau, p.fournisseur_id, p.meme_compte,
             (select count(*) from paires p2 where p2.ancien = p.ancien)::int as nb_nouveaux,
             (select count(*) from paires p3 where p3.nouveau = p.nouveau)::int as nb_anciens
        from paires p)
    select c.* from comptees c
     -- 5 : APRÈS le comptage, seulement un ancien article qui a un regroupement en cours (sinon il n'y a rien à faire suivre, et rien n'est dit).
     where exists (select 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = c.ancien and r.archive_le is null)
     order by c.ancien, c.nouveau
  loop
    if v_p.nb_nouveaux <> 1 or v_p.nb_anciens <> 1 then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'plusieurs');
      continue;
    end if;
    -- Verrous, ordre de 029 et 031 : le catalogue du fournisseur (même verrou que relier_lignes_relues), l'article interne, puis les regroupements en cours des deux articles.
    perform pg_advisory_xact_lock(hashtextextended('articles:' || v_p.fournisseur_id::text, 0));
    select r.article_reference_id into v_interne from public.rapprochements_articles_tous r where r.article_fournisseur_id = v_p.ancien and r.archive_le is null;
    if not found then continue; end if;
    perform 1 from public.articles_reference x where x.id = v_interne for update;
    perform 1 from public.rapprochements_articles_tous r
     where r.archive_le is null and r.article_fournisseur_id in (v_p.ancien, v_p.nouveau)
     order by r.article_fournisseur_id for update;
    -- Relu sous verrou : le regroupement en cours de l'ancien article, toujours vers le même article interne.
    select r.* into v_r from public.rapprochements_articles_tous r where r.article_fournisseur_id = v_p.ancien and r.archive_le is null;
    if not found then continue; end if;
    if v_r.article_reference_id is distinct from v_interne then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'regroupement_change');
      continue;
    end if;
    -- 6 : l'ancien article n'a plus AUCUNE ligne (toutes factures confondues).
    if exists (select 1 from public.lignes_facture_articles a where a.article_fournisseur_id = v_p.ancien and a.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'ancien_a_des_lignes');
      continue;
    end if;
    -- 7 : jamais un choix d'une personne écrasé sur le nouvel article.
    if exists (select 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = v_p.nouveau and r.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'nouveau_deja_regroupe');
      continue;
    end if;
    if exists (select 1 from public.suggestions_refusees_tous s where s.article_fournisseur_id = v_p.nouveau and s.archive_le is null) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'refus_sur_nouveau');
      continue;
    end if;
    if exists (select 1 from public.articles_fournisseur a where a.id = v_p.nouveau and coalesce(a.nature_choisie, a.nature_proposee, 'article') <> 'article') then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'nouveau_pas_un_article');
      continue;
    end if;
    -- 8 : même unité, sinon le coefficient serait faux. 176 : ou bien la relecture a RETIRÉ l'unité (le nouvel article n'en a pas) sans changer ni la quantité ni le montant : la quantité
    -- compte alors la même chose qu'avant, le coefficient reste juste. Deux unités écrites et différentes : jamais.
    select coalesce(a.unite_normalisee, '') into v_unite_avant from public.articles_fournisseur a where a.id = v_p.ancien;
    select coalesce(a.unite_normalisee, '') into v_unite_apres from public.articles_fournisseur a where a.id = v_p.nouveau;
    if v_unite_avant is distinct from v_unite_apres and not (v_unite_apres = '' and v_p.meme_compte) then
      v_laisses := v_laisses || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'raison', 'unite_differente');
      continue;
    end if;
    -- Le déplacement : archiver (jamais effacer), puis poser le MÊME regroupement sur le nouvel article.
    update public.rapprochements_articles_tous set archive_le = now() where id = v_r.id;
    insert into public.rapprochements_articles_tous
      (article_fournisseur_id, article_reference_id, coefficient, valide_par, valide_le, suggere_par_ia, raison_ia, confiance_ia, passe_ia_id)
    values (v_p.nouveau, v_r.article_reference_id, v_r.coefficient, v_r.valide_par, v_r.valide_le, v_r.suggere_par_ia, v_r.raison_ia, v_r.confiance_ia, v_r.passe_ia_id);
    perform public.journaliser_modification('rapprochements_articles', v_p.ancien, 'archiver', v_qui, null, to_jsonb(v_r),
      jsonb_build_object('quoi', v_motif, 'facture_id', p_facture_id, 'vers_article', v_p.nouveau, 'article_reference_id', v_r.article_reference_id));
    perform public.journaliser_modification('rapprochements_articles', v_p.nouveau, 'modification', v_qui, null, null,
      jsonb_build_object('quoi', v_motif, 'facture_id', p_facture_id, 'depuis_article', v_p.ancien, 'article_reference_id', v_r.article_reference_id,
                         'coefficient', v_r.coefficient, 'valide_par', v_r.valide_par, 'valide_le', v_r.valide_le, 'suggere_par_ia', v_r.suggere_par_ia)
        || case when v_unite_avant is distinct from v_unite_apres then jsonb_build_object('unite_retiree', v_unite_avant) else '{}'::jsonb end);
    v_suivis := v_suivis || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'article_reference_id', v_r.article_reference_id);
  end loop;
  return jsonb_build_object('suivis', jsonb_array_length(v_suivis), 'regroupements', v_suivis, 'laisses', v_laisses);
end $$;
comment on function public.regroupement_suit_reference(uuid) is 'A18 (150, 176) : après une relecture qui corrige une référence mal lue, le regroupement en article interne de l''ancien article suit vers le nouveau, seulement si l''ancien n''a plus aucune ligne et si sa référence fausse contenait la référence imprimée ; même unité, ou unité retirée à quantité et montant égaux. Porte, voie routine.';

-- Droits (revoke puis grant, à chaque passage : 007 redonne tout)
revoke all on function public.regroupement_suit_reference(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.regroupement_suit_reference(uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
