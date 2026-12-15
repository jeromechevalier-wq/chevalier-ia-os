-- 78 : plusieurs contacts par fournisseur (migration 078, brief N1 de la fiche fournisseur). Données INVENTÉES seulement (espaces espace-a / espace-b, @exemple.test).
-- Un critère du brief = un bloc dont le message commence par son numéro (N1-01 à N1-13 et N1-17 ; N1-14 à N1-16 et N1-18 sont dans les tests du serveur).
\ir aides.inc

-- ------------------------------------------------------------------ N1-01 : droits après le rejeu (tester.js joue toutes les migrations deux fois, 007 comprise)
do $$
declare v_f text; v_r text;
begin
  foreach v_f in array array['public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'public.modifier_contact_fournisseur(uuid, jsonb, text, uuid)',
                             'public.retirer_contact_fournisseur(uuid, text, uuid)', 'public.remettre_contact_fournisseur(uuid, text, uuid)'] loop
    foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), v_r = 'porte', 'N1-01 ' || v_f || ' : droit de ' || v_r || ' après le rejeu');
    end loop;
  end loop;
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(v_r, 'public.v_contacts_fournisseur', 'select'), v_r = 'porte', 'N1-01 la vue : lecture par ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'select'), v_r = 'porte', 'N1-01 la table : lecture par ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'delete'), false, 'N1-01 la table : jamais d''effacement par ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'insert'), v_r = 'porte', 'N1-01 la table : écriture (insert) par ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'update'), v_r = 'porte', 'N1-01 la table : écriture (update) par ' || v_r);
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.contacts_fournisseur', 'insert'), true, 'N1-01 porte écrit la table (par les fonctions)');
end $$;

-- Le nombre de contacts des deux espaces, compté par le compte propriétaire (la sécurité par ligne forcée vaut aussi pour lui : un espace à la fois).
create or replace function pg_temp.total78() returns integer language plpgsql as $$
declare v_n integer := 0; v_e text; v_x integer;
begin
  foreach v_e in array array['espace-a', 'espace-b'] loop
    perform set_config('app.espace_id', v_e, true);
    select count(*)::int into v_x from public.contacts_fournisseur where espace_id = v_e;
    v_n := v_n + v_x;
  end loop;
  perform set_config('app.espace_id', '', true);
  return v_n;
end $$;

-- Les fournisseurs : par les chemins normaux (porte, écran).
create temporary table t78 (cle text primary key, id uuid) on commit preserve rows;
grant all on t78 to public;
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7800001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7800002');
grant select on ids_a, ids_b to public;

