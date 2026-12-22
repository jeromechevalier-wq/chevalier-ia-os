-- 143 : COMPTAGE avant / après l'installation (pas une migration ; lecture seule). Compte propriétaire des tables, dans la MÊME transaction que l'installation :
--   begin; set local lock_timeout = '5s';  \ir scripts/143-comptage.sql  \ir migrations/143_corriger_sans_rouvrir.sql  \ir scripts/143-comptage.sql  (rollback pour la répétition à blanc, commit pour de bon)
-- Pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true) d'abord (la sécurité par ligne forcée limite aussi le compte propriétaire à l'espace posé).
-- 143 n'écrit AUCUNE ligne : les deux comptages doivent être identiques, table par table et espace par espace. Un écart : rollback, et rien n'est installé.
select t.table_nom, i.espace_id, i.lignes
  from (values ('factures_identite'), ('factures_scans'), ('factures_decisions'), ('factures_corrections'), ('lignes_facture_lues'), ('lignes_facture_articles'),
               ('affectations_achats'), ('journal_modifications')) t(table_nom)
  cross join lateral (
    select x.espace_id, count(*) as lignes
      from (select (to_jsonb(r) ->> 'espace_id') as espace_id from public.factures_identite r where t.table_nom = 'factures_identite'
            union all select (to_jsonb(r) ->> 'espace_id') from public.factures_scans r where t.table_nom = 'factures_scans'
            union all select (to_jsonb(r) ->> 'espace_id') from public.factures_decisions r where t.table_nom = 'factures_decisions'
            union all select (to_jsonb(r) ->> 'espace_id') from public.factures_corrections r where t.table_nom = 'factures_corrections'
            union all select (to_jsonb(r) ->> 'espace_id') from public.lignes_facture_lues r where t.table_nom = 'lignes_facture_lues'
            union all select (to_jsonb(r) ->> 'espace_id') from public.lignes_facture_articles r where t.table_nom = 'lignes_facture_articles'
            union all select (to_jsonb(r) ->> 'espace_id') from public.affectations_achats r where t.table_nom = 'affectations_achats'
            union all select (to_jsonb(r) ->> 'espace_id') from public.journal_modifications r where t.table_nom = 'journal_modifications') x
     group by x.espace_id) i
 order by t.table_nom, i.espace_id;
