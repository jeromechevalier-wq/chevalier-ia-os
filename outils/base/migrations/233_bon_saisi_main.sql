-- 233 : LE BON DE LIVRAISON SAISI À LA MAIN (« + Nouveau › Bon de livraison », 27/12/2026). PLAN : PAS ENCORE INSTALLÉE.
-- Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction, comptages avant et après identiques.
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune ligne n'est lue en écriture ; aucune vue n'est redéfinie.
--
-- Un bon saisi à la main COMPTE COMME UN BON REÇU : il vit dans achats_bl_recus (sans fichier) et sa saisie dans achats_bl_lectures (personne, « saisie »). Les vues de 139, 157, 179
-- et 206 le voient donc comme un autre : proposé à la facture du même fournisseur qui cite son numéro, JAMAIS lié sans le geste d'une personne (valider_lien_bl).
--
-- Ce que fait ce fichier :
--   1. achats_bl_recus accepte UNE origine de plus : source_nom « depot:main », origine_module « achats », source_ref = son identifiant, AUCUN fichier ni bordereau d'origine.
--      Trois contrôles de colonne (source_nom, source_ref, origine_module) sont remplacés par UN contrôle de table qui dit les deux formes ; un bon du Courrier garde ses règles, mot pour mot.
--      Trois colonnes ne sont plus obligatoires (origine_courriel_id, origine_piece_id, fichier_path) : le contrôle de table les exige pour un bon du Courrier.
--   2. achats_bl_saisies_main (AJOUT SEUL) : ce que la saisie donne en plus de la lecture (fournisseur choisi, agence, chantier, montants). Une ligne par bon.
--   3. saisir_bon_main(fournisseur, numéro, date, agence, chantier, HT, TTC) : une PERSONNE (écran ou assistant), jamais n8n ni un robot (bl_exiger_personne, 157). Tous les refus avant
--      la première écriture. Doublon (même numéro comparé, même fournisseur, bon visible) : enregistré, avec l'avertissement « doublon_probable ».
--      Réponse : { ok, bl_recu_id, avertissements }.
--   4. « Remettre la lecture de l'IA » (corriger_numero_bl, 157) est refusé sur un bon saisi à la main (rien_a_remettre) : il n'a pas de lecture de l'IA, il perdrait son numéro.
--      Par un déclencheur de plus sur achats_bl_lectures : aucune fonction de 157 n'est redéfinie.
--   La lecture automatique ne prend jamais ce bon : elle ne lit que les bons SANS aucune lecture (functions/src/base/lecture-bl.js).
--
-- Refus (P0001, code dans « detail ») : voie_refusee, personne_obligatoire (157) ; fournisseur_introuvable, numero_invalide, date_obligatoire, date_invalide, montant_invalide,
-- montant_ht_invalide, montant_ht_superieur_ttc, chantier_introuvable, chantier_termine, chantier_suspendu, chantier_archive, agence_introuvable, agence_autre_fournisseur, agence_inactive.
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 057, 139, 157, 179 et 206. Rejouable. APRÈS UN REJEU DE 007 (droits) : REJOUER 233. Un rejeu de 057 ne remet pas les anciens contrôles.
-- Retour arrière : scripts/233-revenir.sql (la saisie est fermée ; les bons saisis RESTENT, visibles et rapprochables ; les contrôles élargis restent, ils les portent).
-- Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 233_bon_saisi_main.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.achats_bl_recus') is null or to_regclass('public.achats_bl_lectures') is null or to_regprocedure('public.bl_exiger_personne()') is null
     or to_regprocedure('public.cle_bl_comparee(text)') is null or to_regclass('public.v_achats_supprimes') is null then
    raise exception '233 demande les migrations 057 (bons reçus), 139 (lecture des BL), 157 (liens des BL), 179 (numéro comparé) et 206 (supprimer avec trace)';
  end if;
end $$;

-- Verrou du journal pris d'abord, comme 139, 157 et 180.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. achats_bl_recus : une origine de plus (aucune ligne touchée)
alter table public.achats_bl_recus alter column origine_courriel_id drop not null;
alter table public.achats_bl_recus alter column origine_piece_id drop not null;
alter table public.achats_bl_recus alter column fichier_path drop not null;
do $$ begin
  -- Le contrôle neuf d'abord (il valide les lignes en place : toutes sont du Courrier), puis les trois anciens contrôles de colonne, qu'il reprend.
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_recus'::regclass and conname = 'achats_bl_recus_origine_forme') then
    alter table public.achats_bl_recus add constraint achats_bl_recus_origine_forme check (
      (source_nom = 'courriel:courrier' and origine_module = 'courrier'
        and source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and origine_courriel_id is not null and origine_piece_id is not null and fichier_path is not null)
      or (source_nom = 'depot:main' and origine_module = 'achats' and source_ref = id::text
        and origine_courriel_id is null and origine_piece_id is null and fichier_path is null and nom_fichier is null and type_mime is null));
  end if;
