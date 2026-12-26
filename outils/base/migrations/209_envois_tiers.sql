-- 209 : L'ENVOI DES ACHATS AU LOGICIEL DE CHANTIER, côté base : les envois (lots, envois, parts, événements), la date de départ, les deux vues et les fonctions d'écriture.
-- Aucun appel vers l'extérieur ici. Brief L5, tranche A (specs privées). Gabarit : les noms ne supposent ni une facture ni un chantier (objet, cible).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 207 (garde en tête ; 207 demande 187) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après : 0 ligne dans les tables neuves. Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Elle ne fait qu'ajouter. Aucune fonction « security definer ». Geste hors migration : aucun de plus que 207.
--
-- LES RÈGLES (les verrous B0 à B10 du brief) :
--   - tout est en ajout seul et ne s'écrit que par les fonctions d'ici, sous un seul verrou par espace ;
--   - l'état d'un envoi n'est jamais écrit : v_envois_tiers est le seul endroit qui le calcule (une coupure ne fait donc jamais oublier ni doubler un envoi) ;
--   - v_envois_a_envoyer est le seul endroit qui dit ce qui peut partir ;
--   - un numéro ne sert qu'une fois par fournisseur ; une part n'est jamais dans deux envois vivants ; un seul lot vivant par espace ;
--   - un lot ne naît que du geste d'une personne, à l'écran ; le robot n'ajoute que des événements ; « vérifié » ne s'écrit que par la relecture (voie du robot).
-- CALCUL COMPLIQUÉ, à un seul endroit : v_envois_a_envoyer lit v_affectation_lignes (100, lente) facture par facture, pour les seules factures acceptées à partir de la date de départ.
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS TOUT REJEU DE 007 : rejouer 187, puis 207, puis 209 (007 redonne des droits sur toutes les tables ; la partie 6 les retire).
--   (2) APRÈS UN REJEU DE 207 (ou de 187, 100, 103) : rejouer 209 dans la même transaction.
--   (3) Retour arrière : scripts/209-revenir.sql (les lignes restent). Il passe AVANT 207-revenir.
--   (4) Voir « Un passage ou un rejeu : la même base » dans outils/base/REGLES.md.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.tiers_echanges') is null or to_regclass('public.v_chantiers_liens') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null
     or to_regclass('public.v_affectation_lignes') is null or to_regprocedure('public.geste_d_une_personne()') is null then
    raise exception '209 demande la migration 207';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 207).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les tables (ajout seul)
create table if not exists public.envois_lots (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  quand timestamptz not null default clock_timestamp(),
  connecteur text not null,
  empreinte text not null,                             -- du récapitulatif confirmé
  mots text not null,                                  -- les mots du bouton cliqué
  voie text not null,                                  -- clic | note
  qui text not null
);
create table if not exists public.envois_tiers (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  lot_id uuid not null,
  connecteur text not null,
  objet_id uuid not null,                              -- notre identifiant de ce qui part
  numero_origine text not null,
  numero_envoye text not null,
  rang_essai integer not null,
  fournisseur_id uuid not null,
  fournisseur_nom text not null,                       -- le nom envoyé, figé
  date_objet date not null,
  contenu jsonb not null,                              -- la charge exacte préparée par le connecteur
  remplace_id uuid
);
create table if not exists public.envois_tiers_parts (
  id uuid primary key default gen_random_uuid(),
  envoi_id uuid not null,
  rang integer not null,
  cle text not null,                                   -- la part : sa ligne et sa destination
  ligne_id uuid,
  cible_id uuid,                                       -- vide : une part rangée sur « Stock » (aucun chantier)
  cible_ref text,                                      -- leur identifiant, au moment de l'envoi ; vide avec cible_id
  categorie text not null,
  designation text not null,
  quantite numeric,
  montant_ht numeric(12,2) not null
);
create table if not exists public.envois_evenements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  envoi_id uuid not null,
  type text not null,
  quand timestamptz not null default clock_timestamp(),
  qui text,
  detail jsonb not null default '{}'::jsonb
);
create table if not exists public.rentabilite_reglages (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  envois_depuis date not null                          -- seuls les achats datés à partir de ce jour peuvent partir
);

-- PAS DE JOURNAL AUTOMATIQUE sur les envois (exception NOMMÉE à la règle 7, test 01) : journal_modifications est lu par d'autres rôles (dont n8n) et y copierait des montants,
-- des désignations et les messages reçus. Ces quatre tables sont en ajout seul : elles sont leur propre histoire. La date de départ, elle, est journalisée.
select public.poser_socle(t, true, false) from unnest(array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements']) t;
select public.poser_socle('rentabilite_reglages');
do $$
declare t text;
begin
  foreach t in array array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements'] loop
    execute format('drop trigger if exists zz_socle_journal on public.%I', t);
  end loop;
end $$;

create unique index if not exists envois_lots_espace_id on public.envois_lots (espace_id, id);
create unique index if not exists envois_tiers_espace_id on public.envois_tiers (espace_id, id);
-- B1 : un numéro ne sert qu'une fois (le rang d'essai ne monte qu'après un envoi qui n'a rien créé).
create unique index if not exists envois_tiers_numero_unique on public.envois_tiers (espace_id, connecteur, fournisseur_id, numero_envoye, rang_essai);
create unique index if not exists envois_tiers_lot_unique on public.envois_tiers (espace_id, lot_id, objet_id);
create index if not exists envois_tiers_objet_idx on public.envois_tiers (espace_id, objet_id);
create unique index if not exists envois_tiers_parts_unique on public.envois_tiers_parts (espace_id, envoi_id, cle);
-- B6 et B10 : un seul appel, un seul résultat de chaque sorte par envoi.
create unique index if not exists envois_evenements_unique on public.envois_evenements (espace_id, envoi_id, type) where type not in ('a_verifier', 'relu_introuvable');
create index if not exists envois_evenements_envoi_idx on public.envois_evenements (espace_id, envoi_id, ordre);
create index if not exists rentabilite_reglages_ordre_idx on public.rentabilite_reglages (espace_id, ordre desc);

