-- 45 : les hausses traitées (migration 043, idée 13, proposition A du 30/11/2026). Données INVENTÉES (espaces espace-a, espace-b, espace-c ;
-- e-mails @exemple.test). Les factures sont datées PAR RAPPORT AU JOUR (table « jour ») : le test reste juste avec le temps.
-- H-1 : structure : liste fermée, table, index unique, registre (source), vues en security_invoker, droits (porte : lire, ajouter, archiver ;
--       n8n et indicateurs : lire ; decider_hausse : porte SEULEMENT ; vues : les trois rôles, jamais public).
-- H-2 : v_hausses_etat : prix du jour pondéré par les quantités, en unité de référence quand l'article est rapproché, 12 mois (une ligne plus vieille
--       ne compte pas), variation, en hausse (2 dates et +0,05 % ou plus), à traiter sans décision ; une baisse et une seule date : ni l'un ni l'autre.
-- H-3 : decider_hausse écrit UNE ligne (prix, date, référence et coefficient LUS dans la base, qui, par où, heure de la base), le journal « creation » ;
--       l'article n'est plus à traiter ; v_hausses_a_traiter (poids A) le montre avant, plus après.
-- H-4 : refus : qui_obligatoire, decision_inconnue, article_introuvable, pas_en_hausse (baisse, une seule date), prix_change (prix ou date différents) ;
--       tolérance de 0,0001 sur le prix arrondi à 4 décimales.
-- H-5 : double clic (même choix, pas à traiter) : même identifiant, rien d'écrit, pas de journal.
-- H-6 : changer d'avis : l'ancienne décision archivée (par la personne), la nouvelle la remplace (remplace_id), journal « archiver » ; une seule en cours.
-- H-7 : le prix remonte après la décision : de nouveau à traiter ; une baisse ensuite (toujours en hausse sur 12 mois) : plus à traiter.
-- H-8 : le rapprochement change (référence posée après la décision) : de nouveau à traiter, même si le prix ramené ne monte pas.
-- H-9 : gardes de la table : insertion directe refusée (decision_par_bouton) ; modification refusée (decision_figee) ; archivage direct refusé ;
--       désarchiver refusé ; suppression refusée (socle).
-- H-10 : isolement entre espaces : rien vu, décider l'article d'un autre espace → article_introuvable ; sans espace : rien.
-- H-11 : n8n (robot_reflets) et indicateurs ne décident pas et n'écrivent pas dans la table ; la porte lit les trois vues.
-- H-12 : vitesse (jeu à volume, espace-c) : v_hausses_a_traiter en moins de 500 ms, decider_hausse en moins d'1 s.
-- H-13 : 043 rejouée ne change rien (lignes, droits, définition des vues) ; scripts/043-revenir.sql retire vues et fonction, garde la table et ses
--        lignes, retire l'écriture à la porte ; rejouable ; 043 rejouée ensuite remet tout.
-- H-14 : deux connexions pour de vrai (dblink, si le compte des tests peut l'installer) : deux décisions simultanées du même article passent l'une
--        après l'autre (verrou consultatif) : une seule en cours, l'autre archivée, jamais d'erreur d'unicité.
-- H-2 bis : « la fenêtre de 12 mois a glissé au-delà du prix décidé » (date_premier > date_vue) : une vieille décision posée à la main, puis annulée.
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
-- La fenêtre de 12 mois de ce test : la période des Achats (044, 24 mois sans réglage) est réglée à 12 dans les trois espaces.
select pg_temp.regler_periode(e, 12) from unnest(array['espace-a', 'espace-b', 'espace-c']) e;
set lock_timeout = '20s';
set statement_timeout = '120s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table h45 (nom text primary key, id uuid);
grant select on jour to public;
grant select, insert, update on h45 to public;

-- ------------------------------------------------------------------ Les aides (facture, siret et lot recopiés du test 41, qui n'est pas modifié)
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
-- accepter(facture) : la décision d'une personne (comme peupler).
create or replace function pg_temp.accepter(p_f uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = (select id from h45 where nom = 'AG'), chantier_id = (select id from h45 where nom = 'CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_f;
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from h45 where nom = p $$;
create or replace function pg_temp.etat(p text) returns public.v_hausses_etat language sql as $$
  select * from public.v_hausses_etat where article_fournisseur_id = pg_temp.id(p)
$$;
create or replace function pg_temp.duree(p_sql text) returns numeric language plpgsql as $$
declare t0 timestamptz; v numeric; i int; n bigint;
begin
  -- Le MEILLEUR de 5 passages : une machine chargée ne fait qu'AJOUTER du temps ; une lecture vraiment lente l'est à chacun des 5.
  for i in 1..5 loop
    t0 := clock_timestamp();
    execute format('select count(*) from (%s offset 0) x', p_sql) into n;
    v := least(v, extract(epoch from clock_timestamp() - t0) * 1000);   -- least ignore le NULL du départ
  end loop;
  return round(v, 1);
end $$;
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette du test 41) : ~50 articles par fournisseur, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := 'carl-marqc@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQC', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74500' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc MARQC ' || s;
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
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
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l, 'facture');
    update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
  end loop;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ H-1 : structure et droits
create or replace function pg_temp.droits_h45() returns void language plpgsql as $$
declare v text := ''; r text; d text; v_vue text; v_f text := 'public.decider_hausse(uuid, text, date, numeric, text, uuid)';
begin
  perform pg_temp.egal(public.liste_decisions_hausse(), array['acceptee', 'a_negocier', 'changer_fournisseur'], 'H-1 : liste des décisions');
  perform pg_temp.egal((select nature from pg_temp.registre() where nom_table = 'decisions_hausses'), 'source', 'H-1 : table au registre, source');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.decisions_hausses'::regclass
                          and pg_get_constraintdef(oid) ~ 'decision = ANY \(liste_decisions_hausse\(\)\)'), 1, 'H-1 : contrainte de liste sur decision');
  perform pg_temp.egal((select indisunique from pg_index where indexrelid = 'public.decisions_hausses_une_en_cours'::regclass), true, 'H-1 : une en cours par article');
  foreach v_vue in array array['v_hausses_etat', 'v_hausses_a_traiter', 'v_decisions_hausses'] loop
    perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = v_vue
                            and 'security_invoker=true' = any (reloptions)), 1, 'H-1 : ' || v_vue || ' en security_invoker');
    foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
      foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
        if has_table_privilege(r, 'public.' || v_vue, d) is distinct from (d = 'SELECT') then v := v || format(' %s/%s/%s', v_vue, r, d); end if;
      end loop;
    end loop;
    if has_table_privilege('public', 'public.' || v_vue, 'SELECT') then v := v || format(' %s/public', v_vue); end if;
  end loop;
  foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
    if has_table_privilege('porte', 'public.decisions_hausses', d) is distinct from (d in ('SELECT', 'INSERT')) then v := v || ' table/porte/' || d; end if;
    foreach r in array array['robot_reflets', 'indicateurs'] loop
      if has_table_privilege(r, 'public.decisions_hausses', d) is distinct from (d = 'SELECT') then v := v || format(' table/%s/%s', r, d); end if;
    end loop;
  end loop;
  if not has_column_privilege('porte', 'public.decisions_hausses', 'archive_le', 'UPDATE') then v := v || ' porte ne peut pas archiver'; end if;
  if has_column_privilege('porte', 'public.decisions_hausses', 'decision', 'UPDATE') then v := v || ' porte peut changer decision'; end if;
  if not has_function_privilege('porte', v_f, 'EXECUTE') then v := v || ' decider_hausse/porte'; end if;
  foreach r in array array['robot_reflets', 'indicateurs', 'public'] loop
    if has_function_privilege(r, v_f, 'EXECUTE') then v := v || ' decider_hausse/' || r; end if;
  end loop;
  if v <> '' then raise exception 'H-1 : droits faux :%', v; end if;
