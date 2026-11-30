-- 040 : RETOUR ARRIÈRE. Remet les fonctions d'avant 040, texte recopié MOT POUR MOT de la dernière migration qui les définissait :
--   suggerer_rapprochement et suggerer_groupe_rapprochement (038), refuser_suggestion et annuler_refus_suggestion (030),
--   catalogue_a_rapprocher, lot_articles_a_suggerer, retirer_suggestion_refusee (déclencheur) et reprendre_suggestion (005) ;
-- puis retire oublier_refus_suggestion et la vue v_refus_rapprochements (l'écran se replie seul : lecture de secours, ni pastille ni bouton).
-- Ce n'est PAS une migration (le test 42 le joue sur une base jetable et prouve que chaque fonction retrouve son texte d'avant 040).
--
-- GARDÉ exprès : l'index suggestions_refusees_un_en_cours sur la PAIRE (espace, article, référence). L'ancien index (un refus en cours par ARTICLE)
-- ne pourrait plus se refaire dès qu'un article a deux refus en cours ; avec les fonctions de 030, plus aucun refus n'est écrit : l'index ne gêne rien.
-- Mêmes signatures : les droits restent ceux d'aujourd'hui (create or replace les garde). Aucune ligne n'est écrite ni effacée.
--
-- ATTENTION, refus écrits pendant que 040 était en place : avec les fonctions de 005, un refus en cours cache l'ARTICLE ENTIER à l'IA
-- (catalogue_a_rapprocher, lot_articles_a_suggerer) et reprendre_suggestion lit le refus de l'article (deux refus en cours d'un même article : il en prend un, sans ordre).
-- Pour retrouver exactement le comportement d'avant 040 (A57 : « aucune trace »), jouer ENSUITE, avec le oui de Jérôme, scripts/030-liberer-refus.sql
-- pour chaque espace (sa garde le laisse de nouveau tourner dès que oublier_refus_suggestion n'existe plus) : il archive ces refus, rien n'est effacé.
--
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/040-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/040_refus_memorise.sql.

-- ------------------------------------------------------------------ suggerer_rapprochement (texte de 038)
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

-- ------------------------------------------------------------------ suggerer_groupe_rapprochement (texte de 038)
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

-- ------------------------------------------------------------------ refuser_suggestion (texte de 030)
create or replace function public.refuser_suggestion(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.rapprochements_articles%rowtype; v_ref uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Refus de suggestion : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Ordre des verrous (relecture Fable de la PR 849) : la LIGNE DE LA RÉFÉRENCE d'abord, puis le rapprochement, comme defaire_groupe et
  -- dissocier_rapprochement (029) et valider_rapprochement (031). Sinon un refus et un « défaire le groupe » simultanés sur la même référence
  -- prendraient les deux verrous dans l'ordre inverse l'un de l'autre (interblocage). La référence est lue d'abord sans verrou, puis tout est relu sous verrou.
  select r.article_reference_id into v_ref from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  if not found then
    raise exception 'Refus de suggestion : aucune suggestion pour cet article' using errcode = 'P0001', detail = 'suggestion_introuvable';
  end if;
  perform 1 from public.articles_reference a where a.id = v_ref for update;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  select r.* into v_r from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  -- Relu sous verrou : disparu ou passé sur une autre référence entre-temps, ce que la personne a vu n'est plus vrai.
  if not found or v_r.article_reference_id is distinct from v_ref then
    raise exception 'Refus de suggestion : aucune suggestion pour cet article' using errcode = 'P0001', detail = 'suggestion_introuvable';
  end if;
  if v_r.valide_le is not null then
    raise exception 'Refus de suggestion : ce rapprochement est validé, il ne se supprime pas' using errcode = 'P0001', detail = 'rapprochement_deja_valide';
  end if;
  update public.rapprochements_articles_tous set archive_le = now() where article_fournisseur_id = p_article_fournisseur_id and archive_le is null;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'refus de suggestion', p_qui, p_qui_id, to_jsonb(v_r), null);
  -- A57 : plus d'insertion dans suggestions_refusees_tous. L'article est libre ; l'IA peut le reproposer.
  perform public.desactiver_reference_orpheline(v_r.article_reference_id, p_qui, p_qui_id);
end $$;

-- ------------------------------------------------------------------ annuler_refus_suggestion (texte de 030)
create or replace function public.annuler_refus_suggestion(p_article_fournisseur_id uuid, p_article_reference_id uuid, p_coefficient numeric,
  p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_actif boolean; v_n integer := 0; v_dernier jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Annulation du refus : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform public.espace_obligatoire();
  if p_coefficient is null or p_coefficient = 'NaN'::numeric or p_coefficient < 0.000001 or p_coefficient > 1000000 then
    raise exception 'Annulation du refus : coefficient invalide' using errcode = 'P0001', detail = 'coefficient_invalide';
  end if;
  -- L'article (sécurité par ligne : un article d'un autre espace est invisible, donc introuvable).
  if p_article_fournisseur_id is null or not exists (select 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id) then
    raise exception 'Annulation du refus : cet article n''existe pas' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  -- L'article interne (même règle), verrouillé avant le rapprochement (même ordre que dissocier_rapprochement de 029).
  select a.actif into v_actif from public.articles_reference a where a.id = p_article_reference_id for update;
  if not found then
    raise exception 'Annulation du refus : l''article de référence n''existe plus' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  if exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id) then
    raise exception 'Annulation du refus : cet article a déjà un rapprochement' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
  -- Relecture Fable : on ne remet QUE la suggestion qui a été refusée. La dernière ligne « refus de suggestion » du journal de cet article
  -- (la suggestion d'avant, en « avant ») doit avoir la même référence et le même coefficient ; sinon refus_introuvable, rien n'est écrit.
  select j.avant into v_dernier from public.journal_modifications j
   where j.table_nom = 'rapprochements_articles' and j.enregistrement_id = p_article_fournisseur_id and j.action = 'refus de suggestion'
   order by j.quand desc, j.id desc limit 1;
  if v_dernier is null
     or (v_dernier ->> 'article_reference_id') is distinct from p_article_reference_id::text
     or (v_dernier ->> 'coefficient')::numeric is distinct from p_coefficient then
    raise exception 'Annulation du refus : cette suggestion n''est pas celle du dernier refus de cet article' using errcode = 'P0001', detail = 'refus_introuvable';
  end if;
  if not v_actif then
    update public.articles_reference set actif = true where id = p_article_reference_id;
    perform public.journaliser_modification('articles_reference', p_article_reference_id, 'reactivation (suggestion reprise)', p_qui, p_qui_id,
      jsonb_build_object('actif', false), jsonb_build_object('actif', true, 'article_fournisseur_id', p_article_fournisseur_id));
  end if;
  insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, suggere_par_ia)
  values (p_article_fournisseur_id, p_article_reference_id, p_coefficient, true)
  on conflict (espace_id, article_fournisseur_id) where archive_le is null do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Annulation du refus : cet article a déjà un rapprochement' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'reprise de suggestion', p_qui, p_qui_id, null,
    jsonb_build_object('article_reference_id', p_article_reference_id, 'coefficient', p_coefficient, 'suggere_par_ia', true, 'annulation_du_refus', true));