select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_c1 uuid; v_c2 uuid; v_c3 uuid; v_n int;
begin
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur where fournisseur_id = v_four), 0, 'cas vide : un fournisseur sans contact, la vue est vide');
  -- N1-02 : le premier contact est principal d'office.
  v_c1 := public.ajouter_contact_fournisseur(v_four, '  Contact   Un ', '06 00 00 00 01', 'un@exemple.test', false, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c1), true, 'N1-02 le premier contact est principal sans qu''on le demande');
  perform pg_temp.egal((select nom from public.contacts_fournisseur where id = v_c1), 'Contact Un', 'N1-02 le nom est rangé (espaces)');
  -- N1-03 : un nouveau contact « principal » retire le principal de l'ancien.
  v_c2 := public.ajouter_contact_fournisseur(v_four, 'Contact Deux', null, 'deux@exemple.test', false, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c2), false, 'N1-03 un second contact n''est pas principal');
  v_c3 := public.ajouter_contact_fournisseur(v_four, null, '+33 (0)4 00 00 00 03', null, true, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four and principal and actif), 1, 'N1-03 exactement un principal actif');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c3), true, 'N1-03 le nouveau est principal');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c1), false, 'N1-03 l''ancien ne l''est plus');
  -- N1-10 : la vue montre le principal en premier.
  perform pg_temp.egal((select id from public.v_contacts_fournisseur where fournisseur_id = v_four limit 1), v_c3, 'N1-10 la vue montre le principal en premier');
  perform pg_temp.egal((select string_agg(coalesce(nom, '-'), ',') from public.v_contacts_fournisseur where fournisseur_id = v_four), '-,Contact Deux,Contact Un',
                       'N1-10 puis le nom');
  -- modifier : rendre principal (l'autre perd sa place), changer un champ, rien de changé = rien d'écrit.
  perform public.modifier_contact_fournisseur(v_c1, '{"principal": true}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four and principal and actif), 1, 'N1-03 rendre principal : toujours un seul');
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c1), true, 'N1-03 rendre principal : le bon');
  perform public.modifier_contact_fournisseur(v_c2, '{"nom": "Contact Deux bis", "email": null, "telephone": "04.00.00.00.02"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select coalesce(email, '-') || '|' || telephone from public.contacts_fournisseur where id = v_c2), '-|04.00.00.00.02', 'modifier : e-mail effacé, téléphone écrit');
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_contact_fournisseur(v_c2, '{"nom": "Contact Deux bis"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'modifier : rien de changé = rien d''écrit');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c1, '{"principal": false}', 'alice-marqa@exemple.test'), 'principal_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c1, '{"fonction": "x"}', 'alice-marqa@exemple.test'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c1, '{"nom": 12}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', gen_random_uuid(), '{"nom": "x"}', 'alice-marqa@exemple.test'), 'contact_introuvable');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c2, '{"nom": null, "telephone": null}', 'alice-marqa@exemple.test'), 'contact_vide');
  -- N1-04 et N1-05 : vide, e-mail et téléphone invalides.
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, %L, %L, false, %L)', v_four, '  ', '', null, 'alice-marqa@exemple.test'), 'contact_vide');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, null, null, %L, false, %L)', v_four, 'pas-une-adresse', 'alice-marqa@exemple.test'), 'email_invalide');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, null, %L, null, false, %L)', v_four, '06 AB 00', 'alice-marqa@exemple.test'), 'telephone_invalide');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', v_four, repeat('x', 201), 'alice-marqa@exemple.test'), 'texte_trop_long');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', gen_random_uuid(), 'X', 'alice-marqa@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', v_four, 'X', ' '), 'qui_obligatoire');
  -- N1-07 : même e-mail (sans la casse) ou mêmes chiffres de téléphone chez le même fournisseur.
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, null, null, %L, false, %L)', v_four, 'UN@Exemple.test', 'alice-marqa@exemple.test'), 'contact_en_double');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, null, %L, null, false, %L)', v_four, '0600000001', 'alice-marqa@exemple.test'), 'contact_en_double');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c2, '{"email": "un@exemple.test"}', 'alice-marqa@exemple.test'), 'contact_en_double');
  insert into t78 values ('four', v_four), ('c1', v_c1), ('c2', v_c2), ('c3', v_c3);
end $$;

-- N1-06 : le 11e contact actif est refusé.
do $$
declare v_four uuid := (select id from t78 where cle = 'four'); i int;
begin
  for i in 4..10 loop
    perform public.ajouter_contact_fournisseur(v_four, 'Contact ' || i, null, 'c' || i || '@exemple.test', false, 'alice-marqa@exemple.test');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four and actif), 10, 'N1-06 dix contacts actifs passent');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', v_four, 'Onzième', 'alice-marqa@exemple.test'), 'trop_de_contacts');
end $$;

-- N1-08 et N1-09 : retirer le principal, puis le remettre.
do $$
declare v_four uuid := (select id from t78 where cle = 'four'); v_c1 uuid := (select id from t78 where cle = 'c1'); v_c2 uuid := (select id from t78 where cle = 'c2');
  v_c3 uuid := (select id from t78 where cle = 'c3'); v_plus_ancien uuid;
