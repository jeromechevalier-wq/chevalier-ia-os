-- 072 : la relecture peut REMPLACER les lignes d'une facture « À valider » quand les anciennes ne font pas le total HT et que les nouvelles le font (08/12/2026).
-- PAS ENCORE INSTALLÉE.
--
-- Cas visé : une ligne oubliée par une lecture plus ancienne. La fonction `relecture_remplacer_lignes` refait EN BASE les contrôles (statut, archive, correction à la main,
-- somme des anciennes lignes, somme des nouvelles, même tolérance que `lignes_etat` de la vue factures : 0,01 € × (nombre de lignes + 1)), puis passe par
-- `remplacer_lignes_facture` (anciennes lignes ARCHIVÉES, jamais effacées, journal avant / après). Elle refuse si la facture porte une contestation ou un « à négocier »
-- (ils désignent une ligne et ne se modifient pas), ou si l'association d'une ligne à un article ne se reporte pas à coup sûr (même référence, désignation, unité,
-- quantité et montant). Le rôle `robot_lecture` reçoit en plus : lire la facture (et la ligne) désignées par les contestations et les « à négocier », ajouter un lien ligne -> article. Rejouable.
-- Après un rejeu de 058 : rejouer 070 puis 072. Installation : avec l'accord du propriétaire et une sauvegarde avant.
-- Retour arrière : « drop function public.relecture_remplacer_lignes(uuid, jsonb, text) », « revoke select (facture_id) on public.contestations from robot_lecture », « revoke select (facture_origine_id, ligne_origine_id) on public.decisions_hausses from robot_lecture »,
-- « revoke insert (ligne_id, article_fournisseur_id) on public.lignes_facture_articles from robot_lecture ».

do $$ begin
  if to_regprocedure('public.relecture_factures()') is null then
    raise exception '072 demande la migration 070';
  end if;
end $$;

create or replace function public.relecture_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_n integer; v_somme numeric; v_nouvelles integer; v_somme_nouvelle numeric; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  select count(*), sum(l.montant_ht) into v_n, v_somme from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null or v_n = 0 or v_somme is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or exists (select 1 from public.factures_corrections c where c.facture_id = p_facture_id and c.archive_le is null) then
    raise exception 'Relecture : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if abs(v_somme - v_scan.montant_ht) <= 0.01 * (v_n + 1)
     or v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture : les lignes ne se remplacent que si les anciennes ne font pas le HT et que les nouvelles le font' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  -- Les lignes d'avant et leur article, repérées par leur contenu (remplacer_lignes_facture archive ensuite lignes et liens).
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  -- À coup sûr : toutes les anciennes lignes de même contenu portaient le même article, et il y a au moins autant de nouvelles lignes de ce contenu.
  if exists (
    select 1 from (select x.cle, count(*) as n, count(x.article) as liees, count(distinct x.article) as articles
                     from jsonb_to_recordset(v_avant) x(cle text, article uuid) group by x.cle) o
     where o.liees > 0 and (o.articles > 1 or o.liees < o.n or o.n > (
             select count(*) from public.lignes_facture_lues l
              where l.facture_id = p_facture_id and l.archive_le is null
                and jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                      trim_scale(l.quantite), trim_scale(l.montant_ht))::text = o.cle))) then
    raise exception 'Relecture : une ligne associée à un article ne se retrouve pas à coup sûr' using errcode = 'P0001', detail = 'relecture_association';
  end if;
  insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
  select l.id, o.article
    from public.lignes_facture_lues l
    join (select distinct x.cle, x.article from jsonb_to_recordset(v_avant) x(cle text, article uuid) where x.article is not null) o
      on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                   trim_scale(l.quantite), trim_scale(l.montant_ht))::text
   where l.facture_id = p_facture_id and l.archive_le is null;
  get diagnostics v_reportees = row_count;
  if v_reportees > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'modification', p_qui, null, null, jsonb_build_object('relecture', true, 'lignes_rattachees', v_reportees));
  end if;
  return v_nouvelles;
end $$;
revoke all on function public.relecture_remplacer_lignes(uuid, jsonb, text) from public;
grant execute on function public.relecture_remplacer_lignes(uuid, jsonb, text) to robot_lecture;

grant select (facture_id) on public.contestations to robot_lecture;
grant select (facture_origine_id, ligne_origine_id) on public.decisions_hausses to robot_lecture;
grant insert (ligne_id, article_fournisseur_id) on public.lignes_facture_articles to robot_lecture;
