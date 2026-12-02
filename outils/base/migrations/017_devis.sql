-- 017 : les devis du futur « Devis 0.2.0 » (identifiant interne devisbase), décisions du 28/11/2026.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait après la fusion).
--
-- Six tables SOURCE, rangées par espace comme toutes les autres :
--   devis           : une ligne par VERSION d'un devis (la racine est la version 1 : racine_id = id) ; statut, numéro, client,
--                     chantier, réglages de prix, totaux ; ce que la base ne contrôle pas va dans « complements » (jsonb).
--   devis_sections  : les sections et sous-sections (niveau 1 ou 2) d'une version.
--   devis_lignes    : les lignes d'une version (copie de travail ; l'article est recopié, la ligne ne change pas si l'article change).
--   devis_figes     : la PHOTO du devis prise à la finalisation (JSON complet, émetteur et client figés, empreinte posée par la
--                     base) : c'est elle qui fait foi après la finalisation. Ajout seul.
--   devis_pdf       : l'état du PDF officiel (un par version finalisée) ; aucun lien public (le lien signé viendra en PR 8).
--   devis_compteurs : les compteurs des numéros, un par genre (global, test) et par espace.
-- Ce que la base tient elle-même (déclencheurs, refus P0001 avec un « detail ») :
--   un numéro jamais donné deux fois : DEV-AAAA-MM-JJ-NNN (jour de la finalisation, heure de Paris) ou TEST-NNN, pris par la base
--   à la finalisation (brouillon → en_attente_envoi) sous le verrou de la ligne du compteur, dans la même transaction (section 3 du
--   déclencheur ac_devis_regles) ; un devis finalisé qui ne change plus (gel) ; des transitions de statut permises seulement ;
--   aucun devis finalisé sans sa photo (contrôle différé à la validation de la transaction).
-- Décisions qui encadrent cette migration :
--   un chantier peut avoir PLUSIEURS devis (chantier_id n'est pas unique) ; une porte par action (le service devis-base.js écrira,
--   PR 7a, 7b et 8) ; n8n ne fait que LIRE (robot_reflets : lecture seule sur les six tables) ; rien ne se supprime (un devis
--   « supprimé » est archivé avec le motif « supprimee », son numéro n'est jamais réutilisé) ; numéros DEV-AAAA-MM-JJ-NNN et
--   TEST-NNN comme 0.1.0 ; 0.1.0 et 0.2.0 ne sont jamais allumés ensemble dans un espace.
-- Choix :
--   Une ligne par version ; la racine est la version 1 ; une seule version brouillon vivante par racine ; les versions partagent
--   le numéro.
--   Le numéro, les dates de transition (envoye_le, accepte_le, refuse_le, remplace_le) et finalise_le sont posés par la base seule ;
--   la requête ne les envoie jamais (elle est refusée si elle essaie).
--   devis_figes fait foi après la finalisation ; devis_lignes reste la copie de travail, figée par déclencheur.
--   « complements » garde ce que la base ne contrôle pas (forme seulement) : infos de travaux, déchets, ajustement, affichage, modes
--   de paiement, textes, notes de bas de page, mention de TVA réduite figée, ancien acompte, primes, retenue de garantie. Tout ce
--   dont SQL a besoin (statut, numéro, client, chantier, totaux, TVA, remise, lignes) est en colonnes.
--   Client : identifiants Firestore des fiches du socle (personne, organisation ; les deux permis comme 0.1.0), sans clé étrangère
--   (le socle vit dans Firestore) ; le nom est figé à la finalisation (client_nom_fige, écrit par le service).
--   Le chantier se choisit ou se change à TOUT moment, même après la finalisation : c'est un LIEN, souvent créé après la signature
--   (comme l'affaire choisie plus tard en 0.1.0) ; l'adresse des travaux, elle, est du contenu : figée.
--   Retirer une section ou une ligne = actif = false (jamais de suppression, règle 6), comme 015 et 016.
--   Supprimer un devis = archiver avec archive_motif = 'supprimee' ; son numéro reste pris.
--   Aucun compteur ne recule (global comme test) : un numéro TEST- n'est jamais redonné non plus (voir ac_devis_compteurs_regles).
--   Pas de lien avec une affaire, pas d'historique des envois (devis_envois, plus tard), pas de vue (plus tard).
--   Un devis naît toujours brouillon : la reprise des devis de Jérôme depuis Firestore aura sa propre voie, décidée à ce moment-là.
--   Colonnes « ordre » et pas « rang » (classé « sécurité » par remplir_mode_emploi, 013).
--   Noms GÉNÉRIQUES (règle de Jérôme du 28/11/2026) : aucun mot propre au BTP dans les tables, colonnes, contraintes, index,
--   déclencheurs et fonctions de 017 ; le mot métier se personnalise à l'affichage. D'où « composition » (la composition figée d'un
--   article composé, ex. un ouvrage) et non « ouvrage ». Seule exception : chantier_id (et ses devis_chantier_fk / devis_chantier_idx),
--   la clé vers la table EXISTANTE chantiers, gardée pour rester cohérente ; le renommage de chantiers viendra dans une PR à part.
--   Les valeurs de type des lignes reprennent la liste EXISTANTE des articles (014, liste_types_article : des CODES type01… depuis la
--   PR 7a du 28/11/2026, la base d'essai installée avant passe par 018), plus « libre » et « saut ».
-- Droits : porte lit, ajoute et modifie ; robot_reflets (n8n) et indicateurs LISENT seulement. Posés ici (017 sera jouée SEULE, sans
-- rejouer 007) ET dans la boucle de 007 (rejouée par tester.js).
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-016), en une transaction
-- (psql -1, lock_timeout=5s), workflows n8n coupés et personne à l'écran. Verrous sur les tables existantes (mesurés, voir la PR) :
-- 1re application : journal_modifications en AccessExclusive (toute écriture attend la fin de la transaction) ; chantiers,
-- articles_vente et familles_articles en ShareRowExclusive (les lectures passent, les écritures attendent). Au rejeu : seulement
-- journal_modifications parmi les tables existantes ; les six tables des devis sont alors verrouillées en exclusif le temps de la
-- transaction (poser_socle repose déclencheurs et règle de sécurité : les écrans des devis attendent). Si n8n écrit à cet instant,
-- 017 attend 5 s puis s'annule sans rien appliquer : on relance.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_vente_references') is null or to_regclass('public.chantiers') is null then
    raise exception '017 demande les migrations 002 et 016';
  end if;
end $$;

-- Les verrous forts d'abord, sans rien tenir d'autre (remarque de Fable sur 016 : au rejeu, le journal n'était verrouillé qu'à la fin).
-- Le journal : TOUJOURS (1re application ET rejeu : chaque écriture de la migration y passe). Les tables visées par les clés
-- étrangères : à la 1re application seulement (au rejeu, aucune clé n'est reposée). « chantiers » : la clé devis.chantier_id la
-- verrouille, et n8n peut écrire des chantiers (Achats). Dans un bloc « do » : tester.js joue les migrations sans transaction, où
-- « lock table » seul serait refusé.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.devis') is null then
    lock table public.chantiers, public.articles_vente, public.familles_articles in share row exclusive mode;
  end if;
end $$;

-- La liste des types d'une ligne de devis : ceux des articles (014), plus « libre » (ligne tapée sans article) et « saut » (saut de page).
-- Vide permis : un article non classé, comme 0.1.0.
create or replace function public.liste_types_ligne_devis() returns text[]
language sql immutable parallel safe as $$
  select public.liste_types_article() || array['libre', 'saut']::text[]
$$;

-- Pose (ou repose) une liste de contraintes CHECK sur les tables NEUVES de 017 : drop puis add (verrou sur la seule table des devis).
-- Chaque élément : {table, nom, expression}.
create or replace function pg_temp.poser_checks(p text[]) returns void language plpgsql as $$
declare i int;
begin
  for i in 1 .. array_length(p, 1) loop
    execute format('alter table public.%I drop constraint if exists %I', p[i][1], p[i][2]);
    execute format('alter table public.%I add constraint %I check (%s)', p[i][1], p[i][2], p[i][3]);
  end loop;
end $$;

-- ------------------------------------------------------------------ 1. devis (une ligne par version)
create table if not exists public.devis (
  id uuid primary key default gen_random_uuid(),
  racine_id uuid not null,
  version integer not null default 1,
  numero text,
  statut text not null default 'brouillon',
  test boolean not null default false,
  nom text,
  objet text,
  client_personne_id text,
  client_organisation_id text,
  client_nom_fige text,
  chantier_id uuid,
  adresses jsonb not null default '{}'::jsonb,
  destinataires jsonb not null default '[]'::jsonb,
  copie jsonb not null default '[]'::jsonb,
  mode_marge text not null default 'majoration',
  marge numeric not null default 0,
  taux_tva_defaut numeric not null default 20,
  regime_tva text not null default 'assujetti',
  autoliquidation boolean not null default false,
  remise_type text,
  remise_valeur numeric,
  acomptes jsonb not null default '[]'::jsonb,
  complements jsonb not null default '{}'::jsonb,
  date_emission date,
  expire_le date,
  duree_validite_jours integer,
  total_ht numeric,
  total_tva numeric,
  total_ttc numeric,
  finalise_le timestamptz,
  envoye_le timestamptz,
  accepte_le timestamptz,
  refuse_le timestamptz,
  remplace_le timestamptz,
  archive_motif text
);
select public.poser_socle('devis');
-- Clés étrangères APRÈS poser_socle (elles s'appuient sur l'unicité (espace_id, id)) : le même espace est garanti. Ajoutées
-- SEULEMENT si elles manquent (comme 016) : au rejeu, le drop d'une clé verrouillerait chantiers et bloquerait n8n.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis'::regclass and conname = 'devis_racine_fk') then
    alter table public.devis add constraint devis_racine_fk foreign key (espace_id, racine_id) references public.devis (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis'::regclass and conname = 'devis_chantier_fk') then
    alter table public.devis add constraint devis_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
  end if;
end $$;
-- Les gardes de forme. Une marge négative est permise dans un BROUILLON (comme 0.1.0) : c'est la finalisation du service
-- (erreursFinalisation) qui la refuse. Tableaux JSON : « case » pour ne dépendre d'aucun ordre d'évaluation.
select pg_temp.poser_checks(array[
  ['devis', 'devis_version_check', 'version between 1 and 999'],
  ['devis', 'devis_numero_format', 'numero is null or numero ~ ''^(DEV-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{3,}|TEST-[0-9]{3,})$'''],
  ['devis', 'devis_statut_liste', 'statut = any (array[''brouillon'', ''en_attente_envoi'', ''envoye'', ''accepte'', ''refuse'', ''remplace''])'],
  ['devis', 'devis_nom_check', 'nom is null or char_length(nom) <= 80'],
  ['devis', 'devis_objet_check', 'objet is null or char_length(objet) <= 500'],
  ['devis', 'devis_client_personne_check', 'client_personne_id is null or (char_length(client_personne_id) between 1 and 200 and strpos(client_personne_id, ''/'') = 0)'],
  ['devis', 'devis_client_organisation_check', 'client_organisation_id is null or (char_length(client_organisation_id) between 1 and 200 and strpos(client_organisation_id, ''/'') = 0)'],
  ['devis', 'devis_client_nom_check', 'client_nom_fige is null or char_length(client_nom_fige) <= 300'],
  ['devis', 'devis_adresses_check', 'jsonb_typeof(adresses) = ''object'''],
  ['devis', 'devis_destinataires_check', 'case when jsonb_typeof(destinataires) = ''array'' then jsonb_array_length(destinataires) <= 10 else false end'],
  ['devis', 'devis_copie_check', 'case when jsonb_typeof(copie) = ''array'' then jsonb_array_length(copie) <= 10 else false end'],
  ['devis', 'devis_mode_marge_liste', 'mode_marge = any (array[''majoration'', ''marge_vente''])'],
  ['devis', 'devis_marge_check', 'marge between -1000 and 1000'],
  ['devis', 'devis_taux_tva_check', 'taux_tva_defaut between 0 and 100'],
  ['devis', 'devis_regime_tva_liste', 'regime_tva = any (array[''assujetti'', ''franchise''])'],
  ['devis', 'devis_remise_type_liste', 'remise_type = any (array[''pourcentage'', ''montant''])'],
  ['devis', 'devis_remise_coherente', '(remise_type is null) = (remise_valeur is null)'],
  ['devis', 'devis_remise_valeur_check', 'remise_valeur is null or (remise_valeur >= 0 and remise_valeur <= 100000000 and remise_valeur = round(remise_valeur, 2))'],
  ['devis', 'devis_acomptes_check', 'case when jsonb_typeof(acomptes) = ''array'' then jsonb_array_length(acomptes) <= 10 else false end'],
  ['devis', 'devis_complements_check', 'jsonb_typeof(complements) = ''object'' and octet_length(complements::text) <= 200000'],
  ['devis', 'devis_duree_validite_check', 'duree_validite_jours is null or duree_validite_jours between 1 and 3650'],
  ['devis', 'devis_total_ht_check', 'total_ht is null or (total_ht between -100000000 and 100000000 and total_ht = round(total_ht, 2))'],
  ['devis', 'devis_total_tva_check', 'total_tva is null or (total_tva between -100000000 and 100000000 and total_tva = round(total_tva, 2))'],
  ['devis', 'devis_total_ttc_check', 'total_ttc is null or (total_ttc between -100000000 and 100000000 and total_ttc = round(total_ttc, 2))'],
  ['devis', 'devis_archive_motif_liste', 'archive_motif = any (array[''archivee'', ''supprimee''])'],
  ['devis', 'devis_archive_motif_coherent', '(archive_le is null) = (archive_motif is null)'],
  -- Filet (correction 6 de la relecture) : un devis qui n'est plus brouillon a toujours son numéro et sa date de finalisation
  -- (les contraintes passent APRÈS le déclencheur ac_devis_regles, qui pose les deux).
  ['devis', 'devis_finalise_complet', 'statut = ''brouillon'' or (numero is not null and finalise_le is not null)']
]);
-- Le filet du numéro : une version (numéro, version) n'existe qu'une fois. Puis : une version par numéro de version et par racine ;
-- une seule version brouillon vivante par racine ; « les devis de ce chantier » ; « les devis par statut ».
create unique index if not exists devis_numero_version_unique on public.devis (espace_id, numero, version) where numero is not null;
create unique index if not exists devis_racine_version_unique on public.devis (espace_id, racine_id, version);
create unique index if not exists devis_un_brouillon_par_racine on public.devis (espace_id, racine_id) where statut = 'brouillon' and archive_le is null;
create index if not exists devis_chantier_idx on public.devis (espace_id, chantier_id) where chantier_id is not null;
create index if not exists devis_statut_idx on public.devis (espace_id, statut);

-- ------------------------------------------------------------------ 2. devis_sections
create table if not exists public.devis_sections (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null,
  ordre integer not null default 1,
  niveau smallint not null default 1,
  titre text not null default '',
  marge numeric,
  saut_de_page_avant boolean not null default false,
  actif boolean not null default true
);
select public.poser_socle('devis_sections');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_sections'::regclass and conname = 'devis_sections_devis_fk') then
    alter table public.devis_sections add constraint devis_sections_devis_fk foreign key (espace_id, devis_id) references public.devis (espace_id, id);
  end if;
  -- Pour la clé des lignes : une ligne et sa section sont toujours du même devis.
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_sections'::regclass and conname = 'devis_sections_devis_id_unique') then
    alter table public.devis_sections add constraint devis_sections_devis_id_unique unique (espace_id, devis_id, id);
  end if;
end $$;
select pg_temp.poser_checks(array[
  ['devis_sections', 'devis_sections_ordre_check', 'ordre between 1 and 10000'],
  ['devis_sections', 'devis_sections_niveau_check', 'niveau in (1, 2)'],
  ['devis_sections', 'devis_sections_titre_check', 'char_length(titre) <= 300'],
  ['devis_sections', 'devis_sections_marge_check', 'marge is null or marge between -1000 and 1000']
]);
create index if not exists devis_sections_ordre_idx on public.devis_sections (espace_id, devis_id, ordre);

-- ------------------------------------------------------------------ 3. devis_lignes
-- Bornes négatives (quantité, prix d'achat, marge) permises dans un BROUILLON, comme 0.1.0 : c'est la finalisation du service
-- (erreursFinalisation) qui les refuse. prix_vente et prix_vente_ajuste sont figés à la finalisation par le service, au centime
-- (arrondiCentime de js/modules/devis/logique.js : prixVenteUnitaire et prixAjuste arrondissent tous deux au centime).
create table if not exists public.devis_lignes (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null,
  section_id uuid not null,
  ordre integer not null default 1,
  type text,
  article_id uuid,
  famille_id uuid,
  code text,
  reference text,
  marque text,
  libelle text not null default '',
  description text,
  unite text,
  quantite numeric not null default 1,
  prix_achat numeric not null default 0,
  marge numeric,
  taux_tva numeric,
  prix_vente numeric,
  prix_vente_ajuste numeric,
  composition jsonb,
  actif boolean not null default true
);
select public.poser_socle('devis_lignes');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_lignes'::regclass and conname = 'devis_lignes_devis_fk') then
    alter table public.devis_lignes add constraint devis_lignes_devis_fk foreign key (espace_id, devis_id) references public.devis (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_lignes'::regclass and conname = 'devis_lignes_section_fk') then
    alter table public.devis_lignes add constraint devis_lignes_section_fk
      foreign key (espace_id, devis_id, section_id) references public.devis_sections (espace_id, devis_id, id);
  end if;
  -- L'article et la famille sont RECOPIÉS dans la ligne : la ligne ne change pas si l'article change.
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_lignes'::regclass and conname = 'devis_lignes_article_fk') then
    alter table public.devis_lignes add constraint devis_lignes_article_fk foreign key (espace_id, article_id) references public.articles_vente (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_lignes'::regclass and conname = 'devis_lignes_famille_fk') then
    alter table public.devis_lignes add constraint devis_lignes_famille_fk foreign key (espace_id, famille_id) references public.familles_articles (espace_id, id);
  end if;
end $$;
select pg_temp.poser_checks(array[
  ['devis_lignes', 'devis_lignes_ordre_check', 'ordre between 1 and 10000'],
  ['devis_lignes', 'devis_lignes_code_check', 'code is null or char_length(btrim(code)) between 1 and 40'],
  ['devis_lignes', 'devis_lignes_reference_check', 'reference is null or char_length(reference) <= 120'],
  ['devis_lignes', 'devis_lignes_marque_check', 'marque is null or char_length(marque) <= 120'],
  ['devis_lignes', 'devis_lignes_libelle_check', 'char_length(libelle) <= 2000'],
  ['devis_lignes', 'devis_lignes_description_check', 'description is null or char_length(description) <= 10000'],
  ['devis_lignes', 'devis_lignes_quantite_check', 'quantite between -1000000 and 1000000 and quantite = round(quantite, 3)'],
  ['devis_lignes', 'devis_lignes_prix_achat_check', 'prix_achat between -10000000 and 10000000 and prix_achat = round(prix_achat, 2)'],
  ['devis_lignes', 'devis_lignes_marge_check', 'marge is null or marge between -1000 and 1000'],
  ['devis_lignes', 'devis_lignes_taux_tva_check', 'taux_tva is null or taux_tva between 0 and 100'],
  ['devis_lignes', 'devis_lignes_prix_vente_check', 'prix_vente is null or (prix_vente between -1000000000 and 1000000000 and prix_vente = round(prix_vente, 2))'],
  ['devis_lignes', 'devis_lignes_prix_vente_ajuste_check', 'prix_vente_ajuste is null or (prix_vente_ajuste between -1000000000 and 1000000000 and prix_vente_ajuste = round(prix_vente_ajuste, 2))'],
  ['devis_lignes', 'devis_lignes_composition_check', 'composition is null or jsonb_typeof(composition) = ''object''']
]);
-- Listes fermées (règle 25), posées comme 014. Vide permis (type : article non classé ; unité : lignes « texte » et « saut »).
select public.poser_contrainte_liste('devis_lignes', 'devis_lignes_type_liste', 'type = any (public.liste_types_ligne_devis())');
select public.poser_contrainte_liste('devis_lignes', 'devis_lignes_unite_liste', 'unite = any (public.liste_unites_vente())');
create index if not exists devis_lignes_ordre_idx on public.devis_lignes (espace_id, devis_id, section_id, ordre);
-- Usage et marge réelle par article (plus tard).
create index if not exists devis_lignes_article_idx on public.devis_lignes (espace_id, article_id) where article_id is not null and actif;

-- ------------------------------------------------------------------ 4. devis_figes (la photo, ajout seul)
create table if not exists public.devis_figes (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null,
  numero text not null,
  version integer not null,
  photo jsonb not null,
  emetteur jsonb not null default '{}'::jsonb,
  client jsonb not null default '{}'::jsonb,
  empreinte text not null
);
select public.poser_socle('devis_figes');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_figes'::regclass and conname = 'devis_figes_devis_fk') then
    alter table public.devis_figes add constraint devis_figes_devis_fk foreign key (espace_id, devis_id) references public.devis (espace_id, id);
  end if;
end $$;
select pg_temp.poser_checks(array[
  ['devis_figes', 'devis_figes_photo_check', 'jsonb_typeof(photo) = ''object'' and octet_length(photo::text) <= 2000000'],
  ['devis_figes', 'devis_figes_emetteur_check', 'jsonb_typeof(emetteur) = ''object'''],
  ['devis_figes', 'devis_figes_client_check', 'jsonb_typeof(client) = ''object'''],
  ['devis_figes', 'devis_figes_empreinte_check', 'empreinte ~ ''^[0-9a-f]{64}$''']
]);
create unique index if not exists devis_figes_un_par_devis on public.devis_figes (espace_id, devis_id);
-- Ajout seul : la fonction EXISTANTE de 001 (c'est elle que remplir_mode_emploi reconnaît pour dire « non » à toutes les colonnes).
drop trigger if exists devis_figes_ajout_seul on public.devis_figes;
create trigger devis_figes_ajout_seul before update on public.devis_figes for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 5. devis_pdf (l'état du PDF officiel)
create table if not exists public.devis_pdf (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null,
  etat text not null default 'demande',
  chemin text,
  empreinte text,
  taille_octets integer,
  tentatives integer not null default 0,
  derniere_erreur text,
  fait_le timestamptz
);
select public.poser_socle('devis_pdf');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_pdf'::regclass and conname = 'devis_pdf_devis_fk') then
    alter table public.devis_pdf add constraint devis_pdf_devis_fk foreign key (espace_id, devis_id) references public.devis (espace_id, id);
  end if;
end $$;
select pg_temp.poser_checks(array[
  ['devis_pdf', 'devis_pdf_etat_liste', 'etat = any (array[''demande'', ''en_cours'', ''ok'', ''echec''])'],
  ['devis_pdf', 'devis_pdf_chemin_check', 'chemin is null or char_length(chemin) <= 500'],
  ['devis_pdf', 'devis_pdf_empreinte_check', 'empreinte is null or empreinte ~ ''^[0-9a-f]{64}$'''],
  ['devis_pdf', 'devis_pdf_taille_check', 'taille_octets is null or taille_octets between 1 and 50000000'],
  ['devis_pdf', 'devis_pdf_tentatives_check', 'tentatives between 0 and 100'],
  ['devis_pdf', 'devis_pdf_erreur_check', 'derniere_erreur is null or char_length(derniere_erreur) <= 2000']
]);
create unique index if not exists devis_pdf_un_par_devis on public.devis_pdf (espace_id, devis_id);

-- ------------------------------------------------------------------ 6. devis_compteurs
create table if not exists public.devis_compteurs (
  id uuid primary key default gen_random_uuid(),
  genre text not null,
  valeur integer not null default 0
);
select public.poser_socle('devis_compteurs');
select pg_temp.poser_checks(array[
  ['devis_compteurs', 'devis_compteurs_genre_liste', 'genre = any (array[''global'', ''test''])'],
  ['devis_compteurs', 'devis_compteurs_valeur_check', 'valeur between 0 and 999999999']
]);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.devis_compteurs'::regclass and conname = 'devis_compteurs_un_par_genre') then
    alter table public.devis_compteurs add constraint devis_compteurs_un_par_genre unique (espace_id, genre);
  end if;
end $$;

-- ------------------------------------------------------------------ 7. Le déclencheur du devis (numéro, transitions, finalisation, gel)
-- Ordre des déclencheurs : aa_socle_qui_et_quand, ab_socle_id_fige, PUIS celui-ci (ac_…), puis az_socle_par_ou (d'où par_ou dans les
-- colonnes permises après finalisation), puis les contraintes, puis zz_socle_journal. Jamais « security definer ».
--
-- LE NUMÉRO (étape 6) : pris quand un devis version 1 passe de « brouillon » à « en_attente_envoi » (Finaliser).
--   insert … on conflict do nothing crée le compteur s'il manque ; puis update … returning prend le VERROU DE LA LIGNE du compteur
--   jusqu'à la fin de la transaction. Une 2e finalisation du même espace attend, puis relit la valeur validée (niveau d'isolement par
--   défaut, read committed) : JAMAIS deux fois le même numéro. Une finalisation annulée annule aussi la hausse du compteur : pas de
--   trou dans ce cas. Pas besoin de pg_advisory_xact_lock : le verrou de ligne suffit. Le filet : l'unicité devis_numero_version_unique.
--   Le service reste en read committed (en repeatable read, la 2e finalisation échouerait avec une erreur de sérialisation).
--   Le compteur est PAR ESPACE (sécurité par ligne : on conflict et update ne voient que l'espace de la requête) : chaque espace
--   commence à 001 ; « global » et « test » sont séparés (un essai ne fait jamais bouger « global »).
--   Le jour du numéro est celui de la finalisation, heure de Paris (finalise_le est posée dans la même instruction : même now()).
--   Piège : lpad('1000', 3, '0') rend '100' (il coupe) : d'où le « case ».
--   Verrous : la finalisation tient la ligne du devis (la mise à jour) puis la ligne du compteur ; deux finalisations de deux devis
--   différents se rangent l'une derrière l'autre sur le compteur. Une ligne ajoutée au devis pendant ce temps attend (for no key update
--   du déclencheur du contenu) puis est refusée (devis_fige). L'ordre est toujours : ligne du devis, puis ligne du compteur ; personne
--   ne tient le compteur en attendant un devis : aucun cycle (pas d'interblocage).
--   Un devis refusé par une garde de la finalisation ne prend AUCUN numéro (tout est dans la même transaction, rien n'est écrit).
-- Note pour la PR 8 : le service verrouille d'abord le devis (select … for update), fige les prix des lignes TANT QU'IL EST ENCORE
-- BROUILLON, puis passe le statut avec les totaux (update … returning numero, finalise_le), puis ajoute la photo, dans une seule
-- transaction ; un devis d'essai a test = true au plus tard dans cet update (new.test choisit le compteur).
create or replace function public.devis_regles() returns trigger
language plpgsql as $$
declare
  r record;
  v_genre text;
  v_n integer;
  v_permises text[] := array['statut', 'envoye_le', 'accepte_le', 'refuse_le', 'remplace_le', 'test', 'destinataires', 'copie',
                             'chantier_id', 'archive_le', 'archive_par', 'archive_motif', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    -- 1. Un devis naît brouillon, sans numéro ni date posée par la base.
    if new.statut is distinct from 'brouillon' then
      raise exception 'Un devis naît toujours en brouillon : il se finalise ensuite avec le bouton Finaliser'
        using errcode = 'P0001', detail = 'devis_nait_brouillon';
    end if;
    if new.numero is not null then
      raise exception 'Le numéro est donné par la base quand le devis est finalisé : il ne s''écrit pas'
        using errcode = 'P0001', detail = 'numero_par_la_base';
    end if;
    if new.finalise_le is not null or new.envoye_le is not null or new.accepte_le is not null or new.refuse_le is not null
       or new.remplace_le is not null then
      raise exception 'Cette date est remplie par la base quand le statut change : personne ne la change'
        using errcode = 'P0001', detail = 'date_par_la_base';
    end if;
    if new.racine_id is null or new.racine_id = new.id then
      -- 2. Version 1 : la racine, c'est elle.
      new.racine_id := new.id;
      if new.version is distinct from 1 then
        raise exception 'Une nouvelle version se crée toujours à partir d''un devis finalisé'
          using errcode = 'P0001', detail = 'version_sans_racine';
      end if;
    else
      -- 3. Version 2 et plus : la racine est la version 1, déjà finalisée ; la base recopie son numéro.
      -- Racine introuvable (autre espace, invisible par la sécurité par ligne) : on ne lève RIEN ici, la clé devis_racine_fk refuse ensuite.
      select d.version, d.racine_id, d.numero into r from public.devis d where d.id = new.racine_id;
      if found then
        if r.version <> 1 or r.racine_id <> new.racine_id then
          raise exception 'Une nouvelle version se crée à partir de la version 1 du devis'
            using errcode = 'P0001', detail = 'racine_pas_version_1';
        end if;
        if r.numero is null then
          raise exception 'Ce devis n''est pas encore finalisé : finalise-le avant de créer la version suivante'
            using errcode = 'P0001', detail = 'racine_sans_numero';
        end if;
        new.numero := r.numero;
      end if;
    end if;
    return new;
  end if;

  -- 4. Jamais changés par la requête : on REFUSE (pas de remplacement en silence : une erreur du service se voit tout de suite).
  if new.racine_id is distinct from old.racine_id then
    raise exception 'Une version ne change pas : pour corriger un devis finalisé, crée la version suivante'
      using errcode = 'P0001', detail = 'racine_figee';
  end if;
  if new.version is distinct from old.version then
    raise exception 'Une version ne change pas : pour corriger un devis finalisé, crée la version suivante'
      using errcode = 'P0001', detail = 'version_figee';
  end if;
  if new.numero is distinct from old.numero then
    raise exception 'Le numéro est donné par la base quand le devis est finalisé : il ne s''écrit pas'
      using errcode = 'P0001', detail = 'numero_par_la_base';
  end if;
  if new.finalise_le is distinct from old.finalise_le or new.envoye_le is distinct from old.envoye_le
     or new.accepte_le is distinct from old.accepte_le or new.refuse_le is distinct from old.refuse_le
     or new.remplace_le is distinct from old.remplace_le then
    raise exception 'Cette date est remplie par la base quand le statut change : personne ne la change'
      using errcode = 'P0001', detail = 'date_par_la_base';
  end if;

  -- 5. Les transitions permises (TRANSITIONS de logique.js, sans nouvelle_version ni archiver, qui ne changent pas le statut) ;
  --    la base pose la date d'arrivée.
  if new.statut is distinct from old.statut then
    if not ((old.statut = 'brouillon' and new.statut = 'en_attente_envoi')
            or (old.statut = 'en_attente_envoi' and new.statut = 'envoye')
            or (old.statut in ('en_attente_envoi', 'envoye') and new.statut in ('accepte', 'refuse', 'remplace'))) then
      raise exception 'Cette action n''est pas possible pour un devis « % »',
        case old.statut when 'brouillon' then 'Brouillon' when 'en_attente_envoi' then 'Finalisé' when 'envoye' then 'Envoyé'
                        when 'accepte' then 'Devis signé' when 'refuse' then 'Devis refusé' when 'remplace' then 'Devis remplacé'
                        else old.statut end
        using errcode = 'P0001', detail = 'transition_interdite';
    end if;
    case new.statut
      when 'envoye' then new.envoye_le := now();
      when 'accepte' then new.accepte_le := now();
      when 'refuse' then new.refuse_le := now();
      when 'remplace' then new.remplace_le := now();
      else null;
    end case;
  end if;

  if old.statut = 'brouillon' and new.statut = 'en_attente_envoi' then
    -- 6. La finalisation.
    if old.archive_le is not null or new.archive_le is not null then
      raise exception 'Ce devis est archivé : sors-le des archives avant de changer son statut'
        using errcode = 'P0001', detail = 'devis_archive';
    end if;
    if not exists (select 1 from public.devis_lignes l where l.devis_id = new.id and l.actif and l.type is distinct from 'saut') then
      raise exception 'Ajoute au moins une ligne au devis avant de le finaliser'
        using errcode = 'P0001', detail = 'devis_sans_ligne';
    end if;
    if new.total_ht is null or new.total_tva is null or new.total_ttc is null then
      raise exception 'Les totaux du devis manquent : ils s''enregistrent avec la finalisation'
        using errcode = 'P0001', detail = 'devis_sans_totaux';
    end if;
    new.finalise_le := now();
    if old.numero is null then
      -- Version 1 : la base prend le numéro (voir l'en-tête de la section 7). Une version 2 garde celui de sa racine.
      v_genre := case when new.test then 'test' else 'global' end;
      insert into public.devis_compteurs (genre, valeur) values (v_genre, 0) on conflict (espace_id, genre) do nothing;
      update public.devis_compteurs set valeur = valeur + 1 where genre = v_genre returning valeur into v_n;
      if v_n is null then   -- jamais attendu : filet (un numéro vide finaliserait le devis sans numéro)
        raise exception 'Le compteur des numéros est introuvable' using errcode = 'P0001', detail = 'compteur_introuvable';
      end if;
      new.numero := case when new.test then 'TEST-'
                         else 'DEV-' || to_char((now() at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') || '-' end
                    || case when v_n < 1000 then lpad(v_n::text, 3, '0') else v_n::text end;
    end if;
  elsif old.statut <> 'brouillon' then
    -- 7. Le gel : après la finalisation, seules les colonnes permises changent. Tout le reste (contenu, client, adresses, totaux,
    --    prix…) est figé : pour corriger, on crée la version suivante. Le chantier est un LIEN, souvent créé après la signature
    --    (comme l'affaire choisie plus tard en 0.1.0) : il reste permis ; l'adresse des travaux, elle, est du contenu : figée.
    if (to_jsonb(new) - v_permises) is distinct from (to_jsonb(old) - v_permises) then
      raise exception 'Ce devis est déjà finalisé : pour le corriger, crée la version suivante'
        using errcode = 'P0001', detail = 'devis_fige';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ac_devis_regles on public.devis;
create trigger ac_devis_regles before insert or update on public.devis for each row execute function public.devis_regles();

-- ------------------------------------------------------------------ 8. Aucun devis finalisé sans sa photo (contrôle différé)
-- Vérifié à la VALIDATION de la transaction : le service fait, dans la même transaction, la finalisation puis l'ajout de la photo.
-- Sans photo, c'est le « commit » qui est refusé et tout est annulé (numéro compris). Le contrôle voit le rôle et l'espace posés par
-- set local role / set_config(…, true) (il s'exécute avant la fin de la transaction).
-- Pour l'essayer dans un test : « set constraints public.ad_devis_photo_presente immediate ».
create or replace function public.devis_photo_presente() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.devis_figes f where f.devis_id = new.id) then
    raise exception 'Un devis finalisé garde toujours sa photo du devis : la finalisation est annulée'
      using errcode = 'P0001', detail = 'devis_sans_photo';
  end if;
  return null;
end $$;
-- Un déclencheur de contrainte n'a pas de « create or replace » : drop puis create.
drop trigger if exists ad_devis_photo_presente on public.devis;
create constraint trigger ad_devis_photo_presente after update of statut on public.devis
  deferrable initially deferred for each row
  when (old.statut = 'brouillon' and new.statut <> 'brouillon')
  execute function public.devis_photo_presente();

-- ------------------------------------------------------------------ 9. Les sections et les lignes : jamais dans un devis finalisé
-- Une seule requête qui lit ET verrouille le devis. Le verrou est obligatoire : sans lui, une ligne ajoutée pendant qu'une autre
-- transaction finalise le devis pourrait arriver dans un devis déjà finalisé (la clé étrangère ne prend que « for key share », qui ne
-- bloque pas la mise à jour du statut). « for no key update » et pas « for share » : avec « for share », deux enregistrements
-- simultanés du même brouillon (chacun ajoute une ligne, puis modifie le devis) s'attendent l'un l'autre et PostgreSQL en annule un
-- (essayé : deadlock detected) ; avec « for no key update », ils passent l'un après l'autre. Conséquence normale : deux écritures dans
-- le contenu du même devis ne se font jamais en même temps (quelques millisecondes d'attente). Ce verrou ne gêne pas les clés
-- étrangères des autres tables (for key share).
-- Devis introuvable (autre espace, invisible) : on ne lève RIEN ici, la clé étrangère refuse ensuite.
-- Note pour la PR 7b : le service commence chaque enregistrement par « select … from devis where id = $1 for no key update » (il lit
-- le statut et modifie_le au même moment), avant de toucher aux sections et aux lignes.
create or replace function public.devis_contenu_regles() returns trigger
language plpgsql as $$
declare v_statut text;
begin
  if tg_op = 'UPDATE' and new.devis_id is distinct from old.devis_id then
    if tg_table_name = 'devis_sections' then
      raise exception 'Une section ne change pas de devis' using errcode = 'P0001', detail = 'section_change_de_devis';
    end if;
    raise exception 'Une ligne ne change pas de devis' using errcode = 'P0001', detail = 'ligne_change_de_devis';
  end if;
  select d.statut into v_statut from public.devis d where d.id = new.devis_id for no key update;
  if found and v_statut <> 'brouillon' then
    raise exception 'Ce devis est déjà finalisé : pour le corriger, crée la version suivante'
      using errcode = 'P0001', detail = 'devis_fige';
  end if;
  return new;
end $$;
drop trigger if exists ac_devis_contenu_regles on public.devis_sections;
create trigger ac_devis_contenu_regles before insert or update on public.devis_sections
  for each row execute function public.devis_contenu_regles();
drop trigger if exists ac_devis_contenu_regles on public.devis_lignes;
create trigger ac_devis_contenu_regles before insert or update on public.devis_lignes
  for each row execute function public.devis_contenu_regles();

-- ------------------------------------------------------------------ 10. La photo : seulement d'un devis finalisé ; numéro, version et empreinte par la base
-- Ce qu'envoie la requête dans numero, version et empreinte est REMPLACÉ (posé avant le contrôle « not null »). Devis introuvable
-- (autre espace) : rien n'est posé, la clé étrangère refuse ensuite. Le devis ne redevient jamais brouillon : pas de verrou.
create or replace function public.devis_figes_regles() returns trigger
language plpgsql as $$
declare r record;
begin
  select d.statut, d.numero, d.version into r from public.devis d where d.id = new.devis_id;
  if found then
    if r.statut = 'brouillon' or r.numero is null then
      raise exception 'Un brouillon n''a pas encore de photo du devis : elle se prend à la finalisation'
        using errcode = 'P0001', detail = 'photo_devis_brouillon';
    end if;
    new.numero := r.numero;
    new.version := r.version;
  end if;
  new.empreinte := encode(sha256(convert_to(jsonb_build_object('photo', new.photo, 'emetteur', new.emetteur, 'client', new.client)::text, 'UTF8')), 'hex');
  return new;
end $$;
drop trigger if exists ac_devis_figes_regles on public.devis_figes;
create trigger ac_devis_figes_regles before insert on public.devis_figes for each row execute function public.devis_figes_regles();

-- ------------------------------------------------------------------ 11. Le PDF : seulement d'un devis finalisé ; il ne change pas de devis
create or replace function public.devis_pdf_regles() returns trigger
language plpgsql as $$
declare v_statut text;
begin
  if tg_op = 'UPDATE' and new.devis_id is distinct from old.devis_id then
    raise exception 'Un PDF officiel ne change pas de devis' using errcode = 'P0001', detail = 'pdf_change_de_devis';
  end if;
  select d.statut into v_statut from public.devis d where d.id = new.devis_id;
  if found and v_statut = 'brouillon' then
    raise exception 'Un brouillon n''a pas de PDF officiel : finalise d''abord le devis' using errcode = 'P0001', detail = 'pdf_devis_brouillon';
  end if;
  return new;
end $$;
drop trigger if exists ac_devis_pdf_regles on public.devis_pdf;
create trigger ac_devis_pdf_regles before insert or update on public.devis_pdf for each row execute function public.devis_pdf_regles();

-- ------------------------------------------------------------------ 12. Les compteurs : le genre ne change pas, la valeur ne recule JAMAIS
-- 0.1.0 remettait le compteur des essais à 0 après « Supprimer tous les tests » parce qu'il effaçait les devis ; ici rien ne s'efface,
-- TEST-001 reste pris dans devis_numero_version_unique : un compteur remis à 0 bloquerait toutes les finalisations d'essai (essayé
-- par la relecture). Donc ni « global » ni « test » ne reculent. Monter est permis (cela ne fait qu'un trou, permis).
create or replace function public.devis_compteurs_regles() returns trigger
language plpgsql as $$
begin
  if new.genre is distinct from old.genre then
    raise exception 'Le genre d''un compteur ne change pas' using errcode = 'P0001', detail = 'compteur_genre_fige';
  end if;
  if new.valeur < old.valeur then
    raise exception 'Un compteur de numéros ne recule jamais : un numéro déjà donné n''est jamais redonné'
      using errcode = 'P0001', detail = 'compteur_recule';
  end if;
  return new;
end $$;
drop trigger if exists ac_devis_compteurs_regles on public.devis_compteurs;
create trigger ac_devis_compteurs_regles before update on public.devis_compteurs for each row execute function public.devis_compteurs_regles();

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 13. Registre, listes, par où, identifiant figé
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication) values
  ('devis', 'source', null, null, false,
   'Les devis du Devis 0.2.0 : une ligne par version (la version 1 est la racine), avec le statut, le numéro donné par la base, le client, le chantier lié et les totaux.'),
  ('devis_sections', 'source', null, null, false, 'Les sections et sous-sections de chaque version d''un devis, dans leur ordre.'),
  ('devis_lignes', 'source', null, null, false, 'Les lignes de chaque version d''un devis (copie de travail, figée à la finalisation) : article recopié, quantité, prix.'),
  ('devis_figes', 'source', null, null, false, 'La photo du devis prise à la finalisation, qui fait foi ensuite (émetteur et client figés, empreinte posée par la base).'),
  ('devis_pdf', 'source', null, null, false, 'L''état du PDF officiel de chaque version finalisée d''un devis (demandé, en cours, prêt, en échec).'),
  ('devis_compteurs', 'source', null, null, false, 'Les compteurs des numéros de devis de chaque espace (devis réels et devis d''essai) : ils ne reculent jamais.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication;

-- Comme 015 et 016 : PAS de poser_listes_fermees() ici (elle repose les contraintes de TOUTES les tables, verrou exclusif sur chacune).
do $$
declare t text;
begin
  foreach t in array array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
    perform public.poser_listes_socle(t);
    perform public.poser_par_ou(t);
    perform public.poser_id_fige(t);
  end loop;
end $$;
select public.poser_liste_tables_journal();

-- ------------------------------------------------------------------ 14. Droits (les mêmes que la branche de la boucle de 007), AVANT le mode d'emploi
-- « update » sur devis_figes pour porte, comme pour les autres tables en ajout seul : c'est le déclencheur ajout_seul qui refuse.
revoke all on public.devis, public.devis_sections, public.devis_lignes, public.devis_figes, public.devis_pdf, public.devis_compteurs
  from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.devis, public.devis_sections, public.devis_lignes, public.devis_figes, public.devis_pdf, public.devis_compteurs to porte;
grant select on public.devis, public.devis_sections, public.devis_lignes, public.devis_figes, public.devis_pdf, public.devis_compteurs to robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['liste_types_ligne_devis()', 'devis_regles()', 'devis_photo_presente()', 'devis_contenu_regles()',
                           'devis_figes_regles()', 'devis_pdf_regles()', 'devis_compteurs_regles()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 15. Le mode d'emploi
select public.remplir_mode_emploi();
-- « + » : la personne crée un devis, ses sections et ses lignes. La photo, le PDF et les compteurs sont créés par une action ou par
-- la base (phrase par défaut).
update public.mode_emploi_objets set creer = true, phrase_sans_creer = null
 where objet in ('devis', 'devis_sections', 'devis_lignes') and not creer;
-- Les cas particuliers (13), écrits APRÈS remplir_mode_emploi() : ces champs sont refusés par un déclencheur, le mode d'emploi doit
-- dire « non ». Limite connue : le contenu d'un devis dit « oui » alors qu'il est figé après la finalisation (le mode d'emploi ne
-- sait pas encore dire « tant que brouillon » ; l'écran de la PR 7b se fie au statut ; une valeur tant_que_brouillon viendra plus tard).
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main) values
  ('devis', 'numero', 'calcule', 'non', 'Le numéro est donné par la base quand le devis est finalisé : il ne s''écrit pas.', true),
  ('devis', 'statut', 'securite', 'non', 'Le statut change avec les boutons Finaliser, Devis envoyé, Devis signé, Devis refusé.', true),
  ('devis', 'version', 'securite', 'non', 'Une version ne change pas : pour corriger un devis finalisé, crée la version suivante.', true),
  ('devis', 'racine_id', 'securite', 'non', 'Une version ne change pas : pour corriger un devis finalisé, crée la version suivante.', true),
  ('devis', 'finalise_le', 'securite', 'non', 'Rempli par la base quand le statut change : personne ne le change.', true),
  ('devis', 'envoye_le', 'securite', 'non', 'Rempli par la base quand le statut change : personne ne le change.', true),
  ('devis', 'accepte_le', 'securite', 'non', 'Rempli par la base quand le statut change : personne ne le change.', true),
  ('devis', 'refuse_le', 'securite', 'non', 'Rempli par la base quand le statut change : personne ne le change.', true),
  ('devis', 'remplace_le', 'securite', 'non', 'Rempli par la base quand le statut change : personne ne le change.', true),
  ('devis_compteurs', 'genre', 'securite', 'non', 'Le genre d''un compteur ne change pas.', true),
  ('devis_sections', 'devis_id', 'saisi', 'non', 'Une section, une ligne ou un PDF ne change pas de devis.', true),
  ('devis_lignes', 'devis_id', 'saisi', 'non', 'Une section, une ligne ou un PDF ne change pas de devis.', true),
  ('devis_pdf', 'devis_id', 'saisi', 'non', 'Une section, une ligne ou un PDF ne change pas de devis.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable,
  phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
