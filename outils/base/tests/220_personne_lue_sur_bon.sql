-- 220 : PROPOSER LE CHANTIER D'UN BON D'APRÈS « PRIS PAR » ET LES HEURES. Critères R2-1 à R2-21 (côté base). Données INVENTÉES seulement, exemples à 100 €.
\ir aides.inc
reset role;
set lock_timeout = '20s';
\ir interrupteur-eteint.inc
set statement_timeout = '180s';
\ir ../migrations/220_personne_lue_sur_bon.sql
\ir ../migrations/220_personne_lue_sur_bon.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p220 (nom text primary key, id uuid);
grant select, insert, update on p220 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p220 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p220 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.auj() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create or replace function pg_temp.j(p int) returns text language sql as $$ select (pg_temp.auj() - p)::text $$;
create or replace function pg_temp.lg(p_des text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)
$$;
-- fa(nom, bons) : une facture « à valider » du Fournisseur A, un bon « BL-i » à 100 € par élément {chantier, date, type}.
create or replace function pg_temp.fa(p_nom text, p_bons jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := jsonb_array_length(p_bons);
begin
  select jsonb_agg(pg_temp.lg('Article ' || i) order by i),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', 'BL-' || i, 'premiere_ligne', i, 'derniere_ligne', i) || (p_bons -> (i - 1))) order by i)
    into v_l, v_b from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, 100 * n, 0, 100 * n, 'facture',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7220001')), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.bon(p_texte text, p_jour int default null, p_type text default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('chantier', p_texte, 'date', case when p_jour is not null then pg_temp.j(p_jour) end, 'type', p_type))
$$;
create or replace function pg_temp.ordre(p_f uuid, p_bon text) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = 'ou' and e.niveau = 'bon' and e.bon_numero = p_bon and e.ligne_id is null
$$;
create or replace function pg_temp.aff(p_f uuid, p_bon text, p_ch uuid) returns jsonb language sql as $$
  select public.affecter_facture(p_f, 'ou', 'bon', p_bon, null, null, 'chantier', p_ch, null, null, pg_temp.ordre(p_f, p_bon),
                                 (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.nom_chantier(p uuid) returns text language sql as $$
  select coalesce((select split_part(c.nom, ' ', 2) from public.chantiers c where c.id = p), '-')
$$;
-- prop(facture, bon) : « raison|chantier proposé|personne|chantiers du jour » ; « aucune » si aucune ligne.
create or replace function pg_temp.prop(p_f uuid, p_bon text default 'BL-1') returns text language sql as $$
  select coalesce((select concat_ws('|', v.raison, pg_temp.nom_chantier(v.chantier_propose_id), coalesce(v.personne_ref, '-'),
                                    coalesce((select string_agg(pg_temp.nom_chantier(x.c), ',' order by x.o) from unnest(v.chantiers_du_jour) with ordinality x(c, o)), '-'))
                     from public.v_personnes_lues_bons v where v.facture_id = p_f and v.bon_numero = p_bon), 'aucune')
$$;
create or replace function pg_temp.lien(p_f uuid, p_bon text default 'BL-1') returns uuid language sql as $$
  select v.lien_id from public.v_personnes_lues_bons v where v.facture_id = p_f and v.bon_numero = p_bon
$$;
-- dire(facture, bon, personne tiers) : le geste de la personne, avec le lien qu'elle voyait.
create or replace function pg_temp.dire(p_f uuid, p_ref text, p_bon text default 'BL-1', p_source text default 'tiers') returns uuid language sql as $$
  select public.dire_personne_lue(p_f, 'bon:' || p_bon, p_source, p_ref, pg_temp.lien(p_f, p_bon))
$$;
create or replace function pg_temp.compteurs(p uuid) returns text language sql as $$
  select concat_ws('/', nb_valides, nb_autres) from public.v_personnes_lues_retenues where id = p
$$;
create or replace function pg_temp.noms_chantiers(p_cle text) returns int language sql as $$
  select count(*)::int from public.noms_chantiers_lus n where n.case_code = 'chantier' and n.cle = p_cle and n.archive_le is null
$$;
create or replace function pg_temp.h(p_jour int, p_ch text, p_pers text, p_nom text, p_heures numeric) returns jsonb language sql as $$
  select jsonb_build_object('jour', pg_temp.j(p_jour), 'chantier_ref', p_ch, 'personne_ref', p_pers, 'personne_nom', p_nom, 'heures', p_heures, 'cout_ht', 100)
$$;
-- La copie du robot : nos chantiers reçus de là-bas (c3 terminé) et les heures des jours donnés.
create or replace function pg_temp.copie(p_lignes jsonb) returns void language plpgsql as $$
declare v_lot uuid; v_min date; v_max date;
begin
  set role robot_tiers;
  perform pg_temp.devant('espace-220', 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit', null);
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, (select jsonb_agg(jsonb_build_object('ref', r, 'nom', 'Leur ' || r, 'statut', case when r = 'c3' then 'termine' else 'en_cours' end, 'vendu_ht', 1000))
                                                                  from unnest(array['c1', 'c2', 'c3', 'c4', 'c9']) r), true);
  if p_lignes is not null then
    select min((l ->> 'jour')::date), max((l ->> 'jour')::date) into v_min, v_max from jsonb_array_elements(p_lignes) l;
    perform public.tiers_ranger_heures(v_lot, v_min, v_max, p_lignes);
  end if;
  perform public.tiers_finir_echange(v_lot, 'reussi');
  reset role;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
do $$
declare v_s uuid; v_n text;
begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform public.crmsql_poser_etiquettes_protegees();
  perform public.creer_agence_et_fournisseur(pg_temp.siren('7220001') || '00012', null, 'Fournisseur A', 'Agence A', 'Ville A', 'alice@exemple.test');
  select e.id into v_s from public.crmsql_etiquettes e where e.code = 'salarie';
  perform pg_temp.garder('YANN', public.crmsql_creer_personne('Yann Costa', null, null, null, null, null, null, null, array[v_s], false, 'alice@exemple.test'));
  -- « Chantier UN » … : le nom court sert aux attentes. « Rivage » est aussi le nom d'une personne.
  foreach v_n in array array['UN', 'DEUX', 'TROIS', 'QUATRE'] loop
    perform pg_temp.garder(v_n, public.creer_chantier('Chantier ' || v_n, null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  end loop;
  perform public.modifier_chantier(pg_temp.id('QUATRE'), '{"nom": "Rivage QUATRE"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.garder('NORD', public.creer_chantier('Nord', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  perform public.regler_mode_rentabilite('relie', pg_temp.auj() - 60, 'alice@exemple.test');
end $$;
reset role;
select pg_temp.copie(jsonb_build_array(
  pg_temp.h(20, 'c1', 'p1', 'Bruno Lefèvre', 7.5),
  pg_temp.h(20, 'c1', 'p2', 'Marc Aubin', 3), pg_temp.h(20, 'c1', 'p3', 'Marc Dupré', 3),
  pg_temp.h(20, 'c1', 'p4', 'Léa Fontaine', 3), pg_temp.h(20, 'c2', 'p4', 'Léa Fontaine', 7.5),
  pg_temp.h(20, 'c3', 'p5', 'Tom Reno', 3),
  pg_temp.h(20, 'c9', 'p6', 'Noa Verdi', 3), pg_temp.h(20, 'c1', 'p6', 'Noa Verdi', 3),
  pg_temp.h(20, 'c4', 'p7', 'Paul Rivage', 3),
  pg_temp.h(19, 'c1', 'p7', 'Paul Rivage', 3),
  pg_temp.h(19, 'c2', 'p1', 'Bruno Lefèvre', 3)));
set role porte;
do $$ begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform public.relier_chantier_tiers('c1', pg_temp.id('UN')::text, 'alice@exemple.test');
  perform public.relier_chantier_tiers('c2', pg_temp.id('DEUX')::text, 'alice@exemple.test');
  perform public.relier_chantier_tiers('c3', pg_temp.id('TROIS')::text, 'alice@exemple.test');
  perform public.relier_chantier_tiers('c4', pg_temp.id('QUATRE')::text, 'alice@exemple.test');
end $$;

-- R2-1, R2-2, R2-15, R2-17 (avant tout lien)
do $$ declare v uuid; v2 uuid; v3 uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.fa('F-BRUNO', jsonb_build_array(pg_temp.bon('PRIS PAR BRUNO', 20)));
  perform pg_temp.egal(pg_temp.prop(v), 'personne_inconnue|-|p1|-', 'R2-1 jamais vu : la personne en pointillés, aucun chantier');
  -- R2-2 : un seul Bruno (au-dessus) ; deux Marc : rien, les deux en tête.
  v2 := pg_temp.fa('F-MARC', jsonb_build_array(pg_temp.bon('PRIS PAR MARC', 20)));
  perform pg_temp.egal(pg_temp.prop(v2), 'personne_inconnue|-|-|-', 'R2-2 deux Marc : personne de choisie');
  perform pg_temp.egal((select jsonb_array_length(x.candidats) from public.v_personnes_lues_bons x where x.facture_id = v2), 2, 'R2-2 deux candidats');
  perform pg_temp.egal((select jsonb_array_length(x.candidats) from public.v_personnes_lues_bons x where x.facture_id = v), 1, 'R2-2 un candidat');
  -- R2-15
  v3 := pg_temp.fa('F-RAMENE', jsonb_build_array(pg_temp.bon('RAMENÉ PAR BRUNO', 20), pg_temp.bon('COMMANDE DE BRUNO', 20), pg_temp.bon('PRIS PAR BRUNO', 20, 'AV'), pg_temp.bon('PRIS PAR BRUNO', 20, 'INT')));
  perform pg_temp.egal((select count(*)::int from public.v_personnes_lues_bons x where x.facture_id = v3), 0, 'R2-15 ramené par, commande de, retour, intérim : rien');
  -- Le nom entier, dans les deux sens, sans accents.
  v3 := pg_temp.fa('F-ENTIER', jsonb_build_array(pg_temp.bon('PRIS PAR LEFEVRE BRUNO', 20), pg_temp.bon('PRIS PA BRUNO Lefèvre', 20)));
  perform pg_temp.egal(pg_temp.prop(v3, 'BL-1'), 'personne_inconnue|-|p1|-', 'nom entier inversé');
  perform pg_temp.egal(pg_temp.prop(v3, 'BL-2'), 'personne_inconnue|-|p1|-', 'faute « pris pa », accents');
  -- R2-17 : mot seul, chantier seul / personne seule / ni l'un ni l'autre.
  v3 := pg_temp.fa('F-MOTS', jsonb_build_array(pg_temp.bon('NORD', 20), pg_temp.bon('LEA', 20), pg_temp.bon('ZZZ', 20)));
  perform pg_temp.egal(pg_temp.prop(v3, 'BL-1'), 'aucune', 'R2-17 chantier seul : comme aujourd''hui');
  perform pg_temp.egal(pg_temp.prop(v3, 'BL-2'), 'personne_inconnue|-|p4|-', 'R2-17 personne seule : qui est-ce');
  perform pg_temp.egal(pg_temp.prop(v3, 'BL-3'), 'aucune', 'R2-17 ni l''un ni l''autre');
  -- Les deux : le chantier « Rivage QUATRE » n'est pas le mot seul « RIVAGE » : un nom exact « RIVAGE » est fait plus bas.
end $$;

-- R2-3, R2-4 : le geste, le lien dans les Réglages, la proposition.
do $$ declare v uuid; v_lien uuid; v_neuf uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.id('F-BRUNO');
  v_lien := pg_temp.dire(v, 'p1');
  perform pg_temp.egal((select concat_ws('|', ecrit, personne_nom, mode_ia, nb_valides, nb_autres) from public.v_personnes_lues_retenues where id = v_lien), 'PRIS PAR BRUNO|Bruno Lefèvre|manuel|0|0', 'R2-3 le lien');
  perform pg_temp.egal(pg_temp.prop(v), 'personne_un_chantier|UN|p1|UN', 'R2-4 un seul chantier : proposé');
  perform pg_temp.egal(pg_temp.dire(v, 'p1'), v_lien, 'redire la même personne : même lien');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, null)', v, 'bon:BL-1', 'tiers', 'p2')), 'a_change', 'R2-3 lien changé entre-temps');
  v_neuf := pg_temp.dire(v, 'p2');
  perform pg_temp.egal(v_neuf <> v_lien, true, 'R2-3 « ce n''est pas lui » : un lien neuf');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n where n.id = v_lien and n.archive_le is not null), 1, 'R2-3 l''ancien est archivé');
  perform pg_temp.dire(v, 'p1');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, %L)', v, 'bon:BL-1', 'tiers', 'inconnu', pg_temp.lien(v))), 'personne_introuvable', 'personne inconnue refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, null)', pg_temp.id('F-MOTS'), 'bon:BL-1', 'tiers', 'p1')), 'pas_une_personne', 'un mot seul qui n''est le nom de personne est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, null)', pg_temp.id('F-MOTS'), 'bon:BL-2', 'tiers', 'p4')), 'ok', 'un mot seul qui est un nom désigne une personne');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, null)', pg_temp.id('F-RAMENE'), 'bon:BL-1', 'tiers', 'p1')), 'pas_une_personne', 'R2-15 ramené par refusé');
