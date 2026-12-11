-- 063 : le JOURNAL DES NÉGOCIATIONS, en ajout seul (décisions de Jérôme du 06/12/2026 : « une ligne d'historique à chaque contact », « les notes s'accumulent »).
-- Installée sur la base de test et la base réelle de l'espace pilote le 07/12/2026. Ordre : base d'essai d'abord (répétition à blanc, une transaction, sauvegarde avant), puis la vraie base
-- avec l'accord de Jérôme. L'écran marche AVANT l'installation (la fiche se dessine comme avant). Le numéro 061 est réservé à « Tous les articles ».
-- ATTENTION : NE JAMAIS rejouer 052 ou 053 SEULE après 063 : elles remettent les portes SANS le journal. Tout rejeu va jusqu'à la dernière migration (063 les refait).
--
-- Ce que fait ce fichier :
--   1. Refus si 052 ou 053 manque ; verrous d'abord (journal en premier).
--   2. La table journal_negociation : une ligne par contact, par note de suivi, par résultat. AJOUT SEUL : la porte reçoit select et insert seulement ; une garde refuse
--      tout UPDATE et tout DELETE, et n'accepte un INSERT que sous le réglage local posé par les trois portes (ou, pour la reprise de 064, par le compte propriétaire).
--      ecrit_le est posée par la base, par_ou par le socle. Rien du résultat n'est recopié : il se lit sur resultats_decisions.
--   3. Les TROIS portes existantes (mêmes signatures, aucune nouvelle) écrivent la ligne dans la même transaction : noter_contact_decision (texte de 052 : au premier contact
--      ET à chaque relance ; même décision, même personne, même jour de Paris : rien ; résultat déjà noté : rien), noter_suivi_decision (texte de 053 : même note : rien),
--      noter_resultat_decision (texte de 052 : double clic : rien).
--   4. La vue v_journal_negociation (security_invoker, dernier en haut) : le journal et, pour un résultat, le prix convenu. Aucun calcul.
--   5. Registre, droits, mode d'emploi, puis la copie dans chaque espace (preparer_espaces, 050).
-- AUCUNE ligne existante n'est réécrite (la reprise de l'existant est dans 064). Aucune règle d'état ne change.
-- Rejouable. Retour arrière : scripts/063-revenir.sql. Prouvée par le test 65_journal_negociation.sql (et tester-porte.mjs).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is null or to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is null
     or to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is null then
    raise exception '063 demande les migrations 052 et 053 (noter_contact_decision, noter_suivi_decision, noter_resultat_decision)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.journal_negociation') is null then
    lock table public.decisions_hausses, public.resultats_decisions, public.articles_fournisseur in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.journal_negociation (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null,
  article_fournisseur_id uuid not null,
  resultat_id uuid,
  ecrit_le timestamptz not null default now(),
  type text not null,
  auteur text not null,
  auteur_id uuid,
  texte text,
  reprise boolean not null default false,
  -- Un résultat a son identifiant, lui seul ; un contact n'a pas de texte ; une note de suivi en a un.
  constraint journal_negociation_resultat_coherent check ((type = 'resultat') = (resultat_id is not null)),
  constraint journal_negociation_texte_coherent check ((type <> 'contact' or texte is null) and (type <> 'suivi' or texte is not null)),
  constraint journal_negociation_texte_plein check (texte is null or char_length(btrim(texte)) > 0)
);
select public.poser_socle('journal_negociation');
select public.poser_par_ou('journal_negociation');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.journal_negociation'::regclass and conname = 'journal_negociation_decision_fk') then
    alter table public.journal_negociation add constraint journal_negociation_decision_fk
      foreign key (espace_id, decision_id) references public.decisions_hausses (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.journal_negociation'::regclass and conname = 'journal_negociation_article_fk') then
    alter table public.journal_negociation add constraint journal_negociation_article_fk
      foreign key (espace_id, article_fournisseur_id) references public.articles_fournisseur (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.journal_negociation'::regclass and conname = 'journal_negociation_resultat_fk') then
    alter table public.journal_negociation add constraint journal_negociation_resultat_fk
      foreign key (espace_id, resultat_id) references public.resultats_decisions (espace_id, id);
  end if;
end $$;
-- La reprise (064) rejouée ne double rien ; l'historique d'un article se lit vite.
create unique index if not exists journal_negociation_reprise_unique on public.journal_negociation (espace_id, type, (coalesce(resultat_id, decision_id)), ecrit_le) where reprise;
create index if not exists journal_negociation_article on public.journal_negociation (espace_id, article_fournisseur_id, ecrit_le desc);
create index if not exists journal_negociation_decision on public.journal_negociation (espace_id, decision_id, type);

-- La garde : AJOUT SEUL. Nom « ac_ » : après les déclencheurs « aa_ » et « ab_ » du socle (identifiant figé).
create or replace function public.journal_negociation_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    -- La reprise (064) : réservée au compte propriétaire de la table ; la date et l'auteur d'origine sont gardés.
    if coalesce(current_setting('app.journal_negociation_reprise', true), '') = 'oui'
       and current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = tg_relid) then
      new.reprise := true;
      return new;
    end if;
    if coalesce(current_setting('app.journal_negociation_par_fonction', true), '') <> 'oui' then
      raise exception 'Le journal des négociations s''écrit tout seul avec les boutons (contact, note de suivi, résultat)'
        using errcode = 'P0001', detail = 'journal_negociation_par_bouton';
    end if;
    new.ecrit_le := now();
    new.reprise := false;
    return new;
  end if;
  raise exception 'Le journal des négociations ne se modifie pas et ne s''efface pas'
    using errcode = 'P0001', detail = 'journal_negociation_fige';
end $$;
drop trigger if exists ac_journal_negociation_garde on public.journal_negociation;
create trigger ac_journal_negociation_garde before insert or update or delete on public.journal_negociation
  for each row execute function public.journal_negociation_garde();

-- ------------------------------------------------------------------ 2. « C'est fait, je l'ai contacté » : texte de 052 + la relance et la ligne du journal
create or replace function public.noter_contact_decision(p_decision_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact avec le fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for update;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null) then
    return v_d.id;   -- résultat déjà noté : rien d'écrit
  end if;
  if v_d.contacte_le is null then
    perform set_config('app.contact_hausse', v_d.id::text, true);
    update public.decisions_hausses set contacte_le = now(), contacte_par = btrim(p_qui), contacte_par_id = p_qui_id where id = v_d.id;
    perform set_config('app.contact_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'fournisseur contacté'));
  -- 063 : une RELANCE. Même décision, même personne, même jour (Paris) : rien d'écrit (double clic). La date du premier contact reste.
  elsif (lower(v_d.contacte_par) = lower(btrim(p_qui)) and (v_d.contacte_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date)
     or exists (select 1 from public.journal_negociation j where j.decision_id = v_d.id and j.type = 'contact' and lower(j.auteur) = lower(btrim(p_qui))
                   and (j.ecrit_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date) then
    return v_d.id;
  end if;
  -- 063 : la ligne du journal, dans la même transaction.
  perform set_config('app.journal_negociation_par_fonction', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id)
  values (v_d.id, v_d.article_fournisseur_id, 'contact', btrim(p_qui), p_qui_id);
  perform set_config('app.journal_negociation_par_fonction', '', true);
  return v_d.id;
end $$;

-- ------------------------------------------------------------------ 3. La note de suivi : texte de 053 + la ligne du journal
create or replace function public.noter_suivi_decision(p_decision_id uuid, p_note text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_note text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Note de suivi : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  v_note := btrim(coalesce(p_note, ''), E' \t\r\n');   -- espaces, tabulations et retours à la ligne autour de la note : jamais gardés
  if char_length(v_note) = 0 then
    raise exception 'Note de suivi : écris une note' using errcode = 'P0001', detail = 'note_vide';
  end if;
  if char_length(v_note) > 20000 then
    raise exception 'Note de suivi : 20 000 caractères au plus' using errcode = 'P0001', detail = 'note_trop_longue';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for update;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null) then
    raise exception 'Un résultat a déjà été noté sur cette ligne' using errcode = 'P0001', detail = 'resultat_deja_note';
  end if;
  if v_d.note_suivi is not distinct from v_note then
    return v_d.id;   -- même note (double clic) : rien d'écrit
  end if;
  perform set_config('app.suivi_hausse', v_d.id::text, true);
  update public.decisions_hausses set note_suivi = v_note, note_suivi_le = now(), note_suivi_par = btrim(p_qui), note_suivi_par_id = p_qui_id where id = v_d.id;
  perform set_config('app.suivi_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'note de suivi', 'note_longueur', char_length(v_note)));
  -- 063 : la ligne du journal (les notes s'accumulent là ; note_suivi garde la dernière).
  perform set_config('app.journal_negociation_par_fonction', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id, texte)
  values (v_d.id, v_d.article_fournisseur_id, 'suivi', btrim(p_qui), p_qui_id, v_note);
  perform set_config('app.journal_negociation_par_fonction', '', true);
  return v_d.id;
end $$;

-- ------------------------------------------------------------------ 4. Noter un résultat : texte de 052 + la ligne du journal
create or replace function public.noter_resultat_decision(p_decision_id uuid, p_resultat text, p_prix_obtenu numeric, p_date_fin date, p_note text,
                                                          p_qui text, p_qui_id uuid default null, p_somme_remboursee numeric default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_r public.resultats_decisions%rowtype; v_trouve boolean; v_id uuid; v_note text;
  v_prix_moyen numeric; v_mois numeric; v_somme numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Résultat d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_resultat is null or not (p_resultat = any (public.liste_resultats_decision())) then
    raise exception 'Résultat inconnu (Accord obtenu, ou Le fournisseur refuse)' using errcode = 'P0001', detail = 'resultat_inconnu';
  end if;
  -- Deux résultats de la même décision passent l'un après l'autre (le même verrou que noter_contact_decision).
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  -- « for key share » : pendant qu'on note, la décision ne peut pas être supprimée ni sa clé changée (son archivage, lui, passe : il est vu juste après).
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for key share;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if p_somme_remboursee is not null and p_somme_remboursee < 0 then
    raise exception 'La somme remboursée ne peut pas être négative' using errcode = 'P0001', detail = 'somme_negative';
  end if;
  v_somme := nullif(round(p_somme_remboursee, 2), 0);
  if p_resultat = 'obtenu' then
    if p_prix_obtenu is null or p_prix_obtenu <= 0 then
      raise exception 'Le prix convenu est obligatoire (le prix de référence si rien ne change)' using errcode = 'P0001', detail = 'prix_manquant';
    end if;
  elsif p_prix_obtenu is not null or p_date_fin is not null or v_somme is not null then
    raise exception 'Le fournisseur refuse : ni prix convenu, ni date de fin, ni somme remboursée' using errcode = 'P0001', detail = 'prix_inutile';
  end if;
  v_note := case when char_length(btrim(coalesce(p_note, ''))) = 0 then null else p_note end;
  select r.* into v_r from public.resultats_decisions r where r.decision_id = p_decision_id and r.archive_le is null for update;
  v_trouve := found;
  if v_trouve and v_r.resultat = p_resultat and round(v_r.prix_obtenu, 4) is not distinct from round(p_prix_obtenu, 4)
     and v_r.date_fin is not distinct from p_date_fin and v_r.note is not distinct from v_note
     and round(v_r.somme_remboursee, 2) is not distinct from v_somme then
    return v_r.id;   -- double clic : rien d'écrit
  end if;
  -- Le prix moyen et les mois couverts du jour (copiés, jamais recalculés ensuite).
  select round(c.montant_periode / nullif(c.quantite_periode, 0), 4) into v_prix_moyen
    from public.v_hausses_cartes c where c.article_fournisseur_id = v_d.article_fournisseur_id;
  select max(s.mois_couverts) into v_mois from public.v_hausses_calcul_surcout s;
  if v_trouve then
    perform set_config('app.archivage_resultat', v_r.id::text, true);
    update public.resultats_decisions set archive_le = now() where id = v_r.id;
    perform set_config('app.archivage_resultat', '', true);
    perform public.journaliser_modification('resultats_decisions', v_r.id, 'archiver', p_qui, p_qui_id,
      (to_jsonb(v_r) - 'note') || jsonb_build_object('note_longueur', char_length(coalesce(v_r.note, ''))),
      jsonb_build_object('raison', 'nouveau résultat'));
  end if;
  perform set_config('app.resultat_par_fonction', 'oui', true);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, date_fin, note, somme_remboursee, prix_avant, date_avant, prix_moyen_avant,
                                          mois_couverts_avant, saisi_par, saisi_par_id, remplace_id)
  values (p_decision_id, p_resultat, p_prix_obtenu, p_date_fin, v_note, v_somme, v_d.prix_decision, v_d.date_vue, nullif(v_prix_moyen, 0), v_mois,
          btrim(p_qui), p_qui_id, case when v_trouve then v_r.id end)
  returning id into v_id;
  perform set_config('app.resultat_par_fonction', '', true);
  perform public.journaliser_modification('resultats_decisions', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('decision_id', p_decision_id, 'resultat', p_resultat, 'prix_obtenu', p_prix_obtenu, 'date_fin', p_date_fin, 'somme_remboursee', v_somme,
                       'prix_avant', v_d.prix_decision, 'prix_moyen_avant', nullif(v_prix_moyen, 0), 'note_longueur', char_length(coalesce(v_note, '')),
                       'remplace_id', case when v_trouve then v_r.id end));
  -- 063 : la ligne du journal (le prix convenu se lit sur le résultat : rien n'est recopié ici).
  perform set_config('app.journal_negociation_par_fonction', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, resultat_id, type, auteur, auteur_id, texte)
  values (p_decision_id, v_d.article_fournisseur_id, v_id, 'resultat', btrim(p_qui), p_qui_id, v_note);
  perform set_config('app.journal_negociation_par_fonction', '', true);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 5. La lecture (dernier en haut). Une ligne par événement ; pour un résultat, ses chiffres lus sur resultats_decisions.
-- RÈGLE DE REJEU (079, 11/12/2026) : 079 ÉLARGIT cette vue (colonnes en plus à la fin). Rejouer 063 après elle ne doit pas la ramener en arrière (« create or replace view »
-- refuse de retirer des colonnes) : elle n'est donc créée ici QUE si elle n'existe pas encore avec la colonne appel_id de 079.
do $vue$ begin
  if not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.v_journal_negociation') and a.attname = 'appel_id' and not a.attisdropped) then
    execute $v$
create or replace view public.v_journal_negociation with (security_invoker = true) as
select j.id, j.decision_id, j.article_fournisseur_id, j.type, j.ecrit_le, j.auteur, j.texte, j.reprise, j.par_ou, j.resultat_id,
       r.resultat, r.prix_obtenu, r.somme_remboursee, r.date_fin
  from public.journal_negociation j
  left join public.resultats_decisions r on r.id = j.resultat_id
 order by j.ecrit_le desc, j.id desc;
    $v$;
  end if;
end $vue$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 6. Registre et listes (comme 048)
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('journal_negociation', 'source', null, null, false,
   'L''histoire des négociations : une ligne par contact avec le fournisseur, par note de suivi et par résultat. En ajout seul : rien ne se modifie ni ne s''efface.',
   'Un journal : chaque ligne est un événement daté, jamais mis à jour.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('journal_negociation');
select public.poser_contrainte_liste('journal_negociation', 'journal_negociation_type_liste', 'type = any (array[''contact'', ''suivi'', ''resultat''])');
-- La personne qui a fait le geste : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('journal_negociation', 'journal_negociation_auteur_liste', 'public.est_personne_valide(auteur)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('journal_negociation');

-- ------------------------------------------------------------------ 7. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- porte : lit et ajoute, rien d'autre. robot_reflets (n8n) et indicateurs : lisent seulement.
revoke all on public.journal_negociation from public, porte, robot_reflets, indicateurs;
grant select, insert on public.journal_negociation to porte;
grant select on public.journal_negociation to robot_reflets, indicateurs;
revoke all on public.v_journal_negociation from public, porte, robot_reflets, indicateurs;
grant select on public.v_journal_negociation to porte, robot_reflets, indicateurs;
do $$
declare f text;
begin
  execute 'revoke all on function public.journal_negociation_garde() from public';
  execute 'grant execute on function public.journal_negociation_garde() to porte, robot_reflets, indicateurs';
  -- Les gestes d'une personne : par la porte SEULEMENT (modèle 052 et 053), jamais n8n.
  foreach f in array array['noter_contact_decision(uuid, text, uuid)', 'noter_suivi_decision(uuid, text, text, uuid)',
                           'noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Le mode d'emploi (un cas pour CHAQUE colonne : le test 14 échoue sinon)
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le journal des négociations s''écrit tout seul avec les boutons (contact, note de suivi, résultat).'
 where objet = 'journal_negociation';

create or replace function pg_temp.cas_063(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_063('journal_negociation', c, 'saisi', 'non', 'Le journal des négociations ne se modifie pas : il garde l''histoire telle qu''elle s''est passée.')
  from unnest(array['decision_id', 'article_fournisseur_id', 'resultat_id', 'ecrit_le', 'type', 'auteur', 'auteur_id', 'texte', 'reprise', 'archive_le']) c;

select public.structure_fin();
-- 050 : chaque espace connu reçoit sa copie du registre et du mode d'emploi.
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
