-- 73 : CODES FOURRE-TOUT dans la colonne référence (migration 073). Données INVENTÉES.
--   F1 reprise : seulement avec 3 désignations ; unité différente ; jumeau sans référence ; lignes refusées ; deux espaces.
--   F2 un article qui porte des DÉCISIONS n'est pas réparti : chaque décision reste sur le produit qu'elle surveillait, l'alarme sonne encore.
--   F3 un vrai code court protégé AVANT l'installation ; lettres et 3 chiffres jamais automatiques.
--   F4 les factures acceptées après ; F5 les lignes pas encore reliées (vues).
--   F6 retour arrière d'UN code (après coup) ; F7 écarter à la main, forcer malgré les décisions ; F8 droits ; F9 rejeux ; F10 retour arrière complet.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
select set_config('app.par_ou', 'ecran', false);

-- L'état d'AVANT 073 : le script de retour arrière remet l'ancienne règle (rien à ramener : la base est vide).
\ir ../scripts/073-revenir.sql

create temp table t73 (cle text primary key, id uuid);
create temp table photo73 (espace text, ligne uuid, article uuid);
grant select, insert on t73 to public;

-- Une facture inventée dans l'espace courant : « accepter », « refuser » (lignes reliées au code 9 avant) ou « a_valider ».
create or replace function pg_temp.facture73(p_numero text, p_jour int, p_decision text, p_lignes jsonb) returns uuid language plpgsql as $f$
declare v_f uuid; v_qui text := 'alice-marqf@exemple.test'; v_e text := current_setting('app.espace_id'); v_m text; v_s text;
begin
  v_m := case v_e when 'espace-f73' then 'MARQF' else 'MARQG' end;
  v_s := case v_e when 'espace-f73' then '7307301' else '7307302' end;
  perform pg_temp.robot(v_qui);
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur ' || v_m, p_numero, date '2026-11-02' + p_jour, 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren(v_s))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  reset role;
  perform pg_temp.entrer(v_e, v_qui);
  if p_decision = 'accepter' then
    perform public.decider_facture(v_f, 'accepter', (select id from t73 where cle = v_e || ':agence'), (select id from t73 where cle = v_e || ':chantier'), null, null, v_qui, null);
  elsif p_decision = 'refuser' then
    perform public.lier_ligne_article(l.id, (select id from public.articles_fournisseur where reference = '9')) from public.lignes_facture l where l.facture_id = v_f;
    perform public.decider_facture(v_f, 'refuser', null, null, 'refus du test', null, v_qui, null);
  end if;
  return v_f;
end $f$;
create or replace function pg_temp.l(p_ref text, p_des text, p_ht numeric, p_unite text default 'u') returns jsonb language sql as
$f$ select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', 1, 'unite', p_unite, 'montant_ht', p_ht) $f$;
-- L'article d'une ligne (désignation + montant) ; l'article qui porte une désignation donnée sur ses lignes.
create or replace function pg_temp.art(p_designation text, p_ht numeric) returns uuid language sql as
$f$ select article_fournisseur_id from public.lignes_facture where designation = p_designation and montant_ht = p_ht limit 1 $f$;
create or replace function pg_temp.lignes(p_art uuid) returns text language sql as
$f$ select coalesce(string_agg(designation || ' ' || montant_ht::numeric(10,0), ',' order by designation, montant_ht), '') from public.lignes_facture where article_fournisseur_id = p_art $f$;
create or replace function pg_temp.fiche(p_art uuid) returns text language sql as
$f$ select coalesce(reference, '-') || '|' || coalesce(code_fourre_tout, '-') || '|' || case when vraie_reference then 'vraie' else '-' end || '|' || designation
      from public.articles_fournisseur where id = p_art $f$;
-- Les décisions et contestations d'un espace, à l'identique.
create or replace function pg_temp.decisions() returns text language sql as
$f$ select coalesce((select string_agg(article_fournisseur_id || ':' || decision || ':' || prix_decision || ':' || (archive_le is null), ',' order by id) from public.decisions_hausses), '')
        || '/' || coalesce((select string_agg(article_fournisseur_id || ':' || ligne_id, ',' order by id) from public.contestations), '') $f$;
