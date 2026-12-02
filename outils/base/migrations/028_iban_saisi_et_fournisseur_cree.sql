-- 028 : saisir un IBAN à la main (RIB reçu à part) et créer un fournisseur avant sa première facture (Achats, PR A48 et A49 du 29/11/2026).
-- Jérôme, 29/11/2026 : « on peut recevoir des factures qui ne comportent pas d'IBAN : il faut qu'on puisse le rentrer à la main » ; et créer un
-- fournisseur pendant qu'on l'a au téléphone, avec son IBAN, pour ne pas bloquer les paiements plus tard. Noms génériques (règle du 28/11/2026).
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR).
--
-- Règle « une porte par action » (28/11/2026) : chaque geste est UNE action du service des Achats (functions/src/base/achats-base.js : saisir_iban,
-- creer_fournisseur), réservée aux personnes (écran, assistant ; jamais n8n). La règle est ICI, écrite une fois.
--
-- Ce que fait ce fichier :
--   1. ibans_saisis : les IBAN tapés à la main par une personne (RIB reçu à part), en ajout seul. Un IBAN saisi n'est JAMAIS vérifié d'office :
--      il est « à vérifier » tant que personne n'a dit « L'IBAN est exact » (J'ai vérifié / J'ai appelé). origine : « fiche » (bouton
--      « Saisir l'IBAN (RIB reçu à part) ») ou « creation » (fenêtre « + Fournisseur »).
--   2. ibans_confirmes.facture_id devient facultatif, SEULEMENT pour un IBAN saisi à la main pour ce fournisseur (déclencheur ad_iban_sans_facture :
--      sans facture et sans saisie, refus « facture_obligatoire »). Un IBAN lu sur une facture se vérifie toujours avec sa facture.
--   3. confirmer_iban (005) redéfinie : même règle, même signature, mêmes refus ; la facture devient facultative pour un IBAN saisi à la main
--      (« L'IBAN est exact » sans facture), par le rôle porte seulement (n8n : « sans_facture_personne_seulement »). Avec une facture : exactement comme avant. Les droits de la fonction sont gardés (create or replace).
--   4. enregistrer_iban_saisi(fournisseur, iban, origine, qui) (interne) et saisir_iban(fournisseur, iban, qui) : contrôle la clé de l'IBAN
--      (iban_valide de 002), refuse un IBAN déclaré faux pour ce SIREN (iban_declare_faux), un fournisseur sans SIREN, et rend l'état :
--      « verifie » (déjà vérifié pour lui : rien n'est écrit), « suspect » (déjà vérifié pour un AUTRE fournisseur, comme un IBAN lu sur une
--      facture, ou déclaré faux pour un AUTRE fournisseur), sinon « a_verifier ».
--   5. creer_fournisseur(siren ou siret, nom, ville, e-mail, iban, vérifié au téléphone, qui) : le SIREN (ou le SIRET) est obligatoire, sa clé
--      est contrôlée ; un SIREN déjà connu est refusé (« fournisseur_existe », l'identifiant de la fiche existante dans « hint ») ; l'agence
--      (SIRET et/ou ville) par ajouter_agence de 021 ; l'IBAN par enregistrer_iban_saisi ; case cochée : confirmer_iban sans facture, motif
--      « vérifié par téléphone à la création » (un IBAN « suspect » ne se vérifie jamais ainsi : il reste à vérifier).
--   6. Droits : les fonctions nouvelles au rôle porte SEULEMENT (jamais robot_reflets : n8n ne saisit ni ne vérifie un IBAN, ne crée pas de
--      fournisseur par ce chemin) ; ibans_saisis : porte lit et ajoute, robot_reflets et indicateurs lisent (le déclencheur ad_iban_sans_facture
--      la lit quand n8n vérifie un IBAN par l'ancienne voie).
--   7. Registre, listes fermées, mode d'emploi (« + » refusé : on saisit un IBAN depuis la fiche du fournisseur).
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français, carte fermée).
-- Aucune ligne d'un espace n'est réécrite.
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-023), en une transaction (psql -1,
-- lock_timeout=5s), APRÈS 019, 021, 022 et 024. Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la
-- 1re application, ibans_confirmes en AccessExclusive le temps de rendre facture_id facultatif (instantané, sans réécriture), fournisseurs et
-- etablissements_fournisseur en ShareRowExclusive (les lectures passent). Au rejeu : journal_modifications et ibans_saisis seulement.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE (005 rejouée seule remet l'ancienne confirmer_iban, qui exige une facture).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_faux') is null or to_regprocedure('public.ajouter_agence(uuid, text, text, text, text, uuid)') is null then
    raise exception '028 demande les migrations 019 et 021';
  end if;
  if to_regprocedure('public.personne_id(text)') is null then
    raise exception '028 demande la migration 022';
  end if;
  -- 028 redéfinit confirmer_iban : elle reprend le changement de 024 (la vérification de CE fournisseur d'abord) ; 024 doit donc être passée avant.
  if to_regprocedure('public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)') is null then
    raise exception '028 demande la migration 024';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue sans transaction.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.ibans_saisis') is null then
    lock table public.fournisseurs, public.etablissements_fournisseur in share row exclusive mode;
    lock table public.ibans_confirmes in access exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les IBAN saisis à la main (ajout seul)
create table if not exists public.ibans_saisis (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  siren text not null check (siren ~ '^[0-9]{9}$'),
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' and public.iban_valide(iban)),
  origine text not null check (origine in ('fiche', 'creation')),
  saisi_par text not null check (char_length(btrim(saisi_par)) > 0),
  saisi_le timestamptz not null default now()
);
select public.poser_socle('ibans_saisis');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.ibans_saisis'::regclass and conname = 'ibans_saisis_fournisseur_fk') then
    alter table public.ibans_saisis add constraint ibans_saisis_fournisseur_fk
      foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
  end if;
end $$;
-- Un IBAN se saisit une fois par fournisseur (une seconde saisie rend la première).
create unique index if not exists ibans_saisis_unique on public.ibans_saisis (espace_id, fournisseur_id, iban);
create index if not exists ibans_saisis_iban_idx on public.ibans_saisis (espace_id, iban);

drop trigger if exists ibans_saisis_ajout_seul on public.ibans_saisis;
create trigger ibans_saisis_ajout_seul before update on public.ibans_saisis for each row execute function public.ajout_seul();
-- L'heure de la saisie est posée par la base, jamais par la requête.
create or replace function public.ibans_saisis_heure() returns trigger
language plpgsql as $$
begin
  new.saisi_le := now();
  return new;
end $$;
drop trigger if exists ab_ibans_saisis_heure on public.ibans_saisis;
create trigger ab_ibans_saisis_heure before insert on public.ibans_saisis for each row execute function public.ibans_saisis_heure();

-- ------------------------------------------------------------------ 2. Une vérification sans facture : seulement pour un IBAN saisi à la main
do $$ begin
  if exists (select 1 from pg_attribute where attrelid = 'public.ibans_confirmes'::regclass and attname = 'facture_id' and attnotnull) then
    alter table public.ibans_confirmes alter column facture_id drop not null;
  end if;
end $$;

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
  return new;
end $$;
-- Déclencheur sur une table EXISTANTE : créé seulement s'il manque (un « drop trigger » au rejeu prendrait un verrou AccessExclusive).
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_sans_facture') then
    create trigger ad_iban_sans_facture before insert on public.ibans_confirmes
      for each row execute function public.ibans_confirmes_sans_facture();
  end if;
end $$;

-- ------------------------------------------------------------------ 3. confirmer_iban : la facture devient facultative pour un IBAN saisi à la main
-- Même signature, même retour, mêmes refus que 005 (avec le changement de 024 : la vérification de CE fournisseur d'abord) ; seul ajout : sans facture, l'IBAN doit avoir été saisi à la main pour CE fournisseur
-- (sinon « facture_obligatoire »). Avec une facture : exactement le chemin de 005.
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
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, confirme_par_id)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_moyen, btrim(p_qui), p_qui_id)
  returning id into v_id;
  perform public.journaliser_modification('ibans_confirmes', v_id, 'confirmer', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'moyen_verification', v_moyen));
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return query select v_id, false;
end $$;

-- ------------------------------------------------------------------ 4. Saisir un IBAN à la main
-- L'état d'un IBAN pour un fournisseur, vu par la base (les écrans le recalculent avec etatIban, js/modules/achatsfactures/controles.js) :
-- verifie (vérification active pour ce SIREN), suspect (vérification active pour un AUTRE SIREN, ou déclaré faux pour un AUTRE SIREN :
-- relecture Fable PR 831), sinon a_verifier. Un IBAN « suspect » ne se vérifie jamais par la case « vérifié au téléphone ».
create or replace function public.etat_iban_saisi(p_siren text, p_iban text) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.ibans_confirmes c where c.iban = p_iban and c.siren = p_siren and c.revoque_le is null) then 'verifie'
    when exists (select 1 from public.ibans_confirmes c where c.iban = p_iban and c.siren <> p_siren and c.revoque_le is null) then 'suspect'
    when exists (select 1 from public.ibans_faux x where x.iban = p_iban and x.siren <> p_siren) then 'suspect'
    else 'a_verifier' end
