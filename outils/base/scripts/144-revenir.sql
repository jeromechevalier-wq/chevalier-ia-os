-- 144 : RETOUR ARRIÈRE (pas une migration ; joué par le test 144). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les corrections de code et d'unité déjà écrites et les liens
-- ligne → article refaits restent (le journal garde la trace).
--   Il remet, mot pour mot, les trois corps d'avant : factures_corrections_avant (143), corriger_ligne et revenir_valeur_lue (075) : une facture dont l'agence est validée
--   refuse de nouveau la correction du code et de l'unité d'une ligne (facture_decidee_rouvrir), et plus rien n'est rattaché après une correction.
--   Il retire les deux fonctions neuves.
-- Pour tout remettre : migrations/144_corriger_ligne_sans_rouvrir.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- Le déclencheur d'avant-ajout des corrections : corps de 143, mot pour mot.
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

-- corriger_ligne : corps de 075, mot pour mot.
create or replace function public.corriger_ligne(p_ligne_id uuid, p_champ text, p_valeur text, p_appliquer_meme_code boolean default false,
                                                 p_motif_type text default 'erreur_de_lecture', p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_valeur text := nullif(btrim(coalesce(p_valeur, '')), '');
  v_motif text := coalesce(nullif(btrim(coalesce(p_motif_type, '')), ''), 'erreur_de_lecture');
  v_facture uuid; v_lot uuid; v_autres uuid[] := '{}'::uuid[]; v_ignorees integer := 0; v_autre uuid;
  v_c public.factures_corrections%rowtype; v_a record;
begin
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not v_champ = any (public.liste_champs_ligne_facture()) then
    raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if not v_motif = any (public.liste_motifs_correction()) then
    raise exception 'Type de motif inconnu' using errcode = 'P0001', detail = 'motif_inconnu';
  end if;
  if coalesce(p_appliquer_meme_code, false) and v_champ <> 'ligne_designation' then
    raise exception 'Seule la désignation s''applique aux autres lignes du même code' using errcode = 'P0001', detail = 'correction_invalide';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- Le verrou de la fiche d'abord, comme la décision ; la ligne est relue sous le verrou (un remplacement des lignes a pu passer).
  perform 1 from public.factures_identite where id = v_facture for update;
  perform 1 from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  if public.ligne_verrouillee_etat(p_ligne_id) and not public.ligne_champ_permis_sous_verrou(p_ligne_id, v_champ) then
    raise exception 'Cette ligne est contestée, à négocier ou son prix vient d''être accepté : tant que c''est en cours, seuls sa désignation (si elle a un code ou un article) et son taux de TVA se corrigent'
      using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
  end if;
  if coalesce(p_appliquer_meme_code, false) then
    for v_autre in select s.ligne_id from public.lignes_semblables_liste(p_ligne_id) s order by s.ligne_id loop
      if public.ligne_verrouillee_etat(v_autre) then v_ignorees := v_ignorees + 1; else v_autres := v_autres || v_autre; end if;
    end loop;
    if cardinality(v_autres) > 0 then v_lot := gen_random_uuid(); end if;
  end if;
  perform set_config('app.m16_porte', '1', true);
  insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
  values (v_facture, p_ligne_id, v_champ, v_valeur, 'correction', v_motif, v_lot)
  returning * into v_c;
  -- 11 chiffres ou plus : les colonnes numeric(12,2) des vues déborderaient (la valeur est déjà un nombre : le déclencheur de 074 l'a contrôlée).
  if v_champ in ('ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht') and v_c.valeur is not null and abs(v_c.valeur::numeric) >= 10000000000 then
    raise exception 'Nombre trop grand (10 chiffres au plus avant la virgule)' using errcode = 'P0001', detail = 'correction_invalide';
  end if;
  perform public.lignes_corrigees_ecrire(v_facture, p_ligne_id, v_champ, v_c.valeur, true);
  foreach v_autre in array v_autres loop
    insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
    values (v_facture, v_autre, v_champ, v_valeur, 'correction', v_motif, v_lot);
    perform public.lignes_corrigees_ecrire(v_facture, v_autre, v_champ, v_c.valeur, true);
  end loop;
  perform set_config('app.m16_porte', '', true);
  select * into v_a from public.avertissements_correction_ligne(v_facture, array[p_ligne_id] || v_autres);
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'lot_id', v_lot, 'ligne_id', p_ligne_id,
                            'facture_id', v_facture, 'champ', v_champ, 'valeur', v_c.valeur, 'valeur_lue', v_c.valeur_lue,
                            'lignes_touchees', 1 + cardinality(v_autres), 'autres_lignes_touchees', cardinality(v_autres), 'lignes_ignorees', v_ignorees,
                            'ligne_vide', (select d.ligne_vide from public.lignes_facture_detail d where d.id = p_ligne_id),
                            'autre_facture_id', v_a.autre_facture_id);
end $$;

-- revenir_valeur_lue : corps de 075, mot pour mot.
create or replace function public.revenir_valeur_lue(p_facture_id uuid, p_ligne_id uuid, p_champ text, p_lot_id uuid,
                                                     p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_c public.factures_corrections%rowtype; v_a record; v_x record; v_lignes uuid[] := '{}'::uuid[]; v_ignorees integer := 0;
begin
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;

  -- ---- Un lot, ou un champ d'une ligne
  if p_lot_id is not null or p_ligne_id is not null then
    if p_lot_id is null and not v_champ = any (public.liste_champs_ligne_facture()) then
      raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
    end if;
    perform 1 from public.factures_identite where id = p_facture_id for update;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if p_lot_id is null and public.ligne_verrouillee_etat(p_ligne_id) and not public.ligne_champ_permis_sous_verrou(p_ligne_id, v_champ) then
      raise exception 'Cette ligne est contestée, à négocier ou son prix vient d''être accepté : tant que c''est en cours, seuls sa désignation (si elle a un code ou un article) et son taux de TVA se corrigent'
        using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
    end if;
    perform set_config('app.m16_porte', '1', true);
    for v_x in
      select e.ligne_id, e.champ
        from public.v_lignes_corrections_en_vigueur e
       where e.facture_id = p_facture_id
         and ((p_lot_id is not null and e.lot_id = p_lot_id and (p_ligne_id is null or e.ligne_id = p_ligne_id))
              or (p_lot_id is null and e.ligne_id = p_ligne_id and e.champ = v_champ))
       order by e.ligne_id, e.champ
    loop
      -- Annulation d'un lot : une ligne verrouillée entre-temps, dont ce champ n'est pas permis, est laissée telle quelle (comptée dans lignes_ignorees).
      if p_lot_id is not null and public.ligne_verrouillee_etat(v_x.ligne_id) and not public.ligne_champ_permis_sous_verrou(v_x.ligne_id, v_x.champ) then
        v_ignorees := v_ignorees + 1;
        continue;
      end if;
      insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
      values (p_facture_id, v_x.ligne_id, v_x.champ, null, 'retour_lue', 'non_precise', p_lot_id)
      returning * into v_c;
      perform public.lignes_corrigees_ecrire(p_facture_id, v_x.ligne_id, v_x.champ, null, false);
      v_lignes := v_lignes || v_x.ligne_id;
    end loop;
    perform set_config('app.m16_porte', '', true);
    if cardinality(v_lignes) = 0 and v_ignorees > 0 then
      raise exception 'Les lignes de ce lot sont verrouillées (contestation ou négociation en cours)' using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
    end if;
    if cardinality(v_lignes) = 0 then
      raise exception 'Il n''y a pas de correction en vigueur à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
    end if;
    select * into v_a from public.avertissements_correction_ligne(p_facture_id, v_lignes);
    return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'lot_id', p_lot_id,
                              'ligne_id', case when p_lot_id is null then p_ligne_id end, 'champ', case when p_lot_id is null then v_champ else v_c.champ end,
                              'valeur', null, 'valeur_lue', case when p_lot_id is null then v_c.valeur_lue end,
                              'lignes_touchees', cardinality(v_lignes), 'lignes_ignorees', v_ignorees, 'autre_facture_id', v_a.autre_facture_id);
  end if;

  -- ---- Un champ d'en-tête (074, mot pour mot)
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

drop function if exists public.rattacher_ligne_facture_validee(uuid, uuid, text, uuid);
drop function if exists public.corriger_ligne_sans_rouvrir();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
