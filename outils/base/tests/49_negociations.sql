-- 49 : le RÉSULTAT des négociations des hausses (migration 048, négociation des hausses partie 1, décisions de Jérôme du 01/12/2026).
-- Données INVENTÉES (espaces espace-a, espace-b, espace-c, espace-v ; e-mails @exemple.test). Factures datées PAR RAPPORT AU JOUR.
-- Le scénario chiffré commun des dessins (espace-a, 12 mois couverts) : fournisseurs A, B, C, D (noms inventés) ;
--   Ciment (A) dernier prix 105 €, moyen 101 €, 120 palettes, négocié 95 € → économies 1 200 € / 720 € ;
--   Parpaing (A) 108 € / 103 €, 50 palettes, à négocier (surcoût 300 € / 100 €) ; Sable (A) 106 € / 102 €, 80 t, à négocier (400 € / 120 €) ;
--   Gravier (B) 104 € / 102 €, 50 t, à négocier depuis 17 jours (150 € / 50 €, en retard) ; Treillis (D) 103 € / 100 €, 100 panneaux, négocié 98 € jusqu'à
--   une date à venir → 500 € / 200 € ; Gravillon (A) négocié 99 € jusqu'à il y a 7 jours → terminée ; Enduit (C) refusé → refusée (surcoût gardé).
-- NG-1  : liste_resultats_decision() = {obtenu,refuse}.
-- NG-2  : la table : garde (insertion à la main refusée « resultat_par_bouton » ; modification refusée « resultat_fige » ; suppression refusée) ;
--         index unique d'un résultat en cours ; contraintes (prix, refusé sans prix, qui = personne).
-- NG-3  : noter_resultat_decision : chaque refus dans l'ordre (qui_obligatoire, resultat_inconnu, decision_introuvable, decision_changee, pas_a_negocier,
--         prix_manquant, prix_pas_plus_bas, date_fin_passee, prix_inutile) ; prix avant copiés (105 €, 101 €, 12 mois) ; double clic ; journal (geste + ligne entière).
-- NG-4  : l'historique sans rien effacer : obtenu 95 → obtenu 96 → refusé → obtenu 95 : 4 lignes, 3 archivées, remplace_id enchaînés.
-- NG-5  : les états (a_negocier, negociee, terminee, refusee, terminee sans résultat), fin_le, depuis, jours_depuis, en_retard (> 14 jours).
-- NG-6  : les mois couverts = ceux de 047 (max de v_hausses_calcul_surcout, égal sur chaque ligne) ; espace sans aucun groupe : vides, montants vides.
-- NG-7  : les vues : colonnes et ordre, chiffres du scénario (économies, surcoût, en jeu), v_negociations_a_traiter = lignes « a_negocier », totaux par
--         fournisseur et pour l'espace (1 700 € / 920 €, 2 négociées chez 2 fournisseurs).
-- NG-8  : 048 ne touche aucune vue existante (v_hausses_etat, v_hausses_cartes, vues de 047 inchangées) : le gravillon terminé reste « pas à traiter »
--         (écart Q23 repoussé, écrit dans la PR).
-- NG-9  : droits : la porte lit, ajoute, archive seulement ; robot_reflets et indicateurs lisent seulement ; noter_resultat_decision : la porte seulement.
-- NG-10 : 048 rejouée = identique ; 047-revenir refuse tant que 048 est là ; 048-revenir retire les 4 vues et la fonction, garde la table et ses lignes ;
--         rejoué : rien ; 048 rejouée : tout revient.
-- NG-11 : isolement par espace (un résultat d'un espace jamais vu de l'autre) ; vitesse : v_negociations, v_negociations_totaux, v_negociations_a_traiter
--         en moins de 2 s sur le jeu à volume du test 45.
\ir aides.inc
-- 051 (prix de référence, 02/12/2026) a refait v_hausses_etat et v_negociations : on repart de la base d'AVANT 051 (ce test prouve les migrations
-- d'avant ; le comportement avec 051 est prouvé par le test 52). 043-revenir, 044-revenir et 048-revenir refusent tant que 051 est là.
-- 052 (« À négocier », 03/12/2026) refait ces vues et fonctions à son tour : 052-revenir d'abord, pour repartir de la base de 051 (le comportement avec 052 est prouvé par le test 53).
-- 053 (note de suivi, 03/12/2026) a refait la garde de decisions_hausses : 053-revenir d'abord (052-revenir refuse tant que 053 est là).
-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord, pour repartir de la base d'avant 060.
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
-- 065 (règle d'état des négociations) a refait v_hausses_etat : 065-revenir d'abord.
\ir ../scripts/066-revenir.sql
\ir ../scripts/065-revenir.sql
\ir ../scripts/063-revenir.sql
\ir ../scripts/060-revenir.sql
\ir ../scripts/053-revenir.sql
\ir ../scripts/052-revenir.sql
\ir ../scripts/051-revenir.sql
-- L'idée 33 (049) lit aussi les vues de 047 : sa garde passe AVANT celle de 048 dans 047-revenir. On la retire ici (049-revenir) pour que le refus testé
-- (NG-10) soit bien celui de 048.
\ir ../scripts/049-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p49 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p49 to public;

-- L'état de départ (048 installée), pour NG-8 et NG-10.
create temp table def_depart as
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
             and c.relname in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')) as vues_048,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')) as autres_vues,
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where relnamespace = 'public'::regnamespace and relname in ('resultats_decisions', 'v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux',
                                                                        'v_resultats_decisions')) as droits,
         (select prosrc from pg_proc where oid = 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)'::regprocedure) as fonction;
grant select on def_depart to public;

-- ------------------------------------------------------------------ Les aides (recopiées du test 48)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, 'facture', jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p49 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p49 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p49 where nom = p_espace || '/NOM_' || p_cle), (select txt from p49 where nom = p_espace || '/FO_' || p_cle), p_num, p_date, p_lignes);
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(p_espace || '/AG_' || p_cle), chantier_id = pg_temp.id(p_espace || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p49 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p49 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- deux(espace, fournisseur, référence, désignation, q1, montant1, jours1, q2, montant2, jours2) : deux achats d'un article (le 2e est le dernier prix).
create or replace function pg_temp.deux(p_e text, p_cle text, p_ref text, p_des text, q1 numeric, m1 numeric, j1 int, q2 numeric, m2 numeric, j2 int)
returns void language plpgsql as $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.achat(p_e, p_cle, p_ref || '-1', v_j - j1, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q1, m1)));
  if q2 is not null then perform pg_temp.achat(p_e, p_cle, p_ref || '-2', v_j - j2, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q2, m2))); end if;
  perform pg_temp.art(p_e, p_cle, p_ref);
