-- 53 : « À NÉGOCIER », une seule notion en dessous (migration 052, spec « À négocier » v2 du 03/12/2026, PR 1a : la base).
-- Données INVENTÉES (espaces espace-a, espace-b, espace-v ; e-mails @exemple.test, sans prénom). Factures datées PAR RAPPORT AU JOUR (J). Montants à partir de 100 €.
-- Chaque message d'erreur commence par le numéro du point du brief qu'il prouve (1 à 9) ; X1 à X7 : rejeu, retours arrière, droits, espaces, vitesse.
-- Les articles (prix de référence 100 € quand rien n'est dit) :
--   REF-ACC (A) accepté 100 € : deux factures « à valider » (105 € et 108 €), une à 99 € ; « À négocier » puis « Accepter le nouveau prix » ;
--   REF-ACD (A) accepté 100 € : en discussion, accord sans changement, accord changé en refus, somme remboursée, puis une nouvelle facture après l'accord,
--             une autre après un refus, un prix convenu plus haut que le prix en hausse (110 € pour 109 €) ;
--   REF-NEG (A) négocié 95 € il y a 20 jours (date de fin déjà passée, somme remboursée 12,50 €) : facture acceptée du J-10 (sonne), acceptée du J-30 (ne sonne pas),
--             refusée du J-40 (sonne), « à valider » du J-35 (sonne) ; « À négocier » garde les 95 € ; contester_prix_ligne marche encore sur ce prix gardé ;
--   REF-RFS (C) accepté 100 € : facture REFUSÉE à 105 € ; REF-MUL (B) accepté 100 € : une facture, deux lignes du même article (110 € et 106 €) ;
--   REF-SANS (A) : aucun prix de référence (ses factures ne sonnent pas) ; REF-PH (B), REF-NEW (A), REF-UNI (A) : « À négocier » depuis « Prix et hausses ».
-- 1 : mettre_a_negocier_ligne (refus dans l'ordre, chiffres copiés, deux lignes de journal, facture intacte, double clic, autre facture, plusieurs lignes, facture refusée,
--     acceptée, sans prix de référence) ; 2 : decider_hausse (a_negocier) garde le prix d'avant ; 3 : noter_contact_decision ; 4 : noter_resultat_decision (plus de refus
--     « pas une baisse » ni « date de fin passée », somme remboursée, « changer ») ; 5 : v_prix_reference selon l'état ; 6 : quelles factures sonnent ; 7 : « Accepter le nouveau prix »
--     pendant qu'une ligne est ouverte ; 8 : v_discussions (cinq états) et colonnes des vues refaites ; 9 : économies jamais négatives.
-- X1 : 052 rejouée = identique ; X2 : 051-revenir refuse tant que 052 est là ; X3 : 052-revenir remet 043 / 048 / 051 ; X4 : droits ; X5 : isolement par espace ;
-- X6 : contester_prix_ligne sur un prix gardé ; X7 : vitesse (moins de 2 s).
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
-- 053 (note de suivi, 03/12/2026) refait la garde : ce test prouve 052 SEULE (X1 compare la garde, X3 joue 052-revenir, qui refuse tant que 053 est là) ; on repart donc de la base de 052 (le comportement avec 053 est prouvé par le test 54).
-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord, pour repartir de la base d'avant 060.
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
-- 155 (une facture rejetée ne sonne plus, 22/12/2026) a refait v_lignes_prix_reference et les trois gestes : 155-revenir EN PREMIER (ce test prouve 052 seule, où une facture refusée sonne encore ; la règle d'aujourd'hui est prouvée par le test 155).
\ir ../scripts/155-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
-- 065 (règle d'état des négociations) a refait v_hausses_etat : 065-revenir d'abord.
\ir ../scripts/066-revenir.sql
\ir ../scripts/065-revenir.sql
\ir ../scripts/063-revenir.sql
\ir ../scripts/060-revenir.sql
\ir ../scripts/053-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p53 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p53 to public;

-- 226 (surcoût plus rapide, 26/12/2026) a refait v_hausses_cartes et v_hausses_surcout_lignes : 226-revenir d'abord (X3 rejoue 046 et 047).
\ir ../scripts/226-revenir.sql
-- L'état de départ (052 installée), pour X1 (rejeu) et X3 (retour arrière).
create or replace function pg_temp.etat_052() returns table(vues text, autres text, droits text, fonctions text) language sql as $$
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
             and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats')),
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats')),
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where relnamespace = 'public'::regnamespace
             and relname in ('decisions_hausses', 'resultats_decisions', 'v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats'))
         || '|' || (select string_agg(a.attname || '=' || coalesce(a.attacl::text, ''), ',' order by a.attname) from pg_attribute a
                     where a.attrelid = 'public.decisions_hausses'::regclass and a.attnum > 0 and not a.attisdropped and a.attacl is not null),
         (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|'
                            order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('decider_hausse', 'noter_resultat_decision', 'mettre_a_negocier_ligne', 'noter_contact_decision', 'porteur_reference', 'decisions_hausses_garde',
                               'accepter_prix_ligne', 'contester_prix_ligne'))
$$;
create temp table def_depart as select * from pg_temp.etat_052();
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
create or replace function pg_temp.res(p text) returns uuid language sql as $$
  select r.id from public.resultats_decisions r where r.decision_id = pg_temp.dec(p) and r.archive_le is null
$$;
create or replace function pg_temp.noter(p text, p_res text, p_prix numeric) returns uuid language sql as $$
  select public.noter_resultat_decision(pg_temp.dec(p), p_res, p_prix, null, null, current_setting('app.utilisateur'))
$$;
-- a_traiter(espace/référence) : la colonne « à traiter » de l'article ; ref(espace/référence) : sa ligne de v_prix_reference (jsonb, null sans référence).
create or replace function pg_temp.a_traiter(p text) returns boolean language sql as $$
  select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p)
$$;
create or replace function pg_temp.ref(p text) returns jsonb language sql as $$
  select to_jsonb(x) from public.v_prix_reference x where x.article_fournisseur_id = pg_temp.id(p)
$$;
-- lig(facture, position) : l'identifiant de la ligne EN COURS ; dep(facture, position) : sa ligne dans v_lignes_prix_reference (jsonb, null si elle ne dépasse pas) ;
-- nb_dep(facture) : le nombre de lignes de la facture au-dessus du prix de référence.
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture l where l.facture_id = p_facture and l.position = p_position
$$;
create or replace function pg_temp.dep(p_facture uuid, p_position int) returns jsonb language sql as $$
  select to_jsonb(x) from public.v_lignes_prix_reference x where x.facture_id = p_facture and x.position = p_position
$$;
create or replace function pg_temp.nb_dep(p_facture uuid) returns int language sql as $$
  select count(*)::int from public.v_lignes_prix_reference x where x.facture_id = p_facture
