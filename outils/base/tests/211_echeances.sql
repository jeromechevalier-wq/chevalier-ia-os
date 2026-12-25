-- 211 : LE MODULE « ÉCHÉANCES », CÔTÉ BASE : listes de départ, gestes, états, verrous, voies, routine de l'e-mail, retour arrière. Critères E1A-B1 à E1A-B18.
-- Données INVENTÉES seulement (« Salarié A », « Utilitaire 1 », « Sous-traitant A », adresses en @exemple.test).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.moi(p_espace text default 'echea') returns void language plpgsql as $$
begin
  perform pg_temp.devant(p_espace, 'alice@exemple.test', 'ecran');
end $$;
create temp table p211 (nom text primary key, id uuid);
grant select, insert, update on p211 to public;
create or replace function pg_temp.id(p_nom text) returns uuid language sql as $$ select id from p211 where nom = p_nom $$;
create or replace function pg_temp.garder(p_nom text, p_id uuid) returns void language sql as $$
  insert into p211 values (p_nom, p_id) on conflict (nom) do update set id = excluded.id $$;
create or replace function pg_temp.doc(p_code text) returns uuid language sql as $$ select d.id from public.echeances_documents d where d.code = p_code $$;
create or replace function pg_temp.jour(p_plus integer default 0) returns date language sql as $$ select public.echeances_jour() + p_plus $$;
create or replace function pg_temp.etat(p_fiche uuid) returns text language sql as $$
  select e.etat || '|' || coalesce(e.jours::text, '-') || '|' || e.a_traiter from public.v_echeances_etats e where e.id = p_fiche $$;
create or replace function pg_temp.nb(p_table text) returns integer language plpgsql as $$
declare v integer;
begin
  execute format('select count(*) from public.%I', p_table) into v;
  return v;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le répertoire et les fournisseurs inventés (deux espaces)
set role porte;
select pg_temp.moi('echea');
do $$
declare v_sal uuid; v_cli uuid;
begin
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_sal from public.crmsql_etiquettes e where e.code = 'salarie';
  select e.id into v_cli from public.crmsql_etiquettes e where e.code = 'client_particulier';
  perform pg_temp.garder('salA', public.crmsql_creer_personne('Salarié A', null, null, null, null, null, null, null, array[v_sal], false, 'alice@exemple.test'));
  perform pg_temp.garder('salB', public.crmsql_creer_personne('Salarié B', null, null, null, null, null, null, null, array[v_sal], false, 'alice@exemple.test'));
  perform pg_temp.garder('client', public.crmsql_creer_personne('Client A', null, null, null, null, null, null, null, array[v_cli], false, 'alice@exemple.test'));
end $$;
insert into public.fournisseurs (siren, nom, statut) values (pg_temp.siren('7400001'), 'Sous-traitant A', 'a_verifier');
select pg_temp.garder('st', (select f.id from public.fournisseurs f where f.nom = 'Sous-traitant A'));
select pg_temp.moi('echeb');
do $$
declare v_sal uuid;
begin
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_sal from public.crmsql_etiquettes e where e.code = 'salarie';
  perform pg_temp.garder('autre', public.crmsql_creer_personne('Salarié Z', null, null, null, null, null, null, null, array[v_sal], false, 'alice@exemple.test'));
end $$;

-- ------------------------------------------------------------------ E1A-B1 : les listes de départ, à la première utilisation
select pg_temp.moi('echea');
do $$
declare v text;
begin
  perform pg_temp.egal(pg_temp.nb('echeances_documents'), 0, 'E1A-B1 : rien avant la première utilisation');
  perform pg_temp.egal(public.echeances_listes_manquent(), true, 'E1A-B1 : il manque les listes');
  perform public.echeances_poser_listes_de_depart();
  perform pg_temp.egal(public.echeances_listes_manquent(), false, 'E1A-B1 : plus rien à poser');
  select string_agg(f.code || ':' || (select count(*) from public.echeances_documents d where d.famille_id = f.id), ' ' order by f.ordre) into v from public.echeances_familles f;
  perform pg_temp.egal(v, 'arrivee:9 suivi_contrat:5 sante:6 formations:17 protection:3 entreprise:10 sous_traitants:5 vehicules:9 contrats:4 equipements:14 informatique:6', 'E1A-B1 : les familles et leurs documents');
  perform pg_temp.egal((select count(*)::integer from public.echeances_documents d where d.actif and d.niveau <> 'loi' and d.code not in ('ct_utilitaire_leger', 'ct_poids_lourd')), 0,
    'E1A-B1 : seuls « loi » et les contrôles techniques sont allumés');
  perform pg_temp.egal((select count(*)::integer from public.echeances_documents d where (d.niveau = 'loi' or d.code like 'ct\_%') and not d.actif), 0, 'E1A-B1 : et ils le sont tous');
  select string_agg(f.code, ' ' order by f.ordre) into v from public.echeances_familles f where not f.active;
  perform pg_temp.egal(v, 'protection contrats informatique', 'E1A-B1 : les familles éteintes');
  select string_agg(d.code, ' ' order by d.code) into v from public.echeances_documents d where d.attendu_pour_tous;
  perform pg_temp.egal(v, 'accueil_securite contrat_travail dpae mutuelle registre_personnel visite_embauche visite_mi_carriere visites_suivi', 'E1A-B1 : attendus pour tous');
  perform pg_temp.egal((select d.sorte || ' ' || d.rappel_jours || ' ' || d.duree_mois from public.echeances_documents d where d.code = 'caces_r489'), 'salarie 180 60', 'E1A-B1 : sorte, rappel, durée');
