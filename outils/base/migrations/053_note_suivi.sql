-- 053 : « NOTE DE SUIVI » sur une négociation en cours (décision du propriétaire du 03/12/2026 : « Je veux enregistrer que j'ai envoyé l'email. Je n'ai pas encore obtenu leur
-- réponse. » ; l'outil avertit, il ne bloque pas). PR A : la BASE seulement ; la porte, l'assistant puis les écrans suivent (PR A et PR B).
-- PLAN : pas encore appliquée. À installer APRÈS 052 (elle lit decisions_hausses et resultats_decisions ; refus sinon), et APRÈS la mise en ligne des écrans qui s'en servent.
-- ATTENTION : après un rejeu de 043 ou de 052 seule, rejouer 053 (elles refont la garde de decisions_hausses sans la branche de la note de suivi).
--
-- LA RÈGLE : sur une ligne « à négocier » ou « en discussion » (une décision « a_negocier » non archivée, SANS résultat en cours), on peut écrire une NOTE seule : « 3 déc. e-mail
-- envoyé ». Elle ne change PAS l'état de la ligne (seul « C'est fait, je l'ai contacté » la passe « en discussion ») et ne compte pas comme un contact (le drapeau « en retard » ne bouge pas).
-- La note se remplace par une autre (jamais d'effacement) ; l'ancienne reste dans journal_modifications. Quand un résultat est noté, la note du résultat prend le relais :
-- une note de suivi n'est plus écrite (refus « resultat_deja_note ») et l'écran ne la montre plus à part.
--
-- Ce que fait ce fichier :
--   1. Refus si 052 manque ; verrous d'abord (journal en premier ; decisions_hausses seulement à la 1re application).
--   2. Quatre colonnes NOUVELLES et FACULTATIVES sur decisions_hausses (rien n'est réécrit) : note_suivi, note_suivi_le, note_suivi_par, note_suivi_par_id ; une contrainte
--      « note non vide et 20 000 caractères au plus » et la liste « une personne valide » pour note_suivi_par (règle 14).
--   3. decisions_hausses_garde refaite (texte de 052 mot pour mot + UNE branche, après celle du contact) : la note et la personne se remplissent, pour la ligne nommée par le
--      réglage local app.suivi_hausse, tout le reste égal. La porte reçoit UPDATE sur ces quatre colonnes seulement.
--   4. noter_suivi_decision(décision, note, qui, qui_id) : la seule façon d'écrire la note (par la porte, jamais n8n). Rejouable (même note = rien d'écrit).
--   5. v_discussions_suivi : une VUE NOUVELLE, petite (décision, article, facture d'origine, note, date, personne). On n'ajoute AUCUNE colonne à v_discussions : tester.js rejoue
--      toutes les migrations deux fois, et au 2e passage 052 referait v_discussions avec moins de colonnes (PostgreSQL refuse de retirer des colonnes à une vue).
--   6. droits, mode d'emploi (un cas par colonne nouvelle), puis la copie dans chaque espace (preparer_espaces, 050).
-- AUCUNE ligne existante n'est réécrite. 043, 048, 051 et 052 ne sont PAS modifiées : tout passe ici.
-- Pas de calcul compliqué : une colonne de texte, un verrou, une vue qui filtre.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 052. Rejouable.
-- Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application, decisions_hausses en AccessExclusive (les colonnes). Si n8n écrit à cet
-- instant, 053 attend 5 s puis s'annule sans rien appliquer : on relance.
-- Prouvée par le test 54_note_suivi.sql (et tester-porte.mjs).
-- Retour arrière : scripts/053-revenir.sql (remet la garde de 052 à l'identique ; retire la vue et la fonction nouvelles et le droit d'écriture de la porte ; garde les colonnes et
-- toutes les lignes). ORDRE : 053-revenir d'abord, puis 052-revenir (qui refuse tant que 053 est là).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is null or to_regclass('public.v_discussions') is null then
    raise exception '053 demande la migration 052 (noter_contact_decision, v_discussions)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.decisions_hausses'::regclass and a.attname = 'note_suivi' and not a.attisdropped) then
    lock table public.decisions_hausses in access exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les colonnes nouvelles (toutes facultatives)
alter table public.decisions_hausses
  add column if not exists note_suivi text,
  add column if not exists note_suivi_le timestamptz,
  add column if not exists note_suivi_par text,
  add column if not exists note_suivi_par_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_note_suivi_pleine') then
    alter table public.decisions_hausses add constraint decisions_hausses_note_suivi_pleine
      check (note_suivi is null or (char_length(btrim(note_suivi)) > 0 and char_length(note_suivi) <= 20000));
  end if;
end $$;
-- La personne qui a écrit la note : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('decisions_hausses', 'decisions_hausses_note_suivi_par_liste', 'note_suivi_par is null or public.est_personne_valide(note_suivi_par)');

-- ------------------------------------------------------------------ 2. La garde de decisions_hausses : texte de 052 + UNE branche (la note de suivi)
create or replace function public.decisions_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
        v_contact text[] := array['contacte_le', 'contacte_par', 'contacte_par_id'];
        v_suivi text[] := array['note_suivi', 'note_suivi_le', 'note_suivi_par', 'note_suivi_par_id'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.hausse_par_fonction', true), '') <> 'oui' then
      raise exception 'Une décision sur une hausse se prend seulement avec les boutons de la carte (Prix et hausses)'
        using errcode = 'P0001', detail = 'decision_par_bouton';
    end if;
    new.decide_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  -- 052 : « C'est fait, je l'ai contacté » : la date et la personne passent de vide à rempli, sur une ligne non archivée, pour la ligne nommée par
  -- app.contact_hausse (posé par noter_contact_decision), tout le reste égal.
  if old.archive_le is null and new.archive_le is null
     and old.contacte_le is null and new.contacte_le is not null and new.contacte_par is not null
     and coalesce(current_setting('app.contact_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres - v_contact) = (to_jsonb(old) - v_geres - v_contact) then
    new.contacte_le := now();   -- comme decide_le à l'insertion : la date du contact est celle de la base
    return new;
  end if;
  -- 053 : la note de suivi (sans résultat) : sur une ligne non archivée, pour la ligne nommée par app.suivi_hausse (posé par noter_suivi_decision), la note et la
  -- personne sont remplies (la note peut être réécrite : la nouvelle remplace l'ancienne, qui reste dans le journal), tout le reste égal.
  if old.archive_le is null and new.archive_le is null
     and new.note_suivi is not null and new.note_suivi_par is not null
     and coalesce(current_setting('app.suivi_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres - v_suivi) = (to_jsonb(old) - v_geres - v_suivi) then
    new.note_suivi_le := now();   -- la date de la note est celle de la base
    return new;
  end if;
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;
-- La porte peut seulement écrire la note de suivi (la garde ne l'accepte que par noter_suivi_decision).
grant update (note_suivi, note_suivi_le, note_suivi_par, note_suivi_par_id) on public.decisions_hausses to porte;

-- ------------------------------------------------------------------ 3. Écrire la note de suivi
-- Refus (P0001, detail), dans l'ordre : qui_obligatoire ; note_vide (vide après avoir retiré les espaces, tabulations et retours à la ligne) ; note_trop_longue (plus de 20 000 caractères) ; (verrou, le même que noter_resultat_decision
-- et noter_contact_decision) ; decision_introuvable ; decision_changee (décision archivée : remplacée) ; pas_a_negocier ; resultat_deja_note (un résultat est déjà noté :
-- la note se met dans le résultat). Même note que celle déjà écrite : son identifiant, rien d'écrit (double clic). Sinon la nouvelle remplace l'ancienne ; le journal garde
-- la ligne d'AVANT (donc l'ancienne note) et la longueur de la nouvelle. L'état de la ligne ne change pas.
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
  return v_d.id;
end $$;

-- ------------------------------------------------------------------ 4. La lecture : une petite vue NOUVELLE (aucune colonne de plus à v_discussions)
-- Une ligne par décision « a_negocier » qui porte une note de suivi (en cours ou archivée : l'écran ne la montre que sur une ligne sans résultat). Elle lit SEULEMENT decisions_hausses.
create or replace view public.v_discussions_suivi with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, d.facture_origine_id, d.note_suivi, d.note_suivi_le, d.note_suivi_par
  from public.decisions_hausses d
 where d.decision = 'a_negocier' and d.note_suivi is not null;

-- ------------------------------------------------------------------ 5. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- La vue : les trois rôles lisent, jamais public.
revoke all on public.v_discussions_suivi from public, porte, robot_reflets, indicateurs;
grant select on public.v_discussions_suivi to porte, robot_reflets, indicateurs;
do $$ begin
  execute 'revoke all on function public.decisions_hausses_garde() from public';
  execute 'grant execute on function public.decisions_hausses_garde() to porte, robot_reflets, indicateurs';
  -- Le geste d'une personne : par la porte SEULEMENT (modèle 043, 048, 051 et 052), jamais n8n.
  execute 'revoke all on function public.noter_suivi_decision(uuid, text, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.noter_suivi_decision(uuid, text, text, uuid) to porte';
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 6. Le mode d'emploi (un cas pour CHAQUE colonne nouvelle : le test 14 échoue sinon)
select public.remplir_mode_emploi();

create or replace function pg_temp.cas_053(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Chaque colonne nouvelle : « non » (la note de suivi s'écrit avec le bouton « Noter le résultat »).
select pg_temp.cas_053('decisions_hausses', c, 'saisi', 'non',
         'La note de suivi s''écrit avec le bouton « Noter le résultat » (Négociations ou une facture).')
  from unnest(array['note_suivi', 'note_suivi_le', 'note_suivi_par', 'note_suivi_par_id']) c;

select public.structure_fin();
-- 050 : chaque espace connu reçoit sa copie du registre et du mode d'emploi.
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
