-- 081 : la BASE du module Prévisionnel (PR 4 ; une entreprise dépose chaque mois son tableau Excel et ses documents, le module prépare la colonne du mois,
-- la personne corrige et valide). Données INVENTÉES dans les tests et les exemples (« Salarié 1 », comptes 6xxxxx / 7xxxxx, montants à partir de 100 €).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord de Jérôme, une sauvegarde avant et une répétition à blanc (comme les autres migrations). Aucune ligne
-- existante n'est touchée, aucune table d'un autre module non plus. Aucune donnée métier n'est écrite ici.
--
-- LE POINT QUI COMPTE : les montants de ce module contiennent des SALAIRES. Seule la porte de la base, par la voie ÉCRAN, peut les lire ou les écrire.
-- La base tient trois verrous, indépendants du code du serveur (qui vérifie la PERSONNE, PR 5) :
--   1. une règle de sécurité par ligne SUPPLÉMENTAIRE sur chaque table (`previsionnel_ecran_seulement`, RESTRICTIVE : elle s'ajoute à `espace_courant`, elle ne la
--      remplace pas) : la ligne n'est visible et écrivable que par le rôle `porte` quand app.par_ou vaut « ecran ». Aucun autre rôle, aucune autre voie (assistant,
--      assistant:claude, n8n…), même en posant lui-même app.par_ou = « ecran » (le rôle ne suffit pas : c'est le rôle ET la voie) ;
--   2. les droits : à la fin du fichier, retrait de tout aux autres rôles, puis seulement select / insert (et update sur six tables) à `porte`. Aucun delete ;
--   3. les fonctions (SECURITY INVOKER) refusent à leur tour si current_user <> 'porte' ou app.par_ou <> 'ecran' (détail `voie_refusee`).
-- La base ne connaît AUCUNE liste de personnes : « qui a le droit » est le travail du serveur (PR 5). Elle garde seulement qui a agi, quand, et par où.
--
-- PAS DE JOURNAL AUTOMATIQUE (exception NOMMÉE `previsionnel_%` à la règle 7, test 01) : journal_modifications est lu par d'autres rôles ; un journal automatique y
-- copierait les salaires. L'histoire est tenue par les tables elles-mêmes : cinq tables en AJOUT SEUL (fichiers, soldes, valeurs lues, changements, confirmations)
-- et, sur les autres, des colonnes « qui / quand » (valide_par / valide_le, retire_par / retire_le, repondu_par / repondu_le, modifie_par / modifie_le).
--
-- Règles de données (décisions de Jérôme, PR 4) :
--   * montants en EUROS, numeric(14,2) (règle 10 : jamais bigint ; la conversion centimes <-> euros se fait au bord, dans la porte) ; plus de 12 chiffres avant la virgule
--     ou plus de 2 décimales : refusé (`montant_invalide`) ;
--   * une valeur LUE (dans un document) n'est jamais écrasée : un changement s'AJOUTE dans previsionnel_changements (ancienne et nouvelle valeur, genre, qui, quand,
--     mois, ligne, par où, origine). « Revenir à la valeur lue » ajoute un changement de genre `retour_valeur_lue` ;
--   * un chiffre retouché par le client dans son Excel est gardé tout de suite au redépôt (genre `fichier_client`) ; ensuite un récapitulatif propose « C'est bon »
--     ou « Revenir à l'ancien » (previsionnel_confirmations) ; sans réponse, son chiffre reste ;
--   * on AVERTIT, on ne bloque pas : mois validé, valeur changée entre-temps, doublon… sont des avertissements rendus par les fonctions ({ ok, avertissements }) ;
--   * calculs simples en base seulement (la vue v_previsionnel_cases) : la règle métier plus fine vit dans le code (PR 5).
-- n8n et les assistants n'ont AUCUN accès à ce module.
--
-- Ce que fait ce fichier :
--   1. onze tables (préfixe previsionnel_) : fichiers, rubriques, lignes, mois, documents, soldes, valeurs_lues, changements, confirmations, correspondances, questions ;
--   2. la vue v_previsionnel_cases (la valeur courante de chaque case : ligne x mois) ;
--   3. les fonctions de listes fermées (liste_previsionnel_*) et les fonctions du module (previsionnel_*), toutes SECURITY INVOKER ;
--   4. registre, listes fermées, « par où », identifiant figé, mode d'emploi ; droits.
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. APRÈS un rejeu de 007 (qui redonne `select, insert, update` à porte et robot_reflets, `select` à indicateurs et
-- `execute` aux trois), REJOUER 081 : elle retire de nouveau tout ce qui ne doit pas y être (et la règle de sécurité par ligne empêche déjà toute lecture).
-- Rejouable (create … if not exists, create or replace, droits recalculés). Prouvée par le test 81_previsionnel.sql.
-- Retour arrière : aucun script. Avant tout dépôt réel, « drop table previsionnel_… » par le compte propriétaire retire les tables ; après un dépôt, on ne retire rien.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.est_par_ou_valide(text)') is null or to_regprocedure('public.preparer_espaces()') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null then
    raise exception '081 demande les migrations 009, 013 et 050';
  end if;
  if not exists (select 1 from pg_roles where rolname in ('robot_courrier')) or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '081 demande les migrations 054 et 058 (rôles robot_courrier et robot_lecture)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes fermées (fonctions immuables, sans lecture de table ; exécutables par porte ET robot_reflets, test 11)
create or replace function public.liste_previsionnel_etats_mois() returns text[] language sql immutable parallel safe as $$ select array['ouvert', 'valide']::text[] $$;
create or replace function public.liste_previsionnel_roles_rubriques() returns text[] language sql immutable parallel safe as
$$ select array['salaires_bruts', 'charges_salaires', 'administratif', 'autre']::text[] $$;
create or replace function public.liste_previsionnel_etats_lignes() returns text[] language sql immutable parallel safe as $$ select array['active', 'partie']::text[] $$;
create or replace function public.liste_previsionnel_genres_documents() returns text[] language sql immutable parallel safe as $$ select array['bulletin', 'balance']::text[] $$;
create or replace function public.liste_previsionnel_etats_documents() returns text[] language sql immutable parallel safe as
$$ select array['actif', 'retire', 'ecarte_doublon', 'autre_mois']::text[] $$;
create or replace function public.liste_previsionnel_lecteurs() returns text[] language sql immutable parallel safe as $$ select array['code', 'ia']::text[] $$;
create or replace function public.liste_previsionnel_genres_changements() returns text[] language sql immutable parallel safe as
$$ select array['saisie', 'correction', 'retour_valeur_lue', 'fichier_client', 'retour_ancien', 'doublon_tranche']::text[] $$;
create or replace function public.liste_previsionnel_origines() returns text[] language sql immutable parallel safe as
$$ select array['document', 'main', 'fichier_client', 'vide']::text[] $$;
create or replace function public.liste_previsionnel_reponses() returns text[] language sql immutable parallel safe as $$ select array['c_est_bon', 'revenir']::text[] $$;
create or replace function public.liste_previsionnel_genres_correspondances() returns text[] language sql immutable parallel safe as $$ select array['compte', 'matricule']::text[] $$;
create or replace function public.liste_previsionnel_genres_questions() returns text[] language sql immutable parallel safe as
$$ select array['correction_ou_nouveau_chiffre', 'compte_inconnu', 'matricule_inconnu', 'document_autre_mois', 'doublon_possible', 'ligne_disparue', 'autre']::text[] $$;
create or replace function public.liste_previsionnel_gestes_mois() returns text[] language sql immutable parallel safe as $$ select array['valide', 'rouvert']::text[] $$;
create or replace function public.liste_previsionnel_etats_questions() returns text[] language sql immutable parallel safe as
$$ select array['ouverte', 'repondue', 'sans_objet']::text[] $$;

-- ------------------------------------------------------------------ 2. Les tables
-- Un montant : euros, numeric(14,2), 12 chiffres au plus avant la virgule (999 999 999 999,99 €).

-- 2.1 Les fichiers Excel déposés (ajout seul ; le fichier « en cours » est le dernier de l'année).
create table if not exists public.previsionnel_fichiers (
  id uuid primary key default gen_random_uuid(),
  annee integer not null check (annee between 2000 and 2100),
  nom text not null check (char_length(btrim(nom)) between 1 and 255 and nom !~ '[\x01-\x1f\x7f]'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  chemin text not null check (char_length(chemin) <= 300 and chemin ~ '^previsionnel/[A-Za-z0-9_-][A-Za-z0-9._/-]*$' and chemin !~ '\.\.'),
  taille_octets bigint not null check (taille_octets >= 0),
  cases_changees_client integer not null default 0 check (cases_changees_client between 0 and 100000)   -- cases que le client a retouchées dans son Excel
);
select public.poser_socle('previsionnel_fichiers', true, false);
create index if not exists previsionnel_fichiers_annee_idx on public.previsionnel_fichiers (espace_id, annee, cree_le desc);

-- 2.2 Les rubriques (les grands blocs du tableau).
create table if not exists public.previsionnel_rubriques (
  id uuid primary key default gen_random_uuid(),
  annee integer not null check (annee between 2000 and 2100),
  cle text not null check (cle ~ '^[a-z0-9_]{1,40}$'),
  titre text not null check (char_length(btrim(titre)) between 1 and 200 and titre !~ '[\x01-\x1f\x7f]'),
  role text not null,
  ordre integer not null default 0 check (ordre between 0 and 100000)
);
select public.poser_socle('previsionnel_rubriques', true, false);
create unique index if not exists previsionnel_rubriques_cle_un on public.previsionnel_rubriques (espace_id, annee, cle);

-- 2.3 Les lignes du tableau. `calculee` : somme ou formule du tableau (jamais saisie). `partie` : la ligne a disparu du tableau du client (on la garde).
create table if not exists public.previsionnel_lignes (
  id uuid primary key default gen_random_uuid(),
  annee integer not null check (annee between 2000 and 2100),
  cle text not null check (cle ~ '^[a-z0-9_]{1,60}$'),
  rubrique_id uuid not null,
  libelle text not null check (char_length(btrim(libelle)) between 1 and 200 and libelle !~ '[\x01-\x1f\x7f]'),
  compte text check (compte is null or compte ~ '^[0-9]{2,12}$'),
  calculee boolean not null default false,
  etat text not null default 'active',
  ordre integer not null default 0 check (ordre between 0 and 100000)
);
select public.poser_socle('previsionnel_lignes', true, false);
create unique index if not exists previsionnel_lignes_cle_un on public.previsionnel_lignes (espace_id, annee, cle);
create index if not exists previsionnel_lignes_rubrique_idx on public.previsionnel_lignes (espace_id, rubrique_id, ordre);

-- 2.4 Les mois (ouvert ou validé). Un mois validé reste modifiable : on avertit, `modifie_apres_validation` le dit. valide_le / valide_par gardent la DERNIÈRE validation.
create table if not exists public.previsionnel_mois (
  id uuid primary key default gen_random_uuid(),
  annee integer not null check (annee between 2000 and 2100),
  mois integer not null check (mois between 1 and 12),
  etat text not null default 'ouvert',
  valide_le timestamptz,
  valide_par text,
  modifie_apres_validation boolean not null default false,
  constraint previsionnel_mois_valide_coherent check ((valide_le is null) = (valide_par is null)),
  constraint previsionnel_mois_etat_valide check (etat <> 'valide' or valide_le is not null)
);
select public.poser_socle('previsionnel_mois', true, false);
create unique index if not exists previsionnel_mois_un on public.previsionnel_mois (espace_id, annee, mois);

-- 2.5 Les documents (bulletins de paie, balances) : jamais supprimés ; un document retiré garde sa ligne (retire_le / retire_par).
create table if not exists public.previsionnel_documents (
  id uuid primary key default gen_random_uuid(),
  genre text not null,
  nom text not null check (char_length(btrim(nom)) between 1 and 255 and nom !~ '[\x01-\x1f\x7f]'),
  empreinte text not null check (empreinte ~ '^[0-9a-f]{64}$'),
  chemin text not null check (char_length(chemin) <= 300 and chemin ~ '^previsionnel/[A-Za-z0-9_-][A-Za-z0-9._/-]*$' and chemin !~ '\.\.'),
  mime text check (mime is null or (char_length(mime) between 1 and 127 and mime !~ '[\x01-\x1f\x7f]')),
  etat text not null default 'actif',
  periode date check (periode is null or extract(day from periode) = 1),                       -- le mois du document, au premier jour du mois
  matricule_lu text check (matricule_lu is null or matricule_lu ~ '^[A-Za-z0-9._-]{1,30}$'),   -- lu sur un bulletin
  retire_le timestamptz,
  retire_par text,
  constraint previsionnel_documents_retire_coherent check ((retire_le is null) = (retire_par is null) and ((etat = 'retire') = (retire_le is not null)))
);
select public.poser_socle('previsionnel_documents', true, false);
create index if not exists previsionnel_documents_empreinte_idx on public.previsionnel_documents (espace_id, empreinte);
create index if not exists previsionnel_documents_periode_idx on public.previsionnel_documents (espace_id, periode);

-- 2.6 Les soldes d'une balance (ajout seul) : seuls les comptes de charges (6) et de produits (7) sont gardés.
create table if not exists public.previsionnel_soldes (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  compte text not null check (compte ~ '^[67][0-9]{1,11}$'),
  debit numeric(14,2) not null default 0 check (debit between 0 and 999999999999.99),
  credit numeric(14,2) not null default 0 check (credit between 0 and 999999999999.99)
);
select public.poser_socle('previsionnel_soldes', true, false);
create unique index if not exists previsionnel_soldes_un on public.previsionnel_soldes (espace_id, document_id, compte);

-- 2.7 Les valeurs LUES (ajout seul, jamais écrasées). Pour une balance : le document du mois et celui du mois précédent, leurs deux soldes, les comptes additionnés.
create table if not exists public.previsionnel_valeurs_lues (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                              -- ordre SÛR des lectures (deux dans la même milliseconde gardent leur ordre)
  ligne_id uuid not null,
  mois integer not null check (mois between 1 and 12),
  montant numeric(14,2) not null check (montant between -999999999999.99 and 999999999999.99),
  lecteur text not null,
  modele text check (modele is null or (char_length(modele) between 1 and 100 and modele !~ '[\x01-\x1f\x7f]')),   -- le modèle d'IA, s'il y en a un
  page integer check (page is null or page between 1 and 10000),
  position_page integer check (position_page is null or position_page between 0 and 100000),
  document_id uuid not null,
  document_precedent_id uuid,
  solde_id uuid,
  solde_precedent_id uuid,
  comptes text[],
  constraint previsionnel_valeurs_lues_comptes check (comptes is null or array_to_string(comptes, ',') ~ '^[67][0-9]{1,11}(,[67][0-9]{1,11})*$')
);
select public.poser_socle('previsionnel_valeurs_lues', true, false);
create index if not exists previsionnel_valeurs_lues_case_idx on public.previsionnel_valeurs_lues (espace_id, ligne_id, mois, ordre desc);

-- 2.8 Les changements de montant (ajout seul : ni UPDATE ni DELETE). qui = cree_par, quand = cree_le, par où = par_ou (remplis par la base).
-- `nouvelle` vide (null) = la case est vidée. `origine` = d'où vient la NOUVELLE valeur ; `origine_avant` = d'où venait l'ancienne.
-- Une origine « document » ou « vide » veut dire : la case suit de nouveau la valeur lue du document actif.
create table if not exists public.previsionnel_changements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  ligne_id uuid not null,
  mois integer not null check (mois between 1 and 12),
  ancienne numeric(14,2) check (ancienne is null or ancienne between -999999999999.99 and 999999999999.99),
  nouvelle numeric(14,2) check (nouvelle is null or nouvelle between -999999999999.99 and 999999999999.99),
  genre text not null,
  origine text not null,
  origine_avant text not null,
  document_id uuid,
  fichier_id uuid                                                         -- pour un changement venu du fichier du client : le fichier Excel déposé
);
select public.poser_socle('previsionnel_changements', true, false);
create index if not exists previsionnel_changements_case_idx on public.previsionnel_changements (espace_id, ligne_id, mois, ordre desc);

-- 2.9 Les réponses au récapitulatif du fichier du client (ajout seul) : une seule réponse par changement.
create table if not exists public.previsionnel_confirmations (
  id uuid primary key default gen_random_uuid(),
  changement_id uuid not null,
  reponse text not null
);
select public.poser_socle('previsionnel_confirmations', true, false);
create unique index if not exists previsionnel_confirmations_un on public.previsionnel_confirmations (espace_id, changement_id);

-- 2.10 Les correspondances : compte comptable → ligne, matricule → ligne, à partir d'une année ; archivées, jamais supprimées.
create table if not exists public.previsionnel_correspondances (
  id uuid primary key default gen_random_uuid(),
  genre text not null,
  cle text not null check (cle ~ '^[A-Za-z0-9._-]{1,30}$'),
  ligne_id uuid not null,
  annee_debut integer not null check (annee_debut between 2000 and 2100)
);
select public.poser_socle('previsionnel_correspondances', true, false);
create unique index if not exists previsionnel_correspondances_un on public.previsionnel_correspondances (espace_id, genre, cle, annee_debut) where archive_le is null;

-- 2.11 Les questions posées à la personne (une case corrigée qui reçoit un nouveau chiffre, un compte inconnu…).
create table if not exists public.previsionnel_questions (
  id uuid primary key default gen_random_uuid(),
  genre text not null,
  objet text not null check (char_length(btrim(objet)) between 1 and 120 and objet !~ '[\x01-\x1f\x7f]'),
  texte text not null check (char_length(btrim(texte)) between 1 and 500 and texte !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  ligne_id uuid,
  mois integer check (mois is null or mois between 1 and 12),
  etat text not null default 'ouverte',
  reponse jsonb,
  repondu_le timestamptz,
  repondu_par text,
  constraint previsionnel_questions_repondu_coherent check ((repondu_le is null) = (repondu_par is null) and ((etat = 'ouverte') = (repondu_le is null)))
);
select public.poser_socle('previsionnel_questions', true, false);
create unique index if not exists previsionnel_questions_une_ouverte on public.previsionnel_questions (espace_id, ligne_id, mois, genre)
  where etat = 'ouverte' and ligne_id is not null and mois is not null;
create index if not exists previsionnel_questions_etat_idx on public.previsionnel_questions (espace_id, etat);

-- 2.12 Les gestes sur les mois (ajout seul) : validé, rouvert ; qui = cree_par, quand = cree_le, par où = par_ou. Garde l'histoire que previsionnel_mois (dernière validation) écrase.
create table if not exists public.previsionnel_gestes_mois (
  id uuid primary key default gen_random_uuid(),
  annee integer not null check (annee between 2000 and 2100),
  mois integer not null check (mois between 1 and 12),
  geste text not null
);
select public.poser_socle('previsionnel_gestes_mois', true, false);
create index if not exists previsionnel_gestes_mois_idx on public.previsionnel_gestes_mois (espace_id, annee, mois, cree_le desc);

-- Les liens entre tables (toujours avec espace_id : un lien ne peut viser une ligne d'un autre espace).
do $$
declare
  v_liens text[][] := array[
    ['previsionnel_lignes', 'rubrique_id', 'previsionnel_rubriques'],
    ['previsionnel_soldes', 'document_id', 'previsionnel_documents'],
    ['previsionnel_valeurs_lues', 'ligne_id', 'previsionnel_lignes'],
    ['previsionnel_valeurs_lues', 'document_id', 'previsionnel_documents'],
    ['previsionnel_valeurs_lues', 'document_precedent_id', 'previsionnel_documents'],
    ['previsionnel_valeurs_lues', 'solde_id', 'previsionnel_soldes'],
    ['previsionnel_valeurs_lues', 'solde_precedent_id', 'previsionnel_soldes'],
    ['previsionnel_changements', 'ligne_id', 'previsionnel_lignes'],
    ['previsionnel_changements', 'document_id', 'previsionnel_documents'],
    ['previsionnel_changements', 'fichier_id', 'previsionnel_fichiers'],
    ['previsionnel_confirmations', 'changement_id', 'previsionnel_changements'],
    ['previsionnel_correspondances', 'ligne_id', 'previsionnel_lignes'],
    ['previsionnel_questions', 'ligne_id', 'previsionnel_lignes']];
  i integer;
begin
  for i in 1 .. array_length(v_liens, 1) loop
    if not exists (select 1 from pg_constraint where conrelid = ('public.' || v_liens[i][1])::regclass and conname = v_liens[i][1] || '_' || v_liens[i][2] || '_fk') then
      execute format('alter table public.%I add constraint %I foreign key (espace_id, %I) references public.%I (espace_id, id)',
                     v_liens[i][1], v_liens[i][1] || '_' || v_liens[i][2] || '_fk', v_liens[i][2], v_liens[i][3]);
    end if;
  end loop;
end $$;

-- Qui a validé et quand ne s'écrit que par previsionnel_valider_mois (la fonction pose une marque locale à la transaction, puis la retire) : le mode d'emploi dit « non » pour
-- ces deux champs, comme pour les autres « qui / quand » écrits par une fonction.
create or replace function public.previsionnel_mois_cadenas() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.previsionnel_porte', true), '') = '1' then return new; end if;
  if (tg_op = 'INSERT' and (new.valide_le is not null or new.valide_par is not null or new.etat = 'valide'))
     or (tg_op = 'UPDATE' and (new.valide_le is distinct from old.valide_le or new.valide_par is distinct from old.valide_par)) then
    raise exception 'La validation d''un mois s''écrit par previsionnel_valider_mois seulement' using errcode = 'P0001', detail = 'validation_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists previsionnel_mois_cadenas on public.previsionnel_mois;
create trigger previsionnel_mois_cadenas before insert or update on public.previsionnel_mois for each row execute function public.previsionnel_mois_cadenas();

-- Les six tables en ajout seul : aucune ligne ne se modifie (le déclencheur refuse, même pour le compte propriétaire sans sécurité par ligne).
do $$
declare t text;
begin
  foreach t in array array['previsionnel_fichiers', 'previsionnel_soldes', 'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_gestes_mois'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ajout_seul', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.ajout_seul()', t || '_ajout_seul', t);
  end loop;
end $$;

-- Durcissement : jamais de journal automatique sur ces tables (un rejeu de poser_socle(…, true, true) par erreur y copierait les salaires).
do $$
declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'previsionnel\_%' loop
    execute format('drop trigger if exists zz_socle_journal on public.%I', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. La règle « écran seulement » (RESTRICTIVE : elle s'ajoute à espace_courant, qui reste la seule règle permissive)
do $$
declare t text;
begin
  foreach t in array array['previsionnel_fichiers', 'previsionnel_rubriques', 'previsionnel_lignes', 'previsionnel_mois', 'previsionnel_documents', 'previsionnel_soldes',
                           'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_correspondances', 'previsionnel_questions', 'previsionnel_gestes_mois'] loop
    execute format('drop policy if exists previsionnel_ecran_seulement on public.%I', t);
    execute format($p$create policy previsionnel_ecran_seulement on public.%I as restrictive for all to public
      using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')
      with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')$p$, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. La vue des cases (ligne x mois) : la valeur courante
-- Valeur courante : le dernier changement (ordre le plus grand) ; sauf si son origine est « document » ou « vide » (retour à la valeur lue) : alors la valeur lue du
-- document ACTIF (la plus récente dont le document, et celui du mois précédent s'il y en a un, sont actifs). Sans changement : la valeur lue du document actif.
-- Un document retiré ne compte plus ; un changement à la main ou du fichier du client reste.
create or replace view public.v_previsionnel_cases with (security_invoker = true) as
select b.ligne_id, b.annee, b.ligne_cle, b.mois, b.montant,
       case when b.montant is null then 'vide'
            when b.dernier_origine is null or b.dernier_origine in ('document', 'vide') then 'document'
            else b.dernier_origine end as origine,
       b.valeur_lue, b.valeur_lue_id, b.nb_changements, b.dernier_changement_id, b.dernier_genre, b.dernier_origine,
       (b.nb_changements > 0 or b.valeur_lue is not null) as connue,
       b.question_ouverte
  from (
    select l.id as ligne_id, l.annee, l.cle as ligne_cle, m.mois,
           case when d.id is null or d.origine in ('document', 'vide') then lu.montant else d.nouvelle end as montant,
           lu.montant as valeur_lue, lu.id as valeur_lue_id,
           (select count(*) from public.previsionnel_changements c where c.espace_id = l.espace_id and c.ligne_id = l.id and c.mois = m.mois) as nb_changements,
           d.id as dernier_changement_id, d.genre as dernier_genre, d.origine as dernier_origine,
           exists (select 1 from public.previsionnel_questions q
                    where q.espace_id = l.espace_id and q.ligne_id = l.id and q.mois = m.mois and q.etat = 'ouverte' and q.archive_le is null) as question_ouverte
      from public.previsionnel_lignes l
     cross join generate_series(1, 12) as m(mois)
      left join lateral (
        select c.id, c.genre, c.origine, c.nouvelle
          from public.previsionnel_changements c
         where c.espace_id = l.espace_id and c.ligne_id = l.id and c.mois = m.mois
         order by c.ordre desc limit 1) d on true
      left join lateral (
        select v.id, v.montant
          from public.previsionnel_valeurs_lues v
          join public.previsionnel_documents d1 on d1.espace_id = v.espace_id and d1.id = v.document_id and d1.etat = 'actif'
          left join public.previsionnel_documents d2 on d2.espace_id = v.espace_id and d2.id = v.document_precedent_id
         where v.espace_id = l.espace_id and v.ligne_id = l.id and v.mois = m.mois
           and (v.document_precedent_id is null or d2.etat = 'actif')
         order by v.ordre desc limit 1) lu on true
     where l.archive_le is null) b;

-- ------------------------------------------------------------------ 5. Les fonctions du module (SECURITY INVOKER : elles agissent avec les droits de l'appelant)
-- Chacune commence par previsionnel_voie_ecran() : refuse si current_user <> 'porte' ou app.par_ou <> 'ecran'. Elles rendent { ok, avertissements, … }.
create or replace function public.previsionnel_voie_ecran() returns void
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if current_user <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Le prévisionnel s''ouvre par l''écran seulement' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
end $$;

-- Contrôle commun d'un montant : euros, 12 chiffres avant la virgule au plus, 2 décimales au plus (NaN refusé) ; p_negatif_ok = faux pour un débit ou un crédit.
create or replace function public.previsionnel_controle_montant(p numeric, p_negatif_ok boolean default true) returns void
language plpgsql immutable
set search_path = public, pg_temp as $$
begin
  if p is not null and (p = 'NaN'::numeric or p > 999999999999.99 or p < -999999999999.99 or p <> round(p, 2) or (not p_negatif_ok and p < 0)) then
    raise exception 'Montant invalide (12 chiffres avant la virgule au plus, 2 après)' using errcode = 'P0001', detail = 'montant_invalide';
  end if;
end $$;

-- D'où venait la valeur d'avant : le dernier changement à la main ou du fichier du client, MÊME si la case a été vidée ; sinon l'origine affichée par la vue.
create or replace function public.previsionnel_origine_avant(p_dernier_origine text, p_origine text) returns text
language sql immutable
set search_path = public, pg_temp as $$
  select case when p_dernier_origine in ('main', 'fichier_client') then p_dernier_origine else p_origine end
$$;

-- Ajoute un fichier Excel déposé (ajout seul).
create or replace function public.previsionnel_ajouter_fichier(p_annee integer, p_nom text, p_sha256 text, p_chemin text, p_taille bigint, p_cases_changees integer default 0)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_av text[] := array[]::text[]; v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  if exists (select 1 from public.previsionnel_fichiers where annee = p_annee and sha256 = p_sha256) then v_av := array_append(v_av, 'fichier_deja_depose'); end if;
  insert into public.previsionnel_fichiers (annee, nom, sha256, chemin, taille_octets, cases_changees_client)
  values (p_annee, p_nom, p_sha256, p_chemin, p_taille, coalesce(p_cases_changees, 0)) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'fichier_id', v_id);
end $$;

-- Ajoute ou met à jour une rubrique (le redépôt d'un tableau peut changer un titre ou un ordre).
create or replace function public.previsionnel_ajouter_rubrique(p_annee integer, p_cle text, p_titre text, p_role text, p_ordre integer default 0)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  insert into public.previsionnel_rubriques (annee, cle, titre, role, ordre) values (p_annee, p_cle, p_titre, p_role, coalesce(p_ordre, 0))
  on conflict (espace_id, annee, cle) do update set titre = excluded.titre, role = excluded.role, ordre = excluded.ordre, archive_le = null, archive_par = null
  returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb, 'rubrique_id', v_id);
end $$;

-- Ajoute ou met à jour une ligne du tableau (rendue « active » si elle revient).
create or replace function public.previsionnel_ajouter_ligne(p_annee integer, p_cle text, p_rubrique_cle text, p_libelle text, p_compte text default null,
                                                           p_calculee boolean default false, p_ordre integer default 0)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_rub uuid; v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  select id into v_rub from public.previsionnel_rubriques where annee = p_annee and cle = p_rubrique_cle and archive_le is null;
  if v_rub is null then
    raise exception 'Rubrique introuvable' using errcode = 'P0001', detail = 'rubrique_introuvable';
  end if;
  insert into public.previsionnel_lignes (annee, cle, rubrique_id, libelle, compte, calculee, ordre)
  values (p_annee, p_cle, v_rub, p_libelle, p_compte, coalesce(p_calculee, false), coalesce(p_ordre, 0))
  on conflict (espace_id, annee, cle) do update set rubrique_id = excluded.rubrique_id, libelle = excluded.libelle, compte = excluded.compte,
    calculee = excluded.calculee, ordre = excluded.ordre, etat = 'active'
  returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb, 'ligne_id', v_id);
end $$;

-- Change l'état d'une ligne (active ou partie).
create or replace function public.previsionnel_changer_etat_ligne(p_ligne uuid, p_etat text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_l public.previsionnel_lignes%rowtype; v_av text[] := array[]::text[];
begin
  perform public.previsionnel_voie_ecran();
  select * into v_l from public.previsionnel_lignes where id = p_ligne for update;
  if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
  if v_l.archive_le is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
  if p_etat is null or p_etat <> all (public.liste_previsionnel_etats_lignes()) then
    raise exception 'État de ligne inconnu' using errcode = 'P0001', detail = 'etat_inconnu';
  end if;
  if v_l.etat = p_etat then v_av := array_append(v_av, 'etat_inchange'); end if;
  update public.previsionnel_lignes set etat = p_etat where id = p_ligne;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av));
end $$;

-- Ajoute un document. Si un document actif a déjà la même empreinte, le nouveau est gardé mais écarté (« ecarte_doublon ») : rien n'est refusé, rien n'est perdu.
create or replace function public.previsionnel_ajouter_document(p_genre text, p_nom text, p_empreinte text, p_chemin text, p_mime text default null,
                                                              p_periode date default null, p_matricule text default null, p_etat text default 'actif')
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_av text[] := array[]::text[]; v_etat text := coalesce(p_etat, 'actif'); v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  if v_etat not in ('actif', 'autre_mois') then
    raise exception 'État de départ d''un document : actif ou autre_mois' using errcode = 'P0001', detail = 'etat_refuse';
  end if;
  if exists (select 1 from public.previsionnel_documents where empreinte = p_empreinte and etat = 'actif') then
    v_etat := 'ecarte_doublon';
    v_av := array_append(v_av, 'doublon_ecarte');
  elsif v_etat = 'autre_mois' then
    v_av := array_append(v_av, 'autre_mois');
  end if;
  insert into public.previsionnel_documents (genre, nom, empreinte, chemin, mime, etat, periode, matricule_lu)
  values (p_genre, p_nom, p_empreinte, p_chemin, p_mime, v_etat, p_periode, p_matricule) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'document_id', v_id, 'etat', v_etat);
end $$;

-- Retire un document (il reste en base : retire_le, retire_par). Ses valeurs lues ne comptent plus ; un changement à la main reste.
create or replace function public.previsionnel_retirer_document(p_document uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.previsionnel_documents%rowtype; v_av text[] := array[]::text[]; v_m public.previsionnel_mois%rowtype;
begin
  perform public.previsionnel_voie_ecran();
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Un document se retire au nom d''une personne' using errcode = 'P0001', detail = 'personne_requise';
  end if;
  select * into v_d from public.previsionnel_documents where id = p_document for update;
  if not found then raise exception 'Document introuvable' using errcode = 'P0001', detail = 'document_introuvable'; end if;
  if v_d.etat = 'retire' then
    return jsonb_build_object('ok', true, 'avertissements', '["deja_retire"]'::jsonb);
  end if;
  update public.previsionnel_documents set etat = 'retire', retire_le = now(), retire_par = public.utilisateur_courant() where id = p_document;
  if v_d.periode is not null then
    select * into v_m from public.previsionnel_mois
     where annee = extract(year from v_d.periode)::integer and mois = extract(month from v_d.periode)::integer for update;
    if found and v_m.etat = 'valide' then
      v_av := array_append(v_av, 'mois_valide');
      update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
    end if;
  end if;
  -- Les mois dont une valeur lue vient de ce document (ou le précédait) : validés → on le note et on avertit.
  for v_m in
    select m.* from public.previsionnel_mois m
     where m.etat = 'valide'
       and exists (select 1 from public.previsionnel_valeurs_lues vl
                     join public.previsionnel_lignes l on l.id = vl.ligne_id and l.espace_id = vl.espace_id
                    where vl.mois = m.mois and l.annee = m.annee
                      and (vl.document_id = p_document or vl.document_precedent_id = p_document))
     for update of m
  loop
    if not ('mois_valide' = any (v_av)) then v_av := array_append(v_av, 'mois_valide'); end if;
    update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
  end loop;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av));
end $$;

-- Ajoute un solde de balance (ajout seul).
create or replace function public.previsionnel_ajouter_solde(p_document uuid, p_compte text, p_debit numeric, p_credit numeric) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  if p_compte is null or p_compte !~ '^[67][0-9]{1,11}$' then
    raise exception 'Seuls les comptes de classe 6 et 7 sont gardés' using errcode = 'P0001', detail = 'compte_hors_classes_6_7';
  end if;
  perform public.previsionnel_controle_montant(p_debit, false);
  perform public.previsionnel_controle_montant(p_credit, false);
  insert into public.previsionnel_soldes (document_id, compte, debit, credit) values (p_document, p_compte, coalesce(p_debit, 0), coalesce(p_credit, 0)) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb, 'solde_id', v_id);
end $$;

-- Ajoute une valeur lue (jamais écrasée). Si la case a été corrigée à la main (ou par le fichier du client) et que le nouveau chiffre diffère de la correction et de
-- la valeur lue d'avant : la correction est GARDÉE et une question est posée (« garder la correction ou prendre le nouveau chiffre ? »).
create or replace function public.previsionnel_ajouter_valeur_lue(p_ligne uuid, p_mois integer, p_montant numeric, p_document uuid, p_lecteur text,
                                                                p_modele text default null, p_page integer default null, p_position integer default null,
                                                                p_document_precedent uuid default null, p_solde uuid default null, p_solde_precedent uuid default null,
                                                                p_comptes text[] default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_av text[] := array[]::text[]; v_l public.previsionnel_lignes%rowtype; v_m public.previsionnel_mois%rowtype;
  v_avant record; v_apres record; v_id uuid; v_doc_etat text;
begin
  perform public.previsionnel_voie_ecran();
  if p_mois is null or p_mois not between 1 and 12 then raise exception 'Mois invalide' using errcode = 'P0001', detail = 'mois_invalide'; end if;
  if p_montant is null then raise exception 'Montant invalide' using errcode = 'P0001', detail = 'montant_invalide'; end if;
  perform public.previsionnel_controle_montant(p_montant);
  select * into v_l from public.previsionnel_lignes where id = p_ligne for update;
  if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
  if v_l.archive_le is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
  select etat into v_doc_etat from public.previsionnel_documents where id = p_document;
  if v_doc_etat is null then raise exception 'Document introuvable' using errcode = 'P0001', detail = 'document_introuvable'; end if;
  if v_doc_etat <> 'actif' then v_av := array_append(v_av, 'document_pas_actif'); end if;
  select * into v_avant from public.v_previsionnel_cases where ligne_id = p_ligne and mois = p_mois;
  insert into public.previsionnel_valeurs_lues (ligne_id, mois, montant, lecteur, modele, page, position_page, document_id, document_precedent_id, solde_id, solde_precedent_id, comptes)
  values (p_ligne, p_mois, p_montant, p_lecteur, p_modele, p_page, p_position, p_document, p_document_precedent, p_solde, p_solde_precedent, p_comptes) returning id into v_id;
  select * into v_apres from public.v_previsionnel_cases where ligne_id = p_ligne and mois = p_mois;
  -- Une case tenue à la main : on garde la correction, on demande.
  if v_avant.dernier_origine in ('main', 'fichier_client') and v_doc_etat = 'actif'
     and p_montant is distinct from v_avant.montant and p_montant is distinct from v_avant.valeur_lue then
    if not exists (select 1 from public.previsionnel_questions where ligne_id = p_ligne and mois = p_mois and genre = 'correction_ou_nouveau_chiffre' and etat = 'ouverte') then
      insert into public.previsionnel_questions (genre, objet, texte, ligne_id, mois)
      values ('correction_ou_nouveau_chiffre', 'case', 'Un nouveau document donne un autre chiffre pour cette case : garder la correction ou prendre le nouveau chiffre ?', p_ligne, p_mois);
    end if;
    v_av := array_append(v_av, 'question_posee');
  end if;
  -- Un mois validé dont le chiffre affiché change : on avertit et on le note.
  if v_apres.montant is distinct from v_avant.montant then
    select * into v_m from public.previsionnel_mois where annee = v_l.annee and mois = p_mois for update;
    if found and v_m.etat = 'valide' then
      v_av := array_append(v_av, 'mois_valide');
      update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'valeur_lue_id', v_id);
end $$;

-- Change le montant d'une case. p_genre : saisie, correction, fichier_client ou doublon_tranche (les retours ont leur propre fonction).
-- L'ancienne valeur est LUE ICI, sous verrou de la ligne ; si p_ancienne_vue (ce que la personne voyait) diffère, on enregistre avec la vraie et on avertit
-- « valeur_changee_entre_temps ». Une case inconnue de la base (rien lu, rien changé) : l'ancienne est p_ancienne_fichier (ce que disait le fichier du client).
create or replace function public.previsionnel_changer_montant(p_ligne uuid, p_mois integer, p_nouvelle numeric, p_genre text, p_ancienne_vue numeric,
                                                             p_ancienne_fichier numeric default null, p_fichier uuid default null, p_document uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_av text[] := array[]::text[]; v_l public.previsionnel_lignes%rowtype; v_m public.previsionnel_mois%rowtype; v_c record;
  v_ancienne numeric; v_origine_avant text; v_origine text; v_id uuid; v_fichier uuid;
begin
  perform public.previsionnel_voie_ecran();
  if p_mois is null or p_mois not between 1 and 12 then raise exception 'Mois invalide' using errcode = 'P0001', detail = 'mois_invalide'; end if;
  perform public.previsionnel_controle_montant(p_nouvelle);
  perform public.previsionnel_controle_montant(p_ancienne_vue);
  perform public.previsionnel_controle_montant(p_ancienne_fichier);
  if p_genre is null or p_genre not in ('saisie', 'correction', 'fichier_client', 'doublon_tranche') then
    raise exception 'Genre de changement refusé ici' using errcode = 'P0001', detail = 'genre_refuse';
  end if;
  select * into v_l from public.previsionnel_lignes where id = p_ligne for update;
  if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
  if v_l.archive_le is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
  if v_l.etat = 'partie' then v_av := array_append(v_av, 'ligne_partie'); end if;
  if v_l.calculee then v_av := array_append(v_av, 'ligne_calculee'); end if;
  select * into v_m from public.previsionnel_mois where annee = v_l.annee and mois = p_mois for update;
  if found and v_m.etat = 'valide' then
    v_av := array_append(v_av, 'mois_valide');
    update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
  end if;
  select * into v_c from public.v_previsionnel_cases where ligne_id = p_ligne and mois = p_mois;
  if v_c.connue then
    v_ancienne := v_c.montant;
    v_origine_avant := public.previsionnel_origine_avant(v_c.dernier_origine, v_c.origine);
    if p_ancienne_vue is distinct from v_c.montant then v_av := array_append(v_av, 'valeur_changee_entre_temps'); end if;
  else
    v_ancienne := p_ancienne_fichier;
    v_origine_avant := case when p_ancienne_fichier is null then 'vide' else 'fichier_client' end;
    if p_genre <> 'fichier_client' and p_ancienne_vue is distinct from p_ancienne_fichier then v_av := array_append(v_av, 'valeur_changee_entre_temps'); end if;
  end if;
  v_origine := case when p_genre = 'fichier_client' then 'fichier_client' else 'main' end;
  if p_nouvelle is not distinct from v_ancienne then v_av := array_append(v_av, 'inchange'); end if;
  v_fichier := p_fichier;
  if p_genre = 'fichier_client' and v_fichier is null then
    select f.id into v_fichier from public.previsionnel_fichiers f where f.annee = v_l.annee order by f.cree_le desc, f.id desc limit 1;
  end if;
  insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant, fichier_id, document_id)
  values (p_ligne, p_mois, v_ancienne, p_nouvelle, p_genre, v_origine, v_origine_avant, case when p_genre = 'fichier_client' then v_fichier end, p_document) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'changement_id', v_id, 'ancienne', v_ancienne, 'nouvelle', p_nouvelle);
end $$;

-- Revient à la valeur lue du document actif : AJOUTE un changement « retour_valeur_lue » (rien n'est effacé) et clôt la question de la case.
create or replace function public.previsionnel_revenir_valeur_lue(p_ligne uuid, p_mois integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_av text[] := array[]::text[]; v_l public.previsionnel_lignes%rowtype; v_m public.previsionnel_mois%rowtype; v_c record; v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  if p_mois is null or p_mois not between 1 and 12 then raise exception 'Mois invalide' using errcode = 'P0001', detail = 'mois_invalide'; end if;
  select * into v_l from public.previsionnel_lignes where id = p_ligne for update;
  if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
  if v_l.archive_le is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
  select * into v_m from public.previsionnel_mois where annee = v_l.annee and mois = p_mois for update;
  if found and v_m.etat = 'valide' then
    v_av := array_append(v_av, 'mois_valide');
    update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
  end if;
  select * into v_c from public.v_previsionnel_cases where ligne_id = p_ligne and mois = p_mois;
  if v_c.valeur_lue is null then v_av := array_append(v_av, 'aucune_valeur_lue'); end if;
  insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant)
  values (p_ligne, p_mois, v_c.montant, v_c.valeur_lue, 'retour_valeur_lue', 'document', public.previsionnel_origine_avant(v_c.dernier_origine, v_c.origine)) returning id into v_id;
  update public.previsionnel_questions set etat = 'repondue', reponse = '{"choix": "nouveau_chiffre"}'::jsonb, repondu_le = now(), repondu_par = public.utilisateur_courant()
   where ligne_id = p_ligne and mois = p_mois and genre = 'correction_ou_nouveau_chiffre' and etat = 'ouverte' and public.est_personne_valide(public.utilisateur_courant());
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'changement_id', v_id, 'ancienne', v_c.montant, 'nouvelle', v_c.valeur_lue);
end $$;

-- Répond au récapitulatif d'un changement venu du fichier du client : « c_est_bon » n'ajoute qu'une confirmation ; « revenir » ajoute la confirmation ET un changement
-- « retour_ancien » (la valeur d'avant le fichier). Une seule réponse par changement.
create or replace function public.previsionnel_confirmer_fichier(p_changement uuid, p_reponse text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_av text[] := array[]::text[]; v_ch public.previsionnel_changements%rowtype; v_l public.previsionnel_lignes%rowtype; v_m public.previsionnel_mois%rowtype;
  v_c record; v_id uuid; v_conf uuid;
begin
  perform public.previsionnel_voie_ecran();
  if p_reponse is null or p_reponse not in ('c_est_bon', 'revenir') then
    raise exception 'Réponse inconnue' using errcode = 'P0001', detail = 'reponse_inconnue';
  end if;
  select * into v_ch from public.previsionnel_changements where id = p_changement;
  if not found then raise exception 'Changement introuvable' using errcode = 'P0001', detail = 'changement_introuvable'; end if;
  if v_ch.genre <> 'fichier_client' then
    raise exception 'Seul un changement venu du fichier du client se confirme' using errcode = 'P0001', detail = 'changement_pas_du_fichier';
  end if;
  select * into v_l from public.previsionnel_lignes where id = v_ch.ligne_id for update;
  if exists (select 1 from public.previsionnel_confirmations where changement_id = p_changement) then
    raise exception 'Ce changement a déjà reçu une réponse' using errcode = 'P0001', detail = 'deja_repondu';
  end if;
  insert into public.previsionnel_confirmations (changement_id, reponse) values (p_changement, p_reponse) returning id into v_conf;
  if p_reponse = 'revenir' then
    select * into v_c from public.v_previsionnel_cases where ligne_id = v_ch.ligne_id and mois = v_ch.mois;
    if v_c.montant is distinct from v_ch.nouvelle then v_av := array_append(v_av, 'valeur_changee_entre_temps'); end if;
    select * into v_m from public.previsionnel_mois where annee = v_l.annee and mois = v_ch.mois for update;
    if found and v_m.etat = 'valide' then
      v_av := array_append(v_av, 'mois_valide');
      update public.previsionnel_mois set modifie_apres_validation = true where id = v_m.id;
    end if;
    insert into public.previsionnel_changements (ligne_id, mois, ancienne, nouvelle, genre, origine, origine_avant)
    values (v_ch.ligne_id, v_ch.mois, v_c.montant, v_ch.ancienne, 'retour_ancien', v_ch.origine_avant, public.previsionnel_origine_avant(v_c.dernier_origine, v_c.origine)) returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'confirmation_id', v_conf, 'changement_id', v_id);
end $$;

-- Valide un mois (la dernière validation est gardée : valide_le, valide_par).
create or replace function public.previsionnel_valider_mois(p_annee integer, p_mois integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_av text[] := array[]::text[]; v_m public.previsionnel_mois%rowtype; v_n integer; v_id uuid;
begin
  perform public.previsionnel_voie_ecran();
  if p_mois is null or p_mois not between 1 and 12 then raise exception 'Mois invalide' using errcode = 'P0001', detail = 'mois_invalide'; end if;
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Un mois se valide au nom d''une personne' using errcode = 'P0001', detail = 'personne_requise';
  end if;
  select * into v_m from public.previsionnel_mois where annee = p_annee and mois = p_mois for update;
  if found and v_m.etat = 'valide' then v_av := array_append(v_av, 'mois_deja_valide'); end if;
  select count(*) into v_n from public.previsionnel_questions q
   where q.etat = 'ouverte' and q.archive_le is null
     and ((q.mois = p_mois and q.ligne_id in (select l.id from public.previsionnel_lignes l where l.annee = p_annee)) or q.ligne_id is null);
  if v_n > 0 then v_av := array_append(v_av, 'questions_ouvertes'); end if;
  perform set_config('app.previsionnel_porte', '1', true);
  insert into public.previsionnel_mois (annee, mois, etat, valide_le, valide_par, modifie_apres_validation)
  values (p_annee, p_mois, 'valide', now(), public.utilisateur_courant(), false)
  on conflict (espace_id, annee, mois) do update set etat = 'valide', valide_le = now(), valide_par = public.utilisateur_courant(), modifie_apres_validation = false
  returning id into v_id;
  perform set_config('app.previsionnel_porte', '', true);
  insert into public.previsionnel_gestes_mois (annee, mois, geste) values (p_annee, p_mois, 'valide');
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'mois_id', v_id);
end $$;

-- Rouvre un mois (la dernière validation reste lisible : valide_le, valide_par).
create or replace function public.previsionnel_rouvrir_mois(p_annee integer, p_mois integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_av text[] := array[]::text[]; v_m public.previsionnel_mois%rowtype;
begin
  perform public.previsionnel_voie_ecran();
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Un mois se rouvre au nom d''une personne' using errcode = 'P0001', detail = 'personne_requise';
  end if;
  select * into v_m from public.previsionnel_mois where annee = p_annee and mois = p_mois for update;
  if not found or v_m.etat = 'ouvert' then
    return jsonb_build_object('ok', true, 'avertissements', '["mois_deja_ouvert"]'::jsonb);
  end if;
  update public.previsionnel_mois set etat = 'ouvert', modifie_apres_validation = false where id = v_m.id;
  insert into public.previsionnel_gestes_mois (annee, mois, geste) values (p_annee, p_mois, 'rouvert');
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'mois_id', v_m.id);
end $$;

-- Ajoute une correspondance (compte → ligne, matricule → ligne) à partir d'une année ; une ancienne identique n'est pas doublée.
create or replace function public.previsionnel_ajouter_correspondance(p_genre text, p_cle text, p_ligne uuid, p_annee_debut integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_av text[] := array[]::text[]; v_arch timestamptz; v_ligne_existante uuid;
begin
  perform public.previsionnel_voie_ecran();
  select archive_le into v_arch from public.previsionnel_lignes where id = p_ligne for update;
  if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
  if v_arch is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
  select id, ligne_id into v_id, v_ligne_existante from public.previsionnel_correspondances where genre = p_genre and cle = p_cle and annee_debut = p_annee_debut and archive_le is null;
  if v_id is not null then
    if v_ligne_existante is distinct from p_ligne then
      raise exception 'Cette correspondance existe déjà vers une autre ligne' using errcode = 'P0001', detail = 'correspondance_autre_ligne';
    end if;
    return jsonb_build_object('ok', true, 'avertissements', '["deja_presente"]'::jsonb, 'correspondance_id', v_id);
  end if;
  insert into public.previsionnel_correspondances (genre, cle, ligne_id, annee_debut) values (p_genre, p_cle, p_ligne, p_annee_debut) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_av), 'correspondance_id', v_id);
end $$;

-- Archive une correspondance (jamais supprimée).
create or replace function public.previsionnel_archiver_correspondance(p_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_c public.previsionnel_correspondances%rowtype;
begin
  perform public.previsionnel_voie_ecran();
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Une correspondance s''archive au nom d''une personne' using errcode = 'P0001', detail = 'personne_requise';
  end if;
  select * into v_c from public.previsionnel_correspondances where id = p_id for update;
  if not found then raise exception 'Correspondance introuvable' using errcode = 'P0001', detail = 'correspondance_introuvable'; end if;
  if v_c.archive_le is not null then return jsonb_build_object('ok', true, 'avertissements', '["deja_archivee"]'::jsonb); end if;
  update public.previsionnel_correspondances set archive_le = now(), archive_par = public.utilisateur_courant() where id = p_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb);
end $$;

-- Pose une question (une seule ouverte par case et par genre).
create or replace function public.previsionnel_poser_question(p_genre text, p_objet text, p_texte text, p_ligne uuid default null, p_mois integer default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_arch timestamptz;
begin
  perform public.previsionnel_voie_ecran();
  if p_ligne is not null then
    select archive_le into v_arch from public.previsionnel_lignes where id = p_ligne for update;
    if not found then raise exception 'Ligne introuvable' using errcode = 'P0001', detail = 'ligne_introuvable'; end if;
    if v_arch is not null then raise exception 'Cette ligne est archivée' using errcode = 'P0001', detail = 'ligne_archivee'; end if;
    select id into v_id from public.previsionnel_questions where ligne_id = p_ligne and mois is not distinct from p_mois and genre = p_genre and etat = 'ouverte';
    if v_id is not null then
      return jsonb_build_object('ok', true, 'avertissements', '["question_deja_ouverte"]'::jsonb, 'question_id', v_id);
    end if;
  end if;
  insert into public.previsionnel_questions (genre, objet, texte, ligne_id, mois) values (p_genre, p_objet, p_texte, p_ligne, p_mois) returning id into v_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb, 'question_id', v_id);
end $$;

-- Répond à une question (ou la déclare sans objet).
create or replace function public.previsionnel_repondre_question(p_id uuid, p_etat text, p_reponse jsonb default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_q public.previsionnel_questions%rowtype;
begin
  perform public.previsionnel_voie_ecran();
  if p_etat is null or p_etat not in ('repondue', 'sans_objet') then
    raise exception 'État de réponse : repondue ou sans_objet' using errcode = 'P0001', detail = 'etat_refuse';
  end if;
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Une question se répond au nom d''une personne' using errcode = 'P0001', detail = 'personne_requise';
  end if;
  select * into v_q from public.previsionnel_questions where id = p_id for update;
  if not found then raise exception 'Question introuvable' using errcode = 'P0001', detail = 'question_introuvable'; end if;
  if v_q.etat <> 'ouverte' then raise exception 'Cette question a déjà reçu une réponse' using errcode = 'P0001', detail = 'question_deja_repondue'; end if;
  update public.previsionnel_questions set etat = p_etat, reponse = p_reponse, repondu_le = now(), repondu_par = public.utilisateur_courant() where id = p_id;
  return jsonb_build_object('ok', true, 'avertissements', '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('previsionnel_fichiers', 'source', null, null, false,
   'Les fichiers Excel déposés pour le prévisionnel (nom, empreinte, nombre de cases retouchées par le client). Le fichier en cours est le dernier de l''année. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; un même fichier peut être déposé deux fois (avertissement), l''histoire des dépôts est gardée.'),
  ('previsionnel_rubriques', 'source', null, null, false,
   'Les rubriques (grands blocs) du tableau du prévisionnel, par année. Archivées, jamais supprimées.',
   'Pas de clé métier verrouillée : l''identité (année, clé du tableau) est unique par espace (index), fournie par le tableau du client à chaque dépôt ; un redépôt met à jour la rubrique.'),
  ('previsionnel_lignes', 'source', null, null, false,
   'Les lignes du tableau du prévisionnel, par année : libellé, compte, calculée ou non, active ou partie du tableau. Jamais supprimées.',
   'Pas de clé métier verrouillée : l''identité (année, clé du tableau) est unique par espace (index) ; un redépôt met à jour la ligne ou la déclare partie.'),
  ('previsionnel_mois', 'source', null, null, false,
   'Les mois du prévisionnel : ouvert ou validé, avec qui a validé et quand, et si un chiffre a changé après la validation.',
   'Pas de clé métier verrouillée : un mois est unique par espace, année et numéro (index), il se crée à la première validation.'),
  ('previsionnel_documents', 'source', null, null, false,
   'Les documents déposés (bulletins de paie, balances) : empreinte, période, état (actif, retiré, doublon écarté, autre mois). Jamais supprimés.',
   'Un même document peut être déposé deux fois : le doublon est gardé, marqué « écarté », pour ne rien perdre.'),
  ('previsionnel_soldes', 'source', null, null, false,
   'Les soldes des comptes de charges (6) et de produits (7) lus dans une balance. Ajout seul.',
   'Ajout seul : unique par document et compte ; aucune ligne ne se modifie.'),
  ('previsionnel_valeurs_lues', 'source', null, null, false,
   'Les montants LUS dans les documents (par le code ou par une IA), avec leur origine. Jamais écrasés. Ajout seul.',
   'Ajout seul : plusieurs lectures d''une même case sont gardées, la plus récente d''un document actif fait la valeur lue.'),
  ('previsionnel_changements', 'source', null, null, false,
   'Chaque changement de montant d''une case du prévisionnel : ancienne et nouvelle valeur, qui, quand, par où, origine. Ni modifié ni supprimé. Ajout seul.',
   'Ajout seul : un changement est une ligne de plus, l''ordre fait foi.'),
  ('previsionnel_confirmations', 'source', null, null, false,
   'Les réponses « C''est bon » ou « Revenir à l''ancien » au récapitulatif des chiffres retouchés par le client dans son Excel. Ajout seul.',
   'Ajout seul : une seule réponse par changement.'),
  ('previsionnel_correspondances', 'source', null, null, false,
   'Les correspondances compte → ligne et matricule → ligne du prévisionnel, à partir d''une année. Archivées, jamais supprimées.',
   'Pas de clé métier verrouillée : une correspondance est unique par espace, genre, clé et année de début tant qu''elle n''est pas archivée (index).'),
  ('previsionnel_questions', 'source', null, null, false,
   'Les questions posées à la personne (garder la correction ou prendre le nouveau chiffre, compte inconnu…) et leur réponse.',
   'Une question n''a pas de clé métier : une seule question ouverte par case et par genre.'),
  ('previsionnel_gestes_mois', 'source', null, null, false,
   'Les gestes sur les mois (validé, rouvert) : qui, quand, par où. Ajout seul : garde l''histoire que la fiche du mois écrase.',
   'Ajout seul : un geste est une ligne de plus.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Les listes fermées des colonnes du module (une longueur ne compte pas : une vraie liste).
select public.poser_contrainte_liste('previsionnel_rubriques', 'previsionnel_rubriques_role_liste', 'role = any (public.liste_previsionnel_roles_rubriques())');
select public.poser_contrainte_liste('previsionnel_lignes', 'previsionnel_lignes_etat_liste', 'etat = any (public.liste_previsionnel_etats_lignes())');
select public.poser_contrainte_liste('previsionnel_mois', 'previsionnel_mois_etat_liste', 'etat = any (public.liste_previsionnel_etats_mois())');
select public.poser_contrainte_liste('previsionnel_mois', 'previsionnel_mois_valide_par_liste', 'valide_par is null or public.est_personne_valide(valide_par)');
select public.poser_contrainte_liste('previsionnel_documents', 'previsionnel_documents_genre_liste', 'genre = any (public.liste_previsionnel_genres_documents())');
select public.poser_contrainte_liste('previsionnel_documents', 'previsionnel_documents_etat_liste', 'etat = any (public.liste_previsionnel_etats_documents())');
select public.poser_contrainte_liste('previsionnel_documents', 'previsionnel_documents_retire_par_liste', 'retire_par is null or public.est_personne_valide(retire_par)');
select public.poser_contrainte_liste('previsionnel_valeurs_lues', 'previsionnel_valeurs_lues_lecteur_liste', 'lecteur = any (public.liste_previsionnel_lecteurs())');
select public.poser_contrainte_liste('previsionnel_changements', 'previsionnel_changements_genre_liste', 'genre = any (public.liste_previsionnel_genres_changements())');
select public.poser_contrainte_liste('previsionnel_changements', 'previsionnel_changements_origine_liste', 'origine = any (public.liste_previsionnel_origines())');
select public.poser_contrainte_liste('previsionnel_changements', 'previsionnel_changements_origine_avant_liste', 'origine_avant = any (public.liste_previsionnel_origines())');
-- Une décision est toujours prise par une personne (règle 14) : e-mail seulement pour « qui » (cree_par) d'un changement et d'une réponse.
select public.poser_contrainte_liste('previsionnel_changements', 'previsionnel_changements_personne_liste', 'public.est_personne_valide(cree_par)');
select public.poser_contrainte_liste('previsionnel_confirmations', 'previsionnel_confirmations_personne_liste', 'public.est_personne_valide(cree_par)');
select public.poser_contrainte_liste('previsionnel_gestes_mois', 'previsionnel_gestes_mois_geste_liste', 'geste = any (public.liste_previsionnel_gestes_mois())');
select public.poser_contrainte_liste('previsionnel_gestes_mois', 'previsionnel_gestes_mois_personne_liste', 'public.est_personne_valide(cree_par)');
select public.poser_contrainte_liste('previsionnel_confirmations', 'previsionnel_confirmations_reponse_liste', 'reponse = any (public.liste_previsionnel_reponses())');
select public.poser_contrainte_liste('previsionnel_correspondances', 'previsionnel_correspondances_genre_liste', 'genre = any (public.liste_previsionnel_genres_correspondances())');
select public.poser_contrainte_liste('previsionnel_questions', 'previsionnel_questions_genre_liste', 'genre = any (public.liste_previsionnel_genres_questions())');
select public.poser_contrainte_liste('previsionnel_questions', 'previsionnel_questions_etat_liste', 'etat = any (public.liste_previsionnel_etats_questions())');
select public.poser_contrainte_liste('previsionnel_questions', 'previsionnel_questions_repondu_par_liste', 'repondu_par is null or public.est_personne_valide(repondu_par)');

-- Comme 019, 043 et 055 : PAS de poser_listes_fermees() (elle revoit toutes les tables) ; chaque table reçoit ses listes du socle, son « par où » et son identifiant figé.
select public.poser_listes_socle('previsionnel_fichiers');
select public.poser_listes_socle('previsionnel_rubriques');
select public.poser_listes_socle('previsionnel_lignes');
select public.poser_listes_socle('previsionnel_mois');
select public.poser_listes_socle('previsionnel_documents');
select public.poser_listes_socle('previsionnel_soldes');
select public.poser_listes_socle('previsionnel_valeurs_lues');
select public.poser_listes_socle('previsionnel_changements');
select public.poser_listes_socle('previsionnel_confirmations');
select public.poser_listes_socle('previsionnel_correspondances');
select public.poser_listes_socle('previsionnel_questions');
select public.poser_listes_socle('previsionnel_gestes_mois');
select public.poser_liste_tables_journal();
select public.poser_par_ou('previsionnel_fichiers');
select public.poser_par_ou('previsionnel_rubriques');
select public.poser_par_ou('previsionnel_lignes');
select public.poser_par_ou('previsionnel_mois');
select public.poser_par_ou('previsionnel_documents');
select public.poser_par_ou('previsionnel_soldes');
select public.poser_par_ou('previsionnel_valeurs_lues');
select public.poser_par_ou('previsionnel_changements');
select public.poser_par_ou('previsionnel_confirmations');
select public.poser_par_ou('previsionnel_correspondances');
select public.poser_par_ou('previsionnel_questions');
select public.poser_par_ou('previsionnel_gestes_mois');
select public.poser_id_fige('previsionnel_fichiers');
select public.poser_id_fige('previsionnel_rubriques');
select public.poser_id_fige('previsionnel_lignes');
select public.poser_id_fige('previsionnel_mois');
select public.poser_id_fige('previsionnel_documents');
select public.poser_id_fige('previsionnel_soldes');
select public.poser_id_fige('previsionnel_valeurs_lues');
select public.poser_id_fige('previsionnel_changements');
select public.poser_id_fige('previsionnel_confirmations');
select public.poser_id_fige('previsionnel_correspondances');
select public.poser_id_fige('previsionnel_questions');
select public.poser_id_fige('previsionnel_gestes_mois');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013).
select public.remplir_mode_emploi();
select public.structure_fin();

-- ------------------------------------------------------------------ 7. DROITS : rien ne se déduit de 007 (un rejeu de 007 redonne select, insert, update à porte et robot_reflets, select à indicateurs)
-- Les tables et la vue : tout est retiré à tout le monde (porte compris), puis seulement ce qui suit est donné à porte. Aucun delete, jamais.
do $$
declare t text; f record;
begin
  foreach t in array array['previsionnel_fichiers', 'previsionnel_rubriques', 'previsionnel_lignes', 'previsionnel_mois', 'previsionnel_documents', 'previsionnel_soldes',
                           'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_correspondances', 'previsionnel_questions', 'previsionnel_gestes_mois',
                           'v_previsionnel_cases'] loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', t);
  end loop;
  -- porte : lire et ajouter partout ; modifier seulement six tables (les cinq autres sont en ajout seul).
  foreach t in array array['previsionnel_fichiers', 'previsionnel_rubriques', 'previsionnel_lignes', 'previsionnel_mois', 'previsionnel_documents', 'previsionnel_soldes',
                           'previsionnel_valeurs_lues', 'previsionnel_changements', 'previsionnel_confirmations', 'previsionnel_correspondances', 'previsionnel_questions', 'previsionnel_gestes_mois'] loop
    execute format('grant select, insert on public.%I to porte', t);
  end loop;
  foreach t in array array['previsionnel_mois', 'previsionnel_documents', 'previsionnel_lignes', 'previsionnel_rubriques', 'previsionnel_questions', 'previsionnel_correspondances'] loop
    execute format('grant update on public.%I to porte', t);
  end loop;
  grant select on public.v_previsionnel_cases to porte;
  -- Les fonctions du module : porte seulement. Les listes fermées : porte et robot_reflets (un contrôle de liste se lance avec les droits de celui qui écrit, test 11).
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and (p.proname like 'previsionnel\_%' or p.proname like 'liste\_previsionnel\_%') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname like 'liste\_previsionnel\_%' then
      execute format('grant execute on function %s to porte, robot_reflets', f.sig);
    else
      execute format('grant execute on function %s to porte', f.sig);
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