-- Combien de lignes photographiées avant 073 ne sont plus sur leur article d'origine.
create or replace function pg_temp.deplacees() returns int language sql as
$f$ select count(*)::int from photo73 p join public.lignes_facture l on l.id = p.ligne where p.espace = current_setting('app.espace_id') and l.article_fournisseur_id is distinct from p.article $f$;

do $$
declare p record; v_qui text := 'alice-marqf@exemple.test'; v_ref uuid; v_f uuid; h record;
begin
  perform pg_temp.entrer('espace-f73', v_qui);
  select * into p from pg_temp.peupler('espace-f73', 'MARQF', '7307301');
  insert into t73 values ('four', p.fournisseur_id), ('espace-f73:agence', p.agence_id), ('espace-f73:chantier', p.chantier_id);
  -- « 9 » : fourre-tout sans décision. « 8 » : fourre-tout AVEC décisions. « 3 » et « 77 » : un seul produit dont la désignation porte un n° de bon.
  perform pg_temp.facture73('G-1', 1, 'accepter', jsonb_build_array(pg_temp.l('9','Gants',3), pg_temp.l('8','Clou',1), pg_temp.l('55','Chaux',6), pg_temp.l('GO','Colle',5),
    pg_temp.l('100','Location 01/10',10), pg_temp.l('B','BL 11 du 01/10 Sable',30), pg_temp.l('3','Gravier BL 1',10), pg_temp.l('77','Mortier BL 1',10), pg_temp.l('4','Joint',1)));
  perform pg_temp.facture73('G-2', 2, 'accepter', jsonb_build_array(pg_temp.l('9','Seau',20), pg_temp.l('8','Lime',2), pg_temp.l('55','Chaux',6), pg_temp.l('GO','Vis',7),
    pg_temp.l('100','Location 05/10',10), pg_temp.l('B','BL 12 du 05/10 Sable',30), pg_temp.l('3','Gravier BL 2',10), pg_temp.l('77','Mortier BL 2',10), pg_temp.l('4','Joint',2,'m')));
  perform pg_temp.facture73('G-3', 3, 'accepter', jsonb_build_array(pg_temp.l('9','Gants',4), pg_temp.l('8','Scie',3), pg_temp.l(null,'Pinceau',2),
    pg_temp.l('B','BL 13 du 09/10 Sable',30), pg_temp.l('3','Gravier BL 3',10), pg_temp.l('77','Mortier BL 3',10), pg_temp.l('4','Fil',5)));
  -- 131 : « en hausse » sans seuil : le dernier prix doit dépasser le prix d'avant, d'où une scie à 4 (et non plus 3, égale à la précédente) pour que la décision de la ligne ci-dessous existe.
  perform pg_temp.facture73('G-4', 4, 'accepter', jsonb_build_array(pg_temp.l('7','Pinceau',2), pg_temp.l('7','Rouleau',2), pg_temp.l('7','Bac',2),
    pg_temp.l('9','Truelle',9), pg_temp.l('8','Scie',4), pg_temp.l('4','Écrou',1)));
  v_ref := public.creer_article_reference('Gants de référence', 'u', v_qui);
  perform public.valider_rapprochement((select id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '9'), v_ref, 1, v_qui);
  insert into t73 select 'a' || reference, id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference in ('9','8','7','55','3','77','4','GO');
  -- Sur « 8 » : hausse acceptée, puis prix NÉGOCIÉ (3 €) sur la scie, puis une scie au-dessus, contestée et acceptée.
  for h in select e.article_fournisseur_id, e.date_dernier, e.prix_dernier from public.v_hausses_etat e where e.article_fournisseur_id = (select id from t73 where cle = 'a8') loop
    perform public.decider_hausse(h.article_fournisseur_id, 'acceptee', h.date_dernier, h.prix_dernier, v_qui);
  end loop;
  perform pg_temp.facture73('G-5', 5, 'accepter', jsonb_build_array(pg_temp.l('8','Scie',14)));
  perform pg_temp.facture73('G-6', 6, 'refuser', jsonb_build_array(pg_temp.l('9','Balai',8)));
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where designation = 'Scie' and montant_ht = 14), 14, v_qui);
  perform public.noter_resultat_decision((select id from public.decisions_hausses where article_fournisseur_id = (select id from t73 where cle = 'a8') and archive_le is null),
                                         'obtenu', 3, date '2027-06-30', null, v_qui);
  v_f := pg_temp.facture73('G-7', 7, 'a_valider', jsonb_build_array(pg_temp.l('8','Scie',15)));
  perform public.contester_prix_ligne((select id from public.lignes_facture where facture_id = v_f), 15, v_qui);
  perform public.decider_facture(v_f, 'accepter', p.agence_id, p.chantier_id, null, null, v_qui, null);
  insert into photo73 select 'espace-f73', id, article_fournisseur_id from public.lignes_facture where article_fournisseur_id is not null
    and id in (select x.id from public.lignes_facture_lues x where x.espace_id = 'espace-f73');

  -- Un DEUXIÈME espace avec le même défaut.
  perform pg_temp.entrer('espace-g73', v_qui);
  -- (pas « peupler » : il confirme un IBAN déjà pris par le premier espace quand le test est joué par un superutilisateur)
  select x.agence_id, x.entreprise_id as fournisseur_id, public.creer_chantier('Chantier MARQG', null, 'Client MARQG', 'Adresse MARQG', 1000, 'en_cours', null, null, v_qui) as chantier_id
    into p from public.creer_agence_et_fournisseur(pg_temp.siren('7307302') || '00012', null, 'Fournisseur MARQG', 'Agence MARQG', 'Ville MARQG', v_qui) x;
  insert into t73 values ('four-g', p.fournisseur_id), ('espace-g73:agence', p.agence_id), ('espace-g73:chantier', p.chantier_id);
  perform pg_temp.facture73('G-1', 1, 'accepter', jsonb_build_array(pg_temp.l('9','Pelle',3), pg_temp.l('9','Râteau',4), pg_temp.l('9','Bêche',5)));
  insert into t73 select 'g9', id from public.articles_fournisseur where fournisseur_id = p.fournisseur_id and reference = '9';
  insert into photo73 select 'espace-g73', id, article_fournisseur_id from public.lignes_facture where article_fournisseur_id is not null
    and id in (select x.id from public.lignes_facture_lues x where x.espace_id = 'espace-g73');
