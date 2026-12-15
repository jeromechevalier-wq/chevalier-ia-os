-- C4 (hors série, 15/12/2026 ; pas un numéro de migration) : le rapport de reprise `scripts/C4-rapport-suggestions-coefficient.sql` est en LECTURE SEULE et ses verdicts
-- sont justes. Jeu INVENTÉ (espace-a, alice@exemple.test) : un article interne « Ciment gris » en kg, un article validé à 0,40 €/kg (sac de 25 kg à 10 €, coefficient 0,04),
-- un sac de 25 kg à 10 € suggéré avec le coefficient INVERSÉ (25 : 250 €/kg), un sac de 35 kg à 14 € suggéré dans le bon sens (0,0285714 : 0,40 €/kg),
-- et deux sacs de plâtre suggérés sans aucun validé pour comparer. Chaque message d'erreur commence par « C4c.11 ».
\ir aides.inc

-- Une facture acceptée de plus, par les chemins normaux (comme peupler) : le robot la range avec ses lignes, une personne l'accepte.
create or replace function pg_temp.facture_c4(p_four uuid, p_ag uuid, p_ch uuid, p_numero text, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_qui text := 'alice-marqa@exemple.test'; v_f uuid; v_c uuid; v_role text := current_user;
  v_siren text := (select f.siren from public.fournisseurs f where f.id = p_four);
begin
  perform pg_temp.robot(v_qui);
  insert into public.courriels_recus (client, boite, workflow, email_message_id, expediteur, sujet, resultat)
  values ('client-marqa', 'factures@exemple.test', 'lecture', '<' || p_numero || '@exemple.test>', 'compta@exemple.test', 'Facture ' || p_numero, 'accepte')
  returning id into v_c;
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, email_message_id, courriel_id, fichier_path, extraction)
  values ('Fournisseur MARQA', p_numero, date '2026-11-03', 100, 20, 120, '<' || p_numero || '@exemple.test>', v_c, 'factures/' || p_numero || '.pdf',
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  update public.factures set statut = 'acceptee', etablissement_id = p_ag, chantier_id = p_ch, decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
  return v_f;
end $$;
create or replace function pg_temp.ligne_c4(p_ref text, p_designation text, p_prix numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_designation, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', p_prix, 'montant_ht', p_prix, 'taux_tva', 20)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7490001');
create temp table c4 (nom text primary key, id uuid);
grant select, insert on ids_a, c4 to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select pg_temp.facture_c4(fournisseur_id, agence_id, chantier_id, 'F-C4', jsonb_build_array(
  pg_temp.ligne_c4('C4-OK', 'Ciment valide sac 25 kg', 10), pg_temp.ligne_c4('C4-INV', 'Ciment gris sac 25 kg', 10),
  pg_temp.ligne_c4('C4-JUS', 'Ciment fort sac 35 kg', 14), pg_temp.ligne_c4('C4-PL1', 'Platre sac 10 kg', 8), pg_temp.ligne_c4('C4-PL2', 'Platre sac 20 kg', 15)))
  from ids_a;
insert into c4 select x.nom, a.id from (values ('ok', 'C4-OK'), ('inv', 'C4-INV'), ('jus', 'C4-JUS'), ('pl1', 'C4-PL1'), ('pl2', 'C4-PL2')) x(nom, ref)
  join public.articles_fournisseur a on a.reference = x.ref;
insert into c4 values ('ciment', public.creer_article_reference('Ciment gris', 'kg', 'alice-marqa@exemple.test'));
select public.valider_rapprochement((select id from c4 where nom = 'ok'), (select id from c4 where nom = 'ciment'), 0.04, 'alice-marqa@exemple.test');
select public.suggerer_groupe_rapprochement('Ciment gris', 'kg', jsonb_build_array(
  jsonb_build_object('article_fournisseur_id', (select id from c4 where nom = 'inv'), 'coefficient', 25),
  jsonb_build_object('article_fournisseur_id', (select id from c4 where nom = 'jus'), 'coefficient', 0.0285714)), 'alice-marqa@exemple.test');
select public.suggerer_groupe_rapprochement('Platre gris', 'kg', jsonb_build_array(
  jsonb_build_object('article_fournisseur_id', (select id from c4 where nom = 'pl1'), 'coefficient', 10),
  jsonb_build_object('article_fournisseur_id', (select id from c4 where nom = 'pl2'), 'coefficient', 0.05)), 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from c4 where id is not null), 6, 'C4c.11 : le jeu est en place (5 articles, 1 article interne)');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where valide_le is null and suggere_par_ia), 4, 'C4c.11 : 4 suggestions de l''IA en attente');
  perform pg_temp.egal((select round(prix_unite_reference, 4) from public.v_td_prix_lignes where article_fournisseur_id = (select id from c4 where nom = 'ok')), 0.4000,
                       'C4c.11 : le validé est à 0,40 €/kg (prix × coefficient)');
  perform pg_temp.egal((select origine_rapprochement from public.v_td_prix_lignes where article_fournisseur_id = (select id from c4 where nom = 'ok')), 'valide',
                       'C4c.11 : origine_rapprochement d''un article validé = valide');
end $$;

