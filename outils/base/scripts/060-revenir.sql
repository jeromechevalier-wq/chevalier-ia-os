-- 060 : RETOUR ARRIÈRE. Remet `decider_hausse` À L'IDENTIQUE du texte de 052 (mot pour mot) : « À négocier » redevient refusé (`pas_en_hausse`) sur un article qui n'est pas en hausse.
-- Ce n'est PAS une migration (le test 62 le joue sur une base jetable). N'écrit et n'efface AUCUNE ligne : les décisions « À négocier » déjà prises sur des articles qui n'étaient pas
-- en hausse restent dans la table (et dans le journal) ; elles se lisent toujours dans les négociations. Seul le bouton, côté base, redevient refusé pour les nouveaux articles.
-- Les droits ne bougent pas (create or replace les garde). Rejouable (sans 060, il remet le même texte : sans effet).
-- ORDRE : CE fichier d'abord, puis 053-revenir, 052-revenir (qui remet 043), etc.
-- Utilisation : compte propriétaire des fonctions, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/060-revenir.sql
--   commit;

select (to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null or to_regprocedure('public.porteur_reference(uuid)') is null) as revenir_060_sans_052 \gset
\if :revenir_060_sans_052
do $$ begin raise exception '060-revenir : la migration 052 n''est pas installée (decider_hausse, porteur_reference) : rien n''a été fait.'; end $$;
\quit
\endif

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
  if not found or not v_e.en_hausse then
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