end $$;
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
create temp table d73 as select pg_temp.decisions() as d;
select pg_temp.egal((select count(*)::int from public.contestations), 1, 'préparation : une contestation');
select pg_temp.egal((select count(*) >= 2 from public.decisions_hausses), true, 'préparation : plusieurs décisions');

-- L'installation, avec le code 77 protégé d'avance.
select set_config('app.vraies_references', (select id from t73 where cle = 'four') || ':77', false);
set client_min_messages = error;   -- l'avertissement « code laissé tel quel » est attendu
\ir ../migrations/073_references_fourre_tout.sql
reset client_min_messages;
select set_config('app.vraies_references', '', false);
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');

do $$
declare v_neuf uuid := (select id from t73 where cle = 'a9'); v_huit uuid := (select id from t73 where cle = 'a8'); v_four uuid := (select id from t73 where cle = 'four');
begin
  -- F1
  perform pg_temp.egal(pg_temp.fiche(v_neuf), '-|9|-|Gants', 'F1 l''ancien article reste, sans référence');
  perform pg_temp.egal(pg_temp.lignes(v_neuf), 'Balai 8,Gants 3,Gants 4', 'F1 ses lignes et la refusée ; plus de seau ni de truelle');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = v_neuf), 1, 'F1 le rapprochement reste avec les gants');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles where article_fournisseur_id = v_neuf and archive_le is not null), 2, 'F1 les anciens liens sont archivés');
  perform pg_temp.egal((select jsonb_array_length(apres -> 'lignes_deplacees') from public.journal_modifications where enregistrement_id = v_neuf and apres ->> 'motif' = 'code fourre-tout ecarte'), 2, 'F1 journal');
  perform pg_temp.egal(pg_temp.art('Joint', 1), (select id from t73 where cle = 'a4'), 'F1 le joint à l''unité reste');
  perform pg_temp.egal(pg_temp.art('Joint', 2) <> pg_temp.art('Joint', 1), true, 'F1 le joint au mètre a son article (unité différente)');
  perform pg_temp.egal((select count(distinct article_fournisseur_id)::int from public.lignes_facture where designation = 'Pinceau'), 1, 'F1 jumeau sans référence : les lignes le rejoignent');
  perform pg_temp.egal(pg_temp.fiche((select id from t73 where cle = 'a55')), '55|-|-|Chaux', 'F1 une seule désignation : la référence reste');
  -- F2
  perform pg_temp.egal(pg_temp.fiche(v_huit), '8|-|-|Clou', 'F2 article avec décisions : intact');
  perform pg_temp.egal(pg_temp.lignes(v_huit), 'Clou 1,Lime 2,Scie 3,Scie 4,Scie 14,Scie 15', 'F2 aucune de ses lignes ne bouge');
  perform pg_temp.egal(pg_temp.decisions(), (select d from d73), 'F2 décisions et contestation inchangées');
  perform pg_temp.egal(public.reference_utile(v_four, '8', 'scie'), '8', 'F2 la scie suivante ira encore là où est son prix négocié');
  -- F3
  perform pg_temp.egal(pg_temp.fiche((select id from t73 where cle = 'a77')), '77|-|vraie|Mortier BL 1', 'F3 le code protégé d''avance');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = (select id from t73 where cle = 'a77')), 3, 'F3 ses 3 bons restent ensemble');
  perform pg_temp.egal(pg_temp.fiche((select id from t73 where cle = 'a3')), '-|3|-|Gravier BL 1', 'F3 sans protection, le code 3 est réparti');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.reference = '100'), 2, 'F3 3 chiffres');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.reference = 'B'), 3, 'F3 une lettre');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = (select id from t73 where cle = 'aGO')), 2, 'F3 2 lettres');
