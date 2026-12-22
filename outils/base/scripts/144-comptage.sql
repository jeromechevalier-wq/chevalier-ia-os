-- 144 : COMPTAGE avant / après l'installation (pas une migration ; lecture seule). Compte propriétaire des tables, dans la MÊME transaction que l'installation :
--   begin; set local lock_timeout = '5s';  \ir scripts/144-comptage.sql  \ir migrations/144_corriger_ligne_sans_rouvrir.sql  \ir scripts/144-comptage.sql  (rollback pour la répétition à blanc, commit pour de bon)
-- Pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true) d'abord (la sécurité par ligne forcée limite aussi le compte propriétaire à l'espace posé).
-- 144 n'écrit AUCUNE ligne : les deux comptages doivent être identiques, table par table et espace par espace. Un écart : rollback, et rien n'est installé.
select t.table_nom, i.espace_id, i.lignes
  from (values ('factures_identite'), ('factures_decisions'), ('factures_corrections'), ('lignes_facture_lues'), ('lignes_facture_corrigees'), ('lignes_facture_articles'),
               ('articles_fournisseur'), ('journal_modifications')) t(table_nom)
  cross join lateral (
    select x.espace_id, count(*) as lignes
      from (select (to_jsonb(r) ->> 'espace_id') as espace_id from public.factures_identite r where t.table_nom = 'factures_identite'
            union all select (to_jsonb(r) ->> 'espace_id') from public.factures_decisions r where t.table_nom = 'factures_decisions'
            union all select (to_jsonb(r) ->> 'espace_id') from public.factures_corrections r where t.table_nom = 'factures_corrections'
            union all select (to_jsonb(r) ->> 'espace_id') from public.lignes_facture_lues r where t.table_nom = 'lignes_facture_lues'
            union all select (to_jsonb(r) ->> 'espace_id') from public.lignes_facture_corrigees r where t.table_nom = 'lignes_facture_corrigees'
            union all select (to_jsonb(r) ->> 'espace_id') from public.lignes_facture_articles r where t.table_nom = 'lignes_facture_articles'
            union all select (to_jsonb(r) ->> 'espace_id') from public.articles_fournisseur r where t.table_nom = 'articles_fournisseur'
            union all select (to_jsonb(r) ->> 'espace_id') from public.journal_modifications r where t.table_nom = 'journal_modifications') x
     group by x.espace_id) i
 order by t.table_nom, i.espace_id;
