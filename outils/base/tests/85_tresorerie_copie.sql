-- 85 : Trésorerie, PR 8 : la COPIE DE NUIT, partie indépendante du client (migration 085). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes alice@exemple.test dans la
-- liste et bob@exemple.test hors liste, « Société A », montants ronds 100 €). Chaque message d'erreur commence par le numéro du critère (T-PR8.B1…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date) : le test passe quel que soit le jour où on le lance.
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- copie(espace) : ce que fait la porte pour le robot de copie (personne et « par où » = robot:copie). routine(espace) : la routine du contrôle.
create or replace function pg_temp.copie(p_espace text) returns void language plpgsql as $$
begin perform pg_temp.devant(p_espace, 'robot:copie', 'robot:copie'); end $$;
create or replace function pg_temp.routine(p_espace text) returns void language plpgsql as $$
begin perform pg_temp.devant(p_espace, 'robot:routine', 'robot:routine'); end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
-- La lecture d'une requête par un rôle donné : « lignes:N » ou « erreur:<code> » (jamais un texte qui citerait une valeur).
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
create or replace function pg_temp.nb_copies() returns integer language sql as $$ select count(*)::int from public.tresorerie_copies where genre = 'resultat' $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : alice listée dans les espaces a et b (jamais bob) ; deux lignes dans l'espace a, une dans b
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t85 (cle text primary key, id uuid);
grant select, insert, update on t85 to public;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare s uuid; l uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(s, 'A-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false));
  perform public.tresorerie_ajouter_ligne(s, 'A-2', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 20, null, false);
  perform public.tresorerie_saisir_solde(1000, pg_temp.aujourdhui());
  insert into t85 values ('societe', s), ('ligne', l);
end $$;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
declare s uuid;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'client'));
  perform public.tresorerie_ajouter_ligne(s, 'B-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false);
end $$;

-- Une dépense qui revient dans l'espace a, déjà ARRÊTÉE (aucune ligne créée, les comptes plus bas ne bougent pas) : posée par une personne de la liste, rôle porte (la règle d'écriture la
-- laisse passer ; le propriétaire n'est pas superutilisateur comme Cloud SQL), pour que la lecture du robot ait une vraie attente.
select pg_temp.devant('espace-a', 'alice@exemple.test');
select set_config('app.tresorerie_porte', '1', false);
insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant, avoir, prochaine_le, arretee_le)
  values ((select id from t85 where cle = 'societe'), 'mois', 15, 100, false, null, now());
select set_config('app.tresorerie_porte', '', false);

-- ------------------------------------------------------------------ T-PR8.B1 : la voie « robot:copie » existe (par où, qui) et les listes fermées l'acceptent
reset role;
do $$
begin
  perform pg_temp.egal(public.est_par_ou_valide('robot:copie'), true, 'T-PR8.B1 : « par où » robot:copie est valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:copies'), false, 'T-PR8.B1 : une faute de frappe ne passe pas');
  perform pg_temp.egal(public.est_par_ou_valide('robot:'), false, 'T-PR8.B1 : « robot: » seul ne passe pas');
  perform pg_temp.egal('robot:copie' = any (public.acteurs_sans_personne()), true, 'T-PR8.B1 : le robot de copie est un acteur sans personne');
  perform pg_temp.egal(public.est_personne_valide('robot:copie'), false, 'T-PR8.B1 : il ne décide jamais (ce n''est pas une personne)');
  perform pg_temp.egal('robot:routine' = any (public.acteurs_sans_personne()), true, 'T-PR8.B1 : la voie de la routine reste valide');
end $$;

-- ------------------------------------------------------------------ T-PR8.B2 : la porte du robot est bornée (rôle, voie, personne, espace) ; aucune autre voie n'y entre
set role porte;
select pg_temp.copie('espace-a');
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_copie(), false, 'T-PR8.B2 : sans entrer, l''accès du robot est fermé (le drapeau manque)');
  perform pg_temp.egal(public.tresorerie_entrer_copie(), 'robot:copie', 'T-PR8.B2 : le robot entre');
  perform pg_temp.egal(public.tresorerie_acces_copie(), true, 'T-PR8.B2 : une fois entré, l''accès est ouvert');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T-PR8.B2 : mais tresorerie_acces_ouvert() (qui garde les écritures) reste fermé au robot');