end $$;
-- F1 : le deuxième espace est repris aussi.
select pg_temp.entrer('espace-g73', 'alice-marqf@exemple.test');
select pg_temp.egal(pg_temp.fiche((select id from t73 where cle = 'g9')), '-|9|-|Pelle', 'F1 deuxième espace');
select pg_temp.egal(pg_temp.deplacees(), 2, 'F1 deuxième espace : deux lignes déplacées');
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');

-- F4 : les factures acceptées APRÈS 073.
do $$
declare v_neuf uuid := (select id from t73 where cle = 'a9'); v_seau uuid := pg_temp.art('Seau', 20);
begin
  perform pg_temp.facture73('H-1', 8, 'accepter', jsonb_build_array(pg_temp.l('9','Seau',21), pg_temp.l('9','Pioche',15), pg_temp.l('9','Gants',5),
    pg_temp.l('B','BL 14 du 12/10 Sable',31), pg_temp.l('12','Plâtre',4), pg_temp.l('8','Scie',20), pg_temp.l('77','Mortier BL 4',11), pg_temp.l('3','Gravier BL 4',11)));
  perform pg_temp.egal(pg_temp.art('Seau', 21), v_seau, 'F4 « 9 » : le seau suivant rejoint le seau');
  perform pg_temp.egal(pg_temp.art('Gants', 5), v_neuf, 'F4 « 9 » : les gants suivants rejoignent l''ancien article');
  perform pg_temp.egal((select coalesce(reference, '-') || '|' || designation from public.articles_fournisseur where id = pg_temp.art('Pioche', 15)), '-|Pioche', 'F4 un produit nouveau');
  perform pg_temp.egal((select coalesce(reference, '-') from public.articles_fournisseur where id = pg_temp.art('Plâtre', 4)), '-', 'F4 deux chiffres nouveaux : sans référence');
  perform pg_temp.egal(pg_temp.art('BL 14 du 12/10 Sable', 31), pg_temp.art('BL 11 du 01/10 Sable', 30), 'F4 le sable reste groupé');
  perform pg_temp.egal(pg_temp.art('Scie', 20), (select id from t73 where cle = 'a8'), 'F4 la scie rejoint l''article qui porte son prix négocié');
  perform pg_temp.egal(pg_temp.art('Mortier BL 4', 11), (select id from t73 where cle = 'a77'), 'F4 vraie référence : un libellé nouveau reste groupé');
  perform pg_temp.egal(pg_temp.art('Gravier BL 4', 11) <> (select id from t73 where cle = 'a3'), true, 'F4 code écarté : un libellé nouveau a son article');
