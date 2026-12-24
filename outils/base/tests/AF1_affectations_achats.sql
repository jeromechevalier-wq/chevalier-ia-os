-- AF1 : AFFECTER UNE FACTURE (migration 100, PR AF1). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes alice@exemple.test et bob@exemple.test,
-- Fournisseur A, chantiers « Chantier X… »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (AF1.1 à AF1.18 ; AF1.15 est le test
-- Node de la porte, tests/achats-affectation-porte.test.js). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
-- AF1 vérifie 100 seule ; 108 a son propre test (AF3a_repartition_rangee.sql) : son retour arrière est joué d'abord.
\ir ../scripts/108-revenir.sql
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007 : 007 redonne des droits à n8n et aux indicateurs sur TOUT (sinon les tests de droits ne prouveraient rien). 100 est rejouée plus bas.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql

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
create or replace function pg_temp.part(p_ou text, p_ch uuid, p_q numeric) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('ou', p_ou, 'chantier_id', p_ch, 'quantite', p_q))
$$;
-- Ce que la vue dit d'une ligne : « vient_de:ou:chantier » par part (le chantier par son nom de test : X, Y…).
create or replace function pg_temp.ou(p_ligne uuid) returns text language sql as $$
  select string_agg(v.ou_vient_de || ':' || v.ou || ':' || coalesce((select split_part(p.nom, '/', 2) from p100 p where p.id = v.chantier_id), '-'), ' | '
                    order by v.part_montant_ht nulls first, v.ou)
    from public.v_affectation_lignes v where v.ligne_id = p_ligne
$$;
create or replace function pg_temp.cat(p_ligne uuid) returns text language sql as $$
  select distinct v.categorie_vient_de || ':' || coalesce(v.categorie, '-') from public.v_affectation_lignes v where v.ligne_id = p_ligne
$$;
create or replace function pg_temp.n(p_f uuid default null) returns integer language sql as $$
  select count(*)::integer from public.affectations_achats a where p_f is null or a.facture_id = p_f
$$;
-- hors(sql) : une requête DE PRÉPARATION jouée par le propriétaire, déclencheurs des tables de chantiers coupés (archiver un chantier de test). Base jetable seulement.
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  alter table public.chantiers disable trigger user;
  execute p_sql;
  alter table public.chantiers enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces : fournisseur, agence, chantiers (X, Y, A, B en cours ; T terminé ; S suspendu ; R archivé)
reset role;
set role porte;
do $$
declare e text; v_s text; x record; c text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7100001' else '7100002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('AG', x.agence_id);
    foreach c in array array['X', 'Y', 'A', 'B', 'R'] loop
      perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c || ' ' || e, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Chantier T ' || e, null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('S', public.creer_chantier('Chantier S ' || e, null, 'Client', 'Adresse', 1000, 'suspendu', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
-- Le chantier R de CHAQUE espace est archivé, espace par espace : comme sur Cloud SQL, le compte d'administration n'est pas superutilisateur et la sécurité par
-- ligne de chantiers ne lui montre que l'espace en cours (un seul « update » pour les deux espaces n'archivait que le dernier espace : AF1.10 échouait en --comme-cloudsql).
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.hors(format('update public.chantiers set archive = true where id in (select id from p100 where nom = %L)', 'espace-a/R'));
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.hors(format('update public.chantiers set archive = true where id in (select id from p100 where nom = %L)', 'espace-b/R'));
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform pg_temp.egal((select archive from public.chantiers where id = pg_temp.id('R')), true, 'préparation : le chantier R de l''espace A est archivé'); end $$;

-- La facture F : 6 lignes, deux bons. L1 10 sacs 100 € ; L2 3 sacs 100 € ; L3 1 sac 50 € ; L4 sans quantité 30 € ; L5 sans montant ; L6 vide (« - »). BL-1 = L1-L2, BL-2 = L3-L4.
do $$
begin
  perform pg_temp.fa('F', jsonb_build_array(pg_temp.lg('Ciment', 10, 100), pg_temp.lg('Sable', 3, 100), pg_temp.lg('Gravier', 1, 50), pg_temp.lg('Transport', null, 30),
                                            pg_temp.lg('Palette', 1, null), pg_temp.lg('-', null, null)),
                      jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 4)));
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(pg_temp.id('F'))), 2, 'préparation : la facture F a deux bons');
end $$;

-- ------------------------------------------------------------------ AF1.14 (avant 100 rejouée) : après un rejeu de 007, n8n a des droits, mais la BASE refuse tout de même
do $$
declare v_f uuid := pg_temp.id('F');
begin
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)', 'execute')
                       and has_table_privilege('robot_reflets', 'public.affectations_achats', 'insert'), true,
                       'AF1.14 : (le rejeu de 007 a bien redonné des droits à n8n : les essais qui suivent ne prouvent quelque chose que si c''est vrai)');
  set role robot_reflets;
  -- n8n qui se fait passer pour l'écran et pour une personne : la fonction refuse le ROBOT lui-même.
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, null, null, %L)', v_f, 'alice@exemple.test')),
                       'voie_refusee', 'AF1.14 : n8n (avec le droit rendu par 007), voie « écran » : la fonction refuse le robot');
  -- n8n qui pose la marque de la fonction et écrit directement : le cadenas refuse le robot.
  perform set_config('app.affectation_fonction', '1', false);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.affectations_achats (facture_id, question, niveau, reponse) values (%L, ''ou'', ''facture'', ''stock'')', v_f)),
                       'affectation_hors_fonction', 'AF1.14 : n8n, insert direct avec la marque de la fonction : refusé par le cadenas');
  perform set_config('app.affectation_fonction', '', false);
  reset role;
  set role porte;
  perform pg_temp.egal(pg_temp.n(), 0, 'AF1.14 : rien n''a été écrit');
end $$;

reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/167_chantier_suit_liste.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ AF1.14 : droits après 100 (chaque rôle) ; le cadenas ; les voies
do $$
declare r text; v_f uuid := pg_temp.id('F');
  v_sig text := 'public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)';
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
    perform pg_temp.egal(has_function_privilege(r, v_sig, 'execute'), false, 'AF1.14 : ' || r || ' ne peut pas appeler affecter_facture');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_affectation_lignes', 'select') or has_table_privilege(r, 'public.v_affectation_endroits', 'select'), false,
                         'AF1.14 : ' || r || ' ne lit pas les vues');
    perform pg_temp.egal(has_table_privilege(r, 'public.affectations_achats', 'insert') or has_table_privilege(r, 'public.affectations_achats', 'update')
                         or has_table_privilege(r, 'public.affectations_achats', 'delete'), false, 'AF1.14 : ' || r || ' n''écrit pas dans la table');
  end loop;
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.affectations_achats', 'select'), true, 'AF1.14 : ' || r || ' lit la table (garde des lignes)');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', v_sig, 'execute') and has_table_privilege('porte', 'public.v_affectation_lignes', 'select')
                       and has_table_privilege('porte', 'public.v_affectation_endroits', 'select'), true, 'AF1.14 : la porte appelle la fonction et lit les vues');
  perform pg_temp.egal(has_table_privilege('porte', 'public.affectations_achats', 'update') or has_table_privilege('porte', 'public.affectations_achats', 'delete'), false,
                       'AF1.14 : la porte ne modifie ni n''efface');
  -- Écriture directe par la porte (une personne, l'écran) : refusée par le cadenas.
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.affectations_achats (facture_id, question, niveau, reponse) values (%L, ''ou'', ''facture'', ''stock'')', v_f)),
                       'affectation_hors_fonction', 'AF1.14 : insert direct par la porte');
  -- Voies refusées : n8n, voie vide ; personne non valide ; personne différente de la session.
  perform pg_temp.voie('n8n');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'facture', null, null, 'stock')), 'voie_refusee', 'AF1.14 : voie n8n');
  perform pg_temp.voie('');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'facture', null, null, 'stock')), 'voie_refusee', 'AF1.14 : voie vide');
  perform pg_temp.voie('robot:lecture');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'facture', null, null, 'stock')), 'voie_refusee', 'AF1.14 : voie d''un robot');
  perform pg_temp.voie('ecran');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, null, null, %L)', v_f, 'bob@exemple.test')),
                       'personne_obligatoire', 'AF1.14 : une autre personne que celle de la session');
  perform set_config('app.utilisateur', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, null, null, %L)', v_f, 'n8n')),
                       'personne_obligatoire', 'AF1.14 : « n8n » n''est pas une personne');
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform pg_temp.egal(pg_temp.n(), 0, 'AF1.14 : rien n''a été écrit par les voies refusées');
end $$;
-- Une personne par son assistant (Claude, ChatGPT) passe ; la ligne garde la voie. (Facture G, jetable.)
do $$
declare v_g uuid := pg_temp.fa('G', jsonb_build_array(pg_temp.lg('Ciment', 10, 100), pg_temp.lg('Sable', 2, 100)));
begin
  perform pg_temp.voie('assistant:claude');
  perform pg_temp.egal(pg_temp.aff(v_g, 'quoi', 'facture', null, null, 'categorie', null, 'outils') ->> 'resultat', 'ecrit', 'AF1.14 : une personne par Claude');
  perform pg_temp.voie('assistant:chatgpt');
  perform pg_temp.egal(pg_temp.aff(v_g, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux') ->> 'resultat', 'ecrit', 'AF1.14 : une personne par ChatGPT');
  perform pg_temp.egal((select string_agg(a.par_ou, ',' order by a.ordre) from public.affectations_achats a where a.facture_id = v_g), 'assistant:claude,assistant:chatgpt',
                       'AF1.14 : la base note la voie de chaque réponse');
  perform pg_temp.voie('ecran');
end $$;
-- Le cadenas refuse aussi le propriétaire (modifier, effacer).
reset role;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de('update public.affectations_achats set reponse = ''stock'''), 'affectation_hors_fonction', 'AF1.14 : update (propriétaire)');
  perform pg_temp.egal(pg_temp.detail_de('delete from public.affectations_achats'), 'suppression_interdite', 'AF1.14 : delete (propriétaire) : refusé par le socle');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de('update public.affectations_achats set reponse = ''stock'''), 'sqlstate:42501', 'AF1.14 : update (porte, aucun droit)');
  perform pg_temp.egal(pg_temp.detail_de('delete from public.affectations_achats'), 'sqlstate:42501', 'AF1.14 : delete (porte, aucun droit)');
