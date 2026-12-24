-- 199 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Il rend la vue des échéances de la 129 (les montants suivent de nouveau les corrections des Achats), retire la vue des écarts, et ferme la
-- routine de figeage SANS retirer de droit (un droit retiré répondrait 42501, que la routine prend pour un refus, toutes les 5 minutes) : sa liste ne rend plus aucune ligne.
-- GARDE les deux colonnes, leurs valeurs, les deux règles, les fonctions d'écriture (un paiement fait pendant ce temps reste noté) et la liste des actions.
-- Pour tout remettre : migrations/199_tresorerie_montant_paye_fige.sql (les montants notés sont retrouvés).
-- Retour COMPLET (les anciens corps des fonctions) : retirer d'abord les règles tresorerie_echeances_montant_regle_paire et tresorerie_echeances_montant_regle_paye, puis rejouer 082 à 129.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin perform set_config('lock_timeout', '5s', true); end $$;

drop view if exists public.tresorerie_v_ecarts_payes;

create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur, fo.nom, p.nom, o.nom) as nom,
           coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end) as sens,
           case when l.sens is not null then 'normal'
                else case when l.societe_id is null then 'normal' else s.famille end end as famille,
           case when l.sens is not null then et.salarie
                else case when l.societe_id is null then false else s.salaires end end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
           coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) as montant,
           case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end as avoir,
           case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null
                else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))
                     * (case when (coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end)) = 'client' then 1 else -1 end)
                     * (case when (case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end) then -1 else 1 end) end as montant_signe,
           e.date_lue, e.date_saisie, coalesce(e.date_saisie, e.date_lue) as date_echeance,
           (coalesce(e.date_saisie, e.date_lue) is null) as sans_date,
           date_trunc('month', coalesce(e.date_saisie, e.date_lue)::timestamp)::date as mois_echeance,
           date_trunc('month', e.regle_le::timestamp)::date as mois_reglement,
           e.regle_le, e.coche_le, e.moyen, (e.regle_le is not null) as est_regle,
           e.delegation, e.delegation_payee_le, (e.regle_le is not null or e.delegation_payee_le is not null) as est_solde,
           l.urgent, l.a_confirmer, e.rang, count(*) over (partition by e.ligne_id) as nb_parts,
           (coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null) as sans_montant
      from public.tresorerie_echeances e
      join public.tresorerie_lignes l on l.id = e.ligne_id
      left join public.tresorerie_societes s on s.id = l.societe_id
      left join public.factures f on f.id = l.facture_id
      left join public.fournisseurs fo on fo.espace_id = l.espace_id and fo.id = l.fournisseur_id
      left join public.crmsql_personnes p on p.espace_id = l.espace_id and p.id = l.personne_id
      left join public.crmsql_organisations o on o.espace_id = l.espace_id and o.id = l.organisation_id
      left join lateral (
        select coalesce(bool_or(c.code = 'salarie'), false) as salarie
          from (select pe.espace_id, pe.etiquette_id from public.crmsql_personnes_etiquettes pe
                 where l.personne_id is not null and pe.espace_id = l.espace_id and pe.personne_id = l.personne_id and pe.actif
                union all
                select oe.espace_id, oe.etiquette_id from public.crmsql_organisations_etiquettes oe
                 where l.organisation_id is not null and oe.espace_id = l.espace_id and oe.organisation_id = l.organisation_id and oe.actif) lien
          join public.crmsql_etiquettes c on c.espace_id = lien.espace_id and c.id = lien.etiquette_id
      ) et on true
     where e.remplacee_le is null and l.archive_le is null
  ) x;

create or replace function public.tresorerie_pont_a_figer(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  perform public.tresorerie_sortir();
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