end $$;

-- ------------------------------------------------------------------ E1A-B2 : un rejeu ne réécrit rien
do $$
begin
  perform public.echeances_regler_document(pg_temp.doc('dpae'), '{"nom": "Déclaration renommée", "rappel_jours": 12}');
  perform public.echeances_activer('famille', (select f.id from public.echeances_familles f where f.code = 'vehicules'), false);
  perform public.echeances_poser_listes_de_depart();
  perform pg_temp.egal((select d.nom || ' ' || d.rappel_jours from public.echeances_documents d where d.code = 'dpae'), 'Déclaration renommée 12', 'E1A-B2 : nom et rappel gardés');
  perform pg_temp.egal((select f.active from public.echeances_familles f where f.code = 'vehicules'), false, 'E1A-B2 : famille restée éteinte');
  perform pg_temp.egal(pg_temp.nb('echeances_documents'), 88, 'E1A-B2 : aucune ligne en double');
end $$;
reset role;
\ir ../migrations/211_echeances.sql
set role porte;
select pg_temp.moi('echea');
do $$
begin
  perform public.echeances_poser_listes_de_depart();
  perform pg_temp.egal((select d.nom || ' ' || d.rappel_jours from public.echeances_documents d where d.code = 'dpae'), 'Déclaration renommée 12', 'E1A-B2 : après le rejeu de 211');
  perform pg_temp.egal((select f.active from public.echeances_familles f where f.code = 'vehicules'), false, 'E1A-B2 : toujours éteinte après le rejeu');
  perform pg_temp.egal(pg_temp.nb('echeances_documents') + pg_temp.nb('echeances_familles'), 99, 'E1A-B2 : aucune ligne en double');
  perform public.echeances_activer('famille', (select f.id from public.echeances_familles f where f.code = 'vehicules'), true);
end $$;

-- ------------------------------------------------------------------ E1A-B3 et B4 : ajouter, et la bonne cible
do $$
begin
  perform pg_temp.garder('utilitaire', (public.echeances_creer_objet('Utilitaire 1', 'vehicule', 'AA-000-AA') ->> 'id')::uuid);
  perform pg_temp.garder('depot', (public.echeances_creer_objet('Dépôt A', 'local') ->> 'id')::uuid);
  perform pg_temp.garder('f_contrat', (public.echeances_ajouter(pg_temp.doc('contrat_travail'), pg_temp.id('salA'), null, true) ->> 'id')::uuid);
  perform pg_temp.garder('f_ct', (public.echeances_ajouter(pg_temp.doc('ct_utilitaire_leger'), pg_temp.id('utilitaire'), pg_temp.jour(31), false, 30) ->> 'id')::uuid);
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L)', pg_temp.doc('kbis'), null), 'date_fin_obligatoire');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L, true)', pg_temp.doc('kbis'), null, pg_temp.jour(5)), 'date_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, null, %L, false, 731)', pg_temp.doc('kbis'), pg_temp.jour(5)), 'rappel_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('ct_poids_lourd'), pg_temp.id('salA'), pg_temp.jour(5)), 'cible_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('ct_poids_lourd'), pg_temp.id('depot'), pg_temp.jour(5)), 'cible_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('ct_poids_lourd'), pg_temp.id('st'), pg_temp.jour(5)), 'cible_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('kbis'), pg_temp.id('salA'), pg_temp.jour(5)), 'cible_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('dpae'), pg_temp.id('client'), pg_temp.jour(5)), 'cible_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('dpae'), pg_temp.id('autre'), pg_temp.jour(5)), 'cible_introuvable');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', gen_random_uuid(), null, pg_temp.jour(5)), 'document_introuvable');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, null, true)', pg_temp.doc('contrat_travail'), pg_temp.id('salA')), 'deja_en_cours');
end $$;

