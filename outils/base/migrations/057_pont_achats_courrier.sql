-- 057 : le PONT du module Courrier vers Achats (V1, PR 4 ; spec Courrier v12.3, §2.9, §3 ligne 057, décisions D22 = A, D33, D37, D39).
-- PLAN : pas encore appliquée. À installer APRÈS 056 (tri, propositions, règles), avec l'accord de Jérôme (base de production : liste d'arrêt de la nuit). 056 doit être installée
-- AVANT (cette migration lit courrier_tris et courrier_propositions) ; la PR A d'Achats (retrait de l'expéditeur) est fusionnée avant celle-ci (aucune colonne d'expéditeur ci-dessous).
--
-- Ce que fait ce fichier :
--   1. COURRIER : la table `courrier_rangements` (AJOUT SEUL : le résultat de l'appel à Achats, une ligne de plus à chaque essai ; jamais une mise à jour) et deux gardes de la base
--      (le service JavaScript les respecte déjà, sous le même verrou par pièce : la base les tient seule) :
--        - un NOUVEAU TRI d'une pièce dont un rangement a réussi est refusé (D33 : plus de retour en arrière après le rangement) ;
--        - un rangement n'est écrit que pour le DERNIER tri de la pièce, et un seul rangement réussi par tri.
--      `v_courrier` et `v_courrier_compteurs` sont REFAITES (supprimées puis recréées) avec le dernier rangement du dernier tri : colonnes `rangement_*` en plus, jamais en moins ;
--      « à valider » = pièce sans tri, OU triée dont le dernier rangement a échoué (Réessayer). Un tri « Sans suite » (rangé dans Courrier) n'a pas de ligne de rangement.
--   2. ACHATS : la table des BL reçus `achats_bl_recus` (source, ajout seul, SANS journal en V1, SANS colonne expéditeur : D37).
--   3. ACHATS : la VOIE D'INSERTION DU SCAN (D22 = A, validé par Jérôme le 03/12/2026) : `factures_scans` est un reflet (012 : seul `robot_reflets` l'écrit). Le cadenas générique
--      `ab_reflet_robot_seulement` est REMPLACÉ, sur cette seule table, par un cadenas à elle (même nom, donc même ordre avant `ab_scan_avant`) qui laisse passer UN SEUL cas en plus de
--      `robot_reflets` : rôle `porte`, INSERTION, `source_nom = 'courriel:courrier'`, `source_ref` = '<id e-mail>/<id pièce>' (identifiants seulement), aucune adresse d'expéditeur,
--      aucun lien vers l'ancienne table des courriels. `source_nom` est posé par la porte JavaScript, jamais reçu de l'appelant. `porte` reçoit l'ajout SEUL (jamais la mise à jour).
--      Les lignes lues (`lignes_facture_lues`) et `couts_ia` restent refusées à `porte` ; `robot_reflets` garde tous ses droits.
--      AUCUN `on conflict do nothing` : le déclencheur `factures_scans_avant` agit avant l'insertion et aurait déjà créé une fiche vide (la porte cherche d'abord, puis insère).
--   4. Registre, listes fermées, « par où », identifiant figé, mode d'emploi, copie par espace (comme 055 et 056).
-- Aucune clé étrangère entre un module et l'autre (Courrier ne sait rien d'Achats, Achats ne sait rien de Courrier : l'id de la fiche est un texte). AUCUNE ligne existante n'est réécrite.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en UNE transaction (psql -1, lock_timeout=5s), APRÈS 056 ; tout rejeu va jusqu'à la DERNIÈRE migration
-- (REGLES.md : 057 est rejouée APRÈS 007 et 012, qui retirent l'ajout à `porte` sur les reflets) ; sur une base qui a déjà des lignes « robot:courrier », le rejeu complet se joue SANS la
-- variable email_jerome (garde-fou de 054). Rejouable (create … if not exists, on conflict, vues refaites seulement si la colonne attendue est absente).
-- Verrou pris d'abord : journal_modifications (sa liste de tables est refaite). Prouvée par le test 59_pont_achats_courrier.sql (et 01, 13, 14, 51, 56, tester-porte.mjs).
-- Retour arrière : aucun script (tables neuves) : avant tout rangement réel, « drop table courrier_rangements, achats_bl_recus » par le compte propriétaire, puis rejouer 056 et 012
-- (les vues retrouvent leur forme de 056 : supprimer v_courrier et v_courrier_compteurs d'abord) ; après un rangement, on ne retire rien (ajout seul, journal jamais effacé).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.courrier_tris') is null or to_regclass('public.courrier_propositions') is null or to_regclass('public.factures_scans') is null
     or to_regclass('public.factures_identite') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '057 demande les migrations 056 (tri du Courrier) et 004 (factures)';
  end if;
  if not public.est_source_nom_valide('courriel:courrier') then
    raise exception '057 : « courriel:courrier » doit être un source_nom valide (migration 009)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les rangements (résultat de l'appel à Achats ; ajout seul)
