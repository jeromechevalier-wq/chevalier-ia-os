-- 175 : l'agence d'une facture qui ne compte pas encore s'enregistre TOUT DE SUITE (liste de choix unique, 23/12/2026).
-- PAS ENCORE INSTALLÉE. Installation : sauvegarde avant, répétition à blanc, une transaction. Elle NE MODIFIE AUCUNE LIGNE existante : une fonction, une vue, des droits.
-- Après 143 (garde en tête). Rejouable. Retour arrière : scripts/175-revenir.sql. Preuve : tests/175_agence_enregistree_tout_de_suite.sql.
--
-- Avant elle, l'agence choisie sur la fiche n'était écrite qu'avec la décision (decider_facture, factures_compter) : quitter la fiche perdait le choix.
--   1. poser_agence_facture(facture, agence vue, agence, qui, qui_id) : jsonb. Seulement sur une facture « à valider ». Agence null : la case est remise
--      « À choisir » (journal « agence retirée », avec l'agence d'avant ; la porte n'envoie null que par l'action `retirer_agence`, jamais par un champ oublié). Elle écrit l'agence sur la fiche et UNE ligne au
--      journal, rien d'autre : ni décision, ni fournisseur, ni SIREN, ni chantier, ni lignes. La facture ne compte pas pour autant (la décision garde tous ses contrôles :
--      IBAN, doublon, alertes). Refus nommés, dans cet ordre : voie_refusee, qui_obligatoire, facture_introuvable, facture_rejetee, agence_deja_validee,
--      a_change, agence_introuvable, agence_inactive. Une agence fusionnée est remplacée par sa cible. La même agence déjà posée (ou déjà aucune) : { ok, deja: true }, rien n'est écrit.
--   2. v_agences_posees (lecture seule, la porte seulement) : qui a posé l'agence ACTUELLE d'une facture et quand, lu dans le journal (« validée par … »). Rien si l'agence
--      du moment ne vient pas d'un de ces deux gestes (décision ancienne, robot).

do $$
begin
  if to_regprocedure('public.libelle_agence_journal(uuid)') is null then
    raise exception '175 : la migration 143 (corriger sans rouvrir) doit être installée avant';
  end if;
end $$;

create or replace function public.poser_agence_facture(p_facture_id uuid, p_agence_vue uuid, p_agence_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_qui text := btrim(coalesce(p_qui, ''));
  v_statut public.statut_facture;
  v_avant uuid;
  v_ag_id uuid; v_ag_actif boolean; v_ag_fusion uuid;
begin
  -- La voie : liste POSITIVE (écran, assistant d'une personne), la même que changer_agence_facture (143).
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'L''agence d''une facture se choisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if char_length(v_qui) = 0 then
    raise exception 'Choix de l''agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select i.etablissement_id into v_avant from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    raise exception 'Cette facture est rejetée : annule d''abord le rejet' using errcode = 'P0001', detail = 'facture_rejetee';
  elsif v_statut <> 'a_valider' then
    raise exception 'L''agence de cette facture est déjà validée : elle se change par changer_agence_facture' using errcode = 'P0001', detail = 'agence_deja_validee';
  end if;
  -- L'agence que la personne avait sous les yeux (aucune : null) : quelqu'un d'autre a choisi entre-temps, rien n'est écrasé.
  if v_avant is distinct from p_agence_vue then
    raise exception 'Cette facture vient de changer : relis-la' using errcode = 'P0001', detail = 'a_change';
  end if;
  -- Remise « À choisir » : mêmes gardes qu'un choix ; rien d'autre que l'agence ne bouge.
  if p_agence_id is null then
    if v_avant is null then
      return jsonb_build_object('ok', true, 'agence_id', null, 'deja', true);
    end if;
    update public.factures_identite set etablissement_id = null where id = p_facture_id;
    perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, coalesce(p_qui_id, public.personne_id(v_qui)),
      jsonb_build_object('etablissement_id', v_avant, 'agence', public.libelle_agence_journal(v_avant)),
      jsonb_build_object('quoi', 'agence retirée', 'etablissement_id', null, 'agence', null));
    return jsonb_build_object('ok', true, 'agence_id', null, 'deja', false);
  end if;
  select e.id, e.actif, e.fusionne_dans into v_ag_id, v_ag_actif, v_ag_fusion from public.etablissements_fournisseur e where e.id = p_agence_id for share;
  if not found then
    raise exception 'Choix de l''agence refusé : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if v_ag_fusion is not null then
    select e.id, e.actif into v_ag_id, v_ag_actif from public.etablissements_fournisseur e where e.id = v_ag_fusion for share;
    if not found then
      raise exception 'Choix de l''agence refusé : l''agence cible de la fusion n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
    end if;
  end if;
  if v_ag_actif is not true then
    raise exception 'Choix de l''agence refusé : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
  end if;
  if v_ag_id = v_avant then
    return jsonb_build_object('ok', true, 'agence_id', v_ag_id, 'deja', true);
  end if;
  update public.factures_identite set etablissement_id = v_ag_id where id = p_facture_id;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, coalesce(p_qui_id, public.personne_id(v_qui)),
    jsonb_build_object('etablissement_id', v_avant, 'agence', public.libelle_agence_journal(v_avant)),
    jsonb_build_object('quoi', 'agence choisie', 'etablissement_id', v_ag_id, 'agence', public.libelle_agence_journal(v_ag_id)));
  return jsonb_build_object('ok', true, 'agence_id', v_ag_id, 'deja', false);
end $$;

create or replace view public.v_agences_posees with (security_invoker = true) as
select p.facture_id, p.etablissement_id, p.pose_par, p.pose_le
  from (select distinct on (j.enregistrement_id) j.enregistrement_id as facture_id, (j.apres ->> 'etablissement_id')::uuid as etablissement_id, j.qui as pose_par, j.quand as pose_le
          from public.journal_modifications j
         where j.table_nom = 'factures' and j.action = 'modification' and j.apres ->> 'quoi' in ('agence choisie', 'agence retirée', 'changement d''agence') -- retirée : le choix d'avant ne parle plus
         order by j.enregistrement_id, j.id desc) p
  join public.factures_identite i on i.id = p.facture_id and i.etablissement_id = p.etablissement_id;

-- Droits (posés ici : 007 redonne « exécuter » à d'autres rôles à chaque rejeu ; après un rejeu de 007, REJOUER 175).
revoke all on function public.poser_agence_facture(uuid, uuid, uuid, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.poser_agence_facture(uuid, uuid, uuid, text, uuid) to porte;
revoke all on public.v_agences_posees from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_agences_posees to porte;
