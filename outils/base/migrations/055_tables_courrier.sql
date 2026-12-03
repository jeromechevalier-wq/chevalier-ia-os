-- 055 : les TABLES du module Courrier (V1, PR 2 ; spec Courrier v12.3, §3 et §2.4 « Badge »).
-- PLAN : pas encore appliquée. À installer APRÈS 054 (voie du robot, installée sur la base de l'espace pilote le 03/12/2026) et après 053, avec l'accord de Jérôme
-- (base de production : liste d'arrêt de la nuit). Aucune table d'un autre module n'est touchée : pas de clé étrangère vers Achats, aucune ligne réécrite.
--
-- Le robot « courrier » (PR 5) lira les boîtes de l'assistant chez Google et déposera chaque e-mail reçu par la porte « déposer un e-mail » (PR 2, JavaScript :
-- functions/src/base/courrier-base.js). Ce fichier crée ce que la porte écrit et ce que les écrans liront.
--
-- Ce que fait ce fichier :
--   1. Six tables, toutes en AJOUT SEUL (jamais une mise à jour, jamais une suppression : décision D15 ; un changement d'état est une ligne de plus) :
--        courrier_boites (+ courrier_boites_journal)  les boîtes de l'assistant et leur journal (ajoutee, en_pause, reprise, changee) ; Jérôme seul, par la
--                                                     porte « courrier_regler_boite » de la PR 5 ; le nom du secret, JAMAIS sa valeur ;
--        courrier_etiquettes                          la liste FIGÉE en V1 (D32) : Facture, BL (module cible achats), Sans suite (module cible courrier) ;
--        courrier_courriels                           TOUS les e-mails reçus, avec ou sans pièce jointe (V1-1) ; unique par (espace, boîte, clé d'unicité) ;
--        courrier_pieces                              une ligne par pièce jointe réelle : l'unité de la liste et du tri ; colonne `canal` (D39) ;
--        courrier_tournees                            les passages du robot, pour le bandeau rouge.
--      Chaque table a espace_id partout (sécurité par ligne par espace, 050), le journal « qui a fait quoi » (cree_par, cree_le, par_ou : `par` et `le` du tableau
--      de la spec SONT cree_par et cree_le du socle), le journal automatique, le registre (source) et son mode d'emploi. Rien n'est écrit par n8n ni par Pilotage.
--   2. Les bornes des textes venus de l'e-mail sont aussi des contraintes de la table (spec §2.4 : objet 500, adresse 320, nom d'affichage 200, nom de fichier
--      255, destinataire 300, corps 2 000 ; aucun caractère de contrôle) : la porte COUPE avant d'écrire, la base refuse ce qui dépasse.
--   3. Cinq vues « calculs simples » en security_invoker (elles lisent avec les droits de l'appelant) : v_courrier (une ligne par PIÈCE), v_courrier_compteurs,
--      v_courrier_etiquettes, v_courrier_sans_piece_mois ; et v_courrier_boites (la boîte EN VIGUEUR : sa ligne + les valeurs du dernier `changee`, critère 2.13).
--      Elles ne lisent que ce qui existe ici : la PR 3 (056) et la PR 4 (057) élargissent v_courrier et v_courrier_compteurs ; 055 ne les recrée donc QUE si courrier_propositions n'existe pas encore (règle de rejeu). v_courrier_boites_ecran = la même boîte sans nom de secret, pour porte.
--   4. courrier_preparer_espace('<espace>') : pose les trois étiquettes de départ dans un espace (rejouable, rien en double). Jouée ici pour tous les espaces
--      connus ; pour un NOUVEL espace, elle se joue au même geste que preparer_espace (procédure dans outils/base/REGLES.md).
--   5. DROITS : rien ne se déduit de 007. Retrait de tous les droits des quatre rôles sur les tables, puis seulement ceux-ci :
--        porte             : lecture des tables et des vues (les écrans et les assistants lisent par les vues ; AUCUN ajout en PR 2 : la porte qui écrit une
--                            table donne son propre ajout dans sa migration, PR 3 à 5 ; les boîtes et leur journal ne s'écrivent jamais par l'écran ni l'assistant) ;
--                            pour les boîtes et leur journal : SEULEMENT les colonnes sans nom de secret et la vue v_courrier_boites_ecran (décision I4 : porte ne lit jamais un nom de secret) ;
--        robot_courrier    : lecture des boîtes, de leur journal, de v_courrier_boites (avec le nom du secret), des tournées et des e-mails (pour vérifier une clé d'unicité) ; ajout dans courrier_courriels,
--                            courrier_pieces et courrier_tournees ; RIEN d'autre (ni boîtes, ni étiquettes, ni tris, ni règles ; aucune proposition en PR 2) ;
--        robot_reflets (n8n) et indicateurs (Pilotage) : AUCUN droit (ils ne lisent pas le corps des e-mails).
-- AUCUNE ligne existante n'est réécrite. Aucune table créée avant n'est modifiée. `courriels_recus` (reflet d'Achats) n'est pas touchée (critère 2.10).
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en UNE transaction (psql -1, lock_timeout=5s), APRÈS 054 ; tout rejeu va jusqu'à la
-- DERNIÈRE migration (REGLES.md) ; sur une base qui a déjà des lignes « robot:courrier », le rejeu complet se joue SANS la variable email_jerome (garde-fou de 054).
-- Rejouable (create … if not exists, on conflict do nothing). Verrou pris d'abord : journal_modifications (sa liste de tables est refaite).
-- Prouvée par le test 57_tables_courrier.sql (et 55, 56, tester-porte.mjs).
-- Retour arrière : aucun script (la spec n'en demande pas) : les tables sont nouvelles ; avant tout dépôt réel, « drop table courrier_… » par le compte propriétaire
-- les retire ; après un dépôt, on ne retire rien (ajout seul, journal jamais effacé).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.est_par_ou_valide(text)') is null or to_regprocedure('public.preparer_espaces()') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '055 demande les migrations 013, 050 et 054 (voie et rôle robot_courrier)';
  end if;
  if not public.est_par_ou_valide('robot:courrier') then
    raise exception '055 demande la migration 054 (« robot:courrier » doit être un « par où » valide) : après un rejeu de 009, rejouer 054 puis 055';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les boîtes et leur journal (Jérôme seul : porte « courrier_regler_boite », PR 5)
create table if not exists public.courrier_boites (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z0-9_]{1,20}$'),                                    -- « 1 » : le secret est <ESPACE>_COURRIER_IMAP_<CODE en majuscules> (D104)
  adresse text not null check (char_length(adresse) between 3 and 320 and adresse ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  nom_secret text not null check (nom_secret ~ '^[A-Z0-9_]{3,100}$')                       -- le NOM du secret (jamais sa valeur)
);
select public.poser_socle('courrier_boites');
create unique index if not exists courrier_boites_code_un on public.courrier_boites (espace_id, code);
drop trigger if exists courrier_boites_ajout_seul on public.courrier_boites;
create trigger courrier_boites_ajout_seul before update on public.courrier_boites for each row execute function public.ajout_seul();

create table if not exists public.courrier_boites_journal (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                              -- ordre SÛR des gestes (deux gestes dans la même milliseconde gardent leur ordre)
  boite_id uuid not null,
  geste text not null check (geste in ('ajoutee', 'en_pause', 'reprise', 'changee')),
  nouvelle_adresse text check (nouvelle_adresse is null or (char_length(nouvelle_adresse) between 3 and 320 and nouvelle_adresse ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  nouveau_nom_secret text check (nouveau_nom_secret is null or nouveau_nom_secret ~ '^[A-Z0-9_]{3,100}$'),
  -- `nouvelle_adresse` et `nouveau_nom_secret` : remplis pour « changee » seulement (au moins l'un des deux) [v9-D5].
  constraint courrier_boites_journal_changee check (
    (geste = 'changee' and (nouvelle_adresse is not null or nouveau_nom_secret is not null))
    or (geste <> 'changee' and nouvelle_adresse is null and nouveau_nom_secret is null))
);
select public.poser_socle('courrier_boites_journal');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_boites_journal'::regclass and conname = 'courrier_boites_journal_boite_fk') then
    alter table public.courrier_boites_journal add constraint courrier_boites_journal_boite_fk
      foreign key (espace_id, boite_id) references public.courrier_boites (espace_id, id);
  end if;
end $$;
create index if not exists courrier_boites_journal_boite_idx on public.courrier_boites_journal (espace_id, boite_id, cree_le);
drop trigger if exists courrier_boites_journal_ajout_seul on public.courrier_boites_journal;
create trigger courrier_boites_journal_ajout_seul before update on public.courrier_boites_journal for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. Les étiquettes (liste figée en V1, D32 : aucune ne s'ajoute, ne se renomme, ne se désactive)
create table if not exists public.courrier_etiquettes (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[a-z][a-z0-9_]{0,29}$'),
  nom_affiche text not null check (char_length(btrim(nom_affiche)) between 1 and 40 and nom_affiche !~ '[\x01-\x1f\x7f]'),
  module_cible text not null check (module_cible in ('achats', 'courrier')),               -- `courrier` = rangée dans Courrier (Sans suite)
  rang integer not null check (rang between 1 and 99)
);
select public.poser_socle('courrier_etiquettes');
create unique index if not exists courrier_etiquettes_code_un on public.courrier_etiquettes (espace_id, code);
create unique index if not exists courrier_etiquettes_rang_un on public.courrier_etiquettes (espace_id, rang);
drop trigger if exists courrier_etiquettes_ajout_seul on public.courrier_etiquettes;
create trigger courrier_etiquettes_ajout_seul before update on public.courrier_etiquettes for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. Les e-mails (TOUS gardés, avec ou sans pièce jointe : V1-1)
create table if not exists public.courrier_courriels (
  id uuid primary key default gen_random_uuid(),
  boite_id uuid not null,
  imap_uid bigint check (imap_uid is null or imap_uid >= 0),
  imap_uidvalidity bigint check (imap_uidvalidity is null or imap_uidvalidity >= 0),   -- ne sert qu'à ne pas déplacer un e-mail dont l'identifiant a changé (F29)
  -- La clé d'unicité (spec §2.4) : l'empreinte SHA-256 (64 caractères hexadécimaux) du Message-ID PLUS le contenu (`message_id`), ou du contenu seul (`empreinte`).
  -- Deux e-mails différents qui portent le même Message-ID ont deux clés : deux lignes, jamais un second jeté sans trace (F12).
  cle_unicite text not null check (cle_unicite ~ '^[0-9a-f]{64}$'),
  cle_type text not null check (cle_type in ('message_id', 'empreinte')),
  brut_path text check (brut_path is null or (char_length(brut_path) <= 300 and brut_path ~ '^courrier/[A-Za-z0-9_-][A-Za-z0-9._/-]*$' and brut_path !~ '\.\.')),   -- null si plus de 20 Mo
  adresse_reception text check (adresse_reception is null or (char_length(adresse_reception) <= 320 and adresse_reception !~ '[\x01-\x1f\x7f]')),   -- gardée, non affichée en V1
  destinataire text check (destinataire is null or (char_length(destinataire) <= 300 and destinataire !~ '[\x01-\x1f\x7f]')),       -- le « À : » de l'en-tête
  recu_le timestamptz not null,
  date_courriel timestamptz,
  expediteur_brut text check (expediteur_brut is null or (char_length(expediteur_brut) <= 320 and expediteur_brut !~ '[\x01-\x1f\x7f]')),   -- l'en-tête From, « De : »
  expediteur_nom text check (expediteur_nom is null or (char_length(expediteur_nom) <= 200 and expediteur_nom !~ '[\x01-\x1f\x7f]')),
  authentification text not null default 'absente' check (authentification in ('reussie', 'echouee', 'absente')),
  objet text not null default '' check (char_length(objet) <= 500 and objet !~ '[\x01-\x1f\x7f]'),
  corps_texte text not null default '' check (char_length(corps_texte) <= 2000 and corps_texte !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),   -- 2 000 caractères (D28)
  corps_coupe boolean not null default false,                                           -- vrai si le corps d'origine dépassait 2 000 caractères
  illisible boolean not null default false,
  trop_lourd boolean not null default false
);
select public.poser_socle('courrier_courriels');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_courriels'::regclass and conname = 'courrier_courriels_boite_fk') then
    alter table public.courrier_courriels add constraint courrier_courriels_boite_fk
      foreign key (espace_id, boite_id) references public.courrier_boites (espace_id, id);
  end if;
end $$;
create unique index if not exists courrier_courriels_cle_un on public.courrier_courriels (espace_id, boite_id, cle_unicite);
create index if not exists courrier_courriels_recu_idx on public.courrier_courriels (espace_id, recu_le desc);
drop trigger if exists courrier_courriels_ajout_seul on public.courrier_courriels;
create trigger courrier_courriels_ajout_seul before update on public.courrier_courriels for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 4. Les pièces jointes (une ligne par pièce jointe réelle : l'unité de la liste et du tri)
create table if not exists public.courrier_pieces (
  id uuid primary key default gen_random_uuid(),
  courriel_id uuid not null,
  rang integer not null check (rang between 1 and 500),
  -- D39 : d'où vient la pièce. SEULE valeur permise en V1 : `courriel` (prévu plus tard : `drive`… sans migration de données). Une insertion sans canal reçoit `courriel` ;
  -- une autre valeur (`mcp`, `drive`, texte vide, null) est refusée.
  canal text not null default 'courriel' check (canal = 'courriel'),
  nom_fichier text check (nom_fichier is null or (char_length(nom_fichier) between 1 and 255 and nom_fichier !~ '[\x01-\x1f\x7f]')),
  type_mime text check (type_mime is null or (char_length(type_mime) between 1 and 127 and type_mime !~ '[\x01-\x1f\x7f]')),
  taille_octets bigint check (taille_octets is null or taille_octets >= 0),
  fichier_path text check (fichier_path is null or (char_length(fichier_path) <= 300 and fichier_path ~ '^courrier/[A-Za-z0-9_-][A-Za-z0-9._/-]*$' and fichier_path !~ '\.\.')),
  raison_non_gardee text check (raison_non_gardee is null or raison_non_gardee in ('trop_lourde', 'type_refuse', 'au_dela_de_10_pieces', 'email_trop_lourd', 'email_illisible')),
  -- `fichier_path` est vide EXACTEMENT quand la pièce n'est pas gardée (et alors la raison est dite).
  constraint courrier_pieces_gardee_ou_raison check ((fichier_path is null) = (raison_non_gardee is not null))
);
select public.poser_socle('courrier_pieces');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_pieces'::regclass and conname = 'courrier_pieces_courriel_fk') then
    alter table public.courrier_pieces add constraint courrier_pieces_courriel_fk
      foreign key (espace_id, courriel_id) references public.courrier_courriels (espace_id, id);
  end if;
end $$;
create unique index if not exists courrier_pieces_rang_un on public.courrier_pieces (espace_id, courriel_id, rang);
drop trigger if exists courrier_pieces_ajout_seul on public.courrier_pieces;
create trigger courrier_pieces_ajout_seul before update on public.courrier_pieces for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 5. Les tournées du robot (une ligne au début, une ligne à la fin reliée au début)
create table if not exists public.courrier_tournees (
  id uuid primary key default gen_random_uuid(),
  boite_id uuid not null,
  etat text not null check (etat in ('en_cours', 'reussie', 'ratee', 'sautee_verrou')),
  nb_courriels integer check (nb_courriels is null or nb_courriels between 0 and 100000),
  raison text check (raison is null or (char_length(raison) <= 300 and raison !~ '[\x01-\x1f\x7f]')),    -- sans hôte ni utilisateur
  debut_id uuid,                                                                         -- sur une ligne de fin : la ligne `en_cours` qu'elle termine
  constraint courrier_tournees_debut check (debut_id is null or etat in ('reussie', 'ratee'))
);
select public.poser_socle('courrier_tournees');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tournees'::regclass and conname = 'courrier_tournees_boite_fk') then
    alter table public.courrier_tournees add constraint courrier_tournees_boite_fk
      foreign key (espace_id, boite_id) references public.courrier_boites (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tournees'::regclass and conname = 'courrier_tournees_debut_fk') then
    alter table public.courrier_tournees add constraint courrier_tournees_debut_fk
      foreign key (espace_id, debut_id) references public.courrier_tournees (espace_id, id);
  end if;
end $$;
create index if not exists courrier_tournees_boite_idx on public.courrier_tournees (espace_id, boite_id, cree_le desc);
drop trigger if exists courrier_tournees_ajout_seul on public.courrier_tournees;
create trigger courrier_tournees_ajout_seul before update on public.courrier_tournees for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 6. Les étiquettes de départ d'un espace (Q11) : rejouable, rien en double
-- Facture et BL (module cible `achats`, rangs 1 et 2), Sans suite (module cible `courrier`, rang 3). Réservée au compte propriétaire (migration, geste d'installation
-- d'un espace) ; refuse l'espace modèle (les étiquettes sont des données d'un espace, pas de la structure). Comme preparer_espace (050).
create or replace function public.courrier_preparer_espace(p_espace text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace_avant text := coalesce(current_setting('app.espace_id', true), '');
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
begin
  if p_espace is null or p_espace !~ '^[a-z0-9][a-z0-9-]{1,39}$' then
    raise exception 'courrier_preparer_espace : espace invalide (lettres minuscules, chiffres, tiret) : %', coalesce(p_espace, '(vide)')
      using errcode = 'P0001', detail = 'espace_invalide';
  end if;
  if p_espace = public.espace_modele() then
    raise exception 'courrier_preparer_espace : « % » est l''espace modèle, réservé à la structure : ce n''est pas l''espace d''un client', public.espace_modele()
      using errcode = 'P0001', detail = 'espace_reserve';
  end if;
  if public.utilisateur_courant() is null then
    perform set_config('app.utilisateur', 'migration', true);
  end if;
  perform set_config('app.espace_id', p_espace, true);
  insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values
    ('facture', 'Facture', 'achats', 1),
    ('bl', 'BL', 'achats', 2),
    ('sans_suite', 'Sans suite', 'courrier', 3)
  on conflict (espace_id, code) do nothing;
  perform set_config('app.espace_id', v_espace_avant, true);
  perform set_config('app.utilisateur', v_qui_avant, true);
end $$;
revoke all on function public.courrier_preparer_espace(text) from public, porte, robot_reflets, indicateurs, robot_courrier;

-- ------------------------------------------------------------------ 7. Les vues (calculs simples ; security_invoker : elles lisent avec les droits de l'appelant)
-- v_courrier : UNE LIGNE PAR PIÈCE. Un e-mail sans pièce jointe n'y est pas (V1-1). En PR 2 il n'y a ni proposition, ni tri, ni rangement : toute pièce est « à valider ».
-- Les PR 3 et 4 (056, 057) refont cette vue et la suivante (colonnes en plus, jamais en moins).
-- RÈGLE DE REJEU (B2) : ces deux vues sont ÉLARGIES par 056 et 057 (colonnes en plus). Rejouer 055 après elles ne doit pas les ramener en arrière (« create or
-- replace view » refuse de retirer des colonnes) : elles ne sont donc créées ici QUE si courrier_propositions (056) n'existe pas encore.
do $vues$ begin
  if to_regclass('public.courrier_propositions') is null then
    execute $v$
create or replace view public.v_courrier with (security_invoker = true) as
select p.id as piece_id, p.courriel_id, c.boite_id, p.rang, p.canal, p.nom_fichier, p.type_mime, p.taille_octets, p.fichier_path, p.raison_non_gardee,
       c.recu_le, c.date_courriel, c.expediteur_brut, c.expediteur_nom, c.authentification, c.objet, c.corps_texte, c.corps_coupe, c.illisible, c.trop_lourd,
       true as a_valider
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id;
    $v$;
    execute $v$
create or replace view public.v_courrier_compteurs with (security_invoker = true) as
select count(*) filter (where a_valider) as a_valider, count(*) filter (where not a_valider) as ranges, count(*) as tous
  from public.v_courrier;
    $v$;
  end if;
end $vues$;

-- Les étiquettes de l'espace dans l'ordre du menu. Leur ÉTAT (active, ou « module non activé ») dépend des modules activés de la maison, que la base ne connaît pas :
-- il est calculé par le service des étiquettes actives (functions/src/base/courrier-base.js, d'après js/os/registre.js).
create or replace view public.v_courrier_etiquettes with (security_invoker = true) as
select e.code, e.nom_affiche, e.module_cible, e.rang
  from public.courrier_etiquettes e
 order by e.rang;

-- Les e-mails SANS pièce jointe, par mois de réception (heure de Paris).
create or replace view public.v_courrier_sans_piece_mois with (security_invoker = true) as
select (date_trunc('month', c.recu_le at time zone 'Europe/Paris'))::date as mois, count(*) as nb_courriels
  from public.courrier_courriels c
 where not exists (select 1 from public.courrier_pieces p where p.espace_id = c.espace_id and p.courriel_id = c.id)
 group by 1;

-- La boîte EN VIGUEUR : sa ligne + les valeurs du dernier « changee » (adresse, nom du secret) ; active tant que son dernier geste n'est pas « en_pause ».
create or replace view public.v_courrier_boites with (security_invoker = true) as
select b.id as boite_id, b.code,
       coalesce((select j.nouvelle_adresse from public.courrier_boites_journal j
                  where j.espace_id = b.espace_id and j.boite_id = b.id and j.geste = 'changee' and j.nouvelle_adresse is not null
                  order by j.ordre desc limit 1), b.adresse) as adresse,
       coalesce((select j.nouveau_nom_secret from public.courrier_boites_journal j
                  where j.espace_id = b.espace_id and j.boite_id = b.id and j.geste = 'changee' and j.nouveau_nom_secret is not null
                  order by j.ordre desc limit 1), b.nom_secret) as nom_secret,
       coalesce((select j.geste from public.courrier_boites_journal j
                  where j.espace_id = b.espace_id and j.boite_id = b.id and j.geste in ('ajoutee', 'en_pause', 'reprise')
                  order by j.ordre desc limit 1), 'ajoutee') <> 'en_pause' as active
  from public.courrier_boites b;

-- La même boîte en vigueur SANS le nom du secret : ce que lisent l'écran et les assistants (porte).
create or replace view public.v_courrier_boites_ecran with (security_invoker = true) as
select b.id as boite_id, b.code,
       coalesce((select j.nouvelle_adresse from public.courrier_boites_journal j
                  where j.espace_id = b.espace_id and j.boite_id = b.id and j.geste = 'changee' and j.nouvelle_adresse is not null
                  order by j.ordre desc limit 1), b.adresse) as adresse,
       coalesce((select j.geste from public.courrier_boites_journal j
                  where j.espace_id = b.espace_id and j.boite_id = b.id and j.geste in ('ajoutee', 'en_pause', 'reprise')
                  order by j.ordre desc limit 1), 'ajoutee') <> 'en_pause' as active
  from public.courrier_boites b;

-- ------------------------------------------------------------------ 8. DROITS : rien ne se déduit de 007 (rejeu complet = 007 redonne tout à porte et robot_reflets)
revoke all on public.courrier_boites, public.courrier_boites_journal, public.courrier_etiquettes, public.courrier_courriels, public.courrier_pieces,
  public.courrier_tournees from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on public.v_courrier, public.v_courrier_compteurs, public.v_courrier_etiquettes, public.v_courrier_sans_piece_mois, public.v_courrier_boites, public.v_courrier_boites_ecran
  from public, porte, robot_reflets, indicateurs, robot_courrier;
-- porte : lecture seule (les vues en security_invoker lisent avec ces droits). Aucun ajout en PR 2 : la PR qui ajoute une porte d'écriture donne son ajout.
grant select on public.courrier_etiquettes, public.courrier_courriels, public.courrier_pieces, public.courrier_tournees to porte;
-- I4 (décision prise seul) : porte ne lit JAMAIS le nom du secret. Il lit les boîtes et leur journal par colonnes (toutes sauf nom_secret et nouveau_nom_secret) et
-- par la vue v_courrier_boites_ecran (sans nom de secret) ; v_courrier_boites (avec le nom du secret) est réservée au robot.
do $g$
declare v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute
   where attrelid = 'public.courrier_boites'::regclass and attnum > 0 and not attisdropped and attname <> 'nom_secret';
  execute format('grant select (%s) on public.courrier_boites to porte', v_cols);
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute
   where attrelid = 'public.courrier_boites_journal'::regclass and attnum > 0 and not attisdropped and attname <> 'nouveau_nom_secret';
  execute format('grant select (%s) on public.courrier_boites_journal to porte', v_cols);
end $g$;
grant select on public.v_courrier, public.v_courrier_compteurs, public.v_courrier_etiquettes, public.v_courrier_sans_piece_mois, public.v_courrier_boites_ecran to porte;
-- robot_courrier (spec §2.4, « Badge », v10-I3, F10) : lecture des boîtes actives et de leur journal, des tournées, des e-mails (pour vérifier une clé d'unicité) ;
-- ajout des e-mails, des pièces et des tournées. Les propositions n'existent qu'en PR 3 (056).
grant select on public.courrier_boites, public.courrier_boites_journal, public.courrier_tournees, public.courrier_courriels to robot_courrier;
grant select on public.v_courrier_boites to robot_courrier;
grant insert on public.courrier_courriels, public.courrier_pieces, public.courrier_tournees to robot_courrier;
-- robot_reflets (n8n) et indicateurs (Pilotage) : aucun droit sur ces tables ni sur ces vues.

-- ------------------------------------------------------------------ 9. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('courrier_boites', 'source', null, null, false,
   'Les boîtes e-mail de l''assistant que le robot du Courrier lit (adresse et NOM du secret, jamais le mot de passe). Réglées par Jérôme seul. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie (un changement est une ligne de journal).'),
  ('courrier_boites_journal', 'source', null, null, false,
   'Le journal d''une boîte du Courrier : ajoutée, mise en pause, reprise, changée (nouvelle adresse ou nouveau nom de secret). Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie (l''état d''une boîte est son dernier geste).'),
  ('courrier_etiquettes', 'source', null, null, false,
   'Les étiquettes du tri du Courrier (Facture, BL, Sans suite) et le module qui les reçoit. Liste figée en version 1. Ajout seul.',
   'Ajout seul : liste figée en version 1, aucune étiquette ne se renomme ni ne se désactive.'),
  ('courrier_courriels', 'source', null, null, false,
   'Tous les e-mails déposés par le robot du Courrier, avec ou sans pièce jointe : en-têtes, début du corps (2 000 caractères). Ajout seul, jamais effacé.',
   'Ajout seul : aucune ligne ne se modifie ; unique par boîte et clé d''unicité (le Message-ID plus l''empreinte du contenu).'),
  ('courrier_pieces', 'source', null, null, false,
   'Les pièces jointes des e-mails du Courrier : une ligne par pièce, l''unité de la liste et du tri. Jamais ouvertes au dépôt. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; unique par e-mail et rang.'),
  ('courrier_tournees', 'source', null, null, false,
   'Les passages du robot du Courrier dans chaque boîte (début, fin, réussie ou ratée), pour le bandeau rouge de l''écran. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; une ligne de fin est reliée à sa ligne de début.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 019 et 043 : PAS de poser_listes_fermees() (elle revoit toutes les tables) ; chaque table reçoit ses listes du socle, son « par où » et son identifiant figé.
select public.poser_listes_socle('courrier_boites');
select public.poser_listes_socle('courrier_boites_journal');
select public.poser_listes_socle('courrier_etiquettes');
select public.poser_listes_socle('courrier_courriels');
select public.poser_listes_socle('courrier_pieces');
select public.poser_listes_socle('courrier_tournees');
select public.poser_liste_tables_journal();
select public.poser_par_ou('courrier_boites');
select public.poser_par_ou('courrier_boites_journal');
select public.poser_par_ou('courrier_etiquettes');
select public.poser_par_ou('courrier_courriels');
select public.poser_par_ou('courrier_pieces');
select public.poser_par_ou('courrier_tournees');
select public.poser_id_fige('courrier_boites');
select public.poser_id_fige('courrier_boites_journal');
select public.poser_id_fige('courrier_etiquettes');
select public.poser_id_fige('courrier_courriels');
select public.poser_id_fige('courrier_pieces');
select public.poser_id_fige('courrier_tournees');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013) ; personne ne crée ces lignes avec « + » (ajout seul, par une porte ou par le robot).
select public.remplir_mode_emploi();
select public.structure_fin();

-- ------------------------------------------------------------------ 10. Les étiquettes de départ des espaces qui existent déjà (Q11)
do $$
declare v_e text;
begin
  foreach v_e in array public.espaces_connus() loop
    perform public.courrier_preparer_espace(v_e);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
