-- 042 : une suggestion de l'IA ne reste jamais seule sur sa référence (sujet A83, Achats, Articles ; décision de Jérôme du 30/11/2026, plan de Fable).
-- PLAN : pas encore appliquée. À installer APRÈS 040.
-- Numéro 042 : 041 et 043 sont réservés par d'autres chantiers ; 042 ne dépend pas d'eux (le programme d'essai joue les fichiers dans l'ordre de
-- leurs noms : un numéro absent ne gêne rien).
--
-- Le problème : quelques courses rares (un groupe de l'IA pendant une validation, des refus un par un pendant qu'n8n suggère, un « Annuler » interrompu…)
-- peuvent laisser une référence ACTIVE avec un seul rapprochement en cours, et ce rapprochement est une SUGGESTION. L'écran montre l'article « À rapprocher »,
-- mais l'IA ne le repropose plus jamais (il n'est plus libre). Il existe aussi d'anciennes suggestions seules, d'avant cette migration.
-- La correction (« balai paresseux ») : à chaque appel de suggerer_groupe_rapprochement (n8n, à chaque tour de l'IA), après le travail du groupe, la base
-- archive les suggestions restées seules de l'espace de la requête (journal « archiver », cause « suggestion_seule ») et désactive leur référence
-- (desactiver_reference_orpheline, 005). Ce n'est PAS un refus : la paire n'est pas retenue, l'article redevient libre et l'IA peut le reproposer.
-- Les anciennes suggestions seules sont donc archivées au PREMIER passage de l'IA après l'installation (accord de Jérôme du 30/11/2026).
-- Jamais touché : un article seul VALIDÉ (« Seul », « Sans équivalent »), un groupe de 2 suggestions ou plus, un groupe qui mêle validé et suggestion
-- (l'écran le montre, la personne décide), une référence ou un rapprochement verrouillé par une autre transaction (« skip locked » : repris au passage suivant).
--
-- Ce que fait ce fichier :
--   1. suggerer_groupe_rapprochement (recopiée de 040, ajouts « 042 ») : même signature, mêmes réponses (codes et clés) ; le travail d'avant est mis dans
--      un bloc nommé (« return » → « exit ») pour que le balai passe sur tous les chemins ; le balai, puis le retour. Si la course C1 n'a laissé qu'un
--      membre du groupe de cet appel et que le balai l'archive : réponse { ecrits: 0, raison: 'groupe_trop_petit' }.
--   2. Droits : redits APRÈS 007 (comme 040) : porte, robot_reflets, indicateurs ; jamais public.
-- Rien d'autre ne change : refuser_suggestion, dissocier_rapprochement, defaire_groupe, valider_rapprochement, l'écran et la porte restent tels quels.
-- Aucune table ni colonne nouvelle, aucune valeur nouvelle dans les listes fermées (009 : « archiver » y est déjà), rien au registre ni au mode d'emploi.
-- La migration elle-même n'écrit aucune ligne d'un espace ; c'est le premier appel de l'IA qui balaie (voir REGLES.md : compter avant d'installer).
-- Droits nécessaires au rôle de n8n (robot_reflets), vérifiés par le test 44 : UPDATE sur rapprochements_articles_tous et articles_reference, INSERT au
-- journal (007, jamais retirés par fermer_voie_n8n de 023). Coût : À CHAQUE appel, un parcours de TOUS les rapprochements en
-- cours de l'espace (index rapprochements_reference_idx de 002, regroupés par référence) : linéaire en leur nombre. Sans souci à la taille de
-- l'espace pilote ; si un espace grossit beaucoup, prévoir un index partiel sur les suggestions en cours (valide_le is null) ou un balai plus rare.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 040. Rejouable (create or replace).
-- Retour arrière : scripts/042-revenir.sql. Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.oublier_refus_suggestion(uuid, uuid, text, uuid)') is null
     or position('ignores_refuses' in pg_get_functiondef('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)'::regprocedure)) = 0 then
    raise exception '042 demande la migration 040';
  end if;
  if to_regprocedure('public.desactiver_reference_orpheline(uuid, text, uuid)') is null then
    raise exception '042 demande la migration 005 (desactiver_reference_orpheline)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. suggerer_groupe_rapprochement (recopiée de 040, ajouts « 042 »)
create or replace function public.suggerer_groupe_rapprochement(p_nom text, p_unite_reference text, p_membres jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_ref uuid; v_unite text; v_existants integer := 0;
  v_libres uuid[] := '{}'; v_coefs numeric[] := '{}';
  v_m jsonb; v_id uuid; v_k numeric; v_vus uuid[] := '{}'; i integer;
  v_actif boolean; v_ecrits integer := 0;   -- 038
  v_refuses uuid[] := '{}'; v_coefs_refuses numeric[] := '{}'; v_ignores integer := 0;   -- 040
  v_res jsonb; v_b uuid; v_s public.rapprochements_articles%rowtype; v_n integer; v_seule boolean; v_ref_balayee boolean := false;   -- 042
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
  -- 042 : le travail d'avant (040) dans un bloc nommé ; chaque « return » devient « v_res := … ; exit corps » pour que le balai (plus bas)
  -- passe sur TOUS les chemins sans erreur. Pas de sous-transaction (aucune clause exception sur ce bloc).
  <<corps>>
  begin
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
      v_res := jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', v_ignores);
      exit corps;
    end if;
    if coalesce(array_length(v_libres, 1), 0) + v_existants < 2 then
      v_res := jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', v_ignores);
      exit corps;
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
      v_res := jsonb_build_object('ecrits', 0, 'raison', 'aucun_membre_libre', 'ignores_refuses', v_ignores);
      exit corps;
    end if;
    select count(*)::integer into v_existants from public.rapprochements_articles r where r.article_reference_id = v_ref;
    if array_length(v_libres, 1) + v_existants < 2 then
      v_res := jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', v_ignores);
      exit corps;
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
    v_res := jsonb_build_object('ecrits', v_ecrits, 'raison', null, 'ignores_refuses', v_ignores);
  end corps;
  -- 042 : LE BALAI. Une référence active dont le SEUL rapprochement en cours est une suggestion (jamais validée) : la suggestion est archivée
  -- (pas un refus : rien dans suggestions_refusees), l'article redevient « À rapprocher » et l'IA pourra le reproposer ; la référence se
  -- désactive (desactiver_reference_orpheline, 005). Un article seul VALIDÉ (« Seul », « Sans équivalent ») n'est jamais touché.
  -- Placé APRÈS le travail du groupe (et non en tête) : il ne prend que des verrous « skip locked », et plus aucun verrou bloquant n'est demandé
  -- ensuite ; il ne peut donc jamais entrer dans une étreinte fatale avec valider_rapprochement ou un autre groupe. Il voit aussi le groupe
  -- qui vient d'être écrit : si une course n'a laissé qu'un membre (C1), ce membre est archivé dans la même transaction.
  -- Seulement l'espace de la requête (sécurité par ligne, et filtre explicite).
  for v_b in
    select a.id from public.articles_reference a
     where a.actif
       and a.id in (select r.article_reference_id from public.rapprochements_articles_tous r
                     where r.archive_le is null and r.espace_id = public.espace_obligatoire()
                     group by r.article_reference_id
                    having count(*) = 1 and bool_and(r.valide_le is null))
     order by a.id
     for update of a skip locked
  loop
    perform 1 from public.rapprochements_articles_tous t where t.article_reference_id = v_b and t.archive_le is null for update skip locked;
    get diagnostics v_n = row_count;   -- 0 : le rapprochement est verrouillé par une autre transaction, on passe (prochain passage)
    -- Relu sous les verrous (référence puis rapprochement) : un seul rapprochement en cours, et c'est encore une suggestion.
    if v_n = 1 then
      select count(*)::int, bool_and(r.valide_le is null) into v_n, v_seule from public.rapprochements_articles r where r.article_reference_id = v_b;
    end if;
    if v_n = 1 and v_seule then
      select r.* into v_s from public.rapprochements_articles r where r.article_reference_id = v_b;
      update public.rapprochements_articles_tous set archive_le = now()
       where article_fournisseur_id = v_s.article_fournisseur_id and article_reference_id = v_b and archive_le is null and valide_le is null;
      perform public.journaliser_modification('rapprochements_articles', v_s.article_fournisseur_id, 'archiver', p_qui, p_qui_id, to_jsonb(v_s),
        jsonb_build_object('motif', 'suggestion restée seule : archivée au passage de l''IA', 'cause', 'suggestion_seule'));
      perform public.desactiver_reference_orpheline(v_b, p_qui, p_qui_id);
      if v_b = v_ref then v_ref_balayee := true; end if;
    end if;
  end loop;
  -- 042 : le groupe de CET appel n'a gardé qu'un membre (course) et le balai vient de l'archiver : rien ne reste écrit.
  if v_ref_balayee and coalesce((v_res ->> 'ecrits')::int, 0) > 0 then
    v_res := jsonb_build_object('ecrits', 0, 'raison', 'groupe_trop_petit', 'ignores_refuses', v_res -> 'ignores_refuses');
  end if;
  return v_res;
end $$;

-- ------------------------------------------------------------------ 2. Droits (redits après 007 pour que le rejeu tienne)
revoke all on function public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid) from public;
grant execute on function public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid) to porte, robot_reflets, indicateurs;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
