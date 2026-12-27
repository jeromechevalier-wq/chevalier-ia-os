-- 54 : « NOTE DE SUIVI » sur une négociation en cours (migration 053, 03/12/2026, PR A : la base).
-- Données INVENTÉES (espaces espace-a, espace-b, espace-v ; e-mails @exemple.test, sans prénom). Factures datées PAR RAPPORT AU JOUR. Montants à partir de 100 €.
-- Chaque message d'erreur commence par le numéro du point prouvé (N1 à N9) ; X1 à X7 : rejeu, retours arrière, droits, espaces, vitesse.
-- Les lignes (prix de référence 100 € accepté, une facture « à valider » à 105 € sur chaque article) :
--   REF-1 « à négocier » (jamais contactée) ; REF-2 « en discussion » (contact noté) ; REF-3 avec un résultat (accord à 95 €) ; REF-4 « terminée » (remplacée par « Accepter le nouveau
--   prix ») ; REF-5 décision « acceptée » seulement ; REF-6 « à négocier » qui reçoit une note, puis le contact, puis le résultat ; REF-7 dans l'espace-b.
-- N1 : la note seule sur « à négocier » et « en discussion » (l'état ne bouge pas, ce n'est pas un contact) ; N2 : la note se remplace, l'ancienne reste dans le journal ;
-- N3 : double clic = rien d'écrit ; N4 : refus dans l'ordre ; N5 : la porte ne peut pas écrire les colonnes en direct ; N6 : le contact et le résultat marchent toujours ;
-- N7 : la vue v_discussions_suivi ; N8 : droits ; N9 : isolement par espace.
-- X1 : 053 rejouée = identique ; X2 : 052-revenir refuse tant que 053 est là ; X3 : 053-revenir remet la garde de 052 octet pour octet ; X4 : 052-revenir puis 052 puis 053 ;
-- X7 : vitesse (moins de 2 s).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p54 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p54 to public;

-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord (ce test rejoue 052 puis 053, qui remettent le texte de 052).
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
-- 155 (une facture rejetée ne sonne plus, 22/12/2026) a refait v_lignes_prix_reference et les trois gestes : 155-revenir EN PREMIER (ce test compare les textes de 052 après un rejeu).
\ir ../scripts/155-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
-- 065 (règle d'état des négociations) a refait v_hausses_etat : 065-revenir d'abord.
-- 079 (note d'appel) a refait la garde des décisions (decisions_hausses_garde, comparée en X1) et repose sur 063 : 079-revenir avant tout.
\ir ../scripts/079-revenir.sql
\ir ../scripts/066-revenir.sql
\ir ../scripts/065-revenir.sql
\ir ../scripts/063-revenir.sql
\ir ../scripts/060-revenir.sql
-- L'état de départ (053 installée), pour X1 (rejeu) et X3 (retour arrière).
create or replace function pg_temp.etat_053() returns table(vues text, droits text, fonctions text) language sql as $$
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')),
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where relnamespace = 'public'::regnamespace and relname in ('decisions_hausses', 'v_discussions', 'v_discussions_suivi'))
         || '|' || (select string_agg(a.attname || '=' || coalesce(a.attacl::text, ''), ',' order by a.attname) from pg_attribute a
                     where a.attrelid = 'public.decisions_hausses'::regclass and a.attnum > 0 and not a.attisdropped and a.attacl is not null),
         (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|'
                            order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('decider_hausse', 'noter_resultat_decision', 'mettre_a_negocier_ligne', 'noter_contact_decision', 'porteur_reference', 'decisions_hausses_garde',
                               'accepter_prix_ligne', 'contester_prix_ligne', 'noter_suivi_decision'))
$$;
create temp table def_depart as select * from pg_temp.etat_053();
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p54 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p54 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- attente(espace, fournisseur, numéro, date, lignes, type, sans SIREN) : une facture « à valider » ; son identifiant est gardé sous « espace/numéro ».
create or replace function pg_temp.attente(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture', p_sans_siren boolean default false)
returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p54 where nom = p_espace || '/NOM_' || p_cle),
                       case when p_sans_siren then null else (select txt from p54 where nom = p_espace || '/FO_' || p_cle) end, p_num, p_date, p_lignes, p_type);
  insert into p54 values (p_espace || '/' || p_num, f, null);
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
  insert into p54 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p54 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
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
create or replace function pg_temp.vu(p_etat text) returns void language sql as $$ insert into p54 values ('ETAT/' || p_etat, null, null) on conflict do nothing $$;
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


