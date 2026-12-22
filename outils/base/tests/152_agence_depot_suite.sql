-- 152 : L'AGENCE TROUVÉE PAR LE LOGICIEL, CÔTÉ ROUTINE (migration 152, brief AD3). Données INVENTÉES seulement (espaces espace-a et espace-b, « Fournisseur A », « Agence 1 »,
-- « 04000 Ville A », adresses en exemple.test, 100 €). Chaque message commence par le numéro du critère du brief (AD3-13, AD3-14, AD3-15, AD3-18) ou par « R » (rejeu,
-- retour arrière, aucune donnée touchée).
-- Ces tests ne font PAS partie de la coche « Tests » du Mac : « node outils/base/tester.js » puis « --comme-cloudsql » (et le workflow « Base » sur GitHub).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- R1 (début) : la migration se rejoue (second passage sans erreur), après 007 (qui redonne des droits à tous les rôles) et après un rejeu de 149 (qui remet sa porte).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/149_agence_par_le_depot.sql
\ir ../migrations/152_agence_depot_suite.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p152 (nom text primary key, id uuid);
grant select, insert, update on p152 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p152 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p152 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int default 0) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.siren_de(p_cle text) returns text language sql as $$
  select pg_temp.siren(case p_cle when 'A' then '7152001' when 'B' then '7152002' else '7152003' end)
$$;
-- fa(nom, SIREN lu) : une facture de 100 € « à traiter » lue par le robot (n8n), avec le SIREN lu (le fournisseur de la facture, 104).
create or replace function pg_temp.fa(p_nom text, p_siren text) returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 3, 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.prop(p_f uuid, p_ag uuid, p_raison text, p_preuve jsonb default null, p_decl text default 'lecture') returns jsonb language sql as $$
  select public.proposer_agence_facture(p_f, p_ag, p_raison, p_preuve, p_decl)
$$;
create or replace function pg_temp.refus(p_f uuid, p_ag uuid, p_raison text, p_preuve jsonb) returns text language sql as $$
  select coalesce(public.proposer_agence_facture(p_f, p_ag, p_raison, p_preuve, 'lecture') ->> 'refus', 'ecrite')
$$;
create or replace function pg_temp.nb_agence(p_f uuid) returns integer language sql as $$
  select count(*)::int from public.propositions_ia p where p.objet_cle = p_f::text and p.case_code = 'agence'
$$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select f.statut::text from public.factures f where f.id = p_f $$;
-- Un dépôt de preuve : code postal, ville, adresse.
create or replace function pg_temp.depot(p_cp text, p_ville text, p_adresse text default null) returns jsonb language sql as $$
  select jsonb_build_object('code_postal', p_cp, 'ville', p_ville, 'adresse', p_adresse)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : deux espaces, fournisseurs A et B, agences
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_de('A'), 0), null, 'Fournisseur A', 'Agence 1', 'Ville A', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('A1', x.agence_id);
    perform pg_temp.garder('FA', x.entreprise_id);
    perform pg_temp.garder('A2', public.ajouter_agence(x.entreprise_id, pg_temp.siret(pg_temp.siren_de('A'), 2), 'Agence 2', 'Ville B', current_setting('app.utilisateur')));
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_de('B'), 0), null, 'Fournisseur B', 'Agence B1', 'Ville A', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('B1', x.agence_id);
  end loop;
end $$;

-- ------------------------------------------------------------------ AD3-13 : la personne gagne toujours ; la preuve compte
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('AD313', pg_temp.siren_de('A')); g uuid := pg_temp.fa('AD313g', pg_temp.siren_de('A')); h uuid := pg_temp.fa('AD313h', pg_temp.siren_de('A'));
        v_n integer; v_m integer; r jsonb;
