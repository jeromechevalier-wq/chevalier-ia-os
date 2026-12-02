-- 024 : « L'IBAN est exact » sur un IBAN SUSPECT, en connaissance de cause (Achats, sujet A31, demande de Jérôme du 29/11/2026).
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR).
--
-- Avant : un IBAN suspect pour l'une de ces deux raisons ne pouvait PAS être vérifié, même après un appel au fournisseur :
--   - sa clé de contrôle est fausse (confirmer_iban de 005 refuse « iban_invalide », et la table ibans_confirmes refuse un IBAN
--     dont la clé est fausse) ;
--   - il est déjà vérifié pour un autre fournisseur (confirmer_iban refuse « iban_deja_confirme_ailleurs », et l'index unique
--     ibans_confirmes_actif_unique n'admet qu'UNE vérification active par IBAN dans un espace).
-- Après : l'écran montre un avertissement, la personne le confirme, puis répond à « Qui as-tu appelé, et à quel numéro ? ».
-- La porte appelle alors confirmer_iban_alerte(…, p_raisons_vues => la liste des avertissements MONTRÉS, …). Une raison réelle absente de
-- cette liste (alerte jamais vue) garde son refus ; sans liste, les deux refus restent.
--
-- Ce que fait ce fichier :
--   1. ibans_confirmes : deux colonnes, malgre_cle_fausse et malgre_verifie_ailleurs (faux par défaut : les lignes déjà là ne
--      changent pas). La contrainte de l'IBAN admet une clé fausse SEULEMENT si malgre_cle_fausse est vrai (le format reste exigé :
--      2 lettres, 2 chiffres, 11 à 30 lettres ou chiffres). L'index unique des vérifications actives devient (espace, IBAN, SIREN) :
--      deux fournisseurs peuvent avoir le même IBAN vérifié, mais jamais deux fois le même IBAN actif pour un même fournisseur.
--   2. Déclencheur ad_iban_malgre_alerte : une ligne « malgré l'alerte » ne s'écrit QUE par confirmer_iban_alerte (réglage local
--      app.iban_malgre_alerte posé par la fonction) ; une insertion directe (n8n, robot, porte) est refusée ; les deux colonnes ne
--      changent jamais ensuite. Et, puisque l'index unique n'empêche plus deux fournisseurs d'avoir le même IBAN : toute insertion d'un
--      IBAN déjà vérifié (actif) pour un AUTRE SIREN du même espace est refusée (« iban_deja_confirme_ailleurs ») si malgre_verifie_ailleurs
--      est faux, quel que soit l'appelant (n8n peut écrire dans cette table, 007).
--   3. confirmer_iban_alerte(fournisseur, iban, facture, moyen, raisons vues, qui, qui_id) : la règle de confirmer_iban de 005
--      (copiée ici, 005 n'est pas redéfinie : un rejeu de 005 ne casse rien), plus le drapeau. Chaque alerte passée est écrite sur la
--      ligne ET au journal (« malgre_alerte » : cle_fausse, verifie_ailleurs). Restent refusés quoi qu'il arrive : personne absente,
--      format d'IBAN impossible, réponse trop courte ou trop longue, facture ou fournisseur introuvable, fournisseur sans SIREN, facture
--      refusée, facture d'un autre IBAN ou d'un autre fournisseur, et un IBAN déclaré faux (déclencheur ac_iban_pas_faux de 019,
--      inchangé : un IBAN déclaré faux le reste, définitivement).
--   4. ibans_faux et declarer_iban_faux (019) : « L'IBAN est faux » accepte aussi un IBAN dont la clé est fausse (le format reste
--      exigé). Déclarer faux est toujours le geste prudent : aucun drapeau n'est demandé.
--   5. Droits : confirmer_iban_alerte au rôle porte SEULEMENT (une personne vérifie ; jamais n8n : RPC_INTERDITES_N8N de porte-base.js).
--      Le « revoke … from robot_reflets » est obligatoire : 007 redonne « exécuter » sur toutes les fonctions à chaque rejeu.
--   6. Mode d'emploi : les deux colonnes nouvelles, cadenassées (phrase du lexique IBAN, comme 019).
--   7. confirmer_iban (005, voie de n8n) est redéfinie à l'identique, sauf un point : elle cherche d'abord la vérification active de CE
--      fournisseur (SIREN), puis celle d'un autre. Avant, avec deux lignes actives pour un même IBAN (possible depuis 024), elle pouvait
--      tomber sur celle de l'autre fournisseur et refuser à tort. Elle refuse toujours les deux cas (clé fausse, vérifié ailleurs).
--      005 n'est pas modifiée (déjà installée).
-- Aucune ligne existante n'est réécrite.
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-023), en une transaction
-- (psql -1, lock_timeout=5s), APRÈS 023. Verrous : journal_modifications d'abord, puis ibans_confirmes et ibans_faux en AccessExclusive
-- le temps d'ajouter les colonnes, de changer la contrainte et l'index (tables petites : quelques millisecondes ; si n8n écrit à cet
-- instant, 024 attend 5 s puis s'annule sans rien appliquer : on relance). Au rejeu, rien n'est refait sur les tables (chaque changement
-- est conditionnel) : seules les fonctions sont remplacées. Tout rejeu des migrations va jusqu'à la DERNIÈRE (019 rejouée seule remet
-- l'ancienne declarer_iban_faux, qui refuse une clé fausse).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_faux') is null or to_regprocedure('public.declarer_iban_faux(uuid, text, uuid, text, text, uuid)') is null then
    raise exception '024 demande la migration 019';
  end if;
  if to_regprocedure('public.fermer_voie_n8n()') is null then
    raise exception '024 demande la migration 023';
  end if;
