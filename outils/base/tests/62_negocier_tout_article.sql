-- 62 : « À NÉGOCIER » SUR TOUT ARTICLE (migration 060, décision ferme de Jérôme du 06/12/2026). Données INVENTÉES (espace espace-a, e-mails @exemple.test, sans prénom).
-- Montants à partir de 100 €. Tout ce test prouve le point 1 du brief (la base) ; chaque message d'erreur commence par « 1.N » (N = le sous-point ci-dessous) :
--   1 : « À négocier » est acceptée sur un article dont le prix BAISSE, sur un article au prix STABLE, sur un article en HAUSSE, et sur un article acheté une seule fois ;
--   2 : « Acceptée » reste refusée (pas_en_hausse) sur un article qui n'est pas en hausse ; « changer_fournisseur » aussi ;
--   3 : un article sans aucun achat sur la période : refus clair aucun_achat (rien n'est écrit) ; un article inconnu : article_introuvable ;
--   4 : le garde « prix vu » reste (prix_change : prix ou date différents, tolérance 0,0001) ;
--   5 : l'article « à négocier » sans hausse n'est JAMAIS « à traiter », apparaît dans v_negociations (état à négocier) et le double clic rend la même décision ;
--   6 : l'article sans hausse ni groupe a un « en jeu » vide : la colonne est nulle, jamais une valeur inventée ;
--   7 : 060 rejouée = identique ; 060-revenir remet le texte de 052 (pas_en_hausse de nouveau, aucune ligne effacée) ; 060 rejouée : tout revient.
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p53 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p53 to public;

-- L'état de départ (060 installée), pour le point 7 (rejeu et retour arrière).
create or replace function pg_temp.fonction_dec() returns text language sql as $$
  select md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'decider_hausse'
$$;
create temp table def_depart as select pg_temp.fonction_dec() as f;
grant select on def_depart to public;
-- ------------------------------------------------------------------ Les aides (recopiées du test 49, avec le type de document et les factures « à valider »)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture')
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- relire(facture, lignes) : le robot relit les lignes d'une facture « à valider » (les anciennes sont archivées, les nouvelles ont de NOUVEAUX identifiants).
create or replace function pg_temp.relire(p_facture uuid, p_lignes jsonb) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(p_facture, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'palette',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p53 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p53 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- attente(espace, fournisseur, numéro, date, lignes, type, sans SIREN) : une facture « à valider » ; son identifiant est gardé sous « espace/numéro ».
create or replace function pg_temp.attente(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture', p_sans_siren boolean default false)
returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p53 where nom = p_espace || '/NOM_' || p_cle),
                       case when p_sans_siren then null else (select txt from p53 where nom = p_espace || '/FO_' || p_cle) end, p_num, p_date, p_lignes, p_type);
  insert into p53 values (p_espace || '/' || p_num, f, null);
  return f;
end $$;
-- accepter(espace, fournisseur, facture) : l'acceptation de la facture (agence et chantier), comme l'écran.
create or replace function pg_temp.accepter(p_espace text, p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(p_espace || '/AG_' || p_cle), chantier_id = pg_temp.id(p_espace || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_espace, p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_espace, p_cle, f);
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p53 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p53 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- deux(espace, fournisseur, référence, désignation, q1, montant1, jours1, q2, montant2, jours2) : deux achats acceptés d'un article (le 2e est le dernier prix).
create or replace function pg_temp.deux(p_e text, p_cle text, p_ref text, p_des text, q1 numeric, m1 numeric, j1 int, q2 numeric, m2 numeric, j2 int)
returns void language plpgsql as $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-1', v_j - j1, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q1, m1)));
  if q2 is not null then perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-2', v_j - j2, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q2, m2))); end if;
  perform pg_temp.art(p_e, p_cle, p_ref);
end $$;
-- decider(espace/référence, décision) : decider_hausse avec le prix vu dans v_hausses_etat (comme l'écran) ; rend l'identifiant de la décision.
create or replace function pg_temp.decider(p text, p_decision text) returns uuid language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p);
  return public.decider_hausse(pg_temp.id(p), p_decision, v_d, v_p, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.dec(p text) returns uuid language sql as $$
  select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id(p) and d.archive_le is null
$$;
create or replace function pg_temp.a_traiter(p text) returns boolean language sql as $$
  select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p)
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte), période de 12 mois
-- Prix : 100 € au premier achat. Dernier achat : BAIS = 90 € (baisse), STAB = 100 € (stable), HAUS = 110 € (hausse), UNIQ = un seul achat à 100 €.
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test';
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7620011');
  perform pg_temp.deux(e, 'A', 'ART-BAIS', 'Ciment en baisse', 10, 1000, 100, 10, 900, 20);
  perform pg_temp.deux(e, 'A', 'ART-STAB', 'Sable au prix stable', 10, 1000, 100, 10, 1000, 20);
  perform pg_temp.deux(e, 'A', 'ART-HAUS', 'Gravillon en hausse', 10, 1000, 100, 10, 1100, 20);
  perform pg_temp.deux(e, 'A', 'ART-UNIQ', 'Treillis acheté une fois', 10, 1000, 20, null, null, null);
  perform pg_temp.deux(e, 'A', 'ART-VIEUX', 'Article acheté il y a longtemps', 10, 1000, 700, null, null, null);
  perform pg_temp.deux(e, 'A', 'ART-NEG2', 'Article pour le double clic', 10, 1000, 100, 10, 1000, 20);
end $$;
reset role;
-- ART-VIEUX n'a que des achats plus vieux que la période (12 mois) : pour la base, c'est « aucun achat sur la période » (pas de ligne dans v_hausses_etat).

-- ------------------------------------------------------------------ 1 : « À négocier » accepté sur tout article acheté sur la période
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare e text := 'espace-a'; v_d uuid; n text;
begin
  perform pg_temp.egal((select e1.en_hausse from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-BAIS')), false, '1.1 : ART-BAIS (100 € puis 90 €) n''est pas en hausse');
  perform pg_temp.egal((select e1.en_hausse from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-STAB')), false, '1.1 : ART-STAB (prix stable) n''est pas en hausse');
  perform pg_temp.egal((select e1.en_hausse from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-HAUS')), true, '1.1 : ART-HAUS (100 € puis 110 €) est en hausse');
  perform pg_temp.egal((select e1.nb_dates from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-UNIQ')), 1, '1.1 : ART-UNIQ n''a qu''une date d''achat');
  foreach n in array array['ART-BAIS', 'ART-STAB', 'ART-HAUS', 'ART-UNIQ'] loop
    v_d := pg_temp.decider(e || '/' || n, 'a_negocier');
    perform pg_temp.egal(v_d is not null and v_d = pg_temp.dec(e || '/' || n), true, '1.1 : « À négocier » acceptée sur ' || n);
    perform pg_temp.egal((select d.decision from public.decisions_hausses d where d.id = v_d), 'a_negocier', '1.1 : la décision écrite de ' || n || ' est « a_negocier »');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = pg_temp.dec(e || '/ART-BAIS') and j.action = 'creation'), 1,
                       '1.1 : une ligne de journal « creation » pour l''article en baisse');
end $$;

-- ------------------------------------------------------------------ 2 : « Acceptée » et « Changer de fournisseur » restent réservées aux hausses
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_d date; v_p numeric; v_n int;
begin
  select count(*) into v_n from public.decisions_hausses;
  select e1.date_dernier, e1.prix_dernier into v_d, v_p from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-NEG2');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, %s, %L)', pg_temp.id(e || '/ART-NEG2'), 'acceptee', v_d, v_p, q), 'pas_en_hausse');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, %s, %L)', pg_temp.id(e || '/ART-NEG2'), 'changer_fournisseur', v_d, v_p, q), 'pas_en_hausse');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, %s, %L)', pg_temp.id(e || '/ART-STAB'), 'acceptee', v_d, v_p, q), 'pas_en_hausse');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), v_n, '1.2 : les refus n''écrivent rien');
  -- Sur l'article EN HAUSSE, « Acceptée » marche toujours (elle remplace « À négocier »).
  perform pg_temp.egal(pg_temp.decider(e || '/ART-HAUS', 'acceptee') is not null, true, '1.2 : « Acceptée » marche toujours sur une hausse');
