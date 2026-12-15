-- 079 : « NOTER UN APPEL » pour tout un fournisseur, « ANNULER » un contact, et l'identifiant d'appel commun (décisions de Jérôme du 11/12/2026 : « une note pour tout le fournisseur,
-- un prix facultatif par article, un seul Enregistrer » ; « copier le message note contacté, avec Annuler »).
-- INSTALLÉE dans l'espace pilote le 11/12/2026 (base d'essai puis production). Installation : base d'essai d'abord (répétition à blanc, une transaction, sauvegarde avant), puis la vraie base avec l'accord de Jérôme.
-- Garde : 063 présente (les trois portes et journal_negociation). Ne dépend ni de 077, ni de 078, ni de 080 (numéro 079 réservé par l'en-tête de 080).
-- ATTENTION : NE JAMAIS rejouer 052, 053 ou 063 SEULE après 079 : elles remettent la garde et le contact d'avant (sans l'identifiant d'appel ni l'annulation).
-- Tout rejeu va jusqu'à la dernière migration (079 refait tout ; 063 ne rétrécit plus la vue du journal quand 079 l'a élargie).
--
-- Ce que fait ce fichier :
--   1. Refus si 063 manque ; verrous d'abord (journal en premier ; journal_negociation seulement à la 1re application).
--   2. journal_negociation : deux colonnes FACULTATIVES (rien n'est réécrit) : appel_id (les lignes d'un même appel ou d'une même copie du message) et annule_id (la ligne
--      « contact » qu'une ligne « contact_annule » annule : clé étrangère vers le journal, un contact ne s'annule qu'une fois). Type « contact_annule » ajouté à la liste fermée ;
--      un contact_annule a un annule_id et pas de texte. Le journal reste en AJOUT SEUL.
--   3. La garde du journal (texte de 063 + UNE ligne) : à l'insertion, appel_id prend le réglage LOCAL app.appel_negociation (posé par les fonctions d'appel ci-dessous, un
--      gen_random_uuid() fait par la BASE ; ni l'écran ni la porte ne donnent d'identifiant d'appel), sinon reste vide. noter_suivi_decision et noter_resultat_decision
--      ne sont donc PAS réécrites.
--   4. noter_contact_decision (même signature ; texte de 063 + UN changement) : le « déjà un contact de cette personne aujourd'hui » ignore les contacts ANNULÉS.
--   5. decisions_hausses_garde (texte de 053 + UNE branche) : contacte_le, contacte_par, contacte_par_id passent de rempli à vide, pour la ligne nommée par le réglage local
--      app.annulation_contact_hausse (posé par annuler_contacts_groupes), tout le reste égal.
--   6. Trois fonctions NOUVELLES (par la porte seulement, jamais n8n) :
--      noter_appel_fournisseur(fournisseur, note, prix, qui, qui_id) → jsonb : UNE transaction ; la note recopiée sur chaque négociation ouverte du fournisseur, un prix ferme
--        la négociation de son article (même plus cher que le dernier payé : jamais refusé pour cela) ; l'appel vaut contact ;
--      noter_contacts_groupes(décisions, qui, qui_id) → uuid : « message copié » pour plusieurs articles, sous un même identifiant ;
--      annuler_contacts_groupes(décisions, qui, qui_id) : « Annuler » le dernier contact (même personne, même jour de Paris, rien noté depuis), tout ou rien.
--   7. v_journal_negociation : MÊMES colonnes dans le même ordre, puis appel_id, annule_id, annule (vrai pour un contact annulé) ajoutées à la FIN (jamais « drop view »).
--   8. Droits, mode d'emploi (un cas par colonne nouvelle), puis la copie dans chaque espace (preparer_espaces, 050).
-- AUCUNE ligne existante n'est réécrite. Le résultat « refuse » reste permis par la base (anciennes données) : c'est la PORTE qui ne l'accepte plus.
-- Rejouable, sans begin/commit (tester.js joue les migrations sans transaction). Retour arrière : scripts/079-revenir.sql. Prouvée par le test 79_appel_negociation.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.journal_negociation') is null or to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is null
     or to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is null
     or to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is null then
    raise exception '079 demande la migration 063 (journal_negociation, noter_contact_decision, noter_suivi_decision, noter_resultat_decision)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.journal_negociation'::regclass and a.attname = 'appel_id' and not a.attisdropped) then
    lock table public.journal_negociation in access exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les colonnes du journal (facultatives)