end $$;

-- ------------------------------------------------------------------ AF1.1 : toute la facture → chantier X
do $$
declare v_f uuid := pg_temp.id('F'); r jsonb; x record; l int;
begin
  r := pg_temp.aff(v_f, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(r ->> 'resultat', 'ecrit', 'AF1.1 : écrit');
  select a.cree_par, a.par_ou, a.origine, a.ordre, a.espace_id into x from public.affectations_achats a where a.facture_id = v_f;
  perform pg_temp.egal(x.cree_par || '|' || x.par_ou || '|' || x.origine || '|' || x.espace_id, 'alice@exemple.test|ecran|personne|espace-a', 'AF1.1 : qui, par où, origine, espace posés par la base');
  perform pg_temp.egal((r ->> 'ordre')::bigint, x.ordre, 'AF1.1 : l''ordre rendu est celui de la ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = v_f and j.action = 'modification'
                          and j.qui = 'alice@exemple.test' and j.apres ->> 'reponse' = 'chantier'), 1, 'AF1.1 : UNE ligne de journal lisible, rangée sur la facture');
  for l in 1..5 loop
    perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_f, l)), 'facture:chantier:X', 'AF1.1 : ligne ' || l);
  end loop;
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.facture_id = v_f), 5, 'AF1.1 / AF1.17 : 5 rangées (la ligne vide n''y est pas, pas de reste)');
end $$;

-- ------------------------------------------------------------------ AF1.2 : un bon → chantier Y
do $$
declare v_f uuid := pg_temp.id('F');
begin
  perform pg_temp.egal(pg_temp.aff(v_f, 'ou', 'bon', 'BL-1', null, 'chantier', pg_temp.id('Y')) ->> 'resultat', 'ecrit', 'AF1.2 : écrit');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_f, 1)) || ' / ' || pg_temp.ou(pg_temp.lig(v_f, 2)), 'bon:chantier:Y / bon:chantier:Y', 'AF1.2 : les lignes du bon');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_f, 3)) || ' / ' || pg_temp.ou(pg_temp.lig(v_f, 5)), 'facture:chantier:X / facture:chantier:X', 'AF1.2 : les autres lignes');
  perform pg_temp.egal((select v.bon_numero from public.v_affectation_lignes v where v.ligne_id = pg_temp.lig(v_f, 1)), 'BL-1', 'AF1.2 : la vue donne le numéro du bon');
  perform pg_temp.egal((select e.lignes_du_bon from public.v_affectation_endroits e where e.facture_id = v_f and e.niveau = 'bon'),
                       array[pg_temp.lig(v_f, 1), pg_temp.lig(v_f, 2)], 'AF1.2 : le bon est FIGÉ (ses lignes rangées avec la réponse)');
end $$;

-- ------------------------------------------------------------------ AF1.3 : une ligne du bon → Stock, puis « Comme au-dessus »
do $$
declare v_f uuid := pg_temp.id('F'); l1 uuid := pg_temp.lig(pg_temp.id('F'), 1); r jsonb;
begin
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'stock');
  perform pg_temp.egal(pg_temp.ou(l1), 'ligne:stock:-', 'AF1.3 : Stock sur la ligne');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_f, 2)), 'bon:chantier:Y', 'AF1.3 : l''autre ligne du bon ne bouge pas');
  r := pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'comme_au_dessus');
  perform pg_temp.egal(r ->> 'resultat' || ':' || (r ->> 'reponse'), 'ecrit:comme_au_dessus', 'AF1.3 : « Comme au-dessus » écrit');
  perform pg_temp.egal(pg_temp.ou(l1), 'bon:chantier:Y', 'AF1.3 : la ligne redonne Y');
  perform pg_temp.egal((select e.ligne_position from public.v_affectation_endroits e where e.ligne_id = l1 and e.question = 'ou'), 1, 'AF1.3 : la position est gardée en trace');
end $$;

-- ------------------------------------------------------------------ AF1.4 : même valeur qu'au-dessus
do $$
declare v_f uuid := pg_temp.id('F'); l1 uuid := pg_temp.lig(pg_temp.id('F'), 1); l2 uuid := pg_temp.lig(pg_temp.id('F'), 2); v_n int := pg_temp.n(); r jsonb;
begin
  r := pg_temp.aff(v_f, 'ou', 'ligne', null, l2, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(r ->> 'resultat', 'comme_au_dessus', 'AF1.4 : sans réponse propre, même valeur que le bon : rien n''est écrit');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.4 : aucune ligne ajoutée');
  r := pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'comme_au_dessus');
  perform pg_temp.egal(r ->> 'resultat', 'deja_pose', 'AF1.4 : « Comme au-dessus » sur une ligne qui suit déjà : rien');
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'stock');
  r := pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(r ->> 'resultat' || ':' || (r ->> 'reponse'), 'ecrit:comme_au_dessus', 'AF1.4 : avec une réponse propre, la même valeur que le bon s''écrit « Comme au-dessus »');
  perform pg_temp.egal(pg_temp.ou(l1), 'bon:chantier:Y', 'AF1.4 : la ligne suit le bon');
end $$;

-- ------------------------------------------------------------------ AF1.5 : partage d'une ligne en quantités ; arrondi
do $$
declare v_f uuid := pg_temp.id('F'); l1 uuid := pg_temp.lig(pg_temp.id('F'), 1); l2 uuid := pg_temp.lig(pg_temp.id('F'), 2); x record;
begin
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l1, 'partage', null, null,
                      jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 3), pg_temp.part('chantier', pg_temp.id('B'), 3), pg_temp.part('stock', null, 4)));
  perform pg_temp.egal((select string_agg(v.ou || ':' || v.part_quantite || ':' || v.part_montant_ht, ' ' order by v.part_quantite, v.ou) from public.v_affectation_lignes v where v.ligne_id = l1),
                       'chantier:3:30.00 chantier:3:30.00 stock:4:40.00', 'AF1.5 : trois parts, 30 + 30 + 40');
  perform pg_temp.egal((select distinct v.ou_vient_de from public.v_affectation_lignes v where v.ligne_id = l1), 'ligne', 'AF1.5 : la réponse vient de la ligne');
  -- 100 € / 3 : 33,33 + 33,33 + 33,34 (la dernière part, dans l'ordre du tableau, prend le reste).
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l2, 'partage', null, null,
                      jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 1), pg_temp.part('stock', null, 1), pg_temp.part('chantier', pg_temp.id('B'), 1)));
  perform pg_temp.egal((select string_agg(coalesce(split_part(p.nom, '/', 2), v.ou) || ':' || v.part_montant_ht, ' ' order by v.part_montant_ht, v.ou)
                          from public.v_affectation_lignes v left join p100 p on p.id = v.chantier_id where v.ligne_id = l2),
                       'A:33.33 stock:33.33 B:33.34', 'AF1.5 : 100 € / 3, la dernière part prend le reste');
  select sum(v.part_montant_ht) as s, count(*) as n into x from public.v_affectation_lignes v where v.ligne_id = l2;
  perform pg_temp.egal(x.s, 100.00::numeric, 'AF1.5 : la somme des parts égale le montant de la ligne');
