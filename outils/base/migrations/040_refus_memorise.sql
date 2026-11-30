-- 040 : un refus de suggestion est MÉMORISÉ, l'IA ne repropose plus la même paire (Achats, Articles, décision de Jérôme du 30/11/2026).
-- PLAN : pas encore appliquée. À installer APRÈS 038.
-- Numéro 040 : 037 (A78) et 039 (vues rapides des prix et du « Poids € ») viennent d’autres chantiers.
--
-- La décision RENVERSE A57 du 29/11/2026 (030 : « un refus ne laisse aucune trace »). Les mots de Jérôme : « l'IA proposera toujours le même choix ».
--   - Quand une personne refuse une suggestion de l'IA, la base retient la PAIRE refusée (article du fournisseur, article de référence), avec qui
--     (refuse_par : l'identité vérifiée quand la voie n8n est fermée, 023), quand (refuse_le) et par où (par_ou, posé par le socle de 012).
--   - L'article redevient libre (« À rapprocher »), comme avec 030.
--   - La règle est dans la base, derrière la porte : les fonctions de suggestion SAUTENT EN SILENCE une paire refusée, quoi qu'envoie n8n.
--   - Une paire refusée ne bloque pas les autres références pour le même article.
--   - Rapprocher soi-même cette paire plus tard est permis, et la mémoire du refus s'efface (déclencheur de 005, restreint à la paire).
--   - « Oublier ce refus » (nouvelle fonction) archive le refus en cours d'une paire.
-- On réutilise la table qui existe (002, suggestions_refusees_tous) et sa vue (004, suggestions_refusees). Ce qui change de sens : avant 030, une ligne
-- en cours voulait dire « cet ARTICLE est refusé » ; après 040, « cette PAIRE est refusée » (plusieurs refus possibles par article, un par référence).
-- Rien à rattraper : depuis 030, un refus ne laisse aucune ligne ; les refus faits entre 030 et 040 ne sont pas mémorisés (le journal les garde).
--
-- Ce que fait ce fichier :
--   1. Index unique suggestions_refusees_un_en_cours : MÊME NOM, sur (espace_id, article_fournisseur_id, article_reference_id) where archive_le is null
--      (modèle 024 : refait seulement si la définition n'est pas déjà la nouvelle ; garder le nom empêche un rejeu de 002 de remettre l'ancien).
--   2. refuser_suggestion (recopiée de 030, ajout « 040 ») : écrit la paire refusée (un refus en cours de la même paire est archivé, une ligne neuve est écrite).
--   3. suggerer_rapprochement (recopiée de 038, ajout « 040 ») : une paire refusée → return, sans rien écrire et sans erreur.
--   4. suggerer_groupe_rapprochement (recopiée de 038, ajouts « 040 ») : test de PAIRE au lieu d'un test d'article ; les membres écartés parce que
--      leur paire est refusée sont comptés (clé ignores_refuses, AJOUTÉE à toutes les sorties ; ecrits et raison gardent leurs valeurs et codes).
--   5. catalogue_a_rapprocher et lot_articles_a_suggerer (recopiées de 005) : n'excluent plus un article qui a un refus (sinon il ne recevrait plus
--      jamais d'autre proposition). Mêmes signatures, mêmes colonnes.
--   6. retirer_suggestion_refusee (déclencheur de 005) : à la validation, archive seulement le refus de la PAIRE validée.
--   7. annuler_refus_suggestion (recopiée de 030, ajout « 040 ») : l'« Annuler » de 8 secondes archive aussi le refus de la paire.
--   8. reprendre_suggestion (recopiée de 005) : prend le refus le plus récent de l'article et n'archive que lui.
--   9. NOUVELLE oublier_refus_suggestion(article, référence, qui, qui_id) : archive le refus en cours de la paire (jamais de delete).
--  10. NOUVELLE vue v_refus_rapprochements (security_invoker) : les refus en cours qui ont une référence, avec qui, quand et par où.
--  11. Droits : redits APRÈS 007 (rejeu) : oublier_refus_suggestion au rôle porte SEULEMENT ; les autres comme avant.
-- Aucune table ni colonne nouvelle, aucune ligne d'un espace réécrite, aucune valeur nouvelle dans les listes fermées (009 : « archiver » et
-- « retrait du refus (rapprochement validé) » y sont déjà), rien au registre ni au mode d'emploi (013).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 038. Rejouable (create or replace, index conditionnel).
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid)') is null then
    raise exception '040 demande la migration 030';
  end if;
  if position('v_restants' in pg_get_functiondef('public.valider_rapprochement(uuid, uuid, numeric, text, uuid)'::regprocedure)) = 0 then
    raise exception '040 demande la migration 031';
  end if;
  if position('reference_inactive' in pg_get_functiondef('public.suggerer_rapprochement(uuid, uuid, numeric, text, uuid)'::regprocedure)) = 0 then
    raise exception '040 demande la migration 038';
  end if;
  if to_regprocedure('public.fermer_voie_n8n()') is null then
    raise exception '040 demande la migration 023';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'suggestions_refusees_tous' and column_name = 'par_ou') then
    raise exception '040 demande la migration 012 (colonne par_ou)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Un refus en cours par PAIRE (même nom d'index, modèle 024)
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  if coalesce((select pg_get_indexdef(i.indexrelid) from pg_index i where i.indexrelid = to_regclass('public.suggestions_refusees_un_en_cours')), '')
     !~ '\(espace_id, article_fournisseur_id, article_reference_id\)' then
    drop index if exists public.suggestions_refusees_un_en_cours;
    create unique index suggestions_refusees_un_en_cours on public.suggestions_refusees_tous (espace_id, article_fournisseur_id, article_reference_id)
      where archive_le is null;
  end if;