-- ------------------------------------------------------------------ Les aides propres à ce test (053)
create or replace function pg_temp.suivi(p_dec uuid, p_note text) returns uuid language sql as $$
  select public.noter_suivi_decision(p_dec, p_note, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.sql_suivi(p_dec uuid, p_note text, p_qui text) returns text language sql as $$
  select format('select public.noter_suivi_decision(%L, %L, %L)', p_dec, p_note, p_qui)
$$;
create or replace function pg_temp.note_de(p_dec uuid) returns text language sql as $$ select note_suivi from public.v_discussions_suivi where decision_id = p_dec $$;
create or replace function pg_temp.nb_suivi_jrn(p_dec uuid) returns int language sql as $$
  select count(*)::int from public.journal_modifications j where j.enregistrement_id = p_dec and j.apres ->> 'raison' = 'note de suivi'
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte)
select pg_temp.regler_periode('espace-a', 12);
select pg_temp.regler_periode('espace-b', 12);
set role porte;
do $$
declare e text := 'espace-a'; q text := 'suivi-marqa@exemple.test'; r text; v_j date := (select j from jour); f uuid;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7540011');
  foreach r in array array['REF-1', 'REF-2', 'REF-3', 'REF-4', 'REF-5', 'REF-6'] loop
    perform pg_temp.deux(e, 'A', r, 'Article ' || r, 10, 900, 200, 10, 1000, 40);
    perform pg_temp.decider(e || '/' || r, 'acceptee');
    -- une facture « à valider » à 105 € (10 unités) : la ligne dépasse le prix de référence (100 €)
    perform pg_temp.attente(e, 'A', 'FA-' || r, v_j - 2, jsonb_build_array(pg_temp.ligne(r, 'Article ' || r, 10, 1050)));
  end loop;
  perform pg_temp.attente(e, 'A', 'FA-REF-4B', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-4', 'Article REF-4', 10, 1070)));
end $$;
-- Les lignes « à négocier » (par le geste d'une facture), comme l'écran.
do $$
declare e text := 'espace-a'; q text := 'suivi-marqa@exemple.test'; d uuid;
begin
  perform pg_temp.entrer(e, q);
  insert into p54 values ('D/1', pg_temp.ouvrir(pg_temp.id(e || '/FA-REF-1'), 1, 105), null);
  d := pg_temp.ouvrir(pg_temp.id(e || '/FA-REF-2'), 1, 105);
  insert into p54 values ('D/2', d, null);
  perform public.noter_contact_decision(d, q);
  d := pg_temp.ouvrir(pg_temp.id(e || '/FA-REF-3'), 1, 105);
  insert into p54 values ('D/3', d, null);
  perform public.noter_resultat_decision(d, 'obtenu', 95, null, 'Remise obtenue au téléphone', q);
  -- REF-4 : « à négocier » puis remplacée par « Accepter le nouveau prix » (107 €) : la ligne devient « terminée ».
  d := pg_temp.ouvrir(pg_temp.id(e || '/FA-REF-4'), 1, 105);
  insert into p54 values ('D/4', d, null);
  perform public.accepter_prix_ligne(pg_temp.lig(pg_temp.id(e || '/FA-REF-4B'), 1), 107, q);
  -- REF-5 : la décision « acceptée » reste telle quelle.
  insert into p54 values ('D/5', pg_temp.dec(e || '/REF-5'), null);
  insert into p54 values ('D/6', pg_temp.ouvrir(pg_temp.id(e || '/FA-REF-6'), 1, 105), null);
end $$;

-- ------------------------------------------------------------------ N1 : la note seule (« à négocier » puis « en discussion »)
do $$
declare q text := 'suivi-marqa@exemple.test'; d1 uuid := pg_temp.id('D/1'); d2 uuid := pg_temp.id('D/2'); c0 timestamptz; v_retard boolean; n0 int;
begin
  perform pg_temp.entrer('espace-a', q);
  perform pg_temp.egal(pg_temp.etat(d1), 'a_negocier', 'N1 départ : REF-1 est « à négocier »');
  perform pg_temp.egal(pg_temp.etat(d2), 'en_discussion', 'N1 départ : REF-2 est « en discussion »');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), 0, 'N1 départ : aucune note de suivi');
  select x2.contacte_le into c0 from public.v_discussions x2 where x2.decision_id = d2;
  n0 := (select count(*)::int from public.decisions_hausses);
  -- « à négocier »
  perform pg_temp.egal(pg_temp.suivi(d1, '  3 déc. e-mail envoyé  '), d1, 'N1 : l''identifiant de la décision est rendu');
  perform pg_temp.egal(pg_temp.note_de(d1), '3 déc. e-mail envoyé', 'N1 : la note est écrite, sans les espaces autour');
  perform pg_temp.egal(pg_temp.etat(d1), 'a_negocier', 'N1 : la ligne reste « à négocier »');
  perform pg_temp.egal((select x2.contacte_le from public.v_discussions x2 where x2.decision_id = d1), null::timestamptz, 'N1 : ce n''est pas un contact (contacte_le reste vide)');
  perform pg_temp.egal((select note_suivi_par from public.v_discussions_suivi where decision_id = d1), q, 'N1 : la personne est notée');
  perform pg_temp.egal((select note_suivi_le is not null from public.v_discussions_suivi where decision_id = d1), true, 'N1 : la date est posée par la base');
  perform pg_temp.egal((select x2.facture_origine_id from public.v_discussions_suivi x2 where x2.decision_id = d1), pg_temp.id('espace-a/FA-REF-1'), 'N1 : la vue donne la facture d''origine');
  perform pg_temp.egal((select x2.etat from public.v_negociations x2 where x2.decision_id = d1), 'a_negocier', 'N1 : v_negociations dit toujours « à négocier »');
  select en_retard into v_retard from public.v_negociations where decision_id = d1;
  perform pg_temp.egal(v_retard, false, 'N1 : le drapeau « en retard » ne bouge pas (la note n''est pas un contact)');
  perform pg_temp.egal(pg_temp.nb_suivi_jrn(d1), 1, 'N1 : une ligne de journal « note de suivi »');
  perform pg_temp.egal((select j.apres ->> 'note_longueur' from public.journal_modifications j where j.enregistrement_id = d1 and j.apres ->> 'raison' = 'note de suivi'), '20',
                       'N1 : le journal garde la longueur de la note');
  perform pg_temp.egal((select count(*)::int from public.decisions_hausses), n0, 'N1 : aucune décision de plus (rien d''archivé ni de créé)');
  -- « en discussion »
  perform pg_temp.suivi(d2, 'Relancé par téléphone le 3 déc., rappel promis');
  perform pg_temp.egal(pg_temp.etat(d2), 'en_discussion', 'N1 : la ligne reste « en discussion »');
  perform pg_temp.egal((select x2.contacte_le from public.v_discussions x2 where x2.decision_id = d2), c0, 'N1 : et la date du contact n''a pas bougé');
  perform pg_temp.egal(pg_temp.note_de(d2), 'Relancé par téléphone le 3 déc., rappel promis', 'N1 : la note de la ligne « en discussion »');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), 2, 'N7 : la vue liste les deux notes');
  -- une note de 20 000 caractères est acceptée
  perform pg_temp.suivi(pg_temp.id('D/6'), repeat('x', 20000));
  perform pg_temp.egal(char_length(pg_temp.note_de(pg_temp.id('D/6'))), 20000, 'N1 : 20 000 caractères au plus : la limite est acceptée');
  perform pg_temp.suivi(pg_temp.id('D/6'), 'Courrier recommandé envoyé');
