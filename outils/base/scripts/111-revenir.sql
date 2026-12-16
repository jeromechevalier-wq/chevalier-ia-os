-- 111 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant.
-- Retire le repère : le serveur répond alors « pas installée » (aucun appel payé). JUSTE APRÈS ce fichier, dans la même transaction : rejouer migrations/089_relecture_a_fond.sql (le cadenas
-- d'avant) ET, si 105 est installée, migrations/105_historique_facture.sql (la vue d'historique d'avant ; un scan « relecture:identite » déjà écrit s'y lira alors comme une lecture).
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les scans « relecture:identite » déjà écrits restent (ajout seul) ; pour remettre une facture : scripts/111-revenir-facture.sql AVANT ce fichier.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.relecture_identite();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
