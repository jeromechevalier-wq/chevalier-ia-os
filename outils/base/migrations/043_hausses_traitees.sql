-- 043 : les hausses TRAITÉES (Achats, Tableau de bord > Prix et hausses, idée 13, proposition A validée par Jérôme le 30/11/2026).
-- PLAN : pas encore appliquée. À installer APRÈS 039 (041 et 042 viennent d'autres chantiers : 043 n'en dépend pas).
--
-- Le besoin : sur la carte d'un article en hausse, une personne dit ce qu'elle en fait : « Acceptée », « À négocier » ou « Changer de fournisseur ».
-- La décision vaut pour LE PRIX VU (prix et date du dernier achat, référence et coefficient du rapprochement) : si le prix remonte encore, si le
-- rapprochement change ou si la fenêtre de 12 mois glisse au-delà du prix décidé, l'article redevient « à traiter ».
-- Une porte par action : la règle est ICI ; l'écran, l'assistant (MCP) et n8n passent par le service des Achats (functions/src/base/achats-base.js).
-- n8n n'a PAS le droit de décider (RPC_INTERDITES_N8N) : une décision est le geste d'une personne.
--
-- Ce que fait ce fichier :
--   1. liste_decisions_hausse() : acceptee, a_negocier, changer_fournisseur (liste fermée, règle 25).
--   2. table decisions_hausses (source, nom générique) : une décision EN COURS au plus par article (index unique), l'historique gardé (archive_le).
--      Une décision ne se modifie jamais : on en prend une nouvelle (l'ancienne est archivée, remplace_id la relie). Gardes :
--        - à l'insertion : seulement par decider_hausse (réglage local app.hausse_par_fonction, modèle 036) ; l'heure (decide_le) vient de la base ;
--        - à la modification : seul archive_le passe de vide à rempli, et seulement pour la ligne nommée par le réglage local app.archivage_hausse
--          (posé par decider_hausse) ; désarchiver est refusé. Refus « decision_figee ».
--   3. vue v_hausses_etat (security_invoker) : par article acheté sur 12 mois, premier et dernier prix (par jour, pondéré par les quantités, en unité de
--      référence quand l'article est rapproché), variation, « en hausse », la décision en cours et « à traiter ». UNE lecture de v_td_prix_lignes.
--   4. vue v_hausses_a_traiter : les articles de poids A à traiter, avec leurs noms (pour le compteur du menu, PR suivante, et l'assistant).
--   5. vue v_decisions_hausses : tout l'historique (archives comprises), avec les noms (pour l'export du module).
--   6. decider_hausse(article, décision, date du prix vu, prix vu, qui, qui_id) : la seule façon d'écrire.
--   7. registre, listes fermées, journal, par où, identifiant figé, droits (redits APRÈS 007), mode d'emploi.
-- Aucune ligne existante n'est réécrite ; aucune autre table n'est modifiée (sauf les clés étrangères posées sur la nouvelle table).
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 039.
-- Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application, articles_fournisseur et
-- articles_reference en ShareRowExclusive (les clés étrangères ; les lectures passent). Si n8n écrit à cet instant, 043 attend 5 s puis
-- s'annule sans rien appliquer : on relance. Rejouable. Tout rejeu des migrations va jusqu'à la DERNIÈRE (007 rejouée seule redonne des droits larges).
-- Retour arrière : scripts/043-revenir.sql (retire les vues et la fonction ; garde la table et ses lignes).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.poser_par_ou(text)') is null then
    raise exception '043 demande la migration 012 (poser_par_ou)';
  end if;
  if to_regclass('public.v_td_articles_poids') is null then
    raise exception '043 demande la migration 035 (v_td_articles_poids)';
  end if;
  if pg_get_viewdef('public.v_td_prix_lignes'::regclass) !~* 'offset 0' then
    raise exception '043 demande la migration 039 (v_td_prix_lignes rapide)';
  end if;
  if to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null then
    raise exception '043 demande les migrations 009 et 013';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.decisions_hausses') is null then
    lock table public.articles_fournisseur, public.articles_reference in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée des décisions
create or replace function public.liste_decisions_hausse() returns text[] language sql immutable as $$
  select array['acceptee', 'a_negocier', 'changer_fournisseur']
$$;

-- ------------------------------------------------------------------ 2. La table des décisions
create table if not exists public.decisions_hausses (
  id uuid primary key default gen_random_uuid(),
  article_fournisseur_id uuid not null,
  decision text not null,
  prix_decision numeric not null check (prix_decision > 0),
  date_vue date not null, -- jour du prix vu à la décision (pas « date_prix_… » : la règle 10 lit « prix » comme un montant)
  article_reference_id uuid,
  coefficient_decision numeric check (coefficient_decision is null or coefficient_decision > 0),
  decide_par text not null,
  decide_par_id uuid,
  decide_le timestamptz not null default now(),
  remplace_id uuid
);
select public.poser_socle('decisions_hausses');
-- « par où » (012) tout de suite : la vue v_hausses_etat le lit (colonne par_ou).
select public.poser_par_ou('decisions_hausses');
-- Clés étrangères APRÈS poser_socle (unicité (espace_id, id) : même espace garanti), ajoutées SEULEMENT si elles manquent.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_article_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_article_fk
      foreign key (espace_id, article_fournisseur_id) references public.articles_fournisseur (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_reference_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_reference_fk
      foreign key (espace_id, article_reference_id) references public.articles_reference (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname = 'decisions_hausses_remplace_fk') then
    alter table public.decisions_hausses add constraint decisions_hausses_remplace_fk
      foreign key (espace_id, remplace_id) references public.decisions_hausses (espace_id, id);
  end if;
end $$;
-- Une décision EN COURS au plus par article ; l'historique d'un article se lit vite.
create unique index if not exists decisions_hausses_une_en_cours on public.decisions_hausses (espace_id, article_fournisseur_id) where archive_le is null;
create index if not exists decisions_hausses_historique on public.decisions_hausses (espace_id, article_fournisseur_id, decide_le desc);

-- La garde : à l'insertion, seulement par decider_hausse (et l'heure vient de la base) ; ensuite, seul l'archivage demandé par decider_hausse.
create or replace function public.decisions_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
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
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;
drop trigger if exists ab_decisions_hausses_garde on public.decisions_hausses;
create trigger ab_decisions_hausses_garde before insert or update on public.decisions_hausses
  for each row execute function public.decisions_hausses_garde();

-- ------------------------------------------------------------------ 3. L'état des hausses (une lecture de v_td_prix_lignes, 12 mois comme 035)
-- Prix d'une ligne : en unité de référence quand l'article est rapproché (prix_unite_reference > 0), sinon le prix net ; prix d'un jour : moyenne
-- pondérée par les quantités (comme l'écran, achatscommun/courbe-prix.js). « En hausse » : au moins 2 dates et +0,05 % ou plus (SEUIL_VARIATION).
-- « À traiter » : en hausse, et pas de décision en cours, OU le prix a remonté depuis la décision, OU le rapprochement (référence, coefficient) a
-- changé, OU le premier prix de la fenêtre est plus récent que le prix décidé (la fenêtre a glissé : la décision parlait d'une autre période).
create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - interval '12 months')::date)
   order by x.ligne_id
), jours as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), bornes as (
  select j.article_fournisseur_id, min(j.date_prix) as date_premier, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates
    from jours j group by j.article_fournisseur_id
), rapprochement as (
  -- Le rapprochement EN COURS (v_td_prix_lignes le joint à chaque ligne) : celui de la ligne la plus récente.
  select l.article_fournisseur_id,
         (array_agg(l.article_reference_id order by l.date_prix desc, l.ligne_id))[1] as article_reference_id,
         (array_agg(l.coefficient order by l.date_prix desc, l.ligne_id))[1] as coefficient
    from l group by l.article_fournisseur_id
), chiffres as (
  select b.article_fournisseur_id, b.nb_dates, b.date_premier, b.date_dernier,
         j1.prix_jour as prix_premier, j2.prix_jour as prix_dernier,
         case when b.nb_dates >= 2 then round(100 * (j2.prix_jour - j1.prix_jour) / nullif(j1.prix_jour, 0), 2) end as variation_pct,
         r.article_reference_id, r.coefficient
    from bornes b
    join jours j1 on j1.article_fournisseur_id = b.article_fournisseur_id and j1.date_prix = b.date_premier
    join jours j2 on j2.article_fournisseur_id = b.article_fournisseur_id and j2.date_prix = b.date_dernier
    left join rapprochement r on r.article_fournisseur_id = b.article_fournisseur_id
)
select c.article_fournisseur_id, c.nb_dates, c.date_premier, c.date_dernier, c.prix_premier, c.prix_dernier, c.variation_pct,
       c.article_reference_id, c.coefficient,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false) as en_hausse,
       d.id as decision_id, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id as reference_decision, d.coefficient_decision,
       d.decide_par, d.decide_le, d.par_ou as decide_par_ou,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false)
         and (d.id is null
              or round(c.prix_dernier, 6) > round(d.prix_decision, 6)
              or c.article_reference_id is distinct from d.article_reference_id
              or c.coefficient is distinct from d.coefficient_decision
              or c.date_premier > d.date_vue) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null;