end $$;

-- R2-5, R2-21 : les compteurs, seulement quand la personne voyait la proposition.
do $$ declare v uuid; v_lien uuid; v2 uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.id('F-BRUNO'); v_lien := pg_temp.lien(v);
  v2 := pg_temp.fa('F-AVEUGLE', jsonb_build_array(pg_temp.bon('PRIS PAR BRUNO', 20)));
  perform pg_temp.aff(v2, 'BL-1', pg_temp.id('UN'));
  perform pg_temp.egal(pg_temp.compteurs(v_lien), '0/0', 'R2-21 sans la proposition vue : rien n''est compté');
  perform set_config('app.personnes_lues_vues', '1', false);
  perform pg_temp.aff(v, 'BL-1', pg_temp.id('UN'));
  perform pg_temp.egal(pg_temp.compteurs(v_lien), '1/0', 'R2-5 gardée');
  v2 := pg_temp.fa('F-AUTRE', jsonb_build_array(pg_temp.bon('PRIS PAR BRUNO', 20)));
  perform pg_temp.aff(v2, 'BL-1', pg_temp.id('DEUX'));
  perform set_config('app.personnes_lues_vues', '', false);
  perform pg_temp.egal(pg_temp.compteurs(v_lien), '1/1', 'R2-5 autre choix');
  perform pg_temp.egal(pg_temp.lien(v2), v_lien, 'R2-5 le lien ne change pas');
