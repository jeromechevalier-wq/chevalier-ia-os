-- 25 : fermer et rouvrir à n8n l'ancienne voie des décisions (migration 023, PR A1 du 29/11/2026). Données INVENTÉES.
-- A1-9 : AVANT fermer_voie_n8n() rien n'a changé (le robot décide encore, la marque n'existe pas) et robot_reflets ne lance pas decider_facture.
--        APRÈS : robot_reflets ne lance plus les 10 gestes d'une personne et n'écrit plus de décision (même par la vue : 42501) ; il ajoute encore
--        une facture, la relit, écrit ses lignes et une suggestion de l'IA ; decide_par et journal_modifications.qui = app.utilisateur même si un
--        autre nom est envoyé ; rejouer 007 puis 023 laisse la base fermée ; rouvrir_voie_n8n() remet tout.
\ir aides.inc

create or replace function pg_temp.code_erreur(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'aucune';
exception when others then
  return sqlstate;
end $$;
grant execute on function pg_temp.code_erreur(text) to public;
-- Les 10 gestes d'une personne (signatures de 005 et 019).
create or replace function pg_temp.gestes_personne() returns text[] language sql as $$
  select array['public.rouvrir_facture(uuid, text, text, uuid)', 'public.relier_facture_chantier(uuid, uuid, text, uuid)',
               'public.valider_rapprochement(uuid, uuid, numeric, text, uuid)', 'public.refuser_suggestion(uuid, text, uuid)',
               'public.reprendre_suggestion(uuid, text, uuid)', 'public.dissocier_rapprochement(uuid, text, uuid)',
               'public.confirmer_iban(uuid, text, uuid, text, text, uuid)', 'public.revoquer_iban(uuid, text, text, uuid)',
               'public.revoquer_iban_type(uuid, text, text, text, uuid)', 'public.declarer_iban_faux(uuid, text, uuid, text, text, uuid)']
$$;
-- Vrai si la base est fermée à n8n (droits, déclencheurs et marque), faux si elle est ouverte ; une base à moitié fermée lève.
create or replace function pg_temp.fermee() returns boolean language plpgsql as $$
declare v_f text; v_droits int := 0; v_tables int := 0; v_decl int; v_marque boolean;
begin
  foreach v_f in array pg_temp.gestes_personne() loop
    if has_function_privilege('robot_reflets', v_f, 'EXECUTE') then v_droits := v_droits + 1; end if;
    if not has_function_privilege('porte', v_f, 'EXECUTE') then raise exception '% refusée à porte', v_f; end if;
  end loop;
  select count(*)::int into v_tables from unnest(array['factures_decisions', 'ibans_confirmes', 'suggestions_refusees_tous']) t
   where has_table_privilege('robot_reflets', 'public.' || t, 'INSERT') or has_table_privilege('robot_reflets', 'public.' || t, 'UPDATE');
  select count(*)::int into v_decl from pg_trigger where tgname in ('ac_qui_verifie', 'ac_journal_qui_verifie') and not tgisinternal;
  v_marque := to_regprocedure('public.porte_n8n_fermee()') is not null;
  if v_droits = 0 and v_tables = 0 and v_decl = 5 and v_marque then return true; end if;
  if v_droits = 10 and v_tables = 3 and v_decl = 0 and not v_marque then return false; end if;
  raise exception 'Base à moitié fermée : % gestes ouverts au robot, % tables écrites par le robot, % déclencheurs, marque %', v_droits, v_tables, v_decl, v_marque;
end $$;
grant execute on function pg_temp.fermee() to public;
grant execute on function pg_temp.gestes_personne() to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table f25 (nom text primary key, id uuid);
grant select, insert on ids_a, f25 to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_n text; v_id uuid;
begin
  perform pg_temp.robot(null);
  foreach v_n in array array['N-1', 'N-2', 'N-3', 'N-4'] loop
    insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur MARQA', v_n, 100, 20, 120, jsonb_build_object('numero', v_n)) returning id into v_id;
    insert into f25 values (v_n, v_id);
  end loop;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ AVANT : rien n'a changé (installer 023 ne ferme rien)
reset role;
do $$ begin
  perform pg_temp.egal(pg_temp.fermee(), false, 'A1-9 avant : base ouverte, pas de marque');
  if has_function_privilege('robot_reflets', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)', 'EXECUTE') then
    raise exception 'A1-9 avant : robot_reflets lance decider_facture (même après le 2e passage des migrations)';
  end if;
end $$;
do $$
declare f text; r text;
begin
  foreach f in array array['public.fermer_voie_n8n()', 'public.rouvrir_voie_n8n()'] loop
    foreach r in array array['public', 'porte', 'robot_reflets', 'indicateurs'] loop
      if has_function_privilege(r, f, 'EXECUTE') then raise exception 'Droits : % ouverte à %', f, r; end if;
    end loop;
  end loop;
end $$;
-- Le robot décide encore par la vue (ancienne voie de n8n) et lance encore un geste d'une personne.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  -- L'ancienne voie : n8n écrit la décision dans la vue, avec l'identifiant tiré du ticket (personne_id n'est pas au robot).
  update public.factures set statut = 'refusee', motif_refus = 'Refus par l''ancienne voie', decide_par = 'alice-marqa@exemple.test',
    decide_par_id = '00000000-0000-4000-8000-0000000000a1'
  where id = (select id from f25 where nom = 'N-1');
  perform pg_temp.egal((select statut::text || '|' || decide_par from public.factures where id = (select id from f25 where nom = 'N-1')),
                       'refusee|alice-marqa@exemple.test', 'A1-9 avant : le robot décide encore (deux voies ouvertes)');
  perform public.rouvrir_facture((select id from f25 where nom = 'N-1'), 'Rouverte par l''ancienne voie', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text from public.factures where id = (select id from f25 where nom = 'N-1')), 'a_valider', 'A1-9 avant : le robot rouvre encore');