alter table public.journal_negociation
  add column if not exists appel_id uuid,
  add column if not exists annule_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.journal_negociation'::regclass and conname = 'journal_negociation_annule_fk') then
    alter table public.journal_negociation add constraint journal_negociation_annule_fk
      foreign key (espace_id, annule_id) references public.journal_negociation (espace_id, id);
  end if;
  -- Une annulation désigne un contact, et elle seule ; elle n'a pas de texte.
  if not exists (select 1 from pg_constraint where conrelid = 'public.journal_negociation'::regclass and conname = 'journal_negociation_annule_coherent') then
    alter table public.journal_negociation add constraint journal_negociation_annule_coherent
      check (((type = 'contact_annule') = (annule_id is not null)) and (type <> 'contact_annule' or texte is null));
  end if;
end $$;
-- Un contact ne s'annule qu'une fois ; les lignes d'un appel se lisent vite.
create unique index if not exists journal_negociation_annule_unique on public.journal_negociation (espace_id, annule_id) where annule_id is not null;
create index if not exists journal_negociation_appel on public.journal_negociation (espace_id, appel_id) where appel_id is not null;

-- ------------------------------------------------------------------ 2. La garde du journal : texte de 063 + l'identifiant d'appel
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
    -- 079 : l'identifiant d'appel vient du réglage local posé par la base (noter_appel_fournisseur, noter_contacts_groupes), jamais de l'appelant.
    new.appel_id := nullif(coalesce(current_setting('app.appel_negociation', true), ''), '')::uuid;
    return new;
  end if;
  raise exception 'Le journal des négociations ne se modifie pas et ne s''efface pas'
    using errcode = 'P0001', detail = 'journal_negociation_fige';
end $$;

