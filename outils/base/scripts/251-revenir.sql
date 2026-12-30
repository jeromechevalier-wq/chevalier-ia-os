-- 251-revenir : retour arrière de 251 (à jouer AVANT 250-revenir et 206-revenir). Une facture à traiter ou comptée se supprime de nouveau ; une facture rejetée par l'ancienne suppression
-- retrouve son état d'avant quand on la remet. Les numéros déjà libérés restent libres ; aucune ligne effacée. Rejouer 251 remet tout en place.
-- Les trois fonctions, mot pour mot : celle du déclencheur (250), puis « supprimer » et « remettre » (206). Leurs droits ne bougent pas.
create or replace function public.factures_decisions_cle_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.factures_identite%rowtype; v_apres public.factures_identite%rowtype; v_etat text;
begin
  begin
    if new.decision = 'refuser' then
      -- 250 : début. D'abord le « Oui » : la saisie à la main prend le numéro. Sinon 160 ; et si la clé n'est passée à personne (pas réclamée, pas prise, ou panne) : elle est libérée quand même.
      -- Sauf « Supprimer » (206, rejet au motif « Facture supprimée ») : la fiche cachée garde sa clé, le même document renvoyé la rejoint.
      if not public.donner_numero_a_la_saisie(new.facture_id, new.decide_par, new.decide_par_id)
         and public.rendre_cle_facture_rejetee(new.facture_id, new.decide_par, new.decide_par_id) in ('pas_reclamee', 'cle_non_prise', 'erreur')
         and coalesce(new.motif_refus, '') not like 'Erreur : Facture supprimée%' then
        perform public.liberer_numero_rejetee(new.facture_id, new.decide_par, new.decide_par_id);
      end if;
      -- 250 : fin.
    elsif new.decision = 'rejet_annule' then
      select * into v_avant from public.factures_identite where id = new.facture_id;
      perform public.factures_recaler_cles(new.facture_id);
      select * into v_apres from public.factures_identite where id = new.facture_id;
      if (v_apres.fournisseur_siren, v_apres.numero_normalise) is distinct from (v_avant.fournisseur_siren, v_avant.numero_normalise) then
        perform public.journaliser_modification('factures', new.facture_id, 'modification', new.decide_par, new.decide_par_id,
          jsonb_build_object('fournisseur_siren', v_avant.fournisseur_siren, 'numero_normalise', v_avant.numero_normalise),
          jsonb_build_object('quoi', 'clé du numéro reprise après l''annulation du rejet', 'fournisseur_siren', v_apres.fournisseur_siren, 'numero_normalise', v_apres.numero_normalise));
      end if;
    end if;
  exception when others then
    -- Le rejet (ou son annulation) est gardé, la clé reste où elle était. Un rôle qui n'a pas le droit d'appeler ces fonctions (robot) arrive ici aussi.
    get stacked diagnostics v_etat = returned_sqlstate;
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    raise warning '250 : la clé du numéro n''a pas été recalée après la décision (%)', v_etat;
  end;
  return null;
end $$;

create or replace function public.supprimer_facture(p_facture_id uuid, p_raison text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_raison text := nullif(btrim(coalesce(p_raison, '')), ''); v_statut text; v_f record; v_rejet jsonb;
begin
  perform public.suppression_exiger_personne(p_qui);
  if char_length(v_raison) > 200 then
    raise exception 'La raison fait 200 caractères au plus' using errcode = 'P0001', detail = 'phrase_invalide';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if exists (select 1 from public.v_achats_supprimes z where z.facture_id = p_facture_id) then
    raise exception 'Cette facture est déjà supprimée' using errcode = 'P0001', detail = 'deja_supprimee';
  end if;
  select f.statut::text as statut, f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document into v_f from public.factures f where f.id = p_facture_id;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut <> 'refusee' then
    v_rejet := public.rejeter_facture(p_facture_id, 'erreur', 'Facture supprimée' || coalesce(' : ' || v_raison, ''), null, v_statut, p_qui, p_qui_id);
  end if;
  perform public.suppression_ecrire('facture', p_facture_id, 'supprimer', v_raison, v_statut <> 'refusee', v_f.fournisseur, v_f.numero, v_f.date_facture, v_f.montant_ttc, null, v_f.type_document);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', false), jsonb_build_object('supprimee', true, 'raison', v_raison));
  return jsonb_build_object('resultat', 'supprimee', 'suivis_en_cours', coalesce((v_rejet ->> 'suivis_en_cours')::integer, 0));
end $$;

create or replace function public.remettre_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_s record; v_retour text := 'rejetee';
begin
  perform public.suppression_exiger_personne(p_qui);
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_s from public.v_achats_supprimes z where z.facture_id = p_facture_id;
  if not found then
    raise exception 'Cette facture n''est pas supprimée' using errcode = 'P0001', detail = 'pas_supprimee';
  end if;
  perform public.suppression_ecrire('facture', p_facture_id, 'remettre', null, false, v_s.fournisseur, v_s.numero, v_s.date_piece, v_s.montant_ttc, null, v_s.type_document);
  if v_s.rejet_pose and public.statut_de_facture(p_facture_id) = 'refusee' then
    v_retour := public.annuler_rejet_facture(p_facture_id, 'Facture remise après suppression', p_qui, p_qui_id) ->> 'retour';
  end if;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', true), jsonb_build_object('supprimee', false));
  return jsonb_build_object('resultat', 'remise', 'retour', v_retour);
end $$;

drop function if exists public.liberer_numeros_supprimees(boolean);
drop function if exists public.facture_autre_copie_compte(uuid);
drop function if exists public.liberer_numero_facture(uuid, text, uuid);