end $$;

-- ------------------------------------------------------------------ LA BASCULE : fermer_voie_n8n(), par le propriétaire de la base
reset role;
select public.fermer_voie_n8n();
do $$ begin perform pg_temp.egal(pg_temp.fermee(), true, 'A1-9 après : base fermée, marque posée'); end $$;
-- Rejouer fermer_voie_n8n() ne change rien.
select public.fermer_voie_n8n();
do $$ begin
  perform pg_temp.egal(pg_temp.fermee(), true, 'A1-9 : fermer deux fois = fermée');
  if not has_function_privilege('porte', 'public.porte_n8n_fermee()', 'EXECUTE') or not has_function_privilege('robot_reflets', 'public.porte_n8n_fermee()', 'EXECUTE') then
    raise exception 'A1-9 : la marque doit se voir dans le catalogue de porte et de robot_reflets';
  end if;
  if has_function_privilege('public', 'public.porte_n8n_fermee()', 'EXECUTE') then raise exception 'A1-9 : marque ouverte à tous'; end if;
end $$;

-- Deux articles VRAIMENT libres (ni rapprochés, ni suggérés, ni refusés), créés ici pour la suggestion de l'IA ci-dessous (correction Fable de la PR 813).
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
create temp table libres25 (rang int primary key, id uuid not null);
grant select on libres25 to public;
insert into libres25 values
  (1, public.article_pour_ligne((select fournisseur_id from ids_a), 'LIBRE-25-1', 'Gravier libre 1', 'kg', null, null, 'alice-marqa@exemple.test', null)),
  (2, public.article_pour_ligne((select fournisseur_id from ids_a), 'LIBRE-25-2', 'Gravier libre 2', 'kg', null, null, 'alice-marqa@exemple.test', null));

