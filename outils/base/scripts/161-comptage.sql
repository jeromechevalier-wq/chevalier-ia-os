-- 161 : COMPTAGE (pas une migration ; lecture seule ; un espace à la fois : poser app.espace_id avant). À jouer AVANT 161, puis APRÈS le premier passage de nuit.
-- Une ligne par négociation réglée : son avoir rangé aujourd'hui, et le nombre et le montant HT des lignes « a_valider » de l'article depuis la date de référence (non comptées avant
-- 161). nb_lignes_en_attente = 0 : son avoir ne bougera pas (sauf si son prix de référence vient d'une facture en attente plus ancienne).
-- Une négociation TERMINÉE (un résultat noté : son carnet a une date d'arrêt) est FIGÉE : son avoir ne bougera pas, quel que soit nb_lignes_en_attente.
select v.decision_id, v.etat, v.prix_reference, v.total_euros as avoir_range, count(l.id) as nb_lignes_en_attente, coalesce(sum(l.montant_ht), 0) as montant_en_attente
  from public.v_carnets_negociations v
  join public.decisions_hausses d on d.id = v.decision_id
  join public.negociations_references n on n.decision_id = d.id and n.archive_le is null
  left join (select l0.id, l0.montant_ht, l0.article_fournisseur_id, f.date_ref
               from public.v_td_factures f join public.lignes_facture l0 on l0.facture_id = f.facture_id and l0.quantite > 0 and l0.montant_ht > 0
              where f.statut = 'a_valider' and f.type_document = 'facture' and not f.date_future) l
         on l.article_fournisseur_id = d.article_fournisseur_id and l.date_ref >= n.date_reference
 group by v.decision_id, v.etat, v.prix_reference, v.total_euros
 order by v.decision_id;
