-- 46 : la période des Achats (migration 044, plan C8, décisions de Jérôme du 30/11/2026). Données INVENTÉES (espaces espace-a, espace-b ;
-- e-mails @exemple.test). Les factures sont datées PAR RAPPORT AU JOUR (table « jour ») : le test reste juste avec le temps. Exemples à partir de 100 €.
-- PE-0 : structure : liste fermée (12, 24), table au registre (source), une ligne par espace, garde, vues en security_invoker, droits (porte : lire,
--        ajouter, changer la période ; n8n et indicateurs : lire ; regler_periode_achats : porte SEULEMENT ; vues : les trois rôles, jamais public).
-- PE-1 : sans réglage, periode_mois() = 24 et v_reglages_achats rend UNE ligne à 24 ; sans espace : aucune ligne.
-- PE-2 : un achat d'il y a 18 mois compte dans le Poids € et les hausses à 24 mois ; plus après le réglage à 12.
-- PE-3 : refus : periode_inconnue (6, 36, rien), reglage_par_ecran (une autre voie que l'écran), qui_obligatoire ; insertion et modification directes
--        refusées (reglage_par_fonction) ; suppression refusée (socle).
-- PE-4 : n8n (robot_reflets) et indicateurs ne règlent pas ; la porte oui ; une ligne de journal par changement (« creation », puis « modification »
--        avec avant / après) ; même valeur : rien d'écrit.
-- PE-5 : isolement : le réglage d'un espace ne change pas l'autre.
-- PE-6 : surcoût : A acheté 100 € puis 110 € (50 unités sur la période), B (même groupe) dernier prix 100 € → écart 10 %, surcoût 250 € par an sur
--        24 mois (50 × 10 × 12 ÷ 24), 500 € sur 12 mois ; dépense, quantité et nombre d'achats de la période.
-- PE-7 : pas de surcoût pour le moins cher, un article seul dans son groupe, un article sans groupe, un article au même prix que le moins cher ;
--        à prix égal, le moins cher est celui du fournisseur au plus petit nom.
-- PE-8 : coefficient 2 : prix ramené en unité de référence (6 € net → 12 €), quantité ÷ 2.
-- PE-9 : v_hausses_a_traiter et decider_hausse : les cas du test 45 repassent (réglé à 12) ; ici, une décision à 24 mois.
-- PE-10 : 044 rejouée ne change rien ; scripts/044-revenir.sql remet 12 mois en dur, retire les vues et fonctions, garde la table et ses lignes ;
--         puis 043-revenir (dans cet ordre), 043 et 044 de nouveau : tout revient.
-- Depuis la migration 046 (30/11/2026) : ce test prouve 044 SEULE (surcoût divisé par la période). La base de départ porte 046 : elle est retirée
-- ici (scripts/046-revenir.sql) ; le surcoût de 046 (mois vraiment couverts) est prouvé par le test 47.
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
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
\ir ../scripts/049-revenir.sql
\ir ../scripts/048-revenir.sql
\ir ../scripts/047-revenir.sql
\ir ../scripts/046-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '120s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p46 (nom text primary key, id uuid);
grant select on jour to public;
grant select, insert, update on p46 to public;

-- ------------------------------------------------------------------ Les aides (recopiées du test 45, qui n'est pas modifié pour elles)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text)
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
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
create or replace function pg_temp.siret(p_siren text, p_debut text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || p_debut || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.accepter(p_f uuid, p_ag uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = p_ag, chantier_id = (select id from p46 where nom = 'CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_f;
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p46 where nom = p $$;
create or replace function pg_temp.carte(p text) returns public.v_hausses_cartes language sql as $$
  select * from public.v_hausses_cartes where article_fournisseur_id = pg_temp.id(p)
$$;
create or replace function pg_temp.regler(p_mois integer, p_qui text) returns text language sql as $$
  select format('select public.regler_periode_achats(%s, %L)', coalesce(p_mois::text, 'null'), p_qui)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ PE-0 : structure et droits
create or replace function pg_temp.droits_46() returns void language plpgsql as $$
declare v text := ''; r text; d text; v_vue text; v_f text := 'public.regler_periode_achats(integer, text, uuid)';
begin
  perform pg_temp.egal(public.liste_periodes_mois(), array[12, 24], 'PE-0 : liste des périodes');
  perform pg_temp.egal((select nature from pg_temp.registre() where nom_table = 'reglages_achats'), 'source', 'PE-0 : table au registre, source');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.reglages_achats'::regclass
                          and pg_get_constraintdef(oid) ~ 'periode_mois = ANY \(liste_periodes_mois\(\)\)'), 1, 'PE-0 : contrainte de liste sur periode_mois');
  perform pg_temp.egal((select indisunique from pg_index where indexrelid = 'public.reglages_achats_un_par_espace'::regclass), true, 'PE-0 : une ligne par espace');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.reglages_achats'::regclass and tgname = 'ab_reglages_achats_garde'), 1,
                       'PE-0 : la garde une seule fois');
  foreach v_vue in array array['v_reglages_achats', 'v_hausses_cartes', 'v_td_articles_poids', 'v_hausses_etat'] loop
    perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = v_vue
                            and 'security_invoker=true' = any (reloptions)), 1, 'PE-0 : ' || v_vue || ' en security_invoker');
    foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
      foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
        if has_table_privilege(r, 'public.' || v_vue, d) is distinct from (d = 'SELECT') then v := v || format(' %s/%s/%s', v_vue, r, d); end if;
      end loop;
    end loop;
    if has_table_privilege('public', 'public.' || v_vue, 'SELECT') then v := v || format(' %s/public', v_vue); end if;
  end loop;
  foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
    if has_table_privilege('porte', 'public.reglages_achats', d) is distinct from (d in ('SELECT', 'INSERT')) then v := v || ' table/porte/' || d; end if;
    foreach r in array array['robot_reflets', 'indicateurs'] loop
      if has_table_privilege(r, 'public.reglages_achats', d) is distinct from (d = 'SELECT') then v := v || format(' table/%s/%s', r, d); end if;
    end loop;
  end loop;
  if not has_column_privilege('porte', 'public.reglages_achats', 'periode_mois', 'UPDATE') then v := v || ' porte ne peut pas changer la période'; end if;
  if has_column_privilege('porte', 'public.reglages_achats', 'espace_id', 'UPDATE') then v := v || ' porte peut changer l''espace'; end if;
  if not has_function_privilege('porte', v_f, 'EXECUTE') then v := v || ' regler/porte'; end if;
  foreach r in array array['robot_reflets', 'indicateurs', 'public'] loop
    if has_function_privilege(r, v_f, 'EXECUTE') then v := v || ' regler/' || r; end if;
  end loop;
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    if not has_function_privilege(r, 'public.periode_mois()', 'EXECUTE') then v := v || ' periode_mois/' || r; end if;
  end loop;
  if v <> '' then raise exception 'PE-0 : droits faux :%', v; end if;
