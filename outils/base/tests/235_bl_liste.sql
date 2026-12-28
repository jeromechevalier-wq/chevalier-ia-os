-- 235 : LA LISTE « BONS DE LIVRAISON » (fonction bl_liste, vue v_bl_liste). Données INVENTÉES seulement (« Fournisseur 1 », exemple.test, factures à 100 €). Chaque message commence par son critère (spec, §7) :
--   B3 la fonction rend la vue, triée ; B4 une ligne par bon visible, avec ce que la saisie a donné ; B5 la facture : liée, à valider, pas encore arrivée, toujours comme v_bl_rapprochement ;
--   B6 un bon supprimé sort de la liste, remis il revient ; B7 droits (porte seulement) et autre espace ; B8 rejeu et retour arrière.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
do $$
declare v uuid; q text := 'alice@exemple.test';
begin
  insert into p157 values ('FO1', (select f.id from public.fournisseurs f where f.nom = 'Fournisseur 1'));
  select agence_id into v from public.creer_agence_et_fournisseur(null, pg_temp.siren('7100003'), 'Fournisseur Trois', 'Agence unique', 'Centre', q); insert into p157 values ('AG3', v);
  insert into p157 values ('FO3', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  insert into p157 values ('CH', public.creer_chantier('Chantier 235', null, null, null, 50000, 'en_cours', null, null, q));
end $$;

-- l(nom) : ce que la liste dit d'un bon : « numéro|fournisseur|date|agence|chantier|HT|état|facture|fichier|saisi ».
create or replace function pg_temp.l(p_bl text) returns text language sql as $$
  select coalesce(v.numero, '-') || '|' || coalesce(v.fournisseur, '-') || '|' || coalesce(v.date_bon::text, '-') || '|' || coalesce(v.agence, '-') || '|' || coalesce(v.chantier, '-') || '|'
         || coalesce(v.montant_ht::text, '-') || '|' || v.etat_facture || '|' || coalesce(v.facture_numero, '-') || '|' || v.a_fichier || '|' || v.saisi_main
    from public.v_bl_liste v where v.bl_recu_id = pg_temp.id(p_bl) $$;
-- pareil() : pour CHAQUE bon de la liste, l'état dit par la liste est celui du rapprochement (lié, sinon proposé, sinon rien).
create or replace function pg_temp.pareil() returns text language sql as $$
  select coalesce(string_agg(coalesce(v.numero, '?') || ':' || v.etat_facture || '≠' || a.attendu, ', ' order by v.numero), 'pareil')
    from public.v_bl_liste v
   cross join lateral (select case when exists (select 1 from public.v_bl_rapprochement x where x.bl_recu_id = v.bl_recu_id and x.sens = 'lie') then 'liee'
                                   when exists (select 1 from public.v_bl_rapprochement x where x.bl_recu_id = v.bl_recu_id and x.sens = 'propose') then 'a_valider'
                                   else 'pas_arrivee' end as attendu) a
   where a.attendu <> v.etat_facture $$;
grant execute on function pg_temp.l(text), pg_temp.pareil() to public;

do $$
declare r jsonb;
begin
  -- Dates de 2026 : la saisie refuse une date à plus de 400 jours dans l'avenir (les aides datent leurs factures de 2032).
  perform pg_temp.fa('F1', pg_temp.bons('101', '102'), p_date => '2026-03-10');
  perform pg_temp.fa('F2', pg_temp.bons('201'), p_date => '2026-03-10');

  -- B4 : cas vide, puis une ligne par bon.
  perform pg_temp.egal((select count(*)::int from public.v_bl_liste), 0, 'B4 : aucun bon : liste vide');
  r := public.saisir_bon_main(pg_temp.id('FO1'), 'BL 101', '2026-03-02', null, pg_temp.id('CH'), 80, 96); insert into p157 values ('m101', (r ->> 'bl_recu_id')::uuid);
  r := public.saisir_bon_main(pg_temp.id('FO3'), '900', '2026-03-03');                                     insert into p157 values ('m900', (r ->> 'bl_recu_id')::uuid);
  perform pg_temp.bl('s201', '201', p_date => '2026-03-01');
  perform pg_temp.bl('s777', '777', p_date => '2026-03-01');
  perform pg_temp.bl('s000', null);   -- un scan pas encore lu
  perform pg_temp.egal((select count(*)::int from public.v_bl_liste), 5, 'B4 : une ligne par bon');
  perform pg_temp.egal(pg_temp.l('m101'), 'BL 101|Fournisseur 1|2026-03-02|-|Chantier 235|80.00|a_valider|F1|false|true', 'B4 B5 : bon saisi, proposé à la facture qui le cite');
  perform pg_temp.egal(pg_temp.l('m900'), '900|Fournisseur Trois|2026-03-03|Agence unique|-|-|pas_arrivee|-|false|true', 'B4 B5 : bon saisi, son agence unique, aucune facture');
  perform pg_temp.egal(pg_temp.l('s201'), '201|Fournisseur 1|2026-03-01|-|-|-|a_valider|F2|true|false', 'B4 B5 : bon scanné : ni agence, ni chantier, ni montant ; proposé');
  perform pg_temp.egal(pg_temp.l('s777'), '777|Fournisseur 1|2026-03-01|-|-|-|pas_arrivee|-|true|false', 'B5 : aucune facture ne le cite');
  perform pg_temp.egal(pg_temp.l('s000'), '-|-|-|-|-|-|pas_arrivee|-|true|false', 'B4 : un scan pas encore lu est dans la liste, sans numéro');
  perform pg_temp.egal((select v.fournisseur_id = pg_temp.id('FO1') from public.v_bl_liste v where v.bl_recu_id = pg_temp.id('s201')), true, 'B4 : le fournisseur d''un bon scanné est retrouvé par son SIREN');
  perform pg_temp.egal(pg_temp.pareil(), 'pareil', 'B5 : la liste dit comme le rapprochement');
  -- B3 : la fonction rend les mêmes rangées que la vue, le bon reçu le plus récemment d'abord.
  perform pg_temp.egal((select count(*)::int from (select to_jsonb(f) from public.bl_liste() f except select to_jsonb(v) from public.v_bl_liste v) x), 0, 'B3 : la fonction rend les rangées de la vue');
  perform pg_temp.egal((select count(*)::int from public.bl_liste()), 5, 'B3 : toutes les rangées');
  perform pg_temp.egal((select array_agg(f.bl_recu_id order by o) = array_agg(f.bl_recu_id order by f.recu_le desc, f.bl_recu_id) from public.bl_liste() with ordinality f(bl_recu_id, recu_le, numero, date_bon, numero_origine, etat_lecture, a_fichier, saisi_main, fournisseur_id, fournisseur, agence_id, agence, chantier_id, chantier, montant_ht, montant_ttc, etat_facture, facture_id, facture_numero, nb_factures_liees, nb_factures_a_valider, o)), true, 'B3 : le plus récemment reçu d''abord');

  -- B5 : lié par une personne : le numéro de la facture, plus « à valider ». Refusé : plus proposé.
  perform pg_temp.egal(pg_temp.lier('F1', '101', 'm101') ->> 'sens', 'lie', 'B5 : le geste d''une personne');
  perform pg_temp.egal(split_part(pg_temp.l('m101'), '|', 7) || '|' || split_part(pg_temp.l('m101'), '|', 8), 'liee|F1', 'B5 : lié : le numéro de sa facture');
  perform pg_temp.refuser('F2', '201', 's201');
  perform pg_temp.egal(split_part(pg_temp.l('s201'), '|', 7), 'pas_arrivee', 'B5 : refusé : plus à valider');
  perform pg_temp.egal((select v.nb_factures_liees || '/' || v.nb_factures_a_valider from public.v_bl_liste v where v.bl_recu_id = pg_temp.id('m101')), '1/0', 'B5 : les comptes');
  perform pg_temp.egal(pg_temp.pareil(), 'pareil', 'B5 : après les gestes, toujours comme le rapprochement');

  -- B6 : supprimé, il sort ; remis, il revient.
  perform public.supprimer_bl(pg_temp.id('s777'), 'Essai', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_bl_liste where bl_recu_id = pg_temp.id('s777')), 0, 'B6 : un bon supprimé sort de la liste');
  perform public.remettre_bl(pg_temp.id('s777'), 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_bl_liste where bl_recu_id = pg_temp.id('s777')), 1, 'B6 : remis, il revient');