begin
  perform public.retirer_contact_fournisseur(v_c1, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select actif from public.contacts_fournisseur where id = v_c1), false, 'N1-08 retirer passe actif à faux');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where id = v_c1), 1, 'N1-08 la ligne existe encore');
  select id into v_plus_ancien from public.contacts_fournisseur where fournisseur_id = v_four and actif order by cree_le, id limit 1;
  perform pg_temp.egal((select id from public.contacts_fournisseur where fournisseur_id = v_four and principal and actif), v_plus_ancien, 'N1-08 le plus ancien contact restant devient principal');
  -- (Pas de « c'est c2 » : le test tourne en une transaction, tous les contacts ont la même date de création ; l'ordre se départage alors par id, comme dans la fonction.)
  perform pg_temp.egal((select principal from public.contacts_fournisseur where id = v_c1), false, 'N1-08 le contact retiré n''est plus principal');
  perform pg_temp.egal(v_c2 is not null, true, 'N1-08 c2 existe');
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur where id = v_c1), 0, 'N1-08 la vue ne montre plus le contact retiré');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c1, '{"nom": "x"}', 'alice-marqa@exemple.test'), 'contact_retire');
  perform public.retirer_contact_fournisseur(v_c1, 'alice-marqa@exemple.test');   -- rejouable
  -- Remettre : redevient visible, non principal (il n'est pas seul).
  perform public.remettre_contact_fournisseur(v_c1, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select principal from public.v_contacts_fournisseur where id = v_c1), false, 'N1-09 remis, visible dans la vue, pas principal');
  -- Remettre refusé : un contact semblable ajouté entre-temps.
  perform public.retirer_contact_fournisseur(v_c3, 'alice-marqa@exemple.test');
  perform public.ajouter_contact_fournisseur(v_four, 'Remplaçant', (select telephone from public.contacts_fournisseur where id = v_c3), null, false, 'alice-marqa@exemple.test');
  -- Le fournisseur a de nouveau 10 contacts actifs : on en retire un, pour que le refus attendu soit bien le doublon (et pas la limite de 10).
  perform pg_temp.doit_echouer(format('select public.remettre_contact_fournisseur(%L, %L)', v_c3, 'alice-marqa@exemple.test'), 'trop_de_contacts');
  perform public.retirer_contact_fournisseur((select id from public.contacts_fournisseur where fournisseur_id = v_four and actif and nom = 'Contact 10'), 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.remettre_contact_fournisseur(%L, %L)', v_c3, 'alice-marqa@exemple.test'), 'contact_en_double');
end $$;

-- Remettre seul : il redevient principal. Un fournisseur à un seul contact.
do $$
declare v_four uuid; v_c uuid;
begin
  select f.fournisseur_id into v_four from public.creer_fournisseur(pg_temp.siren('7800009'), 'Fournisseur Seul', null, null, null, false, 'alice-marqa@exemple.test') f;
  v_c := public.ajouter_contact_fournisseur(v_four, 'Seul', null, null, false, 'alice-marqa@exemple.test');
  perform public.retirer_contact_fournisseur(v_c, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four and principal), 0, 'N1-08 le seul contact retiré : plus de principal');
  perform public.remettre_contact_fournisseur(v_c, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select principal from public.v_contacts_fournisseur where id = v_c), true, 'N1-09 remis alors qu''il est seul : principal');
end $$;

-- N1-12 : chaque écriture laisse une trace avec par_ou (écran, puis assistant).
do $$
declare v_c1 uuid := (select id from t78 where cle = 'c1'); v_four uuid := (select id from t78 where cle = 'four'); v_c uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c1
                         and action in ('creation', 'desactivation') and par_ou = 'ecran' and qui = 'alice-marqa@exemple.test'), 2,
                       'N1-12 création et retrait au journal métier, par l''écran (le 2e « retirer » n''écrit rien)');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c1
                         and action = 'modification' and apres ->> 'raison' = 'contact remis' and par_ou = 'ecran'), 1, 'N1-12 « remettre » au journal métier, par l''écran');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c1
                         and action in ('insert', 'update') and par_ou = 'ecran'), (select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c1 and action in ('insert', 'update')),
                       'N1-12 chaque écriture de la ligne a sa trace automatique, par l''écran');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform public.retirer_contact_fournisseur((select id from public.contacts_fournisseur where fournisseur_id = v_four and nom = 'Contact 4'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and action = 'desactivation' and par_ou = 'assistant:claude'), 1,
                       'N1-12 un geste de l''assistant : par_ou assistant:claude');
  perform set_config('app.par_ou', 'ecran', false);
