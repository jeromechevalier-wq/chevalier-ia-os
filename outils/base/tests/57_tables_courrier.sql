-- 57 : les TABLES du module Courrier (migration 055, module Courrier V1, PR 2). Données INVENTÉES (espaces espace-a, espace-b, espace-c ; adresses en exemple.test).
-- Chaque message d'erreur commence par le numéro du critère de la PR 2 qu'il prouve :
--   2.1  un e-mail déposé deux fois ne crée qu'une ligne ;          2.2  même e-mail dans deux boîtes = deux lignes ;      2.3  2 pièces = 2 lignes ;
--   2.4  sans Message-ID : clé de type « empreinte » (le calcul est en JavaScript, critère du même numéro dans tests/courrier-depot.test.js) ;
--   2.6  aucune clé étrangère vers une table d'un autre module ;     2.7  aucune mise à jour, aucune suppression ;
--   2.8  les tables des boîtes refusent l'écriture par l'écran, n8n, Pilotage, l'assistant et le robot (au niveau de la BASE : la porte courrier_regler_boite est en PR 5) ;
--   2.9  isolement entre espaces ;   2.10 courriels_recus inchangée ;   2.13 journal des boîtes ;   2.14 le robot_courrier (dépôt de bout en bout, rien d'autre) ;
--   2.15 e-mail sans pièce jointe ;   2.16 étiquettes de départ ;   2.16 bis courrier_preparer_espace ;   2.17 poses de la base ;
--   2.18 une même clé = une seule ligne (le calcul de la clé est en JavaScript) ;   2.19 bornes et chemins ;   2.20 corps à 2 000 caractères ;   2.21 colonne canal.
-- (2.5 et 2.12 : JavaScript ; 2.17 après un rejeu complet : test 56.)
\ir aides.inc
create or replace function pg_temp.boite(p_espace text, p_code text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_boites (code, adresse, nom_secret)
  values (p_code, 'assistant-' || p_code || '@exemple.test', upper(replace(p_espace, '-', '')) || '_COURRIER_IMAP_' || upper(p_code)) returning id into v;
  return v;
end $$;
-- Un e-mail minimal, déposé comme le fera la porte (par le propriétaire des tables : les droits du robot sont essayés plus bas).
create or replace function pg_temp.courriel(p_espace text, p_boite uuid, p_cle text, p_objet text default 'Objet (inventé)') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, corps_texte)
  values (p_boite, p_cle, 'message_id', now(), p_objet, 'Fournisseur Exemple <compta@exemple.test>', 'Fournisseur Exemple', 'Bonjour (inventé)') returning id into v;
  return v;
end $$;
create or replace function pg_temp.piece(p_espace text, p_courriel uuid, p_rang int) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path)
  values (p_courriel, p_rang, 'facture-' || p_rang || '.pdf', 'application/pdf', 1234, 'courrier/1/' || md5(p_courriel::text) || '/' || p_rang) returning id into v;
  return v;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.boite('espace-a', '1') as boite_a1 \gset
select set_config('t.boite_a1', :'boite_a1', false);
select pg_temp.boite('espace-a', '2') as boite_a2 \gset
select set_config('t.boite_a2', :'boite_a2', false);
select pg_temp.boite('espace-b', '1') as boite_b1 \gset
select set_config('t.boite_b1', :'boite_b1', false);

-- ------------------------------------------------------------------ 2.1 : un e-mail déposé deux fois ne crée qu'une ligne
select md5('cle-un') || md5('cle-un-bis') as cle1, md5('cle-deux') || md5('cle-deux-bis') as cle2, md5('cle-trois') || md5('cle-trois-bis') as cle3 \gset
select set_config('t.cle1', :'cle1', false);
select set_config('t.cle2', :'cle2', false);
select set_config('t.cle3', :'cle3', false);
select pg_temp.courriel('espace-a', :'boite_a1', :'cle1') as courriel1 \gset
select set_config('t.courriel1', :'courriel1', false);
do $$
declare v_n int;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  -- Comme le fera la porte : « on conflict do nothing » sur (espace, boîte, clé).
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (current_setting('t.boite_a1')::uuid, current_setting('t.cle1'), 'message_id', now())
  on conflict (espace_id, boite_id, cle_unicite) do nothing;
  select count(*)::int into v_n from public.courrier_courriels where boite_id = current_setting('t.boite_a1')::uuid and cle_unicite = current_setting('t.cle1');
  perform pg_temp.egal(v_n, 1, '2.1 : un e-mail déposé deux fois ne crée qu''une ligne');
  -- Et sans « on conflict », la base refuse le doublon.
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (%L, %L, %L, now())',
    current_setting('t.boite_a1'), current_setting('t.cle1'), 'message_id'), 'MESSAGE:courrier_courriels_cle_un');
end $$;

-- ------------------------------------------------------------------ 2.2 : le même e-mail dans deux boîtes = deux lignes (18 : même clé, même espace)
select pg_temp.courriel('espace-a', :'boite_a2', :'cle1') as courriel1_b \gset
select set_config('t.courriel1_b', :'courriel1_b', false);
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels where cle_unicite = current_setting('t.cle1')), 2, '2.2 : le même e-mail déposé dans deux boîtes crée deux lignes');
end $$;

-- ------------------------------------------------------------------ 2.3 : 2 pièces = 2 lignes ; un rang n'est pas réutilisé
select pg_temp.courriel('espace-a', :'boite_a1', :'cle2', 'Deux pièces (inventé)') as courriel2 \gset
select set_config('t.courriel2', :'courriel2', false);
select pg_temp.piece('espace-a', :'courriel2', 1) as piece21 \gset
select set_config('t.piece21', :'piece21', false);
select pg_temp.piece('espace-a', :'courriel2', 2) as piece22 \gset
select set_config('t.piece22', :'piece22', false);
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_pieces where courriel_id = current_setting('t.courriel2')::uuid), 2, '2.3 : 2 pièces = 2 lignes de pièces');
  perform pg_temp.egal((select count(*)::int from public.v_courrier where courriel_id = current_setting('t.courriel2')::uuid), 2, '2.3 : la liste (v_courrier) a une ligne PAR PIÈCE');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, 1, %L)',
    current_setting('t.courriel2'), 'autre.pdf', 'application/pdf', 'courrier/1/x/9'), 'MESSAGE:courrier_pieces_rang_un');
  -- Une pièce non gardée porte sa raison, et une pièce gardée n'en porte pas.
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier) values (%L, 3, %L)', current_setting('t.courriel2'), 'sans-chemin-ni-raison.pdf'),
    'MESSAGE:courrier_pieces_gardee_ou_raison');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, fichier_path, raison_non_gardee) values (%L, 3, %L, %L, %L)',
    current_setting('t.courriel2'), 'les-deux.pdf', 'courrier/1/x/3', 'trop_lourde'), 'MESSAGE:courrier_pieces_gardee_ou_raison');
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, raison_non_gardee)
  values (current_setting('t.courriel2')::uuid, 3, 'gros.pdf', 'application/pdf', 14000000, 'trop_lourde');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, raison_non_gardee) values (%L, 4, %L, %L)', current_setting('t.courriel2'), 'x', 'inconnue'),
    'MESSAGE:courrier_pieces_raison_non_gardee_check');
