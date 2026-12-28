-- 242 : LES BONS DE LIVRAISON EN DOUBLE (spec « bons en double », lot D2, 28/12/2026). PLAN : PAS ENCORE INSTALLÉE.
-- ⚠ À N'INSTALLER DANS AUCUN ESPACE TANT QUE LA FICHE « BON » (lot D3, les boutons « Garder » / « Rejeter ») N'EST PAS EN LIGNE : un doublon serait bloqué sans moyen de répondre.
-- Installation SEULE, par son fichier : scripts/242-essai.sql (lecture seule) montré au propriétaire, sauvegarde avant, répétition à blanc, une transaction, comptages avant et après.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une table neuve, des vues et des fonctions ; v_bl_rapprochement et valider_lien_bl (179) sont redéfinies. Aucun « security definer ».
-- EFFET À L'INSTALLATION (calculé, rien d'écrit) : les bons déjà en double deviennent « à vérifier » ; celui qui ne compte pas disparaît des propositions des factures.
--
-- CE QU'ELLE FAIT
--   1. achats_bl_rejets (AJOUT SEUL) : une ligne par geste d'une personne sur un bon : rejete (motif « doublon », avec le bon gardé) ou rejet_annule. L'état d'un bon est son dernier geste.
--   2. v_bl_doublons : LA règle « deux bons en double », une seule fois : même numéro comparé (-2 = -002), même fournisseur, même type (un retour n'est pas le double d'une livraison ;
--      type non lu = livraison), la date ne compte pas. Un seul compte : celui lié à une facture, sinon le saisi à la main, sinon le premier reçu. Rien n'est rangé : tout est calculé.
--   3. v_bl_rapprochement et valider_lien_bl : un bon rejeté, ou en double et non compté, n'est plus proposé ni validable. Un lien déjà validé ne bouge jamais.
--   4. rejeter_bl (« Rejeter celui-ci » ; « Garder celui-ci » = rejeter l'autre) et annuler_rejet_bl : une PERSONNE, par l'ÉCRAN seulement (ni assistant, ni n8n, ni robot).
--   5. v_bl_liste_doublons et bl_liste_doublons() : ce que la liste « Bons de livraison » ajoute à côté de bl_liste() (235, inchangée).
--
-- Refus (P0001, code dans « detail ») : voie_refusee, personne_obligatoire, motif_invalide, meme_bon, bl_inconnu, original_inconnu, original_rejete, deja_rejete, a_change, lien_a_defaire,
-- pas_un_doublon, rien_a_annuler ; et à la validation d'un lien : bl_rejete, bl_doublon_a_verifier.
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 139, 157, 179, 206, 233 et 235. Rejouable. APRÈS UN REJEU DE 007 (droits), 139 (phrases), 157 ou 179 (vue et valider_lien_bl d'avant ;
-- après 157 : rejouer 179 puis 242) : REJOUER 242. Retour arrière : scripts/242-revenir.sql (à jouer AVANT 235, 179 et 157). Absent chez les clients de la plateforme (pas de base).
-- Prouvée par le test 242_bons_en_double.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_liste') is null or to_regprocedure('public.cle_bl_comparee(text)') is null or to_regclass('public.v_bl_types') is null
     or to_regclass('public.achats_bl_saisies_main') is null or to_regclass('public.v_achats_supprimes') is null then
    raise exception '242 demande les migrations 139 (lecture des BL), 157 (liens), 179 (rapprochement), 206 (bons supprimés), 233 (bon saisi à la main) et 235 (liste des bons)';
  end if;
end $$;

-- Verrou du journal pris d'abord, comme 157 et 233.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les gestes d'une personne sur un bon (AJOUT SEUL)
create or replace function public.liste_bl_rejet_gestes() returns text[] language sql immutable parallel safe as $$ select array['rejete', 'rejet_annule']::text[] $$;
create or replace function public.liste_bl_rejet_motifs() returns text[] language sql immutable parallel safe as $$ select array['doublon']::text[] $$;

create table if not exists public.achats_bl_rejets (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                      -- ordre SÛR : l'état d'un bon est sa ligne au plus grand ordre
  bl_recu_id uuid not null,                                                       -- le bon rejeté (ou repris)
  geste text not null,
  motif text,                                                                     -- avec « rejete » seulement
  original_id uuid,                                                               -- le bon gardé (motif « doublon »)
  phrase text check (phrase is null or (char_length(phrase) between 1 and 500 and phrase !~ '[\x00-\x1f\x7f]')),   -- pour de futurs motifs : vide dans ce lot
  constraint achats_bl_rejets_forme check ((geste = 'rejete' and motif is not null and (motif <> 'doublon' or (original_id is not null and original_id <> bl_recu_id)))
                                           or (geste = 'rejet_annule' and motif is null and original_id is null))
);
select public.poser_socle('achats_bl_rejets');
create index if not exists achats_bl_rejets_bl_idx on public.achats_bl_rejets (espace_id, bl_recu_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_rejets'::regclass and conname = 'achats_bl_rejets_bl_fk') then
    alter table public.achats_bl_rejets add constraint achats_bl_rejets_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_rejets'::regclass and conname = 'achats_bl_rejets_original_fk') then
    alter table public.achats_bl_rejets add constraint achats_bl_rejets_original_fk foreign key (espace_id, original_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_rejets_ajout_seul on public.achats_bl_rejets;
create trigger achats_bl_rejets_ajout_seul before update on public.achats_bl_rejets for each row execute function public.ajout_seul();

-- La garde : aucune écriture directe. Les deux fonctions posent le réglage local juste avant leur ajout et le vident juste après.
create or replace function public.achats_bl_rejets_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_rejet_par_fonction', true), '') <> 'oui' then
    raise exception 'Un bon de livraison se rejette par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_rejets_garde on public.achats_bl_rejets;
create trigger achats_bl_rejets_garde before insert on public.achats_bl_rejets for each row execute function public.achats_bl_rejets_garde();

-- ------------------------------------------------------------------ 2. La règle des doubles (une seule fois)
create or replace view public.v_bl_rejets_courants with (security_invoker = true) as
select distinct on (j.espace_id, j.bl_recu_id) j.bl_recu_id, j.geste = 'rejete' as rejete, j.motif, j.original_id, j.cree_par as par, j.cree_le as le, j.ordre
  from public.achats_bl_rejets j
 order by j.espace_id, j.bl_recu_id, j.ordre desc;
comment on view public.v_bl_rejets_courants is 'Le dernier geste de rejet de chaque bon de livraison (rejeté ou rejet annulé).';

-- Même fournisseur : la même fiche si les deux en ont une ; sinon la règle de 157 sans la date (les SIREN, sinon les noms mis au propre ; un nom manquant : non).
create or replace function public.bl_meme_fournisseur(p_fiche_a uuid, p_siren_a text, p_nom_a text, p_fiche_b uuid, p_siren_b text, p_nom_b text) returns boolean
language sql immutable parallel safe as $$
  select case when p_fiche_a is not null and p_fiche_b is not null then p_fiche_a = p_fiche_b
              else public.bl_obstacle(p_siren_a, p_nom_a, null, p_siren_b, p_nom_b, null) is null end
$$;

-- Une ligne par bon visible, non rejeté, qui partage numéro, type et fournisseur avec un autre : compte (celui qui compte), bon_compte_id (le mieux placé), autre_id (avec qui comparer).
create or replace view public.v_bl_doublons with (security_invoker = true) as
with recus as materialized (
  select r.bl_recu_id, r.recu_le, r.fournisseur, r.siren, public.cle_bl_comparee(r.numero) as cle
    from public.v_bl_recus r
   where not exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = r.bl_recu_id and j.rejete)
), memes as materialized (     -- les seuls numéros présents deux fois : le reste ne coûte rien
  select x.cle from recus x where x.cle is not null group by x.cle having count(*) > 1
), lies as materialized (      -- les liens en vigueur des factures suivies : le même périmètre que dans v_bl_rapprochement (179)
  select distinct d.bl_recu_id
    from (select distinct on (l.facture_id, l.bon_numero, l.bl_recu_id) l.facture_id, l.bl_recu_id, l.geste
            from public.achats_bl_liens l order by l.facture_id, l.bon_numero, l.bl_recu_id, l.ordre desc) d
    join public.factures f on f.id = d.facture_id
   where d.geste = 'valide' and f.statut <> 'refusee' and f.archivee_le is null
     and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
), bons as materialized (
  select x.bl_recu_id, x.cle, x.fournisseur, x.siren, coalesce(s.fournisseur_id, fl.id) as fiche, coalesce(t.type_bon, 'livraison') as type_bon,
         x.recu_le, (x.bl_recu_id in (select l.bl_recu_id from lies l)) as lie, (s.id is not null) as saisi
    from recus x
    join memes m on m.cle = x.cle
    left join public.achats_bl_saisies_main s on s.bl_recu_id = x.bl_recu_id
    left join public.v_bl_types t on t.bl_recu_id = x.bl_recu_id
    left join lateral (select f.id from public.fournisseurs f where s.id is null and x.siren is not null and f.siren = x.siren order by f.id limit 1) fl on true
), paires as (                 -- chaque bon avec chacun de ses doubles ; « devant » : l'autre passe avant moi
  select a.bl_recu_id, b.bl_recu_id as autre_id,
         (not b.lie, not b.saisi, b.recu_le, b.bl_recu_id) < (not a.lie, not a.saisi, a.recu_le, a.bl_recu_id) as devant,
         row_number() over (partition by a.bl_recu_id order by not b.lie, not b.saisi, b.recu_le, b.bl_recu_id) as rang
    from bons a
    join bons b on b.cle = a.cle and b.type_bon = a.type_bon and b.bl_recu_id <> a.bl_recu_id
                and public.bl_meme_fournisseur(a.fiche, a.siren, a.fournisseur, b.fiche, b.siren, b.fournisseur)
)
select p.bl_recu_id,
       not bool_or(p.devant) as compte,
       case when bool_or(p.devant) then (array_agg(p.autre_id order by p.rang))[1] else p.bl_recu_id end as bon_compte_id,
       (array_agg(p.autre_id order by p.rang))[1] as autre_id,
       (count(*) + 1)::int as nb,
       array_agg(p.autre_id order by p.rang) as autres
  from paires p
 group by p.bl_recu_id;
comment on view public.v_bl_doublons is 'Les bons de livraison en double (non rejetés) : lequel compte et avec qui le comparer. Calculé : un numéro corrigé, un bon rejeté ou supprimé, et la ligne disparaît.';

-- ------------------------------------------------------------------ 3. Le rapprochement et la validation d'un lien (le texte de 179, avec les ajouts marqués « 242 »)
create or replace function public.bl_raison_texte(p_code text) returns text
language sql immutable parallel safe as $$ 
  select case p_code
    when 'aucun_bl_cite' then 'Cette facture ne cite aucun bon de livraison.'
    when 'bons_non_surs' then 'La lecture des bons de cette facture n''est pas sûre : à vérifier sur la facture.'
    when 'pas_encore_recu' then 'Ce bon est cité sur la facture mais aucun BL scanné ne porte ce numéro.'
    when 'numero_non_lu' then 'Aucun numéro lisible sur ce BL scanné : saisis-le toi-même.'
    when 'pas_de_numero' then 'Aucun numéro de bon lisible sur ce document.'
    when 'numero_ambigu' then 'Plusieurs numéros possibles sur ce document.'
    when 'document_illisible' then 'Le document n''a pas pu être lu : flou ou page vide.'
    when 'type_non_lu' then 'Ce type de fichier (photo) n''est pas encore lu : saisis le numéro toi-même.'
    when 'a_separer' then 'Ce fichier contient plusieurs BL : à séparer à la main.'
    when 'document_trop_long' then 'Ce document a trop de pages pour être lu automatiquement.'
    when 'fournisseur_non_lu' then 'Le fournisseur n''a pas pu être lu sur ce BL.'
    when 'fournisseur_different' then 'Même numéro, mais le fournisseur du BL n''est pas celui de la facture.'
    when 'bl_posterieur' then 'Ce BL est daté après la facture : pas proposé.'
    when 'numero_change' then 'Le numéro a changé depuis la validation : à revoir.'
    when 'doublon_de_scan' then 'Ce BL a été scanné deux fois.'
    when 'lecture_en_cours' then 'La lecture de ce BL est en cours.'
    when 'lecture_en_erreur' then 'La lecture de ce BL a échoué. Réessaie.'
    when 'base_sans_bl' then 'Le rapprochement des BL n''est pas encore installé dans cette base.'
    when 'rejete' then 'Ce bon a été rejeté.'
    when 'doublon_a_verifier' then 'Ce bon est peut-être en double : réponds sur sa fiche.'
  end
 $$;

create or replace view public.v_bl_rapprochement with (security_invoker = true) as
with bl as materialized (
  select r.bl_recu_id, r.recu_le, r.numero, r.cle, r.fournisseur, r.siren, r.date_bon, r.etat, r.raison, r.numero_origine, public.cle_bl_comparee(r.numero) as cle_comparee,
         (j.bl_recu_id is not null) as rejete,                               -- 242 : rejeté par une personne
         coalesce(not d.compte, false) as doublon_bloque                     -- 242 : en double, ce n'est pas celui qui compte, personne n'a répondu
    from public.v_bl_recus r
    left join public.v_bl_rejets_courants j on j.bl_recu_id = r.bl_recu_id and j.rejete
    left join public.v_bl_doublons d on d.bl_recu_id = r.bl_recu_id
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
    left join bl r on r.cle_comparee = b.cle and b.bl_lie is null and not r.rejete and not r.doublon_bloque   -- 242 : plus un candidat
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
    from bl r join bl a on a.cle_comparee = r.cle_comparee and a.bl_recu_id <> r.bl_recu_id
   where public.bl_obstacle(a.siren, a.fournisseur, null, r.siren, r.fournisseur, null) is null
     and not a.rejete and not a.doublon_bloque                                -- 242 : un bon écarté ne fait plus dire « scanné deux fois » à celui qui reste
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
      when r.rejete then 'rejete'                                                -- 242
      when r.cle is null then coalesce(r.raison, case when r.etat is null and exists (select 1 from public.achats_bl_recus b where b.id = r.bl_recu_id and (b.cree_le >= public.bl_lecture_depuis()
                                                          or exists (select 1 from public.achats_bl_reprises q where q.bl_recu_id = b.id))) then 'lecture_en_cours' else 'numero_non_lu' end)
      when r.doublon_bloque then 'doublon_a_verifier'                            -- 242
      when o.bl_recu_id is not null or c.second then 'doublon_de_scan'
      else (array['bl_posterieur', 'fournisseur_non_lu', 'fournisseur_different'])[c.cause] end as raison) z
 where not coalesce(c.propose, false) and r.bl_recu_id not in (select l.bl_recu_id from lies l);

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
  -- 242 : un bon rejeté, ou en double sans réponse, ne se valide pas ; « force » ne lève pas ces deux refus.
  if exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = p_bl_recu_id and j.rejete) then
    raise exception 'Ce bon de livraison est rejeté' using errcode = 'P0001', detail = 'bl_rejete';
  end if;
  if exists (select 1 from public.v_bl_doublons d where d.bl_recu_id = p_bl_recu_id and not d.compte) then
    raise exception 'Ce bon est peut-être en double : réponds d''abord sur sa fiche' using errcode = 'P0001', detail = 'bl_doublon_a_verifier';
  end if;
  if v_bon.cle is null or public.cle_bl_comparee(v_bl.numero) is distinct from v_bon.cle then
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

-- ------------------------------------------------------------------ 4. Rejeter, annuler le rejet (droits de l'appelant ; rôle porte ; une personne par l'écran)
create or replace function public.bl_exiger_ecran() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.bl_exiger_personne();
  if public.par_ou_courant() is distinct from 'ecran' then
    raise exception 'Un bon de livraison se rejette à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
end $$;

create or replace function public.bl_rejet_ecrire(p_bl_recu_id uuid, p_geste text, p_motif text, p_original_id uuid) returns bigint
language plpgsql
set search_path = public, pg_temp as $$
declare v_ordre bigint;
begin
  perform public.bl_exiger_ecran();
  begin
    perform set_config('app.bl_rejet_par_fonction', 'oui', true);
    insert into public.achats_bl_rejets (bl_recu_id, geste, motif, original_id) values (p_bl_recu_id, p_geste, p_motif, p_original_id) returning ordre into v_ordre;
    perform set_config('app.bl_rejet_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_rejet_par_fonction', '', true);
    raise;
  end;
  return v_ordre;
end $$;

create or replace function public.rejeter_bl(p_bl_recu_id uuid, p_motif text, p_original_id uuid, p_ordre_vu bigint) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record;
begin
  perform public.bl_exiger_ecran();
  if p_motif is distinct from 'doublon' then raise exception 'Ce motif de rejet n''existe pas' using errcode = 'P0001', detail = 'motif_invalide'; end if;
  if p_original_id is null then raise exception 'Le bon à garder est introuvable' using errcode = 'P0001', detail = 'original_inconnu'; end if;
  if p_original_id = p_bl_recu_id then raise exception 'Un bon ne peut pas être le double de lui-même' using errcode = 'P0001', detail = 'meme_bon'; end if;
  -- Les deux bons verrouillés, TOUJOURS dans l'ordre des identifiants (jamais d'étreinte mortelle).
  perform public.bl_verrouiller(least(p_bl_recu_id, p_original_id));
  perform public.bl_verrouiller(greatest(p_bl_recu_id, p_original_id));
  if not exists (select 1 from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id) then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  select j.ordre, j.rejete, j.original_id into v from public.v_bl_rejets_courants j where j.bl_recu_id = p_bl_recu_id;
  if v.rejete and v.original_id = p_original_id then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre); end if;   -- double clic
  if not exists (select 1 from public.v_bl_recus r where r.bl_recu_id = p_original_id) then raise exception 'Le bon à garder est introuvable' using errcode = 'P0001', detail = 'original_inconnu'; end if;
  if v.ordre is distinct from p_ordre_vu then raise exception 'Ce bon de livraison vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  if v.rejete then raise exception 'Ce bon est déjà rejeté' using errcode = 'P0001', detail = 'deja_rejete'; end if;
  if exists (select 1 from public.v_bl_rejets_courants j where j.bl_recu_id = p_original_id and j.rejete) then
    raise exception 'Le bon à garder est lui-même rejeté' using errcode = 'P0001', detail = 'original_rejete';
  end if;
  -- Un lien validé, quel que soit l'état de sa facture : il se retire d'abord, à la main.
  if exists (select 1 from (select distinct on (l.facture_id, l.bon_numero) l.geste from public.achats_bl_liens l
                             where l.bl_recu_id = p_bl_recu_id order by l.facture_id, l.bon_numero, l.ordre desc) x where x.geste = 'valide') then
    raise exception 'Retire d''abord son lien avec la facture' using errcode = 'P0001', detail = 'lien_a_defaire';
  end if;
  if not exists (select 1 from public.v_bl_doublons d where d.bl_recu_id = p_bl_recu_id and p_original_id = any (d.autres)) then
    raise exception 'Ces deux bons ne sont pas en double : leur numéro ou leur fournisseur diffèrent' using errcode = 'P0001', detail = 'pas_un_doublon';
  end if;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', public.bl_rejet_ecrire(p_bl_recu_id, 'rejete', p_motif, p_original_id));
