-- 164 : UNE FACTURE EN ATTENTE DONT LA COPIE EST DÉJÀ COMPTÉE N'ENTRE PLUS DANS L'AVOIR D'UNE NÉGOCIATION (défaut de 161 trouvé à la relecture, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
-- Le défaut : deux fiches de la même facture. La première attend et PORTE la clé du numéro ; la seconde, dont le numéro lu ou corrigé est le même, n'a pas pu prendre la clé.
-- 161 écarte celle qui RÉCLAME la clé (v_factures_doublons_possibles), mais seulement parmi les factures en attente. Si c'est elle que l'on compte, la première, en attente, n'est
-- vue par aucune ligne de la vue : les deux entraient dans l'avoir. Exemple : avoir de 40 € au lieu de 30 €.
-- La règle : une facture en attente dont une facture COMPTÉE pour cet article réclame la clé ne compte pas dans l'avoir, et ne peut pas être choisie (facture_sans_cet_article, comme les doublons de 161).
--
-- Ce que fait ce fichier : UNE fonction redéfinie, negociation_achats_article (corps de 161 mot pour mot, un bloc « 164 : début / fin »). La règle « qui réclame la clé » n'est pas
-- recopiée : c'est fiches_reclamant_cle (160).
-- !!! UN CALCUL PEUT CHANGER : une négociation réglée et pas terminée qui comptait les deux fiches voit son avoir baisser à son prochain recalcul (au plus tard au passage de nuit).
-- Nombre concerné : scripts/164-comptage.sql, AVANT d'installer. Une négociation terminée garde ses chiffres (161).
-- NE CHANGENT PAS : les carnets permanents, les prix, les hausses, les factures. Aucune ligne écrite à l'installation ; aucune table, colonne ni vue ; aucun « security definer ».
-- DROITS : aucun de plus. Seule la porte appelle negociation_achats_article (161) et elle a déjà fiches_reclamant_cle (160) ; les robots n'ont ni l'une ni l'autre.
-- VITESSE : fiches_reclamant_cle n'est appelée que pour les factures en attente de l'article dont le numéro est dit par une facture comptée POUR CET ARTICLE ; seules les lectures
-- et les corrections de ces factures-là sont lues, jamais celles de tout l'espace (mesure : scripts/164-volume.sql).
-- AUCUN AVOIR PERDU : la fiche en attente ne sort que si la copie comptée est DANS les achats comptés de l'article (carnets_achats_article). Une copie comptée où l'article n'est pas
-- reconnu (ou un avoir, une date future) ne compte pas elle-même : la fiche en attente reste, l'achat compte une fois.
-- LIMITE : deux factures déjà comptées en double comptent toujours deux fois, comme avant 161.
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 160 et 161. Rejouable. PIÈGE DU REJEU : après un rejeu de 161 (qui remet l'ancien corps), de 160 ou de 007 (droits) : REJOUER 164 en dernier.
-- Retour arrière : scripts/164-revenir.sql, à jouer AVANT 160-revenir.sql (qui retire fiches_reclamant_cle) et avant 161-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.fiches_reclamant_cle(uuid)') is null then
    raise exception '164 demande la migration 160 (une copie rejetée ne compte plus)';
  end if;
  if to_regprocedure('public.negociation_achats_article(uuid, uuid)') is null then
    raise exception '164 demande la migration 161 (négocier toute facture non rejetée)';
  end if;
end $$;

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
  -- 164 : début. Une facture en attente qui PORTE la clé du numéro, alors qu'une facture déjà comptée la RÉCLAME (fiches_reclamant_cle, 160), est la même facture : elle ne compte pas.
  -- Seulement si cette facture comptée est dans les achats comptés de l'article (v_achats) : sinon l'achat ne compterait plus du tout.
  -- Un premier tri, en une seule lecture : une facture comptée a-t-elle une lecture ou une correction qui dit CE numéro ? Il ne décide rien : il évite seulement d'appeler
  -- fiches_reclamant_cle, qui relit toutes les factures au numéro corrigé, pour chaque facture en attente.
  -- VITESSE (23/12/2026) : le tri ne lit que les lectures et les corrections des factures des achats comptés de l'article (v_achats), par leur index : la dernière condition du bloc
  -- ne retient qu'elles. Lire celles de tout l'espace, pour chaque article, rendait le même résultat bien plus lentement (mesures : scripts/164-volume.sql et 165-volume.sql).
  if cardinality(v_factures) > 0 then
    with comptees as materialized (
      select array(select distinct (x ->> 'facture_id')::uuid from jsonb_array_elements(v_achats) x) as ids
    ), dits as materialized (
      select s.facture_id, s.numero_normalise as numero from public.factures_scans s
       where s.espace_id = v_espace and s.facture_id = any ((select c.ids from comptees c)::uuid[]) and s.numero_normalise is not null
      union all
      select co.facture_id, (public.cles_facture('{}'::jsonb, co.valeur)).numero_normalise from public.factures_corrections co
       where co.espace_id = v_espace and co.facture_id = any ((select c.ids from comptees c)::uuid[]) and co.champ = 'numero'
    ), attente as materialized (
      select i.id, i.numero_normalise as numero from public.factures_identite i where i.id = any (v_factures)
    ), paires as materialized (   -- à part : le statut n'est cherché que pour les mêmes numéros, jamais pour toutes les factures
      select distinct a.id, d.facture_id from attente a join dits d on d.numero = a.numero and d.facture_id <> a.id
    ), suspectes as materialized (
      select distinct p.id from paires p where public.statut_de_facture(p.facture_id) = 'acceptee'
    )
    select coalesce(array_agg(f.id), '{}') into v_factures from unnest(v_factures) f(id)
     where not exists (select 1 from suspectes x cross join lateral public.fiches_reclamant_cle(x.id) r where x.id = f.id and public.statut_de_facture(r.facture_id) = 'acceptee'
                         and v_achats @> jsonb_build_array(jsonb_build_object('facture_id', r.facture_id)));
  end if;
  -- 164 : fin.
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

-- Les droits de 161, refaits à chaque passage (007 redonne tout) : la porte seule.
revoke all on function public.negociation_achats_article(uuid, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociation_achats_article(uuid, uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
