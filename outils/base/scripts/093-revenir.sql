-- 093 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table des IBAN reconnus, ses lignes, la vue, les fonctions, le cadenas et le registre restent. Il retire les droits de `porte` (et reprend ceux que 007 aurait rendus aux robots) : plus personne
-- ne reconnaît ni ne retire d'IBAN, plus rien ne les lit par la porte ; les lignes déjà écrites restent lisibles par le propriétaire. Jamais « retirer la table ».
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select, insert, update sur la table, select sur la vue et execute sur les fonctions : le retour arrière
-- est défait sans bruit (n8n retrouve aussi des droits, que le cadenas et les fonctions refusent quand même). Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/093_ibans_reconnus.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.ibans_reconnus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on public.v_ibans_reconnus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.reconnaitre_iban(uuid, text, text, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.retirer_iban_reconnu(uuid, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