$$;

-- Interne (appelée par saisir_iban et creer_fournisseur) : rend (saisie_id, existait, etat). Un IBAN déjà vérifié pour ce fournisseur : rien
-- n'est écrit (saisie_id vide, existait vrai, « verifie »). Une seconde saisie du même IBAN rend la première (existait vrai).
create or replace function public.enregistrer_iban_saisi(p_fournisseur_id uuid, p_iban text, p_origine text, p_qui text, p_qui_id uuid default null)
returns table(saisie_id uuid, existait boolean, etat text) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g'));
  v_four public.fournisseurs%rowtype;
  v_id uuid;
  v_etat text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'IBAN saisi : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_origine is null or p_origine not in ('fiche', 'creation') then
    raise exception 'IBAN saisi : origine inconnue' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  if not public.iban_valide(v_iban) then
    raise exception 'Cet IBAN n''est pas valide' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  -- Même verrou que confirmer_iban et declarer_iban_faux : une saisie, une vérification et une déclaration du même IBAN ne se croisent jamais.
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if exists (select 1 from public.ibans_faux x where x.iban = v_iban and x.siren = v_four.siren) then
    raise exception 'Cet IBAN a été déclaré faux' using errcode = 'P0001', detail = 'iban_declare_faux';
  end if;
  v_etat := public.etat_iban_saisi(v_four.siren, v_iban);
  if v_etat = 'verifie' then
    return query select null::uuid, true, v_etat;
    return;
  end if;
  select s.id into v_id from public.ibans_saisis s where s.fournisseur_id = v_four.id and s.iban = v_iban;
  if found then
    return query select v_id, true, v_etat;
    return;
  end if;
  insert into public.ibans_saisis (fournisseur_id, siren, iban, origine, saisi_par) values (v_four.id, v_four.siren, v_iban, p_origine, btrim(p_qui))
  returning id into v_id;
  perform public.journaliser_modification('ibans_saisis', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'origine', p_origine, 'etat', v_etat));
  return query select v_id, false, v_etat;