end $$;

-- R2-6, R2-7, R2-8, R2-13, R2-18
do $$ declare v uuid; v_lien uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.fa('F-CAS', jsonb_build_array(pg_temp.bon('PRIS PAR LEA', 20), pg_temp.bon('PRIS PAR BRUNO', 30), pg_temp.bon('PRIS PAR TOM', 20),
                                          pg_temp.bon('PRIS PAR YANN', 20), pg_temp.bon('PRIS PAR BRUNO'), pg_temp.bon('PRIS PAR BRUNO', 0), pg_temp.bon('PRIS PAR NOA', 20)));
  perform pg_temp.dire(v, 'p4', 'BL-1');
  perform pg_temp.dire(v, 'p5', 'BL-3');
  perform pg_temp.dire(v, pg_temp.id('YANN')::text, 'BL-4', 'fiche');
  perform pg_temp.dire(v, 'p6', 'BL-7');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-1'), 'personne_plusieurs|-|p4|DEUX,UN', 'R2-6 deux chantiers, le plus d''heures d''abord');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-2'), 'personne_sans_heure|-|p1|-', 'R2-7 aucune heure ce jour-là');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-3'), 'personne_chantier_ferme|-|p5|TROIS', 'R2-7 et R2-8 chantier terminé jamais proposé');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-4'), 'personne_sans_heures_connues|-|' || pg_temp.id('YANN') || '|-', 'R2-7 fiche sans heures');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-5'), 'personne_sans_date|-|p1|-', 'R2-7 bon sans date');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-6'), 'personne_heures_pas_copiees|-|p1|-', 'R2-13 copie en retard');
  perform pg_temp.egal(pg_temp.prop(v, 'BL-7'), 'personne_chantier_non_relie|-|p6|UN', 'R2-18 un chantier du jour non relié');