end $$;

-- Les verrous d'abord (le journal en premier), seulement s'il reste quelque chose à changer sur les tables.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute where attrelid = 'public.ibans_confirmes'::regclass and attname = 'malgre_verifie_ailleurs' and not attisdropped)
     or not exists (select 1 from pg_constraint where conrelid = 'public.ibans_faux'::regclass and conname = 'ibans_faux_iban_format') then
    lock table public.ibans_confirmes, public.ibans_faux in access exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les colonnes, la contrainte de l'IBAN, l'index unique
-- Dans un bloc conditionnel : « add column if not exists » prendrait le verrou AccessExclusive même au rejeu.
do $$
declare k text;
begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.ibans_confirmes'::regclass and attname = 'malgre_cle_fausse' and not attisdropped) then
    alter table public.ibans_confirmes add column malgre_cle_fausse boolean not null default false;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.ibans_confirmes'::regclass and attname = 'malgre_verifie_ailleurs' and not attisdropped) then
    alter table public.ibans_confirmes add column malgre_verifie_ailleurs boolean not null default false;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ibans_confirmes'::regclass and conname = 'ibans_confirmes_iban_format') then
    -- La contrainte de 004 (« iban_valide(iban) ») : retrouvée par sa définition, pas par un nom supposé.
    for k in select conname from pg_constraint where conrelid = 'public.ibans_confirmes'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ 'iban_valide\(iban\)' loop
      execute format('alter table public.ibans_confirmes drop constraint %I', k);
    end loop;
    alter table public.ibans_confirmes add constraint ibans_confirmes_iban_format
      check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' and (public.iban_valide(iban) or malgre_cle_fausse));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ibans_faux'::regclass and conname = 'ibans_faux_iban_format') then
    for k in select conname from pg_constraint where conrelid = 'public.ibans_faux'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ 'iban_valide\(iban\)' loop
      execute format('alter table public.ibans_faux drop constraint %I', k);
    end loop;
    alter table public.ibans_faux add constraint ibans_faux_iban_format check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');
  end if;
  -- Même nom d'index (un rejeu de 004, « create unique index if not exists », ne le remet pas sur l'IBAN seul).
  if coalesce((select pg_get_indexdef(i.indexrelid) from pg_index i where i.indexrelid = to_regclass('public.ibans_confirmes_actif_unique')), '')
     !~ '\(espace_id, iban, siren\)' then
    drop index if exists public.ibans_confirmes_actif_unique;
    create unique index ibans_confirmes_actif_unique on public.ibans_confirmes (espace_id, iban, siren) where revoque_le is null;
  end if;
end $$;

