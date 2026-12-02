-- 021 : les fournisseurs et leurs agences se modifient ; l'unité d'un article de référence est sous cadenas (Achats, PR A18, ligne A18 de Jérôme du
-- 28/11/2026 : « chaque onglet est une source, donc « + » et modification ; seuls les champs à cadenas font exception »). Noms génériques (décision A19) :
-- colonne fournisseurs.email, fonctions modifier_fournisseur, modifier_agence, ajouter_agence.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR, avec n8n arrêté).
--
-- Règle « une porte par action » (28/11/2026) : chaque geste est UNE action du service des Achats (functions/src/base/achats-base.js), commune à
-- l'écran, au MCP et à n8n ; la règle (champs permis, doublons, longueurs) est ICI, écrite une fois.
--
-- Ce que fait ce fichier :
--   1. fournisseurs.email : l'adresse e-mail du fournisseur, FACULTATIVE (vide = l'écran montre celle lue sur la dernière facture, comme avant).
--      Contrôle : public.est_email() de 009 (une seule règle pour l'e-mail) et 254 caractères au plus. Aucune ligne n'est remplie ici.
--   2. modifier_fournisseur(id, champs, qui) : seulement « nom » et « email » (tout autre champ, SIREN et statut compris : champ_non_modifiable).
--   3. modifier_agence(id, champs, qui) : « nom_agence », « ville », et « siret » seulement tant qu'il est vide (sinon cle_metier_figee, comme la
--      garde de 020) ; agence inactive ou fusionnée : agence_inactive ; doublon (même SIRET dans l'espace, ou même nom et même ville chez le même
--      fournisseur) : agence_en_double.
--   4. ajouter_agence(fournisseur, siret, nom, ville, qui) : une agence de plus pour un fournisseur DÉJÀ connu, retrouvé par son IDENTIFIANT
--      (creer_agence_et_fournisseur de 005 retrouve un fournisseur sans SIREN par son nom : deux fournisseurs du même nom → la mauvaise fiche).
--      Mêmes contrôles que la création ; un SIRET pour un fournisseur sans SIREN : fournisseur_sans_siren.
--   5. articles_reference.unite_reference : sous cadenas DANS LA BASE (garde générique cle_metier_garde de 020, mode « toujours ») et dans le
--      mode d'emploi (« non », avec sa phrase). Ce n'est PAS une clé métier : registre_tables.cle_metier reste vide (la raison de 020 reste) ;
--      le déclencheur s'appelle donc ac_unite_figee, pas ac_cle_metier (controle_cles_metier() ne le compte pas).
--      Aucune fonction de la base ne modifie cette colonne.
--   6. Le mode d'emploi : nom et e-mail du fournisseur, nom et ville d'une agence « oui » (écrits à la main) ; l'unité de référence « non ».
--   7. Droits : les trois fonctions nouvelles à porte et robot_reflets (la voie n8n de /action garde le rôle robot_reflets).
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français, carte fermée).
-- Aucune ligne d'un espace n'est réécrite (seules les tables de STRUCTURE mode_emploi_champs et mode_emploi_objets le sont).
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-020), en une transaction
-- (psql -1, lock_timeout=5s), APRÈS 019 et 020. Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive (toute
-- écriture de n8n attend la fin) ; à la 1re application, fournisseurs, etablissements_fournisseur et articles_reference en ShareRowExclusive
-- (les lectures passent), puis fournisseurs en AccessExclusive le temps d'ajouter la colonne (instantané : colonne vide, sans réécriture).
-- Au rejeu : seulement journal_modifications ; la colonne, la contrainte et le déclencheur déjà posés ne sont pas refaits. Si n8n écrit à cet
-- instant, 021 attend 5 s puis s'annule sans rien appliquer : on relance. Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.controle_cles_metier()') is null or to_regprocedure('public.cle_metier_garde()') is null then
    raise exception '021 demande la migration 020';
  end if;
  if to_regprocedure('public.est_email(text)') is null or to_regprocedure('public.remplir_mode_emploi()') is null then
    raise exception '021 demande les migrations 009 et 013';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue sans transaction.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'email' and not attisdropped) then
    lock table public.fournisseurs, public.etablissements_fournisseur, public.articles_reference in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'e-mail du fournisseur (facultatif)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'email' and not attisdropped) then
    alter table public.fournisseurs add column email text;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.fournisseurs'::regclass and conname = 'fournisseurs_email_valide') then
    alter table public.fournisseurs add constraint fournisseurs_email_valide
      check (email is null or (char_length(email) <= 254 and public.est_email(email)));
  end if;
end $$;