$$;
-- chiffres(ligne jsonb) : genre, prix de référence, prix facturé, quantité, écart unitaire, écart en montant, écart en % (texte, pour comparer d'un coup).
create or replace function pg_temp.chiffres(p jsonb) returns text language sql as $$
  select concat_ws('|', p ->> 'genre', round((p ->> 'prix_reference')::numeric, 2), round((p ->> 'prix_facture')::numeric, 2), round((p ->> 'quantite_facturee')::numeric, 2),
                   round((p ->> 'ecart_unitaire')::numeric, 2), p ->> 'ecart_montant', p ->> 'ecart_pct')
$$;
-- n(espace/référence, colonne) : une valeur de la négociation EN COURS (décision en cours, sinon la plus récente) de cet article.
create or replace function pg_temp.n(p text, p_col text) returns text language sql as $$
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
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume (recette des tests 41, 45, 48 et 49) : ~50 articles par fournisseur, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur'); v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQV', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('75200' || lpad(s::text, 2, '0'));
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

-- ------------------------------------------------------------------ Les aides propres à ce test (052)
create or replace function pg_temp.ouvrir(p_facture uuid, p_pos int, p_prix numeric) returns uuid language sql as $$
  select public.mettre_a_negocier_ligne(pg_temp.lig(p_facture, p_pos), p_prix, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.disc(p_dec uuid) returns jsonb language sql as $$ select to_jsonb(x) from public.v_discussions x where x.decision_id = p_dec $$;
create or replace function pg_temp.etat(p_dec uuid) returns text language sql as $$ select x.etat from public.v_discussions x where x.decision_id = p_dec $$;
-- vu(état) : note qu'un état de v_discussions a été vu (point 8, les cinq états).
create or replace function pg_temp.vu(p_etat text) returns void language sql as $$ insert into p53 values ('ETAT/' || p_etat, null, null) on conflict do nothing $$;
create or replace function pg_temp.res_de(p_dec uuid) returns uuid language sql as $$ select r.id from public.resultats_decisions r where r.decision_id = p_dec and r.archive_le is null $$;
create or replace function pg_temp.nb_dec() returns int language sql as $$ select count(*)::int from public.decisions_hausses $$;
create or replace function pg_temp.nb_res() returns int language sql as $$ select count(*)::int from public.resultats_decisions $$;
create or replace function pg_temp.nb_jrn(p_id uuid, p_action text) returns int language sql as $$
  select count(*)::int from public.journal_modifications j where j.enregistrement_id = p_id and j.action = p_action
$$;
-- pr(article) : le prix de référence lu en texte « genre|prix » (null sans prix de référence).
create or replace function pg_temp.pr(p text) returns text language sql as $$
  select x.genre || '|' || round(x.prix_reference, 2)::text from public.v_prix_reference x where x.article_fournisseur_id = pg_temp.id(p)
$$;
-- noter8(décision, résultat, prix, date de fin, note, somme) : le geste avec la somme remboursée.
create or replace function pg_temp.noter8(p_dec uuid, p_res text, p_prix numeric, p_fin date, p_note text, p_somme numeric default null) returns uuid language sql as $$
  select public.noter_resultat_decision(p_dec, p_res, p_prix, p_fin, p_note, current_setting('app.utilisateur'), null, p_somme)
$$;
-- sql_noter(décision, résultat, prix, fin, somme) : le texte d'un appel, pour doit_echouer.
create or replace function pg_temp.sql_noter(p_dec uuid, p_res text, p_prix text, p_fin text, p_somme text) returns text language sql as $$
  select format('select public.noter_resultat_decision(%L, %L, %s, %s, null, %L, null, %s)', p_dec, p_res, p_prix, p_fin, current_setting('app.utilisateur'), p_somme)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte) : les achats, les décisions et les prix de référence de départ
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; g uuid; r text; v_j date := (select j from jour);
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7530011');
  perform pg_temp.four(e, 'B', 'Comptoir Provençal des Matériaux de Construction', '7530012');
  perform pg_temp.four(e, 'C', 'Négoce Durance Bois, Béton et Agrégats', '7530013');
  perform pg_temp.deux(e, 'A', 'REF-ACC', 'Ciment CEM II 35 kg', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'A', 'REF-ACD', 'Sable 0/4', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'A', 'REF-NEG', 'Gravillon 4/6', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'A', 'REF-SANS', 'Article sans prix de référence', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'A', 'REF-NEW', 'Article jamais décidé', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'A', 'REF-UNI', 'Article rapproché ensuite', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'B', 'REF-MUL', 'Article sur plusieurs lignes', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'B', 'REF-PH', 'Article de Prix et hausses', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.deux(e, 'C', 'REF-RFS', 'Article d''une facture refusée', 10, 900, 200, 10, 1000, 40);
  -- Prix de référence ACCEPTÉ à 100 € (date du prix : le dernier achat, il y a 40 jours).
  foreach r in array array['ACC', 'ACD', 'RFS', 'MUL', 'PH'] loop
    perform pg_temp.decider(e || '/REF-' || r, 'acceptee');
  end loop;
  -- Prix de référence NÉGOCIÉ à 95 € (date de fin déjà passée, somme remboursée : plus aucun refus pour cela).
  perform pg_temp.decider(e || '/REF-NEG', 'a_negocier');
  perform public.noter_resultat_decision(pg_temp.dec(e || '/REF-NEG'), 'obtenu', 95, v_j - 5, 'Remise obtenue au téléphone', q, null, 12.50);
  -- REF-UNI : négocié à 95 €, puis rapproché d'un groupe (coefficient 2) : les unités ne se comparent plus.
  perform pg_temp.decider(e || '/REF-UNI', 'a_negocier');
  perform public.noter_resultat_decision(pg_temp.dec(e || '/REF-UNI'), 'obtenu', 95, null, null, q);
  g := public.creer_article_reference('Groupe UNI', 'palette', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-UNI'), g, 2, q);
  -- REF-PH : un nouvel achat accepté à 115 € (le prix a remonté depuis la décision).
  perform pg_temp.achat(e, 'B', 'ACH-PH-3', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-PH', 'Article de Prix et hausses', 10, 1150)));
  -- REF-ECO (A) et REF-ECO-B (B), groupés : les mois couverts de l'espace existent (12), donc les économies se calculent. REF-ECO : dernier prix 105 €, négocié à 95 €.
  perform pg_temp.deux(e, 'A', 'REF-ECO', 'Ciment ECO', 60, 5820, 200, 60, 6300, 19);
  perform pg_temp.deux(e, 'B', 'REF-ECO-B', 'Ciment ECO', 10, 960, 30, null, null, null);
  g := public.creer_article_reference('Groupe ECO', 'palette', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-ECO'), g, 1, q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-ECO-B'), g, 1, q);
  perform pg_temp.decider(e || '/REF-ECO', 'a_negocier');
  perform public.noter_resultat_decision(pg_temp.dec(e || '/REF-ECO'), 'obtenu', 95, null, null, q);
end $$;
-- Le résultat de REF-NEG est noté « il y a 20 jours » (la garde force l'heure à « maintenant » : coupée le temps d'une écriture, jamais dans une migration).
reset role;
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions r set saisi_le = ((now() at time zone 'Europe/Paris') - interval '20 days') at time zone 'Europe/Paris'
 where r.archive_le is null and r.decision_id = (select d.id from public.decisions_hausses d
                                                  where d.article_fournisseur_id = (select id from p53 where nom = 'espace-a/REF-NEG') and d.archive_le is null);
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');

-- Les factures
do $$
declare v_j date := (select j from jour); e text := 'espace-a'; f uuid;
begin
  perform pg_temp.attente(e, 'A', 'FA-ACC1', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 10, 1050)));
  perform pg_temp.attente(e, 'A', 'FA-ACC2', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 5, 540)));
  perform pg_temp.attente(e, 'A', 'FA-BAS', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 10, 990)));
  perform pg_temp.attente(e, 'A', 'FA-ACD1', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-ACD', 'Sable 0/4', 10, 1060)));
  perform pg_temp.attente(e, 'A', 'FA-ACD2', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-ACD', 'Sable 0/4', 10, 1070)));
  perform pg_temp.attente(e, 'A', 'FA-ACD3', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-ACD', 'Sable 0/4', 10, 1090)));
  perform pg_temp.achat(e, 'A', 'FA-NEG1', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-NEG', 'Gravillon 4/6', 10, 1000)));
  perform pg_temp.achat(e, 'A', 'FA-NEGOLD', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-NEG', 'Gravillon 4/6', 10, 1000)));
  f := pg_temp.attente(e, 'A', 'FA-NEGREF', v_j - 40, jsonb_build_array(pg_temp.ligne('REF-NEG', 'Gravillon 4/6', 10, 1000)));
  update public.factures set statut = 'refusee', motif_refus = 'Doublon essai', decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  perform pg_temp.attente(e, 'A', 'FA-NEGVAL', v_j - 35, jsonb_build_array(pg_temp.ligne('REF-NEG', 'Gravillon 4/6', 10, 1000)));
  f := pg_temp.attente(e, 'C', 'FA-RFS', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-RFS', 'Article d''une facture refusée', 10, 1050)));
  update public.factures set statut = 'refusee', motif_refus = 'Doublon essai', decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  perform pg_temp.attente(e, 'B', 'FA-MUL', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 550),
                                                                       pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 530)));
  perform pg_temp.attente(e, 'A', 'FA-SANS', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-SANS', 'Article sans prix de référence', 10, 1200)));
end $$;

-- ------------------------------------------------------------------ 6 : quelles factures sonnent (v_lignes_prix_reference)
do $$
declare v_j date := (select j from jour); e text := 'espace-a'; v jsonb;
begin
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_lignes_prix_reference'::regclass and a.attnum > 0),
    'ligne_id,facture_id,position,numero,date_facture,statut_facture,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,unite_prix,'
    || 'decision_id,resultat_id,genre,prix_reference,fixe_le,fixe_par,date_fin,prix_facture,quantite_facturee,ecart_unitaire,ecart_montant,ecart_pct',
    '6 : v_lignes_prix_reference garde ses colonnes');
  -- REF-NEG : prix de référence négocié 95 € le J-20.
  perform pg_temp.egal(pg_temp.pr(e || '/REF-NEG'), 'negocie|95.00', '5 : REF-NEG négocié à 95,00 €');
  v := pg_temp.dep(pg_temp.id(e || '/FA-NEG1'), 1);
  perform pg_temp.egal(pg_temp.chiffres(v), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26', '6 : facture ACCEPTÉE du J-10, après le prix de référence (J-20) : sonne (+5,00, +50,00, 5,26 %)');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-NEGOLD')), 0, '6 : facture ACCEPTÉE du J-30, avant la date du prix de référence : ne sonne pas (règle de date inchangée)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-NEGREF'), 1)), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26',
                       '6 : facture REFUSÉE du J-40, bien avant le prix de référence : sonne (une facture refusée est comparée à toute date)');
  perform pg_temp.egal(pg_temp.dep(pg_temp.id(e || '/FA-NEGREF'), 1) ->> 'statut_facture', 'refusee', '6 : la ligne dit « refusée »');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-NEGVAL'), 1)), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26',
                       '6 : facture « à valider » du J-35, avant le prix de référence, prix NÉGOCIÉ : sonne (toute facture pas encore acceptée, à toute date, tout genre de prix)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-RFS'), 1)), 'accepte|100.00|105.00|10.00|5.00|50.00|5.00', '6 : facture refusée, prix accepté : sonne');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-BAS')), 0, '6 : 99 € pour 100 € : ne sonne pas');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-SANS')), 0, '6 : article sans prix de référence : ses factures ne sonnent pas');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-SANS'), null::text, '5 : article sans décision : pas de prix de référence');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-UNI'), 'negocie|95.00', '5 : REF-UNI négocié à 95,00 € avant son rapprochement');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-MUL')), 2, '6 : deux lignes du même article au-dessus du prix : deux lignes');
end $$;

