-- 73 : CODES FOURRE-TOUT dans la colonne référence (migration 073). Données INVENTÉES.
--   F1 un caractère ou deux chiffres : groupé par désignation ; F2 référence de 3 chiffres ou de 2 lettres : toujours groupée même si la désignation change ;
--   F3 reprise de l'existant : l'ancien article garde son identifiant (rapprochement, décision), les autres lignes changent d'article, journal, rien d'effacé ;
--   F4 code de lettres écarté à la main ; F5 l'article d'une ligne pas encore reliée (vues) ; F6 rejeu sans effet ; F7 droits.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
select set_config('app.par_ou', 'ecran', false);

-- L'état d'AVANT 073 : l'ancienne règle de regroupement (005), pour fabriquer des articles mélangés.
\ir ../migrations/005_fonctions_metier.sql

create temp table t73 (cle text primary key, id uuid);
do $$
declare p record; v_qui text := 'alice-marqf@exemple.test'; v_f uuid; v_ref uuid; v_siren text := pg_temp.siren('7307301'); i int := 0; v jsonb;
begin
  perform pg_temp.entrer('espace-f73', v_qui);
  select * into p from pg_temp.peupler('espace-f73', 'MARQF', '7307301');
  insert into t73 values ('four', p.fournisseur_id), ('agence', p.agence_id), ('chantier', p.chantier_id);
  -- Trois factures acceptées : même code « 9 », « GO » et vraies références, désignations différentes.
  foreach v in array array[
      '[{"reference_fournisseur":"9","designation":"Gants","quantite":1,"unite":"u","montant_ht":3},{"reference_fournisseur":"GO","designation":"Colle","quantite":1,"unite":"u","montant_ht":5},{"reference_fournisseur":"100","designation":"Location 01/10 chantier A","quantite":1,"unite":"u","montant_ht":10}]'::jsonb,
      '[{"reference_fournisseur":"9","designation":"Seau","quantite":1,"unite":"u","montant_ht":20},{"reference_fournisseur":"GO","designation":"Vis","quantite":1,"unite":"u","montant_ht":7},{"reference_fournisseur":"100","designation":"Location 05/10 chantier B","quantite":1,"unite":"u","montant_ht":10}]'::jsonb,
      '[{"reference_fournisseur":"9","designation":"Gants","quantite":1,"unite":"u","montant_ht":4},{"designation":"Pinceau","quantite":1,"unite":"u","montant_ht":2}]'::jsonb,
      '[{"reference_fournisseur":"7","designation":"Pinceau","quantite":1,"unite":"u","montant_ht":2},{"reference_fournisseur":"9","designation":"Truelle","quantite":1,"unite":"u","montant_ht":9}]'::jsonb,
      '[{"reference_fournisseur":"9","designation":"Truelle","quantite":1,"unite":"u","montant_ht":12}]'::jsonb] loop
    i := i + 1;
    perform pg_temp.robot(v_qui);
    insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur MARQF', 'G-' || i, date '2026-11-02' + i, 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren)))
    returning id into v_f;
    perform public.remplacer_lignes_facture(v_f, v, 'n8n');
    reset role;
    perform pg_temp.entrer('espace-f73', v_qui);
    perform public.decider_facture(v_f, 'accepter', p.agence_id, p.chantier_id, null, null, v_qui, null);
    if i = 4 then   -- prix accepté 9 € sur l'article mélangé : la facture suivante (12 €) le dépasse
      perform public.decider_hausse(h.article_fournisseur_id, 'acceptee', h.date_dernier, h.prix_dernier, v_qui)
         from public.v_hausses_etat h join public.articles_fournisseur a on a.id = h.article_fournisseur_id where a.reference = '9';
    end if;
  end loop;
  insert into t73 select 'neuf', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '9';
  insert into t73 select 'go', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = 'GO';
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = (select id from t73 where cle = 'neuf')), 5, 'avant : les lignes « 9 » sont mélangées');
  -- « À négocier » parti de la ligne Truelle : cette ligne-là ne bougera pas.
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where designation = 'Truelle' and montant_ht = 12), 12, v_qui);
  v_ref := public.creer_article_reference('Gants de référence', 'u', v_qui);
  perform public.valider_rapprochement((select id from t73 where cle = 'neuf'), v_ref, 1, v_qui);
