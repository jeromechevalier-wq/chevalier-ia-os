-- 246 : RETOUR ARRIÈRE (pas une migration ; joué par le test 246). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : achats_bl_corrections et ses lignes RESTENT (fermées) ; la liste montre alors de
-- nouveau les valeurs d'origine (le numéro, et la date et le nom du fournisseur déjà écrits dans la lecture, restent ceux corrigés). Remet v_bl_doublons (242), v_bl_liste et
-- bl_liste() (235) et corriger_numero_bl (157) MOT POUR MOT. L'écran de la fiche dit alors « pas encore installé ».
-- À JOUER AVANT 242-revenir.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.achats_bl_corrections') is null or to_regclass('public.v_bl_doublons') is null then raise exception '246-revenir : la migration 246 n''est pas installée, ou 242 a déjà été retirée'; end if;
end $$;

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

create or replace view public.v_bl_liste with (security_invoker = true) as
with rap as materialized (   -- le rapprochement, lu une seule fois : par bon, sa facture liée (sinon celle qui le propose) et les deux comptes
  select x.bl_recu_id,
         count(distinct x.facture_id) filter (where x.sens = 'lie') as nb_liees,
         count(distinct x.facture_id) filter (where x.sens = 'propose') as nb_a_valider,
         (array_agg(x.facture_id order by case x.sens when 'lie' then 1 else 2 end, x.date_facture, x.facture_id))[1] as facture_id
    from public.v_bl_rapprochement x
   where x.bl_recu_id is not null and x.sens in ('lie', 'propose')
   group by x.bl_recu_id
)
select r.bl_recu_id, r.recu_le, r.numero, r.date_bon, r.numero_origine, r.etat as etat_lecture,
       (r.fichier_path is not null) as a_fichier, (s.id is not null) as saisi_main,
       coalesce(s.fournisseur_id, fl.id) as fournisseur_id,
       coalesce(nullif(btrim(fo.nom_court), ''), fo.nom, r.fournisseur) as fournisseur,
       s.etablissement_id as agence_id, coalesce(nullif(btrim(e.nom_agence), ''), e.ville) as agence,
       s.chantier_id, c.nom as chantier, s.montant_ht, s.montant_ttc,
       case when coalesce(p.nb_liees, 0) > 0 then 'liee' when coalesce(p.nb_a_valider, 0) > 0 then 'a_valider' else 'pas_arrivee' end as etat_facture,
       p.facture_id, f.numero as facture_numero, coalesce(p.nb_liees, 0)::int as nb_factures_liees, coalesce(p.nb_a_valider, 0)::int as nb_factures_a_valider
  from public.v_bl_recus r
  left join public.achats_bl_saisies_main s on s.bl_recu_id = r.bl_recu_id
  left join lateral (select x.id from public.fournisseurs x where s.id is null and r.siren is not null and x.siren = r.siren order by x.id limit 1) fl on true
  left join public.fournisseurs fo on fo.id = coalesce(s.fournisseur_id, fl.id)
  left join public.etablissements_fournisseur e on e.id = s.etablissement_id
  left join public.v_chantiers_en_vigueur c on c.id = s.chantier_id   -- 221 : le nom EN VIGUEUR (celui du logiciel de chantier pour un chantier relié)
  left join rap p on p.bl_recu_id = r.bl_recu_id
  left join public.factures f on f.id = p.facture_id;
comment on view public.v_bl_liste is
  'La liste « Bons de livraison » : une ligne par bon visible (scanné ou saisi), avec sa facture : liee, a_valider ou pas_arrivee (la règle est celle de v_bl_rapprochement, lue une fois).';

-- Toute la liste en un appel (l'écran) : le bon reçu le plus récemment d'abord. Sous les droits de qui appelle (aucun « security definer ») : son espace seulement.
create or replace function public.bl_liste() returns setof public.v_bl_liste
language sql stable
set search_path = public, pg_temp as $$
  select v.* from public.v_bl_liste v order by v.recu_le desc, v.bl_recu_id
$$;
comment on function public.bl_liste() is 'La liste « Bons de livraison » en un appel : les rangées de v_bl_liste, le bon reçu le plus récemment d''abord.';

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

drop function if exists public.bl_fiche(uuid);
drop function if exists public.corriger_bon(uuid, text, text, bigint, boolean);
drop view if exists public.v_bl_valeurs;
drop view if exists public.v_bl_corrections_courantes;

revoke all on public.achats_bl_corrections from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
revoke insert (bl_recu_id, champ, valeur, geste) on public.achats_bl_corrections from porte;
revoke all on public.v_bl_doublons, public.v_bl_liste from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.v_bl_doublons, public.v_bl_liste to porte;
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'achats_bl_corrections' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'achats_bl_corrections' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'achats_bl_corrections' and archive_le is null;
select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
