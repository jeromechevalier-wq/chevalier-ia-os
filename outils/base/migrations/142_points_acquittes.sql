-- 142 : ACQUITTER UN POINT DES CONTRÔLES D'UNE FACTURE (brief « Acquitter », PR « Acquitter 1 : base et porte », 22/12/2026 ; la base seule : aucun écran, rien d'allumé).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques, dans chaque
-- espace qui a le module Achats. 138 DOIT Y ÊTRE INSTALLÉE D'ABORD (142 pose un déclencheur vers la file de 138 et élargit une de ses listes ; garde ci-dessous).
-- Prérequis : 001, 004 (factures), 009 (listes, par où, id figé), 012, 013 (mode d'emploi), 050 (espaces), 054 et 058 (rôles robot_courrier et robot_lecture), 121 (voie d'une personne),
-- 138 (file des contrôles). Aucune ligne existante n'est lue en écriture ni modifiée : une table neuve, deux vues, deux fonctions, une garde, un déclencheur de plus vers la file de 138.
-- Le code marche SANS elle (le serveur dit « pas encore installé ») : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Ce que fait ce fichier :
--   1. `factures_points_acquittes` : un JOURNAL en AJOUT SEUL, une ligne par geste (acquitter, annuler) sur UN point (contrôle) d'UNE facture. Le point est décrit en clair par son
--      CONSTAT (trois champs : l'état d'origine, la phrase mise au propre par le code, l'autre facture d'un doublon). Qui, quand, par où : posés par la base (socle), jamais par l'appelant.
--      La raison (facultative, 100 caractères au plus) est gardée telle quelle dans le journal.
--   2. Deux fonctions, le SEUL chemin d'écriture (rôle porte ; voies de l'écran et des assistants ; n8n et les robots refusés par la fonction ET par la garde ; aucune « security definer ») :
--        factures_acquitter_point(facture, contrôle, état constaté, constat, autre facture, raison) → { id, deja_acquitte }
--        factures_annuler_acquittement(facture, contrôle) → { id } (sert à la petite fenêtre « Annuler » de 8 secondes de l'écran : une ligne « annuler » qui recopie le constat)
--      Refus (errcode P0001, code dans « detail ») : voie_refusee, personne_obligatoire, facture_introuvable, facture_rejetee, controle_invalide, etat_invalide, constat_invalide,
--      raison_trop_longue, raison_invalide, rien_a_annuler ; et, pour une écriture hors des fonctions : acquittement_hors_fonction (la garde), ajout_seul (le socle).
--   3. Deux vues (security_invoker) : v_factures_points_acquittes (les acquittements EN VIGUEUR : pour chaque facture et contrôle, le dernier geste par `rang`, gardé seulement si c'est
--      un « acquitter ») et v_factures_points_acquittes_journal (toutes les lignes, telles quelles : écran Historique, assistant, enquête). Aucun autre calcul en base.
--   4. Le statut des contrôles (138) : chaque geste ajoute une demande « point_acquitte » dans la file (déclencheur « par instruction », comme les tables sources de 138).
--
-- LA RÈGLE « L'ALERTE REVIENT » (décision du propriétaire du 22/12, 2 h 58) : un acquittement vaut pour UN point dans UN état précis : le CONSTAT rangé ici. La base ne calcule aucun
-- contrôle ; le code (js/modules/achatsfactures/controles.js, PR « Acquitter 2 ») compare le constat recalculé à celui de l'acquittement en vigueur : s'il diffère (autre phrase, autre
-- état, autre facture en doublon), le point se RALLUME et demande un NOUVEL acquittement (une ligne de plus ici, rien ne s'efface). Un changement des mots d'un contrôle rallume donc
-- les points acquittés concernés (voulu ; VERSION_REGLE + 1 dans la PR qui change les mots).
-- LA DATE « PASSÉE UNE FOIS AU VERT OU ACQUITTÉE » (décision du 22/12, 2 h 58) : PAS dans ce fichier (un autre brief). Elle ne se range pas ici (ce journal ne sait pas si TOUTE la
-- facture est verte) : elle irait dans une table à part, une ligne par facture, en ajout seul, écrite une seule fois par le serveur qui range le statut des contrôles (138) quand il
-- voit une facture sans point allumé ni contrôle non fait. Ce fichier ne ferme rien pour elle.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 138 (garde ci-dessous). APRÈS UN REJEU DE 138, REJOUER 142 : 138 redéfinit la liste des demandes SANS « point_acquitte » (un acquittement serait alors refusé par la file).
--   (2) Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 142 (ses « revoke » reprennent ce que 007 redonne). Même sans cela, la garde refuse toute écriture
--       directe et tout rôle de robot.
--   (3) Retour arrière : scripts/142-revenir.sql (retire les droits et le déclencheur vers la file ; aucune ligne n'est supprimée). scripts/138-revenir.sql retire aussi ce déclencheur.
--   (4) Le journal automatique du socle (zz_socle_journal) recopie chaque ligne (constat et raison compris) dans journal_modifications, comme toute table source.
--   (5) Le serveur ne distingue pas éditeur et lecteur d'un espace (limite connue) : seul l'écran cachera les gestes à un lecteur (PR « Acquitter 2 »).
-- Rejouable (create … if not exists, create or replace, déclencheurs « drop … if exists » puis création, droits recalculés). Prouvée par le test 142_points_acquittes.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_controles_a_refaire') is null or to_regprocedure('public.factures_controles_apres_ajout()') is null
     or to_regprocedure('public.liste_controles_demandes()') is null then
    raise exception '142 demande la migration 138 : installer 138 d''abord';
  end if;
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures') is null
     or to_regprocedure('public.statut_de_facture(uuid)') is null or to_regprocedure('public.facture_main_voie_permise()') is null
     or to_regprocedure('public.facture_main_appelant_robot()') is null
     or to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null
     or to_regprocedure('public.poser_listes_socle(text)') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null
     or to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.poser_liste_tables_journal()') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.par_ou_courant()') is null
     or to_regprocedure('public.espace_obligatoire()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '142 demande les migrations 001, 004, 009, 012, 013, 050, 121, 138 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table (journal en ajout seul)
create table if not exists public.factures_points_acquittes (
  id uuid primary key default gen_random_uuid(),
  rang bigint generated always as identity,                                             -- ordre SÛR : le dernier geste d'un point = la ligne de rang le plus grand
  facture_id uuid not null,
  controle text not null,                                                               -- liste fermée : les contrôles de « Nos contrôles » (controles.js)
  geste text not null,                                                                  -- liste fermée : acquitter | annuler
  etat_constate text not null,                                                          -- liste fermée : alerte | anomalie | indisponible (document seulement)
  constat text not null,                                                                -- la phrase du point, mise au propre par le code (1 à 700 caractères)
  autre_facture_id uuid,                                                                -- l'autre facture d'un doublon (vide sinon)
  raison text                                                                           -- facultative, 100 caractères au plus, jamais sur un « annuler »
);
select public.poser_socle('factures_points_acquittes');
select public.poser_listes_socle('factures_points_acquittes');
select public.poser_par_ou('factures_points_acquittes');
-- public.factures est une VUE : les clés étrangères visent la table d'identité des factures (même espace).
-- Posées une seule fois (comme 138) : un rejeu ne les revalide pas et ne reprend pas de verrou sur factures_identite.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_points_acquittes'::regclass and conname = 'factures_points_acquittes_facture_fk') then
    alter table public.factures_points_acquittes add constraint factures_points_acquittes_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_points_acquittes'::regclass and conname = 'factures_points_acquittes_autre_fk') then
    alter table public.factures_points_acquittes add constraint factures_points_acquittes_autre_fk foreign key (espace_id, autre_facture_id) references public.factures_identite (espace_id, id);
  end if;
end $$;
create index if not exists factures_points_acquittes_point_idx on public.factures_points_acquittes (espace_id, facture_id, controle, rang desc);

comment on table public.factures_points_acquittes is 'Les acquittements des points des contrôles d''une facture (« Nos contrôles ») : une ligne par geste (acquitter, annuler), ajout seul, gardée pour toujours. Le dernier geste d''un point fait foi ; un acquittement vaut pour le constat rangé (s''il change, le point se rallume). Écrite seulement par factures_acquitter_point et factures_annuler_acquittement.';
comment on column public.factures_points_acquittes.rang is 'Ordre sûr (identité de la base) : le dernier geste d''un point est la ligne de rang le plus grand.';
comment on column public.factures_points_acquittes.controle is 'Le contrôle (liste fermée) : totaux, siret, destinataire, numero_date, doublon, doublon_contenu, iban, lignes, document.';
comment on column public.factures_points_acquittes.geste is 'acquitter (le point est vu, il passe au vert tant que le constat est le même) ou annuler (la fenêtre « Annuler » juste après le geste : le point se rallume).';
comment on column public.factures_points_acquittes.etat_constate is 'L''état du point au moment du geste : alerte (orange), anomalie (rouge) ; indisponible seulement pour « document » (ce n''est pas une facture).';
comment on column public.factures_points_acquittes.constat is 'La phrase du point au moment du geste, mise au propre par le code (espaces ramenés à un seul, sans bord) : 1 à 700 caractères. Sert d''empreinte du point.';
comment on column public.factures_points_acquittes.autre_facture_id is 'L''autre facture désignée par un point « doublon » (même espace), vide sinon. Fait partie du constat.';
comment on column public.factures_points_acquittes.raison is 'Facultative : la raison donnée par la personne, 1 à 100 caractères (espaces ramenés à un seul, sans bord). Jamais sur un « annuler ».';

select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_controle_liste',
  'controle = any (array[''totaux'', ''siret'', ''destinataire'', ''numero_date'', ''doublon'', ''doublon_contenu'', ''iban'', ''lignes'', ''document''])');
select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_geste_liste', 'geste = any (array[''acquitter'', ''annuler''])');
select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_etat_liste',
  'etat_constate = any (array[''alerte'', ''anomalie'', ''indisponible'']) and (etat_constate <> ''indisponible'' or controle = ''document'')');
select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_texte_liste',
  -- Écrite « à plat » (pas de between ni de parenthèses en trop) : 010 repose les contraintes « …_liste » depuis leur texte relu, qui doit redonner la même définition (test 15).
  'char_length(constat) >= 1 and char_length(constat) <= 700 and constat = btrim(constat) and constat !~ ''[[:cntrl:]]'' and strpos(constat, ''  '') = 0 '
  || 'and (raison is null or (geste = ''acquitter'' and char_length(raison) >= 1 and char_length(raison) <= 100 and raison = btrim(raison) and raison !~ ''[[:cntrl:]]'' and strpos(raison, ''  '') = 0)) '
  || 'and (autre_facture_id is null or autre_facture_id <> facture_id)');

