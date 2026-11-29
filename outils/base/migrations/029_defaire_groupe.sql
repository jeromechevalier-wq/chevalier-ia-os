-- 029 : « défaire le groupe » en un seul geste, et plus jamais un groupe réduit à 1 article (Achats, Articles, PR A43 b du 29/11/2026, « piste 1 »).
--
-- Un « groupe » = les articles fournisseurs dont le rapprochement VALIDÉ vise une même référence (articles_reference).
-- Avant : l'écran défaisait un groupe en appelant dissocier_rapprochement une fois par article, l'un après l'autre. Une panne au milieu laissait un
-- groupe d'UN seul article validé (« Groupe · 1 »), ce qui n'a pas de sens.
--
-- Ce que fait ce fichier :
--   1. defaire_groupe(p_article_reference_id, p_article_fournisseur_ids, p_qui, p_qui_id) : dissocie D'UN COUP, dans la même transaction, les articles
--      dont le rapprochement validé vise cette référence. p_article_fournisseur_ids = les articles que la personne a VUS et confirmés (la photo de
--      l'écran à l'ouverture de la fenêtre) : si les articles validés de la référence ne sont pas EXACTEMENT ceux-là (un en plus, un en moins),
--      refus groupe_a_relire et rien ne bouge (correction après la relecture Fable du 29/11/2026 : on ne dissocie jamais un article que la personne
--      n'a pas vu). Mêmes contrôles que dissocier_rapprochement : « qui » obligatoire (qui_obligatoire), l'espace (sécurité par ligne :
--      une référence d'un autre espace est invisible, donc introuvable), le statut validé (une référence qui n'a que des suggestions de l'IA :
--      rapprochement_non_valide ; rien du tout : rapprochement_introuvable). Une ligne « dissociation » au journal POUR CHAQUE article (même forme que
--      dissocier_rapprochement), puis la référence se désactive si plus aucun rapprochement ne la vise (desactiver_reference_orpheline de 005).
--      Les suggestions de l'IA sur la même référence ne sont pas touchées (elles se refusent avec refuser_suggestion, comme avant).
--   2. dissocier_rapprochement (même signature qu'en 005) refuse un retrait qui laisserait EXACTEMENT 1 article validé sur la référence :
--      code groupe_un_seul_article. Restent permis : un groupe de 3 ou plus qui perd un article, un article seul sur sa référence (« Seul ») qu'on dissocie.
--      Les deux fonctions prennent d'abord le verrou de la référence (articles_reference … for update), puis celui des rapprochements : deux
--      dissociations en même temps sur un groupe de 3 ne peuvent pas le laisser à 1, et l'ordre des verrous est le même partout (pas d'interblocage).
--   3. Droits : defaire_groupe au rôle porte SEULEMENT (l'écran et l'assistant : une personne agit, par l'action /action/defaire_groupe de la porte).
--      Jamais robot_reflets ni indicateurs : cette fonction n'a jamais existé sur l'ancienne voie de n8n, elle n'y entre pas (même modèle que
--      decider_facture en 022). Le « revoke … from robot_reflets » tient au rejeu, car il est joué après 007.
-- Aucune table ni colonne nouvelle : le mode d'emploi (013) n'a rien à apprendre. Aucune ligne d'un espace n'est réécrite.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 023. Rejouable (create or replace).
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.desactiver_reference_orpheline(uuid, text, uuid)') is null
     or to_regprocedure('public.dissocier_rapprochement(uuid, text, uuid)') is null then
    raise exception '029 demande la migration 005';
  end if;
  if to_regprocedure('public.fermer_voie_n8n()') is null then
    raise exception '029 demande la migration 023';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Défaire tout un groupe, d'un seul coup
-- Première version de cette PR (jamais installée) : sans la liste des articles attendus. Retirée pour qu'une base d'essai n'en garde pas deux.
drop function if exists public.defaire_groupe(uuid, text, uuid);
create or replace function public.defaire_groupe(p_article_reference_id uuid, p_article_fournisseur_ids uuid[], p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.rapprochements_articles%rowtype; v_n integer := 0; v_attendus uuid[]; v_valides uuid[];
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Défaire le groupe : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Le verrou de la référence d'abord (même ordre que dissocier_rapprochement), puis ceux de ses rapprochements en cours.
  perform 1 from public.articles_reference a where a.id = p_article_reference_id for update;
  perform 1 from public.rapprochements_articles_tous r where r.article_reference_id = p_article_reference_id and r.archive_le is null
   order by r.article_fournisseur_id for update;
  if not exists (select 1 from public.rapprochements_articles r where r.article_reference_id = p_article_reference_id) then
    raise exception 'Défaire le groupe : aucun rapprochement pour cet article de référence' using errcode = 'P0001', detail = 'rapprochement_introuvable';
  end if;
  if not exists (select 1 from public.rapprochements_articles r where r.article_reference_id = p_article_reference_id and r.valide_le is not null) then
    raise exception 'Défaire le groupe : ces rapprochements ne sont pas validés (ce sont des suggestions : on les refuse)' using errcode = 'P0001', detail = 'rapprochement_non_valide';
  end if;
  -- Les articles validés de la référence doivent être EXACTEMENT ceux que la personne a vus (ni un en plus, ni un en moins).
  select coalesce(array_agg(distinct x order by x), '{}') into v_attendus from unnest(coalesce(p_article_fournisseur_ids, '{}'::uuid[])) x where x is not null;
  select coalesce(array_agg(r.article_fournisseur_id order by r.article_fournisseur_id), '{}') into v_valides
    from public.rapprochements_articles r where r.article_reference_id = p_article_reference_id and r.valide_le is not null;
  if v_attendus is distinct from v_valides then
    raise exception 'Défaire le groupe : le groupe a changé depuis que la personne l''a vu' using errcode = 'P0001', detail = 'groupe_a_relire';
  end if;
  for v_r in select r.* from public.rapprochements_articles r
              where r.article_reference_id = p_article_reference_id and r.valide_le is not null order by r.article_fournisseur_id loop
    update public.rapprochements_articles_tous set archive_le = now() where article_fournisseur_id = v_r.article_fournisseur_id and archive_le is null;
    perform public.journaliser_modification('rapprochements_articles', v_r.article_fournisseur_id, 'dissociation', p_qui, p_qui_id, to_jsonb(v_r), null);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'Défaire le groupe : ces rapprochements ne sont pas validés (ce sont des suggestions : on les refuse)' using errcode = 'P0001', detail = 'rapprochement_non_valide';
  end if;
  perform public.desactiver_reference_orpheline(p_article_reference_id, p_qui, p_qui_id);
end $$;

-- ------------------------------------------------------------------ 2. Dissocier un article : jamais un groupe laissé à 1 article
create or replace function public.dissocier_rapprochement(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.rapprochements_articles%rowtype; v_ref uuid; v_restants integer;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Dissociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- La référence visée (sans verrou), pour prendre son verrou AVANT celui du rapprochement (même ordre que defaire_groupe).
  select r.article_reference_id into v_ref from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  if not found then
    raise exception 'Dissociation : aucun rapprochement pour cet article' using errcode = 'P0001', detail = 'rapprochement_introuvable';
  end if;
  perform 1 from public.articles_reference a where a.id = v_ref for update;
  perform 1 from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_article_fournisseur_id and r.archive_le is null for update;
  select r.* into v_r from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  -- Relu sous verrou : disparu ou passé sur une autre référence entre-temps, la liste de l'écran n'est plus la bonne.
  if not found or v_r.article_reference_id is distinct from v_ref then
    raise exception 'Dissociation : aucun rapprochement pour cet article' using errcode = 'P0001', detail = 'rapprochement_introuvable';
  end if;
  if v_r.valide_le is null then
    raise exception 'Dissociation : ce rapprochement n''est pas validé (c''est une suggestion : on la refuse)' using errcode = 'P0001', detail = 'rapprochement_non_valide';
  end if;
  -- A43 b : les AUTRES articles validés de la référence. S'il en resterait exactement 1, c'est tout le groupe qu'il faut défaire.
  select count(*)::int into v_restants from public.rapprochements_articles r
   where r.article_reference_id = v_ref and r.valide_le is not null and r.article_fournisseur_id <> p_article_fournisseur_id;
  if v_restants = 1 then
    raise exception 'Dissociation : il ne resterait qu''un seul article dans ce groupe ; on défait tout le groupe à la place'
      using errcode = 'P0001', detail = 'groupe_un_seul_article';
  end if;
  update public.rapprochements_articles_tous set archive_le = now() where article_fournisseur_id = p_article_fournisseur_id and archive_le is null;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'dissociation', p_qui, p_qui_id, to_jsonb(v_r), null);
  perform public.desactiver_reference_orpheline(v_r.article_reference_id, p_qui, p_qui_id);
end $$;

-- ------------------------------------------------------------------ 3. Droits : la personne (rôle porte) seulement
do $$ begin
  execute 'revoke all on function public.defaire_groupe(uuid, uuid[], text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.defaire_groupe(uuid, uuid[], text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
