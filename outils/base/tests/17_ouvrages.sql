-- 17 : les composants des ouvrages du futur Devis 0.2.0 (migration 015). Données INVENTÉES.
-- DB1 : droits et structure (porte écrit ; robot_reflets et indicateurs lisent seulement ; registre « source » ; « + » au mode d'emploi).
-- DB2 : une composition valide (quantités à 3 décimales, ordre, composant non classé permis).
-- DB3 : gardes des valeurs (quantité, ordre, pas lui-même, pas deux fois le même article actif).
-- DB4 : gardes des types, profondeur 1 (pas d'ouvrage ni de texte ni d'article désactivé comme composant ; 30 au plus ;
--       le type d'un composant ou d'un ouvrage qui a des composants ne change pas).
-- DB5 : isolement entre les espaces A et B.
-- DB6 : pas de suppression, journal, par_ou et cree_par remplis par la base.
\ir aides.inc

-- DB1 : les droits, après le 2e passage des migrations (tester.js les joue deux fois).
do $$
declare r text; d text; v text := '';
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'public.articles_vente_composants', d)
         is distinct from (d = 'SELECT' or (r = 'porte' and d in ('INSERT', 'UPDATE'))) then
        v := v || format(' %s/%s', r, d);
      end if;
    end loop;
    foreach d in array array['articles_vente_composants_coherents()', 'articles_vente_compose_coherent()'] loop
      if not has_function_privilege(r, ('public.' || d)::regprocedure, 'execute') then
        raise exception 'DB1 : % ne peut pas lancer %', r, d;
      end if;
    end loop;
  end loop;
  if v <> '' then raise exception 'DB1 : droits faux sur articles_vente_composants :%', v; end if;
  perform pg_temp.egal((select nature from public.registre_tables where nom_table = 'articles_vente_composants'), 'source', 'DB1 : registre');
  perform pg_temp.egal((select creer from public.mode_emploi_objets where objet = 'articles_vente_composants'), true, 'DB1 : mode d''emploi « + »');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname in ('ac_articles_vente_composants_coherents', 'ac_articles_vente_compose_coherent')),
                       2, 'DB1 : les deux déclencheurs');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'articles_vente_composants'
                          and column_name = 'rang'), 0, 'DB1 : pas de colonne rang (ordre à la place)');
end $$;

-- La voie de la porte (DB6 : par_ou est rempli d'après ce réglage, jamais d'après la requête).
select set_config('app.par_ou', 'ecran', false);

set role porte;
-- DB5 : espace B d'abord, sa propre composition.
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$
declare v_o uuid; v_c uuid;
begin
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage MARQB', 'u', 'compose') returning id into v_o;
  insert into public.articles_vente (libelle, unite, prix_achat, type) values ('Article MARQB', 'u', 5, 'type01') returning id into v_c;
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (v_o, v_c, 1);
end $$;
reset role;
-- Les identifiants de B, lus par le compte des tests (la porte de A ne les voit pas), pour essayer de les glisser dans A.
create temp table ids_b as
  select (select id from public.articles_vente where libelle = 'Ouvrage MARQB') as article_compose_id,
         (select id from public.articles_vente where libelle = 'Article MARQB') as composant_id,
         (select c.id from public.articles_vente_composants c join public.articles_vente a on a.id = c.article_compose_id where a.libelle = 'Ouvrage MARQB') as ligne_id;
grant select on ids_b to public;
do $$ begin
  if (select article_compose_id is null or composant_id is null or ligne_id is null from ids_b) then raise exception 'DB5 : la composition de B manque'; end if;
end $$;

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare
  v_o uuid; v_o2 uuid; v_f uuid; v_mo uuid; v_nc uuid; v_t uuid; v_inact uuid; v_l1 uuid; v_l2 uuid; v_l3 uuid; v_x uuid; v_n int; i int;
  v_ordre text;
