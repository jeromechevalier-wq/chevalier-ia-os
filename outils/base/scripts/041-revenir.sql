-- 041 : RETOUR ARRIÈRE. Remet decider_facture d'avant 041 (texte recopié MOT POUR MOT de migrations/022_decider_facture.sql), puis retire
-- iban_faux_ailleurs. Ce n'est PAS une migration (le test 43 le joue sur une base jetable et prouve que decider_facture retrouve le texte de 022).
-- Même signature : les droits de decider_facture restent ceux d'aujourd'hui (porte seulement ; create or replace les garde). Aucune ligne n'est écrite ni effacée.
-- Après un retour arrière, l'écran continue d'envoyer l'alerte « iban-partage » (sans effet en base) : rien ne casse.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/041-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/041_iban_faux_ailleurs_facture.sql.

-- ------------------------------------------------------------------ decider_facture (texte de 022)
create or replace function public.decider_facture(p_facture_id uuid, p_decision text, p_etablissement_id uuid, p_chantier_id uuid,
                                                  p_motif text, p_alertes jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_motif text := btrim(coalesce(p_motif, ''));
  v_statut public.statut_facture;
  v_avec_alertes boolean := false;
  v_a jsonb;
  v_n integer;
begin
  if char_length(v_qui) = 0 then
    raise exception 'Décision : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_decision is null or p_decision not in ('accepter', 'refuser') then
    raise exception 'Décision inconnue (accepter ou refuser)' using errcode = 'P0001', detail = 'decision_inconnue';
  end if;
  if p_decision = 'refuser' then
    if char_length(v_motif) < 3 or char_length(v_motif) > 500 then
      raise exception 'Refus : le motif est obligatoire (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
    end if;
  else
    if p_alertes is not null and jsonb_typeof(p_alertes) <> 'null' then
      if jsonb_typeof(p_alertes) <> 'array' or jsonb_array_length(p_alertes) > 20 then
        raise exception 'Acceptation : alertes mal formées' using errcode = 'P0001', detail = 'alertes_invalides';
      end if;
      for v_a in select x from jsonb_array_elements(p_alertes) x loop
        if jsonb_typeof(v_a) <> 'object'
           or jsonb_typeof(v_a -> 'code') is distinct from 'string' or jsonb_typeof(v_a -> 'niveau') is distinct from 'string'
           or jsonb_typeof(v_a -> 'message') is distinct from 'string'
           or (v_a ->> 'niveau') not in ('orange', 'rouge')
           or char_length(v_a ->> 'code') not between 1 and 300 or char_length(v_a ->> 'message') not between 1 and 300 then
          raise exception 'Acceptation : alertes mal formées' using errcode = 'P0001', detail = 'alertes_invalides';
        end if;
      end loop;
      v_avec_alertes := jsonb_array_length(p_alertes) > 0;
    end if;
    if v_avec_alertes and (char_length(v_motif) < 3 or char_length(v_motif) > 500) then
      raise exception 'Acceptation malgré une alerte : le motif est obligatoire (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
    end if;
  end if;

  -- La facture : verrouillée, visible dans CET espace (une facture d'un autre espace est invisible : introuvable), encore « à valider ».
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select f.statut into v_statut from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_statut <> 'a_valider' then
    raise exception 'Cette facture a déjà été traitée' using errcode = 'P0001', detail = 'deja_traitee';
  end if;

  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  -- La même mise à jour de la vue que n8n : le déclencheur factures_vue_modifier (004) applique la règle et écrit la décision.
  if p_decision = 'accepter' then
    update public.factures set
      statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = v_qui_id,
      chantier_id = p_chantier_id, etablissement_id = p_etablissement_id,
      acceptee_malgre_alerte = v_avec_alertes,
      alertes_a_la_decision = case when v_avec_alertes then p_alertes end,
      motif_acceptation = case when v_avec_alertes then v_motif end
    where id = p_facture_id and statut = 'a_valider';
  else
    update public.factures set statut = 'refusee', motif_refus = v_motif, decide_par = v_qui, decide_par_id = v_qui_id
    where id = p_facture_id and statut = 'a_valider';
  end if;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'Cette facture a déjà été traitée' using errcode = 'P0001', detail = 'deja_traitee';
  end if;
end $$;

drop function if exists public.iban_faux_ailleurs(text, text);
