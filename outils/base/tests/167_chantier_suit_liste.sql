-- 167 : LE CHANTIER DE LA FACTURE SUIT LA LISTE « TOUTE LA FACTURE » (migration 167). Données INVENTÉES seulement. « node outils/base/tester.js --seul 167 », et avec --comme-cloudsql.
-- CL-1 facture à traiter : chantier, Stock, Aucun chantier, « À choisir » ; une réponse par geste (pas de miroir en double) ; CL-2 valider l'agence garde le chantier choisi, même fermé
-- depuis ; un autre chantier donné à la validation gagne ; CL-3 agence validée : chaque choix, la lecture par chantier_id, l'assistant ; CL-4 un bon, une ligne ou une catégorie n'y touche
-- pas ; CL-5 le garde-fou refuse toute autre valeur ; facture rejetée figée ; CL-6 relier et changer marchent toujours, puis la liste gagne ; CL-7 rouvrir ; CL-8 la répartition reste
-- juste ; CL-9 droits, rejeu, retour arrière, comptage, rattrapage (essai puis écriture).
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';
reset role;
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
-- Le detail de l'erreur d'une requête (« ok » si elle passe ; « sqlstate:… » si l'erreur n'a pas de detail).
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
create temp table p100 (nom text primary key, id uuid);
grant select, insert, update on p100 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p100 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p100 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Une ligne de facture (prix unitaire calculé ; quantité ou montant vides permis).
create or replace function pg_temp.lg(p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, lignes, bons, en-tête, type) : une facture « à valider » lue par le robot (un scan avec extraction : lignes_lues = les montants des lignes, bons), puis ses lignes.
-- p_lignes vide = facture sans lignes. En-tête vide = la somme des lignes.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_bons jsonb default null, p_entete numeric default null, p_type text default 'facture') returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(coalesce(p_lignes, '[]')) x;
  v_m := coalesce(p_entete, v_m);
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, v_m, 0, v_m, p_type,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7100001' else '7100002' end)))
          || case when p_lignes is null then '{}'::jsonb
                  else jsonb_build_object('lignes_lues', (select coalesce(jsonb_agg(x -> 'montant_ht' order by o), '[]') from jsonb_array_elements(p_lignes) with ordinality y(x, o))) end
          || case when p_bons is null then '{}'::jsonb else jsonb_build_object('bons', p_bons) end)
  returning id into v_f;
  if p_lignes is not null then perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n'); end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.bon(p_num text, p_de int, p_a int) returns jsonb language sql as $$
  select jsonb_build_object('numero', p_num, 'premiere_ligne', p_de, 'derniere_ligne', p_a)
$$;
create or replace function pg_temp.accepter(p_facture uuid, p_chantier uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG'), chantier_id = p_chantier,
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
-- L'ordre courant d'un endroit (null = rien de posé), lu comme l'écran le lira.
create or replace function pg_temp.ordre(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_q and e.niveau = p_niveau
     and e.bon_numero is not distinct from p_bon and e.ligne_id is not distinct from p_ligne
$$;
-- aff(...) : affecter comme l'écran (ordre_vu et chantier_id_vu lus juste avant), au nom de la personne de la session.
create or replace function pg_temp.aff(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid, p_reponse text,
                                       p_ch uuid default null, p_cat text default null, p_parts jsonb default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, p_q, p_niveau, p_bon, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, p_parts,
                                 pg_temp.ordre(p_f, p_q, p_niveau, p_bon, p_ligne), (select i.chantier_id from public.factures_identite i where i.id = p_f),
                                 current_setting('app.utilisateur'))
$$;
-- Le texte SQL d'un appel à aff (pour doit_echouer / detail_de).
create or replace function pg_temp.aff_sql(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid, p_reponse text,
                                           p_ch uuid default null, p_cat text default null, p_parts jsonb default null) returns text language sql as $$
  select format('select pg_temp.aff(%L, %L, %L, %L, %L, %L, %L, %L, %L)', p_f, p_q, p_niveau, p_bon, p_ligne, p_reponse, p_ch, p_cat, p_parts)
$$;
create or replace function pg_temp.ch(p_f uuid) returns text language sql as $$
  select coalesce((select split_part(p.nom, '/', 2) from public.factures_identite i join p100 p on p.id = i.chantier_id where i.id = p_f), '-')
$$;
create or replace function pg_temp.nb(p_f uuid) returns bigint language sql as $$ select count(*) from public.affectations_achats a where a.facture_id = p_f $$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select public.statut_de_facture(p_f)::text $$;
create or replace function pg_temp.decider(p_f uuid, p_ch uuid) returns void language sql as $$
  select public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), p_ch, null, null, current_setting('app.utilisateur'))
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l jsonb := jsonb_build_array(pg_temp.lg('L1', 1, 100), pg_temp.lg('L2', 1, 100)); v_b jsonb := jsonb_build_array(pg_temp.bon('BL1', 1, 1), pg_temp.bon('BL2', 2, 2));
        n text; q text := current_setting('app.utilisateur'); r jsonb; f uuid; a uuid; b uuid;