end $$;
-- Un autre « par où », une autre personne, ou pas d'espace : refusé.
select pg_temp.devant('espace-a', 'robot:copie', 'robot:routine');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.devant('espace-a', 'robot:copie', 'n8n');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.devant('espace-a', 'robot:copie', 'ecran');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:copie');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.devant('', 'robot:copie', 'robot:copie');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', 'acces_refuse');
select pg_temp.doit_echouer('select public.tresorerie_noter_copie(true, ''ok'')', 'acces_refuse');
select pg_temp.devant('espace-a', 'bob@exemple.test', 'ecran');
select pg_temp.doit_echouer('select public.tresorerie_noter_copie(true, ''ok'')', 'acces_refuse');
select pg_temp.routine('espace-a');
select pg_temp.doit_echouer('select public.tresorerie_noter_copie(true, ''ok'')', 'acces_refuse');
-- Un autre rôle de la base (le robot de recopie n8n) n'y entre pas non plus, même avec la bonne voie posée.
reset role;
set role robot_reflets;
select pg_temp.copie('espace-a');
select pg_temp.doit_echouer('select public.tresorerie_entrer_copie()', null);
reset role;

-- ------------------------------------------------------------------ T-PR8.B3 : le robot LIT ce que lit le fichier (cinq lectures), son espace seulement, et n'écrit RIEN d'autre que le journal des copies
set role porte;
select pg_temp.copie('espace-a');
-- (psql joue chaque ordre dans sa propre transaction : le robot entre DANS chaque bloc, le drapeau ne dure que la transaction)
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances), 2, 'T-PR8.B3 : le robot lit les 2 échéances de son espace (pas celle de l''autre)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_prevision), 1, 'T-PR8.B3 : le robot lit la prévision');
  perform pg_temp.egal((select solde_saisi from public.tresorerie_v_prevision), 1000::numeric, 'T-PR8.B3 : la prévision porte le solde saisi');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_semaines), 5, 'T-PR8.B3 : le robot lit les 5 semaines');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 1, 'T-PR8.B3 : le robot lit les sociétés de son espace');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_soldes), 1, 'T-PR8.B3 : le robot lit les soldes de son espace');
  -- L'historique et les dépenses qui reviennent : FERMÉS au robot avant la migration 099, LUS (en lecture seule) après elle (sauvegarde complète, T1a). Le test passe dans les deux cas ;
  -- l'écriture reste refusée dans les deux cas (plus bas : l'insert dans l'historique). Les preuves détaillées de 099 sont dans 99_tresorerie_sauvegarde.sql.
  if (select count(*) from pg_policies where schemaname = 'public' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%'
        and tablename in ('tresorerie_societes', 'tresorerie_soldes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_repetitions')) = 6 then
    perform pg_temp.egal((select v like 'lignes:%' and v <> 'lignes:0' from (select pg_temp.essai('select count(*) from public.tresorerie_historique') as v) x), true,
      'T-PR8.B3 : après 099, le robot lit l''historique de son espace (des lignes, jamais une erreur)');
    perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_historique where espace_id <> ''espace-a'''), 'lignes:0', 'T-PR8.B3 : après 099, rien d''un autre espace');
    perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_repetitions'), 'lignes:1', 'T-PR8.B3 : après 099, le robot lit la dépense qui revient de son espace (une)');
  else
    perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_historique'), 'lignes:0', 'T-PR8.B3 : l''historique lui reste fermé (aucune ligne)');
    perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_repetitions'), 'lignes:0', 'T-PR8.B3 : avant 099, les dépenses qui reviennent lui restent fermées');
  end if;
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_reglages'), 'lignes:0', 'T-PR8.B3 : le jour J lui reste fermé');
  -- La liste des personnes autorisées est lisible par le rôle « porte » de l'espace avant toute vérification (la fonction d'accès de l'écran la lit avec ce même rôle, 082) : le robot en voit seulement celle de SON espace, rien de plus.
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.tresorerie_acces'), 'lignes:1', 'T-PR8.B3 : il ne voit que la liste de son espace (une personne), comme tout rôle porte');
end $$;
-- Aucune écriture : ni une ligne, ni une société, ni un solde, ni un jour J, ni la liste des personnes ; aucune fonction du module.
do $$
declare v_l uuid := (select id from t85 where cle = 'ligne');
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.doit_echouer(format('update public.tresorerie_lignes set urgent = true where id = %L', v_l), null);
  perform pg_temp.egal((select urgent from public.tresorerie_lignes where id = v_l), false, 'T-PR8.B3 : la ligne n''a pas changé');
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société X'', ''client'')', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_soldes (montant, date_solde, saisi_le) values (1, current_date, now())', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_reglages (depart_le) values (current_date)', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_acces (utilisateur) values (''bob@exemple.test'')', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_historique (action, qui, quand) values (''solde'', ''robot:copie'', now())', null);
  perform pg_temp.doit_echouer(format('select public.tresorerie_regler(%L)', (select id from public.tresorerie_echeances limit 1)), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_retirer_ligne(%L, ''x'')', v_l), 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_saisir_solde(5, current_date)', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_regler_depart(current_date)', 'acces_refuse');
  perform pg_temp.doit_echouer('select public.tresorerie_pont_generer(gen_random_uuid())', null);
end $$;
reset role;
-- (relu par la personne de l'écran : un compte d'administration sans droit superutilisateur, comme dans Cloud SQL, est soumis aux règles de ligne)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where espace_id = 'espace-a'), 2, 'T-PR8.B3 : l''espace a a toujours ses 2 lignes');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_soldes where espace_id = 'espace-a'), 1, 'T-PR8.B3 : toujours un seul solde');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes where espace_id = 'espace-a'), 1, 'T-PR8.B3 : toujours une seule société');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR8.B4 : sans la porte du robot, un robot qui n'a pas le drapeau ne lit rien (la voie seule ne suffit pas)
set role porte;
select pg_temp.copie('espace-a');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances), 0, 'T-PR8.B4 : sans drapeau (pas entré), 0 échéance');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_prevision), 0, 'T-PR8.B4 : sans drapeau, 0 prévision');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_copie), 0, 'T-PR8.B4 : sans drapeau, la vue de la copie est vide');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T-PR8.B4 : sans drapeau, 0 société');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR8.B5 : noter le résultat : liste fermée, ajout seul, jamais de texte libre
set role porte;
select pg_temp.copie('espace-a');
do $$
declare v jsonb;
begin
  perform pg_temp.egal(pg_temp.nb_copies(), 0, 'T-PR8.B5 : aucune copie au départ');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(null, ''ok'')', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(true, null)', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(true, ''dossier_introuvable'')', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(false, ''ok'')', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(false, ''Le dossier de Société A est introuvable'')', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_noter_copie(false, '''')', 'copie_invalide');
  perform pg_temp.egal(pg_temp.nb_copies(), 0, 'T-PR8.B5 : un résultat invalide n''écrit rien');
  v := public.tresorerie_noter_copie(false, 'dossier_introuvable');
  perform pg_temp.egal((v ->> 'reussie')::boolean, false, 'T-PR8.B5 : un échec est noté');
  perform pg_temp.egal(v ->> 'jour', pg_temp.aujourdhui()::text, 'T-PR8.B5 : le jour est celui de la base (Paris)');
  v := public.tresorerie_noter_copie(true, 'ok');
  perform pg_temp.egal(pg_temp.nb_copies(), 2, 'T-PR8.B5 : deux copies notées');
  perform pg_temp.egal((select qui_fait from (select modifie_par as qui_fait from public.tresorerie_copies order by ordre desc limit 1) x), 'robot:copie', 'T-PR8.B5 : la ligne porte la personne robot:copie');
  perform pg_temp.egal((select par_ou from public.tresorerie_copies order by ordre desc limit 1), 'robot:copie', 'T-PR8.B5 : et « par où » robot:copie');
  perform pg_temp.egal((select espace_id from public.tresorerie_copies order by ordre desc limit 1), 'espace-a', 'T-PR8.B5 : dans l''espace du robot');
  -- Ajout seul : ni modifiée, ni supprimée, ni écrite à la main.
  perform pg_temp.doit_echouer('update public.tresorerie_copies set reussie = true', null);
  perform pg_temp.doit_echouer('delete from public.tresorerie_copies', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_copies (jour, quand, reussie, code) values (current_date, now(), true, ''ok'')', 'tresorerie_par_fonction');
  perform pg_temp.egal(pg_temp.nb_copies(), 2, 'T-PR8.B5 : rien n''a bougé');
end $$;
-- La liste fermée tient aussi sans la fonction (le propriétaire de la base lui-même ne peut pas écrire un code hors liste).
reset role;
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.doit_echouer('insert into public.tresorerie_copies (jour, quand, reussie, code) values (current_date, now(), false, ''texte libre'')', null);
-- Ajout seul, même pour le propriétaire de la base : ni modifiée ni supprimée, et la raison est « ajout_seul » (jamais un autre refus par hasard).
-- (Un compte d'administration sans superutilisateur, comme dans Cloud SQL, ne voit AUCUNE ligne sans entrer par une porte : il n'a rien à modifier ; le contrôle porte donc sur les lignes visibles.)
do $$ begin
  if exists (select 1 from public.tresorerie_copies) then
    perform pg_temp.doit_echouer('update public.tresorerie_copies set reussie = not reussie', 'ajout_seul');
    perform pg_temp.doit_echouer('delete from public.tresorerie_copies', 'suppression_interdite');
  end if;
end $$;

-- ------------------------------------------------------------------ T-PR8.B6 : la vue de la dernière copie : l'écran (personne listée), le robot et la routine la lisent ; une personne non listée, jamais
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r public.tresorerie_v_copie;
begin
  select * into r from public.tresorerie_v_copie;
  perform pg_temp.egal(r.derniere_jour, pg_temp.aujourdhui()::text, 'T-PR8.B6 : alice lit le jour de la dernière copie réussie');
  perform pg_temp.egal(r.derniere_quand ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$', true, 'T-PR8.B6 : l''heure est un texte AAAA-MM-JJ HH:MM');
  perform pg_temp.egal(r.echec_code, 'dossier_introuvable', 'T-PR8.B6 : alice lit le dernier échec et sa cause');
  perform pg_temp.egal(r.echec_apres_reussie, false, 'T-PR8.B6 : l''échec est AVANT la réussite : plus d''échec en cours');
  perform pg_temp.egal(r.nb_copies, 2::bigint, 'T-PR8.B6 : deux copies au total');
  perform pg_temp.egal(r.secondes_depuis_reussie between 0 and 3600, true, 'T-PR8.B6 : la durée depuis la réussite se compte en secondes');
  perform pg_temp.egal(pg_temp.essai('insert into public.tresorerie_copies (jour, quand, reussie, code) values (current_date, now(), true, ''ok'')'), 'erreur:P0001', 'T-PR8.B6 : l''écran n''écrit pas le journal des copies');
end $$;
select pg_temp.devant('espace-a', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.tresorerie_v_copie), 0, 'T-PR8.B6 : bob (hors liste) ne lit rien');
select pg_temp.egal((select count(*)::int from public.tresorerie_copies), 0, 'T-PR8.B6 : ni le journal');
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
declare r public.tresorerie_v_copie;
begin
  select * into r from public.tresorerie_v_copie;
  perform pg_temp.egal(r.derniere_jour, null, 'T-PR8.B6 : l''espace b (listé) ne voit PAS les copies de l''espace a : jamais faite');
  perform pg_temp.egal(r.nb_copies, 0::bigint, 'T-PR8.B6 : l''espace b a 0 copie');
  perform pg_temp.egal(r.secondes_depuis_reussie, null, 'T-PR8.B6 : durée absente quand aucune copie n''a réussi (jamais zéro)');
end $$;
select pg_temp.routine('espace-a');
do $$
begin
  perform public.tresorerie_entrer_pont();
  perform pg_temp.egal((select nb_copies from public.tresorerie_v_copie), 2::bigint, 'T-PR8.B6 : la routine du contrôle lit la vue de l''espace a (elle entre par le pont)');
  perform pg_temp.egal(pg_temp.essai('insert into public.tresorerie_copies (jour, quand, reussie, code) values (current_date, now(), true, ''ok'')'), 'erreur:P0001', 'T-PR8.B6 : la routine n''écrit pas le journal des copies');
end $$;
select pg_temp.copie('espace-a');
do $$ begin perform public.tresorerie_entrer_copie(); perform pg_temp.egal((select nb_copies from public.tresorerie_v_copie), 2::bigint, 'T-PR8.B6 : le robot lit la vue'); end $$;

-- ------------------------------------------------------------------ T-PR8.B7 : un échec APRÈS la réussite : « échec en cours » ; et le cloisonnement de l'écriture par espace
select pg_temp.copie('espace-a');
select public.tresorerie_entrer_copie();
select public.tresorerie_noter_copie(false, 'connexion');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select echec_apres_reussie from public.tresorerie_v_copie), true, 'T-PR8.B7 : un échec plus récent que la dernière réussite est signalé');
select pg_temp.egal((select echec_code from public.tresorerie_v_copie), 'connexion', 'T-PR8.B7 : avec sa cause');
select pg_temp.copie('espace-b');
select public.tresorerie_entrer_copie();
select public.tresorerie_noter_copie(true, 'ok');
select pg_temp.devant('espace-b', 'alice@exemple.test');
select pg_temp.egal((select nb_copies from public.tresorerie_v_copie), 1::bigint, 'T-PR8.B7 : l''espace b a SA copie, une seule');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select nb_copies from public.tresorerie_v_copie), 3::bigint, 'T-PR8.B7 : et l''espace a garde les siennes (3)');

