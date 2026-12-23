-- 179 : BONS DE LIVRAISON, LOT 2 : « facturé deux fois ? » dans les contrôles, le type du scan (livraison ou retour), le suffixe des numéros (-002 = -2).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant et après.
--
-- (1) LE CONTRÔLE « bons_deja_factures ». Vue v_bons_deja_factures : les bons LIÉS d'une facture dont le BL scanné est aussi lié à une autre facture. La règle reste celle de 157
--     (bl_autre_facture : jamais une facture rejetée, de test ou archivée ; jamais un avoir). Le point s'acquitte comme les autres (142), sauf que l'EXPLICATION EST OBLIGATOIRE :
--     refusée sans raison par la fonction (détail raison_obligatoire) et par la contrainte. Un lien posé, refusé ou défait demande de refaire les contrôles (138, demande « lien_bon »).
-- (2) LE TYPE DU SCAN. Colonne achats_bl_lectures.type_bon (livraison, retour, ou vide : pas lu), écrite par la lecture automatique. Vue v_bl_types : le type de la dernière lecture
--     automatique ; une correction du numéro par une personne ne le change pas. Les scans déjà lus restent sans type : rien n'est relu, rien n'est payé.
-- (3) LE SUFFIXE. Certains fournisseurs écrivent le numéro d'un bon avec le rang de la livraison : 10000001-002 sur la facture, parfois 10000001-2 ailleurs. cle_bl_comparee(numero)
--     complète ce rang à trois chiffres puis applique cle_bl (139). -002 et -2 sont le même bon ; -002 et -001 non ; un numéro SANS suffixe n'est jamais rapproché d'un numéro avec.
--     cle_bl et la colonne calculée achats_bl_lectures.cle ne changent pas (« numéro changé » compare toujours les mêmes clés : aucun lien validé ne bouge).
--     Seul cas qui ne se rapproche plus tout seul : un rang d'un ou deux chiffres écrit avec tiret d'un côté et collé au numéro de l'autre (10000001-2 et 100000012).
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une colonne vide de plus, trois vues, deux fonctions neuves, trois fonctions redéfinies (valider_lien_bl de 157, les deux de 142), aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 138, 139, 142 et 157. Rejouable. APRÈS UN REJEU DE 007, 138, 139, 142 OU 157 : REJOUER 179 (ces fichiers remettent leur ancienne liste,
--   leur ancienne règle ou leurs anciens droits ; une liste fermée laissée « non validée » par un rejeu de 142 ou 138 est revalidée par 179).
-- Retour arrière : scripts/179-revenir.sql, à jouer AVANT 157-revenir.sql, 142-revenir.sql et 139-revenir.sql. Absent chez les clients de la plateforme (pas de base de données).
-- Prouvée par le test 179_bons_deja_factures.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_rapprochement') is null or to_regprocedure('public.bl_autre_facture(uuid,uuid)') is null or to_regclass('public.achats_bl_lectures') is null
     or to_regclass('public.factures_points_acquittes') is null or to_regprocedure('public.factures_controles_apres_ajout()') is null then
    raise exception '179 demande les migrations 138 (contrôles à refaire), 139 (lecture des BL), 142 (points acquittés) et 157 (liens des BL)';
  end if;
end $$;

-- Verrou du journal pris d'abord, comme 142 et 157.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Le numéro comparé (suffixe)
create or replace function public.cle_bl_comparee(p_numero text) returns text
language sql immutable parallel safe as $$
  select public.cle_bl(regexp_replace(regexp_replace(btrim(coalesce(p_numero, '')), '([0-9]{7,}\s*-\s*)([0-9])$', '\100\2'), '([0-9]{7,}\s*-\s*)([0-9]{2})$', '\10\2'))
$$;
comment on function public.cle_bl_comparee(text) is 'La clé qui COMPARE deux numéros de BL : celle de cle_bl, après avoir complété à trois chiffres le rang de livraison (10000001-2 = 10000001-002).';