begin
  -- DB2 : une composition valide.
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage cloison MARQA', 'm2', 'compose') returning id into v_o;
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage peinture MARQA', 'u', 'compose') returning id into v_o2;
  insert into public.articles_vente (libelle, unite, prix_achat, type) values ('Plaque de plâtre MARQA', 'u', 10, 'type01') returning id into v_f;
  insert into public.articles_vente (libelle, unite, prix_achat, type) values ('Pose MARQA', 'h', 40, 'type02') returning id into v_mo;
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Vis non classées MARQA', 'u', 1) returning id into v_nc;
  insert into public.articles_vente (libelle, type) values ('Conditions MARQA', 'texte') returning id into v_t;
  insert into public.articles_vente (libelle, unite, prix_achat, actif) values ('Ancien article MARQA', 'u', 1, false) returning id into v_inact;

  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (v_o, v_mo, 0.125, 2) returning id into v_l2;
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (v_o, v_f, 2.5, 1) returning id into v_l1;
  select string_agg(a.libelle || '=' || c.quantite::text, ' | ' order by c.ordre, c.cree_le) into v_ordre
    from public.articles_vente_composants c join public.articles_vente a on a.id = c.composant_id where c.article_compose_id = v_o and c.actif;
  perform pg_temp.egal(v_ordre, 'Plaque de plâtre MARQA=2.5 | Pose MARQA=0.125', 'DB2 : composition relue dans l''ordre');
  -- DB2 : un composant de type vide (non classé, avec unité) est accepté.
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (v_o, v_nc, 12, 3) returning id into v_l3;

  -- DB3 : les gardes des valeurs.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 0)', v_o2, v_f),
                               'MESSAGE:articles_vente_composants_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, -1)', v_o2, v_f),
                               'MESSAGE:articles_vente_composants_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1.2345)', v_o2, v_f),
                               'MESSAGE:articles_vente_composants_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1000001)', v_o2, v_f),
                               'MESSAGE:articles_vente_composants_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (%L, %L, 1, 0)', v_o2, v_f),
                               'MESSAGE:articles_vente_composants_ordre_check');
  -- DB3 : l'ouvrage composant de lui-même. Ligne active : le déclencheur passe avant la contrainte (un ouvrage n'est jamais composant).
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_o),
                               'composant_compose');
  -- Ligne retirée (le déclencheur ne la regarde pas) : la contrainte, ceinture en plus.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, actif) values (%L, %L, 1, false)', v_o, v_o),
                               'MESSAGE:articles_vente_composants_pas_lui_meme');
  -- DB3 : pas deux fois le même article actif ; une fois la 1re ligne retirée, il se rajoute ; réactiver l'ancienne est alors refusé.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_f),
                               'MESSAGE:articles_vente_composants_unique');
  update public.articles_vente_composants set actif = false where id = v_l1;
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (v_o, v_f, 3, 1);
  perform pg_temp.doit_echouer(format('update public.articles_vente_composants set actif = true where id = %L', v_l1), 'MESSAGE:articles_vente_composants_unique');

  -- DB4 : les gardes des types.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_o2), 'composant_compose');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_t), 'composant_texte');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_inact), 'composant_inactif');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_f, v_mo), 'compose_pas_compose');
  -- DB4 : un article composant actif ne devient ni un ouvrage ni une ligne de texte.
  perform pg_temp.doit_echouer(format('update public.articles_vente set type = ''compose'', prix_achat = null where id = %L', v_mo), 'article_est_composant');
  perform pg_temp.doit_echouer(format('update public.articles_vente set type = ''texte'' where id = %L', v_mo), 'composant_texte');
  -- DB4 : un ouvrage qui a des composants actifs ne change pas de type.
  perform pg_temp.doit_echouer(format('update public.articles_vente set type = ''type01'', prix_achat = 3 where id = %L', v_o), 'compose_garde_composants');
  -- DB4 : désactiver un article composant reste permis (0.1.0 : « composant désactivé, compté 0 € »).
  update public.articles_vente set actif = false where id = v_nc;
  perform pg_temp.egal((select actif from public.articles_vente where id = v_nc), false, 'DB4 : composant désactivé');

  -- DB4 : 30 composants actifs au plus (3 déjà : Pose, Vis, Plaque), le 31e refusé ; réactiver une ligne retirée au-delà de 30, refusé aussi.
  for i in 4..30 loop
    insert into public.articles_vente (libelle, unite, prix_achat) values ('Composant ' || i || ' MARQA', 'u', 1) returning id into v_x;
    insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values (v_o, v_x, 1, i);
  end loop;
  perform pg_temp.egal((select count(*)::int from public.articles_vente_composants where article_compose_id = v_o and actif), 30, 'DB4 : 30 composants actifs');
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Composant 31 MARQA', 'u', 1) returning id into v_x;
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)', v_o, v_x),
                               'compose_trente_composants');
  -- Une ligne retirée qui reviendrait (autre article que celui de la ligne active, pour que ce soit bien le plafond qui refuse).
  update public.articles_vente_composants set actif = false where id = v_l2;
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (v_o, v_x, 1);
  perform pg_temp.doit_echouer(format('update public.articles_vente_composants set actif = true where id = %L', v_l2), 'compose_trente_composants');

  -- DB4 : une fois ses composants retirés, l'ouvrage change de type (fourniture avec un prix d'achat : permis).
  update public.articles_vente_composants set actif = false where article_compose_id = v_o;
  update public.articles_vente set type = 'type01', prix_achat = 3 where id = v_o;
  perform pg_temp.egal((select type from public.articles_vente where id = v_o), 'type01', 'DB4 : type changé après retrait des composants');
  -- … et un article qui n'est plus composant actif peut devenir un ouvrage.
  update public.articles_vente set type = 'compose', prix_achat = null where id = v_mo;

  -- DB5 : isolement. Rien de B n'est visible depuis A.
  select count(*) into v_n from public.articles_vente_composants t where t::text ~ (select ligne_id::text from ids_b);
  perform pg_temp.egal(v_n, 0, 'DB5 : ligne de B vue depuis A');
  select count(*) into v_n from public.articles_vente t where t::text ~ 'MARQB';
  perform pg_temp.egal(v_n, 0, 'DB5 : article de B vu depuis A');
  select count(*) into v_n from public.articles_vente_composants c where c.article_compose_id = (select article_compose_id from ids_b) or c.composant_id = (select composant_id from ids_b);
  perform pg_temp.egal(v_n, 0, 'DB5 : composition de B vue depuis A');
  -- Un article de B comme composant d'un ouvrage de A, ou un ouvrage de B comme ouvrage : refusés par la clé (même espace).
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)',
                                      v_o2, (select composant_id from ids_b)), 'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (%L, %L, 1)',
                                      (select article_compose_id from ids_b), v_f), 'MESSAGE:violates foreign key constraint');
  -- Modifier la ligne de B depuis A : 0 ligne.
  update public.articles_vente_composants set quantite = 99 where id = (select ligne_id from ids_b);
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0, 'DB5 : ligne de B modifiée depuis A');
  -- L'espace d'une ligne est figé.
  perform pg_temp.doit_echouer(format('update public.articles_vente_composants set espace_id = ''espace-b'' where id = %L', v_l3), 'espace_fige');
  -- Le plafond de 30 compte les lignes actives d'un ouvrage, dans l'espace (celles de B ne se voient pas, ne comptent pas).
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (v_o2, v_f, 1);

  -- DB6 : pas de suppression (sous la porte, ce sont les droits qui refusent).
  perform pg_temp.doit_echouer(format('delete from public.articles_vente_composants where id = %L', v_l3), 'MESSAGE:permission denied');
  -- DB6 : le journal garde l'ajout et la modification ; par_ou et cree_par sont remplis par la base (jamais d'après la requête).
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_vente_composants' and enregistrement_id = v_l1) >= 2, true,
                       'DB6 : journal des composants');
  update public.articles_vente_composants set ordre = 5, par_ou = 'mcp' where id = v_l3;
  perform pg_temp.egal((select par_ou from public.articles_vente_composants where id = v_l3), 'ecran', 'DB6 : par_ou rempli par la base');
  perform pg_temp.egal((select cree_par from public.articles_vente_composants where id = v_l1), 'alice@exemple.test', 'DB6 : cree_par');