end $$;

-- ------------------------------------------------------------------ N2 : la note se remplace ; l'ancienne reste dans le journal
do $$
declare q text := 'suivi-marqa@exemple.test'; d1 uuid := pg_temp.id('D/1'); le0 timestamptz; v_av text;
begin
  perform pg_temp.entrer('espace-a', q);
  select note_suivi_le into le0 from public.v_discussions_suivi where decision_id = d1;
  perform pg_temp.suivi(d1, '3 déc. e-mail envoyé ; 5 déc. relance envoyée');
  perform pg_temp.egal(pg_temp.note_de(d1), '3 déc. e-mail envoyé ; 5 déc. relance envoyée', 'N2 : la nouvelle note remplace l''ancienne');
  perform pg_temp.egal(pg_temp.nb_suivi_jrn(d1), 2, 'N2 : deux lignes de journal « note de suivi »');
  select string_agg(coalesce(j.avant ->> 'note_suivi', ''), '|' order by j.id) into v_av from public.journal_modifications j
   where j.enregistrement_id = d1 and j.apres ->> 'raison' = 'note de suivi';
  perform pg_temp.egal(v_av, '|3 déc. e-mail envoyé', 'N2 : le journal garde la note d''AVANT (vide la 1re fois, puis « 3 déc. e-mail envoyé »)');
  perform pg_temp.egal((select note_suivi_le > le0 from public.v_discussions_suivi where decision_id = d1), true, 'N2 : la date de la note est celle de la dernière écriture');
  perform pg_temp.egal(pg_temp.etat(d1), 'a_negocier', 'N2 : toujours « à négocier »');
end $$;

-- ------------------------------------------------------------------ N3 : double clic = rien d'écrit
do $$
declare q text := 'suivi-marqa@exemple.test'; d1 uuid := pg_temp.id('D/1'); le0 timestamptz; nj int;
begin
  perform pg_temp.entrer('espace-a', q);
  select note_suivi_le into le0 from public.v_discussions_suivi where decision_id = d1;
  nj := pg_temp.nb_suivi_jrn(d1);
  perform pg_temp.egal(pg_temp.suivi(d1, '  3 déc. e-mail envoyé ; 5 déc. relance envoyée '), d1, 'N3 : la même note rend l''identifiant');
  perform pg_temp.egal((select note_suivi_le from public.v_discussions_suivi where decision_id = d1), le0, 'N3 : la date n''a pas bougé');
  perform pg_temp.egal(pg_temp.nb_suivi_jrn(d1), nj, 'N3 : aucune ligne de journal de plus');
