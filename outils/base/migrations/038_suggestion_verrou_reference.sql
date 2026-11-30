-- 038 : suggerer_rapprochement prend le verrou de la référence (Achats, Articles, sujet A81 du 30/11/2026, relecture Fable après coup de la PR 849).
-- PLAN : pas encore appliquée.
-- Numéro 038 : 036 (A64) et 037 (A78) sont réservés par d'autres chantiers.
--
-- Le trou : valider_rapprochement (031, A59 (4)) verrouille la référence, compte les rapprochements qui la visent, et s'il ne reste qu'UNE
-- suggestion il l'archive puis désactive la référence (desactiver_reference_orpheline, 005). suggerer_rapprochement (005, appelé par n8n) ne
-- prenait AUCUN verrou sur la référence avant d'écrire : une suggestion écrite pendant ce temps n'était pas comptée. Résultat : la suggestion
-- comptée « seule » était archivée alors qu'une autre arrivait, et la nouvelle restait SEULE sur une référence réactivée en douce par le
-- déclencheur de 009 (une suggestion seule ne se montre pas à l'écran et l'IA ne lui propose plus rien).
--
-- Ce que fait ce fichier (mêmes signatures qu'en 005, create or replace : la place des fonctions dans 007 et 023 ne change pas) :
--   1. suggerer_rapprochement verrouille la référence (select … for update) AVANT le rapprochement de l'article, même ordre que 029, 030 et 031
--      (les références d'abord, puis les rapprochements). Une validation en cours (031) passe donc avant ou après, jamais au milieu.
--      Puis, sous le verrou, dans cet ordre :
--        - référence introuvable (autre espace, identifiant faux) : refus reference_introuvable (avant : erreur brute de la base) ;
--        - l'article a déjà un rapprochement en cours : rien n'est écrit, sans erreur (comme avant : « on conflict do nothing ») ;
--        - référence DÉSACTIVÉE : refus reference_inactive, rien n'est écrit (ni la suggestion, ni le journal, ni la réactivation).
--          L'IA ne reçoit que des références actives (references_pour_suggestion, 005) : une référence désactivée veut dire que son groupe vient
--          d'être défait ou validé ailleurs ; n8n reprendra l'article au tour suivant (catalogue_a_rapprocher), avec la liste à jour.
--      Sinon, la suggestion est écrite comme avant (même ligne de journal « suggestion »).
--   2. suggerer_groupe_rapprochement (005, recopiée, ajouts marqués « 038 ») : un groupe d'au moins 2 articles pouvait reprendre une référence
--      désactivée du même nom (le déclencheur de 009 la réactivait) ; il le peut toujours : il verrouille la référence, relit sous le verrou les
--      membres encore libres (aucun_membre_libre) et recompte (groupe_trop_petit si une validation vient d'archiver la suggestion comptée), puis
--      réactive lui-même la référence, avec la MÊME ligne de journal que le déclencheur (« reactivation (nouveau rapprochement) », « base »),
--      avant d'appeler suggerer_rapprochement. Les membres sont écrits dans l'ordre de leurs identifiants (deux groupes simultanés qui se
--      chevauchent ne se bloquent plus l'un l'autre, défaut hérité de 005) ; « ecrits » compte les suggestions vraiment écrites.
--   3. Droits : EXACTEMENT ceux d'avant (007 : porte, robot_reflets, indicateurs ; jamais public), redits APRÈS 007 pour que le rejeu tienne.
-- Aucune table ni colonne nouvelle, aucune valeur nouvelle dans les listes fermées (le mode d'emploi, 013, n'a rien à apprendre). Aucune ligne
-- d'un espace n'est réécrite par ce fichier.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 031. Rejouable (create or replace).
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid)') is null
     or to_regprocedure('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)') is null then
    raise exception '038 demande la migration 005';
  end if;
  if to_regprocedure('public.defaire_groupe(uuid, uuid[], text, uuid)') is null
     or position('v_restants' in pg_get_functiondef('public.valider_rapprochement(uuid, uuid, numeric, text, uuid)'::regprocedure)) = 0 then
    raise exception '038 demande les migrations 029 et 031';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. suggerer_rapprochement
create or replace function public.suggerer_rapprochement(p_article_fournisseur_id uuid, p_article_reference_id uuid, p_coefficient numeric, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer := 0; v_actif boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Suggestion : l''identité de la personne ou du service (qui) est obligatoire';
  end if;
  -- 038 : la référence d'abord (ordre de 029, 030, 031), puis le rapprochement de l'article.
  select a.actif into v_actif from public.articles_reference a where a.id = p_article_reference_id for update;
  if not found then
    raise exception 'Suggestion : cet article de référence n''existe pas' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  if exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id) then
    return;   -- déjà rapproché ou suggéré : rien à écrire (comme avant 038)
  end if;
  if not v_actif then
    raise exception 'Suggestion : cet article de référence est désactivé ; on ne lui propose plus d''article'
      using errcode = 'P0001', detail = 'reference_inactive';
  end if;
  insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, suggere_par_ia)
  values (p_article_fournisseur_id, p_article_reference_id, p_coefficient, true)
  on conflict (espace_id, article_fournisseur_id) where archive_le is null do nothing;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'suggestion', p_qui, p_qui_id, null,
      jsonb_build_object('article_reference_id', p_article_reference_id, 'coefficient', p_coefficient));
  end if;
