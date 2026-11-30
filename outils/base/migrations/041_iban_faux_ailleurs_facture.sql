-- 041 : un IBAN déclaré FAUX chez un autre fournisseur exige l'avertissement à l'acceptation d'une facture (Achats, sujet A80, décision de Jérôme du 30/11/2026 :
-- proposition A du dessin « a80-avant-apres » : une fenêtre rouge « IBAN déclaré faux ailleurs » au clic sur « Accepter malgré les alertes »).
-- PLAN : pas encore appliquée à la base de l'espace pilote (geste séparé de la session principale, fait APRÈS la fusion de la PR ET le déploiement du code, le même jour).
-- Numéro : 040 est pris par le refus mémorisé (PR 872) ; 041 est libre. Test : tests/43_iban_faux_ailleurs_facture.sql. Retour arrière : scripts/041-revenir.sql.
--
-- Avant (022) : decider_facture ne vérifiait que la FORME des alertes envoyées par l'écran (« les alertes sont celles que l'écran déclare »). Une facture dont
-- l'IBAN avait été déclaré faux pour un autre fournisseur s'acceptait comme pour n'importe quelle alerte ; sans SIREN lu, l'écran ne montrait même aucune alerte.
-- Après : la règle est derrière la porte (règle de Jérôme du 28/11/2026, « une porte par action ») :
--   1. iban_faux_ailleurs(iban, siren) : vrai si CET IBAN est dans ibans_faux (019) pour un AUTRE SIREN, ou pour n'importe quel SIREN quand la facture n'a pas
--      de SIREN (p_siren vide). Lecture de public.ibans_faux avec les droits de l'appelant : la sécurité par ligne (forcée, 001) limite à l'espace courant.
--      Un seul « exists » sur l'index ibans_faux_iban_idx (espace_id, iban). Pas de SECURITY DEFINER (aucune fonction de la base ne l'est, test 24).
--   2. decider_facture (recopie MOT POUR MOT de la DERNIÈRE définition, celle de 022 ; lignes changées marquées « 041 ») : la ligne qui lit la facture lit
--      aussi iban_normalise et fournisseur_siren (vue factures, les MÊMES colonnes que lit l'écran : js/modules/achatsfactures/controles.js, ibanFauxAilleurs) ;
--      après le contrôle « deja_traitee », pour « accepter » seulement : si iban_faux_ailleurs(...) est vrai, p_alertes doit contenir un élément
--      { code = 'iban-partage', niveau = 'rouge' } ; sinon refus P0001, detail « iban_faux_ailleurs_non_confirme ». Le motif est déjà exigé dès qu'il y a une
--      alerte (022). « Refuser » ne change pas. L'écran envoie cet élément (alertesAffichees de controles.js) après la fenêtre de confirmation ; l'assistant
--      le recalcule côté serveur (functions/src/base/assistant-achats.js). n8n ne peut pas contourner la règle PAR CETTE FONCTION (rôle porte seulement,
--      RPC_INTERDITES_N8N). LIMITE CONNUE (relecture Fable N1) : tant que public.fermer_voie_n8n() (023) n'a pas été jouée sur un espace, robot_reflets
--      garde « update » sur la vue factures (007) et peut encore y écrire statut = 'acceptee' (déclencheur de 004) SANS passer par decider_facture,
--      donc sans ce contrôle. Correction prévue plus tard : le même contrôle dans le déclencheur de la vue (ou fermer la voie n8n partout).
--   3. Trace : la ligne factures_decisions (ajout seul) garde déjà alertes_a_la_decision, motif_acceptation, decide_par et par_ou (posé par la base, 012).
--      Aucune action nouvelle au journal (la liste des actions est fermée, 009).
--   4. Droits : iban_faux_ailleurs au rôle porte SEULEMENT ; decider_facture : le bloc de droits de 022 recopié (porte seulement). Le « revoke … from public,
--      indicateurs, robot_reflets » est obligatoire : 007 redonne « exécuter » sur toutes les fonctions à robot_reflets et à indicateurs à chaque rejeu ;
--      ce revoke, joué après 007, tient (test 43, A80-8).
-- Aucune table ni colonne, aucune ligne réécrite, aucun verrou de table (comme 037). Les factures déjà décidées ne changent pas.
-- Ordre d'installation : D'ABORD le code (écran, porte, assistant), ENSUITE 041, le même jour. 041 seule (code ancien) : une facture SANS SIREN dont l'IBAN est
-- déclaré faux ailleurs serait refusée avec un message générique (l'ancien écran n'envoie pas l'alerte dans ce cas) ; avec SIREN, rien ne change.
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-040), en une transaction (psql -1, lock_timeout=5s),
-- APRÈS 040. Rejouable (create or replace, mêmes signatures). Tout rejeu des migrations va jusqu'à la DERNIÈRE (022 rejouée seule remet l'ancienne fonction).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_faux') is null then
    raise exception '041 demande la migration 019 (ibans_faux)';
  end if;
  if to_regprocedure('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)') is null then
    raise exception '041 demande la migration 022 (decider_facture)';
  end if;
  if to_regprocedure('public.code_iban_saisi(text, text)') is null then
    raise exception '041 demande la migration 033';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Cet IBAN est-il déclaré faux ailleurs ?
-- p_iban : l'IBAN normalisé de la facture (iban_normalise) ; p_siren : son SIREN (fournisseur_siren), ou vide.
create or replace function public.iban_faux_ailleurs(p_iban text, p_siren text) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.ibans_faux x where x.iban = p_iban and (p_siren is null or x.siren <> p_siren))
$$;

-- ------------------------------------------------------------------ 2. Accepter ou refuser une facture (copie de 022 ; lignes « 041 »)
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
  v_iban text; -- 041 : l'IBAN de la facture (vue factures, iban_normalise)
  v_siren text; -- 041 : le SIREN de la facture (vue factures, fournisseur_siren ; vide si la facture n'est pas encore rattachée à un SIREN)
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
  select f.statut, f.iban_normalise, f.fournisseur_siren into v_statut, v_iban, v_siren from public.factures f where f.id = p_facture_id; -- 041 : + IBAN et SIREN
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_statut <> 'a_valider' then
    raise exception 'Cette facture a déjà été traitée' using errcode = 'P0001', detail = 'deja_traitee';
  end if;
  -- 041 : un IBAN déclaré faux pour un AUTRE fournisseur (ou pour n'importe quel fournisseur si la facture n'a pas de SIREN) : l'acceptation doit
  -- porter l'avertissement « iban-partage » au niveau rouge (montré par l'écran, ou recalculé par l'assistant, et accepté par la personne).
  if p_decision = 'accepter' and v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren)
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_alertes) = 'array' then p_alertes else '[]'::jsonb end) x
                      where x ->> 'code' = 'iban-partage' and x ->> 'niveau' = 'rouge') then
    raise exception 'Acceptation : cet IBAN a été déclaré faux pour un autre fournisseur, l''avertissement doit être montré à la personne et accepté'
      using errcode = 'P0001', detail = 'iban_faux_ailleurs_non_confirme';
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

-- ------------------------------------------------------------------ 3. Droits : la personne (rôle porte) seulement (bloc de 022, plus iban_faux_ailleurs)
do $$
declare f text;
begin
  foreach f in array array['decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)', 'iban_faux_ailleurs(text, text)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