end $$;

-- « Saisir l'IBAN (RIB reçu à part) » depuis la fiche du fournisseur.
create or replace function public.saisir_iban(p_fournisseur_id uuid, p_iban text, p_qui text, p_qui_id uuid default null)
returns table(saisie_id uuid, existait boolean, etat text) language sql
set search_path = public, pg_temp as $$
  select * from public.enregistrer_iban_saisi(p_fournisseur_id, p_iban, 'fiche', p_qui, p_qui_id)
$$;

-- ------------------------------------------------------------------ 5. Créer un fournisseur avant sa première facture
-- La clé d'un SIRET : celle de Luhn, sauf les établissements de La Poste (SIREN 356000000) : somme des chiffres multiple de 5.
create or replace function public.siret_valide(p_siret text) returns boolean
language sql immutable parallel safe as $$
  select p_siret ~ '^[0-9]{14}$' and (public.luhn_valide(p_siret)
    or (left(p_siret, 9) = '356000000' and (select sum(substr(p_siret, i, 1)::int) from generate_series(1, 14) i) % 5 = 0))
$$;

create or replace function public.creer_fournisseur(p_siren_ou_siret text, p_nom text, p_ville text, p_email text, p_iban text,
                                                    p_verifie_au_telephone boolean, p_qui text, p_qui_id uuid default null)
