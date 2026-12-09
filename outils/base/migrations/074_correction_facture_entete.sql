-- 074 : corriger à la main ce qui a été lu sur une facture, partie EN-TÊTE et HISTORIQUE (M16, PR 1a, 09/12/2026).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, une sauvegarde avant et une répétition à blanc ; l'espace pilote prévenu.
--
-- Décisions du propriétaire (09/12/2026), tenues ici par la base :
--   * la valeur lue n'est JAMAIS écrasée : une correction s'AJOUTE dans factures_corrections (ajout seul), avec la valeur lue copiée à côté ;
--   * la personne a le dernier mot : une correction faite après cette migration (regle_m16 = vrai) l'emporte sur un scan plus récent, tant qu'elle
--     n'est pas annulée ; les corrections d'avant (regle_m16 = faux) gardent la règle de 011 (la plus récente entre la correction et le scan) ;
--   * numéro, SIREN et SIRET : par l'écran seulement (app.par_ou = « ecran »), tenu par le déclencheur de la TABLE, quel que soit le chemin ;
--   * les contrôles AVERTISSENT, ils ne bloquent pas ; seuls une erreur de format et un verrou d'état refusent.
--
-- Ce que fait ce fichier :
--   1. factures_corrections : colonnes ligne_id, genre (correction | retour_lue | ajout_ligne), valeur_lue, lot_id, regle_m16 ; liste de « champ » étendue
--      (siren = SIREN ou SIRET, et les champs de ligne, écrits seulement à partir de la migration suivante) ; deux index.
--   2. Le déclencheur d'avant-ajout de la table (factures_corrections_avant, 004) réécrit : il pose lui-même genre, valeur_lue et regle_m16, refuse numéro et SIREN
--      hors de l'écran (champ_ecran_seulement), refuse les nouveaux champs et genres hors des fonctions ci-dessous (correction_hors_porte), contrôle les formats
--      (correction_invalide) et les états (facture_archivee, facture_decidee_rouvrir ; l'ancien chemin garde facture_decidee_figee).
--   3. La règle de priorité par champ : corrections_entete_dernieres, corrections_entete_en_vigueur, la vue factures (MÊMES colonnes, même ordre) et cles_lues_facture.
--   4. Doublon de numéro : plus de refus dur (l'ancien « facture_doublon » de 004 à la correction) ; la correction s'enregistre, la fiche garde son ancienne clé,
--      la vue v_factures_doublons_possibles la liste (les deux index uniques sont regardés) ; factures_recaler_cles ne lève plus d'erreur brute.
--   5. Fonctions de la porte : corriger_champ, revenir_valeur_lue (en-tête seulement ; les lignes : migration suivante). Rôle porte seulement.
--   6. Vues : v_factures_corrections_etat (SIREN et SIRET affichés, nombre de corrections en vigueur), v_corrections_facture, v_corrections_du_mois,
--      v_factures_doublons_fournisseur.
--   7. Cadenas de la relecture : factures_scans_cadenas (corps de 070) et relecture_remplacer_lignes (corps de 072) regardent maintenant
--      facture_a_corrections_en_vigueur (une correction annulée ne bloque plus la relecture).
--
-- CHANGEMENTS DE COMPORTEMENT à annoncer : (a) un doublon de numéro à la correction devient un avertissement ; (b) corriger le NUMÉRO par la vue factures
-- (ancien chemin de n8n) est refusé : champ_ecran_seulement ; (c) une correction faite par la vue factures ne passe jamais devant une correction faite par les
-- fonctions de ce fichier.
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. APRÈS un rejeu de 004, 011, 057, 058, 069, 070 ou 072 (qui redéfinissent la vue factures, sa mise à jour,
-- les clés, le déclencheur des corrections ou les cadenas), REJOUER 074. La vue factures garde EXACTEMENT ses colonnes : un rejeu de 004 ou de 011 reste possible
-- (une vue ne perd pas de colonnes) ; c'est pourquoi les colonnes nouvelles sont dans une vue à part (v_factures_corrections_etat).
-- Aucune ligne existante n'est modifiée (les corrections d'avant gardent regle_m16 = faux et une valeur lue vide, jamais reconstituée). Rejouable.
-- Retour arrière : restaurer la sauvegarde prise juste avant (les corrections écrites après ne se relisent pas avec l'ancienne règle).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.relecture_remplacer_lignes(uuid, jsonb, text)') is null or to_regprocedure('public.relecture_factures()') is null then
    raise exception '074 demande les migrations 070 et 072';
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'nom_court' and not attisdropped) then
    raise exception '074 demande la migration 062';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table d'historique, étendue (ajout seul : aucune ligne existante ne change)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.factures_corrections'::regclass and attname = 'regle_m16' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    lock table public.factures_corrections in share row exclusive mode;
  end if;
end $$;
alter table public.factures_corrections add column if not exists ligne_id uuid;
alter table public.factures_corrections add column if not exists genre text not null default 'correction';
alter table public.factures_corrections add column if not exists valeur_lue text;
alter table public.factures_corrections add column if not exists lot_id uuid;
-- Les lignes d'avant restent à « faux » (ancienne règle) ; les nouvelles reçoivent leur valeur du déclencheur (vrai seulement par les fonctions de ce fichier).
alter table public.factures_corrections add column if not exists regle_m16 boolean not null default false;
alter table public.factures_corrections alter column regle_m16 set default true;
-- « champ » est vide pour le seul genre ajout_ligne (une ligne ajoutée à la main, migration suivante).
alter table public.factures_corrections alter column champ drop not null;
alter table public.factures_corrections drop constraint if exists factures_corrections_champ_check;
alter table public.factures_corrections drop constraint if exists factures_corrections_champ_liste;
alter table public.factures_corrections add constraint factures_corrections_champ_liste check (
  champ in ('fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siren',
            'ligne_reference', 'ligne_designation', 'ligne_quantite', 'ligne_unite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht', 'ligne_taux_tva')
  or (champ is null and genre = 'ajout_ligne'));
alter table public.factures_corrections drop constraint if exists factures_corrections_genre_liste;
alter table public.factures_corrections add constraint factures_corrections_genre_liste check (genre in ('correction', 'retour_lue', 'ajout_ligne'));
alter table public.factures_corrections drop constraint if exists factures_corrections_genre_coherent;
alter table public.factures_corrections add constraint factures_corrections_genre_coherent check (
  (genre <> 'ajout_ligne' or (champ is null and ligne_id is not null and valeur is null))
  and (genre <> 'retour_lue' or valeur is null)
  and (champ is null or ((champ like 'ligne\_%') = (ligne_id is not null))));
create index if not exists factures_corrections_ligne_idx on public.factures_corrections (espace_id, ligne_id, champ, rang) where ligne_id is not null;
create index if not exists factures_corrections_lot_idx on public.factures_corrections (espace_id, lot_id) where lot_id is not null;

-- ------------------------------------------------------------------ 2. Aides de lecture (droits de l'appelant ; la sécurité par espace s'applique)
-- Pas de « set search_path » sur ces aides : c'est voulu, pour qu'elles s'intègrent dans la vue factures (une fonction SQL avec un réglage ne s'intègre
-- pas) ; chaque nom y est donc préfixé « public. ».
-- Les champs d'en-tête qui se corrigent (siren = SIREN de 9 chiffres ou SIRET de 14 chiffres).
create or replace function public.liste_champs_entete_facture() returns text[]
language sql immutable parallel safe as $$
  select array['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siren']::text[]
$$;

-- Le SIREN et le SIRET lus sur un scan (chiffres seulement ; un SIRET de 14 chiffres donne son SIREN).
create or replace function public.siren_siret_lus(p_extraction jsonb, out siren text, out siret text)
language sql immutable parallel safe as $$
  select case when char_length(x.t) = 14 then left(x.t, 9) when char_length(x.n) = 9 then x.n end,
         case when char_length(x.t) = 14 then x.t end
    from (select regexp_replace(coalesce(p_extraction -> 'fournisseur' ->> 'siret', ''), '\D', '', 'g') as t,
                 regexp_replace(coalesce(p_extraction -> 'fournisseur' ->> 'siren', ''), '\D', '', 'g') as n) x