end $$;

-- R2-7 : facture sans bon, « pris par » en tête : la personne, jamais un chantier.
do $$ declare v uuid; v_role text := current_user; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', 'F-TETE', current_date - 3, 100, 0, 100, 'facture',
          jsonb_build_object('numero', 'F-TETE', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7220001')), 'adresse_travaux', 'PRIS PAR BRUNO'))
  returning id into v;
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform pg_temp.egal((select concat_ws('|', f.raison, f.chantier_propose_id is null, f.personne_ref) from public.v_personnes_lues_factures f where f.facture_id = v), 'personne_sans_date|t|p1', 'R2-7 facture sans bon');
  perform pg_temp.egal((select count(*)::int from public.v_personnes_lues_bons b where b.facture_id = v), 0, 'aucun bon');
end $$;

-- R2-17 : les deux (un chantier s'appelle « RIVAGE » comme la personne).
-- 221 : QUATRE est relié, son nom vient du logiciel de chantier : c'est là-bas qu'il devient « Rivage » (la copie), pas ici.
do $$ declare v_lot uuid; v_role text := current_user; begin
  set role robot_tiers;
  perform pg_temp.devant('espace-220', 'robot:tiers', 'robot:tiers');
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit', null);
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"c4","nom":"Rivage","statut":"en_cours","vendu_ht":1000}]'::jsonb, false);
  perform public.tiers_finir_echange(v_lot, 'reussi');
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
end $$;