end $$;
grant execute on function pg_temp.droits_h45() to public;
select pg_temp.droits_h45();
do $$ begin
  -- La règle « la fenêtre a glissé » est dans la vue (essayée pour de vrai en H-2 bis).
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass) ~ 'date_premier > d\.date_vue', true, 'H-1 : règle de la fenêtre glissée');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.decisions_hausses'::regclass and tgname = 'ab_decisions_hausses_garde'), 1,
                       'H-1 : la garde une seule fois');
end $$;

-- ------------------------------------------------------------------ Le jeu de cas (espace-a), et peupler pour espace-b
set role porte;
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7450002');
grant select on ids_b to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_j date := (select j from jour);
  v_s text := pg_temp.siren('7450011'); v_four text := 'Fournisseur HAUSSE MARQA'; v_ag uuid; v_four_id uuid; f uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four_id from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, v_four, 'Agence Nord', 'Ville', v_qui) a;
  insert into h45 values ('AG', v_ag), ('FOUR', v_four_id),
    ('CH', public.creer_chantier('Chantier HAUSSE MARQA', null, 'Client MARQA', 'Adresse MARQA', 1000, 'en_cours', null, null, v_qui));
  -- X : 1000 € pour 100 (10 €) il y a 100 jours ; 600 € + 700 € pour 2 × 50 le même jour il y a 50 jours (12 € et 14 €, soit 13 € pondéré).
  -- Rapproché avec un coefficient 2 : prix en unité de référence 20 € puis 26 € (+30 %). Une ligne de plus d'un an (1 €) ne compte pas.
  -- Y : 20 € puis 15 € (baisse). U : une seule date. Z : 5 € puis 6 € (+20 %), pas rapproché. V : 1 ligne vieille (5 €), puis 10 € et 20 €.
  f := pg_temp.facture(v_four, v_s, 'H-1', v_j - 100, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 100, 1000, 'sac'),
         pg_temp.ligne('REF-Y', 'Produit Y MARQA', 10, 200, 'sac'), pg_temp.ligne('REF-U', 'Produit U MARQA', 1, 10, 'sac'),
         pg_temp.ligne('REF-Z', 'Produit Z MARQA', 10, 50, 'sac'), pg_temp.ligne('REF-V', 'Produit V MARQA', 1, 10, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  f := pg_temp.facture(v_four, v_s, 'H-2', v_j - 50, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 50, 600, 'sac'),
         pg_temp.ligne('REF-X', 'Produit X MARQA', 50, 700, 'sac'), pg_temp.ligne('REF-Y', 'Produit Y MARQA', 10, 150, 'sac'),
         pg_temp.ligne('REF-Z', 'Produit Z MARQA', 10, 60, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  f := pg_temp.facture(v_four, v_s, 'H-VIEUX', v_j - 400, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 1, 'sac'),
         pg_temp.ligne('REF-V', 'Produit V MARQA', 1, 5, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  f := pg_temp.facture(v_four, v_s, 'H-3', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-V', 'Produit V MARQA', 1, 20, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  insert into h45 select 'X' || '', id from public.articles_fournisseur where fournisseur_id = v_four_id and reference = 'REF-X';
  insert into h45 select r, a.id from public.articles_fournisseur a cross join unnest(array['Y', 'U', 'Z', 'V']) r
   where a.fournisseur_id = v_four_id and a.reference = 'REF-' || r;
  insert into h45 values ('REFX', public.creer_article_reference('Référence X MARQA', 'm2', v_qui)),
                         ('REFZ', public.creer_article_reference('Référence Z MARQA', 'm2', v_qui));
  perform public.valider_rapprochement(pg_temp.id('X'), pg_temp.id('REFX'), 2, v_qui);
end $$;

-- ------------------------------------------------------------------ H-2 : l'état des hausses
do $$
declare e public.v_hausses_etat; v_j date := (select j from jour);
begin
  e := pg_temp.etat('X');
  perform pg_temp.egal(e.nb_dates, 2, 'H-2 : X, deux dates (la ligne de plus d''un an ne compte pas)');
  perform pg_temp.egal(round(e.prix_premier, 4), 20.0000, 'H-2 : X, premier prix en unité de référence (10 € × 2)');
  perform pg_temp.egal(round(e.prix_dernier, 4), 26.0000, 'H-2 : X, dernier prix pondéré par les quantités (12 € et 14 €, × 2)');
  perform pg_temp.egal(e.variation_pct, 30.00, 'H-2 : X, +30 %');
  perform pg_temp.egal(e.date_dernier, v_j - 50, 'H-2 : X, date du dernier prix');
  perform pg_temp.egal(e.article_reference_id, pg_temp.id('REFX'), 'H-2 : X, référence');
  perform pg_temp.egal(e.coefficient, 2::numeric, 'H-2 : X, coefficient');
  perform pg_temp.egal(e.en_hausse and e.a_traiter and e.decision_id is null, true, 'H-2 : X en hausse, à traiter, sans décision');
  e := pg_temp.etat('Y');
  perform pg_temp.egal(e.variation_pct, -25.00, 'H-2 : Y en baisse');
  perform pg_temp.egal(e.en_hausse or e.a_traiter, false, 'H-2 : Y ni en hausse ni à traiter');
  e := pg_temp.etat('U');
  perform pg_temp.egal(e.nb_dates = 1 and e.variation_pct is null and not e.en_hausse and not e.a_traiter, true, 'H-2 : U, une seule date');
  e := pg_temp.etat('Z');
  perform pg_temp.egal(e.variation_pct = 20.00 and e.en_hausse and e.a_traiter and e.article_reference_id is null, true, 'H-2 : Z, +20 %, pas rapproché');
  e := pg_temp.etat('V');
  perform pg_temp.egal(round(e.prix_premier, 4) = 10 and e.date_premier = v_j - 100, true, 'H-2 : V, la ligne vieille ne compte pas');
  -- Poids A : X (la plus grosse dépense) est dans v_hausses_a_traiter, avec ses noms.
  perform pg_temp.egal((select fournisseur || ' / ' || designation || ' / ' || libelle_reference from public.v_hausses_a_traiter where article_fournisseur_id = pg_temp.id('X')),
                       'Fournisseur HAUSSE MARQA / Produit X MARQA / Référence X MARQA', 'H-2 : X à traiter (poids A), avec ses noms');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_a_traiter where poids <> 'A' or not (article_fournisseur_id in (select id from h45))), 0,
                       'H-2 : seulement des articles de poids A de cet espace');
end $$;

-- ------------------------------------------------------------------ H-2 bis : la fenêtre de 12 mois a glissé au-delà du prix décidé (date_premier > date_vue)
-- Une vieille décision posée à la main (sous le réglage de decider_hausse, hors du rôle porte), puis annulée : on ne change pas l'heure de la base.
-- Z : en hausse (5 € → 6 €, premier prix il y a 100 jours). Décision « acceptée » au même prix de 6 €, rien d'autre ne change.
reset role;
begin;
do $$
declare v_j date := (select j from jour);
begin
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values (pg_temp.id('Z'), 'acceptee', 6, v_j - 200, null, null, 'alice-marqa@exemple.test');
  perform set_config('app.hausse_par_fonction', '', true);
  perform pg_temp.egal((pg_temp.etat('Z')).a_traiter, true, 'H-2 bis : décision vue avant le début de la fenêtre : à traiter de nouveau');
  perform pg_temp.egal((pg_temp.etat('Z')).decision, 'acceptee', 'H-2 bis : la décision reste lisible (phrase « période sortie des 12 mois »)');
end $$;
rollback;
begin;
do $$
declare v_j date := (select j from jour);
begin
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values (pg_temp.id('Z'), 'acceptee', 6, v_j - 50, null, null, 'alice-marqa@exemple.test');
  perform set_config('app.hausse_par_fonction', '', true);
  perform pg_temp.egal((pg_temp.etat('Z')).a_traiter, false, 'H-2 bis : même décision vue dans la fenêtre : rien à revoir');
end $$;
rollback;
set role porte;

-- ------------------------------------------------------------------ H-3 : décider
do $$
declare v_id uuid; d public.decisions_hausses; v_j date := (select j from jour); v_journal int := (select count(*) from public.journal_modifications);
begin
  v_id := public.decider_hausse(pg_temp.id('X'), 'a_negocier', v_j - 50, 26, 'alice-marqa@exemple.test');
  insert into h45 values ('D1', v_id);
  select * into d from public.decisions_hausses where id = v_id;
  perform pg_temp.egal(d.decision, 'a_negocier', 'H-3 : décision');
  perform pg_temp.egal(round(d.prix_decision, 4), 26.0000, 'H-3 : prix lu dans la base');
  perform pg_temp.egal(d.date_vue, v_j - 50, 'H-3 : date lue dans la base');
  perform pg_temp.egal(d.article_reference_id, pg_temp.id('REFX'), 'H-3 : référence lue dans la base');
  perform pg_temp.egal(d.coefficient_decision, 2::numeric, 'H-3 : coefficient lu dans la base');
  perform pg_temp.egal(d.decide_par, 'alice-marqa@exemple.test', 'H-3 : qui');
  perform pg_temp.egal(d.par_ou, 'ecran', 'H-3 : par où');
  perform pg_temp.egal(d.remplace_id is null and d.archive_le is null and d.decide_le is not null, true, 'H-3 : en cours, heure de la base');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'decisions_hausses' and action = 'creation' and enregistrement_id = v_id), 1,
                       'H-3 : journal « creation »');
  perform pg_temp.egal((select count(*) from public.journal_modifications) > v_journal, true, 'H-3 : le journal a grandi');
  perform pg_temp.egal((pg_temp.etat('X')).a_traiter, false, 'H-3 : X n''est plus à traiter');
  perform pg_temp.egal((pg_temp.etat('X')).decision, 'a_negocier', 'H-3 : la décision en cours se lit dans la vue');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_a_traiter where article_fournisseur_id = pg_temp.id('X')), 0, 'H-3 : X sorti des hausses à traiter');
  perform pg_temp.egal((select decision from public.v_decisions_hausses where id = v_id), 'a_negocier', 'H-3 : l''historique la montre');