create or replace view public.v_bons_facture with (security_invoker = true) as
select f.id as facture_id, b.numero as bon_numero, public.cle_bl_comparee(b.numero) as cle,
       min(b.rang) as rang, min(b.premiere_ligne) as premiere_ligne, max(b.derniere_ligne) as derniere_ligne,
       public.fournisseur_facture_ia(f.id) as fournisseur_id, f.date_facture
  from public.factures f
 cross join lateral public.bl_bons_de_facture(f.id) b
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
 group by f.id, f.date_facture, b.numero;

create or replace view public.v_bl_rapprochement with (security_invoker = true) as
with bl as materialized (
  select r.bl_recu_id, r.recu_le, r.numero, r.cle, r.fournisseur, r.siren, r.date_bon, r.etat, r.raison, r.numero_origine, public.cle_bl_comparee(r.numero) as cle_comparee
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
    left join bl r on r.cle_comparee = b.cle and b.bl_lie is null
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

-- ------------------------------------------------------------------ 2. Le type du scan
create or replace function public.liste_bl_types() returns text[] language sql immutable parallel safe as $$ select array['livraison', 'retour']::text[] $$;
alter table public.achats_bl_lectures add column if not exists type_bon text;
comment on column public.achats_bl_lectures.type_bon is 'Ce que dit le document scanné, lu par la lecture automatique : livraison ou retour (marchandise rendue). Vide : pas lu.';
select public.poser_contrainte_liste('achats_bl_lectures', 'achats_bl_lectures_type_liste', 'type_bon is null or type_bon = any (public.liste_bl_types())');

create or replace view public.v_bl_types with (security_invoker = true) as
select distinct on (l.espace_id, l.bl_recu_id) l.bl_recu_id, l.type_bon
  from public.achats_bl_lectures l where l.origine = 'ia'
 order by l.espace_id, l.bl_recu_id, l.ordre desc;
comment on view public.v_bl_types is 'Le type de chaque BL scanné (livraison, retour, ou vide) : celui de la dernière lecture automatique ; une correction du numéro ne le change pas.';

-- ------------------------------------------------------------------ 3. Les bons déjà sur une autre facture
-- Seuls les BL liés à plusieurs factures sont regardés : la règle (bl_autre_facture) n'est demandée que pour eux.
create or replace view public.v_bons_deja_factures with (security_invoker = true) as
with derniers as materialized (
  select distinct on (l.facture_id, l.bon_numero, l.bl_recu_id) l.facture_id, l.bon_numero, l.bl_recu_id, l.geste
    from public.achats_bl_liens l order by l.facture_id, l.bon_numero, l.bl_recu_id, l.ordre desc
), lies as materialized (
  select d.facture_id, d.bon_numero, d.bl_recu_id from derniers d where d.geste = 'valide'
), partages as materialized (
  select l.bl_recu_id from lies l group by l.bl_recu_id having count(distinct l.facture_id) > 1
)
select l.facture_id, l.bon_numero, l.bl_recu_id, a.id as autre_facture_id, f.numero as autre_facture_numero
  from lies l join partages p on p.bl_recu_id = l.bl_recu_id
  join public.factures m on m.id = l.facture_id and m.statut <> 'refusee' and m.archivee_le is null and not exists (select 1 from public.v_factures_test t where t.facture_id = m.id)
 cross join lateral (select public.bl_autre_facture(l.facture_id, l.bl_recu_id) as id) a
  join public.factures f on f.id = a.id;
comment on view public.v_bons_deja_factures is 'Les bons liés d''une facture dont le BL scanné est aussi lié à une autre facture (« facturé deux fois ? »), avec cette autre facture. Lue par le contrôle bons_deja_factures.';

-- ------------------------------------------------------------------ 4. Le point s'acquitte, avec une explication
select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_controle_liste',
  'controle = any (array[''totaux'', ''siret'', ''destinataire'', ''numero_date'', ''doublon'', ''doublon_contenu'', ''iban'', ''lignes'', ''document'', ''bons_deja_factures''])');
