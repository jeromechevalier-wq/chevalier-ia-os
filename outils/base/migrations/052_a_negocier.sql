-- 052 : « À NÉGOCIER », une seule notion en dessous (décisions de Jérôme du 03/12/2026, spec « À négocier » v2, PR 1a : la BASE seulement ; le service et la porte suivent dans la PR 1b).
-- PLAN : pas encore appliquée. À installer APRÈS 051 (elle lit decisions_hausses de 043, resultats_decisions de 048, v_prix_reference et v_lignes_prix_reference de 051 ; refus sinon),
-- et APRÈS la mise en ligne des écrans qui s'en servent (PR 2 et 3 : jamais avant, les écrans d'aujourd'hui marchent avec ou sans 052).
--
-- LA RÈGLE (spec v2) : une ligne « à négocier » = une décision « a_negocier » de decisions_hausses, avec ses résultats dans resultats_decisions. Les tables
-- contestations et resultats_contestations de 051 RESTENT, vides, sans plus aucune écriture par les nouveaux écrans. Tant qu'une ligne est « à négocier » ou
-- « en discussion », et après un refus, le prix de référence reste CELUI D'AVANT (gardé sur la décision) ; après un accord, c'est le prix convenu ; après
-- « Accepter le nouveau prix », le prix facturé. Toute facture pas encore acceptée (« à valider » ou refusée) est comparée au prix de référence du moment, à
-- n'importe quelle date, pour tous les prix de référence. L'outil avertit, il ne bloque pas : plus de refus « pas une baisse » ni « date de fin passée ».
--
-- Ce que fait ce fichier :
--   1. Refus si 051 manque ; verrous d'abord (journal en premier) ; retrait de l'ANCIENNE signature de noter_resultat_decision (048 la recrée à chaque rejeu :
--      deux versions donneraient « fonction_ambigue » à la porte ; 052, jouée en dernier, la retire à chaque passage).
--   2. Des colonnes NOUVELLES et FACULTATIVES (rien n'est réécrit) :
--        decisions_hausses : reference_gardee_decision_id (la décision qui porte le prix de référence d'avant), facture_origine_id, ligne_origine_id,
--          prix_facture_origine, quantite_origine, ecart_demande (les chiffres COPIÉS au geste « À négocier » d'une facture), contacte_le, contacte_par,
--          contacte_par_id (« C'est fait, je l'ai contacté » : la ligne passe « en discussion ») ;
--        resultats_decisions : somme_remboursee (somme remboursée sur la facture, facultative).
--   3. decisions_hausses_garde refaite (texte de 043 + UNE branche) : contacte_le passe de vide à rempli, seulement pour la ligne nommée par le réglage local
--      app.contact_hausse, tout le reste égal. La porte reçoit UPDATE sur ces trois colonnes seulement.
--   4. porteur_reference(décision) : la décision elle-même si elle est « acceptee » ou a un résultat « obtenu » en cours ; sinon celle qu'elle a gardée.
--   5. v_prix_reference (MÊMES 11 colonnes) : le « porteur » du prix est la décision (acceptée, ou à négocier avec un accord) ; sinon la décision gardée.
--   6. v_lignes_prix_reference (mêmes colonnes) : 051 mot pour mot, DEUX retouches (les factures refusées comptent ; une facture pas encore acceptée se compare au
--      prix de référence du moment à toute date, pour tous les prix).
--   7. v_negociations (mêmes colonnes) : 051 mot pour mot, DEUX expressions (les économies n'existent que si le prix convenu est plus bas : jamais négatives).
--   8. decider_hausse (même signature) : texte de 043 + le prix de référence d'avant gardé sur une décision « a_negocier ».
--   9. noter_resultat_decision, NOUVELLE signature (une somme remboursée facultative en dernier argument) : plus de refus « pas une baisse » ni « date de fin
--      passée » ; un accord a toujours un prix convenu (changé ou non).
--  10. mettre_a_negocier_ligne (depuis une ligne de facture) et noter_contact_decision (« en discussion ») : les deux gestes nouveaux, par la porte seulement.
--  11. v_discussions (état, facture d'origine, prix gardé, somme remboursée, contact) et v_discussions_resultats : la lecture de tout ce qui est nouveau.
--  12. droits, mode d'emploi (un cas par colonne nouvelle), puis la copie dans chaque espace (preparer_espaces, 050).
-- AUCUNE ligne existante n'est réécrite. 043, 048 et 051 ne sont PAS modifiées : tout passe ici.
--
-- Ce qui n'est pas tout simple (règle « calculs simples » du 01/12/2026, à dire à Jérôme) :
--   - TROIS vues installées sont RECOPIÉES en entier pour changer quelques expressions (PostgreSQL ne sait pas modifier une ligne d'une vue) : v_prix_reference,
--     v_lignes_prix_reference, v_negociations. Garde-fou : après scripts/052-revenir.sql, leur définition est égale à celle d'un rejeu de 051 (test 53) ;
--   - le prix gardé est lu par DEUX recherches par identifiant (la décision gardée, puis son résultat) : des jointures sur la clé, sans calcul ;
--   - une facture refusée sonne à toute date (la règle des factures « à valider » s'étend à elle).
-- Les calculs eux-mêmes restent simples : une somme, un maximum, un écart.
-- Exemple (prix de référence 95,00 € ; facture de 10 unités à 100,00 €) : « À négocier » garde les 95,00 € et écrit : prix facturé 100,00 €, quantité 10, écart
-- demandé 50,00 € ; accord à 97,00 € : le prix de référence devient 97,00 € ; le prix d'avant (100,00 €) fait l'économie : 3,00 € par unité.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 051. Rejouable.
-- Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application, decisions_hausses et resultats_decisions en
-- AccessExclusive (les colonnes) et factures_identite et lignes_facture_lues en ShareRowExclusive (les clés étrangères ; les lectures passent). Si n8n écrit à cet
-- instant, 052 attend 5 s puis s'annule sans rien appliquer : on relance.
-- Prouvée par le test 53_a_negocier.sql (et tester-porte.mjs).
-- Retour arrière : scripts/052-revenir.sql (remet les trois vues, decider_hausse, la garde et noter_resultat_decision de 051 / 048 / 043 à l'identique ; retire les
-- deux vues et les trois fonctions nouvelles ; garde les colonnes et toutes les lignes). ORDRE : 052-revenir d'abord, puis 051-revenir (qui refuse tant que 052 est là).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_prix_reference') is null or to_regclass('public.v_lignes_prix_reference') is null
     or to_regprocedure('public.accepter_prix_ligne(uuid, numeric, text, uuid)') is null then
    raise exception '052 demande la migration 051 (v_prix_reference, v_lignes_prix_reference, accepter_prix_ligne)';
  end if;
  if to_regclass('public.decisions_hausses') is null or to_regclass('public.resultats_decisions') is null or to_regclass('public.v_negociations') is null then
    raise exception '052 demande les migrations 043 et 048 (decisions_hausses, resultats_decisions, v_negociations)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.decisions_hausses'::regclass and a.attname = 'reference_gardee_decision_id' and not a.attisdropped) then
    lock table public.decisions_hausses, public.resultats_decisions in access exclusive mode;
    lock table public.factures_identite, public.lignes_facture_lues in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'ancienne signature de noter_resultat_decision (048 la recrée à chaque rejeu)
drop function if exists public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid);

-- ------------------------------------------------------------------ 2. Les colonnes nouvelles (toutes facultatives)
alter table public.decisions_hausses
  add column if not exists reference_gardee_decision_id uuid,
  add column if not exists facture_origine_id uuid,
  add column if not exists ligne_origine_id uuid,
  add column if not exists prix_facture_origine numeric check (prix_facture_origine is null or prix_facture_origine > 0),
  add column if not exists quantite_origine numeric check (quantite_origine is null or quantite_origine > 0),
  add column if not exists ecart_demande numeric check (ecart_demande is null or ecart_demande >= 0),
  add column if not exists contacte_le timestamptz,
  add column if not exists contacte_par text,
  add column if not exists contacte_par_id uuid;
alter table public.resultats_decisions
  add column if not exists somme_remboursee numeric;
-- Clés étrangères et contrainte nouvelle, ajoutées SEULEMENT si elles manquent (modèle 043). Une somme remboursée n'existe que pour un accord, et plus grande que 0.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_reference_gardee_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_reference_gardee_fk
      foreign key (espace_id, reference_gardee_decision_id) references public.decisions_hausses (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_facture_origine_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_facture_origine_fk
      foreign key (espace_id, facture_origine_id) references public.factures_identite (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_ligne_origine_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_ligne_origine_fk
      foreign key (espace_id, ligne_origine_id) references public.lignes_facture_lues (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.resultats_decisions'::regclass and conname = 'resultats_decisions_somme_coherente') then
    alter table public.resultats_decisions add constraint resultats_decisions_somme_coherente
      check (somme_remboursee is null or (somme_remboursee > 0 and resultat = 'obtenu'));
  end if;
end $$;
-- La personne qui a contacté le fournisseur : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('decisions_hausses', 'decisions_hausses_contacte_par_liste', 'contacte_par is null or public.est_personne_valide(contacte_par)');

-- ------------------------------------------------------------------ 3. La garde de decisions_hausses : texte de 043 + UNE branche (« en discussion »)
create or replace function public.decisions_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
        v_contact text[] := array['contacte_le', 'contacte_par', 'contacte_par_id'];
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
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;
-- La porte peut seulement poser « contacté » (la garde ne l'accepte que par noter_contact_decision).
grant update (contacte_le, contacte_par, contacte_par_id) on public.decisions_hausses to porte;

-- ------------------------------------------------------------------ 4. Le « porteur » du prix de référence d'une décision
-- La décision elle-même si elle est « acceptee », ou si elle a un résultat « obtenu » en cours (le prix convenu) ; sinon celle qu'elle a gardée (peut être vide).
create or replace function public.porteur_reference(p_decision_id uuid) returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select case when d.decision = 'acceptee'
                or exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu')
              then d.id else d.reference_gardee_decision_id end
    from public.decisions_hausses d
   where d.id = p_decision_id
$$;

-- ------------------------------------------------------------------ 5. Le prix de référence (v_prix_reference : mêmes 11 colonnes, même ordre)
-- Le porteur du prix, dans cet ordre : la décision en cours si elle est « acceptee » (genre accepte) ; la décision en cours si elle est « a_negocier » avec un
-- résultat « obtenu » en cours (genre negocie, le prix convenu) ; sinon la décision GARDÉE (reference_gardee_decision_id) : acceptée, ou à négocier avec un
-- résultat « obtenu » en cours. Tant qu'une ligne est « à négocier » ou « en discussion », et après un refus, c'est donc le prix d'AVANT.
-- decision_id reste celui de la décision EN COURS (accepter_prix_ligne s'en sert) ; resultat_id = le résultat du porteur (vide pour une acceptée).
-- La référence et le coefficient sont ceux de la décision en cours (decider_hausse ne garde un prix que si ce sont aussi ceux du porteur).
-- Elle ne lit que decisions_hausses et resultats_decisions.
create or replace view public.v_prix_reference with (security_invoker = true) as
select d.article_fournisseur_id, d.id as decision_id, coalesce(r.id, rg.id) as resultat_id,
       case when d.decision = 'acceptee' or g.decision = 'acceptee' then 'accepte' else 'negocie' end as genre,
       case when d.decision = 'acceptee' then d.prix_decision when r.id is not null then r.prix_obtenu
            when g.decision = 'acceptee' then g.prix_decision else rg.prix_obtenu end as prix_reference,
       case when d.decision = 'acceptee' then (d.decide_le at time zone 'Europe/Paris')::date when r.id is not null then (r.saisi_le at time zone 'Europe/Paris')::date
            when g.decision = 'acceptee' then (g.decide_le at time zone 'Europe/Paris')::date else (rg.saisi_le at time zone 'Europe/Paris')::date end as fixe_le,
       case when d.decision = 'acceptee' then d.decide_par when r.id is not null then r.saisi_par
            when g.decision = 'acceptee' then g.decide_par else rg.saisi_par end as fixe_par,
       coalesce(r.date_fin, rg.date_fin) as date_fin, d.article_reference_id, d.coefficient_decision,
       case when d.decision = 'acceptee' then d.date_vue when r.id is not null then (r.saisi_le at time zone 'Europe/Paris')::date
            when g.decision = 'acceptee' then g.date_vue else (rg.saisi_le at time zone 'Europe/Paris')::date end as date_reference
  from public.decisions_hausses d
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu' and d.decision = 'a_negocier'
  left join public.decisions_hausses g on g.id = d.reference_gardee_decision_id and d.decision = 'a_negocier' and r.id is null
  left join public.resultats_decisions rg on rg.decision_id = g.id and rg.archive_le is null and rg.resultat = 'obtenu' and g.decision = 'a_negocier'
 where d.archive_le is null
   and (d.decision = 'acceptee' or r.id is not null or g.decision = 'acceptee' or rg.id is not null);

-- ------------------------------------------------------------------ 6. Les lignes de facture au-dessus du prix de référence (051 mot pour mot, deux retouches)
--   a. les factures REFUSÉES comptent aussi (une facture a pu être refusée pour une autre raison) : « vf.statut in ('a_valider', 'acceptee', 'refusee') » ;
--   b. « toute facture pas encore acceptée (« à valider » ou refusée) est comparée au prix de référence du moment, quelle que soit sa date », pour TOUS les prix :
--      « x.statut_facture in ('a_valider', 'refusee') » remplace « p.genre = 'accepte' and x.statut_facture = 'a_valider' ». Une facture acceptée : règle de date inchangée.
create or replace view public.v_lignes_prix_reference with (security_invoker = true) as
with ponts as materialized (
  select p0.article_source_id, p0.article_reference_id, p0.coefficient
    from public.v_td_prix_ponts p0
   where p0.applique
), ref as materialized (
  select p.article_fournisseur_id, p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id,
         p.coefficient_decision, p.date_reference
    from public.v_prix_reference p
), lignes as (
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht
    from public.v_td_factures vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 offset 0) l
    left join public.fournisseurs fs on fs.siren = f.fournisseur_siren and l.article_fournisseur_id is null
    left join lateral (select a.id
                         from public.articles_fournisseur a
                        where a.fournisseur_id = fs.id
                          and ((public.normaliser_reference(l.reference_fournisseur) is not null
                                and a.reference_normalisee = public.normaliser_reference(l.reference_fournisseur))
                               or (public.normaliser_reference(l.reference_fournisseur) is null and a.reference_normalisee is null
                                   and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee))
                        order by a.id
                        limit 1) ab on l.article_fournisseur_id is null
   where vf.type_document = 'facture' and vf.statut in ('a_valider', 'acceptee', 'refusee') and not vf.date_future
), chiffres as (
  select x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture, x.article_fournisseur_id,
         p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id, p.coefficient_decision,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.montant_ht / x.quantite * p.coefficient_decision else x.montant_ht / x.quantite end as prix_facture,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.quantite / p.coefficient_decision else x.quantite end as quantite_facturee
    from lignes x
    join ref p on p.article_fournisseur_id = x.article_fournisseur_id
    left join lateral (select r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient
                         from public.rapprochements_articles r0
                        where r0.article_fournisseur_id = x.article_fournisseur_id and r0.valide_le is not null offset 0) rv on true
    left join ponts po on po.article_source_id = x.article_fournisseur_id and rv.article_fournisseur_id is null
   where (x.statut_facture in ('a_valider', 'refusee')
          or x.date_facture > p.date_reference
          or (p.genre = 'accepte' and x.date_facture = p.date_reference
              and round(p.prix_reference, 6) = (select min(round(case when t.prix_unite_reference > 0 then t.prix_unite_reference else t.prix_net end, 6))
                                                  from public.v_td_prix_lignes t
                                                 where t.article_fournisseur_id = x.article_fournisseur_id and t.date_prix = x.date_facture)))
     and coalesce(rv.article_reference_id, po.article_reference_id) is not distinct from p.article_reference_id
     and coalesce(rv.coefficient, po.coefficient) is not distinct from p.coefficient_decision
)
select c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.article_fournisseur_id,
       af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
       case when c.article_reference_id is not null and c.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
            else af.unite end as unite_prix,
       c.decision_id, c.resultat_id, c.genre, c.prix_reference, c.fixe_le, c.fixe_par, c.date_fin,
       c.prix_facture, c.quantite_facturee,
       round(c.prix_facture - c.prix_reference, 4) as ecart_unitaire,
       round((c.prix_facture - c.prix_reference) * c.quantite_facturee, 2) as ecart_montant,
       round(100 * (c.prix_facture - c.prix_reference) / c.prix_reference, 2) as ecart_pct
  from chiffres c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = c.article_reference_id
 where round(c.prix_facture, 2) > round(c.prix_reference, 2);

-- ------------------------------------------------------------------ 7. Les négociations (051 mot pour mot, deux expressions)
-- economies_an et economies_an_moyen n'existent que si le prix convenu est plus bas que le prix d'avant (le prix en hausse qui a ouvert la ligne), à 4 décimales :
-- sinon vides, jamais négatives, et rien n'entre dans les totaux par fournisseur (v_negociations_totaux somme des colonnes vides = rien).
create or replace view public.v_negociations with (security_invoker = true) as
with jour as (
  select (now() at time zone 'Europe/Paris')::date as j
), d as materialized (
  select d.id as decision_id, d.article_fournisseur_id, d.prix_decision, d.date_vue, d.article_reference_id, d.coefficient_decision, d.decide_par, d.decide_le,
         d.archive_le as decision_archivee_le
    from public.decisions_hausses d
   where d.decision = 'a_negocier'
), r as materialized (
  select r.id, r.decision_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.prix_avant, r.date_avant, r.prix_moyen_avant, r.mois_couverts_avant,
         r.saisi_par, r.saisi_le
    from public.resultats_decisions r
   where r.archive_le is null
), cartes as materialized (
  select c.article_fournisseur_id, c.quantite_periode, c.montant_periode, c.surcout_an from public.v_hausses_cartes c
), calcul as materialized (
  select s.article_fournisseur_id, s.mois_couverts, s.surcout_an_moyen, s.ecart_unitaire_moyen from public.v_hausses_calcul_surcout s
), mois as (
  -- Les mois couverts de l'espace : UN nombre (le même sur toutes les lignes de 047) ; vide si aucun article n'a de surcoût.
  select max(k.mois_couverts) as mois_couverts from calcul k
), lignes as (
  select d.*, r.id as resultat_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.saisi_par, r.saisi_le,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
         case when d.article_reference_id is not null and d.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
              else af.unite end as unite_prix,
         case when r.resultat = 'refuse' then 'refusee'
              when r.resultat = 'obtenu' and d.decision_archivee_le is null then 'negociee'
              when r.resultat = 'obtenu' then 'terminee'
              when d.decision_archivee_le is not null then 'terminee'
              else 'a_negocier' end as etat,
         (r.id is null and d.decision_archivee_le is not null) as terminee_sans_resultat,
         jr.j,
         coalesce(r.prix_avant, d.prix_decision) as prix_avant,
         coalesce(r.date_avant, d.date_vue) as date_avant,
         case when r.id is not null then r.prix_moyen_avant else nullif(round(c.montant_periode / nullif(c.quantite_periode, 0), 4), 0) end as prix_moyen_avant,
         case when r.id is not null then r.mois_couverts_avant else m.mois_couverts end as mois_couverts_avant,
         c.quantite_periode, m.mois_couverts, c.surcout_an as surcout_cartes,
         case when k.ecart_unitaire_moyen is not null then k.surcout_an_moyen end as surcout_moyen_calcul
    from d
    cross join jour jr
    cross join mois m
    left join r on r.decision_id = d.decision_id
    join public.articles_fournisseur af on af.id = d.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
    left join public.articles_reference ar on ar.id = d.article_reference_id
    left join cartes c on c.article_fournisseur_id = d.article_fournisseur_id
    left join calcul k on k.article_fournisseur_id = d.article_fournisseur_id
), chiffres as (
  select l.*,
         case when l.etat = 'terminee' then (l.decision_archivee_le at time zone 'Europe/Paris')::date end as fin_le,
         coalesce((l.saisi_le at time zone 'Europe/Paris')::date, (l.decide_le at time zone 'Europe/Paris')::date) as depuis,
         round(nullif(l.quantite_periode, 0) * 12 / l.mois_couverts, 3) as quantite_an,
         -- Une « refusée » dont la décision a été remplacée (archivée) ne garde plus de surcoût : la hausse n'est plus celle qu'on a refusée (décision prise seul).
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_cartes end as surcout_an,
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_moyen_calcul end as surcout_an_moyen,
         case when l.etat = 'negociee' and round(l.prix_avant, 4) > round(l.prix_obtenu, 4) then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' and round(l.prix_avant, 4) > round(l.prix_obtenu, 4) then
           case when l.prix_moyen_avant is not null then
             round(greatest(round(l.prix_moyen_avant, 4) - round(l.prix_obtenu, 4), 0) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end end as economies_an_moyen
    from lignes l
)
select x.decision_id, x.article_fournisseur_id, x.fournisseur_id, x.fournisseur, x.designation, x.reference_fournisseur, x.unite_prix,
       x.decide_par, x.decide_le, x.decision_archivee_le, x.resultat_id, x.resultat, x.prix_obtenu, x.date_fin, x.note, x.saisi_par, x.saisi_le,
       x.etat, x.terminee_sans_resultat, x.fin_le, x.depuis, (x.j - x.depuis)::integer as jours_depuis,
       (x.etat = 'a_negocier' and x.j - x.depuis > 14) as en_retard,
       x.prix_avant, x.date_avant, x.prix_moyen_avant, x.mois_couverts_avant,
       x.quantite_periode, x.mois_couverts, x.quantite_an,
       x.surcout_an, x.surcout_an_moyen, x.economies_an, x.economies_an_moyen,
       case when x.etat = 'negociee' then x.economies_an when x.etat in ('a_negocier', 'refusee') then x.surcout_an end as en_jeu_an,
       case when x.etat = 'negociee' then x.economies_an_moyen when x.etat in ('a_negocier', 'refusee') then x.surcout_an_moyen end as en_jeu_an_moyen,
       case when x.etat = 'negociee' then 'economies' when x.etat in ('a_negocier', 'refusee') then 'surcout' end as genre_en_jeu,
       x.article_reference_id as reference_decision_id
  from chiffres x;

-- ------------------------------------------------------------------ 8. Décider (043 + le prix de référence d'avant gardé)
-- Pour « a_negocier » : reference_gardee_decision_id = le porteur de la décision en cours, SEULEMENT si la référence et le coefficient du porteur sont ceux de la
-- nouvelle décision (les unités se comparent) ; sinon vide. Pour « acceptee » et « changer_fournisseur » : vide. Rien d'autre ne change.
create or replace function public.decider_hausse(p_article_fournisseur_id uuid, p_decision text, p_date_prix_vu date, p_prix_vu numeric,
                                                 p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_e record; v_d public.decisions_hausses%rowtype; v_p public.decisions_hausses%rowtype; v_trouve boolean; v_id uuid; v_garde uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Décision sur une hausse : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_decision is null or not (p_decision = any (public.liste_decisions_hausse())) then
    raise exception 'Décision inconnue (Acceptée, À négocier ou Changer de fournisseur)' using errcode = 'P0001', detail = 'decision_inconnue';
  end if;
  -- Deux décisions du même article passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || p_article_fournisseur_id::text, 0));
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  select e.* into v_e from public.v_hausses_etat e where e.article_fournisseur_id = p_article_fournisseur_id;
  if not found or not v_e.en_hausse then
    raise exception 'Ce prix n''est plus en hausse sur 12 mois' using errcode = 'P0001', detail = 'pas_en_hausse';
  end if;
  if p_date_prix_vu is distinct from v_e.date_dernier or p_prix_vu is null
     or abs(round(v_e.prix_dernier, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null
   for update;
  v_trouve := found;
  if v_trouve and v_d.decision = p_decision and not v_e.a_traiter then
    return v_d.id;   -- double clic : rien d'écrit
  end if;
  -- 052 : « À négocier » garde le prix de référence d'avant (le porteur de la décision en cours), si les unités se comparent (même référence, même coefficient).
  v_garde := null;
  if p_decision = 'a_negocier' and v_trouve then
    select p.* into v_p from public.decisions_hausses p where p.id = public.porteur_reference(v_d.id);
    if found and v_p.article_reference_id is not distinct from v_e.article_reference_id and v_p.coefficient_decision is not distinct from v_e.coefficient then
      v_garde := v_p.id;
    end if;
  end if;
  if v_trouve then
    perform set_config('app.archivage_hausse', v_d.id::text, true);
    update public.decisions_hausses set archive_le = now() where id = v_d.id;
    perform set_config('app.archivage_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'nouvelle décision'));
  end if;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id, reference_gardee_decision_id)
  values (p_article_fournisseur_id, p_decision, v_e.prix_dernier, v_e.date_dernier, v_e.article_reference_id, v_e.coefficient,
          btrim(p_qui), p_qui_id, case when v_trouve then v_d.id end, v_garde)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', p_article_fournisseur_id, 'decision', p_decision, 'prix_decision', v_e.prix_dernier,
                       'date_prix_decision', v_e.date_dernier, 'variation_pct', v_e.variation_pct, 'remplace_id', case when v_trouve then v_d.id end));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 9. Noter un résultat (048, nouvelle signature)
-- Refus (P0001, detail), dans l'ordre : qui_obligatoire, resultat_inconnu ; (verrou) ; decision_introuvable, decision_changee, pas_a_negocier ;
-- somme_negative (une somme plus petite que 0) ; obtenu : prix_manquant (vide, nul ou négatif : un accord a TOUJOURS un prix convenu, changé ou non) ;
-- refuse : prix_inutile (prix, date de fin ou somme donnés). PLUS de refus « pas une baisse » (prix_pas_plus_bas) ni « date de fin passée » (date_fin_passee) :
-- l'écran avertit, il ne bloque pas. Une somme à 0 s'écrit vide ; elle est arrondie au centime.
-- Double clic : un résultat en cours avec EXACTEMENT les mêmes valeurs (résultat, prix à 4 décimales, date de fin, note, somme au centime) → son identifiant.
-- Corriger : comme avant, un nouveau résultat archive l'ancien, tant que la décision est en cours (la dernière de l'article).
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
  return v_id;
end $$;

-- ------------------------------------------------------------------ 10. Les deux gestes nouveaux
-- 10.1 « À négocier » depuis une ligne de facture. Refus (P0001, detail), dans l'ordre (modèle accepter_prix_ligne, 051) : qui_obligatoire ; ligne_introuvable ;
-- pas_de_depassement (la ligne n'est pas dans v_lignes_prix_reference) ; (verrou de l'article, puis relecture) ; prix_change (le prix vu n'est plus le prix facturé,
-- tolérance 0,0001 sur 4 décimales). Elle marche quel que soit le prix de référence, et sur une facture « à valider », acceptée ou refusée.
-- Si la décision en cours est déjà « a_negocier » ET (sans résultat en cours, OU née de cette même facture) : son identifiant, rien d'écrit (double clic, autre
-- facture du même article). Sinon : la décision en cours est archivée (elle passe « Terminée ») et une NOUVELLE « a_negocier » est écrite :
--   prix = le prix le plus haut de l'article sur la facture ; date_vue = la plus récente de la date de la facture et de la date du prix de référence (comme
--   accepter_prix_ligne) ; référence et coefficient = ceux de la décision en cours ; reference_gardee_decision_id = son porteur ; facture et ligne d'origine ;
--   prix facturé (le plus haut), quantité (la somme), écart demandé (la somme des écarts) : chiffres LUS dans v_lignes_prix_reference, copiés, jamais recalculés.
-- Deux lignes de journal (archiver, creation). La facture n'est JAMAIS touchée.
create or replace function public.mettre_a_negocier_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_d public.decisions_hausses%rowtype; v_id uuid; v_date date; v_quantite numeric; v_ecart numeric; v_prix numeric; v_garde uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'À négocier : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- Le verrou de decider_hausse (deux décisions du même article passent l'une après l'autre), puis la ligne RELUE sous le verrou.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || v_x.article_fournisseur_id::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d where d.id = v_x.decision_id and d.archive_le is null for update;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if v_d.decision = 'a_negocier'
     and (v_d.facture_origine_id is not distinct from v_facture
          or not exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null)) then
    return v_d.id;   -- déjà à négocier (double clic, autre facture du même article, ou second clic sur la même facture) : rien d'écrit
  end if;
  -- Toutes les lignes de CET article au-dessus du prix, sur CETTE facture (une seule le plus souvent).
  select sum(x.quantite_facturee), sum(x.ecart_montant), max(x.prix_facture) into v_quantite, v_ecart, v_prix
    from public.v_lignes_prix_reference x
   where x.facture_id = v_facture and x.article_fournisseur_id = v_x.article_fournisseur_id;
  -- La date du prix vu : celle de la facture, jamais plus tôt que la date du prix de référence (lue AVANT l'archivage).
  select greatest(v_x.date_facture, p.date_reference) into v_date from public.v_prix_reference p where p.decision_id = v_d.id;
  v_date := coalesce(v_date, v_x.date_facture);
  if v_prix is null or v_quantite is null or v_ecart is null then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  v_garde := public.porteur_reference(v_d.id);
  perform set_config('app.archivage_hausse', v_d.id::text, true);
  update public.decisions_hausses set archive_le = now() where id = v_d.id;
  perform set_config('app.archivage_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'à négocier depuis une facture'));
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id, reference_gardee_decision_id, facture_origine_id, ligne_origine_id,
                                        prix_facture_origine, quantite_origine, ecart_demande)
  values (v_d.article_fournisseur_id, 'a_negocier', v_prix, v_date, v_d.article_reference_id, v_d.coefficient_decision,
          btrim(p_qui), p_qui_id, v_d.id, v_garde, v_facture, p_ligne_id, v_prix, v_quantite, v_ecart)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', v_d.article_fournisseur_id, 'decision', 'a_negocier', 'prix_decision', v_prix, 'date_prix_decision', v_date,
                       'facture_id', v_facture, 'ligne_id', p_ligne_id, 'prix_reference_avant', v_x.prix_reference, 'quantite', v_quantite,
                       'ecart_demande', v_ecart, 'reference_gardee_decision_id', v_garde, 'remplace_id', v_d.id));
  return v_id;
end $$;

-- 10.2 « C'est fait, je l'ai contacté » : la ligne « à négocier » passe « en discussion » (la date et la personne sont notées sur la décision).
-- Refus (P0001, detail), dans l'ordre : qui_obligatoire ; (verrou, le même que noter_resultat_decision) ; decision_introuvable ; decision_changee (la décision a été
-- remplacée) ; pas_a_negocier. Déjà contactée, ou résultat déjà noté : son identifiant, rien d'écrit (rejouable sans effet). Pas obligatoire : on peut noter un résultat
-- directement. Journal : une ligne « modification ».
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
  if v_d.contacte_le is not null
     or exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null) then
    return v_d.id;   -- déjà contactée, ou résultat déjà noté : rien d'écrit
  end if;
  perform set_config('app.contact_hausse', v_d.id::text, true);
  update public.decisions_hausses set contacte_le = now(), contacte_par = btrim(p_qui), contacte_par_id = p_qui_id where id = v_d.id;
  perform set_config('app.contact_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'fournisseur contacté'));
  return v_d.id;
end $$;

-- ------------------------------------------------------------------ 11. La lecture de tout ce qui est nouveau
-- Une ligne par décision « a_negocier », en cours ou archivée. Elle lit SEULEMENT decisions_hausses, resultats_decisions et factures (aucune autre vue).
-- etat, dans cet ordre : terminee (décision archivée : remplacée par une décision plus récente) ; refusee (résultat « refuse » en cours) ; accord (résultat « obtenu »
-- en cours) ; en_discussion (fournisseur contacté) ; a_negocier. prix_reference_garde = le prix de référence d'avant, lu par le pointeur (acceptée, ou accord).
create or replace view public.v_discussions with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id,
       case when d.archive_le is not null then 'terminee'
            when r.resultat = 'refuse' then 'refusee'
            when r.resultat = 'obtenu' then 'accord'
            when d.contacte_le is not null then 'en_discussion'
            else 'a_negocier' end as etat,
       d.archive_le as decision_archivee_le, d.decide_par, d.decide_le, d.prix_decision, d.contacte_le, d.contacte_par,
       d.facture_origine_id, f.numero as facture_origine_numero,
       coalesce(f.date_facture, (f.created_at at time zone 'Europe/Paris')::date) as facture_origine_date,
       d.ligne_origine_id, d.prix_facture_origine, d.quantite_origine, d.ecart_demande,
       case when g.decision = 'acceptee' then g.prix_decision else rg.prix_obtenu end as prix_reference_garde,
       r.id as resultat_id, r.resultat, r.prix_obtenu, r.somme_remboursee
  from public.decisions_hausses d
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null
  left join public.decisions_hausses g on g.id = d.reference_gardee_decision_id
  left join public.resultats_decisions rg on rg.decision_id = g.id and rg.archive_le is null and rg.resultat = 'obtenu' and g.decision = 'a_negocier'
  left join public.factures f on f.id = d.facture_origine_id
 where d.decision = 'a_negocier';

-- L'historique des sommes remboursées (tous les résultats, archives comprises), pour la table des négociations.
create or replace view public.v_discussions_resultats with (security_invoker = true) as
select r.id, r.decision_id, r.somme_remboursee, r.archive_le
  from public.resultats_decisions r;

-- ------------------------------------------------------------------ 12. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- Les vues refaites gardent leurs droits (« create or replace » ne les change pas) ; redits pour un rejeu après un retour arrière. Les trois rôles lisent, jamais public.
revoke all on public.v_prix_reference, public.v_lignes_prix_reference, public.v_negociations, public.v_discussions, public.v_discussions_resultats
  from public, porte, robot_reflets, indicateurs;
grant select on public.v_prix_reference, public.v_lignes_prix_reference, public.v_negociations, public.v_discussions, public.v_discussions_resultats
  to porte, robot_reflets, indicateurs;

do $$
declare f text;
begin
  -- porteur_reference : une lecture, comme les fonctions de liste.
  execute 'revoke all on function public.porteur_reference(uuid) from public';
  execute 'grant execute on function public.porteur_reference(uuid) to porte, robot_reflets, indicateurs';
  execute 'revoke all on function public.decisions_hausses_garde() from public';
  execute 'grant execute on function public.decisions_hausses_garde() to porte, robot_reflets, indicateurs';
  -- Les gestes d'une personne : par la porte SEULEMENT (modèle 043, 048 et 051), jamais n8n.
  foreach f in array array['noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)', 'mettre_a_negocier_ligne(uuid, numeric, text, uuid)',
                           'noter_contact_decision(uuid, text, uuid)', 'decider_hausse(uuid, text, date, numeric, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 13. Le mode d'emploi (un cas pour CHAQUE colonne nouvelle : le test 14 échoue sinon)
select public.remplir_mode_emploi();

create or replace function pg_temp.cas_052(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Chaque colonne nouvelle : « non » (une décision ne se modifie pas ; le contact se note avec « C'est fait, je l'ai contacté »).
select pg_temp.cas_052('decisions_hausses', c, case when c in ('prix_facture_origine', 'ecart_demande') then 'comptable' else 'saisi' end, 'non',
         'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec le bouton « À négocier » (Prix et hausses ou une facture).')
  from unnest(array['reference_gardee_decision_id', 'facture_origine_id', 'ligne_origine_id', 'prix_facture_origine', 'quantite_origine', 'ecart_demande']) c;
select pg_temp.cas_052('decisions_hausses', c, 'saisi', 'non',
         'Le contact avec le fournisseur se note avec le bouton « C''est fait, je l''ai contacté » (Négociations).')
  from unnest(array['contacte_le', 'contacte_par', 'contacte_par_id']) c;
select pg_temp.cas_052('resultats_decisions', 'somme_remboursee', 'comptable', 'non',
         'Le résultat d''une négociation ne se modifie pas : on en note un nouveau avec le bouton « Noter le résultat » (l''ancien reste dans l''historique).');

select public.structure_fin();
-- 050 : chaque espace connu reçoit sa copie du registre et du mode d'emploi.
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
