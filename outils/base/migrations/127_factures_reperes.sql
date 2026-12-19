-- 127 : les REPÈRES de la lecture des factures d'achat (PR 12c-1, 19/12/2026 : où est écrit, sur le PDF d'une facture, chaque ligne lue, le numéro de BL de chaque bon et la ligne où le chantier est identifié).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 004 (factures_identite, factures_scans, lignes_facture_lues), 058 (rôle robot_lecture) et le socle. Elle ne dépend ni de 125 ni de 126 ni de 122 / 123.
-- Aucune ligne existante n'est touchée : création d'une table, d'une liste fermée, de fonctions, de lignes de registre et de mode d'emploi.
-- Le code marche SANS elle (il demande à la base si la table existe avant d'écrire : table absente = aucun repère, aucune erreur) : pas d'ordre entre l'installation et la mise en ligne du code.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Ce que fait ce fichier : UNE table, `factures_reperes` (une table PAR MODULE, décision du propriétaire du 18/12/2026 : ni table commune, ni colonne « source »), et UNE fonction d'écriture, `factures_noter_reperes`.
-- Une ligne = UN cadre sur une page du PDF d'une facture : page, x, y, largeur, hauteur en FRACTIONS de la page (origine en haut à gauche, rotation déjà appliquée), et ce qu'il entoure (une ligne de la facture,
-- le numéro d'un bon de livraison, la ligne où le chantier est identifié). Les repères sont NOTÉS À LA LECTURE du PDF (dans la transaction qui écrit les lignes) : le clic n'ouvre plus le fichier.
-- AUCUN texte du PDF, aucun montant, aucun numéro de BL, aucune référence : seulement des positions et des identifiants.
-- CLÉ = LA LIGNE LUE (relecture Fable du brief, 19/12/2026) : un repère vaut seulement tant que SA ligne lue est active ; des lignes remplacées ont de nouveaux identifiants, les anciens repères ne
-- correspondent plus à aucune ligne affichée. Aucune colonne n'est ajoutée à une table existante.
-- UN SEUL cadre actif par ligne et par nature (index unique partiel). Jamais de suppression : un repère remplacé est ARCHIVÉ (archive_le, archive_par) ; c'est la seule modification permise (droit par colonnes + déclencheur).
-- Journal automatique GARDÉ (il ne contient que des positions et des identifiants : prouvé par le test 127).
--
-- QUI ÉCRIT (la règle « écran seulement » de la 12b ne suffit pas ici : le robot de lecture écrit aussi) : la table n'a QUE la règle d'espace du socle (les tests 01 et 51 ne tolèrent une seconde règle que
-- sur previsionnel_%). L'écriture est gardée par les DROITS et par un DÉCLENCHEUR (`factures_reperes_garde`) : seuls `robot_lecture` (voie `robot:lecture`, la lecture des factures) et `porte`
-- (voie `ecran`, le rattrapage) peuvent écrire. n8n (rôle `robot_reflets`), `indicateurs`, `robot_courrier` n'ont aucun droit sur la table ; les assistants, la routine, la copie, les règles et le tri
-- automatique du Courrier (rôle `porte`, autre voie) sont refusés en écriture par le déclencheur.
-- PIÈGE DU REJEU : tout rejeu de 007 redonne des droits à `robot_reflets` et à `porte` : APRÈS TOUT REJEU DE 007, REJOUER 127.
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. Rejouable (create … if not exists, create or replace, règles et déclencheurs « drop … if exists » puis création, droits recalculés).
-- Retour arrière : scripts/127-revenir.sql (joué par le test 127). Mesure de volume : scripts/127-volume.sql (lecture seule). Rattrapage des factures déjà lues : scripts/127-rattrapage-reperes-factures.mjs.
-- Prouvée par le test 127_factures_reperes.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures_scans') is null or to_regclass('public.lignes_facture_lues') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '127 demande les migrations 004 (factures_identite, factures_scans, lignes_facture_lues) et 058 (rôle robot_lecture)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée : ce que le cadre entoure
create or replace function public.liste_factures_natures_reperes() returns text[] language sql immutable parallel safe as $$ select array['bl', 'chantier', 'ligne']::text[] $$;

-- ------------------------------------------------------------------ 2. La table
create table if not exists public.factures_reperes (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null,                                            -- la facture (lien plus bas, avec espace_id)
  ligne_id uuid not null,                                              -- ligne : la ligne lue entourée ; bl et chantier : la ligne lue qui est la première ligne du bon
  scan_id uuid,                                                        -- trace seulement : recopié par la fonction depuis la ligne lue
  nature text not null,                                                -- bl, chantier, ligne
  page integer not null check (page between 1 and 10000),             -- à partir de 1
  x numeric(7,6) not null check (x between 0 and 1),
  y numeric(7,6) not null check (y between 0 and 1),
  largeur numeric(7,6) not null check (largeur between 0 and 1),
  hauteur numeric(7,6) not null check (hauteur between 0 and 1),
  constraint factures_reperes_dans_la_page check (x + largeur <= 1 and y + hauteur <= 1)
);
select public.poser_socle('factures_reperes', true, true);

-- UN SEUL cadre actif par ligne lue et par nature.
create unique index if not exists factures_reperes_un on public.factures_reperes (espace_id, ligne_id, nature) where archive_le is null;
-- Lecture d'une facture : tous ses repères actifs.
create index if not exists factures_reperes_facture on public.factures_reperes (espace_id, facture_id) where archive_le is null;

-- Les liens (toujours avec espace_id : un lien ne peut viser une ligne d'un autre espace).
do $$
declare
  v_liens text[][] := array[['facture_id', 'factures_identite'], ['ligne_id', 'lignes_facture_lues'], ['scan_id', 'factures_scans']];
  i integer;
begin
  for i in 1 .. array_length(v_liens, 1) loop
    if not exists (select 1 from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_' || v_liens[i][1] || '_fk') then
      execute format('alter table public.factures_reperes add constraint %I foreign key (espace_id, %I) references public.%I (espace_id, id)',
                     'factures_reperes_' || v_liens[i][1] || '_fk', v_liens[i][1], v_liens[i][2]);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Le déclencheur d'écriture : QUI (voie), puis « archivage seul »
create or replace function public.factures_reperes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not ((current_user = 'robot_lecture' and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture')
       or (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')) then
    raise exception 'Repères de factures : écriture réservée à la lecture des factures et à l''écran' using errcode = 'P0001', detail = 'reperes_voie_refusee';
  end if;
  if tg_op = 'INSERT' then
    -- Le repère entoure une ligne de CETTE facture, et le scan est celui de la ligne (jamais un autre).
    if not exists (select 1 from public.lignes_facture_lues l where l.id = new.ligne_id and l.facture_id = new.facture_id and l.scan_id is not distinct from new.scan_id) then
      raise exception 'Ce repère n''entoure pas une ligne de cette facture' using errcode = 'P0001', detail = 'reperes_ligne_incoherente';
    end if;
    return new;
  end if;
  -- Seul l'archivage se modifie : toute autre colonne est refusée, et un repère archivé ne se désarchive pas.
  if (to_jsonb(new) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par']) is distinct from (to_jsonb(old) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par']) then
    raise exception 'Un repère ne se modifie pas : il s''archive' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  if old.archive_le is not null and new.archive_le is distinct from old.archive_le then
    raise exception 'Un repère archivé ne se désarchive pas et ne se réarchive pas' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  return new;
end $$;
drop trigger if exists factures_reperes_garde on public.factures_reperes;
create trigger factures_reperes_garde before insert or update on public.factures_reperes for each row execute function public.factures_reperes_garde();

-- ------------------------------------------------------------------ 4. La fonction d'écriture : TOUTE la facture en un seul appel
-- p_reperes : tableau de { nature, position, page, x, y, largeur, hauteur } (5000 au plus). La fonction cherche elle-même la ligne lue ACTIVE de la facture à cette position (le serveur n'envoie jamais
-- d'identifiant de ligne ni de scan) ; aucune ligne active à cette position : tout l'appel est refusé. Un repère actif IDENTIQUE n'est pas réécrit ; un repère DIFFÉRENT pour la même ligne et la même
-- nature archive l'ancien puis s'insère. p_remplacer : archive d'abord TOUS les repères actifs de la facture. À chaque appel, les repères actifs dont la ligne n'est plus active (lignes remplacées) sont
-- aussi archivés. Rend { ok, notes, archives }. Deux lectures qui se chevauchent : le verrou de transaction les met l'une derrière l'autre (l'index unique est le filet).
create or replace function public.factures_noter_reperes(p_facture uuid, p_reperes jsonb, p_remplacer boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_notes integer := 0; v_archives integer := 0; v_n integer; v_r jsonb; v_nature text; v_position integer; v_page integer; v_x numeric; v_y numeric; v_l numeric; v_h numeric;
  v_ligne uuid; v_scan uuid; v_actif public.factures_reperes%rowtype;
begin
  if not ((current_user = 'robot_lecture' and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture')
       or (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')) then
    raise exception 'Repères de factures : écriture réservée à la lecture des factures et à l''écran' using errcode = 'P0001', detail = 'reperes_voie_refusee';
  end if;
  if p_reperes is null or jsonb_typeof(p_reperes) <> 'array' or jsonb_array_length(p_reperes) > 5000 then
    raise exception 'Repères invalides' using errcode = 'P0001', detail = 'reperes_invalides';
  end if;
  if not exists (select 1 from public.factures_identite where id = p_facture) then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('factures_reperes:' || p_facture::text, 0));
  if p_remplacer then
    update public.factures_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where facture_id = p_facture and archive_le is null;
    get diagnostics v_archives = row_count;
  else
    -- Des lignes remplacées : leurs repères ne correspondent plus à rien.
    update public.factures_reperes r set archive_le = now(), archive_par = public.utilisateur_courant()
     where r.facture_id = p_facture and r.archive_le is null
       and not exists (select 1 from public.lignes_facture_lues l where l.id = r.ligne_id and l.archive_le is null);
    get diagnostics v_archives = row_count;
  end if;
  for v_r in select * from jsonb_array_elements(p_reperes) loop
    if jsonb_typeof(v_r) <> 'object' or jsonb_typeof(v_r -> 'position') is distinct from 'number' or jsonb_typeof(v_r -> 'page') is distinct from 'number'
       or jsonb_typeof(v_r -> 'x') is distinct from 'number' or jsonb_typeof(v_r -> 'y') is distinct from 'number'
       or jsonb_typeof(v_r -> 'largeur') is distinct from 'number' or jsonb_typeof(v_r -> 'hauteur') is distinct from 'number' then
      raise exception 'Repère invalide' using errcode = 'P0001', detail = 'reperes_invalides';
    end if;
    v_nature := v_r ->> 'nature';
    if v_nature is null or not (v_nature = any (public.liste_factures_natures_reperes())) then
      raise exception 'Nature de repère inconnue' using errcode = 'P0001', detail = 'reperes_invalides';
    end if;
    v_position := (v_r ->> 'position')::numeric::integer; v_page := (v_r ->> 'page')::numeric::integer;
    v_x := (v_r ->> 'x')::numeric; v_y := (v_r ->> 'y')::numeric; v_l := (v_r ->> 'largeur')::numeric; v_h := (v_r ->> 'hauteur')::numeric;
    select l.id, l.scan_id into v_ligne, v_scan from public.lignes_facture_lues l where l.facture_id = p_facture and l.archive_le is null and l."position" = v_position;
    if not found then
      raise exception 'Aucune ligne active à cette position' using errcode = 'P0001', detail = 'reperes_invalides';
    end if;
    select * into v_actif from public.factures_reperes where ligne_id = v_ligne and nature = v_nature and archive_le is null;
    if found then
      if v_actif.page = v_page and v_actif.x = v_x and v_actif.y = v_y and v_actif.largeur = v_l and v_actif.hauteur = v_h then continue; end if;   -- identique : rien d'écrit
      update public.factures_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_actif.id;
      v_archives := v_archives + 1;
    end if;
    insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur) values (p_facture, v_ligne, v_scan, v_nature, v_page, v_x, v_y, v_l, v_h);
    v_notes := v_notes + 1;
  end loop;
  return jsonb_build_object('ok', true, 'notes', v_notes, 'archives', v_archives);
end $$;

-- ------------------------------------------------------------------ 5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_reperes', 'source', null, null, false,
   'Où est écrit, sur le PDF d''une facture d''achat, chaque ligne lue, le numéro de chaque bon de livraison et la ligne où le chantier est identifié : page et cadre en fractions de la page. Notés à la lecture de la facture, lus au clic sur une ligne. Archivés, jamais supprimés.',
   'Pas de clé métier verrouillée : un seul cadre actif par ligne lue et par nature (index) ; un repère remplacé est archivé.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;

select public.poser_contrainte_liste('factures_reperes', 'factures_reperes_nature_liste', 'nature = any (public.liste_factures_natures_reperes())');
select public.poser_listes_socle('factures_reperes');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_reperes');
select public.poser_id_fige('factures_reperes');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013).
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (127-revenir.sql archive ces lignes, il ne les supprime jamais) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'factures_reperes' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'factures_reperes' and archive_le is not null;
-- Un repère ne se modifie jamais en direct (seul l'archivage est permis, par la fonction) : toutes les colonnes sont fermées, sauf les deux de l'archivage.
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Un repère ne change jamais : si le PDF est relu autrement, l''ancien repère est archivé et un nouveau est rangé.'
 where objet = 'factures_reperes' and champ in ('facture_id', 'ligne_id', 'scan_id', 'nature', 'page', 'x', 'y', 'largeur', 'hauteur');
select public.structure_fin();

-- ------------------------------------------------------------------ 6. DROITS
-- Tout est retiré à tout le monde (porte et robot_lecture compris), puis seulement lire, ajouter et archiver (deux colonnes) à porte et à robot_lecture
-- (le select est nécessaire : la fonction relit le repère actif et archive avec une condition). Aucun delete, jamais. Rien pour robot_reflets (n8n), indicateurs, robot_courrier.
revoke all on public.factures_reperes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.factures_reperes to porte, robot_lecture;
grant update (archive_le, archive_par) on public.factures_reperes to porte, robot_lecture;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_noter_reperes', 'factures_reperes_garde', 'liste_factures_natures_reperes') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname = 'liste_factures_natures_reperes' then
      -- appelée par la contrainte à chaque insertion : celui qui écrit doit pouvoir l'exécuter (robot_reflets la reçoit aussi, comme les autres listes)
      execute format('grant execute on function %s to porte, robot_reflets, robot_lecture', f.sig);
    elsif f.proname = 'factures_noter_reperes' then
      execute format('grant execute on function %s to porte, robot_lecture', f.sig);   -- le déclencheur n'a besoin d'aucun droit d'exécution
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