-- Ajout seul : aucune modification (le socle refuse déjà toute suppression).
drop trigger if exists factures_points_acquittes_ajout_seul on public.factures_points_acquittes;
create trigger factures_points_acquittes_ajout_seul before update on public.factures_points_acquittes for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. La garde (« ba_ » : lue APRÈS le « par où » posé par le socle)
-- Aucune écriture directe, quel que soit l'appelant (un rôle de robot est refusé même s'il pose la marque lui-même) ; la voie d'une personne (écran, assistants) ; une personne connue.
create or replace function public.factures_points_acquittes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.points_acquittes_fonction', true), '') <> '1' or public.facture_main_appelant_robot() then
    raise exception 'factures_points_acquittes : un point s''acquitte sur la fiche de la facture (ou par l''assistant), jamais par une écriture directe' using errcode = 'P0001', detail = 'acquittement_hors_fonction';
  end if;
  if not public.facture_main_voie_permise() then
    raise exception 'factures_points_acquittes : un point s''acquitte à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'factures_points_acquittes : un point est acquitté par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  return new;
end $$;
drop trigger if exists ba_factures_points_acquittes_garde on public.factures_points_acquittes;
create trigger ba_factures_points_acquittes_garde before insert on public.factures_points_acquittes for each row execute function public.factures_points_acquittes_garde();

