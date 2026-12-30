-- 252 : UNE « NOTE » LIBRE PAR LIGNE DE LA TRÉSORERIE (ex. « Situation de chantier n° 5 »), 300 caractères au plus, partagée par les échéances de la ligne.
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu.
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une colonne vide en plus, aucune ligne réécrite. La facture des Achats n'est jamais touchée. La vue tresorerie_v_echeances ne change pas
-- (le serveur lit la note à part, et marche sans ce fichier : note vide à la lecture, refus clair à l'écriture).
--
-- Ce que fait ce fichier :
--   1. Colonne tresorerie_lignes.note (texte, vide permis) et sa règle : sans espaces autour, jamais vide, 300 caractères au plus.
--   2. tresorerie_corriger_ligne (corps de 082) accepte « note » (ligne saisie ou des Achats, payée ou non) ; l'historique garde l'ancienne et la nouvelle.
--   3. tresorerie_defaire (corps de 199) : défaire une correction rend l'ancienne note ; une correction d'avant ce fichier ne l'efface pas.
--   Les ajouts sont entre « 252 : début » et « 252 : fin ». Aucune signature ne change. Refus ajouté (P0001, « detail ») : note_trop_longue.
-- Limite : « C'est la même (relier) » et « Reporter le paiement ici » ne recopient pas la note de la ligne retirée (elle reste sur cette ligne, dans « Lignes retirées »).
-- Prérequis : 082, 122, 199. REJEU : rejouable. APRÈS un rejeu de 007, 082, 083 ou 199 : rejouer 252.
-- Retour arrière : scripts/252-revenir.sql (rend les deux fonctions d'avant ; garde la colonne et les notes). Prouvée par tests/252_tresorerie_note.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- ------------------------------------------------------------------ 0. Prérequis
do $$ begin
  if to_regprocedure('public.tresorerie_montant_du_jour(uuid)') is null or to_regprocedure('public.tresorerie_corriger_ligne(uuid,jsonb)') is null then
    raise exception '252 demande les migrations 082, 122 et 199 : installe-les d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La colonne
alter table public.tresorerie_lignes add column if not exists note text;
comment on column public.tresorerie_lignes.note is 'Une précision libre sur la ligne (300 caractères au plus). Elle reste dans la Trésorerie : la facture des Achats n''est pas touchée.';
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_note_forme;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_note_forme
  check (note is null or (note = btrim(note, E' \t\r\n') and note <> '' and char_length(note) <= 300));

-- ------------------------------------------------------------------ 2. « Corriger » (082) : la note en plus
create or replace function public.tresorerie_corriger_ligne(p_ligne_id uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype; v_inconnu text; v_av jsonb := '[]'::jsonb; v_avant jsonb; v_apres jsonb := '{}'::jsonb;
        v_ech jsonb; v_numero text; v_montant numeric; v_societe uuid; v_date date; v_moyen text;
-- 252 : début
        v_note text;
-- 252 : fin
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then perform public.tresorerie_refuser('champ_inconnu', 'Rien à corriger'); end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k
-- 252 : début (« note » en plus ; elle n'est PAS dans les champs réservés aux Achats)
   where k <> all (array['montant_ttc', 'date_piece', 'numero', 'societe_id', 'avoir', 'date_echeance', 'moyen', 'urgent', 'a_confirmer', 'note']) order by k limit 1;
-- 252 : fin
  if v_inconnu is not null then perform public.tresorerie_refuser('champ_inconnu', 'Ce champ ne se corrige pas ici : ' || v_inconnu); end if;
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_l.facture_id is not null and (p_champs ?| array['numero', 'date_piece', 'montant_ttc', 'societe_id', 'avoir']) then
    perform public.tresorerie_refuser('champ_achats', 'Ce champ se corrige dans Achats');
  end if;
  v_numero := case when p_champs ? 'numero' then nullif(btrim(coalesce(p_champs ->> 'numero', '')), '') else v_l.numero end;
  v_montant := case when p_champs ? 'montant_ttc' then (p_champs ->> 'montant_ttc')::numeric else v_l.montant_ttc end;
  v_societe := case when p_champs ? 'societe_id' then (p_champs ->> 'societe_id')::uuid else v_l.societe_id end;
  v_moyen := case when p_champs ? 'moyen' then p_champs ->> 'moyen' else null end;
  v_date := case when p_champs ? 'date_echeance' then (p_champs ->> 'date_echeance')::date else null end;
  if p_champs ? 'date_echeance' and (select count(*) from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null) > 1 then
    perform public.tresorerie_refuser('plusieurs_parts', 'Cette ligne a plusieurs parts : change la date de chaque part');
  end if;
  if v_l.facture_id is null and (v_montant is null or v_montant < 0 or v_montant >= 10000000000) then perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif'); end if;
  if p_champs ? 'societe_id' and not exists (select 1 from public.tresorerie_societes s where s.id = v_societe and s.archive_le is null) then
    perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable');
  end if;
  if v_moyen is not null and v_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  if v_l.facture_id is null and v_numero is not null and p_champs ? 'numero'
     and exists (select 1 from public.tresorerie_lignes x where x.id <> p_ligne_id and x.societe_id = v_societe and x.numero = v_numero and x.archive_le is null) then
    v_av := public.tresorerie_avertir(v_av, 'doublon_probable', 'Une pièce de cette société porte déjà ce numéro');
  end if;
  if v_date is not null and v_date < public.tresorerie_aujourdhui() then v_av := public.tresorerie_avertir(v_av, 'date_passee', 'Cette date est déjà passée'); end if;
-- 252 : début
  v_note := case when p_champs ? 'note' then nullif(btrim(coalesce(p_champs ->> 'note', ''), E' \t\r\n'), '') else v_l.note end;
  if p_champs ? 'note' and char_length(v_note) > 300 then perform public.tresorerie_refuser('note_trop_longue', 'La note fait 300 caractères au plus'); end if;
-- 252 : fin
  -- L'avant complet (pour « Défaire ») : la ligne et les échéances non réglées touchées.
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'date_saisie', e.date_saisie, 'moyen', e.moyen) order by e.rang), '[]'::jsonb) into v_ech
    from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is null;
  v_avant := jsonb_build_object('ligne', jsonb_build_object('numero', v_l.numero, 'date_piece', v_l.date_piece, 'montant_ttc', v_l.montant_ttc, 'societe_id', v_l.societe_id,
                                                           'avoir', v_l.avoir, 'urgent', v_l.urgent, 'a_confirmer', v_l.a_confirmer), 'echeances', v_ech);
-- 252 : début (l'ancienne note n'est gardée que si la note est corrigée)
  if p_champs ? 'note' then v_avant := jsonb_set(v_avant, '{ligne,note}', coalesce(to_jsonb(v_l.note), 'null'::jsonb)); end if;
-- 252 : fin
  update public.tresorerie_lignes set
-- 252 : début
    note = v_note,
-- 252 : fin
    numero = v_numero,
    date_piece = case when p_champs ? 'date_piece' then (p_champs ->> 'date_piece')::date else date_piece end,
    montant_ttc = case when v_l.facture_id is null then round(v_montant, 2) else montant_ttc end,
    societe_id = v_societe,
    avoir = case when p_champs ? 'avoir' then (p_champs ->> 'avoir')::boolean else avoir end,
    urgent = case when p_champs ? 'urgent' then (p_champs ->> 'urgent')::boolean else urgent end,
    a_confirmer = case when p_champs ? 'a_confirmer' then (p_champs ->> 'a_confirmer')::boolean else a_confirmer end
   where id = p_ligne_id;
  if p_champs ? 'date_echeance' then
    update public.tresorerie_echeances set date_saisie = v_date where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  end if;
  if p_champs ? 'moyen' then
    update public.tresorerie_echeances set moyen = v_moyen where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  end if;
  v_apres := p_champs;
-- 252 : début
  if p_champs ? 'note' then v_apres := jsonb_set(v_apres, '{note}', coalesce(to_jsonb(v_note), 'null'::jsonb)); end if;
-- 252 : fin
  perform public.tresorerie_historiser('corriger', p_ligne_id, null, v_societe, null, null, v_avant, v_apres);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, v_av);
