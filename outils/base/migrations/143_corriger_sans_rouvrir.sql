-- 143 : corriger l'en-tête d'une facture dont l'agence est validée et changer son agence, SANS la rouvrir (PR 1 du brief « corriger sans rouvrir », 22/12/2026).
-- PAS ENCORE INSTALLÉE. Installation : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques (scripts/143-comptage.sql), dans chaque espace
-- qui a les Achats. Elle NE MODIFIE AUCUNE LIGNE existante : des fonctions, des déclencheurs (corps redéfinis) et des droits, rien d'autre.
--
-- Décisions du propriétaire tenues ici : « Rouvrir la facture » n'a plus de sens ; toute facture non rejetée se corrige à tout moment ; chaque correction est écrite dans
-- l'historique ; l'outil avertit, la personne a le dernier mot ; la valeur lue par l'IA n'est jamais écrasée. Le statut « agence validée » (acceptee) RESTE : il continue de
-- faire compter la facture dans les prix, hausses et budgets. Aucune décision n'est écrite par ce fichier (la date et l'auteur de la validation ne bougent jamais).
-- La fonction rouvrir_facture, la décision « rouverte » et le bouton de l'écran restent tels quels (ils partent dans une PR suivante).
--
-- Ce que fait ce fichier :
--   1. factures_corrections_avant (dernière définition : 074) : corps mot pour mot, UNE exception (« 143 : début / fin ») : par les fonctions de la porte, sur une facture
--      dont l'agence est validée, fournisseur, numéro, SIREN / SIRET et type de document ne sont plus refusés. Restent refusés (facture_decidee_rouvrir, inchangé) : tout
--      ce qui l'était pour une facture rejetée ; la référence et l'unité d'une ligne et l'ajout d'une ligne pour une facture validée (migration suivante). L'ancien chemin
--      (vue factures, robots, n8n) garde facture_decidee_figee. Numéro, SIREN, SIRET : toujours à l'écran seulement (inchangé).
--   2. factures_identite_garde (dernière définition : 026) : corps mot pour mot, UNE exception, sous la marque de transaction app.correction_validee = la facture,
--      posée puis effacée seulement par les fonctions de ce fichier, sur une facture validée : numero_normalise (la clé du numéro), et pour le changement d'agence
--      etablissement_id, fournisseur_id, fournisseur_siren peuvent changer. JAMAIS le chantier par cette marque. (Comme pour 114 : la marque n'est pas une barrière
--      contre le rôle porte ; la barrière est que seul porte exécute ces fonctions.)
--   3. La clé du numéro (garde-fous G1 et G2) : recaler_numero_facture_validee(facture) recale numero_normalise sur le numéro AFFICHÉ (vue factures : correction en
--      vigueur, sinon scan affiché), normalisé par cles_facture (004, jamais recopiée) ; si une AUTRE fiche porte déjà (SIREN de la fiche + ce numéro) ou (fournisseur
--      de la fiche + ce numéro), l'ancienne clé est gardée sans erreur (la correction est enregistrée, la réponse porte doublon_possible : règle de 074). Appelée par
--      factures_corrections_apres (074, 8 lignes) redéfinie avec UN ajout borné, pour le champ « numero » (correction ou retour à la valeur lue). factures_recaler_cles
--      n'est PAS redéfinie : sa sortie immédiate pour une facture décidée protège les lectures arrivées après la décision. Une correction du SIREN d'une facture validée
--      ne change JAMAIS le SIREN de la fiche (garde-fou G3 a : avertissement fournisseur_non_recale de 074) : le fournisseur ne change que par l'agence.
--   4. changer_agence_facture(facture, agence vue, nouvelle agence, qui, qui_id) : jsonb. Refus nommés, dans cet ordre : voie_refusee, qui_obligatoire,
--      agence_obligatoire, facture_introuvable, agence_pas_encore_validee, facture_rejetee, a_change, meme_agence, agence_introuvable, agence_inactive (une agence
--      fusionnée est remplacée par sa cible, même règle que la validation), iban_faux_ailleurs_non_confirme (garde-fou G3 b, même règle que la validation et que
--      l'annulation d'un rejet), doublon_meme_numero (garde-fou G2 : les deux index uniques de 004), puis ligne_sans_designation et rattachement_impossible (rendus
--      par rattacher_lignes_facture_interne de 075, seulement quand le fournisseur change). Effets, dans la transaction de l'appelant : l'agence, le fournisseur de
--      l'agence et le SIREN de ce fournisseur s'il est connu (règle de la validation, 074) ; si le fournisseur change, les liens ligne → article refaits par la
--      fonction existante (l'ancien lien est archivé, jamais effacé) ; aucune décision écrite ; chantier et affectations intacts ; UNE ligne au journal par l'action
--      existante « modification » avec apres.quoi = « changement d'agence » (modèle de 114 : liste_actions_journal n'est pas redéfinie). Réponse : { ok,
--      ancienne_agence_id, agence_id, fournisseur_change, lignes_rattachees, suivis_en_cours, avertissements } ; suivis_en_cours = le compte de rejeter_facture (113),
--      calculé AVANT le rattachement (rien n'est supprimé, on prévient).
--   5. (Aucun index : relecture Fable du 22/12, la création d'un index sur le journal général bloquerait toutes les écritures de l'application.)
--   6. Droits : porte seulement pour les trois fonctions neuves ; rien pour robot_reflets, indicateurs, robot_courrier, robot_lecture.
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. APRÈS un rejeu de 004, 026 ou 074 (qui redéfinissent les trois corps) ou de 007 (qui redonne « exécuter »
-- à n8n et aux indicateurs sur toutes les fonctions), REJOUER 143 ; si 144 est installée,
-- rejouer 144 ensuite. Rejouable (create or replace, if not exists).
-- Retour arrière : scripts/143-revenir.sql (remet les trois corps d'avant, retire les trois fonctions neuves (et l'index d'une version d'essai s'il existe) ; ne touche aucune donnée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.corriger_champ(uuid, text, text, text, text, uuid)') is null or to_regprocedure('public.cles_lues_facture(uuid)') is null then
    raise exception '143 demande la migration 074';
  end if;
  if to_regprocedure('public.rattacher_lignes_facture_interne(uuid, uuid, text, uuid)') is null or to_regprocedure('public.designation_est_vide(text)') is null then
    raise exception '143 demande la migration 075';
  end if;
  if to_regprocedure('public.changer_chantier_facture(uuid, uuid, uuid, text, uuid)') is null then
    raise exception '143 demande les migrations 026 et 034';
  end if;
  if to_regprocedure('public.iban_faux_ailleurs(text, text)') is null or to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null then
    raise exception '143 demande les migrations 041 et 113';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le déclencheur d'avant-ajout des corrections (corps de 074 mot pour mot ; seul le bloc « 143 » change)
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
  -- 143 : début. Facture dont l'agence est validée (acceptee) : fournisseur, numéro, SIREN / SIRET et type de document se corrigent par la porte. Restent refusés : la
  -- référence et l'unité d'une ligne et l'ajout d'une ligne (migration suivante), et tous ces champs pour une facture rejetée (refusee).
  elsif v_statut <> 'a_valider' and (new.genre = 'ajout_ligne' or new.champ in ('ligne_reference', 'ligne_unite')
                                      or (v_statut <> 'acceptee' and new.champ in ('fournisseur', 'numero', 'siren', 'type_document'))) then
  -- 143 : fin.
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

-- ------------------------------------------------------------------ 2. Le garde-fou de l'identité d'une facture (corps de 026 mot pour mot ; seul le bloc « 143 » change)
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
        v_correction boolean;   -- 143
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  -- 143 : début. La correction d'une facture dont l'agence est validée (marque posée par recaler_numero_facture_validee et changer_agence_facture, pour CETTE facture et
  -- cette transaction) : la clé du numéro, l'agence, le fournisseur et le SIREN de la fiche peuvent changer. Jamais le chantier par cette marque.
  v_correction := v_statut = 'acceptee' and coalesce(nullif(current_setting('app.correction_validee', true), ''), '') = old.id::text;
  -- 143 : fin.
  if v_statut <> 'a_valider' then
    if ((new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
        is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id) and not v_correction)   -- 143 : « and not v_correction »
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

-- ------------------------------------------------------------------ 3. La clé du numéro d'une facture validée (G1, G2)
-- Recale numero_normalise sur le numéro AFFICHÉ (vue factures), jamais sur le dernier scan par rang (cles_lues_facture lit le dernier : une lecture arrivée après la
-- décision fausserait la clé). Une autre fiche a déjà cette clé : l'ancienne clé est gardée, sans erreur (la vue v_factures_doublons_possibles et l'avertissement
-- doublon_possible de corriger_champ le disent). Rien à faire pour une facture qui n'est pas validée (factures_recaler_cles de 074 s'en charge pour « à valider »).
create or replace function public.recaler_numero_facture_validee(p_facture_id uuid) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_i public.factures_identite%rowtype; v_num text; v_cle text;
begin
  select * into v_i from public.factures_identite where id = p_facture_id for update;
  if not found or public.statut_de_facture(p_facture_id) <> 'acceptee' then return; end if;
  select f.numero into v_num from public.factures f where f.id = p_facture_id;
  if exists (select 1 from public.corrections_entete_en_vigueur(p_facture_id) e where e.champ = 'numero') then
    -- Un numéro corrigé : la normalisation de cles_facture (004), sans l'analyse : un numéro corrigé en vide donne une clé vide, jamais celle de l'analyse.
    v_cle := case when nullif(btrim(coalesce(v_num, '')), '') is null then null else (select k.numero_normalise from public.cles_facture('{}'::jsonb, v_num) k) end;
  else
    -- Aucune correction du numéro en vigueur (« remettre la valeur lue ») : la clé du scan AFFICHÉ, son analyse comprise (même règle que la création de la fiche, 004),
    -- jamais celle du dernier scan par rang.
    select k.numero_normalise into v_cle from public.scan_affiche_facture(p_facture_id) s0 cross join lateral public.cles_facture(s0.extraction, s0.numero) k;
  end if;
  if v_cle is not distinct from v_i.numero_normalise then return; end if;
  if v_cle is not null and v_i.fournisseur_siren is not null and exists (
       select 1 from public.factures_identite i where i.id <> p_facture_id and i.fournisseur_siren = v_i.fournisseur_siren and i.numero_normalise = v_cle) then
    return;
  end if;
  if v_cle is not null and v_i.fournisseur_id is not null and exists (
       select 1 from public.factures_identite i where i.id <> p_facture_id and i.fournisseur_id = v_i.fournisseur_id and i.numero_normalise = v_cle) then
    return;
  end if;
  begin
    perform set_config('app.correction_validee', p_facture_id::text, true);
    update public.factures_identite set numero_normalise = v_cle where id = p_facture_id;
    perform set_config('app.correction_validee', '', true);
  exception when unique_violation then
    perform set_config('app.correction_validee', '', true);
    return;   -- deux corrections au même instant vers la même clé : l'ancienne clé est gardée
  end;
