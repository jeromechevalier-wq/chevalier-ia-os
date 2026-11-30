-- 042 : RETOUR ARRIÈRE. Remet suggerer_groupe_rapprochement d'avant 042, texte recopié MOT POUR MOT de 040 (la dernière migration qui la définissait) :
-- plus de balai. Ce n'est PAS une migration (le test 44 le joue sur une base jetable et prouve que la fonction retrouve son texte de 040).
-- Même signature : les droits restent ceux d'aujourd'hui (create or replace les garde). Aucune ligne n'est écrite ni effacée : les suggestions archivées
-- par le balai le restent (l'article est libre, l'IA peut le reproposer) et leurs références restent désactivées.
--
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/042-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/042_balai_suggestions_seules.sql.

-- ------------------------------------------------------------------ suggerer_groupe_rapprochement (texte de 040)
create or replace function public.suggerer_groupe_rapprochement(p_nom text, p_unite_reference text, p_membres jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_ref uuid; v_unite text; v_existants integer := 0;
  v_libres uuid[] := '{}'; v_coefs numeric[] := '{}';
  v_m jsonb; v_id uuid; v_k numeric; v_vus uuid[] := '{}'; i integer;
  v_actif boolean; v_ecrits integer := 0;   -- 038
  v_refuses uuid[] := '{}'; v_coefs_refuses numeric[] := '{}'; v_ignores integer := 0;   -- 040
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
       and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = v_id) then
      -- 040 : test de la PAIRE (et non plus de l'article). v_ref nul (référence pas encore créée) : aucun refus possible.
      if exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = v_id and s.article_reference_id = v_ref) then
        v_refuses := v_refuses || v_id;
        v_coefs_refuses := v_coefs_refuses || v_k;
      else
        v_libres := v_libres || v_id;
        v_coefs := v_coefs || v_k;
      end if;
    end if;
  end loop;
  v_ignores := coalesce(array_length(v_refuses, 1), 0);   -- 040 : relu sous le verrou plus bas quand on va jusque-là
  if coalesce(array_length(v_libres, 1), 0) = 0 then
    return jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', v_ignores);
  end if;
  if coalesce(array_length(v_libres, 1), 0) + v_existants < 2 then
    return jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', v_ignores);
  end if;
  v_ref := public.creer_article_reference(p_nom, p_unite_reference, p_qui, p_qui_id);
  -- 038 : le verrou de la référence AVANT les rapprochements (ordre de 029, 030, 031). Tout ce qui suit est relu sous ce verrou : une validation
  -- (031) ou un défaire (029) qui vient de finir a pu archiver la suggestion comptée plus haut, ou un membre a pu être rapproché entre-temps.
  select a.actif into v_actif from public.articles_reference a where a.id = v_ref for update;
  -- 040 : sous le verrou, les membres libres (vus libres ou refusés plus haut) dont la paire est refusée MAINTENANT sont comptés (ignores_refuses).
  select count(*)::integer into v_ignores
    from unnest(v_libres || v_refuses) as m(id)
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = m.id)
     and exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = m.id and s.article_reference_id = v_ref);
  -- 038 : les membres encore libres, relus sous le verrou, rangés par identifiant (deux groupes qui se chevauchent écrivent dans le même ordre :
  -- plus d'étreinte fatale entre deux appels simultanés). 040 : test de la PAIRE ; un refus oublié entre-temps rend le membre de nouveau libre.
  select coalesce(array_agg(m.id order by m.id), '{}'), coalesce(array_agg(m.k order by m.id), '{}') into v_libres, v_coefs
    from unnest(v_libres || v_refuses, v_coefs || v_coefs_refuses) as m(id, k)
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = m.id)
     and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = m.id and s.article_reference_id = v_ref);
  if coalesce(array_length(v_libres, 1), 0) = 0 then
    return jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', v_ignores);
  end if;
  select count(*)::integer into v_existants from public.rapprochements_articles r where r.article_reference_id = v_ref;
  if array_length(v_libres, 1) + v_existants < 2 then
    return jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', v_ignores);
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
  return jsonb_build_object('ecrits', v_ecrits, 'raison', null, 'ignores_refuses', v_ignores);
end $$;