end $$;

-- ------------------------------------------------------------------ 3. « Défaire » (199) : la note suit
create or replace function public.tresorerie_defaire(p_historique_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_h public.tresorerie_historique%rowtype; v_a jsonb; v_e jsonb; v_hid uuid; v_apres jsonb;
-- 199 : début de la branche
        v_montant numeric; v_avoir boolean;
-- 199 : fin de la branche
begin
  select * into v_h from public.tresorerie_historique where id = p_historique_id;
  if not found or v_h.ligne_id is null or v_h.action <> all (array['changer_date', 'regler', 'remettre_a_payer', 'urgent', 'delegation', 'corriger', 'retirer', 'remettre']) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement ne peut pas être défait');
  end if;
  -- Verrou de la ligne AVANT les deux contrôles : deux « Défaire » du même changement ne passent pas tous les deux.
  perform 1 from public.tresorerie_lignes where id = v_h.ligne_id for update;
  if exists (select 1 from public.tresorerie_historique d where d.annule_id = v_h.id) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement est déjà défait');
  end if;
  if exists (select 1 from public.tresorerie_historique x
              where x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre and x.action not in ('defaire', 'date_lue', 'figer_montant') /* 199 */ and not exists (select 1 from public.tresorerie_historique d where d.annule_id = x.id)) then
    perform public.tresorerie_refuser('defaire_impossible', 'Seul le dernier changement de la ligne peut être défait');
  end if;
  v_a := v_h.avant;
  if v_h.action = 'changer_date' then
    update public.tresorerie_echeances set date_saisie = (v_a ->> 'date_saisie')::date where id = v_h.echeance_id;
  elsif v_h.action in ('regler', 'remettre_a_payer') then
  -- 199 : début de la branche
    if (v_a ->> 'regle_le') is null then
      -- (1) L'échéance redevient à payer : plus de montant payé.
      update public.tresorerie_echeances set regle_le = null, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen',
             montant_regle = null, avoir_regle = null
       where id = v_h.echeance_id;
    elsif exists (select 1 from public.tresorerie_echeances e where e.id = v_h.echeance_id and e.regle_le is not null) then
      -- (2) Elle reste payée (on défait une correction de date ou de moyen) : le montant payé n'est pas touché.
      update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen'
       where id = v_h.echeance_id;
    else
      -- (3) Elle redevient payée (on défait un « Remettre à payer ») : le montant d'avant, sinon celui du jour.
      v_montant := (v_a ->> 'montant_regle')::numeric; v_avoir := (v_a ->> 'avoir_regle')::boolean;
      if v_montant is null or v_avoir is null then
        select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(v_h.echeance_id) j;
      end if;
      update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen',
             montant_regle = v_montant, avoir_regle = case when v_montant is null then null else v_avoir end
       where id = v_h.echeance_id;
    end if;
  -- 199 : fin de la branche
  elsif v_h.action = 'urgent' then
    update public.tresorerie_lignes set urgent = (v_a ->> 'urgent')::boolean where id = v_h.ligne_id;
  elsif v_h.action = 'delegation' then
    update public.tresorerie_echeances set delegation = (v_a ->> 'delegation')::boolean, delegation_payee_le = (v_a ->> 'delegation_payee_le')::date where id = v_h.echeance_id;
  elsif v_h.action = 'corriger' then
    update public.tresorerie_lignes set
-- 252 : début (une vieille correction, sans « note » dans son « avant », ne l'efface pas)
           note = case when (v_a -> 'ligne') ? 'note' then v_a -> 'ligne' ->> 'note' else note end,
-- 252 : fin
           numero = v_a -> 'ligne' ->> 'numero', date_piece = (v_a -> 'ligne' ->> 'date_piece')::date,
           montant_ttc = (v_a -> 'ligne' ->> 'montant_ttc')::numeric, societe_id = (v_a -> 'ligne' ->> 'societe_id')::uuid, avoir = (v_a -> 'ligne' ->> 'avoir')::boolean,
           urgent = (v_a -> 'ligne' ->> 'urgent')::boolean, a_confirmer = (v_a -> 'ligne' ->> 'a_confirmer')::boolean
     where id = v_h.ligne_id;
    for v_e in select * from jsonb_array_elements(v_a -> 'echeances') loop
      update public.tresorerie_echeances set date_saisie = (v_e ->> 'date_saisie')::date, moyen = v_e ->> 'moyen' where id = (v_e ->> 'id')::uuid;
    end loop;
  elsif v_h.action = 'retirer' then
    -- Si la ligne était DÉJÀ retirée avant (par la routine, que la personne avait adoptée), « Défaire » rend l'état d'avant : toujours retirée (jamais visible par erreur).
    if coalesce((v_a ->> 'archive')::boolean, false) then
      update public.tresorerie_lignes set commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = coalesce((v_a ->> 'retrait_auto')::boolean, false),
             pont_fige = coalesce((v_a ->> 'pont_fige')::boolean, false) where id = v_h.ligne_id;
    else
      update public.tresorerie_lignes set archive_le = null, commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
    end if;
  elsif v_h.action = 'remettre' then
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
  end if;
  -- L'« après » de « Défaire » est l'état RELU de la ligne (jamais une copie de l'« avant » de l'action défaite).
  if v_h.action in ('retirer', 'remettre') then
    select jsonb_build_object('archive', l.archive_le is not null, 'commentaire_retrait', l.commentaire_retrait, 'retrait_auto', l.retrait_auto, 'pont_fige', l.pont_fige)
      into v_apres from public.tresorerie_lignes l where l.id = v_h.ligne_id;
  else
    v_apres := v_h.avant;
  end if;
  v_hid := public.tresorerie_historiser('defaire', v_h.ligne_id, v_h.echeance_id, v_h.societe_id, null, null, v_h.apres, v_apres, v_h.id);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_hid, '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 4. Droits (les fonctions reprises gardent le droit de porte ; public et les robots n'en ont jamais)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  foreach f in array array['public.tresorerie_corriger_ligne(uuid,jsonb)', 'public.tresorerie_defaire(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. Mode d'emploi (la colonne neuve passe à « non » comme toutes celles du module), puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet = 'tresorerie_lignes' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