alter table public.envois_tiers drop constraint if exists envois_tiers_lot_fk;
alter table public.envois_tiers add constraint envois_tiers_lot_fk foreign key (espace_id, lot_id) references public.envois_lots (espace_id, id);
alter table public.envois_tiers_parts drop constraint if exists envois_tiers_parts_envoi_fk;
alter table public.envois_tiers_parts add constraint envois_tiers_parts_envoi_fk foreign key (espace_id, envoi_id) references public.envois_tiers (espace_id, id);
alter table public.envois_evenements drop constraint if exists envois_evenements_envoi_fk;
alter table public.envois_evenements add constraint envois_evenements_envoi_fk foreign key (espace_id, envoi_id) references public.envois_tiers (espace_id, id);

alter table public.envois_tiers drop constraint if exists envois_tiers_objet_fk;
alter table public.envois_tiers add constraint envois_tiers_objet_fk foreign key (espace_id, objet_id) references public.factures_identite (espace_id, id);
alter table public.envois_tiers drop constraint if exists envois_tiers_fournisseur_fk;
alter table public.envois_tiers add constraint envois_tiers_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
alter table public.envois_tiers drop constraint if exists envois_tiers_remplace_fk;
alter table public.envois_tiers add constraint envois_tiers_remplace_fk foreign key (espace_id, remplace_id) references public.envois_tiers (espace_id, id);
alter table public.envois_tiers_parts drop constraint if exists envois_tiers_parts_ligne_fk;
alter table public.envois_tiers_parts add constraint envois_tiers_parts_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
select public.poser_contrainte_liste('envois_tiers_parts', 'envois_tiers_parts_cible_regle', '(cible_id is null) = (cible_ref is null)');
alter table public.envois_tiers_parts drop constraint if exists envois_tiers_parts_cible_fk;
alter table public.envois_tiers_parts add constraint envois_tiers_parts_cible_fk foreign key (espace_id, cible_id) references public.chantiers (espace_id, id);
select public.poser_contrainte_liste('envois_lots', 'envois_lots_voie_liste', 'voie = any (array[''clic'', ''note''])');
select public.poser_contrainte_liste('envois_lots', 'envois_lots_qui_liste', 'public.est_personne_valide(qui)');
select public.poser_contrainte_liste('envois_lots', 'envois_lots_connecteur_regle', 'connecteur ~ ''^[a-z0-9_]{1,40}$''');
select public.poser_contrainte_liste('envois_evenements', 'envois_evenements_type_liste',
  'type = any (array[''appel_lance'', ''parti'', ''refuse'', ''a_verifier'', ''envoye_verifie'', ''relu_introuvable'', ''non_parti'', ''remplace'', ''note''])');
select public.poser_contrainte_liste('envois_evenements', 'envois_evenements_qui_liste', 'qui is null or public.est_personne_valide(qui)');
select public.poser_contrainte_liste('envois_evenements', 'envois_evenements_detail_propre', 'public.tiers_detail_propre(detail)');

do $$
declare t text;
begin
  foreach t in array array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_ajout_seul', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.ajout_seul()', t || '_ajout_seul', t);
  end loop;
end $$;

comment on table public.envois_lots is 'Un clic « envoyer » : qui, quand, l''empreinte du récapitulatif confirmé, les mots du bouton. Ajout seul.';
comment on table public.envois_tiers is 'Un envoi : un objet (une facture) dans un lot, avec le numéro envoyé et la charge exacte. Aucune colonne d''état : la ligne ne change jamais.';
comment on table public.envois_tiers_parts is 'Les parts portées par chaque envoi, avec montant, catégorie et identifiant de là-bas au moment de l''envoi.';
comment on table public.envois_evenements is 'Ce qui arrive à un envoi, une ligne par fait. L''état se calcule (v_envois_tiers).';
comment on table public.rentabilite_reglages is 'La date de départ des envois. Ajout seul : la dernière ligne fait foi.';