end $$;

-- ------------------------------------------------------------------ 2.4 et 2.18 (base) : le type de clé et la forme de la clé
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  -- 2.4 : sans Message-ID, le type est « empreinte » (calculé par la porte : tests/courrier-depot.test.js) ; la base accepte les deux types et refuse tout autre.
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (current_setting('t.boite_a1')::uuid, current_setting('t.cle3'), 'empreinte', now());
  perform pg_temp.egal((select cle_type from public.courrier_courriels where cle_unicite = current_setting('t.cle3')), 'empreinte', '2.4 : cle_type = empreinte quand il n''y a pas de Message-ID');
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (%L, %L, %L, now())', current_setting('t.boite_a1'), md5('z') || md5('y'), 'autre'),
    'MESSAGE:courrier_courriels_cle_type_check');
  -- 2.18 : la clé est une empreinte de 64 caractères (jamais le Message-ID brut, que l'expéditeur choisit) ; un e-mail de même Message-ID mais de contenu
  -- différent a une AUTRE clé : deux lignes (le calcul est dans la porte, tests/courrier-depot.test.js).
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (%L, %L, %L, now())', current_setting('t.boite_a1'), '<abc@exemple.test>', 'message_id'),
    'MESSAGE:courrier_courriels_cle_unicite_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (%L, %L, %L, now())', current_setting('t.boite_a1'), upper(md5('z') || md5('y')), 'message_id'),
    'MESSAGE:courrier_courriels_cle_unicite_check');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet) values (current_setting('t.boite_a1')::uuid, md5('mid-1') || md5('contenu-A'), 'message_id', now(), 'Même Message-ID, contenu A');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet) values (current_setting('t.boite_a1')::uuid, md5('mid-1') || md5('contenu-B'), 'message_id', now(), 'Même Message-ID, contenu B');
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels where objet like 'Même Message-ID%'), 2, '2.18 : deux contenus différents sous le même Message-ID = deux lignes (clés différentes)');
end $$;

-- ------------------------------------------------------------------ 2.6 : aucune clé étrangère entre une table courrier_* et une table d'un autre module
do $$
declare v text;
begin
  select string_agg(c.relname || ' -> ' || cf.relname, ', ') into v
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class cf on cf.oid = k.confrelid
   where k.contype = 'f' and c.relnamespace = 'public'::regnamespace
     and ((c.relname like 'courrier\_%' and cf.relname not like 'courrier\_%') or (cf.relname like 'courrier\_%' and c.relname not like 'courrier\_%'));
  if v is not null then raise exception '2.6 : clé étrangère entre Courrier et un autre module : %', v; end if;
  perform pg_temp.egal((select count(*)::int from pg_constraint k join pg_class c on c.oid = k.conrelid
                         where k.contype = 'f' and c.relname like 'courrier\_%'), 19, '2.6 : les clés étrangères de Courrier sont toutes DANS Courrier (cinq en 055, douze en 056 : règles 1, journal des règles 1, propositions 4, tris 6 ; une en 057 : rangements → tris ; une en 067 : traces → boîtes ; composées avec l''espace)');
end $$;

-- ------------------------------------------------------------------ 2.7 : aucune mise à jour ni suppression, sur CHAQUE table Courrier ; les états se lisent par la dernière ligne
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-a');
do $$
declare v_t text; v_col text;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  insert into public.courrier_boites_journal (boite_id, geste) values (current_setting('t.boite_a1')::uuid, 'ajoutee');
  insert into public.courrier_tournees (boite_id, etat, nb_courriels) values (current_setting('t.boite_a1')::uuid, 'reussie', 0);
  foreach v_t in array array['courrier_boites', 'courrier_boites_journal', 'courrier_etiquettes', 'courrier_courriels', 'courrier_pieces', 'courrier_tournees'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid
                           where g.tgrelid = ('public.' || v_t)::regclass and p.proname = 'ajout_seul' and not g.tgisinternal), 1, '2.7 : ' || v_t || ' est en ajout seul');
    perform pg_temp.doit_echouer(format('update public.%I set cree_le = now()', v_t), 'ajout_seul');
    perform pg_temp.doit_echouer(format('update public.%I set archive_le = now(), archive_par = %L', v_t, 'alice@exemple.test'), 'ajout_seul');
    perform pg_temp.doit_echouer(format('delete from public.%I', v_t), 'suppression_interdite');
    perform pg_temp.doit_echouer(format('truncate public.%I', v_t), null);   -- refusée par le déclencheur, ou par une clé étrangère pour les tables référencées
  end loop;
  -- Aucune colonne n'attend une valeur « après coup » : les colonnes sans défaut ni « not null » sont des FAITS facultatifs de l'e-mail (en-têtes, tailles), jamais un
  -- état à compléter plus tard ; l'état se lit par la dernière ligne (v_courrier_boites : dernier geste du journal).
  perform pg_temp.egal((select active from public.v_courrier_boites where boite_id = current_setting('t.boite_a1')::uuid), true, '2.7 : l''état d''une boîte est son dernier geste (journal)');
end $$;