end $$;

-- ------------------------------------------------------------------ H-4 : les refus
do $$
declare v_j date := (select j from jour); v_x uuid := pg_temp.id('X');
begin
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26, %L)', v_x, 'acceptee', v_j - 50, ' '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26, %L)', v_x, 'peut_etre', v_j - 50, 'alice-marqa@exemple.test'), 'decision_inconnue');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26, %L)', v_x, null, v_j - 50, 'alice-marqa@exemple.test'), 'decision_inconnue');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26, %L)', gen_random_uuid(), 'acceptee', v_j - 50, 'alice-marqa@exemple.test'), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 15, %L)', pg_temp.id('Y'), 'acceptee', v_j - 50, 'alice-marqa@exemple.test'), 'pas_en_hausse');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 10, %L)', pg_temp.id('U'), 'acceptee', v_j - 100, 'alice-marqa@exemple.test'), 'pas_en_hausse');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 25, %L)', v_x, 'acceptee', v_j - 50, 'alice-marqa@exemple.test'), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26.0002, %L)', v_x, 'acceptee', v_j - 50, 'alice-marqa@exemple.test'), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 26, %L)', v_x, 'acceptee', v_j - 51, 'alice-marqa@exemple.test'), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, null, 26, %L)', v_x, 'acceptee', 'alice-marqa@exemple.test'), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, null, %L)', v_x, 'acceptee', v_j - 50, 'alice-marqa@exemple.test'), 'prix_change');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), 1, 'H-4 : aucun refus n''écrit de ligne');
end $$;

