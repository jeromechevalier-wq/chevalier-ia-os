-- 73 : CODES FOURRE-TOUT dans la colonne référence (migration 073). Données INVENTÉES.
--   F1 un ou deux chiffres : groupé par désignation ; F2 lettres (même une seule) et 3 chiffres : toujours groupées même si la désignation change ;
--   F3 reprise : seulement avec 3 désignations ; l'ancien article garde son identifiant, les lignes contestées, « à négocier » ou refusées restent ;
--   F4 code de lettres écarté à la main ; F5 l'article d'une ligne pas encore reliée (vues) ; F6 rejeu sans effet ; F7 droits.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
select set_config('app.par_ou', 'ecran', false);

-- L'état d'AVANT 073 : l'ancienne règle de regroupement (005), pour fabriquer des articles mélangés.
\ir ../migrations/005_fonctions_metier.sql
do $$
declare v text;
begin
  foreach v in array array['v_lignes_prix_reference', 'v_avoirs_envisageables'] loop
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v,
      replace(pg_get_viewdef(('public.' || v)::regclass), 'reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee)', 'normaliser_reference(l.reference_fournisseur)'));
  end loop;
end $$;

create temp table t73 (cle text primary key, id uuid);
grant select, insert on t73 to public;

-- Une facture inventée : « accepter », « refuser » (lignes reliées avant) ou « a_valider ».
create or replace function pg_temp.facture73(p_numero text, p_jour int, p_decision text, p_lignes jsonb) returns uuid language plpgsql as $f$
declare v_f uuid; v_qui text := 'alice-marqf@exemple.test';
begin
  perform pg_temp.robot(v_qui);
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQF', p_numero, date '2026-11-02' + p_jour, 100, 20, 120,
          jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren('7307301'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  reset role;
  perform pg_temp.entrer('espace-f73', v_qui);
  if p_decision = 'accepter' then
    perform public.decider_facture(v_f, 'accepter', (select id from t73 where cle = 'agence'), (select id from t73 where cle = 'chantier'), null, null, v_qui, null);
  elsif p_decision = 'refuser' then
    perform public.lier_ligne_article(l.id, (select id from public.articles_fournisseur where reference = '9')) from public.lignes_facture l where l.facture_id = v_f;
    perform public.decider_facture(v_f, 'refuser', null, null, 'refus du test', null, v_qui, null);
  end if;
  return v_f;
end $f$;
create or replace function pg_temp.l(p_ref text, p_des text, p_ht numeric) returns jsonb language sql as
$f$ select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', 1, 'unite', 'u', 'montant_ht', p_ht) $f$;
create or replace function pg_temp.art(p_ligne_designation text, p_ht numeric) returns uuid language sql as
$f$ select article_fournisseur_id from public.lignes_facture where designation = p_ligne_designation and montant_ht = p_ht limit 1 $f$;

do $$
declare p record; v_qui text := 'alice-marqf@exemple.test'; v_ref uuid; v_f uuid; h record;
begin
  perform pg_temp.entrer('espace-f73', v_qui);
  select * into p from pg_temp.peupler('espace-f73', 'MARQF', '7307301');
  insert into t73 values ('four', p.fournisseur_id), ('agence', p.agence_id), ('chantier', p.chantier_id);
  perform pg_temp.facture73('G-1', 1, 'accepter', jsonb_build_array(pg_temp.l('9','Gants',3), pg_temp.l('GO','Colle',5), pg_temp.l('100','Location 01/10',10),
    pg_temp.l('B','BL 11 du 01/10 Sable',30), pg_temp.l('8','Clou',1), pg_temp.l('55','Chaux',6)));
  perform pg_temp.facture73('G-2', 2, 'accepter', jsonb_build_array(pg_temp.l('9','Seau',20), pg_temp.l('GO','Vis',7), pg_temp.l('100','Location 05/10',10),
    pg_temp.l('B','BL 12 du 05/10 Sable',30), pg_temp.l('8','Lime',2), pg_temp.l('55','Chaux',6)));
  perform pg_temp.facture73('G-3', 3, 'accepter', jsonb_build_array(pg_temp.l('9','Gants',4), pg_temp.l(null,'Pinceau',2), pg_temp.l('B','BL 13 du 09/10 Sable',30), pg_temp.l('8','Scie',3)));
  perform pg_temp.facture73('G-4', 4, 'accepter', jsonb_build_array(pg_temp.l('7','Pinceau',2), pg_temp.l('7','Rouleau',2), pg_temp.l('7','Bac',2),
    pg_temp.l('9','Truelle',9), pg_temp.l('8','Scie',3)));
  v_ref := public.creer_article_reference('Gants de référence', 'u', v_qui);
  perform public.valider_rapprochement((select id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '9'), v_ref, 1, v_qui);
  -- Prix acceptés sur les deux articles mélangés : la facture suivante les dépasse.
  for h in select e.article_fournisseur_id, e.date_dernier, e.prix_dernier from public.v_hausses_etat e
             join public.articles_fournisseur a on a.id = e.article_fournisseur_id where a.reference in ('9', '8') loop
    perform public.decider_hausse(h.article_fournisseur_id, 'acceptee', h.date_dernier, h.prix_dernier, v_qui);
  end loop;
  perform pg_temp.facture73('G-5', 5, 'accepter', jsonb_build_array(pg_temp.l('9','Truelle',12), pg_temp.l('8','Scie',14)));
  perform pg_temp.facture73('G-6', 6, 'refuser', jsonb_build_array(pg_temp.l('9','Balai',8)));
  insert into t73 select 'neuf', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '9';
  insert into t73 select 'huit', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '8';
  insert into t73 select 'go', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = 'GO';
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where designation = 'Truelle' and montant_ht = 12), 12, v_qui);
  -- Sur « 8 » : un prix NÉGOCIÉ (3 €), puis une facture au-dessus, contestée et acceptée.
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where designation = 'Scie' and montant_ht = 14), 14, v_qui);
  perform public.noter_resultat_decision((select id from public.decisions_hausses where article_fournisseur_id = (select id from t73 where cle = 'huit') and archive_le is null),
                                         'obtenu', 3, date '2027-06-30', null, v_qui);
  v_f := pg_temp.facture73('G-7', 7, 'a_valider', jsonb_build_array(pg_temp.l('8','Scie',15)));
  perform public.contester_prix_ligne((select id from public.lignes_facture where facture_id = v_f), 15, v_qui);
  perform public.decider_facture(v_f, 'accepter', p.agence_id, p.chantier_id, null, null, v_qui, null);