-- Le robot : plus de décision, plus de geste d'une personne ; il garde l'ajout, la relecture, ses lignes et les suggestions de l'IA.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$
declare v_f uuid := (select id from f25 where nom = 'N-2'); v_id uuid; v_r jsonb; v_art uuid;
begin
  perform pg_temp.egal(pg_temp.code_erreur(format('update public.factures set statut = %L, motif_refus = %L, decide_par = %L, decide_par_id = %L where id = %L',
                         'refusee', 'Robot', 'alice-marqa@exemple.test', '00000000-0000-4000-8000-0000000000a1', v_f)), '42501', 'A1-9 après : le robot ne décide plus par la vue');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.rouvrir_facture(%L, %L, %L)', (select facture_refusee_id from ids_a), 'Robot', 'n8n')), '42501', 'A1-9 après : rouvrir refusé');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.relier_facture_chantier(%L, %L, %L)', v_f, (select chantier_id from ids_a), 'n8n')), '42501', 'A1-9 après : relier refusé');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.valider_rapprochement(%L, %L, 1, %L)', (select article_id from ids_a), (select reference_id from ids_a), 'n8n')), '42501', 'A1-9 après : rapprocher refusé');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', (select fournisseur_id from ids_a), 'FR7630006000011234567890189', 'Robot', 'n8n')), '42501', 'A1-9 après : IBAN faux refusé');
  perform pg_temp.egal(pg_temp.code_erreur(format('insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values (%L, %L, %L, %L, %L)',
                         v_f, 'refuser', 'n8n', gen_random_uuid(), 'Robot')), '42501', 'A1-9 après : pas d''écriture directe de décision');
  perform pg_temp.egal((select statut::text from public.factures where id = v_f), 'a_valider', 'A1-9 après : rien n''a changé');
  -- Ce que n8n fait encore.
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'N-9', 100, 20, 120, '{"numero": "N-9"}') returning id into v_id;
  update public.factures set extraction = '{"numero": "N-9", "relu": true}', montant_ht = 101 where id = v_id;   -- relecture
  perform pg_temp.egal((select montant_ht from public.factures where id = v_id), 101.00::numeric(12,2), 'A1-9 après : le robot relit une facture');
  perform public.remplacer_lignes_facture(v_id, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-9', 'designation', 'Sable', 'quantite', 1,
    'unite', 'kg', 'prix_unitaire_ht', 101, 'montant_ht', 101, 'taux_tva', 20)), 'n8n');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = v_id), 1, 'A1-9 après : le robot écrit les lignes');
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher(10)) >= 0, true, 'A1-9 après : catalogue_a_rapprocher');
  perform pg_temp.egal((select count(*)::int from public.references_pour_suggestion()) >= 0, true, 'A1-9 après : references_pour_suggestion');
  -- Les suggestions de l'IA : une VRAIE suggestion sur les deux articles libres (le déclencheur ac_qui_verifie de rapprochements_articles_tous est joué),
  -- envoyée avec un autre nom : la ligne est une suggestion (pas une validation) et le journal la signe « n8n » (app.utilisateur).
  v_r := public.suggerer_groupe_rapprochement('Gravier de référence 25', 'kg',
    jsonb_build_array(jsonb_build_object('article_fournisseur_id', (select id from libres25 where rang = 1), 'coefficient', 1),
                      jsonb_build_object('article_fournisseur_id', (select id from libres25 where rang = 2), 'coefficient', 2)), 'pirate@exemple.test');
  perform pg_temp.egal((v_r ->> 'ecrits')::int, 2, 'A1-9 après : le robot écrit encore une suggestion de l''IA (2 articles)');
  v_art := (select id from libres25 where rang = 1);
  perform pg_temp.egal((select suggere_par_ia::text || '|' || (valide_le is null)::text || '|' || coalesce(valide_par, '') from public.rapprochements_articles where article_fournisseur_id = v_art),
                       'true|true|', 'A1-9 après : la ligne est une suggestion de l''IA (suggere_par_ia, ni validée ni signée)');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = v_art and action = 'suggestion' order by id desc limit 1),
                       'n8n', 'A1-9 après : la suggestion est signée « n8n » au journal, pas le nom envoyé');
  -- Ce qu'il écrit est signé « n8n » au journal, même s'il envoie un autre nom.
  v_id := public.creer_chantier('Chantier du robot', null, null, null, 0, 'en_cours', null, null, 'pirate@exemple.test');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'chantiers' and enregistrement_id = v_id order by id desc limit 1), 'n8n',
                       'A1-9 après : journal_modifications.qui = app.utilisateur (n8n)');