end $$;

-- ------------------------------------------------------------------ N4 : refus, dans l'ordre
do $$
declare q text := 'suivi-marqa@exemple.test'; d1 uuid := pg_temp.id('D/1'); inconnu uuid := gen_random_uuid(); nj int; n1 text;
begin
  perform pg_temp.entrer('espace-a', q);
  nj := (select count(*)::int from public.journal_modifications); n1 := pg_temp.note_de(d1);
  -- 1 : qui, avant tout (même avec une note vide et une décision inconnue)
  perform pg_temp.doit_echouer(format('select public.noter_suivi_decision(%L, %L, %L)', inconnu, '', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_suivi_decision(%L, %L, null)', d1, 'note'), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_suivi_decision(%L, %L, %L)', d1, 'note', '   '), 'qui_obligatoire');
  -- 2 : note vide (avant la décision inconnue)
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(inconnu, '', q), 'note_vide');
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(inconnu, E'  \n\t ', q), 'note_vide');
  perform pg_temp.doit_echouer(format('select public.noter_suivi_decision(%L, null, %L)', d1, q), 'note_vide');
  -- 3 : note trop longue (avant la décision inconnue)
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(inconnu, repeat('x', 20001), q), 'note_trop_longue');
  -- 4 : décision inconnue
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(inconnu, 'note', q), 'decision_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_suivi_decision(null, %L, %L)', 'note', q), 'decision_introuvable');
  -- 5 : décision remplacée (archivée) : REF-4 a été remplacée par « Accepter le nouveau prix »
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(pg_temp.id('D/4'), 'note', q), 'decision_changee');
  -- 6 : pas « à négocier » (décision acceptée)
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(pg_temp.id('D/5'), 'note', q), 'pas_a_negocier');
  -- 7 : un résultat est déjà noté
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(pg_temp.id('D/3'), 'note', q), 'resultat_deja_note');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), nj, 'N4 : aucun refus n''écrit dans le journal');
  perform pg_temp.egal(pg_temp.note_de(d1), n1, 'N4 : aucun refus ne change la note');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi where decision_id in (pg_temp.id('D/3'), pg_temp.id('D/4'), pg_temp.id('D/5'))), 0, 'N4 : aucune note sur les lignes refusées');
end $$;

-- ------------------------------------------------------------------ N5 : la porte ne peut pas écrire les colonnes en direct, ni changer autre chose avec
do $$
declare q text := 'suivi-marqa@exemple.test'; d1 uuid := pg_temp.id('D/1'); d3 uuid := pg_temp.id('D/3'); d4 uuid := pg_temp.id('D/4'); n1 text := pg_temp.note_de(pg_temp.id('D/1'));
begin
  perform pg_temp.entrer('espace-a', q);
  -- sans le réglage de la fonction
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L where id = %L', 'écrit en direct', q, d1), 'decision_figee');
  -- avec le réglage, mais un autre champ change aussi (le prix de la décision)
  perform set_config('app.suivi_hausse', d1::text, true);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L, prix_decision = prix_decision + 1 where id = %L', 'autre champ', q, d1), null);   -- la porte n''a même pas le droit d''écrire ce champ
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L, contacte_le = now(), contacte_par = %L where id = %L', 'contact en douce', q, q, d1), 'decision_figee');
  -- avec le réglage, mais en archivant en même temps
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L, archive_le = now() where id = %L', 'archivage', q, d1), 'decision_figee');
  -- avec le réglage d'une AUTRE décision
  perform set_config('app.suivi_hausse', d3::text, true);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L where id = %L', 'autre ligne', q, d1), 'decision_figee');
  -- une décision archivée : refusée même avec son réglage
  perform set_config('app.suivi_hausse', d4::text, true);
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L, note_suivi_par = %L where id = %L', 'archivée', q, d4), 'decision_figee');
  perform set_config('app.suivi_hausse', '', true);
  -- le contact seul ne passe toujours que par sa branche (note intacte)
  perform pg_temp.doit_echouer(format('update public.decisions_hausses set contacte_le = now(), contacte_par = %L where id = %L', q, d3), 'decision_figee');
  -- une personne invalide (un robot seul) : refusée par la liste (règle 14)
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(d1, 'note', 'n8n'), null);
  perform pg_temp.egal(pg_temp.note_de(d1), n1, 'N5 : la note n''a pas bougé après tous ces refus');
  perform pg_temp.egal((select prix_decision from public.decisions_hausses where id = d1), 105::numeric, 'N5 : le prix de la décision n''a pas bougé');
  perform pg_temp.egal(pg_temp.etat(d1), 'a_negocier', 'N5 : l''état n''a pas bougé');