end $$;

-- F2 bis : une décision prise APRÈS l'installation sur un code court non réparti (« 55 ») ne refait pas le mélange.
do $$
declare v_qui text := 'alice-marqf@exemple.test'; v_55 uuid := (select id from t73 where cle = 'a55');
begin
  perform pg_temp.egal((select laisse_tel_quel from public.articles_fournisseur where id = (select id from t73 where cle = 'a8')), true, 'F2 la marque fixe est posée sur « 8 »');
  perform public.decider_hausse(e.article_fournisseur_id, 'a_negocier', e.date_dernier, e.prix_dernier, v_qui) from public.v_hausses_etat e where e.article_fournisseur_id = v_55;
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = v_55), 1, 'F2 bis une décision sur « 55 »');
  perform pg_temp.facture73('H-1b', 8, 'accepter', jsonb_build_array(pg_temp.l('55','Ciment',13)));
  perform pg_temp.egal(pg_temp.art('Ciment', 13) <> v_55, true, 'F2 bis une autre désignation ne rejoint pas l''article décidé après coup');
  perform pg_temp.egal((select coalesce(reference, '-') from public.articles_fournisseur where id = pg_temp.art('Ciment', 13)), '-', 'F2 bis elle a son article sans référence');
end $$;
update d73 set d = pg_temp.decisions();

-- F3 bis : déclarer vrai un code court qui n'a pas encore d'article.
do $$
declare v_four uuid := (select id from t73 where cle = 'four');
begin
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, '42', 'migration'), 0, 'F3 bis code sans article : noté');
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, '42', 'migration'), 0, 'F3 bis deux fois : rien');
  perform pg_temp.egal((select codes_courts_vrais from public.fournisseurs where id = v_four), array['42'], 'F3 bis sur le fournisseur, une fois');
  perform pg_temp.facture73('H-1c', 8, 'accepter', jsonb_build_array(pg_temp.l('42','Enduit BL 1',14)));
  perform pg_temp.facture73('H-1d', 8, 'accepter', jsonb_build_array(pg_temp.l('42','Enduit BL 2',15)));
  perform pg_temp.egal(pg_temp.art('Enduit BL 2', 15), pg_temp.art('Enduit BL 1', 14), 'F3 bis les deux libellés sont groupés');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('Enduit BL 1', 14)), '42', 'F3 bis sous le code');
end $$;

