-- 157 : LES LIENS ENTRE LES BONS DE LIVRAISON (BL) SCANNÉS ET LES FACTURES (rapprochement des BL, PR B, 22/12/2026 ; la base et ses portes : aucun écran, rien d'allumé).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques, dans chaque espace qui a le
-- module Achats. Prérequis : 036 (factures de test), 100 (bons_de_facture), 104 (fournisseur_facture_ia) et 139 (lecture des BL) ; garde ci-dessous.
-- Aucune ligne existante n'est modifiée ; aucune fonction ni vue existante n'est réécrite ; aucun « security definer ». Le code marche SANS elle (« pas encore installé »).
--
-- Ce que fait ce fichier :
--   1. `achats_bl_liens` (source, AJOUT SEUL) : une ligne par geste d'une personne sur une paire (facture, bon cité, BL scanné) : valide, refuse, reprendre, defait. L'état d'une
--      paire est son dernier geste : `valide` = liée ; `refuse` = refusée ; `reprendre`, `defait` ou aucun geste = de nouveau proposable.
--   2. `bl_obstacle(…)` : LA règle « ce BL peut-il être proposé pour cette facture » (même fournisseur, date), une seule fois, ici. `bl_autre_facture(…)` : LA règle de l'alerte
--      « déjà sur une autre facture » ; `bl_alerte_texte(…)` : sa phrase.
--   3. Trois vues : `v_bons_facture` (les bons cités), `v_bl_rapprochement` (les deux listes : lie, propose, cite_sans_recu, recu_sans_cite) et `v_bl_facture` (les comptes par facture).
--      L'alerte « déjà sur une autre facture » (code deja_lie) est calculée à la lecture, jamais rangée : un rejet annulé la fait revenir tout seul.
--   4. Cinq fonctions, le SEUL chemin d'écriture (rôle porte, droits de l'appelant ; l'écran ou l'assistant d'une personne ; jamais n8n ni un robot) :
--      valider_lien_bl, refuser_lien_bl, reprendre_lien_bl, defaire_lien_bl, corriger_numero_bl.
--   5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi, droits, copie par espace.
-- PIÈGE DU REJEU : APRÈS TOUT REJEU DE 007, REJOUER 139 PUIS 157 (007 redonne des droits à robot_reflets ; 139 retire à porte l'ajout dans achats_bl_lectures, que 157 redonne).
-- Rejouable. Retour arrière : scripts/157-revenir.sql (il garde la table et ses lignes ; à jouer AVANT 139-revenir.sql). Prouvée par le test 157_bl_liens.sql (et 02, 14, 51, 56, 139).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_factures_test') is null or to_regprocedure('public.bons_de_facture(uuid)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null
     or to_regclass('public.v_bl_recus') is null or to_regprocedure('public.cle_bl(text)') is null then
    raise exception '157 demande les migrations 036 (v_factures_test), 100 (bons_de_facture), 104 (fournisseur_facture_ia) et 139 (v_bl_recus, cle_bl)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table des liens (AJOUT SEUL)
create or replace function public.liste_bl_liens_gestes() returns text[] language sql immutable parallel safe as $$ select array['valide', 'refuse', 'reprendre', 'defait']::text[] $$;

create table if not exists public.achats_bl_liens (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                      -- ordre SÛR : l'état d'une paire est sa ligne au plus grand ordre
  facture_id uuid not null,
  bon_numero text not null check (char_length(bon_numero) between 1 and 80),      -- tel que lu sur la facture
  bl_recu_id uuid not null,                                                       -- le BL scanné
  geste text not null,
  cle_facture_vue text,                                                           -- la clé du bon au moment du geste
  cle_bl_vue text,                                                                -- la clé du BL au moment du geste
  force boolean not null default false,                                           -- vrai : lié MALGRÉ une mise en garde (fournisseur ou date)
  autre_facture_vue uuid                                                          -- la facture citée par l'alerte « déjà sur la facture X » au moment du geste : une trace, jamais relue
);
select public.poser_socle('achats_bl_liens');
create index if not exists achats_bl_liens_paire_idx on public.achats_bl_liens (espace_id, facture_id, bon_numero, bl_recu_id, ordre desc);
create index if not exists achats_bl_liens_bl_idx on public.achats_bl_liens (espace_id, bl_recu_id, ordre desc);
-- public.factures est une VUE : les clés étrangères visent la table d'identité des factures (même espace). Posées une seule fois.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_liens'::regclass and conname = 'achats_bl_liens_facture_fk') then
    alter table public.achats_bl_liens add constraint achats_bl_liens_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_liens'::regclass and conname = 'achats_bl_liens_bl_fk') then
    alter table public.achats_bl_liens add constraint achats_bl_liens_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_liens'::regclass and conname = 'achats_bl_liens_autre_fk') then
    alter table public.achats_bl_liens add constraint achats_bl_liens_autre_fk foreign key (espace_id, autre_facture_vue) references public.factures_identite (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_liens_ajout_seul on public.achats_bl_liens;
create trigger achats_bl_liens_ajout_seul before update on public.achats_bl_liens for each row execute function public.ajout_seul();

-- La garde : aucune écriture directe, quel que soit l'appelant. Chaque fonction pose le réglage local juste avant son ajout et le vide juste après.
create or replace function public.achats_bl_liens_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_par_fonction', true), '') <> 'oui' then
    raise exception 'Rapprochement des BL : un lien passe par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_liens_garde on public.achats_bl_liens;
create trigger achats_bl_liens_garde before insert on public.achats_bl_liens for each row execute function public.achats_bl_liens_garde();

-- ------------------------------------------------------------------ 2. La règle et la phrase (une seule fois)
-- Ce qui empêche de PROPOSER un BL pour une facture de même numéro (vide = rien). Même fournisseur : si les deux SIREN existent, eux seuls décident ; sinon les deux noms mis au propre
-- (normaliser_texte) doivent être égaux ; aucune ressemblance floue. De quoi comparer manque (facture sans fournisseur, BL sans nom) : « non lu ». Une date absente ne bloque pas.
create or replace function public.bl_obstacle(p_siren_facture text, p_nom_facture text, p_date_facture date, p_siren_bl text, p_nom_bl text, p_date_bon date) returns text
language sql immutable parallel safe as $$
  select case
    when p_siren_facture is not null and p_siren_bl is not null and p_siren_facture <> p_siren_bl then 'fournisseur_different'
    when (p_siren_facture is null or p_siren_bl is null) and (public.normaliser_texte(p_nom_facture) = '' or public.normaliser_texte(p_nom_bl) = '') then 'fournisseur_non_lu'
    when (p_siren_facture is null or p_siren_bl is null) and public.normaliser_texte(p_nom_facture) <> public.normaliser_texte(p_nom_bl) then 'fournisseur_different'
    when p_date_bon > p_date_facture then 'bl_posterieur'
  end
$$;
comment on function public.bl_obstacle(text, text, date, text, text, date) is 'La règle unique « ce BL peut-il être proposé pour cette facture » (à numéro égal) : fournisseur_different, fournisseur_non_lu, bl_posterieur, ou vide.';

create or replace function public.bl_alerte_texte(p_code text, p_numero_facture text) returns text
language sql immutable parallel safe as $$
  select case p_code when 'deja_lie' then
    'Ce bon de livraison est déjà sur ' || case when btrim(coalesce(p_numero_facture, '')) = '' then 'une autre facture' else 'la facture ' || btrim(p_numero_facture) end || ' : facturé deux fois ?' end
$$;

-- LA règle de l'alerte « déjà sur une autre facture » (code deja_lie), une seule fois, calculée à la lecture. Rend l'AUTRE facture qui a un lien en vigueur avec ce BL (celle du lien le
-- plus ancien), ou vide. Jamais une facture rejetée, de test ou archivée ; jamais si l'une des deux est un avoir (type EN VIGUEUR, correction d'une personne comprise).
create or replace function public.bl_autre_facture(p_facture_id uuid, p_bl_recu_id uuid) returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select d.facture_id
    from (select distinct on (l.facture_id, l.bon_numero) l.facture_id, l.geste, l.ordre from public.achats_bl_liens l
           where l.bl_recu_id = p_bl_recu_id order by l.facture_id, l.bon_numero, l.ordre desc) d
    join public.factures g on g.id = d.facture_id
   where d.geste = 'valide' and d.facture_id <> p_facture_id
     and g.statut <> 'refusee' and g.archivee_le is null and g.type_document is distinct from 'avoir'
     and not exists (select 1 from public.v_factures_test t where t.facture_id = g.id)
     and (select f.type_document from public.factures f where f.id = p_facture_id) is distinct from 'avoir'
   order by d.ordre limit 1
$$;

-- bons_de_facture (100) telle quelle, déclarée STABLE (elle ne fait que lire ; 100 l'a laissée « volatile », le réglage par défaut). Sans cela PostgreSQL calcule les bons de TOUTES les
-- factures avant de n'en garder qu'une : mesuré à 3 s au lieu de quelques millisecondes sur 5 000 factures, à chaque clic.
create or replace function public.bl_bons_de_facture(p_facture_id uuid) returns table (numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language sql stable as $$ select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang from public.bons_de_facture(p_facture_id) b $$;   -- sans « set » : PostgreSQL la déplie, aucun coût en plus

-- ------------------------------------------------------------------ 3. Les vues
-- Les bons cités par une facture ni de test, ni refusée, ni archivée. La règle des bons reste celle de bons_de_facture (100). Un numéro présent deux fois sur la facture = UN bon.
create or replace view public.v_bons_facture with (security_invoker = true) as
select f.id as facture_id, b.numero as bon_numero, public.cle_bl(b.numero) as cle,
       min(b.rang) as rang, min(b.premiere_ligne) as premiere_ligne, max(b.derniere_ligne) as derniere_ligne,
       public.fournisseur_facture_ia(f.id) as fournisseur_id, f.date_facture
  from public.factures f
 cross join lateral public.bl_bons_de_facture(f.id) b
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
 group by f.id, f.date_facture, b.numero;

-- Les deux listes. Une ligne par bon cité (lie, propose, cite_sans_recu), une par lien dont le bon a disparu de la facture (lie, bon_cite faux), une par BL sans lien ni proposition
-- (recu_sans_cite, facture vide). Pour cite_sans_recu avec une raison qui parle d'un BL (fournisseur, date), bl_recu_id est ce BL : la personne peut le lier à la main.
-- Un BL refusé pour ce bon y est aussi (geste_vu = refuse, ordre_vu : de quoi reprendre le refus) ; la raison est alors pas_encore_recu : le bon attend toujours le sien.
-- « not materialized » : une lecture filtrée sur une facture ne calcule que les bons de cette facture.
create or replace view public.v_bl_rapprochement with (security_invoker = true) as
with bl as materialized (
  select r.bl_recu_id, r.recu_le, r.numero, r.cle, r.fournisseur, r.siren, r.date_bon, r.etat, r.raison, r.numero_origine
    from public.v_bl_recus r
), derniers as materialized (   -- le dernier geste de chaque paire
  select distinct on (l.facture_id, l.bon_numero, l.bl_recu_id) l.facture_id, l.bon_numero, l.bl_recu_id, l.geste, l.ordre, l.cle_bl_vue
    from public.achats_bl_liens l
   order by l.facture_id, l.bon_numero, l.bl_recu_id, l.ordre desc
), lies as materialized (       -- les liens en vigueur des factures suivies (même périmètre que v_bons_facture)
  select d.facture_id, d.bon_numero, d.bl_recu_id, d.cle_bl_vue, f.date_facture
    from derniers d join public.factures f on f.id = d.facture_id
   where d.geste = 'valide' and f.statut <> 'refusee' and f.archivee_le is null
     and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
), partages as materialized (   -- les BL liés à plusieurs factures suivies : l'alerte (bl_autre_facture) n'est demandée que s'il y a une AUTRE facture
  select l.bl_recu_id from lies l group by l.bl_recu_id having count(distinct l.facture_id) > 1
), bons as not materialized (
  select b.facture_id, b.bon_numero, b.cle, b.fournisseur_id, b.date_facture, fo.siren, fo.nom,
         row_number() over (partition by b.facture_id, b.cle order by b.rang, b.bon_numero) as place   -- deux numéros de même clé : le BL n'est proposé qu'au premier
    from public.v_bons_facture b left join public.fournisseurs fo on fo.id = b.fournisseur_id
), paires as not materialized ( -- chaque bon (cité, ou lié et disparu de la facture) avec son lien ; un regroupement, pas une jointure complète : une lecture filtrée sur une facture reste rapide
  select u.facture_id, u.bon_numero, bool_or(u.cite) as bon_cite, max(u.cle) as cle, (array_agg(u.fournisseur_id) filter (where u.cite))[1] as fournisseur_id, max(u.date_facture) as date_facture,
         max(u.siren) as siren, max(u.nom) as nom, min(u.place) as place, (array_agg(u.bl_lie) filter (where u.bl_lie is not null))[1] as bl_lie, max(u.cle_bl_vue) as cle_bl_vue
    from (select b.facture_id, b.bon_numero, true as cite, b.cle, b.fournisseur_id, b.date_facture, b.siren, b.nom, b.place, null::uuid as bl_lie, null::text as cle_bl_vue from bons b
          union all
          select l.facture_id, l.bon_numero, false, null, null, l.date_facture, null, null, null, l.bl_recu_id, l.cle_bl_vue from lies l) u
   group by u.facture_id, u.bon_numero
), croise as not materialized ( -- un bon sans lien : une ligne par BL de même clé, avec ce qui empêche de le proposer (« ok » : rien)
  select b.facture_id, b.bon_numero, b.bon_cite, b.fournisseur_id, b.date_facture, b.bl_lie, b.cle_bl_vue, r.bl_recu_id as bl_possible, r.recu_le,
         case when r.bl_recu_id is null then null
              when d.geste = 'refuse' then 'refuse'
              when b.place > 1 or char_length(b.bon_numero) > 80 or (b.facture_id, r.bl_recu_id) in (select l.facture_id, l.bl_recu_id from lies l) then 'ailleurs'
              else coalesce(public.bl_obstacle(b.siren, b.nom, b.date_facture, r.siren, r.fournisseur, r.date_bon), 'ok') end as obstacle
    from paires b
    left join bl r on r.cle = b.cle and b.bl_lie is null
    left join derniers d on d.facture_id = b.facture_id and d.bon_numero = b.bon_numero and d.bl_recu_id = r.bl_recu_id
), etat as not materialized (   -- choix = 1 : ce que l'on dit du bon ; entre deux BL proposables, le premier reçu
  select c.*, row_number() over (partition by c.facture_id, c.bon_numero order by
           case c.obstacle when 'ok' then 1 when 'bl_posterieur' then 2 when 'fournisseur_non_lu' then 3 when 'fournisseur_different' then 4 when 'refuse' then 5 else 6 end, c.recu_le, c.bl_possible) as choix
    from croise c
), cote_facture as not materialized (
  select case when e.bl_lie is not null then 'lie' when e.obstacle = 'ok' then 'propose' else 'cite_sans_recu' end as sens,
         e.facture_id, e.bon_numero, e.bon_cite, e.fournisseur_id, e.date_facture, e.cle_bl_vue,
         coalesce(e.bl_lie, case when e.obstacle <> 'ailleurs' then e.bl_possible end) as bl_recu_id,
         case when e.obstacle in ('bl_posterieur', 'fournisseur_non_lu', 'fournisseur_different') then e.obstacle end as obstacle
    from etat e where e.choix = 1
), cote_bl as not materialized ( -- pourquoi un BL n'est pas proposé, vu des bons de même clé (proposé : vrai s'il l'est pour au moins un)
  select e.bl_possible as bl_recu_id, bool_or(e.obstacle = 'ok' and e.choix = 1) as propose, bool_or(e.obstacle = 'ok' and e.choix > 1) as second,
         min(case e.obstacle when 'bl_posterieur' then 1 when 'fournisseur_non_lu' then 2 when 'fournisseur_different' then 3 end) as cause
    from etat e where e.bl_possible is not null group by e.bl_possible
), doublons as not materialized ( -- le même BL (même clé, même fournisseur) reçu plus tôt, ou déjà lié
  select distinct r.bl_recu_id
    from bl r join bl a on a.cle = r.cle and a.bl_recu_id <> r.bl_recu_id
   where public.bl_obstacle(a.siren, a.fournisseur, null, r.siren, r.fournisseur, null) is null
     and ((a.recu_le, a.bl_recu_id) < (r.recu_le, r.bl_recu_id) or a.bl_recu_id in (select l.bl_recu_id from lies l))
)
select x.sens, x.facture_id, x.bon_numero, x.bl_recu_id, x.bon_cite,
       case when x.bon_cite then x.fournisseur_id else public.fournisseur_facture_ia(x.facture_id) end as fournisseur_id,
       r.fournisseur as fournisseur_bl, r.date_bon, x.date_facture, r.recu_le, d.ordre as ordre_vu, d.geste as geste_vu, r.numero as numero_bl, r.numero_origine,
       y.raison, public.bl_raison_texte(y.raison) as raison_texte,
       case when a.id is not null then 'deja_lie' end as alerte, case when a.id is not null then 'orange' end as alerte_niveau,
       case when a.id is not null then public.bl_alerte_texte('deja_lie', a.numero) end as alerte_texte, a.id as autre_facture_id, a.numero as autre_facture_numero
  from cote_facture x
  left join bl r on r.bl_recu_id = x.bl_recu_id
  left join derniers d on d.facture_id = x.facture_id and d.bon_numero = x.bon_numero and d.bl_recu_id = x.bl_recu_id
  left join lateral (select case when (x.sens = 'lie' and x.bl_recu_id in (select p.bl_recu_id from partages p)) or (x.sens = 'propose' and x.bl_recu_id in (select l.bl_recu_id from lies l)) then public.bl_autre_facture(x.facture_id, x.bl_recu_id) end as id) u on true
  left join lateral (select u.id, (select f.numero from public.factures f where f.id = u.id) as numero where u.id is not null) a on true
 cross join lateral (select case x.sens when 'lie' then case when not x.bon_cite or r.cle is distinct from x.cle_bl_vue then 'numero_change' end
                                        when 'cite_sans_recu' then coalesce(x.obstacle, 'pas_encore_recu') end as raison) y
union all
select 'recu_sans_cite', null, null, r.bl_recu_id, false, null, r.fournisseur, r.date_bon, null, r.recu_le, null, null, r.numero, r.numero_origine,
       z.raison, public.bl_raison_texte(z.raison), null, null, null, null, null
  from bl r
  left join cote_bl c on c.bl_recu_id = r.bl_recu_id
  left join doublons o on o.bl_recu_id = r.bl_recu_id
 cross join lateral (select case
      when r.cle is null then coalesce(r.raison, case when r.etat is null and exists (select 1 from public.achats_bl_recus b where b.id = r.bl_recu_id and (b.cree_le >= public.bl_lecture_depuis()
                                                          or exists (select 1 from public.achats_bl_reprises q where q.bl_recu_id = b.id))) then 'lecture_en_cours' else 'numero_non_lu' end)
      when o.bl_recu_id is not null or c.second then 'doublon_de_scan'
      else (array['bl_posterieur', 'fournisseur_non_lu', 'fournisseur_different'])[c.cause] end as raison) z
 where not coalesce(c.propose, false) and r.bl_recu_id not in (select l.bl_recu_id from lies l);

-- Les comptes par facture : le SEUL endroit où ce calcul est fait. pct : reçus ÷ cités, en pour cent, à un chiffre après la virgule ; vide sans bon cité (la raison dit pourquoi).
-- deja_ailleurs : les bons LIÉS qui portent l'alerte deja_lie. extraction = celle du scan affiché, le même que lit bons_de_facture (prouvé par le test 157).
create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, public.bl_raison_texte(y.raison) as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb then 'bons_non_surs'
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id);

-- ------------------------------------------------------------------ 4. Les cinq fonctions (droits de l'appelant ; rôle porte seulement)
-- Qui et par où : une personne, par l'écran ou son assistant ; jamais n8n ni un robot (même règle que affecter_facture, 100). La personne est celle de la séance.
create or replace function public.bl_exiger_personne() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt')
     or current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier']) then
    raise exception 'Un bon de livraison se rapproche par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not coalesce(public.est_personne_valide(public.utilisateur_courant()), false) then
    raise exception 'Un bon de livraison est rapproché par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
end $$;

-- Un geste à la fois par BL (le rôle porte ne peut pas verrouiller une ligne de achats_bl_recus).
create or replace function public.bl_verrouiller(p_bl_recu_id uuid) returns void
language sql
set search_path = public, pg_temp as $$ select pg_advisory_xact_lock(hashtextextended('bl_lien|' || public.espace_obligatoire() || '|' || p_bl_recu_id::text, 0)) $$;

-- La réponse d'un geste : ce que les vues disent maintenant du bon. L'avertissement est l'alerte de la vue, pour un lien seulement.
create or replace function public.bl_lien_reponse(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_resultat text, p_ordre bigint) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record;
begin
  select r.sens, r.raison, r.raison_texte, r.alerte, r.alerte_niveau, r.alerte_texte, r.autre_facture_id, r.autre_facture_numero into v
    from public.v_bl_rapprochement r where r.facture_id = p_facture_id and r.bon_numero = p_bon_numero
   order by (r.bl_recu_id = p_bl_recu_id) desc nulls last limit 1;
  return jsonb_build_object('resultat', p_resultat, 'ordre', p_ordre, 'sens', v.sens, 'raison', v.raison, 'raison_texte', v.raison_texte)
      || case when v.sens = 'lie' and v.alerte is not null then jsonb_build_object('avertissement', v.alerte, 'alerte_niveau', v.alerte_niveau, 'alerte_texte', v.alerte_texte,
                                                                                   'autre_facture_id', v.autre_facture_id, 'autre_facture_numero', v.autre_facture_numero)
              else '{}'::jsonb end;
end $$;

-- L'ajout d'une ligne (appelée par les quatre gestes, après leurs contrôles) : la marque est posée juste avant et vidée juste après.
create or replace function public.bl_lien_ecrire(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_geste text, p_force boolean, p_autre uuid) returns bigint
language plpgsql
set search_path = public, pg_temp as $$
declare v_ordre bigint;
begin
  perform public.bl_exiger_personne();
  begin
    perform set_config('app.bl_par_fonction', 'oui', true);
    insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste, cle_facture_vue, cle_bl_vue, force, autre_facture_vue)
    values (p_facture_id, p_bon_numero, p_bl_recu_id, p_geste, public.cle_bl(p_bon_numero), (select r.cle from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id), p_force, p_autre)
    returning ordre into v_ordre;
    perform set_config('app.bl_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_par_fonction', '', true);
    raise;
  end;
  return v_ordre;
end $$;

create or replace function public.valider_lien_bl(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_ordre_vu bigint, p_numero_bl_vu text, p_force boolean default false)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_archive timestamptz; v_bl record; v_bon record; v_cur record; v_obstacle text; v_ordre bigint;
begin
  perform public.bl_exiger_personne();
  -- Verrous, toujours dans cet ordre : la facture, puis le BL.
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.archive_le into v_archive from public.factures_identite i where i.id = p_facture_id;
  if not found then raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable'; end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_refusee'; end if;
  if v_archive is not null then raise exception 'La facture est archivée' using errcode = 'P0001', detail = 'facture_archivee'; end if;
  perform public.bl_verrouiller(p_bl_recu_id);
  select r.numero, r.cle, r.fournisseur, r.siren, r.date_bon into v_bl from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  select l.ordre, l.geste into v_cur from public.achats_bl_liens l
   where l.facture_id = p_facture_id and l.bon_numero = p_bon_numero and l.bl_recu_id = p_bl_recu_id order by l.ordre desc limit 1;
  -- Double clic : la paire est déjà liée, rien n'est écrit.
  if v_cur.geste = 'valide' then return public.bl_lien_reponse(p_facture_id, p_bon_numero, p_bl_recu_id, 'deja_fait', v_cur.ordre); end if;
  select b.cle, b.date_facture, fo.siren, fo.nom into v_bon
    from public.v_bons_facture b left join public.fournisseurs fo on fo.id = b.fournisseur_id where b.facture_id = p_facture_id and b.bon_numero = p_bon_numero;
  if not found or char_length(p_bon_numero) > 80 then raise exception 'Ce bon de livraison n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu'; end if;
  if v_cur.ordre is distinct from p_ordre_vu or v_bl.numero is distinct from p_numero_bl_vu then
    raise exception 'Ce rapprochement vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_bon.cle is null or v_bl.cle is distinct from v_bon.cle then
    raise exception 'Le numéro du bon de livraison scanné n''est pas celui de la facture' using errcode = 'P0001', detail = 'numero_different';
  end if;
  if exists (select 1 from (select distinct on (l.bl_recu_id) l.bl_recu_id, l.geste from public.achats_bl_liens l
                             where l.facture_id = p_facture_id and l.bon_numero = p_bon_numero order by l.bl_recu_id, l.ordre desc) x where x.geste = 'valide') then
    raise exception 'Ce bon de la facture a déjà son bon de livraison scanné' using errcode = 'P0001', detail = 'bon_deja_lie';
  end if;
  -- La mise en garde : sans « force », le refus porte la phrase de la base ; avec, le lien est écrit et la trace dit qu'il a été forcé.
  v_obstacle := public.bl_obstacle(v_bon.siren, v_bon.nom, v_bon.date_facture, v_bl.siren, v_bl.fournisseur, v_bl.date_bon);
  if v_obstacle is not null and not coalesce(p_force, false) then
    raise exception '%', public.bl_raison_texte(v_obstacle) using errcode = 'P0001', detail = v_obstacle;
  end if;
  -- Le même BL déjà sur une autre facture : le lien est écrit quand même ; la réponse porte l'alerte, et le geste garde la trace de la facture citée.
  v_ordre := public.bl_lien_ecrire(p_facture_id, p_bon_numero, p_bl_recu_id, 'valide', v_obstacle is not null, public.bl_autre_facture(p_facture_id, p_bl_recu_id));
  return public.bl_lien_reponse(p_facture_id, p_bon_numero, p_bl_recu_id, 'ecrit', v_ordre);
end $$;

-- Les trois autres gestes : mêmes contrôles d'entrée (personne, facture, verrous), puis « même geste deux fois » (rien d'écrit), puis « a changé », puis leur refus propre.
-- Un lien se défait même si le bon a disparu de la facture.
create or replace function public.bl_lien_geste(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_ordre_vu bigint, p_geste text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_cur record; v_ordre bigint;
begin
  perform public.bl_exiger_personne();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable'; end if;
  perform public.bl_verrouiller(p_bl_recu_id);
  if not exists (select 1 from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id) then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  select l.ordre, l.geste into v_cur from public.achats_bl_liens l
   where l.facture_id = p_facture_id and l.bon_numero = p_bon_numero and l.bl_recu_id = p_bl_recu_id order by l.ordre desc limit 1;
  if v_cur.geste = p_geste then return public.bl_lien_reponse(p_facture_id, p_bon_numero, p_bl_recu_id, 'deja_fait', v_cur.ordre); end if;
  if v_cur.ordre is distinct from p_ordre_vu then
    raise exception 'Ce rapprochement vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;
  if p_geste = 'refuse' and not exists (select 1 from public.v_bl_rapprochement r where r.facture_id = p_facture_id and r.bon_numero = p_bon_numero and r.bl_recu_id = p_bl_recu_id and r.sens = 'propose') then
    raise exception 'Ce bon de livraison n''est pas proposé pour cette facture' using errcode = 'P0001', detail = 'pas_de_proposition';
  elsif p_geste = 'reprendre' and v_cur.geste is distinct from 'refuse' then
    raise exception 'Ce bon de livraison n''a pas été refusé' using errcode = 'P0001', detail = 'pas_de_refus';
  elsif p_geste = 'defait' and v_cur.geste is distinct from 'valide' then
    raise exception 'Ce bon de livraison n''est pas lié à cette facture' using errcode = 'P0001', detail = 'pas_de_lien';
  end if;
  v_ordre := public.bl_lien_ecrire(p_facture_id, p_bon_numero, p_bl_recu_id, p_geste, false, null);
  return public.bl_lien_reponse(p_facture_id, p_bon_numero, p_bl_recu_id, 'ecrit', v_ordre);
end $$;
create or replace function public.refuser_lien_bl(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_ordre_vu bigint) returns jsonb
language sql set search_path = public, pg_temp as $$ select public.bl_lien_geste(p_facture_id, p_bon_numero, p_bl_recu_id, p_ordre_vu, 'refuse') $$;
create or replace function public.reprendre_lien_bl(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_ordre_vu bigint) returns jsonb
language sql set search_path = public, pg_temp as $$ select public.bl_lien_geste(p_facture_id, p_bon_numero, p_bl_recu_id, p_ordre_vu, 'reprendre') $$;
create or replace function public.defaire_lien_bl(p_facture_id uuid, p_bon_numero text, p_bl_recu_id uuid, p_ordre_vu bigint) returns jsonb
language sql set search_path = public, pg_temp as $$ select public.bl_lien_geste(p_facture_id, p_bon_numero, p_bl_recu_id, p_ordre_vu, 'defait') $$;

-- Corriger à la main le numéro (et le fournisseur) d'un BL, ou remettre la lecture de l'IA. v_bl_recus prend TOUTES ses colonnes sur la ligne courante : la saisie recopie donc les
-- valeurs courantes non corrigées. Un nom de fournisseur changé vide le SIREN (il appartenait à l'ancien nom). Vide = « ne change pas ».
create or replace function public.corriger_numero_bl(p_bl_recu_id uuid, p_numero text, p_fournisseur text, p_ordre_vu bigint, p_remettre boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record; v_numero text; v_nom text; v_siren text; v_geste text;
begin
  perform public.bl_exiger_personne();
  perform public.bl_verrouiller(p_bl_recu_id);
  select r.numero, r.fournisseur, r.siren, r.date_bon, r.numero_origine, r.ordre_vu into v from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  if coalesce(p_remettre, false) then
    select l.geste into v_geste from public.achats_bl_lectures l where l.bl_recu_id = p_bl_recu_id and l.origine = 'personne' order by l.ordre desc limit 1;
    if v_geste = 'remise' then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu); end if;   -- double clic
  else
    v_numero := coalesce(nullif(btrim(regexp_replace(p_numero, '\s+', ' ', 'g')), ''), v.numero);
    v_nom := coalesce(nullif(btrim(regexp_replace(p_fournisseur, '\s+', ' ', 'g')), ''), v.fournisseur);
    if v.numero_origine = 'personne' and v_numero = v.numero and v_nom is not distinct from v.fournisseur then
      return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu);   -- double clic
    end if;
  end if;
  if v.ordre_vu is distinct from p_ordre_vu then raise exception 'Ce bon de livraison vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  if coalesce(p_remettre, false) then
    if v.numero_origine is distinct from 'personne' then raise exception 'Ce bon de livraison n''a pas été corrigé à la main' using errcode = 'P0001', detail = 'rien_a_remettre'; end if;
  else
    if v_numero is null or public.cle_bl(v_numero) is null or char_length(v_numero) > 80 or v_numero ~ '[\x00-\x1f\x7f]' then
      raise exception 'Ce numéro de bon de livraison n''est pas valide' using errcode = 'P0001', detail = 'numero_invalide';
    end if;
    if char_length(v_nom) > 160 or v_nom ~ '[\x00-\x1f\x7f]' then raise exception 'Ce nom de fournisseur n''est pas valide' using errcode = 'P0001', detail = 'fournisseur_invalide'; end if;
    v_siren := case when public.normaliser_texte(v_nom) = public.normaliser_texte(v.fournisseur) then v.siren end;
  end if;
  begin
    perform set_config('app.bl_par_fonction', 'oui', true);
    if coalesce(p_remettre, false) then
      insert into public.achats_bl_lectures (bl_recu_id, origine, geste) values (p_bl_recu_id, 'personne', 'remise');
    else
      insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat)
      values (p_bl_recu_id, 'personne', 'saisie', v_numero, v_nom, v_siren, v.date_bon, 'lu');
    end if;
    perform set_config('app.bl_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_par_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', (select r.ordre_vu from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id));
end $$;

-- ------------------------------------------------------------------ 5. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_liens', 'source', null, null, false,
   'Ce qu''une personne a décidé pour un bon cité sur une facture et un bon de livraison scanné : lié, refusé, repris ou défait. Ajout seul : l''état d''une paire est son dernier geste.',
   'Ajout seul : plusieurs lignes par paire sont normales (un geste = une ligne de plus) ; l''état est la ligne au plus grand ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_listes_socle('achats_bl_liens');
select public.poser_contrainte_liste('achats_bl_liens', 'achats_bl_liens_geste_liste', 'geste = any (public.liste_bl_liens_gestes())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_liens');
select public.poser_id_fige('achats_bl_liens');
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (157-revenir.sql archive ces lignes, il ne les supprime jamais) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_liens' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_liens' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un bon de livraison scanné se rapproche d''une facture par ses boutons, pas dans un tableau de données.'
 where objet = 'achats_bl_liens';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Un geste posé ne change jamais : le suivant est une ligne de plus.'
 where objet = 'achats_bl_liens' and champ in ('facture_id', 'bon_numero', 'bl_recu_id', 'geste', 'cle_facture_vue', 'cle_bl_vue', 'force', 'autre_facture_vue');
select public.structure_fin();

-- ------------------------------------------------------------------ 6. DROITS (rien ne se déduit de 007 : tout est retiré puis donné un par un)
revoke all on public.achats_bl_liens, public.v_bons_facture, public.v_bl_rapprochement, public.v_bl_facture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.achats_bl_liens to porte;   -- les fonctions (droits de l'appelant) écrivent ; la garde refuse tout le reste ; jamais la modification ni la suppression
grant select on public.v_bons_facture, public.v_bl_rapprochement, public.v_bl_facture to porte;
-- La saisie d'une personne (corriger_numero_bl) : ces colonnes seulement ; la garde de 139 refuse un ajout direct.
grant insert (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat) on public.achats_bl_lectures to porte;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('liste_bl_liens_gestes', 'achats_bl_liens_garde', 'bl_bons_de_facture', 'bl_obstacle', 'bl_alerte_texte', 'bl_autre_facture', 'bl_exiger_personne', 'bl_verrouiller', 'bl_lien_reponse',
                                'bl_lien_ecrire', 'bl_lien_geste', 'valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname <> 'achats_bl_liens_garde' then execute format('grant execute on function %s to porte', f.sig); end if;
    -- Une liste fermée est exécutable aussi par robot_reflets, comme toutes les autres (test 11 ; elle ne lit rien).
    if f.proname = 'liste_bl_liens_gestes' then execute format('grant execute on function %s to robot_reflets', f.sig); end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
