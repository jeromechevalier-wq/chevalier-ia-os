-- 136 : RETOUR ARRIÈRE (pas une migration ; joué par le test AF5a : critère C10). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les écritures retenues restent dans leur table.
--   Il débranche la mémoire (le déclencheur posé sur affectations_achats) et retire à `porte` la lecture des deux vues et la fonction « Supprimer » : l'écran redevient celui
--   d'avant (aucune proposition, la section des Réglages dit « pas encore installé »), et affecter une facture marche comme avant.
--   Pour tout remettre : migrations/136_noms_chantiers_lus.sql (rejouable).
--   ATTENTION : un rejeu de 007 (droits) APRÈS ce retour arrière redonne les vues et la fonction à `porte` ; rejouer ce script.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
begin
  if to_regclass('public.affectations_achats') is not null then
    drop trigger if exists zz_noms_chantiers_lus_retenir on public.affectations_achats;
    -- 166 (« Toute la facture ») : ses déclencheurs aussi, sinon choisir un chantier serait REFUSÉ si scripts/166-revenir.sql n'a pas été joué avant (`porte` n'écrit plus la table).
    drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.affectations_achats;
    drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.factures_identite;
  end if;
  if to_regclass('public.v_chantiers_lus_bons') is not null then revoke all on public.v_chantiers_lus_bons from porte, robot_reflets, indicateurs; end if;
  if to_regclass('public.v_noms_chantiers_lus') is not null then revoke all on public.v_noms_chantiers_lus from porte, robot_reflets, indicateurs; end if;
  if to_regprocedure('public.retirer_nom_chantier_lu(uuid)') is not null then revoke all on function public.retirer_nom_chantier_lu(uuid) from porte, robot_reflets, indicateurs; end if;
  if to_regclass('public.noms_chantiers_lus') is not null then revoke insert, update on public.noms_chantiers_lus from porte; end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