-- ------------------------------------------------------------------ 4. Les hausses à traiter (poids A), avec les noms
create or replace view public.v_hausses_a_traiter with (security_invoker = true) as
select e.article_fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.reference as reference_fournisseur,
       af.designation, af.unite, e.date_premier, e.date_dernier, e.prix_premier, e.prix_dernier, e.variation_pct,
       e.article_reference_id, ar.nom as libelle_reference, ar.unite_reference, e.coefficient,
       e.decision_id, e.decision, e.prix_decision, e.date_prix_decision, e.decide_par, e.decide_le,
       p.achete_ht_12_mois, p.poids
  from public.v_hausses_etat e
  join public.v_td_articles_poids p on p.article_fournisseur_id = e.article_fournisseur_id
  join public.articles_fournisseur af on af.id = e.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = e.article_reference_id
 where e.a_traiter and p.poids = 'A';

-- ------------------------------------------------------------------ 5. L'historique des décisions (archives comprises), pour l'export
create or replace view public.v_decisions_hausses with (security_invoker = true) as
select d.id, d.article_fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.reference as reference_fournisseur,
       af.designation, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id, ar.nom as libelle_reference, ar.unite_reference,
       d.coefficient_decision, d.decide_par, d.decide_le, d.par_ou, d.remplace_id, d.archive_le, d.archive_par
  from public.decisions_hausses d
  join public.articles_fournisseur af on af.id = d.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = d.article_reference_id;

