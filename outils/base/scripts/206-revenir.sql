-- RETOUR ARRIÈRE de 206 (« Supprimer » avec une trace). Sauvegarde avant ; une transaction. Rien n'est effacé : les lignes d'achats_suppressions restent.
-- Effet : les pièces supprimées réapparaissent (les factures restent REJETÉES, à remettre par « Annuler le rejet ») ; les quatre gestes sont refusés.
-- Rejouer 206 remet tout en place, avec la même trace.
create or replace view public.v_achats_supprimes with (security_invoker = true) as
select case when s.facture_id is not null then 'facture' else 'bl' end as objet_type, coalesce(s.facture_id, s.bl_recu_id) as objet_id, s.facture_id, s.bl_recu_id, s.cree_le as supprime_le, s.cree_par as supprime_par, s.raison, s.rejet_pose, s.fournisseur, s.numero, s.date_piece, s.montant_ttc, s.nom_fichier, s.type_document
  from public.achats_suppressions s
 where false;   -- plus rien n'est caché : toutes les vues et la garde des décisions lisent celle-ci
revoke execute on function public.supprimer_facture(uuid, text, text, uuid), public.remettre_facture(uuid, text, uuid), public.supprimer_bl(uuid, text, text, uuid), public.remettre_bl(uuid, text, uuid) from porte;