-- ------------------------------------------------------------------ H-5 : double clic (prix vu avec 26.00004 : dans la tolérance)
do $$
declare v_j date := (select j from jour); v_journal bigint := (select count(*) from public.journal_modifications); v_id uuid;
begin
  v_id := public.decider_hausse(pg_temp.id('X'), 'a_negocier', v_j - 50, 26.00004, 'bob-marqa@exemple.test');
  perform pg_temp.egal(v_id, pg_temp.id('D1'), 'H-5 : même décision rendue');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), 1, 'H-5 : rien d''écrit');
  perform pg_temp.egal((select count(*) from public.journal_modifications), v_journal, 'H-5 : pas de journal');
  perform pg_temp.egal((select decide_par from public.decisions_hausses where id = v_id), 'alice-marqa@exemple.test', 'H-5 : toujours la décision d''Alice');
end $$;

-- ------------------------------------------------------------------ H-6 : changer d'avis (une autre personne)
select pg_temp.entrer('espace-a', 'bob-marqa@exemple.test');
do $$
declare v_j date := (select j from jour); v_id uuid; a public.decisions_hausses; n public.decisions_hausses;
begin
  v_id := public.decider_hausse(pg_temp.id('X'), 'changer_fournisseur', v_j - 50, 26, 'bob-marqa@exemple.test');
  insert into h45 values ('D2', v_id);
  select * into a from public.decisions_hausses where id = pg_temp.id('D1');
  select * into n from public.decisions_hausses where id = v_id;
  perform pg_temp.egal(a.archive_le is not null and a.archive_par = 'bob-marqa@exemple.test', true, 'H-6 : l''ancienne archivée par la personne');
  perform pg_temp.egal(a.decision, 'a_negocier', 'H-6 : l''ancienne garde son choix');
  perform pg_temp.egal(n.remplace_id, pg_temp.id('D1'), 'H-6 : la nouvelle remplace l''ancienne');
  perform pg_temp.egal(n.decision || ' ' || n.decide_par, 'changer_fournisseur bob-marqa@exemple.test', 'H-6 : la nouvelle');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = pg_temp.id('X') and archive_le is null), 1, 'H-6 : une seule en cours');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'decisions_hausses' and action = 'archiver' and enregistrement_id = pg_temp.id('D1')), 1,
                       'H-6 : journal « archiver »');
  perform pg_temp.egal((select count(*)::int from public.v_decisions_hausses where article_fournisseur_id = pg_temp.id('X')), 2, 'H-6 : l''historique garde les deux');
  perform pg_temp.egal((pg_temp.etat('X')).decide_par, 'bob-marqa@exemple.test', 'H-6 : la vue montre la décision de Bob');