do $$ declare v uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.fa('F-RIVAGE', jsonb_build_array(pg_temp.bon('RIVAGE', 20), pg_temp.bon('RIVAGE', 19)));
  perform pg_temp.egal((select concat_ws('|', raison, chantier_propose_id = pg_temp.id('QUATRE'), personne_ref) from public.v_personnes_lues_bons where facture_id = v and bon_numero = 'BL-1'), 'personne_un_chantier|t|p7', 'R2-17 les deux, les heures le disent');
  perform pg_temp.egal((select concat_ws('|', raison, chantier_propose_id is null, personne_ref, cardinality(chantiers_du_jour)) from public.v_personnes_lues_bons where facture_id = v and bon_numero = 'BL-2'), 'personne_plusieurs|t|p7|1', 'R2-17 les deux, heures ailleurs : rien de choisi');
  -- R2-11 : le nom exact d'un chantier qui est aussi un prénom n'est pas appris, et le choix réussit.
  perform pg_temp.aff(v, 'BL-1', pg_temp.id('QUATRE'));
  perform pg_temp.egal(pg_temp.noms_chantiers('rivage'), 0, 'R2-11 « RIVAGE » non appris');
end $$;

-- R2-11 : jamais « PRIS PAR … = chantier » ni « BRUNO = chantier ».
do $$ declare v uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.fa('F-SEUL', jsonb_build_array(pg_temp.bon('BRUNO', 20), pg_temp.bon('PRIS PAR BRUNO', 20)));
  perform pg_temp.aff(v, 'BL-1', pg_temp.id('DEUX'));
  perform pg_temp.aff(v, 'BL-2', pg_temp.id('DEUX'));
  perform pg_temp.egal(pg_temp.noms_chantiers('bruno'), 0, 'R2-11 « BRUNO » non appris');
  perform pg_temp.egal(pg_temp.noms_chantiers('pris par bruno'), 0, 'R2-11 « PRIS PAR BRUNO » non appris');
  perform pg_temp.egal((select count(*)::int from public.affectations_achats a where a.facture_id = v), 2, 'R2-11 les deux choix sont posés');
  -- Un mot qui n'est personne reste appris comme avant.
  v := pg_temp.fa('F-APPRIS', jsonb_build_array(pg_temp.bon('PINEDE', 20)));
  perform pg_temp.aff(v, 'BL-1', pg_temp.id('DEUX'));
  perform pg_temp.egal(pg_temp.noms_chantiers('pinede'), 1, 'un autre mot : appris comme avant');
end $$;

-- R2-9 et les vues ouvertes à tous.
do $$ declare v uuid; v_lien uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.id('F-BRUNO'); v_lien := pg_temp.lien(v);
  perform pg_temp.egal((select count(*)::int from public.v_choix_ia_retenus r where r.case_code = 'personne' or r.id in (select id from public.v_personnes_lues_retenues)), 0, 'R2-21 v_choix_ia_retenus sans personne');
  perform pg_temp.egal((select count(*)::int from public.v_noms_chantiers_lus r where r.id in (select id from public.v_personnes_lues_retenues)), 0, 'R2-21 v_noms_chantiers_lus');
  perform pg_temp.egal((select count(*)::int from public.v_noms_chantiers_lus_fournisseurs r where r.id in (select id from public.v_personnes_lues_retenues)), 0, 'R2-21 v_noms_chantiers_lus_fournisseurs');
  perform pg_temp.egal((select count(*)::int from public.v_liens_ia_facture l where l.lien_id in (select id from public.v_personnes_lues_retenues)), 0, 'R2-21 v_liens_ia_facture');
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_lus_bons b where b.facture_id = v and b.chantier_propose_id is not null), 0, 'R2-21 la proposition d''aujourd''hui ne change pas');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', v_lien, 'auto', 'manuel')), 'auto_indisponible', 'R2-9 « automatique » refusé');
  perform set_config('app.noms_chantiers_lus_porte', '1', false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.noms_chantiers_lus set mode_ia = %L where id = %L', 'auto', v_lien)), 'auto_indisponible', 'R2-9 le cadenas refuse « auto »');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.noms_chantiers_lus set mode_ia = %L where id = %L', 'manuel', v_lien)), 'ok', 'manuel permis');
  perform set_config('app.noms_chantiers_lus_porte', '', false);
  perform public.regler_mode_choix_ia(v_lien, 'sans_ia', 'manuel');
  perform pg_temp.egal(pg_temp.prop(v), 'sans_ia|-|-|-', 'R2-9 « ne pas utiliser l''IA » : plus de proposition');
  -- R2-16 : le lien supprimé, « Qui est-ce ? » revient.
  perform public.retirer_nom_chantier_lu(v_lien);
  perform pg_temp.egal(pg_temp.prop(v), 'personne_inconnue|-|p1|-', 'R2-16 lien supprimé');
  perform pg_temp.egal(pg_temp.lien(v), null::uuid, 'R2-16 plus de lien');