end $$;
-- decider(espace/référence, décision) : decider_hausse avec le prix vu dans v_hausses_etat (comme l'écran) ; rend l'identifiant de la décision.
create or replace function pg_temp.decider(p text, p_decision text) returns uuid language plpgsql as $$
declare v_e record; v uuid;
begin
  select e.date_dernier, e.prix_dernier into v_e from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p);
  v := public.decider_hausse(pg_temp.id(p), p_decision, v_e.date_dernier, v_e.prix_dernier, current_setting('app.utilisateur'));
  insert into p49 values ('DEC/' || p || '/' || gen_random_uuid(), v, null);
  return v;
end $$;
create or replace function pg_temp.dec(p text) returns uuid language sql as $$
  select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id(p) and d.archive_le is null
$$;
create or replace function pg_temp.noter(p_dec uuid, p_res text, p_prix numeric, p_fin date, p_note text) returns uuid language sql as $$
  select public.noter_resultat_decision(p_dec, p_res, p_prix, p_fin, p_note, current_setting('app.utilisateur'))
$$;
-- n(espace/référence, colonne) : un chiffre de la négociation EN COURS (décision en cours, sinon la plus récente) de cet article ; t : un texte.
create or replace function pg_temp.n(p text, p_col text) returns numeric language sql as $$
  select (to_jsonb(x) ->> p_col)::numeric from public.v_negociations x where x.article_fournisseur_id = pg_temp.id(p)
   order by x.decision_archivee_le is null desc, x.decide_le desc limit 1
$$;
create or replace function pg_temp.t(p text, p_col text) returns text language sql as $$
  select to_jsonb(x) ->> p_col from public.v_negociations x where x.article_fournisseur_id = pg_temp.id(p)
   order by x.decision_archivee_le is null desc, x.decide_le desc limit 1
$$;
create or replace function pg_temp.duree(p_sql text) returns numeric language plpgsql as $$
declare t0 timestamptz; v numeric; i int; n bigint;
begin
  for i in 1..2 loop
    t0 := clock_timestamp();
    execute format('select count(*) from (%s offset 0) x', p_sql) into n;
    v := extract(epoch from clock_timestamp() - t0) * 1000;
  end loop;
  return round(v, 1);
end $$;
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette des tests 41, 45 et 48) : ~50 articles par fournisseur, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur'); v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQV', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74900' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc MARQV ' || s;
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
  else
    select e.id into v_ag from public.etablissements_fournisseur e where e.fournisseur_id = v_four limit 1;
  end if;
  for n in p_de..p_a loop
    v_l := '[]'::jsonb;
    for k in 1..6 loop
      a := 1 + floor(power(random(), 2) * 50)::int;
      v_l := v_l || jsonb_build_object('reference_fournisseur', 'REF-' || s || '-' || a,
               'designation', 'Produit ' || s || ' numero ' || a, 'quantite', 1 + floor(random() * 9), 'unite', 'sac',
               'prix_unitaire_ht', 10, 'montant_ht', round((5 + random() * 400)::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l);
    update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
  end loop;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ NG-1 : la liste fermée
do $$ begin
  perform pg_temp.egal(public.liste_resultats_decision(), array['obtenu', 'refuse'], 'NG-1 : liste_resultats_decision()');
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte)
-- espace-a : le scénario des dessins. Période réglée à 12 mois, avec un achat plus ancien (X, sans groupe) : 12 mois couverts.
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; q text := 'alice-marqa@exemple.test'; g uuid; r text;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7490011');
  perform pg_temp.four(e, 'B', 'Comptoir Provençal des Matériaux de Construction', '7490012');
  perform pg_temp.four(e, 'C', 'Négoce Durance Bois, Béton et Agrégats', '7490013');
  perform pg_temp.four(e, 'D', 'Société Alpine d''Aciers et Treillis Soudés', '7490014');
  perform pg_temp.deux(e, 'A', 'REF-X', 'Article ancien', 1, 100, 400, null, null, null);
  -- Ciment : A 60 à 97 € puis 60 à 105 € (moyen 101 €) ; B 10 à 96 €.
  perform pg_temp.deux(e, 'A', 'REF-CIM', 'Ciment CEM II 35 kg', 60, 5820, 200, 60, 6300, 19);
  perform pg_temp.deux(e, 'B', 'REF-CIM-B', 'Ciment CEM II 35 kg', 10, 960, 30, null, null, null);
  -- Parpaing : A 25 à 98 € puis 25 à 108 € (moyen 103 €) ; B 10 à 100 € puis 10 à 102 € (moyen 101 €).
  perform pg_temp.deux(e, 'A', 'REF-PAR', 'Parpaing creux 20', 25, 2450, 150, 25, 2700, 17);
  perform pg_temp.deux(e, 'B', 'REF-PAR-B', 'Parpaing creux 20', 10, 1000, 100, 10, 1020, 40);
  -- Sable : A 40 à 98 € puis 40 à 106 € (moyen 102 €) ; B 10 à 101 € ; C 10 à 99,50 € puis 10 à 101,50 € (moyen 100,50 €).
  perform pg_temp.deux(e, 'A', 'REF-SAB', 'Sable 0/4', 40, 3920, 160, 40, 4240, 15);
  perform pg_temp.deux(e, 'B', 'REF-SAB-B', 'Sable 0/4', 10, 1010, 50, null, null, null);
  perform pg_temp.deux(e, 'C', 'REF-SAB-C', 'Sable 0/4', 10, 995, 200, 10, 1015, 60);
  -- Gravier : B 25 à 100 € puis 25 à 104 € (moyen 102 €) ; C 10 à 101 €.
  perform pg_temp.deux(e, 'B', 'REF-GRA', 'Gravier 6/10', 25, 2500, 170, 25, 2600, 21);
  perform pg_temp.deux(e, 'C', 'REF-GRA-C', 'Gravier 6/10', 10, 1010, 80, null, null, null);
  -- Treillis : D 50 à 97 € puis 50 à 103 € (moyen 100 €), sans groupe.
  perform pg_temp.deux(e, 'D', 'REF-TRE', 'Treillis soudé ST25', 50, 4850, 180, 50, 5150, 25);
  -- Gravillon : A 10 à 100 € puis 10 à 103 € ; Enduit : C 10 à 100 € puis 10 à 104 €.
  perform pg_temp.deux(e, 'A', 'REF-GVL', 'Gravillon 4/6', 10, 1000, 190, 10, 1030, 70);
  perform pg_temp.deux(e, 'C', 'REF-END', 'Enduit de façade', 10, 1000, 190, 10, 1040, 90);
  foreach r in array array['CIM', 'PAR', 'SAB', 'GRA'] loop
    g := public.creer_article_reference('Groupe ' || r, 'palette', q);
    perform public.valider_rapprochement(x.id, g, 1, q) from p49 x where x.nom like e || '/REF-' || r || '%';
  end loop;