-- Relecture Fable : la lecture des prix validés du serveur (SQL_PRIX_VALIDES de functions/src/base/suggestions-articles.js), jouée sur son TEXTE EXACT (un test Node vérifie
-- que la ligne « prepare » ci-dessous est identique à la constante), sous le rôle de la porte, rend les mêmes prix que la vue v_td_prix_lignes (origine « valide »).
prepare c4_prix(uuid[]) as select distinct on (r.article_fournisseur_id) r.article_reference_id, ((l.montant_ht / nullif(l.quantite, 0::numeric)) * r.coefficient)::float8 as prix_ramene from public.rapprochements_articles r join public.lignes_facture l on l.article_fournisseur_id = r.article_fournisseur_id and l.quantite > 0 and l.montant_ht > 0 join public.v_td_factures vf on vf.facture_id = l.facture_id where r.valide_le is not null and r.article_reference_id = any($1::uuid[]) and vf.statut = 'acceptee' and vf.type_document = 'facture' and not vf.date_future order by r.article_fournisseur_id, vf.date_ref desc, l.id;
select array_agg(id)::text as c4_refs from public.articles_reference \gset
create temp table c4_prix_serveur as execute c4_prix(:'c4_refs');
create temp table c4_prix_vue as select distinct on (l.article_fournisseur_id) l.article_reference_id, l.prix_unite_reference::float8 as prix_ramene from public.v_td_prix_lignes l
  where l.origine_rapprochement = 'valide' order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id;
do $$ begin
  perform pg_temp.egal((select count(*)::int from c4_prix_serveur), 2, 'C4c.11 : deux articles validés (celui du jeu et celui de peupler)');
  perform pg_temp.egal((select count(*)::int from (select * from c4_prix_serveur except select * from c4_prix_vue) x), 0, 'C4c.11 : la requête du serveur ne rend rien que la vue ne rende');
  perform pg_temp.egal((select count(*)::int from (select * from c4_prix_vue except select * from c4_prix_serveur) x), 0, 'C4c.11 : la vue ne rend rien que la requête du serveur ne rende');
  perform pg_temp.egal((select round(prix_ramene::numeric, 4) from c4_prix_serveur where article_reference_id = (select id from c4 where nom = 'ciment')), 0.4000, 'C4c.11 : 0,40 €/kg par la requête du serveur');
  perform pg_temp.egal((select count(*)::int from c4_prix_serveur where article_reference_id = (select id from c4 where nom = 'ciment')), 1, 'C4c.11 : seulement les validés (les suggestions n''y sont pas)');
end $$;
deallocate c4_prix;

-- Le rapport, joué TEL QUEL dans une transaction en lecture seule (sous le rôle de la porte, l'espace posé) ; sa sortie est écrite dans un fichier puis relue.
\pset format unaligned
\pset tuples_only on
\pset fieldsep '|'
\set fichier `mktemp`
begin transaction read only;
\o :fichier
\ir ../scripts/C4-rapport-suggestions-coefficient.sql
\o
commit;
\set sortie `cat :'fichier'`
\set rien `rm -f :'fichier'`
reset role;
create temp table c4_sortie as select :'sortie'::text as t;
\pset tuples_only off
\pset format aligned

do $$
declare v_t text := (select t from c4_sortie); v_l text; v_c text[]; v_verdicts jsonb := '{}'::jsonb; n int := 0;
begin
  foreach v_l in array regexp_split_to_array(v_t, E'\n') loop
    continue when btrim(v_l) = '';
    v_c := string_to_array(v_l, '|');
    perform pg_temp.egal(array_length(v_c, 1), 11, 'C4c.11 : 11 colonnes par ligne (' || v_l || ')');
    v_verdicts := v_verdicts || jsonb_build_object(v_c[3], v_c[11]);
    n := n + 1;
    if v_c[3] = 'Ciment gris sac 25 kg' then
      perform pg_temp.egal(v_c[5]::numeric, 25::numeric, 'C4c.11 : coefficient actuel');
      perform pg_temp.egal(v_c[6]::numeric, 0.04::numeric, 'C4c.11 : 1 ÷ coefficient');
      perform pg_temp.egal(v_c[8]::numeric, 250::numeric, 'C4c.11 : prix ramené actuel (10 × 25)');
      perform pg_temp.egal(v_c[9]::numeric, 0.4::numeric, 'C4c.11 : prix ramené si inversé (10 ÷ 25)');
      perform pg_temp.egal(v_c[10]::numeric, 0.4::numeric, 'C4c.11 : médiane des validés');
    end if;
    if v_c[3] like 'Platre%' then
      perform pg_temp.egal(v_c[10], '', 'C4c.11 : aucun validé pour comparer : médiane vide (null)');
    end if;
  end loop;
  perform pg_temp.egal(n, 4, 'C4c.11 : 4 lignes (les suggestions en attente au coefficient différent de 1 ; jamais le validé)');
  perform pg_temp.egal(v_verdicts ->> 'Ciment gris sac 25 kg', 'inverse_probable', 'C4c.11 : le sac de 25 kg avec c = 25 est un inverse probable');
  perform pg_temp.egal(v_verdicts ->> 'Ciment fort sac 35 kg', 'semble_juste', 'C4c.11 : le sac de 35 kg avec c = 0,0285714 semble juste');
  perform pg_temp.egal(v_verdicts ->> 'Platre sac 10 kg', 'a_verifier', 'C4c.11 : sans validé pour comparer : à vérifier');
  perform pg_temp.egal(v_verdicts ->> 'Platre sac 20 kg', 'a_verifier', 'C4c.11 : sans validé pour comparer : à vérifier (2)');
end $$;

-- Rien n'a été écrit : les suggestions gardent leur coefficient.
do $$ begin
  perform pg_temp.egal((select coefficient from public.rapprochements_articles where article_fournisseur_id = (select id from c4 where nom = 'inv')), 25::numeric,
                       'C4c.11 : le rapport n''a rien recalculé');
end $$;
