-- 158-comptage : l'ESSAI avant l'installation de 158, et les COMPTAGES avant / après. LECTURE SEULE (transaction en lecture seule, annulée). Le même fichier marche avant et après.
-- À jouer par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE (la sécurité par ligne est forcée : sans espace, tout compterait zéro). Dans psql :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/158-comptage.sql
-- Aucun nom, aucune écriture, aucun montant ne sort : seulement des nombres.
--
-- À LIRE :
--   « identiques » : ces nombres ne bougent pas, juste avant et juste après.
--   « essai » AVANT l'installation : ce que 158 va faire. À MONTRER À JÉRÔME : les écritures non reliables, les bons qui perdent leur proposition, les factures sans fournisseur.
--   « bons proposés par source » : « ecriture » baisse du nombre de « bons qui perdraient » ; « nom » reste identique, SAUF s'il y a des « bons qui gagneraient le nom exact » (une écriture
--   d'un autre fournisseur les rendait ambigus ou fermés) : il monte alors exactement de ce nombre. APRÈS l'installation, ces deux nombres de l'essai valent 0.
do $$ begin
  if public.espace_courant() is null then
    raise exception '158-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
  if to_regclass('public.noms_chantiers_lus') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null then
    raise exception '158-comptage demande les migrations 136 et 104';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace, current_database() as base,
       to_regclass('public.v_noms_chantiers_lus_fournisseurs') is not null as migration_158_installee;

select 'identiques : écritures en vigueur' as quoi, count(*) as nombre from public.noms_chantiers_lus where archive_le is null
union all select 'identiques : écritures archivées', count(*) from public.noms_chantiers_lus where archive_le is not null
union all select 'identiques : affectations', count(*) from public.affectations_achats
union all select 'identiques : bons qui portent un chantier lu', count(*) from public.v_chantiers_lus_bons
order by 1;

select 'bons proposés par source' as quoi, coalesce(source, '(rien : ' || raison || ')') as source, count(*) as nombre from public.v_chantiers_lus_bons group by 1, 2 order by 2;

-- Le fournisseur de chaque écriture : celui de la colonne s'il existe déjà (to_jsonb : la requête marche avant 158), sinon celui que 158 retrouverait (même règle que son point 6).
with ecritures as materialized (
  select n.id, n.cle, n.archive_le, (to_jsonb(n) ->> 'fournisseur_id')::uuid as pose,
         (select case when count(*) = count(x.f) and count(distinct x.f) = 1 then min(x.f::text)::uuid end
            from (select public.fournisseur_facture_ia(a.facture_id) as f from public.affectations_achats a
                   where a.espace_id = n.espace_id and a.cree_le = n.cree_le and a.cree_par = n.cree_par and a.chantier_id = n.chantier_id
                     and a.question = 'ou' and a.niveau = 'bon' and a.reponse = 'chantier' and a.origine = 'personne' and a.bon_numero is not null) x) as retrouve
    from public.noms_chantiers_lus n
), bons as materialized (
  select v.facture_id, v.source, v.raison, public.norme_nom_chantier(v.chantier_lu) as cle from public.v_chantiers_lus_bons v
), fournisseurs_factures as materialized (
  select x.facture_id, public.fournisseur_facture_ia(x.facture_id) as fournisseur_id from (select distinct b.facture_id from bons b) x
), lus as (
  select b.*, f.fournisseur_id,
         exists (select 1 from ecritures e where e.archive_le is null and e.cle = b.cle and coalesce(e.pose, e.retrouve) = f.fournisseur_id) as ecriture_du_fournisseur
    from bons b join fournisseurs_factures f on f.facture_id = b.facture_id
)
select 'essai : écritures en vigueur déjà reliées à un fournisseur' as quoi, count(*) as nombre from ecritures where archive_le is null and pose is not null
union all select 'essai : écritures en vigueur reliables', count(*) from ecritures where archive_le is null and pose is null and retrouve is not null
union all select 'essai : écritures en vigueur NON reliables', count(*) from ecritures where archive_le is null and pose is null and retrouve is null
union all select 'essai : écritures archivées déjà reliées', count(*) from ecritures where archive_le is not null and pose is not null
union all select 'essai : écritures archivées reliables', count(*) from ecritures where archive_le is not null and pose is null and retrouve is not null
union all select 'essai : écritures archivées NON reliables', count(*) from ecritures where archive_le is not null and pose is null and retrouve is null
union all select 'essai : bons qui perdraient leur proposition', count(*) from lus where source = 'ecriture' and not ecriture_du_fournisseur
union all select 'essai : bons qui gagneraient le nom exact', count(*) from lus
           where raison in ('ambigu', 'ferme') and not ecriture_du_fournisseur
             and (select count(*) = 1 and bool_and(ch.statut::text in ('en_preparation', 'en_cours')) from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = lus.cle)
union all select 'essai : factures sans fournisseur trouvé qui portent un chantier lu (hors dépôt)', count(distinct facture_id) from lus where fournisseur_id is null and raison is distinct from 'depot'
order by 1;
rollback;
