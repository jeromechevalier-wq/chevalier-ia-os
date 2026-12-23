-- 164 : RETOUR ARRIÈRE (pas une migration ; joué par le test 164). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 160-revenir.sql (qui retire fiches_reclamant_cle) et avant 161-revenir.sql.
-- Remet MOT POUR MOT le corps de 161. Aucune ligne écrite ; les droits ne changent pas (« create or replace »). Le défaut revient : une facture en attente et sa copie comptée
-- entrent toutes les deux dans l'avoir au prochain recalcul.
create or replace function public.negociation_achats_article(p_article_fournisseur_id uuid, p_facture_id uuid default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_espace text := public.espace_courant(); v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_choisies uuid[]; v_factures uuid[]; v_plus jsonb;
begin
  if p_facture_id is not null and public.statut_de_facture(p_facture_id) = 'refusee'
     and exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.espace_id = v_espace) then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  select coalesce(array_agg(n.facture_id), '{}') || p_facture_id into v_choisies
    from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
   where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id and n.facture_id is not null;
  select coalesce(array_agg(i.id), '{}') into v_factures
    from public.factures_identite i
   where i.espace_id = v_espace and public.statut_de_facture(i.id) = 'a_valider'
     -- Jamais en double : une facture en attente qui porte le numéro d'une AUTRE facture non rejetée du même fournisseur (v_factures_doublons_possibles, 074) ne compte pas.
     and not exists (select 1 from public.v_factures_doublons_possibles x where x.facture_id = i.id and public.statut_de_facture(x.autre_facture_id) <> 'refusee')
     and i.id = any (array(select ll.facture_id
                             from public.lignes_facture_articles la
                             join public.lignes_facture_lues ll on ll.id = la.ligne_id and ll.espace_id = la.espace_id and ll.archive_le is null
                            where la.espace_id = v_espace and la.article_fournisseur_id = p_article_fournisseur_id and la.archive_le is null) || v_choisies);
  if cardinality(v_factures) = 0 then return v_achats; end if;
  with f as materialized (
    select v.facture_id, v.date_ref from public.v_td_factures v
     where v.facture_id = any (v_factures) and v.type_document = 'facture' and not v.date_future
  ), l as materialized (
    select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee, l0.article_fournisseur_id
      from public.lignes_facture l0
     where l0.facture_id = any (v_factures) and l0.quantite > 0 and l0.montant_ht > 0
       and (l0.article_fournisseur_id = p_article_fournisseur_id or (l0.article_fournisseur_id is null and l0.facture_id = any (v_choisies)))
  )
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'facture_id', f.facture_id, 'date_achat', f.date_ref, 'arrivee', i.cree_le, 'position', l."position",
                                      'quantite', l.quantite, 'montant_ht', l.montant_ht, 'unite', l.unite_normalisee))
    into v_plus
    from l join f on f.facture_id = l.facture_id join public.factures_identite i on i.id = f.facture_id
   where l.article_fournisseur_id is not null
      or exists (select 1 from public.v_lignes_prix_reference x where x.facture_id = l.facture_id and x.ligne_id = l.id and x.article_fournisseur_id = p_article_fournisseur_id);
  return v_achats || coalesce(v_plus, '[]'::jsonb);
end $$;