-- ------------------------------------------------------------------ 1 : mettre_a_negocier_ligne (REF-ACC, accepté 100 €)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test';
  f1 uuid := pg_temp.id('espace-a/FA-ACC1'); f2 uuid := pg_temp.id('espace-a/FA-ACC2'); fb uuid := pg_temp.id('espace-a/FA-BAS');
  l1 uuid := pg_temp.lig(pg_temp.id('espace-a/FA-ACC1'), 1);
  d0 uuid := pg_temp.dec('espace-a/REF-ACC'); d1 uuid; d1b uuid; d2 uuid; n int; nj int; h text; v jsonb; w jsonb;
begin
  n := pg_temp.nb_dec();
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 105, %L)', l1, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 105, %L)', gen_random_uuid(), q), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 99, %L)', pg_temp.lig(fb, 1), q), 'pas_de_depassement');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 104, %L)', l1, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 100, %L)', pg_temp.lig(pg_temp.id('espace-a/FA-SANS'), 1), q), 'pas_de_depassement');
  perform pg_temp.egal(pg_temp.nb_dec(), n, '1 : les refus (qui, ligne inconnue, pas au-dessus, prix changé, article sans prix de référence) n''écrivent rien');
  h := (select md5(to_jsonb(f)::text) from public.factures f where f.id = f1);
  d1 := pg_temp.ouvrir(f1, 1, 105);
  insert into p53 values ('D/ACC1', d1, null);
  insert into p53 values ('D/ACC0', d0, null);
  perform pg_temp.egal(d1 is distinct from d0, true, '1 : une NOUVELLE décision');
  perform pg_temp.egal(pg_temp.nb_dec(), n + 1, '1 : une seule décision de plus');
  perform pg_temp.egal((select d.archive_le is not null from public.decisions_hausses d where d.id = d0), true, '1 : l''ancienne décision (Acceptée à 100 €) est archivée');
  v := (select to_jsonb(d) from public.decisions_hausses d where d.id = d1);
  perform pg_temp.egal(array[v ->> 'decision', round((v ->> 'prix_decision')::numeric, 2)::text, v ->> 'facture_origine_id', v ->> 'ligne_origine_id',
                             round((v ->> 'prix_facture_origine')::numeric, 2)::text, round((v ->> 'quantite_origine')::numeric, 2)::text, round((v ->> 'ecart_demande')::numeric, 2)::text,
                             v ->> 'reference_gardee_decision_id', v ->> 'remplace_id'],
                       array['a_negocier', '105.00', f1::text, l1::text, '105.00', '10.00', '50.00', d0::text, d0::text],
                       '1 : chiffres copiés (105 €, 10 palettes, +50,00 €), facture et ligne d''origine, prix d''avant gardé');
  perform pg_temp.egal(pg_temp.nb_jrn(d0, 'archiver'), 1, '1 : une ligne de journal « archiver » (ancienne décision)');
  perform pg_temp.egal(pg_temp.nb_jrn(d1, 'creation'), 1, '1 : une ligne de journal « creation » (nouvelle décision)');
  perform pg_temp.egal((select md5(to_jsonb(f)::text) from public.factures f where f.id = f1), h, '1 : la facture n''est JAMAIS touchée');
  w := pg_temp.disc(d1);
  perform pg_temp.egal(array[w ->> 'etat', w ->> 'facture_origine_numero', round((w ->> 'prix_reference_garde')::numeric, 2)::text],
                       array['a_negocier', 'FA-ACC1', '100.00'], '1 : la ligne est « à négocier », lit sa facture et le prix d''avant (100 €)');
  -- Double clic, puis une autre facture du même article : la même décision, rien d'écrit.
  nj := pg_temp.nb_jrn(d1, 'creation') + pg_temp.nb_jrn(d0, 'archiver');
  perform pg_temp.egal(pg_temp.ouvrir(f1, 1, 105), d1, '1 : double clic = la même décision');
  d1b := pg_temp.ouvrir(f2, 1, 108);
  perform pg_temp.egal(d1b, d1, '1 : une autre facture du même article (108 €) rend la même décision (déjà à négocier, sans résultat)');
  perform pg_temp.egal(pg_temp.nb_dec(), n + 1, '1 : toujours une seule décision de plus');
  perform pg_temp.egal(pg_temp.nb_jrn(d1, 'creation') + pg_temp.nb_jrn(d0, 'archiver'), nj, '1 : aucune ligne de journal de plus');
  -- Plusieurs lignes du même article sur la même facture : le prix le plus haut, la somme des quantités et des écarts.
  d2 := pg_temp.ouvrir(pg_temp.id('espace-a/FA-MUL'), 1, 110);
  insert into p53 values ('D/MUL', d2, null);
  v := (select to_jsonb(d) from public.decisions_hausses d where d.id = d2);
  perform pg_temp.egal(array[round((v ->> 'prix_decision')::numeric, 2)::text, round((v ->> 'prix_facture_origine')::numeric, 2)::text, round((v ->> 'quantite_origine')::numeric, 2)::text,
                             round((v ->> 'ecart_demande')::numeric, 2)::text],
                       array['110.00', '110.00', '10.00', '80.00'], '1 : deux lignes (110 € et 106 €, 5 palettes chacune) : prix le plus haut, 10 palettes, +80,00 €');
  -- Facture REFUSÉE : l'ouverture marche, la facture reste refusée.
  d2 := pg_temp.ouvrir(pg_temp.id('espace-a/FA-RFS'), 1, 105);
  insert into p53 values ('D/RFS', d2, null);
  perform pg_temp.egal((select pg_temp.etat(d2)), 'a_negocier', '1 : « à négocier » depuis une facture REFUSÉE');
  perform pg_temp.egal((select f.statut from public.factures f where f.id = pg_temp.id('espace-a/FA-RFS')), 'refusee', '1 : la facture refusée reste refusée');
  -- Facture ACCEPTÉE, prix de référence négocié : « à négocier » garde les 95 €.
  d2 := pg_temp.ouvrir(pg_temp.id('espace-a/FA-NEG1'), 1, 100);
  insert into p53 values ('D/NEG', d2, null);
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-NEG'), 'negocie|95.00', '1 : depuis une facture ACCEPTÉE, le prix négocié d''avant (95,00 €) reste le prix de référence');
  perform pg_temp.egal((select x.prix_reference_garde from public.v_discussions x where x.decision_id = d2), 95::numeric, '1 : v_discussions lit le prix gardé (95,00 €) par le pointeur');
end $$;

-- ------------------------------------------------------------------ 2 : decider_hausse (a_negocier) depuis « Prix et hausses » garde le prix d'avant
do $$
declare e text := 'espace-a'; d_av uuid := pg_temp.dec('espace-a/REF-PH'); d uuid; v jsonb; n int;
begin
  perform pg_temp.egal(pg_temp.pr(e || '/REF-PH'), 'accepte|100.00', '2 : départ, REF-PH accepté à 100,00 €');
  d := pg_temp.decider(e || '/REF-PH', 'a_negocier');
  insert into p53 values ('D/PH', d, null);
  v := (select to_jsonb(x) from public.decisions_hausses x where x.id = d);
  perform pg_temp.egal(v ->> 'reference_gardee_decision_id', d_av::text, '2 : la décision garde la décision acceptée d''avant');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-PH'), 'accepte|100.00', '2 : le prix de référence reste 100,00 € pendant « À négocier »');
  perform pg_temp.egal(round((pg_temp.disc(d) ->> 'prix_reference_garde')::numeric, 2), 100.00, '2 : v_discussions donne le prix d''avant (100,00 €)');
  perform pg_temp.egal(pg_temp.disc(d) ->> 'facture_origine_id', null::text, '2 : depuis « Prix et hausses », pas de facture d''origine');
  -- Un article jamais décidé : rien à garder.
  d := pg_temp.decider(e || '/REF-NEW', 'a_negocier');
  insert into p53 values ('D/NEW', d, null);
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = d), null::uuid, '2 : article jamais décidé, pas de prix gardé');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-NEW'), null::text, '2 : article jamais décidé, pas de prix de référence');
  -- Un article négocié, rapproché ensuite (coefficient 2) : les unités ne se comparent plus, le pointeur reste vide.
  perform pg_temp.egal(pg_temp.etat(pg_temp.dec(e || '/REF-UNI')), 'accord', '8 : REF-UNI est un accord en cours');
  perform pg_temp.vu('accord');
  d := pg_temp.decider(e || '/REF-UNI', 'a_negocier');
  insert into p53 values ('D/UNI', d, null);
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = d), null::uuid, '2 : article rapproché (autre coefficient), le pointeur reste vide');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-UNI'), null::text, '2 : article rapproché, pas de prix de référence d''avant');
  -- Un accord (95 €) puis « Accepter » un nouveau prix : plus de pointeur utile, l'acceptée porte le prix.
  d := pg_temp.decider(e || '/REF-PH', 'acceptee');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-PH'), 'accepte|115.00', '2 : « Accepter » (115 €) remplace tout : accepté à 115,00 €');
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = d), null::uuid, '2 : une décision « Acceptée » ne garde rien');
end $$;