end $$;

-- ------------------------------------------------------------------ catalogue_a_rapprocher (texte de 005)
create or replace function public.catalogue_a_rapprocher(p_limite integer default 400)
returns table(id uuid, fournisseur text, reference text, designation text, unite text) language sql stable
set search_path = public, pg_temp as $$
  select a.id, f.nom::text, a.reference::text, a.designation::text, a.unite::text
  from public.articles_fournisseur a
  join public.fournisseurs f on f.id = a.fournisseur_id
  where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
    and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = a.id)
  order by f.nom, a.designation, a.id
  limit least(greatest(coalesce(p_limite, 400), 1), 400)
$$;

-- ------------------------------------------------------------------ lot_articles_a_suggerer (texte de 005)
create or replace function public.lot_articles_a_suggerer(p_limite integer default 40)
returns table(id uuid, fournisseur text, reference text, designation text, unite text) language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_limite integer := least(greatest(coalesce(p_limite, 40), 1), 40);
begin
  return query
  with lot as (
    select a.id as af_id, f.nom as f_nom, a.reference as a_ref, a.designation as a_des, a.unite as a_un,
           t.derniere_le as t_der, a.created_at as a_cree
    from public.articles_fournisseur a
    join public.fournisseurs f on f.id = a.fournisseur_id
    left join public.suggestions_tentees t on t.article_fournisseur_id = a.id
    where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
      and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = a.id)
    order by t.derniere_le nulls first, a.created_at, a.id
    limit v_limite
  ), note as (
    insert into public.suggestions_tentees as st (article_fournisseur_id)
    select af_id from lot
    on conflict (espace_id, article_fournisseur_id) do update set tentatives = st.tentatives + 1, derniere_le = clock_timestamp()
    returning 1
  )
  select l.af_id, l.f_nom, l.a_ref, l.a_des, l.a_un from lot l
  order by l.t_der nulls first, l.a_cree, l.af_id;
