-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
-- 130 : les PASSAGES du rattrapage des repères des factures d'achat (PR 12d-1, 19/12/2026 : bouton temporaire « Surligner les anciennes factures », essai sur 10 factures puis la suite, avec l'IA pour les PDF scannés).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 127 (factures_reperes), 004 (factures_identite) et 058 (rôle robot_lecture) et le socle. Elle ne dépend ni de 128 ni de 129.
-- Aucune ligne existante n'est touchée : création d'une table, de trois listes fermées, de fonctions, de lignes de registre et de mode d'emploi.
-- Le code marche SANS elle (l'action d'état répond « non installé », les autres refusent proprement) : pas d'ordre entre l'installation et la mise en ligne du code.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Ce que fait ce fichier : UNE table, `factures_reperes_passages` (une ligne = UNE facture dans UN lot d'essai ou de suite), et DEUX fonctions d'écriture : `factures_passages_noter` (le recensement) et
-- `factures_passages_annuler_essai` (le retour arrière EXACT de l'essai). Elle sert à (a) ne jamais repayer l'IA pour une facture déjà faite, (b) défaire exactement l'essai (les identifiants des repères posés
-- par chaque passage), (c) savoir quand le rattrapage est fini, (d) reprendre un lot interrompu, (e) compter le plafond d'appels du jour et le coût SANS relire `couts_ia` (aucun rôle ne peut la lire).
-- AUCUN texte du PDF, aucun montant de facture, aucun numéro, aucun libellé : seulement des identifiants, des mots d'état, des nombres et le coût de l'appel d'IA.
-- Journal automatique GARDÉ (il recopie aussi `reperes_ids`, jusqu'à 5000 identifiants : à mesurer avec scripts/130-volume.sql).
--
-- QUI ÉCRIT : la table n'a QUE la règle d'espace du socle (les tests 01 et 51 ne tolèrent une seconde règle que sur previsionnel_%). L'écriture est gardée par les DROITS et par un DÉCLENCHEUR
-- (`factures_reperes_passages_garde`) : seule la voie `ecran` du rôle `porte` écrit. `robot_lecture` n'a AUCUN droit sur cette table (sa seule écriture du rattrapage est une ligne `couts_ia`, ailleurs) ;
-- n8n (rôle `robot_reflets`), `indicateurs`, `robot_courrier` : rien. Les assistants, la routine, la copie, les règles et le tri automatique du Courrier (rôle `porte`, autre voie) sont refusés par le déclencheur.
-- PIÈGE DU REJEU : tout rejeu de 007 redonne des droits à `robot_reflets` et à `porte` : APRÈS TOUT REJEU DE 007, REJOUER 127 PUIS 130.
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. Rejouable (create … if not exists, create or replace, règles et déclencheurs « drop … if exists » puis création, droits recalculés).
-- Retour arrière : scripts/130-revenir.sql (joué par le test 130). Mesure de volume : scripts/130-volume.sql (lecture seule).
-- Prouvée par le test 130_factures_reperes_passages.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_reperes') is null or to_regclass('public.factures_identite') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '130 demande les migrations 127 (factures_reperes), 004 (factures_identite) et 058 (rôle robot_lecture)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes fermées
create or replace function public.liste_factures_passages_genres() returns text[] language sql immutable parallel safe as
  $$ select array['pdf_texte', 'facturx', 'pdf_scanne', 'image', 'sans_pdf', 'illisible']::text[] $$;
-- finales : trouves, aucun_cadre, ia_sans_cadre, sans_pdf, illisible, image_non_lue, abandon ; non finales : recense, prevu, en_cours, erreur, plafond, annule.
create or replace function public.liste_factures_passages_issues() returns text[] language sql immutable parallel safe as
  $$ select array['recense', 'prevu', 'en_cours', 'trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon', 'erreur', 'plafond', 'annule']::text[] $$;
create or replace function public.liste_factures_passages_etapes() returns text[] language sql immutable parallel safe as
  $$ select array['essai', 'suite']::text[] $$;

-- ------------------------------------------------------------------ 2. La table
create table if not exists public.factures_reperes_passages (
  id uuid primary key default gen_random_uuid(),
  lot uuid not null,                                                   -- regroupe les lignes d un essai ou d une suite (colonne lot, pas lot_id : la règle 9 du test 01 exige une clé étrangère pour toute colonne *_id et le test 01 ne se modifie pas ; l action du serveur dit bien lot_id)
  etape text not null,                                                 -- essai, suite
  facture_id uuid not null,                                            -- la facture (lien plus bas, avec espace_id)
  genre text not null,                                                 -- recensé par le code : pdf_texte, facturx, pdf_scanne, image, sans_pdf, illisible
  issue text not null default 'recense',                               -- l'état du passage (liste fermée)
  tentatives smallint not null default 0 check (tentatives between 0 and 2),   -- appels payants faits pour ce passage (deux au plus, pour toujours)
  appel_ia boolean not null default false,                             -- un appel payant a été fait
  appel_le timestamptz,                                                -- début de l'appel payant (sert au plafond du jour)
  cout_eur numeric(14,8) check (cout_eur is null or cout_eur >= 0),    -- coût réel de l'appel, copie de la ligne couts_ia (sert au coût du lot et à la moyenne)
  nb_lignes integer check (nb_lignes is null or nb_lignes >= 0),
  nb_reperes integer check (nb_reperes is null or nb_reperes >= 0),
  reperes_ids uuid[] not null default '{}' check (coalesce(cardinality(reperes_ids), 0) <= 5000),   -- les repères posés par CE passage : l'annulation exacte de l'essai
  plan_appels integer check (plan_appels is null or plan_appels >= 0),                 -- plan figé au premier lancement du lot (les mêmes valeurs sur toutes les lignes du lot)
  plan_estimation_centimes integer check (plan_estimation_centimes is null or plan_estimation_centimes >= 0),   -- nul = estimation inconnue
  lot_confirme_le timestamptz,                                         -- quand le plan a été accepté
  traite_le timestamptz,
  annule_le timestamptz,
  constraint factures_reperes_passages_appel_coherent check (appel_ia = (appel_le is not null))
);
select public.poser_socle('factures_reperes_passages', true, true);

-- UNE seule ligne non annulée par lot et par facture (les lignes d'un essai annulé ne gênent pas un nouvel essai : autre lot).
create unique index if not exists factures_reperes_passages_un on public.factures_reperes_passages (espace_id, lot, facture_id) where issue <> 'annule';
create index if not exists factures_reperes_passages_facture on public.factures_reperes_passages (espace_id, facture_id);
create index if not exists factures_reperes_passages_lot on public.factures_reperes_passages (espace_id, lot);
create index if not exists factures_reperes_passages_appel on public.factures_reperes_passages (espace_id, appel_le) where appel_le is not null;

-- Le lien (toujours avec espace_id : un lien ne peut viser une facture d'un autre espace).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_reperes_passages'::regclass and conname = 'factures_reperes_passages_facture_id_fk') then
    alter table public.factures_reperes_passages add constraint factures_reperes_passages_facture_id_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
end $$;

-- ------------------------------------------------------------------ 3. Le déclencheur d'écriture : QUI (voie), puis ce qui ne change jamais, puis les passages d'un état à l'autre
create or replace function public.factures_reperes_passages_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_finales constant text[] := array['trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'];
begin
  if not (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran') then
    raise exception 'Passages du rattrapage des repères : écriture réservée à l''écran' using errcode = 'P0001', detail = 'passages_voie_refusee';
  end if;
  if tg_op = 'INSERT' then
    -- Un passage naît « recensé », sans appel, sans repère, sans plan : tout le reste s'écrit ensuite, par mise à jour.
    if new.issue <> 'recense' or new.tentatives <> 0 or new.appel_ia or new.cout_eur is not null or new.nb_lignes is not null or new.nb_reperes is not null
       or cardinality(new.reperes_ids) <> 0 or new.plan_appels is not null or new.plan_estimation_centimes is not null or new.lot_confirme_le is not null
       or new.traite_le is not null or new.annule_le is not null then
      raise exception 'Un passage naît recensé, sans appel ni repère' using errcode = 'P0001', detail = 'passages_naissance_invalide';
    end if;
    return new;
  end if;
  -- Ce qui ne change jamais : le lot, l'étape, la facture, le genre.
  if new.lot is distinct from old.lot or new.etape is distinct from old.etape or new.facture_id is distinct from old.facture_id or new.genre is distinct from old.genre then
    raise exception 'Un passage ne change ni de lot, ni d''étape, ni de facture, ni de genre' using errcode = 'P0001', detail = 'passages_identite';
  end if;
  -- Un passage annulé ne bouge plus ; seul le coût d'un appel encore en vol (annulation pendant l'appel) peut s'y noter, une fois.
  if old.issue = 'annule' then
    if new.issue <> 'annule' or (to_jsonb(new) - array['cout_eur', 'modifie_le', 'modifie_par']) is distinct from (to_jsonb(old) - array['cout_eur', 'modifie_le', 'modifie_par'])
       or (old.cout_eur is not null and new.cout_eur is distinct from old.cout_eur) then
      raise exception 'Un passage annulé ne change plus' using errcode = 'P0001', detail = 'passages_annule_fige';
    end if;
    return new;
  end if;
  -- Une issue finale ne revient jamais à une non finale : elle ne peut que devenir « annule » (retour arrière de l'essai).
  if old.issue = any (v_finales) and new.issue is distinct from old.issue and new.issue <> 'annule' then
    raise exception 'Une issue finale ne change plus (sauf annulation de l''essai)' using errcode = 'P0001', detail = 'passages_issue_finale';
  end if;
  if old.issue = any (v_finales) and new.issue = old.issue
     and (to_jsonb(new) - array['modifie_le', 'modifie_par']) is distinct from (to_jsonb(old) - array['modifie_le', 'modifie_par']) then
    raise exception 'Une issue finale ne change plus (sauf annulation de l''essai)' using errcode = 'P0001', detail = 'passages_issue_finale';
  end if;
  -- « recensé » : on ne revient jamais à cet état ; « prévu » ne se prend qu'en sortant de « recensé ».
  if new.issue = 'recense' and old.issue <> 'recense' then
    raise exception 'Un passage ne revient pas à « recensé »' using errcode = 'P0001', detail = 'passages_transition';
  end if;
  if new.issue = 'prevu' and old.issue not in ('recense', 'prevu') then
    raise exception 'Un passage ne revient pas à « prévu »' using errcode = 'P0001', detail = 'passages_transition';
  end if;
  -- Les appels payants : jamais effacés, jamais plus d'un par réservation.
  if new.tentatives < old.tentatives or new.tentatives > old.tentatives + 1 or (old.appel_ia and not new.appel_ia) or (old.appel_le is not null and new.appel_le is null) then
    raise exception 'Les appels payants d''un passage ne se retirent pas' using errcode = 'P0001', detail = 'passages_appels';
  end if;
  return new;
end $$;
drop trigger if exists factures_reperes_passages_garde on public.factures_reperes_passages;
create trigger factures_reperes_passages_garde before insert or update on public.factures_reperes_passages for each row execute function public.factures_reperes_passages_garde();

-- ------------------------------------------------------------------ 4. Les deux fonctions d'écriture
-- factures_passages_noter : le RECENSEMENT. p_passages : tableau de { facture_id, genre } (100 au plus) ; chaque facture entre « recensée » dans le lot (un passage déjà là pour ce lot est ignoré). Rend { ok, notes }.
create or replace function public.factures_passages_noter(p_lot uuid, p_etape text, p_passages jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_notes integer := 0; v_p jsonb; v_facture uuid; v_genre text; v_n integer;
begin
  if not (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran') then
    raise exception 'Passages du rattrapage des repères : écriture réservée à l''écran' using errcode = 'P0001', detail = 'passages_voie_refusee';
  end if;
  if p_lot is null or p_etape is null or not (p_etape = any (public.liste_factures_passages_etapes())) then
    raise exception 'Passages invalides' using errcode = 'P0001', detail = 'passages_invalides';
  end if;
  if p_passages is null or jsonb_typeof(p_passages) <> 'array' or jsonb_array_length(p_passages) > 100 then
    raise exception 'Passages invalides' using errcode = 'P0001', detail = 'passages_invalides';
  end if;
  -- Un lot garde la même étape du début à la fin.
  if exists (select 1 from public.factures_reperes_passages where lot = p_lot and etape <> p_etape) then
    raise exception 'Passages invalides' using errcode = 'P0001', detail = 'passages_invalides';
  end if;
  for v_p in select * from jsonb_array_elements(p_passages) loop
    if jsonb_typeof(v_p) <> 'object' or jsonb_typeof(v_p -> 'facture_id') is distinct from 'string' or jsonb_typeof(v_p -> 'genre') is distinct from 'string' then
      raise exception 'Passage invalide' using errcode = 'P0001', detail = 'passages_invalides';
    end if;
    v_genre := v_p ->> 'genre';
    if not (v_genre = any (public.liste_factures_passages_genres())) then
      raise exception 'Genre de passage inconnu' using errcode = 'P0001', detail = 'passages_invalides';
    end if;
    begin
      v_facture := (v_p ->> 'facture_id')::uuid;
    exception when others then
      raise exception 'Passage invalide' using errcode = 'P0001', detail = 'passages_invalides';
    end;
    if not exists (select 1 from public.factures_identite where id = v_facture) then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    insert into public.factures_reperes_passages (lot, etape, facture_id, genre) values (p_lot, p_etape, v_facture, v_genre)
      on conflict (espace_id, lot, facture_id) where issue <> 'annule' do nothing;
    get diagnostics v_n = row_count;
    v_notes := v_notes + v_n;
  end loop;
  return jsonb_build_object('ok', true, 'notes', v_notes);
end $$;

-- factures_passages_annuler_essai : le RETOUR ARRIÈRE de l'essai. Archive (jamais de suppression) SEULEMENT les repères dont l'identifiant est dans `reperes_ids` des passages de CE lot et encore actifs,
-- puis marque les passages « annule » (ils redeviennent rattrapables). Refuse un lot qui n'est pas un essai. Ne touche aucune facture, aucune ligne, aucun repère d'un autre lot ni posé par la lecture. Idempotente.
-- Rend { ok, archives, annules }.
create or replace function public.factures_passages_annuler_essai(p_lot uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_etape text; v_archives integer; v_annules integer;
begin
  if not (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran') then
    raise exception 'Passages du rattrapage des repères : écriture réservée à l''écran' using errcode = 'P0001', detail = 'passages_voie_refusee';
  end if;
  if p_lot is null then
    raise exception 'Lot inconnu' using errcode = 'P0001', detail = 'lot_introuvable';
  end if;
  select etape into v_etape from public.factures_reperes_passages where lot = p_lot limit 1;
  if not found then
    raise exception 'Lot inconnu' using errcode = 'P0001', detail = 'lot_introuvable';
  end if;
  if v_etape <> 'essai' then
    raise exception 'Seul un essai s''annule' using errcode = 'P0001', detail = 'lot_pas_essai';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('factures_reperes_lot:' || p_lot::text, 0));
  -- D'abord les passages (cette mise à jour ATTEND le verrou d'une écriture finale en cours : si elle écrit des repères, ses identifiants sont alors visibles), ensuite seulement les repères.
  update public.factures_reperes_passages set issue = 'annule', annule_le = now() where lot = p_lot and issue <> 'annule';
  get diagnostics v_annules = row_count;
  update public.factures_reperes r set archive_le = now(), archive_par = public.utilisateur_courant()
   where r.archive_le is null and r.id in (select unnest(p.reperes_ids) from public.factures_reperes_passages p where p.lot = p_lot);
  get diagnostics v_archives = row_count;
  return jsonb_build_object('ok', true, 'archives', v_archives, 'annules', v_annules);
end $$;

-- ------------------------------------------------------------------ 5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_reperes_passages', 'source', null, null, false,
   'TEMPORAIRE. Le rattrapage des repères de surlignage des anciennes factures : une ligne par facture et par lot (essai puis suite) : genre du fichier, état, appels à l''IA payés (nombre, date, coût), identifiants des repères posés (pour défaire l''essai exactement). Jamais de texte du PDF ni de montant de facture.',
   'Pas de clé métier verrouillée : une seule ligne non annulée par lot et par facture (index) ; un passage annulé est gardé, jamais supprimé.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;

select public.poser_contrainte_liste('factures_reperes_passages', 'factures_reperes_passages_genre_liste', 'genre = any (public.liste_factures_passages_genres())');
select public.poser_contrainte_liste('factures_reperes_passages', 'factures_reperes_passages_issue_liste', 'issue = any (public.liste_factures_passages_issues())');
select public.poser_contrainte_liste('factures_reperes_passages', 'factures_reperes_passages_etape_liste', 'etape = any (public.liste_factures_passages_etapes())');
select public.poser_listes_socle('factures_reperes_passages');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_reperes_passages');
select public.poser_id_fige('factures_reperes_passages');

-- Le mode d'emploi : une ligne par table et par colonne (règles générales de 013).
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (130-revenir.sql archive ces lignes, il ne les supprime jamais) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'factures_reperes_passages' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'factures_reperes_passages' and archive_le is not null;
-- Un passage ne se modifie jamais en direct : le serveur écrit par les fonctions et par la mise à jour de l'état. Les colonnes d'identité sont fermées.
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Un passage du rattrapage ne change pas de lot, de facture ni de genre : on ne le modifie pas à la main.'
 where objet = 'factures_reperes_passages' and champ in ('lot', 'etape', 'facture_id', 'genre');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Un passage du rattrapage ne s''archive pas : s''il est annulé, son état le dit (annule) et la ligne reste.'
 where objet = 'factures_reperes_passages' and champ in ('archive_le', 'archive_par');
select public.structure_fin();

-- ------------------------------------------------------------------ 6. DROITS
-- Tout est retiré à tout le monde (porte et robot_lecture compris), puis seulement lire, ajouter et mettre à jour (colonnes nommées) à `porte`. Aucun delete, jamais.
-- Rien pour robot_lecture, robot_reflets (n8n), indicateurs, robot_courrier.
revoke all on public.factures_reperes_passages from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.factures_reperes_passages to porte;
grant update (issue, tentatives, appel_ia, appel_le, cout_eur, nb_lignes, nb_reperes, reperes_ids, plan_appels, plan_estimation_centimes, lot_confirme_le, traite_le, annule_le, modifie_le, modifie_par)
  on public.factures_reperes_passages to porte;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_passages_noter', 'factures_passages_annuler_essai', 'factures_reperes_passages_garde',
              'liste_factures_passages_genres', 'liste_factures_passages_issues', 'liste_factures_passages_etapes') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname like 'liste_factures_passages_%' then
      -- appelée par la contrainte à chaque insertion : celui qui écrit doit pouvoir l'exécuter (robot_reflets la reçoit aussi, comme les autres listes)
      execute format('grant execute on function %s to porte, robot_reflets', f.sig);
    elsif f.proname in ('factures_passages_noter', 'factures_passages_annuler_essai') then
      execute format('grant execute on function %s to porte', f.sig);   -- le déclencheur n'a besoin d'aucun droit d'exécution
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