begin
  -- Une personne accepte g avec l'agence 2 ; h est rejetée.
  perform public.assurer_cases_facture(g, 'arrivee');
  perform public.assurer_cases_facture(h, 'arrivee');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform public.decider_facture(g, 'accepter', pg_temp.id('A2'), null, null, null, current_setting('app.utilisateur'));
  perform public.rejeter_facture(h, 'erreur', 'Envoyée par erreur', null, 'a_valider', current_setting('app.utilisateur'));
  -- Une agence 3 désactivée, une agence 4 fusionnée dans l'agence 1.
  perform pg_temp.garder('A3', public.ajouter_agence(pg_temp.id('FA'), null, 'Agence 3', 'Ville C', current_setting('app.utilisateur')));
  perform public.desactiver_agence(pg_temp.id('A3'), current_setting('app.utilisateur'));
  perform pg_temp.garder('A4', public.ajouter_agence(pg_temp.id('FA'), null, 'Agence 4', 'Ville D', current_setting('app.utilisateur')));
  perform public.fusionner_agence(pg_temp.id('A4'), pg_temp.id('A1'), current_setting('app.utilisateur'));
  v_n := pg_temp.nb_agence(g); v_m := pg_temp.nb_agence(h);
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.refus(g, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'deja_choisie_par_une_personne', 'AD3-13 : une facture qui compte : refus');
  perform pg_temp.egal(pg_temp.refus(h, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'facture_rejetee', 'AD3-13 : une facture rejetée : refus');
  perform pg_temp.egal(pg_temp.nb_agence(g) || '/' || pg_temp.nb_agence(h), v_n || '/' || v_m, 'AD3-13 : rien n''est écrit sur elles');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = g), pg_temp.id('A2'), 'AD3-13 : l''agence choisie par la personne reste la sienne');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('B1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'agence_autre_fournisseur', 'AD3-13 : agence d''un autre fournisseur : refus');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A3'), 'depot_une_agence', pg_temp.depot('04000', 'Ville C')), 'agence_inactive', 'AD3-13 : agence désactivée : refus');
  perform pg_temp.egal(pg_temp.nb_agence(f), 0, 'AD3-13 : aucun refus n''écrit de ligne');
  -- Fusionnée : sa cible. Mode lu : manuel par défaut.
  r := pg_temp.prop(f, pg_temp.id('A4'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A', '1 rue Exemple 04000 Ville A'));
  perform pg_temp.egal(r ->> 'ecrite' || '|' || (r ->> 'agence_id'), 'true|' || pg_temp.id('A1'), 'AD3-13 : une agence fusionnée est remplacée par sa cible');
  perform pg_temp.egal((select p.mode_lu || '|' || p.raison from public.propositions_ia p where p.id = (r ->> 'proposition_id')::uuid), 'manuel|depot_une_agence', 'AD3-13 : mode lu manuel par défaut');
  -- Même valeur, même raison, même preuve : rien.
  v_n := pg_temp.nb_agence(f);
  r := pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A', '1 rue Exemple 04000 Ville A'));
  perform pg_temp.egal(r ->> 'ecrite' || '|' || (r ->> 'refus'), 'false|meme_proposition', 'AD3-13 : même valeur, même raison, même preuve : réponse calme');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n, 'AD3-13 : aucune ligne ajoutée');
  -- Même valeur et même raison, preuve différente (adresse du dépôt corrigée) : une ligne de plus, avec la nouvelle preuve.
  r := pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A', '3 avenue Exemple 04000 Ville A'), 'relecture');
  perform pg_temp.egal(r ->> 'ecrite', 'true', 'AD3-13 : la preuve compte : une ligne de plus');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n + 1, 'AD3-13 : une seule ligne de plus');
  perform pg_temp.egal((select t.preuve ->> 'adresse' from public.factures_agence_trouvee t where t.facture_id = f), '3 avenue Exemple 04000 Ville A', 'AD3-13 : la vue montre la nouvelle preuve');
  -- Jamais l'agence de la facture, jamais une décision.
  perform pg_temp.egal(pg_temp.statut(f) || '|' || coalesce((select etablissement_id::text from public.factures_identite where id = f), '-'), 'a_valider|-',
    'AD3-13 : la facture reste à traiter, son agence n''est pas écrite');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where facture_id = f), 0, 'AD3-13 : aucune décision');
