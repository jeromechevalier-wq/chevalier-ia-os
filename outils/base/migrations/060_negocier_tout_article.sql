-- 060 : « À NÉGOCIER » SUR TOUT ARTICLE (décision ferme de Jérôme du 06/12/2026 : le bouton est proposé sur tout article, hausse, baisse ou prix stable ; ce n'est pas au
-- logiciel de décider quand il s'affiche ; l'outil avertit, il ne bloque pas). PLAN : pas encore appliquée. À installer APRÈS 059 (ou après la dernière migration en place),
-- avec l'accord de Jérôme (base de production) et une sauvegarde avant. Aucune table, aucune vue, aucune colonne, aucun droit ne change ; aucune ligne n'est réécrite.
--
-- Ce que fait ce fichier : UNE seule fonction est refaite, `decider_hausse(uuid, text, date, numeric, text, uuid)` (même signature, même corps que 052, mot pour mot) avec
-- UNE seule condition qui change, la lecture de v_hausses_etat (qui a une ligne dès qu'un article a au moins un achat sur la période) :
--   avant (052) : pas de ligne OU pas en hausse                       -> refus `pas_en_hausse`, pour toute décision ;
--   après (060) : pas de ligne                                        -> refus `aucun_achat` (nouveau : aucun achat sur la période, donc aucun prix à négocier) ;
--                 ligne mais pas en hausse ET décision autre que « a_negocier » -> refus `pas_en_hausse` (« Acceptée » et « Changer de fournisseur » restent réservées aux hausses) ;
--                 « a_negocier » sur un article acheté, en hausse ou non -> acceptée.
-- GARDÉ à l'identique : l'identité (qui), la décision connue, le verrou par article, « article_introuvable », le garde « prix vu = prix de la base » (`prix_change`, tolérance
-- 0,0001, date comprise), le double clic (même décision rendue), l'archivage de la décision d'avant, le prix de référence d'avant gardé (052), le journal.
-- Effet sur les vues : une décision « a_negocier » sur un article qui n'est pas en hausse n'est jamais « à traiter » (v_hausses_etat ne le dit que pour une hausse) ; elle apparaît dans
-- v_negociations / v_discussions comme les autres ; son « en jeu sur un an » vient du moins cher du groupe (v_hausses_cartes), vide sinon.
-- Les droits de la fonction sont ceux de 052 (create or replace les garde : la porte seule) ; rejouée, la migration ne change rien (create or replace).
-- Prouvée par le test 62_negocier_tout_article.sql. Retour arrière : scripts/060-revenir.sql (remet le texte de 052, mot pour mot).
-- Ordre des retours arrière : 060-revenir d'abord, puis 053-revenir, 052-revenir, etc.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null or to_regprocedure('public.porteur_reference(uuid)') is null then
    raise exception '060 demande la migration 052 (decider_hausse, porteur_reference)';
  end if;
end $$;

create or replace function public.decider_hausse(p_article_fournisseur_id uuid, p_decision text, p_date_prix_vu date, p_prix_vu numeric,
                                                 p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_e record; v_d public.decisions_hausses%rowtype; v_p public.decisions_hausses%rowtype; v_trouve boolean; v_id uuid; v_garde uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Décision sur une hausse : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_decision is null or not (p_decision = any (public.liste_decisions_hausse())) then
    raise exception 'Décision inconnue (Acceptée, À négocier ou Changer de fournisseur)' using errcode = 'P0001', detail = 'decision_inconnue';
  end if;
  -- Deux décisions du même article passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || p_article_fournisseur_id::text, 0));
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  select e.* into v_e from public.v_hausses_etat e where e.article_fournisseur_id = p_article_fournisseur_id;
  -- 060 : « À négocier » se décide sur TOUT article acheté sur la période (hausse, baisse ou prix stable) ; « Acceptée » et « Changer de fournisseur » restent réservées aux hausses.
  if not found then
    raise exception 'Aucun achat de cet article sur la période' using errcode = 'P0001', detail = 'aucun_achat';
  end if;
  if not v_e.en_hausse and p_decision <> 'a_negocier' then
    raise exception 'Ce prix n''est plus en hausse sur 12 mois' using errcode = 'P0001', detail = 'pas_en_hausse';
  end if;
  if p_date_prix_vu is distinct from v_e.date_dernier or p_prix_vu is null
     or abs(round(v_e.prix_dernier, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null
   for update;
  v_trouve := found;
  if v_trouve and v_d.decision = p_decision and not v_e.a_traiter then
    return v_d.id;   -- double clic : rien d'écrit
  end if;
  -- 052 : « À négocier » garde le prix de référence d'avant (le porteur de la décision en cours), si les unités se comparent (même référence, même coefficient).
  v_garde := null;
  if p_decision = 'a_negocier' and v_trouve then
    select p.* into v_p from public.decisions_hausses p where p.id = public.porteur_reference(v_d.id);
    if found and v_p.article_reference_id is not distinct from v_e.article_reference_id and v_p.coefficient_decision is not distinct from v_e.coefficient then
      v_garde := v_p.id;
    end if;
  end if;
  if v_trouve then
    perform set_config('app.archivage_hausse', v_d.id::text, true);
    update public.decisions_hausses set archive_le = now() where id = v_d.id;
    perform set_config('app.archivage_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'nouvelle décision'));
  end if;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id, reference_gardee_decision_id)
  values (p_article_fournisseur_id, p_decision, v_e.prix_dernier, v_e.date_dernier, v_e.article_reference_id, v_e.coefficient,
          btrim(p_qui), p_qui_id, case when v_trouve then v_d.id end, v_garde)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', p_article_fournisseur_id, 'decision', p_decision, 'prix_decision', v_e.prix_dernier,
                       'date_prix_decision', v_e.date_dernier, 'variation_pct', v_e.variation_pct, 'remplace_id', case when v_trouve then v_d.id end));
  return v_id;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