end $$;

\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');

do $$
declare v_neuf uuid := (select id from t73 where cle = 'neuf'); v_huit uuid := (select id from t73 where cle = 'huit');
  v_four uuid := (select id from t73 where cle = 'four'); v_go uuid := (select id from t73 where cle = 'go');
begin
  perform pg_temp.egal((select coalesce(reference, '-') || '|' || code_fourre_tout || '|' || designation from public.articles_fournisseur where id = v_neuf), '-|9|Gants', 'F3 l''ancien article reste, sans référence');
  perform pg_temp.egal((select string_agg(designation, ',' order by designation) from public.lignes_facture where article_fournisseur_id = v_neuf), 'Balai,Gants,Gants,Truelle',
    'F3 ses lignes, plus la refusée et celle du « à négocier »');
  perform pg_temp.egal((select string_agg(designation || ' ' || montant_ht, ',' order by designation, montant_ht) from public.lignes_facture where article_fournisseur_id = v_huit), 'Clou 1,Scie 14,Scie 15',
    'F3 la ligne contestée reste');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = v_neuf and archive_le is null), 1, 'F3 le « à négocier » reste');
  perform pg_temp.egal((select count(*)::int from public.contestations where article_fournisseur_id = v_huit), 1, 'F3 la contestation reste');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_neuf), 1, 'F3 le rapprochement reste');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles where article_fournisseur_id = v_neuf and archive_le is not null), 2, 'F3 les anciens liens sont archivés');
  perform pg_temp.egal((select jsonb_array_length(apres -> 'lignes_deplacees') from public.journal_modifications where enregistrement_id = v_neuf and apres ->> 'motif' = 'code fourre-tout ecarte'), 2, 'F3 journal');
  perform pg_temp.egal((select count(distinct article_fournisseur_id)::int from public.lignes_facture where designation = 'Pinceau'), 1, 'F3 jumeau sans référence : les lignes le rejoignent');
  perform pg_temp.egal((select reference || '|' || coalesce(code_fourre_tout, '-') from public.articles_fournisseur where fournisseur_id = v_four and designation = 'Chaux'), '55|-',
    'F3 une seule désignation : la référence reste');
  -- F2
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.reference = '100'), 2, 'F2 3 chiffres');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.reference = 'B'), 3, 'F2 une lettre, n° de BL : un seul article');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = v_go), 2, 'F2 2 lettres : rien d''automatique');
  -- F4
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'go', 'migration'), 1, 'F4 une ligne déplacée');
  perform pg_temp.egal(public.reference_utile(v_four, 'GO', 'colle'), null::text, 'F4 écarté pour ce fournisseur');
  perform pg_temp.egal(public.reference_utile(gen_random_uuid(), 'GO', 'colle'), 'GO', 'F4 pas pour un autre');
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'GO', 'migration'), 0, 'F6 deux fois : rien');
  -- Un code sans rien à déplacer : écarté, sans ligne de journal.
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, '55', 'migration'), 0, 'F4 rien à déplacer');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres ->> 'code' = '55'), 0, 'F4 pas de ligne de journal');
  perform set_config('app.espace_id', '', false);
  perform pg_temp.doit_echouer(format('select public.ecarter_code_fourre_tout(%L, %L, %L)', v_four, 'B', 'migration'), 'espace_obligatoire');
  perform set_config('app.espace_id', 'espace-f73', false);