-- ------------------------------------------------------------------ 2. Modifier un fournisseur (nom, e-mail)
-- Modèle : modifier_chantier de 005. Rien de changé : rien n'est écrit (ni la ligne, ni le journal).
create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  select * into v_avant from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_nom := v_avant.nom;
  v_email := v_avant.email;
  if p_champs ? 'nom' then
    if jsonb_typeof(p_champs -> 'nom') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if char_length(v_nom) = 0 then
      raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
    end if;
    if char_length(v_nom) > 200 then
      raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
    end if;
  end if;
  if p_champs ? 'email' then
    if jsonb_typeof(p_champs -> 'email') not in ('string', 'null') then
      raise exception 'Fournisseur : l''e-mail doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_email := nullif(btrim(coalesce(p_champs ->> 'email', '')), '');
    if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
      raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
    end if;
  end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email then
    return;   -- rien de changé : rien d'écrit
  end if;
  update public.fournisseurs set nom = v_nom, email = v_email where id = p_id;
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email), jsonb_build_object('nom', v_nom, 'email', v_email));
end $$;

-- ------------------------------------------------------------------ 3. Contrôles communs d'une agence (modifier et ajouter)
-- Rend le SIRET réduit à ses chiffres (ou null). Refus : siret_invalide (pas 14 chiffres), fournisseur_sans_siren, siret_siren_different.
create or replace function public.controler_siret_agence(p_siret text, p_siren_fournisseur text) returns text
language plpgsql immutable
set search_path = public, pg_temp as $$
declare v_siret text := nullif(regexp_replace(coalesce(p_siret, ''), '\D', '', 'g'), '');
begin
  if v_siret is null then
    if char_length(btrim(coalesce(p_siret, ''))) > 0 then
      raise exception 'Le SIRET doit avoir 14 chiffres' using errcode = 'P0001', detail = 'siret_invalide';
    end if;
    return null;
  end if;
  if char_length(v_siret) <> 14 then
    raise exception 'Le SIRET doit avoir 14 chiffres' using errcode = 'P0001', detail = 'siret_invalide';
  end if;
  if p_siren_fournisseur is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu : son agence s''ajoute sans SIRET' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if left(v_siret, 9) <> p_siren_fournisseur then
    raise exception 'Le SIRET doit commencer par le SIREN du fournisseur' using errcode = 'P0001', detail = 'siret_siren_different';
  end if;
  return v_siret;
end $$;

-- Doublon : même SIRET dans l'espace, ou même nom ET même ville chez le même fournisseur (agences actives, non fusionnées). p_sauf : l'agence elle-même.
create or replace function public.agence_en_double(p_fournisseur_id uuid, p_siret text, p_nom_agence text, p_ville text, p_sauf uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select (p_siret is not null and exists (select 1 from public.etablissements_fournisseur e where e.siret = p_siret and e.id is distinct from p_sauf))
      or (char_length(btrim(coalesce(p_nom_agence, ''))) > 0 and exists (
            select 1 from public.etablissements_fournisseur e
             where e.fournisseur_id = p_fournisseur_id and e.id is distinct from p_sauf and e.actif and e.fusionne_dans is null
               and e.nom_normalise = public.normaliser_texte(p_nom_agence) and e.ville_normalisee is not distinct from public.normaliser_texte(p_ville)))
$$;

-- ------------------------------------------------------------------ 4. Modifier une agence (nom, ville, SIRET encore vide)
create or replace function public.modifier_agence(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.etablissements_fournisseur%rowtype;
  v_siren text;
  v_inconnue text;
  v_nom text;
  v_ville text;
  v_siret text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Agence : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom_agence', 'ville', 'siret']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Agence : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if exists (select 1 from jsonb_each(p_champs) x where jsonb_typeof(x.value) not in ('string', 'null')) then
    raise exception 'Agence : chaque champ doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select * into v_avant from public.etablissements_fournisseur e where e.id = p_id for update;
  if not found then
    raise exception 'Agence introuvable' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if not v_avant.actif or v_avant.fusionne_dans is not null then
    raise exception 'Cette agence n''est plus active' using errcode = 'P0001', detail = 'agence_inactive';
  end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_avant.fournisseur_id;
  -- Même verrou que creer_agence_et_fournisseur (005) quand le fournisseur a un SIREN : une création et une modification ne se croisent pas.
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || coalesce(v_siren, 'id:' || v_avant.fournisseur_id::text), 0));
  v_nom := v_avant.nom_agence;
  v_ville := v_avant.ville;
  v_siret := v_avant.siret;
  if p_champs ? 'nom_agence' then v_nom := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'nom_agence', ''), '\s+', ' ', 'g')), ''); end if;
  if p_champs ? 'ville' then v_ville := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'ville', ''), '\s+', ' ', 'g')), ''); end if;
  if char_length(coalesce(v_nom, '')) > 200 or char_length(coalesce(v_ville, '')) > 200 then
    raise exception 'Agence : texte trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if p_champs ? 'siret' then
    v_siret := public.controler_siret_agence(p_champs ->> 'siret', v_siren);
    -- Un SIRET déjà rempli ne change plus (même refus que la garde cle_metier_garde de 020, dit AVANT d'écrire).
    if v_avant.siret is not null and v_siret is distinct from v_avant.siret then
      raise exception 'Ce champ ne change plus après sa création.' using errcode = 'P0001', detail = 'cle_metier_figee', hint = 'etablissements_fournisseur.siret';
    end if;
  end if;
  if v_siret is null and v_nom is null then
    raise exception 'Sans SIRET, le nom de l''agence est obligatoire' using errcode = 'P0001', detail = 'agence_non_identifiable';
  end if;
  if v_nom is not distinct from v_avant.nom_agence and v_ville is not distinct from v_avant.ville and v_siret is not distinct from v_avant.siret then
    return;   -- rien de changé : rien d'écrit
  end if;
  if public.agence_en_double(v_avant.fournisseur_id, case when v_siret is distinct from v_avant.siret then v_siret end,
                             case when v_nom is distinct from v_avant.nom_agence or v_ville is distinct from v_avant.ville then v_nom end, v_ville, p_id) then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end if;
  begin
    update public.etablissements_fournisseur set nom_agence = v_nom, ville = v_ville, siret = v_siret where id = p_id;
  exception when unique_violation then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end;
  perform public.journaliser_modification('etablissements_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom_agence', v_avant.nom_agence, 'ville', v_avant.ville, 'siret', v_avant.siret),
    jsonb_build_object('nom_agence', v_nom, 'ville', v_ville, 'siret', v_siret));
