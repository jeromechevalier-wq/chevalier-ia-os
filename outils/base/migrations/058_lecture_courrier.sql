-- 058 : la LECTURE des factures venues du Courrier (module Courrier V1, PR 7b ; spec Courrier v12.3, §2.10, §2.9 points 5 à 7, §3 ligne 058, §7 ; décisions D26, D27 révisé (B3), D34, D37).
-- PLAN : pas encore appliquée. À installer APRÈS 057 (pont vers Achats), avec l'accord de Jérôme (base de production : liste d'arrêt de la nuit) ; ne s'installe qu'avec la PR 7b, qui n'est
-- fusionnée qu'avec le oui de Jérôme.
--
-- Ce que fait ce fichier :
--   1. « par où » et « qui » : `robot:lecture` est accepté (est_par_ou_valide, acteurs_sans_personne) ; les contraintes de liste fermée sont REVALIDÉES (même raison que 054 :
--      009 remet l'ancienne liste à chaque rejeu complet).
--   2. LE RÔLE `robot_lecture` (sans connexion, sans BYPASSRLS, ni superutilisateur) : le cinquième rôle. Il est MEMBRE de `robot_reflets` SANS HÉRITAGE ET SANS « SET » (`with inherit false,
--      set false`) : les cadenas de 012 et de 057 (`pg_has_role(current_user, 'robot_reflets', 'member')`) le laissent écrire les reflets, mais il n'a AUCUN des droits de `robot_reflets` :
--      chaque droit ci-dessous est donné UN PAR UN (refusé partout ailleurs, prouvé après un rejeu complet de 007 par le test 60). Il écrit le scan `lecture:courrier`, ses lignes, les
--      coûts de l'IA et une ligne « lecture commencée », et RIEN d'autre (aucune table de Courrier, aucune décision, aucune table du CRM).
--      Exige PostgreSQL 16 ou plus (`inherit false` sur une adhésion).
--   3. LA TABLE `factures_lectures_courrier` (Achats, source, AJOUT SEUL) : une ligne « lecture commencée » par essai de lecture d'un scan venu de Courrier (au plus 3 essais par scan).
--      Elle sert de verrou de reprise : un scan dont la dernière lecture commencée n'a rien rendu depuis plus de 5 minutes est relu à l'essai suivant. UNIQUE (espace, scan, essai).
--   3 bis. LE CADENAS de factures_scans (057) reçoit un cas de plus, très étroit : robot_lecture n'ajoute qu'un scan `lecture:courrier` rattaché à la fiche du scan qu'il lit.
--   4. L'INTERRUPTEUR `lecture_factures_moteur` (D26) : table `reglages_lecture_factures` (une ligne par espace, modèle de reglages_achats 044) et fonction
--      `regler_lecture_factures_moteur` : `n8n` (défaut partout) ou `notre_code`. Le geste est refusé hors de l'écran ; le contrôle de l'IDENTITÉ (Jérôme seul) est fait par le serveur.
--      Rien ne lit encore cet interrupteur pour « + Facture » (non câblé en 7b) ; une facture venue de Courrier va TOUJOURS à notre moteur (7b.7).
--   5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi, copie par espace (comme 055, 056 et 057).
-- Aucune ligne existante n'est réécrite. Le scan d'origine (`courriel:courrier`) n'est JAMAIS modifié (ajout seul, 012) : la lecture AJOUTE un scan `lecture:courrier`.
--
-- GESTE HORS MIGRATION (compte propriétaire, une fois par base, avec l'accord de Jérôme) : donner le rôle au compte de connexion de la base, comme les quatre rôles existants
-- (« grant robot_lecture to <compte de connexion> ; »). Sans lui, « set local role robot_lecture » est refusé : la fonction de lecture ne peut pas écrire ; rien d'autre ne change.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en UNE transaction (psql -1, lock_timeout=5s), APRÈS 057. REJEU : tout rejeu va jusqu'à la DERNIÈRE migration
-- (REGLES.md : 058 est rejouée APRÈS 007, qui redonne leurs droits à porte et robot_reflets, et APRÈS 012). Sur une base qui a déjà des lignes « robot:courrier » ou « robot:lecture », le
-- rejeu complet se joue SANS la variable email_jerome (garde-fou de 054, repris ici pour robot_lecture). Rejouable (create … if not exists, on conflict, grants idempotents).
-- APRÈS un rejeu de ce fichier, REJOUER 069 ENSUITE (elle redéfinit le cadenas de factures_scans).
-- Verrou pris d'abord : journal_modifications (sa liste de tables est refaite). Prouvée par le test 60_lecture_courrier.sql (et 01, 13, 14, 51, 56, tester-porte.mjs, tester-lecture.mjs).
-- Retour arrière : aucun script (tables neuves) : avant toute lecture réelle, « drop table factures_lectures_courrier, reglages_lecture_factures » par le compte propriétaire ; après une
-- lecture, on ne retire rien (ajout seul, journal jamais effacé).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.courrier_rangements') is null or to_regclass('public.factures_scans') is null or to_regclass('public.lignes_facture_lues') is null
     or to_regclass('public.couts_ia') is null or to_regprocedure('public.remplacer_lignes_facture(uuid, jsonb, text, uuid)') is null
     or to_regprocedure('public.preparer_espaces()') is null or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '058 demande les migrations 057 (pont vers Achats), 054 (robot_courrier) et 004 (factures)';
  end if;
  if current_setting('server_version_num')::int < 160000 then
    raise exception '058 demande PostgreSQL 16 ou plus (adhésion à un rôle sans héritage)';
  end if;
end $$;

-- Garde-fou (repris de 054) : rejeu complet joué AVEC la variable email_jerome refusé dès que le rôle robot_lecture existe (donc 058 déjà installée : il peut y avoir des lignes « robot:lecture »).
-- 010 laisse la variable de séance nettoyage.email_jerome posée ; jouée entre 009 (ancienne liste) et 054, elle réécrirait ces lignes en « n8n ». Le rejeu se joue en UNE transaction.
do $$ begin
  if coalesce(current_setting('nettoyage.email_jerome', true), '') <> '' and exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '058 : rejeu avec la variable email_jerome refusé (010 aurait réécrit les lignes robot:lecture) : rejouer SANS email_jerome'
      using errcode = 'P0001', detail = 'rejeu_avec_email_interdit';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. « qui » et « par où » : robot:lecture accepté
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture']::text[] $$;

create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:(courrier|lecture))$' $$;

do $$
declare r record; v_n int := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in select c.relname::text as t, k.conname::text as nom
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
            order by 1, 2 loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.nom);
      v_n := v_n + 1;
    exception when check_violation then
      raise notice '058 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
  if v_n > 0 then raise notice '058 : % contrainte(s) de liste fermée revalidée(s).', v_n; end if;
