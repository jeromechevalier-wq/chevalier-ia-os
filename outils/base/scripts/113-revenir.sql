-- 113 : RETOUR ARRIÈRE (pas une migration ; joué par le test 113). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les rejets et les annulations déjà écrits restent (ajout seul), la colonne
-- original_id et la liste des motifs aussi.
--   Il retire à `porte` le droit d'appeler rejeter_facture et annuler_rejet_facture, et de lire la vue factures_rejets (le serveur répond « pas encore installé »).
--   Il remet le cadenas factures_decisions_garde de 004, mot pour mot, et la liste des décisions de 004 pour les NOUVELLES lignes (accepter, refuser, rouverte) : plus aucun
--   « rejet_annule » ne s'écrit, plus aucun rejet d'une facture dont l'agence est choisie. Les lignes déjà écrites restent lisibles (contrainte « not valid »).
--   Les libellés du journal (journal_decisions, v_td_journal_decisions) restent : ils ne changent rien sans « rejet_annule ».
--   (a) Une facture rejetée « depuis agence choisie » RESTE rejetée après ce retour : sans annuler_rejet_facture, elle ne se rouvre plus que par rouvrir_facture (005).
--   (b) libelle_motif_rejet reste installée et appelable : sans effet (plus aucun geste ne s'en sert pour porte).
-- Pour tout remettre : migrations/113_rejet_factures.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke execute on function public.rejeter_facture(uuid, text, text, uuid, text, text, uuid), public.annuler_rejet_facture(uuid, text, text, uuid) from porte;
revoke select on public.factures_rejets from porte;
-- La liste des décisions de 004, pour les nouvelles lignes (les « rejet_annule » déjà écrits restent : poser_contrainte_liste la laisse « not valid » s'il y en a).
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_decision_liste', 'decision = any (array[''accepter'', ''refuser'', ''rouverte''])');
-- Le cadenas de 004, mot pour mot.
create or replace function public.factures_decisions_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture; v_ag uuid; v_actif boolean; v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean;
begin
  perform 1 from public.factures_identite where id = new.facture_id for update;
  v_statut := public.statut_de_facture(new.facture_id);
  if new.decision in ('accepter', 'refuser') then
    if v_statut <> 'a_valider' then
      raise exception 'Facture déjà décidée : la réouverture passe par rouvrir_facture' using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
    if new.decide_par_id is null then
      raise exception 'Décision refusée : identifiant du décideur manquant' using errcode = 'P0001', detail = 'decideur_manquant';
    end if;
  elsif v_statut = 'a_valider' then
    raise exception 'Réouverture refusée : la facture n''est pas encore décidée' using errcode = 'P0001', detail = 'facture_non_decidee';
  end if;
  if new.decision = 'accepter' then
    select i.etablissement_id, i.chantier_id into v_ag, v_ch from public.factures_identite i where i.id = new.facture_id;
    if v_ch is not null then
      select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
      if v_ch_statut = 'termine' then
        raise exception 'Acceptation refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
      elsif v_ch_statut = 'suspendu' then
        raise exception 'Acceptation refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
      end if;
      if v_ch_archive then
        raise exception 'Acceptation refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
      end if;
    end if;
    if v_ag is null then
      raise exception 'Acceptation refusée : choisissez l''agence du fournisseur (agence obligatoire)' using errcode = 'P0001', detail = 'agence_obligatoire';
    end if;
    select e.actif into v_actif from public.etablissements_fournisseur e where e.id = v_ag;
    if v_actif is not true then
      raise exception 'Acceptation refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
  end if;
  return new;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