end $$;

-- R2-10 : les heures corrigées ne bougent pas un chantier choisi ; un bon pas encore choisi suit.
do $$ declare v uuid; begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  v := pg_temp.fa('F-CORR', jsonb_build_array(pg_temp.bon('PRIS PAR BRUNO', 20)));
  perform pg_temp.dire(v, 'p1');
  perform pg_temp.egal(pg_temp.prop(v), 'personne_un_chantier|UN|p1|UN', 'R2-10 avant');
end $$;
reset role;
select pg_temp.copie(jsonb_build_array(pg_temp.h(20, 'c2', 'p1', 'Bruno Lefèvre', 7.5)));
set role porte;
do $$ begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('F-CORR')), 'personne_un_chantier|DEUX|p1|DEUX', 'R2-10 le bon non validé suit');
  perform pg_temp.egal((select a.chantier_id from public.affectations_achats a where a.facture_id = pg_temp.id('F-BRUNO') order by a.ordre desc limit 1), pg_temp.id('UN'), 'R2-10 le chantier validé ne bouge pas');
end $$;

-- R2-14 (base) : un espace sans aucune heure ne voit rien et apprend comme avant.
do $$ declare v uuid; v_ch uuid; begin
  perform pg_temp.devant('espace-220b', 'alice@exemple.test');
  perform public.creer_agence_et_fournisseur(pg_temp.siren('7220001') || '00012', null, 'Fournisseur A', 'Agence A', 'Ville A', 'alice@exemple.test');
  v_ch := public.creer_chantier('Chantier CINQ', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test');
  v := pg_temp.fa('F-VIDE', jsonb_build_array(pg_temp.bon('PRIS PAR BRUNO', 20), pg_temp.bon('BRUNO', 20)));
  perform pg_temp.egal((select count(*)::int from public.v_personnes_lues_bons), 0, 'R2-14 aucune heure : aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.v_personnes_heures), 0, 'R2-14 aucune personne');
  perform pg_temp.aff(v, 'BL-2', v_ch);
  perform pg_temp.egal(pg_temp.noms_chantiers('bruno'), 1, 'R2-14 sans heures, le mot seul s''apprend comme avant');
end $$;

-- R2-12 : la liste exacte des colonnes (aucune heure, aucun coût, aucun taux, aucune absence).
reset role;
do $$
declare r record; v text;
begin
  for r in select * from (values
    ('v_personnes_lues_bons', 'espace_id,facture_id,bon_numero,endroit,texte_lu,raison,lien_id,personne_source,personne_ref,personne_nom,candidats,chantier_propose_id,chantiers_du_jour'),
    ('v_personnes_lues_factures', 'espace_id,facture_id,bon_numero,endroit,texte_lu,raison,lien_id,personne_source,personne_ref,personne_nom,candidats,chantier_propose_id,chantiers_du_jour'),
    ('v_personnes_heures', 'espace_id,source,ref,nom'),
    ('v_personnes_lues_retenues', 'espace_id,id,ecrit,fournisseur_id,fournisseur_nom,personne_source,personne_ref,personne_nom,mode_ia,retenu_le,nb_valides,nb_autres')) t(vue, colonnes) loop
    select string_agg(column_name, ',' order by ordinal_position) into v from information_schema.columns where table_schema = 'public' and table_name = r.vue;
    perform pg_temp.egal(v, r.colonnes, 'R2-12 colonnes de ' || r.vue);
  end loop;
end $$;

-- R2-19 : aucun droit aux robots, aux indicateurs ni à tous ; ni n8n ni robot pour le geste.
do $$
declare r text; o text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    foreach o in array array['v_personnes_heures', 'v_personnes_lues_bons', 'v_personnes_lues_factures', 'v_personnes_lues_retenues'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || o, 'select'), false, 'R2-19 ' || r || ' ' || o);
    end loop;
    perform pg_temp.egal(has_function_privilege(r, 'public.dire_personne_lue(uuid, text, text, text, uuid)', 'execute'), false, 'R2-19 geste ' || r);
    perform pg_temp.egal(has_function_privilege(r, 'public.personnes_lues_de_facture(uuid)', 'execute'), false, 'R2-19 lecture ' || r);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid in ('public.dire_personne_lue(uuid, text, text, text, uuid)'::regprocedure, 'public.personnes_lues_de_facture(uuid)'::regprocedure) and a.grantee = 0), 0, 'R2-19 rien à public (fonctions)');
  perform pg_temp.egal((select count(*)::int from pg_class c cross join lateral aclexplode(c.relacl) a
     where c.oid in ('public.v_personnes_heures'::regclass, 'public.v_personnes_lues_bons'::regclass, 'public.v_personnes_lues_factures'::regclass, 'public.v_personnes_lues_retenues'::regclass) and a.grantee = 0), 0, 'R2-19 rien à public (vues)');