end $$;

-- ------------------------------------------------------------------ retirer_suggestion_refusee (texte de 005)
create or replace function public.retirer_suggestion_refusee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_s public.suggestions_refusees_tous%rowtype;
begin
  if new.valide_le is null or new.archive_le is not null then return null; end if;
  update public.suggestions_refusees_tous set archive_le = now()
   where article_fournisseur_id = new.article_fournisseur_id and archive_le is null
  returning * into v_s;
  if found then
    perform public.journaliser_modification('suggestions_refusees', new.article_fournisseur_id, 'retrait du refus (rapprochement validé)',
      new.valide_par, null, to_jsonb(v_s), null);
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------ reprendre_suggestion (texte de 005)
create or replace function public.reprendre_suggestion(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_s public.suggestions_refusees%rowtype; v_actif boolean; v_n integer := 0;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Reprise de suggestion : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.suggestions_refusees_tous s where s.article_fournisseur_id = p_article_fournisseur_id and s.archive_le is null for update;
  select s.* into v_s from public.suggestions_refusees s where s.article_fournisseur_id = p_article_fournisseur_id;
  if not found then
    raise exception 'Reprise de suggestion : cet article n''a pas de suggestion refusée' using errcode = 'P0001', detail = 'refus_introuvable';
  end if;
  if exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id) then
    raise exception 'Reprise de suggestion : cet article a déjà un rapprochement' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
  if v_s.article_reference_id is null or v_s.coefficient is null then
    raise exception 'Reprise de suggestion : la suggestion refusée n''a pas été gardée (refus ancien) ou sa référence n''existe plus'
      using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  select a.actif into v_actif from public.articles_reference a where a.id = v_s.article_reference_id for update;
  if not found then
    raise exception 'Reprise de suggestion : l''article de référence n''existe plus' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  if not v_actif then
    update public.articles_reference set actif = true where id = v_s.article_reference_id;
    perform public.journaliser_modification('articles_reference', v_s.article_reference_id, 'reactivation (suggestion reprise)', p_qui, p_qui_id,
      jsonb_build_object('actif', false), jsonb_build_object('actif', true, 'article_fournisseur_id', p_article_fournisseur_id));
  end if;
  insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, suggere_par_ia)
  values (p_article_fournisseur_id, v_s.article_reference_id, v_s.coefficient, true)
  on conflict (espace_id, article_fournisseur_id) where archive_le is null do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Reprise de suggestion : cet article a déjà un rapprochement' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'reprise de suggestion', p_qui, p_qui_id, to_jsonb(v_s),
    jsonb_build_object('article_reference_id', v_s.article_reference_id, 'coefficient', v_s.coefficient, 'suggere_par_ia', true));
  update public.suggestions_refusees_tous set archive_le = now() where article_fournisseur_id = p_article_fournisseur_id and archive_le is null;
end $$;

-- ------------------------------------------------------------------ Ce que 040 avait ajouté
drop view if exists public.v_refus_rapprochements;
drop function if exists public.oublier_refus_suggestion(uuid, uuid, text, uuid);
