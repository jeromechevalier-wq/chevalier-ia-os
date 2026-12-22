-- 143 : RETOUR ARRIÈRE (pas une migration ; joué par le test 143). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les corrections et les changements d'agence déjà écrits restent
-- (les clés recalées et les agences changées restent celles d'aujourd'hui ; le journal garde la trace).
--   Il remet, mot pour mot, les trois corps d'avant : factures_corrections_avant (074), factures_identite_garde (026), factures_corrections_apres (074) : une facture
--   dont l'agence est validée refuse de nouveau la correction de son fournisseur, de son numéro, de son SIREN et de son type (facture_decidee_rouvrir), et sa clé n'est plus recalée.
--   Il retire les trois fonctions neuves (le serveur répond alors « pas encore installé » pour « changer l'agence ») et l'index partiel du journal.
-- Pour tout remettre : migrations/143_corriger_sans_rouvrir.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.changer_agence_facture(uuid, uuid, uuid, text, uuid);
drop index if exists public.journal_modifications_factures_modification_idx;

-- Le déclencheur d'avant-ajout des corrections : corps de 074, mot pour mot.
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

-- Le garde-fou de l'identité : corps de 026, mot pour mot.
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  if v_statut <> 'a_valider' then
    if (new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
       is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id)
       or (new.chantier_id is distinct from old.chantier_id and not v_lien) then
      raise exception 'Facture déjà décidée : son identité (fournisseur, numéro, agence, chantier) ne change plus (la réouverture passe par rouvrir_facture)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif new.archive_le is distinct from old.archive_le then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  return new;
end $$;

-- Après l'ajout d'une correction : corps de 074, mot pour mot (plus d'appel à recaler_numero_facture_validee, qui peut alors partir).
create or replace function public.factures_corrections_apres() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.ligne_id is null and new.champ is not null then
    perform public.factures_recaler_cles(new.facture_id);
  end if;
  return null;
end $$;
drop function if exists public.recaler_numero_facture_validee(uuid);
drop function if exists public.libelle_agence_journal(uuid);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