-- ------------------------------------------------------------------ 3. « C'est fait, je l'ai contacté » : texte de 063, un contact ANNULÉ ne compte plus pour le double clic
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
  -- 079 : un contact ANNULÉ (désigné par une ligne contact_annule) ne compte pas : recopier le message après « Annuler » écrit de nouveau un contact.
  elsif (lower(v_d.contacte_par) = lower(btrim(p_qui)) and (v_d.contacte_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date)
     or exists (select 1 from public.journal_negociation j where j.decision_id = v_d.id and j.type = 'contact' and lower(j.auteur) = lower(btrim(p_qui))
                   and (j.ecrit_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
                   and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id)) then
    return v_d.id;
  end if;
  -- 063 : la ligne du journal, dans la même transaction.
  perform set_config('app.journal_negociation_par_fonction', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id)
  values (v_d.id, v_d.article_fournisseur_id, 'contact', btrim(p_qui), p_qui_id);
  perform set_config('app.journal_negociation_par_fonction', '', true);
  return v_d.id;
end $$;

-- ------------------------------------------------------------------ 4. La garde de decisions_hausses : texte de 053 + UNE branche (l'annulation du contact)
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
  -- 079 : « Annuler » le seul contact qui restait : la date et la personne du contact repassent de rempli à vide, sur une ligne non archivée, pour la ligne nommée par
  -- app.annulation_contact_hausse (posé par annuler_contacts_groupes), tout le reste égal. La ligne redevient « À négocier ».
  if old.archive_le is null and new.archive_le is null
     and old.contacte_le is not null and new.contacte_le is null and new.contacte_par is null and new.contacte_par_id is null
     and coalesce(current_setting('app.annulation_contact_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres - v_contact) = (to_jsonb(old) - v_geres - v_contact) then
    return new;
  end if;
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;

-- ------------------------------------------------------------------ 5. Noter un appel pour tout un fournisseur
-- p_prix : liste [{ "decision_id": uuid, "prix": nombre > 0 }] (vide ou absente permise ; pas deux fois la même décision). p_note : facultative (20 000 caractères au plus,
-- espaces du bord retirés). Négociations visées : les décisions « a_negocier » NON archivées, SANS résultat en cours, dont l'article est de ce fournisseur (dans l'espace),
-- traitées dans l'ordre de leur identifiant. Pour chacune : l'appel vaut contact (noter_contact_decision si elle n'était pas contactée) ; avec un prix : noter_resultat_decision
-- « obtenu » à ce prix, la note de l'appel en note du résultat (la négociation est fermée ; jamais de refus parce que le prix est plus cher) ; sans prix et avec une note :
-- noter_suivi_decision (la note recopiée). Toutes les lignes du journal écrites portent le même appel_id. Un refus à n'importe quelle étape : rien n'est écrit.
-- Refus (P0001, detail) : qui_obligatoire, note_trop_longue, prix_invalide, prix_en_double, appel_vide, fournisseur_introuvable, decision_pas_de_ce_fournisseur,
-- decision_changee, negociation_deja_fermee, aucune_negociation_ouverte.
-- Un appel compte TOUJOURS comme une nouvelle (relecture M2, décision du 11/12/2026) : une note identique à la précédente (« Répondeur » deux semaines de suite) écrit quand
-- même sa ligne de suivi au journal, et le compteur de relance repart.
-- Rend { appel_id, articles: [{ decision_id, ferme, prix, a_relancer_le }] } ; a_relancer_le, pour un article resté ouvert : jour de Paris + 7 SI l'appel a écrit quelque
-- chose sur lui (contact ou note) ; sinon la vraie date (dernière nouvelle + 7 : la décision, un contact non annulé ou une note) ; vide pour un article fermé.
create or replace function public.noter_appel_fournisseur(p_fournisseur_id uuid, p_note text, p_prix jsonb, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_note text; v_prix jsonb := coalesce(p_prix, '[]'::jsonb); v_carte jsonb := '{}'::jsonb; v_e jsonb; v_id uuid; v_p numeric;
  v_ids uuid[]; v_cles uuid[]; v_d record; v_appel uuid := gen_random_uuid(); v_articles jsonb := '[]'::jsonb; v_relance date; v_date date;
  v_dh public.decisions_hausses%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Appel au fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  v_note := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), '');
  if char_length(v_note) > 20000 then
    raise exception 'Note de l''appel : 20 000 caractères au plus' using errcode = 'P0001', detail = 'note_trop_longue';
  end if;
  if jsonb_typeof(v_prix) <> 'array' then
    raise exception 'Les prix de l''appel sont mal formés' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  for v_e in select x from jsonb_array_elements(v_prix) x loop
    if jsonb_typeof(v_e) <> 'object' or (select count(*) from jsonb_object_keys(v_e)) <> 2 or not (v_e ? 'decision_id') or not (v_e ? 'prix')
       or jsonb_typeof(v_e -> 'prix') <> 'number' or jsonb_typeof(v_e -> 'decision_id') <> 'string'
       or (v_e ->> 'decision_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Les prix de l''appel sont mal formés' using errcode = 'P0001', detail = 'prix_invalide';
    end if;
    v_p := (v_e ->> 'prix')::numeric;
    if v_p <= 0 then
      raise exception 'Un prix doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
    end if;
    v_id := (v_e ->> 'decision_id')::uuid;
    if v_carte ? v_id::text then
      raise exception 'Deux prix pour le même article' using errcode = 'P0001', detail = 'prix_en_double';
    end if;
    v_carte := v_carte || jsonb_build_object(v_id::text, v_p);
  end loop;
  if v_note is null and v_carte = '{}'::jsonb then
    raise exception 'Appel au fournisseur : écris une note ou un prix' using errcode = 'P0001', detail = 'appel_vide';
  end if;
  if not exists (select 1 from public.fournisseurs f where f.id = p_fournisseur_id) then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  -- Les verrous (les mêmes que les trois portes), dans l'ordre des identifiants : les négociations du fournisseur ET les décisions nommées par un prix.
  select coalesce(array_agg(k::uuid order by k::uuid), '{}') into v_cles from jsonb_object_keys(v_carte) k;
  select coalesce(array_agg(x order by x), '{}') into v_ids from (
    select d.id as x from public.decisions_hausses d join public.articles_fournisseur a on a.id = d.article_fournisseur_id
     where a.fournisseur_id = p_fournisseur_id and d.archive_le is null and d.decision = 'a_negocier'
    union select unnest(v_cles)) t;
  for v_id in select unnest(v_ids) loop
    perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || v_id::text, 0));
  end loop;
  -- Chaque prix vise une négociation ouverte de CE fournisseur (relu après les verrous).
  foreach v_id in array v_cles loop
    select d.id, d.archive_le, d.decision, a.fournisseur_id into v_d
      from public.decisions_hausses d join public.articles_fournisseur a on a.id = d.article_fournisseur_id where d.id = v_id;
    if not found or v_d.fournisseur_id is distinct from p_fournisseur_id then
      raise exception 'Cet article n''est pas une négociation de ce fournisseur' using errcode = 'P0001', detail = 'decision_pas_de_ce_fournisseur';
    end if;
    if v_d.archive_le is not null or v_d.decision <> 'a_negocier' then
      raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
    end if;
    if exists (select 1 from public.resultats_decisions r where r.decision_id = v_id and r.archive_le is null) then
      raise exception 'Cette négociation est déjà fermée : change son prix avec « Changer le prix »' using errcode = 'P0001', detail = 'negociation_deja_fermee';
    end if;
  end loop;
  select coalesce(array_agg(d.id order by d.id), '{}') into v_ids
    from public.decisions_hausses d join public.articles_fournisseur a on a.id = d.article_fournisseur_id
   where a.fournisseur_id = p_fournisseur_id and d.archive_le is null and d.decision = 'a_negocier'
     and not exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null);
  if cardinality(v_ids) = 0 then
    raise exception 'Aucune négociation en cours chez ce fournisseur' using errcode = 'P0001', detail = 'aucune_negociation_ouverte';
  end if;
  v_relance := (now() at time zone 'Europe/Paris')::date + 7;
  perform set_config('app.appel_negociation', v_appel::text, true);
  foreach v_id in array v_ids loop
    if (select d.contacte_le is null from public.decisions_hausses d where d.id = v_id) then
      perform public.noter_contact_decision(v_id, p_qui, p_qui_id);   -- D17 : l'appel vaut contact
    end if;
    if v_carte ? v_id::text then
      perform public.noter_resultat_decision(v_id, 'obtenu', (v_carte ->> v_id::text)::numeric, null, v_note, p_qui, p_qui_id);
      v_articles := v_articles || jsonb_build_array(jsonb_build_object('decision_id', v_id, 'ferme', true, 'prix', (v_carte ->> v_id::text)::numeric, 'a_relancer_le', null));
    else
      if v_note is not null then
        select d.* into v_dh from public.decisions_hausses d where d.id = v_id;
        if v_dh.note_suivi is not distinct from v_note then
          -- M2 : la même note qu'avant (noter_suivi_decision n'écrirait rien, c'est son garde-fou du double clic) : un appel est une nouvelle, on l'écrit quand même.
          perform set_config('app.suivi_hausse', v_id::text, true);
          update public.decisions_hausses set note_suivi_le = now(), note_suivi_par = btrim(p_qui), note_suivi_par_id = p_qui_id where id = v_id;
          perform set_config('app.suivi_hausse', '', true);
          perform public.journaliser_modification('decisions_hausses', v_id, 'modification', p_qui, p_qui_id, to_jsonb(v_dh),
            jsonb_build_object('raison', 'note de suivi', 'note_longueur', char_length(v_note)));
          perform set_config('app.journal_negociation_par_fonction', 'oui', true);
          insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id, texte)
          values (v_id, v_dh.article_fournisseur_id, 'suivi', btrim(p_qui), p_qui_id, v_note);
          perform set_config('app.journal_negociation_par_fonction', '', true);
        else
          perform public.noter_suivi_decision(v_id, v_note, p_qui, p_qui_id);
        end if;
      end if;
      -- M2 : « à relancer le » = aujourd'hui + 7 seulement si l'appel a écrit quelque chose sur cet article ; sinon la vraie date (dernière nouvelle + 7).
      if exists (select 1 from public.journal_negociation j where j.appel_id = v_appel and j.decision_id = v_id) then
        v_date := v_relance;
      else
        select greatest((d.decide_le at time zone 'Europe/Paris')::date,
                        (select max((j.ecrit_le at time zone 'Europe/Paris')::date) from public.journal_negociation j
                          where j.decision_id = d.id and j.type in ('contact', 'suivi')
                            and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id))) + 7
          into v_date from public.decisions_hausses d where d.id = v_id;
      end if;
      v_articles := v_articles || jsonb_build_array(jsonb_build_object('decision_id', v_id, 'ferme', false, 'prix', null, 'a_relancer_le', v_date));
    end if;
  end loop;
  perform set_config('app.appel_negociation', '', true);
  return jsonb_build_object('appel_id', v_appel, 'articles', v_articles);