end $$;
alter table public.achats_bl_recus drop constraint if exists achats_bl_recus_source_nom_check;
alter table public.achats_bl_recus drop constraint if exists achats_bl_recus_source_ref_check;
alter table public.achats_bl_recus drop constraint if exists achats_bl_recus_origine_module_check;
-- La liste fermée des sources reste portée par la colonne elle-même (règle 25 du surveillant) : les deux seules origines d'un bon.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_recus'::regclass and conname = 'achats_bl_recus_source_nom_origines') then
    alter table public.achats_bl_recus add constraint achats_bl_recus_source_nom_origines
      check (source_nom = any (array['courriel:courrier', 'depot:main']) and public.est_source_nom_valide(source_nom));
  end if;
end $$;
do $$ begin
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.achats_bl_recus'::regclass and c.contype = 'c' and c.conname not in ('achats_bl_recus_origine_forme', 'achats_bl_recus_source_nom_origines')
               and pg_get_constraintdef(c.oid) ~ '(source_nom = ''courriel:courrier''|origine_module = ''courrier'')') then
    raise exception '233 : un ancien contrôle de achats_bl_recus refuse encore un bon saisi à la main (nom inattendu) : rien n''est installé';
  end if;
end $$;
comment on column public.achats_bl_recus.fichier_path is 'Le fichier du bon, relatif au dossier des factures. Vide pour un bon saisi à la main (source « depot:main »).';

