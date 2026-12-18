-- 118 : ACCEPTER LES N HAUSSES D'UN COUP (spec « fiche fournisseur et négociation », §7 et §13 NG-12 ; PR NG1 ; base seule : aucun écran).
-- PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS 060 (decider_hausse) : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après, accord de Jérôme.
-- Aucune table, aucune vue, aucune colonne ; une seule fonction neuve ; aucune ligne existante n'est réécrite ; aucune fonction « security definer ». Rejouable.
--
-- Ce que fait ce fichier : UNE fonction neuve, accepter_hausses(p_hausses jsonb, p_qui text, p_qui_id uuid default null) rend jsonb.
--   - p_hausses = un tableau de 1 à 100 objets { article_fournisseur_id, date_prix_vu, prix_vu } (exactement ces trois clés) ; un lot peut mêler plusieurs fournisseurs ;
--   - elle appelle decider_hausse(article, 'acceptee', date, prix, qui, qui_id) pour chaque article (jamais recopiée : la règle métier reste écrite une seule fois) ;
--   - tout ou rien : un refus de decider_hausse (P0001) est relancé avec le MÊME detail (le code du refus) et hint = l'identifiant de l'article en cause ; l'exception
--     non rattrapée annule toute la transaction (aucune décision, aucune ligne de journal). Seul P0001 est attrapé : toute autre erreur (délai, droits, étreinte mortelle)
--     remonte telle quelle ;
--   - les articles sont traités dans l'ordre des identifiants (uuid) : deux lots lancés en même temps prennent les verrous de decider_hausse dans le même ordre ;
--   - elle rend { decision_ids : [identifiants, dans l'ordre REÇU], nb : nombre d'articles du lot } (nb compte les articles, pas les lignes écrites : un article déjà accepté
--     rend son identifiant sans rien écrire, comme le double clic de decider_hausse) ;
--   - la trace (decide_par, par_ou, une ligne de journal « creation » par article) est celle de decider_hausse : rien à écrire en plus.
-- Refus (P0001, detail) : qui_obligatoire, liste_vide, trop_d_articles, liste_invalide (élément mal formé : clé en trop ou absente, pas un objet, identifiant, date ou prix
-- illisible, date impossible), doublon (le même article deux fois, comparé en uuid), puis ceux de decider_hausse (prix_change, pas_en_hausse, aucun_achat, article_introuvable).
-- Un article EN NÉGOCIATION dans le lot : decider_hausse l'accepte et ARCHIVE sa décision « à négocier » (la négociation est close) ; décision de Jérôme du 18/12/2026 (option A,
-- « comme l'écran »). La base n'ajoute aucune garde.
-- Droits (modèle 113) : porte seule. n8n (robot_reflets), indicateurs, robot_courrier, robot_lecture : rien.
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 060. Après un rejeu de 007 (droits) : rejouer 118 (ses « revoke » reprennent ce que 007 redonne).
--   (2) Mesure avant l'installation : scripts/118-volume.sql (lecture seule, un passage par espace).
--   (3) Retour arrière : scripts/118-revenir.sql (retire la fonction ; aucune ligne n'est effacée).
-- Prouvée par le test 118_accepter_hausses.sql. Absent chez les clients : functions-plateforme/src/ n'a pas de dossier base/ (la porte des achats n'y existe pas) ; ligne dans
-- .github/A-FAIRE.md.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '118 demande la migration 060 (decider_hausse) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

create or replace function public.accepter_hausses(p_hausses jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_n integer; v_i integer; v_e jsonb; v_cle uuid; v_date date; v_prix numeric;
  v_cles uuid[] := '{}'; v_dates date[] := '{}'; v_prixs numeric[] := '{}'; v_dec uuid[];
  v_msg text; v_det text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Décision sur une hausse : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_hausses is null or jsonb_typeof(p_hausses) <> 'array' or jsonb_array_length(p_hausses) = 0 then
    raise exception 'Aucune hausse à accepter' using errcode = 'P0001', detail = 'liste_vide';
  end if;
  v_n := jsonb_array_length(p_hausses);
  if v_n > 100 then
    raise exception 'Pas plus de 100 hausses à la fois' using errcode = 'P0001', detail = 'trop_d_articles';
  end if;
  -- La forme de chaque élément, contrôlée AVANT toute conversion (une date impossible ou un prix texte ne donnent jamais une erreur brute).
  for v_e in select x from jsonb_array_elements(p_hausses) x loop
    if jsonb_typeof(v_e) <> 'object' or (select count(*) from jsonb_object_keys(v_e)) <> 3
       or not (v_e ? 'article_fournisseur_id') or not (v_e ? 'date_prix_vu') or not (v_e ? 'prix_vu')
       or jsonb_typeof(v_e -> 'article_fournisseur_id') <> 'string' or jsonb_typeof(v_e -> 'date_prix_vu') <> 'string' or jsonb_typeof(v_e -> 'prix_vu') <> 'number'
       or (v_e ->> 'article_fournisseur_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or (v_e ->> 'date_prix_vu') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'La liste des hausses est mal formée' using errcode = 'P0001', detail = 'liste_invalide';
    end if;
    begin
      v_date := (v_e ->> 'date_prix_vu')::date;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'La liste des hausses est mal formée' using errcode = 'P0001', detail = 'liste_invalide';
    end;
    v_cles := v_cles || (v_e ->> 'article_fournisseur_id')::uuid;
    v_dates := v_dates || v_date;
    v_prixs := v_prixs || (v_e ->> 'prix_vu')::numeric;
  end loop;
  if (select count(distinct c) from unnest(v_cles) c) <> v_n then
    raise exception 'Un article est deux fois dans la liste' using errcode = 'P0001', detail = 'doublon';
  end if;
  -- Les articles passent dans l'ordre des identifiants (mêmes verrous, même ordre) ; les identifiants rendus gardent l'ordre REÇU.
  v_dec := array_fill(null::uuid, array[v_n]);
  for v_i in select g from generate_series(1, v_n) g order by v_cles[g] loop
    begin
      v_dec[v_i] := public.decider_hausse(v_cles[v_i], 'acceptee', v_dates[v_i], v_prixs[v_i], p_qui, p_qui_id);
    exception when sqlstate 'P0001' then
      -- Le refus de decider_hausse remonte avec son code (detail) ; hint = l'article en cause. Tout est annulé.
      get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
      raise exception '%', v_msg using errcode = 'P0001', detail = v_det, hint = v_cles[v_i]::text;
    end;
  end loop;
  return jsonb_build_object('decision_ids', to_jsonb(v_dec), 'nb', v_n);
end $$;
comment on function public.accepter_hausses(jsonb, text, uuid) is 'Accepte d''un coup 1 à 100 hausses (tout ou rien) en appelant decider_hausse(…, acceptee, …) pour chaque article ; rend { decision_ids (ordre reçu), nb }. Porte seulement.';

-- Les droits (modèle 113 : 007 redonne tout ; ces « revoke » le reprennent à CHAQUE passage) : la porte seule.
do $$
begin
  execute 'revoke all on function public.accepter_hausses(jsonb, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  execute 'grant execute on function public.accepter_hausses(jsonb, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