-- ------------------------------------------------------------------ E1A-B5 : les états, au jour de Paris
do $$
declare v uuid := pg_temp.id('f_ct');
begin
  perform pg_temp.egal(pg_temp.etat(v), 'a_jour|31|false', 'E1A-B5 : 31 jours, rappel 30');
  perform public.echeances_modifier(v, jsonb_build_object('date_fin', pg_temp.jour(30)));
  perform pg_temp.egal(pg_temp.etat(v), 'bientot|30|true', 'E1A-B5 : 30 jours');
  perform public.echeances_modifier(v, jsonb_build_object('date_fin', pg_temp.jour(0)));
  perform pg_temp.egal(pg_temp.etat(v), 'bientot|0|true', 'E1A-B5 : le dernier jour');
  perform public.echeances_modifier(v, jsonb_build_object('date_fin', pg_temp.jour(-1)));
  perform pg_temp.egal(pg_temp.etat(v), 'expire|-1|true', 'E1A-B5 : le lendemain');
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('f_contrat')), 'sans_fin|-|false', 'E1A-B5 : sans fin');
end $$;

-- ------------------------------------------------------------------ E1A-B8 : corriger laisse une trace, champ par champ
do $$
declare v uuid := pg_temp.id('f_ct'); n integer := pg_temp.nb('echeances_changements');
begin
  perform pg_temp.egal(n, 3, 'E1A-B8 : trois corrections, trois lignes');
  perform pg_temp.egal(public.echeances_modifier(v, jsonb_build_object('date_fin', pg_temp.jour(-1))) ->> 'inchange', 'true', 'E1A-B8 : même valeur');
  perform pg_temp.egal(pg_temp.nb('echeances_changements'), n, 'E1A-B8 : rien d''écrit');
  perform pg_temp.egal((select c.champ || ' ' || c.avant || ' ' || c.apres || ' ' || c.cree_par || ' ' || c.par_ou from public.echeances_changements c order by c.ordre desc limit 1),
    'date_fin ' || pg_temp.jour(0) || ' ' || pg_temp.jour(-1) || ' alice@exemple.test ecran', 'E1A-B8 : avant, après, qui, par où');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v, '{"document_id": "x"}'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v, '{"date_fin": "2026-13-40"}'), 'date_invalide');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v, '{"date_fin": null}'), 'date_fin_obligatoire');
  perform public.echeances_modifier(v, '{"sans_fin": true, "note": "à revoir"}');
  perform pg_temp.egal(pg_temp.etat(v), 'sans_fin|-|false', 'E1A-B8 : « sans fin » vide la date');
  perform pg_temp.egal(pg_temp.nb('echeances_changements'), n + 3, 'E1A-B8 : date, sans fin, note');
  perform public.echeances_modifier(v, jsonb_build_object('date_fin', pg_temp.jour(400)));
  perform pg_temp.egal(pg_temp.etat(v), 'a_jour|400|false', 'E1A-B8 : une date lève « sans fin »');
end $$;

-- ------------------------------------------------------------------ E1A-B6 et B7 : renouveler, retirer, remettre
do $$
declare v_vieux uuid := pg_temp.id('f_ct'); v_neuf uuid; v_f uuid; n integer;
begin
  v_f := (public.echeances_ajouter_fichier(v_vieux, 'echeances/' || v_vieux || '/' || repeat('a', 64) || '.pdf', 'controle.pdf', 100, repeat('a', 64)) ->> 'id')::uuid;
  perform pg_temp.garder('fichier', v_f);
  perform pg_temp.egal(public.echeances_ajouter_fichier(v_vieux, 'echeances/' || v_vieux || '/' || repeat('a', 64) || '.pdf', 'controle.pdf', 100, repeat('a', 64)) ->> 'inchange', 'true', 'E1A-B6 : même empreinte');
  v_neuf := (public.echeances_renouveler(v_vieux, pg_temp.jour(700)) ->> 'id')::uuid;
  perform pg_temp.egal((select e.etat || ' ' || e.nb_fichiers from public.v_echeances_etats e where e.id = v_vieux), 'remplacee 1', 'E1A-B6 : l''ancienne devient de l''historique avec son fichier');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_etats e where e.objet_id = pg_temp.id('utilitaire') and e.en_cours), 1, 'E1A-B6 : une seule en cours');
  perform pg_temp.egal((select e.rappel_jours from public.v_echeances_etats e where e.id = v_neuf), 30, 'E1A-B6 : le rappel suit');
  perform pg_temp.doit_echouer(format('select public.echeances_renouveler(%L, %L)', v_vieux, pg_temp.jour(5)), 'fiche_pas_en_cours');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v_vieux, '{"rappel_jours": 5}'), 'fiche_pas_en_cours');
  n := pg_temp.nb('echeances_fiches');
  perform public.echeances_retirer(v_neuf);
  perform pg_temp.egal((select e.etat from public.v_echeances_etats e where e.id = v_neuf), 'retiree', 'E1A-B7 : retirée');
  perform pg_temp.egal((select e.en_cours from public.v_echeances_etats e where e.id = v_vieux), true, 'E1A-B7 : la précédente redevient en cours');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v_neuf, '{"rappel_jours": 5}'), 'fiche_retiree');
  perform pg_temp.doit_echouer(format('select public.echeances_remettre(%L)', v_neuf), 'deja_en_cours');
  perform public.echeances_retirer(v_vieux);
  perform public.echeances_remettre(v_neuf);
  perform public.echeances_retirer_fichier(v_f);
  perform pg_temp.egal((select e.nb_fichiers from public.v_echeances_etats e where e.id = v_vieux), 0, 'E1A-B7 : fichier retiré');
  perform public.echeances_remettre_fichier(v_f);
  perform pg_temp.egal((select e.nb_fichiers from public.v_echeances_etats e where e.id = v_vieux), 1, 'E1A-B7 : fichier remis');
  perform pg_temp.egal(pg_temp.nb('echeances_fiches'), n, 'E1A-B7 : aucune ligne disparue');
  perform pg_temp.doit_echouer(format('select public.echeances_retirer_fichier(%L)', gen_random_uuid()), 'fichier_introuvable');
  perform public.echeances_noter_ouverture(v_f);
  perform pg_temp.egal((select o.cree_par || ' ' || o.par_ou from public.echeances_ouvertures o), 'alice@exemple.test ecran', 'E1A-B7 : l''ouverture est tracée');
  perform pg_temp.garder('f_ct2', v_neuf);
