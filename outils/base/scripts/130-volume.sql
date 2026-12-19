-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
-- 130-volume.sql : la MESURE de la table des passages du rattrapage des repères (pas une migration). LECTURE SEULE, UN PASSAGE PAR ESPACE qui a le module Achats, APRÈS 130 et après un essai ou une suite :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/130-volume.sql
-- La sécurité par ligne est forcée : sans espace posé, la table paraît vide. Il rend des NOMBRES seulement : passages par état, par genre, appels payants, coût noté, identifiants de repères gardés,
-- taille de la table et de son journal (le journal recopie aussi `reperes_ids` à chaque modification : c'est ce que cette mesure cherche à connaître). Aucun montant de facture, aucun nom, aucune référence. Rien n'est écrit.
\set ON_ERROR_STOP on
begin transaction read only;
\if :{?porte}
set local role porte;
\endif
\if :{?espace}
select set_config('app.espace_id', :'espace', true) as espace_pose;
\endif
select set_config('app.par_ou', 'ecran', true) as par_ou_pose;
do $$
begin
  if public.espace_courant() is null then
    raise exception '130-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
end $$;
select (count(*))::integer as passages,
       (count(distinct lot))::integer as lots,
       (count(*) filter (where issue = 'annule'))::integer as annules,
       (count(*) filter (where issue in ('prevu', 'en_cours', 'erreur', 'plafond')))::integer as non_finals,
       (count(*) filter (where appel_ia))::integer as appels_payants,
       coalesce(sum(cout_eur), 0)::numeric(14,8) as cout_note_eur,
       coalesce(sum(cardinality(reperes_ids)), 0)::integer as identifiants_de_reperes_gardes,
       coalesce(max(cardinality(reperes_ids)), 0)::integer as plus_gros_passage,
       pg_total_relation_size('public.factures_reperes_passages') as octets_toute_la_table_tous_espaces
  from public.factures_reperes_passages;
select genre, count(*)::integer as passages from public.factures_reperes_passages group by genre order by genre;
select issue, count(*)::integer as passages from public.factures_reperes_passages group by issue order by issue;
select (select count(*) from public.journal_modifications where table_nom = 'factures_reperes_passages')::integer as lignes_de_journal,
       (select coalesce(sum(pg_column_size(apres)), 0) from public.journal_modifications where table_nom = 'factures_reperes_passages')::bigint as octets_du_journal_pour_les_passages;
rollback;
