-- 138-revenir : RETOUR ARRIÈRE de la migration 138 (statut des contrôles des factures). À jouer par le compte d'administration (rôle « migration »),
-- dans une transaction, sur la base d'un espace, SEULEMENT si les déclencheurs de 138 gênent l'écriture des factures.
-- Ce qu'il fait : (1) retire les déclencheurs « zy_controles_* » des tables sources (l'écriture des factures redevient exactement celle d'avant 138) ;
-- (2) retire à la porte et aux robots tous les droits sur les tables, vues et fonctions de 138 (le serveur lit alors « pas installé » et l'écran garde son calcul).
-- Ce qu'il ne fait PAS : il ne supprime AUCUNE ligne ni AUCUNE table (le statut, la file et le réglage restent, intacts, pour l'analyse).
-- Rejouer la migration 138 SEULE ne remet que ce qui est à elle. Elle ne remet NI le déclencheur de 142 (points acquittés), NI celui de 179 (liens avec les bons de livraison),
-- NI celui de 196 (deux factures différentes), NI ceux de 202 (agences) : après 138, rejouer 142, 179, 196 et 202, sinon ces écritures ne redemandent plus de contrôle.
-- Aucune ligne n'est perdue.
-- Rejouable : chaque étape vérifie l'existence de ce qu'elle retire.
do $$
declare t text; f record;
begin
  foreach t in array array['factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues', 'lignes_facture_corrigees', 'ibans_reconnus',
                           'factures_a_la_main', 'factures_meme_confirmes', 'fournisseurs', 'etablissements_fournisseur',
                           'factures_points_acquittes' /* 142 : son déclencheur vers la file (sans lui, un acquittement échouerait une fois les droits de la file retirés) */,
                           'achats_bl_liens' /* 179 : même raison pour un lien entre une facture et un bon de livraison */] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists zy_controles_ajout on public.%I', t);
      execute format('drop trigger if exists zy_controles_modification on public.%I', t);
    end if;
  end loop;
  -- 196 : son déclencheur « deux factures différentes » ajoute aussi dans la file (le rejouer après une réinstallation de 138).
  if to_regclass('public.factures_meme_refus') is not null then
    drop trigger if exists zy_meme_refus_recalcul on public.factures_meme_refus;
  end if;
  -- 202 : ses déclencheurs sur les agences ajoutent aussi dans la file.
  if to_regclass('public.etablissements_fournisseur') is not null then
    drop trigger if exists zy_controles_agence_ajout on public.etablissements_fournisseur;
    drop trigger if exists zy_controles_agence on public.etablissements_fournisseur;
  end if;
  foreach t in array array['factures_controles', 'factures_controles_a_refaire', 'factures_controles_reglage', 'factures_controles_etat', 'v_factures_controles_source'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from porte, robot_reflets, robot_lecture, robot_courrier, indicateurs', t);
    end if;
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_controles_ecrire', 'factures_controles_retirer', 'factures_controles_file_prendre', 'factures_controles_file_clore',
              'factures_controles_demander', 'factures_controles_noter_empreinte', 'regler_controles_factures_source', 'factures_controles_voie_permise') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, robot_lecture, robot_courrier, indicateurs', f.sig);
  end loop;
  raise notice '138-revenir : déclencheurs retirés, droits retirés ; aucune ligne supprimée';
end $$;