end $$;
-- espace-b : un deuxième espace (isolement) et une décision changée (decision_changee, pas_a_negocier, terminée sans résultat).
do $$
declare e text := 'espace-b'; q text := 'bob-marqb@exemple.test';
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur Xeres MARQB', '7490021');
  perform pg_temp.deux(e, 'A', 'REF-Y', 'Produit Y MARQB', 10, 1000, 100, 10, 1100, 10);
  perform pg_temp.deux(e, 'A', 'REF-Z', 'Produit Z MARQB', 10, 1000, 100, 10, 1100, 10);
end $$;
-- espace-c : aucun groupe d'articles comparé (NG-6 : pas de mois couverts).
do $$
declare e text := 'espace-c'; q text := 'carl-marqc@exemple.test';
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur Corse MARQC', '7490031');
  perform pg_temp.deux(e, 'A', 'REF-W', 'Produit W MARQC', 10, 1000, 100, 10, 1100, 10);
end $$;

-- ------------------------------------------------------------------ NG-2 : la table et sa garde
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_dec uuid; v_id uuid;
begin
  -- Les décisions « À négocier » (par la vraie fonction), et « Acceptée » pour l'enduit d'abord (pas_a_negocier).
  perform pg_temp.decider('espace-a/REF-CIM', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-PAR', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-SAB', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-GRA', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-TRE', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-GVL', 'a_negocier');
  perform pg_temp.decider('espace-a/REF-END', 'acceptee');
  v_dec := pg_temp.dec('espace-a/REF-CIM');
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''obtenu'', 95, 105, current_date, ''alice-marqa@exemple.test'')', v_dec), 'resultat_par_bouton');
  v_id := pg_temp.noter(v_dec, 'obtenu', 95, null, null);
  perform pg_temp.doit_echouer(format('update public.resultats_decisions set prix_obtenu = 90 where id = %L', v_id), null); -- droit de colonne refusé
  perform pg_temp.doit_echouer(format('update public.resultats_decisions set archive_le = now() where id = %L', v_id), 'resultat_fige');
  perform pg_temp.doit_echouer(format('delete from public.resultats_decisions where id = %L', v_id), null);
  -- Contraintes, même avec le réglage de la fonction (écrit à la main dans le test) : prix ≤ 0, refusé avec un prix, qui n'est pas une personne.
  perform set_config('app.resultat_par_fonction', 'oui', false);
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''obtenu'', 0, 105, current_date, ''alice-marqa@exemple.test'')', pg_temp.dec('espace-a/REF-PAR')), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''refuse'', 90, 105, current_date, ''alice-marqa@exemple.test'')', pg_temp.dec('espace-a/REF-PAR')), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''refuse'', 105, current_date, ''n8n'')', pg_temp.dec('espace-a/REF-PAR')), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''autre'', 105, current_date, ''alice-marqa@exemple.test'')', pg_temp.dec('espace-a/REF-PAR')), null);
  -- Un 2e résultat en cours sur la même décision : refusé par l'index unique.
  perform pg_temp.doit_echouer(format('insert into public.resultats_decisions (decision_id, resultat, prix_avant, date_avant, saisi_par) '
                                      'values (%L, ''refuse'', 105, current_date, ''alice-marqa@exemple.test'')', v_dec), null);
  perform set_config('app.resultat_par_fonction', '', false);
end $$;

-- ------------------------------------------------------------------ NG-3 : la fonction, ses refus, les prix copiés, le double clic, le journal
do $$
declare v_dec uuid := pg_temp.dec('espace-a/REF-CIM'); v_r record; v_id uuid; v_id2 uuid; v_j date := (select j from jour); v_n int;
begin
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, ''obtenu'', 95, null, null, '' '')', v_dec), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''avoir'', 95, null, null)', v_dec), 'resultat_inconnu');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 95, null, null)', gen_random_uuid()), 'decision_introuvable');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 95, null, null)', pg_temp.dec('espace-a/REF-END')), 'pas_a_negocier');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', null, null, null)', pg_temp.dec('espace-a/REF-PAR')), 'prix_manquant');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 0, null, null)', pg_temp.dec('espace-a/REF-PAR')), 'prix_manquant');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 108, null, null)', pg_temp.dec('espace-a/REF-PAR')), 'prix_pas_plus_bas');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 108.00004, null, null)', pg_temp.dec('espace-a/REF-PAR')), 'prix_pas_plus_bas');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 100, %L, null)', pg_temp.dec('espace-a/REF-PAR'), v_j - 1), 'date_fin_passee');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''refuse'', 100, null, null)', pg_temp.dec('espace-a/REF-PAR')), 'prix_inutile');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''refuse'', null, %L, null)', pg_temp.dec('espace-a/REF-PAR'), v_j + 10), 'prix_inutile');
  perform pg_temp.egal((select count(*)::int from public.resultats_decisions where decision_id = pg_temp.dec('espace-a/REF-PAR')), 0, 'NG-3 : après les refus, rien d''écrit');
  -- Le résultat du ciment (NG-2) : prix avant copiés (105 € le jour du dernier achat, prix moyen 101 €, 12 mois couverts), par où, qui, heure de la base.
  select * into v_r from public.resultats_decisions where decision_id = v_dec and archive_le is null;
  perform pg_temp.egal(array[v_r.prix_obtenu, v_r.prix_avant, v_r.prix_moyen_avant, v_r.mois_couverts_avant], array[95, 105, 101, 12]::numeric[],
                       'NG-3 : prix obtenu, prix avant, prix moyen avant, mois couverts avant');
  perform pg_temp.egal(v_r.date_avant, v_j - 19, 'NG-3 : date du prix avant = date du dernier achat');
  perform pg_temp.egal(array[v_r.saisi_par, v_r.par_ou, v_r.resultat], array['alice-marqa@exemple.test', 'ecran', 'obtenu'], 'NG-3 : qui, par où, résultat');
  -- Double clic : mêmes valeurs → même identifiant, rien d'écrit.
  select count(*)::int into v_n from public.journal_modifications where table_nom = 'resultats_decisions';
  v_id := pg_temp.noter(v_dec, 'obtenu', 95.00001, null, '  ');
  perform pg_temp.egal(v_id, v_r.id, 'NG-3 : double clic (prix à 4 décimales, note blanche = vide) → même résultat');
  perform pg_temp.egal((select count(*)::int from public.resultats_decisions where decision_id = v_dec), 1, 'NG-3 : double clic, une seule ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'resultats_decisions'), v_n, 'NG-3 : double clic, rien au journal');
  -- Le journal de la création : les chiffres, la longueur de la note, jamais son texte.
  v_id2 := pg_temp.noter(pg_temp.dec('espace-a/REF-TRE'), 'obtenu', 98, v_j + 120, 'valable pour 10 palettes par commande');
  perform pg_temp.egal((select (apres ->> 'note_longueur')::int from public.journal_modifications where table_nom = 'resultats_decisions'
                         and enregistrement_id = v_id2 and action = 'creation'), 37, 'NG-3 : journal, longueur de la note');
  perform pg_temp.egal((select apres ->> 'note' from public.journal_modifications where table_nom = 'resultats_decisions'
                         and enregistrement_id = v_id2 and action = 'insert'), 'valable pour 10 palettes par commande', 'NG-3 : journal du socle, la ligne entière');
  perform pg_temp.egal((select (apres ->> 'prix_avant')::numeric from public.journal_modifications where table_nom = 'resultats_decisions'
                         and enregistrement_id = v_id2 and action = 'creation'), 103::numeric, 'NG-3 : journal, prix avant');
end $$;

-- ------------------------------------------------------------------ NG-4 : l'historique sans rien effacer
do $$
declare v_dec uuid := pg_temp.dec('espace-a/REF-CIM'); a uuid; b uuid; c uuid; d uuid;
begin
  a := (select id from public.resultats_decisions where decision_id = v_dec and archive_le is null);
  b := pg_temp.noter(v_dec, 'obtenu', 96, null, null);
  c := pg_temp.noter(v_dec, 'refuse', null, null, 'Le fournisseur ne baisse pas');
  d := pg_temp.noter(v_dec, 'obtenu', 95, null, null);
  perform pg_temp.egal((select count(*)::int from public.v_resultats_decisions where decision_id = v_dec), 4, 'NG-4 : 4 lignes dans l''historique');
  perform pg_temp.egal((select count(*)::int from public.v_resultats_decisions where decision_id = v_dec and archive_le is not null), 3, 'NG-4 : 3 archivées');
  perform pg_temp.egal((select array[(select remplace_id from public.v_resultats_decisions where id = b), (select remplace_id from public.v_resultats_decisions where id = c),
                                      (select remplace_id from public.v_resultats_decisions where id = d)]), array[a, b, c], 'NG-4 : remplace_id enchaînés');
  perform pg_temp.egal((select archive_le is null from public.v_resultats_decisions where id = d), true, 'NG-4 : le dernier est en cours');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'resultats_decisions' and enregistrement_id in (a, b, c)
                         and action = 'archiver'), 3, 'NG-4 : 3 archivages au journal');
  perform pg_temp.egal((select archive_par from public.v_resultats_decisions where id = a), 'alice-marqa@exemple.test', 'NG-4 : archivé par la personne');
