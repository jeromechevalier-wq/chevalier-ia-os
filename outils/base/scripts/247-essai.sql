-- 247 : ESSAI À BLANC d'une règle de fiche. Compte propriétaire. RIEN N'EST GARDÉ (une transaction annulée à la fin).
--   Règle déjà posée :  psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v regle=<identifiant> -f outils/base/scripts/247-essai.sql
--   Règle à essayer (SUR UNE COPIE SEULEMENT, installe 243/244/247 au besoin) :
--     psql ... -v copie=oui -v fournisseur=<id> -v contient='<morceau>' -v sauf='<a>,<b>' -v unites='<u1>,<u2>,' -v fiche='<désignation>' -v unite_fiche='<unité>' -f …
--     (dans « unites », une entrée vide veut dire « sans unité » : « t, » = tonne ou sans unité)
-- « Avant » est toujours pris SANS la règle (elle est retirée dans la transaction, puis reposée), « après » avec la règle posée et l'existant regroupé.
\if :{?copie}
\else
  \set copie non
\endif
\if :{?regle}
\else
  \set regle ''
\endif
\if :{?fournisseur}
\else
  \set fournisseur ''
\endif
\if :{?contient}
\else
  \set contient ''
\endif
\if :{?sauf}
\else
  \set sauf ''
\endif
\if :{?unites}
\else
  \set unites ''
\endif
\if :{?fiche}
\else
  \set fiche ''
\endif
\if :{?unite_fiche}
\else
  \set unite_fiche ''
\endif
\pset footer off
begin;
select set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true);
select to_regprocedure('public.regrouper_par_regle(uuid, text)') is null as a_installer, :'copie' = 'oui' as copie, :'regle' <> '' as posee \gset
\if :a_installer
  \if :copie
    set local client_min_messages = warning;
    select to_regclass('public.achats_bons_cites') is null as sans_243, to_regclass('public.achats_regroupements_fiches') is null as sans_244 \gset
    \if :sans_243
      \ir ../migrations/243_reference_bon_ou_plaque.sql
    \endif
    \if :sans_244
      \ir ../migrations/244_regrouper_fiches_meme_article.sql
    \endif
    \ir ../migrations/247_regle_fiche_fournisseur.sql
    select set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true);
  \else
    do $$ begin raise exception 'Essai 247 : 247 n''est pas installée ici. Sur une COPIE, ajouter -v copie=oui.'; end $$;
  \endif
\endif

-- La règle essayée.
create temp table e247_regle (fournisseur_id uuid, contient text, sauf text[], unites text[], designation_fiche text, unite_fiche text) on commit drop;
\if :posee
  insert into e247_regle select g.fournisseur_id, g.contient, g.sauf, g.unites, g.designation_fiche, g.unite_fiche
    from public.achats_regles_fiche g where g.id = nullif(:'regle', '')::uuid and g.espace_id = current_setting('app.espace_id') and g.archive_le is null;
  select count(public.retirer_regle_fiche(nullif(:'regle', '')::uuid, 'migration')) as regle_retiree_pour_la_photo_d_avant;
\else
  \if :copie
    insert into e247_regle values (nullif(:'fournisseur', '')::uuid, :'contient', coalesce(string_to_array(nullif(:'sauf', ''), ','), '{}'),
      string_to_array(:'unites', ','), :'fiche', :'unite_fiche');
  \else
    do $$ begin raise exception 'Essai 247 : donner -v regle=<identifiant>, ou les paramètres d''une règle avec -v copie=oui'; end $$;
  \endif
\endif
do $$ begin if not exists (select 1 from e247_regle where fournisseur_id is not null) then raise exception 'Essai 247 : règle introuvable (ou retirée), ou fournisseur non donné'; end if; end $$;

create temp view e247_fiches as
  select a.* from public.articles_fournisseur a where a.espace_id = current_setting('app.espace_id') and a.fournisseur_id = (select r.fournisseur_id from e247_regle r);
create temp view e247_lignes as
  select l.id, l.facture_id, l.article_fournisseur_id as fiche, l.designation, l.designation_normalisee, l.unite_normalisee, l.quantite, l.montant_ht, i.type_document
    from public.lignes_facture l join public.v_td_factures i on i.facture_id = l.facture_id
   where l.article_fournisseur_id in (select f.id from e247_fiches f);