end $$;

-- N1-11 : un autre espace ne voit ni ne touche rien ; une écriture directe (hors fonctions) est refusée.
do $$
declare v_c1 uuid := (select id from t78 where cle = 'c1'); v_four uuid := (select id from t78 where cle = 'four');
begin
  perform pg_temp.doit_echouer(format('insert into public.contacts_fournisseur (fournisseur_id, nom) values (%L, %L)', v_four, 'Direct'), 'contact_par_bouton');
  perform pg_temp.doit_echouer(format('update public.contacts_fournisseur set nom = %L where id = %L', 'Direct', v_c1), 'contact_par_bouton');
  perform pg_temp.doit_echouer(format('delete from public.contacts_fournisseur where id = %L', v_c1), null);
  perform pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contacts_fournisseur), 0, 'N1-11 espace-b ne lit aucun contact de espace-a (vue)');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur), 0, 'N1-11 espace-b ne lit aucun contact de espace-a (table)');
  perform pg_temp.doit_echouer(format('select public.modifier_contact_fournisseur(%L, %L, %L)', v_c1, '{"nom": "x"}', 'bob-marqb@exemple.test'), 'contact_introuvable');
  perform pg_temp.doit_echouer(format('select public.retirer_contact_fournisseur(%L, %L)', v_c1, 'bob-marqb@exemple.test'), 'contact_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', v_four, 'X', 'bob-marqb@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
end $$;
reset role;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$ begin
  perform pg_temp.doit_echouer('select count(*) from public.contacts_fournisseur', null);
  perform pg_temp.doit_echouer('select count(*) from public.v_contacts_fournisseur', null);
  perform pg_temp.doit_echouer(format('select public.ajouter_contact_fournisseur(%L, %L, null, null, false, %L)', (select id from t78 where cle = 'four'), 'X', 'n8n'), null);
end $$;
reset role;

-- N1-17 : un fournisseur créé APRÈS la migration avec un e-mail a tout de suite son contact principal ; changer l'e-mail d'un fournisseur qui a un contact ne crée rien.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid; v_n int; v_c uuid;
begin
  select f.fournisseur_id into v_four from public.creer_fournisseur(pg_temp.siren('7800010'), 'Fournisseur Courriel', null, 'ventes@exemple.test', null, false, 'alice-marqa@exemple.test') f;
  perform pg_temp.egal((select v.email || '|' || v.principal::text || '|' || c.cree_par || '|' || c.par_ou from public.v_contacts_fournisseur v join public.contacts_fournisseur c on c.id = v.id
                         where v.fournisseur_id = v_four), 'ventes@exemple.test|true|alice-marqa@exemple.test|ecran', 'N1-17 « + Fournisseur » avec un e-mail : un contact principal tout de suite');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and action = 'creation' and qui = 'alice-marqa@exemple.test'
                         and apres ->> 'fournisseur_id' = v_four::text), 1, 'N1-17 journalisé avec la personne');
  v_n := (select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four);
  perform public.modifier_fournisseur(v_four, '{"email": "autre@exemple.test"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four), v_n, 'N1-17 changer l''e-mail quand il y a un contact ne crée rien');
  -- Sans contact actif (le seul est retiré) : un e-mail saisi sur la fiche devient le contact principal.
  select id into v_c from public.contacts_fournisseur where fournisseur_id = v_four;
  perform public.retirer_contact_fournisseur(v_c, 'alice-marqa@exemple.test');
  perform public.modifier_fournisseur(v_four, '{"email": "nouveau@exemple.test"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select email from public.v_contacts_fournisseur where fournisseur_id = v_four and principal), 'nouveau@exemple.test', 'N1-17 e-mail saisi sans contact actif : contact principal');
  -- Un e-mail vidé ne crée rien.
  perform public.modifier_fournisseur(v_four, '{"email": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four), 2, 'N1-17 e-mail vidé : rien de créé');
  -- Le fournisseur de peupler (sans e-mail) n'a pas de contact.
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = (select fournisseur_id from ids_b)), 0, 'N1-17 sans e-mail : aucun contact');
end $$;
-- Relecture Fable I1 : l'e-mail du fournisseur CHANGE et un contact actif porte l'ancien (sans la casse) : ce contact prend le nouveau (journalisé) ;
-- si un contact actif porte déjà le nouveau, rien ne change ; un e-mail vidé ne touche à rien. M6 : l'espace fine insécable (U+202F) est acceptée dans un téléphone.
do $$
declare v_four uuid; v_c uuid; v_autre uuid; v_n int;
begin
  select f.fournisseur_id into v_four from public.creer_fournisseur(pg_temp.siren('7800014'), 'Fournisseur Suivi', null, 'achats@exemple.test', null, false, 'alice-marqa@exemple.test') f;
  v_c := (select id from public.contacts_fournisseur where fournisseur_id = v_four and actif);
  v_autre := public.ajouter_contact_fournisseur(v_four, 'Autre', '04' || chr(8239) || '00' || chr(8239) || '00 00 14', null, false, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select telephone from public.contacts_fournisseur where id = v_autre), '04 00 00 00 14', 'M6 espace fine insécable acceptée et rangée en espace simple');
  perform public.modifier_fournisseur(v_four, '{"email": "Commandes@exemple.test"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select email from public.contacts_fournisseur where id = v_c), 'Commandes@exemple.test', 'I1 le contact qui portait l''ancien e-mail prend le nouveau');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = v_four), 2, 'I1 aucun contact créé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = v_c and action = 'modification'
                         and qui = 'alice-marqa@exemple.test' and avant ->> 'email' = 'achats@exemple.test' and apres ->> 'email' = 'Commandes@exemple.test'), 1, 'I1 journalisé (avant, après, la personne)');
  -- Changement de casse seulement : le contact ne bouge pas (même e-mail).
  perform public.modifier_fournisseur(v_four, '{"email": "commandes@exemple.test"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select email from public.contacts_fournisseur where id = v_c), 'Commandes@exemple.test', 'I1 même e-mail à la casse près : rien ne change');
  -- Un autre contact actif porte déjà le nouvel e-mail : rien ne change.
  perform public.modifier_contact_fournisseur(v_autre, '{"email": "compta@exemple.test"}', 'alice-marqa@exemple.test');
  perform public.modifier_fournisseur(v_four, '{"email": "COMPTA@exemple.test"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select email from public.contacts_fournisseur where id = v_c), 'Commandes@exemple.test', 'I1 nouvel e-mail déjà porté par un autre contact : rien ne change');
  -- E-mail vidé : rien.
  v_n := (select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id in (v_c, v_autre));
  perform public.modifier_fournisseur(v_four, '{"email": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select string_agg(coalesce(email, '-'), ',' order by lower(email)) from public.contacts_fournisseur where fournisseur_id = v_four and actif),
                       'Commandes@exemple.test,compta@exemple.test', 'I1 e-mail vidé : les contacts ne bougent pas');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id in (v_c, v_autre)), v_n, 'I1 e-mail vidé : rien au journal');