end $$;

-- ------------------------------------------------------------------ 3. La table des lectures commencées (ajout seul)
create table if not exists public.factures_lectures_courrier (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                     -- ordre SÛR des essais
  scan_id uuid not null,                                                         -- le scan `courriel:courrier` (celui du tri) dont la lecture commence
  essai integer not null check (essai between 1 and 3),                          -- numéro d'essai : au plus 3 (plafond, critère 7b.15 bis)
  geste text not null check (geste = 'commencee'),                               -- V1 : « commencée » seulement ; le résultat est le scan `lecture:courrier` lui-même
  le timestamptz not null default clock_timestamp()                              -- l'heure RÉELLE du début (pas celle de la transaction) : sert au délai de 5 minutes
);
select public.poser_socle('factures_lectures_courrier');
create unique index if not exists factures_lectures_courrier_un_essai on public.factures_lectures_courrier (espace_id, scan_id, essai);
create index if not exists factures_lectures_courrier_scan_idx on public.factures_lectures_courrier (espace_id, scan_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_lectures_courrier'::regclass and conname = 'factures_lectures_courrier_scan_fk') then
    alter table public.factures_lectures_courrier add constraint factures_lectures_courrier_scan_fk
      foreign key (espace_id, scan_id) references public.factures_scans (espace_id, id);
  end if;
end $$;
drop trigger if exists factures_lectures_courrier_ajout_seul on public.factures_lectures_courrier;
create trigger factures_lectures_courrier_ajout_seul before update on public.factures_lectures_courrier for each row execute function public.ajout_seul();

-- Le cadenas de `factures_scans` (057) reçoit UN cas de plus, le plus étroit possible : sous le rôle `robot_lecture`, l'INSERTION d'un scan `lecture:courrier` dont la référence est
-- '<id du scan du tri>/<essai de 1 à 3>', rattaché à la MÊME fiche que le scan du tri. Tout autre scan écrit par ce rôle est refusé (il passerait sinon le cadenas des reflets, dont il est membre).
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user = 'robot_lecture' then
    if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier'
       and new.source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]$'
       and new.facture_id is not null and new.email_expediteur is null and new.email_message_id is null and new.courriel_id is null
       and exists (select 1 from public.factures_scans o
                    where o.id = left(new.source_ref, 36)::uuid and o.source_nom = 'courriel:courrier' and o.facture_id = new.facture_id) then
      return new;
    end if;
    raise exception 'factures_scans : le rôle de lecture n''ajoute qu''un scan lecture:courrier rattaché à la fiche du scan qu''il lit' using errcode = 'P0001', detail = 'reflet_robot_seulement';
  end if;
  if tg_op = 'INSERT' and new.source_nom = 'lecture:courrier' then
    raise exception 'factures_scans : un scan lecture:courrier ne s''écrit que par le rôle de lecture' using errcode = 'P0001', detail = 'reflet_robot_seulement';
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
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;   -- comme 057 : robot_lecture n'a pas besoin du droit (un déclencheur se vérifie à la création)

