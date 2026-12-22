-- 140 : COMPTAGE avant un lot réel de relecture par le code (pas une migration). LECTURE SEULE : combien de factures garderaient leurs lignes, et pourquoi.
-- Aucun nom, aucun montant. À jouer dans l'espace voulu (app.espace_id posé), par le compte propriétaire, de préférence dans une transaction en lecture seule :
--   psql -X -v ON_ERROR_STOP=1 -c 'set default_transaction_read_only = on' -f outils/base/scripts/140-comptage.sql
-- Lecture du résultat : « lignes_gardees » ÷ « factures » pour les statuts « à traiter » (a_valider) et « agence choisie » (acceptee).
set default_transaction_read_only = on;
with f as (
  select i.id, public.statut_de_facture(i.id) as statut, i.archive_le is not null as archivee
    from public.factures_identite i
   where exists (select 1 from public.lignes_facture_lues l where l.facture_id = i.id and l.archive_le is null)
), g as (
  select f.*,
    exists (select 1 from public.lignes_facture_corrigees c
             where c.facture_id = f.id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) as ligne_corrigee,
    public.facture_a_lignes_affectees(f.id) as ligne_ou_bon_affecte,
    exists (select 1 from public.contestations c where c.facture_id = f.id) as contestee,
    exists (select 1 from public.decisions_hausses d
             where d.facture_origine_id = f.id
                or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = f.id)) as hausse,
    exists (select 1 from public.factures_a_la_main h where h.facture_id = f.id) as saisie_a_la_main
  from f
)
select statut, archivee, count(*) as factures,
       count(*) filter (where ligne_corrigee) as ligne_corrigee,
       count(*) filter (where ligne_ou_bon_affecte) as ligne_ou_bon_affecte,
       count(*) filter (where contestee) as contestee,
       count(*) filter (where hausse) as hausse,
       count(*) filter (where saisie_a_la_main) as saisie_a_la_main,
       count(*) filter (where ligne_corrigee or ligne_ou_bon_affecte or contestee or hausse or saisie_a_la_main) as lignes_gardees
  from g group by statut, archivee order by statut, archivee;
