-- 210 : « PARTS DE FACTURES DE CE CHANTIER » (la part ET le total de la facture) et LE STATUT EN VIGUEUR d'un chantier (celui du logiciel de chantier en mode relié).
-- Une fonction neuve, une vue neuve, un déclencheur neuf sur `chantiers`. Aucun écran : il vient avec la PR suivante.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 103, 187 et 207 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après : `chantiers` inchangée (nombre de lignes et contenu). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Aucune vue ni fonction existante n'est redéfinie. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - statut en vigueur = celui de là-bas si le mode d'aujourd'hui est « relié », que le chantier est relié et que le dernier état reçu a un statut connu (« archive » se lit
--     « termine ») ; sinon `chantiers.statut`. La même règle que v_rentabilite_chantiers (207). Notre colonne `archive` ne change pas ;
--   - quand le statut vient de là-bas, il ne se modifie plus ici (refus « chantier_statut_relie », sur toutes les voies). Le déclencheur ne part QUE si `statut` change de
--     valeur, et ne tombe jamais en panne : lecture impossible (droits repris, objet retiré) = il laisse passer.
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS TOUT REJEU DE 007, 187 OU 207 : REJOUER 210 (207 rejouée reprend à n8n les colonnes que le refus lit, 187 la lecture du mode, 007 redonne des droits larges).
--       Entre les deux rejeux, rien ne tombe en panne.
--   (2) Retour arrière : scripts/210-revenir.sql, AVANT celui de 207 (qui le joue tout seul).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_td_factures_chantiers') is null or to_regprocedure('public.rentabilite_factures_chantier(uuid)') is null
     or to_regclass('public.v_chantiers_liens') is null or to_regclass('public.chantiers_tiers') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null then
    raise exception '210 demande les migrations 103, 187 et 207';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Les parts : les rangées de rentabilite_factures_chantier (187), plus le total de la facture
-- « offset 0 » comme 187 : la vue lente des catégories est lue facture par facture, pour les seules factures de ce chantier.
create or replace function public.rentabilite_parts_chantier(p_chantier uuid)
returns table(facture_id uuid, numero text, fournisseur_affiche text, date_facture date, date_ref date, type_document text, montant_ht numeric, compte boolean, categories text[], sous_traitance_ht numeric,
              montant_facture_ht numeric, partagee boolean)
language sql stable
set search_path = public, pg_temp as $$
  with f as materialized (
    select t.facture_id, t.numero, t.fournisseur_affiche, t.date_facture, t.date_ref, t.type_document, t.montant_ht, t.statut, t.montant_facture_ht, t.partagee
      from public.v_td_factures_chantiers t where t.chantier_id = p_chantier and t.statut in ('a_valider', 'acceptee')
  )
  select f.facture_id, f.numero::text, f.fournisseur_affiche::text, f.date_facture::date, f.date_ref::date, f.type_document::text, f.montant_ht, f.statut = 'acceptee',
         coalesce((select array_agg(l.code order by l.rang) from unnest(public.liste_categories_affectation()) with ordinality l(code, rang) where l.code = any (a.codes)), array[]::text[]),
         (case when f.type_document = 'avoir' then -1 else 1 end) * coalesce(a.sous_traitance, 0),
         f.montant_facture_ht, f.partagee
    from f
    left join lateral (
      select array_agg(distinct p.categorie) filter (where p.categorie_utile and p.categorie is not null) as codes,
             sum(p.part_montant_ht) filter (where p.categorie_utile and p.categorie = 'sous_traitants') as sous_traitance
        from public.v_affectation_lignes p where p.facture_id = f.facture_id and p.chantier_id = p_chantier
      offset 0) a on true
   order by f.date_ref desc nulls last, f.numero, f.facture_id
$$;
comment on function public.rentabilite_parts_chantier(uuid) is 'Les parts de factures d''un chantier : la part sur ce chantier (montant_ht), le total hors taxes de la facture (montant_facture_ht, même signe ; vide s''il n''est pas lu) et partagee.';