-- ------------------------------------------------------------------ 3 : noter_contact_decision (REF-ACC)
do $$
declare q text := 'achats-marqa@exemple.test'; d1 uuid := pg_temp.id('D/ACC1'); n int; nj int; w jsonb;
begin
  n := pg_temp.nb_dec();
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', d1, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', gen_random_uuid(), q), 'decision_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', (select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id('espace-a/REF-ACC')
                                                                                         and d.archive_le is not null limit 1), q), 'decision_changee');
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', pg_temp.dec('espace-a/REF-ACD'), q), 'pas_a_negocier');
  perform pg_temp.egal(pg_temp.etat(d1), 'a_negocier', '3 : départ, « à négocier »');
  perform pg_temp.egal(public.noter_contact_decision(d1, q), d1, '3 : « C''est fait, je l''ai contacté » rend la décision');
  w := pg_temp.disc(d1);
  perform pg_temp.egal(array[w ->> 'etat', w ->> 'contacte_par', ((w ->> 'contacte_le') is not null)::text], array['en_discussion', q, 'true'], '3 : « en discussion », avec qui et quand');
  perform pg_temp.vu('en_discussion');
  perform pg_temp.egal(pg_temp.nb_jrn(d1, 'modification'), 1, '3 : une ligne de journal « modification »');
  nj := pg_temp.nb_jrn(d1, 'modification');
  perform pg_temp.egal(public.noter_contact_decision(d1, q), d1, '3 : rejoué, la même décision');
  perform pg_temp.egal(pg_temp.nb_jrn(d1, 'modification'), nj, '3 : rejoué, aucune ligne de journal de plus');
  perform pg_temp.egal(pg_temp.nb_dec(), n, '3 : aucune décision écrite');
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-ACC'), 'accepte|100.00', '3 : le contact ne change pas le prix de référence');
end $$;

-- ------------------------------------------------------------------ 4 + 5 : noter_resultat_decision et v_prix_reference selon l'état (REF-ACC)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; d1 uuid := pg_temp.id('D/ACC1'); r1 uuid; r2 uuid; r3 uuid; n int; v jsonb; fb uuid := pg_temp.id('espace-a/FA-BAS');
begin
  -- Les refus, dans l'ordre.
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', d1, 'obtenu', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', d1, 'peut-etre', q), 'resultat_inconnu');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', gen_random_uuid(), 'obtenu', q), 'decision_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', (select d.id from public.decisions_hausses d
                                        where d.article_fournisseur_id = pg_temp.id('espace-a/REF-ACC') and d.archive_le is not null limit 1), 'obtenu', q), 'decision_changee');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', pg_temp.dec('espace-a/REF-ACD'), 'obtenu', q), 'pas_a_negocier');
  perform pg_temp.doit_echouer(pg_temp.sql_noter(d1, 'obtenu', '95', 'null', '-1'), 'somme_negative');
  perform pg_temp.doit_echouer(pg_temp.sql_noter(d1, 'obtenu', 'null', 'null', 'null'), 'prix_manquant');
  perform pg_temp.doit_echouer(pg_temp.sql_noter(d1, 'refuse', '95', 'null', 'null'), 'prix_inutile');
  perform pg_temp.doit_echouer(pg_temp.sql_noter(d1, 'refuse', 'null', quote_literal((select j from jour) + 10) || '::date', 'null'), 'prix_inutile');
  perform pg_temp.doit_echouer(pg_temp.sql_noter(d1, 'refuse', 'null', 'null', '5'), 'prix_inutile');
  perform pg_temp.egal(pg_temp.res_de(d1), null::uuid, '4 : les refus n''ont écrit aucun résultat');
  -- Départ : prix de référence 100 €, la facture à 99 € ne sonne pas.
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'accepte|100.00', '5 : « en discussion » : le prix de référence est celui d''avant (accepté, 100,00 €)');
  perform pg_temp.egal(pg_temp.nb_dep(fb), 0, '6 : 99 € pour 100 € ne sonne pas');
  -- Accord à 95 €, avec une somme remboursée (arrondie au centime).
  n := pg_temp.nb_res();
  r1 := pg_temp.noter8(d1, 'obtenu', 95, null, 'Remise de fin d''année', 7.256);
  insert into p53 values ('R/ACC1', r1, null);
  perform pg_temp.egal(pg_temp.nb_res(), n + 1, '4 : un résultat de plus');
  v := pg_temp.disc(d1);
  perform pg_temp.egal(array[v ->> 'etat', round((v ->> 'prix_obtenu')::numeric, 2)::text, v ->> 'somme_remboursee'], array['accord', '95.00', '7.26'],
                       '4 : « accord », prix 95,00 €, somme remboursée arrondie au centime (7,26 €)');
  perform pg_temp.vu('accord');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'negocie|95.00', '5 : avec un accord, le prix de référence devient le prix convenu (négocié, 95,00 €)');
  perform pg_temp.egal(pg_temp.nb_dep(fb), 1, '6 : avec le prix négocié (95 €), la facture à 99 € sonne (une facture « à valider » est comparée à toute date)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-ACC1'), 1)), 'negocie|95.00|105.00|10.00|10.00|100.00|10.53', '6 : FA-ACC1, 105 € pour 95 € : +10,00, +100,00, 10,53 %');
  -- Double clic : le même résultat, rien d'écrit ; une autre somme : un nouveau résultat, l'ancien archivé.
  perform pg_temp.egal(pg_temp.noter8(d1, 'obtenu', 95, null, 'Remise de fin d''année', 7.256), r1, '4 : double clic (même somme) = le même résultat');
  perform pg_temp.egal(pg_temp.nb_res(), n + 1, '4 : double clic, rien d''écrit');
  r2 := pg_temp.noter8(d1, 'obtenu', 95, null, 'Remise de fin d''année', 0);
  perform pg_temp.egal(r2 is distinct from r1, true, '4 : une somme différente (0) est un nouveau résultat');
  perform pg_temp.egal((select somme_remboursee from public.resultats_decisions where id = r2), null::numeric, '4 : une somme à 0 est gardée vide');
  perform pg_temp.egal((select archive_le is not null from public.resultats_decisions where id = r1), true, '4 : l''ancien résultat est archivé');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_resultats where decision_id = d1), 2, '4 : v_discussions_resultats garde les deux résultats (l''historique des sommes)');
  perform pg_temp.egal((select somme_remboursee from public.v_discussions_resultats where id = r1), 7.26::numeric, '4 : la somme de l''ancien résultat se relit (7,26 €)');
  -- « Changer » : un prix convenu PLUS HAUT que le prix en hausse (110 € pour 105 €) n'est plus refusé.
  r3 := pg_temp.noter8(d1, 'obtenu', 110, null, null);
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'negocie|110.00', '4 : un prix convenu plus haut que le prix en hausse est accepté (110 € pour 105 €)');
  perform pg_temp.egal(pg_temp.n(e || '/REF-ACC', 'economies_an'), null::text, '9 : prix convenu 110 € pour 105 € : aucune économie (jamais négative)');
  perform pg_temp.egal(pg_temp.n(e || '/REF-ACC', 'economies_an_moyen'), null::text, '9 : idem pour l''économie au prix moyen');
  perform pg_temp.egal(public.noter_resultat_decision(d1, 'obtenu', 105, null, null, q), public.noter_resultat_decision(d1, 'obtenu', 105, null, null, q),
                       '4 : un prix convenu égal au prix en hausse (105 € pour 105 €) n''est plus refusé (« pas une baisse » supprimé)');
  perform pg_temp.egal(pg_temp.n(e || '/REF-ACC', 'economies_an'), null::text, '9 : prix convenu = prix en hausse : aucune économie');
  perform pg_temp.egal(pg_temp.noter8(d1, 'obtenu', 95, null, null) is not null, true, '4 : retour à 95 €');
  perform pg_temp.egal((pg_temp.n(e || '/REF-ACC', 'economies_an'))::numeric, 365.30::numeric, '9 : prix convenu 95 € pour 105 € en hausse : économie exacte de 365,30 € (10 € × 20 palettes, ramenés à l''année sur les mois couverts de l''espace)');
  -- Une date de fin PASSÉE n'est plus refusée (c'est une information).
  perform pg_temp.egal(pg_temp.noter8(d1, 'obtenu', 95, (select j from jour) - 3, null) is not null, true, '4 : une date de fin déjà passée n''est plus refusée');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'negocie|95.00', '5 : la date de fin ne change pas le prix de référence');
  -- Le fournisseur refuse : retour au prix d'avant.
  r3 := pg_temp.noter8(d1, 'refuse', null, null, 'Pas de geste possible');
  v := pg_temp.disc(d1);
  perform pg_temp.egal(array[v ->> 'etat', v ->> 'resultat', round((v ->> 'prix_reference_garde')::numeric, 2)::text], array['refusee', 'refuse', '100.00'], '4 : « refusée », le prix d''avant (100,00 €) est gardé');
  perform pg_temp.vu('refusee');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'accepte|100.00', '5 : après un refus, le prix de référence est celui d''avant (accepté, 100,00 €)');
  perform pg_temp.egal(pg_temp.nb_dep(fb), 0, '6 : après le refus, la facture à 99 € ne sonne plus');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC1')), 1, '6 : la facture à 105 € sonne toujours (prix d''avant 100 €)');
  -- Un contact après un résultat : rien d'écrit.
  perform pg_temp.egal(public.noter_contact_decision(d1, q), d1, '3 : un contact après un résultat rend la décision');
  perform pg_temp.egal((pg_temp.disc(d1) ->> 'etat'), 'refusee', '3 : et ne change pas l''état');
end $$;

-- ------------------------------------------------------------------ 1 (suite), 3 date du prix, 4 « une seule ligne ouverte » : refus puis nouvelle facture plus chère (REF-ACC)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); d0 uuid := pg_temp.id('D/ACC0'); d1 uuid := pg_temp.id('D/ACC1');
  d3 uuid; d4 uuid; d5 uuid; n int; nj int; f3 uuid; l3 uuid; v jsonb;
