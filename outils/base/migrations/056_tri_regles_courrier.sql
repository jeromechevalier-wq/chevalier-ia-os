-- 056 : le TRI, les PROPOSITIONS, les RÈGLES et la JUSTESSE du module Courrier (V1, PR 3 ; spec Courrier v12.3, §3 ligne 056, §6 et §6.1).
-- PLAN : pas encore appliquée. À installer APRÈS 055 (tables du Courrier), avec l'accord de Jérôme (base de production : liste d'arrêt de la nuit).
-- Aucune table d'un autre module n'est touchée : pas de clé étrangère vers Achats, aucune ligne réécrite, aucune étiquette ajoutée ni modifiée.
--
-- Ce que fait ce fichier :
--   1. Quatre tables, toutes en AJOUT SEUL (jamais une mise à jour, jamais une suppression : décision D15 ; un changement d'état est une ligne de plus) :
--        courrier_propositions     la proposition d'étiquette d'une PIÈCE (null = « Pas de proposition »), avec la règle qui la donne ; une nouvelle ligne à chaque recalcul
--                                  (règle ajoutée ou retirée) tant que la pièce n'a aucun tri ; FIGÉE au premier tri : un déclencheur refuse toute ligne de plus ;
--        courrier_tris             un tri = une ligne ; une correction = une ligne de plus ; la JUSTESSE est écrite au tri et ne se reconstruit jamais :
--                                  etiquette_proposee, regle_id, juste (vrai / faux / null = sans proposition) ; la base refuse une justesse incohérente ;
--        courrier_regles           « début d'objet + étiquette », numérotées 1, 2, 3… par espace (numéro donné par le service JavaScript sous verrou, jamais réutilisé) ;
--        courrier_regles_journal   « ajoutee », « retiree » : l'état d'une règle est son dernier geste ; une règle retirée reste dans la base et dans l'export.
--      Chaque table a espace_id partout (sécurité par ligne par espace, 050), le journal « qui a fait quoi » (cree_par = `trie_par` / `creee_par` / `par` de la spec,
--      cree_le = `trie_le` / `calculee_le` / `le`), le journal automatique, le registre (source) et son mode d'emploi.
--      PAS de table ni de porte d'étiquettes (D32 : liste figée en V1). Aucun appel à une IA (§2.8).
--   2. Trois vues « calculs simples » (security_invoker : elles lisent avec les droits de l'appelant) :
--        v_courrier_regles_etat    chaque règle ACTIVE avec son numéro, son texte, son étiquette (et le module qui la reçoit) et son bilan « N justes sur M » :
--                                  M = pièces dont la proposition figée vient de la règle ET qui ont un tri ; N = celles dont le DERNIER tri est juste ; une pièce
--                                  corrigée plusieurs fois compte une fois ; une règle sans pièce triée a nb_triees = 0 (l'écran affiche « – » et un ⓘ) ;
--        v_courrier_bandeau        pour chaque boîte ACTIVE : la dernière tournée (hors sautee_verrou), les 6 dernières tournées terminées et la première tournée ratée
--                                  de la suite ; `bandeau` est vrai si les 6 dernières tournées terminées sont ratées OU si la dernière tournée a plus de 30 minutes (F11, D30) ;
--   et v_courrier et v_courrier_compteurs RECRÉES avec propositions et tris (colonnes en plus, jamais en moins ; une vue dont les colonnes changent se supprime puis se
--   recrée : les droits sont redonnés à chaque rejeu). La colonne `a_valider` = pièce SANS tri (la PR 4 y ajoutera « rangement échoué »).
--   3. DROITS : rien ne se déduit de 007. Retrait de tous les droits des quatre rôles sur les tables et vues de ce fichier, puis seulement ceux-ci :
--        porte             : lecture des quatre tables et des vues ; AJOUT dans propositions, tris, règles et journal des règles (jamais la mise à jour, jamais d'écriture
--                            sur courrier_etiquettes) ; ce rôle est aussi celui des assistants : le service JavaScript refuse toute autre voie que l'écran (critère 3.23) ;
--        robot_courrier    : lecture de courrier_regles, courrier_regles_journal et courrier_etiquettes (pour proposer), AJOUT dans courrier_propositions (par le dépôt) ;
--                            refusé en écriture sur les tris, les règles, leur journal et les étiquettes ;
--        robot_reflets (n8n) et indicateurs (Pilotage) : AUCUN droit.
-- AUCUNE ligne existante n'est réécrite. Aucune table créée avant n'est modifiée. Les pièces déposées avant cette migration n'ont pas de proposition : elles sont « sans proposition ».
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en UNE transaction (psql -1, lock_timeout=5s), APRÈS 055 ; tout rejeu va jusqu'à la
-- DERNIÈRE migration (REGLES.md) ; sur une base qui a déjà des lignes « robot:courrier », le rejeu complet se joue SANS la variable email_jerome (garde-fou de 054).
-- Rejouable (create … if not exists, on conflict do nothing, vues supprimées puis recréées). Verrou pris d'abord : journal_modifications (sa liste de tables est refaite).
-- Prouvée par le test 58_tri_regles_courrier.sql (et 51, 55, 56, 57, tester-porte.mjs).
-- Retour arrière : aucun script (la spec n'en demande pas) : les tables sont neuves ; avant tout tri réel, « drop table courrier_… » par le compte propriétaire les retire
-- (puis rejouer 055 pour retrouver v_courrier et v_courrier_compteurs d'avant) ; après un tri, on ne retire rien (ajout seul, journal jamais effacé).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.courrier_pieces') is null or to_regclass('public.courrier_etiquettes') is null or to_regclass('public.courrier_tournees') is null
     or to_regprocedure('public.preparer_espaces()') is null or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '056 demande la migration 055 (tables du Courrier) et 054 (rôle robot_courrier)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les règles et leur journal
create table if not exists public.courrier_regles (
  id uuid primary key default gen_random_uuid(),
  numero integer not null check (numero >= 1),                                          -- 1, 2, 3… par espace, jamais réutilisé, jamais changé (donné par le service sous verrou)
  -- Le texte tel que tapé (affiché) : 2 à 80 caractères sans les espaces du début et de la fin ; un caractère de contrôle est refusé, un « < » est un caractère comme un autre.
  debut_objet text not null check (char_length(debut_objet) between 2 and 80 and debut_objet = btrim(debut_objet) and debut_objet !~ '[\x00-\x1f\x7f]'),
  debut_objet_compare text not null check (char_length(debut_objet_compare) between 1 and 200 and debut_objet_compare !~ '[\x00-\x1f\x7f]'),   -- la forme comparée (minuscules, sans accents)
  etiquette text not null                                                               -- le code d'une étiquette de l'espace (clé étrangère plus bas)
);
select public.poser_socle('courrier_regles');
create unique index if not exists courrier_regles_numero_un on public.courrier_regles (espace_id, numero);
create index if not exists courrier_regles_compare_idx on public.courrier_regles (espace_id, debut_objet_compare);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_regles'::regclass and conname = 'courrier_regles_etiquette_fk') then
    alter table public.courrier_regles add constraint courrier_regles_etiquette_fk
      foreign key (espace_id, etiquette) references public.courrier_etiquettes (espace_id, code);
  end if;
end $$;
drop trigger if exists courrier_regles_ajout_seul on public.courrier_regles;
create trigger courrier_regles_ajout_seul before update on public.courrier_regles for each row execute function public.ajout_seul();

create table if not exists public.courrier_regles_journal (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR des gestes
  regle_id uuid not null,
  geste text not null check (geste in ('ajoutee', 'retiree'))
);
select public.poser_socle('courrier_regles_journal');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_regles_journal'::regclass and conname = 'courrier_regles_journal_regle_fk') then
    alter table public.courrier_regles_journal add constraint courrier_regles_journal_regle_fk
      foreign key (espace_id, regle_id) references public.courrier_regles (espace_id, id);
  end if;
end $$;
-- Un seul « ajoutee » et un seul « retiree » par règle : une règle ne se retire qu'une fois.
create unique index if not exists courrier_regles_journal_geste_un on public.courrier_regles_journal (espace_id, regle_id, geste);
drop trigger if exists courrier_regles_journal_ajout_seul on public.courrier_regles_journal;
create trigger courrier_regles_journal_ajout_seul before update on public.courrier_regles_journal for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. Les propositions (une ligne de plus à chaque recalcul ; figée au premier tri)
create table if not exists public.courrier_propositions (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR des recalculs (la dernière ligne fait foi)
  courriel_id uuid not null,
  piece_id uuid not null,
  proposition text,                                                                     -- le code d'une étiquette ; null = « Pas de proposition »
  regle_id uuid,                                                                        -- la règle qui la donne ; null si pas de proposition
  constraint courrier_propositions_coherente check ((proposition is null) = (regle_id is null))
);
select public.poser_socle('courrier_propositions');
create index if not exists courrier_propositions_piece_idx on public.courrier_propositions (espace_id, piece_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_propositions'::regclass and conname = 'courrier_propositions_courriel_fk') then
    alter table public.courrier_propositions add constraint courrier_propositions_courriel_fk
      foreign key (espace_id, courriel_id) references public.courrier_courriels (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_propositions'::regclass and conname = 'courrier_propositions_piece_fk') then
    alter table public.courrier_propositions add constraint courrier_propositions_piece_fk
      foreign key (espace_id, piece_id) references public.courrier_pieces (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_propositions'::regclass and conname = 'courrier_propositions_regle_fk') then
    alter table public.courrier_propositions add constraint courrier_propositions_regle_fk
      foreign key (espace_id, regle_id) references public.courrier_regles (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_propositions'::regclass and conname = 'courrier_propositions_etiquette_fk') then
    alter table public.courrier_propositions add constraint courrier_propositions_etiquette_fk
      foreign key (espace_id, proposition) references public.courrier_etiquettes (espace_id, code);
  end if;
end $$;
drop trigger if exists courrier_propositions_ajout_seul on public.courrier_propositions;
create trigger courrier_propositions_ajout_seul before update on public.courrier_propositions for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. Les tris, avec leur justesse (écrite au tri, jamais reconstruite)
create table if not exists public.courrier_tris (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR des tris d'une pièce (le dernier fait foi : « le dernier tri vu »)
  courriel_id uuid not null,
  piece_id uuid not null,                                                               -- toujours rempli : pas de tri d'un e-mail sans pièce
  etiquette text not null,                                                              -- le code de l'étiquette choisie (clé étrangère plus bas : la liste fermée de l'espace)
  proposition_id uuid,                                                                  -- la proposition figée (null pour une pièce déposée avant la 056)
  -- La justesse [V1-3] : jugée contre la proposition figée, au moment du tri.
  etiquette_proposee text,                                                              -- null si pas de proposition
  regle_id uuid,                                                                        -- null si pas de proposition ; le numéro « n° 3 » se lit par jointure sur courrier_regles.numero
  juste boolean,                                                                        -- vrai si etiquette = etiquette_proposee, faux sinon, null si pas de proposition
  constraint courrier_tris_justesse check (
    (etiquette_proposee is null and regle_id is null and juste is null)
    or (etiquette_proposee is not null and regle_id is not null and juste is not null and juste = (etiquette = etiquette_proposee)))
);
select public.poser_socle('courrier_tris');
create index if not exists courrier_tris_piece_idx on public.courrier_tris (espace_id, piece_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_courriel_fk') then
    alter table public.courrier_tris add constraint courrier_tris_courriel_fk
      foreign key (espace_id, courriel_id) references public.courrier_courriels (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_piece_fk') then
    alter table public.courrier_tris add constraint courrier_tris_piece_fk
      foreign key (espace_id, piece_id) references public.courrier_pieces (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_etiquette_fk') then
    alter table public.courrier_tris add constraint courrier_tris_etiquette_fk
      foreign key (espace_id, etiquette) references public.courrier_etiquettes (espace_id, code);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_proposition_fk') then
    alter table public.courrier_tris add constraint courrier_tris_proposition_fk
      foreign key (espace_id, proposition_id) references public.courrier_propositions (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_regle_fk') then
    alter table public.courrier_tris add constraint courrier_tris_regle_fk
      foreign key (espace_id, regle_id) references public.courrier_regles (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_tris'::regclass and conname = 'courrier_tris_proposee_fk') then
    alter table public.courrier_tris add constraint courrier_tris_proposee_fk
      foreign key (espace_id, etiquette_proposee) references public.courrier_etiquettes (espace_id, code);
  end if;
end $$;
drop trigger if exists courrier_tris_ajout_seul on public.courrier_tris;
create trigger courrier_tris_ajout_seul before update on public.courrier_tris for each row execute function public.ajout_seul();

-- Deux garanties de la base (le service JavaScript les respecte déjà, sous le même verrou par pièce : la base les tient seule). Fonctions SANS « security definer » (règle C2 du test 01) :
--  1. la proposition d'une pièce est FIGÉE dès son premier tri : une ligne de proposition de plus est refusée si la pièce a un tri. Le contrôle se fait pour tout appelant qui peut
--     lire les tris (l'écran) ; le robot du dépôt, qui n'a aucun droit de lecture sur les tris, ne crée des propositions que pour des pièces qu'il vient de créer (aucun tri possible) ;
--  2. un tri est jugé contre la DERNIÈRE proposition de la pièce : proposition_id, etiquette_proposee et regle_id sont ceux de la dernière ligne (ou vides s'il n'y en a aucune),
--     jamais ceux d'une proposition plus ancienne ou inventée : la justesse ne peut pas être écrite à côté d'un recalcul en cours.
create or replace function public.courrier_proposition_figee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  -- Deux instructions séparées (jamais « A and exists (… courrier_tris …) » : PostgreSQL vérifie les droits de toutes les tables d'une requête AVANT de l'exécuter,
  -- le robot, qui n'a aucun droit sur les tris, serait refusé même quand le premier test est faux).
  if has_table_privilege(current_user, 'public.courrier_tris', 'select') then
    if exists (select 1 from public.courrier_tris t where t.espace_id = new.espace_id and t.piece_id = new.piece_id) then
      raise exception 'courrier_propositions : la proposition de cette pièce est figée (elle a déjà un tri)' using errcode = 'P0001', detail = 'proposition_figee';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.courrier_proposition_figee() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_propositions_figee on public.courrier_propositions;
create trigger courrier_propositions_figee before insert on public.courrier_propositions for each row execute function public.courrier_proposition_figee();

create or replace function public.courrier_tri_contre_proposition() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v record;
begin
  select x.id, x.proposition, x.regle_id into v from public.courrier_propositions x
   where x.espace_id = new.espace_id and x.piece_id = new.piece_id order by x.ordre desc limit 1;
  if v.id is distinct from new.proposition_id or v.proposition is distinct from new.etiquette_proposee or v.regle_id is distinct from new.regle_id then
    raise exception 'courrier_tris : la justesse doit être jugée contre la dernière proposition de la pièce' using errcode = 'P0001', detail = 'proposition_perimee';
  end if;
  return new;
end $$;
revoke all on function public.courrier_tri_contre_proposition() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_tris_contre_proposition on public.courrier_tris;
create trigger courrier_tris_contre_proposition before insert on public.courrier_tris for each row execute function public.courrier_tri_contre_proposition();

-- ------------------------------------------------------------------ 4. Les vues (calculs simples ; security_invoker)
-- v_courrier et v_courrier_compteurs : élargies (les colonnes d'avant d'abord, puis les propositions et les tris). Supprimées puis recréées (une vue qui change de colonnes
-- ne se remplace pas) ; les droits sont redonnés plus bas, à chaque rejeu. La PR 4 (057) les élargit encore.
-- Règle de rejeu : les deux vues ne sont refaites QUE si v_courrier n'a pas encore la colonne tri_id (première installation de 056). Un rejeu de 056 après 057 (qui les élargit)
-- laisse donc la vue élargie de 057 intacte ; les droits (revoke / grant) restent plus bas, hors condition.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_courrier' and column_name = 'tri_id') then
    execute 'drop view if exists public.v_courrier_compteurs';
    execute 'drop view if exists public.v_courrier';
    execute $vue$
create view public.v_courrier with (security_invoker = true) as
select p.id as piece_id, p.courriel_id, c.boite_id, p.rang, p.canal, p.nom_fichier, p.type_mime, p.taille_octets, p.fichier_path, p.raison_non_gardee,
       c.recu_le, c.date_courriel, c.expediteur_brut, c.expediteur_nom, c.authentification, c.objet, c.corps_texte, c.corps_coupe, c.illisible, c.trop_lourd,
       (t.id is null) as a_valider,
       pr.id as proposition_id, pr.proposition, pr.regle_id as proposition_regle_id, r.numero as proposition_regle_numero, pr.cree_le as proposition_le,
       t.id as tri_id, t.etiquette as tri_etiquette, t.cree_par as tri_par, t.cree_le as tri_le, t.juste as tri_juste, t.etiquette_proposee as tri_etiquette_proposee
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
  left join lateral (select x.id, x.proposition, x.regle_id, x.cree_le from public.courrier_propositions x
                      where x.espace_id = p.espace_id and x.piece_id = p.id order by x.ordre desc limit 1) pr on true
  left join public.courrier_regles r on r.espace_id = p.espace_id and r.id = pr.regle_id
  left join lateral (select y.id, y.etiquette, y.cree_par, y.cree_le, y.juste, y.etiquette_proposee from public.courrier_tris y
                      where y.espace_id = p.espace_id and y.piece_id = p.id order by y.ordre desc limit 1) t on true;
    $vue$;
    execute $vue$
create view public.v_courrier_compteurs with (security_invoker = true) as
select count(*) filter (where a_valider) as a_valider, count(*) filter (where not a_valider) as ranges, count(*) as tous
  from public.v_courrier;
    $vue$;
  end if;
end $$;

-- Le bilan de chaque règle ACTIVE : « N justes sur M ». Le dernier tri de chaque pièce (une pièce corrigée plusieurs fois compte une seule fois) ; les pièces sans proposition
-- (regle_id vide) ne comptent pour aucune règle ; une règle sans pièce triée a nb_triees = 0.
create or replace view public.v_courrier_regles_etat with (security_invoker = true) as
with derniers as (
  select distinct on (t.espace_id, t.piece_id) t.espace_id, t.piece_id, t.regle_id, t.juste
    from public.courrier_tris t
   order by t.espace_id, t.piece_id, t.ordre desc
), bilan as (
  select d.espace_id, d.regle_id, count(*) as nb_triees, count(*) filter (where d.juste) as nb_justes
    from derniers d where d.regle_id is not null group by d.espace_id, d.regle_id
)
select r.id as regle_id, r.numero, r.debut_objet, r.etiquette, e.nom_affiche as etiquette_nom, e.module_cible, r.cree_par as creee_par, r.cree_le as creee_le,
       coalesce(b.nb_triees, 0) as nb_triees, coalesce(b.nb_justes, 0) as nb_justes
  from public.courrier_regles r
  join public.courrier_etiquettes e on e.espace_id = r.espace_id and e.code = r.etiquette
  left join bilan b on b.espace_id = r.espace_id and b.regle_id = r.id
 where not exists (select 1 from public.courrier_regles_journal j where j.espace_id = r.espace_id and j.regle_id = r.id and j.geste = 'retiree');

-- Le bandeau « boîte non lue » (§5.1) : une ligne par boîte ACTIVE. `bandeau` = les 6 dernières tournées terminées sont ratées OU la dernière tournée (hors sautee_verrou)
-- a plus de 30 minutes (le robot lui-même est arrêté). `depuis` = la première tournée ratée de la suite (cas des 6 ratées) ou la dernière tournée (robot arrêté).
-- Une boîte sans aucune tournée : pas de bandeau (le robot ne l'a pas encore lue : derniere_tournee_le est vide, l'écran le dit).
create or replace view public.v_courrier_bandeau with (security_invoker = true) as
select b.boite_id, b.code, b.adresse, d.derniere_tournee_le, ok.derniere_reussie_le, rt.premiere_ratee_le, rt.derniere_raison,
       coalesce(s.nb_terminees, 0) as nb_terminees_6, coalesce(s.nb_ratees, 0) as nb_ratees_6,
       (coalesce(s.nb_terminees, 0) = 6 and coalesce(s.nb_ratees, 0) = 6) as six_ratees,
       (d.derniere_tournee_le is not null and d.derniere_tournee_le < now() - interval '30 minutes') as robot_arrete,
       ((coalesce(s.nb_terminees, 0) = 6 and coalesce(s.nb_ratees, 0) = 6)
         or (d.derniere_tournee_le is not null and d.derniere_tournee_le < now() - interval '30 minutes')) as bandeau,
       case when coalesce(s.nb_terminees, 0) = 6 and coalesce(s.nb_ratees, 0) = 6 then rt.premiere_ratee_le else d.derniere_tournee_le end as depuis
  from public.v_courrier_boites_ecran b
  left join lateral (select max(t.cree_le) as derniere_tournee_le from public.courrier_tournees t
                      where t.boite_id = b.boite_id and t.etat <> 'sautee_verrou') d on true
  left join lateral (select max(t.cree_le) as derniere_reussie_le from public.courrier_tournees t
                      where t.boite_id = b.boite_id and t.etat = 'reussie') ok on true
  left join lateral (select count(*) as nb_terminees, count(*) filter (where z.etat = 'ratee') as nb_ratees
                       from (select t.etat from public.courrier_tournees t
                              where t.boite_id = b.boite_id and t.etat in ('reussie', 'ratee')
                              order by t.cree_le desc limit 6) z) s on true
  left join lateral (select min(t.cree_le) as premiere_ratee_le,
                            (array_agg(t.raison order by t.cree_le desc))[1] as derniere_raison
                       from public.courrier_tournees t
                      where t.boite_id = b.boite_id and t.etat = 'ratee'
                        and t.cree_le > coalesce(ok.derniere_reussie_le, '-infinity'::timestamptz)) rt on true
 where b.active;

-- ------------------------------------------------------------------ 5. DROITS : rien ne se déduit de 007 (rejeu complet = 007 redonne tout à porte et robot_reflets)
revoke all on public.courrier_regles, public.courrier_regles_journal, public.courrier_propositions, public.courrier_tris
  from public, porte, robot_reflets, indicateurs, robot_courrier;
revoke all on public.v_courrier, public.v_courrier_compteurs, public.v_courrier_regles_etat, public.v_courrier_bandeau
  from public, porte, robot_reflets, indicateurs, robot_courrier;
-- porte : lecture, et AJOUT dans les quatre tables (jamais la mise à jour). Aucun droit d'écriture sur courrier_etiquettes (liste figée, D32 : 055 ne lui en donne pas, ce fichier non plus).
grant select, insert on public.courrier_regles, public.courrier_regles_journal, public.courrier_propositions, public.courrier_tris to porte;
grant select on public.v_courrier, public.v_courrier_compteurs, public.v_courrier_regles_etat, public.v_courrier_bandeau to porte;
-- robot_courrier (spec §2.4 « Badge », F10, critère 3.15) : LIRE les règles, leur journal et les étiquettes pour proposer ; AJOUTER des propositions (le dépôt). Rien d'autre :
-- ni tris, ni règles, ni journal des règles, ni étiquettes en écriture. (Pas de lecture des propositions : le dépôt ne fait qu'ajouter.)
grant select on public.courrier_regles, public.courrier_regles_journal, public.courrier_etiquettes to robot_courrier;
grant insert on public.courrier_propositions to robot_courrier;
-- robot_reflets (n8n) et indicateurs (Pilotage) : aucun droit sur ces tables ni sur ces vues.

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('courrier_regles', 'source', null, null, false,
   'Les règles du tri du Courrier : un début d''objet et une étiquette, numérotées 1, 2, 3… par espace. Jamais modifiées ni effacées (pour changer, on retire puis on ajoute). Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; unique par espace et numéro.'),
  ('courrier_regles_journal', 'source', null, null, false,
   'Le journal des règles du Courrier : ajoutée, retirée. L''état d''une règle est son dernier geste ; une règle retirée reste dans la base et dans l''export. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; un seul geste « ajoutée » et un seul « retirée » par règle.'),
  ('courrier_propositions', 'source', null, null, false,
   'La proposition d''étiquette de chaque pièce du Courrier (ou « pas de proposition »), avec la règle qui la donne. Une ligne de plus à chaque recalcul, figée au premier tri. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; la dernière ligne d''une pièce fait foi tant qu''elle n''est pas triée.'),
  ('courrier_tris', 'source', null, null, false,
   'Les tris du Courrier : une ligne par tri d''une pièce (une correction ajoute une ligne), avec la justesse de la proposition écrite au moment du tri. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; le dernier tri d''une pièce fait foi ; la justesse n''est jamais reconstruite.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 019, 043 et 055 : PAS de poser_listes_fermees() (elle revoit toutes les tables) ; chaque table reçoit ses listes du socle, son « par où » et son identifiant figé.
select public.poser_listes_socle('courrier_regles');
select public.poser_listes_socle('courrier_regles_journal');
select public.poser_listes_socle('courrier_propositions');
select public.poser_listes_socle('courrier_tris');
select public.poser_liste_tables_journal();
select public.poser_par_ou('courrier_regles');
select public.poser_par_ou('courrier_regles_journal');
select public.poser_par_ou('courrier_propositions');
select public.poser_par_ou('courrier_tris');
select public.poser_id_fige('courrier_regles');
select public.poser_id_fige('courrier_regles_journal');
select public.poser_id_fige('courrier_propositions');
select public.poser_id_fige('courrier_tris');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013) ; personne ne crée ces lignes avec « + » (ajout seul, par une porte ou par le robot).
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