-- ------------------------------------------------------------------ T-PR8.B8 : les autres rôles de la base ne voient ni le journal ni la vue ; les droits du journal (porte : lire et ajouter, jamais supprimer)
reset role;
do $$
declare v_role text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('set role %I', v_role);
      perform pg_temp.egal(left(pg_temp.essai('select count(*) from public.tresorerie_copies'), 12), 'erreur:42501', 'T-PR8.B8 : ' || v_role || ' ne lit pas le journal des copies');
      perform pg_temp.egal(left(pg_temp.essai('select count(*) from public.tresorerie_v_copie'), 12), 'erreur:42501', 'T-PR8.B8 : ' || v_role || ' ne lit pas la vue de la copie');
      perform pg_temp.egal(left(pg_temp.essai('select public.tresorerie_noter_copie(true, ''ok'')'), 12), 'erreur:42501', 'T-PR8.B8 : ' || v_role || ' ne note pas de copie');
      reset role;
    end if;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_copies', 'delete'), false, 'T-PR8.B8 : porte ne supprime pas');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_copies', 'update'), false, 'T-PR8.B8 : porte ne modifie pas');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_copies', 'insert'), true, 'T-PR8.B8 : porte ajoute (la fonction et la règle bornent)');
  perform pg_temp.egal(has_table_privilege('public', 'public.tresorerie_copies', 'select'), false, 'T-PR8.B8 : personne d''autre ne lit');
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_noter_copie(boolean, text)', 'execute'), true, 'T-PR8.B8 : porte exécute tresorerie_noter_copie');
  perform pg_temp.egal(has_function_privilege('public', 'public.tresorerie_noter_copie(boolean, text)', 'execute'), false, 'T-PR8.B8 : et personne d''autre');