returns table(fournisseur_id uuid, agence_id uuid, saisie_id uuid, etat_iban text) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_num text := regexp_replace(coalesce(p_siren_ou_siret, ''), '\s', '', 'g');
  v_siren text;
  v_siret text;
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_ville text := nullif(btrim(regexp_replace(coalesce(p_ville, ''), '\s+', ' ', 'g')), '');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_iban text := nullif(upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_existant uuid;
  v_four uuid;
  v_agence uuid;
  v_saisie uuid;
  v_etat text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if v_num ~ '^[0-9]{9}$' then
    v_siren := v_num;
  elsif v_num ~ '^[0-9]{14}$' then
    if not public.siret_valide(v_num) then
      raise exception 'Ce SIRET n''est pas valide (clé de contrôle)' using errcode = 'P0001', detail = 'siret_invalide';
    end if;
    v_siret := v_num;
    v_siren := left(v_num, 9);
  else
    raise exception 'Le SIREN (9 chiffres) ou le SIRET (14 chiffres) est obligatoire' using errcode = 'P0001', detail = 'siren_obligatoire';
  end if;
  if not public.luhn_valide(v_siren) then
    raise exception 'Ce SIREN n''est pas valide (clé de contrôle)' using errcode = 'P0001', detail = 'siren_invalide';
  end if;
  if char_length(v_nom) = 0 then
    raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
  end if;
  if char_length(coalesce(v_ville, '')) > 200 then
    raise exception 'Fournisseur : texte trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
    raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
  end if;
  if v_iban is not null and not public.iban_valide(v_iban) then
    raise exception 'Cet IBAN n''est pas valide' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if coalesce(p_verifie_au_telephone, false) and v_iban is null then
    raise exception 'Sans IBAN, il n''y a rien à vérifier' using errcode = 'P0001', detail = 'verification_sans_iban';
  end if;
  -- Même verrou que creer_agence_et_fournisseur (005) et ajouter_agence (021) : deux créations du même SIREN ne se croisent jamais.
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || v_siren, 0));
  select f.id into v_existant from public.fournisseurs f where f.siren = v_siren;
  if found then
    -- Le SIREN est déjà connu : refus, avec l'identifiant de la fiche existante (le service des Achats le rend à l'écran, qui ouvre la fiche).
    raise exception 'Ce fournisseur existe déjà' using errcode = 'P0001', detail = 'fournisseur_existe', hint = v_existant::text;
  end if;
  insert into public.fournisseurs (siren, nom, statut, email, cree_par) values (v_siren, v_nom, 'a_verifier', v_email, btrim(p_qui))
  returning id into v_four;
  perform public.journaliser_modification('fournisseurs', v_four, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('siren', v_siren, 'nom', v_nom, 'email', v_email, 'statut', 'a_verifier'));
  -- L'agence : son SIRET s'il est donné, sa ville ; sans SIRET, la ville lui sert de nom (ajouter_agence exige l'un ou l'autre).
  if v_siret is not null or v_ville is not null then
    v_agence := public.ajouter_agence(v_four, v_siret, case when v_siret is null then v_ville end, v_ville, p_qui, p_qui_id);
  end if;
  if v_iban is not null then
    select s.saisie_id, s.etat into v_saisie, v_etat from public.enregistrer_iban_saisi(v_four, v_iban, 'creation', p_qui, p_qui_id) s;
    -- Case « Je viens de le vérifier avec lui au téléphone » : l'IBAN est vérifié, avec la trace habituelle (qui, quand, par où, motif).
    -- Un IBAN « suspect » (déjà vérifié pour un autre fournisseur) ne se vérifie JAMAIS ainsi : il reste à vérifier.
    if coalesce(p_verifie_au_telephone, false) and v_etat = 'a_verifier' then
      perform public.confirmer_iban(v_four, v_iban, null, 'vérifié par téléphone à la création', p_qui, p_qui_id);
      v_etat := 'verifie';
    end if;
  end if;
  return query select v_four, v_agence, v_saisie, v_etat;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 6. Registre et listes (comme 019 : PAS de poser_listes_fermees())
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('ibans_saisis', 'source', null, null, false, 'Les IBAN saisis à la main par une personne (RIB reçu à part), toujours à vérifier ensuite. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('ibans_saisis');
-- La personne qui saisit : un e-mail, jamais un robot seul (comme confirme_par et declare_par, règle 14).
select public.poser_contrainte_liste('ibans_saisis', 'ibans_saisis_saisi_par_liste', 'public.est_personne_valide(saisi_par)');
select public.poser_liste_tables_journal();
select public.poser_par_ou('ibans_saisis');
select public.poser_id_fige('ibans_saisis');

-- ------------------------------------------------------------------ 7. Droits (posés ici : 028 se joue SEULE), AVANT le mode d'emploi
revoke all on public.ibans_saisis from public, porte, robot_reflets, indicateurs;
grant select, insert on public.ibans_saisis to porte;
grant select on public.ibans_saisis to robot_reflets, indicateurs;

do $$
declare f text;
begin
  -- Les gestes d'une personne : porte SEULEMENT. Le « revoke … from robot_reflets, indicateurs » est obligatoire : 007 redonne « exécuter »
  -- sur toutes les fonctions à chaque rejeu ; ce revoke, joué après 007, tient.
  foreach f in array array['saisir_iban(uuid, text, text, uuid)', 'creer_fournisseur(text, text, text, text, text, boolean, text, uuid)',
                           'enregistrer_iban_saisi(uuid, text, text, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, robot_reflets, indicateurs', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
  -- Les outils sans écriture et les déclencheurs : porte, robot_reflets (l'ancienne voie de n8n vérifie encore un IBAN) et indicateurs.
  foreach f in array array['etat_iban_saisi(text, text)', 'siret_valide(text)', 'ibans_saisis_heure()', 'ibans_confirmes_sans_facture()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Un IBAN se saisit depuis la fiche du fournisseur, avec le bouton « Saisir l''IBAN (RIB reçu à part) ».'
 where objet = 'ibans_saisis';

create or replace function pg_temp.cas_028(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Une saisie ne se modifie pas.
select pg_temp.cas_028('ibans_saisis', c, case when c = 'iban' then 'comptable' else 'saisi' end, 'non', public.phrase_mode_emploi('ajout_seul'))
  from unnest(array['fournisseur_id', 'siren', 'iban', 'origine', 'saisi_par', 'saisi_le', 'archive_le']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