end $$;

-- ------------------------------------------------------------------ N6 : le contact et le résultat marchent toujours (la note de suivi reste en place)
do $$
declare q text := 'suivi-marqa@exemple.test'; d6 uuid := pg_temp.id('D/6'); n6 text; r uuid; nj int;
begin
  perform pg_temp.entrer('espace-a', q);
  n6 := pg_temp.note_de(d6);
  perform pg_temp.egal(pg_temp.etat(d6), 'a_negocier', 'N6 départ : REF-6 « à négocier », avec sa note');
  perform pg_temp.egal(public.noter_contact_decision(d6, q), d6, 'N6 : « C''est fait, je l''ai contacté » marche sur une ligne qui a une note');
  perform pg_temp.egal(pg_temp.etat(d6), 'en_discussion', 'N6 : la ligne passe « en discussion »');
  perform pg_temp.egal(pg_temp.note_de(d6), n6, 'N6 : la note de suivi est gardée');
  perform pg_temp.suivi(d6, n6 || ' ; rappelé le 4 déc.');
  perform pg_temp.egal(pg_temp.etat(d6), 'en_discussion', 'N6 : une note sur une ligne contactée ne la change pas');
  r := public.noter_resultat_decision(d6, 'obtenu', 96, null, 'Prix convenu au téléphone', q);
  perform pg_temp.egal(pg_temp.etat(d6), 'accord', 'N6 : le résultat se note (accord)');
  perform pg_temp.egal((select x.prix_obtenu from public.v_discussions x where x.decision_id = d6), 96::numeric, 'N6 : prix obtenu 96 €');
  perform pg_temp.egal((select r2.note from public.resultats_decisions r2 where r2.id = r), 'Prix convenu au téléphone', 'N6 : la note du résultat est celle qui est donnée (la fenêtre l''a préremplie)');
  nj := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(d6, 'trop tard', q), 'resultat_deja_note');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), nj, 'N6 : rien n''est écrit après le résultat');
  -- un nouveau résultat (« changer ») marche toujours
  perform pg_temp.egal(public.noter_resultat_decision(d6, 'refuse', null, null, null, q) is not null, true, 'N6 : « changer » le résultat marche toujours');
  -- « à négocier » depuis une autre facture, décider_hausse : la porte écrit toujours
  perform pg_temp.egal(public.mettre_a_negocier_ligne(pg_temp.lig(pg_temp.id('espace-a/FA-REF-5'), 1), 105, q) is not null, true, 'N6 : « à négocier » depuis une facture marche toujours');
end $$;

-- ------------------------------------------------------------------ N8 : droits
reset role;
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$
declare f text := 'public.noter_suivi_decision(uuid, text, text, uuid)'; c text;
begin
  perform pg_temp.egal(has_function_privilege('porte', f, 'EXECUTE'), true, 'N8 : la porte exécute noter_suivi_decision');
  perform pg_temp.egal(has_function_privilege('robot_reflets', f, 'EXECUTE') or has_function_privilege('indicateurs', f, 'EXECUTE') or has_function_privilege('public', f, 'EXECUTE'), false,
                       'N8 : ni n8n (robot_reflets), ni indicateurs, ni public n''exécutent noter_suivi_decision');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_discussions_suivi', 'SELECT') and has_table_privilege('robot_reflets', 'public.v_discussions_suivi', 'SELECT')
                       and has_table_privilege('indicateurs', 'public.v_discussions_suivi', 'SELECT'), true, 'N8 : les trois rôles lisent la vue');
  perform pg_temp.egal(has_table_privilege('public', 'public.v_discussions_suivi', 'SELECT'), false, 'N8 : public ne lit pas la vue');
  foreach c in array array['note_suivi', 'note_suivi_le', 'note_suivi_par', 'note_suivi_par_id'] loop
    perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', c, 'UPDATE'), true, 'N8 : la porte peut modifier ' || c || ' (la garde décide)');
    perform pg_temp.egal(has_column_privilege('robot_reflets', 'public.decisions_hausses', c, 'UPDATE') or has_column_privilege('indicateurs', 'public.decisions_hausses', c, 'UPDATE'), false,
                         'N8 : ni le robot ni les indicateurs ne modifient ' || c);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() m where m.objet = 'decisions_hausses' and m.champ like 'note_suivi%' and m.modifiable = 'non' and m.categorie = 'saisi'), 4,
                       'N8 : le mode d''emploi dit « non modifiable » pour les 4 colonnes');