end $$;
grant execute on function pg_temp.droits_46() to public;
select pg_temp.droits_46();
do $$ begin
  -- Les deux vues de 035 et 043 gardent leurs colonnes (relecture Fable B1) : mêmes noms, même ordre.
  perform pg_temp.egal((select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.v_td_articles_poids'::regclass and attnum > 0),
                       'article_fournisseur_id,achete_ht_12_mois,nb_factures_12_mois,poids', 'PE-0 : colonnes de v_td_articles_poids');
  perform pg_temp.egal((select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.v_hausses_etat'::regclass and attnum > 0),
                       'article_fournisseur_id,nb_dates,date_premier,date_dernier,prix_premier,prix_dernier,variation_pct,article_reference_id,coefficient,'
                       || 'en_hausse,decision_id,decision,prix_decision,date_prix_decision,reference_decision,coefficient_decision,decide_par,decide_le,decide_par_ou,a_traiter',
                       'PE-0 : colonnes de v_hausses_etat');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass) ~ 'periode_mois' and pg_get_viewdef('public.v_td_articles_poids'::regclass) ~ 'periode_mois',
                       true, 'PE-0 : les deux vues lisent la période');
end $$;

-- ------------------------------------------------------------------ Le jeu de cas (espace-a)
-- Fournisseur ALPHA : A (groupe G : 25 à 100 € il y a 200 jours, 25 à 110 € il y a 30 jours), S (seul dans son groupe : 100 € puis 120 €),
--   N (sans groupe : 100 € puis 130 €), O (12 € il y a 540 jours, soit 18 mois, puis 13 € il y a 20 jours), D (groupe H, coefficient 1 : 5 à 10 €),
--   E (groupe T : 100 €).
-- Fournisseur BETA : B (groupe G : 10 à 100 € il y a 60 jours), C (groupe H, coefficient 2 : 20 à 6 € net, soit 12 € en unité de référence),
--   F (groupe T : 100 €, à égalité avec E), K (groupe T : 120 €).
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_j date := (select j from jour);
  v_sa text := pg_temp.siren('7460011'); v_sb text := pg_temp.siren('7460012');
  v_a text := 'Fournisseur ALPHA MARQA'; v_b text := 'Fournisseur BETA MARQA'; v_ag_a uuid; v_ag_b uuid; v_fa uuid; v_fb uuid; f uuid; r text;