end $$;

-- Les autres résultats du scénario : enduit (décidé de nouveau « À négocier », puis refusé), gravillon (négocié 99 € jusqu'à il y a 7 jours : écrit à la main,
-- une date de fin passée étant refusée par la fonction ; mêmes prix avant que ceux que la fonction aurait copiés).
do $$
declare v_dec uuid; v_j date := (select j from jour);
begin
  perform pg_temp.decider('espace-a/REF-END', 'a_negocier');
  perform pg_temp.noter(pg_temp.dec('espace-a/REF-END'), 'refuse', null, null, null);
  v_dec := pg_temp.dec('espace-a/REF-GVL');
  perform set_config('app.resultat_par_fonction', 'oui', false);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, date_fin, prix_avant, date_avant, prix_moyen_avant, mois_couverts_avant, saisi_par)
  values (v_dec, 'obtenu', 99, v_j - 7, 103, v_j - 70, 101.5, 12, 'alice-marqa@exemple.test');
  perform set_config('app.resultat_par_fonction', '', false);
end $$;
reset role;
-- Gravier : la décision date d'il y a 17 jours (heure de la base imposée par la garde : reculée ici par l'administrateur du test, garde coupée le temps
-- d'une ligne).
alter table public.decisions_hausses disable trigger ab_decisions_hausses_garde;
update public.decisions_hausses set decide_le = ((now() at time zone 'Europe/Paris') - interval '17 days') at time zone 'Europe/Paris'
 where article_fournisseur_id = (select id from p49 where nom = 'espace-a/REF-GRA') and archive_le is null;
alter table public.decisions_hausses enable trigger ab_decisions_hausses_garde;
set role porte;

-- espace-b : décision changée (« À négocier » puis « Acceptée ») ; espace-c : un résultat sans mois couverts.
do $$
declare v_old uuid; v_id uuid;
begin
  perform pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
  v_old := pg_temp.decider('espace-b/REF-Y', 'a_negocier');
  perform pg_temp.decider('espace-b/REF-Y', 'acceptee');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 100, null, null)', v_old), 'decision_changee');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 100, null, null)', pg_temp.dec('espace-b/REF-Y')), 'pas_a_negocier');
  perform pg_temp.decider('espace-b/REF-Z', 'a_negocier');
  v_id := pg_temp.noter(pg_temp.dec('espace-b/REF-Z'), 'obtenu', 100, null, 'Note MARQB');
  insert into p49 values ('espace-b/RES', v_id, null);
  perform pg_temp.egal(pg_temp.t('espace-b/REF-Y', 'etat'), 'terminee', 'NG-5 : décision changée sans résultat → terminée');
  perform pg_temp.egal(pg_temp.t('espace-b/REF-Y', 'terminee_sans_resultat'), 'true', 'NG-5 : terminée sans résultat');
  perform pg_temp.egal((select fin_le from public.v_negociations where decision_id = v_old), (select j from jour), 'NG-5 : fin_le = jour de l''archivage de la décision');
  perform pg_temp.egal((select en_jeu_an from public.v_negociations where decision_id = v_old), null::numeric, 'NG-5 : terminée, rien en jeu');
  -- espace-c
  perform pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
  perform pg_temp.decider('espace-c/REF-W', 'a_negocier');
  perform pg_temp.noter(pg_temp.dec('espace-c/REF-W'), 'obtenu', 100, null, null);
end $$;