end $$;

-- ------------------------------------------------------------------ AD3-14 : la forme de la preuve suit la raison
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('AD314', pg_temp.siren_de('A')); s1 text := pg_temp.siret(pg_temp.siren_de('A'), 0); v_n integer;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  -- Les quatre raisons « dépôt » : code postal de 5 chiffres et ville non vide ; adresse facultative ; ni règle ni SIRET.
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', null), 'preuve_invalide', 'AD3-14 : depot_une_agence sans preuve');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', '{"ville": "Ville A"}'), 'preuve_invalide', 'AD3-14 : depot_une_agence sans code postal');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('4000', 'Ville A')), 'preuve_invalide', 'AD3-14 : code postal de 4 chiffres');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', '  ')), 'preuve_invalide', 'AD3-14 : ville vide');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', '{"code_postal": 4000, "ville": "Ville A"}'), 'preuve_invalide', 'AD3-14 : code postal qui n''est pas un texte');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A') || '{"regle": 1}'), 'preuve_invalide', 'AD3-14 : un dépôt ne porte pas de règle');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_sans_agence', '{"regle": 2}'), 'preuve_invalide', 'AD3-14 : depot_sans_agence avec une règle');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_plusieurs_agences', null), 'preuve_invalide', 'AD3-14 : depot_plusieurs_agences sans preuve');
  perform pg_temp.egal(pg_temp.refus(f, null, 'agences_sans_ville', '{"code_postal": "04000"}'), 'preuve_invalide', 'AD3-14 : agences_sans_ville sans ville');
  -- siret_secours : règle 1, 2 ou 3 ; SIRET de 14 chiffres obligatoire pour la règle 1 ; aucune clé de dépôt.
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', null), 'preuve_invalide', 'AD3-14 : siret_secours sans preuve');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', '{"regle": 1}'), 'preuve_invalide', 'AD3-14 : règle 1 sans SIRET');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', jsonb_build_object('regle', 1, 'siret', left(s1, 13))), 'preuve_invalide', 'AD3-14 : règle 1, SIRET de 13 chiffres');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', jsonb_build_object('regle', 2, 'siret', s1, 'ville', 'Ville A')), 'preuve_invalide', 'AD3-14 : le secours ne porte pas de dépôt');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', '{"siret": null}'), 'preuve_invalide', 'AD3-14 : secours sans règle');
  -- siret_plusieurs_villes : un SIRET de 14 chiffres, rien d'autre ; pas_de_depot_ni_siret : aucune preuve ; fournisseur_sans_agence : aucune ou un dépôt.
  perform pg_temp.egal(pg_temp.refus(f, null, 'siret_plusieurs_villes', null), 'preuve_invalide', 'AD3-14 : siret_plusieurs_villes sans SIRET');
  perform pg_temp.egal(pg_temp.refus(f, null, 'siret_plusieurs_villes', jsonb_build_object('siret', s1, 'ville', 'Ville A')), 'preuve_invalide', 'AD3-14 : siret_plusieurs_villes avec une ville');
  perform pg_temp.egal(pg_temp.refus(f, null, 'pas_de_depot_ni_siret', '{"ville": "autre preuve"}'), 'preuve_invalide', 'AD3-14 : pas_de_depot_ni_siret avec une preuve');
  perform pg_temp.egal(pg_temp.refus(f, null, 'fournisseur_sans_agence', '{"siret": null}'), 'preuve_invalide', 'AD3-14 : fournisseur_sans_agence avec autre chose qu''un dépôt');
  perform pg_temp.egal(pg_temp.nb_agence(f), 0, 'AD3-14 : aucune forme refusée n''écrit de ligne');
  -- Les bonnes formes passent, une à une (chacune change la valeur ou la raison).
  perform pg_temp.egal(pg_temp.refus(f, null, 'pas_de_depot_ni_siret', null), 'ecrite', 'AD3-14 : pas_de_depot_ni_siret sans preuve');
  perform pg_temp.egal(pg_temp.refus(f, null, 'fournisseur_sans_agence', null), 'ecrite', 'AD3-14 : fournisseur_sans_agence sans preuve');
  perform pg_temp.egal(pg_temp.refus(f, null, 'fournisseur_sans_agence', pg_temp.depot('04999', 'Ville E', '2 rue Exemple 04999 Ville E')), 'ecrite', 'AD3-14 : fournisseur_sans_agence avec le dépôt');
  perform pg_temp.egal(pg_temp.refus(f, null, 'siret_plusieurs_villes', jsonb_build_object('siret', s1)), 'ecrite', 'AD3-14 : siret_plusieurs_villes avec le SIRET');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', jsonb_build_object('regle', 1, 'siret', s1)), 'ecrite', 'AD3-14 : secours règle 1 avec le SIRET');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', '{"regle": 3}'), 'ecrite', 'AD3-14 : secours règle 3 sans SIRET');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'siret_secours', jsonb_build_object('regle', 2, 'siret', s1)), 'ecrite', 'AD3-14 : secours règle 2 avec le SIRET');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_sans_agence', pg_temp.depot('04999', 'Ville E')), 'ecrite', 'AD3-14 : depot_sans_agence sans adresse');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_plusieurs_agences', pg_temp.depot('04000', 'Ville A', '1 rue Exemple')), 'ecrite', 'AD3-14 : depot_plusieurs_agences');
  perform pg_temp.egal(pg_temp.refus(f, null, 'agences_sans_ville', pg_temp.depot('04000', 'Ville A')), 'ecrite', 'AD3-14 : agences_sans_ville');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'ecrite', 'AD3-14 : depot_une_agence');
  -- Les cases ont été posées à l'arrivée (2), puis 11 propositions.
  perform pg_temp.egal(pg_temp.nb_agence(f), 12, 'AD3-14 : une ligne par proposition acceptée');