end $$;

-- ------------------------------------------------------------------ H-7 : le prix remonte, puis baisse
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_j date := (select j from jour); f uuid; e public.v_hausses_etat;
begin
  f := pg_temp.facture('Fournisseur HAUSSE MARQA', pg_temp.siren('7450011'), 'H-4', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 10, 150, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  e := pg_temp.etat('X');
  perform pg_temp.egal(round(e.prix_dernier, 4), 30.0000, 'H-7 : nouveau prix (15 € × 2)');
  perform pg_temp.egal(e.a_traiter, true, 'H-7 : le prix a remonté : de nouveau à traiter');
  perform pg_temp.egal(round(e.prix_decision, 4) || ' ' || e.decision, '26.0000 changer_fournisseur', 'H-7 : la vue garde la décision d''avant (pour la phrase)');
  -- Même choix, mais à traiter : une nouvelle décision est écrite.
  insert into h45 values ('D3', public.decider_hausse(pg_temp.id('X'), 'changer_fournisseur', v_j - 10, 30, 'alice-marqa@exemple.test'));
  perform pg_temp.egal(pg_temp.id('D3') is distinct from pg_temp.id('D2'), true, 'H-7 : même choix sur une hausse à traiter : nouvelle décision');
  perform pg_temp.egal((pg_temp.etat('X')).a_traiter, false, 'H-7 : traité de nouveau');
  f := pg_temp.facture('Fournisseur HAUSSE MARQA', pg_temp.siren('7450011'), 'H-5', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 10, 125, 'sac')), 'facture');
  perform pg_temp.accepter(f);
  e := pg_temp.etat('X');
  perform pg_temp.egal(e.en_hausse and not e.a_traiter, true, 'H-7 : une baisse sous le prix décidé (toujours en hausse sur 12 mois) : pas à traiter');
