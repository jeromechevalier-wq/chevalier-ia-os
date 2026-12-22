-- 155 : COMPTAGE avant / après l'installation (pas une migration ; lecture seule). Compte propriétaire des tables, dans la MÊME transaction que l'installation :
--   begin; set local lock_timeout = '5s';  \ir scripts/155-comptage.sql  \ir migrations/155_rejetee_hors_prix_reference.sql  \ir scripts/155-comptage.sql  (rollback pour la répétition à blanc, commit pour de bon)
-- Pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true) d'abord (la sécurité par ligne forcée limite aussi le compte propriétaire à l'espace posé).
-- ATTENDU : « v_lignes_prix_reference / refusee » passe à 0 ; TOUTES les autres lignes sont identiques (155 n'écrit rien). Un autre écart : rollback, et rien n'est installé.
select current_setting('app.espace_id', true) as espace_id, x.objet, x.detail, x.lignes
  from (select 1 as rang, 'v_lignes_prix_reference' as objet, s.statut as detail, (select count(*) from public.v_lignes_prix_reference v where v.statut_facture = s.statut) as lignes
          from (values ('a_valider'), ('acceptee'), ('refusee')) s(statut)
        union all select 2, 'decisions_hausses', 'toutes', count(*) from public.decisions_hausses
        union all select 3, 'resultats_decisions', 'toutes', count(*) from public.resultats_decisions
        union all select 4, 'contestations', 'toutes', count(*) from public.contestations
        union all select 5, 'resultats_contestations', 'toutes', count(*) from public.resultats_contestations
        union all select 6, 'journal_modifications', 'toutes', count(*) from public.journal_modifications) x
 order by x.rang, x.detail;