-- ------------------------------------------------------------------ 2. Une ligne « malgré l'alerte » : seulement par confirmer_iban_alerte
create or replace function public.ibans_confirmes_malgre_alerte() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (new.malgre_cle_fausse or new.malgre_verifie_ailleurs)
       and coalesce(nullif(current_setting('app.iban_malgre_alerte', true), ''), '') <> 'oui' then
      raise exception 'Un IBAN suspect ne se vérifie qu''avec « L''IBAN est exact » et l''avertissement accepté' using errcode = 'P0001', detail = 'malgre_alerte_refuse';
    end if;
    -- L'index unique est (espace, IBAN, SIREN) : un IBAN déjà vérifié pour un AUTRE fournisseur ne passe qu'avec malgre_verifie_ailleurs.
    if not new.malgre_verifie_ailleurs and new.revoque_le is null
       and exists (select 1 from public.ibans_confirmes c where c.espace_id = new.espace_id and c.iban = new.iban
                     and c.siren is distinct from new.siren and c.revoque_le is null) then
      raise exception 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose' using errcode = 'P0001', detail = 'iban_deja_confirme_ailleurs';
    end if;
  elsif new.malgre_cle_fausse is distinct from old.malgre_cle_fausse or new.malgre_verifie_ailleurs is distinct from old.malgre_verifie_ailleurs then
    raise exception 'Un IBAN vérifié ne se modifie pas' using errcode = 'P0001', detail = 'iban_confirme_fige';
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_malgre_alerte') then
    create trigger ad_iban_malgre_alerte before insert or update on public.ibans_confirmes
      for each row execute function public.ibans_confirmes_malgre_alerte();
  end if;
end $$;