-- ------------------------------------------------------------------ 3. Les deux fonctions (droits de l'appelant, jamais « security definer » ; rôle porte seulement)
-- Les contrôles communs aux deux : la voie, la personne, la facture (de cet espace : sécurité par ligne), pas rejetée, un contrôle de la liste. Puis le verrou du point.
create or replace function public.factures_acquitter_point(p_facture_id uuid, p_controle text, p_etat_constate text, p_constat text, p_autre_facture_id uuid default null, p_raison text default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_raison text := nullif(p_raison, '');
  v_dernier public.factures_points_acquittes%rowtype; v_id uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Un point s''acquitte à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Un point est acquitté par une personne connue de cet espace' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if p_controle is null or p_controle <> all (array['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'doublon_contenu', 'iban', 'lignes', 'document']) then
    raise exception 'Ce contrôle n''existe pas' using errcode = 'P0001', detail = 'controle_invalide';
  end if;
  if p_etat_constate is null or p_etat_constate <> all (array['alerte', 'anomalie', 'indisponible'])
     or (p_etat_constate = 'indisponible' and p_controle <> 'document') then
    raise exception 'Seul un point orange ou rouge s''acquitte' using errcode = 'P0001', detail = 'etat_invalide';
  end if;
  -- Le constat arrive MIS AU PROPRE par le code (une seule mise au propre, celle de controles.js) : la base vérifie seulement sa forme.
  if p_constat is null or char_length(p_constat) not between 1 and 700 or p_constat <> btrim(p_constat) or p_constat ~ '[[:cntrl:]]' or strpos(p_constat, '  ') > 0
     or p_autre_facture_id is not distinct from p_facture_id then
    raise exception 'Le constat de ce point est illisible : recharge la page' using errcode = 'P0001', detail = 'constat_invalide';
  end if;
  if v_raison is not null and char_length(v_raison) > 100 then
    raise exception 'La raison fait 100 caractères au plus' using errcode = 'P0001', detail = 'raison_trop_longue';
  end if;
  if v_raison is not null and (v_raison <> btrim(v_raison) or v_raison ~ '[[:cntrl:]]' or strpos(v_raison, '  ') > 0) then
    raise exception 'La raison contient un caractère non permis' using errcode = 'P0001', detail = 'raison_invalide';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if p_autre_facture_id is not null and not exists (select 1 from public.factures_identite i where i.id = p_autre_facture_id) then
    raise exception 'Le constat de ce point est illisible : recharge la page' using errcode = 'P0001', detail = 'constat_invalide';
  end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then
    raise exception 'Une facture rejetée n''a plus de point à acquitter' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  -- Deux gestes en même temps sur le même point passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('points_acquittes|' || public.espace_obligatoire() || '|' || p_facture_id::text || '|' || p_controle, 0));
  select a.* into v_dernier from public.factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = p_controle order by a.rang desc limit 1;
  -- Le même geste deux fois (même constat, même raison) : rien d'écrit.
  if found and v_dernier.geste = 'acquitter' and v_dernier.etat_constate = p_etat_constate and v_dernier.constat = p_constat
     and v_dernier.autre_facture_id is not distinct from p_autre_facture_id and v_dernier.raison is not distinct from v_raison then
    return jsonb_build_object('id', v_dernier.id, 'deja_acquitte', true);
  end if;
  begin
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, autre_facture_id, raison)
    values (p_facture_id, p_controle, 'acquitter', p_etat_constate, p_constat, p_autre_facture_id, v_raison)
    returning id into v_id;
    perform set_config('app.points_acquittes_fonction', '', true);
  exception when others then
    perform set_config('app.points_acquittes_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('id', v_id, 'deja_acquitte', false);
end $$;

-- Annuler : le dernier geste du point doit être un « acquitter » ; une ligne « annuler » qui recopie son constat (l'historique dit QUEL constat est rallumé). Rien ne s'efface.
create or replace function public.factures_annuler_acquittement(p_facture_id uuid, p_controle text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_dernier public.factures_points_acquittes%rowtype; v_id uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Un acquittement s''annule à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Un acquittement est annulé par une personne connue de cet espace' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if p_controle is null or p_controle <> all (array['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'doublon_contenu', 'iban', 'lignes', 'document']) then
    raise exception 'Ce contrôle n''existe pas' using errcode = 'P0001', detail = 'controle_invalide';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then
    raise exception 'Une facture rejetée n''a plus de point à acquitter' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('points_acquittes|' || public.espace_obligatoire() || '|' || p_facture_id::text || '|' || p_controle, 0));
  select a.* into v_dernier from public.factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = p_controle order by a.rang desc limit 1;
  if not found or v_dernier.geste <> 'acquitter' then
    raise exception 'Ce point n''a pas d''acquittement en cours' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
  begin
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, autre_facture_id, raison)
    values (p_facture_id, p_controle, 'annuler', v_dernier.etat_constate, v_dernier.constat, v_dernier.autre_facture_id, null)
    returning id into v_id;
    perform set_config('app.points_acquittes_fonction', '', true);
  exception when others then
    perform set_config('app.points_acquittes_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('id', v_id);
end $$;

-- ------------------------------------------------------------------ 4. Les deux vues (security_invoker ; calcul simple : « le dernier par groupe », un filtre)
create or replace view public.v_factures_points_acquittes with (security_invoker = true) as
select d.espace_id, d.id, d.facture_id, d.controle, d.etat_constate, d.constat, d.autre_facture_id, d.raison, d.cree_le, d.cree_par, d.par_ou, d.rang
  from (select distinct on (a.espace_id, a.facture_id, a.controle) a.*
          from public.factures_points_acquittes a
         order by a.espace_id, a.facture_id, a.controle, a.rang desc) d
 where d.geste = 'acquitter';
comment on view public.v_factures_points_acquittes is 'Les acquittements EN VIGUEUR : pour chaque facture et contrôle, le dernier geste, gardé seulement si c''est un « acquitter ». Le code compare son constat au constat recalculé : différent = le point se rallume.';

create or replace view public.v_factures_points_acquittes_journal with (security_invoker = true) as
select a.espace_id, a.id, a.rang, a.facture_id, a.controle, a.geste, a.etat_constate, a.constat, a.autre_facture_id, a.raison, a.cree_le, a.cree_par, a.par_ou
  from public.factures_points_acquittes a;
comment on view public.v_factures_points_acquittes_journal is 'Tous les gestes sur les points des contrôles (acquitter, annuler), tels quels : qui (cree_par), quand (cree_le), par où (par_ou), quel point (contrôle, état, constat), pourquoi (raison). L''ordre est rang.';

-- ------------------------------------------------------------------ 5. Le statut des contrôles (138) : chaque geste ajoute une demande « point_acquitte » dans la file
-- La liste des demandes de 138, recopiée à l'identique, plus « point_acquitte » (un rejeu de 138 la remet sans : rejouer 142 ensuite, en-tête (1)).
create or replace function public.liste_controles_demandes() returns text[] language sql immutable parallel safe as
  $$ select array['facture', 'scan', 'decision', 'correction', 'lignes_lues', 'lignes_corrigees', 'iban_reconnu', 'fournisseur', 'facture_a_la_main', 'meme_facture',
                  'identite_espace', 'version_regle', 'serveur', 'point_acquitte']::text[] $$;
-- Reposée (relecture Fable du 22/12) : après « 138 rejouée puis 142 » sur une base qui a déjà des demandes « point_acquitte », 138 laisse cette contrainte NON VALIDÉE
-- (sa liste ne connaît pas point_acquitte) ; la reposer ici la revalide avec la liste complète.
select public.poser_contrainte_liste('factures_controles_a_refaire', 'factures_controles_a_refaire_raison_liste', 'raison = any (public.liste_controles_demandes())');
-- Portée « facture » (le serveur en déduit le groupe du fournisseur). Pas de déclencheur de modification : la table ne se modifie pas.
drop trigger if exists zy_controles_ajout on public.factures_points_acquittes;
create trigger zy_controles_ajout after insert on public.factures_points_acquittes referencing new table as nouvelles
  for each statement execute function public.factures_controles_apres_ajout('point_acquitte', 'facture_id');

-- ------------------------------------------------------------------ 6. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_points_acquittes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.factures_points_acquittes to porte;   -- les fonctions (droits de l'appelant) écrivent ; la garde refuse tout le reste ; jamais de modification ni de suppression
revoke all on public.v_factures_points_acquittes, public.v_factures_points_acquittes_journal from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_factures_points_acquittes, public.v_factures_points_acquittes_journal to porte;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('factures_points_acquittes_garde', 'factures_acquitter_point', 'factures_annuler_acquittement') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname <> 'factures_points_acquittes_garde' then
      execute format('grant execute on function %s to porte', f.sig);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_points_acquittes', 'source', null, null, false,
   'Les acquittements des points des contrôles d''une facture (acquitter, annuler) : une ligne par geste, gardée pour toujours ; le dernier geste d''un point fait foi. Écrite seulement par les deux fonctions (écran, assistant).',
   'Ajout seul : plusieurs lignes par point sont normales (acquitter, annuler, acquitter un autre constat) ; la plus récente (rang) fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_id_fige('factures_points_acquittes');
select public.remplir_mode_emploi();
-- Rien de cette table ne se saisit dans un tableau de données : un point s'acquitte sur la fiche de la facture (ou par l'assistant).
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Un point des contrôles s''acquitte sur la fiche de la facture (ou par l''assistant), pas dans un tableau de données.'
 where objet = 'factures_points_acquittes';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'factures_points_acquittes', c, 'saisi', 'non', 'Un acquittement ne se modifie pas : il est gardé tel quel (un nouveau geste s''ajoute).', true
  from unnest(array['facture_id', 'controle', 'geste', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
