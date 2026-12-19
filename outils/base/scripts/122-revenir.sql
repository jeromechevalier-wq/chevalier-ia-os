-- 122 : RETOUR ARRIÈRE. Remet MOT POUR MOT la vue tresorerie_v_echeances de 082 et retire le droit de la fonction tresorerie_ajouter_mouvement au rôle porte (plus aucun appel).
-- Ce n'est PAS une migration (joué seulement par tester-tresorerie-rejeu.mjs, lancé à la main).
-- ATTENTION : si des mouvements du nouveau modèle existent, la vue d'avant les lit « fournisseur », sans nom, en famille « normal » (elle ne connaît ni la colonne « sens », ni les
-- fiches) : à ne jouer que si personne n'en a écrit (aucune porte du serveur n'en écrit avant T2). Ce script ne refuse pas de s'exécuter.
-- GARDÉ exprès : les quatre colonnes (personne_id, sens, fournisseur_id, organisation_id), toutes les lignes (rien n'est effacé), les règles neuves, les index, la fonction elle-même.
-- Il NE repose PAS la règle « société OU facture » : elle ne se reposerait de toute façon qu'en l'absence de la colonne personne_id, qui reste (reprise R7 de 082).
-- Ne JAMAIS jouer scripts/120-revenir.sql sans avoir joué AVANT scripts/122-revenir.sql : la vue des échéances lit les cinq tables crmsql_ avec les droits de porte ; sans eux, toute la trésorerie est illisible.
-- Après ce script, ne rejouer NI 007, NI 083, NI 085 seuls : ils redonneraient à porte le droit d'exécuter la fonction neuve. Restent aussi (« GARDÉ ») : le commentaire de table, l'explication du registre et la phrase du mode d'emploi « À SUPPRIMER pour les mouvements » sur tresorerie_societes.
-- Pour réinstaller : migrations/122_tresorerie_modele_neuf.sql (elle refait la vue et remet le droit).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur) as nom,
           case when l.societe_id is null then 'fournisseur' else s.sens end as sens,
           case when l.societe_id is null then 'normal' else s.famille end as famille,
           case when l.societe_id is null then false else s.salaires end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
           coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) as montant,
           case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end as avoir,
           case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null
                else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))
                     * (case when (case when l.societe_id is null then 'fournisseur' else s.sens end) = 'client' then 1 else -1 end)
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
     where e.remplacee_le is null and l.archive_le is null
  ) x;

do $$
declare f text := 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)';
begin
  if to_regprocedure(f) is not null then
    execute format('revoke all on function %s from porte', f);
  end if;
end $$;
