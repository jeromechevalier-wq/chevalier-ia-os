-- 059 : les PRÉFÉRENCES PAR PERSONNE (spec « vues, listes et onglets de travail », P8, partie base et porte ; décisions D8, D14, D15).
-- PLAN : pas encore appliquée. À installer APRÈS 057 (et après la 058 si elle est fusionnée avant : la 058 est celle de la PR 7b), avec l'accord de Jérôme
-- (base de production : liste d'arrêt de la nuit) et une sauvegarde avant.
-- Aucune table existante n'est modifiée, aucune ligne réécrite. Aucun écran n'est touché : le bouton « Colonnes » et « Enregistrer comme nouvelle vue… » attendent la PR P2.
--
-- Ce que fait ce fichier :
--   1. UNE table du SOCLE (son nom ne cite aucun module : elle servira à tous les écrans de liste), sur le modèle de `favoris_os` (002) :
--        preferences_personnes     une préférence = une ligne : la personne (`utilisateur`, donnée par la porte dans app.utilisateur, jamais par l'écran), le genre
--                                  (`colonnes` = les colonnes choisies d'une liste ; `vue` = une vue nommée), le type de liste (« factures », « negociations »…),
--                                  la clé (`defaut` pour `colonnes` : une seule par liste ; le nom de la vue pour `vue`) et le contenu (un objet JSON de 4 000 caractères au plus).
--      Unique par (espace, personne, genre, type de liste, clé) parmi les lignes non archivées. Rien ne s'efface et rien ne s'écrase : enregistrer une clé qui existe
--      ARCHIVE l'ancienne ligne et en ajoute une nouvelle ; retirer = archiver. L'historique reste dans la base (lignes archivées) et dans le journal.
--      `espace_id` partout (décision D15), journal « qui a fait quoi » et journal automatique posés par poser_socle, registre (source) et mode d'emploi.
--   2. TROIS fonctions SQL (sans « security definer » : règle de 007 ; sans « strict » : un paramètre vide est refusé avec un texte, pas ignoré), seules portes de la table :
--        lister_preferences_personnes(p_type_liste)                           les préférences non archivées de LA personne de l'appel, pour ce type de liste, dans l'ordre de création ;
--        enregistrer_preference_personne(p_genre, p_type_liste, p_cle, p_contenu)   valide, archive l'ancienne ligne de la même clé, ajoute la nouvelle (un seul appel,
--                                                                              une seule transaction, sous un verrou consultatif par clé) ; rend vrai ;
--        retirer_preference_personne(p_genre, p_type_liste, p_cle)             archive la ligne active ; vrai si retirée, faux si rien n'était à retirer (jamais une erreur).
--      Chaque fonction refuse sans identité ou sans espace (« Accès refusé. », acces_base_refuse), et toute autre voie que l'écran (app.par_ou = 'ecran' seulement :
--      n8n et les assistants n'ont pas de personne devant un écran). Elle ne lit et n'écrit que les lignes de la personne de l'appel, dans l'espace de l'appel.
--      L'ISOLEMENT PAR PERSONNE (D14) tient à ces trois fonctions, aux droits et aux listes de la porte (aucune seconde politique de sécurité par ligne : le test 51 en exige UNE seule).
--   3. DROITS par colonnes : rien ne se déduit de 007. Retrait de tous les droits des quatre rôles sur la table, puis seulement :
--        porte             : lecture, AJOUT, et mise à jour de la seule colonne archive_le (retirer = archiver, comme basculer_favori_os) ; ni suppression ni autre colonne ;
--        robot_reflets (n8n), indicateurs (Pilotage), robot_courrier : AUCUN droit sur la table ni sur les trois fonctions.
--      Le rôle robot_lecture (PR 7b, migration 058), s'il existe, n'a lui non plus aucun droit.
--      CONSTAT (signalé à Jérôme, 007 n'est pas corrigée) : un rejeu de 007 SEULE redonne `select, insert, update` à robot_reflets et `select` à indicateurs sur toute table,
--      et `execute` sur toutes les fonctions. Tant que 059 n'est pas rejouée après lui, la table est ouverte à n8n : rejouer 059 EN DERNIER après un rejeu de 007 ou de 012.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en UNE transaction (psql -1, lock_timeout=5s), APRÈS 057 ; après un rejeu de 007 ou 012, rejouer 059 en dernier ;
-- après un rejeu de 009 seule, rejouer 054 à 057 puis 059 ; tout rejeu complet va jusqu'à la DERNIÈRE migration (REGLES.md) ; sur une base qui a déjà des lignes « robot:courrier »,
-- le rejeu complet se joue SANS la variable email_jerome (garde-fou de 054).
-- Rejouable (create … if not exists, on conflict do nothing, droits refaits à chaque rejeu). Verrou pris d'abord : journal_modifications (sa liste de tables est refaite).
-- Prouvée par le test 61_preferences_personnes.sql (et 51, 56, tester-porte.mjs).
-- Retour arrière : aucun script (la spec n'en demande pas) : la table est neuve ; avant toute préférence réelle, « drop table preferences_personnes » et « drop function » des trois
-- fonctions par le compte propriétaire la retirent ; ensuite on ne retire rien (rien ne s'efface, journal jamais effacé).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.preparer_espaces()') is null or to_regprocedure('public.poser_socle(text, boolean, boolean)') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '059 demande le socle (050 : preparer_espaces) et la migration 054 (rôle robot_courrier)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.preferences_personnes (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR de création (cree_le est le même pour tout ce qui s'écrit dans une transaction)
  -- La personne : l'identité donnée par la porte (app.utilisateur), jamais une valeur venue de l'écran. La liste fermée (adresse e-mail) est posée plus bas.
  utilisateur text not null check (char_length(btrim(utilisateur)) > 0),
  genre text not null check (genre in ('colonnes', 'vue')),
  -- Le type de liste (« factures », « negociations »…) et la clé : 1 à 64 caractères, sans espace au début ni à la fin, sans caractère de contrôle.
  type_liste text not null check (char_length(type_liste) between 1 and 64 and type_liste = btrim(type_liste) and type_liste !~ '[\x00-\x1f\x7f]'),
  -- `colonnes` : la clé est toujours « defaut » (une seule préférence de colonnes par liste) ; `vue` : le nom de la vue nommée.
  cle text not null check (char_length(cle) between 1 and 64 and cle = btrim(cle) and cle !~ '[\x00-\x1f\x7f]' and (genre <> 'colonnes' or cle = 'defaut')),
  -- Le contenu : un objet JSON seulement (jamais une liste, un nombre, un texte ni null), 4 000 caractères au plus une fois écrit en texte. Un texte venu de l'écran est rangé
  -- tel quel comme texte (jamais interprété) ; c'est l'écran qui l'échappe à l'affichage.
  contenu jsonb not null check (jsonb_typeof(contenu) = 'object' and char_length(contenu::text) <= 4000)
);
select public.poser_socle('preferences_personnes');
create unique index if not exists preferences_personnes_unique
  on public.preferences_personnes (espace_id, utilisateur, genre, type_liste, cle) where archive_le is null;
create index if not exists preferences_personnes_lecture_idx
  on public.preferences_personnes (espace_id, utilisateur, type_liste, ordre) where archive_le is null;

-- ------------------------------------------------------------------ 2. Les trois fonctions (seules portes de la table)
-- Aucune n'est « security definer » (007) ni « strict » : la porte envoie un null JSON comme NULL SQL, chaque paramètre vide est refusé avec un texte clair.
-- Les colonnes rendues sont préfixées par un alias de table (référence ambiguë en plpgsql : `genre`, `type_liste`, `cle` sont aussi des colonnes de sortie).
create or replace function public.preference_personne_acces() returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_user text := public.utilisateur_courant();
begin
  if v_user is null or public.espace_courant() is null or not coalesce(public.est_personne_valide(v_user), false) then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_base_refuse';
  end if;
  -- Une préférence est celle d'une personne devant son écran : ni n8n ni un assistant (qui n'ont pas de personne devant un écran).
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Les préférences d''une personne se lisent et s''écrivent seulement depuis l''écran' using errcode = 'P0001', detail = 'preference_par_ecran';
  end if;
  return v_user;
end $$;

-- Le contrôle des trois textes (genre, type de liste, clé), commun à enregistrer et à retirer. Rend rien ; refuse avec un texte clair et un detail stable.
create or replace function public.preference_personne_verifier(p_genre text, p_type_liste text, p_cle text) returns void
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if p_genre is null or p_type_liste is null or p_cle is null then
    raise exception 'Préférence : le genre, le type de liste et la clé sont obligatoires (rien de vide)' using errcode = 'P0001', detail = 'preference_parametre_vide';
  end if;
  if p_genre not in ('colonnes', 'vue') then
    raise exception 'Préférence : genre inconnu (« colonnes » ou « vue »)' using errcode = 'P0001', detail = 'preference_genre_inconnu';
  end if;
  if char_length(p_type_liste) not between 1 and 64 or p_type_liste <> btrim(p_type_liste) or p_type_liste ~ '[\x00-\x1f\x7f]' then
    raise exception 'Préférence : le type de liste fait de 1 à 64 caractères, sans espace au début ni à la fin' using errcode = 'P0001', detail = 'preference_type_liste_invalide';
  end if;
  if char_length(p_cle) not between 1 and 64 or p_cle <> btrim(p_cle) or p_cle ~ '[\x00-\x1f\x7f]' then
    raise exception 'Préférence : la clé fait de 1 à 64 caractères, sans espace au début ni à la fin' using errcode = 'P0001', detail = 'preference_cle_invalide';
  end if;
  if p_genre = 'colonnes' and p_cle <> 'defaut' then
    raise exception 'Préférence : pour les colonnes, la clé est toujours « defaut »' using errcode = 'P0001', detail = 'preference_cle_colonnes';
  end if;
end $$;

create or replace function public.lister_preferences_personnes(p_type_liste text) returns table(genre text, type_liste text, cle text, contenu jsonb)
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_user text := public.preference_personne_acces();
begin
  if p_type_liste is null then
    raise exception 'Préférence : le type de liste est obligatoire (rien de vide)' using errcode = 'P0001', detail = 'preference_parametre_vide';
  end if;
  return query
    select p.genre, p.type_liste, p.cle, p.contenu
      from public.preferences_personnes p
     where p.espace_id = public.espace_courant() and p.utilisateur = v_user and p.type_liste = p_type_liste and p.archive_le is null
     order by p.ordre;
end $$;

create or replace function public.enregistrer_preference_personne(p_genre text, p_type_liste text, p_cle text, p_contenu jsonb) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.preference_personne_acces(); v_espace text := public.espace_courant();
begin
  perform public.preference_personne_verifier(p_genre, p_type_liste, p_cle);
  if p_contenu is null then
    raise exception 'Préférence : le contenu est obligatoire (rien de vide)' using errcode = 'P0001', detail = 'preference_parametre_vide';
  end if;
  if jsonb_typeof(p_contenu) <> 'object' then
    raise exception 'Préférence : le contenu doit être un objet (pas une liste, un nombre, un texte ni null)' using errcode = 'P0001', detail = 'preference_contenu_pas_objet';
  end if;
  if char_length(p_contenu::text) > 4000 then
    raise exception 'Préférence : le contenu est trop gros (4 000 caractères au plus)' using errcode = 'P0001', detail = 'preference_contenu_trop_gros';
  end if;
  -- Deux appels au même instant pour la même clé : le second attend la fin du premier (le dernier gagne, aucun ne se heurte à l'unicité).
  perform pg_advisory_xact_lock(hashtextextended('preferences_personnes:' || v_espace || chr(31) || v_user || chr(31) || p_genre || chr(31) || p_type_liste || chr(31) || p_cle, 0));
  -- Même contenu que la ligne active : rien à écrire (ni ligne ni entrée de journal de plus).
  if exists (select 1 from public.preferences_personnes p where p.espace_id = v_espace and p.utilisateur = v_user and p.genre = p_genre and p.type_liste = p_type_liste and p.cle = p_cle and p.archive_le is null and p.contenu = p_contenu) then
    return true;
  end if;
  update public.preferences_personnes p set archive_le = now()
   where p.espace_id = v_espace and p.utilisateur = v_user and p.genre = p_genre and p.type_liste = p_type_liste and p.cle = p_cle and p.archive_le is null;
  insert into public.preferences_personnes (utilisateur, genre, type_liste, cle, contenu) values (v_user, p_genre, p_type_liste, p_cle, p_contenu);
  return true;
end $$;

create or replace function public.retirer_preference_personne(p_genre text, p_type_liste text, p_cle text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_user text := public.preference_personne_acces(); v_espace text := public.espace_courant();
begin
  perform public.preference_personne_verifier(p_genre, p_type_liste, p_cle);
  perform pg_advisory_xact_lock(hashtextextended('preferences_personnes:' || v_espace || chr(31) || v_user || chr(31) || p_genre || chr(31) || p_type_liste || chr(31) || p_cle, 0));
  update public.preferences_personnes p set archive_le = now()
   where p.espace_id = v_espace and p.utilisateur = v_user and p.genre = p_genre and p.type_liste = p_type_liste and p.cle = p_cle and p.archive_le is null;
  return found;   -- vrai si une ligne a été retirée, faux si rien n'était à retirer (jamais une erreur)
end $$;

-- ------------------------------------------------------------------ 3. DROITS : rien ne se déduit de 007
revoke all on public.preferences_personnes from public, porte, robot_reflets, indicateurs, robot_courrier;
-- porte : lecture, ajout, et mise à jour de la SEULE colonne archive_le (retirer = archiver). Ni suppression ni autre colonne.
grant select, insert on public.preferences_personnes to porte;
grant update (archive_le) on public.preferences_personnes to porte;
-- Les fonctions : la porte seule (jamais n8n, Pilotage ni le robot du Courrier ; 007 donne « execute » à tout le monde à chaque rejeu : ce retrait est refait ici).
revoke all on function public.preference_personne_acces() from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on function public.preference_personne_verifier(text, text, text) from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on function public.lister_preferences_personnes(text) from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on function public.enregistrer_preference_personne(text, text, text, jsonb) from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on function public.retirer_preference_personne(text, text, text) from public, porte, robot_reflets, indicateurs, robot_courrier;
grant execute on function public.preference_personne_acces() to porte;
grant execute on function public.preference_personne_verifier(text, text, text) to porte;
grant execute on function public.lister_preferences_personnes(text) to porte;
grant execute on function public.enregistrer_preference_personne(text, text, text, jsonb) to porte;
grant execute on function public.retirer_preference_personne(text, text, text) to porte;
-- Le rôle de lecture de la PR 7b (migration 058), s'il existe : aucun droit non plus.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    execute 'revoke all on public.preferences_personnes from robot_lecture';
    execute 'revoke all on function public.preference_personne_acces() from robot_lecture';
    execute 'revoke all on function public.preference_personne_verifier(text, text, text) from robot_lecture';
    execute 'revoke all on function public.lister_preferences_personnes(text) from robot_lecture';
    execute 'revoke all on function public.enregistrer_preference_personne(text, text, text, jsonb) from robot_lecture';
    execute 'revoke all on function public.retirer_preference_personne(text, text, text) from robot_lecture';
  end if;
end $$;

-- ------------------------------------------------------------------ 4. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('preferences_personnes', 'source', null, null, false,
   'Les préférences d''une personne pour ses listes : les colonnes qu''elle a choisies et ses vues nommées. Chacune ne se lit et ne s''écrit que par la personne elle-même. Rien ne s''efface : une préférence remplacée ou retirée est archivée.',
   'Une préférence se remplace ou se retire par une fonction (l''ancienne ligne est archivée) ; l''unicité (espace, personne, genre, type de liste, clé) parmi les lignes actives tient lieu de clé, aucune clé n''est saisie.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 019, 043, 055 et 056 : PAS de poser_listes_fermees() (elle revoit toutes les tables) ; la table reçoit ses listes du socle, son « par où » et son identifiant figé.
select public.poser_listes_socle('preferences_personnes');
select public.poser_contrainte_liste('preferences_personnes', 'preferences_personnes_utilisateur_liste', 'public.est_personne_valide(utilisateur)');
select public.poser_liste_tables_journal();
select public.poser_par_ou('preferences_personnes');
select public.poser_id_fige('preferences_personnes');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013) ; il se remplit APRÈS les droits (la colonne modifiable se lit sur les droits de la porte).
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