end $$;
reset role;

-- B7 : la porte seulement ; aucun robot, ni les indicateurs.
do $$ declare r text; begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_bl_liste', 'select') and has_function_privilege('porte', 'public.bl_liste()', 'execute'), true, 'B7 : la porte lit la liste');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_bl_liste', 'select') or has_function_privilege(r, 'public.bl_liste()', 'execute'), false, 'B7 : ' || r || ' ne lit pas la liste');
  end loop;
  perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = 'public.bl_liste()'::regprocedure), false, 'B7 : la fonction tourne sous les droits de qui appelle');
end $$;
-- L'autre espace ne voit aucun bon.
select pg_temp.devant('espace-b');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bl_liste) + (select count(*)::int from public.bl_liste()), 0, 'B7 : l''autre espace ne voit aucun bon');
end $$;
reset role;

-- B8 : rejeu, retour arrière deux fois, réinstallation. Aucune ligne touchée.
select pg_temp.entrer('espace-a', 'migration');
create temp table avant235 as select (select count(*)::int from public.achats_bl_recus) as n, (select count(*)::int from public.achats_bl_liens) as l;
\ir ../migrations/235_bl_liste.sql
\ir ../scripts/235-revenir.sql
\ir ../scripts/235-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_bl_liste') is null and to_regprocedure('public.bl_liste()') is null, true, 'B8 : la fonction et la vue sont retirées');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus) || '/' || (select count(*)::int from public.achats_bl_liens), (select n || '/' || l from avant235), 'B8 : aucune ligne touchée');
end $$;
\ir ../migrations/235_bl_liste.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.bl_liste()), 5, 'B8 : réinstallée, la liste revient');
  perform pg_temp.egal(pg_temp.pareil(), 'pareil', 'B8 : et dit toujours comme le rapprochement');
end $$;
reset role;