-- ------------------------------------------------------------------ NG-5, NG-6, NG-7 : les états, les mois couverts et les chiffres (espace-a)
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_j date := (select j from jour); v text;
begin
  -- NG-5 : états.
  perform pg_temp.egal(array[pg_temp.t('espace-a/REF-CIM', 'etat'), pg_temp.t('espace-a/REF-TRE', 'etat'), pg_temp.t('espace-a/REF-PAR', 'etat'),
                             pg_temp.t('espace-a/REF-SAB', 'etat'), pg_temp.t('espace-a/REF-GRA', 'etat'), pg_temp.t('espace-a/REF-GVL', 'etat'),
                             pg_temp.t('espace-a/REF-END', 'etat')],
                       array['negociee', 'negociee', 'a_negocier', 'a_negocier', 'a_negocier', 'terminee', 'refusee'], 'NG-5 : les états du scénario');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-GVL', 'fin_le'), (v_j - 7)::text, 'NG-5 : terminée, fin_le = date de fin');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-GVL', 'terminee_sans_resultat'), 'false', 'NG-5 : gravillon terminé AVEC résultat');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-GRA', 'jours_depuis'), pg_temp.n('espace-a/REF-PAR', 'jours_depuis')], array[17, 0]::numeric[], 'NG-5 : jours depuis');
  perform pg_temp.egal(array[pg_temp.t('espace-a/REF-GRA', 'en_retard'), pg_temp.t('espace-a/REF-PAR', 'en_retard')], array['true', 'false'], 'NG-5 : en retard après 14 jours');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-GRA', 'depuis'), (v_j - 17)::text, 'NG-5 : depuis = jour de la décision');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-CIM', 'depuis'), v_j::text, 'NG-5 : depuis = jour du résultat');
  -- L'enduit : la décision « Acceptée » archivée n'est pas une négociation (seulement les décisions « À négocier ») ; 7 lignes en tout.
  perform pg_temp.egal((select count(*)::int from public.v_negociations), 7, 'NG-5 : une ligne par décision « À négocier »');
  -- NG-6 : mois couverts = ceux de 047.
  perform pg_temp.egal((select array_agg(distinct mois_couverts) from public.v_hausses_calcul_surcout), array[12]::numeric[], 'NG-6 : 047 dit 12 mois');
  perform pg_temp.egal((select count(*)::int from public.v_negociations where mois_couverts is distinct from 12), 0, 'NG-6 : 12 mois sur chaque ligne');
  -- NG-7 : les chiffres du scénario.
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-CIM', 'prix_avant'), pg_temp.n('espace-a/REF-CIM', 'prix_moyen_avant'), pg_temp.n('espace-a/REF-CIM', 'quantite_an'),
                             pg_temp.n('espace-a/REF-CIM', 'economies_an'), pg_temp.n('espace-a/REF-CIM', 'economies_an_moyen'), pg_temp.n('espace-a/REF-CIM', 'en_jeu_an'),
                             pg_temp.n('espace-a/REF-CIM', 'en_jeu_an_moyen')],
                       array[105, 101, 120, 1200, 720, 1200, 720]::numeric[], 'NG-7 : Ciment négocié, 1 200 € et 720 €');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-CIM', 'surcout_an'), pg_temp.n('espace-a/REF-CIM', 'surcout_an_moyen')], array[null, null]::numeric[],
                       'NG-7 : négociée, pas de surcoût rendu');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-TRE', 'economies_an'), pg_temp.n('espace-a/REF-TRE', 'economies_an_moyen')], array[500, 200]::numeric[], 'NG-7 : Treillis, 500 € et 200 €');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-TRE', 'genre_en_jeu'), 'economies', 'NG-7 : Treillis, économies');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-SAB', 'prix_avant'), pg_temp.n('espace-a/REF-SAB', 'prix_moyen_avant'), pg_temp.n('espace-a/REF-SAB', 'en_jeu_an'),
                             pg_temp.n('espace-a/REF-SAB', 'en_jeu_an_moyen')], array[106, 102, 400, 120]::numeric[], 'NG-7 : Sable à négocier, 400 € et 120 €');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-SAB', 'genre_en_jeu'), 'surcout', 'NG-7 : Sable, surcoût');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-SAB', 'date_avant'), (v_j - 15)::text, 'NG-7 : sans résultat, date avant = date du prix de la décision');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-PAR', 'en_jeu_an'), pg_temp.n('espace-a/REF-PAR', 'en_jeu_an_moyen')], array[300, 100]::numeric[], 'NG-7 : Parpaing, 300 € et 100 €');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-GRA', 'en_jeu_an'), pg_temp.n('espace-a/REF-GRA', 'en_jeu_an_moyen')], array[150, 50]::numeric[], 'NG-7 : Gravier, 150 € et 50 €');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-GVL', 'en_jeu_an'), pg_temp.n('espace-a/REF-GVL', 'economies_an')], array[null, null]::numeric[], 'NG-7 : terminée, plus comptée');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-GVL', 'genre_en_jeu'), null::text, 'NG-7 : terminée, ni surcoût ni économies');
  -- L'enduit refusé garde son surcoût (Q52) : pas de groupe, donc pas de surcoût calculable (vide), mais le genre reste « surcout ».
  perform pg_temp.egal(pg_temp.t('espace-a/REF-END', 'genre_en_jeu'), 'surcout', 'NG-7 : refusée, genre surcoût');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-CIM', 'unite_prix'), 'palette', 'NG-7 : unité du prix (unité de référence du groupe)');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-CIM', 'note'), null::text, 'NG-7 : note vide');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-TRE', 'note'), 'valable pour 10 palettes par commande', 'NG-7 : note gardée en entier');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-CIM', 'fournisseur'), 'Établissements Marchand Matériaux du Sud', 'NG-7 : nom du fournisseur');
  -- v_negociations_a_traiter = les lignes « a_negocier » de v_negociations (3 : parpaing, sable, gravier ; le gravier en retard).
  perform pg_temp.egal((select array_agg(decision_id order by decision_id) from public.v_negociations_a_traiter),
                       (select array_agg(decision_id order by decision_id) from public.v_negociations where etat = 'a_negocier'), 'NG-7 : compteur = lignes à négocier');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_a_traiter), 3, 'NG-7 : 3 à négocier');
  perform pg_temp.egal((select array_agg(en_retard order by en_retard) from public.v_negociations_a_traiter), array[false, false, true], 'NG-7 : en retard dans le compteur');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_a_traiter a join public.v_negociations n using (decision_id)
                         where a.en_retard is distinct from n.en_retard or a.fournisseur_id is distinct from n.fournisseur_id), 0, 'NG-7 : compteur et vue d''accord');
  -- Totaux : ligne A (2 à négocier 700 € / 220 €, 1 négociée 1 200 € / 720 €), ligne totale (1 700 € / 920 €, 2 négociées chez 2 fournisseurs).
  perform pg_temp.egal((select array[nb_a_negocier, surcout_a_negocier_an, surcout_a_negocier_an_moyen, nb_negociees, economies_an, economies_an_moyen, nb_sans_economies]
                          from public.v_negociations_totaux where not total and fournisseur_id = pg_temp.id('espace-a/FO_A')),
                       array[2, 700, 220, 1, 1200, 720, 0]::numeric[], 'NG-7 : totaux du fournisseur A');
  perform pg_temp.egal((select array[nb_a_negocier, surcout_a_negocier_an, nb_negociees, nb_fournisseurs_negocies, economies_an, economies_an_moyen]
                          from public.v_negociations_totaux where total), array[3, 850, 2, 2, 1700, 920]::numeric[], 'NG-7 : totaux de l''espace');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_totaux where total), 1, 'NG-7 : une seule ligne totale');
  perform pg_temp.egal((select fournisseur_id from public.v_negociations_totaux where total), null::uuid, 'NG-7 : ligne totale sans fournisseur');
  -- Colonnes et ordre.
  select string_agg(attname, ',' order by attnum) into v from pg_attribute where attrelid = 'public.v_negociations'::regclass and attnum > 0;
  perform pg_temp.egal(v, 'decision_id,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,unite_prix,decide_par,decide_le,'
    || 'decision_archivee_le,resultat_id,resultat,prix_obtenu,date_fin,note,saisi_par,saisi_le,etat,terminee_sans_resultat,fin_le,depuis,jours_depuis,en_retard,'
    || 'prix_avant,date_avant,prix_moyen_avant,mois_couverts_avant,quantite_periode,mois_couverts,quantite_an,surcout_an,surcout_an_moyen,economies_an,'
    || 'economies_an_moyen,en_jeu_an,en_jeu_an_moyen,genre_en_jeu,reference_decision_id', 'NG-7 : colonnes de v_negociations');
  select string_agg(attname, ',' order by attnum) into v from pg_attribute where attrelid = 'public.v_resultats_decisions'::regclass and attnum > 0;
  perform pg_temp.egal(v, 'id,decision_id,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,resultat,prix_obtenu,date_fin,note,'
    || 'prix_avant,date_avant,prix_moyen_avant,mois_couverts_avant,saisi_par,saisi_le,par_ou,remplace_id,archive_le,archive_par', 'NG-7 : colonnes de v_resultats_decisions');
  select string_agg(attname, ',' order by attnum) into v from pg_attribute where attrelid = 'public.v_negociations_a_traiter'::regclass and attnum > 0;
  perform pg_temp.egal(v, 'decision_id,article_fournisseur_id,fournisseur_id,en_retard', 'NG-7 : colonnes de v_negociations_a_traiter');
  select string_agg(attname, ',' order by attnum) into v from pg_attribute where attrelid = 'public.v_negociations_totaux'::regclass and attnum > 0;
  perform pg_temp.egal(v, 'fournisseur_id,fournisseur,total,nb_a_negocier,surcout_a_negocier_an,surcout_a_negocier_an_moyen,nb_negociees,nb_fournisseurs_negocies,'
    || 'economies_an,economies_an_moyen,nb_sans_economies', 'NG-7 : colonnes de v_negociations_totaux');
  perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and 'security_invoker=true' = any (reloptions)
                         and relname in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')), 4, 'NG-7 : security_invoker');
