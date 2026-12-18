-- 125 : les REPÈRES du module Prévisionnel (PR 12b, 18/12/2026 : où est écrit, sur le PDF du bulletin ou de la balance, le chiffre lu ; le clic sur une case l'entoure sur le PDF).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Prévisionnel. Prérequis : 081 (garde plus bas). 125 ne dépend d'aucune autre : elle peut s'installer avant 120 à 123. Aucune ligne existante n'est touchée.
-- Le code marche SANS elle (il demande à la base si la table existe avant de l'écrire ou de la lire : table absente = aucun repère, aucune erreur) : pas d'ordre entre l'installation et la mise en ligne du code.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Ce que fait ce fichier : UNE table, `previsionnel_reperes` (une table PAR MODULE, décision du propriétaire du 18/12/2026 : ni table commune, ni colonne « source »), et UNE fonction, `previsionnel_noter_reperes`.
-- Une ligne = UN cadre sur une page d'un document : page, x, y, largeur, hauteur en FRACTIONS de la page (origine en haut à gauche, rotation déjà appliquée), et ce qu'il entoure (brut, charges, débit, crédit).
-- Les repères sont NOTÉS À LA LECTURE du PDF (dans la transaction du dépôt) : le clic n'ouvre plus le fichier, il lit seulement cette table.
-- Aucun texte du PDF, aucun montant : seulement des positions (et, pour une balance, le numéro de compte, déjà gardé par previsionnel_soldes). Les colonnes `page` et `position_page` de
-- previsionnel_valeurs_lues (081) restent vides et inutilisées.
-- UN SEUL cadre actif par chiffre (index unique partiel). Jamais de suppression : un repère remplacé est ARCHIVÉ (archive_le, archive_par) ; c'est la seule modification permise (droit par colonnes + déclencheur).
-- Même verrou que les onze autres tables du module (081, sections 3 et 7) : règle de sécurité restrictive « écran seulement » ; aucun accès pour n8n, les assistants, les robots, les indicateurs.
-- Pas de journal automatique (comme 081 : journal_modifications est lu par d'autres rôles).
-- PIÈGE DU REJEU : après tout rejeu de 007, REJOUER 125 (081 ne referme que ses douze tables : sans 125, `robot_reflets` garde un droit de lecture sur cette table et `porte` un `update` de table entière ;
-- la sécurité par ligne et le déclencheur tiennent, mais une défense manque). Un rejeu de 081 SEUL ne casse rien pour 125.
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. Rejouable (create … if not exists, create or replace, règles et déclencheurs « drop … if exists » puis création, droits recalculés).
-- Retour arrière : scripts/125-revenir.sql (joué par le test 125). Mesure de volume : scripts/125-volume.sql (lecture seule, base d'essai). Rattrapage des documents déjà lus : scripts/125-rattrapage-reperes.mjs.
-- Prouvée par le test 125_previsionnel_reperes.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.previsionnel_documents') is null or to_regclass('public.previsionnel_valeurs_lues') is null or to_regprocedure('public.previsionnel_voie_ecran()') is null then
    raise exception '125 demande la migration 081 (module Prévisionnel)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas), comme 081. Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée : ce que le cadre entoure
create or replace function public.liste_previsionnel_natures_reperes() returns text[] language sql immutable parallel safe as $$ select array['brut', 'charges', 'debit', 'credit']::text[] $$;

-- ------------------------------------------------------------------ 2. La table
create table if not exists public.previsionnel_reperes (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,                                           -- le PDF (lien plus bas, avec espace_id)
  valeur_lue_id uuid,                                                  -- bulletin : la valeur lue que ce cadre entoure ; balance : vide
  nature text not null,                                                -- brut, charges (bulletin) ; debit, credit (balance)
  cle text check (cle is null or cle ~ '^[67][0-9]{1,11}$'),           -- balance : le numéro de compte (comme previsionnel_soldes.compte) ; bulletin : vide
  page integer not null check (page between 1 and 10000),             -- à partir de 1
  x numeric(7,6) not null check (x between 0 and 1),
  y numeric(7,6) not null check (y between 0 and 1),
  largeur numeric(7,6) not null check (largeur between 0 and 1),
  hauteur numeric(7,6) not null check (hauteur between 0 and 1),
  constraint previsionnel_reperes_dans_la_page check (x + largeur <= 1 and y + hauteur <= 1),
  constraint previsionnel_reperes_coherence check (
    (nature in ('brut', 'charges') and cle is null and valeur_lue_id is not null)
    or (nature in ('debit', 'credit') and cle is not null and valeur_lue_id is null))
);
select public.poser_socle('previsionnel_reperes', true, false);

-- UN SEUL cadre actif par chiffre : la même nature, le même compte (balance) ou la même valeur lue (bulletin).
create unique index if not exists previsionnel_reperes_un on public.previsionnel_reperes
  (espace_id, document_id, nature, coalesce(cle, ''), coalesce(valeur_lue_id, '00000000-0000-0000-0000-000000000000'::uuid)) where archive_le is null;

-- Les liens (toujours avec espace_id : un lien ne peut viser une ligne d'un autre espace).
do $$
declare
  v_liens text[][] := array[['document_id', 'previsionnel_documents'], ['valeur_lue_id', 'previsionnel_valeurs_lues']];
  i integer;
begin
  for i in 1 .. array_length(v_liens, 1) loop
    if not exists (select 1 from pg_constraint where conrelid = 'public.previsionnel_reperes'::regclass and conname = 'previsionnel_reperes_' || v_liens[i][1] || '_fk') then
      execute format('alter table public.previsionnel_reperes add constraint %I foreign key (espace_id, %I) references public.%I (espace_id, id)',
                     'previsionnel_reperes_' || v_liens[i][1] || '_fk', v_liens[i][1], v_liens[i][2]);
    end if;
  end loop;
end $$;

-- Seul l'archivage se modifie : toute autre colonne est refusée, et un repère archivé ne se désarchive pas.
create or replace function public.previsionnel_reperes_archivage_seul() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if (to_jsonb(new) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par']) is distinct from (to_jsonb(old) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par']) then
    raise exception 'Un repère ne se modifie pas : il s''archive' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  if old.archive_le is not null and new.archive_le is distinct from old.archive_le then
    raise exception 'Un repère archivé ne se désarchive pas et ne se réarchive pas' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  return new;
end $$;
drop trigger if exists previsionnel_reperes_archivage_seul on public.previsionnel_reperes;
create trigger previsionnel_reperes_archivage_seul before update on public.previsionnel_reperes for each row execute function public.previsionnel_reperes_archivage_seul();

-- Durcissement : jamais de journal automatique sur cette table (comme les onze autres du module).
do $$ begin
  execute 'drop trigger if exists zz_socle_journal on public.previsionnel_reperes';
end $$;

-- ------------------------------------------------------------------ 3. La règle « écran seulement » (copiée de 081, section 3, mot pour mot)
drop policy if exists previsionnel_ecran_seulement on public.previsionnel_reperes;
create policy previsionnel_ecran_seulement on public.previsionnel_reperes as restrictive for all to public
  using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')
  with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran');

-- ------------------------------------------------------------------ 4. La fonction d'écriture : TOUT le document en un seul appel
-- p_reperes : tableau de { nature, cle, valeur_lue_id, page, x, y, largeur, hauteur } (5000 au plus). Un repère actif IDENTIQUE n'est pas réécrit ; un repère DIFFÉRENT pour le même chiffre archive
-- l'ancien puis s'insère. p_remplacer : archive d'abord TOUS les repères actifs du document (le rattrapage « refaire »). Rend { ok, notes, archives }.
create or replace function public.previsionnel_noter_reperes(p_document uuid, p_reperes jsonb, p_remplacer boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_notes integer := 0; v_archives integer := 0; v_r jsonb; v_nature text; v_cle text; v_vl uuid; v_page integer; v_x numeric; v_y numeric; v_l numeric; v_h numeric;
  v_actif public.previsionnel_reperes%rowtype; v_n integer;
begin
  perform public.previsionnel_voie_ecran();
  if p_reperes is null or jsonb_typeof(p_reperes) <> 'array' or jsonb_array_length(p_reperes) > 5000 then
    raise exception 'Repères invalides' using errcode = 'P0001', detail = 'reperes_invalides';
  end if;
  if not exists (select 1 from public.previsionnel_documents where id = p_document and archive_le is null) then
    raise exception 'Document introuvable' using errcode = 'P0001', detail = 'document_introuvable';
  end if;
  if p_remplacer then
    update public.previsionnel_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where document_id = p_document and archive_le is null;
    get diagnostics v_archives = row_count;
  end if;
  for v_r in select * from jsonb_array_elements(p_reperes) loop
    if jsonb_typeof(v_r) <> 'object' then raise exception 'Repère invalide' using errcode = 'P0001', detail = 'reperes_invalides'; end if;
    v_nature := v_r ->> 'nature'; v_cle := nullif(v_r ->> 'cle', ''); v_vl := nullif(v_r ->> 'valeur_lue_id', '')::uuid;
    v_page := (v_r ->> 'page')::integer; v_x := (v_r ->> 'x')::numeric; v_y := (v_r ->> 'y')::numeric; v_l := (v_r ->> 'largeur')::numeric; v_h := (v_r ->> 'hauteur')::numeric;
    if v_nature is null or not (v_nature = any (public.liste_previsionnel_natures_reperes())) then
      raise exception 'Nature de repère inconnue' using errcode = 'P0001', detail = 'reperes_invalides';
    end if;
    -- Une valeur lue citée doit être celle de CE document (jamais celle d'un autre).
    if v_vl is not null and not exists (select 1 from public.previsionnel_valeurs_lues where id = v_vl and document_id = p_document) then
      raise exception 'Cette valeur lue n''est pas celle de ce document' using errcode = 'P0001', detail = 'valeur_lue_autre_document';
    end if;
    -- Bulletin relu : chaque relecture crée une NOUVELLE valeur lue ; les repères actifs de la même nature qui visent une autre valeur lue de ce document sont archivés.
    if v_vl is not null then
      update public.previsionnel_reperes set archive_le = now(), archive_par = public.utilisateur_courant()
       where document_id = p_document and archive_le is null and nature = v_nature and valeur_lue_id is not null and valeur_lue_id <> v_vl;
      get diagnostics v_n = row_count;
      v_archives := v_archives + v_n;
    end if;
    select * into v_actif from public.previsionnel_reperes
     where document_id = p_document and archive_le is null and nature = v_nature and cle is not distinct from v_cle and valeur_lue_id is not distinct from v_vl;
    if found then
      if v_actif.page = v_page and v_actif.x = v_x and v_actif.y = v_y and v_actif.largeur = v_l and v_actif.hauteur = v_h then continue; end if;   -- identique : rien d'écrit
      update public.previsionnel_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_actif.id;
      v_archives := v_archives + 1;
    end if;
    insert into public.previsionnel_reperes (document_id, valeur_lue_id, nature, cle, page, x, y, largeur, hauteur) values (p_document, v_vl, v_nature, v_cle, v_page, v_x, v_y, v_l, v_h);
    v_notes := v_notes + 1;
  end loop;
  return jsonb_build_object('ok', true, 'notes', v_notes, 'archives', v_archives);
end $$;

-- ------------------------------------------------------------------ 5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('previsionnel_reperes', 'source', null, null, false,
   'Où est écrit, sur le PDF d''un bulletin ou d''une balance, le chiffre lu : page et cadre en fractions de la page. Notés à la lecture du document, lus au clic sur une case. Archivés, jamais supprimés.',
   'Pas de clé métier verrouillée : un seul cadre actif par document, nature, compte ou valeur lue (index) ; un repère remplacé est archivé.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;

select public.poser_contrainte_liste('previsionnel_reperes', 'previsionnel_reperes_nature_liste', 'nature = any (public.liste_previsionnel_natures_reperes())');
select public.poser_listes_socle('previsionnel_reperes');
select public.poser_liste_tables_journal();
select public.poser_par_ou('previsionnel_reperes');
select public.poser_id_fige('previsionnel_reperes');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013).
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (125-revenir.sql archive ces lignes, il ne les supprime jamais) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'previsionnel_reperes' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'previsionnel_reperes' and archive_le is not null;
-- Un repère ne se modifie jamais en direct (seul l'archivage est permis, par la fonction) : toutes les colonnes sont fermées, sauf les deux de l'archivage.
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Un repère ne change jamais : si le PDF est relu autrement, l''ancien repère est archivé et un nouveau est rangé.'
 where objet = 'previsionnel_reperes' and champ in ('document_id', 'valeur_lue_id', 'nature', 'cle', 'page', 'x', 'y', 'largeur', 'hauteur');
select public.structure_fin();

-- ------------------------------------------------------------------ 6. DROITS (copiés de 081, section 7)
-- Tout est retiré à tout le monde (porte compris), puis seulement lire, ajouter et archiver (deux colonnes) à porte. Aucun delete, jamais.
revoke all on public.previsionnel_reperes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.previsionnel_reperes to porte;
grant update (archive_le, archive_par) on public.previsionnel_reperes to porte;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('previsionnel_noter_reperes', 'previsionnel_reperes_archivage_seul', 'liste_previsionnel_natures_reperes') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname like 'liste\_previsionnel\_%' then
      execute format('grant execute on function %s to porte, robot_reflets', f.sig);
    elsif f.proname in ('previsionnel_noter_reperes', 'previsionnel_reperes_archivage_seul') then
      execute format('grant execute on function %s to porte', f.sig);
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
