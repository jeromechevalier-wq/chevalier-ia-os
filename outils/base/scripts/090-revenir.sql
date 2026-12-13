-- 090 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les tables, les colonnes, les vues et leurs lignes restent. Il retire seulement les droits de `porte` : plus personne ne lance de passe, n'écrit de lot,
-- de raison de l'IA ni de nature ; les lectures des lignes déjà écrites restent possibles pour le propriétaire.
-- GARDÉ exprès : les tables suggestions_ia_*, les colonnes raison_ia / confiance_ia / passe_ia_id / nature_*, fournisseurs.vend, les vues, le registre.
-- Pour tout remettre : migrations/090_suggestions_ia.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.suggestions_ia_passes, public.suggestions_ia_lots, public.suggestions_ia_lots_articles from porte;
revoke all on public.v_articles_nature, public.v_suggestions_ia_raisons, public.v_suggestions_ia_couts from porte;
revoke all on function public.articles_a_suggerer(integer, uuid), public.contexte_suggestion(uuid[]), public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid),
  public.articles_a_trier_nature(integer), public.proposer_nature_article(uuid, text, text, text, text), public.choisir_nature_article(uuid, text, text, uuid) from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
