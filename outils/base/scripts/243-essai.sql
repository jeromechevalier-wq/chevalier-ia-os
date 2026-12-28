-- 243 : ESSAI À BLANC (pas une migration ; joué par le test 243). Compte propriétaire. Se joue AVANT l'installation (ce qu'elle changerait) et APRÈS (ce qui a bougé depuis).
-- RIEN N'EST GARDÉ : tout se passe dans une transaction annulée. Un espace à la fois :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> [-v plaques=<id de fournisseur>,<id>] -f scripts/243-essai.sql
--     plaques : les fournisseurs qu'on compte déclarer « imprime des plaques » (ceux déjà déclarés sont pris d'office).
--   -v copie=oui : en plus, LES HAUSSES ET LES LIGNES « À NÉGOCIER » (partie 6). Elle installe 243 si besoin et relie de nouveau les lignes, puis annule tout. SUR UNE COPIE SEULEMENT (elle prend des verrous).
\set ON_ERROR_STOP on
\if :{?plaques}
\else
  \set plaques ''
\endif
\if :{?copie}
\else
  \set copie non
\endif
begin;
set local lock_timeout = '5s';
select set_config('app.espace_id', :'espace', true) as espace, set_config('app.essai_plaques', :'plaques', true) as plaques_prevues,
       strpos(coalesce(pg_get_functiondef(to_regprocedure('public.reference_utile(uuid, text, text)')), ''), 'achats_bons_cites') > 0 as "243_installee";

-- Les bons cités, lus dans les analyses (la même règle que la migration : 4 caractères au moins), avec le fournisseur d'aujourd'hui de la facture.
create temp view e243_cites as
  select distinct s.facture_id, public.fournisseur_facture_ia(s.facture_id) as four, public.normaliser_reference(left(btrim(b.v ->> 'numero'), 200)) as cle
    from public.factures_scans s
   cross join lateral jsonb_array_elements(case when jsonb_typeof(s.extraction -> 'bons') = 'array' then s.extraction -> 'bons' else '[]'::jsonb end) b(v)
   where s.espace_id = current_setting('app.espace_id') and jsonb_typeof(b.v) = 'object' and char_length(public.normaliser_reference(left(btrim(b.v ->> 'numero'), 200))) between 4 and 200;
create temp view e243_plaques as
  select f.id as four from public.fournisseurs f
   where f.espace_id = current_setting('app.espace_id') and (to_jsonb(f) ->> 'imprime_des_plaques' = 'true' or f.id::text = any (string_to_array(replace(current_setting('app.essai_plaques', true), ' ', ''), ',')));
-- Chaque ligne en cours d'une facture « à valider » ou acceptée, avec la cause qui écarterait sa référence (vide : rien ne change pour elle).
create temp table e243_lignes on commit drop as
  with l as (
    select x.id, x.facture_id, x.article_fournisseur_id, x.reference_fournisseur, x.designation, x.unite, x.designation_normalisee, x.unite_normalisee,
           public.normaliser_reference(x.reference_fournisseur) as ref, a.reference_normalisee as ref_fiche,
           coalesce(a.fournisseur_id, public.fournisseur_facture_ia(x.facture_id)) as four, public.statut_de_facture(x.facture_id)::text as statut
      from public.lignes_facture x
      join public.factures_identite i on i.id = x.facture_id and i.espace_id = current_setting('app.espace_id')
      left join public.articles_fournisseur a on a.id = x.article_fournisseur_id)
  select l.*,
         case when l.ref is null or l.four is null
                or public.reference_utile(l.four, l.reference_fournisseur, l.designation_normalisee) is null and not exists (select 1 from pg_temp.e243_cites c where c.four = l.four and c.cle = l.ref)
                     and not (l.ref ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$' and l.four in (select p.four from pg_temp.e243_plaques p)) then null
              when exists (select 1 from public.articles_fournisseur v where v.fournisseur_id = l.four and v.reference_normalisee = l.ref and (v.vraie_reference or v.laisse_tel_quel)) then null
              when exists (select 1 from public.articles_fournisseur v where v.fournisseur_id = l.four and v.code_fourre_tout = l.ref) then null
              when exists (select 1 from pg_temp.e243_cites c where c.four = l.four and c.cle = l.ref) then 'bon'
              when l.ref ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$' and l.four in (select p.four from pg_temp.e243_plaques p) then 'plaque'
         end as cause
    from l
   where l.statut in ('a_valider', 'acceptee');

\echo '--- 1. Bons cités'
select count(distinct c.facture_id) as factures_qui_citent_un_bon, count(distinct (c.four, c.cle)) as bons_differents from pg_temp.e243_cites c;

\echo '--- 2. Références qui ne compteraient plus, par fournisseur'
select f.nom as fournisseur, l.cause, count(distinct l.ref) as "références", count(*) as lignes
  from pg_temp.e243_lignes l join public.fournisseurs f on f.id = l.four
 where l.cause is not null group by f.nom, l.cause order by 1, 2;

\echo '--- 3. Lignes déjà reliées à une fiche « numéro de bon » ou « plaque » : elles changeraient de fiche à leur prochaine liaison'
select l.statut, count(*) as lignes, count(distinct l.article_fournisseur_id) as fiches_quittees
  from pg_temp.e243_lignes l where l.cause is not null and l.ref_fiche = l.ref group by l.statut order by 1;
select count(*) as fiches_qui_seraient_creees
  from (select distinct l.four, l.designation_normalisee, l.unite_normalisee from pg_temp.e243_lignes l
         where l.cause is not null and l.ref_fiche = l.ref
           and not exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = l.four and a.reference_normalisee is null
                             and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee)) x;