end $$;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
select pg_temp.doit_echouer(format('select public.noter_suivi_decision(%L, %L, %L)', pg_temp.id('D/1'), 'note du robot', 'n8n@exemple.test'), null);
select pg_temp.doit_echouer(format('update public.decisions_hausses set note_suivi = %L where id = %L', 'robot', pg_temp.id('D/1')), null);
reset role;

-- ------------------------------------------------------------------ N9 : isolement par espace
set role porte;
select pg_temp.entrer('espace-b', 'suivi-marqb@exemple.test');
do $$
declare e text := 'espace-b'; q text := 'suivi-marqb@exemple.test'; v_j date := (select j from jour); d uuid;
begin
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Comptoir Provençal des Matériaux de Construction', '7540012');
  perform pg_temp.deux(e, 'A', 'REF-7', 'Article REF-7', 10, 900, 200, 10, 1000, 40);
  perform pg_temp.decider(e || '/REF-7', 'acceptee');
  perform pg_temp.attente(e, 'A', 'FB-REF-7', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-7', 'Article REF-7', 10, 1050)));
  d := pg_temp.ouvrir(pg_temp.id(e || '/FB-REF-7'), 1, 105);
  insert into p54 values ('D/7', d, null);
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), 0, 'N9 : l''espace-b ne voit aucune note de l''espace-a');
  perform pg_temp.doit_echouer(pg_temp.sql_suivi(pg_temp.id('D/1'), 'tentative d''un autre espace', q), 'decision_introuvable');
  perform pg_temp.suivi(d, 'Note de l''espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), 1, 'N9 : l''espace-b voit sa propre note');
end $$;
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi where decision_id = pg_temp.id('D/7')), 0, 'N9 : l''espace-a ne voit pas la note de l''espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), 3, 'N9 : l''espace-a garde ses 3 notes (REF-1, REF-2, REF-6)');
end $$;
reset role;

-- ------------------------------------------------------------------ X1 : 053 rejouée = identique ; X2 : 052-revenir refuse tant que 053 est là
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
create temp table compte_avant as select (select count(*) from public.decisions_hausses) as d, (select count(*) from public.resultats_decisions) as r,
                                         (select count(*) from public.journal_modifications) as j, (select count(*) from public.decisions_hausses where note_suivi is not null) as n;
grant select on compte_avant to public;
\ir ../migrations/053_note_suivi.sql
\ir ../migrations/053_note_suivi.sql
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$
declare x record;
begin
  select * into x from pg_temp.etat_053();
  perform pg_temp.egal(x.vues, (select vues from def_depart), 'X1 : 053 rejouée deux fois, mêmes vues');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'X1 : 053 rejouée, mêmes droits');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'X1 : 053 rejouée, mêmes fonctions (garde comprise)');
  perform pg_temp.egal((select array[d, r, j, n] from compte_avant), (select array[(select count(*) from public.decisions_hausses), (select count(*) from public.resultats_decisions),
                                                                                  (select count(*) from public.journal_modifications), (select count(*) from public.decisions_hausses where note_suivi is not null)]),
                       'X1 : 053 rejouée n''écrit aucune ligne (décisions, résultats, journal, notes)');
end $$;
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/052-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '052-revenir : la migration 053 est installée%') as refuse_052 \gset
\if :refuse_052
\else
do $$ begin raise exception 'X2 : 052-revenir.sql aurait dû refuser (053 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_discussions') is not null and to_regclass('public.v_discussions_suivi') is not null
                       and to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is not null, true, 'X2 : 052-revenir refusé, rien de retiré');
  perform pg_temp.egal((select vues from pg_temp.etat_053()), (select vues from def_depart), 'X2 : et les vues n''ont pas bougé');
  perform pg_temp.egal((select fonctions from pg_temp.etat_053()), (select fonctions from def_depart), 'X2 : ni les fonctions');
end $$;

