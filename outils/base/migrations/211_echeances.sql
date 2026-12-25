-- 211 : la BASE du module « Échéances » (dates à ne pas manquer : documents, véhicules, matériel, sous-traitants, personnel). Aucun écran : il vient ensuite.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 083 (voie de la routine), 085 (ajout_seul), 110, 120, 129 et 177 (garde en tête) : sauvegarde, répétition à blanc,
-- UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après : `fournisseurs` et `crmsql_personnes` au même nombre
-- de lignes et au même contenu hors la colonne neuve, 0 fiche. Le code marche sans elle (le module répond « pas encore installé »). Rejouable.
-- Modifie des données existantes : NON. Une colonne neuve (fournisseurs.sous_traitant, faux) ; aucune ligne existante n'est écrite.
-- Aucune fonction « security definer ».
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS TOUT REJEU DE 007 : REJOUER 211 (007 redonne des droits à porte, robot_reflets et indicateurs ; la partie 7 les retire).
--   (2) APRÈS UN REJEU DE 021, 027, 062 OU 110 : REJOUER 211 (ils remettent un ancien corps de modifier_fournisseur, sans le champ « sous_traitant »).
--   (3) Voir « Un passage ou un rejeu : la même base » dans outils/base/REGLES.md.
--   (4) Retour arrière : scripts/211-revenir.sql (aucune ligne effacée).
--
-- LES VERROUS :
--   - onze tables `echeances_*`, SANS journal automatique (exception nommée à la règle 7, test 01) : le journal commun est lu par d'autres rôles ;
--   - une règle de sécurité par ligne RESTRICTIVE, `echeances_voies` : rôle porte ET voie « écran » ou « assistant » ; une seule ouverture en plus, en lecture,
--     pour la routine de l'e-mail (partie 3) ;
--   - une écriture passe seulement par les fonctions du module (cadenas `echeances_garde`) et commence par « le geste d'une personne » (177) ;
--   - jamais de suppression.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_entrer_pont()') is null or to_regprocedure('public.ajout_seul()') is null
     or to_regprocedure('public.tresorerie_noter_copie(boolean, text)') is null
     or to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.fournisseurs') and attname = 'vend' and not attisdropped)
     or to_regclass('public.crmsql_personnes') is null or to_regclass('public.crmsql_personnes_etiquettes') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.crmsql_etiquettes') and attname = 'code' and not attisdropped)
     or to_regprocedure('public.geste_d_une_personne()') is null then
    raise exception '211 demande les migrations 083, 085, 110, 120, 129 et 177';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 081 et 187).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes fermées
create or replace function public.liste_echeances_sortes() returns text[] language sql immutable parallel safe as
$$ select array['salarie', 'vehicule_engin', 'materiel_local', 'sous_traitant', 'entreprise']::text[] $$;
create or replace function public.liste_echeances_niveaux() returns text[] language sql immutable parallel safe as
$$ select array['loi', 'activite', 'conseille', 'usage']::text[] $$;
create or replace function public.liste_echeances_types_objets() returns text[] language sql immutable parallel safe as
$$ select array['vehicule', 'engin', 'equipement', 'local']::text[] $$;
create or replace function public.liste_echeances_champs() returns text[] language sql immutable parallel safe as
$$ select array['date_fin', 'sans_fin', 'rappel_jours', 'note']::text[] $$;

-- ------------------------------------------------------------------ 2. Les onze tables (toutes « source », poser_socle SANS journal automatique)
create table if not exists public.echeances_familles (
  id uuid primary key default gen_random_uuid(),
  code text check (code is null or code ~ '^[a-z0-9_]{1,40}$'),
  nom text not null check (char_length(btrim(nom)) between 1 and 120 and nom !~ '[\x01-\x1f\x7f]'),
  fournie boolean not null default false,
  active boolean not null default true,
  ordre integer not null default 0 check (ordre between 0 and 100000)
);
select public.poser_socle('echeances_familles', true, false);
create unique index if not exists echeances_familles_code_un on public.echeances_familles (espace_id, code) where code is not null;

create table if not exists public.echeances_documents (
  id uuid primary key default gen_random_uuid(),
  famille_id uuid not null,
  code text check (code is null or code ~ '^[a-z0-9_]{1,60}$'),
  nom text not null check (char_length(btrim(nom)) between 1 and 200 and nom !~ '[\x01-\x1f\x7f]'),
  sorte text not null,
  rappel_jours integer not null default 30 check (rappel_jours between 0 and 730),
  duree_mois integer check (duree_mois is null or duree_mois between 1 and 600),
  niveau text,
  actif boolean not null default true,
  fourni boolean not null default false,
  attendu_pour_tous boolean not null default false,
  ordre integer not null default 0 check (ordre between 0 and 100000)
);
select public.poser_socle('echeances_documents', true, false);
create unique index if not exists echeances_documents_code_un on public.echeances_documents (espace_id, code) where code is not null;

create table if not exists public.echeances_objets (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (char_length(btrim(nom)) between 1 and 120 and nom !~ '[\x01-\x1f\x7f]'),
  type text not null,
  plaque text check (plaque is null or (char_length(plaque) between 1 and 20 and plaque !~ '[\x01-\x1f\x7f]')),
  actif boolean not null default true,
  constraint echeances_objets_plaque_vehicule check (plaque is null or type = 'vehicule')
);
select public.poser_socle('echeances_objets', true, false);

create table if not exists public.echeances_fiches (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  cible_sorte text not null,
  personne_id uuid,
  objet_id uuid,
  fournisseur_id uuid,
  date_fin date check (date_fin is null or date_fin between date '1900-01-01' and date '2200-12-31'),
  sans_fin boolean not null default false,
  rappel_jours integer not null check (rappel_jours between 0 and 730),
  note text check (note is null or char_length(note) between 1 and 300),
  retire_le timestamptz,
  retire_par text,
  test boolean not null default false,
  ordre bigint generated always as identity,
  -- Une seule cible, de la bonne sorte ; « entreprise » n'en a aucune.
  constraint echeances_fiches_cible check (
    (cible_sorte = 'salarie' and personne_id is not null and objet_id is null and fournisseur_id is null)
    or (cible_sorte in ('vehicule_engin', 'materiel_local') and objet_id is not null and personne_id is null and fournisseur_id is null)
    or (cible_sorte = 'sous_traitant' and fournisseur_id is not null and personne_id is null and objet_id is null)
    or (cible_sorte = 'entreprise' and personne_id is null and objet_id is null and fournisseur_id is null)),
  constraint echeances_fiches_date check ((sans_fin and date_fin is null) or (not sans_fin and date_fin is not null))
);
select public.poser_socle('echeances_fiches', true, false);
create index if not exists echeances_fiches_en_cours_idx on public.echeances_fiches (espace_id, document_id, personne_id, objet_id, fournisseur_id, ordre desc) where retire_le is null;

create table if not exists public.echeances_fichiers (
  id uuid primary key default gen_random_uuid(),
  fiche_id uuid not null,
  chemin text not null check (char_length(chemin) <= 300 and chemin ~ '^echeances/[0-9a-f-]{36}/[0-9a-f]{64}\.pdf$'),
  nom text not null check (char_length(btrim(nom)) between 1 and 255 and nom !~ '[\x01-\x1f\x7f]'),
  taille integer not null check (taille between 1 and 10485760),
  empreinte text not null check (empreinte ~ '^[0-9a-f]{64}$'),
  retire_le timestamptz,
  retire_par text,
  ordre bigint generated always as identity
);
select public.poser_socle('echeances_fichiers', true, false);
create unique index if not exists echeances_fichiers_empreinte_un on public.echeances_fichiers (espace_id, fiche_id, empreinte) where retire_le is null;

create table if not exists public.echeances_non_concernes (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  cible_sorte text not null,
  personne_id uuid,
  objet_id uuid,
  fournisseur_id uuid,
  actif boolean not null,
  ordre bigint generated always as identity,
  constraint echeances_non_concernes_cible check (
    (cible_sorte = 'salarie' and personne_id is not null and objet_id is null and fournisseur_id is null)
    or (cible_sorte in ('vehicule_engin', 'materiel_local') and objet_id is not null and personne_id is null and fournisseur_id is null)
    or (cible_sorte = 'sous_traitant' and fournisseur_id is not null and personne_id is null and objet_id is null))
);
select public.poser_socle('echeances_non_concernes', true, false);

create table if not exists public.echeances_dossiers (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null,
  poste text not null default '' check (char_length(poste) <= 80 and poste !~ '[\x01-\x1f\x7f]'),
  dossier text not null default '' check (char_length(dossier) <= 500 and dossier !~ '[\x01-\x1f\x7f]'),
  ordre bigint generated always as identity
);
select public.poser_socle('echeances_dossiers', true, false);

create table if not exists public.echeances_reglages (
  id uuid primary key default gen_random_uuid(),
  courriel_actif boolean not null default false,
  courriel_adresses text[] not null default '{}' check (cardinality(courriel_adresses) <= 10),
  ordre bigint generated always as identity
);
select public.poser_socle('echeances_reglages', true, false);

-- Chaque e-mail parti (des nombres seulement). Une ligne par semaine et par espace : c'est le verrou « un seul e-mail par semaine ».
create table if not exists public.echeances_envois (
  id uuid primary key default gen_random_uuid(),
  semaine date not null check (extract(isodow from semaine) = 1),
  envoye_le timestamptz not null default now(),
  nb_adresses integer not null check (nb_adresses between 0 and 10),
  nb_echeances integer not null check (nb_echeances between 0 and 1000000)
);
select public.poser_socle('echeances_envois', true, false);
create unique index if not exists echeances_envois_semaine_un on public.echeances_envois (espace_id, semaine);

create table if not exists public.echeances_ouvertures (
  id uuid primary key default gen_random_uuid(),
  fichier_id uuid not null,
  ordre bigint generated always as identity
);
select public.poser_socle('echeances_ouvertures', true, false);

create table if not exists public.echeances_changements (
  id uuid primary key default gen_random_uuid(),
  fiche_id uuid not null,
  champ text not null,
  avant text,
  apres text,
  ordre bigint generated always as identity
);
select public.poser_socle('echeances_changements', true, false);

-- Les clés étrangères : toujours dans le même espace.
do $$
declare r record;
begin
  for r in select * from (values
    ('echeances_documents', 'famille_id', 'echeances_familles'),
    ('echeances_fiches', 'document_id', 'echeances_documents'),
    ('echeances_fiches', 'personne_id', 'crmsql_personnes'),
    ('echeances_fiches', 'objet_id', 'echeances_objets'),
    ('echeances_fiches', 'fournisseur_id', 'fournisseurs'),
    ('echeances_fichiers', 'fiche_id', 'echeances_fiches'),
    ('echeances_non_concernes', 'document_id', 'echeances_documents'),
    ('echeances_non_concernes', 'personne_id', 'crmsql_personnes'),
    ('echeances_non_concernes', 'objet_id', 'echeances_objets'),
    ('echeances_non_concernes', 'fournisseur_id', 'fournisseurs'),
    ('echeances_dossiers', 'personne_id', 'crmsql_personnes'),
    ('echeances_ouvertures', 'fichier_id', 'echeances_fichiers'),
    ('echeances_changements', 'fiche_id', 'echeances_fiches')) as x(t, col, cible)
  loop
    if not exists (select 1 from pg_constraint where conrelid = to_regclass('public.' || r.t) and conname = r.t || '_' || r.col || '_fk') then
      execute format('alter table public.%I add constraint %I foreign key (espace_id, %I) references public.%I (espace_id, id)', r.t, r.t || '_' || r.col || '_fk', r.col, r.cible);
    end if;
  end loop;