\echo '--- 4. (a) COLLISIONS POSSIBLES : référence écartée dont la fiche a des lignes sur une facture qui NE CITE PAS ce bon. Liste non vide = arrêt et question.'
select f.nom as fournisseur, l.reference_fournisseur as reference, a.designation as fiche, count(*) as lignes, count(distinct l.facture_id) as factures
  from pg_temp.e243_lignes l
  join public.fournisseurs f on f.id = l.four
  join public.articles_fournisseur a on a.id = l.article_fournisseur_id
 where l.cause = 'bon' and l.ref_fiche = l.ref
   and not exists (select 1 from pg_temp.e243_cites c where c.facture_id = l.facture_id and c.cle = l.ref)
 group by f.nom, l.reference_fournisseur, a.designation order by 1, 2;

\echo '--- 5. (c) Habitudes dont la clé change (rien n''est réécrit) : catégories'
select to_regclass('public.carnet_categories') is not null as a_categories, to_regclass('public.carnet_pas_de_bl') is not null as a_pas_de_bl \gset
\if :a_categories
select f.nom as fournisseur, n.code, n.designation, n.categorie
  from public.carnet_categories n join public.fournisseurs f on f.id = n.fournisseur_id
 where n.espace_id = current_setting('app.espace_id') and n.archive_le is null and n.cle like 'c:%'
   and exists (select 1 from pg_temp.e243_lignes l where l.four = n.fournisseur_id and l.cause is not null and l.ref = public.normaliser_reference(n.code))
 order by 1, 2;
\endif
\echo '--- 5. (c) Habitudes dont la clé change : « aucun bon de livraison »'
\if :a_pas_de_bl
select f.nom as fournisseur, n.code, n.designation
  from public.carnet_pas_de_bl n join public.fournisseurs f on f.id = n.fournisseur_id
 where n.espace_id = current_setting('app.espace_id') and n.archive_le is null and n.cle like 'c:%'
   and exists (select 1 from pg_temp.e243_lignes l where l.four = n.fournisseur_id and l.cause is not null and l.ref = public.normaliser_reference(n.code))
 order by 1, 2;
\endif

