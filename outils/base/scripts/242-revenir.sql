-- 242 : RETOUR ARRIÈRE (pas une migration ; joué par le test 242). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : achats_bl_rejets et ses lignes RESTENT (fermées). Remet v_bl_rapprochement et
-- valider_lien_bl (179) et les phrases (139) MOT POUR MOT : les bons rejetés ou en double redeviennent proposables. bl_liste() (235) n'a pas changé ; l'écran marche sans la 242.
-- À JOUER AVANT 235-revenir.sql, 179-revenir.sql et 157-revenir.sql.
-- Depuis 246 (fiche d'un bon) : son retour arrière est joué D'ABORD, sinon la correction d'un bon tomberait en erreur (elle lit v_bl_rejets_courants, retirée ici).
do $$ begin
  if to_regclass('public.v_bl_corrections_courantes') is not null then
    raise exception '242-revenir : la migration 246 est installée, joue d''abord scripts/246-revenir.sql';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.achats_bl_rejets') is null or to_regclass('public.v_bl_rapprochement') is null then raise exception '242-revenir : la migration 242 n''est pas installée'; end if;
end $$;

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
  end
$$;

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

drop function if exists public.bl_liste_doublons();
drop view if exists public.v_bl_liste_doublons;
drop view if exists public.v_bl_doublons;
drop view if exists public.v_bl_rejets_courants;
drop function if exists public.rejeter_bl(uuid, text, uuid, bigint);
drop function if exists public.annuler_rejet_bl(uuid, bigint);
drop function if exists public.bl_rejet_ecrire(uuid, text, text, uuid);
drop function if exists public.bl_exiger_ecran();
drop function if exists public.bl_meme_fournisseur(uuid, text, text, uuid, text, text);
revoke all on public.achats_bl_rejets from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
revoke insert (bl_recu_id, geste, motif, original_id) on public.achats_bl_rejets from porte;
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'achats_bl_rejets' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'achats_bl_rejets' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'achats_bl_rejets' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