end $$;

-- ------------------------------------------------------------------ 3 : aucun achat sur la période, un autre espace
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_n int;
begin
  select count(*) into v_n from public.decisions_hausses;
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100, %L)', pg_temp.id(e || '/ART-VIEUX'), 'a_negocier', (select j from jour) - 700, q), 'aucun_achat');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100, %L)', pg_temp.id(e || '/ART-VIEUX'), 'acceptee', (select j from jour) - 700, q), 'aucun_achat');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100, %L)', gen_random_uuid(), 'a_negocier', (select j from jour) - 20, q), 'article_introuvable');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), v_n, '1.3 : les refus n''écrivent rien');
end $$;

-- ------------------------------------------------------------------ 4 : le garde « prix vu » reste
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_d date;
begin
  select e1.date_dernier into v_d from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-NEG2');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 99, %L)', pg_temp.id(e || '/ART-NEG2'), 'a_negocier', v_d, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100.0002, %L)', pg_temp.id(e || '/ART-NEG2'), 'a_negocier', v_d, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100, %L)', pg_temp.id(e || '/ART-NEG2'), 'a_negocier', v_d - 1, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 100, %L)', pg_temp.id(e || '/ART-NEG2'), 'a_negocier', v_d, ' '), 'qui_obligatoire');
end $$;

