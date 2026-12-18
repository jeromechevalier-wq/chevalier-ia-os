-- 121 : RETOUR ARRIÈRE (pas une migration ; joué par le test 121). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les marques « saisie à la main » et les refus déjà écrits restent (ajout seul),
-- ainsi que leurs tables, leur cadenas et les corrections déjà posées sur les factures (elles restent lisibles).
--   Il retire à `porte` le droit d'appeler les fonctions de saisie et de refus, et de lire les deux vues : le serveur répond « pas encore installé ».
--   ATTENTION : un rejeu de 007 (droits) APRÈS ce retour arrière redonne à `porte` les fonctions et les vues ; les robots restent refusés par la fonction elle-même. Après un rejeu de 007, rejouer ce script.
-- Pour tout remettre : migrations/121_facture_a_la_main.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
declare f text;
begin
  foreach f in array array['factures_saisir_main(uuid, numeric, date, uuid, numeric)', 'factures_refuser_meme(uuid, uuid)', 'facture_est_a_reclamer(uuid)'] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke all on function public.%s from porte', f);
    end if;
  end loop;
  if to_regclass('public.v_factures_a_reclamer') is not null then revoke all on public.v_factures_a_reclamer from porte, robot_reflets, indicateurs; end if;
  if to_regclass('public.v_factures_meme_possible') is not null then revoke all on public.v_factures_meme_possible from porte, robot_reflets, indicateurs; end if;
  if to_regclass('public.factures_a_la_main') is not null then revoke insert on public.factures_a_la_main from porte; end if;
  if to_regclass('public.factures_meme_refus') is not null then revoke insert on public.factures_meme_refus from porte; end if;
end $$;