end $$;

-- ------------------------------------------------------------------ 6. « Message copié » : le contact de plusieurs articles d'un coup
-- noter_contact_decision pour chacun, dans l'ordre des identifiants, sous un même appel_id ; tout ou rien (un refus sur un article annule tout).
-- Rend l'appel_id, ou vide si rien n'a été écrit (double clic du même jour, ou résultats déjà notés).
create or replace function public.noter_contacts_groupes(p_decision_ids uuid[], p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_appel uuid := gen_random_uuid();
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact avec le fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform set_config('app.appel_negociation', v_appel::text, true);
  for v_id in select distinct x from unnest(coalesce(p_decision_ids, '{}')) x where x is not null order by x loop
    perform public.noter_contact_decision(v_id, p_qui, p_qui_id);
  end loop;
  perform set_config('app.appel_negociation', '', true);
  if exists (select 1 from public.journal_negociation j where j.appel_id = v_appel) then
    return v_appel;
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------ 7. « Annuler » le contact (après « Copier »), pour plusieurs articles, tout ou rien
-- Pour chaque décision : son DERNIER contact non annulé est annulé si (a) il est de la même personne, (b) du même jour de Paris, (c) rien n'a été noté après lui sur cette
-- décision (ni suivi, ni résultat), et aucun résultat en cours. Effet : une ligne contact_annule (annule_id). S'il ne reste AUCUN contact non annulé, contacte_le,
-- contacte_par et contacte_par_id sont vidés (la ligne redevient « À négocier ») ; s'il en reste un (c'était une relance), contacte_le garde la date du premier contact.
-- p_appel_id (facultatif, relecture M1) : celui rendu par noter_contacts_groupes. Donné, seuls les contacts de CET appel sont annulés : une décision dont le contact n'est
-- pas de cet appel (déjà contactée le matin : « message copié » n'a rien écrit pour elle) est sautée, son contact reste. Aucun contact de cet appel : rien_a_annuler.
-- Refus : qui_obligatoire, decision_introuvable, decision_changee, rien_a_annuler, annulation_impossible. Le journal reste en ajout seul.
drop function if exists public.annuler_contacts_groupes(uuid[], text, uuid);   -- la signature sans p_appel_id (jamais installée ; jamais deux versions côte à côte)
create or replace function public.annuler_contacts_groupes(p_decision_ids uuid[], p_qui text, p_appel_id uuid default null, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_d public.decisions_hausses%rowtype; v_c public.journal_negociation%rowtype; v_n int := 0;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Annuler un contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  for v_id in select distinct x from unnest(coalesce(p_decision_ids, '{}')) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || v_id::text, 0));
    select d.* into v_d from public.decisions_hausses d where d.id = v_id for update;
    if not found then
      raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
    end if;
    if v_d.archive_le is not null then
      raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
    end if;
    select j.* into v_c from public.journal_negociation j
     where j.decision_id = v_id and j.type = 'contact' and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id)
     order by j.ecrit_le desc, j.id desc limit 1;
    if p_appel_id is not null and (not found or v_c.appel_id is distinct from p_appel_id) then
      continue;   -- M1 : son dernier contact n'est pas de cet appel : on n'y touche pas
    end if;
    v_n := v_n + 1;
    if not found or v_d.decision <> 'a_negocier' then
      raise exception 'Aucun contact à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
    end if;
    if lower(v_c.auteur) <> lower(btrim(p_qui))
       or (v_c.ecrit_le at time zone 'Europe/Paris')::date <> (now() at time zone 'Europe/Paris')::date
       or exists (select 1 from public.resultats_decisions r where r.decision_id = v_id and r.archive_le is null)
       or exists (select 1 from public.journal_negociation j where j.decision_id = v_id and j.type in ('suivi', 'resultat') and j.ecrit_le >= v_c.ecrit_le) then
      raise exception 'Ce contact ne peut plus être annulé' using errcode = 'P0001', detail = 'annulation_impossible';
    end if;
    perform set_config('app.journal_negociation_par_fonction', 'oui', true);
    insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id, annule_id)
    values (v_d.id, v_d.article_fournisseur_id, 'contact_annule', btrim(p_qui), p_qui_id, v_c.id);
    perform set_config('app.journal_negociation_par_fonction', '', true);
    -- Plus aucun contact : la ligne redevient « À négocier ». Sinon (une relance annulée) : la date du premier contact reste.
    if v_d.contacte_le is not null and not exists (select 1 from public.journal_negociation j where j.decision_id = v_id and j.type = 'contact'
                                                     and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id)) then
      perform set_config('app.annulation_contact_hausse', v_d.id::text, true);
      update public.decisions_hausses set contacte_le = null, contacte_par = null, contacte_par_id = null where id = v_d.id;
      perform set_config('app.annulation_contact_hausse', '', true);
      perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
        jsonb_build_object('raison', 'contact annulé'));
    end if;
  end loop;
  if v_n = 0 then
    raise exception 'Aucun contact à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
