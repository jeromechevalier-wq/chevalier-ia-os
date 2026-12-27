-- 244 : ESSAI À BLANC du regroupement des fiches. Compte propriétaire. RIEN N'EST GARDÉ (une transaction annulée à la fin).
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -f outils/base/scripts/244-essai.sql                  (lecture : 243 et 244 doivent être installées)
--   psql ... -v copie=oui          (SUR UNE COPIE SEULEMENT) : installe 243/244 si besoin, regroupe les groupes prouvés, montre l'après, puis annule tout.
--   psql ... -v copie=oui -v plaques=<fournisseur>,<fournisseur>   (les fournisseurs à plaques envisagés, pour cette fois seulement)
\if :{?copie}
\else
  \set copie non
\endif
\if :{?plaques}
\else
  \set plaques ''
\endif
\pset footer off
begin;
select set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true),
       set_config('app.essai_copie', :'copie', true), set_config('app.essai_plaques', :'plaques', true);
select to_regprocedure('public.regroupement_groupes(uuid, text, text)') is null as a_installer, current_setting('app.essai_copie') = 'oui' as copie \gset
\if :a_installer
  \if :copie
    set local client_min_messages = warning;
    \ir ../migrations/243_reference_bon_ou_plaque.sql
    \ir ../migrations/244_regrouper_fiches_meme_article.sql
    select set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true);
  \else
    do $$ begin raise exception 'Essai 244 : 243 et 244 ne sont pas installées ici. Sur une COPIE, ajouter -v copie=oui.'; end $$;
  \endif
\endif
\if :copie
  select count(public.regler_fournisseur_a_plaques(p::uuid, true, 'migration')) as plaques_allumees_pour_l_essai
    from unnest(string_to_array(replace(current_setting('app.essai_plaques'), ' ', ''), ',')) p where p <> '';
\endif

create temp view e244_lignes as
  select l.id, l.facture_id, l.article_fournisseur_id as fiche, l.designation_normalisee, l.unite_normalisee, l.prix_unitaire_ht, l.montant_ht
    from public.lignes_facture l join public.factures_identite i on i.id = l.facture_id and i.espace_id = current_setting('app.espace_id');
create temp table e244_groupes on commit drop as select * from public.regroupement_groupes();

\echo '--- 1. Aujourd''hui : fiches, lignes reliées, somme HT'
select (select count(*) from public.articles_fournisseur a where a.espace_id = current_setting('app.espace_id')) as fiches,
       count(*) filter (where fiche is not null) as lignes_reliees, sum(montant_ht) filter (where fiche is not null) as somme_ht from e244_lignes;

\echo '--- 2. Les groupes, et les fiches en trop'
select sorte, count(*) filter (where role = 'gardee') as groupes, count(*) filter (where role = 'membre') as fiches_en_trop,
       count(*) filter (where role = 'gardee' and not exists (select 1 from e244_groupes m where m.role = 'membre' and m.sorte = g.sorte and m.fournisseur_id = g.fournisseur_id
                            and m.designation_normalisee = g.designation_normalisee and m.unite_normalisee is not distinct from g.unite_normalisee)) as fiches_seules
  from e244_groupes g group by sorte order by sorte desc;

\echo '--- 3. Le détail de chaque groupe (le prix n''entre jamais en compte)'
select g.sorte, f.nom as fournisseur, g.designation_normalisee as designation, g.unite_normalisee as unite, count(distinct g.fiche_id) as fiches,
       string_agg(distinct coalesce(a.reference, '(sans)'), ', ') as "références", count(l.id) as lignes, min(l.prix_unitaire_ht) as prix_min, max(l.prix_unitaire_ht) as prix_max,
       count(distinct l.facture_id) as factures
  from e244_groupes g
  join public.fournisseurs f on f.id = g.fournisseur_id
  join public.articles_fournisseur a on a.id = g.fiche_id
  left join e244_lignes l on l.fiche = g.fiche_id
 where g.role <> 'laissee'
 group by g.sorte, f.nom, g.designation_normalisee, g.unite_normalisee order by g.sorte desc, f.nom, g.designation_normalisee;
\echo '    Pour « ce groupe-là » : fournisseur, désignation et unité à donner'
select sorte, fournisseur_id, designation_normalisee, unite_normalisee from e244_groupes where role = 'gardee' and sorte = 'a_regarder' order by 2, 3;

\echo '--- 4. Fiches laissées de côté, par raison'
select g.raison, f.nom as fournisseur, a.reference, a.designation from e244_groupes g join public.articles_fournisseur a on a.id = g.fiche_id join public.fournisseurs f on f.id = g.fournisseur_id
 where g.role = 'laissee' order by 1, 2, 3;

\echo '--- 5. Lignes qui iraient sur une AUTRE désignation que celle de leur fiche'
select count(*) as lignes from e244_lignes l join public.articles_fournisseur a on a.id = l.fiche
 where exists (select 1 from e244_groupes g where g.fiche_id = l.fiche and g.role <> 'laissee')
   and (l.designation_normalisee is distinct from a.designation_normalisee or l.unite_normalisee is distinct from a.unite_normalisee);