begin
  -- Deux factures ACCEPTÉES de l'article, plus chères que 100 € : une datée APRÈS le prix gardé (J-2), une AVANT (J-60). Le prix gardé est celui du J-40.
  perform pg_temp.achat(e, 'A', 'FA-ACC-APRES', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 10, 1200)));
  perform pg_temp.achat(e, 'A', 'FA-ACC-AVANT', v_j - 60, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 10, 1200)));
  f3 := pg_temp.attente(e, 'A', 'FA-ACC3', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Ciment CEM II 35 kg', 10, 1100)));
  l3 := pg_temp.lig(f3, 1);
  v := pg_temp.ref(e || '/REF-ACC');
  perform pg_temp.egal(v ->> 'date_reference', (v_j - 40)::text, '3 : après un refus, la date du prix de référence est celle du prix GARDÉ (le J-40 du prix accepté)');
  perform pg_temp.egal(array[pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-APRES')), pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-AVANT'))], array[1, 0],
                       '3 : après un refus, une facture ACCEPTÉE plus chère datée APRÈS le prix gardé sonne toujours, celle datée AVANT ne sonne pas');
  -- 1 : refus puis nouvelle facture plus chère (110 €).
  n := pg_temp.nb_dec();
  d3 := pg_temp.ouvrir(f3, 1, 110);
  insert into p53 values ('D/ACC3', d3, null);
  perform pg_temp.egal(d3 is distinct from d1, true, '1 : après un refus, une facture plus chère ouvre une NOUVELLE décision');
  perform pg_temp.egal(pg_temp.nb_dec(), n + 1, '1 : une seule décision de plus');
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = d3), d0, '1 : elle garde la décision ACCEPTÉE d''origine (100 €), pas le refus');
  perform pg_temp.egal(pg_temp.etat(d1), 'terminee', '1 : l''ancienne ligne (refusée) passe « terminée »');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'accepte|100.00', '1 : le prix de référence reste accepté, 100,00 €');
  v := pg_temp.ref(e || '/REF-ACC');
  perform pg_temp.egal(v ->> 'date_reference', (v_j - 40)::text, '3 : pendant une ligne ouverte, la date est celle du prix gardé (J-40)');
  perform pg_temp.egal(array[pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-APRES')), pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-AVANT'))], array[1, 0],
                       '3 : pendant une ligne ouverte, la facture ACCEPTÉE datée après le prix gardé sonne, celle datée avant ne sonne pas');
  -- Accord à 95 € : le prix convenu est daté du jour du résultat.
  perform pg_temp.noter8(d3, 'obtenu', 95, null, null);
  v := pg_temp.ref(e || '/REF-ACC');
  perform pg_temp.egal(array[v ->> 'genre', v ->> 'date_reference'], array['negocie', v_j::text], '3 : après un accord, le prix convenu est daté du jour du résultat');
  perform pg_temp.egal(array[pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-APRES')), pg_temp.nb_dep(pg_temp.id(e || '/FA-ACC-AVANT'))], array[0, 0],
                       '3 : après un accord, une facture ACCEPTÉE (120 €) datée d''avant l''accord ne sonne plus ; celle d''encore avant non plus');
  -- 4a : second clic sur la MÊME facture après un résultat noté : la même décision, rien d'écrit.
  n := pg_temp.nb_dec(); nj := pg_temp.nb_res();
  perform pg_temp.egal(pg_temp.ouvrir(f3, 1, 110), d3, '4 : second clic sur la même facture après un résultat noté : la même décision');
  perform pg_temp.egal(array[pg_temp.nb_dec(), pg_temp.nb_res()], array[n, nj], '4 : rien d''écrit (ni décision, ni résultat)');
  -- 4c : la ligne est rouverte deux fois de suite : le pointeur reste sur le premier porteur (l'accord à 95 €).
  d4 := pg_temp.ouvrir(pg_temp.id(e || '/FA-ACC2'), 1, 108);
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = d4), d3, '4 : première réouverture : le porteur est l''accord (95 €)');
  perform pg_temp.noter8(d4, 'refuse', null, null, null);
  d5 := pg_temp.ouvrir(pg_temp.id(e || '/FA-ACC1'), 1, 105);
  insert into p53 values ('D/ACC5', d5, null);
  perform pg_temp.egal(array[(d5 is distinct from d4)::text, (select x.reference_gardee_decision_id::text from public.decisions_hausses x where x.id = d5)], array['true', d3::text],
                       '4 : deuxième réouverture (après un refus) : le pointeur reste sur le PREMIER porteur (l''accord), pas sur le refus');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACC'), 'negocie|95.00', '4 : le prix de référence reste 95,00 € (négocié)');
end $$;

-- ------------------------------------------------------------------ 4b : « Prix et hausses » sur un article déjà ouvert depuis une facture, sans nouvelle hausse : la même décision
do $$
declare dm uuid := pg_temp.id('D/MUL'); n int;
begin
  n := pg_temp.nb_dec();
  perform pg_temp.egal(pg_temp.decider('espace-a/REF-MUL', 'a_negocier'), dm, '4 : « À négocier » depuis Prix et hausses sur une ligne déjà ouverte depuis une facture, sans nouvelle hausse : la même décision');
  perform pg_temp.egal(pg_temp.nb_dec(), n, '4 : rien d''écrit');
end $$;

-- ------------------------------------------------------------------ 7 : « Accepter le nouveau prix » pendant qu'une ligne est ouverte (REF-ACD, accepté 100 €)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; dA uuid; dB uuid; d_acd0 uuid := pg_temp.dec('espace-a/REF-ACD'); d_acc uuid; v jsonb; r uuid;
begin
  dA := pg_temp.ouvrir(pg_temp.id(e || '/FA-ACD1'), 1, 106);
  insert into p53 values ('D/ACD-A', dA, null);
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACD'), 'accepte|100.00', '7 : ligne ouverte (106 €), le prix de référence reste 100,00 €');
  d_acc := public.accepter_prix_ligne(pg_temp.lig(pg_temp.id(e || '/FA-ACD2'), 1), 107, q);
  perform pg_temp.egal(pg_temp.etat(dA), 'terminee', '7 : « Accepter le nouveau prix » pendant que la ligne est ouverte : elle passe « terminée » (sans résultat)');
  perform pg_temp.vu('terminee');
  perform pg_temp.egal(pg_temp.res_de(dA), null::uuid, '7 : sans aucun résultat');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACD'), 'accepte|107.00', '7 : le prix de référence devient 107,00 € (accepté)');
  perform pg_temp.egal((select x.etat from public.v_negociations x where x.decision_id = dA), 'terminee', '7 : v_negociations dit aussi « terminée »');
  -- Une facture au-dessus du nouveau prix (109 €) : « à négocier » garde 107 €.
  dB := pg_temp.ouvrir(pg_temp.id(e || '/FA-ACD3'), 1, 109);
  insert into p53 values ('D/ACD-B', dB, null);
  perform pg_temp.egal((select x.reference_gardee_decision_id from public.decisions_hausses x where x.id = dB), d_acc, '7 : la nouvelle ligne garde la décision acceptée à 107 €');
  perform pg_temp.egal(round((pg_temp.disc(dB) ->> 'prix_reference_garde')::numeric, 2), 107.00, '7 : v_discussions : prix d''avant 107,00 €');
  -- Accord sans changement (107 €), puis un prix convenu plus haut que le prix en hausse (110 € pour 109 €), puis un refus.
  r := pg_temp.noter8(dB, 'obtenu', 107, null, 'Accord au prix de référence', 12.50);
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACD'), 'negocie|107.00', '4 : accord sans changement (107 €) : négocié à 107,00 €');
  perform pg_temp.egal((pg_temp.n(e || '/REF-ACD', 'economies_an'))::numeric, 73.06::numeric, '9 : 107 € convenu pour 109 € en hausse : économie exacte de 73,06 €');
  r := pg_temp.noter8(dB, 'obtenu', 110, null, 'Convenu plus haut');
  perform pg_temp.egal(pg_temp.n(e || '/REF-ACD', 'economies_an'), null::text, '9 : 110 € convenu pour 109 € en hausse : aucune économie');
  perform pg_temp.egal(pg_temp.noter8(dB, 'refuse', null, null, null) is not null, true, '4 : un accord devient un refus (« changer »)');
  perform pg_temp.egal(pg_temp.pr(e || '/REF-ACD'), 'accepte|107.00', '5 : refus : le prix d''avant (107,00 €) est gardé');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-ACD3'), 1)), 'accepte|107.00|109.00|10.00|2.00|20.00|1.87', '6 : FA-ACD3, 109 € pour 107 € après le refus : sonne (+2,00, +20,00, 1,87 %)');
end $$;

