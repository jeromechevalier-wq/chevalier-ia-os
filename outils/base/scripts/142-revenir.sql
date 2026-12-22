-- 142-revenir : RETOUR ARRIÈRE de la migration 142 (acquitter un point des contrôles d'une facture). Pas une migration ; joué par le test 142 (AB-9).
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable : chaque étape vérifie l'existence de ce qu'elle retire.
-- Ce qu'il fait : (1) retire le déclencheur vers la file de 138 (zy_controles_ajout de factures_points_acquittes) ; (2) retire à la porte (et à tout le monde) les droits sur la table,
-- les deux vues et les deux fonctions : le serveur répond « pas encore installé », l'écran garde ses contrôles comme avant.
-- Ce qu'il ne fait PAS : il ne supprime AUCUNE ligne ni AUCUNE table (le journal des acquittements reste, intact, pour l'analyse) ; il ne remet PAS la liste des demandes de 138
-- (« point_acquitte » y reste, sans effet : plus rien ne l'écrit).
-- Pour tout remettre : rejouer migrations/142_points_acquittes.sql (rejouable), sans rien perdre.
-- ATTENTION : un rejeu de 007 (droits) APRÈS ce retour arrière redonne des droits à `porte` (la garde refuse toujours les robots et l'écriture directe) : rejouer ce script.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
declare t text; f record;
begin
  if to_regclass('public.factures_points_acquittes') is not null then
    drop trigger if exists zy_controles_ajout on public.factures_points_acquittes;
  end if;
  foreach t in array array['factures_points_acquittes', 'v_factures_points_acquittes', 'v_factures_points_acquittes_journal'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from public, porte, robot_reflets, robot_lecture, robot_courrier, indicateurs', t);
    end if;
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_acquitter_point', 'factures_annuler_acquittement', 'factures_points_acquittes_garde') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, robot_lecture, robot_courrier, indicateurs', f.sig);
  end loop;
  raise notice '142-revenir : déclencheur et droits retirés ; aucune ligne supprimée';
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