-- ------------------------------------------------------------------ 2.8 : les tables des BOÎTES refusent l'écriture par l'écran, n8n, Pilotage, l'assistant et le robot (niveau BASE)
do $$
declare v_role text; v_par_ou text;
begin
  -- porte = l'écran (par où « ecran ») ET l'assistant d'un client (par où « assistant ») : même rôle Postgres, deux essais.
  foreach v_par_ou in array array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    set role porte;
    perform set_config('app.utilisateur', 'editeur@exemple.test', false);
    perform set_config('app.par_ou', v_par_ou, false);
    perform pg_temp.entrer('espace-a', 'editeur@exemple.test');
    perform pg_temp.doit_echouer(format('insert into public.courrier_boites (code, adresse, nom_secret) values (%L, %L, %L)', 'x' || length(v_par_ou), 'x@exemple.test', 'ESPACEA_COURRIER_IMAP_X'),
      'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste) values (%L, %L)', current_setting('t.boite_a1'), 'en_pause'), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('update public.courrier_boites set code = code', 'MESSAGE:permission denied');
    reset role;
  end loop;
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', case v_role when 'robot_courrier' then 'robot:courrier' else 'n8n' end);
    perform pg_temp.doit_echouer(format('insert into public.courrier_boites (code, adresse, nom_secret) values (%L, %L, %L)', 'y', 'y@exemple.test', 'ESPACEA_COURRIER_IMAP_Y'),
      'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste) values (%L, %L)', current_setting('t.boite_a1'), 'en_pause'), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('update public.courrier_boites set code = code', 'MESSAGE:permission denied');
    reset role;
  end loop;
  perform pg_temp.egal((select count(*)::int from public.courrier_boites where espace_id = 'espace-a'), 2, '2.8 : aucune boîte n''a été ajoutée par un rôle refusé');
end $$;

-- ------------------------------------------------------------------ 2.9 : isolement entre espaces (chaque table, chaque vue ; une clé étrangère ne sort pas de l'espace)
select pg_temp.courriel('espace-b', :'boite_b1', :'cle1', 'Chez B (inventé)') as courriel_b \gset
select set_config('t.courriel_b', :'courriel_b', false);
select pg_temp.piece('espace-b', :'courriel_b', 1) as piece_b \gset
select set_config('t.piece_b', :'piece_b', false);
do $$
begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  insert into public.courrier_tournees (boite_id, etat) values (current_setting('t.boite_b1')::uuid, 'en_cours');
end $$;
-- Les lectures se font avec le rôle de l'écran (porte) : le compte qui installe contourne la sécurité par ligne, pas lui.
set role porte;
do $$
declare v_t text; v_n bigint; v_v text;
begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels where espace_id = 'espace-b'), 1, '2.9 : B a ses propres e-mails (même clé qu''une boîte de A : permis, l''unicité est par espace)');
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  foreach v_t in array array['courrier_boites', 'courrier_boites_journal', 'courrier_etiquettes', 'courrier_courriels', 'courrier_pieces', 'courrier_tournees'] loop
    execute format('select count(*) from public.%I where espace_id <> %L', v_t, 'espace-a') into v_n;
    if v_n > 0 then raise exception '2.9 : depuis A, % montre % ligne(s) d''un autre espace', v_t, v_n; end if;
  end loop;
  foreach v_v in array array['v_courrier', 'v_courrier_compteurs', 'v_courrier_etiquettes', 'v_courrier_sans_piece_mois', 'v_courrier_boites_ecran'] loop
    execute format('select count(*) from public.%I t where t::text like %L or t::text like %L', v_v, '%Chez B%', '%' || current_setting('t.piece_b') || '%') into v_n;
    if v_n > 0 then raise exception '2.9 : depuis A, la vue % montre des données de B', v_v; end if;
  end loop;
  -- Sans espace posé : rien du tout.
  perform pg_temp.entrer(null, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels), 0, '2.9 : sans espace, aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.courrier_boites), 0, '2.9 : sans espace, aucune boîte');
end $$;
reset role;
-- I4 : l'écran et les assistants (porte) ne lisent JAMAIS le nom du secret d'une boîte : ni dans la table, ni dans son journal, ni dans la vue réservée au robot ; ils lisent
-- la vue sans nom de secret.
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer('select nom_secret from public.courrier_boites', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select * from public.courrier_boites', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select nouveau_nom_secret from public.courrier_boites_journal', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select * from public.courrier_boites_journal', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select nom_secret from public.v_courrier_boites', 'MESSAGE:permission denied');
select pg_temp.egal((select count(*)::int from public.v_courrier_boites_ecran) >= 1, true, 'I4 : porte lit les boîtes par la vue sans nom de secret');
select pg_temp.egal((select count(*)::int from public.courrier_boites where code = '1'), 1, 'I4 : porte lit encore les colonnes sans secret de la table');
reset role;
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  -- Une pièce de A ne peut pas viser l'e-mail de B (clé étrangère composée avec l'espace).
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 7, %L, %L, 1, %L)',
    current_setting('t.courriel_b'), 'intrus.pdf', 'application/pdf', 'courrier/1/x/7'), 'MESSAGE:courrier_pieces_courriel_fk');
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) values (%L, %L, %L, now())', current_setting('t.boite_b1'), md5('q') || md5('r'), 'message_id'),
    'MESSAGE:courrier_courriels_boite_fk');
  -- Un espace_id forcé dans la ligne est écrasé par celui de la requête.
  insert into public.courrier_tournees (espace_id, boite_id, etat) values ('espace-b', current_setting('t.boite_a1')::uuid, 'sautee_verrou');
  perform pg_temp.egal((select espace_id from public.courrier_tournees where etat = 'sautee_verrou' and boite_id = current_setting('t.boite_a1')::uuid), 'espace-a', '2.9 : l''espace de la ligne est celui de la requête, jamais celui du corps');
end $$;

