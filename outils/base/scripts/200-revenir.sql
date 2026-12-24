-- 200 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Retire la vue « même facture payée » (plus d'alerte ni de bouton à l'écran) et ferme le geste « Reporter le paiement ».
-- GARDE la liste des actions, l'historique, les reports déjà faits et les lignes retirées.
-- Pour tout remettre : migrations/200_tresorerie_reporter_paiement.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin perform set_config('lock_timeout', '5s', true); end $$;

drop view if exists public.tresorerie_v_meme_payee;
do $$ begin
  if to_regprocedure('public.tresorerie_reporter_paiement(uuid,uuid)') is not null then
    revoke execute on function public.tresorerie_reporter_paiement(uuid, uuid) from porte;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
