-- Retour arrière de 228 : retire tous les droits du rôle `robot_comptage` (le rôle reste, sans aucun droit : il est commun à toute l'instance).
revoke all on public.factures_identite, public.etablissements_fournisseur, public.fournisseurs, public.v_factures_test, public.factures_decisions, public.achats_suppressions, public.achats_bl_recus, public.couts_ia from robot_comptage;
revoke select (id, espace_id, cree_le, test, etablissement_id, fournisseur_id, fournisseur_siren) on public.factures_identite from robot_comptage;
revoke select (id, espace_id, fournisseur_id) on public.etablissements_fournisseur from robot_comptage;
revoke select (id, espace_id, siren, essai) on public.fournisseurs from robot_comptage;
revoke select (espace_id, facture_id, rang, decision) on public.factures_decisions from robot_comptage;
revoke select (espace_id, facture_id, bl_recu_id, geste, ordre) on public.achats_suppressions from robot_comptage;
revoke select (id, espace_id, recu_le) on public.achats_bl_recus from robot_comptage;
revoke select (espace_id, cree_le, cout_eur) on public.couts_ia from robot_comptage;
revoke execute on function public.espace_courant(), public.espace_obligatoire() from robot_comptage;
revoke usage on schema public from robot_comptage;