-- ------------------------------------------------------------------ 2. Le statut en vigueur
-- Le mode est lu UNE fois. Les mots sont ceux de v_td_chantiers (103) ; la vue ne passe pas par elle (elle additionne des montants).
create or replace view public.v_chantiers_statut with (security_invoker = true) as
select x.espace_id, x.chantier_id, x.statut,
       case x.statut when 'en_preparation' then 'En préparation' when 'en_cours' then 'En cours' when 'termine' then 'Terminé' when 'suspendu' then 'Suspendu' else x.statut end as statut_fr,
       x.vient_de, x.archive_la_bas
  from (
    select c.espace_id, c.id as chantier_id,
           coalesce(nullif(case r.statut when 'archive' then 'termine' else r.statut end, 'inconnu'), c.statut::text) as statut,
           case when nullif(r.statut, 'inconnu') is null then 'ici' else 'logiciel' end as vient_de,
           coalesce(r.statut = 'archive', false) as archive_la_bas
      from public.chantiers c
      cross join (select (select public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date)) as mode offset 0) m
      left join public.v_chantiers_tiers r on m.mode = 'relie' and r.espace_id = c.espace_id and r.chantier_id = c.id
  ) x;
comment on view public.v_chantiers_statut is 'Le statut en vigueur de chaque chantier (archivés compris) : vient_de = « logiciel » s''il vient du logiciel de chantier (mode relié, chantier relié, statut connu), sinon « ici ». archive_la_bas : archivé là-bas, lu « Terminé ».';

-- ------------------------------------------------------------------ 3. Le statut venu de là-bas ne se modifie pas ici
-- Lit les tables elles-mêmes (n8n n'a aucune vue de la copie, seulement les colonnes ci-dessous). Le test A-12 prouve l'accord avec la vue.
create or replace function public.chantier_statut_relie_refus() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_la_bas text;
begin
  if coalesce(public.utilisateur_courant(), '') = 'migration' then return new; end if;
  begin
    if public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date) = 'relie' then
      select t.statut into v_la_bas
        from (select distinct on (l.chantier_ref) l.chantier_ref, l.chantier_id, l.geste
                from public.chantiers_correspondances l where l.espace_id = old.espace_id order by l.chantier_ref, l.ordre desc) x
        cross join lateral (select e.statut from public.chantiers_tiers e where e.espace_id = old.espace_id and e.chantier_ref = x.chantier_ref order by e.version desc limit 1) t
       where x.chantier_id = old.id and x.geste <> 'delie';
    end if;
  exception when insufficient_privilege or undefined_table or undefined_function or undefined_column then
    return new;   -- jamais de panne : sans le droit de lire (rejeu de 187 ou 207), la modification passe, comme avant 210
  end;
  if v_la_bas <> 'inconnu' then
    raise exception 'Le statut vient du logiciel de chantier' using errcode = 'P0001', detail = 'chantier_statut_relie';
  end if;
  return new;
end $$;
drop trigger if exists ad_chantier_statut_relie on public.chantiers;
create trigger ad_chantier_statut_relie before update on public.chantiers for each row
  when (old.statut is distinct from new.statut) execute function public.chantier_statut_relie_refus();

-- ------------------------------------------------------------------ 4. Les droits (à CHAQUE passage)
revoke all on public.v_chantiers_statut from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select on public.v_chantiers_statut to porte;
revoke all on function public.rentabilite_parts_chantier(uuid), public.chantier_statut_relie_refus()
  from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
grant execute on function public.rentabilite_parts_chantier(uuid) to porte;
-- Le refus est lu sous la voie de celui qui modifie : n8n ne reçoit QUE ces colonnes (jamais les tables), et rien d'autre à aucun robot.
grant select (espace_id, ordre, chantier_ref, chantier_id, geste) on public.chantiers_correspondances to robot_reflets;
grant select (espace_id, chantier_ref, version, statut) on public.chantiers_tiers to robot_reflets;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