end $$;

-- ------------------------------------------------------------------ AF1.6 : partages refusés
do $$
declare v_f uuid := pg_temp.id('F'); l1 uuid := pg_temp.lig(pg_temp.id('F'), 1); l4 uuid := pg_temp.lig(pg_temp.id('F'), 4); v_n int := pg_temp.n();
  a uuid := pg_temp.id('A'); b uuid := pg_temp.id('B');
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 5), pg_temp.part('stock', null, 4)))),
                       'partage_incomplet', 'AF1.6 : total 9 sur 10');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 10), pg_temp.part('stock', null, 0)))),
                       'partage_incomplet', 'AF1.6 : une part à 0');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 10)))),
                       'partage_incomplet', 'AF1.6 : une seule part');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 5), pg_temp.part('chantier', a, 5)))),
                       'part_en_double', 'AF1.6 : deux fois le même chantier');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('stock', null, 5), pg_temp.part('stock', null, 5)))),
                       'part_en_double', 'AF1.6 : deux fois Stock');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l4, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 1), pg_temp.part('stock', null, 1)))),
                       'ligne_sans_quantite', 'AF1.6 : ligne sans quantité');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'bon', 'BL-1', null, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 1), pg_temp.part('stock', null, 1)))),
                       'reponse_interdite', 'AF1.6 : partage sur un bon');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'quoi', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 5), pg_temp.part('stock', null, 5)))),
                       'reponse_interdite', 'AF1.6 : partage à la question « quoi »');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 5), '{"ou": "stock", "quantite": 5, "x": 1}'::jsonb))),
                       'reponse_interdite', 'AF1.6 : une clé inconnue dans une part');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', a, 5), '{"ou": "stock", "quantite": "5"}'::jsonb))),
                       'partage_incomplet', 'AF1.6 : une quantité en texte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', null, 5), pg_temp.part('stock', null, 5)))),
                       'reponse_interdite', 'AF1.6 : une part « chantier » sans chantier');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'chantier', null)), 'reponse_interdite', 'AF1.6 : « chantier » sans chantier');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'ligne', null, l1, 'a_choisir')), 'reponse_interdite', 'AF1.6 : « à choisir » sur une ligne');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'facture', null, null, 'comme_au_dessus')), 'reponse_interdite', 'AF1.6 : « Comme au-dessus » sur toute la facture');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.6 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ AF1.7 : le partage de TOUTE la facture n'existe pas dans AF1 (précision de la session : question posée à Jérôme)
do $$
declare v_f uuid := pg_temp.id('F'); v_n int := pg_temp.n();
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'ou', 'facture', null, null, 'partage', null, null,
                         ('[{"ou": "chantier", "chantier_id": "' || pg_temp.id('A') || '", "pourcentage": 60}, {"ou": "chantier", "chantier_id": "' || pg_temp.id('B') || '", "pourcentage": 40}]')::jsonb)),
                       'reponse_interdite', 'AF1.7 : toute la facture ne se partage pas (hors AF1)');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.7 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ AF1.8 : catégories, héritage ligne > bon > facture
do $$
declare v_f uuid := pg_temp.id('F');
begin
  perform pg_temp.aff(v_f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux');
  perform pg_temp.aff(v_f, 'quoi', 'bon', 'BL-2', null, 'categorie', null, 'outils');
  perform pg_temp.aff(v_f, 'quoi', 'ligne', null, pg_temp.lig(v_f, 4), 'categorie', null, 'engins');
  perform pg_temp.egal(pg_temp.cat(pg_temp.lig(v_f, 1)) || ' ' || pg_temp.cat(pg_temp.lig(v_f, 3)) || ' ' || pg_temp.cat(pg_temp.lig(v_f, 4)) || ' ' || pg_temp.cat(pg_temp.lig(v_f, 5)),
                       'facture:materiaux bon:outils ligne:engins facture:materiaux', 'AF1.8 : héritage');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_f, 'quoi', 'ligne', null, pg_temp.lig(v_f, 3), 'categorie', null, 'peinture')), 'categorie_inconnue', 'AF1.8 : hors des huit');
  perform pg_temp.egal(public.liste_categories_affectation(), array['materiaux', 'fournitures', 'outils', 'equipements', 'engins', 'locations', 'sous_traitants', 'autres'],
                       'AF1.8 : les huit catégories, dans l''ordre (le test Node compare avec affectation-mots.js)');
end $$;

-- ------------------------------------------------------------------ AF1.9 : la catégorie compte-t-elle ?
do $$
declare v_f uuid := pg_temp.id('F'); l2 uuid := pg_temp.lig(pg_temp.id('F'), 2); l3 uuid := pg_temp.lig(pg_temp.id('F'), 3);
begin
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l3, 'aucun');
  perform pg_temp.egal((select bool_and(v.categorie_utile) from public.v_affectation_lignes v where v.ligne_id = l3), false, 'AF1.9 : tout sur « Aucun chantier » : la catégorie ne compte pas');
  perform pg_temp.aff(v_f, 'ou', 'ligne', null, l2, 'partage', null, null, jsonb_build_array(pg_temp.part('aucun', null, 2), pg_temp.part('chantier', pg_temp.id('A'), 1)));
  perform pg_temp.egal((select string_agg(v.categorie_utile::text, ',') from public.v_affectation_lignes v where v.ligne_id = l2), 'true,true', 'AF1.9 : une part sur un chantier : elle compte');
end $$;

-- ------------------------------------------------------------------ AF1.10 : chantiers fermés, factures refusée ou archivée
do $$
declare v_g uuid := pg_temp.id('G'); l1 uuid := pg_temp.lig(pg_temp.id('G'), 1); v_n int := pg_temp.n(); c text; attendu text; v_ch uuid; v_h uuid; v_r uuid;
begin
  foreach c in array array['T', 'S', 'R', '?'] loop
    attendu := case c when 'T' then 'chantier_termine' when 'S' then 'chantier_suspendu' when 'R' then 'chantier_archive' else 'chantier_introuvable' end;
    v_ch := coalesce(pg_temp.id(c), gen_random_uuid());
    perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_g, 'ou', 'facture', null, null, 'chantier', v_ch)), attendu, 'AF1.10 : toute la facture, ' || attendu);
    perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_g, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', v_ch, 5), pg_temp.part('stock', null, 5)))),
                         attendu, 'AF1.10 : une part, ' || attendu);
  end loop;
  -- Facture refusée.
  v_r := pg_temp.fa('REF', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)));
  update public.factures set statut = 'refusee', motif_refus = 'Doublon', decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = v_r;
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_r, 'ou', 'facture', null, null, 'stock')), 'facture_refusee', 'AF1.10 : facture refusée');
  -- (117 : plus de facture archivée, le cas n'existe plus ; la facture acceptée reste pour le compte des factures sans réponse plus bas.)
  v_h := pg_temp.fa('ARC', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)));
  perform pg_temp.accepter(v_h, pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(gen_random_uuid(), 'ou', 'facture', null, null, 'stock')), 'facture_introuvable', 'AF1.10 : facture introuvable');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.10 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ AF1.11 : a changé, déjà posé, à choisir