-- ------------------------------------------------------------------ 6. Décider (la seule écriture)
-- Refus (P0001, detail) : qui_obligatoire, decision_inconnue, article_introuvable, pas_en_hausse, prix_change.
-- Le prix, la date, la référence et le coefficient écrits sont LUS dans la base, jamais pris dans la demande : la demande dit seulement ce que la
-- personne a vu (date et prix du dernier achat), pour refuser une décision prise sur un prix qui a changé entre-temps (tolérance 0,0001 sur 4 décimales).
-- Double clic : même choix sur une décision en cours qui n'est pas « à traiter » → rend la même décision, rien d'écrit.
create or replace function public.decider_hausse(p_article_fournisseur_id uuid, p_decision text, p_date_prix_vu date, p_prix_vu numeric,
                                                 p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_e record; v_d public.decisions_hausses%rowtype; v_trouve boolean; v_id uuid;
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
  if v_trouve then
    perform set_config('app.archivage_hausse', v_d.id::text, true);
    update public.decisions_hausses set archive_le = now() where id = v_d.id;
    perform set_config('app.archivage_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'nouvelle décision'));
  end if;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id)
  values (p_article_fournisseur_id, p_decision, v_e.prix_dernier, v_e.date_dernier, v_e.article_reference_id, v_e.coefficient,
          btrim(p_qui), p_qui_id, case when v_trouve then v_d.id end)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', p_article_fournisseur_id, 'decision', p_decision, 'prix_decision', v_e.prix_dernier,
                       'date_prix_decision', v_e.date_dernier, 'variation_pct', v_e.variation_pct, 'remplace_id', case when v_trouve then v_d.id end));
  return v_id;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 7. Registre et listes (comme 019 : PAS de poser_listes_fermees())
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('decisions_hausses', 'source', null, null, false,
   'Ce qu''une personne a décidé d''une hausse de prix (acceptée, à négocier, changer de fournisseur), pour le prix vu. Une décision ne se modifie pas : une nouvelle l''archive.',
   'Une décision ne se modifie pas : une nouvelle archive l''ancienne (une seule active par article, index unique).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('decisions_hausses');
select public.poser_contrainte_liste('decisions_hausses', 'decisions_hausses_decision_liste', 'decision = any (public.liste_decisions_hausse())');
-- La personne qui décide : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('decisions_hausses', 'decisions_hausses_decide_par_liste', 'public.est_personne_valide(decide_par)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('decisions_hausses');

-- ------------------------------------------------------------------ 8. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- porte : lit, ajoute, et peut seulement archiver (archive_le ; la garde n'accepte que l'archivage demandé par decider_hausse).
-- robot_reflets (n8n) et indicateurs : lisent seulement.
revoke all on public.decisions_hausses from public, porte, robot_reflets, indicateurs;
grant select, insert on public.decisions_hausses to porte;
grant update (archive_le) on public.decisions_hausses to porte;
grant select on public.decisions_hausses to robot_reflets, indicateurs;

revoke all on public.v_hausses_etat, public.v_hausses_a_traiter, public.v_decisions_hausses from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_etat, public.v_hausses_a_traiter, public.v_decisions_hausses to porte, robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['liste_decisions_hausse()', 'decisions_hausses_garde()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Décider : geste d'une personne, par la porte SEULEMENT (modèle 030 et 040).
  execute 'revoke all on function public.decider_hausse(uuid, text, date, numeric, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.decider_hausse(uuid, text, date, numeric, text, uuid) to porte';
end $$;

-- ------------------------------------------------------------------ 9. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Une hausse se traite avec les boutons de la carte, dans Tableau de bord > Prix et hausses.'
 where objet = 'decisions_hausses';

create or replace function pg_temp.cas_043(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Chaque champ : « non » (une décision ne se modifie pas ; l'archivage se fait seulement par une nouvelle décision).
select pg_temp.cas_043('decisions_hausses', c, case when c in ('prix_decision') then 'comptable' else 'saisi' end, 'non',
         'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte (Tableau de bord > Prix et hausses).')
  from unnest(array['article_fournisseur_id', 'decision', 'prix_decision', 'date_vue', 'article_reference_id', 'coefficient_decision',
                    'remplace_id', 'archive_le']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