end $$;

-- ------------------------------------------------------------------ E1A-B9 : activation
do $$
declare v_fa uuid; v_doc uuid; r record;
begin
  select f.id into v_fa from public.echeances_familles f where f.code = 'informatique';
  perform pg_temp.egal((select d.actif from public.echeances_documents d where d.code = 'antivirus'), false, 'E1A-B9 : éteint au départ');
  perform pg_temp.garder('f_av', (public.echeances_ajouter(pg_temp.doc('antivirus'), null, pg_temp.jour(100)) ->> 'id')::uuid);
  perform pg_temp.egal((select d.actif from public.echeances_documents d where d.code = 'antivirus'), true, 'E1A-B9 : choisir un document éteint l''allume');
  perform pg_temp.egal((select f.active from public.echeances_familles f where f.id = v_fa), true, 'E1A-B9 : et sa famille');
  perform public.echeances_activer('document', pg_temp.doc('antivirus'), false);
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_etats e where e.id = pg_temp.id('f_av')), 1, 'E1A-B9 : un document éteint garde ses fiches');
  for r in select f.id from public.echeances_familles f where f.code <> 'sante' loop
    perform public.echeances_activer('famille', r.id, false);
  end loop;
  perform pg_temp.doit_echouer(format('select public.echeances_activer(%L, %L, false)', 'famille', (select f.id from public.echeances_familles f where f.code = 'sante')), 'derniere_famille');
  for r in select f.id from public.echeances_familles f where f.code not in ('protection', 'contrats', 'informatique') loop
    perform public.echeances_activer('famille', r.id, true);
  end loop;
  perform pg_temp.doit_echouer('select public.echeances_creer_famille(''  SANTE '')', 'famille_existe');
  v_fa := (public.echeances_creer_famille('Famille essai') ->> 'id')::uuid;
  v_doc := (public.echeances_creer_document(v_fa, 'Document essai', 'entreprise') ->> 'id')::uuid;
  perform pg_temp.doit_echouer(format('select public.echeances_creer_document(%L, %L, %L)', v_fa, 'document ESSAI', 'entreprise'), 'document_existe');
  perform pg_temp.doit_echouer(format('select public.echeances_creer_document(%L, %L, %L)', v_fa, 'Autre', 'camion'), 'sorte_inconnue');
  perform public.echeances_regler_document(v_doc, '{"sorte": "materiel_local"}');
  perform public.echeances_ajouter(v_doc, pg_temp.id('depot'), pg_temp.jour(900));
  perform pg_temp.doit_echouer(format('select public.echeances_regler_document(%L, %L)', v_doc, '{"sorte": "entreprise"}'), 'sorte_figee');
  perform public.echeances_activer('famille', v_fa, false);
  perform pg_temp.doit_echouer('select public.echeances_creer_objet(''utilitaire 1'', ''vehicule'')', 'objet_existe');
  perform pg_temp.doit_echouer('select public.echeances_creer_objet(''Pelle A'', ''engin'', ''BB-000-BB'')', 'plaque_sans_vehicule');
  perform pg_temp.doit_echouer(format('select public.echeances_regler_objet(%L, %L)', pg_temp.id('utilitaire'), '{"type": "local", "plaque": ""}'), 'sorte_figee');
end $$;