select public.poser_contrainte_liste('factures_points_acquittes', 'factures_points_acquittes_explication_liste',
  'controle <> ''bons_deja_factures'' or geste = ''annuler'' or raison is not null');
comment on column public.factures_points_acquittes.controle is 'Le contrôle (liste fermée) : totaux, siret, destinataire, numero_date, doublon, doublon_contenu, iban, lignes, document, bons_deja_factures.';
comment on column public.factures_points_acquittes.raison is 'La raison donnée par la personne, 1 à 100 caractères (espaces ramenés à un seul, sans bord). Facultative, sauf pour bons_deja_factures (obligatoire). Jamais sur un « annuler ».';

create or replace function public.factures_acquitter_point(p_facture_id uuid, p_controle text, p_etat_constate text, p_constat text, p_autre_facture_id uuid default null, p_raison text default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_raison text := nullif(p_raison, '');
  v_dernier public.factures_points_acquittes%rowtype; v_id uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Un point s''acquitte à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Un point est acquitté par une personne connue de cet espace' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if p_controle is null or p_controle <> all (array['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'doublon_contenu', 'iban', 'lignes', 'document', 'bons_deja_factures']) then
    raise exception 'Ce contrôle n''existe pas' using errcode = 'P0001', detail = 'controle_invalide';
  end if;
  if p_etat_constate is null or p_etat_constate <> all (array['alerte', 'anomalie', 'indisponible'])
     or (p_etat_constate = 'indisponible' and p_controle <> 'document') then
    raise exception 'Seul un point orange ou rouge s''acquitte' using errcode = 'P0001', detail = 'etat_invalide';
  end if;
  -- Le constat arrive MIS AU PROPRE par le code (une seule mise au propre, celle de controles.js) : la base vérifie seulement sa forme.
  if p_constat is null or char_length(p_constat) not between 1 and 700 or p_constat <> btrim(p_constat) or p_constat ~ '[[:cntrl:]]' or strpos(p_constat, '  ') > 0
     or p_autre_facture_id is not distinct from p_facture_id then
    raise exception 'Le constat de ce point est illisible : recharge la page' using errcode = 'P0001', detail = 'constat_invalide';
  end if;
  if v_raison is not null and char_length(v_raison) > 100 then
    raise exception 'La raison fait 100 caractères au plus' using errcode = 'P0001', detail = 'raison_trop_longue';
  end if;
  if v_raison is not null and (v_raison <> btrim(v_raison) or v_raison ~ '[[:cntrl:]]' or strpos(v_raison, '  ') > 0) then
    raise exception 'La raison contient un caractère non permis' using errcode = 'P0001', detail = 'raison_invalide';
  end if;
  if p_controle = 'bons_deja_factures' and v_raison is null then
    raise exception 'Dis pourquoi c''est normal : l''explication est obligatoire' using errcode = 'P0001', detail = 'raison_obligatoire';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if p_autre_facture_id is not null and not exists (select 1 from public.factures_identite i where i.id = p_autre_facture_id) then
    raise exception 'Le constat de ce point est illisible : recharge la page' using errcode = 'P0001', detail = 'constat_invalide';
  end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then
    raise exception 'Une facture rejetée n''a plus de point à acquitter' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  -- Deux gestes en même temps sur le même point passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('points_acquittes|' || public.espace_obligatoire() || '|' || p_facture_id::text || '|' || p_controle, 0));
  select a.* into v_dernier from public.factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = p_controle order by a.rang desc limit 1;
  -- Le même geste deux fois (même constat, même raison) : rien d'écrit.
  if found and v_dernier.geste = 'acquitter' and v_dernier.etat_constate = p_etat_constate and v_dernier.constat = p_constat
     and v_dernier.autre_facture_id is not distinct from p_autre_facture_id and v_dernier.raison is not distinct from v_raison then
    return jsonb_build_object('id', v_dernier.id, 'deja_acquitte', true);
  end if;
  begin
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, autre_facture_id, raison)
    values (p_facture_id, p_controle, 'acquitter', p_etat_constate, p_constat, p_autre_facture_id, v_raison)
    returning id into v_id;
    perform set_config('app.points_acquittes_fonction', '', true);
  exception when others then
    perform set_config('app.points_acquittes_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('id', v_id, 'deja_acquitte', false);
end $$;

create or replace function public.factures_annuler_acquittement(p_facture_id uuid, p_controle text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_dernier public.factures_points_acquittes%rowtype; v_id uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Un acquittement s''annule à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Un acquittement est annulé par une personne connue de cet espace' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if p_controle is null or p_controle <> all (array['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'doublon_contenu', 'iban', 'lignes', 'document', 'bons_deja_factures']) then
    raise exception 'Ce contrôle n''existe pas' using errcode = 'P0001', detail = 'controle_invalide';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then
    raise exception 'Une facture rejetée n''a plus de point à acquitter' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('points_acquittes|' || public.espace_obligatoire() || '|' || p_facture_id::text || '|' || p_controle, 0));
  select a.* into v_dernier from public.factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = p_controle order by a.rang desc limit 1;
  if not found or v_dernier.geste <> 'acquitter' then
    raise exception 'Ce point n''a pas d''acquittement en cours' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
  begin
    perform set_config('app.points_acquittes_fonction', '1', true);
    insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, autre_facture_id, raison)
    values (p_facture_id, p_controle, 'annuler', v_dernier.etat_constate, v_dernier.constat, v_dernier.autre_facture_id, null)
    returning id into v_id;
    perform set_config('app.points_acquittes_fonction', '', true);
  exception when others then
    perform set_config('app.points_acquittes_fonction', '', true);
    raise;
  end;
  return jsonb_build_object('id', v_id);