-- ------------------------------------------------------------------ 5 : jamais « à traiter », visible dans v_negociations, double clic, résultat
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v1 uuid; v2 uuid; v_n int;
begin
  v1 := pg_temp.decider(e || '/ART-NEG2', 'a_negocier');
  select count(*) into v_n from public.decisions_hausses;
  v2 := pg_temp.decider(e || '/ART-NEG2', 'a_negocier');
  perform pg_temp.egal(v2, v1, '1.5 : double clic : la même décision est rendue');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), v_n, '1.5 : double clic : rien d''écrit');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/ART-NEG2'), false, '1.5 : un article sans hausse « à négocier » n''est jamais « à traiter »');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/ART-BAIS'), false, '1.5 : ni l''article en baisse');
  perform pg_temp.egal((select n.etat from public.v_negociations n where n.decision_id = v1), 'a_negocier', '1.5 : la ligne est dans v_negociations, état « à négocier »');
  perform pg_temp.egal((select count(*)::int from public.v_negociations n where n.article_fournisseur_id = pg_temp.id(e || '/ART-STAB') and n.etat = 'a_negocier'), 1,
                       '1.5 : l''article au prix stable est dans les négociations');
  perform pg_temp.egal(public.noter_resultat_decision(v1, 'obtenu', 95, null, null, q) is not null, true, '1.5 : le résultat se note comme d''habitude');
end $$;

-- ------------------------------------------------------------------ 6 : l'en jeu d'un article seul, sans hausse, est vide (jamais inventé)
do $$
declare e text := 'espace-a';
begin
  perform pg_temp.egal((select n.en_jeu_an from public.v_negociations n where n.article_fournisseur_id = pg_temp.id(e || '/ART-STAB') and n.etat = 'a_negocier'), null::numeric,
                       '1.6 : en jeu sur un an vide quand rien n''est à comparer (article seul, sans hausse)');
end $$;
reset role;

-- ------------------------------------------------------------------ 7 : rejeu, retour arrière, rejeu
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
do $$ begin
  perform pg_temp.egal(pg_temp.fonction_dec(), (select f from def_depart), '1.7 : 060 rejouée : la fonction et ses droits sont identiques');
end $$;
create temp table avant_retour as select (select count(*) from public.decisions_hausses) as d, (select count(*) from public.journal_modifications) as j;
grant select on avant_retour to public;
\ir ../scripts/060-revenir.sql
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare v_d date; v_p numeric; e text := 'espace-a';
begin
  perform pg_temp.egal((select array[count(*), (select count(*) from public.journal_modifications)] from public.decisions_hausses), (select array[d, j] from avant_retour),
                       '1.7 : 060-revenir n''efface et n''écrit aucune ligne');
  perform pg_temp.egal(pg_temp.fonction_dec() is distinct from (select f from def_depart), true, '1.7 : le texte de la fonction change (052 remis)');
  select e1.date_dernier, e1.prix_dernier into v_d, v_p from public.v_hausses_etat e1 where e1.article_fournisseur_id = pg_temp.id(e || '/ART-BAIS');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, %s, %L)', pg_temp.id(e || '/ART-BAIS'), 'a_negocier', v_d, v_p, 'achats-marqa@exemple.test'), 'pas_en_hausse');
end $$;
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
do $$ begin
  perform pg_temp.egal(pg_temp.fonction_dec(), (select f from def_depart), '1.7 : 060 rejouée après le retour : tout revient');
end $$;
