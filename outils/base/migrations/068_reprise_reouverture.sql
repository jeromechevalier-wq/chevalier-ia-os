-- 068 : REPRISE APRÈS RÉOUVERTURE (07/12/2026). Après « Rouvrir la facture », l'écran PROPOSE l'agence et le chantier d'avant.
-- La règle de la base ne change pas : rouvrir_facture remet toujours à vide ; rien n'est enregistré tant qu'on n'a pas accepté.
-- UNE seule vue NOUVELLE, v_reprise_reouverture : pour chaque facture rouverte, le chantier et l'agence « avant » de la DERNIÈRE réouverture notée au journal.
-- Elle ne montre que ces deux identifiants (le journal lui-même reste fermé à l'écran). Aucune table, aucune fonction, aucune ligne touchée.
-- Sans elle, l'écran se comporte comme avant. Prouvée par le test 69_reprise_reouverture.sql. Retour arrière : scripts/068-revenir.sql.

create or replace view public.v_reprise_reouverture with (security_invoker = true) as
select distinct on (j.enregistrement_id)
       j.enregistrement_id as facture_id,
       (j.avant ->> 'chantier_id')::uuid as chantier_id,
       (j.avant ->> 'etablissement_id')::uuid as etablissement_id
  from public.journal_modifications j
 where j.table_nom = 'factures' and j.action = 'rouvrir'
 order by j.enregistrement_id, j.id desc;

revoke all on public.v_reprise_reouverture from public, porte, robot_reflets, indicateurs;
grant select on public.v_reprise_reouverture to porte;