-- ------------------------------------------------------------------ E1A-B10 : la famille Santé ne prend pas de note
do $$
declare v uuid;
begin
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L, false, null, %L)', pg_temp.doc('visites_suivi'), pg_temp.id('salA'), pg_temp.jour(200), 'note'), 'note_interdite');
  v := (public.echeances_ajouter(pg_temp.doc('visites_suivi'), pg_temp.id('salA'), pg_temp.jour(200)) ->> 'id')::uuid;
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v, '{"note": "note"}'), 'note_interdite');
  perform pg_temp.doit_echouer(format('select public.echeances_renouveler(%L, %L, false, null, %L)', v, pg_temp.jour(300), 'note'), 'note_interdite');
  perform pg_temp.devant('echea', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', v, '{"note": "note"}'), 'note_interdite');
  perform pg_temp.moi();
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', pg_temp.id('f_ct2'), jsonb_build_object('note', repeat('x', 301))), 'note_trop_longue');
end $$;

-- ------------------------------------------------------------------ E1A-B14 : ce qui manque
do $$
declare v_n integer; v_attendus integer;
begin
  select count(*) into v_attendus from public.echeances_documents d join public.echeances_familles f on f.id = d.famille_id where d.sorte = 'salarie' and d.attendu_pour_tous and d.actif and f.active;
  perform pg_temp.egal(v_attendus, 8, 'E1A-B14 : huit documents attendus');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.personne_id = pg_temp.id('salB')), 8, 'E1A-B14 : Salarié B manque de tout');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.personne_id = pg_temp.id('salA')), 6, 'E1A-B14 : Salarié A en a deux');
  perform public.echeances_poser_non_concerne(pg_temp.doc('mutuelle'), pg_temp.id('salB'));
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.personne_id = pg_temp.id('salB')), 7, 'E1A-B14 : pas concerné');
  perform pg_temp.egal((select s.nb_attendus || ' ' || s.nb_a_jour from public.v_echeances_salaries s where s.personne_id = pg_temp.id('salB')), '7 0', 'E1A-B14 : sort du total');
  perform pg_temp.egal((select s.nb_attendus || ' ' || s.nb_a_jour from public.v_echeances_salaries s where s.personne_id = pg_temp.id('salA')), '8 2', 'E1A-B14 : deux à jour');
  perform public.echeances_remettre_concerne(pg_temp.doc('mutuelle'), pg_temp.id('salB'));
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.personne_id = pg_temp.id('salB')), 8, 'E1A-B14 : remis');
  perform pg_temp.doit_echouer(format('select public.echeances_poser_non_concerne(%L, null)', pg_temp.doc('kbis')), 'cible_invalide');
  select count(*) into v_n from public.v_echeances_manquants m where m.document_id = pg_temp.doc('duerp');
  perform pg_temp.egal(v_n, 1, 'E1A-B14 : document d''entreprise sans fiche');
  perform pg_temp.garder('f_duerp', (public.echeances_ajouter(pg_temp.doc('duerp'), null, pg_temp.jour(-3)) ->> 'id')::uuid);
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.document_id = pg_temp.doc('duerp')), 0, 'E1A-B14 : fiche ajoutée');
  perform public.echeances_retirer(pg_temp.id('f_duerp'));
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.document_id = pg_temp.doc('duerp')), 1, 'E1A-B14 : fiche retirée');
  perform public.echeances_activer('document', pg_temp.doc('duerp'), false);
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.document_id = pg_temp.doc('duerp')), 0, 'E1A-B14 : document éteint');
  perform public.echeances_activer('document', pg_temp.doc('duerp'), true);
  perform public.echeances_remettre(pg_temp.id('f_duerp'));
  -- salarié archivé : il ne manque plus rien, et sa fiche dépassée sort de « à traiter »
  perform pg_temp.garder('f_b', (public.echeances_ajouter(pg_temp.doc('dpae'), pg_temp.id('salB'), pg_temp.jour(-2)) ->> 'id')::uuid);
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('f_b')), 'expire|-2|true', 'E1A-B14 : avant archivage');
  perform public.crmsql_archiver_personne(pg_temp.id('salB'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('f_b')), 'expire|-2|false', 'E1A-B14 : salarié archivé');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_manquants m where m.personne_id = pg_temp.id('salB')), 0, 'E1A-B14 : plus rien ne manque');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_salaries s where s.personne_id = pg_temp.id('salB')), 0, 'E1A-B14 : plus dans la liste');
  perform pg_temp.doit_echouer(format('select public.echeances_ajouter(%L, %L, %L)', pg_temp.doc('fin_cdd'), pg_temp.id('salB'), pg_temp.jour(5)), 'cible_inactive');
end $$;