do $$
declare v_f uuid := pg_temp.id('F'); l2 uuid := pg_temp.lig(pg_temp.id('F'), 2); v_n int; v_o bigint; r jsonb;
begin
  v_n := pg_temp.n();
  v_o := pg_temp.ordre(v_f, 'ou', 'facture', null, null);
  -- ordre_vu périmé (une réponse plus ancienne, ou « rien de posé »).
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, %s, %L, ''alice@exemple.test'')', v_f, v_o - 1, pg_temp.id('X'))),
                       'a_change', 'AF1.11 : ordre_vu périmé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, null, %L, ''alice@exemple.test'')', v_f, pg_temp.id('X'))),
                       'a_change', 'AF1.11 : « rien de posé » alors qu''une réponse existe');
  -- chantier_id_vu différent du chantier de la facture (X ici : il suit la réponse de toute la facture, 167).
  perform pg_temp.egal((select i.chantier_id from public.factures_identite i where i.id = v_f), pg_temp.id('X'), 'AF1.11 : le chantier de la facture suit la réponse (167)');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, %s, %L, ''alice@exemple.test'')', v_f, v_o, pg_temp.id('A'))),
                       'a_change', 'AF1.11 : chantier_id_vu différent');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.11 : rien n''est écrit (a_change)');
  -- Même réponse que la courante, parts 2 / 1 renvoyées en 2.0 / 1.0 : rien n'est écrit.
  r := pg_temp.aff(v_f, 'ou', 'ligne', null, l2, 'partage', null, null,
                   ('[{"ou": "aucun", "quantite": 2.0}, {"ou": "chantier", "chantier_id": "' || pg_temp.id('A') || '", "quantite": 1.000}]')::jsonb);
  perform pg_temp.egal(r ->> 'resultat', 'deja_pose', 'AF1.11 : même partage (3 = 3.0)');
  r := pg_temp.aff(v_f, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(r ->> 'resultat', 'deja_pose', 'AF1.11 : même chantier');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.11 : rien n''est écrit (déjà posé)');
  -- « À choisir » sur toute la facture : les lignes sans réponse plus proche redeviennent « à choisir » (L4 et L5 ; L3 garde « Aucun chantier »).
  r := pg_temp.aff(v_f, 'ou', 'facture', null, null, 'a_choisir');
  perform pg_temp.egal(r ->> 'resultat', 'ecrit', 'AF1.11 : à choisir écrit');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_f, 4)) || ' / ' || pg_temp.ou(pg_temp.lig(v_f, 5)) || ' / ' || pg_temp.ou(pg_temp.lig(v_f, 3)),
                       'facture:a_choisir:- / facture:a_choisir:- / ligne:aucun:-', 'AF1.11 : à choisir sur toute la facture');
  perform pg_temp.aff(v_f, 'quoi', 'facture', null, null, 'a_choisir');
  perform pg_temp.egal(pg_temp.cat(pg_temp.lig(v_f, 5)), 'rien:-', 'AF1.11 : « quoi » à choisir : rien de choisi (categorie_vient_de = rien)');
  -- On remet X sur toute la facture pour la suite.
  perform pg_temp.aff(v_f, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
end $$;

-- ------------------------------------------------------------------ AF1.12 : le miroir du cadre « Chantier »
-- a. Reliée par l'ancien chemin (« Relier » puis « Changer de chantier » par la vue factures), aucune réponse nouvelle : la vue lit le cadre en direct, rien n'est écrit.
do $$
declare v_d uuid := pg_temp.fa('D', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)));
begin
  perform pg_temp.accepter(v_d, null);
  perform public.relier_facture_chantier(v_d, pg_temp.id('X'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_d, 1)), 'cadre_chantier:chantier:X', 'AF1.12a : le cadre lu en direct');
  perform public.changer_chantier_facture(v_d, pg_temp.id('X'), pg_temp.id('Y'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_d, 1)), 'cadre_chantier:chantier:Y', 'AF1.12a : « Changer de chantier » suivi en direct');
  perform pg_temp.egal(pg_temp.n(v_d), 0, 'AF1.12a : aucune ligne écrite');
  -- b. Rouvrir puis accepter sans chantier : à choisir.
  perform public.rouvrir_facture(v_d, 'Erreur de saisie', 'alice@exemple.test');
  perform pg_temp.accepter(v_d, null);
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_d, 1)), 'rien:a_choisir:-', 'AF1.12b : acceptée sans chantier : à choisir');
  perform pg_temp.egal(pg_temp.n(v_d), 0, 'AF1.12b : aucune ligne écrite');
end $$;
-- c. Une réponse de toute la facture posée par une personne, puis « Changer de chantier » par l'ancien chemin : une copie « cadre_chantier », la vue suit le cadre.
do $$
declare v_c uuid := pg_temp.fa('C', jsonb_build_array(pg_temp.lg('Ciment', 1, 100))); v_c2 uuid := pg_temp.fa('C2', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)));
begin
  perform pg_temp.accepter(v_c, pg_temp.id('X'));
  perform pg_temp.aff(v_c, 'ou', 'facture', null, null, 'chantier', pg_temp.id('A'));
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_c, 1)), 'facture:chantier:A', 'AF1.12c : la réponse de la personne');
  perform public.changer_chantier_facture(v_c, pg_temp.id('A'), pg_temp.id('Y'), 'alice@exemple.test');
  perform pg_temp.egal((select a.origine || ':' || split_part(p.nom, '/', 2) from public.affectations_achats a join p100 p on p.id = a.chantier_id
                         where a.facture_id = v_c order by a.ordre desc limit 1), 'cadre_chantier:Y', 'AF1.12c : la copie du cadre est ajoutée');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_c, 1)) || ' ' || pg_temp.n(v_c), 'cadre_chantier:chantier:Y 2', 'AF1.12c : la vue suit le cadre');
  -- Un chantier remis à son ancienne valeur puis redonné : une copie par changement réel, jamais en double.
  perform public.changer_chantier_facture(v_c, pg_temp.id('Y'), pg_temp.id('A'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.n(v_c) || ' ' || pg_temp.ou(pg_temp.lig(v_c, 1)), '3 cadre_chantier:chantier:A', 'AF1.12c : chaque changement réel est copié');
  -- d. « Relier » par l'assistant (porte, assistant:claude) sur une facture qui a une réponse de toute la facture : passe, et la copie suit.
  perform pg_temp.accepter(v_c2, null);
  perform pg_temp.aff(v_c2, 'ou', 'facture', null, null, 'stock');
  perform pg_temp.voie('assistant:claude');
  perform public.relier_facture_chantier(v_c2, pg_temp.id('B'), 'alice@exemple.test');
  perform pg_temp.voie('ecran');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_c2, 1)) || ' ' || pg_temp.n(v_c2), 'cadre_chantier:chantier:B 2', 'AF1.12d : Relier par l''assistant passe et la copie suit');
  perform pg_temp.egal((select a.par_ou from public.affectations_achats a where a.facture_id = v_c2 order by a.ordre desc limit 1), 'assistant:claude', 'AF1.12d : la copie garde la voie');
