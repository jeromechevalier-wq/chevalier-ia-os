-- Retour arrière de 245 (tâche d'une facture). Aucune ligne n'est effacée : la table et ses colonnes restent ; la porte d'écriture, la vue et les déclencheurs sont retirés.
-- Le code marche sans eux (aucune case « Tâche »). Une transaction.
drop trigger if exists zz_affectation_taches_suivre on public.affectations_achats;
drop trigger if exists zz_affectation_taches_cadre on public.factures_identite;
drop function if exists public.affectation_taches_suivre();
drop function if exists public.affecter_tache(uuid, text, text, uuid, integer, text, text, bigint, text, uuid);
drop function if exists public.affectation_chantier_de(uuid, text, text, uuid);
drop view if exists public.v_affectation_taches;
