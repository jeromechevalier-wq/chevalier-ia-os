-- 022 : accepter ou refuser une facture par UNE fonction de la base (Achats, PR A1 du 29/11/2026, règle de Jérôme du 28/11/2026 :
-- « une porte par action, commune à l'écran, au MCP et à n8n ; la règle métier est derrière la porte, écrite une seule fois »).
--
-- Avant : la décision passait par n8n, qui écrivait dans la vue factures (mise à jour « statut = acceptee / refusee »). La règle (agence,
-- chantier, doublon, rattachement des lignes) est dans le déclencheur de la vue (004 : factures_vue_modifier, factures_decisions_garde).
-- Après : l'écran et l'assistant appellent l'action accepter_facture / refuser_facture de la porte (functions/src/base/achats-base.js),
-- qui appelle decider_facture() ci-dessous. Cette fonction fait EXACTEMENT la mise à jour de la vue que n8n faisait : la règle reste dans
-- le déclencheur de la vue, rien n'en est recopié ici. Elle ajoute seulement les contrôles de forme que n8n faisait avant d'écrire
-- (personne, décision, motif, alertes, facture encore « à valider »).
--
-- Ce que fait ce fichier :
--   1. personne_id(e-mail) : l'identifiant stable d'une personne, md5('chevalier-ia-os:personne:' || e-mail en minuscules)::uuid, la MÊME
--      formule que consommer_ticket_porte de 008 (un test le vérifie). Il remplit decide_par_id (obligatoire pour une décision).
--   2. decider_facture(facture, décision, agence, chantier, motif, alertes, qui, qui_id) : « accepter » ou « refuser ». Refus : errcode P0001 et
--      un code dans « detail » (qui_obligatoire, decision_inconnue, motif_obligatoire, alertes_invalides, facture_introuvable, deja_traitee),
--      plus ceux du déclencheur de la vue (agence_obligatoire, chantier_termine…) et le doublon (23505).
--   3. Droits : les deux fonctions au rôle porte SEULEMENT (l'écran et l'assistant : une personne décide). Jamais robot_reflets : n8n
--      n'accepte ni ne refuse une facture par la porte (décision de Jérôme du 29/11/2026). Le « revoke … from robot_reflets » est
--      obligatoire : 007 redonne « exécuter » sur toutes les fonctions à robot_reflets et à indicateurs à chaque rejeu ; ce revoke, joué
--      après 007, tient.
-- L'ancienne voie (n8n qui écrit la décision dans la vue) n'est PAS fermée ici : elle se ferme par public.fermer_voie_n8n() (023).
-- Aucune table ni colonne nouvelle : le mode d'emploi (013) n'a rien à apprendre. Aucune ligne d'un espace n'est réécrite.
-- Application sur la vraie base : avec le compte propriétaire des tables (le même que 001-021), en une transaction, APRÈS 021, avec 023.
-- Rejouable (create or replace). Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null then
    raise exception '022 demande la migration 021';
  end if;
  if to_regprocedure('public.consommer_ticket_porte(text, text)') is null or to_regprocedure('public.factures_vue_modifier()') is null then
    raise exception '022 demande les migrations 004 et 008';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'identifiant stable d'une personne (même formule que 008)
create or replace function public.personne_id(p_email text) returns uuid
language sql immutable
set search_path = public, pg_temp as $$
  select case when nullif(btrim(coalesce(p_email, '')), '') is null then null
              else md5('chevalier-ia-os:personne:' || lower(btrim(p_email)))::uuid end
$$;

-- ------------------------------------------------------------------ 2. Accepter ou refuser une facture
-- p_alertes (accepter) : null, ou un tableau de 20 objets au plus { code, niveau (orange | rouge), message }, textes de 1 à 300 caractères ;
-- s'il y a au moins une alerte, le motif (3 à 500 caractères) dit pourquoi la personne accepte quand même.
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

-- ------------------------------------------------------------------ 3. Droits : la personne (rôle porte) seulement
do $$
declare f text;
begin
  foreach f in array array['personne_id(text)', 'decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