end $$;

-- Les tables de trace et d'ajout seul.
do $$
declare t text;
begin
  foreach t in array array['echeances_envois', 'echeances_ouvertures', 'echeances_changements', 'echeances_non_concernes', 'echeances_dossiers'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ajout_seul', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.ajout_seul()', t || '_ajout_seul', t);
  end loop;
end $$;

-- « Seulement par sa fonction » (modèle 187) : la fonction qui écrit lève la marque au nom de la table, et la rabaisse.
create or replace function public.echeances_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.echeances_par_fonction', true), '') <> tg_table_name::text then
    raise exception 'Cette table ne s''écrit que par les fonctions du module' using errcode = 'P0001', detail = 'echeances_par_fonction';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes',
                           'echeances_dossiers', 'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements'] loop
    execute format('drop trigger if exists ab_echeances_garde on public.%I', t);
    execute format('create trigger ab_echeances_garde before insert or update on public.%I for each row execute function public.echeances_garde()', t);
    execute format('drop trigger if exists zz_socle_journal on public.%I', t);   -- K21 : jamais de journal automatique
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Les voies (sécurité par ligne)
create or replace function public.echeances_acces_personne() returns boolean
language sql stable
set search_path = public, pg_temp as
$$ select current_user::text = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') $$;

-- La routine de l'e-mail : le rôle, la voie, la marque posée par echeances_entrer_courriel() ET la lecture seule, les quatre.
create or replace function public.echeances_acces_courriel() returns boolean
language sql stable
set search_path = public, pg_temp as
$$ select current_user::text = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'robot:routine'
   and coalesce(public.utilisateur_courant(), '') = 'robot:routine' and coalesce(current_setting('app.echeances_courriel', true), '') = '1'
   and coalesce(current_setting('transaction_read_only', true), '') = 'on' $$;

-- La seule écriture de la routine : noter l'envoi de la semaine.
create or replace function public.echeances_acces_envoi() returns boolean
language sql stable
set search_path = public, pg_temp as
$$ select current_user::text = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'robot:routine'
   and coalesce(public.utilisateur_courant(), '') = 'robot:routine' and coalesce(current_setting('app.echeances_envoi', true), '') = '1' $$;