end $$;

-- ------------------------------------------------------------------ 5. Un geste sur un lien demande de refaire les contrôles (138)
create or replace function public.liste_controles_demandes() returns text[] language sql immutable parallel safe as
  $$ select array['facture', 'scan', 'decision', 'correction', 'lignes_lues', 'lignes_corrigees', 'iban_reconnu', 'fournisseur', 'facture_a_la_main', 'meme_facture',
                  'identite_espace', 'version_regle', 'serveur', 'point_acquitte', 'lien_bon']::text[] $$;
select public.poser_contrainte_liste('factures_controles_a_refaire', 'factures_controles_a_refaire_raison_liste', 'raison = any (public.liste_controles_demandes())');
drop trigger if exists zy_controles_ajout on public.achats_bl_liens;
create trigger zy_controles_ajout after insert on public.achats_bl_liens referencing new table as nouvelles
  for each statement execute function public.factures_controles_apres_ajout('lien_bon', 'facture_id', 'autre_facture_vue');

-- ------------------------------------------------------------------ 6. Le mode d'emploi
select public.structure_debut();
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_lectures' and champ = 'type_bon' and archive_le is not null;
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Une lecture ne change jamais : une correction est une ligne de plus, la lecture de l''IA reste.'
 where objet = 'achats_bl_lectures' and champ = 'type_bon';
select public.structure_fin();

-- ------------------------------------------------------------------ 7. LES DROITS (objets de ce fichier seulement ; ceux de 142 et 157 gardent les leurs, « create or replace » ne les change pas)
revoke all on public.v_bl_types, public.v_bons_deja_factures from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_bl_types, public.v_bons_deja_factures to porte;
grant insert (type_bon) on public.achats_bl_lectures to robot_lecture;
revoke all on function public.cle_bl_comparee(text), public.liste_bl_types() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.cle_bl_comparee(text) to porte;
grant execute on function public.liste_bl_types() to porte, robot_reflets, robot_lecture;   -- appelée par la contrainte à chaque ajout ; robot_reflets comme toutes les listes fermées (test 11)

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