end $$;

-- Après l'ajout d'une correction (corps de 074 ; seul le bloc « 143 » est ajouté).
create or replace function public.factures_corrections_apres() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.ligne_id is null and new.champ is not null then
    perform public.factures_recaler_cles(new.facture_id);
    -- 143 : début. Le numéro d'une facture validée (correction ou retour à la valeur lue) : sa clé suit le numéro affiché.
    if new.champ = 'numero' then perform public.recaler_numero_facture_validee(new.facture_id); end if;
    -- 143 : fin.
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------ 4. Changer l'agence d'une facture validée, sans la rouvrir
-- Le libellé d'une agence pour le journal : « <fournisseur> · <agence> · <ville> » (même forme que l'écran, agences.js libelleAgence ; nom court du fournisseur s'il existe).
create or replace function public.libelle_agence_journal(p_agence_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(f.nom_court, f.nom, '')
         || coalesce(' · ' || nullif(concat_ws(' · ', nullif(btrim(e.nom_agence), ''),
                                               case when lower(btrim(coalesce(e.ville, ''))) is distinct from lower(btrim(coalesce(e.nom_agence, ''))) then nullif(btrim(e.ville), '') end), ''), '')
    from public.etablissements_fournisseur e left join public.fournisseurs f on f.id = e.fournisseur_id
   where e.id = p_agence_id
$$;

create or replace function public.changer_agence_facture(p_facture_id uuid, p_ancienne_agence_vue uuid, p_agence_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_statut public.statut_facture;
  v_i public.factures_identite%rowtype;
  v_ag_id uuid; v_ag_four uuid; v_ag_actif boolean; v_ag_fusion uuid;
  v_four_siren text; v_siren text; v_iban text; v_acc public.factures_decisions%rowtype;
  v_suivis integer; v_lignes integer := 0; v_change boolean;
  v_avant jsonb;
begin
  -- La voie : liste POSITIVE (écran, assistant d'une personne). Tout le reste (n8n, robots, migration, base, ou rien) est refusé.
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'L''agence d''une facture se change à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if char_length(v_qui) = 0 then
    raise exception 'Changement d''agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_agence_id is null then
    raise exception 'Changement d''agence refusé : choisis une agence' using errcode = 'P0001', detail = 'agence_obligatoire';
  end if;
  -- La facture : verrouillée, visible dans CET espace (une facture d'un autre espace est invisible : introuvable).
  select * into v_i from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'a_valider' then
    raise exception 'L''agence de cette facture n''est pas encore validée : elle se choisit dans la fiche' using errcode = 'P0001', detail = 'agence_pas_encore_validee';
  elsif v_statut = 'refusee' then
    raise exception 'Cette facture est rejetée : annule d''abord le rejet' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  if p_ancienne_agence_vue is null or v_i.etablissement_id is distinct from p_ancienne_agence_vue then
    raise exception 'Cette facture vient de changer : relis-la' using errcode = 'P0001', detail = 'a_change';
  end if;
  if p_agence_id = v_i.etablissement_id then
    raise exception 'C''est déjà l''agence de cette facture' using errcode = 'P0001', detail = 'meme_agence';
  end if;
  -- La nouvelle agence : même règle que la validation (074) : une agence fusionnée est remplacée par sa cible, une agence désactivée est refusée.
  select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
    from public.etablissements_fournisseur e where e.id = p_agence_id for share;
  if not found then
    raise exception 'Changement d''agence refusé : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if v_ag_fusion is not null then
    select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
      from public.etablissements_fournisseur e where e.id = v_ag_fusion for share;
    if not found then
      raise exception 'Changement d''agence refusé : l''agence cible de la fusion n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
    end if;
  end if;
  if v_ag_actif is not true then
    raise exception 'Changement d''agence refusé : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
  end if;
  if v_ag_id = v_i.etablissement_id then
    raise exception 'C''est déjà l''agence de cette facture' using errcode = 'P0001', detail = 'meme_agence';
  end if;
  -- Le SIREN de la fiche : celui du fournisseur de l'agence s'il est connu. Inconnu : celui d'avant SEULEMENT si le fournisseur ne change pas (c'est encore le sien) ;
  -- vers un AUTRE fournisseur sans SIREN connu, la fiche n'a plus de SIREN (jamais celui de l'ancien fournisseur) et la réponse le dit (siren_inconnu).
  select f.siren into v_four_siren from public.fournisseurs f where f.id = v_ag_four for share;
  v_siren := case when v_ag_four is not distinct from v_i.fournisseur_id then coalesce(v_four_siren, v_i.fournisseur_siren) else v_four_siren end;
  -- G3 b : un IBAN déclaré faux pour un AUTRE fournisseur (règle de decider_facture 041, recopiée comme dans annuler_rejet_facture 113) : refusé, sauf si la validation
  -- de la facture portait déjà l'avertissement « iban-partage » rouge accepté par la personne.
  select f.iban_normalise into v_iban from public.factures f where f.id = p_facture_id;
  if v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren) then
    select d.* into v_acc from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'accepter' order by d.rang desc limit 1;
    if not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_acc.alertes_a_la_decision) = 'array' then v_acc.alertes_a_la_decision else '[]'::jsonb end) x
                    where x ->> 'code' = 'iban-partage' and x ->> 'niveau' = 'rouge') then
      raise exception 'Cet IBAN a été déclaré faux pour un autre fournisseur : l''agence n''a pas été changée' using errcode = 'P0001', detail = 'iban_faux_ailleurs_non_confirme';
    end if;
  end if;
  -- G2 : une AUTRE facture porte déjà ce numéro chez ce fournisseur (les deux index uniques de 004) : refus nommé, rien n'est écrit.
  if v_i.numero_normalise is not null and exists (
       select 1 from public.factures_identite o
        where o.id <> p_facture_id and o.numero_normalise = v_i.numero_normalise
          and ((v_siren is not null and o.fournisseur_siren = v_siren) or o.fournisseur_id = v_ag_four)) then
    raise exception 'Une autre facture de ce fournisseur porte déjà ce numéro' using errcode = 'P0001', detail = 'doublon_meme_numero';
  end if;

  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  v_change := v_ag_four is distinct from v_i.fournisseur_id;
  -- Ce qui reste en cours (rien n'est supprimé) : même compte que rejeter_facture (113), AVANT le rattachement.
  select (select count(*) from public.contestations c where c.facture_id = p_facture_id)
       + (select count(distinct h.id) from public.decisions_hausses h
           where h.archive_le is null
             and h.article_fournisseur_id in (select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                                               where l.facture_id = p_facture_id and a.archive_le is null and l.archive_le is null))
    into v_suivis;
  v_avant := jsonb_build_object('etablissement_id', v_i.etablissement_id, 'fournisseur_id', v_i.fournisseur_id, 'fournisseur_siren', v_i.fournisseur_siren,
                                'agence', public.libelle_agence_journal(v_i.etablissement_id));

  -- La fiche (la table, pas la vue : ni la décision, ni le chantier, ni les affectations ne sont touchés).
  begin
    perform set_config('app.correction_validee', p_facture_id::text, true);
    update public.factures_identite set etablissement_id = v_ag_id, fournisseur_id = v_ag_four, fournisseur_siren = v_siren where id = p_facture_id;
    perform set_config('app.correction_validee', '', true);
  exception when unique_violation then
    raise exception 'Une autre facture de ce fournisseur porte déjà ce numéro' using errcode = 'P0001', detail = 'doublon_meme_numero';
  end;
  -- Les lignes : rattachées aux articles du nouveau fournisseur (fonction de 075 : l'ancien lien est archivé). Un refus annule tout (la transaction de l'appelant).
  if v_change then
    v_lignes := public.rattacher_lignes_facture_interne(p_facture_id, v_ag_four, v_qui, v_qui_id);
  end if;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, v_qui_id, v_avant,
    jsonb_build_object('quoi', 'changement d''agence', 'etablissement_id', v_ag_id, 'fournisseur_id', v_ag_four, 'fournisseur_siren', v_siren,
                       'agence', public.libelle_agence_journal(v_ag_id), 'fournisseur_change', v_change, 'lignes_rattachees', v_lignes));
  return jsonb_build_object('ok', true, 'ancienne_agence_id', v_i.etablissement_id, 'agence_id', v_ag_id, 'fournisseur_change', v_change,
                            'lignes_rattachees', v_lignes, 'suivis_en_cours', coalesce(v_suivis, 0),
                            'avertissements', case when v_siren is null then jsonb_build_array('siren_inconnu') else '[]'::jsonb end);
end $$;

-- (5. L'index du journal prévu d'abord est retiré : sa création bloquerait toutes les écritures le temps de lire le journal ; journal_modifications_cible_idx de 001
--  (table_nom, enregistrement_id, quand) y mène déjà, les lignes « factures » du journal étant peu nombreuses.)

-- ------------------------------------------------------------------ 6. Droits (posés un par un : 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu)
do $$
declare f text;
begin
  foreach f in array array['changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'recaler_numero_facture_validee(uuid)', 'libelle_agence_journal(uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
