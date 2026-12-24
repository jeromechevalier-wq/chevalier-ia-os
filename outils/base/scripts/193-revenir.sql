-- 193 : RETOUR ARRIÈRE (pas une migration ; joué par le test 193). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Remet MOT POUR MOT la vue des couples de 121 (TTC seul) et le tri rapide de 191, puis retire à `porte` la lecture de la vue neuve (gardée). N'ÉCRIT NI NE RETIRE AUCUNE LIGNE :
-- les refus mémorisés, les « Oui » et les PDF rattachés restent.
-- ATTENTION : un couple « même hors taxe » en attente disparaît de la liste, donc le verrou se lève pour ces deux factures (elles peuvent compter toutes les deux). La question revient aussi pour un avoir.
-- À jouer AVANT 191-revenir.sql, 189-revenir.sql, 128-revenir.sql et 121-revenir.sql. Pour tout remettre : migrations/193_meme_facture_hors_taxe.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
create or replace view public.v_factures_meme_possible with (security_invoker = true) as
with m as materialized (
  select h.espace_id, h.facture_id, public.fournisseur_facture_ia(h.facture_id) as fournisseur_id
    from public.factures_a_la_main h
   where public.facture_est_a_reclamer(h.facture_id)
     and public.statut_de_facture(h.facture_id) <> 'refusee'
     and not exists (select 1 from public.v_factures_test t where t.facture_id = h.facture_id)
), fo as materialized (
  select x.espace_id, x.fournisseur_id, f.siren
    from (select distinct espace_id, fournisseur_id from m) x
    join public.fournisseurs f on f.espace_id = x.espace_id and f.id = x.fournisseur_id
), c as materialized (
  select u.espace_id, u.fournisseur_id, u.id
    from (select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and i.fournisseur_id = fo.fournisseur_id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.etablissements_fournisseur e on e.espace_id = fo.espace_id and e.fournisseur_id = fo.fournisseur_id
                                                       join public.factures_identite i on i.espace_id = e.espace_id and i.etablissement_id = e.id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and fo.siren is not null and i.fournisseur_siren = fo.siren) u
   where exists (select 1 from public.factures_scans s where s.espace_id = u.espace_id and s.facture_id = u.id and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null)
     and not exists (select 1 from public.factures_a_la_main h2 where h2.espace_id = u.espace_id and h2.facture_id = u.id)
     and not exists (select 1 from public.v_factures_test t where t.facture_id = u.id)
     and public.fournisseur_facture_ia(u.id) = u.fournisseur_id
) , l as materialized (
  -- la vue lourde factures, UNE fois, sur les seules lignes utiles (les saisies et leurs candidates) : jamais une fois par couple
  select f.id, f.montant_ttc, f.date_facture, f.numero, f.statut
    from public.factures f
   where f.id in (select facture_id from m union select id from c)
), ma as materialized (
  select m.espace_id, m.facture_id, m.fournisseur_id, l.montant_ttc, l.date_facture from m join l on l.id = m.facture_id where l.montant_ttc is not null
), ca as materialized (
  select c.espace_id, c.fournisseur_id, c.id, l.montant_ttc, l.date_facture, l.numero from c join l on l.id = c.id where l.statut <> 'refusee'
)
select ma.espace_id, ma.facture_id as manuelle_id, ca.id as autre_id, ma.fournisseur_id,
       fou.nom as fournisseur, ma.montant_ttc, ma.date_facture as date_manuelle, ca.date_facture as date_autre, ca.numero as numero_autre
  from ma
  join ca on ca.espace_id = ma.espace_id and ca.fournisseur_id = ma.fournisseur_id and ca.montant_ttc = ma.montant_ttc and ca.id <> ma.facture_id
  join public.fournisseurs fou on fou.espace_id = ma.espace_id and fou.id = ma.fournisseur_id
 where not exists (select 1 from public.factures_meme_refus r where r.espace_id = ma.espace_id and r.manuelle_id = ma.facture_id and r.autre_id = ca.id);
comment on view public.v_factures_meme_possible is null;

create or replace function public.facture_meme_a_trancher(p_facture_id uuid) returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_four uuid; v_siren text; v_ttc numeric; v_main boolean; v_possible boolean;
begin
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then return false; end if;
  v_main := exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id);
  if v_main and not public.facture_est_a_reclamer(p_facture_id) then return false; end if;
  if not v_main and not exists (select 1 from public.factures_a_la_main) then return false; end if;
  select f.montant_ttc into v_ttc from public.factures f where f.id = p_facture_id;
  if v_ttc is null then return false; end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_four;
  select exists (
    select 1
      from (select i.id from public.factures_identite i where i.fournisseur_id = v_four
            union
            select i.id from public.etablissements_fournisseur e join public.factures_identite i on i.etablissement_id = e.id where e.fournisseur_id = v_four
            union
            select i.id from public.factures_identite i where v_siren is not null and i.fournisseur_siren = v_siren) c
     where c.id <> p_facture_id
       and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.id) <> v_main   -- l'autre côté du couple
       and (exists (select 1 from public.factures_scans s where s.facture_id = c.id and s.montant_ttc = v_ttc)
            or exists (select 1 from public.factures_corrections k
                        where k.facture_id = c.id and k.champ = 'montant_ttc' and k.valeur is not null
                          and case when k.valeur ~ '^[0-9]{1,15}([.][0-9]{1,6})?$' then round(k.valeur::numeric, 2) = v_ttc else true end)))
    into v_possible;
  if not v_possible then return false; end if;
  return exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_facture_id or p.autre_id = p_facture_id);
end $$;
comment on function public.facture_meme_a_trancher(uuid) is 'Vrai si cette facture est l''un des deux côtés d''un couple « C''est la même facture ? » sans réponse : elle ne peut pas commencer à compter (189 ; 191 : cherché pour cette facture seulement).';

do $$ begin
  if to_regclass('public.v_factures_meme_montants') is not null then revoke all on public.v_factures_meme_montants from porte, robot_reflets, indicateurs; end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
