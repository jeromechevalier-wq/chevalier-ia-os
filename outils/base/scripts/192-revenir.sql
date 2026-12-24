-- 192 : RETOUR ARRIÈRE (pas une migration ; joué par le test 192). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE du carnet, de ses verdicts ni des comptes choisis : les liens remplacés restent tels quels.
--   Il rejoue 186 : sa carnet_noter_facture revient (corriger la première facture est de nouveau compté « autre choix »), avec ses phrases du mode d'emploi.
--   ENSUITE : rejouer, dans la même transaction, toute migration plus récente que 186 qui redéfinit une fonction de 186 (le rejeu de 186 remet les anciennes).
--   ORDRE : AVANT 186-revenir. Pour tout remettre : migrations/192_corriger_premiere_facture.sql.
do $$ begin
  if to_regprocedure('public.cle_facture_compte()') is null or not has_function_privilege('porte', 'public.carnet_noter_facture(uuid, uuid, text, uuid, text)', 'execute') then
    raise exception '192-revenir : la migration 186 n''est pas en service (192-revenir se joue avant 186-revenir)';
  end if;
end $$;
\ir ../migrations/186_compte_du_fournisseur.sql
