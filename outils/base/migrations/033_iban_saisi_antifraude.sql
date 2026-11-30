-- 033 : IBAN saisi à la main, trois durcissements anti-fraude (Achats, sujet A71 du 29/11/2026, venu de la PR 831 / migration 028).
-- Décision prise seul : on durcit, c'est le plus prudent. Noms génériques (règle du 28/11/2026).
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR). 029 à 032 sont pris par des PR ouvertes.
--
-- Avant (028) :
--   - un IBAN saisi à la main, déclaré FAUX pour un AUTRE fournisseur, se vérifiait sans facture (« J'ai vérifié », confirmer_iban) sans aucun
--     avertissement (le chemin avec facture, lui, connaît « malgré l'alerte » : raisons_alerte / p_raisons_vues de 024) ;
--   - un IBAN saisi, seulement VU sur la facture d'un autre SIREN, était dit « suspect » par l'écran seul (calcul de l'écran) : pour la base
--     (etat_iban_saisi) il restait « à vérifier », et la case « vérifié au téléphone » de « + Fournisseur » le vérifiait d'office.
-- Après :
--   1. Sans facture, un IBAN déclaré faux pour un autre fournisseur ne se vérifie qu'avec l'avertissement accepté : confirmer_iban_alerte reçoit le
--      code « faux_ailleurs » dans p_raisons_vues (la porte : raisons_alerte). Sans lui : refus « malgre_alerte_refuse » (code de 024), par
--      confirmer_iban, par confirmer_iban_alerte ET par le déclencheur ad_iban_sans_facture (028) pour toute insertion directe.
--      Le chemin AVEC facture ne change pas.
--   2. code_iban_saisi(siren, iban) : la raison vue par la base (verifie, verifie_ailleurs, faux_ailleurs, vu_ailleurs, a_verifier) ;
--      etat_iban_saisi (028) en dérive : « vu sur la facture d'un autre SIREN » donne maintenant « suspect » dans la base aussi (saisir_iban,
--      creer_fournisseur : jamais vérifié d'office par la case « vérifié au téléphone »). La vue v_ibans_saisis_etat rend, pour chaque IBAN saisi,
--      cet état et sa raison : l'écran la lit au lieu de recalculer (repli : son calcul d'avant si la vue manque).
--   3. Déjà vérifié pour un autre fournisseur ET sans facture : le refus existait (iban_deja_confirme_ailleurs) ; confirmer_iban_alerte le garde
--      MÊME avec l'avertissement accepté (sans facture, « malgré l'alerte » ne passe jamais sur ce cas). L'écran dit pourquoi en français.
-- Aucune table modifiée, aucune ligne réécrite, aucun déclencheur, verrou ni RLS retiré : des fonctions redéfinies (create or replace, en recopiant la
-- DERNIÈRE définition : confirmer_iban et ibans_confirmes_sans_facture de 028, etat_iban_saisi de 028, confirmer_iban_alerte de 024 ; lignes
-- changées marquées « 033 ») et une vue nouvelle.
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-028), en une transaction (psql -1,
-- lock_timeout=5s), APRÈS 028. Verrou : journal_modifications seulement (comme au rejeu de 028). Tout rejeu des migrations va jusqu'à la DERNIÈRE
-- (028 rejouée seule remet l'ancienne confirmer_iban, sans le contrôle « faux_ailleurs »).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_saisis') is null or to_regprocedure('public.etat_iban_saisi(text, text)') is null then
    raise exception '033 demande la migration 028';
  end if;
  if to_regprocedure('public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)') is null then
    raise exception '033 demande la migration 024';
  end if;
end $$;

-- Le verrou d'abord (le journal en premier), dans un bloc « do » : tester.js joue sans transaction.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 2. La raison d'un IBAN saisi, vue par la base
-- 033 : verifie (vérification active pour ce SIREN), verifie_ailleurs (vérification active pour un AUTRE SIREN), faux_ailleurs (déclaré faux pour un
-- AUTRE SIREN), vu_ailleurs (lu sur une facture d'un AUTRE SIREN, quel que soit son statut : comme l'écran), sinon a_verifier.
create or replace function public.code_iban_saisi(p_siren text, p_iban text) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.ibans_confirmes c where c.iban = p_iban and c.siren = p_siren and c.revoque_le is null) then 'verifie'
    when exists (select 1 from public.ibans_confirmes c where c.iban = p_iban and c.siren <> p_siren and c.revoque_le is null) then 'verifie_ailleurs'
    when exists (select 1 from public.ibans_faux x where x.iban = p_iban and x.siren <> p_siren) then 'faux_ailleurs'
    when exists (select 1 from public.factures f where f.iban_normalise = p_iban and f.fournisseur_siren is not null and f.fournisseur_siren <> p_siren) then 'vu_ailleurs' -- 033
    else 'a_verifier' end