-- ------------------------------------------------------------------ 2.13 : le journal des boîtes ; la boîte en vigueur
do $$
declare v_b uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  v_b := current_setting('t.boite_a2')::uuid;
  insert into public.courrier_boites_journal (boite_id, geste) values (v_b, 'ajoutee');
  perform pg_temp.egal((select adresse from public.v_courrier_boites where boite_id = v_b), 'assistant-2@exemple.test', '2.13 : avant tout « changee », la boîte en vigueur est sa ligne');
  insert into public.courrier_boites_journal (boite_id, geste, nouvelle_adresse) values (v_b, 'changee', 'nouvelle-adresse@exemple.test');
  perform pg_temp.egal((select adresse from public.v_courrier_boites where boite_id = v_b), 'nouvelle-adresse@exemple.test', '2.13 : un « changee » porte la nouvelle adresse : la boîte en vigueur la montre');
  perform pg_temp.egal((select nom_secret from public.v_courrier_boites where boite_id = v_b), 'ESPACEA_COURRIER_IMAP_2', '2.13 : le nom du secret reste celui de la ligne tant qu''il n''est pas changé');
  insert into public.courrier_boites_journal (boite_id, geste, nouveau_nom_secret) values (v_b, 'changee', 'ESPACEA_COURRIER_IMAP_2B');
  perform pg_temp.egal((select nom_secret from public.v_courrier_boites where boite_id = v_b), 'ESPACEA_COURRIER_IMAP_2B', '2.13 : le nouveau nom du secret est montré');
  perform pg_temp.egal((select adresse from public.v_courrier_boites where boite_id = v_b), 'nouvelle-adresse@exemple.test', '2.13 : l''adresse du « changee » précédent reste en vigueur');
  perform pg_temp.egal((select active from public.v_courrier_boites where boite_id = v_b), true, '2.13 : une boîte ajoutée est active');
  -- Un geste « en_pause » puis « reprise » : (deux transactions dans la vraie vie : la date de chaque geste est celle de sa transaction ; ici on les sépare)
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste) values (%L, %L)', v_b, 'changee'), 'MESSAGE:courrier_boites_journal_changee');
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste, nouvelle_adresse) values (%L, %L, %L)', v_b, 'en_pause', 'x@exemple.test'),
    'MESSAGE:courrier_boites_journal_changee');
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste) values (%L, %L)', v_b, 'supprimee'), 'MESSAGE:courrier_boites_journal_geste_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste, nouvelle_adresse) values (%L, %L, %L)', v_b, 'changee', 'pas une adresse'),
    'MESSAGE:courrier_boites_journal_nouvelle_adresse_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites_journal (boite_id, geste, nouveau_nom_secret) values (%L, %L, %L)', v_b, 'changee', 'mot-de-passe en clair'),
    'MESSAGE:courrier_boites_journal_nouveau_nom_secret_check');
  -- Un nom de secret est un NOM (majuscules, chiffres, tiret bas), jamais une valeur.
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites (code, adresse, nom_secret) values (%L, %L, %L)', 'z', 'z@exemple.test', 'azerty-1234 secret'), 'MESSAGE:courrier_boites_nom_secret_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_boites (code, adresse, nom_secret) values (%L, %L, %L)', '1', 'dup@exemple.test', 'ESPACEA_COURRIER_IMAP_DUP'), 'MESSAGE:courrier_boites_code_un');
end $$;
do $$
declare v_b uuid := current_setting('t.boite_a2')::uuid;
begin
  -- En pause (dans une autre transaction que le journal d'avant : le test plpgsql ci-dessus est une seule transaction, donc on ne compare ici que l'état d'une boîte neuve).
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_boites_journal where boite_id = v_b), 3, '2.13 : trois lignes de journal pour la boîte 2 (ajoutee, changee, changee)');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into public.courrier_boites_journal (boite_id, geste) values (:'boite_a1', 'en_pause');
select pg_temp.egal((select active from public.v_courrier_boites where boite_id = :'boite_a1'::uuid), false, '2.13 : une boîte mise en pause n''est plus active');
insert into public.courrier_boites_journal (boite_id, geste) values (:'boite_a1', 'reprise');
select pg_temp.egal((select active from public.v_courrier_boites where boite_id = :'boite_a1'::uuid), true, '2.13 : une boîte reprise est de nouveau active');

-- ------------------------------------------------------------------ 2.14 : le rôle robot_courrier : dépôt de bout en bout (1.7 sur les vraies tables), et rien d'autre
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
set role robot_courrier;
do $$
declare v_boite uuid; v_courriel uuid; v_debut uuid; v_n int;
begin
  -- Lire les boîtes actives et leur journal, les tournées, vérifier une clé d'unicité.
  select b.id into v_boite from public.courrier_boites b where b.code = '1';
  if v_boite is null then raise exception '2.14 : le robot doit lire les boîtes'; end if;
  perform 1 from public.courrier_boites_journal j where j.boite_id = v_boite limit 1;
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels c where c.boite_id = v_boite and c.cle_unicite = md5('robot-cle') || md5('robot-cle-2')), 0,
    '2.14 : le robot vérifie qu''une clé d''unicité n''est pas encore déposée');
  -- Une tournée : début, puis fin reliée au début.
  insert into public.courrier_tournees (boite_id, etat) values (v_boite, 'en_cours') returning id into v_debut;
  -- Déposer un e-mail avec deux pièces (le journal automatique reçoit chaque ligne, avec les droits du robot).
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, corps_texte, imap_uid, imap_uidvalidity)
  values (v_boite, md5('robot-cle') || md5('robot-cle-2'), 'message_id', now(), 'Déposé par le robot (inventé)', 'Fournisseur Exemple <compta@exemple.test>', 'Fournisseur Exemple', 'Bonjour', 42, 7)
  returning id into v_courriel;
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path)
  values (v_courriel, 1, 'facture.pdf', 'application/pdf', 100, 'courrier/1/' || md5('robot-cle') || '/1'), (v_courriel, 2, 'bl.pdf', 'application/pdf', 100, 'courrier/1/' || md5('robot-cle') || '/2');
  insert into public.courrier_tournees (boite_id, etat, nb_courriels, debut_id) values (v_boite, 'reussie', 1, v_debut);
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels c where c.boite_id = v_boite and c.cle_unicite = md5('robot-cle') || md5('robot-cle-2')), 1,
    '2.14 : la clé déposée est retrouvée par le robot');