end $$;
-- d (suite). Une facture à valider qui a une réponse de toute la facture : un robot (n8n), puis une écriture sans personne, changent chantier_id : ça passe, rien n'est écrit.
do $$
declare v_w uuid := pg_temp.fa('W', jsonb_build_array(pg_temp.lg('Ciment', 1, 100))); v_x uuid := pg_temp.id('X'); v_y uuid := pg_temp.id('Y');
begin
  perform pg_temp.aff(v_w, 'ou', 'facture', null, null, 'stock');
  perform pg_temp.robot('n8n');
  update public.factures_identite set chantier_id = v_x where id = v_w;
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.n(v_w), 1, 'AF1.12d : un robot : rien n''est écrit');
  -- (Sans aucun utilisateur, le socle refuse déjà l'écriture : utilisateur_manquant.) Un utilisateur qui n'est pas une personne (« migration ») : passe.
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = %L where id = %L', v_y, v_w)), 'ok', 'AF1.12d : une personne change le cadre');
  perform pg_temp.egal(pg_temp.n(v_w), 2, 'AF1.12d : une personne : la copie est écrite');
  perform set_config('app.utilisateur', 'migration', false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = %L where id = %L', v_x, v_w)), 'ok', 'AF1.12d : sans personne : passe');
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform pg_temp.egal(pg_temp.n(v_w), 2, 'AF1.12d : sans personne : rien n''est écrit');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_w, 1)), 'cadre_chantier:chantier:X', 'AF1.12d : la vue lit le cadre en direct');
end $$;
-- e. Réouverture (Q5) : le cadre est remis à vide ; bon, partage de ligne et catégorie restent ; rien n'est écrit.
do $$
declare v_e uuid; v_e2 uuid; v_n int;
begin
  v_e := pg_temp.fa('E', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 3, 100), pg_temp.lg('Gravier', 1, 50)), jsonb_build_array(pg_temp.bon('BL-1', 1, 1)));
  perform pg_temp.accepter(v_e, pg_temp.id('X'));
  perform pg_temp.aff(v_e, 'ou', 'bon', 'BL-1', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(v_e, 'ou', 'ligne', null, pg_temp.lig(v_e, 2), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 1), pg_temp.part('stock', null, 2)));
  perform pg_temp.aff(v_e, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_e, 3)), 'cadre_chantier:chantier:X', 'AF1.12e : avant, le cadre');
  v_n := pg_temp.n(v_e);
  perform public.rouvrir_facture(v_e, 'Erreur de saisie', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_e, 3)), 'rien:a_choisir:-', 'AF1.12e : toute la facture à choisir');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_e, 1)), 'bon:chantier:Y', 'AF1.12e : le bon garde son chantier');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.ligne_id = pg_temp.lig(v_e, 2) and v.ou_vient_de = 'ligne'), 2, 'AF1.12e : la ligne garde son partage');
  perform pg_temp.egal(pg_temp.cat(pg_temp.lig(v_e, 3)), 'facture:materiaux', 'AF1.12e : la catégorie reste');
  perform pg_temp.egal(pg_temp.n(v_e), v_n, 'AF1.12e : aucune ligne ajoutée ni retirée');
  -- Avec une réponse de toute la facture posée par une personne : « Rouvrir » la laisse en place.
  v_e2 := pg_temp.fa('E2', jsonb_build_array(pg_temp.lg('Ciment', 1, 100)));
  perform pg_temp.accepter(v_e2, pg_temp.id('X'));
  perform pg_temp.aff(v_e2, 'ou', 'facture', null, null, 'chantier', pg_temp.id('A'));
  perform public.rouvrir_facture(v_e2, 'Erreur de saisie', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_e2, 1)) || ' ' || pg_temp.n(v_e2), 'facture:chantier:A 1', 'AF1.12e : la réponse de la personne reste');
end $$;

-- ------------------------------------------------------------------ AF1.13 : la relecture ne fait rien perdre (robot_lecture PUIS robot_reflets)
do $$
declare v_k uuid := pg_temp.fa('K', jsonb_build_array(pg_temp.lg('Ciment', 10, 100), pg_temp.lg('Sable', 3, 100)), jsonb_build_array(pg_temp.bon('BL-1', 1, 2)));
  v_l jsonb := jsonb_build_array(pg_temp.lg('Ciment', 10, 100), pg_temp.lg('Sable', 3, 100)); v_n int; r text;
begin
  perform pg_temp.aff(v_k, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
  perform pg_temp.aff(v_k, 'ou', 'bon', 'BL-1', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(v_k, 'ou', 'ligne', null, pg_temp.lig(v_k, 1), 'stock');
  v_n := pg_temp.n(v_k);
  -- Avec une réponse de LIGNE : refus, pour les deux robots, par la fonction ET par l'archivage direct (déclencheur jumeau).
  foreach r in array array['robot_lecture', 'robot_reflets'] loop
    execute format('set role %I', r);
    perform set_config('app.utilisateur', 'n8n', false);
    perform pg_temp.voie(case r when 'robot_lecture' then 'robot:lecture' else '' end);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_k, v_l)), 'lignes_affectees_a_la_main', 'AF1.13 : ' || r || ', remplacement refusé');
    perform pg_temp.egal(pg_temp.detail_de(format('update public.lignes_facture_lues set archive_le = now() where facture_id = %L and archive_le is null', v_k)),
                         'lignes_affectees_a_la_main', 'AF1.13 : ' || r || ', archivage direct refusé (déclencheur jumeau)');
    reset role;
    set role porte;
    perform pg_temp.devant('espace-a', 'alice@exemple.test');
  end loop;
  -- La ligne remise sur « Comme au-dessus » : le BON a encore son propre chantier (Y) : la relecture reste refusée (D-AF-10, décision de Jérôme du 15/12/2026).
  perform pg_temp.aff(v_k, 'ou', 'ligne', null, pg_temp.lig(v_k, 1), 'comme_au_dessus');
  perform pg_temp.egal(public.facture_a_lignes_affectees(v_k), true, 'AF1.13 (D-AF-10) : un bon qui a son propre chantier bloque encore');
  set role robot_lecture;
  perform set_config('app.utilisateur', 'n8n', false);
  perform pg_temp.voie('robot:lecture');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_k, v_l)), 'lignes_affectees_a_la_main', 'AF1.13 (D-AF-10) : robot_lecture, bon affecté : remplacement refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.lignes_facture_lues set archive_le = now() where facture_id = %L and archive_le is null', v_k)),
                       'lignes_affectees_a_la_main', 'AF1.13 (D-AF-10) : bon affecté : archivage direct refusé (déclencheur jumeau)');
  reset role;
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- Le bon remis sur « Comme au-dessus » à son tour : la relecture passe (robot_lecture), et les réponses restent en base.
  perform pg_temp.aff(v_k, 'ou', 'bon', 'BL-1', null, 'comme_au_dessus');
  perform pg_temp.egal(public.facture_a_lignes_affectees(v_k), false, 'AF1.13 (D-AF-10) : ligne et bon sur « Comme au-dessus » : plus rien ne bloque');
  v_n := pg_temp.n(v_k);
  set role robot_lecture;
  perform set_config('app.utilisateur', 'n8n', false);
  perform pg_temp.voie('robot:lecture');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_k, v_l)), 'ok', 'AF1.13 : robot_lecture, sans réponse de ligne ni de bon : le remplacement passe');
  reset role;
  set role porte;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.n(v_k), v_n, 'AF1.13 : les réponses restent en base');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_k, 2)), 'facture:chantier:X', 'AF1.13 : la réponse de toute la facture s''applique aux nouvelles lignes');
  -- Le bon FIGÉ (remis sur « Comme au-dessus ») couvrait les anciennes lignes : il reste visible (endroit_existe = faux), sans rien déplacer. Une réponse de bon
  -- ne devient plus orpheline par une relecture (D-AF-10) : seul « Comme au-dessus » peut ainsi perdre ses lignes.
  perform pg_temp.egal((select e.endroit_existe::text || ':' || e.reponse from public.v_affectation_endroits e where e.facture_id = v_k and e.niveau = 'bon'), 'false:comme_au_dessus',
                       'AF1.13 : le bon figé ne s''applique plus (il était sur « Comme au-dessus »)');
  -- robot_reflets (n8n), sans réponse de ligne : passe aussi.
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_k, v_l)), 'ok', 'AF1.13 : robot_reflets, sans réponse de ligne ni de bon : le remplacement passe');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
end $$;

