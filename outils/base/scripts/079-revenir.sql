-- 079 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord du
-- propriétaire et une sauvegarde avant. Prouvé par le test 79.
--   1. la garde du journal et noter_contact_decision reprennent le texte de 063, mot pour mot ; decisions_hausses_garde celui de 053, mot pour mot ;
--   2. les trois fonctions nouvelles (noter_appel_fournisseur, noter_contacts_groupes, annuler_contacts_groupes) sont retirées ;
--   3. la vue v_journal_negociation reprend les colonnes de 063 (retirer des colonnes demande de la refaire : drop puis create, droits redits comme 063).
-- GARDÉ exprès : les colonnes appel_id et annule_id, leurs contraintes et index, la liste des types (avec contact_annule) et TOUTES les lignes du journal.
-- Après ce retour arrière, un contact annulé compte de nouveau pour le « même jour, même personne » de noter_contact_decision. Pour réinstaller : migrations/079_appel_negociation.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- ------------------------------------------------------------------ 1. Les textes d'avant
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

-- ------------------------------------------------------------------ 2. Les fonctions nouvelles
drop function if exists public.noter_appel_fournisseur(uuid, text, jsonb, text, uuid);
drop function if exists public.noter_contacts_groupes(uuid[], text, uuid);
drop function if exists public.annuler_contacts_groupes(uuid[], text, uuid, uuid);
drop function if exists public.annuler_contacts_groupes(uuid[], text, uuid);

-- ------------------------------------------------------------------ 3. La vue de 063
drop view if exists public.v_journal_negociation;
create view public.v_journal_negociation with (security_invoker = true) as
select j.id, j.decision_id, j.article_fournisseur_id, j.type, j.ecrit_le, j.auteur, j.texte, j.reprise, j.par_ou, j.resultat_id,
       r.resultat, r.prix_obtenu, r.somme_remboursee, r.date_fin
  from public.journal_negociation j
  left join public.resultats_decisions r on r.id = j.resultat_id
 order by j.ecrit_le desc, j.id desc;
revoke all on public.v_journal_negociation from public, porte, robot_reflets, indicateurs;
grant select on public.v_journal_negociation to porte, robot_reflets, indicateurs;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