end $$;
-- Chaque refus ESSAYÉ sous le rôle : le robot ne lit ni les pièces, ni les étiquettes, ni les vues ; n'écrit ni boîtes, ni journal des boîtes, ni étiquettes ;
-- ne modifie ni ne supprime rien ; aucune table de propositions n'existe encore.
select pg_temp.doit_echouer('select 1 from public.courrier_pieces limit 1', 'MESSAGE:permission denied');
-- (056 : le robot LIT les étiquettes, pour proposer ; il ne les écrit toujours pas : refus ci-dessous.)
select pg_temp.doit_echouer('select 1 from public.v_courrier limit 1', 'MESSAGE:permission denied');
select 1 as robot_lit_v_courrier_boites from public.v_courrier_boites limit 1;
select pg_temp.doit_echouer('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''pirate'', ''Pirate'', ''courrier'', 9)', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('insert into public.courrier_boites (code, adresse, nom_secret) values (''r'', ''r@exemple.test'', ''ESPACEA_COURRIER_IMAP_R'')', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('insert into public.courrier_boites_journal (boite_id, geste) select id, ''en_pause'' from public.courrier_boites', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('update public.courrier_courriels set objet = ''autre''', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('update public.courrier_pieces set rang = rang', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('delete from public.courrier_tournees', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select public.courrier_preparer_espace(''espace-a'')', 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select * from public.factures limit 1', 'MESSAGE:permission denied');
reset role;
do $$
declare r record; v_n int;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  select * into r from public.courrier_courriels where objet = 'Déposé par le robot (inventé)';
  perform pg_temp.egal(r.cree_par, 'robot:courrier', '2.14 : « qui » = robot:courrier (jamais la valeur envoyée)');
  perform pg_temp.egal(r.par_ou, 'robot:courrier', '2.14 : « par où » = robot:courrier');
  perform pg_temp.egal(r.espace_id, 'espace-a', '2.14 : dans l''espace de la requête');
  select count(*)::int into v_n from public.journal_modifications j
   where j.table_nom in ('courrier_courriels', 'courrier_pieces', 'courrier_tournees') and j.action = 'insert' and j.qui = 'robot:courrier' and j.par_ou = 'robot:courrier';
  perform pg_temp.egal(v_n, 5, '2.14 : le journal automatique a reçu une ligne par ligne déposée (1 e-mail, 2 pièces, 2 tournées)');
  perform pg_temp.egal(to_regclass('public.courrier_propositions') is not null, true, '2.14 : la table de propositions est arrivée avec la 056 (PR 3), le dépôt de la PR 2 n''en écrivait aucune');
  perform pg_temp.egal((select count(*)::int from public.courrier_tournees t where t.debut_id is not null), 1, '2.14 : la ligne de fin de tournée est reliée à son début');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tournees (boite_id, etat, debut_id) values (%L, %L, %L)', current_setting('t.boite_a1'), 'en_cours', gen_random_uuid()), 'MESSAGE:courrier_tournees_debut');
end $$;

-- ------------------------------------------------------------------ 2.15 : un e-mail sans pièce jointe : une ligne d'e-mail, aucune pièce, rien dans la liste
select pg_temp.courriel('espace-a', :'boite_a1', md5('sans-piece') || md5('sans-piece-bis'), 'Sans pièce jointe (inventé)') as courriel_sans \gset
select set_config('t.courriel_sans', :'courriel_sans', false);
set role porte;
do $$
declare v_mois date := (date_trunc('month', now() at time zone 'Europe/Paris'))::date;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_pieces where courriel_id = current_setting('t.courriel_sans')::uuid), 0, '2.15 : aucune ligne de pièce');
  perform pg_temp.egal((select count(*)::int from public.v_courrier where courriel_id = current_setting('t.courriel_sans')::uuid), 0, '2.15 : aucune ligne dans v_courrier');
  perform pg_temp.egal((select count(*)::int from public.courrier_courriels where id = current_setting('t.courriel_sans')::uuid), 1, '2.15 : l''e-mail est gardé');
  perform pg_temp.egal((select count(*)::int from public.v_courrier_sans_piece_mois where mois = v_mois and nb_courriels >= 1), 1, '2.15 : compté dans v_courrier_sans_piece_mois (mois de réception, heure de Paris)');
  -- Les compteurs sont en PIÈCES (jamais en e-mails) : une seule vue calcule « tous ».
  perform pg_temp.egal((select tous from public.v_courrier_compteurs), (select count(*) from public.courrier_pieces), '2.15 : les compteurs comptent des pièces, jamais des e-mails');
  perform pg_temp.egal((select a_valider from public.v_courrier_compteurs), (select count(*) from public.v_courrier), '2.15 : en PR 2, toute pièce est « à valider » (ni tri ni rangement)');
end $$;
reset role;

-- ------------------------------------------------------------------ 2.16 : les étiquettes de départ (posées par la migration pour les espaces qui existent), aucune suppression
-- (espace-a existe déjà : son journal a des lignes ; on rejoue 055 comme à l'installation, puis on regarde.)
select pg_temp.entrer(null, '');
\ir ../migrations/055_tables_courrier.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 3, '2.16 : trois étiquettes de départ');
  perform pg_temp.egal((select string_agg(code || ':' || module_cible || ':' || rang, ',' order by rang) from public.courrier_etiquettes), 'facture:achats:1,bl:achats:2,sans_suite:courrier:3',
    '2.16 : Facture et BL (module cible achats) puis Sans suite (module cible courrier), rangs 1 à 3');
  perform pg_temp.egal((select string_agg(nom_affiche, ',' order by rang) from public.v_courrier_etiquettes), 'Facture,BL,Sans suite', '2.16 : les noms affichés, dans l''ordre du menu');
  -- Les étiquettes de B : la migration les a posées aussi (B a des lignes de journal).
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 3, '2.16 : l''espace B (qui existait) a reçu aussi ses trois étiquettes');
end $$;
reset role;
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.doit_echouer('delete from public.courrier_etiquettes', 'suppression_interdite');
  perform pg_temp.doit_echouer('update public.courrier_etiquettes set nom_affiche = ''Autre''', 'ajout_seul');
  -- Une étiquette inventée : module cible inconnu, nom trop long, rang déjà pris : refusés.
  perform pg_temp.doit_echouer('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''x'', ''X'', ''devis'', 4)', 'MESSAGE:courrier_etiquettes_module_cible_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''y'', %L, ''courrier'', 4)', repeat('n', 41)), 'MESSAGE:courrier_etiquettes_nom_affiche_check');
  perform pg_temp.doit_echouer('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''z'', ''Z'', ''courrier'', 3)', 'MESSAGE:courrier_etiquettes_rang_un');
end $$;

-- ------------------------------------------------------------------ 2.16 bis : courrier_preparer_espace pour un espace créé APRÈS la migration
select pg_temp.entrer('espace-c', 'carole@exemple.test');
set role porte;
select pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 0, '2.16 bis : un espace nouveau n''a pas encore d''étiquette');
reset role;
select pg_temp.entrer(null, '');
select public.courrier_preparer_espace('espace-c');
select public.courrier_preparer_espace('espace-c');
do $$
begin
  -- La fonction ne laisse rien de posé derrière elle (ni l'espace, ni la personne).
  perform pg_temp.egal(coalesce(current_setting('app.espace_id', true), ''), '', '2.16 bis : aucun espace laissé posé par la fonction');
  perform pg_temp.egal(coalesce(current_setting('app.utilisateur', true), ''), '', '2.16 bis : aucune personne laissée posée par la fonction');
  -- Réservée au compte propriétaire ; refuse l'espace modèle et un espace mal écrit.
  perform pg_temp.doit_echouer(format('select public.courrier_preparer_espace(%L)', public.espace_modele()), 'espace_reserve');
  perform pg_temp.doit_echouer('select public.courrier_preparer_espace(''Mal écrit'')', 'espace_invalide');
  perform pg_temp.doit_echouer('select public.courrier_preparer_espace(null)', 'espace_invalide');
  perform pg_temp.egal(has_function_privilege('porte', 'public.courrier_preparer_espace(text)', 'execute') or has_function_privilege('robot_reflets', 'public.courrier_preparer_espace(text)', 'execute')
    or has_function_privilege('indicateurs', 'public.courrier_preparer_espace(text)', 'execute') or has_function_privilege('robot_courrier', 'public.courrier_preparer_espace(text)', 'execute'),
    false, '2.16 bis : aucun des quatre rôles ne peut lancer courrier_preparer_espace');
end $$;
select pg_temp.entrer('espace-c', 'carole@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal((select string_agg(code || ':' || module_cible || ':' || rang, ',' order by rang) from public.courrier_etiquettes), 'facture:achats:1,bl:achats:2,sans_suite:courrier:3',
    '2.16 bis : Facture, BL et Sans suite présentes (rangs 1 à 3, modules cibles)');
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 3, '2.16 bis : rejouée, rien en double');
  perform pg_temp.egal((select count(distinct espace_id)::int from public.courrier_etiquettes), 1, '2.16 bis : une seule ligne de chaque dans l''espace posé (RLS)');
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 3, '2.16 bis : isolement : l''espace A n''a ni gagné ni perdu d''étiquette');
end $$;
reset role;
select pg_temp.entrer(null, '');