end $$;

-- ------------------------------------------------------------------ T-PR8.B10 : les REMISES du fichier sont comptées par jour et bornées ; elles ne comptent pas comme des copies
set role porte;
select pg_temp.copie('espace-b');
do $$
declare v jsonb;
begin
  perform pg_temp.doit_echouer('select public.tresorerie_prendre_remise(0)', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_prendre_remise(null)', 'copie_invalide');
  perform pg_temp.doit_echouer('select public.tresorerie_prendre_remise(101)', 'copie_invalide');
  v := public.tresorerie_prendre_remise(2);
  perform pg_temp.egal((v ->> 'n')::int, 1, 'T-PR8.B10 : la première remise du jour est la numéro 1');
  v := public.tresorerie_prendre_remise(2);
  perform pg_temp.egal((v ->> 'n')::int, 2, 'T-PR8.B10 : la deuxième est la numéro 2');
  perform pg_temp.doit_echouer('select public.tresorerie_prendre_remise(2)', 'copie_limite');
end $$;
select pg_temp.copie('espace-b');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_copies where genre = 'remise'), 2, 'T-PR8.B10 : deux remises notées, la troisième refusée n''a rien écrit (sa transaction est annulée)');
  perform pg_temp.egal((select nb_copies from public.tresorerie_v_copie), 1::bigint, 'T-PR8.B10 : les remises ne comptent pas comme des copies (l''espace b n''a toujours qu''UNE copie)');
  perform pg_temp.egal((select derniere_jour from public.tresorerie_v_copie), pg_temp.aujourdhui()::text, 'T-PR8.B10 : la dernière copie réussie reste celle du résultat noté');
end $$;
-- L'écran et la routine ne prennent pas de remise ; un autre rôle non plus.
select pg_temp.devant('espace-b', 'alice@exemple.test');
select pg_temp.doit_echouer('select public.tresorerie_prendre_remise(5)', 'acces_refuse');
reset role;
set role robot_reflets;
select pg_temp.copie('espace-b');
select pg_temp.doit_echouer('select public.tresorerie_prendre_remise(5)', null);
reset role;

-- ------------------------------------------------------------------ T-PR8.B9 : rejouée, la migration ne change rien (le journal et les lignes sont intacts)
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/085_tresorerie_copie.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.tresorerie_copies where espace_id = 'espace-a'), 3, 'T-PR8.B9 : rejouée, la migration garde le journal de l''espace a');
select pg_temp.egal((select count(*)::int from public.tresorerie_lignes where espace_id = 'espace-a'), 2, 'T-PR8.B9 : et les lignes');
set role porte;
select pg_temp.copie('espace-a');
do $$ begin perform public.tresorerie_entrer_copie(); perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances), 2, 'T-PR8.B9 : le robot lit encore après le rejeu'); end $$;
reset role;
