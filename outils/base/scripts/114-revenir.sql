-- 114 : RETOUR ARRIÈRE (pas une migration ; joué par le test E_liens_arrivee.sql). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE.
--   1. Les quatre fonctions recopiées par 114 reprennent leur définition d'avant, MOT POUR MOT : remplacer_lignes_facture (100), relecture_remplacer_lignes (074),
--      relecture_fond_remplacer_lignes (089), rouvrir_facture (005 : la réouverture archive de nouveau les liens des lignes).
--   2. Les fonctions et les deux vues neuves sont retirées (relier_lignes_arrivee, relier_lignes_arrivee_si_permis, relier_lignes_en_attente, essayer_rattrapage_liens_arrivee,
--      v_factures_liens_articles, v_articles_rejetes_seulement) : la routine voit la passe absente et ne fait plus rien ; l'écran Articles lit la vue en lecture de secours
--      (sans elle, il montre tout, comme avant). Les deux repères (liens_arrivee_installee_le, rattrapage_liens_arrivee_actif) et l'index restent : une réinstallation garde
--      la même heure d'installation et l'état de l'interrupteur.
--   3. articles_a_suggerer (texte de 110) et articles_a_trier_nature (texte de 090) reprennent leur définition d'avant (les articles des seules factures rejetées y reviennent) ; les deux aides du journal
--      (liens_arrivee_dernier, liens_arrivee_a_noter) sont retirées.
--   Les liens déjà faits RESTENT : ce sont ceux que l'acceptation aurait faits (elle les refait ou les corrige au choix de l'agence).
--   ATTENTION (relecture Fable du 16/12/2026) : le refus « relecture_association » revient avec les relectures d'avant. Une facture « à traiter » dont les lignes ont été
--   reliées à l'arrivée sera alors REFUSÉE par la relecture (et la relecture à fond) tant que ses lignes ont un lien qui ne se retrouve pas. Le serveur garde la clé
--   relecture_association (relecture-facture.js, relecture-fond.js) : le refus est dit en mots, rien ne casse. Si ces relectures comptent, archiver d'abord ces liens à part
--   (requête à écrire au cas par cas, avec l'accord de Jérôme) : ce script n'écrit aucune ligne.
-- Pour tout remettre : migrations/114_liens_articles_arrivee.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- 1. Les définitions d'avant (copiées de 100, 074, 089 et 005 ; les droits ne changent pas : create or replace les garde).
create or replace function public.remplacer_lignes_facture(p_facture_id uuid, p_lignes jsonb, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_n integer; v_scan uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes : l''identité de la personne (qui) est obligatoire';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau JSON est attendu';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable : %', p_facture_id; end if;
  if public.statut_de_facture(p_facture_id) <> 'a_valider' then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer';
  end if;
  -- 075 : une correction de ligne en vigueur (ou une ligne ajoutée à la main) : les lignes ne se remplacent plus.
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) then
    raise exception 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  -- 100 : une réponse de LIGNE en vigueur (chantier, Stock, partage ou catégorie posés sur une ligne) : les lignes ne se remplacent plus.
  if public.facture_a_lignes_affectees(p_facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.position), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;   -- 075 : le détail, pour que le journal garde aussi les lignes vides
  -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
  select s.id into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
  from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, p_qui_id, v_avant, p_lignes);
  return v_n;
end $$;

-- 072, mot pour mot ; seul le test « corrigée » change.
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
     or public.facture_a_corrections_en_vigueur(p_facture_id) then   -- 074 : une correction annulée ne bloque plus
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

create or replace function public.relecture_fond_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_somme_nouvelle numeric; v_nouvelles integer; v_avant jsonb; v_reportees integer := 0;
begin
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  select s.id, s.source_nom, s.montant_ht, s.type_document into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  if v_scan.source_nom is distinct from 'relecture:fond' or v_scan.montant_ht is null
     or jsonb_typeof(p_lignes) is distinct from 'array'
     or public.statut_de_facture(p_facture_id) <> 'a_valider'
     or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.archive_le is null)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id)
     or public.facture_a_corrections_en_vigueur(p_facture_id) then
    raise exception 'Relecture à fond : les lignes de cette facture ne se remplacent pas' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme_nouvelle from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme_nouvelle := abs(v_somme_nouvelle); end if;
  if v_somme_nouvelle is null or abs(v_somme_nouvelle - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture à fond : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  if exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture à fond : une ligne de cette facture est contestée ou à négocier' using errcode = 'P0001', detail = 'relecture_saisie';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
           trim_scale(l.quantite), trim_scale(l.montant_ht))::text, 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_avant
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.facture_id = p_facture_id and l.archive_le is null;

  v_nouvelles := public.remplacer_lignes_facture(p_facture_id, p_lignes, p_qui, null);

  if exists (
    select 1 from (select x.cle, count(*) as n, count(x.article) as liees, count(distinct x.article) as articles
                     from jsonb_to_recordset(v_avant) x(cle text, article uuid) group by x.cle) o
     where o.liees > 0 and (o.articles > 1 or o.liees < o.n or o.n > (
             select count(*) from public.lignes_facture_lues l
              where l.facture_id = p_facture_id and l.archive_le is null
                and jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee,
                      trim_scale(l.quantite), trim_scale(l.montant_ht))::text = o.cle))) then
    raise exception 'Relecture à fond : une ligne associée à un article ne se retrouve pas à coup sûr' using errcode = 'P0001', detail = 'relecture_association';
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

