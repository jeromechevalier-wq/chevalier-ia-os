-- 109 : RETOUR ARRIÈRE (pas une migration ; joué par le test 109). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les marques déjà posées restent (un lot s'annule toujours par
-- annuler_traitee_ia_bloc de 104).
--   Il retire à `porte` le droit d'appeler les trois fonctions de l'ordre « toutes les factures restantes » : plus d'essai ni d'ordre de ce genre (le serveur répond « pas encore
--   installé »). L'ordre par date de 104 et l'annulation d'un lot marchent comme avant. Le cadenas complété reste : sans la fonction, sa branche « toutes restantes » ne sert plus.
-- ATTENTION : un rejeu de 007 après ce retour arrière redonne ces droits à porte : rejouer alors ce retour arrière.
-- Pour tout remettre : migrations/109_ordre_bloc_restantes.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke execute on function public.factures_bloc_restantes_candidates_ia(uuid), public.factures_bloc_restantes_ia(uuid), public.empreinte_bloc_restantes_ia(uuid, uuid[]), public.essayer_traitee_ia_bloc_restantes(uuid),
  public.marquer_traitee_ia_bloc_restantes(uuid, text) from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
