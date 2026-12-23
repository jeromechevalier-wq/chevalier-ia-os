-- 164 : COMPTAGE (pas une migration ; lecture seule ; un espace à la fois : poser app.espace_id avant). À jouer AVANT 164 (après 160 et 161), puis APRÈS le premier passage de nuit.
-- Une ligne par négociation réglée et PAS terminée dont l'avoir va baisser : son avoir rangé, le nombre de factures en attente qui en sortiront parce qu'une facture déjà comptée pour le même article réclame
-- leur clé, et le montant HT de leurs lignes. Aucune ligne : rien ne change. Après le passage de nuit, les mêmes lignes sortent, avec un avoir_range plus bas.
with n as materialized (
  select d.id as decision_id, d.article_fournisseur_id, r.date_reference
    from public.negociations_references r join public.decisions_hausses d on d.id = r.decision_id and d.espace_id = r.espace_id
   where r.espace_id = public.espace_courant() and r.archive_le is null and d.archive_le is null
), l as materialized (
  select n.decision_id, l0.facture_id, sum(l0.montant_ht) as montant_ht
    from n join public.lignes_facture l0 on l0.article_fournisseur_id = n.article_fournisseur_id and l0.quantite > 0 and l0.montant_ht > 0
    join public.v_td_factures f on f.facture_id = l0.facture_id and f.statut = 'a_valider' and f.type_document = 'facture' and not f.date_future and f.date_ref >= n.date_reference
   group by n.decision_id, l0.facture_id
), k as materialized (
  -- La copie comptée doit être dans les achats comptés de l'article (mêmes conditions que carnets_achats_article) : sinon la fiche en attente reste.
  select x.decision_id, x.facture_id from (select distinct l.decision_id, l.facture_id, n.article_fournisseur_id from l join n on n.decision_id = l.decision_id) x
   where exists (select 1 from public.fiches_reclamant_cle(x.facture_id) r
                   join public.v_td_factures f on f.facture_id = r.facture_id and f.statut = 'acceptee' and f.type_document = 'facture' and not f.date_future
                   join public.lignes_facture l1 on l1.facture_id = r.facture_id and l1.article_fournisseur_id = x.article_fournisseur_id and l1.quantite > 0 and l1.montant_ht > 0)
)
select l.decision_id, v.total_euros as avoir_range, count(*) as nb_factures_en_double, sum(l.montant_ht) as montant_en_double
  from l join k on k.facture_id = l.facture_id and k.decision_id = l.decision_id join public.v_carnets_negociations v on v.decision_id = l.decision_id
 where v.date_arret is null
 group by l.decision_id, v.total_euros
 order by l.decision_id;