end $$;

-- ------------------------------------------------------------------ AD3-18 : une preuve avec une clé nulle ne fait aucun doublon
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('AD318', pg_temp.siren_de('A')); v_n integer;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_sans_agence', pg_temp.depot('04999', 'Ville E', null)), 'ecrite', 'AD3-18 : premier passage');
  v_n := pg_temp.nb_agence(f);
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_sans_agence', pg_temp.depot('04999', 'Ville E', null)), 'meme_proposition', 'AD3-18 : deuxième passage, même preuve avec adresse nulle');
  perform pg_temp.egal(pg_temp.refus(f, null, 'depot_sans_agence', '{"ville": "Ville E", "adresse": null, "code_postal": "04999"}'), 'meme_proposition', 'AD3-18 : clés dans un autre ordre');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n, 'AD3-18 : aucune ligne ajoutée');
end $$;

-- ------------------------------------------------------------------ AD3-15 : la vue neuve ; droits ; n8n refusé
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('AD315', pg_temp.siren_de('A')); g uuid := pg_temp.fa('AD315g', pg_temp.siren_de('A')); x record;
begin
  perform public.assurer_cases_facture(g, 'arrivee');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.prop(f, null, 'depot_sans_agence', pg_temp.depot('04999', 'Ville E'));
  perform pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A'), 'relecture');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  select * into x from public.factures_agence_trouvee t where t.facture_id = f;
  perform pg_temp.egal(x.agence_id || '|' || x.raison || '|' || (x.preuve ->> 'ville'), pg_temp.id('A1') || '|depot_une_agence|Ville A', 'AD3-15 : la DERNIÈRE proposition de la facture');
  perform pg_temp.egal(x.proposition_id, (select p.id from public.propositions_ia p where p.objet_cle = f::text and p.case_code = 'agence' order by p.ordre desc limit 1), 'AD3-15 : son identifiant');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = f), 1, 'AD3-15 : une ligne par facture');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = g), 0, 'AD3-15 : une facture sans proposition rangée (cases seules) n''y est pas');
  -- Une abstention : agence vide, raison et preuve.
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.prop(f, null, 'depot_plusieurs_agences', pg_temp.depot('04000', 'Ville A'), 'relecture');
  perform pg_temp.egal((select coalesce(t.agence_id::text, '-') || '|' || t.raison from public.factures_agence_trouvee t where t.facture_id = f), '-|depot_plusieurs_agences', 'AD3-15 : une abstention');
  -- L'autre espace ne voit rien de celui-ci.
  perform pg_temp.devant('espace-b', 'bob@exemple.test', 'ecran');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = f), 0, 'AD3-15 : un autre espace ne voit pas la proposition');
  -- Droits : la porte seulement (écran et assistant), jamais n8n, les indicateurs, le robot du courrier ni celui de la lecture.
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_agence_trouvee', 'select'), true, 'AD3-15 : la porte lit la vue');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.factures_agence_trouvee', 'select'), false, 'AD3-16 : n8n (robot_reflets) ne la lit pas');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.factures_agence_trouvee', 'select'), false, 'AD3-15 : les indicateurs non plus (après le rejeu de 007)');
  perform pg_temp.egal(has_table_privilege('robot_courrier', 'public.factures_agence_trouvee', 'select'), false, 'AD3-15 : le robot du courrier non plus');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_agence_trouvee', 'select'), false, 'AD3-15 : le robot de la lecture non plus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_agence_trouvee', 'insert'), false, 'AD3-15 : la vue ne s''écrit pas');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'AD3-16 : n8n n''appelle pas la porte');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'AD3-16 : les indicateurs non plus');
  perform pg_temp.egal(has_function_privilege('porte', 'public.agence_depot_suite()', 'execute'), true, 'AD3-15 : le repère, pour la porte');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.agence_depot_suite()', 'execute'), false, 'AD3-15 : le repère, pas pour n8n');
  -- La voie du robot reste la seule (non-régression de 149).
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'voie_refusee', 'AD3-16 : l''écran ne propose pas');
end $$;