-- ------------------------------------------------------------------ 3. « L'IBAN est exact », avec le drapeau « malgré l'alerte »
-- p_raisons_vues : les avertissements que l'écran a montrés et que la personne a acceptés ('cle_fausse', 'verifie_ailleurs').
-- Refus (P0001, detail) : ceux de confirmer_iban (005) ; raison_alerte_inconnue (un autre code) ; iban_invalide (format impossible, ou clé
-- fausse sans « cle_fausse » dans la liste) ; iban_deja_confirme_ailleurs (sans « verifie_ailleurs » dans la liste) ; iban_declare_faux
-- (déclencheur de 019, toujours).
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
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'L''IBAN est exact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if exists (select 1 from unnest(v_vues) r where r is null or r not in ('cle_fausse', 'verifie_ailleurs')) then
    raise exception 'Raison d''alerte inconnue' using errcode = 'P0001', detail = 'raison_alerte_inconnue';
  end if;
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
  perform 1 from public.factures_identite where id = p_facture_id for share;
  select * into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if v_f.statut = 'refusee' then
    raise exception 'Une facture refusée ne sert pas à vérifier un IBAN' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_f.iban_normalise is distinct from v_iban then
    raise exception 'Cette facture ne porte pas cet IBAN' using errcode = 'P0001', detail = 'facture_iban_different';
  end if;
  if v_f.fournisseur_siren is distinct from v_four.siren then
    raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
  end if;
  -- Déjà vérifié pour CE fournisseur : rien de neuf.
  select c.id into v_id from public.ibans_confirmes c where c.iban = v_iban and c.siren = v_four.siren and c.revoque_le is null;
  if v_id is not null then
    return query select v_id, true;
    return;
  end if;
  if exists (select 1 from public.ibans_confirmes c where c.iban = v_iban and c.siren <> v_four.siren and c.revoque_le is null) then
    if not 'verifie_ailleurs' = any(v_vues) then
      raise exception 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose' using errcode = 'P0001', detail = 'iban_deja_confirme_ailleurs';
    end if;
    v_ailleurs := true;
  end if;
  perform set_config('app.iban_malgre_alerte', case when v_cle_fausse or v_ailleurs then 'oui' else '' end, true);
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, confirme_par_id, malgre_cle_fausse, malgre_verifie_ailleurs)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_moyen, btrim(p_qui), p_qui_id, v_cle_fausse, v_ailleurs)
  returning id into v_id;
  perform set_config('app.iban_malgre_alerte', '', true);
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'moyen_verification', v_moyen)
    || case when v_cle_fausse or v_ailleurs then jsonb_build_object('malgre_alerte',
         to_jsonb(array_remove(array[case when v_cle_fausse then 'cle_fausse' end, case when v_ailleurs then 'verifie_ailleurs' end], null)))
       else '{}'::jsonb end);
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ 3 bis. confirmer_iban (005) : la ligne de CE fournisseur d'abord
-- Copie de 005, un seul changement (marqué « 024 ») : avec deux vérifications actives du même IBAN, le bon fournisseur est trouvé.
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
  if not public.iban_valide(v_iban) then
    raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu) : il ne peut pas être confirmé' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if char_length(v_moyen) < 3 or char_length(v_moyen) > 500 then
    raise exception 'Dis comment tu as vérifié cet IBAN (de 3 à 500 caractères)' using errcode = 'P0001', detail = 'moyen_verification_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  perform 1 from public.factures_identite where id = p_facture_id for share;
  select * into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu : son IBAN ne peut pas être confirmé' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if v_f.statut = 'refusee' then
    raise exception 'Une facture refusée ne peut pas servir à confirmer un IBAN' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_f.iban_normalise is distinct from v_iban then
    raise exception 'L''IBAN de cette facture n''est pas celui que tu confirmes' using errcode = 'P0001', detail = 'facture_iban_different';
  end if;
  if v_f.fournisseur_siren is distinct from v_four.siren then
    raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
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
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, confirme_par_id)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_moyen, btrim(p_qui), p_qui_id)
  returning id into v_id;
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'moyen_verification', v_moyen));
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ 4. « L'IBAN est faux » : une clé fausse est acceptée (le format reste exigé)
-- Même fonction que 019, une seule différence : le contrôle de l'IBAN porte sur son format, plus sur sa clé.
create or replace function public.declarer_iban_faux(p_fournisseur_id uuid, p_iban text, p_facture_id uuid, p_reponse text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g'));
  v_reponse text := btrim(coalesce(p_reponse, ''));
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_actif uuid;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'IBAN faux : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if v_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' then
    raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu)' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if char_length(v_reponse) < 3 or char_length(v_reponse) > 500 then
    raise exception 'Dis pourquoi cet IBAN est faux (de 3 à 500 caractères)' using errcode = 'P0001', detail = 'reponse_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  if p_facture_id is not null then
    perform 1 from public.factures_identite where id = p_facture_id for share;
  end if;
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if p_facture_id is not null then
    select * into v_f from public.factures f where f.id = p_facture_id;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if v_f.iban_normalise is distinct from v_iban then
      raise exception 'L''IBAN de cette facture n''est pas celui-ci' using errcode = 'P0001', detail = 'facture_iban_different';
    end if;
    if v_f.fournisseur_siren is distinct from v_four.siren then
      raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
    end if;
  end if;
  insert into public.ibans_faux (fournisseur_id, siren, iban, facture_id, reponse, declare_par)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_reponse, btrim(p_qui))
  returning id into v_id;
  perform public.journaliser_modification('ibans_faux', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'reponse', v_reponse));
  select c.id into v_actif from public.ibans_confirmes c where c.iban = v_iban and c.siren = v_four.siren and c.revoque_le is null;
  if v_actif is not null then
    perform public.revoquer_iban_type(v_actif, left('IBAN faux : ' || v_reponse, 500), 'autre', p_qui, p_qui_id);
  end if;
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 5. Droits
do $$ begin
  -- La vérification « malgré l'alerte » : une personne seulement (rôle porte), jamais n8n.
  revoke all on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) from public, indicateurs, robot_reflets;
  grant execute on function public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid) to porte;
  -- Le déclencheur s'exécute pour tous ceux qui écrivent dans ibans_confirmes (comme ceux de 019).
  revoke all on function public.ibans_confirmes_malgre_alerte() from public;
  grant execute on function public.ibans_confirmes_malgre_alerte() to porte, robot_reflets, indicateurs;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 6. Le mode d'emploi
select public.remplir_mode_emploi();
create or replace function pg_temp.cas_024(p_objet text, p_champ text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, 'saisi', 'non', p_phrase, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_024('ibans_confirmes', c,
         'L''IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J''ai vérifié / J''ai appelé » (L''IBAN est exact, L''IBAN est faux, Le fournisseur a changé d''IBAN).')
  from unnest(array['malgre_cle_fausse', 'malgre_verifie_ailleurs']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
