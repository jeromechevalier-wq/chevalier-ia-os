-- 159-revenir : RETOUR ARRIÈRE de la migration 159 (compléter le SIREN d'une fiche fournisseur). Pas une migration ; joué par le test 159.
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Ce qu'il fait : retire la fonction completer_siren_fournisseur. Le serveur répond alors « pas disponible » (comme avant 159).
-- Ce qu'il ne fait PAS : UN SIREN DÉJÀ REMPLI NE SE RETIRE PAS (gardes de 002 et 020 : il ne change plus une fois connu). Le journal (journal_modifications, table fournisseurs,
-- avant vide / après) dit quelles fiches ont été complétées, quand et par qui.
-- Pour tout remettre : rejouer migrations/159_completer_siren_fournisseur.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.completer_siren_fournisseur(uuid, text, text, uuid);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