end $$;

-- ------------------------------------------------------------------ H-8 : le rapprochement change après la décision
do $$
declare v_j date := (select j from jour); e public.v_hausses_etat;
begin
  insert into h45 values ('DZ', public.decider_hausse(pg_temp.id('Z'), 'acceptee', v_j - 50, 6, 'alice-marqa@exemple.test'));
  perform pg_temp.egal((pg_temp.etat('Z')).a_traiter, false, 'H-8 : Z traité');
  perform public.valider_rapprochement(pg_temp.id('Z'), pg_temp.id('REFZ'), 0.5, 'alice-marqa@exemple.test');
  e := pg_temp.etat('Z');
  perform pg_temp.egal(round(e.prix_dernier, 4), 3.0000, 'H-8 : prix ramené (6 € × 0,5), plus bas que le prix décidé');
  perform pg_temp.egal(e.a_traiter, true, 'H-8 : la référence a changé : de nouveau à traiter');
  perform pg_temp.egal(public.decider_hausse(pg_temp.id('Z'), 'acceptee', v_j - 50, 3, 'alice-marqa@exemple.test') is distinct from pg_temp.id('DZ'), true,
                       'H-8 : même choix : nouvelle décision avec la nouvelle référence');
  perform pg_temp.egal((select article_reference_id from public.decisions_hausses where article_fournisseur_id = pg_temp.id('Z') and archive_le is null), pg_temp.id('REFZ'),
                       'H-8 : la référence écrite');
end $$;

-- ------------------------------------------------------------------ H-9 : les gardes de la table
do $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.doit_echouer(format('insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values (%L, %L, 1, %L, %L)',
                                      pg_temp.id('V'), 'acceptee', v_j - 30, 'alice-marqa@exemple.test'), 'decision_par_bouton');
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set archive_le = now() where id = %L', pg_temp.id('D3')), 'decision_figee');
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set archive_le = null where id = %L', pg_temp.id('D1')), null);
  perform pg_temp.doit_echouer(format('delete from public.decisions_hausses where id = %L', pg_temp.id('D1')), null);
  -- Même avec le réglage de l'archivage posé à la main : seul archive_le peut bouger.
  perform set_config('app.archivage_hausse', pg_temp.id('D3')::text, true);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set archive_le = now(), prix_decision = 1 where id = %L', pg_temp.id('D3')), null);
  perform set_config('app.archivage_hausse', '', true);
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where archive_le is null and article_fournisseur_id = pg_temp.id('X')), 1, 'H-9 : rien n''a bougé');
end $$;
reset role;
-- Même le propriétaire des tables ne modifie pas une décision.
do $$ begin
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set decision = %L where id = %L', 'acceptee', pg_temp.id('D3')), 'decision_figee');
end $$;

-- ------------------------------------------------------------------ H-10 : isolement entre espaces
set role porte;
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), 0, 'H-10 : espace-b ne voit aucune décision d''espace-a');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat where article_fournisseur_id in (select id from h45)), 0, 'H-10 : ni ses hausses');
  perform pg_temp.egal((select count(*)::int from public.v_decisions_hausses), 0, 'H-10 : ni son historique');
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 30, %L)', pg_temp.id('X'), 'acceptee', (select j from jour) - 5, 'alice-marqb@exemple.test'),
                               'article_introuvable');
end $$;
select pg_temp.entrer(null, 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat), 0, 'H-10 : sans espace, rien');
end $$;

-- ------------------------------------------------------------------ H-11 : n8n et indicateurs ne décident pas
reset role;
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 25, %L)', pg_temp.id('X'), 'acceptee', (select j from jour) - 5, 'n8n'), null);
  perform pg_temp.doit_echouer(format('insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values (%L, %L, 1, %L, %L)',
                                      pg_temp.id('V'), 'acceptee', (select j from jour) - 30, 'alice-marqa@exemple.test'), null);
  perform pg_temp.egal((select count(*) > 0 from public.v_hausses_etat), true, 'H-11 : n8n lit les hausses');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'indicateurs');