-- ------------------------------------------------------------------ E1A-B15 et B16 : sous-traitant et dossier
do $$
declare v_f uuid; v_av record;
begin
  v_f := (public.echeances_ajouter(pg_temp.doc('st_urssaf'), pg_temp.id('st'), pg_temp.jour(-1)) ->> 'id')::uuid;
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_sous_traitants), 0, 'E1A-B15 : pas coché');
  select nom, email, essai, nom_court, vend into v_av from public.fournisseurs f where f.id = pg_temp.id('st');
  perform public.modifier_fournisseur(pg_temp.id('st'), '{"sous_traitant": true}', 'alice@exemple.test');
  perform pg_temp.egal((select v.fournisseur_nom || ' : ' || v.document_nom from public.v_echeances_sous_traitants v),
    'Sous-traitant A : Attestation URSSAF (vigilance), authenticité à vérifier', 'E1A-B15 : coché et expiré');
  perform pg_temp.egal((select f.nom || coalesce(f.email, '') || f.essai || coalesce(f.nom_court, '') || coalesce(f.vend, '') from public.fournisseurs f where f.id = pg_temp.id('st')),
    v_av.nom || coalesce(v_av.email, '') || v_av.essai || coalesce(v_av.nom_court, '') || coalesce(v_av.vend, ''), 'E1A-B16 : les autres champs inchangés');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', pg_temp.id('st'), '{"sous_traitant": "oui"}', 'alice@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('update public.fournisseurs set sous_traitant = false where id = %L', pg_temp.id('st')), 'sous_traitant_reserve');
  perform public.modifier_fournisseur(pg_temp.id('st'), '{"sous_traitant": false}', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_sous_traitants), 0, 'E1A-B15 : décoché');
  perform public.modifier_fournisseur(pg_temp.id('st'), '{"sous_traitant": true}', 'alice@exemple.test');
  v_f := (public.echeances_renouveler(v_f, pg_temp.jour(180)) ->> 'id')::uuid;
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_sous_traitants), 0, 'E1A-B15 : renouvelé');
  perform public.echeances_retirer(v_f);
  perform pg_temp.egal((select count(*)::integer from public.v_echeances_sous_traitants), 1, 'E1A-B15 : sans le renouvellement, l''ancienne revient');

  perform public.echeances_regler_dossier(pg_temp.id('salA'), '{"poste": "Maçon"}');
  perform public.echeances_regler_dossier(pg_temp.id('salA'), '{"dossier": "https://exemple.test/dossier"}');
  perform pg_temp.egal((select s.poste || '|' || s.dossier from public.v_echeances_salaries s where s.personne_id = pg_temp.id('salA')), 'Maçon|https://exemple.test/dossier', 'E1A-B16 : la dernière ligne fait foi');
  perform pg_temp.egal(public.echeances_regler_dossier(pg_temp.id('salA'), '{"poste": "Maçon"}') ->> 'inchange', 'true', 'E1A-B16 : rien de changé');
  perform pg_temp.egal(pg_temp.nb('echeances_dossiers'), 2, 'E1A-B16 : deux lignes');
  perform pg_temp.doit_echouer(format('select public.echeances_regler_dossier(%L, %L)', pg_temp.id('salA'), jsonb_build_object('poste', repeat('x', 81))), 'poste_trop_long');
  perform pg_temp.doit_echouer(format('select public.echeances_regler_dossier(%L, %L)', pg_temp.id('client'), '{"poste": "x"}'), 'personne_pas_salarie');
  perform pg_temp.doit_echouer(format('select public.echeances_regler_dossier(%L, %L)', pg_temp.id('autre'), '{"poste": "x"}'), 'personne_introuvable');
end $$;

-- ------------------------------------------------------------------ E1A-B17 : le second espace a ses listes et ne voit rien du premier
select pg_temp.moi('echeb');
do $$
declare t text;
begin
  perform public.echeances_poser_listes_de_depart();
  perform pg_temp.egal(pg_temp.nb('echeances_documents'), 88, 'E1A-B17 : ses propres listes');
  foreach t in array array['echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_dossiers', 'echeances_non_concernes', 'echeances_ouvertures',
                           'echeances_changements', 'v_echeances_etats', 'v_echeances_objets', 'v_echeances_sous_traitants'] loop
    perform pg_temp.egal(pg_temp.nb(t), 0, 'E1A-B17 : rien du premier espace dans ' || t);
  end loop;
  perform pg_temp.doit_echouer(format('select public.echeances_modifier(%L, %L)', pg_temp.id('f_ct2'), '{"rappel_jours": 3}'), 'fiche_introuvable');
end $$;
select pg_temp.moi('echea');
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::integer from pg_temp.registre() r where r.nom_table like 'echeances\_%' and r.nature = 'source'), 11, 'E1A-B17 : onze sources au registre');
  perform pg_temp.egal(public.echeances_socle(), 211, 'E1A-B17 : repère');
end $$;

-- ------------------------------------------------------------------ E1A-B11 : rien dans le journal commun
do $$
begin
  perform pg_temp.egal((select count(*)::integer from public.journal_modifications j where j.table_nom like 'echeances\_%'), 0, 'E1A-B11 : aucune ligne au journal');
  perform pg_temp.egal((select count(*)::integer from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relname like 'echeances\_%' and g.tgname = 'zz_socle_journal'), 0, 'E1A-B11 : aucun déclencheur de journal');
  perform pg_temp.egal((select count(*)::integer from public.journal_modifications j where j.table_nom = 'fournisseurs' and (j.avant ->> 'sous_traitant') <> (j.apres ->> 'sous_traitant')), 6, 'E1A-B11 : la case du fournisseur reste, elle, au journal (trois changements, deux lignes chacun : déclencheur et fonction)');