-- ------------------------------------------------------------------ X7 : vitesse, sur un jeu à volume (espace-v : 2 fournisseurs × 52 factures × 6 lignes)
set role porte;
select pg_temp.regler_periode('espace-v', 12);
select pg_temp.entrer('espace-v', 'suivi-marqv@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 2) s cross join generate_series(0, 1) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
do $$
declare e record; i int := 0; q text := 'suivi-marqv@exemple.test'; v_t0 timestamptz; v_ms numeric; v_n int; d record; v_id uuid;
begin
  for e in select h.article_fournisseur_id, h.date_dernier, h.prix_dernier from public.v_hausses_etat h where h.en_hausse order by h.article_fournisseur_id limit 60 loop
    i := i + 1;
    perform public.decider_hausse(e.article_fournisseur_id, 'a_negocier', e.date_dernier, e.prix_dernier, q);
  end loop;
  perform pg_temp.egal(i >= 20, true, 'X7 départ : au moins 20 articles en hausse décidés (trouvé ' || i || ')');
  -- une note sur chaque ligne, puis la mesure
  v_t0 := clock_timestamp();
  for d in select x.id from public.decisions_hausses x where x.decision = 'a_negocier' and x.archive_le is null loop
    perform public.noter_suivi_decision(d.id, 'Courriel envoyé au fournisseur, réponse attendue ' || d.id::text, q);
    v_n := coalesce(v_n, 0) + 1;
  end loop;
  v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000 / greatest(v_n, 1);
  raise notice 'X7 vitesse : noter_suivi_decision (% appels) en % ms par appel', v_n, round(v_ms, 1);
  if v_ms >= 2000 then raise exception 'X7 : noter_suivi_decision trop lente (% ms)', round(v_ms, 1); end if;
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi), v_n, 'X7 : une note par ligne dans la vue');
  v_ms := pg_temp.duree('select * from public.v_discussions_suivi');
  raise notice 'X7 vitesse : v_discussions_suivi en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_discussions_suivi trop lente (% ms)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_discussions');
  raise notice 'X7 vitesse : v_discussions (inchangée) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_discussions trop lente (% ms)', v_ms; end if;
  v_ms := pg_temp.duree('select * from public.v_negociations');
  raise notice 'X7 vitesse : v_negociations (inchangée) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_negociations trop lente (% ms)', v_ms; end if;
  -- la lecture par décision (comme l'écran) : une ligne parmi tout le jeu
  select x.id into v_id from public.decisions_hausses x where x.decision = 'a_negocier' and x.archive_le is null limit 1;
  v_ms := pg_temp.duree(format('select * from public.v_discussions_suivi where decision_id = %L', v_id));
  raise notice 'X7 vitesse : v_discussions_suivi (une ligne) en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'X7 : v_discussions_suivi (une ligne) trop lente (% ms)', v_ms; end if;
end $$;
reset role;

-- ------------------------------------------------------------------ X3 : 053-revenir remet la garde de 052 octet pour octet, retire le neuf, garde les colonnes et les lignes
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
create temp table avant_retour as select (select count(*) from public.decisions_hausses) as d, (select count(*) from public.decisions_hausses where note_suivi is not null) as n,
  (select count(*) from public.journal_modifications) as j, (select md5(prosrc) from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace) as garde_053;
grant select on avant_retour to public;
\ir ../scripts/053-revenir.sql
create temp table apres_retour as
  select (select md5(prosrc) from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace) as garde,
         (select proacl::text from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace) as garde_droits,
         (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_discussions_suivi') as vues;
grant select on apres_retour to public;
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_discussions_suivi') is null, true, 'X3 : 053-revenir retire la vue nouvelle');
  perform pg_temp.egal(to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is null, true, 'X3 : 053-revenir retire la fonction nouvelle');
  perform pg_temp.egal((select array[(select count(*) from public.decisions_hausses), (select count(*) from public.decisions_hausses where note_suivi is not null), (select count(*) from public.journal_modifications)]),
                       (select array[d, n, j] from avant_retour), 'X3 : les colonnes et les lignes restent (décisions, notes écrites, journal)');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_name = 'decisions_hausses' and column_name in ('note_suivi', 'note_suivi_le', 'note_suivi_par', 'note_suivi_par_id')), 4,
                       'X3 : les 4 colonnes de decisions_hausses restent');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.decisions_hausses'::regclass and conname in ('decisions_hausses_note_suivi_pleine', 'decisions_hausses_note_suivi_par_liste')), 2,
                       'X3 : les deux contraintes restent');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() m where m.objet = 'decisions_hausses' and m.champ like 'note_suivi%'), 4, 'X3 : le mode d''emploi reste');
  perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', 'note_suivi', 'UPDATE') or has_column_privilege('porte', 'public.decisions_hausses', 'note_suivi_le', 'UPDATE')
                       or has_column_privilege('porte', 'public.decisions_hausses', 'note_suivi_par', 'UPDATE') or has_column_privilege('porte', 'public.decisions_hausses', 'note_suivi_par_id', 'UPDATE'), false,
                       'X3 : la porte n''écrit plus la note de suivi');
  perform pg_temp.egal(has_column_privilege('porte', 'public.decisions_hausses', 'contacte_le', 'UPDATE'), true, 'X3 : la porte écrit toujours le contact (052 intacte)');
  perform pg_temp.egal((select not (prosrc like '%suivi_hausse%') from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace), true, 'X3 : la garde n''a plus la branche de la note');
  perform pg_temp.egal((select garde from apres_retour) is distinct from (select garde_053 from avant_retour), true, 'X3 : la garde a bien changé');
  perform pg_temp.egal(to_regclass('public.v_discussions') is not null and to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is not null
                       and to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is not null, true, 'X3 : 052 reste en place');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
