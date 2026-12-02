-- 044 : la PÉRIODE des Achats (Tableau de bord > Prix et hausses, « Poids € » des Articles), 24 mois par défaut, réglable 12 ou 24 (plan C8, décisions
-- de Jérôme du 30/11/2026). PLAN : pas encore appliquée. À installer APRÈS 043 (et donc après 035 et 039).
--
-- Le besoin : la fenêtre de 12 mois était écrite en dur à deux endroits (v_td_articles_poids de 035, v_hausses_etat de 043). Elle devient un RÉGLAGE de
-- l'espace, lu par la base : sans réglage, 24 mois. Le surcoût d'un article plus cher que le moins cher de son groupe est calculé ICI (jamais à l'écran).
-- Une porte par action : le réglage s'écrit seulement par regler_periode_achats, appelée par le service des Achats (functions/src/base/achats-base.js),
-- voie de l'écran seulement (Jérôme ou un compte de l'espace) ; l'assistant le lit, ne l'écrit pas ; n8n jamais.
--
-- Ce que fait ce fichier :
--   1. liste_periodes_mois() : 12, 24 (liste fermée, règle 25).
--   2. table reglages_achats (source, nom générique) : periode_mois, une ligne au plus par espace. Garde : écriture seulement par regler_periode_achats.
--   3. periode_mois() : la période de l'espace de la requête, 24 sans réglage.
--   4. regler_periode_achats(mois, qui, qui_id) : la seule écriture (par l'écran seulement : app.par_ou = 'ecran'), journal « creation » ou « modification ».
--   5. vue v_reglages_achats : UNE ligne (periode_mois) dès qu'un espace est posé ; ce que lisent l'écran et l'assistant.
--   6. v_td_articles_poids (035) et v_hausses_etat (043) : MÊMES colonnes, même ordre (relecture Fable B1) ; seule la borne de la fenêtre lit la période.
--      Les noms achete_ht_12_mois et nb_factures_12_mois sont gardés (décision Q8 de Jérôme : un renommage reconstruirait deux vues chez l'espace pilote).
--   7. vue v_hausses_cartes : par article de v_hausses_etat, la dépense, la quantité (en unité de référence quand l'article est rapproché) et le nombre
--      d'achats sur la période ; le moins cher de son groupe (dernier prix) ; l'écart en % et le surcoût sur un an au même volume.
--   8. registre, listes, journal, par où, identifiant figé, droits (redits APRÈS 007), mode d'emploi.
-- decider_hausse (043) n'est PAS recréée (relecture Fable B3) : elle relit v_hausses_etat, qui suit la période ; son message « sur 12 mois » est remplacé
-- par la porte (achats-base.js). v_hausses_a_traiter et v_decisions_hausses ne changent pas (leurs colonnes lues sont les mêmes).
-- Aucune ligne existante n'est réécrite.
--
-- Changer la période change le Poids € (A / B / C) et les hausses à traiter : une décision prise sur un prix sorti de la nouvelle fenêtre redevient
-- « à traiter » (règle de 043, assumé par Jérôme le 30/11/2026).
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 043. Rejouable.
-- Juste après la pose dans l'espace pilote : regler_periode_achats(12, …) (relecture Fable B5 : les écrans en ligne parlent encore de 12 mois) ;
-- passage à 24 avec la PR des écrans (C8-2). Tout rejeu des migrations va jusqu'à la DERNIÈRE (035 ou 043 rejouées seules remettent 12 mois en dur).
-- Retour arrière : scripts/044-revenir.sql (AVANT 043-revenir.sql si les deux sont joués).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_td_articles_poids') is null then
    raise exception '044 demande la migration 035 (v_td_articles_poids)';
  end if;
  if pg_get_viewdef('public.v_td_prix_lignes'::regclass) !~* 'offset 0' then
    raise exception '044 demande la migration 039 (v_td_prix_lignes rapide)';
  end if;
  if to_regclass('public.v_hausses_etat') is null or to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null then
    raise exception '044 demande la migration 043 (v_hausses_etat, decider_hausse)';
  end if;
  if to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null then
    raise exception '044 demande les migrations 009 et 013';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée des périodes
create or replace function public.liste_periodes_mois() returns integer[] language sql immutable parallel safe as $$
  select array[12, 24]
$$;

-- ------------------------------------------------------------------ 2. La table du réglage (une ligne au plus par espace)
create table if not exists public.reglages_achats (
  id uuid primary key default gen_random_uuid(),
  periode_mois integer not null default 24
);
select public.poser_socle('reglages_achats');
select public.poser_par_ou('reglages_achats');
create unique index if not exists reglages_achats_un_par_espace on public.reglages_achats (espace_id);

-- La garde : une ligne s'ajoute ou se modifie seulement par regler_periode_achats (réglage local app.reglage_achats_par_fonction), même pour le
-- propriétaire des tables ; seule la période change (l'identifiant et l'espace sont déjà tenus par le socle).
create or replace function public.reglages_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['periode_mois', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if coalesce(current_setting('app.reglage_achats_par_fonction', true), '') <> 'oui' then
    raise exception 'La période des achats se règle seulement dans les Réglages des Achats'
      using errcode = 'P0001', detail = 'reglage_par_fonction';
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - v_geres) is distinct from (to_jsonb(old) - v_geres) then
    raise exception 'Seule la période du réglage des achats se modifie' using errcode = 'P0001', detail = 'reglage_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_reglages_achats_garde on public.reglages_achats;
create trigger ab_reglages_achats_garde before insert or update on public.reglages_achats
  for each row execute function public.reglages_achats_garde();

-- ------------------------------------------------------------------ 3. La période de l'espace de la requête (24 sans réglage)
-- Pas de « set search_path » (la fonction reste simple et se lit une fois par requête : les vues l'appellent sous la forme (select public.periode_mois())).
-- L'espace est écrit dans la condition en plus de la sécurité par ligne (un superutilisateur ne la subit pas).
create or replace function public.periode_mois() returns integer
language sql stable as $$
  select coalesce((select r.periode_mois from public.reglages_achats r
                    where r.espace_id = public.espace_courant() and r.archive_le is null
                    order by r.cree_le limit 1), 24)
$$;

-- ------------------------------------------------------------------ 4. Régler la période (la seule écriture)
-- Refus (P0001, detail) : qui_obligatoire (pas une personne), reglage_par_ecran (une autre voie que l'écran), periode_inconnue (ni 12 ni 24).
-- Même valeur qu'aujourd'hui : rien d'écrit. Deux réglages du même espace passent l'un après l'autre (verrou consultatif).
create or replace function public.regler_periode_achats(p_mois integer, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.reglages_achats%rowtype; v_trouve boolean; v_id uuid; v_espace text;
begin
  if not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Période des achats : l''identité de la personne (une adresse e-mail) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'La période des achats se règle seulement depuis l''écran Réglages' using errcode = 'P0001', detail = 'reglage_par_ecran';
  end if;
  if p_mois is null or not (p_mois = any (public.liste_periodes_mois())) then
    raise exception 'Période inconnue : 12 ou 24 mois' using errcode = 'P0001', detail = 'periode_inconnue';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('reglages_achats:' || v_espace, 0));
  select r.* into v_r from public.reglages_achats r where r.espace_id = v_espace and r.archive_le is null order by r.cree_le limit 1 for update;
  v_trouve := found;
  if v_trouve and v_r.periode_mois = p_mois then
    return p_mois;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.reglage_achats_par_fonction', 'oui', true);
  if v_trouve then
    update public.reglages_achats set periode_mois = p_mois where id = v_r.id;
    v_id := v_r.id;
  else
    insert into public.reglages_achats (periode_mois) values (p_mois) returning id into v_id;
  end if;
  perform set_config('app.reglage_achats_par_fonction', '', true);
  perform public.journaliser_modification('reglages_achats', v_id, case when v_trouve then 'modification' else 'creation' end, btrim(p_qui), p_qui_id,
    case when v_trouve then jsonb_build_object('periode_mois', v_r.periode_mois) end, jsonb_build_object('periode_mois', p_mois));
  return p_mois;
end $$;

-- ------------------------------------------------------------------ 5. Ce que lisent l'écran et l'assistant : une ligne dès qu'un espace est posé
create or replace view public.v_reglages_achats with (security_invoker = true) as
select public.periode_mois() as periode_mois
 where public.espace_courant() is not null;

-- ------------------------------------------------------------------ 6a. « Poids € » (035) : même texte, la borne lit la période
create or replace view public.v_td_articles_poids with (security_invoker = true) as
with lignes as (
  -- Chaque ligne de facture UNE fois (v_td_prix_lignes a des jointures), sur la période de l'espace (044 ; heure de Paris).
  select distinct on (l.ligne_id) l.ligne_id, l.article_fournisseur_id, l.facture_id, l.montant_ht
    from public.v_td_prix_lignes l
   where l.article_fournisseur_id is not null
     and l.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by l.ligne_id
), par_article as (
  select a.id as article_fournisseur_id,
         coalesce(sum(x.montant_ht), 0)::numeric as achete,
         count(distinct x.facture_id)::integer as nb_factures
    from public.articles_fournisseur a
    left join lignes x on x.article_fournisseur_id = a.id
   group by a.id
), rangs as (
  select p.article_fournisseur_id, p.achete, p.nb_factures,
         sum(p.achete) over () as total,
         sum(p.achete) over (order by p.achete desc, p.article_fournisseur_id rows between unbounded preceding and current row) as cumul
    from par_article p
)
select r.article_fournisseur_id,
       r.achete as achete_ht_12_mois,
       r.nb_factures as nb_factures_12_mois,
       case when r.achete <= 0 or r.total <= 0 then 'C'
            else public.classe_poids(coalesce(lag(r.cumul / nullif(r.total, 0)) over (order by r.achete desc, r.article_fournisseur_id), 0))
       end as poids
  from rangs r;

-- ------------------------------------------------------------------ 6b. L'état des hausses (043) : même texte, la borne lit la période
create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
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

-- ------------------------------------------------------------------ 7. Les chiffres des cartes, le moins cher du groupe, le surcoût
-- Groupe d'un article : son article de référence, quand il est rapproché avec un coefficient (v_hausses_etat). Le moins cher du groupe : le plus petit
-- DERNIER prix (en unité de référence) parmi les articles du groupe achetés sur la période ; à prix égal, le nom du fournisseur (tri français, comme
-- comparerDerniersPrix de l'écran), puis l'identifiant de l'article. Rien (null) quand l'article est lui-même le moins cher, seul dans son groupe, sans
-- groupe, ou pas plus cher que le moins cher.
-- quantite_periode : somme des quantités des lignes de la période, ramenées en unité de référence quand la ligne a un prix en unité de référence
-- (prix en unité de référence = prix net × coefficient, donc quantité ÷ coefficient). montant_periode : la dépense HT ; nb_achats_periode : le nombre de lignes.
-- surcout_an = quantite_periode × (dernier prix − prix du moins cher) × 12 ÷ période (décision Q3 de Jérôme : toujours ramené à un an).
-- Exemple : 50 unités sur 24 mois, 110 € contre 100 € → 50 × 10 × 12 ÷ 24 = 250 € par an ; écart 10 %.
-- Le tri français : la collation ICU « fr-x-icu » si la base l'a (PostgreSQL de Cloud SQL et de Postgres.app), sinon « C » (choisie à l'installation).
do $vue$
declare v_coll text := case when exists (select 1 from pg_collation where collname = 'fr-x-icu') then '"fr-x-icu"' else '"C"' end;
begin
  execute format($sql$
create or replace view public.v_hausses_cartes with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.montant_ht,
         case when x.prix_unite_reference > 0 and x.coefficient > 0 then x.quantite / x.coefficient else x.quantite end as quantite
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), volumes as (
  select l.article_fournisseur_id, sum(l.quantite) as quantite_periode, sum(l.montant_ht) as montant_periode, count(*)::integer as nb_achats_periode
    from l group by l.article_fournisseur_id
), etat as (
  select e.article_fournisseur_id, e.date_dernier, e.prix_dernier,
         case when e.article_reference_id is not null and e.coefficient is not null then e.article_reference_id end as groupe_id,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur
    from public.v_hausses_etat e
    join public.articles_fournisseur af on af.id = e.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
), moins_cher as (
  select distinct on (t.groupe_id) t.groupe_id, t.article_fournisseur_id, t.fournisseur_id, t.fournisseur, t.prix_dernier, t.date_dernier
    from etat t
   where t.groupe_id is not null and t.prix_dernier > 0
   order by t.groupe_id, t.prix_dernier, t.fournisseur collate %1$s, t.article_fournisseur_id
), periode as (
  select public.periode_mois() as mois
)
select e.article_fournisseur_id, p.mois as periode_mois, e.groupe_id as article_reference_id, e.prix_dernier, e.date_dernier,
       coalesce(v.quantite_periode, 0)::numeric as quantite_periode, coalesce(v.montant_periode, 0)::numeric as montant_periode,
       coalesce(v.nb_achats_periode, 0) as nb_achats_periode,
       m.article_fournisseur_id as article_moins_cher_id, m.fournisseur_id as fournisseur_moins_cher_id, m.fournisseur as fournisseur_moins_cher,
       m.prix_dernier as prix_moins_cher, m.date_dernier as date_moins_cher,
       case when m.article_fournisseur_id is not null then round(100 * (e.prix_dernier - m.prix_dernier) / m.prix_dernier, 2) end as ecart_moins_cher_pct,
       case when m.article_fournisseur_id is not null then round(coalesce(v.quantite_periode, 0) * (e.prix_dernier - m.prix_dernier) * 12 / p.mois, 2) end as surcout_an
  from etat e
  cross join periode p
  left join volumes v on v.article_fournisseur_id = e.article_fournisseur_id
  left join moins_cher m on m.groupe_id = e.groupe_id and m.article_fournisseur_id <> e.article_fournisseur_id and e.prix_dernier > m.prix_dernier
$sql$, v_coll);
end $vue$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 8. Registre et listes (comme 043 : PAS de poser_listes_fermees())
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('reglages_achats', 'source', null, null, false,
   'Les réglages des Achats d''un espace : la période de comparaison des prix (12 ou 24 mois ; 24 sans réglage).',
   'Une seule ligne par espace (index unique sur l''espace) : elle se modifie seulement par regler_periode_achats.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('reglages_achats');
select public.poser_contrainte_liste('reglages_achats', 'reglages_achats_periode_mois_liste', 'periode_mois = any (public.liste_periodes_mois())');
select public.poser_liste_tables_journal();
select public.poser_id_fige('reglages_achats');

-- ------------------------------------------------------------------ 9. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- porte : lit, ajoute, et change seulement la période (la garde n'accepte que regler_periode_achats). robot_reflets (n8n) et indicateurs : lisent.
revoke all on public.reglages_achats from public, porte, robot_reflets, indicateurs;
grant select, insert on public.reglages_achats to porte;
grant update (periode_mois) on public.reglages_achats to porte;
grant select on public.reglages_achats to robot_reflets, indicateurs;

revoke all on public.v_reglages_achats, public.v_hausses_cartes, public.v_td_articles_poids, public.v_hausses_etat
  from public, porte, robot_reflets, indicateurs;
grant select on public.v_reglages_achats, public.v_hausses_cartes, public.v_td_articles_poids, public.v_hausses_etat to porte, robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['liste_periodes_mois()', 'periode_mois()', 'reglages_achats_garde()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Régler : geste d'une personne, par la porte SEULEMENT (modèle 043).
  execute 'revoke all on function public.regler_periode_achats(integer, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.regler_periode_achats(integer, text, uuid) to porte';
end $$;

-- ------------------------------------------------------------------ 10. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La période de comparaison des prix se règle dans les Réglages des Achats.'
 where objet = 'reglages_achats';

insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('reglages_achats', 'periode_mois', 'saisi', 'non', 'Se règle dans les Réglages des Achats, depuis l''écran.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
