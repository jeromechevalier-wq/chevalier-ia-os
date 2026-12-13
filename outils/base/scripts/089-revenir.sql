-- 089 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant.
-- Rend le cadenas d'avant (rejouer migrations/074_correction_facture_entete.sql juste après ce fichier), retire les deux fonctions et le droit de lecture des deux colonnes de coûts.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les scans « relecture:fond » déjà écrits restent (ajout seul), les anciennes lignes archivées restent archivées.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.relecture_fond_remplacer_lignes(uuid, jsonb, text);
drop function if exists public.relecture_fond();
revoke select (workflow, cout_eur) on public.couts_ia from robot_lecture;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