$$;

-- Même signature et mêmes valeurs rendues que 028 (verifie, suspect, a_verifier) : la porte (ETATS_IBAN_RENDUS) ne change pas.
create or replace function public.etat_iban_saisi(p_siren text, p_iban text) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case public.code_iban_saisi(p_siren, p_iban) -- 033 : la raison d'abord (« vu ailleurs » compte désormais)
    when 'verifie' then 'verifie'
    when 'a_verifier' then 'a_verifier'
    else 'suspect' end
$$;

-- La vue que lit l'écran (une ligne par IBAN saisi). security_invoker : elle lit avec les droits (et l'espace) de celui qui l'interroge.
create or replace view public.v_ibans_saisis_etat with (security_invoker = true) as
  select s.id, s.fournisseur_id, s.siren, s.iban,
         public.etat_iban_saisi(s.siren, s.iban) as etat,
         public.code_iban_saisi(s.siren, s.iban) as code
    from public.ibans_saisis s;

-- ------------------------------------------------------------------ 1. Le déclencheur des vérifications sans facture (028) : « faux ailleurs »
create or replace function public.ibans_confirmes_sans_facture() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  -- Relecture Fable PR 831 : sans facture, seule la porte (une personne) vérifie un IBAN ; n8n (robot_reflets) ne le peut jamais.
  if new.facture_id is null and current_user::text <> 'porte' then
    raise exception 'Un IBAN sans facture ne se vérifie que par une personne' using errcode = 'P0001', detail = 'sans_facture_personne_seulement';
  end if;
  if new.facture_id is null
     and not exists (select 1 from public.ibans_saisis s where s.fournisseur_id = new.fournisseur_id and s.iban = new.iban) then
    raise exception 'Un IBAN lu sur une facture se vérifie avec sa facture' using errcode = 'P0001', detail = 'facture_obligatoire';
  end if;
  -- 033 : sans facture, un IBAN déclaré faux pour un AUTRE fournisseur ne s'écrit qu'avec l'avertissement accepté (confirmer_iban_alerte).
  if new.facture_id is null
     and exists (select 1 from public.ibans_faux x where x.iban = new.iban and x.siren is distinct from new.siren)
     and coalesce(nullif(current_setting('app.iban_malgre_alerte', true), ''), '') <> 'oui' then
    raise exception 'Un IBAN suspect ne se vérifie qu''avec « L''IBAN est exact » et l''avertissement accepté' using errcode = 'P0001', detail = 'malgre_alerte_refuse';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 1 bis. confirmer_iban (copie de 028) : « faux ailleurs » sans facture refusé