end $$;

-- NG-6 : espace sans aucun groupe comparé : pas de mois couverts, montants qui en dépendent vides (l'écran dit « pas assez de données »).
select pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_hausses_calcul_surcout), 0, 'NG-6 : espace-c, aucun surcoût');
  perform pg_temp.egal(array[pg_temp.n('espace-c/REF-W', 'mois_couverts'), pg_temp.n('espace-c/REF-W', 'mois_couverts_avant'), pg_temp.n('espace-c/REF-W', 'quantite_an'),
                             pg_temp.n('espace-c/REF-W', 'economies_an'), pg_temp.n('espace-c/REF-W', 'economies_an_moyen')], array[null, null, null, null, null]::numeric[],
                       'NG-6 : espace-c, mois couverts et montants vides');
  perform pg_temp.egal(array[pg_temp.t('espace-c/REF-W', 'etat'), pg_temp.n('espace-c/REF-W', 'quantite_periode')::text], array['negociee', '20'], 'NG-6 : espace-c, la ligne reste');
  perform pg_temp.egal((select nb_sans_economies from public.v_negociations_totaux where total), 1, 'NG-6 : espace-c, une négociée sans économies');
end $$;

-- ------------------------------------------------------------------ NG-12 (relecture Fable de la PR 896) : prix moyen vide, décision remplacée, rapprochement (essai annulé)
reset role;
begin;
-- (a) Une négociée dont le prix moyen d'avant est vide : économies au prix moyen VIDES (jamais 0), comptées dans nb_sans_economies, la ligne reste.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions set prix_moyen_avant = null where decision_id = (select id from public.decisions_hausses where article_fournisseur_id = (select id from p49 where nom = 'espace-a/REF-TRE') and archive_le is null) and archive_le is null;
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(array[pg_temp.t('espace-a/REF-TRE', 'etat'), (pg_temp.n('espace-a/REF-TRE', 'economies_an'))::int::text], array['negociee', '500'], 'NG-12a : Treillis, la ligne reste négociée, économies au dernier prix 500');
  perform pg_temp.egal(pg_temp.n('espace-a/REF-TRE', 'economies_an_moyen'), null::numeric, 'NG-12a : prix moyen vide : économies au prix moyen VIDES (jamais 0)');
  perform pg_temp.egal(pg_temp.n('espace-a/REF-TRE', 'en_jeu_an_moyen'), null::numeric, 'NG-12a : en jeu au prix moyen vide aussi');
  perform pg_temp.egal((select nb_sans_economies from public.v_negociations_totaux where not total and fournisseur_id = pg_temp.id('espace-a/FO_D')), 1, 'NG-12a : comptée dans nb_sans_economies');
  perform pg_temp.egal((select economies_an_moyen from public.v_negociations_totaux where total), 720::numeric, 'NG-12a : total au prix moyen : seulement Ciment (Treillis vide ne compte pas 0)');
end $$;
-- (b) Une « refusée » dont la décision est ensuite remplacée (archivée) ne garde plus de surcoût ; tant que la décision est en cours, elle le garde (Q52).
do $$
declare v_dec uuid := pg_temp.dec('espace-a/REF-SAB');
begin
  perform set_config('app.resultat_par_fonction', 'oui', false);
  insert into public.resultats_decisions (decision_id, resultat, prix_avant, date_avant, prix_moyen_avant, mois_couverts_avant, saisi_par)
  select d.id, 'refuse', d.prix_decision, d.date_vue, 102, 12, 'alice-marqa@exemple.test' from public.decisions_hausses d where d.id = v_dec;
  perform set_config('app.resultat_par_fonction', '', false);
end $$;
do $$ begin
  perform pg_temp.egal(array[pg_temp.t('espace-a/REF-SAB', 'etat'), pg_temp.n('espace-a/REF-SAB', 'surcout_an')::int::text, pg_temp.n('espace-a/REF-SAB', 'surcout_an_moyen')::int::text], array['refusee', '400', '120'], 'NG-12b : refusée, décision en cours : le surcoût reste');