end $$;

-- ------------------------------------------------------------------ E1A-B12 : les voies
set role porte;
do $$
declare v_voie text; t text;
begin
  foreach v_voie in array array['n8n', 'robot:lecture', 'robot:routine', 'migration', ''] loop
    perform pg_temp.devant('echea', case when v_voie like 'robot:%' then v_voie when v_voie = 'n8n' then 'n8n' else 'alice@exemple.test' end, v_voie);
    foreach t in array array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes', 'echeances_dossiers',
                             'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements', 'v_echeances_etats', 'v_echeances_salaries'] loop
      perform pg_temp.egal(pg_temp.nb(t), 0, 'E1A-B12 : voie « ' || v_voie || ' » : ' || t);
    end loop;
    perform pg_temp.doit_echouer('select public.echeances_creer_famille(''Autre famille'')', 'personne_obligatoire');
    perform pg_temp.doit_echouer(format('select public.echeances_retirer(%L)', pg_temp.id('f_ct2')), 'personne_obligatoire');
    perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', pg_temp.id('st'), '{"sous_traitant": false}', 'n8n'), 'sous_traitant_reserve');
  end loop;
  foreach v_voie in array array['assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    perform pg_temp.devant('echea', 'alice@exemple.test', v_voie);
    perform pg_temp.egal(pg_temp.nb('echeances_documents') > 0, true, 'E1A-B12 : la voie ' || v_voie || ' lit');
  end loop;
  perform public.echeances_creer_famille('Famille assistant');
end $$;
select pg_temp.moi('echea');
reset role;
set role robot_reflets;
select pg_temp.devant('echea', 'n8n', 'n8n');
select pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', pg_temp.id('st'), '{"sous_traitant": false}', 'n8n'), 'sous_traitant_reserve');
select public.modifier_fournisseur(pg_temp.id('st'), '{"email": "bureau@exemple.fr"}', 'n8n');
reset role;
do $$
declare r text; t text; v_n integer;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    foreach t in array array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes', 'echeances_dossiers',
                             'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements', 'v_echeances_gens', 'v_echeances_etats',
                             'v_echeances_manquants', 'v_echeances_salaries', 'v_echeances_objets', 'v_echeances_sous_traitants'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || t, 'select, insert, update, delete'), false, 'E1A-B12 : ' || r || ' n''a rien sur ' || t);
    end loop;
    select count(*) into v_n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'echeances\_%' and has_function_privilege(r, p.oid, 'execute');
    perform pg_temp.egal(v_n, 0, 'E1A-B12 : ' || r || ' n''exécute rien du module');
  end loop;
  perform pg_temp.egal((select bool_or(has_table_privilege('porte', c.oid, 'delete')) from pg_class c where c.relname like 'echeances\_%' and c.relkind = 'r'), false, 'E1A-B12 : jamais de suppression');
end $$;