-- Réouverture (012) : une décision « rouverte » s'AJOUTE (rien n'est effacé) ; agence, fournisseur et chantier sont remis à vide ;
-- les liens des lignes vers les articles sont archivés ; les clés reviennent à celles lues (si aucune autre facture ne les porte).
create or replace function public.rouvrir_facture(p_facture_id uuid, p_motif text, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_f public.factures%rowtype; v_motif text := btrim(coalesce(p_motif, '')); v_avant jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Réouverture : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if char_length(v_motif) < 3 or char_length(v_motif) > 500 then
    raise exception 'Réouverture refusée : le motif est obligatoire (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_f.statut = 'a_valider' then
    raise exception 'Réouverture refusée : la facture n''est pas encore décidée' using errcode = 'P0001', detail = 'facture_non_decidee';
  end if;
  if v_f.archivee_le is not null then
    raise exception 'Réouverture refusée : la facture est archivée, sortez-la d''abord des archives' using errcode = 'P0001', detail = 'rouverture_facture_archivee';
  end if;
  v_avant := jsonb_build_object(
    'statut', v_f.statut, 'chantier_id', v_f.chantier_id, 'etablissement_id', v_f.etablissement_id, 'fournisseur_id', v_f.fournisseur_id,
    'fournisseur_siren', v_f.fournisseur_siren, 'date_decision', v_f.date_decision, 'decide_par', v_f.decide_par, 'decide_par_id', v_f.decide_par_id,
    'motif_refus', v_f.motif_refus, 'acceptee_malgre_alerte', v_f.acceptee_malgre_alerte, 'alertes_a_la_decision', v_f.alertes_a_la_decision,
    'motif_acceptation', v_f.motif_acceptation);
  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
  values (p_facture_id, 'rouverte', btrim(p_qui), p_qui_id, v_motif, v_f.statut::text);
  update public.factures_identite set chantier_id = null, etablissement_id = null, fournisseur_id = null where id = p_facture_id;
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id);
  perform public.factures_recaler_cles(p_facture_id);
  perform public.journaliser_modification('factures', p_facture_id, 'rouvrir', p_qui, p_qui_id, v_avant,
    jsonb_build_object('statut', 'a_valider', 'motif', v_motif));
end $$;


-- 2. Les fonctions et les vues neuves (aucune ligne n'est retirée : ce sont des calculs).
-- 110 (articles_a_suggerer) et 090 (articles_a_trier_nature) mot pour mot (avant les drops : elles lisent v_articles_rejetes_seulement).
create or replace function public.articles_a_suggerer(p_limite integer default 5000, p_passe uuid default null)
returns table(article_fournisseur_id uuid, fournisseur text, fournisseur_court text, reference text, designation text, nom_court text, unite text, unite_normalisee text,
              prix_unitaire_ht numeric, nb_lignes integer, depense_ht numeric, regarde_le timestamptz)
language sql stable
set search_path = public, pg_temp as $$
  with dernier_prix as (
    select distinct on (l.article_fournisseur_id) l.article_fournisseur_id as aid, l.prix_net
      from public.v_td_prix_lignes l
     where l.article_fournisseur_id is not null
     order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
  ), regarde as (
    select la.article_fournisseur_id as aid, max(l.reserve_le) as le
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where l.etat = 'fait' group by la.article_fournisseur_id
  ), pris as (
    select la.article_fournisseur_id as aid
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat in ('reserve', 'fait', 'abandonne')
    union
    select la.article_fournisseur_id
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat = 'a_refaire'
     group by la.article_fournisseur_id having count(*) >= 2
  )
  select a.id, f.nom::text, f.nom_court::text, a.reference::text, a.designation::text, a.nom_court::text, a.unite::text, a.unite_normalisee::text,
         dp.prix_net::numeric, coalesce(w.nb_factures_12_mois, 0)::integer, coalesce(w.achete_ht_12_mois, 0)::numeric, rg.le
    from public.articles_fournisseur a
    join public.fournisseurs f on f.id = a.fournisseur_id
    join public.v_articles_nature n on n.article_fournisseur_id = a.id
    left join public.v_td_articles_poids w on w.article_fournisseur_id = a.id
    left join dernier_prix dp on dp.aid = a.id
    left join regarde rg on rg.aid = a.id
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and n.nature = 'article'
     and a.id not in (select aid from pris)
   order by rg.le nulls first, coalesce(w.achete_ht_12_mois, 0) desc, coalesce(w.nb_factures_12_mois, 0) desc, a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

create or replace function public.articles_a_trier_nature(p_limite integer default 5000)
returns table(article_fournisseur_id uuid, designation text, vend text, nb_lignes integer, nb_lignes_sans_quantite_ni_prix integer)
language sql stable
set search_path = public, pg_temp as $$
  select a.id, a.designation::text, f.vend::text,
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id),
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id and l.quantite is null and l.prix_unitaire_ht is null)
    from public.articles_fournisseur a join public.fournisseurs f on f.id = a.fournisseur_id
   where a.nature_choisie is null and a.nature_proposee is null
     and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
   order by a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

drop view if exists public.v_factures_liens_articles;
drop view if exists public.v_articles_rejetes_seulement;
drop function if exists public.relier_lignes_en_attente(integer);
drop function if exists public.essayer_rattrapage_liens_arrivee();
drop function if exists public.relier_lignes_arrivee_si_permis(uuid, text);
drop function if exists public.relier_lignes_arrivee(uuid, text);
drop function if exists public.liens_arrivee_a_noter(uuid, jsonb);
drop function if exists public.liens_arrivee_dernier(uuid);

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