\echo '--- 6. Groupes qui ne tiennent qu''à un numéro dans la désignation (comptés seulement, rien n''est proposé)'
select f.nom as fournisseur, count(*) as groupes, sum(x.n) as fiches from (
  select a.fournisseur_id, regexp_replace(a.designation_normalisee, '[0-9]{4,}', '#', 'g') as d, a.unite_normalisee, count(*) as n
    from public.articles_fournisseur a where a.espace_id = current_setting('app.espace_id') and a.designation_normalisee ~ '[0-9]{4,}'
   group by 1, 2, 3 having count(distinct a.designation_normalisee) > 1) x join public.fournisseurs f on f.id = x.fournisseur_id group by 1 order by 1;

\echo '--- 7. Noms courts qui contiennent un numéro de bon cité (jamais modifiés)'
select a.nom_court, f.nom as fournisseur from public.articles_fournisseur a join public.fournisseurs f on f.id = a.fournisseur_id
 where a.espace_id = current_setting('app.espace_id') and a.nom_court is not null
   and exists (select 1 from public.achats_bons_cites b where b.espace_id = a.espace_id and b.defait_le is null and strpos(public.normaliser_reference(a.nom_court), b.cle) > 0);

\echo '--- 8. Mémoires dont la clé change (rien n''est réécrit) : habitudes rangées sous un code qu''un groupe écarte'
select to_regclass('public.carnet_categories') is not null as a_categories, to_regclass('public.carnet_pas_de_bl') is not null as a_pas_de_bl \gset
\if :a_categories
  select count(*) as habitudes_de_categorie from public.carnet_categories n
   where n.espace_id = current_setting('app.espace_id') and n.archive_le is null and n.cle like 'c:%'
     and exists (select 1 from e244_groupes g join public.articles_fournisseur a on a.id = g.fiche_id
                  where g.role <> 'laissee' and a.fournisseur_id = n.fournisseur_id and n.cle = 'c:' || public.norme_nom_chantier(a.reference));
\endif
\if :a_pas_de_bl
  select count(*) as habitudes_aucun_bl from public.carnet_pas_de_bl n
   where n.espace_id = current_setting('app.espace_id') and n.archive_le is null and n.cle like 'c:%'
     and exists (select 1 from e244_groupes g join public.articles_fournisseur a on a.id = g.fiche_id
                  where g.role <> 'laissee' and a.fournisseur_id = n.fournisseur_id and n.cle = 'c:' || public.norme_nom_chantier(a.reference));
\endif

\if :copie
  \echo '--- 9. APRÈS le regroupement des groupes prouvés (COPIE ; annulé à la fin)'
  create temp table e244_avant on commit drop as select id, fiche, montant_ht from e244_lignes;
  create temp table e244_hausses on commit drop as
    select e.article_fournisseur_id as fiche, e.prix_premier, e.prix_dernier, e.variation_pct, e.en_hausse from public.v_hausses_etat e
      join public.articles_fournisseur a on a.id = e.article_fournisseur_id and a.espace_id = current_setting('app.espace_id');
  select public.regrouper_fiches_prouvees('migration') as regroupement;
  select (select count(*) from e244_lignes where fiche is not null) as lignes_reliees,
         (select sum(montant_ht) from e244_lignes where fiche is not null) as somme_ht,
         (select count(distinct fiche) from e244_lignes where fiche is not null) as fiches_avec_lignes,
         (select count(*) from e244_lignes l join e244_avant a on a.id = l.id join public.articles_fournisseur f on f.id = l.fiche
           where l.fiche is distinct from a.fiche and (l.designation_normalisee is distinct from f.designation_normalisee or l.unite_normalisee is distinct from f.unite_normalisee))
           as "lignes sur une autre désignation (doit être 0)";
  \echo '--- 10. Les hausses qui apparaissent, disparaissent ou changent (30 % ou plus : deviendraient « Écart de prix à vérifier »)'
  with apres as (
    select e.article_fournisseur_id as fiche, e.prix_premier, e.prix_dernier, e.variation_pct, e.en_hausse from public.v_hausses_etat e
      join public.articles_fournisseur a on a.id = e.article_fournisseur_id and a.espace_id = current_setting('app.espace_id'))
  select case when not coalesce(a.en_hausse, false) then 'apparaît' when not coalesce(b.en_hausse, false) then 'disparaît' else 'change' end as hausse,
         f.nom as fournisseur, x.designation, a.prix_premier as avant_1, a.prix_dernier as avant_2, b.prix_premier as apres_1, b.prix_dernier as apres_2, b.variation_pct,
         case when b.en_hausse and abs(b.variation_pct) >= 30 then 'Écart de prix à vérifier' else '' end as "30 % ou plus"
    from e244_hausses a full join apres b on b.fiche = a.fiche
    join public.articles_fournisseur x on x.id = coalesce(a.fiche, b.fiche) join public.fournisseurs f on f.id = x.fournisseur_id
   where (coalesce(a.en_hausse, false) or coalesce(b.en_hausse, false))
     and (a.en_hausse, a.prix_premier, a.prix_dernier) is distinct from (b.en_hausse, b.prix_premier, b.prix_dernier)
   order by 1, 2, 3;
\endif
rollback;
\pset footer on