-- La table de cas des bons (copie mot pour mot de tests/fixtures/achats/bons-de-livraison-cas.json ; le test Node tests/achats-affectation-porte.test.js vérifie la copie).
create temp table cas_bons (j jsonb);
grant select on cas_bons to public;
insert into cas_bons values ($cas$[{"nom":"deux bons justes","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":3,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":3,"derniere_ligne":3}]},{"nom":"un bon sans ligne est retiré","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3},{"numero":"BL-0","premiere_ligne":2,"derniere_ligne":1}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},{"nom":"un bon faux (au-delà de n) : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":3,"derniere_ligne":4}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"numéro vide : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"numéro qui est un nombre : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":12,"premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"position décimale : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1.5,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"position 2.0 vaut 2","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":3}]},{"nom":"position en texte : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":"1","derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"première ligne 0 : aucun bon","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":0,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"montant lu différent : la lecture ne colle pas","extraction":{"lignes_lues":[100,50.5,2],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"montant en texte égal au centime : colle","extraction":{"lignes_lues":["100.00",50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},{"nom":"arrondi au centime comme JavaScript (1,005 = 1,00)","extraction":{"lignes_lues":[100,50.5,1],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},{"nom":"nombre de lignes différent : ne colle pas","extraction":{"lignes_lues":[100,50.5],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"ligne ajoutée à la main ignorée","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false},{"position":4,"valeur_lue_montant_ht":20,"ajoutee_a_la_main":true}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},{"nom":"positions qui ne se suivent pas : ne colle pas","extraction":{"lignes_lues":[100,50.5],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"montants vides des deux côtés : colle","extraction":{"lignes_lues":[null,50.5],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":null,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},{"nom":"montant vide d’un seul côté : ne colle pas","extraction":{"lignes_lues":[0,50.5],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":null,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"montant lu illisible : ne colle pas","extraction":{"lignes_lues":["abc",50.5],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"pas de lignes_lues : aucun bon","extraction":{"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"pas de bons","extraction":{"lignes_lues":[100,50.5,1.005]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[]},{"nom":"même numéro deux fois","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":2},{"numero":"BL-1","premiere_ligne":3,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":2},{"numero":"BL-1","premiere_ligne":3,"derniere_ligne":3}]},{"nom":"bons qui se chevauchent : gardés tels quels","extraction":{"lignes_lues":[100,50.5,1.005],"bons":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":3}]},"lignes":[{"position":1,"valeur_lue_montant_ht":100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":50.5,"ajoutee_a_la_main":false},{"position":3,"valeur_lue_montant_ht":1.005,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":2},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":3}]},{"nom":"montant négatif (avoir)","extraction":{"lignes_lues":[-100,-0.5],"bons":[{"numero":"BL-A","premiere_ligne":1,"derniere_ligne":2}]},"lignes":[{"position":1,"valeur_lue_montant_ht":-100,"ajoutee_a_la_main":false},{"position":2,"valeur_lue_montant_ht":-0.5,"ajoutee_a_la_main":false}],"attendu":[{"numero":"BL-A","premiere_ligne":1,"derniere_ligne":2}]}]$cas$);
-- ------------------------------------------------------------------ AF1.16 : bons de livraison (disparu, numéro en double, chevauchement, inconnus, parité JS / SQL)
do $$
declare v_m uuid; v_n uuid; v_o uuid; v_k int;
begin
  -- Bon affecté puis relecture (montant de la ligne 3 changé) : D-AF-10 (décision de Jérôme du 15/12/2026), la relecture est REFUSÉE tant que le bon a sa propre réponse.
  v_m := pg_temp.fa('M', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 50)),
                    jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 3)));
  perform pg_temp.aff(v_m, 'ou', 'bon', 'BL-2', null, 'stock');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_m, 3)), 'bon:stock:-', 'AF1.16 : avant, la ligne 3 suit son bon');
  perform pg_temp.egal((select e.endroit_existe from public.v_affectation_endroits e where e.facture_id = v_m and e.niveau = 'bon'), true, 'AF1.16 : avant, le bon existe');
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_m,
                         jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 60)))),
                       'lignes_affectees_a_la_main', 'AF1.16 (D-AF-10) : un bon qui a son propre endroit : la relecture est refusée');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_m, 3)), 'bon:stock:-', 'AF1.16 (D-AF-10) : rien n''a bougé');
  -- Le bon remis sur « Comme au-dessus » : la relecture passe ; le bon disparaît (la lecture ne colle plus) ; sa réponse « Comme au-dessus » reste, « n'existe plus ».
  perform pg_temp.egal(pg_temp.aff(v_m, 'ou', 'bon', 'BL-2', null, 'comme_au_dessus') ->> 'resultat', 'ecrit', 'AF1.16 : le bon remis sur « Comme au-dessus »');
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', v_m,
                         jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 60)))),
                       'ok', 'AF1.16 (D-AF-10) : bon sur « Comme au-dessus » : la relecture passe');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(v_m)), 0, 'AF1.16 : la lecture ne colle plus : aucun bon');
  perform pg_temp.egal((select e.endroit_existe::text || ':' || e.reponse from public.v_affectation_endroits e where e.facture_id = v_m and e.niveau = 'bon'), 'false:comme_au_dessus',
                       'AF1.16 : la réponse du bon reste, marquée « n''existe plus »');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_m, 3)), 'rien:a_choisir:-', 'AF1.16 : elle ne s''applique à aucune ligne');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_m, 'ou', 'bon', 'BL-2', null, 'aucun')), 'bon_inconnu', 'AF1.16 : on ne pose plus rien sur un bon disparu');
  perform pg_temp.egal(pg_temp.aff(v_m, 'ou', 'bon', 'BL-2', null, 'comme_au_dessus') ->> 'resultat', 'deja_pose', 'AF1.16 : « Comme au-dessus » une seconde fois : rien');
  -- (Un bon orphelin qui garde un VRAI endroit n'arrive plus que par un retour arrière de 100 : testé à la fin, bloc « Retour arrière ».)
  -- Une ligne archivée dont la réponse courante est « Comme au-dessus » (facture K, relue en AF1.13) : « Comme au-dessus » ne dit pas « ligne inconnue », rien n'est écrit.
  perform pg_temp.egal(pg_temp.aff(pg_temp.id('K'), 'ou', 'ligne', null,
                         (select a.ligne_id from public.affectations_achats a where a.facture_id = pg_temp.id('K') and a.niveau = 'ligne' order by a.ordre limit 1), 'comme_au_dessus') ->> 'resultat',
                       'deja_pose', 'AF1.16 : ligne orpheline, « Comme au-dessus » : déjà posé');
  -- Numéro de bon présent deux fois sur la facture : UN bon, qui couvre ses deux plages.
  v_n := pg_temp.fa('N', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 50)),
                    jsonb_build_array(pg_temp.bon('BL-1', 1, 1), pg_temp.bon('BL-2', 2, 2), pg_temp.bon('BL-1', 3, 3)));
  perform pg_temp.aff(v_n, 'ou', 'bon', 'BL-1', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_n, 1)) || ' / ' || pg_temp.ou(pg_temp.lig(v_n, 2)) || ' / ' || pg_temp.ou(pg_temp.lig(v_n, 3)),
                       'bon:chantier:X / rien:a_choisir:- / bon:chantier:X', 'AF1.16 : numéro en double = un bon, deux plages');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_endroits e where e.facture_id = v_n), 1, 'AF1.16 : numéro en double : une seule réponse');
  -- « Comme au-dessus » sur un bon qui n'a jamais eu de réponse : rien n'est écrit.
  perform pg_temp.egal(pg_temp.aff(v_n, 'ou', 'bon', 'BL-2', null, 'comme_au_dessus') ->> 'resultat', 'deja_pose', 'AF1.16 : « Comme au-dessus » sur un bon sans réponse : rien');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_endroits e where e.facture_id = v_n), 1, 'AF1.16 : (toujours une seule réponse)');
  -- Bons qui se chevauchent : une ligne n'appartient qu'au PREMIER bon qui la contient.
  v_o := pg_temp.fa('O', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 50)),
                    jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 2, 3)));
  perform pg_temp.aff(v_o, 'ou', 'bon', 'BL-2', null, 'stock');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_o, 2)) || ' / ' || pg_temp.ou(pg_temp.lig(v_o, 3)), 'rien:a_choisir:- / bon:stock:-', 'AF1.16 : une ligne n''appartient qu''à un bon');
  -- Bon et ligne inconnus.
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_o, 'ou', 'bon', 'BL-9', null, 'stock')), 'bon_inconnu', 'AF1.16 : bon inconnu');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_o, 'ou', 'ligne', null, gen_random_uuid(), 'stock')), 'ligne_inconnue', 'AF1.16 : ligne inconnue');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_o, 'ou', 'ligne', null, pg_temp.lig(v_m, 1), 'stock')), 'ligne_inconnue', 'AF1.16 : la ligne d''une autre facture');
  -- Parité JS / SQL : la table de cas commune (tests/fixtures/achats/bons-de-livraison-cas.json, recopiée ici mot pour mot ; le test Node vérifie la copie).
  select count(*) into v_k
    from jsonb_array_elements((select j from cas_bons)) c
   where (select coalesce(jsonb_agg(jsonb_build_object('numero', b.numero, 'premiere_ligne', b.premiere_ligne, 'derniere_ligne', b.derniere_ligne) order by b.rang), '[]')
            from public.bons_de_extraction(c -> 'extraction', c -> 'lignes') b) is distinct from c -> 'attendu';
  perform pg_temp.egal(v_k, 0, 'AF1.16 : parité JS / SQL des bons (cas différents)');
  perform pg_temp.egal((select jsonb_array_length((select j from cas_bons))) >= 20, true, 'AF1.16 : la table de cas est bien lue');