end $$;
set role porte;
do $$ begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select * from public.personne_chantiers_du_jour(%L, %L, %L)', 'tiers', 'p1', pg_temp.j(20))), 'voie_refusee', 'R2-19 heures du jour : voie n8n refusée dans la base');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.dire_personne_lue(%L, %L, %L, %L, null)', pg_temp.id('F-BRUNO'), 'bon:BL-1', 'tiers', 'p1')), 'voie_refusee', 'R2-19 n8n refusé');
  -- Le deuxième espace ne voit rien du premier.
  perform pg_temp.devant('espace-220b', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_personnes_lues_retenues), 0, 'cloisonnement');
end $$;

-- Rejeu complet depuis 136 (comme l'installateur, une transaction par fichier), avec des liens « personne » retenus : il passe et les liens restent.
reset role;
select set_config('app.espace_id', 'espace-220', false);
create temp table avant220 as select id, case_code, cle, personne_ref, archive_le from public.noms_chantiers_lus;
do $$ begin perform pg_temp.egal((select count(*)::int from avant220 where case_code = 'personne' and archive_le is null) > 0, true, 'rejeu : un lien « personne » existe'); end $$;
begin;
\ir ../migrations/136_noms_chantiers_lus.sql
commit;
begin;
\ir ../migrations/137_carnets_hausses.sql
commit;
begin;
\ir ../migrations/138_factures_controles.sql
commit;
begin;
\ir ../migrations/139_bl_lectures.sql
commit;
begin;
\ir ../migrations/140_relecture_code_toute_facture.sql
commit;
begin;
\ir ../migrations/141_relecture_code_ligne_touchee.sql
commit;
begin;
\ir ../migrations/142_points_acquittes.sql
commit;
begin;
\ir ../migrations/143_corriger_sans_rouvrir.sql
commit;
begin;
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
commit;
begin;
\ir ../migrations/145_compter_sans_valider.sql
commit;
begin;
\ir ../migrations/146_carnets_reprise_par_espace.sql
commit;
begin;
\ir ../migrations/147_unites_imprimees.sql
commit;
begin;
\ir ../migrations/149_agence_par_le_depot.sql
commit;
begin;
\ir ../migrations/150_regroupement_suit_reference.sql
commit;
begin;
\ir ../migrations/151_relecture_depot.sql
commit;
begin;
\ir ../migrations/152_agence_depot_suite.sql
commit;
begin;
\ir ../migrations/153_reperes_bon_entier.sql
commit;
begin;
\ir ../migrations/154_reperes_champs_facture.sql
commit;
begin;
\ir ../migrations/155_rejetee_hors_prix_reference.sql
commit;
begin;
\ir ../migrations/156_negociation_porte.sql
commit;
begin;
\ir ../migrations/157_bl_liens.sql
commit;
begin;
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
commit;
begin;
\ir ../migrations/159_completer_siren_fournisseur.sql
commit;
begin;
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
commit;
begin;
\ir ../migrations/161_negocier_facture_non_rejetee.sql
commit;
begin;
\ir ../migrations/162_copie_message_enjeu_an.sql
commit;
begin;
\ir ../migrations/163_proposition_negociation.sql
commit;
begin;
\ir ../migrations/164_copie_comptee_hors_avoir.sql
commit;
begin;
\ir ../migrations/165_vitesse_negociation.sql
commit;
begin;
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
commit;
begin;
\ir ../migrations/167_chantier_suit_liste.sql
commit;
begin;
\ir ../migrations/169_plancher_sans_carnet.sql
commit;
begin;
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
commit;
begin;
\ir ../migrations/173_prix_de_reference_negocie.sql
commit;
begin;
\ir ../migrations/174_favoris_articles.sql
commit;
begin;
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
commit;
begin;
\ir ../migrations/176_regroupement_unite_retiree.sql
commit;
begin;
\ir ../migrations/177_memoire_choix_ia.sql
commit;
begin;
\ir ../migrations/178_etoile_par_lien.sql
commit;
begin;
\ir ../migrations/179_bons_deja_factures.sql
commit;
begin;
\ir ../migrations/180_bl_ecritures_main.sql
commit;
begin;
\ir ../migrations/181_comptes_achats.sql
commit;
begin;
\ir ../migrations/182_controles_passes_base_neuve.sql
commit;
begin;
\ir ../migrations/183_nom_chantier_pas_une_personne.sql
commit;
begin;
\ir ../migrations/185_etiquette_calcul.sql
commit;
begin;
\ir ../migrations/186_compte_du_fournisseur.sql
commit;
begin;
\ir ../migrations/187_rentabilite_socle.sql
commit;
begin;
\ir ../migrations/188_courrier_motif_sans_suite.sql
commit;
begin;
\ir ../migrations/189_facture_main_compte.sql
commit;
begin;
\ir ../migrations/190_memoire_categories.sql
commit;
begin;
\ir ../migrations/191_facture_main_oui_comptee.sql
commit;
begin;
\ir ../migrations/192_corriger_premiere_facture.sql
commit;
begin;
\ir ../migrations/193_meme_facture_hors_taxe.sql
commit;
begin;
\ir ../migrations/194_joindre_pdf_facture_main.sql
commit;
begin;
\ir ../migrations/195_rapport_achats_categories.sql
commit;
begin;
\ir ../migrations/196_facture_main_controles.sql
commit;
begin;
\ir ../migrations/197_automatique_categories.sql
commit;
begin;
\ir ../migrations/198_deux_factures_differentes.sql
commit;
begin;
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
commit;
begin;
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
commit;
begin;
\ir ../migrations/201_tresorerie_assistant.sql
commit;
begin;
\ir ../migrations/202_controles_agence.sql
commit;
begin;
\ir ../migrations/203_rapport_categories_factures.sql
commit;
begin;
\ir ../migrations/204_factures_avancement_etape.sql
commit;
begin;
\ir ../migrations/205_un_passage_ou_rejeu.sql
commit;
begin;
\ir ../migrations/206_supprimer_avec_trace.sql
commit;
begin;
\ir ../migrations/207_logiciel_chantier.sql
commit;
begin;
\ir ../migrations/208_heures_saisies.sql
commit;
begin;
\ir ../migrations/209_envois_tiers.sql
commit;
begin;
\ir ../migrations/210_parts_et_statut_chantier.sql
commit;
begin;
\ir ../migrations/211_echeances.sql
commit;
begin;
\ir ../migrations/212_marge_retour_autonome.sql
commit;
begin;
\ir ../migrations/213_chantier_client_fiche.sql
commit;
begin;
\ir ../migrations/214_visites.sql
commit;
begin;
\ir ../migrations/215_mode_emploi_echeances.sql
commit;
begin;
\ir ../migrations/216_etoile_echeances.sql
commit;
begin;
\ir ../migrations/217_lecture_factures_sans_n8n.sql
commit;
begin;
\ir ../migrations/218_visites_assistant.sql
commit;
begin;
\ir ../migrations/219_creer_chantier_tiers.sql
commit;
begin;
\ir ../migrations/220_personne_lue_sur_bon.sql
commit;
reset role;
select set_config('app.espace_id', 'espace-220', false);
do $$ begin
  perform pg_temp.egal((select count(*)::int from (select id, case_code, cle, personne_ref, archive_le from public.noms_chantiers_lus except select * from avant220) x), 0, 'rejeu : aucune ligne changée');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus), (select count(*)::int from avant220), 'rejeu : même nombre de lignes');
  perform pg_temp.egal(pg_get_constraintdef((select oid from pg_constraint where conname = 'noms_chantiers_lus_un_choix' and conrelid = 'public.noms_chantiers_lus'::regclass)) like '%personne%', true, 'rejeu : la règle « un choix » reste celle de 220');
end $$;

-- Puis le retour arrière et la remise en service.
\ir ../scripts/220-revenir.sql
\ir ../scripts/220-revenir.sql
select set_config('app.espace_id', 'espace-220', false);
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_personnes_lues_bons') is null, true, 'retour : vues retirées');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus where case_code = 'personne' and archive_le is null), 0, 'retour : liens archivés, jamais supprimés');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus where case_code = 'personne') > 0, true, 'retour : les lignes restent');
end $$;
\ir ../migrations/220_personne_lue_sur_bon.sql
set role porte;
do $$ begin
  perform pg_temp.devant('espace-220', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('F-CORR')), 'personne_inconnue|-|p1|-', 'après retour puis 220 : la fonction revient, sans lien');
end $$;
reset role;
\echo 220 : tout est vert