begin
  select x.agence_id, x.entreprise_id into v_ag_a, v_fa from public.creer_agence_et_fournisseur(pg_temp.siret(v_sa, '000'), null, v_a, 'Agence A', 'Ville', v_qui) x;
  select x.agence_id, x.entreprise_id into v_ag_b, v_fb from public.creer_agence_et_fournisseur(pg_temp.siret(v_sb, '000'), null, v_b, 'Agence B', 'Ville', v_qui) x;
  insert into p46 values ('FA', v_fa), ('FB', v_fb),
    ('CH', public.creer_chantier('Chantier PERIODE MARQA', null, 'Client MARQA', 'Adresse MARQA', 1000, 'en_cours', null, null, v_qui));
  f := pg_temp.facture(v_a, v_sa, 'A-1', v_j - 200, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A MARQA', 25, 2500, 'sac'),
         pg_temp.ligne('REF-S', 'Produit S MARQA', 1, 100, 'sac'), pg_temp.ligne('REF-N', 'Produit N MARQA', 1, 100, 'sac')), 'facture');
  perform pg_temp.accepter(f, v_ag_a);
  f := pg_temp.facture(v_a, v_sa, 'A-2', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-A', 'Produit A MARQA', 25, 2750, 'sac'),
         pg_temp.ligne('REF-S', 'Produit S MARQA', 1, 120, 'sac'), pg_temp.ligne('REF-N', 'Produit N MARQA', 1, 130, 'sac'),
         pg_temp.ligne('REF-D', 'Produit D MARQA', 5, 50, 'sac'), pg_temp.ligne('REF-E', 'Produit E MARQA', 1, 100, 'sac')), 'facture');
  perform pg_temp.accepter(f, v_ag_a);
  f := pg_temp.facture(v_a, v_sa, 'A-VIEUX', v_j - 540, jsonb_build_array(pg_temp.ligne('REF-O', 'Produit O MARQA', 1, 12, 'sac')), 'facture');
  perform pg_temp.accepter(f, v_ag_a);
  f := pg_temp.facture(v_a, v_sa, 'A-3', v_j - 20, jsonb_build_array(pg_temp.ligne('REF-O', 'Produit O MARQA', 1, 13, 'sac')), 'facture');
  perform pg_temp.accepter(f, v_ag_a);
  f := pg_temp.facture(v_b, v_sb, 'B-1', v_j - 60, jsonb_build_array(pg_temp.ligne('REF-B', 'Produit B MARQA', 10, 1000, 'sac'),
         pg_temp.ligne('REF-C', 'Produit C MARQA', 20, 120, 'sac'), pg_temp.ligne('REF-F', 'Produit F MARQA', 1, 100, 'sac'),
         pg_temp.ligne('REF-K', 'Produit K MARQA', 1, 120, 'sac')), 'facture');
  perform pg_temp.accepter(f, v_ag_b);
  foreach r in array array['A', 'S', 'N', 'O', 'D', 'E'] loop
    insert into p46 select r, a.id from public.articles_fournisseur a where a.fournisseur_id = v_fa and a.reference = 'REF-' || r;
  end loop;
  foreach r in array array['B', 'C', 'F', 'K'] loop
    insert into p46 select r, a.id from public.articles_fournisseur a where a.fournisseur_id = v_fb and a.reference = 'REF-' || r;
  end loop;
  insert into p46 values ('G', public.creer_article_reference('Groupe G MARQA', 'sac', v_qui)), ('GS', public.creer_article_reference('Groupe S MARQA', 'sac', v_qui)),
                         ('H', public.creer_article_reference('Groupe H MARQA', 'sac', v_qui)), ('T', public.creer_article_reference('Groupe T MARQA', 'sac', v_qui));
  perform public.valider_rapprochement(pg_temp.id('A'), pg_temp.id('G'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('B'), pg_temp.id('G'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('S'), pg_temp.id('GS'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('D'), pg_temp.id('H'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('C'), pg_temp.id('H'), 2, v_qui);
  perform public.valider_rapprochement(pg_temp.id('E'), pg_temp.id('T'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('F'), pg_temp.id('T'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('K'), pg_temp.id('T'), 1, v_qui);
  perform pg_temp.egal((select count(*)::int from p46), 17, 'jeu : 17 noms (10 articles, 4 groupes, 2 fournisseurs, 1 chantier)');
end $$;

-- ------------------------------------------------------------------ PE-1 : 24 mois sans réglage ; rien sans espace
do $$ begin
  perform pg_temp.egal(public.periode_mois(), 24, 'PE-1 : 24 mois sans réglage');
  perform pg_temp.egal((select count(*)::int from public.v_reglages_achats), 1, 'PE-1 : une ligne');
  perform pg_temp.egal((select periode_mois from public.v_reglages_achats), 24, 'PE-1 : la ligne dit 24');
  perform pg_temp.egal((select count(*)::int from public.reglages_achats), 0, 'PE-1 : aucune ligne de réglage écrite');
  perform pg_temp.egal((select min(periode_mois) from public.v_hausses_cartes), 24, 'PE-1 : les cartes disent 24');
end $$;
select pg_temp.entrer('', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_reglages_achats), 0, 'PE-1 : sans espace, aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes), 0, 'PE-1 : sans espace, aucune carte');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ PE-2 (24 mois), PE-6, PE-7, PE-8 : les chiffres sur 24 mois
do $$
declare c public.v_hausses_cartes; v_j date := (select j from jour); e public.v_hausses_etat; v text;
begin
  -- PE-2 : O (acheté il y a 18 mois) : deux dates à 24 mois, 12 € → 13 €, en hausse ; ses 25 € comptent dans le Poids €.
  select * into e from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O');
  perform pg_temp.egal(e.nb_dates, 2, 'PE-2 : O, deux dates sur 24 mois');
  perform pg_temp.egal(e.date_premier, v_j - 540, 'PE-2 : O, premier prix il y a 18 mois');
  perform pg_temp.egal(e.en_hausse, true, 'PE-2 : O en hausse sur 24 mois');
  perform pg_temp.egal((select achete_ht_12_mois from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id('O')), 25::numeric,
                       'PE-2 : O, 12 € + 13 € dans le Poids € sur 24 mois');
  -- PE-6 : A, 110 € contre 100 € chez B ; 50 unités sur 24 mois → 250 € par an, 10 %.
  c := pg_temp.carte('A');
  perform pg_temp.egal(c.periode_mois, 24, 'PE-6 : A, période 24');
  perform pg_temp.egal(c.article_reference_id, pg_temp.id('G'), 'PE-6 : A, groupe G');
  perform pg_temp.egal(round(c.prix_dernier, 4), 110.0000, 'PE-6 : A, dernier prix 110 €');
  perform pg_temp.egal(c.quantite_periode, 50::numeric, 'PE-6 : A, 50 unités');
  perform pg_temp.egal(c.montant_periode, 5250::numeric, 'PE-6 : A, 5 250 € dépensés');
  perform pg_temp.egal(c.nb_achats_periode, 2, 'PE-6 : A, 2 achats');
  perform pg_temp.egal(c.article_moins_cher_id, pg_temp.id('B'), 'PE-6 : A, le moins cher est B');
  perform pg_temp.egal(c.fournisseur_moins_cher_id, pg_temp.id('FB'), 'PE-6 : A, fournisseur du moins cher');
  perform pg_temp.egal(c.fournisseur_moins_cher, 'Fournisseur BETA MARQA', 'PE-6 : A, nom du fournisseur du moins cher');
  perform pg_temp.egal(round(c.prix_moins_cher, 4), 100.0000, 'PE-6 : A, prix du moins cher 100 €');
  perform pg_temp.egal(c.date_moins_cher, v_j - 60, 'PE-6 : A, date du prix du moins cher');
  perform pg_temp.egal(c.ecart_moins_cher_pct, 10.00, 'PE-6 : A, écart 10 %');
  perform pg_temp.egal(c.surcout_an, 250.00, 'PE-6 : A, surcoût 250 € par an (50 × 10 × 12 ÷ 24)');
  -- PE-7 : B est le moins cher ; S seul dans son groupe ; N sans groupe ; E et F à égalité (100 €) ; K plus cher : le moins cher est E (ALPHA < BETA).
  foreach v in array array['B', 'S', 'N', 'E', 'F'] loop
    c := pg_temp.carte(v);
    perform pg_temp.egal(c.article_fournisseur_id is not null, true, 'PE-7 : ' || v || ' a une carte');
    perform pg_temp.egal(coalesce(c.article_moins_cher_id::text, c.fournisseur_moins_cher, c.prix_moins_cher::text, c.date_moins_cher::text,
                                  c.ecart_moins_cher_pct::text, c.surcout_an::text), null, 'PE-7 : ' || v || ', pas de moins cher ni de surcoût');
  end loop;
  perform pg_temp.egal((pg_temp.carte('N')).article_reference_id, null::uuid, 'PE-7 : N sans groupe');
  c := pg_temp.carte('K');
  perform pg_temp.egal(c.article_moins_cher_id, pg_temp.id('E'), 'PE-7 : K, à prix égal le moins cher est chez ALPHA (tri des noms)');
  perform pg_temp.egal(c.ecart_moins_cher_pct, 20.00, 'PE-7 : K, écart 20 %');
  perform pg_temp.egal(c.surcout_an, 10.00, 'PE-7 : K, 1 × 20 × 12 ÷ 24 = 10 €');
  -- PE-8 : C, 6 € net × coefficient 2 = 12 € l'unité de référence ; 20 unités ÷ 2 = 10 ; D (10 €) est le moins cher : 10 × 2 × 12 ÷ 24 = 10 €.
  c := pg_temp.carte('C');
  perform pg_temp.egal(round(c.prix_dernier, 4), 12.0000, 'PE-8 : C, prix en unité de référence');
  perform pg_temp.egal(c.quantite_periode, 10::numeric, 'PE-8 : C, quantité en unité de référence');
  perform pg_temp.egal(c.montant_periode, 120::numeric, 'PE-8 : C, dépense inchangée');
  perform pg_temp.egal(c.article_moins_cher_id, pg_temp.id('D'), 'PE-8 : C, le moins cher est D');
  perform pg_temp.egal(c.ecart_moins_cher_pct, 20.00, 'PE-8 : C, écart 20 %');
  perform pg_temp.egal(c.surcout_an, 10.00, 'PE-8 : C, surcoût 10 € par an');
  perform pg_temp.egal((pg_temp.carte('D')).quantite_periode, 5::numeric, 'PE-8 : D (coefficient 1), quantité telle quelle');
  -- Une carte par article de v_hausses_etat, pas plus.
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes), (select count(*)::int from public.v_hausses_etat), 'PE-6 : une carte par article');
end $$;

-- ------------------------------------------------------------------ PE-3 : refus
do $$ begin
  perform pg_temp.doit_echouer(pg_temp.regler(6, 'alice-marqa@exemple.test'), 'periode_inconnue');
  perform pg_temp.doit_echouer(pg_temp.regler(36, 'alice-marqa@exemple.test'), 'periode_inconnue');
  perform pg_temp.doit_echouer(pg_temp.regler(null, 'alice-marqa@exemple.test'), 'periode_inconnue');
  perform pg_temp.doit_echouer(pg_temp.regler(12, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(pg_temp.regler(12, 'pas une adresse'), 'qui_obligatoire');
  perform pg_temp.doit_echouer('insert into public.reglages_achats (periode_mois) values (12)', 'reglage_par_fonction');
  perform pg_temp.egal((select count(*)::int from public.reglages_achats), 0, 'PE-3 : rien écrit');
end $$;
select set_config('app.par_ou', 'n8n', false);
do $$ begin
  perform pg_temp.doit_echouer(pg_temp.regler(12, 'alice-marqa@exemple.test'), 'reglage_par_ecran');
end $$;
select set_config('app.par_ou', 'mcp_claude', false);
do $$ begin
  perform pg_temp.doit_echouer(pg_temp.regler(12, 'alice-marqa@exemple.test'), 'reglage_par_ecran');
end $$;
select set_config('app.par_ou', 'ecran', false);

-- ------------------------------------------------------------------ PE-4 : la porte règle, le journal ; PE-2 à 12 mois ; PE-6 à 12 mois
do $$
declare v_j bigint := (select count(*) from public.journal_modifications); v_id uuid; jl record; c public.v_hausses_cartes; e public.v_hausses_etat;
begin
  perform pg_temp.egal(public.regler_periode_achats(12, 'alice-marqa@exemple.test'), 12, 'PE-4 : réglé à 12');
  select id into v_id from public.reglages_achats;
  perform pg_temp.egal((select count(*)::int from public.reglages_achats), 1, 'PE-4 : une ligne');
  perform pg_temp.egal((select periode_mois || '/' || cree_par || '/' || par_ou from public.reglages_achats), '12/alice-marqa@exemple.test/ecran', 'PE-4 : la ligne');
  select * into jl from public.journal_modifications where table_nom = 'reglages_achats' and enregistrement_id = v_id and action = 'creation' and qui = 'alice-marqa@exemple.test';
  perform pg_temp.egal(jl.apres, '{"periode_mois": 12}'::jsonb, 'PE-4 : journal « creation », après');
  perform pg_temp.egal(jl.avant, null::jsonb, 'PE-4 : journal « creation », pas d''avant');
  perform pg_temp.egal(public.periode_mois(), 12, 'PE-4 : periode_mois() = 12');
  perform pg_temp.egal((select periode_mois from public.v_reglages_achats), 12, 'PE-4 : la vue dit 12');
  -- Même valeur : rien d'écrit.
  v_j := (select count(*) from public.journal_modifications);
  perform public.regler_periode_achats(12, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*) from public.journal_modifications), v_j, 'PE-4 : même valeur, pas de journal');
  -- PE-2 à 12 mois : O n'a plus qu'une date, plus en hausse, 13 € dans le Poids €.
  select * into e from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O');
  perform pg_temp.egal(e.nb_dates = 1 and not e.en_hausse and e.date_premier = (select j from jour) - 20, true, 'PE-2 : O, une seule date sur 12 mois');
  perform pg_temp.egal((select achete_ht_12_mois from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id('O')), 13::numeric,
                       'PE-2 : O, 13 € dans le Poids € sur 12 mois');
  -- PE-6 à 12 mois : mêmes 50 unités (les deux achats ont moins d'un an) : 50 × 10 × 12 ÷ 12 = 500 €.
  c := pg_temp.carte('A');
  perform pg_temp.egal(c.periode_mois = 12 and c.quantite_periode = 50 and c.surcout_an = 500.00, true, 'PE-6 : A, 500 € par an sur 12 mois');
end $$;
-- La modification directe est refusée, même par la porte (la garde).
do $$ begin
  perform pg_temp.doit_echouer('update public.reglages_achats set periode_mois = 24', 'reglage_par_fonction');
  perform pg_temp.doit_echouer('delete from public.reglages_achats', null);
  perform pg_temp.egal(public.periode_mois(), 12, 'PE-3 : toujours 12');
end $$;
-- Bob change d'avis (la porte pose app.utilisateur = la personne qui agit).
select pg_temp.entrer('espace-a', 'bob-marqa@exemple.test');
do $$
declare v_id uuid := (select id from public.reglages_achats); jl record;
begin
  perform pg_temp.egal(public.regler_periode_achats(24, 'bob-marqa@exemple.test'), 24, 'PE-4 : réglé à 24');
  perform pg_temp.egal((select id from public.reglages_achats), v_id, 'PE-4 : la même ligne');
  perform pg_temp.egal((select modifie_par from public.reglages_achats), 'bob-marqa@exemple.test', 'PE-4 : modifiée par bob');
  select * into jl from public.journal_modifications where table_nom = 'reglages_achats' and enregistrement_id = v_id and action = 'modification' and qui = 'bob-marqa@exemple.test';
  perform pg_temp.egal(jl.avant || jl.apres, '{"periode_mois": 24}'::jsonb, 'PE-4 : journal « modification »');
  perform pg_temp.egal(jl.avant, '{"periode_mois": 12}'::jsonb, 'PE-4 : journal, avant 12');
  perform pg_temp.egal((select count(*)::int from public.reglages_achats), 1, 'PE-4 : toujours une ligne');
end $$;
reset role;
-- n8n et indicateurs ne règlent pas (pas le droit d'exécuter ; pas d'écriture dans la table).
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.doit_echouer(pg_temp.regler(12, 'n8n@exemple.test'), null);
  perform pg_temp.doit_echouer('insert into public.reglages_achats (periode_mois) values (12)', null);
  perform pg_temp.egal((select periode_mois from public.v_reglages_achats), 24, 'PE-4 : n8n lit la période');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'indicateurs');
set role indicateurs;
do $$ begin
  perform pg_temp.doit_echouer(pg_temp.regler(12, 'indicateurs@exemple.test'), null);
  perform pg_temp.egal((select periode_mois from public.v_reglages_achats), 24, 'PE-4 : indicateurs lit la période');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes) > 0, true, 'PE-4 : indicateurs lit les cartes');
end $$;
reset role;

-- ------------------------------------------------------------------ PE-5 : isolement
set role porte;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal(public.periode_mois(), 24, 'PE-5 : espace-b, 24 sans réglage');
  perform public.regler_periode_achats(12, 'bob-marqb@exemple.test');
  perform pg_temp.egal(public.periode_mois(), 12, 'PE-5 : espace-b réglé à 12');
  perform pg_temp.egal((select count(*)::int from public.reglages_achats), 1, 'PE-5 : espace-b voit sa seule ligne');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_cartes where article_fournisseur_id in (select id from p46)), 0, 'PE-5 : pas les cartes de espace-a');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(public.periode_mois(), 24, 'PE-5 : espace-a reste à 24');