create table if not exists public.courrier_rangements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR des essais (le dernier fait foi)
  tri_id uuid not null,                                                                 -- le tri rangé (clé étrangère plus bas : une table du MÊME module)
  geste text not null check (geste = 'range'),                                          -- V1 : `range` seulement (`retire` et `retrait_refuse` : V2, D33)
  cible_module text not null check (cible_module = 'achats'),                           -- le module qui a reçu la pièce (seul Achats en V1)
  cible_id text check (cible_id is null or (char_length(cible_id) between 1 and 100 and cible_id !~ '[\x00-\x1f\x7f]')),   -- id rendu par Achats (la fiche pour une facture, la ligne pour un BL) ; vide si échec
  texte text check (texte is null or (char_length(texte) between 1 and 300 and texte !~ '[\x00-\x1f\x7f]')),               -- rendu par Achats, affiché tel quel dans l'écran de tri
  texte_court text check (texte_court is null or (char_length(texte_court) between 1 and 100 and texte_court !~ '[\x00-\x1f\x7f]')),   -- rendu par Achats, pour la colonne « État »
  lien_libelle text check (lien_libelle is null or (char_length(lien_libelle) between 1 and 60 and lien_libelle !~ '[\x00-\x1f\x7f]')),
  -- Une ROUTE INTERNE de l'application (« achatsfactures/examiner/<id> »), jamais une adresse web : ni deux-points, ni double barre, ni espace (critère 4.14).
  lien_cible text check (lien_cible is null or (char_length(lien_cible) <= 200 and lien_cible ~ '^[a-z][a-z0-9]*(/[A-Za-z0-9_-]+)+$')),
  erreur text check (erreur is null or (char_length(erreur) between 1 and 300 and erreur !~ '[\x00-\x1f\x7f]')),   -- null si réussi ; texte simple, sans détail technique
  constraint courrier_rangements_lien check ((lien_libelle is null) = (lien_cible is null)),
  -- Réussi : tout est rempli sauf le lien (un BL n'a pas de lien) ; échoué : l'erreur est dite et rien d'autre.
  constraint courrier_rangements_coherent check (
    (erreur is null and cible_id is not null and texte is not null and texte_court is not null)
    or (erreur is not null and cible_id is null and texte is null and texte_court is null and lien_libelle is null and lien_cible is null))
);
select public.poser_socle('courrier_rangements');
create index if not exists courrier_rangements_tri_idx on public.courrier_rangements (espace_id, tri_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_rangements'::regclass and conname = 'courrier_rangements_tri_fk') then
    alter table public.courrier_rangements add constraint courrier_rangements_tri_fk
      foreign key (espace_id, tri_id) references public.courrier_tris (espace_id, id);
  end if;
end $$;
drop trigger if exists courrier_rangements_ajout_seul on public.courrier_rangements;
create trigger courrier_rangements_ajout_seul before update on public.courrier_rangements for each row execute function public.ajout_seul();

-- Deux garanties de la base (fonctions SANS « security definer », règle C2 du test 01 : elles lisent avec les droits de l'appelant, `porte`, qui lit les tris et les rangements).
--  1. D33 : une pièce dont un rangement a réussi ne se trie plus (un rangement réussi ne peut exister que pour le dernier tri : la garde 2 le garantit) ;
--  2. un rangement n'est écrit que pour le DERNIER tri de sa pièce et une seule fois s'il a réussi.
create or replace function public.courrier_tri_piece_rangee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.courrier_tris t join public.courrier_rangements r on r.espace_id = t.espace_id and r.tri_id = t.id
              where t.espace_id = new.espace_id and t.piece_id = new.piece_id and r.erreur is null) then
    raise exception 'courrier_tris : cette pièce est déjà rangée dans un autre module : elle ne se trie plus depuis Courrier' using errcode = 'P0001', detail = 'piece_rangee';
  end if;
  return new;
end $$;
revoke all on function public.courrier_tri_piece_rangee() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_tris_piece_rangee on public.courrier_tris;
create trigger courrier_tris_piece_rangee before insert on public.courrier_tris for each row execute function public.courrier_tri_piece_rangee();

create or replace function public.courrier_rangement_dernier_tri() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_piece uuid; v_dernier uuid;
begin
  select t.piece_id into v_piece from public.courrier_tris t where t.espace_id = new.espace_id and t.id = new.tri_id;
  select y.id into v_dernier from public.courrier_tris y where y.espace_id = new.espace_id and y.piece_id = v_piece order by y.ordre desc limit 1;
  if v_dernier is distinct from new.tri_id then
    raise exception 'courrier_rangements : ce tri n''est plus le dernier de la pièce' using errcode = 'P0001', detail = 'tri_perime';
  end if;
  if exists (select 1 from public.courrier_rangements r where r.espace_id = new.espace_id and r.tri_id = new.tri_id and r.erreur is null) then
    raise exception 'courrier_rangements : ce tri est déjà rangé' using errcode = 'P0001', detail = 'deja_range';
  end if;
  return new;
end $$;
revoke all on function public.courrier_rangement_dernier_tri() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_rangements_dernier_tri on public.courrier_rangements;
create trigger courrier_rangements_dernier_tri before insert on public.courrier_rangements for each row execute function public.courrier_rangement_dernier_tri();

-- ------------------------------------------------------------------ 2. Les vues : refaites avec le dernier rangement du dernier tri
-- Règle de rejeu (B2) : supprimées puis recréées SEULEMENT si v_courrier n'a pas encore la colonne `rangement_erreur` (première installation de 057) ; un rejeu après 057 laisse la vue
-- intacte (055 et 056 ne la refont pas non plus une fois élargie). Les droits (revoke / grant) sont redonnés plus bas, hors condition.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_courrier' and column_name = 'rangement_erreur') then
    execute 'drop view if exists public.v_courrier_compteurs';
    execute 'drop view if exists public.v_courrier';
    execute $vue$
create view public.v_courrier with (security_invoker = true) as
select p.id as piece_id, p.courriel_id, c.boite_id, p.rang, p.canal, p.nom_fichier, p.type_mime, p.taille_octets, p.fichier_path, p.raison_non_gardee,
       c.recu_le, c.date_courriel, c.expediteur_brut, c.expediteur_nom, c.authentification, c.objet, c.corps_texte, c.corps_coupe, c.illisible, c.trop_lourd,
       (t.id is null or rg.erreur is not null) as a_valider,
       pr.id as proposition_id, pr.proposition, pr.regle_id as proposition_regle_id, r.numero as proposition_regle_numero, pr.cree_le as proposition_le,
       t.id as tri_id, t.etiquette as tri_etiquette, t.cree_par as tri_par, t.cree_le as tri_le, t.juste as tri_juste, t.etiquette_proposee as tri_etiquette_proposee,
       rg.cible_module as rangement_cible_module, rg.cible_id as rangement_cible_id, rg.texte as rangement_texte, rg.texte_court as rangement_texte_court,
       rg.lien_libelle as rangement_lien_libelle, rg.lien_cible as rangement_lien_cible, rg.erreur as rangement_erreur
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
  left join lateral (select x.id, x.proposition, x.regle_id, x.cree_le from public.courrier_propositions x
                      where x.espace_id = p.espace_id and x.piece_id = p.id order by x.ordre desc limit 1) pr on true
  left join public.courrier_regles r on r.espace_id = p.espace_id and r.id = pr.regle_id
  left join lateral (select y.id, y.etiquette, y.cree_par, y.cree_le, y.juste, y.etiquette_proposee from public.courrier_tris y
                      where y.espace_id = p.espace_id and y.piece_id = p.id order by y.ordre desc limit 1) t on true
  left join lateral (select z.cible_module, z.cible_id, z.texte, z.texte_court, z.lien_libelle, z.lien_cible, z.erreur from public.courrier_rangements z
                      where z.espace_id = p.espace_id and z.tri_id = t.id order by z.ordre desc limit 1) rg on true;
    $vue$;
    execute $vue$
create view public.v_courrier_compteurs with (security_invoker = true) as
select count(*) filter (where a_valider) as a_valider, count(*) filter (where not a_valider) as ranges, count(*) as tous
  from public.v_courrier;
    $vue$;
  end if;
end $$;

-- ------------------------------------------------------------------ 3. ACHATS : la table des BL reçus (une SOURCE : la porte d'Achats l'écrit ; ajout seul ; sans journal en V1 ; sans expéditeur, D37)
create table if not exists public.achats_bl_recus (
  id uuid primary key default gen_random_uuid(),
  source_nom text not null check (source_nom = 'courriel:courrier' and public.est_source_nom_valide(source_nom)),                    -- d'où vient le BL (posé par la porte d'Achats)
  source_ref text not null check (source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),   -- '<id e-mail>/<id pièce>'
  origine_module text not null check (origine_module = 'courrier'),                     -- le bordereau d'origine, en TEXTE (aucune clé étrangère entre modules)
  origine_courriel_id text not null check (origine_courriel_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  origine_piece_id text not null check (origine_piece_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  fichier_path text not null check (char_length(fichier_path) <= 300 and fichier_path ~ '^courrier/[A-Za-z0-9_-][A-Za-z0-9._/-]*$' and fichier_path !~ '\.\.'),   -- relatif au dossier `factures`
  nom_fichier text check (nom_fichier is null or (char_length(nom_fichier) between 1 and 255 and nom_fichier !~ '[\x00-\x1f\x7f]')),
  type_mime text check (type_mime is null or (char_length(type_mime) between 1 and 127 and type_mime !~ '[\x00-\x1f\x7f]')),
  recu_le timestamptz not null,
  constraint achats_bl_recus_source_coherente check (source_ref = origine_courriel_id || '/' || origine_piece_id)
);
select public.poser_socle('achats_bl_recus');
create unique index if not exists achats_bl_recus_source_un on public.achats_bl_recus (espace_id, source_nom, source_ref);
drop trigger if exists achats_bl_recus_ajout_seul on public.achats_bl_recus;
create trigger achats_bl_recus_ajout_seul before update on public.achats_bl_recus for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 4. ACHATS : la voie d'insertion du scan (D22 = A)
-- Le cadenas propre à `factures_scans` : il prend la place de `ab_reflet_robot_seulement` (même nom : il passe donc avant `ab_scan_avant` et `ab_reflet_copie_le` ne change pas d'ordre).
-- Cas permis : (1) robot_reflets, comme avant (modification refusée par l'ajout seul) ; (2) UN seul cas de plus : rôle `porte`, INSERTION, scan venu de Courrier, avec seulement des identifiants
-- (aucune adresse d'expéditeur : D37 ; aucun lien vers l'ancienne table des courriels). Tout le reste est refusé comme avant.
create or replace function public.factures_scans_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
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
grant execute on function public.factures_scans_cadenas() to porte, robot_reflets, indicateurs;   -- comme la fonction d'avant (012) : robot_courrier n'écrit jamais dans factures_scans
drop trigger if exists ab_reflet_robot_seulement on public.factures_scans;
create trigger ab_reflet_robot_seulement before insert or update on public.factures_scans for each row execute function public.factures_scans_cadenas();

-- ------------------------------------------------------------------ 5. DROITS : rien ne se déduit de 007 (rejeu complet = 007 redonne tout, 012 le retire aux reflets : 057 est rejouée après)
revoke all on public.courrier_rangements, public.v_courrier, public.v_courrier_compteurs, public.achats_bl_recus from public, porte, robot_reflets, indicateurs, robot_courrier;
-- porte : lecture et AJOUT des rangements (jamais la mise à jour) ; ajout seul des BL ; lecture de la liste et des compteurs.
grant select, insert on public.courrier_rangements, public.achats_bl_recus to porte;
grant select on public.v_courrier, public.v_courrier_compteurs to porte;
-- robot_courrier : aucun droit sur ces tables (il dépose, il ne trie ni ne range) ; robot_reflets (n8n) et indicateurs (Pilotage) : aucun droit sur les tables et les vues de Courrier.
-- factures_scans : `porte` reçoit l'AJOUT seul, de CINQ colonnes (jamais la mise à jour ni la suppression) ; robot_reflets garde tous ses droits ; lignes lues et couts_ia restent refusés à `porte` (012).
revoke update, delete, truncate on public.factures_scans from porte;
grant insert (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) on public.factures_scans to porte;   -- seulement ces colonnes : le reste vient des déclencheurs et des valeurs par défaut

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('courrier_rangements', 'source', null, null, false,
   'Le résultat de l''envoi d''une pièce triée vers un autre module (Factures ou BL) : où elle a été rangée, le texte et le lien rendus par Achats, ou l''erreur. Une ligne de plus à chaque essai. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; le dernier rangement d''un tri fait foi ; un seul rangement réussi par tri.'),
  ('achats_bl_recus', 'source', null, null, false,
   'Les bons de livraison reçus depuis le Courrier : le fichier, son nom, sa date de réception et le bordereau d''origine (identifiants seulement). Pas d''expéditeur. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; unique par espace et origine (e-mail et pièce).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 019, 043, 055 et 056 : PAS de poser_listes_fermees() (elle revoit toutes les tables) ; chaque table reçoit ses listes du socle, son « par où » et son identifiant figé.
select public.poser_listes_socle('courrier_rangements');
select public.poser_listes_socle('achats_bl_recus');
select public.poser_liste_tables_journal();
select public.poser_par_ou('courrier_rangements');
select public.poser_par_ou('achats_bl_recus');
select public.poser_id_fige('courrier_rangements');
select public.poser_id_fige('achats_bl_recus');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013) ; personne ne crée ces lignes avec « + » (ajout seul, par une porte).
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