set role indicateurs;
do $$ begin
  perform pg_temp.doit_echouer(format('select public.decider_hausse(%L, %L, %L, 25, %L)', pg_temp.id('X'), 'acceptee', (select j from jour) - 5, 'alice-marqa@exemple.test'), null);
  perform pg_temp.egal((select count(*) > 0 from public.v_decisions_hausses), true, 'H-11 : indicateurs lit l''historique');
end $$;
reset role;

-- ------------------------------------------------------------------ H-12 : vitesse (espace-c : 3 fournisseurs × 104 factures × 6 lignes, par lots)
set role porte;
select pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 3) s cross join generate_series(0, 3) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
reset role;
analyze;
set role porte;
do $$
declare v_ms numeric; e record; t0 timestamptz; v_n int;
begin
  perform pg_temp.egal((select count(*) >= 300 from public.factures), true, 'H-12 départ : au moins 300 factures');
  select count(*)::int into v_n from public.v_hausses_etat where en_hausse;
  perform pg_temp.egal(v_n > 10, true, 'H-12 départ : des articles en hausse');
  v_ms := pg_temp.duree('select * from public.v_hausses_a_traiter');
  raise notice 'H-12 : v_hausses_a_traiter en % ms', v_ms;
  if v_ms >= 500 then raise exception 'H-12 : v_hausses_a_traiter trop lente (% ms, attendu < 500)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_hausses_etat');
  raise notice 'H-12 : v_hausses_etat en % ms', v_ms;
  select * into e from public.v_hausses_etat where en_hausse order by article_fournisseur_id limit 1;
  t0 := clock_timestamp();
  perform public.decider_hausse(e.article_fournisseur_id, 'acceptee', e.date_dernier, e.prix_dernier, 'carl-marqc@exemple.test');
  v_ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  raise notice 'H-12 : decider_hausse en % ms', v_ms;
  if v_ms >= 1000 then raise exception 'H-12 : decider_hausse trop lente (% ms, attendu < 1000)', v_ms; end if;
end $$;
-- 044 : les mêmes lectures sur 24 mois (la période par défaut), et les cartes (v_hausses_cartes).
select pg_temp.regler_periode('espace-c', 24);
do $$
declare v_ms numeric;
begin
  perform pg_temp.egal(public.periode_mois(), 24, 'H-12 : période de 24 mois');
  v_ms := pg_temp.duree('select * from public.v_hausses_a_traiter');
  raise notice 'H-12 : v_hausses_a_traiter sur 24 mois en % ms', v_ms;
  if v_ms >= 500 then raise exception 'H-12 : v_hausses_a_traiter sur 24 mois trop lente (% ms, attendu < 500)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_hausses_cartes');
  raise notice 'H-12 : v_hausses_cartes sur 24 mois en % ms', v_ms;
  if v_ms >= 500 then raise exception 'H-12 : v_hausses_cartes sur 24 mois trop lente (% ms, attendu < 500)', v_ms; end if;
end $$;
select pg_temp.regler_periode('espace-c', 12);
reset role;

-- ------------------------------------------------------------------ H-13 : rejeu, retour arrière, rejeu
create temp table avant_rejeu as
  select (select count(*) from public.decisions_hausses) as n, (select count(*) from public.journal_modifications) as j,
         md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_hausses_a_traiter'::regclass) || pg_get_viewdef('public.v_decisions_hausses'::regclass)) as vues,
         md5(pg_get_functiondef('public.decider_hausse(uuid, text, date, numeric, text, uuid)'::regprocedure)) as f;
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/043_hausses_traitees.sql
-- 043 rejouée seule remet 12 mois en dur : tout rejeu va jusqu'à la dernière migration (044).
\ir ../migrations/044_periode_achats.sql
select pg_temp.droits_h45();
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.decisions_hausses) = n from avant_rejeu), true, 'H-13 : 043 rejouée n''écrit rien');
  perform pg_temp.egal((select md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_hausses_a_traiter'::regclass) || pg_get_viewdef('public.v_decisions_hausses'::regclass))
                          = vues from avant_rejeu), true, 'H-13 : mêmes vues');
  perform pg_temp.egal((select md5(pg_get_functiondef('public.decider_hausse(uuid, text, date, numeric, text, uuid)'::regprocedure)) = f from avant_rejeu), true, 'H-13 : même fonction');