-- ------------------------------------------------------------------ 2. B0 : les cadenas
create or replace function public.envois_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_fn text := coalesce(current_setting('app.envoi_fn', true), '');
begin
  if v_fn <> '1' then
    raise exception '% ne s''écrit que par les fonctions d''envoi', tg_table_name using errcode = 'P0001', detail = 'envoi_par_fonction';
  end if;
  -- B8 et B10 : la porte n'ajoute que « remplace » et « note » ; le robot, jamais ces deux-là. (Imbriqué : « new.type » n'existe que sur cette table.)
  if tg_table_name = 'envois_evenements' then
    if (new.type in ('remplace', 'note')) = (current_user::text = 'robot_tiers') then
      raise exception 'Cet événement ne s''écrit pas par cette voie' using errcode = 'P0001', detail = 'envoi_par_fonction';
    end if;
  elsif current_user::text = 'robot_tiers' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages'] loop
    execute format('drop trigger if exists ab_envois_garde on public.%I', t);
    execute format('create trigger ab_envois_garde before insert on public.%I for each row execute function public.envois_garde()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Les vues
-- B (état) : le SEUL calcul de l'état d'un envoi. Les 10 minutes sont le seuil de 207 (la porte coupe à 120 secondes).
create or replace view public.v_envois_tiers with (security_invoker = true) as
select e.espace_id, e.id as envoi_id, e.ordre, e.lot_id, l.ordre as lot_ordre, l.quand as lot_quand, l.qui, l.voie, e.connecteur, e.objet_id, e.numero_origine, e.numero_envoye,
       e.rang_essai, e.fournisseur_id, e.fournisseur_nom, e.date_objet, e.remplace_id, e.contenu,
       case when ev.verifie_le is not null then 'envoye_verifie'
            when ev.remplace then 'remplace'
            when ev.refuse then 'refuse'
            when ev.non_parti then 'non_parti'
            when ev.a_verifier then 'a_verifier'
            when ev.appel_le is not null then case when ev.appel_le > now() - interval '10 minutes' then 'en_cours' else 'a_verifier' end
            when l.quand > now() - interval '10 minutes' then 'prepare'
            else 'non_parti' end as etat,
       ev.appel_le, coalesce(ev.parti, false) as parti, ev.verifie_le, coalesce(ev.nb_introuvables, 0) as nb_introuvables,
       coalesce(ev.introuvables_ecartes, false) as introuvables_ecartes, ev.detail_parti, ev.detail_dernier, ev.dernier_type,
       (select coalesce(sum(p.montant_ht), 0) from public.envois_tiers_parts p where p.espace_id = e.espace_id and p.envoi_id = e.id)::numeric(12,2) as montant_ht,
       (select count(*) from public.envois_tiers_parts p where p.espace_id = e.espace_id and p.envoi_id = e.id)::integer as nb_parts
  from public.envois_tiers e
  join public.envois_lots l on l.espace_id = e.espace_id and l.id = e.lot_id
  left join lateral (
    select min(x.quand) filter (where x.type = 'envoye_verifie') as verifie_le,
           bool_or(x.type = 'remplace') as remplace, bool_or(x.type = 'refuse') as refuse, bool_or(x.type = 'non_parti') as non_parti,
           bool_or(x.type in ('a_verifier', 'relu_introuvable', 'note')) as a_verifier,
           min(x.quand) filter (where x.type = 'appel_lance') as appel_le,
           bool_or(x.type = 'parti') as parti,
           count(*) filter (where x.type = 'relu_introuvable')::integer as nb_introuvables,
           -- B9 : deux relectures qui ne retrouvent rien, séparées d'au moins 5 minutes, SANS relecture « trouvé » (avec un écart) entre elles : celles d'avant ne comptent plus.
           coalesce(max(x.quand) filter (where x.type = 'relu_introuvable' and x.ordre > t.dernier_trouve)
                    - min(x.quand) filter (where x.type = 'relu_introuvable' and x.ordre > t.dernier_trouve) >= interval '5 minutes', false) as introuvables_ecartes,
           (array_agg(x.detail order by x.ordre desc) filter (where x.type = 'parti'))[1] as detail_parti,
           (array_agg(x.detail order by x.ordre desc) filter (where x.type in ('refuse', 'a_verifier', 'relu_introuvable', 'envoye_verifie')))[1] as detail_dernier,
           (array_agg(x.type order by x.ordre desc) filter (where x.type in ('refuse', 'a_verifier', 'relu_introuvable', 'envoye_verifie')))[1] as dernier_type
      from public.envois_evenements x
     cross join (select coalesce(max(y.ordre), 0) as dernier_trouve from public.envois_evenements y
                  where y.espace_id = e.espace_id and y.envoi_id = e.id and y.type = 'a_verifier' and y.detail ? 'ecart') t
     where x.espace_id = e.espace_id and x.envoi_id = e.id
  ) ev on true;
comment on view public.v_envois_tiers is 'Chaque envoi avec son état calculé : prepare, non_parti, en_cours, a_verifier, refuse, envoye_verifie ou remplace.';

-- Les bons d'une facture, comme « bons_de_facture » (100) mais déclarée STABLE : la version « volatile » empêchait le filtre sur UNE facture de descendre dans la vue
-- (1,7 s au lieu de 0,08 s à 100 factures : scripts/209-volume.sql).
create or replace function public.envois_bons(p_facture_id uuid) returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  return query select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang from public.bons_de_facture(p_facture_id) b;
end $$;

-- Une rangée par part pas encore partie (et une par facture dont les contrôles ne sont pas finis). raison vide = elle peut partir.
-- « Facture qui compte » : statut = 'acceptee' (la règle des Achats, v_td_factures_chantiers) ; v_td_factures écarte déjà les tests.
-- Jamais : un avoir, une facture rejetée, sans numéro, de test, datée d'avant la date de départ.
create or replace view public.v_envois_a_envoyer with (security_invoker = true) as
with depart as (
  select distinct on (r.espace_id) r.espace_id, r.envois_depuis from public.rentabilite_reglages r order by r.espace_id, r.ordre desc
), f as not materialized (   -- « not materialized » : un filtre sur UNE facture descend jusqu'ici (les verrous la relisent seule)
  select d.espace_id, t.facture_id as objet_id, btrim(t.numero) as numero, t.date_facture as date_objet, t.statut, t.montant_ht as montant_objet,
         t.fournisseur_affiche as fournisseur_nom, coalesce(e.fournisseur_id, fa.fournisseur_id, fs.id) as fournisseur_id
    from depart d
    join public.factures_identite i on i.espace_id = d.espace_id
    join public.v_td_factures t on t.facture_id = i.id
    join public.factures fa on fa.id = i.id
    left join public.etablissements_fournisseur e on e.id = fa.etablissement_id
    left join public.fournisseurs fs on fs.espace_id = d.espace_id and fs.siren = fa.fournisseur_siren
   where t.type_document = 'facture' and t.statut in ('a_valider', 'acceptee') and nullif(btrim(t.numero), '') is not null and t.date_facture >= d.envois_depuis
), envois as (
  select v.espace_id, v.objet_id,
         bool_or(v.etat in ('prepare', 'en_cours')) as en_cours, bool_or(v.etat = 'a_verifier') as a_verifier,
         count(*) filter (where v.etat = 'envoye_verifie')::integer as nb_verifies
    from public.v_envois_tiers v group by v.espace_id, v.objet_id
), deja as (
  select v.espace_id, v.objet_id, p.cle, p.montant_ht
    from public.v_envois_tiers v join public.envois_tiers_parts p on p.espace_id = v.espace_id and p.envoi_id = v.envoi_id
   where v.etat = 'envoye_verifie'
), parts as (
  select f.*, x.cle, x.ligne_id, x.bon, x.ou, x.cible_id, x.categorie, x.sans_categorie, x.illisible, x.montant_ht, x.rang_ligne,
         coalesce(l.designation, case x.rangee when 'reste' then 'Reste non réparti' else 'Facture entière' end) as designation,
         coalesce(x.quantite, l.quantite, 1) as quantite, x.changee
    from f
    cross join lateral (
      -- Toutes les parts d'aujourd'hui de la facture (« aucun » compris), lues une fois.
      with actuel as materialized (
        select coalesce(a.ligne_id::text, a.rangee) || ':' || coalesce(a.chantier_id::text, a.ou) as cle, a.ligne_id, a.rangee, max(a.bon_numero) as bon_numero, a.ou,
               a.chantier_id as cible_id, min(a.categorie) as categorie, bool_or(a.categorie is null) as sans_categorie, bool_or(a.part_montant_ht is null) as illisible,
               sum(a.part_montant_ht)::numeric(12,2) as montant_ht, sum(a.part_quantite) as quantite, min(a."position") as rang_ligne
          from (select * from public.v_affectation_lignes v where v.facture_id = f.objet_id offset 0) a
         group by a.ligne_id, a.rangee, a.ou, a.chantier_id
      ), bons as materialized (select * from public.envois_bons(f.objet_id))   -- les bons de la facture, lus une fois
      -- R-1 : dès qu'UNE part déjà envoyée ne se retrouve pas à l'identique (même clé, même montant), TOUTE la facture attend : son argent a pu passer sur une autre clé
      -- (autre ligne, « reste:<chantier> »), et le filet du total ne le voit pas quand une part « aucun chantier » laisse de la place.
      select a.*, coalesce(a.bon_numero, (select bl.numero from bons bl where a.ligne_id is not null and a.rang_ligne between bl.premiere_ligne and bl.derniere_ligne order by bl.rang limit 1)) as bon,
             exists (select 1 from deja g where g.espace_id = f.espace_id and g.objet_id = f.objet_id
                            and not exists (select 1 from actuel a2 where a2.cle = g.cle and a2.montant_ht = g.montant_ht)) as changee
        from actuel a
    ) x
    left join public.lignes_facture_detail l on l.id = x.ligne_id and l.facture_id = f.objet_id
   where f.statut = 'acceptee' and x.ou <> 'aucun' and (x.illisible or x.montant_ht <> 0)
     and not exists (select 1 from deja g where g.espace_id = f.espace_id and g.objet_id = f.objet_id and g.cle = x.cle)
), tout as (
  select p.*,
         coalesce(sum(p.montant_ht) over w, 0) as reste_ht,
         bool_or(p.ou = 'a_choisir') over w as a_choisir,
         bool_or(p.sans_categorie and p.ou in ('chantier', 'stock')) over w as sans_cat,
         bool_or(p.illisible) over w as un_illisible
    from parts p window w as (partition by p.espace_id, p.objet_id)
  union all
  select f.*, null::text, null::uuid, null::text, null::text, null::uuid, null::text, false, false, f.montant_objet::numeric(12,2), null::integer, null::text, null::numeric, false,
         coalesce(f.montant_objet, 0), false, false, false
    from f where f.statut = 'a_valider'
)
select t.espace_id, t.objet_id, t.numero, t.date_objet, t.fournisseur_id, t.fournisseur_nom, t.montant_objet, t.cle, t.ligne_id, t.bon, t.ou, t.cible_id,
       li.chantier_ref as cible_ref, case when t.ou = 'stock' then 'Stock' else c.nom end as cible_nom, c.code as cible_code, t.categorie, t.designation, t.quantite, t.montant_ht, t.rang_ligne,
       coalesce(e.nb_verifies, 0) as nb_verifies,
       coalesce((select sum(g.montant_ht) from deja g where g.espace_id = t.espace_id and g.objet_id = t.objet_id), 0)::numeric(12,2) as deja_ht,
       coalesce((select count(*) from deja g where g.espace_id = t.espace_id and g.objet_id = t.objet_id), 0)::integer as nb_deja,
       case
         when coalesce(e.en_cours, false) then 'envoi_en_cours'
         when coalesce(e.a_verifier, false) then 'a_verifier'
         when t.cle is null then 'controles'
         when t.fournisseur_id is null then 'fournisseur'
         when t.un_illisible then 'controles'
         -- Ce qui est déjà parti plus ce qui reste dépasse la facture : elle a changé depuis l'envoi. Rien n'est renvoyé.
         when coalesce((select sum(g.montant_ht) from deja g where g.espace_id = t.espace_id and g.objet_id = t.objet_id), 0) > 0
              and coalesce((select sum(g.montant_ht) from deja g where g.espace_id = t.espace_id and g.objet_id = t.objet_id), 0) + t.reste_ht > t.montant_objet + 0.005 then 'modifiee'
         when t.changee then 'modifiee'
         when t.a_choisir then 'chantier_a_choisir'
         when t.sans_cat then 'categorie'
         when t.ou = 'chantier' and li.chantier_ref is null then 'chantier_non_relie'     -- une part « Stock » part sans chantier
         when r.etat = 'retire' then 'chantier_retire'
       end as raison
  from tout t
  left join envois e on e.espace_id = t.espace_id and e.objet_id = t.objet_id
  left join public.v_chantiers_liens li on li.espace_id = t.espace_id and li.chantier_id = t.cible_id
  left join public.v_chantiers_tiers r on r.espace_id = li.espace_id and r.chantier_ref = li.chantier_ref
  left join public.chantiers c on c.espace_id = t.espace_id and c.id = t.cible_id;
comment on view public.v_envois_a_envoyer is 'Ce qui n''est pas encore parti, part par part, avec la raison quand une part ne peut pas partir. Le seul endroit qui le décide.';

-- ------------------------------------------------------------------ 4. Les fonctions d'écriture
create or replace function public.envois_verrouiller() returns void
language sql set search_path = public, pg_temp as
$$ select pg_advisory_xact_lock(hashtextextended('envois:' || public.espace_obligatoire(), 0)) $$;

create or replace function public.envois_exiger_personne(p_qui text) returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() or coalesce(current_setting('app.par_ou', true), '') <> 'ecran' or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Un envoi se lance par une personne, à l''écran' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  return public.espace_obligatoire();
end $$;

-- B5 : hors du mode relié (jour de Paris), rien ne part.
create or replace function public.envois_exiger_relie() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date) <> 'relie' then
    raise exception 'Les envois demandent le mode relié au logiciel de chantier' using errcode = 'P0001', detail = 'envoi_mode_autonome';
  end if;