end $$;

-- ------------------------------------------------------------------ PE-9 : decider_hausse à 24 mois (O est en hausse seulement sur 24 mois)
do $$
declare e public.v_hausses_etat;
begin
  select * into e from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O');
  perform public.decider_hausse(e.article_fournisseur_id, 'acceptee', e.date_dernier, e.prix_dernier, 'alice-marqa@exemple.test');
  select * into e from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O');
  perform pg_temp.egal(e.decision = 'acceptee' and not e.a_traiter, true, 'PE-9 : O décidé sur 24 mois');
  -- Sur 12 mois, O n'est plus en hausse : decider_hausse refuse (pas_en_hausse).
  perform public.regler_periode_achats(12, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, %s, %L)', pg_temp.id('O'), 'a_negocier', (select j from jour) - 20, 13, 'alice-marqa@exemple.test'),
                               'pas_en_hausse');
  perform public.regler_periode_achats(24, 'alice-marqa@exemple.test');
end $$;
reset role;

-- ------------------------------------------------------------------ PE-10 : rejeu, retour arrière (044 puis 043), rejeu
create temp table avant_rejeu as
  select (select count(*) from public.reglages_achats) as n,
         md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_td_articles_poids'::regclass)
             || pg_get_viewdef('public.v_hausses_cartes'::regclass) || pg_get_viewdef('public.v_reglages_achats'::regclass)) as vues,
         md5(pg_get_functiondef('public.regler_periode_achats(integer, text, uuid)'::regprocedure) || pg_get_functiondef('public.periode_mois()'::regprocedure)) as f;
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/044_periode_achats.sql
select pg_temp.droits_46();
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.reglages_achats) = n from avant_rejeu), true, 'PE-10 : 044 rejouée n''écrit rien');
  perform pg_temp.egal((select md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_td_articles_poids'::regclass)
             || pg_get_viewdef('public.v_hausses_cartes'::regclass) || pg_get_viewdef('public.v_reglages_achats'::regclass)) = vues from avant_rejeu), true, 'PE-10 : mêmes vues');
  perform pg_temp.egal((select md5(pg_get_functiondef('public.regler_periode_achats(integer, text, uuid)'::regprocedure)
             || pg_get_functiondef('public.periode_mois()'::regprocedure)) = f from avant_rejeu), true, 'PE-10 : mêmes fonctions');
