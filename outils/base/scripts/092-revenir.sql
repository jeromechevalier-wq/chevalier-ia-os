-- 092 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les trois tables du registre, leurs lignes, les trois vues, les fonctions et le registre restent. Il retire seulement les droits de `porte` : plus personne
-- n'écrit dans le registre, plus rien ne le lit par la porte, et la fonction de constat n'est plus appelable ; les lignes déjà écrites restent lisibles par le propriétaire.
-- Aucun déclencheur de la mesure (091) à retirer : 092 n'en pose aucun sur ses tables. La mesure de 091 et son « pourquoi » continuent de marcher (droits de `porte` sur ecarts_lecture, ecarts_causes
-- et v_ecarts_lecture inchangés).
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select, insert, update sur les tables, select sur les vues et execute sur les fonctions : le retour arrière
-- est défait sans bruit. Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/092_erreurs_connues.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.erreurs_connues, public.erreurs_connues_journal, public.erreurs_connues_ecarts from porte;
revoke all on public.v_erreurs_connues_correctifs, public.v_erreurs_connues_cas, public.v_erreurs_connues_etat from porte;
revoke all on function public.erreurs_constater_reapparition(uuid) from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