end $$;
reset role;

-- N1-13 : la reprise. Des fournisseurs avec un e-mail ET sans contact (le déclencheur coupé : comme avant la migration), dans les DEUX espaces, puis la migration rejouée.
alter table public.fournisseurs disable trigger zc_fournisseurs_contact_email;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  insert into t78 select 'reprise_a', f.fournisseur_id from public.creer_fournisseur(pg_temp.siren('7800011'), 'Ancien A', null, 'ancien-a@exemple.test', null, false, 'alice-marqa@exemple.test') f;
  -- Un fournisseur qui a déjà un contact (retiré) : la reprise ne lui en ajoute pas.
  insert into t78 select 'deja_a', f.fournisseur_id from public.creer_fournisseur(pg_temp.siren('7800012'), 'Déjà A', null, 'deja-a@exemple.test', null, false, 'alice-marqa@exemple.test') f;
  perform public.retirer_contact_fournisseur(public.ajouter_contact_fournisseur((select id from t78 where cle = 'deja_a'), 'Retiré', null, null, false, 'alice-marqa@exemple.test'),
                                             'alice-marqa@exemple.test');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  insert into t78 select 'reprise_b', f.fournisseur_id from public.creer_fournisseur(pg_temp.siren('7800013'), 'Ancien B', null, 'ancien-b@exemple.test', null, false, 'bob-marqb@exemple.test') f;