-- ------------------------------------------------------------------ 8 : les cinq états de v_discussions, les colonnes des vues refaites ; 9 : économies jamais négatives
do $$
declare v text;
begin
  -- Les cinq en même temps : REF-NEG contactée (en discussion), REF-RFS d'accord (100 €), REF-MUL encore à négocier, REF-ACD / REF-ACC terminée et refusée.
  perform public.noter_contact_decision(pg_temp.id('D/NEG'), 'achats-marqa@exemple.test');
  perform pg_temp.noter8(pg_temp.id('D/RFS'), 'obtenu', 100, null, 'Accord au prix d''avant');
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('D/MUL')), 'a_negocier', '8 : « à négocier » (REF-MUL, ouverte depuis une facture à deux lignes)');
  perform pg_temp.vu('a_negocier');
  perform pg_temp.egal((select count(*)::int from p53 where nom like 'ETAT/%'), 5, '8 : les cinq états ont été vus (terminee, refusee, accord, en_discussion, a_negocier)');
  perform pg_temp.egal((select count(distinct x.etat)::int from public.v_discussions x where x.etat in ('terminee', 'refusee', 'accord', 'en_discussion', 'a_negocier')), 5,
                       '8 : v_discussions donne les cinq états en même temps');
  perform pg_temp.egal((select count(*)::int from public.v_discussions x where x.etat not in ('terminee', 'refusee', 'accord', 'en_discussion', 'a_negocier')), 0, '8 : aucun autre état');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_prix_reference'::regclass and a.attnum > 0),
    'article_fournisseur_id,decision_id,resultat_id,genre,prix_reference,fixe_le,fixe_par,date_fin,article_reference_id,coefficient_decision,date_reference', '8 : v_prix_reference garde ses 11 colonnes, dans l''ordre');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_discussions'::regclass and a.attnum > 0),
    'decision_id,article_fournisseur_id,etat,decision_archivee_le,decide_par,decide_le,prix_decision,contacte_le,contacte_par,facture_origine_id,facture_origine_numero,facture_origine_date,'
    || 'ligne_origine_id,prix_facture_origine,quantite_origine,ecart_demande,prix_reference_garde,resultat_id,resultat,prix_obtenu,somme_remboursee', '8 : les colonnes de v_discussions');
  perform pg_temp.egal((select count(*)::int from public.v_negociations x where x.economies_an < 0 or x.economies_an_moyen < 0), 0, '9 : aucune économie négative dans v_negociations');
  perform pg_temp.egal((pg_temp.n('espace-a/REF-ECO', 'economies_an'))::numeric, 2191.78::numeric, '9 : avant 105 €, convenu 95 € : économie exacte de 2 191,78 € (10 € × 120, ramenés à l''année)');
  perform pg_temp.egal((select count(*)::int from public.v_negociations_totaux x where x.economies_an < 0), 0, '9 : aucun total par fournisseur négatif');
  perform pg_temp.egal((select count(*)::int from public.v_negociations x where x.etat = 'negociee' and x.prix_obtenu >= x.prix_avant and x.economies_an is not null), 0,
                       '9 : un prix convenu pas plus bas que le prix d''avant n''a aucune économie');
end $$;

-- ------------------------------------------------------------------ 2 : la garde refaite (rôle porte) : le contact ne s'écrit que par noter_contact_decision
do $$
declare q text := 'achats-marqa@exemple.test'; dm uuid := pg_temp.id('D/MUL'); dn uuid := pg_temp.id('D/NEG'); d_arch uuid := pg_temp.id('D/ACC0'); dnew uuid := pg_temp.id('D/NEW'); v timestamptz;
begin
  perform pg_temp.egal(current_user, 'porte', '2 : (le test tourne avec le rôle porte)');
  -- (a) sans le réglage de la fonction
  perform set_config('app.contact_hausse', '', false);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', q, dm), 'decision_figee');
  -- (b) avec le réglage posé sur une AUTRE décision
  perform set_config('app.contact_hausse', dnew::text, false);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', q, dm), 'decision_figee');
  -- (c) sur une décision archivée (le réglage est bien le sien)
  perform set_config('app.contact_hausse', d_arch::text, false);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', q, d_arch), 'decision_figee');
  -- (d) sur une ligne déjà contactée
  perform set_config('app.contact_hausse', dn::text, false);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', 'autre-personne@exemple.test', dn), 'decision_figee');
  -- (e) la personne est un robot : la contrainte de liste refuse
  perform set_config('app.contact_hausse', dm::text, false);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', 'n8n', dm), 'MESSAGE:decisions_hausses_contacte_par_liste');
  -- une autre colonne en même temps : refusé même avec le bon réglage
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L, ecart_demande = 1 where id = %L', q, dm), 'MESSAGE:permission denied');
  perform set_config('app.contact_hausse', '', false);
  perform pg_temp.egal((select contacte_le is null and contacte_par is null from public.decisions_hausses where id = dm), true, '2 : aucun de ces refus n''a rien écrit');
  -- (6) la date du contact est celle de la base, même si l'écriture donne une autre date.
  perform set_config('app.contact_hausse', dnew::text, false);
  update public.decisions_hausses set contacte_le = '2020-01-01', contacte_par = q where id = dnew;
  perform set_config('app.contact_hausse', '', false);
  select contacte_le into v from public.decisions_hausses where id = dnew;
  perform pg_temp.egal(v = now(), true, '6 : la garde force contacte_le à maintenant (la date donnée, 2020, n''est pas gardée)');
end $$;

-- ------------------------------------------------------------------ 7 : lignes relues par le robot après l'ouverture (REF-MUL, facture « à valider » à deux lignes)
do $$
declare q text := 'achats-marqa@exemple.test'; dm uuid := pg_temp.id('D/MUL'); fm uuid := pg_temp.id('espace-a/FA-MUL'); l_old uuid := pg_temp.lig(pg_temp.id('espace-a/FA-MUL'), 1); l_new uuid; n int;
begin
  n := pg_temp.nb_dec();
  perform pg_temp.relire(fm, jsonb_build_array(pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 550), pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 530)));
  perform pg_temp.egal(l_old is distinct from pg_temp.lig(fm, 1), true, '7 : la relecture donne de NOUVEAUX identifiants aux lignes');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 110, %L)', l_old, q), 'ligne_introuvable');
  l_new := pg_temp.lig(fm, 1);
  perform pg_temp.egal(public.mettre_a_negocier_ligne(l_new, 110, q), dm, '7 : la nouvelle ligne de la même facture rend la même décision (rien d''écrit)');
  perform pg_temp.egal(pg_temp.nb_dec(), n, '7 : aucune décision de plus');
  -- Relue moins chère (96 € : plus au-dessus de 100 €) : refus propre, pas une erreur technique.
  perform pg_temp.relire(fm, jsonb_build_array(pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 480), pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 470)));
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 96, %L)', pg_temp.lig(fm, 1), q), 'pas_de_depassement');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 110, %L)', l_new, q), 'ligne_introuvable');
  perform pg_temp.egal(pg_temp.nb_dec(), n, '7 : les refus n''écrivent rien');
end $$;

-- ------------------------------------------------------------------ X6 : contester_prix_ligne marche encore sur un prix gardé « négocié » (REF-NEG, 95 €, ligne ouverte « à négocier »)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; l uuid := pg_temp.lig(pg_temp.id('espace-a/FA-NEGVAL'), 1); c uuid;
begin
  perform pg_temp.egal(pg_temp.pr(e || '/REF-NEG'), 'negocie|95.00', 'X6 : départ, REF-NEG négocié à 95,00 € (prix gardé, une ligne est ouverte)');
  c := public.contester_prix_ligne(l, 100, q);
  perform pg_temp.egal(c is not null, true, 'X6 : la contestation est écrite sur un prix gardé « négocié »');
  perform pg_temp.egal((select round(x.prix_negocie, 2)::text || '|' || x.etat from public.v_contestations x where x.contestation_id = c), '95.00|contestee', 'X6 : elle lit le prix gardé (95,00 €)');
end $$;

-- ------------------------------------------------------------------ X5 : l'isolement par espace
reset role;
select pg_temp.regler_periode('espace-b', 12);
set role porte;
do $$
declare e text := 'espace-b'; q text := 'achats-marqb@exemple.test'; d uuid; f uuid;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur Xeres MARQB', '7530021');
  perform pg_temp.deux(e, 'A', 'REF-Y', 'Produit Y MARQB', 10, 900, 100, 10, 1000, 40);
  perform pg_temp.decider(e || '/REF-Y', 'acceptee');
  f := pg_temp.attente(e, 'A', 'FB-Y1', (select j from jour) - 2, jsonb_build_array(pg_temp.ligne('REF-Y', 'Produit Y MARQB', 10, 1100)));
  d := pg_temp.ouvrir(f, 1, 110);
  insert into p53 values ('B/D', d, null), ('B/F', f, null);
  perform pg_temp.egal((select count(*)::int from public.v_discussions), 1, 'X5 : espace-b voit sa seule discussion');
  perform pg_temp.egal((select count(*)::int from public.v_discussions where decision_id = pg_temp.id('D/MUL')), 0, 'X5 : espace-b ne voit rien d''espace-a');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 100, %L)', pg_temp.lig(pg_temp.id('espace-a/FA-ACD1'), 1), q), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', pg_temp.id('D/MUL'), q), 'decision_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_decision(%L, %L, 95, null, null, %L, null, null)', pg_temp.id('D/MUL'), 'obtenu', q), 'decision_introuvable');
  perform pg_temp.egal((select count(*)::int from public.v_prix_reference where article_fournisseur_id = pg_temp.id('espace-a/REF-ACC')), 0, 'X5 : espace-b ne lit aucun prix de référence d''espace-a');
  perform pg_temp.egal(public.porteur_reference(pg_temp.id('D/MUL')), null::uuid, 'X5 : porteur_reference ne lit rien d''espace-a depuis espace-b');
  perform pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_discussions where decision_id = pg_temp.id('B/D')), 0, 'X5 : espace-a ne voit rien d''espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_resultats x where x.decision_id = pg_temp.id('B/D')), 0, 'X5 : ni ses résultats');
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', pg_temp.id('B/D'), 'achats-marqa@exemple.test'), 'decision_introuvable');
end $$;
reset role;

