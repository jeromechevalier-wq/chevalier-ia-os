-- RETOUR ARRIÈRE de la migration 244 (pas une migration). Compte propriétaire, en une transaction.
-- Les regroupements DÉJÀ FAITS restent : les défaire AVANT, au besoin (scripts/244-revenir-regroupement.sql). La table du journal reste (rien n'est effacé).
-- La vue des articles cachés reprend le texte de 114 (les fiches vidées réapparaissent dans la liste) et les gestes du propriétaire ne sont plus exécutables.
create or replace view public.v_articles_rejetes_seulement with (security_invoker = true) as
with dernieres as (
  select distinct on (d.facture_id) d.facture_id, d.decision from public.factures_decisions d order by d.facture_id, d.rang desc)
select a.article_fournisseur_id
  from public.lignes_facture_articles a
  join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
  left join dernieres x on x.facture_id = l.facture_id
 where a.archive_le is null
 group by a.article_fournisseur_id
having bool_and(x.decision is not distinct from 'refuser');
comment on view public.v_articles_rejetes_seulement is 'Les articles dont toutes les lignes reliées sont sur des factures rejetées : cachés de la liste Articles (décision du 16/12/2026), rien n''est effacé.';
drop function if exists public.regrouper_fiches_prouvees(text);
drop function if exists public.regrouper_groupe_fiches(uuid, text, text, text);
drop function if exists public.regrouper_un_groupe(uuid, text, text, text, text);
