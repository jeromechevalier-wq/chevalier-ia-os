-- 037 : « L'IBAN est exact » sur un IBAN vu seulement sur une facture REFUSÉE de ce fournisseur (Achats, sujet A78, décision de Jérôme du 30/11/2026).
-- PLAN : pas encore appliquée à la base de l'espace pilote (geste séparé de la session principale, fait APRÈS la fusion de la PR). À installer APRÈS 033.
-- Numéro : 035 et 036 sont pris par A75 et A64, 038 par A81 ; 037 est libre.
--
-- Avant (033) : un IBAN lu seulement sur une facture refusée ne pouvait pas être vérifié (« Une facture refusée ne sert pas à vérifier un IBAN »), même
-- après un appel au fournisseur : l'écran n'avait aucune facture utilisable à donner, et confirmer_iban_alerte refusait « facture_obligatoire ».
-- Après : une SEULE fonction redéfinie, confirmer_iban_alerte (recopie de la DERNIÈRE définition, celle de 033 ; lignes changées marquées « 037 ») :
--   1. un nouveau code d'avertissement accepté, « facture_refusee » (l'écran montre « Cet IBAN vient seulement d'une facture refusée. Tu l'as vérifié par
--      téléphone auprès du fournisseur ? » et attend « Confirmer ») ;
--   2. avec ce code, SANS facture donnée et pour un IBAN qui n'est pas saisi à la main : la base cherche elle-même la facture refusée la plus récente de CE
--      fournisseur (même SIREN) qui porte CET IBAN, dans la vue factures (cloisonnée par espace), et la note sur la vérification (ibans_confirmes.facture_id).
--      Une facture NON refusée de ce fournisseur qui porte l'IBAN : refus « facture_obligatoire » (l'IBAN se vérifie depuis elle). Aucune : refus
--      « facture_obligatoire » (comme avant). Une facture refusée DONNÉE explicitement (p_facture_id) reste refusée « facture_refusee » (inchangé) ;
--   3. sévérité « sans facture » gardée pour « déclaré faux pour un autre fournisseur » (« faux_ailleurs » exigé dans la liste) ;
--   4. décision de Jérôme du 30/11/2026 : « déjà vérifié pour un autre fournisseur » n'est PAS bloqué sur ce chemin : il passe avec « verifie_ailleurs » dans
--      la liste (l'écran demande une seconde confirmation, avec le nom des deux fournisseurs), écrit sur la ligne (malgre_verifie_ailleurs) et au journal.
--      Le chemin « IBAN saisi à la main sans facture » de 033 ne change pas : là, « déjà vérifié ailleurs » reste toujours refusé ;
--   5. journal : « malgre_alerte » porte « facture_refusee » (en dernier) quand la facture refusée a été trouvée et notée ; jamais quand le code a été
--      envoyé mais que le chemin d'origine a joué (IBAN saisi, facture donnée) : on n'écrit que les raisons réelles.
-- confirmer_iban (sans avertissement, ouverte aussi à l'ancienne voie de n8n) n'est PAS redéfinie : sans l'avertissement accepté, rien ne passe.
-- Aucune table modifiée, aucune ligne réécrite, aucun déclencheur ni verrou retiré, pas de colonne nouvelle (comme 033 pour « faux_ailleurs ») : la trace
-- est la ligne ibans_confirmes (qui, quand, par où, facture refusée, réponse) et la ligne du journal (« malgre_alerte »). Pas de verrou de table (comme 032).
-- Pas de verrou de ligne sur la facture refusée trouvée (l'ordre « fournisseur puis facture » serait l'inverse de l'ordre existant) : le verrou de l'IBAN
-- (pg_advisory_xact_lock) est déjà pris plus haut.
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-033), en une transaction (psql -1, lock_timeout=5s),
-- APRÈS 033. Rejouable (create or replace, même signature). Tout rejeu des migrations va jusqu'à la DERNIÈRE (033 rejouée seule remet l'ancienne fonction).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.code_iban_saisi(text, text)') is null
     or to_regprocedure('public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)') is null then
    raise exception '037 demande la migration 033';
  end if;
end $$;

-- ------------------------------------------------------------------ confirmer_iban_alerte (copie de 033) : facture refusée trouvée par la base
-- p_raisons_vues : les avertissements que l'écran a montrés et que la personne a acceptés ('cle_fausse', 'verifie_ailleurs', 'faux_ailleurs' et, depuis 037,
-- 'facture_refusee').
create or replace function public.confirmer_iban_alerte(p_fournisseur_id uuid, p_iban text, p_facture_id uuid, p_moyen text, p_raisons_vues text[],
                                                        p_qui text, p_qui_id uuid default null)
