-- 097 : les NOTES d'un article interne et l'UNITÉ DE RÉFÉRENCE modifiable par une seule fonction (chantier C3, PR C3-1 : la base seulement ; décisions de Jérôme du 15/12/2026).
-- « Notes de l'article interne, crayon ✎, chaque note avec date et auteur » ; « Unité de référence (…) choisie une fois, crayon ✎. Elle ne change JAMAIS l'unité lue sur les factures. »
-- Le cadenas A18 (021, déclencheur ac_unite_figee) est LEVÉ par Jérôme (Q1, 15/12/2026) : l'unité d'un article interne se change, mais seulement par changer_unite_reference.
-- Le pont avec le catalogue de vente du module Devis (016) est GARDÉ (Q2) : un article interne relié à un article de vente refuse le changement d'unité.
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, sur une base à 095 au moins : sauvegarde avant, répétition à blanc, une transaction, accord de Jérôme, chaque espace.
-- Elle dépend de : 001 (socle), 002 (articles_reference, rapprochements), 009 (listes, est_unite_connue, est_personne_valide), 013 (mode d'emploi), 016 (articles_vente_references :
-- lue seulement si elle existe), 021 (le cadenas qu'elle remplace), 050 (espaces) et des rôles robot_courrier (054) et robot_lecture (058). Elle ne demande aucune des migrations 088 à 096.
--
-- Ce que fait ce fichier :
--   1. Une table, notes_articles_reference (nom générique : « article de référence » est le nom de la table des articles internes) : une note = un texte de 1 à 2 000 caractères
--      (retours à la ligne gardés) sur un article interne. Date et auteur = cree_le / cree_par du socle (posés par la base). Une note n'est JAMAIS réécrite : le crayon AJOUTE une note.
--   2. Un cadenas (déclencheur ba_) : aucune écriture directe, quel que soit l'appelant (robots refusés par eux-mêmes) ; insertion seulement par ajouter_note_article_reference ;
--      aucune modification ; aucune suppression (le socle).
--   3. ajouter_note_article_reference(article, texte, qui, qui_id) : le SEUL chemin d'écriture d'une note. Aucune ligne de journal en plus : le journal du socle note l'insertion.
--   4. Le cadenas de l'unité : ac_unite_figee (021) est RETIRÉ, remplacé par ac_unite_par_fonction : un changement de unite_reference n'est permis que par changer_unite_reference
--      (marque de séance app.articles_reference_unite_fonction, robots refusés) ou par une migration du propriétaire (comme 020 : la mise au format de 010). Les autres colonnes
--      d'articles_reference gardent leurs règles (renommer, activer : inchangés).
--   5. changer_unite_reference(id, unite, qui, qui_id) : unité de la liste fermée (sinon unite_inconnue), même unité = rien, article relié à un article de vente actif (016) = refus
--      unite_liee_vente ; sinon l'unité (forme normalisée) est écrite et journalisée (« modification », avant / après). Ne touche à RIEN d'autre : coefficients, articles des
--      fournisseurs (leur unité lue), lignes de facture, suggestions.
--   6. unite_reference_impact(id) : lecture pour la confirmation de l'écran : { articles, suggestions_ia, ventes, decisions, unite_changee_le } ;
--      colonne articles_reference.unite_changee_le (dernier changement d'unité, posée par changer_unite_reference seule).
--   7. Mode d'emploi : la phrase du cadenas de l'unité change (modifiable reste « non » : la colonne ne s'écrit jamais en direct, mais par sa fonction).
--
-- Refus (errcode P0001, code dans « detail », traduits en français par le serveur) : qui_obligatoire, note_vide, note_trop_longue, note_invalide, reference_introuvable,
-- unite_inconnue, unite_liee_vente ; et, pour une écriture hors des fonctions : note_hors_fonction, unite_hors_fonction.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE : son fichier, jamais un rejeu complet (088 est absente de la production).
--   (2) 007 redonne les droits à chaque rejeu : les revoke/grant de 097 les reprennent à chaque passage. APRÈS un rejeu de 007, REJOUER 097.
--   (3) APRÈS un rejeu de 021 seule, REJOUER 097 : 021 recrée ac_unite_figee (créé s'il manque) et remet l'ancienne phrase du mode d'emploi ; sans 097 rejouée, l'unité est de
--       nouveau figée (refus cle_metier_figee, côté sûr) et l'écran dit « pas enregistré ».
--   (4) Le journal automatique du socle recopie chaque note dans journal_modifications (lisible par n8n et porte), comme 091 à 093 (décision prise seul).
--   (5) Fonctions volatiles (défaut) sauf unite_reference_impact (stable, lecture). Aucune fonction « security definer ».
-- Rejouable (create or replace, if not exists, drop trigger if exists avant create). AUCUNE donnée existante modifiée ; le coefficient n'est pas converti ; aucune vue refaite.
-- Retour arrière : scripts/097-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_reference') is null or to_regclass('public.rapprochements_articles') is null
     or to_regclass('public.decisions_hausses') is null
     or to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null
     or to_regprocedure('public.poser_listes_socle(text)') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or to_regprocedure('public.poser_liste_tables_journal()') is null or to_regprocedure('public.est_personne_valide(text)') is null
     or to_regprocedure('public.est_unite_connue(text)') is null or to_regprocedure('public.normaliser_unite(text)') is null
     or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '097 demande les migrations 001, 002, 004, 009, 013, 021, 043, 050 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table des notes
create table if not exists public.notes_articles_reference (
  id uuid primary key default gen_random_uuid(),
  article_reference_id uuid not null,
  texte text not null check (char_length(btrim(texte, E' \t\r\n\u00a0\u202f')) between 1 and 2000)
);
select public.poser_socle('notes_articles_reference');
select public.poser_listes_socle('notes_articles_reference');
select public.poser_par_ou('notes_articles_reference');
-- Clé étrangère vers l'article interne, même espace ; ajoutée seulement si elle manque (comme 016 : pas de « drop » au rejeu, qui verrouillerait articles_reference).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.notes_articles_reference'::regclass and conname = 'notes_articles_reference_article_fk') then
    alter table public.notes_articles_reference add constraint notes_articles_reference_article_fk
      foreign key (espace_id, article_reference_id) references public.articles_reference (espace_id, id);
  end if;
end $$;
create index if not exists notes_articles_reference_article_idx on public.notes_articles_reference (espace_id, article_reference_id, cree_le desc) where archive_le is null;
comment on table public.notes_articles_reference is 'Les notes d''un article interne (article de référence) : ce qui a été fait sur un regroupement (une hypothèse, une dimension à confirmer). Date et auteur : cree_le, cree_par. Écrite seulement par ajouter_note_article_reference ; une note n''est jamais réécrite.';
comment on column public.notes_articles_reference.article_reference_id is 'L''article interne de la note (même espace).';
comment on column public.notes_articles_reference.texte is 'Le texte de la note, 1 à 2 000 caractères, retours à la ligne gardés.';

-- ------------------------------------------------------------------ 2. Le cadenas des notes (comme 093 : seulement par la fonction, robots refusés)
create or replace function public.notes_articles_reference_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.notes_articles_reference_fonction', true), '') = '1' and not v_robot;
begin
  if tg_op = 'UPDATE' then
    raise exception 'notes_articles_reference : une note ne se réécrit jamais (on en ajoute une autre)' using errcode = 'P0001', detail = 'note_hors_fonction';
  end if;
  if not v_fonction then
    raise exception 'notes_articles_reference : une note s''ajoute sur la fiche de l''article interne (jamais par une écriture directe)' using errcode = 'P0001', detail = 'note_hors_fonction';
  end if;
  if new.archive_le is not null then
    raise exception 'notes_articles_reference : une note ne naît pas archivée' using errcode = 'P0001', detail = 'note_hors_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ba_notes_articles_reference_garde on public.notes_articles_reference;
create trigger ba_notes_articles_reference_garde before insert or update on public.notes_articles_reference for each row execute function public.notes_articles_reference_garde();

-- ------------------------------------------------------------------ 3. Ajouter une note (droits de l'appelant ; rôle porte seulement)
create or replace function public.ajouter_note_article_reference(p_article_reference_id uuid, p_texte text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_texte text := btrim(coalesce(p_texte, ''), E' \t\r\n\u00a0\u202f');   -- les bords seulement (même liste que la porte, BLANCS_BORD_NOTE : espaces insécables compris) : les retours à la ligne du milieu sont gardés
  v_id uuid;
begin
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'Une note est écrite par une personne (son adresse e-mail, celle de la requête)' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if char_length(v_texte) = 0 then
    raise exception 'La note est vide' using errcode = 'P0001', detail = 'note_vide';
  end if;
  if char_length(v_texte) > 2000 then
    raise exception 'La note est trop longue (2 000 caractères au plus)' using errcode = 'P0001', detail = 'note_trop_longue';
  end if;
  -- Caractères de contrôle : seuls la tabulation et les retours à la ligne passent.
  if v_texte ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]' then
    raise exception 'La note contient un caractère non permis' using errcode = 'P0001', detail = 'note_invalide';
  end if;
  perform public.espace_obligatoire();
  if not exists (select 1 from public.articles_reference a where a.id = p_article_reference_id) then
    raise exception 'Article de référence introuvable' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  begin
    perform set_config('app.notes_articles_reference_fonction', '1', true);
    insert into public.notes_articles_reference (article_reference_id, texte) values (p_article_reference_id, v_texte) returning id into v_id;
    perform set_config('app.notes_articles_reference_fonction', '', true);
  exception when others then
    perform set_config('app.notes_articles_reference_fonction', '', true);
    raise;
  end;
  return v_id;   -- aucune ligne de journal en plus : le journal du socle a noté l'insertion (texte, auteur, date)
end $$;

-- ------------------------------------------------------------------ 4. Le cadenas de l'unité : seulement par la fonction (remplace ac_unite_figee de 021)
-- La date du dernier changement d'unité, posée par changer_unite_reference seule (null = jamais changée) ; lisible par l'écran (C3-2a : « coefficient d'avant
-- le changement d'unité » sur un lien validé avant cette date). Ajoutée seulement si elle manque ; aucune donnée existante touchée.
alter table public.articles_reference add column if not exists unite_changee_le timestamptz;
create or replace function public.articles_reference_unite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean;
  v_fonction boolean;
begin
  if new.unite_reference is not distinct from old.unite_reference and new.unite_changee_le is not distinct from old.unite_changee_le then
    return new;
  end if;
  -- Une migration jouée par le compte propriétaire peut réécrire (mise au format de 010), comme la garde de 020 ; jamais sous un rôle de requête.
  if coalesce(current_setting('app.utilisateur', true), '') = 'migration'
     and current_user::text not in ('porte', 'robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier') then
    return new;
  end if;
  v_robot := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
             or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                 and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                       and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction := coalesce(current_setting('app.articles_reference_unite_fonction', true), '') = '1' and not v_robot;
  if not v_fonction then
    raise exception 'L''unité de référence se change sur la fiche de l''article interne (jamais par une écriture directe)'
      using errcode = 'P0001', detail = 'unite_hors_fonction', hint = 'articles_reference.unite_reference';
  end if;
  return new;
end $$;
-- Le nouveau cadenas est posé S'IL MANQUE, AVANT de retirer l'ancien (jamais un instant sans cadenas ; aucun drop / create à chaque rejeu).
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction' and not tgisinternal) then
    create trigger ac_unite_par_fonction before update on public.articles_reference for each row execute function public.articles_reference_unite_garde();
  end if;
end $$;
drop trigger if exists ac_unite_figee on public.articles_reference;

-- ------------------------------------------------------------------ 5. Changer l'unité de référence (droits de l'appelant ; rôle porte seulement)
create or replace function public.changer_unite_reference(p_id uuid, p_unite text, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_unite text := public.normaliser_unite(btrim(coalesce(p_unite, '')));
  v_avant text;
  v_ventes bigint := 0;
begin
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'L''unité de référence est changée par une personne (son adresse e-mail, celle de la requête)' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform public.espace_obligatoire();
  select a.unite_reference into v_avant from public.articles_reference a where a.id = p_id for update;
  if not found then
    raise exception 'Article de référence introuvable' using errcode = 'P0001', detail = 'reference_introuvable';
  end if;
  if not public.est_unite_connue(v_unite) then
    raise exception 'Unité inconnue : choisis-la dans la liste' using errcode = 'P0001', detail = 'unite_inconnue';
  end if;
  if public.normaliser_unite(v_avant) = v_unite then
    return;   -- même unité : rien d'écrit, aucun journal
  end if;
  -- Le pont avec le catalogue de vente (016, module Devis) : un lien actif bloque le changement (sa conversion se compte dans l'unité actuelle).
  if to_regclass('public.articles_vente_references') is not null then
    execute 'select count(*) from public.articles_vente_references v where v.article_reference_id = $1 and v.actif and v.archive_le is null' into v_ventes using p_id;
  end if;
  if v_ventes > 0 then
    raise exception 'Cet article interne est relié à un article du Catalogue de vente : retire d''abord le lien dans le module Devis' using errcode = 'P0001', detail = 'unite_liee_vente';
  end if;
  begin
    perform set_config('app.articles_reference_unite_fonction', '1', true);
    update public.articles_reference set unite_reference = v_unite, unite_changee_le = now() where id = p_id;
    perform set_config('app.articles_reference_unite_fonction', '', true);
  exception when others then
    perform set_config('app.articles_reference_unite_fonction', '', true);
    raise;
  end;
  perform public.journaliser_modification('articles_reference', p_id, 'modification', v_qui, p_qui_id,
    jsonb_build_object('unite_reference', v_avant), jsonb_build_object('unite_reference', v_unite));
end $$;

-- ------------------------------------------------------------------ 6. Ce que touche un changement d'unité (lecture, pour la confirmation de l'écran)
-- articles : les liens EN COURS vers cet article interne (validés ou suggérés) ; suggestions_ia : parmi eux, ceux suggérés par l'IA et pas encore validés ;
-- ventes : les liens actifs avec le catalogue de vente (0 si 016 n'est pas installée) ; decisions : voir plus bas ; unite_changee_le : le dernier changement
-- d'unité (null si jamais changée) : l'écran marque « coefficient d'avant le changement d'unité » sur chaque lien validé avant. Un article introuvable rend des zéros.
create or replace function public.unite_reference_impact(p_id uuid)
returns jsonb language plpgsql stable
set search_path = public, pg_temp as $$
declare v_articles bigint; v_suggestions bigint; v_ventes bigint := 0; v_decisions bigint; v_changee timestamptz;
begin
  select count(*), count(*) filter (where r.valide_le is null and r.suggere_par_ia) into v_articles, v_suggestions
    from public.rapprochements_articles r where r.article_reference_id = p_id;
  if to_regclass('public.articles_vente_references') is not null then
    execute 'select count(*) from public.articles_vente_references v where v.article_reference_id = $1 and v.actif and v.archive_le is null' into v_ventes using p_id;
  end if;
  -- decisions : les décisions de hausse EN COURS (non archivées ; une négociation en cours en est une) prises avec un coefficient de cet article interne :
  -- leur prix décidé est figé dans l'unité d'avant.
  select count(*) into v_decisions from public.decisions_hausses d
   where d.article_reference_id = p_id and d.archive_le is null and d.coefficient_decision is not null;
  select a.unite_changee_le into v_changee from public.articles_reference a where a.id = p_id;
  return jsonb_build_object('articles', v_articles, 'suggestions_ia', v_suggestions, 'ventes', v_ventes, 'decisions', v_decisions, 'unite_changee_le', v_changee);
end $$;

-- ------------------------------------------------------------------ 7. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.notes_articles_reference from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.notes_articles_reference to porte;   -- la fonction écrit avec les droits de l'appelant ; le cadenas refuse le reste ; jamais d'update ni de delete
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('notes_articles_reference_garde', 'articles_reference_unite_garde', 'ajouter_note_article_reference', 'changer_unite_reference', 'unite_reference_impact') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
grant execute on function public.ajouter_note_article_reference(uuid, text, text, uuid) to porte;
grant execute on function public.changer_unite_reference(uuid, text, text, uuid) to porte;
grant execute on function public.unite_reference_impact(uuid) to porte;

-- ------------------------------------------------------------------ 8. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('notes_articles_reference', 'source', null, null, false,
   'Les notes d''un article interne : ce qui a été fait sur un regroupement. Une ligne par note ; une note n''est jamais réécrite ; écrite seulement par ajouter_note_article_reference.',
   'Plusieurs notes par article interne sont normales : aucune clé métier, l''identifiant suffit.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_id_fige('notes_articles_reference');
select public.remplir_mode_emploi();
-- Une note s'ajoute sur la fiche de l'article interne, pas dans un tableau de données.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Une note s''ajoute sur la fiche de l''article interne (crayon), pas dans un tableau de données.'
 where objet = 'notes_articles_reference';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'notes_articles_reference', c, 'saisi', 'non', 'Une note ne se réécrit jamais : on en ajoute une autre sur la fiche de l''article interne.', true
  from unnest(array['article_reference_id', 'texte', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
-- L'unité de référence : toujours « non » en écriture directe ; la phrase dit où la changer (021 disait « se choisit à la création »).
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('articles_reference', 'unite_reference', 'saisi', 'non', 'L''unité de référence se change sur la fiche de l''article interne (crayon), par la personne.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('articles_reference', 'unite_changee_le', 'calcule', 'non', 'La date du dernier changement d''unité est posée par la base quand l''unité est changée sur la fiche.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