-- ------------------------------------------------------------------ AD3-17 bis : l'humain a le dernier mot : une facture rejetée (refuser) ou rouverte sort de la vue
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('AD317r', pg_temp.siren_de('A')); g uuid := pg_temp.fa('AD317o', pg_temp.siren_de('A')); h uuid := pg_temp.fa('AD317t', pg_temp.siren_de('A'));
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A'));
  perform pg_temp.prop(g, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A'));
  perform pg_temp.prop(h, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A'));
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id in (f, g, h)), 3, 'AD3-17 bis : trois factures à traiter, trois agences trouvées');
  perform public.decider_facture(f, 'refuser', null, null, 'Pas pour nous', null, current_setting('app.utilisateur'));
  perform public.decider_facture(g, 'accepter', pg_temp.id('A2'), null, null, null, current_setting('app.utilisateur'));
  perform public.rouvrir_facture(g, 'Erreur d''agence', current_setting('app.utilisateur'), null);
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = f), 0, 'AD3-17 bis : une facture refusée n''est plus « trouvée par le logiciel »');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = g), 0, 'AD3-17 bis : une facture rouverte non plus');
  perform pg_temp.egal((select count(*)::int from public.factures_agence_trouvee t where t.facture_id = h), 1, 'AD3-17 bis : une facture à traiter reste');
  perform pg_temp.egal((select count(*)::int from public.propositions_ia p where p.objet_cle in (f::text, g::text) and p.case_code = 'agence' and p.raison is not null), 2,
    'AD3-17 bis : les propositions restent rangées (rien n''est supprimé)');