-- ------------------------------------------------------------------ 2. Ce que la saisie donne en plus (AJOUT SEUL)
create table if not exists public.achats_bl_saisies_main (
  id uuid primary key default gen_random_uuid(),
  bl_recu_id uuid not null,                                                       -- le bon saisi
  fournisseur_id uuid not null,                                                   -- la fiche choisie (le nom et le SIREN du jour sont dans achats_bl_lectures)
  etablissement_id uuid,                                                          -- l'agence (donnée, ou la seule active du fournisseur)
  chantier_id uuid,                                                               -- facultatif : une information, jamais une affectation
  montant_ht numeric(12,2) check (montant_ht is null or (montant_ht >= 0 and montant_ht < 10000000000)),
  montant_ttc numeric(12,2) check (montant_ttc is null or (montant_ttc > 0 and montant_ttc < 10000000000)),
  constraint achats_bl_saisies_main_ht_ttc check (montant_ht is null or montant_ttc is null or montant_ht <= montant_ttc)
);
select public.poser_socle('achats_bl_saisies_main');
create unique index if not exists achats_bl_saisies_main_un on public.achats_bl_saisies_main (espace_id, bl_recu_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_saisies_main'::regclass and conname = 'achats_bl_saisies_main_bl_fk') then
    alter table public.achats_bl_saisies_main add constraint achats_bl_saisies_main_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_saisies_main'::regclass and conname = 'achats_bl_saisies_main_fournisseur_fk') then
    alter table public.achats_bl_saisies_main add constraint achats_bl_saisies_main_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_saisies_main'::regclass and conname = 'achats_bl_saisies_main_agence_fk') then
    alter table public.achats_bl_saisies_main add constraint achats_bl_saisies_main_agence_fk foreign key (espace_id, etablissement_id) references public.etablissements_fournisseur (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_saisies_main'::regclass and conname = 'achats_bl_saisies_main_chantier_fk') then
    alter table public.achats_bl_saisies_main add constraint achats_bl_saisies_main_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_saisies_main_ajout_seul on public.achats_bl_saisies_main;
create trigger achats_bl_saisies_main_ajout_seul before update on public.achats_bl_saisies_main for each row execute function public.ajout_seul();

-- Les gardes : la table des saisies ne s'écrit que par saisir_bon_main ; un bon « depot:main » aussi ; pas de « remise » sur un bon saisi.
create or replace function public.achats_bl_saisies_main_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'achats_bl_lectures' then
    if to_jsonb(new) ->> 'geste' = 'remise' then   -- seulement une remise (une personne, par la porte) : la lecture automatique ne lit pas achats_bl_recus ici
      if exists (select 1 from public.achats_bl_recus b where b.id = (to_jsonb(new) ->> 'bl_recu_id')::uuid and b.source_nom = 'depot:main') then
        raise exception 'Ce bon de livraison a été saisi à la main : il n''a pas de lecture à remettre' using errcode = 'P0001', detail = 'rien_a_remettre';
      end if;
    end if;
    return new;
  end if;
  if tg_table_name = 'achats_bl_recus' and to_jsonb(new) ->> 'source_nom' is distinct from 'depot:main' then
    return new;   -- un bon du Courrier : ses règles d'avant
  end if;
  if coalesce(current_setting('app.bon_main_par_fonction', true), '') <> 'oui' then
    raise exception 'Un bon de livraison se saisit à la main par sa fenêtre' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_saisies_main_garde on public.achats_bl_saisies_main;
create trigger achats_bl_saisies_main_garde before insert on public.achats_bl_saisies_main for each row execute function public.achats_bl_saisies_main_garde();
drop trigger if exists achats_bl_recus_saisie_main_garde on public.achats_bl_recus;
create trigger achats_bl_recus_saisie_main_garde before insert on public.achats_bl_recus for each row execute function public.achats_bl_saisies_main_garde();
drop trigger if exists achats_bl_lectures_saisie_main_garde on public.achats_bl_lectures;
create trigger achats_bl_lectures_saisie_main_garde before insert on public.achats_bl_lectures for each row execute function public.achats_bl_saisies_main_garde();

-- ------------------------------------------------------------------ 3. La saisie (droits de l'appelant ; rôle porte seulement)
create or replace function public.saisir_bon_main(p_fournisseur_id uuid, p_numero text, p_date_bon date, p_etablissement_id uuid default null, p_chantier_id uuid default null,
                                                  p_montant_ht numeric default null, p_montant_ttc numeric default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_nom text; v_siren text; v_numero text := nullif(btrim(regexp_replace(coalesce(p_numero, ''), '\s+', ' ', 'g')), '');
  v_ch_statut public.statut_chantier; v_ch_archive boolean;
  v_ag_id uuid; v_ag_four uuid; v_ag_actif boolean; v_ag_fusion uuid; v_agences uuid[];
  v_id uuid := gen_random_uuid(); v_av text[] := array[]::text[];
begin
  perform public.bl_exiger_personne();
  -- Le fournisseur : de cet espace (la sécurité par ligne cache les autres) et pas archivé.
  select f.nom, f.siren into v_nom, v_siren from public.fournisseurs f where f.id = p_fournisseur_id and f.archive_le is null;
  if not found then
    raise exception 'Fournisseur introuvable ou archivé' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_numero is null or public.cle_bl(v_numero) is null or char_length(v_numero) > 80 or v_numero ~ '[\x00-\x1f\x7f]' then
    raise exception 'Ce numéro de bon de livraison n''est pas valide' using errcode = 'P0001', detail = 'numero_invalide';
  end if;
  if p_date_bon is null then
    raise exception 'La date du bon est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
  end if;
  -- La même borne que la facture saisie à la main (121).
  if not isfinite(p_date_bon) or extract(year from p_date_bon) < 2000 or p_date_bon > current_date + 400 then
    raise exception 'Cette date ne paraît pas juste' using errcode = 'P0001', detail = 'date_invalide';
  end if;
  if p_montant_ttc is not null and (p_montant_ttc <= 0 or p_montant_ttc >= 10000000000 or p_montant_ttc <> round(p_montant_ttc, 2)) then
    raise exception 'Le montant doit être supérieur à zéro, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_invalide';
  end if;
  if p_montant_ht is not null and (p_montant_ht < 0 or p_montant_ht >= 10000000000 or p_montant_ht <> round(p_montant_ht, 2)) then
    raise exception 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_ht_invalide';
  end if;
  if p_montant_ht is not null and p_montant_ttc is not null and p_montant_ht > p_montant_ttc then
    raise exception 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises' using errcode = 'P0001', detail = 'montant_ht_superieur_ttc';
  end if;
  if p_chantier_id is not null then
    -- Les mêmes vérifications et les mêmes codes que la facture saisie à la main (189).
    select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = p_chantier_id for share;
    if not found then
      raise exception 'Saisie refusée : ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch_statut = 'termine' then
      raise exception 'Saisie refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
    elsif v_ch_statut = 'suspendu' then
      raise exception 'Saisie refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    if v_ch_archive then
      raise exception 'Saisie refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
  end if;
  if p_etablissement_id is not null then
    -- L'agence donnée : fusionnée, sa cible ; de CE fournisseur ; active (règle de 189).
    select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
      from public.etablissements_fournisseur e where e.id = p_etablissement_id for share;
    if found and v_ag_fusion is not null then
      select e.id, e.fournisseur_id, e.actif into v_ag_id, v_ag_four, v_ag_actif from public.etablissements_fournisseur e where e.id = v_ag_fusion for share;
    end if;
    if not found then
      raise exception 'Saisie refusée : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
    end if;
    if v_ag_four is distinct from p_fournisseur_id then
      raise exception 'Saisie refusée : cette agence est celle d''un autre fournisseur' using errcode = 'P0001', detail = 'agence_autre_fournisseur';
    end if;
    if v_ag_actif is not true then
      raise exception 'Saisie refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
  else
    -- Pas d'agence donnée : l'agence active UNIQUE du fournisseur ; aucune ou plusieurs : le bon reste sans agence.
    v_agences := array(select e.id from public.etablissements_fournisseur e
                        where e.fournisseur_id = p_fournisseur_id and e.actif and e.fusionne_dans is null order by e.id limit 2);
    if cardinality(v_agences) = 1 then v_ag_id := v_agences[1]; end if;
  end if;

  -- Deux saisies du même numéro chez le même fournisseur, en même temps : l'une après l'autre (la seconde voit la première et le dit).
  perform pg_advisory_xact_lock(hashtextextended('bon_main|' || public.espace_obligatoire() || '|' || p_fournisseur_id::text || '|' || public.cle_bl_comparee(v_numero), 0));
  -- Doublon : un bon VISIBLE (scanné ou saisi) de même numéro comparé (179) et de même fournisseur (la règle de 157, sans la date). Averti, jamais refusé.
  if exists (select 1 from public.v_bl_recus r
              where r.cle is not null and public.cle_bl_comparee(r.numero) = public.cle_bl_comparee(v_numero)
                and public.bl_obstacle(v_siren, v_nom, null, r.siren, r.fournisseur, null) is null) then
    v_av := array_append(v_av, 'doublon_probable');
  end if;

  begin
    perform set_config('app.bon_main_par_fonction', 'oui', true);
    perform set_config('app.bl_par_fonction', 'oui', true);
    insert into public.achats_bl_recus (id, source_nom, source_ref, origine_module, recu_le) values (v_id, 'depot:main', v_id::text, 'achats', now());
    insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat)
    values (v_id, 'personne', 'saisie', v_numero, left(v_nom, 160), v_siren, p_date_bon, 'lu');
    insert into public.achats_bl_saisies_main (bl_recu_id, fournisseur_id, etablissement_id, chantier_id, montant_ht, montant_ttc)
    values (v_id, p_fournisseur_id, v_ag_id, p_chantier_id, p_montant_ht, p_montant_ttc);
    perform set_config('app.bl_par_fonction', '', true);
    perform set_config('app.bon_main_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_par_fonction', '', true);
    perform set_config('app.bon_main_par_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('ok', true, 'bl_recu_id', v_id, 'avertissements', to_jsonb(v_av));
end $$;
comment on function public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric) is
  'Un bon de livraison saisi à la main (sans fichier) : il compte comme un bon reçu, proposé à la facture qui cite son numéro, jamais lié sans le geste d''une personne.';

-- ------------------------------------------------------------------ 4. Registre, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_saisies_main', 'source', null, null, false,
   'Ce qu''une personne a donné en saisissant un bon de livraison à la main, en plus de son numéro et de sa date : le fournisseur choisi, l''agence, le chantier et les montants. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; une seule ligne par bon (index).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
update public.registre_tables
   set explication = 'Les bons de livraison reçus : ceux venus du Courrier (le fichier, son nom, sa date de réception et le bordereau d''origine, identifiants seulement) et ceux saisis à la main (sans fichier). Pas d''expéditeur. Ajout seul.',
       raison_sans_cle_metier = 'Ajout seul : aucune ligne ne se modifie ; unique par espace et origine (e-mail et pièce, ou l''identifiant du bon saisi).'
 where nom_table = 'achats_bl_recus';
select public.poser_listes_socle('achats_bl_saisies_main');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_saisies_main');
select public.poser_id_fige('achats_bl_saisies_main');
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (qui archive ces lignes) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_saisies_main' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_saisies_main' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un bon de livraison se saisit à la main par « + Nouveau », pas dans un tableau de données.'
 where objet = 'achats_bl_saisies_main';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Ce qui a été saisi ne change pas ici : le numéro se corrige sur le bon, le bon se supprime.'
 where objet = 'achats_bl_saisies_main' and champ in ('bl_recu_id', 'fournisseur_id', 'etablissement_id', 'chantier_id', 'montant_ht', 'montant_ttc');
select public.structure_fin();

-- ------------------------------------------------------------------ 5. DROITS (tout est retiré puis donné un par un)
revoke all on public.achats_bl_saisies_main from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.achats_bl_saisies_main to porte;
grant insert (bl_recu_id, fournisseur_id, etablissement_id, chantier_id, montant_ht, montant_ttc) on public.achats_bl_saisies_main to porte;   -- la garde refuse tout ajout hors de la fonction
revoke all on function public.achats_bl_saisies_main_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