-- ------------------------------------------------------------------ 2.17 : poses de la base (registre, mode d'emploi, socle, « par où », copie par espace)
do $$
declare v_t text; v_cols int; v_champs int;
begin
  foreach v_t in array array['courrier_boites', 'courrier_boites_journal', 'courrier_etiquettes', 'courrier_courriels', 'courrier_pieces', 'courrier_tournees'] loop
    perform pg_temp.egal((select r.nature from pg_temp.registre() r where r.nom_table = v_t), 'source', '2.17 : ' || v_t || ' est inscrite au registre comme source');
    perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets() o where o.objet = v_t and not o.creer), 1, '2.17 : ' || v_t || ' a sa ligne de mode d''emploi (objet), sans « + »');
    select count(*)::int into v_cols from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attnum > 0 and not a.attisdropped;
    select count(*)::int into v_champs from pg_temp.mode_champs() m where m.objet = v_t and m.archive_le is null;
    perform pg_temp.egal(v_champs, v_cols, '2.17 : ' || v_t || ' : une ligne de mode d''emploi par colonne, et rien de plus');
    -- Colonnes du socle : `par` et `le` du tableau de la spec SONT cree_par et cree_le.
    perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attname in ('espace_id', 'cree_par', 'cree_le', 'par_ou') and not a.attisdropped),
      4, '2.17 : ' || v_t || ' a espace_id, cree_par, cree_le et par_ou du socle');
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname in ('aa_socle_qui_et_quand', 'az_socle_par_ou', 'zz_socle_journal', 'ab_socle_id_fige')),
      4, '2.17 : ' || v_t || ' : « qui et quand », « par où », journal automatique et identifiant figé posés');
    perform pg_temp.egal((select relforcerowsecurity from pg_class where oid = ('public.' || v_t)::regclass), true, '2.17 : ' || v_t || ' : sécurité par ligne forcée');
  end loop;
  -- Le déclencheur « par où » remplit par_ou d'après la voie (jamais d'après la ligne envoyée).
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  insert into public.courrier_tournees (boite_id, etat, par_ou) values (current_setting('t.boite_a1')::uuid, 'sautee_verrou', 'n8n');
  perform pg_temp.egal((select par_ou from public.courrier_tournees where etat = 'sautee_verrou' and boite_id = current_setting('t.boite_a1')::uuid and cree_par = 'alice@exemple.test' and espace_id = 'espace-a' order by cree_le desc, id desc limit 1), 'ecran', '2.17 : le déclencheur « par où » remplit par_ou d''après la voie');
  perform set_config('app.par_ou', '', false);
  -- Le journal automatique connaît les tables Courrier (liste fermée des tables du journal).
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'courrier_boites'), (select count(*)::int from public.courrier_boites), '2.17 : le journal automatique a reçu chaque boîte');
end $$;

-- La copie du registre et du mode d'emploi existe dans chaque espace (preparer_espaces() en fin de fichier) : lue avec le rôle de l'écran, donc un espace à la fois.
set role porte;
do $$
declare v_t text; v_cols int; v_e text;
begin
  foreach v_e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(v_e, 'alice@exemple.test');
    foreach v_t in array array['courrier_boites', 'courrier_boites_journal', 'courrier_etiquettes', 'courrier_courriels', 'courrier_pieces', 'courrier_tournees'] loop
      select count(*)::int into v_cols from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attnum > 0 and not a.attisdropped;
      perform pg_temp.egal((select count(*)::int from public.registre_tables r where r.nom_table = v_t), 1, '2.17 : ' || v_t || ' : copie du registre dans ' || v_e);
      perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs m where m.objet = v_t and m.archive_le is null), v_cols, '2.17 : ' || v_t || ' : copie du mode d''emploi dans ' || v_e);
    end loop;
  end loop;