-- ------------------------------------------------------------------ X4 : les droits
do $$
declare v_role text; v_f text; v_v text;
begin
  foreach v_v in array array['v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats'] loop
    foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_v, 'SELECT'), true, 'X4 : ' || v_role || ' lit ' || v_v);
    end loop;
    perform pg_temp.egal(has_table_privilege('public', 'public.' || v_v, 'SELECT') or has_table_privilege('porte', 'public.' || v_v, 'INSERT'), false, 'X4 : ' || v_v || ' ni public, ni écriture');
    perform pg_temp.egal((select c.reloptions::text from pg_class c where c.oid = ('public.' || v_v)::regclass) like '%security_invoker=true%', true, 'X4 : ' || v_v || ' lit avec les droits de celui qui demande');
  end loop;
  foreach v_f in array array['mettre_a_negocier_ligne(uuid, numeric, text, uuid)', 'noter_contact_decision(uuid, text, uuid)',
                             'noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)', 'decider_hausse(uuid, text, date, numeric, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || v_f, 'EXECUTE'), true, 'X4 : la porte appelle ' || v_f);
    perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.' || v_f, 'EXECUTE') or has_function_privilege('indicateurs', 'public.' || v_f, 'EXECUTE')
                         or has_function_privilege('public', 'public.' || v_f, 'EXECUTE'), false, 'X4 : ni n8n, ni indicateurs, ni public n''appellent ' || v_f);
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = ('public.' || v_f)::regprocedure), false, 'X4 : ' || v_f || ' ne passe pas outre la sécurité (pas de security definer)');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.porteur_reference(uuid)', 'EXECUTE') and has_function_privilege('robot_reflets', 'public.porteur_reference(uuid)', 'EXECUTE')
                       and has_function_privilege('indicateurs', 'public.porteur_reference(uuid)', 'EXECUTE') and not has_function_privilege('public', 'public.porteur_reference(uuid)', 'EXECUTE'),
                       true, 'X4 : porteur_reference : les trois rôles, jamais public');
  perform pg_temp.egal(to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)') is null, true, 'X4 : l''ancienne signature à 7 arguments n''existe plus (pas deux fonctions)');
  perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', 'contacte_le', 'UPDATE') and has_column_privilege('porte', 'public.decisions_hausses', 'contacte_par', 'UPDATE')
                       and has_column_privilege('porte', 'public.decisions_hausses', 'contacte_par_id', 'UPDATE'), true, 'X4 : la porte écrit le contact (trois colonnes)');
  perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', 'prix_decision', 'UPDATE') or has_column_privilege('porte', 'public.decisions_hausses', 'facture_origine_id', 'UPDATE')
                       or has_column_privilege('porte', 'public.decisions_hausses', 'reference_gardee_decision_id', 'UPDATE') or has_table_privilege('porte', 'public.decisions_hausses', 'DELETE'),
                       false, 'X4 : la porte ne modifie rien d''autre, ne supprime pas');
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_any_column_privilege(v_role, 'public.decisions_hausses', 'UPDATE') or has_table_privilege(v_role, 'public.decisions_hausses', 'INSERT'), false, 'X4 : ' || v_role || ' n''écrit pas les décisions');
  end loop;
end $$;
-- indicateurs et n8n ne touchent à aucun geste (refus de droit).
set role indicateurs;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 105, %L)', pg_temp.lig(pg_temp.id('espace-a/FA-ACC1'), 1), 'achats-marqa@exemple.test'), null);
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', pg_temp.id('D/MUL'), 'achats-marqa@exemple.test'), null);
  perform pg_temp.egal((select count(*)::int from public.v_discussions) > 0, true, 'X4 : indicateurs lit les discussions');
end $$;
reset role;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.noter_contact_decision(%L, %L)', pg_temp.id('D/MUL'), 'achats-marqa@exemple.test'), null);
  perform pg_temp.egal((select count(*)::int from public.v_discussions) > 0, true, 'X4 : robot_reflets lit les discussions');
end $$;
reset role;

-- ------------------------------------------------------------------ X1 : 052 rejouée = identique ; X2 : 051-revenir refuse tant que 052 est là
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
create temp table compte_avant as select (select count(*) from public.decisions_hausses) as d, (select count(*) from public.resultats_decisions) as r,
                                         (select count(*) from public.factures) as f, (select count(*) from public.journal_modifications) as j;
grant select on compte_avant to public;
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/073_references_fourre_tout.sql   -- 073 refait la règle des références dans les vues de 052 et 066
\ir ../migrations/230_vues_plus_rapides.sql   -- 230 réécrit v_negociations : un rejeu va jusqu'à la dernière migration
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare x record;
begin
  select * into x from pg_temp.etat_052();
  perform pg_temp.egal(x.vues, (select vues from def_depart), 'X1 : 052 rejouée deux fois, mêmes vues refaites et nouvelles');
  perform pg_temp.egal(x.autres, (select autres from def_depart), 'X1 : 052 rejouée, les autres vues intactes');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'X1 : 052 rejouée, mêmes droits');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'X1 : 052 rejouée, mêmes fonctions');
  perform pg_temp.egal((select array[d, r, f, j] from compte_avant), (select array[(select count(*) from public.decisions_hausses), (select count(*) from public.resultats_decisions),
                                                                                  (select count(*) from public.factures), (select count(*) from public.journal_modifications)]),
                       'X1 : 052 rejouée n''écrit aucune ligne (décisions, résultats, factures, journal)');
end $$;
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/051-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '051-revenir : la migration 052 est installée%') as refuse_051 \gset
\if :refuse_051
\else
do $$ begin raise exception 'X2 : 051-revenir.sql aurait dû refuser (052 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_discussions') is not null and to_regclass('public.v_prix_reference') is not null and to_regprocedure('public.accepter_prix_ligne(uuid, numeric, text, uuid)') is not null,
                       true, 'X2 : 051-revenir refusé, rien de retiré');
  perform pg_temp.egal((select vues from pg_temp.etat_052()), (select vues from def_depart), 'X2 : et les vues n''ont pas bougé');
end $$;

-- ------------------------------------------------------------------ X7 : vitesse, sur le jeu à volume (espace-v : 3 fournisseurs × 104 factures × 6 lignes)
set role porte;
-- espace-v : le jeu à volume (3 fournisseurs × 104 factures × 6 lignes, 50 groupes), avec des décisions SANS résultat.
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 3) s cross join generate_series(0, 3) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
do $$
declare a int; s int; g uuid; v uuid; q text := 'achats-marqv@exemple.test'; e record; i int := 0;
begin
  for a in 1..50 loop
    g := public.creer_article_reference('Groupe banc ' || a, 'sac', q);
    for s in 1..3 loop
      select x.id into v from public.articles_fournisseur x where x.reference = 'REF-' || s || '-' || a;
      if v is not null then perform public.valider_rapprochement(v, g, 1, q); end if;
    end loop;
  end loop;
  -- Des décisions sur les articles en hausse (60 au plus, les autres restent à traiter) : deux sur trois « À négocier », une sur trois « Acceptée ».
  for e in select h.article_fournisseur_id, h.date_dernier, h.prix_dernier from public.v_hausses_etat h where h.en_hausse order by h.article_fournisseur_id limit 60 loop
    i := i + 1;
    perform public.decider_hausse(e.article_fournisseur_id, case when i % 3 = 0 then 'acceptee' else 'a_negocier' end, e.date_dernier, e.prix_dernier, q);
  end loop;