select :'copie' = 'oui' as avec_hausses \gset
\if :avec_hausses
  \echo '--- 6. (b) LES HAUSSES si les lignes « à valider » déjà reliées étaient reliées de nouveau (COPIE SEULEMENT ; annulé à la fin)'
  select not (strpos(coalesce(pg_get_functiondef(to_regprocedure('public.reference_utile(uuid, text, text)')), ''), 'achats_bons_cites') > 0) as a_installer \gset
  create temp table e243_avant on commit drop as
    select e.article_fournisseur_id as article, e.prix_premier, e.prix_dernier, e.variation_pct, e.en_hausse from public.v_hausses_etat e
     join public.articles_fournisseur a on a.id = e.article_fournisseur_id and a.espace_id = current_setting('app.espace_id');
  -- v_lignes_prix_reference appelle la règle en direct (lignes pas encore reliées) : photo avant, pour comparer après l'installation seule, puis après les liaisons.
  create temp view e243_vue_prix as
    select v.ligne_id, v.article_fournisseur_id, v.fournisseur, v.designation, v.numero, v.prix_reference, v.ecart_montant
      from public.v_lignes_prix_reference v
      join public.articles_fournisseur a on a.id = v.article_fournisseur_id and a.espace_id = current_setting('app.espace_id');
  create temp table e243_prix_avant on commit drop as select * from pg_temp.e243_vue_prix;
  \if :a_installer
    \ir ../migrations/243_reference_bon_ou_plaque.sql
    select set_config('app.espace_id', :'espace', true) \gset
  \endif
  \echo '--- 6. (a) Lignes « à négocier » qui changent PAR L''INSTALLATION SEULE (v_lignes_prix_reference)'
  select case when a.ligne_id is null then 'apparaît' when v.ligne_id is null then 'disparaît' else 'change' end as ligne, coalesce(v.fournisseur, a.fournisseur) as fournisseur,
         coalesce(v.numero, a.numero) as facture, a.designation as fiche_avant, v.designation as fiche_apres,
         a.prix_reference as reference_avant, v.prix_reference as reference_apres, a.ecart_montant as ecart_avant, v.ecart_montant as ecart_apres
    from pg_temp.e243_prix_avant a
    full join pg_temp.e243_vue_prix v on v.ligne_id = a.ligne_id
   where a.ligne_id is null or v.ligne_id is null
      or (a.article_fournisseur_id, a.prix_reference, a.ecart_montant) is distinct from (v.article_fournisseur_id, v.prix_reference, v.ecart_montant)
   order by 2, 3, 1;
  select set_config('app.utilisateur', 'migration', true) \gset
  -- Les plaques prévues sont allumées le temps de l'essai.
  select count(public.regler_fournisseur_a_plaques(p.four, true, 'migration')) as plaques_allumees_pour_l_essai from pg_temp.e243_plaques p;
  do $e$
  declare l record; v_art uuid; v_n integer := 0;
  begin
    perform set_config('app.utilisateur', 'migration', true);
    for l in select x.* from pg_temp.e243_lignes x where x.cause is not null and x.ref_fiche = x.ref and x.statut = 'a_valider' order by x.facture_id, x.id loop
      v_art := public.article_pour_ligne(l.four, l.reference_fournisseur, l.designation, l.unite, l.designation_normalisee, l.unite_normalisee, 'migration', null);
      if v_art is not null and v_art <> l.article_fournisseur_id then
        perform public.lier_ligne_article(l.id, v_art);
        v_n := v_n + 1;
      end if;
    end loop;
    raise notice 'essai 243 : % ligne(s) reliée(s) de nouveau (annulé à la fin)', v_n;
  end $e$;
  select case when v.article is null then 'disparaît' when a.article is null then 'apparaît' else 'change' end as hausse, f.nom as fournisseur, x.designation as fiche, x.reference,
         a.prix_premier as prix_avant_1, a.prix_dernier as prix_avant_2, v.prix_premier as prix_apres_1, v.prix_dernier as prix_apres_2
    from (select * from pg_temp.e243_avant where en_hausse) a
    full join (select e.article_fournisseur_id as article, e.prix_premier, e.prix_dernier from public.v_hausses_etat e join public.articles_fournisseur y on y.id = e.article_fournisseur_id and y.espace_id = current_setting('app.espace_id') where e.en_hausse) v on v.article = a.article
    join public.articles_fournisseur x on x.id = coalesce(a.article, v.article)
    join public.fournisseurs f on f.id = x.fournisseur_id
   where a.article is null or v.article is null or a.prix_premier is distinct from v.prix_premier or a.prix_dernier is distinct from v.prix_dernier
   order by 1, 2, 3;
  \echo '--- 6. (c) Lignes « à négocier » une fois ces lignes reliées de nouveau (plaques allumées), comparées à aujourd''hui'
  select case when a.ligne_id is null then 'apparaît' when v.ligne_id is null then 'disparaît' else 'change' end as ligne, coalesce(v.fournisseur, a.fournisseur) as fournisseur,
         coalesce(v.numero, a.numero) as facture, a.designation as fiche_avant, v.designation as fiche_apres,
         a.prix_reference as reference_avant, v.prix_reference as reference_apres, a.ecart_montant as ecart_avant, v.ecart_montant as ecart_apres
    from pg_temp.e243_prix_avant a
    full join pg_temp.e243_vue_prix v on v.ligne_id = a.ligne_id
   where a.ligne_id is null or v.ligne_id is null
      or (a.article_fournisseur_id, a.prix_reference, a.ecart_montant) is distinct from (v.article_fournisseur_id, v.prix_reference, v.ecart_montant)
   order by 2, 3, 1;
\endif
rollback;