-- Tout ce que les écrans de prix montrent pour ce fournisseur, ligne à ligne.
create temp view e247_prix as
  select 'v_hausses_a_traiter' as vue, to_jsonb(v) as x from public.v_hausses_a_traiter v where v.article_fournisseur_id in (select f.id from e247_fiches f)
  union all select 'v_hausses_cartes', to_jsonb(v) from public.v_hausses_cartes v where v.article_fournisseur_id in (select f.id from e247_fiches f)
  union all select 'v_lignes_prix_reference', to_jsonb(v) from public.v_lignes_prix_reference v where v.article_fournisseur_id in (select f.id from e247_fiches f)
  union all select 'v_avoirs_envisageables', to_jsonb(v) from public.v_avoirs_envisageables v where v.article_fournisseur_id in (select f.id from e247_fiches f);

create temp table e247_avant_lignes on commit drop as select * from e247_lignes;
create temp table e247_avant_listees on commit drop as
  select f.id from e247_fiches f where f.id not in (select v.article_fournisseur_id from public.v_articles_rejetes_seulement v);
create temp table e247_avant_prix on commit drop as select * from e247_prix;

create temp table e247_posee on commit drop as
  select public.poser_regle_fiche(r.fournisseur_id, r.contient, r.sauf, r.unites, r.designation_fiche, r.unite_fiche, 'migration') as id from e247_regle r;
create temp table e247_resultat on commit drop as select public.regrouper_par_regle((select p.id from e247_posee p), 'migration') as r;

\echo '--- 1. Lignes reliées et somme HT du fournisseur, avant / après (doivent être identiques au centime)'
select 'avant' as quand, count(*) as lignes, coalesce(sum(montant_ht), 0) as somme_ht from e247_avant_lignes
union all select 'après', count(*), coalesce(sum(montant_ht), 0) from e247_lignes;

\echo '--- 2. Fiches listées, avant / après'
select (select count(*) from e247_avant_listees) as avant,
       (select count(*) from e247_fiches f where f.id not in (select v.article_fournisseur_id from public.v_articles_rejetes_seulement v)) as apres;

\echo '--- 3. Résultat du regroupement, et lignes laissées avec leur raison'
select r ->> 'lignes_deplacees' as lignes_deplacees, r ->> 'raison' as raison from e247_resultat;
select x ->> 'raison' as raison, l.designation, count(*) as lignes
  from e247_resultat, jsonb_array_elements(r -> 'laissees') x left join e247_lignes l on l.id = (x ->> 'ligne')::uuid group by 1, 2 order by 1, 2;

\echo '--- 4. Lignes déplacées'
select a.designation as fiche_d_origine, count(*) as lignes from e247_avant_lignes v join e247_lignes l on l.id = v.id and l.fiche is distinct from v.fiche
  join public.articles_fournisseur a on a.id = v.fiche group by 1 order by 1;

\echo '--- 5. Fiches qui ne sont plus listées (à vérifier : un article interne rangé dessus ?)'
select f.reference, f.designation, f.unite, exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = f.id) as rangee_dans_un_article_interne
  from e247_fiches f join e247_avant_listees v on v.id = f.id
 where f.id in (select x.article_fournisseur_id from public.v_articles_rejetes_seulement x) order by 2;

\echo '--- 6. Libellés qui contiennent le morceau mais restent hors règle (unité ou « sauf »)'
select l.unite_normalisee as unite, l.designation, count(*) as lignes
  from e247_lignes l, e247_regle r
 where strpos(l.designation_normalisee, public.normaliser_texte(r.contient)) > 0
   and not exists (select 1 from public.regle_fiche_pour(r.fournisseur_id, l.designation_normalisee, l.unite_normalisee))
 group by 1, 2 order by 1, 2;

\echo '--- 7. Lignes de FACTURE sans unité, quantité > 0, prises par la règle (un montant en bloc compterait comme un prix à l''unité)'
select l.designation, l.quantite, l.montant_ht
  from e247_lignes l, e247_regle r
 where l.type_document = 'facture' and l.unite_normalisee = '' and l.quantite > 0
   and exists (select 1 from public.regle_fiche_pour(r.fournisseur_id, l.designation_normalisee, l.unite_normalisee))
 order by l.montant_ht desc;

\echo '--- 8. Hausses, lignes à négocier et avoirs qui APPARAISSENT ou DISPARAISSENT'
create temp table e247_apres_prix on commit drop as select * from e247_prix;
select 'disparaît' as quoi, vue, x from (select vue, x from e247_avant_prix except all select vue, x from e247_apres_prix) d
union all select 'apparaît', vue, x from (select vue, x from e247_apres_prix except all select vue, x from e247_avant_prix) a
order by 2, 1;
rollback;
\pset footer on
