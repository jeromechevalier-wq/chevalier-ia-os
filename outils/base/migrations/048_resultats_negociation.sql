-- 048 : le RÉSULTAT des négociations des hausses (négociation des hausses, partie 1, décisions de Jérôme du 01/12/2026). Installée dans l'espace pilote le 01/12/2026.
-- À installer APRÈS 047 (elle lit decisions_hausses de 043, v_hausses_cartes de 046 et v_hausses_calcul_surcout de 047 ; refus sinon).
--
-- Le besoin : sur une décision « À négocier » (043), une personne note le résultat de son appel au fournisseur : « J'ai obtenu un prix » (le prix obtenu,
-- une date de fin facultative, une note) ou « Refusé ». La base garde TOUT l'historique (un nouveau résultat archive l'ancien, rien n'est effacé), calcule
-- l'état de chaque négociation (À négocier, Négociée, Terminée, Refusée) et les économies obtenues sur un an, en deux montants (au dernier prix, au prix
-- moyen sur N mois), comme le surcoût de 047. Une porte par action : l'écran, l'assistant (MCP) et n8n (refusé : c'est le geste d'une personne) passent par
-- le service des Achats (functions/src/base/achats-base.js, action noter_resultat_decision).
--
-- Ce que fait ce fichier :
--   1. liste_resultats_decision() : obtenu, refuse (liste fermée, règle 25). La partie 2 (contestation) l'allongera.
--   2. table resultats_decisions (source, nom générique) : un résultat EN COURS au plus par décision (index unique), l'historique gardé (archive_le).
--      Un résultat ne se modifie jamais : on en note un nouveau (l'ancien est archivé, remplace_id les relie). Garde (modèle 043) :
--        - à l'insertion : seulement par noter_resultat_decision (réglage local app.resultat_par_fonction) ; l'heure (saisi_le) vient de la base ;
--        - à la modification : seul archive_le passe de vide à rempli, pour la ligne nommée par app.archivage_resultat. Refus « resultat_fige ».
--      Les prix « avant » (dernier prix et date de la décision, prix moyen et mois couverts du jour où le résultat est noté) sont COPIÉS, jamais recalculés.
--   3. noter_resultat_decision(décision, résultat, prix obtenu, date de fin, note, qui, qui_id) : la seule façon d'écrire.
--   4. vues (security_invoker) : v_resultats_decisions (tout l'historique, pour l'export), v_negociations (une ligne par décision « À négocier », en cours ET
--      archivée : une négociation fermée reste dans le tableau), v_negociations_a_traiter (compteur du menu : elle ne lit QUE les deux tables),
--      v_negociations_totaux (par fournisseur et pour tout l'espace).
--   5. registre, listes fermées, journal, par où, identifiant figé, droits, mode d'emploi.
-- AUCUNE vue existante n'est modifiée (ni v_hausses_etat, ni v_hausses_cartes, ni les vues de 047) : rien n'est recopié.
--
-- Les mois couverts (nombre de mois réellement couverts par les achats de l'espace, 046) : UN nombre par espace, lu dans 047 :
-- max(mois_couverts) de v_hausses_calcul_surcout. TROU CONNU, écrit en clair : un espace où AUCUN article n'a de surcoût (aucun groupe d'articles comparé)
-- n'a pas de mois couverts ; alors quantite_an, economies_an, economies_an_moyen et mois_couverts_avant sont vides, et l'écran et l'assistant disent
-- « pas assez de données pour le calculer (aucun groupe d'articles comparé pour l'instant) ». Ligne dans .github/A-FAIRE.md.
--
-- Après la date de fin : la négociation passe « Terminée », ses économies ne sont plus comptées (Q44). ÉCART AVEC LA DÉCISION Q23, REPOUSSÉ : l'article ne
-- revient PAS tout seul « à traiter » dans Hausses de prix quand le prix remonte entre le prix négocié et le prix décidé (v_hausses_etat n'est pas touchée ;
-- la règle de 043 continue de jouer seule : il revient si son prix dépasse le prix DÉCIDÉ). Écrit dans la PR et dans .github/A-FAIRE.md.
--
-- Les calculs (règle « calculs simples » du 01/12/2026) : des écarts, une multiplication par une quantité, × 12 ÷ mois couverts, des sommes. Ce qui n'est pas
-- tout simple, à dire à Jérôme : v_negociations se pose PAR-DESSUS deux vues déjà calculées (v_hausses_cartes et v_hausses_calcul_surcout), lues chacune UNE
-- fois (CTE « materialized ») : un empilement de vues, donc un risque de lenteur. Garde-fous : le compteur du menu ne passe pas par cet empilement ; test de
-- vitesse (test 49, NG-11 : moins de 2 s sur le jeu à volume du test 45 ; délai de la porte : 10 s).
--   economies_an        = (prix avant − prix obtenu) × quantité de la période × 12 ÷ mois couverts, arrondi au centime ;
--   economies_an_moyen  = max(prix moyen avant − prix obtenu, 0) × quantité × 12 ÷ mois couverts (jamais négatif ; vide sans prix moyen avant).
--   Le prix moyen « avant » est celui du jour où le résultat est noté (043 ne l'a pas gardé au clic « Négocier ») : si des factures au nouveau prix arrivent
--   avant, il baisse un peu et les économies « au prix moyen » sont un peu SOUS-estimées (prudent).
-- Exemple (scénario des dessins, 12 mois couverts) : Ciment, dernier prix 105 € (prix moyen 101 €), obtenu 95 €, 120 palettes : 1 200 € et 720 € par an.
--
-- Le prix obtenu est dans l'unité du prix de la décision (unité de référence quand l'article est rapproché avec un coefficient : unite_prix).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 047. Rejouable.
-- Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application, decisions_hausses en ShareRowExclusive
-- (les clés étrangères ; les lectures passent).
-- Prouvé par le test 49_negociations.sql (et tester-porte.mjs, NG-P1 à NG-P5).
-- Retour arrière : scripts/048-revenir.sql (retire les vues et la fonction ; garde la table et ses lignes). ORDRE : 049-revenir (s'il existe), 048-revenir,
-- 047-revenir (qui refuse tant que 048 est là), 046-revenir, 044-revenir, 043-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.decisions_hausses') is null or to_regprocedure('public.liste_decisions_hausse()') is null then
    raise exception '048 demande la migration 043 (decisions_hausses)';
  end if;
  if to_regclass('public.v_hausses_cartes') is null or pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'couverture' then
    raise exception '048 demande la migration 046 (v_hausses_cartes avec les mois couverts)';
  end if;
  if to_regclass('public.v_hausses_calcul_surcout') is null then
    raise exception '048 demande la migration 047 (v_hausses_calcul_surcout)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.resultats_decisions') is null then
    lock table public.decisions_hausses in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée des résultats
create or replace function public.liste_resultats_decision() returns text[] language sql immutable as $$
  select array['obtenu', 'refuse']
$$;

-- ------------------------------------------------------------------ 2. La table des résultats
create table if not exists public.resultats_decisions (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null,
  resultat text not null,
  prix_obtenu numeric,
  date_fin date,
  note text,
  -- Copiés au moment du résultat, jamais recalculés (Q30).
  prix_avant numeric not null check (prix_avant > 0),
  date_avant date not null,
  prix_moyen_avant numeric check (prix_moyen_avant is null or prix_moyen_avant > 0),
  mois_couverts_avant numeric check (mois_couverts_avant is null or mois_couverts_avant > 0),
  saisi_par text not null,
  saisi_par_id uuid,
  saisi_le timestamptz not null default now(),
  remplace_id uuid,
  -- « J'ai obtenu un prix » : un prix plus grand que 0 ; « Refusé » : ni prix ni date de fin.
  constraint resultats_decisions_prix_coherent check ((resultat = 'obtenu' and prix_obtenu is not null and prix_obtenu > 0)
                                                     or (resultat <> 'obtenu' and prix_obtenu is null and date_fin is null)),
  constraint resultats_decisions_note_pleine check (note is null or char_length(btrim(note)) > 0)
);
select public.poser_socle('resultats_decisions');
select public.poser_par_ou('resultats_decisions');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.resultats_decisions'::regclass and conname = 'resultats_decisions_decision_fk') then
    alter table public.resultats_decisions add constraint resultats_decisions_decision_fk
      foreign key (espace_id, decision_id) references public.decisions_hausses (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.resultats_decisions'::regclass and conname = 'resultats_decisions_remplace_fk') then
    alter table public.resultats_decisions add constraint resultats_decisions_remplace_fk
      foreign key (espace_id, remplace_id) references public.resultats_decisions (espace_id, id);
  end if;
end $$;
-- Un résultat EN COURS au plus par décision ; l'historique d'une décision se lit vite.
create unique index if not exists resultats_decisions_un_en_cours on public.resultats_decisions (espace_id, decision_id) where archive_le is null;
create index if not exists resultats_decisions_historique on public.resultats_decisions (espace_id, decision_id, saisi_le desc);

-- La garde : à l'insertion, seulement par noter_resultat_decision (et l'heure vient de la base) ; ensuite, seul l'archivage demandé par cette fonction.
create or replace function public.resultats_decisions_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.resultat_par_fonction', true), '') <> 'oui' then
      raise exception 'Le résultat d''une négociation se note seulement avec le bouton « Noter le résultat de la négociation »'
        using errcode = 'P0001', detail = 'resultat_par_bouton';
    end if;
    new.saisi_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_resultat', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  raise exception 'Le résultat d''une négociation ne se modifie pas : on en note un nouveau (l''ancien reste dans l''historique)'
    using errcode = 'P0001', detail = 'resultat_fige';
end $$;
drop trigger if exists ab_resultats_decisions_garde on public.resultats_decisions;
create trigger ab_resultats_decisions_garde before insert or update on public.resultats_decisions
  for each row execute function public.resultats_decisions_garde();

-- ------------------------------------------------------------------ 3. Noter un résultat (la seule écriture)
-- Refus (P0001, detail), dans l'ordre : qui_obligatoire, resultat_inconnu ; (verrou) ; decision_introuvable, decision_changee (la décision a été remplacée),
-- pas_a_negocier ; obtenu : prix_manquant, prix_pas_plus_bas (pas sous le prix de la décision, à 4 décimales), date_fin_passee (avant aujourd'hui, jour de
-- Paris) ; refuse : prix_inutile (prix ou date de fin donnés).
-- Double clic : un résultat en cours avec EXACTEMENT les mêmes valeurs (résultat, prix à 4 décimales, date de fin, note) → son identifiant, rien d'écrit.
-- Journal : le journal du socle (zz_socle_journal) garde chaque ligne ENTIÈRE, note comprise, comme pour toutes les tables (décision de Jérôme du 04/10/2026 :
-- on garde tout). Les lignes « creation » et « archiver » écrites ici disent en plus le geste et ses chiffres, avec la longueur de la note (note_longueur).
create or replace function public.noter_resultat_decision(p_decision_id uuid, p_resultat text, p_prix_obtenu numeric, p_date_fin date, p_note text,
                                                          p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_r public.resultats_decisions%rowtype; v_trouve boolean; v_id uuid; v_note text;
  v_jour date := (now() at time zone 'Europe/Paris')::date; v_prix_moyen numeric; v_mois numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Résultat d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_resultat is null or not (p_resultat = any (public.liste_resultats_decision())) then
    raise exception 'Résultat inconnu (J''ai obtenu un prix, ou Refusé)' using errcode = 'P0001', detail = 'resultat_inconnu';
  end if;
  -- Deux résultats de la même décision passent l'un après l'autre.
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
  if p_resultat = 'obtenu' then
    if p_prix_obtenu is null or p_prix_obtenu <= 0 then
      raise exception 'Le prix obtenu est obligatoire' using errcode = 'P0001', detail = 'prix_manquant';
    end if;
    if round(p_prix_obtenu, 4) >= round(v_d.prix_decision, 4) then
      raise exception 'Ce n''est pas une baisse : choisis Refusé' using errcode = 'P0001', detail = 'prix_pas_plus_bas';
    end if;
    if p_date_fin is not null and p_date_fin < v_jour then
      raise exception 'La date de fin est déjà passée' using errcode = 'P0001', detail = 'date_fin_passee';
    end if;
  elsif p_prix_obtenu is not null or p_date_fin is not null then
    raise exception 'Refusé : ni prix obtenu ni date de fin' using errcode = 'P0001', detail = 'prix_inutile';
  end if;
  v_note := case when char_length(btrim(coalesce(p_note, ''))) = 0 then null else p_note end;
  select r.* into v_r from public.resultats_decisions r where r.decision_id = p_decision_id and r.archive_le is null for update;
  v_trouve := found;
  if v_trouve and v_r.resultat = p_resultat and round(v_r.prix_obtenu, 4) is not distinct from round(p_prix_obtenu, 4)
     and v_r.date_fin is not distinct from p_date_fin and v_r.note is not distinct from v_note then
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
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, date_fin, note, prix_avant, date_avant, prix_moyen_avant, mois_couverts_avant,
                                          saisi_par, saisi_par_id, remplace_id)
  values (p_decision_id, p_resultat, p_prix_obtenu, p_date_fin, v_note, v_d.prix_decision, v_d.date_vue, nullif(v_prix_moyen, 0), v_mois,
          btrim(p_qui), p_qui_id, case when v_trouve then v_r.id end)
  returning id into v_id;
  perform set_config('app.resultat_par_fonction', '', true);
  perform public.journaliser_modification('resultats_decisions', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('decision_id', p_decision_id, 'resultat', p_resultat, 'prix_obtenu', p_prix_obtenu, 'date_fin', p_date_fin,
                       'prix_avant', v_d.prix_decision, 'prix_moyen_avant', nullif(v_prix_moyen, 0), 'note_longueur', char_length(coalesce(v_note, '')),
                       'remplace_id', case when v_trouve then v_r.id end));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 4. Les vues
-- 4.1 L'historique complet des résultats (archives comprises), pour l'export du module.
create or replace view public.v_resultats_decisions with (security_invoker = true) as
select r.id, r.decision_id, d.article_fournisseur_id, af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur,
       af.designation, af.reference as reference_fournisseur, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.prix_avant, r.date_avant, r.prix_moyen_avant,
       r.mois_couverts_avant, r.saisi_par, r.saisi_le, r.par_ou, r.remplace_id, r.archive_le, r.archive_par
  from public.resultats_decisions r
  join public.decisions_hausses d on d.id = r.decision_id
  join public.articles_fournisseur af on af.id = d.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id;

-- 4.2 Les négociations : une ligne par décision « À négocier » (en cours ET archivée). État :
--   a_negocier : décision en cours, aucun résultat en cours ;
--   negociee   : « obtenu » en cours, décision en cours, date de fin vide ou pas encore passée (jour de Paris) ;
--   terminee   : « obtenu » en cours ET (date de fin passée OU décision archivée) ; OU décision archivée sans résultat (terminee_sans_resultat) ;
--   refusee    : « refuse » en cours (même si la décision est archivée ensuite).
-- Prix « avant » : ceux du résultat quand il y en a un ; sinon le prix et la date de la DÉCISION (ce que le résultat figera), le prix moyen d'aujourd'hui
-- (v_hausses_cartes) et les mois couverts d'aujourd'hui (047). Volumes : ceux d'aujourd'hui (v_hausses_cartes).
-- Surcoût (À négocier et Refusée) : surcout_an de v_hausses_cartes tel quel ; surcout_an_moyen de 047 quand il existe. Économies : Négociée seulement.
-- « En jeu » (Q48) : les économies pour une négociée, le surcoût pour une à négocier ou une refusée, rien pour une terminée.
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
              when r.resultat = 'obtenu' and d.decision_archivee_le is null and (r.date_fin is null or r.date_fin >= jr.j) then 'negociee'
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
         case when l.etat = 'terminee' then least(case when l.date_fin < l.j then l.date_fin end, (l.decision_archivee_le at time zone 'Europe/Paris')::date) end as fin_le,
         coalesce((l.saisi_le at time zone 'Europe/Paris')::date, (l.decide_le at time zone 'Europe/Paris')::date) as depuis,
         round(nullif(l.quantite_periode, 0) * 12 / l.mois_couverts, 3) as quantite_an,
         -- Une « refusée » dont la décision a été remplacée (archivée) ne garde plus de surcoût : la hausse n'est plus celle qu'on a refusée (décision prise seul).
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_cartes end as surcout_an,
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_moyen_calcul end as surcout_an_moyen,
         case when l.etat = 'negociee' then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' then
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

-- 4.3 Le compteur du menu : il ne lit QUE les deux tables (relu à chaque page : jamais l'empilement de vues). Mêmes lignes que l'état « a_negocier » de
-- v_negociations (vérifié par le test 49).
create or replace view public.v_negociations_a_traiter with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, af.fournisseur_id,
       ((now() at time zone 'Europe/Paris')::date - (d.decide_le at time zone 'Europe/Paris')::date) > 14 as en_retard
  from public.decisions_hausses d
  join public.articles_fournisseur af on af.id = d.article_fournisseur_id
 where d.decision = 'a_negocier' and d.archive_le is null
   and not exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null);

-- 4.4 Les totaux : par fournisseur, et une ligne pour tout l'espace (total = vrai). Sommes simples sur v_negociations.
create or replace view public.v_negociations_totaux with (security_invoker = true) as
select n.fournisseur_id, n.fournisseur, grouping(n.fournisseur_id, n.fournisseur) <> 0 as total,
       count(*) filter (where n.etat = 'a_negocier')::integer as nb_a_negocier,
       sum(n.surcout_an) filter (where n.etat = 'a_negocier') as surcout_a_negocier_an,
       sum(n.surcout_an_moyen) filter (where n.etat = 'a_negocier') as surcout_a_negocier_an_moyen,
       count(*) filter (where n.etat = 'negociee')::integer as nb_negociees,
       case when grouping(n.fournisseur_id, n.fournisseur) <> 0
            then count(distinct n.fournisseur_id) filter (where n.etat = 'negociee')::integer end as nb_fournisseurs_negocies,
       sum(n.economies_an) filter (where n.etat = 'negociee') as economies_an,
       sum(n.economies_an_moyen) filter (where n.etat = 'negociee') as economies_an_moyen,
       count(*) filter (where n.etat = 'negociee' and (n.economies_an is null or n.economies_an_moyen is null))::integer as nb_sans_economies
  from public.v_negociations n
 group by grouping sets ((n.fournisseur_id, n.fournisseur), ());

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 5. Registre et listes (comme 043)
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('resultats_decisions', 'source', null, null, false,
   'Le résultat noté par une personne après une négociation (prix obtenu, avec une date de fin et une note facultatives, ou refusé), sur une décision « À négocier ». Un résultat ne se modifie pas : un nouveau archive l''ancien.',
   'Un résultat ne se modifie pas : un nouveau archive l''ancien (un seul en cours par décision, index unique).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('resultats_decisions');
select public.poser_contrainte_liste('resultats_decisions', 'resultats_decisions_resultat_liste', 'resultat = any (public.liste_resultats_decision())');
-- La personne qui note le résultat : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('resultats_decisions', 'resultats_decisions_saisi_par_liste', 'public.est_personne_valide(saisi_par)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('resultats_decisions');

-- ------------------------------------------------------------------ 6. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- porte : lit, ajoute, et peut seulement archiver (archive_le ; la garde n'accepte que l'archivage demandé par noter_resultat_decision).
-- robot_reflets (n8n) et indicateurs : lisent seulement.
revoke all on public.resultats_decisions from public, porte, robot_reflets, indicateurs;
grant select, insert on public.resultats_decisions to porte;
grant update (archive_le) on public.resultats_decisions to porte;
grant select on public.resultats_decisions to robot_reflets, indicateurs;

revoke all on public.v_resultats_decisions, public.v_negociations, public.v_negociations_a_traiter, public.v_negociations_totaux
  from public, porte, robot_reflets, indicateurs;
grant select on public.v_resultats_decisions, public.v_negociations, public.v_negociations_a_traiter, public.v_negociations_totaux
  to porte, robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['liste_resultats_decision()', 'resultats_decisions_garde()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Noter un résultat : geste d'une personne, par la porte SEULEMENT (modèle 043).
  execute 'revoke all on function public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid) to porte';
end $$;

-- ------------------------------------------------------------------ 7. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le résultat d''une négociation se note avec le bouton « Noter le résultat de la négociation » (Prix et hausses ou Négociations).'
 where objet = 'resultats_decisions';

create or replace function pg_temp.cas_048(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Chaque champ : « non » (un résultat ne se modifie pas ; l'archivage se fait seulement en notant un nouveau résultat).
select pg_temp.cas_048('resultats_decisions', c, case when c in ('prix_obtenu', 'prix_avant', 'prix_moyen_avant') then 'comptable' else 'saisi' end, 'non',
         'Le résultat d''une négociation ne se modifie pas : on en note un nouveau avec le bouton « Noter le résultat de la négociation » (l''ancien reste dans l''historique).')
  from unnest(array['decision_id', 'resultat', 'prix_obtenu', 'date_fin', 'note', 'prix_avant', 'date_avant', 'prix_moyen_avant', 'mois_couverts_avant',
                    'remplace_id', 'archive_le']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