end $$;

-- ------------------------------------------------------------------ 2. Refuser : la suggestion part, la PAIRE refusée est retenue
create or replace function public.refuser_suggestion(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.rapprochements_articles%rowtype; v_ref uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Refus de suggestion : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Ordre des verrous (030) : la ligne de la référence d'abord, puis le rapprochement ; tout est relu sous verrou.
  select r.article_reference_id into v_ref from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  if not found then
    raise exception 'Refus de suggestion : aucune suggestion pour cet article' using errcode = 'P0001', detail = 'suggestion_introuvable';
  end if;
  perform 1 from public.articles_reference a where a.id = v_ref for update;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  select r.* into v_r from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  if not found or v_r.article_reference_id is distinct from v_ref then
    raise exception 'Refus de suggestion : aucune suggestion pour cet article' using errcode = 'P0001', detail = 'suggestion_introuvable';
  end if;
  if v_r.valide_le is not null then
    raise exception 'Refus de suggestion : ce rapprochement est validé, il ne se supprime pas' using errcode = 'P0001', detail = 'rapprochement_deja_valide';
  end if;
  update public.rapprochements_articles_tous set archive_le = now() where article_fournisseur_id = p_article_fournisseur_id and archive_le is null;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'refus de suggestion', p_qui, p_qui_id, to_jsonb(v_r), null);
  -- 040 : la PAIRE refusée est retenue (qui : remplacé par l'identité vérifiée quand la voie n8n est fermée, 023 ; par où : posé par le socle, 012).
  -- Un refus déjà en cours pour la même paire (données d'avant, cas rare) est ARCHIVÉ et une ligne neuve est écrite : jamais un ancien « qui » avec une
  -- nouvelle date (le déclencheur de 023 ne vérifie « qui » qu'à l'insertion). Sous le verrou de la référence : deux refus de la paire passent l'un après l'autre.
  update public.suggestions_refusees_tous set archive_le = now()
   where article_fournisseur_id = p_article_fournisseur_id and article_reference_id = v_r.article_reference_id and archive_le is null;
  insert into public.suggestions_refusees_tous (article_fournisseur_id, refuse_par, article_reference_id, coefficient)
  values (p_article_fournisseur_id, btrim(p_qui), v_r.article_reference_id, v_r.coefficient);
  perform public.desactiver_reference_orpheline(v_r.article_reference_id, p_qui, p_qui_id);
end $$;

-- ------------------------------------------------------------------ 3. suggerer_rapprochement (recopiée de 038, ajout « 040 »)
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
  -- 040 : une personne a refusé CETTE paire : rien n'est écrit, sans erreur (ni suggestion, ni journal, ni réactivation). Lu sous le verrou de la
  -- référence (un refus en cours de la même paire prend ce verrou d'abord) : jamais de suggestion vivante sur une paire refusée.
  if exists (select 1 from public.suggestions_refusees s
              where s.article_fournisseur_id = p_article_fournisseur_id and s.article_reference_id = p_article_reference_id) then
    return;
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

-- ------------------------------------------------------------------ 4. suggerer_groupe_rapprochement (recopiée de 038, ajouts « 040 »)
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

-- ------------------------------------------------------------------ 5. Le lot de l'IA ne cache plus l'article entier (recopiées de 005)
-- 040 : la ligne « and not exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = a.id) » est retirée : un article qui a
-- un refus peut recevoir une AUTRE proposition (les fonctions de suggestion sautent seulement la paire refusée).
create or replace function public.catalogue_a_rapprocher(p_limite integer default 400)
returns table(id uuid, fournisseur text, reference text, designation text, unite text) language sql stable
set search_path = public, pg_temp as $$
  select a.id, f.nom::text, a.reference::text, a.designation::text, a.unite::text
  from public.articles_fournisseur a
  join public.fournisseurs f on f.id = a.fournisseur_id
  where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
  order by f.nom, a.designation, a.id
  limit least(greatest(coalesce(p_limite, 400), 1), 400)
$$;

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

-- ------------------------------------------------------------------ 6. Rapprocher soi-même la paire refusée efface CE refus (déclencheur de 005)
create or replace function public.retirer_suggestion_refusee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_s public.suggestions_refusees_tous%rowtype;
begin
  if new.valide_le is null or new.archive_le is not null then return null; end if;
  -- 040 : seulement la PAIRE validée ; les refus des autres références du même article restent.
  update public.suggestions_refusees_tous set archive_le = now()
   where article_fournisseur_id = new.article_fournisseur_id and article_reference_id = new.article_reference_id and archive_le is null
  returning * into v_s;
  if found then
    perform public.journaliser_modification('suggestions_refusees', new.article_fournisseur_id, 'retrait du refus (rapprochement validé)',
      new.valide_par, null, to_jsonb(v_s), null);
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------ 7. L'« Annuler » juste après un refus (recopiée de 030, ajout « 040 »)
create or replace function public.annuler_refus_suggestion(p_article_fournisseur_id uuid, p_article_reference_id uuid, p_coefficient numeric,
  p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_actif boolean; v_n integer := 0; v_dernier jsonb;
  v_s public.suggestions_refusees_tous%rowtype;   -- 040
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Annulation du refus : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform public.espace_obligatoire();
  if p_coefficient is null or p_coefficient = 'NaN'::numeric or p_coefficient < 0.000001 or p_coefficient > 1000000 then
    raise exception 'Annulation du refus : coefficient invalide' using errcode = 'P0001', detail = 'coefficient_invalide';
  end if;
  if p_article_fournisseur_id is null or not exists (select 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id) then
    raise exception 'Annulation du refus : cet article n''existe pas' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  select a.actif into v_actif from public.articles_reference a where a.id = p_article_reference_id for update;
  if not found then
    raise exception 'Annulation du refus : l''article de référence n''existe plus' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  if exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id) then
    raise exception 'Annulation du refus : cet article a déjà un rapprochement' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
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
  -- 040 : la suggestion est revenue : le refus de cette paire est archivé (sinon une suggestion vivante et son refus coexisteraient).
  update public.suggestions_refusees_tous set archive_le = now()
   where article_fournisseur_id = p_article_fournisseur_id and article_reference_id = p_article_reference_id and archive_le is null
  returning * into v_s;
  if found then
    perform public.journaliser_modification('suggestions_refusees', p_article_fournisseur_id, 'archiver', p_qui, p_qui_id, to_jsonb(v_s),
      jsonb_build_object('raison', 'annulation du refus'));
  end if;
end $$;

-- ------------------------------------------------------------------ 8. reprendre_suggestion (recopiée de 005) : le refus le PLUS RÉCENT de l'article
create or replace function public.reprendre_suggestion(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_s public.suggestions_refusees%rowtype; v_actif boolean; v_n integer := 0;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Reprise de suggestion : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.suggestions_refusees_tous s where s.article_fournisseur_id = p_article_fournisseur_id and s.archive_le is null for update;
  -- 040 : un article peut avoir plusieurs refus en cours (un par référence) : le plus récent.
  select s.* into v_s from public.suggestions_refusees s where s.article_fournisseur_id = p_article_fournisseur_id
   order by s.refuse_le desc, s.article_reference_id nulls last limit 1;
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
  -- 040 : n'archive QUE ce refus-là (les refus des autres références du même article restent).
  update public.suggestions_refusees_tous set archive_le = now()
   where article_fournisseur_id = p_article_fournisseur_id and article_reference_id = v_s.article_reference_id and archive_le is null;
end $$;

-- ------------------------------------------------------------------ 9. NOUVELLE : « Oublier ce refus »
create or replace function public.oublier_refus_suggestion(p_article_fournisseur_id uuid, p_article_reference_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_s public.suggestions_refusees_tous%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Oubli du refus : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform public.espace_obligatoire();
  -- Sécurité par ligne : le refus d'un autre espace est invisible, donc introuvable.
  select s.* into v_s from public.suggestions_refusees_tous s
   where s.article_fournisseur_id = p_article_fournisseur_id and s.article_reference_id = p_article_reference_id and s.archive_le is null
   for update;
  if not found then
    raise exception 'Oubli du refus : aucun refus en cours pour cette paire' using errcode = 'P0001', detail = 'refus_introuvable';
  end if;
  update public.suggestions_refusees_tous set archive_le = now() where id = v_s.id;
  perform public.journaliser_modification('suggestions_refusees', p_article_fournisseur_id, 'archiver', p_qui, p_qui_id, to_jsonb(v_s),
    jsonb_build_object('raison', 'oubli du refus'));
end $$;

-- ------------------------------------------------------------------ 10. NOUVELLE vue : les refus en cours (lue par l'écran pour la pastille)
create or replace view public.v_refus_rapprochements with (security_invoker = true) as
select s.article_fournisseur_id, s.article_reference_id, s.refuse_par, s.refuse_le, s.par_ou
from public.suggestions_refusees_tous s
where s.archive_le is null and s.article_reference_id is not null;

-- ------------------------------------------------------------------ 11. Droits (redits après 007 pour que le rejeu tienne)
revoke all on public.v_refus_rapprochements from public, porte, robot_reflets, indicateurs;
grant select on public.v_refus_rapprochements to porte, robot_reflets, indicateurs;
do $$
declare f text;
begin
  foreach f in array array['suggerer_rapprochement(uuid, uuid, numeric, text, uuid)', 'suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)',
                           'catalogue_a_rapprocher(integer)', 'lot_articles_a_suggerer(integer)', 'retirer_suggestion_refusee()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Gestes d'une personne : refuser_suggestion et reprendre_suggestion gardent les droits de 007 et 023 (create or replace les garde ; fermer_voie_n8n les
  -- retire à robot_reflets). annuler_refus_suggestion et oublier_refus_suggestion : porte SEULEMENT (modèle 030 § 3).
  execute 'revoke all on function public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid) to porte';
  execute 'revoke all on function public.oublier_refus_suggestion(uuid, uuid, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.oublier_refus_suggestion(uuid, uuid, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
