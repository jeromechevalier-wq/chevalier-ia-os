-- 030 : refuser une suggestion de l'IA rend l'article LIBRE ; plus d'état « Refusé » (Achats, Articles, PR A57, décision de Jérôme du 29/11/2026).
--
-- Décision : on ne garde AUCUNE trace « active » d'une suggestion refusée. Refuser une suggestion rend l'article simplement « À rapprocher », vraiment
-- libre : l'IA peut le reproposer plus tard (accepté par Jérôme). Le journal garde tout, comme toujours (ligne « refus de suggestion » avec la
-- suggestion d'avant).
--
-- Ce que fait ce fichier :
--   1. refuser_suggestion (même signature qu'en 005) : archive la suggestion, écrit le journal « refus de suggestion » et désactive la référence
--      orpheline, comme avant ; elle n'INSÈRE PLUS de ligne dans suggestions_refusees_tous. Sans refus en cours, les « not exists suggestions_refusees »
--      de catalogue_a_rapprocher, lot_articles_a_suggerer et suggerer_groupe_rapprochement (005) n'ont plus d'effet : on les laisse tels quels.
--      Mêmes droits qu'avant (create or replace les garde ; 023 la range toujours dans les gestes d'une personne).
--      Elle prend le verrou de la référence AVANT celui du rapprochement (même ordre que 029 et 031 : pas d'interblocage).
--   2. annuler_refus_suggestion(p_article_fournisseur_id, p_article_reference_id, p_coefficient, p_qui, p_qui_id) : le retour en arrière JUSTE APRÈS un
--      refus (bouton « Annuler » de l'écran). Il recrée la suggestion lue juste avant par l'écran : même article, même article interne, même coefficient,
--      marquée « suggérée par l'IA » (suggere_par_ia = vrai, jamais validée). Sur le modèle de reprendre_suggestion (005), sans relire de refus.
--      Contrôles : « qui » obligatoire (qui_obligatoire) ; l'espace (sécurité par ligne : un article ou une référence d'un autre espace est invisible,
--      donc introuvable) ; l'article existe (article_introuvable) et il est libre (deja_rapproche) ; l'article interne existe (reference_introuvable) ;
--      le coefficient est un nombre de 0,000001 à 1 000 000 (coefficient_invalide) ; la référence et le coefficient sont ceux de la dernière ligne
--      « refus de suggestion » du journal de cet article (refus_introuvable sinon : on ne remet que ce qui a été refusé). Une référence désactivée par le refus est réactivée (journal
--      « reactivation (suggestion reprise) »). Journal « reprise de suggestion » (valeur DÉJÀ dans la liste fermée de 009 : rien à ajouter).
--   3. Droits : annuler_refus_suggestion au rôle porte SEULEMENT (l'écran et l'assistant : une personne agit, par l'action /action/annuler_refus_suggestion
--      de la porte). Jamais robot_reflets ni indicateurs : n8n ne l'appelle pas (même modèle que defaire_groupe en 029 et decider_facture en 022).
-- Aucune table, vue ni fonction supprimée ; aucune ligne d'un espace réécrite. Les refus déjà enregistrés restent tels quels : les libérer est un
-- script à part (outils/base/scripts/030-liberer-refus.sql), joué seulement avec le oui de Jérôme.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 023. Rejouable (create or replace).
-- Ne dépend d'aucune des migrations 024 à 029.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.refuser_suggestion(uuid, text, uuid)') is null
     or to_regprocedure('public.desactiver_reference_orpheline(uuid, text, uuid)') is null then
    raise exception '030 demande la migration 005';
  end if;
  if to_regprocedure('public.fermer_voie_n8n()') is null then
    raise exception '030 demande la migration 023';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Refuser : la suggestion part, aucune trace de refus en cours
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

-- ------------------------------------------------------------------ 2. Revenir en arrière juste après un refus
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

-- ------------------------------------------------------------------ 3. Droits : la personne (rôle porte) seulement
do $$ begin
  execute 'revoke all on function public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
