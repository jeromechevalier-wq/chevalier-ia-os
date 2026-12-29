-- 250-revenir : retour arrière de 250 (à jouer AVANT 160-revenir). Les clés déjà libérées restent vides ; aucune ligne effacée.
drop trigger if exists zy_pas_deux_copies on public.factures_decisions;
drop function if exists public.factures_decisions_pas_deux_copies();
-- La fonction du déclencheur de 160, mot pour mot.
create or replace function public.factures_decisions_cle_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.factures_identite%rowtype; v_apres public.factures_identite%rowtype; v_etat text;
begin
  begin
    if new.decision = 'refuser' then
      perform public.rendre_cle_facture_rejetee(new.facture_id, new.decide_par, new.decide_par_id);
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
    raise warning '160 : la clé du numéro n''a pas été recalée après la décision (%)', v_etat;
  end;
  return null;
end $$;
drop function if exists public.liberer_numeros_rejetees(boolean);
drop function if exists public.liberer_numero_rejetee(uuid, text, uuid);
drop function if exists public.donner_numero_a_la_saisie(uuid, text, uuid);