end $$;
reset role;
alter table public.decisions_hausses disable trigger ab_decisions_hausses_garde;
update public.decisions_hausses set archive_le = now() where article_fournisseur_id = (select id from p49 where nom = 'espace-a/REF-SAB') and archive_le is null;
alter table public.decisions_hausses enable trigger ab_decisions_hausses_garde;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.t('espace-a/REF-SAB', 'etat'), 'refusee', 'NG-12b : toujours « refusée » (la ligne reste)');
  perform pg_temp.egal(array[pg_temp.n('espace-a/REF-SAB', 'surcout_an'), pg_temp.n('espace-a/REF-SAB', 'surcout_an_moyen'), pg_temp.n('espace-a/REF-SAB', 'en_jeu_an'),
                             pg_temp.n('espace-a/REF-SAB', 'en_jeu_an_moyen')], array[null, null, null, null]::numeric[], 'NG-12b : décision remplacée : plus de surcoût');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-SAB', 'decision_archivee_le') is not null, true,
                       'NG-12b : decision_archivee_le rempli (la raison « décision remplacée » se lit dessus)');
  perform pg_temp.egal(pg_temp.t('espace-a/REF-SAB', 'genre_en_jeu'), 'surcout', 'NG-12b : le genre reste « surcoût »');
end $$;
reset role;
rollback;
set role porte;

-- ------------------------------------------------------------------ NG-11 (1) : isolement par espace
do $$ begin
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_resultats_decisions where note = 'Note MARQB' or designation like '%MARQ%'), 0, 'NG-11 : espace-a ne voit rien de b ni c');
  perform pg_temp.egal((select count(*)::int from public.resultats_decisions where id = pg_temp.id('espace-b/RES')), 0, 'NG-11 : la table non plus');
  perform pg_temp.doit_echouer(format('select pg_temp.noter(%L, ''obtenu'', 90, null, null)', pg_temp.dec('espace-b/REF-Z')), 'decision_introuvable');
  perform pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_negociations), 2, 'NG-11 : espace-b, ses 2 négociations');
  perform pg_temp.egal((select count(*)::int from public.v_negociations where fournisseur like 'Établissements%'), 0, 'NG-11 : espace-b ne voit pas a');
  perform pg_temp.entrer('', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_negociations) + (select count(*)::int from public.v_resultats_decisions)
                       + (select count(*)::int from public.v_negociations_a_traiter), 0, 'NG-11 : sans espace, rien');
end $$;
reset role;

-- ------------------------------------------------------------------ NG-8 : aucune vue existante touchée ; le gravillon terminé n'est pas « à traiter »
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass) !~ 'resultats_decisions' and pg_get_viewdef('public.v_hausses_cartes'::regclass) !~ 'resultats_decisions'
                       and pg_get_viewdef('public.v_hausses_calcul_surcout'::regclass) !~ 'resultats_decisions', true, 'NG-8 : les vues de 043 à 047 ne lisent pas les résultats');
  perform pg_temp.egal((select count(*)::int from pg_attribute where attrelid = 'public.v_hausses_cartes'::regclass and attnum > 0), 15, 'NG-8 : v_hausses_cartes, 15 colonnes (046)');
  perform pg_temp.egal((select count(*)::int from pg_attribute where attrelid = 'public.v_hausses_etat'::regclass and attname in ('resultat', 'prix_obtenu', 'date_fin')), 0,
                       'NG-8 : v_hausses_etat sans colonne de résultat');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select a_traiter from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('espace-a/REF-GVL')), false,
                       'NG-8 : gravillon terminé, 103 € pas au-dessus des 103 € décidés : pas à traiter (retour Q23 repoussé)');
end $$;
reset role;

-- ------------------------------------------------------------------ NG-9 : droits
do $$
declare v_role text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.resultats_decisions', 'SELECT') and has_table_privilege('porte', 'public.resultats_decisions', 'INSERT')
                       and has_column_privilege('porte', 'public.resultats_decisions', 'archive_le', 'UPDATE'), true, 'NG-9 : la porte lit, ajoute, archive');
  perform pg_temp.egal(has_column_privilege('porte', 'public.resultats_decisions', 'prix_obtenu', 'UPDATE') or has_table_privilege('porte', 'public.resultats_decisions', 'DELETE'),
                       false, 'NG-9 : la porte ne modifie rien d''autre et ne supprime pas');
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.resultats_decisions', 'SELECT'), true, 'NG-9 : ' || v_role || ' lit');
    perform pg_temp.egal(has_table_privilege(v_role, 'public.resultats_decisions', 'INSERT') or has_table_privilege(v_role, 'public.resultats_decisions', 'UPDATE'), false,
                         'NG-9 : ' || v_role || ' n''écrit pas');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE'), false,
                         'NG-9 : ' || v_role || ' ne note pas de résultat');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE'), true, 'NG-9 : la porte note');
  perform pg_temp.egal(has_function_privilege('public', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE')
                       or has_table_privilege('public', 'public.resultats_decisions', 'SELECT'), false, 'NG-9 : jamais public');
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_negociations', 'SELECT') and has_table_privilege(v_role, 'public.v_negociations_totaux', 'SELECT')
                         and has_table_privilege(v_role, 'public.v_negociations_a_traiter', 'SELECT') and has_table_privilege(v_role, 'public.v_resultats_decisions', 'SELECT'),
                         true, 'NG-9 : ' || v_role || ' lit les 4 vues');
    perform pg_temp.egal(has_function_privilege(v_role, 'public.liste_resultats_decision()', 'EXECUTE'), true, 'NG-9 : ' || v_role || ', la liste');
  end loop;
  perform pg_temp.egal(has_table_privilege('public', 'public.v_negociations', 'SELECT') or has_table_privilege('porte', 'public.v_negociations', 'INSERT'), false,
                       'NG-9 : vues ni public, ni écriture');
end $$;
-- indicateurs ne note pas (refus de droit) ; la porte, oui (essai annulé).
set role indicateurs;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, ''refuse'', null, null, null, ''alice-marqa@exemple.test'')',
                                      (select decision_id from public.v_negociations_a_traiter limit 1)), null);
end $$;
reset role;
begin;
set role porte;
do $$ begin
  perform pg_temp.noter((select decision_id from public.v_negociations_a_traiter limit 1), 'refuse', null, null, null);
end $$;
rollback;

-- ------------------------------------------------------------------ NG-10 : 048 rejouée ; retours arrière
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/048_resultats_negociation.sql
create temp table compte_avant as select (select count(*) from public.resultats_decisions) as n;
grant select on compte_avant to public;
do $$ begin
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
                           and c.relname in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')),
                       (select vues_048 from def_depart), 'NG-10 : 048 rejouée, mêmes vues');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
                           and c.relname not in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')),
                       (select autres_vues from def_depart), 'NG-10 : 048 rejouée, les autres vues intactes');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where relnamespace = 'public'::regnamespace and relname in ('resultats_decisions', 'v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux',
                                                                                      'v_resultats_decisions')), (select droits from def_depart), 'NG-10 : mêmes droits');
  perform pg_temp.egal((select prosrc from pg_proc where oid = 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)'::regprocedure),
                       (select fonction from def_depart), 'NG-10 : même fonction');