end $$;
reset role;
analyze;
-- Un accord (90 % du prix) sur chaque décision « À négocier », noté « il y a 300 jours » ; les décisions « Acceptée » reculées de même (garde coupée le temps de l'écriture).
set role porte;
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
do $$
declare d record;
begin
  for d in select x.id, x.prix_decision from public.decisions_hausses x where x.decision = 'a_negocier' and x.archive_le is null loop
    perform public.noter_resultat_decision(d.id, 'obtenu', round(d.prix_decision * 0.9, 2), null, null, 'achats-marqv@exemple.test', null, 5);
  end loop;
end $$;
reset role;
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions set saisi_le = ((now() at time zone 'Europe/Paris') - interval '300 days') at time zone 'Europe/Paris' where espace_id = 'espace-v' and archive_le is null;
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
alter table public.decisions_hausses disable trigger ab_decisions_hausses_garde;
update public.decisions_hausses set decide_le = ((now() at time zone 'Europe/Paris') - interval '300 days') at time zone 'Europe/Paris' where espace_id = 'espace-v' and archive_le is null and decision = 'acceptee';
alter table public.decisions_hausses enable trigger ab_decisions_hausses_garde;
analyze;
set role porte;
do $$
declare v_ms numeric; v_n int; v_f uuid; v_l record; v_t0 timestamptz; v_id uuid; v_refs int;
begin
  select count(*)::int into v_refs from public.v_prix_reference;
  select count(*)::int into v_n from public.v_lignes_prix_reference;
  perform pg_temp.egal(v_refs >= 50, true, 'X7 départ : au moins 50 prix de référence (trouvé ' || v_refs || ')');
  perform pg_temp.egal(v_n >= 30, true, 'X7 départ : au moins 30 lignes au-dessus du prix de référence (trouvé ' || v_n || ')');
  select x.facture_id into v_f from public.v_lignes_prix_reference x group by x.facture_id order by count(*) desc, x.facture_id limit 1;
  v_ms := pg_temp.duree(format('select * from public.v_lignes_prix_reference where facture_id = %L', v_f));
  raise notice 'X7 vitesse : v_lignes_prix_reference (une facture) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_lignes_prix_reference (une facture) trop lente (% ms, attendu < 2 000)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_prix_reference');
  raise notice 'X7 vitesse : v_prix_reference en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_prix_reference trop lente (% ms)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_discussions');
  raise notice 'X7 vitesse : v_discussions en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_discussions trop lente (% ms)', v_ms; end if;
  perform pg_temp.egal((select count(*)::int from public.v_negociations x where x.economies_an > 0), (select count(*)::int from public.v_negociations x where x.etat = 'negociee' and x.economies_an is not null and x.prix_obtenu < x.prix_avant),
                       '9 : jeu à volume, des économies positives, seulement quand le prix convenu est plus bas');
  perform pg_temp.egal((select count(*)::int from public.v_negociations x where x.economies_an > 0) > 0, true, '9 : jeu à volume, au moins une économie positive');
  perform pg_temp.egal((select count(*)::int from public.v_negociations x where x.economies_an < 0 or x.economies_an_moyen < 0), 0, '9 : jeu à volume, aucune économie négative');
  v_ms := pg_temp.duree('select * from public.v_negociations');
  raise notice 'X7 vitesse : v_negociations en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_negociations trop lente (% ms)', v_ms; end if;
  -- Le geste lui-même (une ligne du jeu à volume).
  select x.ligne_id, x.prix_facture into v_l from public.v_lignes_prix_reference x where x.facture_id = v_f order by x.position limit 1;
  v_t0 := clock_timestamp();
  v_id := public.mettre_a_negocier_ligne(v_l.ligne_id, v_l.prix_facture, 'achats-marqv@exemple.test');
  v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
  raise notice 'X7 vitesse : mettre_a_negocier_ligne en % ms', round(v_ms, 1);
  if v_ms >= 2000 then raise exception 'X7 : mettre_a_negocier_ligne trop lent (% ms)', round(v_ms, 1); end if;
  perform pg_temp.egal(pg_temp.etat(v_id), 'a_negocier', 'X7 : la ligne du jeu à volume est « à négocier »');
  v_t0 := clock_timestamp();
  perform public.noter_contact_decision(v_id, 'achats-marqv@exemple.test');
  perform public.noter_resultat_decision(v_id, 'obtenu', round(v_l.prix_facture * 0.9, 2), null, null, 'achats-marqv@exemple.test', null, 3.5);
  v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
  raise notice 'X7 vitesse : contact + résultat en % ms', round(v_ms, 1);
  if v_ms >= 2000 then raise exception 'X7 : contact + résultat trop lents (% ms)', round(v_ms, 1); end if;
end $$;
reset role;

-- ------------------------------------------------------------------ X3 : 052-revenir remet les textes de 043, 048 et 051, retire le neuf, garde les colonnes et les lignes ; 052 rejouée : tout revient
-- Les comptes se lisent dans UN espace (la sécurité par ligne s'applique aussi à l'administrateur dans le mode « comme Cloud SQL »).
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
create temp table avant_retour as select (select count(*) from public.decisions_hausses) as d, (select count(*) from public.resultats_decisions) as r,
  (select count(*) from public.decisions_hausses where facture_origine_id is not null) as d_facture, (select count(*) from public.resultats_decisions where somme_remboursee is not null) as r_somme;
create temp table cols052 as select c.relname, string_agg(a.attname, ',' order by a.attnum) as cols from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations') group by c.relname;
grant select on avant_retour, cols052 to public;
\ir ../scripts/052-revenir.sql
create temp table apres_retour as
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations')) as vues,
         (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc), '|' order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('decider_hausse', 'noter_resultat_decision', 'decisions_hausses_garde')) as fonctions,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats')) as autres;
grant select on apres_retour to public;
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_discussions') is null and to_regclass('public.v_discussions_resultats') is null, true, 'X3 : 052-revenir retire les deux vues nouvelles');
  perform pg_temp.egal(to_regprocedure('public.mettre_a_negocier_ligne(uuid, numeric, text, uuid)') is null and to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is null
                       and to_regprocedure('public.porteur_reference(uuid)') is null, true, 'X3 : 052-revenir retire les trois fonctions nouvelles');
  perform pg_temp.egal(to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is null
                       and to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)') is not null, true, 'X3 : noter_resultat_decision redevient celle de 048 (7 arguments)');
  perform pg_temp.egal((select array[(select count(*) from public.decisions_hausses), (select count(*) from public.resultats_decisions),
                                     (select count(*) from public.decisions_hausses where facture_origine_id is not null), (select count(*) from public.resultats_decisions where somme_remboursee is not null)]),
                       (select array[d, r, d_facture, r_somme] from avant_retour), 'X3 : les colonnes et les lignes restent (décisions, résultats, factures d''origine, sommes remboursées)');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_name = 'decisions_hausses' and column_name in ('contacte_le', 'contacte_par', 'contacte_par_id', 'reference_gardee_decision_id',
                        'facture_origine_id', 'ligne_origine_id', 'prix_facture_origine', 'quantite_origine', 'ecart_demande')), 9, 'X3 : les 9 colonnes de decisions_hausses restent');
  perform pg_temp.egal(has_function_privilege('porte', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE')
                       and not has_function_privilege('robot_reflets', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE')
                       and not has_function_privilege('indicateurs', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE')
                       and not has_function_privilege('public', 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)', 'EXECUTE'), true,
                       'X3 : après 052-revenir, la fonction à 7 arguments est exécutable par la porte seule');
  perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', 'contacte_le', 'UPDATE') or has_column_privilege('porte', 'public.decisions_hausses', 'contacte_par', 'UPDATE'), false,
                       'X3 : la porte n''écrit plus le contact');
  perform pg_temp.egal((select string_agg(c.relname || ':' || c.cols, '|' order by c.relname) from (
                         select c.relname, string_agg(a.attname, ',' order by a.attnum) as cols from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                          where c.relnamespace = 'public'::regnamespace and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations') group by c.relname) c),
                       (select string_agg(relname || ':' || cols, '|' order by relname) from cols052), 'X3 : les trois vues refaites gardent les mêmes colonnes avant et après le retour');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_prix_reference', 'SELECT') and has_table_privilege('indicateurs', 'public.v_negociations', 'SELECT')
                       and not has_table_privilege('public', 'public.v_prix_reference', 'SELECT'), true, 'X3 : les trois vues gardent leurs droits de lecture');
end $$;
\ir ../scripts/052-revenir.sql
do $$
declare x record;
begin
  select * into x from apres_retour;
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations')), x.vues, 'X3 : 052-revenir rejoué, rien ne change');
end $$;
-- Le texte de 051 est mot pour mot celui d'un rejeu : 043 à 049, puis 051, donnent les mêmes vues et les mêmes fonctions que 052-revenir.
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/049_surcout_fournisseurs.sql
\ir ../migrations/051_prix_reference.sql
do $$
declare x record;
begin
  select * into x from apres_retour;
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relname in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations')), x.vues,
                       'X3 : après 052-revenir, v_prix_reference, v_lignes_prix_reference et v_negociations sont ÉGALES à celles d''un rejeu de 051');
  perform pg_temp.egal((select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc), '|' order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.proname in ('decider_hausse', 'noter_resultat_decision', 'decisions_hausses_garde')), x.fonctions,
                       'X3 : après 052-revenir, decider_hausse, noter_resultat_decision et la garde sont ÉGALES à celles d''un rejeu de 043 et 048 (octet pour octet)');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
                           and c.relname not in ('v_prix_reference', 'v_lignes_prix_reference', 'v_negociations', 'v_discussions', 'v_discussions_resultats')), x.autres,
                       'X3 : les autres vues intactes');
end $$;
-- Sans 052, un article « à négocier » ouvert depuis une facture n'a plus de prix de référence (texte de 051 : seulement un accord ou une acceptation).
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-MUL'), null::text, 'X3 : sans 052, une ligne « à négocier » sans accord n''a pas de prix de référence (règle de 051)');
end $$;
reset role;
-- 052 rejouée : tout revient.
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/073_references_fourre_tout.sql   -- 073 refait la règle des références dans les vues de 052 et 066
\ir ../migrations/230_vues_plus_rapides.sql   -- 230 : un rejeu va jusqu'à la dernière migration
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
do $$
declare x record;
begin
  select * into x from pg_temp.etat_052();
  perform pg_temp.egal(x.vues, (select vues from def_depart), 'X3 : 052 rejouée, les vues reviennent');
  perform pg_temp.egal(x.autres, (select autres from def_depart), 'X3 : 052 rejouée, les autres vues intactes');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'X3 : 052 rejouée, les droits reviennent');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'X3 : 052 rejouée, les fonctions reviennent');
  perform pg_temp.egal((select array[(select count(*) from public.decisions_hausses), (select count(*) from public.resultats_decisions)]), (select array[d, r] from avant_retour), 'X3 : mêmes lignes');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-ACC'), 'negocie|95.00', 'X3 : après le retour puis le rejeu, le prix négocié gardé (REF-ACC, 95,00 €) se relit');
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-MUL'), 'accepte|100.00', 'X3 : et la ligne ouverte garde de nouveau son prix d''avant (REF-MUL)');
  perform pg_temp.egal(pg_temp.etat(pg_temp.id('D/MUL')), 'a_negocier', 'X3 : v_discussions relit « à négocier »');
  perform pg_temp.egal(pg_temp.pr('espace-a/REF-NEG'), 'negocie|95.00', 'X3 : et le prix négocié (REF-NEG, 95,00 €)');
end $$;
reset role;
