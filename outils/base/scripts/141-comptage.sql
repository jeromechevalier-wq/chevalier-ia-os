-- 141-comptage : les COMPTAGES avant / après l'installation de 141 dans un espace (règle du 15/12 : comptages identiques), et, avant un lot réel, combien de factures
-- entreraient dans le « mélange » (une ligne touchée gardée, les autres remplacées). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro. Dans psql, pour chaque espace de la maison :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/141-comptage.sql
-- Le script s'arrête si aucun espace n'est posé (même garde que 108-avant.sql).
-- 141 n'écrit aucune ligne : tous les nombres de la partie 1 doivent être identiques avant et après. Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres.
do $$ begin
  if public.espace_courant() is null then
    raise exception '141-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
-- 1. Les tables que la relecture par le code lit ou écrit : identiques avant et après l'installation.
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_scans', count(*) from public.factures_scans
union all select 'lignes_facture_lues', count(*) from public.lignes_facture_lues
union all select 'lignes_facture_lues (en cours)', count(*) from public.lignes_facture_lues where archive_le is null
union all select 'lignes_facture_articles', count(*) from public.lignes_facture_articles
union all select 'lignes_facture_articles (en cours)', count(*) from public.lignes_facture_articles where archive_le is null
union all select 'lignes_facture_corrigees', count(*) from public.lignes_facture_corrigees
union all select 'affectations_achats', count(*) from public.affectations_achats
union all select 'decisions_hausses', count(*) from public.decisions_hausses
union all select 'contestations', count(*) from public.contestations
union all select 'journal_modifications (lignes_facture)', count(*) from public.journal_modifications where table_nom = 'lignes_facture'
order by 1;
-- Relecture Fable du 22/12, détail 10 : la relecture ne regarde pas negociations_references (table de 137) ; son nombre de lignes est relevé ici pour que « table vide »
-- soit un relevé daté. À part, et sans erreur si 137 n'est pas dans la base (vide = table absente).
select 'negociations_references' as quoi,
       case when to_regclass('public.negociations_references') is not null
            then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.negociations_references', false, true, '')))[1]::text::bigint end as nombre;
select case when to_regprocedure('public.ligne_lue_touchee(uuid)') is null then 'ligne_lue_touchee : absente (avant 141)' else 'ligne_lue_touchee : présente' end as etat;
-- 2. Avant un lot réel : les factures qui ont des lignes en cours, par statut. « toute_la_facture_gardee » : ligne ajoutée à la main, contestation, décision de hausse née de
-- la facture, saisie à la main (141 n'y change rien). « melange_possible » : au moins une ligne corrigée ou une réponse de ligne ou de bon, sans rien de la colonne d'avant :
-- avec 141, ces factures ne gardent plus TOUTES leurs lignes d'office (le mélange est tenté ; il reste refusé si la ligne touchée ne se retrouve pas à coup sûr).
with f as (
  select i.id, public.statut_de_facture(i.id) as statut
    from public.factures_identite i
   where exists (select 1 from public.lignes_facture_lues l where l.facture_id = i.id and l.archive_le is null)
), g as (
  select f.*,
    (exists (select 1 from public.lignes_facture_corrigees c where c.facture_id = f.id and c.ajoutee_a_la_main)
     or exists (select 1 from public.contestations c where c.facture_id = f.id)
     or exists (select 1 from public.decisions_hausses d
                 where d.facture_origine_id = f.id
                    or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = f.id))
     or exists (select 1 from public.factures_a_la_main h where h.facture_id = f.id)) as toute,
    (exists (select 1 from public.lignes_facture_corrigees c where c.facture_id = f.id and cardinality(c.champs_corriges) > 0)
     or public.facture_a_lignes_affectees(f.id)) as touchee
  from f
)
select statut, count(*) as factures,
       count(*) filter (where toute) as toute_la_facture_gardee,
       count(*) filter (where touchee and not toute) as melange_possible,
       count(*) filter (where not touchee and not toute) as sans_geste
  from g group by statut order by statut;
rollback;
