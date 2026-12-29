-- gabarit:verrou-debut
-- Module témoin : RETOUR ARRIÈRE de temoin.sql (modèle du retour arrière d'un module neuf ; joué par tester-temoin.mjs sur base jetable seulement). Rejouable.
-- gabarit:verrou-sinon
-- -- Module témoin : RETOUR ARRIÈRE de sa migration (joué par outils/base/tester-temoin.mjs sur base jetable). Rejouable.
-- gabarit:verrou-fin
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table, ses lignes, ses cadenas et sa règle de sécurité restent. Les droits de porte sont retirés (la table est fermée à tous)
-- et les deux gestes disparaissent. Pour tout remettre : temoin.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.temoin_fiches') is null then raise exception 'temoin-revenir : temoin.sql n''est pas installé'; end if;
end $$;
revoke all on public.temoin_fiches from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop function if exists public.temoin_ajouter(text, date, numeric);
drop function if exists public.temoin_retirer(uuid);
