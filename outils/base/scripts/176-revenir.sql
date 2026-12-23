-- 176 : RETOUR ARRIÈRE (pas une migration ; joué par le test 176). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Remet la fonction de 150 mot pour mot. Les regroupements déjà déplacés restent sur le nouvel article (l'ancien est archivé, le journal dit d'où il vient). À jouer AVANT 150-revenir.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
create or replace function public.regroupement_suit_reference(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');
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
      select l.position, l.designation_normalisee, l.montant_ht, a.article_fournisseur_id as article
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is not null
       where l.facture_id = p_facture_id and l.archive_le is not null),
    nouvelles as (        -- les lignes en cours de la facture et leur article (lien en cours)
      select l.position, l.designation_normalisee, l.montant_ht, a.article_fournisseur_id as article
        from public.lignes_facture_lues l
        join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
       where l.facture_id = p_facture_id and l.archive_le is null),
    paires as (           -- 1, 2, 3 : même fournisseur, référence contenue, MÊME ligne ; SANS regarder les regroupements (4 compte tout le monde)
      select distinct ao.id as ancien, an.id as nouveau, ao.fournisseur_id
        from anciennes o
        join nouvelles n on n.article <> o.article
                        and (n.position = o.position or (n.designation_normalisee = o.designation_normalisee and n.montant_ht = o.montant_ht))
        join public.articles_fournisseur ao on ao.id = o.article
        join public.articles_fournisseur an on an.id = n.article
       where an.fournisseur_id = ao.fournisseur_id
         and ao.reference_normalisee is not null and an.reference_normalisee is not null
         and char_length(an.reference_normalisee) >= 6
         and ao.reference_normalisee <> an.reference_normalisee
         and strpos(ao.reference_normalisee, an.reference_normalisee) > 0),
    comptees as (
      select p.ancien, p.nouveau, p.fournisseur_id,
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
    -- 8 : même unité, sinon le coefficient serait faux.
    if (select a.unite_normalisee from public.articles_fournisseur a where a.id = v_p.ancien)
       is distinct from (select a.unite_normalisee from public.articles_fournisseur a where a.id = v_p.nouveau) then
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
                         'coefficient', v_r.coefficient, 'valide_par', v_r.valide_par, 'valide_le', v_r.valide_le, 'suggere_par_ia', v_r.suggere_par_ia));
    v_suivis := v_suivis || jsonb_build_object('ancien', v_p.ancien, 'nouveau', v_p.nouveau, 'article_reference_id', v_r.article_reference_id);
  end loop;
  return jsonb_build_object('suivis', jsonb_array_length(v_suivis), 'regroupements', v_suivis, 'laisses', v_laisses);
end $$;
comment on function public.regroupement_suit_reference(uuid) is 'A18 (150) : après une relecture qui corrige une référence mal lue, le regroupement en article interne de l''ancien article suit vers le nouveau, seulement si l''ancien n''a plus aucune ligne et si sa référence fausse contenait la référence imprimée. Porte, voie routine.';
revoke all on function public.regroupement_suit_reference(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.regroupement_suit_reference(uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