create or replace function public.confirmer_iban(p_fournisseur_id uuid, p_iban text, p_facture_id uuid, p_moyen text, p_qui text, p_qui_id uuid default null)
returns table(iban_id uuid, existait boolean) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g'));
  v_moyen text := btrim(coalesce(p_moyen, ''));
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_exist public.ibans_confirmes%rowtype;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Confirmation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Relecture Fable PR 831 : la vérification SANS facture (IBAN saisi à la main) est réservée au rôle porte (écran, assistant) ; n8n garde
  -- l'ancienne voie, toujours avec une facture.
  if p_facture_id is null and current_user::text <> 'porte' then
    raise exception 'Un IBAN sans facture ne se vérifie que par une personne' using errcode = 'P0001', detail = 'sans_facture_personne_seulement';
  end if;
  if not public.iban_valide(v_iban) then
    raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu) : il ne peut pas être confirmé' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if char_length(v_moyen) < 3 or char_length(v_moyen) > 500 then
    raise exception 'Dis comment tu as vérifié cet IBAN (de 3 à 500 caractères)' using errcode = 'P0001', detail = 'moyen_verification_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  if p_facture_id is not null then
    perform 1 from public.factures_identite where id = p_facture_id for share;
    select * into v_f from public.factures f where f.id = p_facture_id;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
  end if;
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu : son IBAN ne peut pas être confirmé' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if p_facture_id is not null then
    if v_f.statut = 'refusee' then
      raise exception 'Une facture refusée ne peut pas servir à confirmer un IBAN' using errcode = 'P0001', detail = 'facture_refusee';
    end if;
    if v_f.iban_normalise is distinct from v_iban then
      raise exception 'L''IBAN de cette facture n''est pas celui que tu confirmes' using errcode = 'P0001', detail = 'facture_iban_different';
    end if;
    if v_f.fournisseur_siren is distinct from v_four.siren then
      raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
    end if;
  elsif not exists (select 1 from public.ibans_saisis s where s.fournisseur_id = v_four.id and s.iban = v_iban) then
    raise exception 'Un IBAN lu sur une facture se vérifie avec sa facture' using errcode = 'P0001', detail = 'facture_obligatoire';
  end if;
  -- 024 : d'abord la vérification de CE fournisseur, puis celle d'un autre (deux lignes actives possibles depuis 024).
  select * into v_exist from public.ibans_confirmes c where c.iban = v_iban and c.siren = v_four.siren and c.revoque_le is null;
  if found then
    return query select v_exist.id, true;
    return;
  end if;
  if exists (select 1 from public.ibans_confirmes c where c.iban = v_iban and c.siren <> v_four.siren and c.revoque_le is null) then
    raise exception 'Cet IBAN est déjà confirmé pour un autre fournisseur : appelle avant toute chose' using errcode = 'P0001', detail = 'iban_deja_confirme_ailleurs';
  end if;
  -- 033 : sans facture, un IBAN déclaré faux pour un AUTRE fournisseur passe seulement par confirmer_iban_alerte (avertissement « faux_ailleurs » accepté).
  if p_facture_id is null and exists (select 1 from public.ibans_faux x where x.iban = v_iban and x.siren <> v_four.siren) then -- 033
    raise exception 'Un IBAN suspect ne se vérifie qu''avec « L''IBAN est exact » et l''avertissement accepté' using errcode = 'P0001', detail = 'malgre_alerte_refuse'; -- 033
  end if; -- 033
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, confirme_par_id)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_moyen, btrim(p_qui), p_qui_id)
  returning id into v_id;
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'moyen_verification', v_moyen));
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ 1 ter et 3. confirmer_iban_alerte (copie de 024) : sans facture pour un IBAN saisi
-- p_raisons_vues : les avertissements que l'écran a montrés et que la personne a acceptés ('cle_fausse', 'verifie_ailleurs', et depuis 033 'faux_ailleurs').
-- 033 : la facture devient facultative, SEULEMENT pour un IBAN saisi à la main pour ce fournisseur (comme confirmer_iban de 028). Sans facture :
--   - déclaré faux pour un autre fournisseur : « faux_ailleurs » doit être dans la liste, sinon malgre_alerte_refuse ;
--   - déjà vérifié pour un autre fournisseur : TOUJOURS refusé (iban_deja_confirme_ailleurs), même avec « verifie_ailleurs » dans la liste.
-- Avec une facture : exactement le chemin de 024 (« faux_ailleurs » dans la liste n'y change rien).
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
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'L''IBAN est exact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if exists (select 1 from unnest(v_vues) r where r is null or r not in ('cle_fausse', 'verifie_ailleurs', 'faux_ailleurs')) then -- 033 : faux_ailleurs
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
    if p_facture_id is null or not 'verifie_ailleurs' = any(v_vues) then -- 033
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
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_moyen, btrim(p_qui), p_qui_id, v_cle_fausse, v_ailleurs)
  returning id into v_id;
  perform set_config('app.iban_malgre_alerte', '', true);
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'moyen_verification', v_moyen)
    || case when v_cle_fausse or v_ailleurs or v_faux_ailleurs then jsonb_build_object('malgre_alerte', -- 033 : faux_ailleurs
         to_jsonb(array_remove(array[case when v_cle_fausse then 'cle_fausse' end, case when v_ailleurs then 'verifie_ailleurs' end,
                                     case when v_faux_ailleurs then 'faux_ailleurs' end], null))) -- 033
       else '{}'::jsonb end);
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ 4. Droits (posés ici : 033 se joue SEULE ; 007 redonne « exécuter » à chaque rejeu)
do $$
declare f text;
begin
  -- « L'IBAN est exact » malgré l'alerte : une personne seulement (rôle porte), jamais n8n (comme 024).
  revoke all on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) from public, indicateurs, robot_reflets;
  grant execute on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) to porte;
  -- Les outils sans écriture et le déclencheur : porte, robot_reflets (l'ancienne voie de n8n vérifie encore un IBAN) et indicateurs (comme 028).
  foreach f in array array['code_iban_saisi(text, text)', 'etat_iban_saisi(text, text)', 'ibans_confirmes_sans_facture()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;
-- La vue : lue par l'écran (porte) ; robot_reflets et indicateurs lisent comme ibans_saisis (028). Les vues ne vont pas au registre (il ne cite que des tables).
revoke all on public.v_ibans_saisis_etat from public;
grant select on public.v_ibans_saisis_etat to porte, robot_reflets, indicateurs;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