end $$;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = (select id from t78 where cle = 'reprise_b')), 0, 'N1-13 avant la reprise : aucun contact');
end $$;
reset role;
select pg_temp.entrer(null, null);
\ir ../migrations/078_contacts_fournisseur.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(current_setting('app.utilisateur'), '', 'N1-13 app.utilisateur remis à vide après la migration');
  perform pg_temp.egal(coalesce(current_setting('app.espace_id', true), ''), '', 'N1-13 aucun espace laissé posé');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select email || '|' || principal::text || '|' || cree_par || '|' || coalesce(nom, '-') from public.contacts_fournisseur
                         where fournisseur_id = (select id from t78 where cle = 'reprise_a')), 'ancien-a@exemple.test|true|migration|-', 'N1-13 reprise dans espace-a : un contact principal');
  perform pg_temp.egal((select count(*)::int from public.contacts_fournisseur where fournisseur_id = (select id from t78 where cle = 'deja_a')), 1,
                       'N1-13 un fournisseur qui avait déjà un contact (même retiré) n''en reçoit pas');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select email || '|' || principal::text from public.v_contacts_fournisseur where fournisseur_id = (select id from t78 where cle = 'reprise_b')),
                       'ancien-b@exemple.test|true', 'N1-13 reprise dans espace-b aussi');
end $$;
reset role;
create temporary table t78_avant as select pg_temp.total78() as n;
select pg_temp.entrer(null, null);
\ir ../migrations/078_contacts_fournisseur.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal((select n from t78_avant) > 0, true, 'N1-13 le compte voit bien des contacts');
  perform pg_temp.egal(pg_temp.total78(), (select n from t78_avant), 'N1-13 rejeu : aucun contact en double');
end $$;

-- N1-01 (suite) : la migration se rejoue ici une 3e fois, les droits restent ceux de la porte seule.
do $$
declare v_r text;
begin
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(v_r, 'public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'execute'), false, 'N1-01 rejeu : ' || v_r);
    perform pg_temp.egal(has_table_privilege(v_r, 'public.contacts_fournisseur', 'insert') or has_table_privilege(v_r, 'public.contacts_fournisseur', 'update'), false,
                         'N1-01 rejeu : ni insert ni update pour ' || v_r);
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'execute'), true, 'N1-01 rejeu : porte');
end $$;

-- Retour arrière (scripts/078-revenir.sql) puis réinstallation : la table et ses lignes restent ; le déclencheur, la vue et les droits reviennent.
create temporary table t78_lignes as select pg_temp.total78() as n;
\ir ../scripts/078-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_contacts_fournisseur') is null, true, 'retour arrière : la vue est retirée');
  perform pg_temp.egal(exists (select 1 from pg_trigger where tgname = 'zc_fournisseurs_contact_email'), false, 'retour arrière : le déclencheur des fournisseurs est retiré');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'execute'), false, 'retour arrière : porte ne lance plus les fonctions');
  perform pg_temp.egal(pg_temp.total78(), (select n from t78_lignes), 'retour arrière : les lignes restent');
end $$;
select pg_temp.entrer(null, null);
\ir ../migrations/078_contacts_fournisseur.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_contacts_fournisseur') is not null, true, 'réinstallation : la vue revient');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ajouter_contact_fournisseur(uuid, text, text, text, boolean, text, uuid)', 'execute'), true, 'réinstallation : porte');
  perform pg_temp.egal(pg_temp.total78(), (select n from t78_lignes), 'réinstallation : aucun contact en double');
end $$;