end $$;

create or replace function public.annuler_rejet_bl(p_bl_recu_id uuid, p_ordre_vu bigint) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record;
begin
  perform public.bl_exiger_ecran();
  perform public.bl_verrouiller(p_bl_recu_id);
  if not exists (select 1 from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id) then raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu'; end if;
  select j.ordre, j.rejete into v from public.v_bl_rejets_courants j where j.bl_recu_id = p_bl_recu_id;
  if not found then raise exception 'Ce bon n''est pas rejeté' using errcode = 'P0001', detail = 'rien_a_annuler'; end if;
  if not v.rejete then return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre); end if;   -- double clic
  if v.ordre is distinct from p_ordre_vu then raise exception 'Ce bon de livraison vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', public.bl_rejet_ecrire(p_bl_recu_id, 'rejet_annule', null, null));
end $$;

-- ------------------------------------------------------------------ 5. Ce que la liste ajoute (à côté de bl_liste(), qui ne change pas)
create or replace view public.v_bl_liste_doublons with (security_invoker = true) as
with d as materialized (select x.bl_recu_id, x.compte, x.autre_id from public.v_bl_doublons x),
     j as materialized (select x.bl_recu_id, x.rejete, x.motif, x.original_id, x.par, x.le, x.ordre from public.v_bl_rejets_courants x),
     r as materialized (select x.bl_recu_id, x.numero from public.v_bl_recus x)