end $$;

\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');

do $$
declare v_neuf uuid := (select id from t73 where cle = 'neuf'); v_four uuid := (select id from t73 where cle = 'four'); v_go uuid := (select id from t73 where cle = 'go');
begin
  perform pg_temp.egal((select coalesce(reference, '-') || '|' || code_fourre_tout || '|' || designation from public.articles_fournisseur where id = v_neuf), '-|9|Gants', 'F3 l''ancien article reste, sans référence');
  perform pg_temp.egal((select string_agg(designation, ',' order by designation) from public.lignes_facture where article_fournisseur_id = v_neuf), 'Gants,Gants,Truelle', 'F3 ses lignes, plus celle du « à négocier »');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = v_neuf and archive_le is null), 1, 'F3 le « à négocier » reste');
  perform pg_temp.egal((select count(distinct article_fournisseur_id)::int from public.lignes_facture where designation = 'Pinceau'), 1, 'F3 jumeau sans référence : les lignes le rejoignent');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id
                         where l.designation = 'Seau' and a.designation = 'Seau' and a.reference is null), 1, 'F3 le seau a son article');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_neuf), 1, 'F3 le rapprochement reste');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles where article_fournisseur_id = v_neuf and archive_le is not null), 2, 'F3 l''ancien lien est archivé');
  perform pg_temp.egal((select jsonb_array_length(apres -> 'lignes_deplacees') from public.journal_modifications where enregistrement_id = v_neuf and apres ->> 'motif' = 'code fourre-tout ecarte'), 2, 'F3 journal');
  -- F2
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.reference = '100'), 2, 'F2 3 chiffres : reste groupée');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = v_go), 2, 'F2 2 lettres : rien d''automatique');
  perform pg_temp.egal(public.reference_utile(v_four, '9'), null::text, 'F1 un caractère');
  perform pg_temp.egal(public.reference_utile(v_four, '12'), null::text, 'F1 deux chiffres');
  perform pg_temp.egal(public.reference_utile(v_four, 'A-1'), 'A1', 'F2 une lettre et un chiffre');
  -- F4
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'go', 'migration'), 1, 'F4 une ligne déplacée');
  perform pg_temp.egal(public.reference_utile(v_four, 'GO'), null::text, 'F4 écarté pour ce fournisseur');
  perform pg_temp.egal(public.reference_utile(gen_random_uuid(), 'GO'), 'GO', 'F4 pas pour un autre');
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'GO', 'migration'), 0, 'F6 deux fois : rien');
  perform pg_temp.egal(public.article_pour_ligne(v_four, 'GO', 'Colle', 'u', public.normaliser_texte('Colle'), public.normaliser_unite('u'), 'migration', null), v_go, 'F4 la colle suivante retrouve son article');
  -- F5
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_lignes_prix_reference'::regclass), 'reference_utile(') > 0, true, 'F5 prix de référence');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_avoirs_envisageables'::regclass), 'reference_utile(') > 0, true, 'F5 avoirs');
end $$;

create temp table n73 as select (select count(*) from public.journal_modifications) as j, (select count(*) from public.lignes_facture_articles) as l;
\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
select pg_temp.egal((select count(*) from public.lignes_facture_articles), (select l from n73), 'F6 rejeu : aucun lien de plus');
select pg_temp.egal((select count(*) from public.journal_modifications where apres ->> 'motif' = 'code fourre-tout ecarte'), 3::bigint, 'F6 rejeu : rien de plus au journal');
select pg_temp.egal(has_function_privilege('porte', 'public.ecarter_code_fourre_tout(uuid, text, text)', 'execute'), false, 'F7 réservée au propriétaire');
set role porte;
select pg_temp.egal((select count(*) from public.v_lignes_prix_reference where facture_id = gen_random_uuid()), 0::bigint, 'F7 la porte lit la vue');
select pg_temp.egal((select count(*) from public.v_avoirs_envisageables where decision_id = gen_random_uuid()), 0::bigint, 'F7 la porte lit les avoirs');
reset role;
