-- Retour arrière de 196 : remet le corps de 191 de facture_main_faire_compter (la saisie compte de nouveau sans contrôle). Retire aussi le déclencheur de recalcul du « Non ». Aucune donnée touchée. À jouer AVANT 191-revenir.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

drop trigger if exists zy_meme_refus_recalcul on public.factures_meme_refus;
drop function if exists public.facture_meme_refus_recalcul();

create or replace function public.facture_main_faire_compter(p_facture_id uuid) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_agence uuid; v_statut public.statut_facture; v_n integer; v_decision uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une facture se saisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce geste demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select i.etablissement_id into v_agence from public.factures_identite i where i.id = p_facture_id for update;
  if not found or not public.facture_est_a_reclamer(p_facture_id) then
    raise exception 'Cette facture n''est pas une saisie sans PDF' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'acceptee' then return null; end if;   -- elle compte déjà
  if v_statut <> 'a_valider' then return 'facture_rejetee'; end if;
  if not public.sans_validation_actif() then return 'pas_allume'; end if;
  -- 191 : début de la branche
  perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_facture_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_facture_id)]);
  -- La marque est posée par factures_confirmer_meme seulement, le temps de cet appel : la personne vient de répondre « Oui » pour CETTE saisie, la question ne la retient plus.
  if coalesce(current_setting('app.oui_meme_en_cours', true), '') <> p_facture_id::text
     and public.facture_meme_a_trancher(p_facture_id) then return 'meme_facture_a_trancher'; end if;
  if public.facture_saisie_en_double(p_facture_id) then return 'saisie_en_double'; end if;
  if v_agence is not null and not public.agence_du_fournisseur_saisi(p_facture_id, v_agence) then return 'agence_autre_fournisseur'; end if;
  -- 191 : fin de la branche
  if v_agence is null then return 'agence_a_choisir'; end if;
  -- LA MÊME mise à jour que factures_compter (145) : le déclencheur de 074 vérifie l'agence et le chantier de la fiche, écrit la décision et rattache les lignes.
  update public.factures set
    statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = public.personne_id(v_qui),
    etablissement_id = v_agence,
    acceptee_malgre_alerte = false, alertes_a_la_decision = null, motif_acceptation = null
  where id = p_facture_id and statut = 'a_valider';
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'Comptage impossible' using errcode = 'P0001', detail = 'comptage_impossible';
  end if;
  select d.id into v_decision from public.factures_decisions d
   where d.facture_id = p_facture_id and d.decision = 'accepter' order by d.rang desc limit 1;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, public.personne_id(v_qui), null,
    jsonb_build_object('quoi', 'comptage', 'origine', case when current_setting('app.oui_meme_en_cours', true) = p_facture_id::text then 'oui_meme_facture' else 'saisie_main' end, 'decision_id', v_decision));   -- 191 : l'origine dit le « Oui »
  return null;
end $$;
comment on function public.facture_main_faire_compter(uuid) is 'Fait compter une facture saisie à la main sans PDF (aucun contrôle à recalculer), par la même mise à jour que factures_compter. Rend null si elle compte, sinon la raison. Une personne seulement.';
revoke all on function public.facture_main_faire_compter(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.facture_main_faire_compter(uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