end $$;

-- ------------------------------------------------------------------ 2. suggerer_groupe_rapprochement (recopiée de 005, ajouts « 038 »)
create or replace function public.suggerer_groupe_rapprochement(p_nom text, p_unite_reference text, p_membres jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_ref uuid; v_unite text; v_existants integer := 0;
  v_libres uuid[] := '{}'; v_coefs numeric[] := '{}';
  v_m jsonb; v_id uuid; v_k numeric; v_vus uuid[] := '{}'; i integer;
  v_actif boolean; v_ecrits integer := 0;   -- 038
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Suggestion de groupe : l''identité de la personne ou du service (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if char_length(btrim(coalesce(p_nom, ''))) = 0 or char_length(btrim(coalesce(p_unite_reference, ''))) = 0 then
    raise exception 'Suggestion de groupe : nom et unité de la référence obligatoires' using errcode = 'P0001', detail = 'reference_invalide';
  end if;
  if p_membres is null or jsonb_typeof(p_membres) <> 'array' or jsonb_array_length(p_membres) < 1 or jsonb_array_length(p_membres) > 50 then
    raise exception 'Suggestion de groupe : la liste des articles doit compter de 1 à 50 éléments' using errcode = 'P0001', detail = 'membres_invalides';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('article_reference:' || public.espace_obligatoire() || ':' || public.normaliser_texte(p_nom), 0));
  select a.id, a.unite_reference into v_ref, v_unite from public.articles_reference a where a.nom_normalise = public.normaliser_texte(p_nom);
  if v_ref is not null then
    if public.normaliser_unite(v_unite) is distinct from public.normaliser_unite(p_unite_reference) then
      raise exception 'Suggestion de groupe : la référence existe déjà avec une autre unité' using errcode = 'P0001', detail = 'unite_differente';
    end if;
    select count(*)::integer into v_existants from public.rapprochements_articles r where r.article_reference_id = v_ref;
  end if;
  for i in 0 .. jsonb_array_length(p_membres) - 1 loop
    v_m := p_membres -> i;
    if jsonb_typeof(v_m) <> 'object' then
      raise exception 'Suggestion de groupe : élément % invalide', i using errcode = 'P0001', detail = 'membres_invalides';
    end if;
    begin
      v_id := (v_m ->> 'article_fournisseur_id')::uuid;
      v_k := (v_m ->> 'coefficient')::numeric;
    exception when others then
      raise exception 'Suggestion de groupe : élément % illisible', i using errcode = 'P0001', detail = 'membres_invalides';
    end;
    if v_id is null or v_k is null or v_k = 'NaN'::numeric or v_k < 0.000001 or v_k > 1000000 then
      raise exception 'Suggestion de groupe : élément % invalide (identifiant ou coefficient)', i using errcode = 'P0001', detail = 'membres_invalides';
    end if;
    if v_id = any (v_vus) then continue; end if;
    v_vus := v_vus || v_id;
    if exists (select 1 from public.articles_fournisseur a where a.id = v_id)
       and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = v_id)
       and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = v_id) then
      v_libres := v_libres || v_id;
      v_coefs := v_coefs || v_k;
    end if;
  end loop;
  if coalesce(array_length(v_libres, 1), 0) = 0 then
    return jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre');
  end if;
  if coalesce(array_length(v_libres, 1), 0) + v_existants < 2 then
    return jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit');
  end if;
  v_ref := public.creer_article_reference(p_nom, p_unite_reference, p_qui, p_qui_id);
  -- 038 : le verrou de la référence AVANT les rapprochements (ordre de 029, 030, 031). Tout ce qui suit est relu sous ce verrou : une validation
  -- (031) ou un défaire (029) qui vient de finir a pu archiver la suggestion comptée plus haut, ou un membre a pu être rapproché entre-temps.
  select a.actif into v_actif from public.articles_reference a where a.id = v_ref for update;
  -- 038 : les membres encore libres, relus sous le verrou, rangés par identifiant (deux groupes qui se chevauchent écrivent dans le même ordre :
  -- plus d'étreinte fatale entre deux appels simultanés).
  select coalesce(array_agg(m.id order by m.id), '{}'), coalesce(array_agg(m.k order by m.id), '{}') into v_libres, v_coefs
    from unnest(v_libres, v_coefs) as m(id, k)
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = m.id)
     and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = m.id);
  if coalesce(array_length(v_libres, 1), 0) = 0 then
    return jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre');
  end if;
  select count(*)::integer into v_existants from public.rapprochements_articles r where r.article_reference_id = v_ref;
  if array_length(v_libres, 1) + v_existants < 2 then
    return jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit');
  end if;
  -- 038 : un groupe d'au moins 2 articles peut reprendre une référence désactivée du même nom (comme avant 038). suggerer_rapprochement refuse
  -- désormais une référence désactivée : on la réactive ici (seulement maintenant, quand au moins un membre libre va être écrit), avec la MÊME
  -- ligne de journal que le déclencheur de 009 écrivait jusque-là (le premier article écrit).
  if v_actif is not null and not v_actif then
    update public.articles_reference set actif = true where id = v_ref;
    perform public.journaliser_modification('articles_reference', v_ref, 'reactivation (nouveau rapprochement)', 'base', null,
      jsonb_build_object('actif', false), jsonb_build_object('actif', true, 'article_fournisseur_id', v_libres[1]));
  end if;
  for i in 1 .. array_length(v_libres, 1) loop
    perform public.suggerer_rapprochement(v_libres[i], v_ref, v_coefs[i], p_qui, p_qui_id);
    -- 038 : « ecrits » compte les suggestions VRAIMENT écrites (l'article était libre sous le verrou ; il l'est encore s'il a perdu une course).
    if exists (select 1 from public.rapprochements_articles r
                where r.article_fournisseur_id = v_libres[i] and r.article_reference_id = v_ref and r.valide_le is null) then
      v_ecrits := v_ecrits + 1;
    end if;
  end loop;
  return jsonb_build_object('ecrits', v_ecrits, 'raison', null);
end $$;

-- ------------------------------------------------------------------ 3. Droits : comme 007 (porte, robot_reflets, indicateurs), jamais public
do $$ begin
  execute 'revoke all on function public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid) from public';
  execute 'grant execute on function public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid) to porte, robot_reflets, indicateurs';
  execute 'revoke all on function public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid) from public';
  execute 'grant execute on function public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid) to porte, robot_reflets, indicateurs';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