end $$;

-- ------------------------------------------------------------------ AF1.17 : quantité changée après un partage ; montant vide ; lignes vides
do $$
declare v_p uuid := pg_temp.fa('P', jsonb_build_array(pg_temp.lg('Ciment', 10, 100), pg_temp.lg('Sable', 1, 100))); l1 uuid; v_n int; r jsonb;
begin
  l1 := pg_temp.lig(v_p, 1);
  perform pg_temp.aff(v_p, 'ou', 'ligne', null, l1, 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 5), pg_temp.part('chantier', pg_temp.id('B'), 5)));
  v_n := pg_temp.n(v_p);
  r := public.corriger_ligne(l1, 'ligne_quantite', '8', false, 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal((select string_agg(v.partage_a_revoir::text || ':' || v.ou || ':' || v.part_montant_ht, ' ') from public.v_affectation_lignes v where v.ligne_id = l1),
                       'true:a_choisir:100.00', 'AF1.17 : partage à revoir, « à choisir », une seule rangée');
  perform pg_temp.egal(pg_temp.n(v_p), v_n, 'AF1.17 : le partage reste en base (rien n''est réécrit)');
  perform pg_temp.egal((select e.reponse from public.v_affectation_endroits e where e.ligne_id = l1), 'partage', 'AF1.17 : la réponse courante est toujours le partage');
  -- Montant de ligne vide : part vide, jamais 0. Ligne vide (« - ») : absente.
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.ligne_id = pg_temp.lig(pg_temp.id('F'), 5) and v.part_montant_ht is null), 1,
                       'AF1.17 : montant vide : part vide');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.ligne_id = pg_temp.lig(pg_temp.id('F'), 6)), 0, 'AF1.17 : la ligne vide n''est pas dans la vue');
end $$;

-- ------------------------------------------------------------------ Précision de la session (préparer AF2) : facture sans lignes, reste non réparti, avoir
do $$
declare v_q uuid := pg_temp.fa('Q', null, null, 100); v_r uuid := pg_temp.fa('R2', jsonb_build_array(pg_temp.lg('Ciment', 1, 80)), null, 100);
  v_av uuid := pg_temp.fa('AV', null, null, 100, 'avoir');
begin
  perform pg_temp.egal((select string_agg(v.rangee || ':' || v.montant_ht || ':' || v.ou || ':' || v.ou_vient_de, ' ') from public.v_affectation_lignes v where v.facture_id = v_q),
                       'toute_la_facture:100.00:a_choisir:rien', 'AF2-prép : facture sans lignes : une rangée pour son en-tête');
  perform pg_temp.aff(v_q, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal((select v.ou || ':' || v.part_montant_ht from public.v_affectation_lignes v where v.facture_id = v_q), 'chantier:100.00', 'AF2-prép : elle porte la réponse de toute la facture');
  perform pg_temp.egal((select string_agg(v.rangee || ':' || v.part_montant_ht, ' ' order by v.rangee) from public.v_affectation_lignes v where v.facture_id = v_r),
                       'ligne:80.00 reste:20.00', 'AF2-prép : l''écart en-tête - lignes est un « reste non réparti »');
  perform pg_temp.egal((select v.rangee || ':' || v.montant_ht || ':' || v.type_document from public.v_affectation_lignes v where v.facture_id = v_av),
                       'toute_la_facture:100.00:avoir', 'AF2-prép : un avoir garde le montant de son en-tête et dit « avoir » (le signe se pose comme 036)');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.facture_id = pg_temp.id('F') and v.rangee <> 'ligne'), 0, 'AF2-prép : lignes = en-tête : pas de reste');
end $$;
-- Un avoir dont les lignes sont lues en NÉGATIF (en-tête 100, lignes −60 et −40) : lignes et parts ramenées au signe de l'en-tête, pas de reste ; une ligne sur un autre chantier.
do $$
declare v_av uuid := pg_temp.fa('AVN', jsonb_build_array(pg_temp.lg('Ciment', 1, -60), pg_temp.lg('Sable', 2, -40)), null, 100, 'avoir');
begin
  perform pg_temp.aff(v_av, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X'));
  perform pg_temp.aff(v_av, 'ou', 'ligne', null, pg_temp.lig(v_av, 2), 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal((select string_agg(v.rangee || ':' || v.montant_ht || ':' || v.part_montant_ht || ':' || split_part(p.nom, '/', 2), ' ' order by v."position")
                          from public.v_affectation_lignes v left join p100 p on p.id = v.chantier_id where v.facture_id = v_av),
                       'ligne:60:60.00:X ligne:40:40.00:Y', 'AF2-prép : avoir à lignes négatives : ramenées au signe de l''en-tête, pas de reste de 200');
  -- Partagée : les parts aussi.
  perform pg_temp.aff(v_av, 'ou', 'ligne', null, pg_temp.lig(v_av, 2), 'partage', null, null, jsonb_build_array(pg_temp.part('chantier', pg_temp.id('A'), 1), pg_temp.part('stock', null, 1)));
  perform pg_temp.egal((select string_agg(v.part_montant_ht::text, ' ' order by v.part_montant_ht) from public.v_affectation_lignes v where v.ligne_id = pg_temp.lig(v_av, 2)),
                       '20.00 20.00', 'AF2-prép : avoir à lignes négatives : les parts au signe de l''en-tête');
end $$;
-- Le reste = en-tête − somme des lignes ARRONDIES (10,005 + 20,004 → 10,01 + 20,00 = 30,01).
do $$
declare v_d uuid := pg_temp.fa('DEC', jsonb_build_array(pg_temp.lg('Vis', 3, 10.005), pg_temp.lg('Clou', 1, 20.004)), null, 30.02);
begin
  perform pg_temp.egal((select string_agg(v.rangee || ':' || v.part_montant_ht, ' ' order by v.rangee, v.part_montant_ht) from public.v_affectation_lignes v where v.facture_id = v_d),
                       'ligne:10.01 ligne:20.00 reste:0.01', 'AF2-prép : reste = en-tête − somme des lignes arrondies');
end $$;
-- Parité « rien posé = mêmes chiffres » : pour chaque facture sans aucune réponse (avoir à lignes négatives et ligne à 3 décimales compris), la somme des parts par
-- chantier redonne exactement (montant HT de la facture, son chantier).
do $$
declare v_k int;
begin
  perform pg_temp.fa('AVN2', jsonb_build_array(pg_temp.lg('Ciment', 1, -60), pg_temp.lg('Sable', 1, -40.004)), null, 100, 'avoir');
  perform pg_temp.fa('DEC2', jsonb_build_array(pg_temp.lg('Vis', 3, 10.005), pg_temp.lg('Clou', 1, 20.004)));
  select count(*) into v_k
    from public.factures f
   where f.montant_ht is not null and not exists (select 1 from public.affectations_achats a where a.facture_id = f.id)
     and (select coalesce(jsonb_agg(jsonb_build_array(x.chantier_id, x.s) order by x.chantier_id), '[]')
            from (select v.chantier_id, sum(v.part_montant_ht) as s from public.v_affectation_lignes v where v.facture_id = f.id group by v.chantier_id) x)
         is distinct from jsonb_build_array(jsonb_build_array(f.chantier_id, f.montant_ht));
  perform pg_temp.egal(v_k, 0, 'AF2-prép : rien posé = mêmes chiffres que la facture (montant HT et chantier)');
  perform pg_temp.egal((select count(*)::int from public.factures f where not exists (select 1 from public.affectations_achats a where a.facture_id = f.id)) >= 8, true,
                       'AF2-prép : (assez de factures sans réponse pour prouver quelque chose)');
end $$;

-- ------------------------------------------------------------------ AF1.14 : isolement des espaces
do $$
declare v_f uuid := pg_temp.id('F'); v_n int := pg_temp.n();
begin
  perform pg_temp.egal(v_n > 0, true, 'AF1.14 : (espace-a a des réponses)');
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal(pg_temp.n() + (select count(*)::int from public.v_affectation_endroits) + (select count(*)::int from public.v_affectation_lignes v where v.facture_id = v_f), 0,
                       'AF1.14 : rien de l''espace-a ne se voit depuis l''espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.affecter_facture(%L, ''ou'', ''facture'', null, null, null, ''stock'', null, null, null, null, null, ''bob@exemple.test'')', v_f)),
                       'facture_introuvable', 'AF1.14 : la facture d''un autre espace est introuvable');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.n(), v_n, 'AF1.14 : rien n''a bougé');
