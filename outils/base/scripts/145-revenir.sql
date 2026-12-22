-- 145-revenir : RETOUR ARRIÈRE de la migration 145 (compter sans valider). Pas une migration ; joué par le test 145 (C14).
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable : chaque étape vérifie l'existence de ce qu'elle retire.
-- Ce qu'il fait : retire les deux déclencheurs de la règle d'ordre (affectations_achats, validations_ia), leurs deux fonctions, la vue v_factures_comptage, factures_compter,
-- assignations_ouvertes et l'interrupteur sans_validation_actif. Le serveur répond alors « pas encore installé », et l'ancien geste (accepter, rouvrir) marche comme avant.
-- Ce qu'il ne fait PAS : il ne touche AUCUNE décision déjà posée (une facture comptée le RESTE : elle garde son statut, son agence, ses rangements, sa ligne de journal) ;
-- il ne supprime aucune ligne d'aucune table.
-- Pour tout remettre : rejouer migrations/145_compter_sans_valider.sql (rejouable). ATTENTION : l'interrupteur renaît alors ÉTEINT (il faut le rallumer exprès).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
begin
  if to_regclass('public.affectations_achats') is not null then
    drop trigger if exists bb_affectations_achats_controles_d_abord on public.affectations_achats;
  end if;
  if to_regclass('public.validations_ia') is not null then
    drop trigger if exists bb_validations_ia_controles_d_abord on public.validations_ia;
  end if;
  drop function if exists public.affectations_achats_controles_d_abord();
  drop function if exists public.validations_ia_controles_d_abord();
  drop view if exists public.v_factures_comptage;
  drop function if exists public.factures_compter(uuid, uuid, text, uuid);
  drop function if exists public.assignations_ouvertes(uuid);
  drop function if exists public.sans_validation_actif();
  raise notice '145-revenir : déclencheurs, fonctions, vue et interrupteur retirés ; aucune décision touchée, aucune ligne supprimée';
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