-- F5 : une facture PAS ENCORE reliée. La scie trop chère sonne encore ; les gants (sans décision) et le seau non.
do $$
declare v_f uuid;
begin
  v_f := pg_temp.facture73('H-2', 9, 'a_valider', jsonb_build_array(pg_temp.l('9','Gants',40), pg_temp.l('9','Seau',41), pg_temp.l('8','Scie',42)));
  insert into t73 values ('h2', v_f);
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = v_f and article_fournisseur_id is not null), 0, 'F5 lignes non reliées');
end $$;
set role porte;
-- (L'article « 8 » s'appelle « Clou », sa première désignation, comme avant 073 : la vue montre le nom de l'article.)
select pg_temp.egal((select string_agg(article_fournisseur_id || ':' || prix_facture::numeric(10,0), ',') from public.v_lignes_prix_reference where facture_id = (select id from t73 where cle = 'h2')),
  (select id from t73 where cle = 'a8') || ':42', 'F2 + F5 l''alarme du prix négocié sonne toujours sur la scie, et sur elle seule');

-- F8 : les droits. Les trois rôles appliquent la règle ; aucun ne peut faire les gestes du propriétaire ni écrire les deux colonnes.
select pg_temp.egal(public.reference_utile((select id from t73 where cle = 'four'), '8', 'zzz'), '8', 'F8 porte');
select pg_temp.doit_echouer(format('update public.articles_fournisseur set code_fourre_tout = %L where id = %L', 'ZZ', (select id from t73 where cle = 'aGO')), null);
select pg_temp.doit_echouer(format('update public.articles_fournisseur set vraie_reference = true where id = %L', (select id from t73 where cle = 'aGO')), null);
select pg_temp.doit_echouer(format('update public.articles_fournisseur set laisse_tel_quel = true where id = %L', (select id from t73 where cle = 'aGO')), null);
select pg_temp.doit_echouer(format('update public.fournisseurs set codes_courts_vrais = array[%L] where id = %L', '9', (select id from t73 where cle = 'four')), null);
reset role;
set role robot_reflets;
select pg_temp.egal(public.reference_utile((select id from t73 where cle = 'four'), '9', 'zzz'), null::text, 'F8 robot_reflets');
reset role;
set role indicateurs;
select pg_temp.egal(public.reference_utile((select id from t73 where cle = 'four'), '8', 'zzz'), '8', 'F8 indicateurs');
reset role;
select pg_temp.egal(bool_or(has_function_privilege(r, f, 'execute')), false, 'F8 gestes réservés au propriétaire')
  from unnest(array['porte', 'robot_reflets', 'indicateurs']) r,
       unnest(array['public.ecarter_code_fourre_tout(uuid, text, text, boolean)', 'public.declarer_vraie_reference(uuid, text, text)']) f;

-- F6 : retour arrière d'UN code, après coup (il était réparti, et une facture est arrivée depuis).
do $$
declare v_four uuid := (select id from t73 where cle = 'four'); v_trois uuid := (select id from t73 where cle = 'a3');
begin
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, '3', 'migration'), 3, 'F6 trois lignes reviennent, dont celle arrivée depuis');
  perform pg_temp.egal(pg_temp.fiche(v_trois), '3|-|vraie|Gravier BL 1', 'F6 l''article reprend sa référence');
  perform pg_temp.egal(pg_temp.lignes(v_trois), 'Gravier BL 1 10,Gravier BL 2 10,Gravier BL 3 10,Gravier BL 4 11', 'F6 toutes ses lignes');
  perform pg_temp.egal((select count(*)::int from photo73 p join public.lignes_facture l on l.id = p.ligne where p.article = v_trois and l.article_fournisseur_id <> v_trois), 0, 'F6 comme avant');
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, '3', 'migration'), 0, 'F6 deux fois : rien');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_trois and apres ->> 'motif' = 'vraie reference'), 1, 'F6 une ligne de journal');
  perform pg_temp.facture73('H-3', 10, 'accepter', jsonb_build_array(pg_temp.l('3','Gravier BL 5',12)));
  perform pg_temp.egal(pg_temp.art('Gravier BL 5', 12), v_trois, 'F6 la suite reste groupée');
  perform pg_temp.doit_echouer(format('select public.declarer_vraie_reference(%L, %L, %L)', v_four, '999', 'migration'), 'code_inconnu');
end $$;

-- F7 : écarter à la main ; sur un article avec décisions, seulement en le disant.
do $$
declare v_four uuid := (select id from t73 where cle = 'four'); v_go uuid := (select id from t73 where cle = 'aGO'); v_huit uuid := (select id from t73 where cle = 'a8');
  v_avant text := pg_temp.lignes((select id from t73 where cle = 'aGO'));
begin
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'go', 'migration'), 1, 'F7 une ligne déplacée');
  perform pg_temp.egal(public.reference_utile(v_four, 'GO', 'colle'), null::text, 'F7 écarté pour ce fournisseur');
  perform pg_temp.egal(public.reference_utile(gen_random_uuid(), 'GO', 'colle'), 'GO', 'F7 pas pour un autre');
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, 'GO', 'migration'), 0, 'F7 deux fois : rien');
  perform pg_temp.doit_echouer(format('select public.ecarter_code_fourre_tout(%L, %L, %L)', v_four, 'ZZZ', 'migration'), 'code_inconnu');
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, 'GO', 'migration'), 1, 'F7 et on revient');
  perform pg_temp.egal(pg_temp.lignes(v_go), v_avant, 'F7 lignes comme avant');
  perform pg_temp.doit_echouer(format('select public.ecarter_code_fourre_tout(%L, %L, %L)', v_four, '8', 'migration'), 'decisions_a_regarder');
  perform pg_temp.egal(public.ecarter_code_fourre_tout(v_four, '8', 'migration', true), 4, 'F7 forcé : lime et scies partent');
  perform pg_temp.egal(pg_temp.lignes(v_huit), 'Clou 1,Scie 14,Scie 15', 'F7 les lignes « à négocier » et contestée restent');
  perform pg_temp.egal(pg_temp.decisions(), (select d from d73), 'F7 les décisions ne sont jamais réécrites');
  perform pg_temp.egal(public.declarer_vraie_reference(v_four, '8', 'migration'), 4, 'F7 retour arrière du forçage');
  perform set_config('app.espace_id', '', false);
  perform pg_temp.doit_echouer(format('select public.ecarter_code_fourre_tout(%L, %L, %L)', v_four, 'B', 'migration'), 'espace_obligatoire');
  perform pg_temp.doit_echouer(format('select public.declarer_vraie_reference(%L, %L, %L)', v_four, 'B', 'migration'), 'espace_obligatoire');
  perform set_config('app.espace_id', 'espace-f73', false);