-- ------------------------------------------------------------------ E1A-B13 : la routine de l'e-mail
set role porte;
select pg_temp.moi('echea');
do $$
begin
  perform public.echeances_regler_courriel(true, array['Bureau@exemple.fr', 'bureau@exemple.fr']);
  perform pg_temp.egal((select r.courriel_actif || ' ' || array_to_string(r.courriel_adresses, ',') from public.echeances_reglages r order by r.ordre desc limit 1), 'true bureau@exemple.fr', 'E1A-B13 : réglage');
  perform pg_temp.doit_echouer('select public.echeances_regler_courriel(true, array[''pas une adresse''])', 'adresse_invalide');
  perform pg_temp.devant('echea', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.doit_echouer('select public.echeances_regler_courriel(false, array[]::text[])', 'reglage_par_ecran');
  perform pg_temp.moi();
  -- Un salarié archivé qui a une fiche expirée : ni l'écran ni le comptage de la routine ne le comptent.
  perform pg_temp.garder('salC', public.crmsql_creer_personne('Salarié C', null, null, null, null, null, null, null,
    array[(select e.id from public.crmsql_etiquettes e where e.code = 'salarie')], false, 'alice@exemple.test'));
  perform pg_temp.garder('f_archive', (public.echeances_ajouter(pg_temp.doc('contrat_travail'), pg_temp.id('salC'), pg_temp.jour(-3), false, null, null, false) ->> 'id')::uuid);
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('f_archive')), 'expire|-3|true', 'E1A-B13 : à traiter avant l''archivage');
  perform public.crmsql_archiver_personne(pg_temp.id('salC'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('f_archive')), 'expire|-3|false', 'E1A-B13 : plus à traiter après');
  perform set_config('test.a_traiter', (select count(*)::text from public.v_echeances_etats e where e.a_traiter), false);
  perform pg_temp.doit_echouer('select public.echeances_entrer_courriel()', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.echeances_noter_envoi(date ''2026-12-21'', 1, 1)', 'acces_refuse');
  perform pg_temp.devant('echea', 'robot:routine', 'robot:routine');
  perform pg_temp.doit_echouer('select public.echeances_entrer_courriel()', 'acces_refuse');   -- la transaction n'est pas en lecture seule
end $$;
begin read only;
select public.echeances_entrer_courriel();
do $$
declare v jsonb; t text; v_attendu integer;
begin
  perform pg_temp.egal(pg_temp.nb('echeances_reglages'), 1, 'E1A-B13 : la routine lit le réglage');
  perform pg_temp.egal(pg_temp.nb('echeances_envois'), 0, 'E1A-B13 : et les envois');
  v := public.echeances_compter_a_traiter();
  perform pg_temp.egal((v ->> 'a_traiter')::integer >= 1, true, 'E1A-B13 : un nombre');
  perform pg_temp.egal((select count(*)::integer from jsonb_object_keys(v)), 2, 'E1A-B13 : des nombres seulement');
  perform pg_temp.egal((v ->> 'a_traiter')::integer, current_setting('test.a_traiter')::integer, 'E1A-B13 : le même nombre qu''à l''écran, salarié archivé compris');
  select count(*) into v_attendu from public.echeances_lignes_courriel();
  perform pg_temp.egal(v_attendu, (v ->> 'a_traiter')::integer - (v ->> 'dont_salarie')::integer, 'E1A-B13 : jamais de fiche de salarié');
  perform pg_temp.egal(v_attendu >= 1, true, 'E1A-B13 : des lignes d''entreprise ou de matériel');
  foreach t in array array['echeances_fiches', 'echeances_documents', 'echeances_familles', 'echeances_objets', 'echeances_fichiers', 'echeances_dossiers',
                           'echeances_non_concernes', 'echeances_ouvertures', 'echeances_changements', 'v_echeances_etats',
                           'v_echeances_gens', 'v_echeances_salaries', 'v_echeances_manquants'] loop
    perform pg_temp.egal(pg_temp.nb(t), 0, 'E1A-B13 : lecture directe par la routine : ' || t);
  end loop;
  perform pg_temp.doit_echouer('insert into public.echeances_reglages (courriel_actif) values (false)', null);
end $$;
commit;
select public.echeances_noter_envoi(date '2026-12-21', 1, 2);
select pg_temp.doit_echouer('select public.echeances_noter_envoi(date ''2026-12-21'', 1, 2)', 'deja_envoye');
select pg_temp.doit_echouer('select public.echeances_noter_envoi(date ''2026-12-22'', 1, 2)', 'date_invalide');
select pg_temp.moi('echea');
do $$
begin
  perform pg_temp.egal(pg_temp.nb('echeances_envois'), 1, 'E1A-B13 : une ligne par semaine');
  perform pg_temp.doit_echouer('select public.echeances_noter_envoi(date ''2026-12-28'', 1, 1)', 'acces_refuse');
  perform pg_temp.doit_echouer('update public.echeances_envois set nb_echeances = 9', null);
end $$;
reset role;

-- ------------------------------------------------------------------ E1A-B18 : retour arrière deux fois, puis réinstallation
create temp table avant211 as
  select (select count(*) from public.echeances_fiches) as fiches, (select count(*) from public.echeances_documents) as docs,
         (select count(*) from public.echeances_changements) as changements, (select count(*) from public.fournisseurs where sous_traitant) as st;
grant select on avant211 to public;
\ir ../scripts/211-revenir.sql
\ir ../scripts/211-revenir.sql
set role porte;
select pg_temp.moi('echea');
select pg_temp.doit_echouer('select count(*) from public.echeances_fiches', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('insert into public.echeances_objets (nom, type) values (''x'', ''local'')', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select public.echeances_creer_famille(''x'')', 'MESSAGE:does not exist');
select pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', pg_temp.id('st'), '{"sous_traitant": false}', 'alice@exemple.test'), 'champ_non_modifiable');
select public.modifier_fournisseur(pg_temp.id('st'), '{"email": "contact@exemple.fr"}', 'alice@exemple.test');
select pg_temp.doit_echouer(format('update public.fournisseurs set sous_traitant = false where id = %L', pg_temp.id('st')), 'sous_traitant_reserve');
reset role;
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.echeances_fiches', 'select, insert, update'), false, 'E1A-B18 : robot_reflets non plus');
end $$;
\ir ../migrations/211_echeances.sql
do $$
begin
  perform pg_temp.egal((select row(a.fiches, a.docs, a.changements, a.st)::text from avant211 a),
    row((select count(*) from public.echeances_fiches), (select count(*) from public.echeances_documents), (select count(*) from public.echeances_changements),
        (select count(*) from public.fournisseurs where sous_traitant))::text, 'E1A-B18 : aucune ligne perdue');
end $$;
set role porte;
select pg_temp.moi('echea');
select public.echeances_creer_famille('Famille après retour');
reset role;