end $$;

-- ------------------------------------------------------------------ AF1.14 : la migration rejouée ne change rien (empreinte des réponses, des droits et des objets)
reset role;
create temp table empreinte_avant as
select (select md5(string_agg(a.id::text || a.ordre || a.reponse, ',' order by a.ordre)) from public.affectations_achats a) as donnees,
       (select md5(string_agg(c.conname || pg_get_constraintdef(c.oid), ',' order by c.conname)) from pg_constraint c where c.conrelid = 'public.affectations_achats'::regclass) as contraintes,
       (select md5(string_agg(t.tgname, ',' order by t.tgname)) from pg_trigger t where t.tgrelid in ('public.affectations_achats'::regclass, 'public.lignes_facture_lues'::regclass, 'public.factures_identite'::regclass) and not t.tgisinternal) as declencheurs,
       (select md5(coalesce(c.relacl::text, '')) from pg_class c where c.oid = 'public.affectations_achats'::regclass) as droits;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/100_affectations_achats.sql
do $$
declare x record;
begin
  select (select md5(string_agg(a.id::text || a.ordre || a.reponse, ',' order by a.ordre)) from public.affectations_achats a) as donnees,
         (select md5(string_agg(c.conname || pg_get_constraintdef(c.oid), ',' order by c.conname)) from pg_constraint c where c.conrelid = 'public.affectations_achats'::regclass) as contraintes,
         (select md5(string_agg(t.tgname, ',' order by t.tgname)) from pg_trigger t where t.tgrelid in ('public.affectations_achats'::regclass, 'public.lignes_facture_lues'::regclass, 'public.factures_identite'::regclass) and not t.tgisinternal) as declencheurs,
         (select md5(coalesce(c.relacl::text, '')) from pg_class c where c.oid = 'public.affectations_achats'::regclass) as droits into x;
  perform pg_temp.egal(row(x.donnees, x.contraintes, x.declencheurs, x.droits)::text, (select row(e.donnees, e.contraintes, e.declencheurs, e.droits)::text from empreinte_avant e),
                       'AF1.14 : la migration rejouée ne change rien');
end $$;

-- ------------------------------------------------------------------ Retour arrière (scripts/100-revenir.sql), puis 100 rejouée : rien n'est perdu
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_rv uuid := pg_temp.fa('RV', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100)));
begin
  perform pg_temp.aff(v_rv, 'ou', 'ligne', null, pg_temp.lig(v_rv, 1), 'stock');
  perform pg_temp.egal(public.facture_a_lignes_affectees(v_rv), true, 'Retour arrière : (préparation : une ligne affectée)');
  -- RB : un bon affecté (Stock), que la relecture faite pendant le retour arrière fera disparaître (seule voie, depuis D-AF-10, vers un bon orphelin qui garde un endroit).
  perform pg_temp.aff(pg_temp.fa('RB', jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 50)),
                                 jsonb_build_array(pg_temp.bon('BL-1', 1, 2), pg_temp.bon('BL-2', 3, 3))), 'ou', 'bon', 'BL-2', null, 'stock');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('RB')), true, 'Retour arrière : (préparation : un bon affecté bloque, D-AF-10)');
end $$;
reset role;
create temp table avant_revenir_100 as select count(*)::bigint as n, md5(string_agg(a.id::text, ',' order by a.ordre)) as ids from public.affectations_achats a;
grant select on avant_revenir_100 to public;
\ir ../scripts/100-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.affectation_achats()') is null, true, 'Retour arrière : le repère est retiré (le serveur dit « pas installée »)');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgname in ('ac_lignes_affectees_garde', 'zy_affectation_miroir_chantier') and not t.tgisinternal), 0,
                       'Retour arrière : les déclencheurs jumeau et miroir sont retirés');
  perform pg_temp.egal(has_table_privilege('porte', 'public.affectations_achats', 'select') or has_table_privilege('porte', 'public.v_affectation_lignes', 'select')
                       or has_function_privilege('porte', 'public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)', 'execute'), false,
                       'Retour arrière : la porte n''a plus aucun droit');
  perform pg_temp.egal((select count(*) from public.affectations_achats), (select n from avant_revenir_100), 'Retour arrière : aucune ligne perdue');
  perform pg_temp.egal((select md5(string_agg(a.id::text, ',' order by a.ordre)) from public.affectations_achats a), (select ids from avant_revenir_100), 'Retour arrière : les mêmes lignes');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', pg_temp.id('RV'),
                         jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100)))), 'ok', 'Retour arrière : remplacer_lignes_facture repasse sur une facture affectée (075)');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remplacer_lignes_facture(%L, %L, ''n8n'')', pg_temp.id('RB'),
                         jsonb_build_array(pg_temp.lg('Ciment', 1, 100), pg_temp.lg('Sable', 1, 100), pg_temp.lg('Gravier', 1, 60)))), 'ok', 'Retour arrière : la facture au bon affecté se relit aussi (075)');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/100_affectations_achats.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.affectation_achats()') is not null, true, 'Retour arrière puis 100 : le repère revient');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgname in ('ac_lignes_affectees_garde', 'zy_affectation_miroir_chantier') and not t.tgisinternal), 2,
                       'Retour arrière puis 100 : les deux déclencheurs reviennent');
  perform pg_temp.egal(has_function_privilege('porte', 'public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)', 'execute')
                       and has_table_privilege('porte', 'public.v_affectation_lignes', 'select'), true, 'Retour arrière puis 100 : la porte retrouve ses droits');
  perform pg_temp.egal((select count(*) from public.affectations_achats), (select n from avant_revenir_100), 'Retour arrière puis 100 : toujours aucune ligne perdue');
  -- Les lignes de RV ont été remplacées : la réponse de la ligne d'avant est orpheline et ne bloque plus rien.
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('RV')), false, 'Retour arrière puis 100 : une réponse sur une ligne archivée ne bloque plus');
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('RB')), false, 'Retour arrière puis 100 : un bon dont les lignes sont archivées ne bloque plus');
end $$;
-- Le bon orphelin de RB garde son endroit (Stock) : visible, « n'existe plus », il ne s'applique à aucune ligne ; seul « Comme au-dessus » s'y pose (et retire la réponse).
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_rb uuid := pg_temp.id('RB');
begin
  perform pg_temp.egal((select e.endroit_existe::text || ':' || e.reponse from public.v_affectation_endroits e where e.facture_id = v_rb and e.niveau = 'bon'), 'false:stock',
                       'Bon orphelin : la réponse reste, marquée « n''existe plus »');
  perform pg_temp.egal(pg_temp.ou(pg_temp.lig(v_rb, 3)), 'rien:a_choisir:-', 'Bon orphelin : il ne s''applique plus à aucune ligne');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(v_rb, 'ou', 'bon', 'BL-2', null, 'aucun')), 'bon_inconnu', 'Bon orphelin : on ne pose plus rien dessus');
  perform pg_temp.egal(pg_temp.aff(v_rb, 'ou', 'bon', 'BL-2', null, 'comme_au_dessus') ->> 'resultat', 'ecrit', 'Bon orphelin : « Comme au-dessus » s''écrit');
  perform pg_temp.egal((select e.reponse || ':' || e.endroit_existe::text || ':' || cardinality(e.lignes_du_bon) from public.v_affectation_endroits e where e.facture_id = v_rb and e.niveau = 'bon'),
                       'comme_au_dessus:false:1', 'Bon orphelin : la réponse est retirée (lignes de la réponse d''avant gardées)');
  perform pg_temp.egal(pg_temp.aff(v_rb, 'ou', 'bon', 'BL-2', null, 'comme_au_dessus') ->> 'resultat', 'deja_pose', 'Bon orphelin : une seconde fois : rien');
end $$;
reset role;