end $$;
reset role;

-- DB5 : la ligne de B n'a pas bougé (lue dans l'espace B : sans superutilisateur, la sécurité par ligne vaut aussi pour le compte des tests).
do $$ begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select quantite from public.articles_vente_composants where id = (select ligne_id from ids_b)), 1::numeric, 'DB5 : ligne de B intacte');
end $$;

-- DB6 : même le compte d'administration ne supprime pas (déclencheur du socle), comme dans 04.
do $$ begin
  perform pg_temp.entrer('espace-a', 'admin@exemple.test');
  perform pg_temp.doit_echouer('delete from public.articles_vente_composants', 'suppression_interdite');
  perform pg_temp.doit_echouer('truncate public.articles_vente_composants', 'suppression_interdite');
end $$;

-- DB1 : le Pilotage (indicateurs) lit, mais n'écrit pas.
set role indicateurs;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.articles_vente_composants) > 0, true, 'DB1 : indicateurs lit les composants');
  perform pg_temp.doit_echouer('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (gen_random_uuid(), gen_random_uuid(), 1)',
                               'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.articles_vente_composants set quantite = 2', 'MESSAGE:permission denied');
end $$;
reset role;

-- DB1 : n8n (robot_reflets) lit, mais n'écrit pas.
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.articles_vente_composants) > 0, true, 'DB1 : le robot lit les composants');
  perform pg_temp.doit_echouer('insert into public.articles_vente_composants (article_compose_id, composant_id, quantite) values (gen_random_uuid(), gen_random_uuid(), 1)',
                               'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.articles_vente_composants set quantite = 2', 'MESSAGE:permission denied');
end $$;
reset role;