begin
  perform pg_temp.garder('AG', (select x.agence_id from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7100001')), null, 'Fournisseur A', 'Agence A', 'Ville', q) x));
  foreach n in array array['A', 'B', 'C'] loop
    perform pg_temp.garder(n, public.creer_chantier('Chantier ' || n, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, q));
  end loop;
  a := pg_temp.id('A'); b := pg_temp.id('B');

  -- CL-1
  f := pg_temp.fa('F1', v_l, v_b);
  r := pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a);
  perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-1 : à traiter, le chantier suit');
  perform pg_temp.egal(pg_temp.nb(f), 1::bigint, 'CL-1 : une seule réponse, pas de miroir');
  perform pg_temp.egal((r ->> 'ordre')::bigint, pg_temp.ordre(f, 'ou', 'facture', null, null), 'CL-1 : l''ordre rendu est le dernier');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'stock');      perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-1 : Stock vide le chantier');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', b); perform pg_temp.egal(pg_temp.ch(f), 'B', 'CL-1 : puis B');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'aucun');      perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-1 : Aucun chantier vide');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'a_choisir');  perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-1 : À choisir vide');
  perform pg_temp.egal(pg_temp.nb(f), 6::bigint, 'CL-1 : une réponse par geste');

  -- CL-2 : la validation de l'agence envoie « sans chantier » (l'écran) : le choix reste ; même si le chantier a été fermé entre-temps.
  f := pg_temp.fa('F2', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a);
  perform pg_temp.decider(f, null);
  perform pg_temp.egal(pg_temp.statut(f) || ':' || pg_temp.ch(f), 'acceptee:A', 'CL-2 : l''agence validée, le chantier reste');
  f := pg_temp.fa('F2b', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a);
  perform pg_temp.decider(f, b);
  perform pg_temp.egal(pg_temp.ch(f) || ':' || (select e.origine from public.v_affectation_endroits e where e.facture_id = f and e.question = 'ou' and e.niveau = 'facture'), 'B:cadre_chantier',
                       'CL-2 : un autre chantier donné à la validation gagne (miroir de 100)');
  f := pg_temp.fa('F2c', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', pg_temp.id('C'));
  perform public.modifier_chantier(pg_temp.id('C'), '{"statut": "termine"}'::jsonb, q);
  perform pg_temp.decider(f, null);
  perform pg_temp.egal(pg_temp.statut(f) || ':' || pg_temp.ch(f), 'acceptee:C', 'CL-2 : chantier fermé depuis, la validation passe');
  f := pg_temp.fa('F2d', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'stock');
  perform pg_temp.decider(f, null);
  perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-2 : Stock reste sans chantier');

  -- CL-3 : agence validée, sans chantier (le cas de l'ancien bouton « Relier »), puis chaque changement (l'ancien « Changer de chantier »).
  f := pg_temp.fa('F3', v_l, v_b);
  perform pg_temp.decider(f, null);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a); perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-3 : relier par la liste');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', b); perform pg_temp.egal(pg_temp.ch(f), 'B', 'CL-3 : changer par la liste');
  perform pg_temp.egal((select count(*) from public.factures x where x.id = f and x.chantier_id = b), 1::bigint, 'CL-3 : lue par le filtre des chantiers');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'stock');       perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-3 : Stock vide');
  perform pg_temp.voie('assistant:claude');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a); perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-3 : l''assistant, même porte');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'aucun');       perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-3 : l''assistant, Aucun chantier');
  perform pg_temp.voie('ecran');
  perform pg_temp.egal(pg_temp.nb(f), 5::bigint, 'CL-3 : une réponse par geste');
  -- Facture sans aucune ligne.
  f := pg_temp.fa('F3b', null, null, 100);
  perform pg_temp.decider(f, null);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a); perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-3 : sans ligne');

  -- CL-4
  f := pg_temp.fa('F4', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'bon', 'BL1', null, 'chantier', a);
  perform pg_temp.aff(f, 'ou', 'ligne', null, pg_temp.lig(f, 2), 'chantier', b);
  perform pg_temp.aff(f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux');
  perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-4 : bon, ligne et catégorie n''écrivent pas le chantier de la facture');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', b);
  perform pg_temp.aff(f, 'ou', 'bon', 'BL1', null, 'stock');
  perform pg_temp.egal(pg_temp.ch(f), 'B', 'CL-4 : et ne le retirent pas');

  -- CL-5
  f := pg_temp.id('F3');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = %L where id = %L', b, f)), 'facture_decidee_figee', 'CL-5 : une autre valeur que la réponse');
  f := pg_temp.id('F2');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = %L where id = %L', b, f)), 'facture_decidee_figee', 'CL-5 : un autre chantier');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = null where id = %L', f)), 'ok', 'CL-5 : vider alors que la réponse dit A : sans effet');
  perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-5 : le chantier de la réponse reste');

  -- CL-6
  f := pg_temp.fa('F6', v_l, v_b);
  perform pg_temp.decider(f, null);
  perform public.relier_facture_chantier(f, a, q);                    perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-6 : relier marche');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = null where id = %L', f)), 'facture_decidee_figee', 'CL-6 : sans réponse, le chantier ne se vide pas');
  perform public.changer_chantier_facture(f, a, b, q);                perform pg_temp.egal(pg_temp.ch(f), 'B', 'CL-6 : changer marche');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'stock');       perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-6 : puis Stock vide');
  perform public.relier_facture_chantier(f, a, q);
  perform pg_temp.egal(pg_temp.ch(f) || ':' || (select string_agg(distinct v.ou || ':' || split_part(p.nom, '/', 2), ',') from public.v_affectation_lignes v join p100 p on p.id = v.chantier_id where v.facture_id = f),
                       'A:chantier:A', 'CL-6 : relier après Stock, les lignes suivent');

  -- CL-7
  f := pg_temp.id('F2');
  perform public.rouvrir_facture(f, 'Essai de réouverture', q);
  perform pg_temp.egal(pg_temp.statut(f) || ':' || pg_temp.ch(f), 'a_valider:A', 'CL-7 : rouverte, la réponse vaut toujours, le chantier aussi');
  f := pg_temp.fa('F7', v_l, v_b);
  perform pg_temp.decider(f, a);
  perform public.rouvrir_facture(f, 'Essai de réouverture', q);
  perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-7 : sans réponse, rouvrir vide comme avant');
  -- Rejetée : figée.
  f := pg_temp.fa('F7b', v_l, v_b);
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', a);
  perform public.decider_facture(f, 'refuser', null, null, 'Essai de rejet', null, q);
  perform pg_temp.egal(pg_temp.ch(f), 'A', 'CL-5 : rejetée, le chantier choisi reste');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'facture', null, null, 'stock')), 'facture_refusee', 'CL-5 : rejetée, rien ne change');