end $$;

-- B1, B2, B3, B9 puis l'ajout d'UN envoi et de ses parts dans un lot (interne : appelée sous verrou par envois_creer_lot et envois_noter).
create or replace function public.envois_ajouter(p_lot uuid, p_connecteur text, v jsonb, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_objet uuid; v_numero text; v_origine text; v_four uuid; v_remplace uuid; v_ancien record; v_rang integer;
        v_id uuid := gen_random_uuid(); p jsonb; v_i integer := 0;
begin
  v_objet := (v ->> 'objet_id')::uuid; v_numero := btrim(v ->> 'numero_envoye'); v_origine := btrim(v ->> 'numero_origine');
  v_four := (v ->> 'fournisseur_id')::uuid; v_remplace := (v ->> 'remplace_id')::uuid;
  if v_objet is null or v_four is null or coalesce(v_numero, '') = '' or coalesce(v_origine, '') = '' or coalesce(btrim(v ->> 'fournisseur_nom'), '') = ''
     or (v_numero <> v_origine and left(v_numero, char_length(v_origine) + 1) <> v_origine || '-')
     or jsonb_typeof(v -> 'parts') is distinct from 'array' or jsonb_array_length(v -> 'parts') not between 1 and 200 then
    raise exception 'Envoi mal formé' using errcode = 'P0001', detail = 'envoi_invalide';
  end if;
  if (select count(distinct x ->> 'cle') from jsonb_array_elements(v -> 'parts') x) <> jsonb_array_length(v -> 'parts') then
    raise exception 'Une part deux fois' using errcode = 'P0001', detail = 'envoi_invalide';
  end if;

  if v_remplace is not null then
    select * into v_ancien from public.v_envois_tiers t where t.espace_id = v_espace and t.envoi_id = v_remplace;
    if not found or v_ancien.objet_id <> v_objet or v_ancien.numero_envoye <> v_numero or v_ancien.fournisseur_id <> v_four or v_ancien.connecteur <> p_connecteur
       or not (v_ancien.etat = 'refuse' or (v_ancien.etat = 'a_verifier' and v_ancien.introuvables_ecartes and v_ancien.dernier_type = 'relu_introuvable')) then
      raise exception 'Cet envoi ne peut pas être réessayé : vérifie-le de nouveau' using errcode = 'P0001', detail = 'reessai_refuse';
    end if;
    -- Les mêmes parts, ni plus ni moins, et des chantiers toujours reliés de la même façon.
    if jsonb_array_length(v -> 'parts') <> v_ancien.nb_parts or exists (
         select 1 from jsonb_array_elements(v -> 'parts') x
          where not exists (select 1 from public.envois_tiers_parts o where o.espace_id = v_espace and o.envoi_id = v_remplace and o.cle = x ->> 'cle'
                              and o.montant_ht = (x ->> 'montant_ht')::numeric and o.cible_ref is not distinct from x ->> 'cible_ref' and o.categorie = x ->> 'categorie')
             or x ->> 'cible_ref' is not null and not exists (select 1 from public.v_chantiers_liens k where k.espace_id = v_espace and k.chantier_ref = x ->> 'cible_ref' and k.chantier_id = (x ->> 'cible_id')::uuid)) then
      raise exception 'Les achats ont changé depuis le récapitulatif : relis-le.' using errcode = 'P0001', detail = 'contenu_change';
    end if;
    if not exists (select 1 from public.v_td_factures t where t.facture_id = v_objet and t.statut = 'acceptee') then
      raise exception 'Les achats ont changé depuis le récapitulatif : relis-le.' using errcode = 'P0001', detail = 'contenu_change';
    end if;
    if v_ancien.etat = 'a_verifier' then
      insert into public.envois_evenements (envoi_id, type, qui) values (v_remplace, 'remplace', p_qui);
    end if;
  end if;

  -- B3 : aucun autre envoi de cet objet en route ou à vérifier.
  if exists (select 1 from public.v_envois_tiers t where t.espace_id = v_espace and t.objet_id = v_objet and t.etat in ('prepare', 'en_cours', 'a_verifier')) then
    raise exception 'Un envoi de cette facture est en cours ou à vérifier' using errcode = 'P0001', detail = 'envoi_a_verifier';
  end if;

  -- B2, sur les deux chemins : une part déjà envoyée ne repart pas, et une ligne qui a changé depuis son envoi non plus.
  if exists (
       select 1 from public.v_envois_tiers t join public.envois_tiers_parts o on o.espace_id = t.espace_id and o.envoi_id = t.envoi_id
        where t.espace_id = v_espace and t.objet_id = v_objet and t.etat = 'envoye_verifie'
          and exists (select 1 from jsonb_array_elements(v -> 'parts') x
                       where split_part(x ->> 'cle', ':', 1) = split_part(o.cle, ':', 1)
                         and (x ->> 'cle' = o.cle or o.montant_ht is distinct from
                                (select sum(z.part_montant_ht) from public.v_affectation_lignes z
                                  where z.facture_id = v_objet and coalesce(z.ligne_id::text, z.rangee) || ':' || coalesce(z.chantier_id::text, z.ou) = o.cle)))) then
    raise exception 'Cette ligne a déjà été envoyée' using errcode = 'P0001', detail = 'deja_envoyee';
  end if;

  -- B2 et B7, sur les deux chemins (R-2) : chaque part est revérifiée contre ce qui peut partir MAINTENANT. Un réessai aussi : « refusé » n'est plus un envoi vivant et
  -- « à vérifier » vient d'être clos par « remplace » (annulé avec la transaction si on refuse ici), donc la vue dit l'affectation du jour.
  -- La vue est lue UNE fois pour la facture, pas une fois par part (elle est lente : délai de 10 s par requête).
  if exists (
       with a as materialized (select * from public.v_envois_a_envoyer s where s.espace_id = v_espace and s.objet_id = v_objet)
       select 1 from jsonb_array_elements(v -> 'parts') x
         left join a on a.cle = x.value ->> 'cle'
        where a.cle is null or a.raison is not null or a.montant_ht is distinct from (x.value ->> 'montant_ht')::numeric or a.cible_ref is distinct from (x.value ->> 'cible_ref')
           or a.cible_id is distinct from (x.value ->> 'cible_id')::uuid or a.categorie is distinct from (x.value ->> 'categorie')
           or a.numero <> v_origine or a.fournisseur_id <> v_four) then
    raise exception 'Les achats ont changé depuis le récapitulatif : relis-le.' using errcode = 'P0001', detail = 'contenu_change';
  end if;

  -- B1 : le rang d'essai. Un envoi de ce numéro qui existe encore (ou a réussi) interdit le numéro.
  if exists (select 1 from public.v_envois_tiers t where t.espace_id = v_espace and t.connecteur = p_connecteur and t.fournisseur_id = v_four and t.numero_envoye = v_numero
               and t.etat not in ('refuse', 'non_parti', 'remplace')) then
    raise exception 'Ce numéro a déjà servi pour un autre envoi.' using errcode = 'P0001', detail = 'numero_deja_servi';
  end if;
  select 1 + count(*) into v_rang from public.envois_tiers t where t.espace_id = v_espace and t.connecteur = p_connecteur and t.fournisseur_id = v_four and t.numero_envoye = v_numero;

  insert into public.envois_tiers (id, lot_id, connecteur, objet_id, numero_origine, numero_envoye, rang_essai, fournisseur_id, fournisseur_nom, date_objet, contenu, remplace_id)
  values (v_id, p_lot, p_connecteur, v_objet, v_origine, v_numero, v_rang, v_four, v ->> 'fournisseur_nom', (v ->> 'date_objet')::date, coalesce(v -> 'contenu', '{}'::jsonb), v_remplace);
  for p in select value from jsonb_array_elements(v -> 'parts') loop
    v_i := v_i + 1;
    insert into public.envois_tiers_parts (envoi_id, rang, cle, ligne_id, cible_id, cible_ref, categorie, designation, quantite, montant_ht)
    values (v_id, v_i, p ->> 'cle', (p ->> 'ligne_id')::uuid, (p ->> 'cible_id')::uuid, p ->> 'cible_ref', p ->> 'categorie', p ->> 'designation', (p ->> 'quantite')::numeric, (p ->> 'montant_ht')::numeric);
  end loop;
  return v_id;
end $$;

-- B7 : le clic. p_envois : un tableau d'envois préparés par le serveur.
create or replace function public.envois_creer_lot(p_connecteur text, p_empreinte text, p_mots text, p_envois jsonb, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.envois_exiger_personne(p_qui); v_lot uuid := gen_random_uuid(); v jsonb;
begin
  perform public.envois_exiger_relie();
  if coalesce(p_empreinte, '') = '' or coalesce(p_mots, '') = '' or jsonb_typeof(p_envois) is distinct from 'array' or jsonb_array_length(p_envois) not between 1 and 50 then
    raise exception 'Lot mal formé (50 factures au plus)' using errcode = 'P0001', detail = 'envoi_invalide';
  end if;
  perform public.envois_verrouiller();
  -- B4 : un seul lot vivant par espace.
  if exists (select 1 from public.v_envois_tiers t where t.espace_id = v_espace and t.etat in ('prepare', 'en_cours')) then
    raise exception 'Un envoi est déjà en cours' using errcode = 'P0001', detail = 'lot_en_cours';
  end if;
  perform set_config('app.envoi_fn', '1', true);
  insert into public.envois_lots (id, connecteur, empreinte, mots, voie, qui) values (v_lot, p_connecteur, p_empreinte, p_mots, 'clic', btrim(p_qui));
  for v in select value from jsonb_array_elements(p_envois) loop
    perform public.envois_ajouter(v_lot, p_connecteur, v, btrim(p_qui));
  end loop;
  perform set_config('app.envoi_fn', '', true);
  return v_lot;
end $$;

-- Ranger un envoi fait par un autre chemin : il entre « à vérifier », jamais « vérifié » (B10).
create or replace function public.envois_noter(p_connecteur text, p_envoi jsonb, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.envois_exiger_personne(p_qui); v_lot uuid := gen_random_uuid(); v_id uuid;
begin
  perform public.envois_exiger_relie();
  perform public.envois_verrouiller();
  perform set_config('app.envoi_fn', '1', true);
  insert into public.envois_lots (id, connecteur, empreinte, mots, voie, qui) values (v_lot, p_connecteur, 'note', 'note', 'note', btrim(p_qui));
  v_id := public.envois_ajouter(v_lot, p_connecteur, p_envoi - 'remplace_id', btrim(p_qui));
  insert into public.envois_evenements (envoi_id, type, qui) values (v_id, 'note', btrim(p_qui));
  perform set_config('app.envoi_fn', '', true);
  return v_id;
end $$;

-- B6, B8, B10 : les événements de la voie du robot. « appel_lance » seulement sur un envoi « préparé » ; le serveur n'appelle qu'APRÈS la validation de cette ligne.
create or replace function public.envois_evenement(p_envoi uuid, p_type text, p_detail jsonb default '{}'::jsonb) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.tiers_exiger_copie(); t record; v_bon boolean;
begin
  perform public.envois_verrouiller();
  select * into t from public.v_envois_tiers v where v.espace_id = v_espace and v.envoi_id = p_envoi;
  if not found then
    raise exception 'Envoi introuvable' using errcode = 'P0001', detail = 'envoi_introuvable';
  end if;
  v_bon := case p_type
    when 'appel_lance' then t.etat = 'prepare'
    when 'non_parti' then t.etat = 'prepare'
    when 'parti' then t.appel_le is not null and t.etat in ('en_cours', 'a_verifier')
    when 'refuse' then t.appel_le is not null and not t.parti and t.etat in ('en_cours', 'a_verifier') and t.dernier_type is null
    when 'a_verifier' then t.etat in ('en_cours', 'a_verifier')
    when 'relu_introuvable' then t.etat in ('en_cours', 'a_verifier')
    when 'envoye_verifie' then t.etat in ('en_cours', 'a_verifier')
    else false end;
  if not coalesce(v_bon, false) then
    raise exception 'Cet événement ne va pas avec l''état de l''envoi' using errcode = 'P0001', detail = 'envoi_etat';
  end if;
  if p_type = 'appel_lance' then perform public.envois_exiger_relie(); end if;
  perform set_config('app.envoi_fn', '1', true);
  insert into public.envois_evenements (envoi_id, type, detail) values (p_envoi, p_type, coalesce(p_detail, '{}'::jsonb));
  perform set_config('app.envoi_fn', '', true);
end $$;

create or replace function public.regler_date_envois(p_depuis date, p_qui text, p_qui_id uuid default null) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.envois_exiger_personne(p_qui); v_avant date; v_id uuid;
begin
  if p_depuis is null or not isfinite(p_depuis) then
    raise exception 'La date de départ est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
  end if;
  perform public.envois_verrouiller();
  select r.envois_depuis into v_avant from public.rentabilite_reglages r where r.espace_id = v_espace order by r.ordre desc limit 1;
  if v_avant = p_depuis then return 'inchange'; end if;
  perform set_config('app.envoi_fn', '1', true);
  insert into public.rentabilite_reglages (envois_depuis) values (p_depuis) returning id into v_id;
  perform set_config('app.envoi_fn', '', true);
  perform public.journaliser_modification('rentabilite_reglages', v_id, 'creation', btrim(p_qui), p_qui_id,
    case when v_avant is not null then jsonb_build_object('envois_depuis', v_avant) end, jsonb_build_object('envois_depuis', p_depuis));
  return v_id::text;
end $$;

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage)
do $$
declare t text;
begin
  foreach t in array array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages', 'v_envois_tiers', 'v_envois_a_envoyer'] loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', t);
    execute format('grant select on public.%I to porte', t);
  end loop;
end $$;
grant insert on public.envois_lots, public.envois_tiers, public.envois_tiers_parts, public.envois_evenements, public.rentabilite_reglages to porte;
-- Le robot : lire les envois et leur ajouter un événement. Ni lot, ni envoi, ni part.
grant select on public.envois_lots, public.envois_tiers, public.envois_tiers_parts, public.envois_evenements, public.v_envois_tiers to robot_tiers;
grant insert on public.envois_evenements to robot_tiers;

do $$
declare f text;
begin
  foreach f in array array['envois_bons(uuid)', 'envois_garde()', 'envois_verrouiller()', 'envois_exiger_personne(text)', 'envois_exiger_relie()', 'envois_ajouter(uuid, text, jsonb, text)',
                           'envois_creer_lot(text, text, text, jsonb, text)', 'envois_noter(text, jsonb, text)', 'envois_evenement(uuid, text, jsonb)', 'regler_date_envois(date, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
  end loop;
  foreach f in array array['envois_bons(uuid)', 'envois_verrouiller()', 'envois_exiger_personne(text)', 'envois_exiger_relie()', 'envois_ajouter(uuid, text, jsonb, text)',
                           'envois_creer_lot(text, text, text, jsonb, text)', 'envois_noter(text, jsonb, text)', 'regler_date_envois(date, text, uuid)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
  -- Le filet des secrets est une contrainte de la table : la porte le traverse quand elle note ou remplace.
  grant execute on function public.tiers_detail_propre(jsonb) to porte;
  foreach f in array array['envois_verrouiller()', 'envois_exiger_relie()', 'envois_evenement(uuid, text, jsonb)', 'rentabilite_mode_au(date)'] loop
    execute format('grant execute on function public.%s to robot_tiers', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('envois_lots', 'source', null, null, false, 'Un clic « envoyer » vers le logiciel de chantier : qui, quand, ce qui a été confirmé.',
   'Un historique en ajout seul : une ligne par clic.'),
  ('envois_tiers', 'source', null, null, false, 'Un envoi d''une facture vers le logiciel de chantier, avec le numéro envoyé.',
   'Un historique en ajout seul : plusieurs envois par facture ; l''unicité porte sur le numéro envoyé et le rang d''essai.'),
  ('envois_tiers_parts', 'source', null, null, false, 'Les parts portées par chaque envoi.', 'Un historique en ajout seul : les parts d''un envoi.'),
  ('envois_evenements', 'source', null, null, false, 'Ce qui arrive à un envoi : appel lancé, refusé, à vérifier, vérifié…', 'Un historique en ajout seul : plusieurs lignes par envoi.'),
  ('rentabilite_reglages', 'source', null, null, false, 'La date de départ des envois vers le logiciel de chantier.',
   'Un historique en ajout seul : la dernière ligne fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t)
  from unnest(array['envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les envois se lancent depuis l''écran « Envoyer les achats ».'
 where objet in ('envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements') and espace_id = public.espace_courant();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'La date de départ se règle depuis l''écran « Envoyer les achats ».'
 where objet = 'rentabilite_reglages' and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