-- ------------------------------------------------------------------ 4. L'interrupteur du moteur de lecture (modèle : reglages_achats, 044)
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['n8n', 'notre_code']::text[] $$;

create table if not exists public.reglages_lecture_factures (
  id uuid primary key default gen_random_uuid(),
  lecture_factures_moteur text not null default 'n8n'
);
select public.poser_socle('reglages_lecture_factures');
select public.poser_par_ou('reglages_lecture_factures');
create unique index if not exists reglages_lecture_factures_un_par_espace on public.reglages_lecture_factures (espace_id);

create or replace function public.reglages_lecture_factures_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['lecture_factures_moteur', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if coalesce(current_setting('app.reglage_lecture_par_fonction', true), '') <> 'oui' then
    raise exception 'Le moteur de lecture des factures se règle seulement par son réglage' using errcode = 'P0001', detail = 'reglage_par_fonction';
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - v_geres) is distinct from (to_jsonb(old) - v_geres) then
    raise exception 'Seul le moteur du réglage se modifie' using errcode = 'P0001', detail = 'reglage_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_reglages_lecture_factures_garde on public.reglages_lecture_factures;
create trigger ab_reglages_lecture_factures_garde before insert or update on public.reglages_lecture_factures
  for each row execute function public.reglages_lecture_factures_garde();

create or replace function public.moteur_lecture_factures() returns text
language sql stable as $$
  select coalesce((select r.lecture_factures_moteur from public.reglages_lecture_factures r
                    where r.espace_id = public.espace_courant() and r.archive_le is null
                    order by r.cree_le limit 1), 'n8n')
$$;

create or replace function public.regler_lecture_factures_moteur(p_moteur text, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.reglages_lecture_factures%rowtype; v_trouve boolean; v_id uuid; v_espace text;
begin
  if not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Moteur de lecture : l''identité de la personne (une adresse e-mail) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Le moteur de lecture se règle seulement depuis l''écran' using errcode = 'P0001', detail = 'reglage_par_ecran';
  end if;
  if p_moteur is null or not (p_moteur = any (public.liste_moteurs_lecture())) then
    raise exception 'Moteur inconnu : n8n ou notre_code' using errcode = 'P0001', detail = 'moteur_inconnu';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('reglages_lecture_factures:' || v_espace, 0));
  select r.* into v_r from public.reglages_lecture_factures r where r.espace_id = v_espace and r.archive_le is null order by r.cree_le limit 1 for update;
  v_trouve := found;
  if (v_trouve and v_r.lecture_factures_moteur = p_moteur) or (not v_trouve and p_moteur = 'n8n') then
    return p_moteur;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  if v_trouve then
    update public.reglages_lecture_factures set lecture_factures_moteur = p_moteur where id = v_r.id;
    v_id := v_r.id;
  else
    insert into public.reglages_lecture_factures (lecture_factures_moteur) values (p_moteur) returning id into v_id;
  end if;
  perform set_config('app.reglage_lecture_par_fonction', '', true);
  perform public.journaliser_modification('reglages_lecture_factures', v_id, case when v_trouve then 'modification' else 'creation' end, btrim(p_qui), p_qui_id,
    case when v_trouve then jsonb_build_object('lecture_factures_moteur', v_r.lecture_factures_moteur) end, jsonb_build_object('lecture_factures_moteur', p_moteur));
  return p_moteur;