end $$;
reset role;

-- CL-8
select pg_temp.egal((select count(*) from public.v_affectations_reparties_ecarts), 0::bigint, 'CL-8 : aucune répartition en écart');

-- CL-9 : droits ; rejeu ; retour arrière ; comptage ; rattrapage.
do $$ begin
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.chantier_suit_reponse(uuid, uuid)', 'execute') or has_function_privilege('indicateurs', 'public.chantier_suit_affectation()', 'execute'), false, 'CL-9 : droits');
end $$;
\ir ../migrations/167_chantier_suit_liste.sql
\ir ../scripts/167-revenir.sql
\ir ../scripts/167-revenir.sql
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.id('F3');
begin
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', pg_temp.id('A'));
  perform pg_temp.egal(pg_temp.ch(f), '-', 'CL-9 : retour arrière, le comportement d''avant');
end $$;
reset role;
\ir ../scripts/167-comptage.sql
\ir ../migrations/167_chantier_suit_liste.sql
select pg_temp.egal(pg_temp.ch(pg_temp.id('F3')), '-', 'CL-9 : l''installation ne modifie aucune facture') from (select set_config('app.espace_id', 'espace-a', false)) x;
\set espace espace-a
\ir ../scripts/167-rattrapage.sql
select set_config('app.espace_id', 'espace-a', false);
select pg_temp.egal(pg_temp.ch(pg_temp.id('F3')), '-', 'CL-9 : l''essai du rattrapage n''écrit rien');
\set ecrire oui
\ir ../scripts/167-rattrapage.sql
select set_config('app.espace_id', 'espace-a', false);
select pg_temp.egal(pg_temp.ch(pg_temp.id('F3')), 'A', 'CL-9 : le rattrapage fait suivre');
select pg_temp.egal((select count(*) from public.v_affectations_reparties_ecarts), 0::bigint, 'CL-9 : répartition toujours juste');
select set_config('app.par_ou', '', false), set_config('app.utilisateur', '', false), set_config('app.espace_id', '', false);