end $$;
-- pg_temp.carte rend le type de la vue : retirée avant le retour arrière (sinon « drop view » refuse).
drop function pg_temp.carte(text);
\ir ../scripts/044-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_cartes') is null and to_regclass('public.v_reglages_achats') is null, true, 'PE-10 : les deux vues retirées');
  perform pg_temp.egal(to_regprocedure('public.regler_periode_achats(integer, text, uuid)') is null and to_regprocedure('public.periode_mois()') is null, true,
                       'PE-10 : les deux fonctions retirées');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass) !~ 'periode_mois' and pg_get_viewdef('public.v_td_articles_poids'::regclass) !~ 'periode_mois',
                       true, 'PE-10 : les deux vues reviennent à 12 mois en dur');
  perform pg_temp.egal((select (select count(*) from public.reglages_achats) = n from avant_rejeu), true, 'PE-10 : la table et ses lignes gardées');
  perform pg_temp.egal(to_regprocedure('public.liste_periodes_mois()') is not null, true, 'PE-10 : la liste gardée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.reglages_achats', 'INSERT') or has_column_privilege('porte', 'public.reglages_achats', 'periode_mois', 'UPDATE'),
                       false, 'PE-10 : la porte n''écrit plus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.reglages_achats', 'SELECT'), true, 'PE-10 : la porte lit encore');