end $$;

-- ------------------------------------------------------------------ R : rejeu, factures_cases_ia intacte, retour arrière réel, aucune donnée touchée
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table photo_152 as
  select (select count(*) from public.propositions_ia) as nb_prop, (select count(*) from public.factures_decisions) as nb_dec,
         (select string_agg(id::text || ':' || coalesce(etablissement_id::text, '-'), ',' order by id) from public.factures_identite) as ag,
         pg_get_viewdef('public.factures_cases_ia'::regclass) as vue_cases;
grant select on photo_152 to public;
\ir ../migrations/152_agence_depot_suite.sql
\ir aides.inc
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal((select nb_prop || '|' || nb_dec || '|' || ag from photo_152),
    (select (select count(*) from public.propositions_ia) || '|' || (select count(*) from public.factures_decisions) || '|'
            || (select string_agg(id::text || ':' || coalesce(etablissement_id::text, '-'), ',' order by id) from public.factures_identite)),
    'R1 : le rejeu de 152 ne touche aucune ligne (propositions, décisions, agences des factures)');
  perform pg_temp.egal(pg_get_viewdef('public.factures_cases_ia'::regclass), (select vue_cases from photo_152), 'AD3-15 : factures_cases_ia identique après le rejeu de 152');
end $$;

-- R3 : retour arrière réel (aucune ligne supprimée), la porte redevient celle de 149, puis réinstallation.
\ir ../scripts/152-revenir.sql
do $$
declare f uuid;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regclass('public.factures_agence_trouvee') is null, true, 'R3 : la vue est retirée');
  perform pg_temp.egal(to_regprocedure('public.agence_depot_suite()') is null, true, 'R3 : le repère est retiré');
  perform pg_temp.egal(to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is not null, true, 'R3 : la porte de 149 reste');
  perform pg_temp.egal(pg_get_viewdef('public.factures_cases_ia'::regclass), (select vue_cases from photo_152), 'AD3-15 : factures_cases_ia identique après le retour arrière');
  perform pg_temp.egal((select nb_prop || '|' || nb_dec || '|' || ag from photo_152),
    (select (select count(*) from public.propositions_ia) || '|' || (select count(*) from public.factures_decisions) || '|'
            || (select string_agg(id::text || ':' || coalesce(etablissement_id::text, '-'), ',' order by id) from public.factures_identite)),
    'R3 : aucune ligne supprimée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), true, 'R3 : la porte de 149 garde ses droits');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'R3 : toujours pas n8n');
end $$;
-- Avec la porte de 149 : la preuve n'est plus comparée (même valeur, même raison, autre preuve = réponse calme) et sa forme n'est plus liée à la raison.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare f uuid := pg_temp.fa('R3', pg_temp.siren_de('A'));
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', null), 'ecrite', 'R3 : 149 accepte une preuve nulle pour un dépôt');
  perform pg_temp.egal(pg_temp.refus(f, pg_temp.id('A1'), 'depot_une_agence', pg_temp.depot('04000', 'Ville A')), 'meme_proposition', 'R3 : 149 ne compare pas la preuve');
end $$;
reset role;
\ir ../scripts/152-revenir.sql
\ir ../migrations/152_agence_depot_suite.sql
\ir aides.inc
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regclass('public.factures_agence_trouvee') is not null and to_regprocedure('public.agence_depot_suite()') is not null, true,
    'R3 : le retour arrière se rejoue, et 152 se réinstalle après');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_agence_trouvee', 'select'), true, 'R3 : avec ses droits');
  perform pg_temp.egal(pg_get_viewdef('public.factures_cases_ia'::regclass), (select vue_cases from photo_152), 'AD3-15 : factures_cases_ia identique après la réinstallation');
end $$;