select pg_temp.doit_echouer(pg_temp.sql_suivi(pg_temp.id('D/1'), 'après le retour', 'suivi-marqa@exemple.test'), null);
do $$ begin
  -- le contact et le résultat marchent comme avant 053 (REF-5 : la ligne ouverte par N6)
  perform pg_temp.egal(public.noter_contact_decision((select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id('espace-a/REF-5') and d.archive_le is null),
                                                     'suivi-marqa@exemple.test') is not null, true, 'X3 : après 053-revenir, le contact se note encore');
end $$;
reset role;
-- 053-revenir rejoué : rien ne change
\ir ../scripts/053-revenir.sql
do $$
declare x record;
begin
  select * into x from apres_retour;
  perform pg_temp.egal((select md5(prosrc) from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace), x.garde, 'X3 : 053-revenir rejoué, la garde est la même');
  perform pg_temp.egal((select proacl::text from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace), x.garde_droits, 'X3 : et ses droits aussi');
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'v_discussions_suivi'), x.vues, 'X3 : les vues n''ont pas bougé');
end $$;
-- La garde de 052 octet pour octet : un rejeu de 052 donne le même texte que 053-revenir.
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/073_references_fourre_tout.sql   -- 073 refait la règle des références dans les vues
\ir ../migrations/228_vues_plus_rapides.sql   -- 228 : un rejeu va jusqu'à la dernière migration
do $$ begin
  perform pg_temp.egal((select md5(prosrc) from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace), (select garde from apres_retour),
                       'X3 : après 053-revenir, la garde est ÉGALE à celle d''un rejeu de 052 (octet pour octet)');
  perform pg_temp.egal((select proacl::text from pg_proc where proname = 'decisions_hausses_garde' and pronamespace = 'public'::regnamespace), (select garde_droits from apres_retour),
                       'X3 : et ses droits sont ÉGAUX à ceux d''un rejeu de 052');
end $$;

-- ------------------------------------------------------------------ X4 : 053 rejouée, tout revient ; la chaîne complète 053-revenir, 052-revenir, 052, 053
\ir ../migrations/053_note_suivi.sql
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$
declare x record;
begin
  select * into x from pg_temp.etat_053();
  perform pg_temp.egal(x.vues, (select vues from def_depart), 'X4 : 053 rejouée, les vues reviennent');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'X4 : 053 rejouée, les droits reviennent');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'X4 : 053 rejouée, les fonctions reviennent (garde comprise)');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi where decision_id in (select id from p54 where nom in ('D/1', 'D/2', 'D/6'))), 3, 'X4 : 053 rejouée, les 3 notes écrites avant le retour se relisent');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$ begin
  perform pg_temp.suivi(pg_temp.id('D/1'), 'Après le rejeu : relance du 6 déc.');
  perform pg_temp.egal(pg_temp.note_de(pg_temp.id('D/1')), 'Après le rejeu : relance du 6 déc.', 'X4 : la note s''écrit de nouveau');
end $$;
reset role;
-- La chaîne : 053-revenir, puis 052-revenir (autorisé), puis 053-revenir refuse (052 absente) ; 052 puis 053 remettent tout.
\ir ../scripts/053-revenir.sql
\ir ../scripts/052-revenir.sql
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/053-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '053-revenir : la migration 052 n''est pas installée%') as refuse_053 \gset
\if :refuse_053
\else
do $$ begin raise exception 'X4 : 053-revenir.sql aurait dû refuser (052 absente)'; end $$;
\endif
-- (Le refus de 053 sans 052 est un « raise » en tête du fichier, comme celui de 052 sans 051 : il arrête une installation jouée avec ON_ERROR_STOP, comme toutes les migrations ; un test ne peut pas le lire proprement,
-- car psql ne garde que la DERNIÈRE erreur d'une transaction annulée.)
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/073_references_fourre_tout.sql   -- 073 refait la règle des références dans les vues
\ir ../migrations/228_vues_plus_rapides.sql   -- 228 : un rejeu va jusqu'à la dernière migration
\ir ../migrations/053_note_suivi.sql
select pg_temp.entrer('espace-a', 'suivi-marqa@exemple.test');
do $$
declare x record;
begin
  select * into x from pg_temp.etat_053();
  perform pg_temp.egal(x.vues, (select vues from def_depart), 'X4 : après 053-revenir, 052-revenir, 052 puis 053, les vues reviennent');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'X4 : et les droits');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'X4 : et les fonctions (garde comprise)');
  perform pg_temp.egal((select count(*)::int from public.v_discussions_suivi where decision_id in (select id from p54 where nom in ('D/1', 'D/2', 'D/6'))), 3, 'X4 : et les notes se relisent');
end $$;