end $$;
-- Après le retour arrière, espace-a voit de nouveau 12 mois en dur : O n'a plus qu'une date.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select nb_dates from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O')), 1, 'PE-10 : 12 mois en dur après le retour arrière');
end $$;
reset role;
\ir ../scripts/044-revenir.sql
\ir ../scripts/043-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_etat') is null, true, 'PE-10 : 043-revenir après 044-revenir');
end $$;
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
select pg_temp.droits_46();
do $$ begin
  perform pg_temp.egal((select md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_td_articles_poids'::regclass)
             || pg_get_viewdef('public.v_hausses_cartes'::regclass) || pg_get_viewdef('public.v_reglages_achats'::regclass)) = vues from avant_rejeu), true,
                       'PE-10 : 043 et 044 rejouées après les retours arrière : mêmes vues');
  perform pg_temp.egal((select (select count(*) from public.reglages_achats) = n from avant_rejeu), true, 'PE-10 : rien perdu');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(public.periode_mois(), 24, 'PE-10 : le réglage de espace-a revient (24)');
  perform pg_temp.egal((select nb_dates from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('O')), 2, 'PE-10 : de nouveau 24 mois');
end $$;
reset role;
-- 043-revenir seul, 044 encore posée : v_hausses_cartes part avec v_hausses_etat (sinon « drop view » refuse) ; 043 et 044 rejouées remettent tout.
\ir ../scripts/043-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_cartes') is null and to_regclass('public.v_hausses_etat') is null, true, 'PE-10 : 043-revenir retire aussi les cartes');
end $$;
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
select pg_temp.droits_46();
