-- 104 : RETOUR ARRIÈRE (pas une migration ; joué par le test R1). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les tables propositions_ia, validations_ia et marques_traitee_ia restent, avec
-- toutes leurs lignes (ajout seul).
--   Il retire à `porte` : le droit d'AJOUTER sur les trois tables, le droit de LIRE les deux vues (factures_cases_ia, factures_etat_ia) et le droit d'appeler les fonctions
--   qui écrivent ou essaient : plus aucune case n'est posée ni validée, plus aucun ordre en bloc. L'arrivée d'une facture continue (l'appel des cases est protégé et n'échoue
--   jamais). Le serveur ne voit plus les vues (son catalogue ne liste que ce que `porte` peut lire) : l'état affiché revient aux mots d'avant (repli de etat-ia.js).
--   ATTENTION : le serveur garde son catalogue en cache 5 minutes ; pendant ces 5 minutes au plus, la fiche d'une facture peut échouer (vue encore listée mais plus lisible).
--   Jouer ce script en dehors des heures de travail, ou attendre 5 minutes avant de vérifier.
-- GARDÉ exprès : les tables, leurs lignes, les vues elles-mêmes, le registre. Pour tout remettre : migrations/104_etat_factures_ia.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke insert on public.propositions_ia, public.validations_ia, public.marques_traitee_ia from porte;
revoke select on public.factures_cases_ia, public.factures_etat_ia from porte;
revoke execute on function public.poser_cases_facture_ia(uuid, text), public.assurer_cases_facture(uuid, text), public.rattraper_cases_factures(integer), public.valider_cases_ia(uuid, jsonb),
  public.essayer_traitee_ia_bloc(date, uuid), public.marquer_traitee_ia_bloc(date, uuid, text), public.annuler_traitee_ia_bloc(uuid) from porte;
-- Un ancien déclencheur de la première version de 104 (report du chantier), s'il existait encore.
drop trigger if exists zz_reporter_chantier_ia on public.factures_decisions;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
