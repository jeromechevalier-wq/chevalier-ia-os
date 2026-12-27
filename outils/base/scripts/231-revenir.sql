-- 231 : RETOUR ARRIÈRE (pas une migration ; joué par le test 231). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : porte ne voit plus rien des e-mails envoyés et ne peut plus en réserver.
-- Les deux tables, leurs lignes, la vue, les fonctions, le cadenas et la règle « écran seulement » restent : rien n'est effacé. Pour tout remettre : migrations/231_courriels_envois.sql.
do $$ begin
  if to_regclass('public.courriels_envois') is null then raise exception '231-revenir : la migration 231 n''est pas installée'; end if;
end $$;
revoke all on public.courriels_envois, public.courriels_envois_issues, public.v_courriels_envois from porte;
revoke all on function public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer),
  public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint), public.courriel_lire_etat(integer) from porte;