end $$;
-- pg_temp.etat rend le type de la vue : retirée avant le retour arrière (sinon « drop view » refuse).
drop function pg_temp.etat(text);
\ir ../scripts/044-revenir.sql
\ir ../scripts/043-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_hausses_etat') is null and to_regclass('public.v_hausses_a_traiter') is null and to_regclass('public.v_decisions_hausses') is null,
                       true, 'H-13 : les trois vues retirées');
  perform pg_temp.egal(to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null, true, 'H-13 : decider_hausse retirée');
  perform pg_temp.egal((select (select count(*) from public.decisions_hausses) = n from avant_rejeu), true, 'H-13 : la table et ses lignes gardées');
  perform pg_temp.egal(to_regprocedure('public.liste_decisions_hausse()') is not null, true, 'H-13 : la liste gardée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.decisions_hausses', 'INSERT') or has_column_privilege('porte', 'public.decisions_hausses', 'archive_le', 'UPDATE'),
                       false, 'H-13 : la porte n''écrit plus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.decisions_hausses', 'SELECT'), true, 'H-13 : la porte lit encore');
end $$;
\ir ../scripts/043-revenir.sql
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
select pg_temp.droits_h45();
do $$ begin
  perform pg_temp.egal((select md5(pg_get_viewdef('public.v_hausses_etat'::regclass) || pg_get_viewdef('public.v_hausses_a_traiter'::regclass) || pg_get_viewdef('public.v_decisions_hausses'::regclass))
                          = vues from avant_rejeu), true, 'H-13 : 043 rejouée après le retour arrière : mêmes vues');
  perform pg_temp.egal((select (select count(*) from public.decisions_hausses) = n from avant_rejeu), true, 'H-13 : rien perdu');
end $$;

-- ------------------------------------------------------------------ H-14 : deux connexions pour de vrai (si dblink peut s'installer)
create temp table deux (possible boolean, pid_c2 int);
grant select, update on deux to public;
do $$ begin
  begin
    create schema essai_dblink_45;
    create extension dblink schema essai_dblink_45;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'H-14 sauté : dblink ne peut pas s''installer ici (%) ; le verrou consultatif est lu dans la fonction', sqlerrm;
  end;
end $$;
do $$ begin
  perform pg_temp.egal(pg_get_functiondef('public.decider_hausse(uuid, text, date, numeric, text, uuid)'::regprocedure) ~ 'pg_advisory_xact_lock', true,
                       'H-14 : decider_hausse prend le verrou de l''article');
  if (select possible from deux) then
    perform essai_dblink_45.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink_45.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink_45.dblink_exec('c2', 'set app.utilisateur = ''bob-marqa@exemple.test''');
    perform essai_dblink_45.dblink_exec('c2', 'set app.par_ou = ''ecran''');
    perform essai_dblink_45.dblink_exec('c2', 'set role porte');
    perform essai_dblink_45.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink_45.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux set pid_c2 = (select pid from essai_dblink_45.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
create or replace function pg_temp.c2_attend_verrou() returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux); i int;
begin
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and locktype = 'advisory' and not granted) then return true; end if;
    if essai_dblink_45.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;
-- dblink se pilote hors du rôle porte (comme le test 34) : la porte décide, puis on rend le rôle pour parler à la connexion 2.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
begin;
do $$
declare v_j date := (select j from jour);
begin
  if not (select possible from deux) then return; end if;
  -- V : en hausse (10 € → 20 €), pas encore décidé. La connexion 1 décide et garde sa transaction ouverte.
  set role porte;
  perform public.decider_hausse(pg_temp.id('V'), 'acceptee', v_j - 30, 20, 'alice-marqa@exemple.test');
  reset role;
  perform essai_dblink_45.dblink_send_query('c2', format('select public.decider_hausse(%L, %L, %L, 20, %L)', pg_temp.id('V'), 'a_negocier', v_j - 30, 'bob-marqa@exemple.test'));
  perform pg_temp.egal(pg_temp.c2_attend_verrou(), true, 'H-14 : la 2e décision du même article ATTEND la 1re');
end $$;
commit;
do $$
declare v_n int;
begin
  if not (select possible from deux) then return; end if;
  select count(*)::int into v_n from essai_dblink_45.dblink_get_result('c2', false) as t(id uuid);
  perform pg_temp.egal(coalesce(essai_dblink_45.dblink_error_message('c2'), 'OK'), 'OK', 'H-14 : la 2e décision passe sans erreur');
  perform essai_dblink_45.dblink_get_result('c2', false);
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = pg_temp.id('V') and archive_le is null), 1, 'H-14 : une seule en cours');
  perform pg_temp.egal((select decision from public.decisions_hausses where article_fournisseur_id = pg_temp.id('V') and archive_le is null), 'a_negocier',
                       'H-14 : c''est la 2e (elle a vu la 1re et l''a remplacée)');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses where article_fournisseur_id = pg_temp.id('V')), 2, 'H-14 : la 1re gardée, archivée');
  perform essai_dblink_45.dblink_disconnect('c2');
end $$;
reset role;
