-- 167-comptage : combien de factures ont une réponse « Toute la facture » que leur chantier ne suit pas. LECTURE SEULE (annulée). Marche avant et après 167.
-- Compte d'administration, ESPACE PAR ESPACE : select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/167-comptage.sql
-- Aucun nom ni montant ne sort : seulement des nombres. ATTENDU : les mêmes nombres avant et après 167 (elle n'écrit rien) ; aucune ligne après le rattrapage, sauf « refusee » (figée).
do $$ begin
  if public.espace_courant() is null then raise exception '167-comptage : aucun espace posé'; end if;
end $$;
begin transaction read only;
select public.statut_de_facture(i.id) as statut, r.reponse, case when i.chantier_id is null then 'chantier vide' else 'autre chantier' end as sur_la_facture, count(*) as nombre
  from public.factures_identite i
  join lateral (select a.origine, a.reponse, a.chantier_id from public.affectations_achats a
                 where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'facture' order by a.ordre desc limit 1) r on r.origine = 'personne'
 where i.espace_id = public.espace_courant() and i.chantier_id is distinct from (case when r.reponse = 'chantier' then r.chantier_id end)
 group by 1, 2, 3 order by 1, 2, 3;
rollback;