end $$;

-- La personne (porte) décide ; ce qui est écrit vient de app.utilisateur, jamais du nom envoyé.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
set role porte;
do $$
declare v_f uuid := (select id from f25 where nom = 'N-3'); v_ch uuid;
begin
  perform public.decider_facture(v_f, 'refuser', null, null, 'Pas pour nous', null, 'mallory@exemple.test');
  perform pg_temp.egal((select decide_par from public.factures where id = v_f), 'alice-marqa@exemple.test', 'A1-9 après : decide_par = app.utilisateur');
  v_ch := public.creer_chantier('Chantier d''Alice', null, null, null, 0, 'en_cours', null, null, 'mallory@exemple.test');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'chantiers' and enregistrement_id = v_ch order by id desc limit 1), 'alice-marqa@exemple.test',
                       'A1-9 après : journal = app.utilisateur');
  perform public.rouvrir_facture(v_f, 'Rouverte par la personne', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text from public.factures where id = v_f), 'a_valider', 'A1-9 après : la personne rouvre (rôle porte)');
end $$;

-- ------------------------------------------------------------------ Rejouer 007 rouvre les droits ; rejouer jusqu'à 023 referme
reset role;
\ir ../migrations/007_droits_et_registre.sql
do $$ begin
  if not has_function_privilege('robot_reflets', 'public.rouvrir_facture(uuid, text, text, uuid)', 'EXECUTE') then
    raise exception 'A1-9 : le rejeu de 007 devait redonner les droits (sinon ce test ne prouve rien)';
  end if;
end $$;
\ir ../migrations/022_decider_facture.sql
\ir ../migrations/023_voie_n8n.sql
do $$ begin
  perform pg_temp.egal(pg_temp.fermee(), true, 'A1-9 : rejouer 007 puis 022 et 023 laisse la base fermée');
  if has_function_privilege('robot_reflets', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)', 'EXECUTE') then
    raise exception 'A1-9 : decider_facture rouverte au robot par le rejeu';
  end if;
end $$;

-- ------------------------------------------------------------------ RETOUR ARRIÈRE : rouvrir_voie_n8n() remet tout
select public.rouvrir_voie_n8n();
do $$ begin perform pg_temp.egal(pg_temp.fermee(), false, 'A1-9 : rouverte'); end $$;
select public.rouvrir_voie_n8n();
-- Rejouer 023 sur une base rouverte : elle reste ouverte.
\ir ../migrations/023_voie_n8n.sql
do $$ begin perform pg_temp.egal(pg_temp.fermee(), false, 'A1-9 : rouvrir deux fois, puis rejouer 023 = ouverte'); end $$;
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  update public.factures set statut = 'refusee', motif_refus = 'Refus par l''ancienne voie', decide_par = 'alice-marqa@exemple.test',
    decide_par_id = '00000000-0000-4000-8000-0000000000a1'
  where id = (select id from f25 where nom = 'N-4');
  perform pg_temp.egal((select statut::text || '|' || decide_par from public.factures where id = (select id from f25 where nom = 'N-4')),
                       'refusee|alice-marqa@exemple.test', 'A1-9 : après rouvrir_voie_n8n, le robot décide de nouveau');
end $$;
reset role;