end $$;

-- ------------------------------------------------------------------ 8. La lecture : MÊMES colonnes, dans le même ordre, puis les trois nouvelles à la FIN (jamais « drop view »)
create or replace view public.v_journal_negociation with (security_invoker = true) as
select j.id, j.decision_id, j.article_fournisseur_id, j.type, j.ecrit_le, j.auteur, j.texte, j.reprise, j.par_ou, j.resultat_id,
       r.resultat, r.prix_obtenu, r.somme_remboursee, r.date_fin,
       j.appel_id, j.annule_id, (a.id is not null) as annule
  from public.journal_negociation j
  left join public.resultats_decisions r on r.id = j.resultat_id
  left join public.journal_negociation a on a.espace_id = j.espace_id and a.annule_id = j.id
 order by j.ecrit_le desc, j.id desc;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 9. Listes
select public.poser_contrainte_liste('journal_negociation', 'journal_negociation_type_liste', 'type = any (array[''contact'', ''suivi'', ''resultat'', ''contact_annule''])');

-- ------------------------------------------------------------------ 10. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
revoke all on public.v_journal_negociation from public, porte, robot_reflets, indicateurs;
grant select on public.v_journal_negociation to porte, robot_reflets, indicateurs;
do $$
declare f text; r text;
begin
  execute 'revoke all on function public.journal_negociation_garde() from public';
  execute 'grant execute on function public.journal_negociation_garde() to porte, robot_reflets, indicateurs';
  execute 'revoke all on function public.decisions_hausses_garde() from public';
  execute 'grant execute on function public.decisions_hausses_garde() to porte, robot_reflets, indicateurs';
  -- Les gestes d'une personne : par la porte SEULEMENT, jamais n8n, ni le Pilotage, ni les robots du Courrier.
  foreach f in array array['noter_contact_decision(uuid, text, uuid)', 'noter_appel_fournisseur(uuid, text, jsonb, text, uuid)',
                           'noter_contacts_groupes(uuid[], text, uuid)', 'annuler_contacts_groupes(uuid[], text, uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_lecture', 'robot_courrier'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 11. Le mode d'emploi (un cas pour CHAQUE colonne nouvelle : le test 14 échoue sinon)
select public.remplir_mode_emploi();
create or replace function pg_temp.cas_079(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_079('journal_negociation', c, 'saisi', 'non', 'Le journal des négociations ne se modifie pas : il garde l''histoire telle qu''elle s''est passée.')
  from unnest(array['appel_id', 'annule_id']) c;

select public.structure_fin();
-- 050 : chaque espace connu reçoit sa copie du registre et du mode d'emploi.
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
