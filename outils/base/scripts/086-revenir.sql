-- 086 : RETOUR ARRIÈRE (pas une migration ; joué par le test 86). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme
-- et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE ni aucune colonne.
--   Il retire seulement les trois contraintes de forme de 086 (comptes_lus_par_ia, comptes_non_lus, modele_lecture) : plus rien ne vérifie ces colonnes.
-- GARDÉ exprès : les trois colonnes et TOUTES leurs valeurs (« valeur lue par l'IA : l'origine reste en base »), les valeurs lues (lecteur « ia », modèle) et leur mode d'emploi.
-- Le code du serveur voit toujours 086 comme installée tant que la colonne comptes_lus_par_ia existe : pour que les balances PDF redeviennent « gardées sans lecture », il faut retirer la colonne à
-- la main, avec l'accord de Jérôme (c'est perdre l'origine des lectures : à ne faire qu'en connaissance de cause). Pour réinstaller les contraintes : migrations/086_previsionnel_balance_pdf.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_comptes_ia;
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_comptes_non_lus;
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_modele_lecture;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
