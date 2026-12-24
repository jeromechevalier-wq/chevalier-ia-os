-- 182 : « CONTRÔLES PASSÉS » ALLUMÉ D'OFFICE SUR UNE BASE NEUVE (décision du propriétaire, 23/12/2026 : « Accepter » n'existe plus, sans bouton de remplacement).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction.
--
-- Le besoin : 145 crée l'interrupteur `sans_validation_actif()` ÉTEINT. Tant qu'il l'est, factures_compter refuse (« pas_allume ») : dans un nouvel espace, aucune facture ne
--   pourrait compter, puisque le bouton « Accepter » n'existe plus. Une base neuve naît donc ALLUMÉE.
-- La règle : la base est NEUVE quand la table des factures n'a jamais rien rangé (taille physique nulle). On ne compte pas les lignes : la sécurité par ligne forcée rendrait
--   zéro partout pour le compte qui installe, et une base pleine passerait pour vide. La taille, elle, ne dépend ni de l'espace posé ni des droits.
-- Une base qui a (ou a eu) une facture garde son interrupteur tel qu'il est, ALLUMÉ ou ÉTEINT : un espace existant ne change jamais tout seul (un avis le dit s'il est éteint).
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune ligne, aucun droit ; seule la réponse de l'interrupteur change, et seulement sur une base neuve.
-- MIGRATION DEMANDÉE (refus clair sinon) : 145. Rejouable : un interrupteur allumé le reste. Après un retour arrière de 145 puis son rejeu, une base qui a des factures reste éteinte.
-- Retour arrière : scripts/182-revenir.sql. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 182_controles_passes_base_neuve.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.sans_validation_actif()') is null or to_regclass('public.factures_identite') is null then
    raise exception '182 demande la migration 145 (compter sans valider) : installer 145 d''abord';
  end if;
  if public.sans_validation_actif() then
    return;   -- déjà allumé : rien à faire
  end if;
  if pg_relation_size('public.factures_identite'::regclass) = 0 then
    execute 'create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$';
  else
    raise notice '182 : cette base a déjà des factures et son interrupteur est éteint : il le reste (l''allumer est une décision du propriétaire)';
  end if;
end $$;
comment on function public.sans_validation_actif() is 'L''interrupteur « plus de validation » de cet espace : allumé d''office sur une base neuve (182) ; dans une base qui avait déjà des factures, allumé seulement par l''orchestrateur, avec l''accord du propriétaire. Allumé : une facture compte quand ses contrôles sont passés et son agence choisie (factures_compter), et les assignations attendent les contrôles.';

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