end $$;
reset role;

-- ------------------------------------------------------------------ 2.19 : bornes et chemins (la porte COUPE avant d'écrire ; la base REFUSE ce qui dépasse : chaque borne est aussi une contrainte)
do $$
declare v_b uuid := current_setting('t.boite_a1')::uuid; v_cle text := md5('bornes') || md5('bornes-bis'); v_c uuid;
  v_ins text := 'insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, %I) values (%L, %L, %L, now(), %L)';
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  -- Aux bornes exactes : accepté.
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, destinataire, adresse_reception)
  values (v_b, v_cle, 'message_id', now(), repeat('o', 500), repeat('a', 320), repeat('n', 200), repeat('d', 300), repeat('r', 320)) returning id into v_c;
  -- Un cran de trop : refusé, colonne par colonne.
  perform pg_temp.doit_echouer(format(v_ins, 'objet', v_b, md5('b1') || md5('b1'), 'message_id', repeat('o', 501)), 'MESSAGE:courrier_courriels_objet_check');
  perform pg_temp.doit_echouer(format(v_ins, 'expediteur_brut', v_b, md5('b2') || md5('b2'), 'message_id', repeat('a', 321)), 'MESSAGE:courrier_courriels_expediteur_brut_check');
  perform pg_temp.doit_echouer(format(v_ins, 'expediteur_nom', v_b, md5('b3') || md5('b3'), 'message_id', repeat('n', 201)), 'MESSAGE:courrier_courriels_expediteur_nom_check');
  perform pg_temp.doit_echouer(format(v_ins, 'destinataire', v_b, md5('b4') || md5('b4'), 'message_id', repeat('d', 301)), 'MESSAGE:courrier_courriels_destinataire_check');
  perform pg_temp.doit_echouer(format(v_ins, 'adresse_reception', v_b, md5('b5') || md5('b5'), 'message_id', repeat('r', 321)), 'MESSAGE:courrier_courriels_adresse_reception_check');
  -- Caractères de contrôle : refusés (objet, nom d'affichage, nom de fichier) ; une fin de ligne reste permise dans le corps seulement.
  perform pg_temp.doit_echouer(format(v_ins, 'objet', v_b, md5('b6') || md5('b6'), 'message_id', 'objet avec ' || chr(7) || ' un caractère de contrôle'), 'MESSAGE:courrier_courriels_objet_check');
  perform pg_temp.doit_echouer(format(v_ins, 'objet', v_b, md5('b7') || md5('b7'), 'message_id', 'objet sur' || chr(10) || 'deux lignes'), 'MESSAGE:courrier_courriels_objet_check');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, corps_texte) values (v_b, md5('b8') || md5('b8'), 'message_id', now(), 'Ligne 1' || chr(10) || 'Ligne 2' || chr(9) || 'fin');
  perform pg_temp.doit_echouer(format(v_ins, 'corps_texte', v_b, md5('b9') || md5('b9'), 'message_id', 'corps ' || chr(7) || ' piégé'), 'MESSAGE:courrier_courriels_corps_texte_check');
  -- Pièces : nom de fichier, type, chemin.
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (v_c, 1, repeat('f', 255), 'application/pdf', 1, 'courrier/1/' || md5('x') || '/1');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, 1, %L)',
    v_c, repeat('f', 256), 'application/pdf', 'courrier/1/x/2'), 'MESSAGE:courrier_pieces_nom_fichier_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, 1, %L)',
    v_c, 'a' || chr(8) || '.pdf', 'application/pdf', 'courrier/1/x/2'), 'MESSAGE:courrier_pieces_nom_fichier_check');
  -- Un chemin : toujours sous « courrier/ », jamais « .. », jamais le nom reçu tel quel avec des barres obliques inverses.
  foreach v_cle in array array['courrier/../x.pdf', 'factures/1/x/2', '/courrier/1/x/2', 'courrier/1/..x/2', 'courrier\1\x', 'courrier/1/x y/2'] loop
    perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, 1, %L)',
      v_c, 'x.pdf', 'application/pdf', v_cle), 'MESSAGE:courrier_pieces_fichier_path_check');
  end loop;
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, brut_path) values (%L, %L, %L, now(), %L)', v_b, md5('b10') || md5('b10'), 'message_id',
    'courrier/1/../autre.eml'), 'MESSAGE:courrier_courriels_brut_path_check');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, brut_path) values (v_b, md5('b11') || md5('b11'), 'message_id', now(), 'courrier/1/' || md5('b11') || '.eml');
  -- Le type de la pièce d'un nom piégé n'est qu'une DONNÉE : le nom « ../x.pdf » est permis dans nom_fichier (il n'entre jamais dans le chemin).
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (v_c, 3, '../x.pdf', 'application/pdf', 1, 'courrier/1/' || md5('y') || '/3');
  perform pg_temp.egal((select nom_fichier from public.courrier_pieces where courriel_id = v_c and rang = 3), '../x.pdf', '2.19 : le nom « ../x.pdf » n''est qu''une donnée (le chemin ne le contient pas)');
  perform pg_temp.egal((select fichier_path from public.courrier_pieces where courriel_id = v_c and rang = 3) !~ '\.\.', true, '2.19 : le chemin de la pièce « ../x.pdf » ne contient jamais son nom');
end $$;

-- ------------------------------------------------------------------ 2.20 : corps à 2 000 caractères (D28)
do $$
declare v_b uuid := current_setting('t.boite_a1')::uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, corps_texte, corps_coupe) values (v_b, md5('corps-5000') || md5('c1'), 'message_id', now(), repeat('x', 2000), true);
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, corps_texte, corps_coupe) values (v_b, md5('corps-2000') || md5('c2'), 'message_id', now(), repeat('y', 2000), false);
  perform pg_temp.egal((select char_length(corps_texte) from public.courrier_courriels where cle_unicite = md5('corps-5000') || md5('c1')), 2000, '2.20 : un corps long est gardé à 2 000 caractères');
  perform pg_temp.egal((select corps_coupe from public.courrier_courriels where cle_unicite = md5('corps-5000') || md5('c1')), true, '2.20 : corps_coupe est vrai quand le corps d''origine était plus long');
  perform pg_temp.egal((select corps_coupe from public.courrier_courriels where cle_unicite = md5('corps-2000') || md5('c2')), false, '2.20 : un corps de 2 000 exactement n''est pas coupé');
  perform pg_temp.doit_echouer(format('insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, corps_texte) values (%L, %L, %L, now(), %L)', v_b, md5('c3') || md5('c3'), 'message_id', repeat('z', 2001)),
    'MESSAGE:courrier_courriels_corps_texte_check');
  -- Le journal automatique ne reçoit que les 2 000 caractères du corps (jamais plus : la table ne peut pas en garder davantage).
  perform pg_temp.egal((select max(char_length(j.apres ->> 'corps_texte'))::int from public.journal_modifications j where j.table_nom = 'courrier_courriels' and j.action = 'insert'), 2000,
    '2.20 : journal_modifications ne reçoit que les 2 000 premiers caractères du corps');