end $$;
-- 047-revenir REFUSE tant que 048 est installée.
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/047-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '047-revenir : la migration 048 est installée%') as revenir47_refuse \gset
\if :revenir47_refuse
\else
do $$ begin raise exception 'NG-10 : 047-revenir.sql aurait dû refuser (048 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_calcul_surcout') is not null and to_regclass('public.v_negociations') is not null, true, 'NG-10 : 047-revenir refusé, rien de retiré');
end $$;
-- 048-revenir retire les 4 vues et la fonction ; garde la table et ses lignes ; rejoué : rien.
\ir ../scripts/048-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_negociations') is null and to_regclass('public.v_negociations_a_traiter') is null and to_regclass('public.v_negociations_totaux') is null
                       and to_regclass('public.v_resultats_decisions') is null and to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)') is null,
                       true, 'NG-10 : 048-revenir retire les vues et la fonction');
  perform pg_temp.egal((select count(*) from public.resultats_decisions), (select n from compte_avant), 'NG-10 : la table et ses lignes restent');
  perform pg_temp.egal(has_table_privilege('porte', 'public.resultats_decisions', 'INSERT') or has_column_privilege('porte', 'public.resultats_decisions', 'archive_le', 'UPDATE'),
                       false, 'NG-10 : la porte n''écrit plus');
  perform pg_temp.egal(to_regprocedure('public.liste_resultats_decision()') is not null, true, 'NG-10 : la liste reste');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')), (select autres_vues from def_depart), 'NG-10 : les autres vues intactes');
end $$;
\ir ../scripts/048-revenir.sql
-- Sans 048, 047-revenir passe de nouveau (essai annulé).
begin;
\ir ../scripts/047-revenir.sql
do $$ begin perform pg_temp.egal(to_regclass('public.v_hausses_calcul_surcout') is null, true, 'NG-10 : sans 048, 047-revenir passe'); end $$;
rollback;
-- 048 rejouée : tout revient.
\ir ../migrations/048_resultats_negociation.sql
do $$ begin
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
                           and c.relname in ('v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions')),
                       (select vues_048 from def_depart), 'NG-10 : 048 rejouée, les vues reviennent');
  perform pg_temp.egal((select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
                         where relnamespace = 'public'::regnamespace and relname in ('resultats_decisions', 'v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux',
                                                                                      'v_resultats_decisions')), (select droits from def_depart), 'NG-10 : les droits reviennent');
  perform pg_temp.egal((select count(*) from public.resultats_decisions), (select n from compte_avant), 'NG-10 : mêmes lignes');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select array[economies_an, economies_an_moyen] from public.v_negociations_totaux where total), array[1700, 920]::numeric[], 'NG-10 : mêmes chiffres après le retour');
end $$;
reset role;

-- ------------------------------------------------------------------ NG-11 (2) : vitesse (espace-v : 3 fournisseurs × 104 factures × 6 lignes, 50 groupes, des négociations)
set role porte;
select pg_temp.entrer('espace-v', 'vera-marqv@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 3) s cross join generate_series(0, 3) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
do $$
declare a int; s int; g uuid; v uuid; q text := 'vera-marqv@exemple.test'; e record; i int := 0;
begin
  for a in 1..50 loop
    g := public.creer_article_reference('Groupe banc ' || a, 'sac', q);
    for s in 1..3 loop
      select x.id into v from public.articles_fournisseur x where x.reference = 'REF-' || s || '-' || a;
      if v is not null then perform public.valider_rapprochement(v, g, 1, q); end if;
    end loop;
  end loop;
  -- Des négociations : « À négocier » sur 60 articles en hausse, un résultat sur un sur trois.
  for e in select h.article_fournisseur_id, h.date_dernier, h.prix_dernier from public.v_hausses_etat h where h.en_hausse order by h.article_fournisseur_id limit 60 loop
    v := public.decider_hausse(e.article_fournisseur_id, 'a_negocier', e.date_dernier, e.prix_dernier, q);
    i := i + 1;
    if i % 3 = 0 then perform public.noter_resultat_decision(v, 'obtenu', round(e.prix_dernier * 0.9, 2), null, 'Note ' || i, q); end if;
    if i % 3 = 1 then perform public.noter_resultat_decision(v, 'refuse', null, null, null, q); end if;
  end loop;
end $$;
reset role;
analyze;
set role porte;
do $$
declare v_ms numeric; v_vue text; v_n int;
begin
  perform pg_temp.egal((select count(*) >= 300 from public.factures), true, 'NG-11 départ : au moins 300 factures');
  select count(*)::int into v_n from public.v_negociations;
  perform pg_temp.egal(v_n >= 30, true, 'NG-11 départ : au moins 30 négociations (trouvé ' || v_n || ')');
  foreach v_vue in array array['v_negociations', 'v_negociations_totaux', 'v_negociations_a_traiter', 'v_resultats_decisions'] loop
    v_ms := pg_temp.duree(format('select * from public.%I', v_vue));
    raise notice 'NG-11 : % lue en % ms (% négociations)', v_vue, v_ms, v_n;
    if v_ms >= 2000 then raise exception 'NG-11 : % trop lente (% ms, attendu < 2 000)', v_vue, v_ms; end if;
  end loop;
end $$;
-- Une ÉCRITURE : noter un résultat (refusé, puis obtenu qui archive le premier) sur un article « À négocier » du jeu à volume.
do $$
declare v_dec uuid; v_prix numeric; v_t0 timestamptz; v_ms numeric;
begin
  select a.decision_id, d.prix_decision into v_dec, v_prix from public.v_negociations_a_traiter a join public.decisions_hausses d on d.id = a.decision_id limit 1;
  v_t0 := clock_timestamp();
  perform public.noter_resultat_decision(v_dec, 'refuse', null, null, null, 'vera-marqv@exemple.test');
  v_ms := round((extract(epoch from clock_timestamp() - v_t0) * 1000)::numeric, 1);
  raise notice 'NG-11 : noter_resultat_decision (écriture, refusé) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'NG-11 : écriture trop lente (% ms, attendu < 2 000)', v_ms; end if;
  v_t0 := clock_timestamp();
  perform public.noter_resultat_decision(v_dec, 'obtenu', round(v_prix * 0.9, 2), null, 'Note banc', 'vera-marqv@exemple.test');
  v_ms := round((extract(epoch from clock_timestamp() - v_t0) * 1000)::numeric, 1);
  raise notice 'NG-11 : noter_resultat_decision (écriture, obtenu, archive le précédent) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'NG-11 : écriture trop lente (% ms, attendu < 2 000)', v_ms; end if;
end $$;
reset role;