returns table(iban_id uuid, existait boolean) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g'));
  v_moyen text := btrim(coalesce(p_moyen, ''));
  v_vues text[] := coalesce(p_raisons_vues, '{}'::text[]);
  v_cle_fausse boolean := false;
  v_ailleurs boolean := false;
  v_faux_ailleurs boolean := false; -- 033
  v_facture_id uuid := p_facture_id; -- 037 : la facture notée sur la vérification (celle donnée, ou la facture refusée trouvée par la base)
  v_refusee boolean := false; -- 037 : vérifié depuis une facture refusée de CE fournisseur (avertissement « facture_refusee » accepté)
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'L''IBAN est exact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if exists (select 1 from unnest(v_vues) r where r is null or r not in ('cle_fausse', 'verifie_ailleurs', 'faux_ailleurs', 'facture_refusee')) then -- 033 : faux_ailleurs ; 037 : facture_refusee
    raise exception 'Raison d''alerte inconnue' using errcode = 'P0001', detail = 'raison_alerte_inconnue';
  end if;
  -- 033 : sans facture, une personne seulement (comme confirmer_iban de 028 ; la fonction n'est donnée qu'au rôle porte).
  if p_facture_id is null and current_user::text <> 'porte' then -- 033
    raise exception 'Un IBAN sans facture ne se vérifie que par une personne' using errcode = 'P0001', detail = 'sans_facture_personne_seulement'; -- 033
  end if; -- 033
  if v_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' then
    raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu)' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if not public.iban_valide(v_iban) then
    if not 'cle_fausse' = any(v_vues) then
      raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu)' using errcode = 'P0001', detail = 'iban_invalide';
    end if;
    v_cle_fausse := true;
  end if;
  if char_length(v_moyen) < 3 or char_length(v_moyen) > 500 then
    raise exception 'Dis qui tu as appelé, et à quel numéro (de 3 à 500 caractères)' using errcode = 'P0001', detail = 'moyen_verification_obligatoire';
  end if;
  -- Même verrou que confirmer_iban (005) et declarer_iban_faux (019).
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  if p_facture_id is not null then -- 033 : la facture est facultative pour un IBAN saisi
    perform 1 from public.factures_identite where id = p_facture_id for share;
    select * into v_f from public.factures f where f.id = p_facture_id;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
  end if; -- 033
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  -- 037 : IBAN vu seulement sur une facture REFUSÉE de ce fournisseur, avertissement « facture_refusee » accepté. La base cherche elle-même la facture
  -- 037 : (vue factures : cloisonnée par espace ; même SIREN ET même IBAN). Une facture non refusée qui le porte : l'IBAN se vérifie depuis elle.
  if p_facture_id is null and 'facture_refusee' = any(v_vues) -- 037
     and not exists (select 1 from public.ibans_saisis s where s.fournisseur_id = v_four.id and s.iban = v_iban) then -- 037
    if exists (select 1 from public.factures f where f.iban_normalise = v_iban and f.fournisseur_siren = v_four.siren and f.statut <> 'refusee') then -- 037
      raise exception 'Un IBAN lu sur une facture se vérifie avec sa facture' using errcode = 'P0001', detail = 'facture_obligatoire'; -- 037
    end if; -- 037
    select f.id into v_facture_id from public.factures f -- 037
     where f.iban_normalise = v_iban and f.fournisseur_siren = v_four.siren and f.statut = 'refusee' -- 037
     order by f.created_at desc, f.id desc limit 1; -- 037
    if v_facture_id is not null then v_refusee := true; end if; -- 037
  end if; -- 037
  if p_facture_id is not null then -- 033
    if v_f.statut = 'refusee' then
      raise exception 'Une facture refusée ne sert pas à vérifier un IBAN' using errcode = 'P0001', detail = 'facture_refusee';
    end if;
    if v_f.iban_normalise is distinct from v_iban then
      raise exception 'Cette facture ne porte pas cet IBAN' using errcode = 'P0001', detail = 'facture_iban_different';
    end if;
    if v_f.fournisseur_siren is distinct from v_four.siren then
      raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
    end if;
  elsif v_refusee then -- 037 : la facture refusée trouvée ci-dessus (même SIREN, même IBAN)
    null; -- 037
  elsif not exists (select 1 from public.ibans_saisis s where s.fournisseur_id = v_four.id and s.iban = v_iban) then -- 033
    raise exception 'Un IBAN lu sur une facture se vérifie avec sa facture' using errcode = 'P0001', detail = 'facture_obligatoire'; -- 033
  end if;
  -- Déjà vérifié pour CE fournisseur : rien de neuf.
  select c.id into v_id from public.ibans_confirmes c where c.iban = v_iban and c.siren = v_four.siren and c.revoque_le is null;
  if v_id is not null then
    return query select v_id, true;
    return;
  end if;
  if exists (select 1 from public.ibans_confirmes c where c.iban = v_iban and c.siren <> v_four.siren and c.revoque_le is null) then
    -- 033 : sans facture, jamais « malgré l'alerte » sur un IBAN déjà vérifié pour un autre fournisseur (le refus de 028 reste).
    -- 037 (décision de Jérôme du 30/11/2026) : depuis une facture refusée, « malgré l'alerte » passe avec « verifie_ailleurs » accepté (seconde confirmation de l'écran).
    if (p_facture_id is null and not v_refusee) or not 'verifie_ailleurs' = any(v_vues) then -- 033 ; 037 : v_refusee
      raise exception 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose' using errcode = 'P0001', detail = 'iban_deja_confirme_ailleurs';
    end if;
    v_ailleurs := true;
  end if;
  -- 033 : sans facture, un IBAN déclaré faux pour un AUTRE fournisseur passe seulement avec « faux_ailleurs » dans la liste.
  if p_facture_id is null and exists (select 1 from public.ibans_faux x where x.iban = v_iban and x.siren <> v_four.siren) then -- 033
    if not 'faux_ailleurs' = any(v_vues) then -- 033
      raise exception 'Un IBAN suspect ne se vérifie qu''avec « L''IBAN est exact » et l''avertissement accepté' using errcode = 'P0001', detail = 'malgre_alerte_refuse'; -- 033
    end if; -- 033
    v_faux_ailleurs := true; -- 033
  end if; -- 033
  perform set_config('app.iban_malgre_alerte', case when v_cle_fausse or v_ailleurs or v_faux_ailleurs then 'oui' else '' end, true); -- 033 : faux_ailleurs
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, confirme_par_id, malgre_cle_fausse, malgre_verifie_ailleurs)
  values (v_four.id, v_four.siren, v_iban, v_facture_id, v_moyen, btrim(p_qui), p_qui_id, v_cle_fausse, v_ailleurs)
  returning id into v_id;
  perform set_config('app.iban_malgre_alerte', '', true);
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', v_facture_id, 'moyen_verification', v_moyen) -- 037 : v_facture_id
    || case when v_cle_fausse or v_ailleurs or v_faux_ailleurs or v_refusee then jsonb_build_object('malgre_alerte', -- 033 : faux_ailleurs ; 037 : facture_refusee
         to_jsonb(array_remove(array[case when v_cle_fausse then 'cle_fausse' end, case when v_ailleurs then 'verifie_ailleurs' end,
                                     case when v_faux_ailleurs then 'faux_ailleurs' end, case when v_refusee then 'facture_refusee' end], null))) -- 033 ; 037
       else '{}'::jsonb end);
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ Droits (redits APRÈS la fonction : 007 redonne « exécuter » à chaque rejeu)
do $$ begin
  -- « L'IBAN est exact » malgré l'alerte : une personne seulement (rôle porte), jamais n8n (comme 024 et 033).
  revoke all on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) from public, indicateurs, robot_reflets;
  grant execute on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) to porte;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