end $$;

-- F9 : rejouer 073, puis 005 suivie de 073 : aucune ligne ne bouge, les codes revenus ne repartent pas.
create temp table n73 as select (select count(*) from public.lignes_facture_articles) as l,
  (select count(*) from public.journal_modifications where apres ->> 'motif' in ('code fourre-tout ecarte', 'vraie reference')) as j;
set client_min_messages = error;
\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
select pg_temp.egal((select count(*) from public.lignes_facture_articles), (select l from n73), 'F9 rejeu : aucun lien de plus');
select pg_temp.egal((select count(*) from public.journal_modifications where apres ->> 'motif' in ('code fourre-tout ecarte', 'vraie reference')), (select j from n73), 'F9 rejeu : rien au journal');
begin;
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/073_references_fourre_tout.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
select pg_temp.egal((select count(*) from public.lignes_facture_articles), (select l from n73), 'F9 005 puis 073 : aucun lien de plus');
select pg_temp.egal(public.article_pour_ligne((select id from t73 where cle = 'four'), '9', 'Gants', 'u', 'gants', 'u', 'migration', null), (select id from t73 where cle = 'a9'),
  'F9 005 puis 073 : la règle est de nouveau là');
rollback;
reset client_min_messages;
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');

-- F10 : retour arrière COMPLET. Chaque ligne d'avant l'installation retrouve son article, dans les deux espaces ; les lignes arrivées depuis aussi.
select pg_temp.egal(pg_temp.deplacees() > 0, true, 'F10 avant : des lignes sont déplacées');
select pg_temp.egal((select count(*)::int from public.articles_fournisseur where id in (pg_temp.art('Plâtre', 4), pg_temp.art('Ciment', 13)) and reference is null), 2,
  'F10 avant : deux lignes arrivées depuis sont sur des articles sans référence');
\ir ../scripts/073-revenir.sql
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
select pg_temp.egal(pg_temp.deplacees(), 0, 'F10 premier espace comme avant');
select pg_temp.egal((select count(*)::int from public.articles_fournisseur where code_fourre_tout is not null), 0, 'F10 plus aucun code écarté');
select pg_temp.egal(pg_temp.fiche((select id from t73 where cle = 'a9')), '9|-|vraie|Gants', 'F10 « 9 » a repris sa référence');
select pg_temp.egal(pg_temp.decisions(), (select d from d73), 'F10 décisions inchangées');
select pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('Plâtre', 4)), '12', 'F10 un code apparu depuis a son article');
select pg_temp.egal(pg_temp.art('Ciment', 13), (select id from t73 where cle = 'a55'), 'F10 la ligne « 55 » arrivée depuis rejoint l''article « 55 »');
select pg_temp.egal(pg_temp.art('Pioche', 15), (select id from t73 where cle = 'a9'), 'F10 la ligne « 9 » arrivée depuis aussi');
select pg_temp.egal(public.reference_utile(gen_random_uuid(), '12', 'x'), '12', 'F10 l''ancienne règle');
select pg_temp.entrer('espace-g73', 'alice-marqf@exemple.test');
select pg_temp.egal(pg_temp.deplacees(), 0, 'F10 deuxième espace comme avant');

-- Le script d'aperçu se joue sans erreur (lecture seule).
select pg_temp.entrer('espace-f73', 'alice-marqf@exemple.test');
\o /dev/null
\ir ../scripts/073-candidats.sql
\o