select r.bl_recu_id,
       case when d.bl_recu_id is not null then 'a_verifier' end as doublon, d.autre_id as doublon_autre_id, d.compte as doublon_compte,
       coalesce(j.rejete, false) as rejete,
       case when j.rejete then j.motif end as rejet_motif, case when j.rejete then j.original_id end as rejet_original_id, case when j.rejete then o.numero end as rejet_original_numero,
       case when j.rejete then j.par end as rejet_par, case when j.rejete then j.le end as rejet_le, j.ordre as rejet_ordre
  from r
  left join d on d.bl_recu_id = r.bl_recu_id
  left join j on j.bl_recu_id = r.bl_recu_id
  left join r o on o.bl_recu_id = j.original_id
 where d.bl_recu_id is not null or j.bl_recu_id is not null;
comment on view public.v_bl_liste_doublons is 'Ce que la liste « Bons de livraison » ajoute : en double (à vérifier) ou rejeté. Une ligne seulement pour les bons concernés.';

create or replace function public.bl_liste_doublons() returns setof public.v_bl_liste_doublons
language sql stable
set search_path = public, pg_temp as $$
  select v.* from public.v_bl_liste_doublons v order by v.bl_recu_id
$$;
comment on function public.bl_liste_doublons() is 'Les bons en double ou rejetés, en un appel (à côté de bl_liste()).';

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_rejets', 'source', null, null, false,
   'Ce qu''une personne a décidé sur un bon de livraison : le rejeter (doublon d''un autre bon gardé) ou annuler ce rejet. Ajout seul : l''état d''un bon est son dernier geste.',
   'Ajout seul : plusieurs lignes par bon sont normales (un geste = une ligne de plus) ; l''état est la ligne au plus grand ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_listes_socle('achats_bl_rejets');