end $$;

-- F1 + F2 : les factures acceptées APRÈS 073.
do $$
declare v_neuf uuid := (select id from t73 where cle = 'neuf'); v_seau uuid;
begin
  v_seau := pg_temp.art('Seau', 20);
  perform pg_temp.facture73('H-1', 8, 'accepter', jsonb_build_array(pg_temp.l('9','Seau',21), pg_temp.l('9','Pioche',15), pg_temp.l('9','Gants',5),
    pg_temp.l('B','BL 14 du 12/10 Sable',31), pg_temp.l('12','Plâtre',4)));
  perform pg_temp.egal(pg_temp.art('Seau', 21), v_seau, 'F1 « 9 » : le seau suivant rejoint le seau');
  perform pg_temp.egal(pg_temp.art('Gants', 5), v_neuf, 'F1 « 9 » : les gants suivants rejoignent l''ancien article');
  perform pg_temp.egal((select coalesce(reference, '-') || '|' || designation from public.articles_fournisseur where id = pg_temp.art('Pioche', 15)), '-|Pioche', 'F1 un produit nouveau : article sans référence');
  perform pg_temp.egal((select coalesce(reference, '-') from public.articles_fournisseur where id = pg_temp.art('Plâtre', 4)), '-', 'F1 deux chiffres nouveaux : sans référence');
  perform pg_temp.egal(pg_temp.art('BL 14 du 12/10 Sable', 31), pg_temp.art('BL 11 du 01/10 Sable', 30), 'F2 le sable reste groupé');
end $$;

-- F5 : une facture PAS ENCORE reliée. Le « à négocier » est sur l'article des gants (référence 9 retirée) : des gants plus chers le voient, un seau « 9 » non.
do $$
declare v_f uuid;
begin
  v_f := pg_temp.facture73('H-2', 9, 'a_valider', jsonb_build_array(pg_temp.l('9','Gants',40), pg_temp.l('9','Seau',41)));
  insert into t73 values ('h2', v_f);
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = v_f and article_fournisseur_id is not null), 0, 'F5 lignes non reliées');
end $$;
set role porte;
select pg_temp.egal((select string_agg(designation || ':' || prix_facture::numeric(10,0), ',') from public.v_lignes_prix_reference where facture_id = (select id from t73 where cle = 'h2')),
  'Gants:40', 'F5 + F7 la porte voit l''alarme sur les gants, pas sur le seau');
select pg_temp.egal((select count(*)::int from public.v_avoirs_envisageables where article_fournisseur_id = (select id from t73 where cle = 'neuf') and facture_id = (select id from t73 where cle = 'h2')),
  1, 'F5 + F7 avoirs : une seule des deux lignes, celle des gants');
-- F7 : la porte n'écrit pas le code écarté.
select pg_temp.doit_echouer(format('update public.articles_fournisseur set code_fourre_tout = %L where id = %L', 'ZZ', (select id from t73 where cle = 'go')), null);
reset role;
select pg_temp.egal((select code_fourre_tout from public.articles_fournisseur where id = (select id from t73 where cle = 'go')), 'GO', 'F7 inchangé');
select pg_temp.egal(has_function_privilege('porte', 'public.ecarter_code_fourre_tout(uuid, text, text)', 'execute'), false, 'F7 réservée au propriétaire');

create temp table n73 as select (select count(*) from public.journal_modifications where apres ->> 'motif' = 'code fourre-tout ecarte') as j,
                                (select count(*) from public.lignes_facture_articles) as l;
\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
select pg_temp.egal((select count(*) from public.lignes_facture_articles), (select l from n73), 'F6 rejeu : aucun lien de plus');
select pg_temp.egal((select count(*) from public.journal_modifications where apres ->> 'motif' = 'code fourre-tout ecarte'), (select j from n73), 'F6 rejeu : rien de plus au journal');