end $$;

-- ------------------------------------------------------------------ 2.21 : la colonne canal (D39)
do $$
declare v_c uuid; v_p uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  v_c := pg_temp.courriel('espace-a', current_setting('t.boite_a1')::uuid, md5('canal') || md5('canal-bis'), 'Canal (inventé)');
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (v_c, 1, 'c.pdf', 'application/pdf', 1, 'courrier/1/' || md5('canal') || '/1') returning id into v_p;
  perform pg_temp.egal((select canal from public.courrier_pieces where id = v_p), 'courriel', '2.21 : une insertion sans canal reçoit « courriel »');
  perform pg_temp.egal((select canal from public.v_courrier where piece_id = v_p), 'courriel', '2.21 : le canal est dans v_courrier (et donc dans l''export)');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, canal, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, %L, 1, %L)', v_c, 'mcp', 'c.pdf', 'application/pdf', 'courrier/1/x/2'),
    'MESSAGE:courrier_pieces_canal_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, canal, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, %L, 1, %L)', v_c, 'drive', 'c.pdf', 'application/pdf', 'courrier/1/x/2'),
    'MESSAGE:courrier_pieces_canal_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, canal, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, %L, %L, %L, 1, %L)', v_c, '', 'c.pdf', 'application/pdf', 'courrier/1/x/2'),
    'MESSAGE:courrier_pieces_canal_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_pieces (courriel_id, rang, canal, nom_fichier, type_mime, taille_octets, fichier_path) values (%L, 2, null, %L, %L, 1, %L)', v_c, 'c.pdf', 'application/pdf', 'courrier/1/x/2'),
    'MESSAGE:null value');
  perform pg_temp.egal((select m.categorie is not null from pg_temp.mode_champs() m where m.objet = 'courrier_pieces' and m.champ = 'canal' limit 1), true, '2.21 : la colonne canal a sa ligne de mode d''emploi');
end $$;

-- ------------------------------------------------------------------ 2.10 : courriels_recus (le reflet d'Achats) est inchangée : structure et données, avant et après le rejeu de 055
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
insert into public.courriels_recus (client, boite, workflow, email_message_id, expediteur, sujet, resultat)
values ('client-courrier', 'factures@exemple.test', 'lecture', '<courrier-pr2@exemple.test>', 'compta@exemple.test', 'Facture inventée (Courrier PR 2)', 'accepte');
reset role;
create or replace function pg_temp.photo_courriels_recus() returns text language sql as $$
  select (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' order by a.attnum)
            from pg_attribute a where a.attrelid = 'public.courriels_recus'::regclass and a.attnum > 0 and not a.attisdropped)
      || '#' || (select string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' order by k.conname) from pg_constraint k where k.conrelid = 'public.courriels_recus'::regclass)
      || '#' || (select string_agg(i.indexdef, ',' order by i.indexname) from pg_indexes i where i.schemaname = 'public' and i.tablename = 'courriels_recus')
      || '#' || (select count(*)::text from public.courriels_recus) || '#' || (select coalesce(md5(string_agg(t::text, '|' order by t.id)), '') from public.courriels_recus t)
$$;
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.photo_courriels_recus() as photo_avant \gset
select pg_temp.entrer(null, '');
\ir ../migrations/055_tables_courrier.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.photo_courriels_recus() = :'photo_avant' as courriels_recus_intacte \gset
\if :courriels_recus_intacte
\else
do $$ begin raise exception '2.10 : courriels_recus a changé (structure ou données) après le rejeu de 055'; end $$;
\endif
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courriels_recus where email_message_id = '<courrier-pr2@exemple.test>'), 1, '2.10 : la ligne de courriels_recus est intacte');
  perform pg_temp.egal(not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.confrelid where k.conrelid = 'public.courriels_recus'::regclass and c.relname like 'courrier\_%'), true,
    '2.10 : courriels_recus ne pointe vers aucune table Courrier (et aucune table Courrier vers elle : 2.6)');
end $$;
select pg_temp.entrer(null, '');

-- ------------------------------------------------------------------ B2 : rejouer 055 APRÈS 056/057 ne ramène pas en arrière les vues élargies
-- Simulation dans une transaction annulée : une table courrier_propositions (marque de 056) et une v_courrier élargie d'une colonne, puis le rejeu de 055.
begin;
select pg_temp.entrer(null, '');
create table if not exists public.courrier_propositions (id int);   -- 056 l'a déjà créée : « if not exists »
select format('create or replace view public.v_courrier with (security_invoker = true) as select x.*, ''056''::text as colonne_056 from (%s) x',
              rtrim(pg_get_viewdef('public.v_courrier'::regclass), ';')) as ddl_large \gset
:ddl_large;
select count(*) = 1 as large_avant from pg_attribute where attrelid = 'public.v_courrier'::regclass and attname = 'colonne_056' and not attisdropped \gset
\if :large_avant
\else
do $$ begin raise exception 'B2 : la vue élargie n''a pas été posée (le test ne prouverait rien)'; end $$;
\endif
\ir ../migrations/055_tables_courrier.sql
select count(*) = 1 as large_apres from pg_attribute where attrelid = 'public.v_courrier'::regclass and attname = 'colonne_056' and not attisdropped \gset
\if :large_apres
\else
do $$ begin raise exception 'B2 : le rejeu de 055 a ramené v_courrier en arrière (colonne élargie perdue)'; end $$;
\endif
rollback;
select pg_temp.entrer(null, '');