select public.poser_contrainte_liste('achats_bl_rejets', 'achats_bl_rejets_geste_liste', 'geste = any (public.liste_bl_rejet_gestes())');
select public.poser_contrainte_liste('achats_bl_rejets', 'achats_bl_rejets_motif_liste', 'motif is null or motif = any (public.liste_bl_rejet_motifs())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_rejets');
select public.poser_id_fige('achats_bl_rejets');
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (qui archive ces lignes) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_rejets' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_rejets' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un bon de livraison se rejette par ses boutons, pas dans un tableau de données.'
 where objet = 'achats_bl_rejets';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Un geste posé ne change jamais : le suivant est une ligne de plus.'
 where objet = 'achats_bl_rejets' and champ in ('bl_recu_id', 'geste', 'motif', 'original_id', 'phrase');
select public.structure_fin();

-- ------------------------------------------------------------------ 7. DROITS (007 redonne tout au rejeu : repris ici à CHAQUE passage)
revoke all on public.achats_bl_rejets, public.v_bl_rejets_courants, public.v_bl_doublons, public.v_bl_liste_doublons
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.achats_bl_rejets, public.v_bl_rejets_courants, public.v_bl_doublons, public.v_bl_liste_doublons to porte;
grant insert (bl_recu_id, geste, motif, original_id) on public.achats_bl_rejets to porte;   -- la garde refuse tout ajout hors des fonctions
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('liste_bl_rejet_gestes', 'liste_bl_rejet_motifs', 'achats_bl_rejets_garde', 'bl_meme_fournisseur', 'bl_exiger_ecran', 'bl_rejet_ecrire', 'rejeter_bl', 'annuler_rejet_bl', 'bl_liste_doublons') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', f.sig);
    if f.proname <> 'achats_bl_rejets_garde' then execute format('grant execute on function %s to porte', f.sig); end if;
    -- Une liste fermée est exécutable aussi par robot_reflets, comme toutes les autres (test 11 ; elle ne lit rien).
    if f.proname in ('liste_bl_rejet_gestes', 'liste_bl_rejet_motifs') then execute format('grant execute on function %s to robot_reflets', f.sig); end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