$$;

-- Le scan AFFICHÉ d'une facture : le dernier reçu avant la décision (même choix que la vue factures).
create or replace function public.scan_affiche_facture(p_facture_id uuid) returns setof public.factures_scans
language sql stable as $$
  select s0.*
    from public.factures_scans s0
    left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
   where s0.facture_id = p_facture_id
   order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
   limit 1
$$;

-- La valeur LUE d'un champ d'en-tête sur le scan affiché, en texte (ce que le déclencheur copie dans valeur_lue).
create or replace function public.valeur_lue_entete(p_facture_id uuid, p_champ text) returns text
language sql stable as $$
  select case p_champ
           when 'fournisseur' then s.fournisseur
           when 'numero' then s.numero
           when 'date_facture' then s.date_facture::text
           when 'montant_ht' then s.montant_ht::text
           when 'montant_tva' then s.montant_tva::text
           when 'montant_ttc' then s.montant_ttc::text
           when 'type_document' then s.type_document
           when 'siren' then coalesce((public.siren_siret_lus(s.extraction)).siret, (public.siren_siret_lus(s.extraction)).siren)
         end
    from public.scan_affiche_facture(p_facture_id) s
$$;

-- Pour chaque champ d'en-tête d'une facture : la DERNIÈRE ligne d'historique qui peut compter.
--   * une ligne écrite par les fonctions de ce fichier (regle_m16) compte toujours ;
--   * une ligne de l'ancien chemin (regle_m16 = faux) ne compte que s'il n'y a aucune ligne regle_m16 pour ce champ, ou si la dernière est un retour à la
--     valeur lue plus ancien qu'elle : elle ne passe JAMAIS devant une correction regle_m16 en vigueur.
-- Calcul annoncé (plus qu'une simple « dernière ligne ») : voir REGLES.md, règle 20. Version simple possible : ignorer toutes les anciennes corrections
-- dès qu'une ligne regle_m16 existe.
create or replace function public.corrections_entete_dernieres(p_facture_id uuid)
returns table(id uuid, champ text, valeur text, genre text, regle_m16 boolean, quand timestamptz, rang bigint)
language sql stable as $$
  select distinct on (c.champ) c.id, c.champ, c.valeur, c.genre, c.regle_m16, coalesce(c.corrige_le, c.cree_le), c.rang
    from public.factures_corrections c
   where c.facture_id = p_facture_id and c.archive_le is null and c.ligne_id is null and c.champ is not null
     and (c.regle_m16
          or coalesce((select m.genre = 'retour_lue' and m.rang < c.rang
                         from public.factures_corrections m
                        where m.facture_id = c.facture_id and m.champ = c.champ and m.ligne_id is null and m.regle_m16 and m.archive_le is null
                        order by m.rang desc limit 1), true))
   order by c.champ, c.rang desc
$$;

-- Les corrections d'en-tête EN VIGUEUR d'une facture (une ligne par champ corrigé). Une ancienne correction (regle_m16 = faux) garde la règle de 011 :
-- elle compte si elle est plus récente que le scan affiché, ou si ce scan n'a rien lu pour ce champ.
create or replace function public.corrections_entete_en_vigueur(p_facture_id uuid)
returns table(champ text, valeur text, correction_id uuid, regle_m16 boolean, quand timestamptz)
language sql stable as $$
  select x.champ, x.valeur, x.id, x.regle_m16, x.quand
    from public.corrections_entete_dernieres(p_facture_id) x
    left join lateral (select s0.copie_le, s0.fournisseur, s0.numero, s0.date_facture, s0.montant_ht, s0.montant_tva, s0.montant_ttc, s0.type_document
                         from public.scan_affiche_facture(p_facture_id) s0) s on true
   where x.genre = 'correction'
     and (x.regle_m16 or s.copie_le is null or x.quand >= s.copie_le
          or (case x.champ when 'fournisseur' then s.fournisseur when 'numero' then s.numero when 'date_facture' then s.date_facture::text
                           when 'montant_ht' then s.montant_ht::text when 'montant_tva' then s.montant_tva::text when 'montant_ttc' then s.montant_ttc::text
                           when 'type_document' then s.type_document end) is null)
$$;

-- Combien de corrections sont en vigueur sur une facture : champs d'en-tête corrigés, champs de ligne dont la dernière écriture est une correction,
-- lignes ajoutées à la main. Un retour à la valeur lue ne compte pas.
create or replace function public.nb_corrections_en_vigueur(p_facture_id uuid) returns integer
language sql stable as $$
  select (select count(*) from public.corrections_entete_en_vigueur(p_facture_id))::integer
       + (select count(*) from (select distinct on (c.ligne_id, c.champ) c.genre
                                  from public.factures_corrections c
                                 where c.facture_id = p_facture_id and c.archive_le is null and c.ligne_id is not null and c.champ is not null
                                 order by c.ligne_id, c.champ, c.rang desc) d
           where d.genre = 'correction')::integer
       + (select count(*) from public.factures_corrections c
           where c.facture_id = p_facture_id and c.archive_le is null and c.genre = 'ajout_ligne')::integer
$$;

create or replace function public.facture_a_corrections_en_vigueur(p_facture_id uuid) returns boolean
language sql stable as $$ select public.nb_corrections_en_vigueur(p_facture_id) > 0 $$;

-- ------------------------------------------------------------------ 3. Les clés lues (SIREN + numéro) : même règle de priorité, SIREN corrigé compris
create or replace function public.cles_lues_facture(p_facture_id uuid, out siren text, out numero_normalise text)
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_s public.factures_scans%rowtype; v_num text; v_a_num boolean := false; v_sir text; v_a_sir boolean := false; v_x record;
begin
  select * into v_s from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  for v_x in select x.champ, x.valeur, x.regle_m16, x.quand from public.corrections_entete_dernieres(p_facture_id) x
              where x.genre = 'correction' and x.champ in ('numero', 'siren') loop
    if v_x.champ = 'numero' and (v_x.regle_m16 or v_s.copie_le is null or v_s.numero is null or v_x.quand >= v_s.copie_le) then
      v_a_num := true; v_num := v_x.valeur;
    elsif v_x.champ = 'siren' then
      v_a_sir := true; v_sir := v_x.valeur;
    end if;
  end loop;
  select k.siren, k.numero_normalise into siren, numero_normalise
    from public.cles_facture(v_s.extraction, case when v_a_num then v_num else v_s.numero end) k;
  if v_a_num and v_num is null then numero_normalise := null; end if;   -- numéro corrigé en vide : pas de numéro (jamais celui de l'analyse)
  if v_a_sir then   -- SIREN ou SIRET saisi à la main : ses 9 premiers chiffres, seulement si la clé de contrôle est bonne (sinon la fiche n'a pas de clé)
    siren := case when v_sir ~ '^([0-9]{9}|[0-9]{14})$' and public.luhn_valide(left(v_sir, 9)) then left(v_sir, 9) end;
  end if;
end $$;

-- Recale l'identité d'une facture À VALIDER sur ses clés. Jamais de fusion automatique, jamais d'erreur brute : si une autre facture porte déjà ces clés
-- (index SIREN + numéro, ou index fournisseur + numéro), l'identité garde ses anciennes clés et le cas apparaît dans v_factures_doublons_possibles.
create or replace function public.factures_recaler_cles(p_facture_id uuid) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_k record; v_i public.factures_identite%rowtype;
begin
  select * into v_i from public.factures_identite where id = p_facture_id for update;
  if not found or public.statut_de_facture(p_facture_id) <> 'a_valider' then return; end if;
  select * into v_k from public.cles_lues_facture(p_facture_id);
  if (v_k.siren, v_k.numero_normalise) is not distinct from (v_i.fournisseur_siren, v_i.numero_normalise) then return; end if;
  if v_k.siren is not null and v_k.numero_normalise is not null and exists (
       select 1 from public.factures_identite i where i.id <> p_facture_id and i.fournisseur_siren = v_k.siren and i.numero_normalise = v_k.numero_normalise) then
    return;
  end if;
  if v_i.fournisseur_id is not null and v_k.numero_normalise is not null and exists (
       select 1 from public.factures_identite i where i.id <> p_facture_id and i.fournisseur_id = v_i.fournisseur_id and i.numero_normalise = v_k.numero_normalise) then
    return;
  end if;
  begin
    update public.factures_identite set fournisseur_siren = v_k.siren, numero_normalise = v_k.numero_normalise where id = p_facture_id;
  exception when unique_violation then
    return;   -- deux corrections au même instant vers la même clé : l'ancienne clé est gardée, la vue des doublons le montre
  end;
end $$;

-- ------------------------------------------------------------------ 4. Le déclencheur d'avant-ajout de la TABLE (toutes les voies : fonctions, vue factures, ajout direct)
create or replace function public.factures_corrections_avant() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  -- Un rôle de robot (ou les indicateurs) n'est jamais « l'écran », même s'il pose lui-même la voie ou la marque.
  v_robot boolean := pg_has_role(current_user, 'robot_reflets', 'member') or pg_has_role(current_user, 'robot_lecture', 'member')
                     or pg_has_role(current_user, 'robot_courrier', 'member') or pg_has_role(current_user, 'indicateurs', 'member');
  -- La marque des fonctions de la porte ne vaut que pour une personne (écran ou assistant), jamais pour un robot ni pour une autre voie.
  v_porte boolean := coalesce(current_setting('app.m16_porte', true), '') = '1' and not v_robot
                     and coalesce(v_par_ou, '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt');
  v_statut public.statut_facture;
  v_archivee boolean;
  v_l public.lignes_facture_lues%rowtype;
  v_n numeric;
begin
  new.genre := coalesce(new.genre, 'correction');
  -- Les nouveaux champs et les nouveaux genres ne s'écrivent que par les fonctions de la porte (marque posée dans leur transaction).
  if not v_porte and (new.genre <> 'correction' or new.champ = 'siren' or new.champ like 'ligne\_%' or new.ligne_id is not null or new.lot_id is not null) then
    raise exception 'Cette correction ne s''écrit que par la fiche de la facture' using errcode = 'P0001', detail = 'correction_hors_porte';
  end if;
  -- Numéro, SIREN, SIRET : la clé de la facture. Par l'écran seulement, quel que soit le chemin.
  if new.champ in ('numero', 'siren') and (v_par_ou is distinct from 'ecran' or v_robot) then
    raise exception 'Le numéro, le SIREN et le SIRET d''une facture se corrigent à l''écran seulement' using errcode = 'P0001', detail = 'champ_ecran_seulement';
  end if;
  if new.genre = 'ajout_ligne' then
    new.champ := null; new.valeur := null;
  elsif new.champ is null then
    raise exception 'Correction refusée : le champ est obligatoire' using errcode = 'P0001', detail = 'correction_invalide';
  elsif new.genre = 'retour_lue' then
    new.valeur := null;
  end if;

  -- États. L'ancien chemin (vue factures, ajout direct) garde sa règle et son code : rien ne se corrige sur une facture décidée.
  select i.archive_le is not null into v_archivee from public.factures_identite i where i.id = new.facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(new.facture_id);
  if not v_porte then
    if v_statut <> 'a_valider' then
      raise exception 'Facture déjà décidée : ses valeurs ne se corrigent plus' using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif v_archivee then
    raise exception 'Facture archivée : sors-la d''abord des archives' using errcode = 'P0001', detail = 'facture_archivee';
  elsif v_statut <> 'a_valider' and (new.genre = 'ajout_ligne' or new.champ in ('fournisseur', 'numero', 'siren', 'type_document', 'ligne_reference', 'ligne_unite')) then
    raise exception 'Facture déjà décidée : rouvre-la d''abord pour corriger ce champ' using errcode = 'P0001', detail = 'facture_decidee_rouvrir';
  end if;

  -- La ligne visée (les champs de ligne s'écrivent à partir de la migration suivante) et la valeur LUE, posée par la base (jamais celle de la requête).
  new.valeur_lue := null;
  if new.genre = 'ajout_ligne' then
    if exists (select 1 from public.lignes_facture_lues l where l.id = new.ligne_id)
       or exists (select 1 from public.factures_corrections a where a.ligne_id = new.ligne_id) then
      raise exception 'Correction refusée : cette ligne existe déjà' using errcode = 'P0001', detail = 'correction_invalide';
    end if;
  elsif new.ligne_id is not null then
    select * into v_l from public.lignes_facture_lues l where l.id = new.ligne_id and l.facture_id = new.facture_id and l.archive_le is null;
    if found then
      new.valeur_lue := case new.champ
        when 'ligne_reference' then v_l.reference_fournisseur when 'ligne_designation' then v_l.designation when 'ligne_quantite' then v_l.quantite::text
        when 'ligne_unite' then v_l.unite when 'ligne_prix_unitaire_ht' then v_l.prix_unitaire_ht::text when 'ligne_remise_pct' then v_l.remise_pct::text
        when 'ligne_montant_ht' then v_l.montant_ht::text when 'ligne_taux_tva' then v_l.taux_tva::text end;
    elsif not exists (select 1 from public.factures_corrections a
                       where a.ligne_id = new.ligne_id and a.facture_id = new.facture_id and a.genre = 'ajout_ligne' and a.archive_le is null) then
      raise exception 'Correction refusée : cette ligne n''est pas une ligne en cours de cette facture' using errcode = 'P0001', detail = 'ligne_introuvable';
    end if;
  else
    new.valeur_lue := public.valeur_lue_entete(new.facture_id, new.champ);
  end if;

  -- Formats. Par les fonctions de la porte, la valeur est rangée sous une seule forme (texte sans blanc au bord, date AAAA-MM-JJ, montant à 2 décimales).
  -- L'ancien chemin (vue factures) garde EXACTEMENT ses contrôles de 004 : les contrôles nouveaux (longueurs, date infinie, « NaN ») ne valent que par la porte.
  if new.genre = 'correction' then
    if v_porte then new.valeur := nullif(btrim(new.valeur), ''); end if;
    begin
      if new.valeur is null then
        null;
      elsif new.champ = 'date_facture' then
        if v_porte and new.valeur !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'date'; end if;
        perform new.valeur::date;
        if v_porte and not isfinite(new.valeur::date) then raise exception 'date'; end if;
        if v_porte then new.valeur := (new.valeur::date)::text; end if;
      elsif new.champ in ('montant_ht', 'montant_tva', 'montant_ttc') then
        v_n := new.valeur::numeric(12,2);
        if v_n < 0 or (v_porte and v_n = 'NaN'::numeric) then raise exception 'montant'; end if;
        if v_porte then new.valeur := v_n::text; end if;
      elsif new.champ = 'type_document' then
        if new.valeur not in ('facture', 'avoir') then raise exception 'type'; end if;
      elsif new.champ = 'siren' then
        if new.valeur !~ '^([0-9]{9}|[0-9]{14})$' then raise exception 'siren'; end if;
      elsif new.champ = 'fournisseur' then
        if v_porte and char_length(new.valeur) > 200 then raise exception 'longueur'; end if;
      elsif new.champ in ('numero', 'ligne_reference') then
        if v_porte and char_length(new.valeur) > 120 then raise exception 'longueur'; end if;
      elsif new.champ = 'ligne_designation' then
        if char_length(new.valeur) > 300 then raise exception 'longueur'; end if;
      elsif new.champ = 'ligne_unite' then
        if char_length(new.valeur) > 20 then raise exception 'longueur'; end if;
      elsif new.champ in ('ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht') then   -- le négatif est permis (remises, retours)
        v_n := new.valeur::numeric;
        if v_n = 'NaN'::numeric or v_n in ('Infinity'::numeric, '-Infinity'::numeric) then raise exception 'nombre'; end if;
        new.valeur := v_n::text;
      elsif new.champ in ('ligne_remise_pct', 'ligne_taux_tva') then
        v_n := new.valeur::numeric;
        if v_n = 'NaN'::numeric or v_n < 0 or v_n > 100 then raise exception 'pourcentage'; end if;
        new.valeur := v_n::text;
      end if;
    exception when others then
      raise exception 'Correction refusée : la valeur de % n''a pas le bon format', new.champ using errcode = 'P0001', detail = 'correction_invalide';
    end;
    if new.champ = 'type_document' and new.valeur is null then
      raise exception 'Correction refusée : le type de document est obligatoire' using errcode = 'P0001', detail = 'correction_invalide';
    end if;
  end if;

  -- La règle « la personne a le dernier mot » ne vaut que pour une écriture des fonctions de la porte.
  new.regle_m16 := v_porte;
  return new;
end $$;
drop trigger if exists ab_correction_avant on public.factures_corrections;
create trigger ab_correction_avant before insert on public.factures_corrections for each row execute function public.factures_corrections_avant();

-- Après l'ajout : l'identité est recalée (plus AUCUN refus de doublon ici : c'est un avertissement, rendu par corriger_champ).
create or replace function public.factures_corrections_apres() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.ligne_id is null and new.champ is not null then
    perform public.factures_recaler_cles(new.facture_id);
  end if;
  return null;
end $$;
drop trigger if exists factures_corrections_apres on public.factures_corrections;
create trigger factures_corrections_apres after insert on public.factures_corrections for each row execute function public.factures_corrections_apres();

-- ------------------------------------------------------------------ 5. La vue factures : MÊMES colonnes, même ordre (copie de 011 ; seul le choix des corrections change)
create or replace view public.factures with (security_invoker = true) as
select v.id, v.chantier_id, v.fournisseur, v.numero, v.date_facture, v.montant_ht, v.montant_tva, v.montant_ttc,
       v.statut, v.motif_refus, v.date_decision, v.decide_par, v.fichier_path, v.email_expediteur, v.email_message_id, v.created_at,
       v.extraction, v.extraction_erreur, v.alertes_a_la_decision, v.acceptee_malgre_alerte, v.motif_acceptation,
       v.fournisseur_siren, v.numero_normalise, v.iban_normalise, v.decide_par_id, v.fournisseur_id, v.etablissement_id, v.type_document,
       case when lg.n = 0 then 'non_lues'
            when v.montant_ht is null or lg.somme is null then 'lues'
            when abs((case when v.type_document = 'avoir' then abs(lg.somme) else lg.somme end) - v.montant_ht) <= 0.01 * (lg.n + 1) then 'lues'
            else 'somme_ecart' end::text as lignes_etat,
       case when lg.n = 0 then null else round(lg.somme, 2) end::numeric(12,2) as lignes_somme_ht,
       v.archivee_le, v.archivee_par, v.courriel_id
from (
  select i.id, i.chantier_id,
         case when c.a_fournisseur then c.fournisseur else s.fournisseur end as fournisseur,
         case when c.a_numero then c.numero else s.numero end as numero,
         case when c.a_date then c.date_facture::date else s.date_facture end as date_facture,
         case when c.a_ht then c.montant_ht::numeric(12,2) else s.montant_ht end as montant_ht,
         case when c.a_tva then c.montant_tva::numeric(12,2) else s.montant_tva end as montant_tva,
         case when c.a_ttc then c.montant_ttc::numeric(12,2) else s.montant_ttc end as montant_ttc,
         (case d.decision when 'accepter' then 'acceptee' when 'refuser' then 'refusee' else 'a_valider' end)::public.statut_facture as statut,
         case when d.decision in ('accepter', 'refuser') then d.motif_refus end as motif_refus,
         case when d.decision in ('accepter', 'refuser') then d.decide_le end as date_decision,
         case when d.decision in ('accepter', 'refuser') then d.decide_par end as decide_par,
         s.fichier_path, s.email_expediteur, s.email_message_id, i.cree_le as created_at, s.extraction, s.extraction_erreur,
         case when d.decision in ('accepter', 'refuser') then d.alertes_a_la_decision end as alertes_a_la_decision,
         coalesce(case when d.decision in ('accepter', 'refuser') then d.acceptee_malgre_alerte end, false) as acceptee_malgre_alerte,
         case when d.decision in ('accepter', 'refuser') then d.motif_acceptation end as motif_acceptation,
         i.fournisseur_siren, i.numero_normalise, s.iban_normalise,
         case when d.decision in ('accepter', 'refuser') then d.decide_par_id end as decide_par_id,
         i.fournisseur_id, i.etablissement_id,
         case when c.a_type then c.type_document else coalesce(s.type_document, 'facture') end as type_document,
         i.archive_le as archivee_le, i.archive_par as archivee_par, s.courriel_id
  from public.factures_identite i
  left join lateral (
    select d0.* from public.factures_decisions d0 where d0.facture_id = i.id order by d0.rang desc limit 1
  ) d on true
  left join lateral (
    select s0.* from public.factures_scans s0
    where s0.facture_id = i.id
    order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
    limit 1
  ) s on true
  left join lateral (
    -- x : la dernière ligne qui peut compter pour chaque champ (corrections_entete_dernieres) ; elle compte si c'est une correction (pas un retour à la valeur
    -- lue) écrite par les fonctions de la porte, ou, pour l'ancien chemin, si elle est plus récente que le scan affiché ou si ce scan n'a rien lu (011).
    select coalesce(bool_or(x.champ = 'fournisseur' and (x.regle_m16 or s.copie_le is null or s.fournisseur is null or x.quand >= s.copie_le)), false) as a_fournisseur,
           max(x.valeur) filter (where x.champ = 'fournisseur') as fournisseur,
           coalesce(bool_or(x.champ = 'numero' and (x.regle_m16 or s.copie_le is null or s.numero is null or x.quand >= s.copie_le)), false) as a_numero,
           max(x.valeur) filter (where x.champ = 'numero') as numero,
           coalesce(bool_or(x.champ = 'date_facture' and (x.regle_m16 or s.copie_le is null or s.date_facture is null or x.quand >= s.copie_le)), false) as a_date,
           max(x.valeur) filter (where x.champ = 'date_facture') as date_facture,
           coalesce(bool_or(x.champ = 'montant_ht' and (x.regle_m16 or s.copie_le is null or s.montant_ht is null or x.quand >= s.copie_le)), false) as a_ht,
           max(x.valeur) filter (where x.champ = 'montant_ht') as montant_ht,
           coalesce(bool_or(x.champ = 'montant_tva' and (x.regle_m16 or s.copie_le is null or s.montant_tva is null or x.quand >= s.copie_le)), false) as a_tva,
           max(x.valeur) filter (where x.champ = 'montant_tva') as montant_tva,
           coalesce(bool_or(x.champ = 'montant_ttc' and (x.regle_m16 or s.copie_le is null or s.montant_ttc is null or x.quand >= s.copie_le)), false) as a_ttc,
           max(x.valeur) filter (where x.champ = 'montant_ttc') as montant_ttc,
           coalesce(bool_or(x.champ = 'type_document' and (x.regle_m16 or s.copie_le is null or s.type_document is null or x.quand >= s.copie_le)), false) as a_type,
           max(x.valeur) filter (where x.champ = 'type_document') as type_document
    from public.corrections_entete_dernieres(i.id) x
    where x.genre = 'correction'
  ) c on true
) v
left join lateral (
  select count(*)::integer as n, sum(l.montant_ht) as somme
  from public.lignes_facture_lues l where l.facture_id = v.id and l.archive_le is null
) lg on true;

-- ------------------------------------------------------------------ 6. Doublons possibles : les deux index uniques sont regardés (mêmes colonnes qu'en 004)
create or replace view public.v_factures_doublons_possibles with (security_invoker = true) as
select i.id as facture_id, k.siren as fournisseur_siren, k.numero_normalise, autre.id as autre_facture_id
from public.factures_identite i
cross join lateral public.cles_lues_facture(i.id) k
join public.factures_identite autre on autre.id <> i.id and autre.numero_normalise = k.numero_normalise
  and (autre.fournisseur_siren = k.siren or (i.fournisseur_id is not null and autre.fournisseur_id = i.fournisseur_id))
where (i.fournisseur_siren, i.numero_normalise) is distinct from (k.siren, k.numero_normalise);

-- Les mêmes cas, avec le nom du fournisseur (nom court s'il existe) : la fiche lit cette vue filtrée sur sa facture.
create or replace view public.v_factures_doublons_fournisseur with (security_invoker = true) as
select d.facture_id, d.autre_facture_id, d.numero_normalise as numero, d.fournisseur_siren,
       (select coalesce(f.nom_court, f.nom) from public.fournisseurs f
         where f.id = i.fournisseur_id or (i.fournisseur_id is null and f.siren = d.fournisseur_siren)
         order by (f.id = i.fournisseur_id) desc nulls last limit 1) as fournisseur
from public.v_factures_doublons_possibles d
join public.factures_identite i on i.id = d.facture_id;

-- ------------------------------------------------------------------ 7. Ce qui s'affiche en plus sur la fiche (vue à part : la vue factures garde ses colonnes)
create or replace view public.v_factures_corrections_etat with (security_invoker = true) as
select i.id as facture_id,
       case when c.correction_id is not null then left(c.valeur, 9) else l.siren end as fournisseur_siren_affiche,
       -- Correction de 14 chiffres : c'est le SIRET. Correction de 9 chiffres (ou vide) : SIRET vide, jamais le SIRET lu.
       case when c.correction_id is not null then case when char_length(c.valeur) = 14 then c.valeur end else l.siret end as fournisseur_siret_affiche,
       (c.correction_id is not null) as siren_saisi_a_la_main,   -- de quoi refaire le contrôle de l'IBAN à l'écran après une correction du SIREN
       n.nb as nb_corrections_en_vigueur,
       (n.nb > 0) as lecture_corrigee
from public.factures_identite i
left join lateral (select s0.extraction from public.scan_affiche_facture(i.id) s0) s on true
cross join lateral public.siren_siret_lus(s.extraction) l
left join lateral (select e.correction_id, e.valeur from public.corrections_entete_en_vigueur(i.id) e where e.champ = 'siren') c on true
cross join lateral (select public.nb_corrections_en_vigueur(i.id) as nb) n;

-- ------------------------------------------------------------------ 8. L'historique lisible (revue mensuelle sans écran)
-- Une ligne par écriture de l'historique, de la plus récente à la plus ancienne. Une valeur absente sort VIDE (NULL), jamais reconstituée :
-- une correction d'avant cette migration n'a pas de valeur lue.
create or replace view public.v_corrections_facture with (security_invoker = true) as
select c.id as correction_id, c.facture_id, c.ligne_id, c.champ, c.valeur_lue, c.valeur, c.genre,
       case when c.genre = 'ajout_ligne' then true
            when c.genre <> 'correction' then false
            when c.ligne_id is null then exists (select 1 from public.corrections_entete_en_vigueur(c.facture_id) e where e.champ = c.champ and e.correction_id = c.id)
            else not exists (select 1 from public.factures_corrections p
                              where p.facture_id = c.facture_id and p.ligne_id = c.ligne_id and p.champ = c.champ and p.rang > c.rang and p.archive_le is null)
       end as en_vigueur,
       c.cree_par as qui, coalesce(c.corrige_le, c.cree_le) as quand, c.par_ou, c.lot_id,
       (select coalesce(f.nom_court, f.nom) from public.fournisseurs f
         where f.id = i.fournisseur_id or (i.fournisseur_id is null and f.siren = i.fournisseur_siren)
         order by (f.id = i.fournisseur_id) desc nulls last limit 1) as fournisseur,
       c.motif_type, c.regle_m16, c.rang
from public.factures_corrections c
join public.factures_identite i on i.id = c.facture_id
where c.archive_le is null
order by coalesce(c.corrige_le, c.cree_le) desc, c.rang desc;

create or replace view public.v_corrections_du_mois with (security_invoker = true) as
select (date_trunc('month', (c.quand at time zone 'Europe/Paris')))::date as mois, c.fournisseur, c.champ, c.par_ou,
       count(*) filter (where c.genre = 'correction')::integer as nb_corrections,
       count(*) filter (where c.genre = 'retour_lue')::integer as nb_retours_valeur_lue,
       count(*) filter (where c.genre = 'ajout_ligne')::integer as nb_lignes_ajoutees
from public.v_corrections_facture c
group by 1, 2, 3, 4;

-- ------------------------------------------------------------------ 9. Les fonctions de la porte (droits de l'appelant ; « qui », « par où » et l'espace viennent de la porte)
-- Réponse : { ok, avertissements: [codes], correction_id, champ, valeur, valeur_lue, autre_facture_id }. Les avertissements n'empêchent jamais l'écriture.
create or replace function public.avertissements_correction_facture(p_facture_id uuid, p_champ text, p_valeur text, out avertissements text[], out autre_facture_id uuid)
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_f record; v_four_siren text;
begin
  avertissements := array[]::text[];
  select f.statut, f.montant_ht, f.montant_tva, f.montant_ttc, f.lignes_etat, f.fournisseur_id into v_f from public.factures f where f.id = p_facture_id;
  if v_f.statut = 'acceptee' then avertissements := array_append(avertissements, 'facture_acceptee_hausses_recalculees'::text);
  elsif v_f.statut = 'refusee' then avertissements := array_append(avertissements, 'facture_refusee_corrigee'::text);
  end if;
  -- Même tolérance que l'écran (2 centimes) ; même tolérance que lignes_etat pour la somme des lignes.
  if v_f.montant_ht is not null and v_f.montant_tva is not null and v_f.montant_ttc is not null
     and abs(round(v_f.montant_ht * 100) + round(v_f.montant_tva * 100) - round(v_f.montant_ttc * 100)) > 2 then
    avertissements := array_append(avertissements, 'ht_tva_ttc_ecart'::text);
  end if;
  if v_f.lignes_etat = 'somme_ecart' then avertissements := array_append(avertissements, 'somme_lignes_ne_fait_pas_ht'::text); end if;
  if p_champ = 'siren' and p_valeur is null then
    avertissements := array_append(avertissements, 'fiche_sans_cle'::text);   -- SIREN corrigé en vide : la fiche n'a plus de clé SIREN
  end if;
  if p_champ = 'siren' and p_valeur is not null then
    if not public.luhn_valide(left(p_valeur, 9)) then
      avertissements := avertissements || array['siren_invalide', 'fiche_sans_cle'];
    end if;
    if v_f.fournisseur_id is not null then
      select f.siren into v_four_siren from public.fournisseurs f where f.id = v_f.fournisseur_id;
      if v_four_siren is distinct from left(p_valeur, 9) then avertissements := array_append(avertissements, 'fournisseur_non_recale'::text); end if;
    end if;
  end if;
  select d.autre_facture_id into autre_facture_id from public.v_factures_doublons_possibles d where d.facture_id = p_facture_id order by d.autre_facture_id limit 1;
  if autre_facture_id is not null then avertissements := array_append(avertissements, 'doublon_possible'::text); end if;
end $$;

create or replace function public.corriger_champ(p_facture_id uuid, p_champ text, p_valeur text, p_motif_type text default 'erreur_de_lecture',
                                                 p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_valeur text := nullif(btrim(coalesce(p_valeur, '')), '');
  v_motif text := coalesce(nullif(btrim(coalesce(p_motif_type, '')), ''), 'erreur_de_lecture');
  v_c public.factures_corrections%rowtype; v_a record;
begin
  -- La voie : liste POSITIVE (écran, assistant). Tout le reste (n8n, robots, migration, base, ou rien) est refusé.
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_champ = 'siret' then v_champ := 'siren'; end if;   -- un seul champ : 9 chiffres = SIREN, 14 chiffres = SIRET
  if not v_champ = any (public.liste_champs_entete_facture()) then
    raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if v_champ in ('numero', 'siren') and v_par_ou <> 'ecran' then
    raise exception 'Le numéro, le SIREN et le SIRET d''une facture se corrigent à l''écran seulement' using errcode = 'P0001', detail = 'champ_ecran_seulement';
  end if;
  if not v_motif = any (public.liste_motifs_correction()) then
    raise exception 'Type de motif inconnu' using errcode = 'P0001', detail = 'motif_inconnu';
  end if;
  -- Le verrou de la fiche d'abord, comme la décision : une acceptation ne passe pas entre le contrôle et l'écriture.
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_champ = 'siren' and v_valeur is not null then v_valeur := regexp_replace(v_valeur, '[[:space:].-]', '', 'g'); end if;
  perform set_config('app.m16_porte', '1', true);
  insert into public.factures_corrections (facture_id, champ, valeur, genre, motif_type) values (p_facture_id, v_champ, v_valeur, 'correction', v_motif)
  returning * into v_c;
  perform set_config('app.m16_porte', '', true);
  select * into v_a from public.avertissements_correction_facture(p_facture_id, v_champ, v_c.valeur);
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'champ', v_champ,
                            'valeur', v_c.valeur, 'valeur_lue', v_c.valeur_lue, 'autre_facture_id', v_a.autre_facture_id);
end $$;

-- Remettre la valeur lue : une ligne « retour_lue » S'AJOUTE (rien n'est effacé). Ici : les champs d'en-tête ; les lignes et les lots : migration suivante.
create or replace function public.revenir_valeur_lue(p_facture_id uuid, p_ligne_id uuid, p_champ text, p_lot_id uuid,
                                                     p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_c public.factures_corrections%rowtype; v_a record;
begin
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_ligne_id is not null or p_lot_id is not null then
    raise exception 'Les lignes ne se corrigent pas encore avec cette base' using errcode = 'P0001', detail = 'lignes_pas_installees';
  end if;
  if v_champ = 'siret' then v_champ := 'siren'; end if;
  if not v_champ = any (public.liste_champs_entete_facture()) then
    raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if v_champ in ('numero', 'siren') and v_par_ou <> 'ecran' then
    raise exception 'Le numéro, le SIREN et le SIRET d''une facture se corrigent à l''écran seulement' using errcode = 'P0001', detail = 'champ_ecran_seulement';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if not exists (select 1 from public.corrections_entete_en_vigueur(p_facture_id) e where e.champ = v_champ) then
    raise exception 'Ce champ n''a pas de correction en vigueur' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
  perform set_config('app.m16_porte', '1', true);
  insert into public.factures_corrections (facture_id, champ, valeur, genre, motif_type) values (p_facture_id, v_champ, null, 'retour_lue', 'non_precise')
  returning * into v_c;
  perform set_config('app.m16_porte', '', true);
  select * into v_a from public.avertissements_correction_facture(p_facture_id, null, null);
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'champ', v_champ,
                            'valeur', null, 'valeur_lue', v_c.valeur_lue, 'autre_facture_id', v_a.autre_facture_id);
end $$;

-- Le repère lu par le serveur : « cette base sait corriger l'en-tête d'une facture ».
create or replace function public.correction_facture_entete() returns boolean language sql immutable parallel safe as $$ select true $$;

-- ------------------------------------------------------------------ 10. Cadenas de la relecture (corps de 070, mot pour mot ; seul le test « corrigée » change)
-- APRÈS un rejeu de 057, 058, 069 ou 070 : rejouer cette migration.
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_k record;
begin
  if current_user = 'robot_lecture' then
    if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier'
       and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]$'
       and new.facture_id is not null and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
       and exists (select 1 from public.factures_scans o
                    where o.id = left(new.source_ref, 36)::uuid and o.source_nom = 'courriel:courrier' and o.facture_id = new.facture_id) then
      return new;
    end if;
    -- 069 : le document suivant du même fichier.
    if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier'
       and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]/([2-9]|[1-9][0-9])$'
       and new.facture_id is null and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
       and exists (select 1 from public.factures_scans o
                    where o.id = left(new.source_ref, 36)::uuid and o.source_nom = 'courriel:courrier' and o.fichier_path = new.fichier_path) then
      -- Jamais un scan de plus sur une fiche EXISTANTE (même SIREN + numéro) : le déclencheur suivant l'y rattacherait. Même verrou que lui.
      select * into v_k from public.cles_facture(new.extraction, new.numero);
      if v_k.siren is not null and v_k.numero_normalise is not null then
        perform pg_advisory_xact_lock(hashtextextended('facture:' || public.espace_obligatoire() || ':' || v_k.siren || ':' || v_k.numero_normalise, 0));
        if exists (select 1 from public.factures_identite i where i.fournisseur_siren = v_k.siren and i.numero_normalise = v_k.numero_normalise) then
          raise exception 'factures_scans : cette facture existe déjà' using errcode = 'P0001', detail = 'facture_doublon';
        end if;
      end if;
      return new;
    end if;
    -- 070 : la relecture d'une facture « À valider » : la copie exacte du scan affiché, son analyse complétée des seuls relevés (BL, prix imprimés).
    if tg_op = 'INSERT' and new.source_nom = 'relecture:facture' then
      perform 1 from public.factures_identite i where i.id = new.facture_id for update;
      if new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         and left(new.source_ref, 36) = new.facture_id::text
         and public.statut_de_facture(new.facture_id) = 'a_valider'
         and exists (select 1 from public.factures_identite i where i.id = new.facture_id and i.archive_le is null)
         and not public.facture_a_corrections_en_vigueur(new.facture_id)   -- 074 : une correction annulée (retour à la valeur lue) ne bloque plus
         and exists (select 1 from public.factures_scans o
                      where o.id = right(new.source_ref, 36)::uuid and o.facture_id = new.facture_id
                        and o.rang = (select max(m.rang) from public.factures_scans m where m.facture_id = new.facture_id)
                        and (new.courriel_id, new.email_message_id, new.email_expediteur, new.piece_jointe, new.fichier_path, new.fournisseur, new.numero, new.date_facture,
                             new.montant_ht, new.montant_tva, new.montant_ttc, new.type_document, new.extraction_erreur)
                            is not distinct from
                            (o.courriel_id, o.email_message_id, o.email_expediteur, o.piece_jointe, o.fichier_path, o.fournisseur, o.numero, o.date_facture,
                             o.montant_ht, o.montant_tva, o.montant_ttc, o.type_document, o.extraction_erreur)
                        and jsonb_typeof(o.extraction) = 'object' and jsonb_typeof(new.extraction) = 'object'
                        and (new.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture'])
                          = (o.extraction - array['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'regle_fournisseur', 'relecture'])) then
        return new;
      end if;
      raise exception 'factures_scans : une relecture ne fait que compléter le scan affiché d''une facture « À valider »' using errcode = 'P0001', detail = 'relecture_refusee';
    end if;
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche ou au fichier du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom in ('lecture:courrier', 'relecture:facture') then
    raise exception 'factures_scans : un scan lecture:courrier ou relecture:facture ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if pg_has_role(current_user, 'robot_reflets', 'member') then
    return new;
  end if;
  if tg_op = 'INSERT' and pg_has_role(current_user, 'porte', 'member') and new.source_nom = 'courriel:courrier'
     and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
     and new.facture_id is null and new.extraction is null and new.fournisseur is null and new.numero is null and new.date_facture is null
     and new.montant_ht is null and new.montant_tva is null and new.montant_ttc is null and new.type_document = 'facture'
     and new.fichier_path = 'courrier/' || new.source_ref then
    return new;
  end if;
  raise exception 'factures_scans est un reflet : seul le robot qui recopie peut l''écrire (rôle %), ou la porte pour un scan venu de Courrier (insertion seule)', current_user
    using errcode = 'P0001', detail = 'reflet_robot_seulement';
end $$;
revoke all on function public.factures_scans_cadenas() from public;
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 10 bis. La mise à jour de la vue factures (corps de 004, mot pour mot ; seul l'ajout du scan
-- d'une « nouvelle lecture » change). APRÈS un rejeu de 004 : rejouer cette migration.
create or replace function public.factures_vue_modifier() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_ag_id uuid; v_ag_four uuid; v_ag_actif boolean; v_ag_fusion uuid;
  v_four_siren text;
  v_ch_statut public.statut_chantier; v_ch_archive boolean;
  v_relu boolean; v_scan public.factures_scans%rowtype; v_champ text;
  v_qui_id uuid;
  v_corr text[];   -- 074 : les champs d'en-tête qui ont une correction en vigueur
begin
  perform 1 from public.factures_identite where id = old.id for update;
  if new.id is distinct from old.id or new.created_at is distinct from old.created_at
     or new.lignes_etat is distinct from old.lignes_etat or new.lignes_somme_ht is distinct from old.lignes_somme_ht
     or new.numero_normalise is distinct from old.numero_normalise or new.iban_normalise is distinct from old.iban_normalise then
    raise exception 'Cette colonne est calculée par la base : elle ne s''écrit pas' using errcode = 'P0001', detail = 'colonne_calculee';
  end if;

  -- ---------------- Facture déjà décidée ----------------
  if old.statut <> 'a_valider' then
    if new.statut = 'a_valider' then
      raise exception 'Facture déjà décidée : la réouverture passe par rouvrir_facture (motif et trace au journal)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
    if new.statut is distinct from old.statut
       or new.decide_par is distinct from old.decide_par or new.decide_par_id is distinct from old.decide_par_id
       or new.date_decision is distinct from old.date_decision or new.motif_refus is distinct from old.motif_refus
       or new.motif_acceptation is distinct from old.motif_acceptation or new.alertes_a_la_decision is distinct from old.alertes_a_la_decision
       or new.acceptee_malgre_alerte is distinct from old.acceptee_malgre_alerte
       or new.fournisseur_siren is distinct from old.fournisseur_siren
       or (new.chantier_id is distinct from old.chantier_id
           and not (old.chantier_id is null and new.chantier_id is not null and old.statut = 'acceptee' and old.archivee_le is null
                    and coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text))
       or new.fournisseur_id is distinct from old.fournisseur_id or new.etablissement_id is distinct from old.etablissement_id
       or new.type_document is distinct from old.type_document
       -- Décision prise seul (plus strict qu'aujourd'hui) : ce qui a été lu ne change plus non plus après la décision.
       or new.fournisseur is distinct from old.fournisseur or new.numero is distinct from old.numero or new.date_facture is distinct from old.date_facture
       or new.montant_ht is distinct from old.montant_ht or new.montant_tva is distinct from old.montant_tva or new.montant_ttc is distinct from old.montant_ttc
       or new.extraction is distinct from old.extraction or new.extraction_erreur is distinct from old.extraction_erreur
       or new.fichier_path is distinct from old.fichier_path or new.email_expediteur is distinct from old.email_expediteur
       or new.email_message_id is distinct from old.email_message_id or new.courriel_id is distinct from old.courriel_id then
      raise exception 'Facture déjà décidée : la décision et ses clés ne peuvent plus changer'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
    -- Liaison après coup (013) : le chantier visé est revérifié.
    if old.chantier_id is null and new.chantier_id is not null then
      select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = new.chantier_id for share;
      if not found then
        raise exception 'Liaison refusée : ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
      end if;
      if v_ch_statut = 'termine' then
        raise exception 'Liaison refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
      elsif v_ch_statut = 'suspendu' then
        raise exception 'Liaison refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
      end if;
      if v_ch_archive then
        raise exception 'Liaison refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
      end if;
      update public.factures_identite set chantier_id = new.chantier_id where id = old.id;
    end if;
    -- Archivage (011) : posé ou retiré seulement sur une facture décidée, toujours avec une trace au journal.
    if new.archivee_le is distinct from old.archivee_le or new.archivee_par is distinct from old.archivee_par then
      if old.archivee_le is null then
        if char_length(btrim(coalesce(new.archivee_par, ''))) = 0 then
          raise exception 'Archivage refusé : la personne qui archive est obligatoire (archivee_par)'
            using errcode = 'P0001', detail = 'archivage_sans_auteur';
        end if;
        -- La personne qui archive est celle de la requête (le socle remplit archive_par) ; archivee_par ne sert qu'au libellé du journal.
        update public.factures_identite set archive_le = now() where id = old.id;
        v_qui_id := nullif(current_setting('app.archive_qui_id', true), '')::uuid;
        perform public.journaliser_modification('factures', old.id, 'archiver', btrim(new.archivee_par), v_qui_id, null,
          (select jsonb_build_object('archivee_le', i.archive_le, 'archivee_par', i.archive_par) from public.factures_identite i where i.id = old.id));
      elsif new.archivee_le is null and new.archivee_par is null then
        if nullif(current_setting('app.desarchive_qui', true), '') is null then
          raise exception 'Désarchivage refusé : il passe par desarchiver_facture (trace au journal)'
            using errcode = 'P0001', detail = 'desarchivage_sans_trace';
        end if;
        update public.factures_identite set archive_le = null, archive_par = null where id = old.id;
        v_qui_id := nullif(current_setting('app.desarchive_qui_id', true), '')::uuid;
        perform public.journaliser_modification('factures', old.id, 'desarchiver', current_setting('app.desarchive_qui', true), v_qui_id,
          jsonb_build_object('archivee_le', old.archivee_le, 'archivee_par', old.archivee_par), null);
      else
        raise exception 'Archivage refusé : la facture est déjà archivée' using errcode = 'P0001', detail = 'archivage_deja_fait';
      end if;
    end if;
    return new;
  end if;

  -- ---------------- Facture à valider ----------------
  if new.archivee_le is distinct from old.archivee_le or new.archivee_par is distinct from old.archivee_par then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  if new.fournisseur_siren is distinct from old.fournisseur_siren then
    raise exception 'Cette colonne est calculée par la base : elle ne s''écrit pas' using errcode = 'P0001', detail = 'colonne_calculee';
  end if;

  -- Ce qui a été lu. Si la lecture du robot change (extraction, fichier, courriel), c'est une NOUVELLE LECTURE : un scan de plus, jamais écrasé.
  -- Sinon, une valeur changée à la main est une CORRECTION (le reflet ne bouge pas).
  v_relu := new.extraction is distinct from old.extraction or new.extraction_erreur is distinct from old.extraction_erreur
            or new.fichier_path is distinct from old.fichier_path or new.email_expediteur is distinct from old.email_expediteur
            or new.email_message_id is distinct from old.email_message_id or new.courriel_id is distinct from old.courriel_id;
  if v_relu then
    select * into v_scan from public.factures_scans s where s.facture_id = old.id order by s.rang desc limit 1;
    -- 074 : un champ corrigé que la requête n'a pas changé est AFFICHÉ avec sa correction (new = old = valeur corrigée) : le nouveau scan garde alors
    -- la valeur LUE du scan d'avant, jamais la valeur corrigée (la valeur lue n'est jamais écrasée).
    v_corr := array(select e.champ from public.corrections_entete_en_vigueur(old.id) e);
    insert into public.factures_scans (facture_id, source_nom, source_ref, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path,
                                       fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
    values (old.id, 'relecture', coalesce(v_scan.id::text, old.id::text) || ':' || gen_random_uuid()::text,
            new.courriel_id, new.email_message_id, new.email_expediteur, null, new.fichier_path,
            case when 'fournisseur' = any (v_corr) and new.fournisseur is not distinct from old.fournisseur then v_scan.fournisseur else new.fournisseur end,
            case when 'numero' = any (v_corr) and new.numero is not distinct from old.numero then v_scan.numero else new.numero end,
            case when 'date_facture' = any (v_corr) and new.date_facture is not distinct from old.date_facture then v_scan.date_facture else new.date_facture end,
            case when 'montant_ht' = any (v_corr) and new.montant_ht is not distinct from old.montant_ht then v_scan.montant_ht else new.montant_ht end,
            case when 'montant_tva' = any (v_corr) and new.montant_tva is not distinct from old.montant_tva then v_scan.montant_tva else new.montant_tva end,
            case when 'montant_ttc' = any (v_corr) and new.montant_ttc is not distinct from old.montant_ttc then v_scan.montant_ttc else new.montant_ttc end,
            coalesce(case when 'type_document' = any (v_corr) and new.type_document is not distinct from old.type_document then v_scan.type_document else new.type_document end, 'facture'),
            new.extraction, new.extraction_erreur);
  else
    foreach v_champ in array array['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document'] loop
      if (to_jsonb(new) -> v_champ) is distinct from (to_jsonb(old) -> v_champ) then
        insert into public.factures_corrections (facture_id, champ, valeur)
        values (old.id, v_champ, to_jsonb(new) ->> v_champ);
      end if;
    end loop;
  end if;

  if new.chantier_id is distinct from old.chantier_id or new.etablissement_id is distinct from old.etablissement_id
     or new.fournisseur_id is distinct from old.fournisseur_id then
    update public.factures_identite set chantier_id = new.chantier_id, etablissement_id = new.etablissement_id, fournisseur_id = new.fournisseur_id
    where id = old.id;
  end if;

  if new.statut = 'a_valider' then
    return new;
  end if;

  -- ---------------- Décision (reprise de factures_avant_decision, 008 à 013) ----------------
  if new.decide_par_id is null then
    raise exception 'Décision refusée : identifiant du décideur manquant' using errcode = 'P0001', detail = 'decideur_manquant';
  end if;
  if new.statut = 'acceptee' then
    if new.etablissement_id is null then
      raise exception 'Acceptation refusée : choisissez l''agence du fournisseur (agence obligatoire)' using errcode = 'P0001', detail = 'agence_obligatoire';
    end if;
    select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
      from public.etablissements_fournisseur e where e.id = new.etablissement_id for share;
    if not found then
      raise exception 'Acceptation refusée : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
    end if;
    if v_ag_fusion is not null then
      select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
        from public.etablissements_fournisseur e where e.id = v_ag_fusion for share;
      if not found then
        raise exception 'Acceptation refusée : l''agence cible de la fusion n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
      end if;
    end if;
    if v_ag_actif is not true then
      raise exception 'Acceptation refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
    if new.chantier_id is not null then
      select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = new.chantier_id for share;
      if not found then
        raise exception 'Acceptation refusée : ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
      end if;
      if v_ch_statut = 'termine' then
        raise exception 'Acceptation refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
      elsif v_ch_statut = 'suspendu' then
        raise exception 'Acceptation refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
      end if;
      if v_ch_archive then
        raise exception 'Acceptation refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
      end if;
    end if;
    select f.siren into v_four_siren from public.fournisseurs f where f.id = v_ag_four for share;
    -- Fournisseur déduit de l'agence ; SIREN de l'identité = celui de l'entreprise s'il est connu. Si une AUTRE facture a déjà ce SIREN + numéro,
    -- l'index factures_identite_sans_doublon refuse (comme factures_acceptees_sans_doublon aujourd'hui).
    update public.factures_identite set
      etablissement_id = v_ag_id, fournisseur_id = v_ag_four, chantier_id = new.chantier_id,
      fournisseur_siren = coalesce(v_four_siren, fournisseur_siren)
    where id = old.id;
  end if;
  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus, motif_acceptation, alertes_a_la_decision, acceptee_malgre_alerte)
  values (old.id, case new.statut when 'acceptee' then 'accepter' else 'refuser' end, coalesce(new.decide_par, ''), new.decide_par_id,
          new.motif_refus, new.motif_acceptation, new.alertes_a_la_decision,
          coalesce(new.acceptee_malgre_alerte, false));   -- les contraintes de factures_decisions refusent les combinaisons fausses (comme aujourd'hui)
  if new.statut = 'acceptee' then
    perform public.rattacher_lignes_facture_interne(old.id, v_ag_four, new.decide_par, new.decide_par_id);
  end if;
  return new;
end $$;

-- 072, mot pour mot ; seul le test « corrigée » change.
create or replace function public.relecture_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_n integer; v_somme numeric; v_nouvelles integer; v_somme_nouvelle numeric; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  select count(*), sum(l.montant_ht) into v_n, v_somme from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null or v_n = 0 or v_somme is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or public.facture_a_corrections_en_vigueur(p_facture_id) then   -- 074 : une correction annulée ne bloque plus
    raise exception 'Relecture : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if abs(v_somme - v_scan.montant_ht) <= 0.01 * (v_n + 1)
     or v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture : les lignes ne se remplacent que si les anciennes ne font pas le HT et que les nouvelles le font' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  -- Les lignes d'avant et leur article, repérées par leur contenu (remplacer_lignes_facture archive ensuite lignes et liens).
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  -- À coup sûr : toutes les anciennes lignes de même contenu portaient le même article, et il y a au moins autant de nouvelles lignes de ce contenu.
  if exists (
    select 1 from (select x.cle, count(*) as n, count(x.article) as liees, count(distinct x.article) as articles
                     from jsonb_to_recordset(v_avant) x(cle text, article uuid) group by x.cle) o
     where o.liees > 0 and (o.articles > 1 or o.liees < o.n or o.n > (
             select count(*) from public.lignes_facture_lues l
              where l.facture_id = p_facture_id and l.archive_le is null
                and jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                      trim_scale(l.quantite), trim_scale(l.montant_ht))::text = o.cle))) then
    raise exception 'Relecture : une ligne associée à un article ne se retrouve pas à coup sûr' using errcode = 'P0001', detail = 'relecture_association';
  end if;
  insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
  select l.id, o.article
    from public.lignes_facture_lues l
    join (select distinct x.cle, x.article from jsonb_to_recordset(v_avant) x(cle text, article uuid) where x.article is not null) o
      on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                   trim_scale(l.quantite), trim_scale(l.montant_ht))::text
   where l.facture_id = p_facture_id and l.archive_le is null;
  get diagnostics v_reportees = row_count;
  if v_reportees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, jsonb_build_object('relecture', true, 'lignes_rattachees', v_reportees));
  end if;
  return v_nouvelles;
end $$;
-- 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu : retiré ici un par un (seul le rôle de lecture l'appelle).
revoke all on function public.relecture_remplacer_lignes(uuid, jsonb, text) from public, porte, robot_reflets, indicateurs;
grant execute on function public.relecture_remplacer_lignes(uuid, jsonb, text) to robot_lecture;

-- ------------------------------------------------------------------ 11. Droits (posés un par un : 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu)
do $$
declare f text;
begin
  -- Écritures : la personne (rôle porte) seulement. Jamais un robot, jamais les indicateurs.
  foreach f in array array['corriger_champ(uuid, text, text, text, text, uuid)', 'revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
  -- Lectures appelées par la vue factures, les déclencheurs et les cadenas : chaque rôle qui lit ou écrit une facture.
  foreach f in array array['liste_champs_entete_facture()', 'siren_siret_lus(jsonb)', 'valeur_lue_entete(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, robot_lecture', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Le rôle de lecture en plus, pour ces cinq seulement : ce que traversent ses clés (cles_lues_facture) et les deux cadenas de la relecture.
  foreach f in array array['scan_affiche_facture(uuid)', 'corrections_entete_dernieres(uuid)', 'corrections_entete_en_vigueur(uuid)',
                           'nb_corrections_en_vigueur(uuid)', 'facture_a_corrections_en_vigueur(uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs, robot_lecture', f);
  end loop;
  foreach f in array array['avertissements_correction_facture(uuid, text, text)', 'correction_facture_entete()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
revoke all on public.v_factures_corrections_etat, public.v_corrections_facture, public.v_corrections_du_mois, public.v_factures_doublons_fournisseur
  from public, porte, robot_reflets, indicateurs;
grant select on public.v_factures_corrections_etat, public.v_corrections_facture, public.v_corrections_du_mois, public.v_factures_doublons_fournisseur
  to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 12. Le mode d'emploi des colonnes nouvelles, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
