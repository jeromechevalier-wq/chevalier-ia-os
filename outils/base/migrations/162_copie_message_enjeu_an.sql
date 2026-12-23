-- 162 : LE MONTANT GARDÉ À LA COPIE DU MESSAGE, ET L'ENJEU PAR AN CALCULÉ PAR LA BASE (machine à calculer les hausses, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE. Aucun écran ne lit encore ces colonnes.
--
-- Ce que fait ce fichier :
--   1. Table NEUVE negociations_copies (SOURCE, journalisée, en ajout seul) : à chaque « message copié », une ligne par négociation avec l'avoir demandé DU MOMENT, lu par la
--      base dans le carnet (vide si la négociation n'a pas de carnet). Sans elle, rien ne garde le total d'hier : l'en-tête du carnet est refait sur place.
--   2. noter_contacts_groupes et annuler_contacts_groupes (079) : textes MOT POUR MOT de 079 plus les lignes marquées « 162 » (mêmes signatures, mêmes refus, même réponse).
--      Copier écrit la copie même si aucun contact n'est écrit (deuxième copie du jour). Annuler un contact archive les copies faites depuis ce contact.
--   3. L'enjeu par an : (dernier prix payé − prix de référence) × quantité achetée sur 12 mois ; jamais un prix moyen, jamais une projection. UN seul calcul, deux fonctions :
--      carnets_quantite_12_mois(achats, unité) et carnets_enjeu_an(quantité, prix de référence, dernier prix). La fenêtre « Ouvrir la négociation » appellera les MÊMES.
--      Exemple à 100 € : prix de référence 100 €, dernier prix 104 €, 165 unités sur 12 mois : (104 − 100) × 165 = 660 €.
--   4. Colonnes ajoutées EN FIN de v_carnets_negociations (copie_le, copie_total_euros, quantite_12_mois, enjeu_an) et de v_carnets_hausses (quantite_12_mois, enjeu_an).
--
-- QUELS ACHATS : ceux qui ont fait le carnet. Négociation : negociation_achats_article (161 : toute facture non rejetée). Carnet permanent de l'année en cours : carnets_achats_article (137).
-- VIDE, JAMAIS 0, quand on ne sait pas : pas de carnet, pas de prix de référence, pas de dernier prix, aucun achat compté sur 12 mois. Vide aussi pour un carnet permanent d'une année
-- passée et pour une négociation TERMINÉE (ses chiffres sont figés par 161 et son dernier prix n'est plus celui d'aujourd'hui). Dernier prix égal ou inférieur à la référence : 0.
-- VITESSE : les fonctions sont dans la LISTE DES COLONNES des vues, jamais dans un « lateral » : une lecture qui ne demande pas ces colonnes ne les calcule pas. Mesure : scripts/162-volume.sql.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON (aucune ligne écrite à l'installation ; aucun carnet refait). Les copies d'avant 162 ne sont pas inventées. Aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 079, 137 et 161. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 079 ou de 007 : REJOUER 162. Un rejeu de 137 garde les colonnes de 162.
-- Retour arrière : scripts/162-revenir.sql, à jouer AVANT 161-revenir.sql, 137-revenir.sql ou 079-revenir.sql (les vues de 162 appellent les fonctions de 161). La table et ses lignes restent.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.noter_contacts_groupes(uuid[], text, uuid)') is null or to_regprocedure('public.annuler_contacts_groupes(uuid[], text, uuid, uuid)') is null then
    raise exception '162 demande la migration 079 (message copié et annuler)';
  end if;
  if to_regclass('public.v_carnets_negociations') is null or to_regclass('public.v_carnets_hausses') is null then
    raise exception '162 demande la migration 137 (carnets du coût des hausses)';
  end if;
  if to_regprocedure('public.negociation_achats_article(uuid, uuid)') is null then
    raise exception '162 demande la migration 161 (négocier toute facture non rejetée)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 137).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les copies du message
create table if not exists public.negociations_copies (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null,
  appel_id uuid,
  total_euros numeric,
  prix_reference numeric,
  date_reference date,
  copie_par text not null,
  copie_par_id uuid,
  copie_le timestamptz not null default now()
);
select public.poser_socle('negociations_copies');
select public.poser_listes_socle('negociations_copies');
select public.poser_par_ou('negociations_copies');
alter table public.negociations_copies drop constraint if exists negociations_copies_decision_fk;
alter table public.negociations_copies add constraint negociations_copies_decision_fk foreign key (espace_id, decision_id) references public.decisions_hausses (espace_id, id);
create index if not exists negociations_copies_derniere on public.negociations_copies (espace_id, decision_id, copie_le desc) where archive_le is null;
comment on table public.negociations_copies is 'Ce que disait le message au fournisseur à chaque copie : une ligne par négociation copiée, avec l''avoir demandé du moment. Écrit seulement par « message copié » ; annuler le contact archive la copie.';
comment on column public.negociations_copies.appel_id is 'Le contact écrit par CE clic pour cette négociation (journal_negociation.appel_id) ; vide si aucun contact n''a été écrit (déjà contactée le même jour).';
comment on column public.negociations_copies.total_euros is 'L''avoir demandé au moment de la copie (total_euros du carnet) ; vide si la négociation n''avait pas de carnet ou pas de calcul.';
comment on column public.negociations_copies.copie_le is 'L''heure de la copie, la même pour toutes les négociations d''un même clic.';

-- Le cadenas (modèle 137, negociations_references_garde) : écrit seulement par noter_contacts_groupes ; ensuite, seul l'archivage demandé par annuler_contacts_groupes.
create or replace function public.negociations_copies_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.copie_par_fonction', true), '') <> 'oui' then
      raise exception 'La copie d''un message s''enregistre seulement avec le bouton « Copier »' using errcode = 'P0001', detail = 'copie_par_fonction';
    end if;
    new.copie_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_copies', true), '') = old.decision_id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  raise exception 'La copie d''un message ne se modifie pas' using errcode = 'P0001', detail = 'copie_par_fonction';
end $$;
drop trigger if exists ab_negociations_copies_garde on public.negociations_copies;
create trigger ab_negociations_copies_garde before insert or update on public.negociations_copies for each row execute function public.negociations_copies_garde();

-- ------------------------------------------------------------------ 2. « Message copié » et « Annuler » (079, plus les lignes « 162 »)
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
  -- 162 : une copie par négociation de la liste, même quand aucun contact n'est écrit ; les chiffres sont lus ICI, dans le carnet, jamais reçus de l'écran.
  perform set_config('app.copie_par_fonction', 'oui', true);   -- 162
  insert into public.negociations_copies (decision_id, appel_id, total_euros, prix_reference, date_reference, copie_par, copie_par_id)   -- 162
  select x.id, case when exists (select 1 from public.journal_negociation j where j.appel_id = v_appel and j.decision_id = x.id and j.type = 'contact') then v_appel end,   -- 162
         c.total_euros, c.prix_reference, c.date_depart, btrim(p_qui), p_qui_id   -- 162
    from (select distinct u as id from unnest(coalesce(p_decision_ids, '{}')) u where u is not null) x   -- 162
    left join public.carnets_hausses c on c.espace_id = public.espace_obligatoire() and c.decision_id = x.id and c.sorte = 'negociation' and c.archive_le is null;   -- 162
  perform set_config('app.copie_par_fonction', '', true);   -- 162
  if exists (select 1 from public.journal_negociation j where j.appel_id = v_appel) then
    return v_appel;
  end if;
  return null;
end $$;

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
    -- 162 : les copies faites depuis ce contact (la sienne, et celles d'après sans contact neuf) sont archivées ; la copie d'avant redevient la dernière.
    perform set_config('app.archivage_copies', v_id::text, true);   -- 162
    update public.negociations_copies k set archive_le = now() where k.decision_id = v_id and k.archive_le is null and k.copie_le >= v_c.ecrit_le;   -- 162
    perform set_config('app.archivage_copies', '', true);   -- 162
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

-- ------------------------------------------------------------------ 3. L'enjeu par an (lecture seule)
-- La quantité achetée sur 12 mois : le jour d'il y a 12 mois est exclu, aujourd'hui (Paris) est compris. Une autre unité ne compte pas ; une unité vide est égale à une unité vide.
-- p_achats : une liste d'objets avec date_achat, quantite et unite (la forme de carnets_achats_article et de negociation_achats_article). Aucun achat compté : vide.
create or replace function public.carnets_quantite_12_mois(p_achats jsonb, p_unite text) returns numeric
language sql stable
set search_path = public, pg_temp as $$
  select sum(a.quantite)
    from jsonb_to_recordset(p_achats) a(date_achat date, quantite numeric, unite text)
   where a.date_achat > ((now() at time zone 'Europe/Paris')::date - interval '12 months')::date
     and a.date_achat <= (now() at time zone 'Europe/Paris')::date
     and a.unite is not distinct from p_unite
$$;
comment on function public.carnets_quantite_12_mois(jsonb, text) is 'Lecture seule : la quantité achetée sur les 12 derniers mois dans une unité, d''après une liste d''achats. Aucun achat compté : vide.';

create or replace function public.carnets_enjeu_an(p_quantite_12_mois numeric, p_prix_reference numeric, p_dernier_prix numeric) returns numeric
language sql stable
set search_path = public, pg_temp as $$
  -- « greatest » ignore un vide : une valeur inconnue rendrait 0. On la teste donc d'abord.
  select case when p_quantite_12_mois is null or p_prix_reference is null or p_dernier_prix is null then null
              else round(greatest(p_dernier_prix - p_prix_reference, 0) * p_quantite_12_mois, 2) end
$$;
comment on function public.carnets_enjeu_an(numeric, numeric, numeric) is 'Lecture seule : l''enjeu par an (estimation) = (dernier prix payé − prix de référence) × quantité sur 12 mois. Jamais négatif ; une valeur inconnue : vide.';

-- ------------------------------------------------------------------ 4. Les vues : MÊMES colonnes, dans le même ordre, puis les nouvelles à la FIN (jamais « drop view »)
create or replace view public.v_carnets_hausses with (security_invoker = true) as
select c.id as carnet_id, c.article_fournisseur_id, a.fournisseur_id, a.designation, a.reference, c.sorte, c.date_depart, c.decision_id, c.date_arret,
       c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat, c.total_euros, c.total_quantite, c.depense_ht,
       c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       case when c.prix_reference is null then null
            when c.sorte = 'negociation' then case when c.date_arret is null then public.carnets_quantite_12_mois(public.negociation_achats_article(c.article_fournisseur_id), c.unite_normalisee) end
            when c.date_depart = date_trunc('year', now() at time zone 'Europe/Paris')::date then public.carnets_quantite_12_mois(public.carnets_achats_article(c.article_fournisseur_id), c.unite_normalisee) end as quantite_12_mois,   -- 162
       public.carnets_enjeu_an(case when c.prix_reference is null then null
            when c.sorte = 'negociation' then case when c.date_arret is null then public.carnets_quantite_12_mois(public.negociation_achats_article(c.article_fournisseur_id), c.unite_normalisee) end
            when c.date_depart = date_trunc('year', now() at time zone 'Europe/Paris')::date then public.carnets_quantite_12_mois(public.carnets_achats_article(c.article_fournisseur_id), c.unite_normalisee) end, c.prix_reference, c.dernier_prix) as enjeu_an   -- 162
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null;

create or replace view public.v_carnets_negociations with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, a.fournisseur_id, c.id as carnet_id, coalesce(c.etat, 'sans_carnet') as etat,
       c.date_depart as date_reference, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_facture_id, c.reference_date,
       c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       n.facture_id, n.facture_reliee_par,
       (select k.copie_le from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_le,   -- 162
       (select k.total_euros from public.negociations_copies k where k.decision_id = d.id and k.archive_le is null order by k.copie_le desc, k.id desc limit 1) as copie_total_euros,   -- 162
       case when c.date_arret is null and c.prix_reference is not null
            then public.carnets_quantite_12_mois(public.negociation_achats_article(d.article_fournisseur_id), c.unite_normalisee) end as quantite_12_mois,   -- 162
       public.carnets_enjeu_an(case when c.date_arret is null and c.prix_reference is not null
            then public.carnets_quantite_12_mois(public.negociation_achats_article(d.article_fournisseur_id), c.unite_normalisee) end,
                               c.prix_reference, c.dernier_prix) as enjeu_an   -- 162
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  left join public.carnets_hausses c on c.decision_id = d.id and c.sorte = 'negociation' and c.archive_le is null
  left join public.negociations_references n on n.decision_id = d.id and n.archive_le is null and c.id is not null
 where d.decision = 'a_negocier' and d.archive_le is null;

-- ------------------------------------------------------------------ 5. Les droits (refaits à CHAQUE passage : 007 redonne tout). La porte seule ; jamais les robots ni les indicateurs.
revoke all on public.negociations_copies from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.negociations_copies to porte;
grant update (archive_le) on public.negociations_copies to porte;
revoke all on public.v_carnets_hausses, public.v_carnets_negociations from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_carnets_hausses, public.v_carnets_negociations to porte;
revoke all on function public.negociations_copies_garde(), public.carnets_quantite_12_mois(jsonb, text), public.carnets_enjeu_an(numeric, numeric, numeric),
  public.noter_contacts_groupes(uuid[], text, uuid), public.annuler_contacts_groupes(uuid[], text, uuid, uuid)
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociations_copies_garde(), public.carnets_quantite_12_mois(jsonb, text), public.carnets_enjeu_an(numeric, numeric, numeric),
  public.noter_contacts_groupes(uuid[], text, uuid), public.annuler_contacts_groupes(uuid[], text, uuid, uuid) to porte;

-- ------------------------------------------------------------------ 6. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('negociations_copies', 'source', null, null, false,
   'Ce que disait le message au fournisseur à chaque copie : l''avoir demandé, le prix et la date de référence du moment, par négociation. En ajout seul.',
   'La même négociation peut être copiée plusieurs fois : chaque copie est gardée.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_fermees();
select public.poser_contrainte_liste('negociations_copies', 'negociations_copies_copie_par_liste', 'public.est_personne_valide(copie_par)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('negociations_copies');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'La copie d''un message s''enregistre avec le bouton « Copier » de la négociation.'
 where objet = 'negociations_copies';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'negociations_copies', c, 'saisi', 'non', 'La copie d''un message ne se modifie pas : elle garde ce que disait le message ce jour-là.', true
  from unnest(array['decision_id', 'appel_id', 'total_euros', 'prix_reference', 'date_reference', 'copie_par', 'copie_par_id', 'copie_le', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