end $$;

create or replace view public.v_reglages_lecture_factures with (security_invoker = true) as
select public.moteur_lecture_factures() as lecture_factures_moteur
 where public.espace_courant() is not null;

-- ------------------------------------------------------------------ 5. Registre, listes fermées, « par où », identifiant figé
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_lectures_courrier', 'source', null, null, false,
   'Chaque début de lecture automatique d''une facture venue du Courrier : quel scan, quel numéro d''essai (3 au plus), à quelle heure. Une ligne de plus à chaque essai ; le résultat est le scan de lecture lui-même. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; unique par espace, scan et numéro d''essai.'),
  ('reglages_lecture_factures', 'source', null, null, false,
   'Le moteur qui lit les factures déposées avec « + Facture » : n8n (défaut) ou notre code. Une seule ligne par espace ; réservé à l''administrateur.',
   'Une seule ligne par espace (index unique sur l''espace) : elle se modifie seulement par regler_lecture_factures_moteur.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('factures_lectures_courrier');
select public.poser_listes_socle('reglages_lecture_factures');
select public.poser_contrainte_liste('reglages_lecture_factures', 'reglages_lecture_factures_moteur_liste', 'lecture_factures_moteur = any (public.liste_moteurs_lecture())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_lectures_courrier');
select public.poser_id_fige('factures_lectures_courrier');
select public.poser_id_fige('reglages_lecture_factures');

-- ------------------------------------------------------------------ 2 (suite). Le rôle robot_lecture et ses droits, UN PAR UN
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    create role robot_lecture nologin nobypassrls nosuperuser nocreatedb nocreaterole;
  end if;
end $$;
-- Membre de robot_reflets SANS héritage et SANS « set » : il passe les cadenas (pg_has_role … 'member') mais n'a aucun des droits de robot_reflets.
grant robot_reflets to robot_lecture with inherit false, set false;

grant usage on schema public to robot_lecture;

-- DROITS : rien ne se déduit de 007 (rejeu complet = 007 redonne tout à porte, robot_reflets et indicateurs ; 058 est rejouée après). On revoit d'abord ce qui est donné aux autres rôles.
revoke all on public.factures_lectures_courrier, public.reglages_lecture_factures, public.v_reglages_lecture_factures from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
-- porte : lit les lectures commencées (écran, assistant) ; lit, ajoute et change SEULEMENT le moteur du réglage (la garde n'accepte que la fonction). robot_reflets et indicateurs : lisent le réglage.
grant select on public.factures_lectures_courrier to porte;
grant select, insert on public.reglages_lecture_factures to porte;
grant update (lecture_factures_moteur) on public.reglages_lecture_factures to porte;
grant select on public.reglages_lecture_factures to robot_reflets, indicateurs;
grant select on public.v_reglages_lecture_factures to porte, robot_reflets, indicateurs;

-- Les fonctions neuves : exécutables par ceux qui les traversent. Régler : geste d'une personne, par la porte SEULEMENT (modèle 044).
do $$
declare f text;
begin
  foreach f in array array['liste_moteurs_lecture()', 'moteur_lecture_factures()', 'reglages_lecture_factures_garde()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  execute 'revoke all on function public.regler_lecture_factures_moteur(text, text, uuid) from public, indicateurs, robot_reflets, robot_courrier, robot_lecture';
  execute 'grant execute on function public.regler_lecture_factures_moteur(text, text, uuid) to porte';
end $$;

-- Les fonctions du socle qu'une écriture traverse (même liste que robot_courrier, 054).
do $$
declare f text;
begin
  foreach f in array array[
      'espace_courant()', 'utilisateur_courant()', 'espace_obligatoire()', 'utilisateur_obligatoire()',
      'socle_qui_et_quand()', 'socle_pas_de_suppression()', 'ajout_seul()', 'socle_journal()', 'journal_modifications_avant()',
      'est_email(text)', 'acteurs_sans_personne()', 'est_qui_valide(text)', 'est_par_ou_valide(text)', 'liste_actions_journal()',
      'par_ou_courant()', 'socle_par_ou()', 'socle_id_fige()', 'journal_qui_verifie()', 'qui_verifie()'] loop
    execute format('grant execute on function public.%s to robot_lecture', f);
  end loop;
end $$;

-- Le journal automatique : ajout seul (jamais la lecture, la modification ni la suppression).
grant insert on public.journal_modifications to robot_lecture;

-- Le scan de lecture (`lecture:courrier`) : lecture des scans (trouver ce qui reste à lire, rendre l'identifiant) ; AJOUT par colonnes (jamais la mise à jour : ajout seul).
grant select on public.factures_scans to robot_lecture;
grant insert (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  on public.factures_scans to robot_lecture;
-- Les lectures commencées : ajout et lecture (verrou de reprise).
grant select on public.factures_lectures_courrier to robot_lecture;
grant insert (scan_id, essai, geste) on public.factures_lectures_courrier to robot_lecture;
-- Le coût de chaque appel à l'IA : ajout seul (jamais la lecture : le total se lit par l'écran des coûts).
grant insert on public.couts_ia to robot_lecture;

-- Ce que traverse l'écriture du scan puis des lignes (fonctions SANS « security definer » : elles s'exécutent avec les droits de celui qui écrit ; relevé en jouant la lecture de bout en bout, test 60) :
--  le calcul des clés de la facture (SIREN, numéro) par les déclencheurs du scan, le recalage de l'identité de la fiche « À valider » (lecture de ses décisions et corrections, modification
--  de DEUX colonnes de factures_identite seulement : jamais le fournisseur, l'agence ni le chantier), puis le remplacement des lignes (anciennes lignes archivées, jamais effacées).
grant execute on function public.est_source_nom_valide(text) to robot_lecture;
grant execute on function public.cles_facture(jsonb, text) to robot_lecture;
grant execute on function public.luhn_valide(text) to robot_lecture;
grant execute on function public.cles_lues_facture(uuid) to robot_lecture;
grant execute on function public.factures_recaler_cles(uuid) to robot_lecture;
grant execute on function public.statut_de_facture(uuid) to robot_lecture;
grant execute on function public.remplacer_lignes_facture(uuid, jsonb, text, uuid) to robot_lecture;
grant execute on function public.normaliser_texte(text) to robot_lecture;
grant execute on function public.normaliser_unite(text) to robot_lecture;
grant execute on function public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb) to robot_lecture;
grant select on public.factures_identite, public.factures_decisions, public.factures_corrections to robot_lecture;   -- lectures seulement (décisions : pour savoir si la fiche est encore « À valider »)
grant update (fournisseur_siren, numero_normalise) on public.factures_identite to robot_lecture;
grant select on public.lignes_facture, public.lignes_facture_lues, public.lignes_facture_articles to robot_lecture;
grant update (archive_le) on public.lignes_facture_lues, public.lignes_facture_articles to robot_lecture;   -- archiver les anciennes lignes (le seul champ qui change)
grant insert (facture_id, scan_id, "position", reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva) on public.lignes_facture_lues to robot_lecture;

-- ------------------------------------------------------------------ 6. Le mode d'emploi (une ligne par table et par colonne, règles générales de 013)
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le moteur de lecture des factures se règle depuis les réglages des Achats, par l''administrateur.'
 where objet = 'reglages_lecture_factures';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Les lectures commencées s''écrivent toutes seules, quand une facture venue du Courrier se lit (modèle de lecture : à poser par une petite PR après l''essai des 20 factures).'
 where objet = 'factures_lectures_courrier';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('reglages_lecture_factures', 'lecture_factures_moteur', 'saisi', 'non', 'Se règle dans les réglages des Achats, par l''administrateur.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