do $$
declare t text; v_lecture text; v_ecriture text;
begin
  foreach t in array array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes',
                           'echeances_dossiers', 'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements'] loop
    v_lecture := 'public.echeances_acces_personne()';
    v_ecriture := 'public.echeances_acces_personne()';
    if t in ('echeances_reglages', 'echeances_envois') then
      v_lecture := v_lecture || ' or public.echeances_acces_courriel()';
    elsif t in ('echeances_fiches', 'echeances_documents', 'echeances_familles', 'echeances_objets') then
      -- le second drapeau n'est levé que par les deux lectures de la routine, le temps de leur lecture
      v_lecture := v_lecture || ' or (public.echeances_acces_courriel() and coalesce(current_setting(''app.echeances_courriel_lit'', true), '''') = ''1'')';
    end if;
    if t = 'echeances_envois' then v_ecriture := 'public.echeances_acces_envoi()'; end if;
    execute format('drop policy if exists echeances_voies on public.%I', t);
    execute format('create policy echeances_voies on public.%I as restrictive for all to public using (%s) with check (%s)', t, v_lecture, v_ecriture);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. Les petites briques
-- « Aujourd'hui » est le jour de Paris, calculé par la base.
create or replace function public.echeances_jour() returns date
language sql stable as $$ select (now() at time zone 'Europe/Paris')::date $$;

-- L'état d'une fiche en cours : à un seul endroit.
create or replace function public.echeances_etat(p_date_fin date, p_sans_fin boolean, p_rappel integer, p_jour date) returns text
language sql immutable parallel safe as
$$ select case when p_sans_fin then 'sans_fin'
              when p_date_fin < p_jour then 'expire'
              when p_date_fin - p_jour <= p_rappel then 'bientot'
              else 'a_jour' end $$;

create or replace function public.echeances_refus(p_detail text) returns void
language plpgsql as $$
begin
  raise exception 'Échéances : %', p_detail using errcode = 'P0001', detail = p_detail;
end $$;

create or replace function public.echeances_exiger_personne() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() then perform public.echeances_refus('personne_obligatoire'); end if;
end $$;

create or replace function public.echeances_marque(p_table text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform set_config('app.echeances_par_fonction', p_table, true);
end $$;

-- Un verrou le temps de la transaction, propre à l'espace.
create or replace function public.echeances_verrou(p_quoi text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('echeances:' || public.espace_obligatoire() || ':' || p_quoi, 211));
end $$;

-- ------------------------------------------------------------------ 5. Les listes de départ
create or replace function public.echeances_listes_familles() returns table(code text, nom text, ordre integer)
language sql immutable parallel safe as $$
  values ('arrivee', 'Arrivée d''un salarié', 1),
         ('suivi_contrat', 'Suivi du contrat', 2),
         ('sante', 'Santé', 3),
         ('formations', 'Formations et autorisations obligatoires des salariés', 4),
         ('protection', 'Protection', 5),
         ('entreprise', 'Entreprise', 6),
         ('sous_traitants', 'Sous-traitants et intérim', 7),
         ('vehicules', 'Véhicules, engins, matériel', 8),
         ('contrats', 'Contrats', 9),
         ('equipements', 'Matériel de sécurité et matériel qui périme', 10),
         ('informatique', 'Informatique', 11)
$$;

-- (famille, code, nom, sorte, rappel en jours, durée en mois ou vide, niveau)
create or replace function public.echeances_listes_documents()
returns table(famille text, code text, nom text, sorte text, rappel integer, duree integer, niveau text)
language sql immutable parallel safe as $$
  values
  ('arrivee', 'contrat_travail', 'Contrat de travail (écrit selon le type) ; informations écrites au salarié', 'salarie', 30, null::integer, 'loi'),
  ('arrivee', 'dpae', 'Déclaration d''embauche (DPAE) et copie au salarié', 'salarie', 7, null, 'loi'),
  ('arrivee', 'piece_identite', 'Pièce d''identité', 'salarie', 60, null, 'usage'),
  ('arrivee', 'titre_sejour', 'Titre de séjour et autorisation de travail', 'salarie', 90, null, 'activite'),
  ('arrivee', 'carte_btp', 'Carte BTP', 'salarie', 30, null, 'activite'),
  ('arrivee', 'mutuelle', 'Mutuelle ou dispense', 'salarie', 30, null, 'loi'),
  ('arrivee', 'registre_personnel', 'Inscription au registre unique du personnel', 'salarie', 30, null, 'loi'),
  ('arrivee', 'accueil_securite', 'Accueil sécurité et formation au poste', 'salarie', 30, null, 'loi'),
  ('arrivee', 'contrat_apprentissage', 'Contrat d''apprentissage envoyé à l''OPCO', 'salarie', 30, null, 'activite'),

  ('suivi_contrat', 'fin_essai', 'Fin de période d''essai', 'salarie', 30, null, 'activite'),
  ('suivi_contrat', 'fin_cdd', 'Fin de CDD', 'salarie', 45, null, 'activite'),
  ('suivi_contrat', 'fin_apprentissage', 'Fin d''apprentissage', 'salarie', 60, null, 'activite'),
  ('suivi_contrat', 'entretien_pro', 'Entretien professionnel (devenu « entretien de parcours professionnel »)', 'salarie', 60, null, 'loi'),
  ('suivi_contrat', 'fin_de_contrat', 'Documents de fin de contrat (certificat de travail, attestation France Travail, solde de tout compte)', 'salarie', 7, null, 'loi'),

  ('sante', 'visite_embauche', 'Visite d''embauche (information et prévention)', 'salarie', 30, null, 'loi'),
  ('sante', 'visites_suivi', 'Visites de suivi', 'salarie', 60, 60, 'loi'),
  ('sante', 'visite_reprise', 'Visite de reprise', 'salarie', 30, null, 'activite'),
  ('sante', 'suivi_renforce', 'Suivi renforcé (amiante, plomb, montage d''échafaudages, etc.)', 'salarie', 60, null, 'activite'),
  ('sante', 'visite_mi_carriere', 'Visite de mi-carrière', 'salarie', 30, null, 'loi'),
  ('sante', 'attestation_conduite', 'Attestation médicale pour conduite d''engins et risque électrique', 'salarie', 60, 60, 'activite'),

  ('formations', 'caces_r482', 'CACES R482 engins de chantier (pelle, chargeuse, etc.)', 'salarie', 180, 120, 'conseille'),
  ('formations', 'caces_r489', 'CACES R489 chariots, R486 nacelles, R484 ponts roulants, R485 gerbeurs', 'salarie', 180, 60, 'conseille'),
  ('formations', 'caces_r483', 'CACES R483 grues mobiles, R487 grues à tour, R490 grues de chargement', 'salarie', 180, 60, 'conseille'),
  ('formations', 'autorisation_conduite', 'Autorisation de conduite (signée par l''employeur)', 'salarie', 30, null, 'loi'),
  ('formations', 'habilitation_electrique', 'Habilitation électrique', 'salarie', 90, null, 'activite'),
  ('formations', 'sst', 'Secouriste (SST), recyclage', 'salarie', 90, 24, 'activite'),
  ('formations', 'travail_hauteur', 'Travail en hauteur, port du harnais', 'salarie', 30, null, 'activite'),
  ('formations', 'echafaudage', 'Échafaudage (montage, utilisation, vérification)', 'salarie', 30, null, 'activite'),
  ('formations', 'aipr', 'AIPR (travaux près des réseaux)', 'salarie', 90, 60, 'activite'),
  ('formations', 'amiante_ss4', 'Amiante, sous-section 4 (interventions)', 'salarie', 180, 36, 'activite'),
  ('formations', 'amiante_ss3', 'Amiante, sous-section 3 (retrait, encapsulage)', 'salarie', 180, null, 'activite'),
  ('formations', 'permis_conduire', 'Permis de conduire (validité ; visite pour permis C, CE)', 'salarie', 90, null, 'activite'),
  ('formations', 'fimo_fco', 'FIMO puis FCO (transport)', 'salarie', 180, 60, 'activite'),
  ('formations', 'incendie_exercices', 'Incendie : exercices et essais', 'entreprise', 30, 6, 'activite'),
  ('formations', 'evacuation', 'Évacuation', 'entreprise', 30, 6, 'activite'),
  ('formations', 'manipulation_extincteurs', 'Manipulation des extincteurs', 'salarie', 30, null, 'conseille'),
  ('formations', 'gestes_postures', 'Gestes et postures (manutention)', 'salarie', 30, null, 'activite'),

  ('protection', 'harnais', 'Harnais et antichute', 'materiel_local', 30, 12, 'activite'),
  ('protection', 'casques', 'Casques', 'materiel_local', 30, null, 'activite'),
  ('protection', 'remise_equipements', 'Remise des équipements (liste signée)', 'salarie', 30, null, 'usage'),

  ('entreprise', 'decennale', 'Assurance décennale (attestation, à joindre aux devis et factures)', 'entreprise', 60, null, 'activite'),
  ('entreprise', 'rc_pro', 'Responsabilité civile professionnelle', 'entreprise', 60, null, 'activite'),
  ('entreprise', 'kbis', 'Kbis ou justificatif d''immatriculation', 'entreprise', 30, null, 'usage'),
  ('entreprise', 'attestations_urssaf', 'Attestations URSSAF', 'entreprise', 30, 6, 'activite'),
  ('entreprise', 'attestation_fiscale', 'Attestation fiscale (impôts)', 'entreprise', 30, null, 'activite'),
  ('entreprise', 'qualifications', 'Qualifications (Qualibat, RGE, etc.)', 'entreprise', 180, null, 'activite'),
  ('entreprise', 'duerp', 'Document unique (DUERP)', 'entreprise', 30, null, 'loi'),
  ('entreprise', 'affichages', 'Affichages obligatoires', 'entreprise', 30, null, 'loi'),
  ('entreprise', 'registres', 'Registres (personnel, sécurité, électricité, etc.)', 'entreprise', 30, null, 'loi'),
  ('entreprise', 'assurance_locaux', 'Assurance des locaux loués', 'entreprise', 60, null, 'activite'),

  ('sous_traitants', 'st_urssaf', 'Attestation URSSAF (vigilance), authenticité à vérifier', 'sous_traitant', 30, 6, 'loi'),
  ('sous_traitants', 'st_immatriculation', 'Justificatif d''immatriculation du sous-traitant', 'sous_traitant', 30, 6, 'loi'),
  ('sous_traitants', 'st_assurances', 'Assurances du sous-traitant (décennale, responsabilité civile)', 'sous_traitant', 30, null, 'conseille'),
  ('sous_traitants', 'st_salaries_etrangers', 'Liste des salariés étrangers (avec autorisation de travail)', 'sous_traitant', 30, 6, 'activite'),
  ('sous_traitants', 'contrats_interim', 'Contrats d''intérim (mise à disposition)', 'sous_traitant', 7, null, 'loi'),

  ('vehicules', 'assurance_vehicules', 'Assurance des véhicules et engins', 'vehicule_engin', 30, null, 'loi'),
  ('vehicules', 'ct_utilitaire_leger', 'Contrôle technique : utilitaire léger', 'vehicule_engin', 60, null, 'loi'),
  ('vehicules', 'ct_poids_lourd', 'Contrôle technique : poids lourd', 'vehicule_engin', 60, null, 'activite'),
  ('vehicules', 'chronotachygraphe', 'Chronotachygraphe', 'vehicule_engin', 60, 24, 'activite'),
  ('vehicules', 'carte_conducteur', 'Carte conducteur (chronotachygraphe)', 'salarie', 60, 60, 'activite'),
  ('vehicules', 'verif_levage', 'Vérifications des appareils de levage', 'materiel_local', 30, null, 'loi'),
  ('vehicules', 'verif_echafaudages', 'Vérifications des échafaudages', 'materiel_local', 15, null, 'loi'),
  ('vehicules', 'verif_engins', 'Vérification des engins de chantier', 'vehicule_engin', 30, null, 'activite'),
  ('vehicules', 'extincteurs_vehicules', 'Extincteurs (des véhicules et engins)', 'vehicule_engin', 30, 12, 'activite'),

  ('contrats', 'bail', 'Bail (commercial)', 'entreprise', 270, null, 'usage'),
  ('contrats', 'credit_bail', 'Crédit-bail', 'entreprise', 180, null, 'usage'),
  ('contrats', 'locations_longues', 'Locations longues', 'entreprise', 90, null, 'usage'),
  ('contrats', 'abonnements', 'Abonnements (date limite de résiliation)', 'entreprise', 30, null, 'usage'),

  ('equipements', 'extincteurs_verification', 'Extincteurs : vérification', 'materiel_local', 30, 12, 'activite'),
  ('equipements', 'extincteurs_requalification', 'Extincteurs : requalification ou remplacement', 'materiel_local', 180, null, 'activite'),
  ('equipements', 'trousses_secours', 'Trousses de secours et produits périmables', 'materiel_local', 30, null, 'loi'),
  ('equipements', 'defibrillateur', 'Défibrillateur : électrodes, batterie, entretien', 'materiel_local', 60, null, 'activite'),
  ('equipements', 'detecteurs_fumee', 'Détecteurs de fumée', 'materiel_local', 30, null, 'conseille'),
  ('equipements', 'detecteurs_gaz', 'Détecteurs de gaz portables', 'materiel_local', 30, null, 'activite'),
  ('equipements', 'installation_electrique', 'Installation électrique des locaux (et installations temporaires)', 'materiel_local', 30, null, 'loi'),
  ('equipements', 'alarme_incendie', 'Alarme incendie : essais', 'materiel_local', 15, 6, 'activite'),
  ('equipements', 'echelles', 'Échelles et marchepieds', 'materiel_local', 30, null, 'conseille'),
  ('equipements', 'elingues', 'Élingues et accessoires de levage', 'materiel_local', 30, 12, 'loi'),
  ('equipements', 'produits_chimiques', 'Produits chimiques à date limite (colles, résines, mousses)', 'materiel_local', 30, null, 'usage'),
  ('equipements', 'appareils_mesure', 'Appareils de mesure à étalonner', 'materiel_local', 30, null, 'usage'),
  ('equipements', 'installation_gaz', 'Installation de gaz, tuyauteries', 'materiel_local', 30, null, 'activite'),
  ('equipements', 'bouteilles_gaz', 'Bouteilles de gaz', 'materiel_local', 30, null, 'activite'),

  ('informatique', 'ordinateurs', 'Ordinateurs : renouvellement', 'materiel_local', 30, 36, 'usage'),
  ('informatique', 'telephones', 'Téléphones : renouvellement', 'materiel_local', 30, null, 'usage'),
  ('informatique', 'licences', 'Licences logicielles', 'entreprise', 30, null, 'usage'),
  ('informatique', 'antivirus', 'Antivirus', 'entreprise', 30, null, 'usage'),
  ('informatique', 'nom_domaine', 'Nom de domaine', 'entreprise', 30, null, 'usage'),
  ('informatique', 'essai_sauvegardes', 'Essai des sauvegardes', 'entreprise', 30, null, 'usage')
$$;

create or replace function public.echeances_listes_manquent() returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.echeances_listes_familles() l where not exists (select 1 from public.echeances_familles f where f.code = l.code))
      or exists (select 1 from public.echeances_listes_documents() l where not exists (select 1 from public.echeances_documents d where d.code = l.code))
$$;

-- Pose ce qui MANQUE (repéré par le code). Une ligne déjà là n'est jamais réécrite : l'humain a le dernier mot.
-- Allumés au départ : le niveau « loi » et les deux contrôles techniques de véhicules. Une famille est allumée si un de ses documents l'est.
create or replace function public.echeances_poser_listes_de_depart() returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_f integer; v_d integer;
begin
  perform public.echeances_exiger_personne();
  perform public.echeances_verrou('catalogue');
  perform public.echeances_marque('echeances_familles');
  insert into public.echeances_familles (code, nom, fournie, active, ordre)
  select l.code, l.nom, true,
         exists (select 1 from public.echeances_listes_documents() d where d.famille = l.code and (d.niveau = 'loi' or d.code in ('ct_utilitaire_leger', 'ct_poids_lourd'))),
         l.ordre
    from public.echeances_listes_familles() l
   where not exists (select 1 from public.echeances_familles f where f.code = l.code)
   order by l.ordre;
  get diagnostics v_f = row_count;
  perform public.echeances_marque('echeances_documents');
  insert into public.echeances_documents (famille_id, code, nom, sorte, rappel_jours, duree_mois, niveau, actif, fourni, attendu_pour_tous, ordre)
  select f.id, l.code, l.nom, l.sorte, l.rappel, l.duree, l.niveau,
         l.niveau = 'loi' or l.code in ('ct_utilitaire_leger', 'ct_poids_lourd'), true,
         l.famille in ('arrivee', 'sante') and l.sorte = 'salarie' and l.niveau = 'loi', l.rang::integer
    from public.echeances_listes_documents() with ordinality as l(famille, code, nom, sorte, rappel, duree, niveau, rang)
    join public.echeances_familles f on f.code = l.famille
   where not exists (select 1 from public.echeances_documents d where d.code = l.code)
   order by l.rang;
  get diagnostics v_d = row_count;
  perform public.echeances_marque('');
  return jsonb_build_object('familles', v_f, 'documents', v_d);
end $$;

-- ------------------------------------------------------------------ 6. Les gestes
-- La cible d'un document de cette sorte : elle existe, elle est de la bonne sorte, elle est active.
create or replace function public.echeances_cible(p_sorte text, p_cible uuid, out personne_id uuid, out objet_id uuid, out fournisseur_id uuid)
language plpgsql
set search_path = public, pg_temp as $$
declare v_type text; v_actif boolean; v_archive timestamptz;
begin
  if p_sorte = 'entreprise' then
    if p_cible is not null then perform public.echeances_refus('cible_invalide'); end if;
    return;
  end if;
  if p_cible is null then perform public.echeances_refus('cible_invalide'); end if;
  if p_sorte = 'salarie' then
    select p.archive_le into v_archive from public.crmsql_personnes p
     where p.id = p_cible and exists (select 1 from public.crmsql_personnes_etiquettes pe join public.crmsql_etiquettes e on e.id = pe.etiquette_id
                                       where pe.personne_id = p.id and pe.actif and e.code = 'salarie');
    if found then
      if v_archive is not null then perform public.echeances_refus('cible_inactive'); end if;
      personne_id := p_cible;
      return;
    end if;
  elsif p_sorte in ('vehicule_engin', 'materiel_local') then
    select o.type, o.actif into v_type, v_actif from public.echeances_objets o where o.id = p_cible;
    if found then
      if (p_sorte = 'vehicule_engin') <> (v_type in ('vehicule', 'engin')) then perform public.echeances_refus('cible_invalide'); end if;
      if not v_actif then perform public.echeances_refus('cible_inactive'); end if;
      objet_id := p_cible;
      return;
    end if;
  elsif p_sorte = 'sous_traitant' then
    select f.archive_le into v_archive from public.fournisseurs f where f.id = p_cible;
    if found then
      if v_archive is not null then perform public.echeances_refus('cible_inactive'); end if;
      fournisseur_id := p_cible;
      return;
    end if;
  end if;
  -- Ce qui existe mais n'est pas de la bonne sorte est « invalide » ; ce qui n'existe pas dans l'espace est « introuvable ».
  if exists (select 1 from public.echeances_objets o where o.id = p_cible) or exists (select 1 from public.crmsql_personnes p where p.id = p_cible)
     or exists (select 1 from public.fournisseurs f where f.id = p_cible) then
    perform public.echeances_refus('cible_invalide');
  end if;
  perform public.echeances_refus('cible_introuvable');
end $$;

-- La date, le rappel et la note : les mêmes contrôles à l'ajout, à la correction et au renouvellement.
create or replace function public.echeances_controler(p_document uuid, p_date_fin date, p_sans_fin boolean, p_rappel integer, p_note text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_sans_fin and p_date_fin is not null then perform public.echeances_refus('date_invalide'); end if;
  if not p_sans_fin and p_date_fin is null then perform public.echeances_refus('date_fin_obligatoire'); end if;
  if p_date_fin is not null and p_date_fin not between date '1900-01-01' and date '2200-12-31' then perform public.echeances_refus('date_invalide'); end if;
  if p_rappel is null or p_rappel not between 0 and 730 then perform public.echeances_refus('rappel_invalide'); end if;
  if p_note is not null then
    if exists (select 1 from public.echeances_documents d join public.echeances_familles f on f.id = d.famille_id where d.id = p_document and f.code = 'sante') then
      perform public.echeances_refus('note_interdite');
    end if;
    if char_length(p_note) > 300 then perform public.echeances_refus('note_trop_longue'); end if;
  end if;
end $$;

-- « En cours » : la dernière ligne non retirée d'un couple (document, cible).
create or replace function public.echeances_en_cours(p_document uuid, p_personne uuid, p_objet uuid, p_fournisseur uuid) returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select f.id from public.echeances_fiches f
   where f.document_id = p_document and f.personne_id is not distinct from p_personne and f.objet_id is not distinct from p_objet
     and f.fournisseur_id is not distinct from p_fournisseur and f.retire_le is null
   order by f.ordre desc limit 1
$$;

create or replace function public.echeances_ecrire_fiche(p_document uuid, p_sorte text, p_personne uuid, p_objet uuid, p_fournisseur uuid,
    p_date_fin date, p_sans_fin boolean, p_rappel integer, p_note text, p_test boolean) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid();
begin
  perform public.echeances_marque('echeances_fiches');
  insert into public.echeances_fiches (id, document_id, cible_sorte, personne_id, objet_id, fournisseur_id, date_fin, sans_fin, rappel_jours, note, test)
    values (v_id, p_document, p_sorte, p_personne, p_objet, p_fournisseur, p_date_fin, p_sans_fin, p_rappel, p_note, p_test);
  perform public.echeances_marque('');
  return v_id;
end $$;

create or replace function public.echeances_ajouter(p_document uuid, p_cible uuid default null, p_date_fin date default null, p_sans_fin boolean default false,
    p_rappel_jours integer default null, p_note text default null, p_test boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_doc public.echeances_documents%rowtype; v_c record; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_rappel integer; v_id uuid;
begin
  perform public.echeances_exiger_personne();
  perform public.echeances_poser_listes_de_depart();
  select * into v_doc from public.echeances_documents d where d.id = p_document;
  if not found then perform public.echeances_refus('document_introuvable'); end if;
  select * into v_c from public.echeances_cible(v_doc.sorte, p_cible);
  v_rappel := coalesce(p_rappel_jours, v_doc.rappel_jours);
  perform public.echeances_controler(v_doc.id, p_date_fin, coalesce(p_sans_fin, false), v_rappel, v_note);
  perform public.echeances_verrou('fiche:' || v_doc.id::text || ':' || coalesce(p_cible::text, ''));
  if public.echeances_en_cours(v_doc.id, v_c.personne_id, v_c.objet_id, v_c.fournisseur_id) is not null then perform public.echeances_refus('deja_en_cours'); end if;
  -- K5 : choisir un document éteint l'allume (avec sa famille, sinon il resterait éteint).
  if not v_doc.actif then
    perform public.echeances_marque('echeances_documents');
    update public.echeances_documents set actif = true where id = v_doc.id;
  end if;
  perform public.echeances_marque('echeances_familles');
  update public.echeances_familles set active = true where id = v_doc.famille_id and not active;
  v_id := public.echeances_ecrire_fiche(v_doc.id, v_doc.sorte, v_c.personne_id, v_c.objet_id, v_c.fournisseur_id, p_date_fin, coalesce(p_sans_fin, false), v_rappel, v_note, coalesce(p_test, false));
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_noter_changement(p_fiche uuid, p_champ text, p_avant text, p_apres text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.echeances_marque('echeances_changements');
  insert into public.echeances_changements (fiche_id, champ, avant, apres) values (p_fiche, p_champ, p_avant, p_apres);
  perform public.echeances_marque('');
end $$;

-- Corriger une fiche EN COURS. p_champs : date_fin, sans_fin, rappel_jours, note (les autres gardent leur valeur).
create or replace function public.echeances_modifier(p_fiche uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fiches%rowtype; v_date date; v_sans boolean; v_rappel integer; v_note text;
begin
  perform public.echeances_exiger_personne();
  if p_champs is null or jsonb_typeof(p_champs) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_champs) k where k <> all (public.liste_echeances_champs())) then
    perform public.echeances_refus('champs_invalides');
  end if;
  select * into v from public.echeances_fiches f where f.id = p_fiche for update;
  if not found then perform public.echeances_refus('fiche_introuvable'); end if;
  if v.retire_le is not null then perform public.echeances_refus('fiche_retiree'); end if;
  if public.echeances_en_cours(v.document_id, v.personne_id, v.objet_id, v.fournisseur_id) <> v.id then perform public.echeances_refus('fiche_pas_en_cours'); end if;
  v_date := v.date_fin; v_sans := v.sans_fin; v_rappel := v.rappel_jours; v_note := v.note;
  if p_champs ? 'sans_fin' then
    if jsonb_typeof(p_champs -> 'sans_fin') <> 'boolean' then perform public.echeances_refus('champs_invalides'); end if;
    v_sans := (p_champs ->> 'sans_fin')::boolean;
    if v_sans then v_date := null; end if;
  end if;
  if p_champs ? 'date_fin' then
    begin
      v_date := (p_champs ->> 'date_fin')::date;
    exception when invalid_datetime_format or datetime_field_overflow then
      perform public.echeances_refus('date_invalide');
    end;
    if v_date is not null and not (p_champs ? 'sans_fin') then v_sans := false; end if;
  end if;
  if p_champs ? 'rappel_jours' then
    if jsonb_typeof(p_champs -> 'rappel_jours') <> 'number' or (p_champs ->> 'rappel_jours') !~ '^[0-9]{1,4}$' then perform public.echeances_refus('rappel_invalide'); end if;
    v_rappel := (p_champs ->> 'rappel_jours')::integer;
  end if;
  if p_champs ? 'note' then v_note := nullif(btrim(coalesce(p_champs ->> 'note', '')), ''); end if;
  -- la note n'est contrôlée que si elle change (une ancienne note reste telle quelle).
  perform public.echeances_controler(v.document_id, v_date, v_sans, v_rappel, case when v_note is distinct from v.note then v_note end);
  if v_date is not distinct from v.date_fin and v_sans = v.sans_fin and v_rappel = v.rappel_jours and v_note is not distinct from v.note then
    return jsonb_build_object('inchange', true, 'id', v.id);
  end if;
  perform public.echeances_marque('echeances_fiches');
  update public.echeances_fiches set date_fin = v_date, sans_fin = v_sans, rappel_jours = v_rappel, note = v_note where id = v.id;
  if v_date is distinct from v.date_fin then perform public.echeances_noter_changement(v.id, 'date_fin', v.date_fin::text, v_date::text); end if;
  if v_sans <> v.sans_fin then perform public.echeances_noter_changement(v.id, 'sans_fin', v.sans_fin::text, v_sans::text); end if;
  if v_rappel <> v.rappel_jours then perform public.echeances_noter_changement(v.id, 'rappel_jours', v.rappel_jours::text, v_rappel::text); end if;
  if v_note is distinct from v.note then perform public.echeances_noter_changement(v.id, 'note', v.note, v_note); end if;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

-- Renouveler : une fiche de plus pour le même couple ; l'ancienne devient de l'historique, avec ses fichiers.
-- « En cours » est regardé AVANT le verrou : deux renouvellements partis de la même fiche font deux lignes, dans l'ordre.
create or replace function public.echeances_renouveler(p_fiche uuid, p_date_fin date default null, p_sans_fin boolean default false,
    p_rappel_jours integer default null, p_note text default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fiches%rowtype; v_c record; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_rappel integer; v_id uuid;
begin
  perform public.echeances_exiger_personne();
  select * into v from public.echeances_fiches f where f.id = p_fiche;
  if not found then perform public.echeances_refus('fiche_introuvable'); end if;
  if v.retire_le is not null or public.echeances_en_cours(v.document_id, v.personne_id, v.objet_id, v.fournisseur_id) <> v.id then
    perform public.echeances_refus('fiche_pas_en_cours');
  end if;
  select * into v_c from public.echeances_cible(v.cible_sorte, coalesce(v.personne_id, v.objet_id, v.fournisseur_id));
  v_rappel := coalesce(p_rappel_jours, v.rappel_jours);
  perform public.echeances_controler(v.document_id, p_date_fin, coalesce(p_sans_fin, false), v_rappel, v_note);
  perform public.echeances_verrou('fiche:' || v.document_id::text || ':' || coalesce(v.personne_id::text, v.objet_id::text, v.fournisseur_id::text, ''));
  v_id := public.echeances_ecrire_fiche(v.document_id, v.cible_sorte, v.personne_id, v.objet_id, v.fournisseur_id, p_date_fin, coalesce(p_sans_fin, false), v_rappel, v_note, v.test);
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_retirer(p_fiche uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fiches%rowtype;
begin
  perform public.echeances_exiger_personne();
  select * into v from public.echeances_fiches f where f.id = p_fiche for update;
  if not found then perform public.echeances_refus('fiche_introuvable'); end if;
  if v.retire_le is not null then return jsonb_build_object('inchange', true, 'id', v.id); end if;
  perform public.echeances_marque('echeances_fiches');
  update public.echeances_fiches set retire_le = now(), retire_par = public.utilisateur_courant() where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

create or replace function public.echeances_remettre(p_fiche uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fiches%rowtype;
begin
  perform public.echeances_exiger_personne();
  select * into v from public.echeances_fiches f where f.id = p_fiche for update;
  if not found then perform public.echeances_refus('fiche_introuvable'); end if;
  if v.retire_le is null then return jsonb_build_object('inchange', true, 'id', v.id); end if;
  perform public.echeances_verrou('fiche:' || v.document_id::text || ':' || coalesce(v.personne_id::text, v.objet_id::text, v.fournisseur_id::text, ''));
  if public.echeances_en_cours(v.document_id, v.personne_id, v.objet_id, v.fournisseur_id) is not null then perform public.echeances_refus('deja_en_cours'); end if;
  perform public.echeances_marque('echeances_fiches');
  update public.echeances_fiches set retire_le = null, retire_par = null where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

-- Le serveur a déjà rangé le PDF. Même empreinte déjà jointe et pas retirée : rien n'est écrit.
create or replace function public.echeances_ajouter_fichier(p_fiche uuid, p_chemin text, p_nom text, p_taille integer, p_empreinte text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_nb integer;
begin
  perform public.echeances_exiger_personne();
  perform 1 from public.echeances_fiches f where f.id = p_fiche for update;
  if not found then perform public.echeances_refus('fiche_introuvable'); end if;
  select f.id into v_id from public.echeances_fichiers f where f.fiche_id = p_fiche and f.empreinte = p_empreinte and f.retire_le is null;
  if found then return jsonb_build_object('inchange', true, 'id', v_id); end if;
  select count(*) into v_nb from public.echeances_fichiers f where f.fiche_id = p_fiche and f.retire_le is null;
  if v_nb >= 20 then perform public.echeances_refus('trop_de_fichiers'); end if;
  v_id := gen_random_uuid();
  perform public.echeances_marque('echeances_fichiers');
  insert into public.echeances_fichiers (id, fiche_id, chemin, nom, taille, empreinte) values (v_id, p_fiche, p_chemin, p_nom, p_taille, p_empreinte);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_retirer_fichier(p_fichier uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fichiers%rowtype;
begin
  perform public.echeances_exiger_personne();
  select * into v from public.echeances_fichiers f where f.id = p_fichier for update;
  if not found then perform public.echeances_refus('fichier_introuvable'); end if;
  if v.retire_le is not null then return jsonb_build_object('inchange', true, 'id', v.id); end if;
  perform public.echeances_marque('echeances_fichiers');
  update public.echeances_fichiers set retire_le = now(), retire_par = public.utilisateur_courant() where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

create or replace function public.echeances_remettre_fichier(p_fichier uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_fichiers%rowtype; v_nb integer;
begin
  perform public.echeances_exiger_personne();
  select * into v from public.echeances_fichiers f where f.id = p_fichier for update;
  if not found then perform public.echeances_refus('fichier_introuvable'); end if;
  if v.retire_le is null or exists (select 1 from public.echeances_fichiers f where f.fiche_id = v.fiche_id and f.empreinte = v.empreinte and f.retire_le is null) then
    return jsonb_build_object('inchange', true, 'id', v.id);
  end if;
  select count(*) into v_nb from public.echeances_fichiers f where f.fiche_id = v.fiche_id and f.retire_le is null;
  if v_nb >= 20 then perform public.echeances_refus('trop_de_fichiers'); end if;
  perform public.echeances_marque('echeances_fichiers');
  update public.echeances_fichiers set retire_le = null, retire_par = null where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

-- Toute ouverture d'un fichier laisse une trace (qui, quand, par où).
create or replace function public.echeances_noter_ouverture(p_fichier uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid();
begin
  perform public.echeances_exiger_personne();
  if not exists (select 1 from public.echeances_fichiers f where f.id = p_fichier) then perform public.echeances_refus('fichier_introuvable'); end if;
  perform public.echeances_marque('echeances_ouvertures');
  insert into public.echeances_ouvertures (id, fichier_id) values (v_id, p_fichier);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_creer_famille(p_nom text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); v_autre uuid; v_id uuid := gen_random_uuid(); v_ordre integer;
begin
  perform public.echeances_exiger_personne();
  perform public.echeances_poser_listes_de_depart();
  if public.normaliser_texte(v_nom) = '' or char_length(v_nom) > 120 then perform public.echeances_refus('nom_obligatoire'); end if;
  select f.id into v_autre from public.echeances_familles f where public.normaliser_texte(f.nom) = public.normaliser_texte(v_nom) limit 1;
  if found then
    raise exception 'Échéances : famille_existe' using errcode = 'P0001', detail = 'famille_existe', hint = v_autre::text;
  end if;
  select coalesce(max(f.ordre), 0) + 1 into v_ordre from public.echeances_familles f;
  perform public.echeances_marque('echeances_familles');
  insert into public.echeances_familles (id, nom, fournie, active, ordre) values (v_id, v_nom, false, true, v_ordre);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_creer_document(p_famille uuid, p_nom text, p_sorte text, p_rappel_jours integer default null,
    p_duree_mois integer default null, p_attendu_pour_tous boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); v_autre uuid; v_id uuid := gen_random_uuid(); v_ordre integer;
begin
  perform public.echeances_exiger_personne();
  perform public.echeances_poser_listes_de_depart();
  if not exists (select 1 from public.echeances_familles f where f.id = p_famille) then perform public.echeances_refus('famille_introuvable'); end if;
  if public.normaliser_texte(v_nom) = '' or char_length(v_nom) > 200 then perform public.echeances_refus('nom_obligatoire'); end if;
  if p_sorte is null or p_sorte <> all (public.liste_echeances_sortes()) then perform public.echeances_refus('sorte_inconnue'); end if;
  if coalesce(p_rappel_jours, 30) not between 0 and 730 then perform public.echeances_refus('rappel_invalide'); end if;
  if p_duree_mois is not null and p_duree_mois not between 1 and 600 then perform public.echeances_refus('duree_invalide'); end if;
  select d.id into v_autre from public.echeances_documents d where d.famille_id = p_famille and public.normaliser_texte(d.nom) = public.normaliser_texte(v_nom) limit 1;
  if found then
    raise exception 'Échéances : document_existe' using errcode = 'P0001', detail = 'document_existe', hint = v_autre::text;
  end if;
  select coalesce(max(d.ordre), 0) + 1 into v_ordre from public.echeances_documents d where d.famille_id = p_famille;
  perform public.echeances_marque('echeances_familles');
  update public.echeances_familles set active = true where id = p_famille and not active;
  perform public.echeances_marque('echeances_documents');
  insert into public.echeances_documents (id, famille_id, nom, sorte, rappel_jours, duree_mois, actif, fourni, attendu_pour_tous, ordre)
    values (v_id, p_famille, v_nom, p_sorte, coalesce(p_rappel_jours, 30), p_duree_mois, true, false, coalesce(p_attendu_pour_tous, false), v_ordre);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

-- p_champs : nom, rappel_jours, duree_mois, attendu_pour_tous, sorte (tant qu'aucune fiche ne l'utilise).
create or replace function public.echeances_regler_document(p_document uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_documents%rowtype; v_nom text; v_rappel integer; v_duree integer; v_attendu boolean; v_sorte text; v_autre uuid;
begin
  perform public.echeances_exiger_personne();
  if p_champs is null or jsonb_typeof(p_champs) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'rappel_jours', 'duree_mois', 'attendu_pour_tous', 'sorte'])) then
    perform public.echeances_refus('champs_invalides');
  end if;
  select * into v from public.echeances_documents d where d.id = p_document for update;
  if not found then perform public.echeances_refus('document_introuvable'); end if;
  v_nom := v.nom; v_rappel := v.rappel_jours; v_duree := v.duree_mois; v_attendu := v.attendu_pour_tous; v_sorte := v.sorte;
  if p_champs ? 'nom' then
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if public.normaliser_texte(v_nom) = '' or char_length(v_nom) > 200 then perform public.echeances_refus('nom_obligatoire'); end if;
    select d.id into v_autre from public.echeances_documents d
     where d.famille_id = v.famille_id and d.id <> v.id and public.normaliser_texte(d.nom) = public.normaliser_texte(v_nom) limit 1;
    if found then
      raise exception 'Échéances : document_existe' using errcode = 'P0001', detail = 'document_existe', hint = v_autre::text;
    end if;
  end if;
  if p_champs ? 'rappel_jours' then
    if coalesce(p_champs ->> 'rappel_jours', '') !~ '^[0-9]{1,4}$' or (p_champs ->> 'rappel_jours')::integer > 730 then perform public.echeances_refus('rappel_invalide'); end if;
    v_rappel := (p_champs ->> 'rappel_jours')::integer;
  end if;
  if p_champs ? 'duree_mois' then
    if jsonb_typeof(p_champs -> 'duree_mois') <> 'null'
       and (coalesce(p_champs ->> 'duree_mois', '') !~ '^[0-9]{1,3}$' or (p_champs ->> 'duree_mois')::integer not between 1 and 600) then
      perform public.echeances_refus('duree_invalide');
    end if;
    v_duree := (p_champs ->> 'duree_mois')::integer;
  end if;
  if p_champs ? 'attendu_pour_tous' then
    if jsonb_typeof(p_champs -> 'attendu_pour_tous') <> 'boolean' then perform public.echeances_refus('champs_invalides'); end if;
    v_attendu := (p_champs ->> 'attendu_pour_tous')::boolean;
  end if;
  if p_champs ? 'sorte' then
    v_sorte := p_champs ->> 'sorte';
    if v_sorte is null or v_sorte <> all (public.liste_echeances_sortes()) then perform public.echeances_refus('sorte_inconnue'); end if;
    if v_sorte <> v.sorte and (exists (select 1 from public.echeances_fiches f where f.document_id = v.id)
                               or exists (select 1 from public.echeances_non_concernes n where n.document_id = v.id)) then
      perform public.echeances_refus('sorte_figee');
    end if;
  end if;
  if v_nom = v.nom and v_rappel = v.rappel_jours and v_duree is not distinct from v.duree_mois and v_attendu = v.attendu_pour_tous and v_sorte = v.sorte then
    return jsonb_build_object('inchange', true, 'id', v.id);
  end if;
  perform public.echeances_marque('echeances_documents');
  update public.echeances_documents set nom = v_nom, rappel_jours = v_rappel, duree_mois = v_duree, attendu_pour_tous = v_attendu, sorte = v_sorte where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

-- Allumer ou éteindre une famille ou un document. Au moins une famille reste allumée.
create or replace function public.echeances_activer(p_genre text, p_id uuid, p_actif boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_etat boolean;
begin
  perform public.echeances_exiger_personne();
  if p_genre is null or p_genre not in ('famille', 'document') or p_actif is null then perform public.echeances_refus('champs_invalides'); end if;
  perform public.echeances_verrou('catalogue');
  if p_genre = 'famille' then
    select f.active into v_etat from public.echeances_familles f where f.id = p_id;
    if not found then perform public.echeances_refus('famille_introuvable'); end if;
    if v_etat = p_actif then return jsonb_build_object('inchange', true, 'id', p_id); end if;
    if not p_actif and not exists (select 1 from public.echeances_familles f where f.active and f.id <> p_id) then perform public.echeances_refus('derniere_famille'); end if;
    perform public.echeances_marque('echeances_familles');
    update public.echeances_familles set active = p_actif where id = p_id;
  else
    select d.actif into v_etat from public.echeances_documents d where d.id = p_id;
    if not found then perform public.echeances_refus('document_introuvable'); end if;
    if v_etat = p_actif then return jsonb_build_object('inchange', true, 'id', p_id); end if;
    perform public.echeances_marque('echeances_documents');
    update public.echeances_documents set actif = p_actif where id = p_id;
  end if;
  perform public.echeances_marque('');
  return jsonb_build_object('id', p_id);
end $$;

create or replace function public.echeances_creer_objet(p_nom text, p_type text, p_plaque text default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); v_plaque text := nullif(btrim(coalesce(p_plaque, '')), '');
  v_autre uuid; v_id uuid := gen_random_uuid();
begin
  perform public.echeances_exiger_personne();
  if public.normaliser_texte(v_nom) = '' or char_length(v_nom) > 120 then perform public.echeances_refus('nom_obligatoire'); end if;
  if p_type is null or p_type <> all (public.liste_echeances_types_objets()) then perform public.echeances_refus('type_inconnu'); end if;
  if v_plaque is not null and p_type <> 'vehicule' then perform public.echeances_refus('plaque_sans_vehicule'); end if;
  if char_length(v_plaque) > 20 then perform public.echeances_refus('champs_invalides'); end if;
  perform public.echeances_verrou('objets');
  select o.id into v_autre from public.echeances_objets o where o.type = p_type and public.normaliser_texte(o.nom) = public.normaliser_texte(v_nom) limit 1;
  if found then
    raise exception 'Échéances : objet_existe' using errcode = 'P0001', detail = 'objet_existe', hint = v_autre::text;
  end if;
  perform public.echeances_marque('echeances_objets');
  insert into public.echeances_objets (id, nom, type, plaque) values (v_id, v_nom, p_type, v_plaque);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

-- p_champs : nom, type, plaque, actif.
create or replace function public.echeances_regler_objet(p_objet uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v public.echeances_objets%rowtype; v_nom text; v_type text; v_plaque text; v_actif boolean; v_autre uuid;
begin
  perform public.echeances_exiger_personne();
  if p_champs is null or jsonb_typeof(p_champs) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'type', 'plaque', 'actif'])) then
    perform public.echeances_refus('champs_invalides');
  end if;
  perform public.echeances_verrou('objets');
  select * into v from public.echeances_objets o where o.id = p_objet for update;
  if not found then perform public.echeances_refus('objet_introuvable'); end if;
  v_nom := v.nom; v_type := v.type; v_plaque := v.plaque; v_actif := v.actif;
  if p_champs ? 'nom' then
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if public.normaliser_texte(v_nom) = '' or char_length(v_nom) > 120 then perform public.echeances_refus('nom_obligatoire'); end if;
  end if;
  if p_champs ? 'type' then
    v_type := p_champs ->> 'type';
    if v_type is null or v_type <> all (public.liste_echeances_types_objets()) then perform public.echeances_refus('type_inconnu'); end if;
    if (v_type in ('vehicule', 'engin')) <> (v.type in ('vehicule', 'engin'))
       and (exists (select 1 from public.echeances_fiches f where f.objet_id = v.id) or exists (select 1 from public.echeances_non_concernes n where n.objet_id = v.id)) then
      perform public.echeances_refus('sorte_figee');
    end if;
  end if;
  if p_champs ? 'plaque' then v_plaque := nullif(btrim(coalesce(p_champs ->> 'plaque', '')), ''); end if;
  if p_champs ? 'actif' then
    if jsonb_typeof(p_champs -> 'actif') <> 'boolean' then perform public.echeances_refus('champs_invalides'); end if;
    v_actif := (p_champs ->> 'actif')::boolean;
  end if;
  if v_plaque is not null and v_type <> 'vehicule' then perform public.echeances_refus('plaque_sans_vehicule'); end if;
  if char_length(v_plaque) > 20 then perform public.echeances_refus('champs_invalides'); end if;
  if v_nom = v.nom and v_type = v.type and v_plaque is not distinct from v.plaque and v_actif = v.actif then return jsonb_build_object('inchange', true, 'id', v.id); end if;
  if v_nom <> v.nom or v_type <> v.type then
    select o.id into v_autre from public.echeances_objets o where o.id <> v.id and o.type = v_type and public.normaliser_texte(o.nom) = public.normaliser_texte(v_nom) limit 1;
    if found then
      raise exception 'Échéances : objet_existe' using errcode = 'P0001', detail = 'objet_existe', hint = v_autre::text;
    end if;
  end if;
  perform public.echeances_marque('echeances_objets');
  update public.echeances_objets set nom = v_nom, type = v_type, plaque = v_plaque, actif = v_actif where id = v.id;
  perform public.echeances_marque('');
  return jsonb_build_object('id', v.id);
end $$;

-- « Pas concerné » (et son retour) : une ligne de plus, la dernière fait foi. Pour l'entreprise, on éteint le document (echeances_activer).
create or replace function public.echeances_ecrire_non_concerne(p_document uuid, p_cible uuid, p_actif boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_sorte text; v_c record; v_etat boolean; v_id uuid := gen_random_uuid();
begin
  select d.sorte into v_sorte from public.echeances_documents d where d.id = p_document;
  if not found then perform public.echeances_refus('document_introuvable'); end if;
  if v_sorte = 'entreprise' or p_cible is null then perform public.echeances_refus('cible_invalide'); end if;
  if p_actif then
    select * into v_c from public.echeances_cible(v_sorte, p_cible);
  else
    select n.personne_id, n.objet_id, n.fournisseur_id into v_c from public.echeances_non_concernes n
     where n.document_id = p_document and coalesce(n.personne_id, n.objet_id, n.fournisseur_id) = p_cible order by n.ordre desc limit 1;
    if not found then return jsonb_build_object('inchange', true); end if;
  end if;
  perform public.echeances_verrou('concerne:' || p_document::text || ':' || p_cible::text);
  select n.actif into v_etat from public.echeances_non_concernes n
   where n.document_id = p_document and coalesce(n.personne_id, n.objet_id, n.fournisseur_id) = p_cible order by n.ordre desc limit 1;
  if coalesce(v_etat, false) = p_actif then return jsonb_build_object('inchange', true); end if;
  perform public.echeances_marque('echeances_non_concernes');
  insert into public.echeances_non_concernes (id, document_id, cible_sorte, personne_id, objet_id, fournisseur_id, actif)
    values (v_id, p_document, v_sorte, v_c.personne_id, v_c.objet_id, v_c.fournisseur_id, p_actif);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_poser_non_concerne(p_document uuid, p_cible uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.echeances_exiger_personne();
  return public.echeances_ecrire_non_concerne(p_document, p_cible, true);
end $$;

create or replace function public.echeances_remettre_concerne(p_document uuid, p_cible uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.echeances_exiger_personne();
  return public.echeances_ecrire_non_concerne(p_document, p_cible, false);
end $$;

-- Le « Poste » et le « Dossier » d'un salarié (le répertoire n'est pas touché). p_champs : poste, dossier.
create or replace function public.echeances_regler_dossier(p_personne uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_archive timestamptz; v_poste text := ''; v_dossier text := ''; v_av_poste text; v_av_dossier text; v_id uuid := gen_random_uuid();
begin
  perform public.echeances_exiger_personne();
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or exists (select 1 from jsonb_object_keys(p_champs) k where k <> all (array['poste', 'dossier'])) then
    perform public.echeances_refus('champs_invalides');
  end if;
  select p.archive_le into v_archive from public.crmsql_personnes p where p.id = p_personne;
  if not found then perform public.echeances_refus('personne_introuvable'); end if;
  if v_archive is not null or not exists (select 1 from public.crmsql_personnes_etiquettes pe join public.crmsql_etiquettes e on e.id = pe.etiquette_id
                                           where pe.personne_id = p_personne and pe.actif and e.code = 'salarie') then
    perform public.echeances_refus('personne_pas_salarie');
  end if;
  perform public.echeances_verrou('dossier:' || p_personne::text);
  select d.poste, d.dossier into v_poste, v_dossier from public.echeances_dossiers d where d.personne_id = p_personne order by d.ordre desc limit 1;
  v_poste := coalesce(v_poste, ''); v_dossier := coalesce(v_dossier, '');
  v_av_poste := v_poste; v_av_dossier := v_dossier;
  if p_champs ? 'poste' then
    v_poste := btrim(coalesce(p_champs ->> 'poste', ''));
    if char_length(v_poste) > 80 or v_poste ~ '[\x01-\x1f\x7f]' then perform public.echeances_refus('poste_trop_long'); end if;
  end if;
  if p_champs ? 'dossier' then
    v_dossier := btrim(coalesce(p_champs ->> 'dossier', ''));
    if char_length(v_dossier) > 500 or v_dossier ~ '[\x01-\x1f\x7f]' then perform public.echeances_refus('dossier_invalide'); end if;
  end if;
  if v_poste = v_av_poste and v_dossier = v_av_dossier then return jsonb_build_object('inchange', true); end if;
  perform public.echeances_marque('echeances_dossiers');
  insert into public.echeances_dossiers (id, personne_id, poste, dossier) values (v_id, p_personne, v_poste, v_dossier);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

-- L'e-mail de la semaine : réglé à l'écran seulement.
create or replace function public.echeances_regler_courriel(p_actif boolean, p_adresses text[]) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_adresses text[]; v_av record; v_id uuid := gen_random_uuid();
begin
  perform public.echeances_exiger_personne();
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then perform public.echeances_refus('reglage_par_ecran'); end if;
  select coalesce(array_agg(x.a order by x.i), '{}') into v_adresses
    from (select lower(btrim(a)) as a, min(i) as i from unnest(coalesce(p_adresses, '{}'::text[])) with ordinality as u(a, i) group by 1) x;
  if cardinality(v_adresses) > 10 or exists (select 1 from unnest(v_adresses) a where not coalesce(public.est_email(a), false)) then
    perform public.echeances_refus('adresse_invalide');
  end if;
  perform public.echeances_verrou('reglages');
  select r.courriel_actif, r.courriel_adresses into v_av from public.echeances_reglages r order by r.ordre desc limit 1;
  if coalesce(p_actif, false) = coalesce(v_av.courriel_actif, false) and v_adresses = coalesce(v_av.courriel_adresses, '{}'::text[]) then
    return jsonb_build_object('inchange', true);
  end if;
  perform public.echeances_marque('echeances_reglages');
  insert into public.echeances_reglages (id, courriel_actif, courriel_adresses) values (v_id, coalesce(p_actif, false), v_adresses);
  perform public.echeances_marque('');
  return jsonb_build_object('id', v_id);
end $$;

-- ------------------------------------------------------------------ 7. La routine de l'e-mail (entrée bornée, modèle 083 et 085)
create or replace function public.echeances_entrer_courriel() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine'
     or coalesce(public.utilisateur_courant(), '') <> 'robot:routine' or coalesce(public.espace_courant(), '') = ''
     or coalesce(current_setting('transaction_read_only', true), '') <> 'on' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.echeances_courriel', '1', true);
  return public.utilisateur_courant();
end $$;

-- Des nombres seulement. Du répertoire, seul l'indicateur « archivé » est regardé (un salarié archivé sort de « à traiter ») : aucun nom, aucune donnée.
create or replace function public.echeances_compter_a_traiter() returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_total integer; v_salaries integer;
begin
  perform set_config('app.echeances_courriel_lit', '1', true);
  select count(*), count(*) filter (where f.cible_sorte = 'salarie') into v_total, v_salaries
    from public.echeances_fiches f
    left join public.echeances_objets o on o.id = f.objet_id
   where f.retire_le is null
     and not exists (select 1 from public.echeances_fiches g where g.document_id = f.document_id and g.personne_id is not distinct from f.personne_id
                      and g.objet_id is not distinct from f.objet_id and g.fournisseur_id is not distinct from f.fournisseur_id and g.retire_le is null and g.ordre > f.ordre)
     and public.echeances_etat(f.date_fin, f.sans_fin, f.rappel_jours, public.echeances_jour()) in ('expire', 'bientot')
     and (o.id is null or o.actif)
     and not exists (select 1 from public.crmsql_personnes p where p.id = f.personne_id and p.archive_le is not null)
     and not exists (select 1 from public.fournisseurs s where s.id = f.fournisseur_id and s.archive_le is not null);
  perform set_config('app.echeances_courriel_lit', '', true);
  return jsonb_build_object('a_traiter', v_total, 'dont_salarie', v_salaries);
end $$;

-- Les lignes de l'e-mail : jamais une fiche de salarié (filtre sur la colonne de la fiche), 20 au plus, le répertoire n'est pas lu.
create or replace function public.echeances_lignes_courriel() returns table(document text, concerne text, date_fin date, jours integer)
language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  perform set_config('app.echeances_courriel_lit', '1', true);
  return query
  select d.nom, coalesce(o.nom, s.nom), f.date_fin, (f.date_fin - public.echeances_jour())::integer
    from public.echeances_fiches f
    join public.echeances_documents d on d.id = f.document_id
    left join public.echeances_objets o on o.id = f.objet_id
    left join public.fournisseurs s on s.id = f.fournisseur_id
   where f.cible_sorte <> 'salarie' and f.retire_le is null
     and not exists (select 1 from public.echeances_fiches g where g.document_id = f.document_id and g.personne_id is not distinct from f.personne_id
                      and g.objet_id is not distinct from f.objet_id and g.fournisseur_id is not distinct from f.fournisseur_id and g.retire_le is null and g.ordre > f.ordre)
     and public.echeances_etat(f.date_fin, f.sans_fin, f.rappel_jours, public.echeances_jour()) in ('expire', 'bientot')
     and (o.id is null or o.actif) and (s.id is null or s.archive_le is null)
   order by f.date_fin, d.nom, f.ordre
   limit 20;
  perform set_config('app.echeances_courriel_lit', '', true);
end $$;

-- La routine note l'envoi AVANT d'envoyer : au pire un e-mail manque une semaine, jamais deux ne partent.
create or replace function public.echeances_noter_envoi(p_semaine date, p_nb_adresses integer, p_nb_echeances integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid();
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine'
     or coalesce(public.utilisateur_courant(), '') <> 'robot:routine' or coalesce(public.espace_courant(), '') = '' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  if p_semaine is null or extract(isodow from p_semaine) <> 1 then perform public.echeances_refus('date_invalide'); end if;
  perform set_config('app.echeances_envoi', '1', true);
  perform public.echeances_marque('echeances_envois');
  begin
    insert into public.echeances_envois (id, semaine, nb_adresses, nb_echeances) values (v_id, p_semaine, p_nb_adresses, p_nb_echeances);
  exception when unique_violation then
    perform public.echeances_refus('deja_envoye');
  end;
  perform public.echeances_marque('');
  perform set_config('app.echeances_envoi', '', true);
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.echeances_socle() returns integer language sql immutable as $$ select 211 $$;

-- ------------------------------------------------------------------ 8. Les vues (security_invoker ; lues par le service seul)
-- Les salariés du répertoire (type de fiche « salarie »), lus par jointure, jamais recopiés.
create or replace view public.v_echeances_gens with (security_invoker = true) as
  select p.id as personne_id, p.nom, p.archive_le is not null as archive
    from public.crmsql_personnes p
   where public.echeances_acces_personne()   -- le répertoire est lisible par n8n : les vues du module, non (K19) ; la routine non plus
     and exists (select 1 from public.crmsql_personnes_etiquettes pe join public.crmsql_etiquettes e on e.id = pe.etiquette_id
                  where pe.personne_id = p.id and pe.actif and e.code = 'salarie');

create or replace view public.v_echeances_etats with (security_invoker = true) as
  select x.id, x.document_id, x.document_nom, x.duree_mois, x.famille_id, x.famille_nom, x.cible_sorte, x.cible_id, x.cible_nom,
         x.personne_id, x.objet_id, x.fournisseur_id, x.date_fin, x.sans_fin, x.rappel_jours, x.note, x.retire_le, x.test, x.ordre, x.cree_le,
         x.en_cours,
         case when x.retire_le is not null then 'retiree' when not x.en_cours then 'remplacee' else x.etat_calcule end as etat,
         x.jours,
         x.en_cours and x.etat_calcule in ('expire', 'bientot') and not x.cible_sortie as a_traiter,
         x.nb_fichiers
    from (
      select f.id, f.document_id, d.nom as document_nom, d.duree_mois, d.famille_id, fa.nom as famille_nom, f.cible_sorte,
             coalesce(f.personne_id, f.objet_id, f.fournisseur_id) as cible_id, coalesce(p.nom, o.nom, s.nom) as cible_nom,
             f.personne_id, f.objet_id, f.fournisseur_id, f.date_fin, f.sans_fin, f.rappel_jours, f.note, f.retire_le, f.test, f.ordre, f.cree_le,
             f.retire_le is null and not exists (select 1 from public.echeances_fiches g where g.document_id = f.document_id and g.personne_id is not distinct from f.personne_id
                      and g.objet_id is not distinct from f.objet_id and g.fournisseur_id is not distinct from f.fournisseur_id and g.retire_le is null and g.ordre > f.ordre) as en_cours,
             public.echeances_etat(f.date_fin, f.sans_fin, f.rappel_jours, public.echeances_jour()) as etat_calcule,
             (f.date_fin - public.echeances_jour())::integer as jours,
             coalesce(p.archive_le is not null, false) or coalesce(not o.actif, false) or coalesce(s.archive_le is not null, false) as cible_sortie,
             (select count(*)::integer from public.echeances_fichiers fi where fi.fiche_id = f.id and fi.retire_le is null) as nb_fichiers
        from public.echeances_fiches f
        join public.echeances_documents d on d.id = f.document_id
        join public.echeances_familles fa on fa.id = d.famille_id
        left join public.crmsql_personnes p on p.id = f.personne_id
        left join public.echeances_objets o on o.id = f.objet_id
        left join public.fournisseurs s on s.id = f.fournisseur_id) x;

-- Ce qui manque : (a) salarié actif × document « attendu pour tous », (b) document d'entreprise allumé sans fiche.
create or replace view public.v_echeances_manquants with (security_invoker = true) as
  select d.sorte, d.id as document_id, d.nom as document_nom, fa.id as famille_id, fa.nom as famille_nom, g.personne_id, g.nom as personne_nom,
         fa.ordre as famille_ordre, d.ordre as document_ordre
    from public.echeances_documents d
    join public.echeances_familles fa on fa.id = d.famille_id
    join public.v_echeances_gens g on not g.archive
   where d.sorte = 'salarie' and d.attendu_pour_tous and d.actif and fa.active
     and not exists (select 1 from public.echeances_fiches f where f.document_id = d.id and f.personne_id = g.personne_id and f.retire_le is null)
     and not coalesce((select n.actif from public.echeances_non_concernes n where n.document_id = d.id and n.personne_id = g.personne_id order by n.ordre desc limit 1), false)
  union all
  select d.sorte, d.id, d.nom, fa.id, fa.nom, null::uuid, null::text, fa.ordre, d.ordre
    from public.echeances_documents d
    join public.echeances_familles fa on fa.id = d.famille_id
   where d.sorte = 'entreprise' and d.actif and fa.active
     and not exists (select 1 from public.echeances_fiches f where f.document_id = d.id and f.retire_le is null);

create or replace view public.v_echeances_salaries with (security_invoker = true) as
  select g.personne_id, g.nom, coalesce(do_.poste, '') as poste, coalesce(do_.dossier, '') as dossier,
         (select count(*)::integer from public.echeances_documents d join public.echeances_familles fa on fa.id = d.famille_id
           where d.sorte = 'salarie' and d.attendu_pour_tous and d.actif and fa.active
             and not coalesce((select n.actif from public.echeances_non_concernes n where n.document_id = d.id and n.personne_id = g.personne_id order by n.ordre desc limit 1), false)) as nb_attendus,
         (select count(*)::integer from public.v_echeances_etats e join public.echeances_documents d on d.id = e.document_id join public.echeances_familles fa on fa.id = d.famille_id
           where e.personne_id = g.personne_id and e.en_cours and e.etat in ('a_jour', 'sans_fin') and d.attendu_pour_tous and d.actif and fa.active
             and not coalesce((select n.actif from public.echeances_non_concernes n where n.document_id = d.id and n.personne_id = g.personne_id order by n.ordre desc limit 1), false)) as nb_a_jour,
         coalesce((select jsonb_agg(m.document_nom order by m.famille_ordre, m.document_ordre) from public.v_echeances_manquants m where m.personne_id = g.personne_id), '[]'::jsonb) as manquants,
         coalesce((select jsonb_agg(e.document_nom order by e.date_fin, e.ordre) from public.v_echeances_etats e where e.personne_id = g.personne_id and e.a_traiter), '[]'::jsonb) as a_renouveler
    from public.v_echeances_gens g
    left join lateral (select d.poste, d.dossier from public.echeances_dossiers d where d.personne_id = g.personne_id order by d.ordre desc limit 1) do_ on true
   where not g.archive;

create or replace view public.v_echeances_objets with (security_invoker = true) as
  select o.id, o.nom, o.type, o.plaque, o.actif, pr.date_fin as prochaine_date_fin, pr.document_nom as prochaine_document,
         coalesce((select jsonb_agg(jsonb_build_object('document', e.document_nom, 'etat', e.etat) order by e.date_fin, e.ordre)
                     from public.v_echeances_etats e where e.objet_id = o.id and e.a_traiter), '[]'::jsonb) as a_traiter
    from public.echeances_objets o
    left join lateral (select e.date_fin, e.document_nom from public.v_echeances_etats e
                        where e.objet_id = o.id and e.en_cours and e.date_fin is not null order by e.date_fin, e.ordre limit 1) pr on true;

-- La colonne neuve des fournisseurs, avant la vue qui la lit (sa garde et modifier_fournisseur sont à la section 9).
alter table public.fournisseurs add column if not exists sous_traitant boolean not null default false;
comment on column public.fournisseurs.sous_traitant is 'Ce fournisseur est aussi un sous-traitant (module Échéances). Coché par une personne (modifier_fournisseur, 211).';

-- Les fournisseurs cochés « sous-traitant » et leurs fiches en cours EXPIRÉES (lue par l'alerte de la facture).
create or replace view public.v_echeances_sous_traitants with (security_invoker = true) as
  select e.fournisseur_id, e.cible_nom as fournisseur_nom, e.document_id, e.document_nom, e.date_fin
    from public.v_echeances_etats e
    join public.fournisseurs s on s.id = e.fournisseur_id
   where s.sous_traitant and s.archive_le is null and e.en_cours and e.etat = 'expire';

-- ------------------------------------------------------------------ 9. Le fournisseur « sous-traitant » (colonne neuve + modifier_fournisseur)

-- La case ne change que par modifier_fournisseur (qui vérifie la personne).
create or replace function public.sous_traitant_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.sous_traitant) or (tg_op = 'UPDATE' and new.sous_traitant is distinct from old.sous_traitant) then
    if coalesce(current_setting('app.sous_traitant_par_fonction', true), '') <> 'oui' then
      raise exception 'Fournisseur : la case « sous-traitant » se coche depuis la fiche du fournisseur' using errcode = 'P0001', detail = 'sous_traitant_reserve';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ac_sous_traitant_garde on public.fournisseurs;
create trigger ac_sous_traitant_garde before insert or update of sous_traitant on public.fournisseurs for each row execute function public.sous_traitant_garde();

-- Corps de 110 MOT POUR MOT ; les ajouts sont marqués « 211 ».
create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
  v_essai boolean;
  v_court text;
  v_vend text;
  v_sous_traitant boolean;   -- 211
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai', 'nom_court', 'vend', 'sous_traitant']) order by k limit 1;   -- 211 : sous_traitant
  if v_inconnue is not null then
    raise exception 'Fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if p_champs ? 'essai' then
    if jsonb_typeof(p_champs -> 'essai') <> 'boolean' then
      raise exception 'Fournisseur : « essai » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
      raise exception 'Fournisseur : seul l''écran marque un fournisseur d''essai' using errcode = 'P0001', detail = 'essai_reserve';
    end if;
  end if;
  -- 211 : « sous_traitant » est le geste d'une personne (écran ou son assistant), jamais n8n ni un robot.
  if p_champs ? 'sous_traitant' then
    if jsonb_typeof(p_champs -> 'sous_traitant') <> 'boolean' then
      raise exception 'Fournisseur : « sous_traitant » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if not has_function_privilege('public.geste_d_une_personne()', 'execute') then
      raise exception 'Fournisseur : seule une personne coche « sous-traitant »' using errcode = 'P0001', detail = 'sous_traitant_reserve';
    end if;
    if not public.geste_d_une_personne() then
      raise exception 'Fournisseur : seule une personne coche « sous-traitant »' using errcode = 'P0001', detail = 'sous_traitant_reserve';
    end if;
  end if;
  select * into v_avant from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_nom := v_avant.nom;
  v_email := v_avant.email;
  v_essai := v_avant.essai;
  v_court := v_avant.nom_court;
  v_vend := v_avant.vend;
  v_sous_traitant := v_avant.sous_traitant;   -- 211
  if p_champs ? 'nom' then
    if jsonb_typeof(p_champs -> 'nom') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if char_length(v_nom) = 0 then
      raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
    end if;
    if char_length(v_nom) > 200 then
      raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
    end if;
  end if;
  if p_champs ? 'email' then
    if jsonb_typeof(p_champs -> 'email') not in ('string', 'null') then
      raise exception 'Fournisseur : l''e-mail doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_email := nullif(btrim(coalesce(p_champs ->> 'email', '')), '');
    if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
      raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
    end if;
  end if;
  if p_champs ? 'nom_court' then
    if jsonb_typeof(p_champs -> 'nom_court') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom court doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_court := nullif(btrim(regexp_replace(replace(coalesce(p_champs ->> 'nom_court', ''), chr(160), ' '), '\s+', ' ', 'g')), '');
    if char_length(v_court) > 14 then
      raise exception 'Fournisseur : le nom court est trop long (14 caractères au plus)' using errcode = 'P0001', detail = 'nom_court_trop_long';
    end if;
  end if;
  -- 110 : ce que vend le fournisseur. null = retour à « inconnu ». Le cadenas fournisseurs_vend_garde (090) refuse ensuite tout appelant qui n'est pas une personne.
  if p_champs ? 'vend' then
    if jsonb_typeof(p_champs -> 'vend') = 'null' then
      v_vend := null;
    elsif jsonb_typeof(p_champs -> 'vend') = 'string' and (p_champs ->> 'vend') = any (array['materiaux', 'services', 'les_deux']) then
      v_vend := p_champs ->> 'vend';
    else
      raise exception 'Fournisseur : ce que vend le fournisseur est « materiaux », « services » ou « les_deux »' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if p_champs ? 'sous_traitant' then v_sous_traitant := (p_champs ->> 'sous_traitant')::boolean; end if;   -- 211
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai
     and v_court is not distinct from v_avant.nom_court and v_vend is not distinct from v_avant.vend
     and v_sous_traitant is not distinct from v_avant.sous_traitant then   -- 211
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  if v_sous_traitant is distinct from v_avant.sous_traitant then perform set_config('app.sous_traitant_par_fonction', 'oui', true); end if;   -- 211
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai, nom_court = v_court, vend = v_vend, sous_traitant = v_sous_traitant where id = p_id;   -- 211
  perform set_config('app.essai_par_fonction', '', true);
  perform set_config('app.sous_traitant_par_fonction', '', true);   -- 211
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_avant.nom_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_avant.vend) else '{}'::jsonb end
      || case when v_sous_traitant is distinct from v_avant.sous_traitant then jsonb_build_object('sous_traitant', v_avant.sous_traitant) else '{}'::jsonb end,   -- 211
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_vend) else '{}'::jsonb end
      || case when v_sous_traitant is distinct from v_avant.sous_traitant then jsonb_build_object('sous_traitant', v_sous_traitant) else '{}'::jsonb end);   -- 211
end $$;

do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

-- ------------------------------------------------------------------ 10. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('echeances_familles', 'source', null, null, false, 'Les familles de documents à échéance (listes de départ et familles créées).', 'Une famille se crée par son nom, réglable ; le code de départ ne sert qu''à ne pas la poser deux fois.'),
  ('echeances_documents', 'source', null, null, false, 'Les documents à échéance d''une famille : ce qu''ils concernent, le rappel, allumé ou non.', 'Un document se crée par son nom, réglable ; le code de départ ne sert qu''à ne pas le poser deux fois.'),
  ('echeances_fiches', 'source', null, null, false, 'Une échéance : un document pour une cible (personne, objet, fournisseur ou l''entreprise), avec sa date de fin.', 'Plusieurs fiches par document et cible : les anciennes sont l''historique.'),
  ('echeances_fichiers', 'source', null, null, false, 'Les PDF joints à une échéance (le fichier lui-même est dans le stockage).', 'Un fichier retiré peut être joint de nouveau.'),
  ('echeances_objets', 'source', null, null, false, 'Les véhicules, engins, matériels et locaux suivis.', 'Le nom est réglable ; le doublon est refusé par la fonction.'),
  ('echeances_non_concernes', 'source', null, null, false, 'Les « pas concerné » posés ou levés par une personne (ajout seul).', 'Historique en ajout seul : la dernière ligne fait foi.'),
  ('echeances_dossiers', 'source', null, null, false, 'Le poste et le dossier d''un salarié, propres au module (ajout seul).', 'Historique en ajout seul : la dernière ligne fait foi.'),
  ('echeances_reglages', 'source', null, null, false, 'Le réglage de l''e-mail de la semaine (la dernière ligne fait foi).', 'Historique : la dernière ligne fait foi.'),
  ('echeances_envois', 'source', null, null, false, 'La trace des e-mails partis : des nombres seulement, une ligne par semaine.', 'Trace en ajout seul ; une seule ligne par semaine.'),
  ('echeances_ouvertures', 'source', null, null, false, 'La trace des ouvertures de fichiers : qui, quand, par où.', 'Trace en ajout seul.'),
  ('echeances_changements', 'source', null, null, false, 'La trace des corrections d''une échéance : champ, avant, après, qui, quand.', 'Trace en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_contrainte_liste('echeances_documents', 'echeances_documents_sorte_liste', 'sorte = any (public.liste_echeances_sortes())');
select public.poser_contrainte_liste('echeances_documents', 'echeances_documents_niveau_liste', 'niveau is null or niveau = any (public.liste_echeances_niveaux())');
select public.poser_contrainte_liste('echeances_objets', 'echeances_objets_type_liste', 'type = any (public.liste_echeances_types_objets())');
select public.poser_contrainte_liste('echeances_fiches', 'echeances_fiches_cible_sorte_liste', 'cible_sorte = any (public.liste_echeances_sortes())');
select public.poser_contrainte_liste('echeances_fiches', 'echeances_fiches_retire_par_liste', 'retire_par is null or public.est_personne_valide(retire_par)');
select public.poser_contrainte_liste('echeances_fichiers', 'echeances_fichiers_retire_par_liste', 'retire_par is null or public.est_personne_valide(retire_par)');
select public.poser_contrainte_liste('echeances_non_concernes', 'echeances_non_concernes_cible_sorte_liste', 'cible_sorte = any (public.liste_echeances_sortes())');
select public.poser_contrainte_liste('echeances_changements', 'echeances_changements_champ_liste', 'champ = any (public.liste_echeances_champs())');

select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t)
  from unnest(array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes',
                    'echeances_dossiers', 'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements']) as t;
select public.poser_liste_tables_journal();

select public.remplir_mode_emploi();
-- Rien ne s'écrit en direct dans ce module : tout passe par ses fonctions.
update public.mode_emploi_champs set categorie = 'saisi', modifiable = 'non', phrase_cadenas = 'Se change dans le module Échéances.', ecrit_a_la_main = true
 where espace_id = public.espace_courant() and objet like 'echeances\_%' and modifiable <> 'non';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('fournisseurs', 'sous_traitant', 'saisi', 'non', 'La case « sous-traitant » se coche depuis la fiche du fournisseur.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;
select public.structure_fin();

-- ------------------------------------------------------------------ 11. Les droits (reposés à chaque passage)
do $$
declare r record; v_roles text := 'public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
begin
  if exists (select 1 from pg_roles where rolname = 'robot_tiers') then v_roles := v_roles || ', robot_tiers'; end if;
  for r in select c.relname as nom from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
            and (c.relname like 'echeances\_%' or c.relname like 'v\_echeances\_%') loop
    execute format('revoke all on public.%I from %s', r.nom, v_roles);
  end loop;
  for r in select p.oid::regprocedure::text as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like 'echeances\_%' or p.proname like 'liste\_echeances\_%' or p.proname = 'sous_traitant_garde') loop
    execute format('revoke all on function %s from %s', r.sig, v_roles);
    if r.proname <> 'sous_traitant_garde' then execute format('grant execute on function %s to porte', r.sig); end if;
  end loop;
  -- test 11 : les listes fermées sont exécutables par porte et robot_reflets.
  for r in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'liste\_echeances\_%' loop
    execute format('grant execute on function %s to robot_reflets', r.sig);
  end loop;
end $$;

grant select, insert on public.echeances_familles, public.echeances_documents, public.echeances_fiches, public.echeances_fichiers, public.echeances_objets,
  public.echeances_non_concernes, public.echeances_dossiers, public.echeances_reglages, public.echeances_envois, public.echeances_ouvertures,
  public.echeances_changements to porte;
grant update (nom, active, ordre) on public.echeances_familles to porte;
grant update (nom, sorte, rappel_jours, duree_mois, actif, attendu_pour_tous, ordre) on public.echeances_documents to porte;
grant update (nom, type, plaque, actif) on public.echeances_objets to porte;
grant update (date_fin, sans_fin, rappel_jours, note, retire_le, retire_par) on public.echeances_fiches to porte;
grant update (retire_le, retire_par) on public.echeances_fichiers to porte;
grant select on public.v_echeances_gens, public.v_echeances_etats, public.v_echeances_manquants, public.v_echeances_salaries, public.v_echeances_objets,
  public.v_echeances_sous_traitants to porte;

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