end $$;

-- ------------------------------------------------------------------ 5. Ajouter une agence à un fournisseur connu (par son identifiant)
create or replace function public.ajouter_agence(p_fournisseur_id uuid, p_siret text, p_nom_agence text, p_ville text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_four public.fournisseurs%rowtype;
  v_siret text;
  v_nom text := nullif(btrim(regexp_replace(coalesce(p_nom_agence, ''), '\s+', ' ', 'g')), '');
  v_ville text := nullif(btrim(regexp_replace(coalesce(p_ville, ''), '\s+', ' ', 'g')), '');
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Verrou d'avis D'ABORD, puis la ligne du fournisseur : même ordre que creer_agence_et_fournisseur (005), pour ne jamais se bloquer l'un l'autre
  -- (relecture Fable PR 809). Le SIREN lu avant le verrou ne change plus ensuite (cadenas 020 : il se remplit une fois ; relu sous verrou).
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || coalesce(v_four.siren, 'id:' || v_four.id::text), 0));
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_siret := public.controler_siret_agence(p_siret, v_four.siren);
  if char_length(coalesce(v_nom, '')) > 200 or char_length(coalesce(v_ville, '')) > 200 then
    raise exception 'Agence : texte trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if v_siret is null and v_nom is null then
    raise exception 'Sans SIRET, le nom de l''agence est obligatoire' using errcode = 'P0001', detail = 'agence_non_identifiable';
  end if;
  if public.agence_en_double(v_four.id, v_siret, v_nom, v_ville, null) then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end if;
  begin
    insert into public.etablissements_fournisseur (fournisseur_id, siret, nom_agence, ville) values (v_four.id, v_siret, v_nom, v_ville) returning id into v_id;
  exception when unique_violation then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end;
  perform public.journaliser_modification('etablissements_fournisseur', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siret', v_siret, 'nom_agence', v_nom, 'ville', v_ville));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 6. L'unité de référence sous cadenas (créé seulement s'il manque)
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee') then
    create trigger ac_unite_figee before update on public.articles_reference
      for each row execute function public.cle_metier_garde('toujours', 'unite_reference');
  end if;
end $$;

-- ------------------------------------------------------------------ 7. Droits (posés ici : 021 se joue seule), AVANT le mode d'emploi
do $$
declare f text;
begin
  foreach f in array array['modifier_fournisseur(uuid, jsonb, text, uuid)', 'modifier_agence(uuid, jsonb, text, uuid)',
                           'ajouter_agence(uuid, text, text, text, text, uuid)', 'controler_siret_agence(text, text)',
                           'agence_en_double(uuid, text, text, text, uuid)'] loop
    -- `indicateurs` aussi : 007 lui redonne « exécuter » sur toutes les fonctions à chaque rejeu ; ce revoke, joué après 007, tient (comme 008).
    execute format('revoke all on function public.%s from public, indicateurs', f);
    execute format('grant execute on function public.%s to porte, robot_reflets', f);
  end loop;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 8. Le mode d'emploi
-- La colonne nouvelle (règles générales), puis les cas écrits à la main (comme pg_temp.cas de 013, qui n'existe que dans la séance de 013 :
-- celle-ci reçoit le TEXTE de la phrase, écrit ici une seule fois).
select public.remplir_mode_emploi();

create or replace function pg_temp.cas_021(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;

select pg_temp.cas_021('fournisseurs', 'nom', 'saisi', 'oui', null);
select pg_temp.cas_021('fournisseurs', 'email', 'saisi', 'oui', null);
select pg_temp.cas_021('etablissements_fournisseur', 'nom_agence', 'saisi', 'oui', null);
select pg_temp.cas_021('etablissements_fournisseur', 'ville', 'saisi', 'oui', null);
select pg_temp.cas_021('articles_reference', 'unite_reference', 'saisi', 'non', 'L''unité de référence se choisit à la création.');

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
