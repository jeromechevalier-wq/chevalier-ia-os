-- 52 : le PRIX DE RÉFÉRENCE, l'alarme sur une ligne de facture, la contestation (migration 051, négociation des hausses partie 2, règle unique de Jérôme du
-- 02/12/2026 : un prix négocié ou accepté = le prix de référence ; une ligne de facture au-dessus, au centime = alarme, à n'importe quelle date ; la date de
-- fin est une information).
-- Données INVENTÉES (espaces espace-a, espace-b, espace-v ; e-mails @exemple.test, sans prénom). Factures datées PAR RAPPORT AU JOUR (J).
-- Le scénario chiffré des dessins (espace-a) : fournisseurs A, B, C, D (noms inventés) ;
--   Ciment (A, groupe, coefficient 1) : dernier prix 105 € (J-19), négocié 95 € à J-5 ; facture FA-1042 « à valider » du J-3 : 10 palettes à 100 € et 2 t de sable ;
--   Sable (A) : « À négocier » sans résultat (pas de prix de référence) ; Refusé (A) : résultat « refusé » (pas de prix de référence) ;
--   Gravillon (C) : décidé à 103 € (J-70), négocié 99 € à J-60 « jusqu'à J-9 » (information) ; achats acceptés à 102 € à J-20 puis à J-2 ;
--   Enduit (B) : prix ACCEPTÉ à 104 € à J-10 ; facture « à valider » du J-1 à 106 € ;
--   Treillis (D) : négocié 98 € à J-12 ; facture FA-7731 acceptée du J-7 : 20 panneaux à 100 € ; contestée ; avoir obtenu 40 € ;
--   Centime (B) : négocié 95 € à J-30 ; achat à 95,004 € (rien), puis à 95,01 € (alarme) ;
--   Rapproché ensuite (B) : négocié 95 € sans groupe, puis rapproché (coefficient 2) : les unités ne se comparent plus ;
--   Sac (C, rapproché au kilo, coefficient 0,04) : 100 € le sac = 4,00 € le kilo, négocié 3,80 € le kilo à J-20 ; facture « à valider » du J-4 à 97,50 € le sac
--   (3,90 € le kilo) : +0,10 € × 250 kg = +25,00 €.
-- S1     : v_hausses_etat : le retour « à traiter » quand le dernier prix dépasse le prix négocié (après le jour du résultat, au centime, sans date de fin) ;
--          non-régression par les DONNÉES (sans aucun résultat : mêmes lignes avec 051 et après 051-revenir) ; decider_hausse non refaite.
-- S1 bis : v_negociations : la date de fin ne change plus l'état ni les économies ; « terminee » = décision remplacée, fin_le = le jour de l'archivage.
-- S2     : v_prix_reference : négocié, accepté, rien pour « à négocier » sans résultat ni « refusé ».
-- S3     : v_lignes_prix_reference : colonnes, chiffres du scénario, facture « à valider » (article retrouvé à blanc) et acceptée (lien réel), jour même, futur,
--          test, avoir, refusée, sans SIREN, coefficient, rapprochement changé ; vitesse (moins de 2 s avec facture_id sur le jeu à volume).
-- S4     : contestations et contester_prix_ligne : garde, refus dans l'ordre, chiffres copiés, double clic, lignes relues, facture jamais touchée.
-- S5     : resultats_contestations et noter_resultat_contestation : garde, refus, historique, montant plus grand que l'écart accepté, prix négocié intact.
-- S6     : accepter_prix_ligne : nouvelle décision « acceptee » au prix facturé (unité de la décision), ancienne archivée, journal ; pas « à traiter » AVANT ni
--          APRÈS l'acceptation de la facture (piège de la facture « à valider ») ; prix accepté dépassé ; une contestation notée reste.
-- S7     : v_contestations (3 états), v_contestations_a_traiter (compteur), v_resultats_contestations (historique).
-- S8     : droits ; isolement par espace ; 051 rejouée = identique ; 043, 044 et 048-revenir refusent tant que 051 est là ; 051-revenir remet les deux vues
--          (égales à un rejeu de 043, 044 puis 048), retire les 5 vues et les 3 fonctions, garde les tables et leurs lignes ; rejoué : rien ; 051 rejouée : tout revient.
-- S8 bis : le temps est simulé en coupant la garde le temps d'une écriture (jamais dans une migration).
-- S13    : (02/12/2026) un prix ACCEPTÉ se compare à la date DU PRIX (date_vue), pas au jour du clic : une autre facture en attente, plus chère, datée après
--          le prix accepté mais AVANT le clic, garde son alarme.
--          C1 (02/12/2026, décision de Jérôme) : face à un prix ACCEPTÉ, une facture « à valider » se compare au prix de référence DU MOMENT, quelle que
--          soit sa date (la facture du J-7, datée AVANT le prix accepté, GARDE son alarme) ; une facture acceptée garde la condition de date.
-- C1, C2 : (02/12/2026) le bloc de la fin : prix NÉGOCIÉ → une facture « à valider » datée du jour même ou d'avant ne sonne pas et ne se conteste pas ;
--          « accepter le nouveau prix » depuis une facture plus ancienne que le prix accepté (date du prix jamais reculée) ; le jour même d'un prix
--          ACCEPTÉ, dans les deux sens (ligne plus chère que le prix accepté depuis une ligne → alarme ; moyenne du jour écrite par decider_hausse →
--          pas d'alarme, même quand la moyenne s'arrondit au prix le plus bas : 199 × 100,00 et 1 × 100,50 → 100,0025).
-- S14    : (02/12/2026) UNE contestation par ARTICLE : le même article sur plusieurs lignes au-dessus du prix → une contestation, quantité et montant = les sommes.
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
-- 226 (surcoût plus rapide, 26/12/2026) a refait v_hausses_cartes et v_hausses_surcout_lignes : 226-revenir d'abord (ce test rejoue 044 à 051).
\ir ../scripts/226-revenir.sql
-- 052 (« À négocier », 03/12/2026) refait trois vues, decider_hausse, la garde et noter_resultat_decision : ce test prouve 051 SEULE, on repart donc de la base de 051 (le comportement avec 052 est prouvé par le test 53).
-- 053 (note de suivi, 03/12/2026) a refait la garde de decisions_hausses : 053-revenir d'abord (052-revenir refuse tant que 053 est là).
-- 060 (« À négocier » sur tout article, 06/12/2026) a refait decider_hausse : 060-revenir d'abord, pour repartir de la base d'avant 060.
-- 131 (« en hausse » sans seuil, 19/12/2026) a refait v_hausses_etat et ajouté v_hausses_avant : 131-revenir tout d'abord (ce test prouve la règle d'avant, avec le seuil de 0,05 %).
-- 155 (une facture rejetée ne sonne plus, 22/12/2026) a refait v_lignes_prix_reference et les trois gestes : 155-revenir EN PREMIER (ce test compare les textes de 051 après un rejeu).
\ir ../scripts/155-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/131-revenir.sql
-- 065 (règle d'état des négociations) a refait v_hausses_etat : 065-revenir d'abord.
\ir ../scripts/066-revenir.sql
\ir ../scripts/065-revenir.sql
\ir ../scripts/063-revenir.sql
\ir ../scripts/060-revenir.sql
\ir ../scripts/053-revenir.sql
\ir ../scripts/052-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p52 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p52 to public;

-- L'état de départ (051 installée), pour S8.
create temp table def_depart as
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
             and c.relname in ('v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter',
                               'v_resultats_contestations')) as vues_051,
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter',
                                   'v_resultats_contestations')) as autres_vues,
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where relnamespace = 'public'::regnamespace
             and relname in ('contestations', 'resultats_contestations', 'v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference',
                             'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations')) as droits,
         (select string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne')) as fonctions,
         (select string_agg(p.proname || ':' || md5(p.prosrc), '|' order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('decider_hausse', 'noter_resultat_decision')) as fonctions_avant;
grant select on def_depart to public;
-- Les photos de v_hausses_etat pour la non-régression par les données (S1) : avec 051, puis après 051-revenir.
create temp table photo_avec as select ''::text as espace, e.* from public.v_hausses_etat e with no data;
create temp table photo_sans as select ''::text as espace, e.* from public.v_hausses_etat e with no data;
grant select, insert on photo_avec, photo_sans to public;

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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p52 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p52 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- attente(espace, fournisseur, numéro, date, lignes, type, sans SIREN) : une facture « à valider » ; son identifiant est gardé sous « espace/numéro ».
create or replace function pg_temp.attente(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture', p_sans_siren boolean default false)
returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p52 where nom = p_espace || '/NOM_' || p_cle),
                       case when p_sans_siren then null else (select txt from p52 where nom = p_espace || '/FO_' || p_cle) end, p_num, p_date, p_lignes, p_type);
  insert into p52 values (p_espace || '/' || p_num, f, null);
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
  insert into p52 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p52 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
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
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les jeux (par la porte) : les achats et les décisions, SANS aucun résultat
select pg_temp.regler_periode('espace-a', 12);
set role porte;
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; g uuid; r text;
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Établissements Marchand Matériaux du Sud', '7520011');
  perform pg_temp.four(e, 'B', 'Comptoir Provençal des Matériaux de Construction', '7520012');
  perform pg_temp.four(e, 'C', 'Négoce Durance Bois, Béton et Agrégats', '7520013');
  perform pg_temp.four(e, 'D', 'Société Alpine d''Aciers et Treillis Soudés', '7520014');
  perform pg_temp.deux(e, 'A', 'REF-X', 'Article ancien', 1, 100, 400, null, null, null);
  -- Ciment : A 60 à 97 € puis 60 à 105 € ; B 10 à 96 € (le groupe donne les mois couverts de l'espace).
  perform pg_temp.deux(e, 'A', 'REF-CIM', 'Ciment CEM II 35 kg', 60, 5820, 200, 60, 6300, 19);
  perform pg_temp.deux(e, 'B', 'REF-CIM-B', 'Ciment CEM II 35 kg', 10, 960, 30, null, null, null);
  perform pg_temp.deux(e, 'A', 'REF-SAB', 'Sable 0/4', 40, 3920, 160, 40, 4240, 15);
  perform pg_temp.deux(e, 'A', 'REF-REFU', 'Mortier', 10, 900, 150, 10, 1000, 40);
  perform pg_temp.deux(e, 'C', 'REF-GVL', 'Gravillon 4/6', 10, 1000, 190, 10, 1030, 70);
  perform pg_temp.deux(e, 'B', 'REF-END', 'Enduit de façade', 10, 1000, 190, 10, 1040, 90);
  perform pg_temp.deux(e, 'D', 'REF-TRE', 'Treillis soudé ST25', 50, 4850, 180, 50, 5150, 25);
  perform pg_temp.deux(e, 'B', 'REF-CEN', 'Chaux au centime', 10, 900, 150, 10, 1000, 40);
  perform pg_temp.deux(e, 'B', 'REF-RAP', 'Plâtre rapproché ensuite', 10, 900, 150, 10, 1000, 40);
  perform pg_temp.deux(e, 'C', 'REF-SAC', 'Enduit en sac de 25 kg', 10, 950, 180, 10, 1000, 50);
  g := public.creer_article_reference('Groupe CIM', 'palette', q);
  perform public.valider_rapprochement(x.id, g, 1, q) from p52 x where x.nom like e || '/REF-CIM%';
  -- Le sac de 25 kg rapproché au kilo : 1 kg = 0,04 sac → prix au kilo = prix du sac × 0,04.
  g := public.creer_article_reference('Enduit au kilo', 'kg', q);
  insert into p52 values (e || '/GROUPE-SAC', g, null);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-SAC'), g, 0.04, q);
  foreach r in array array['CIM', 'SAB', 'REFU', 'GVL', 'TRE', 'CEN', 'RAP', 'SAC'] loop
    perform pg_temp.decider(e || '/REF-' || r, 'a_negocier');
  end loop;
  perform pg_temp.decider(e || '/REF-END', 'acceptee');
end $$;
-- espace-b : un deuxième espace (isolement).
select pg_temp.regler_periode('espace-b', 12);
do $$
declare e text := 'espace-b'; q text := 'achats-marqb@exemple.test';
begin
  perform pg_temp.entrer(e, q);
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur Xeres MARQB', '7520021');
  perform pg_temp.deux(e, 'A', 'REF-Y', 'Produit Y MARQB', 10, 900, 100, 10, 1000, 40);
  perform pg_temp.decider(e || '/REF-Y', 'a_negocier');
end $$;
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

-- ------------------------------------------------------------------ S1 (non-régression par les DONNÉES) : sans aucun résultat, mêmes lignes avec et sans 051
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
insert into photo_avec select 'espace-a', e.* from public.v_hausses_etat e;
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
insert into photo_avec select 'espace-v', e.* from public.v_hausses_etat e;
reset role;
\ir ../scripts/051-revenir.sql
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
insert into photo_sans select 'espace-a', e.* from public.v_hausses_etat e;
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
insert into photo_sans select 'espace-v', e.* from public.v_hausses_etat e;
reset role;
do $$
declare v_a int; v_s int; v_diff int;
begin
  select count(*) into v_a from photo_avec;
  select count(*) into v_s from photo_sans;
  select count(*) into v_diff from ((select * from photo_avec except select * from photo_sans) union all (select * from photo_sans except select * from photo_avec)) x;
  perform pg_temp.egal(v_a >= 100, true, 'S1 non-régression, départ : au moins 100 articles dans v_hausses_etat (trouvé ' || v_a || ')');
  perform pg_temp.egal((select count(*)::int from photo_avec where decision is not null) >= 60, true, 'S1 non-régression, départ : au moins 60 décisions en cours');
  perform pg_temp.egal((select count(*)::int from photo_avec where a_traiter) > 0 and (select count(*)::int from photo_avec where en_hausse and not a_traiter) > 0, true,
                       'S1 non-régression, départ : des articles à traiter et des articles décidés');
  perform pg_temp.egal(v_a, v_s, 'S1 non-régression : même nombre de lignes avec 051 et après 051-revenir');
  perform pg_temp.egal(v_diff, 0, 'S1 non-régression : sans aucun résultat de négociation, v_hausses_etat rend EXACTEMENT les mêmes lignes avec 051 et sans');
end $$;
\ir ../migrations/051_prix_reference.sql
do $$ begin
  perform pg_temp.egal((select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
                           and c.relname in ('v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter',
                                             'v_resultats_contestations')), (select vues_051 from def_depart), 'S1 non-régression : 051 rejouée, les vues reviennent');
end $$;

-- ------------------------------------------------------------------ Les résultats du scénario (par la vraie fonction), puis le temps simulé (S8 bis)
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare e text := 'espace-a';
begin
  perform pg_temp.noter(e || '/REF-CIM', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-GVL', 'obtenu', 99);
  perform pg_temp.noter(e || '/REF-TRE', 'obtenu', 98);
  perform pg_temp.noter(e || '/REF-CEN', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-RAP', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-SAC', 'obtenu', 3.80);
  perform pg_temp.noter(e || '/REF-REFU', 'refuse', null);
  -- Le jour même : un résultat noté aujourd'hui ne fait sonner aucune facture (elles sont datées d'aujourd'hui au plus tard).
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference), 0, 'S3 : un prix fixé aujourd''hui ne fait sonner aucune facture déjà là');
end $$;
reset role;
-- S8 bis : la garde force saisi_le et decide_le à « maintenant », et noter_resultat_decision refuse une date de fin passée : pour fabriquer un résultat noté
-- « il y a N jours » (et une date de fin passée), l'administrateur du test coupe la garde le temps d'une écriture. Jamais dans une migration.
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions r set saisi_le = ((now() at time zone 'Europe/Paris') - make_interval(days => x.jours)) at time zone 'Europe/Paris', date_fin = case when x.fin is not null then (select j from jour) - x.fin end
  from (values ('espace-a/REF-CIM', 5, null::int), ('espace-a/REF-GVL', 60, 9), ('espace-a/REF-TRE', 12, null), ('espace-a/REF-CEN', 30, null),
               ('espace-a/REF-RAP', 30, null), ('espace-a/REF-SAC', 20, null)) x(nom, jours, fin)
 where r.archive_le is null and r.decision_id = (select d.id from public.decisions_hausses d where d.article_fournisseur_id = (select id from p52 where nom = x.nom) and d.archive_le is null);
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
alter table public.decisions_hausses disable trigger ab_decisions_hausses_garde;
update public.decisions_hausses set decide_le = ((now() at time zone 'Europe/Paris') - interval '10 days') at time zone 'Europe/Paris'
 where article_fournisseur_id = (select id from p52 where nom = 'espace-a/REF-END') and archive_le is null;
alter table public.decisions_hausses enable trigger ab_decisions_hausses_garde;
set role porte;

-- ------------------------------------------------------------------ S2 : le prix de référence, à un seul endroit
do $$
declare v_j date := (select j from jour); v jsonb; e text := 'espace-a';
begin
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_prix_reference'::regclass and a.attnum > 0),
    'article_fournisseur_id,decision_id,resultat_id,genre,prix_reference,fixe_le,fixe_par,date_fin,article_reference_id,coefficient_decision,date_reference', 'S2 : colonnes de v_prix_reference');
  v := pg_temp.ref(e || '/REF-CIM');
  perform pg_temp.egal(array[v ->> 'genre', round((v ->> 'prix_reference')::numeric, 2)::text, v ->> 'fixe_le', v ->> 'fixe_par', v ->> 'date_fin'],
                       array['negocie', '95.00', (v_j - 5)::text, 'achats-marqa@exemple.test', null], 'S2 : ciment → 95,00 / négocié / J-5');
  perform pg_temp.egal(array[(v ->> 'decision_id')::uuid, (v ->> 'resultat_id')::uuid], array[pg_temp.dec(e || '/REF-CIM'), pg_temp.res(e || '/REF-CIM')], 'S2 : ciment, la décision et le résultat');
  perform pg_temp.egal(array[(v ->> 'article_reference_id') is not null, (v ->> 'coefficient_decision')::numeric = 1], array[true, true], 'S2 : ciment, la référence et le coefficient de la décision');
  v := pg_temp.ref(e || '/REF-END');
  perform pg_temp.egal(array[v ->> 'genre', round((v ->> 'prix_reference')::numeric, 2)::text, v ->> 'fixe_le', v ->> 'fixe_par', v ->> 'resultat_id', v ->> 'date_fin'],
                       array['accepte', '104.00', (v_j - 10)::text, 'achats-marqa@exemple.test', null, null], 'S2 : enduit → 104,00 / accepté / J-10');
  v := pg_temp.ref(e || '/REF-GVL');
  perform pg_temp.egal(array[v ->> 'genre', round((v ->> 'prix_reference')::numeric, 2)::text, v ->> 'fixe_le', v ->> 'date_fin'],
                       array['negocie', '99.00', (v_j - 60)::text, (v_j - 9)::text], 'S2 : gravillon → 99,00 / négocié / J-60, date de fin rendue (information)');
  v := pg_temp.ref(e || '/REF-SAC');
  perform pg_temp.egal(array[(v ->> 'prix_reference')::numeric, (v ->> 'coefficient_decision')::numeric], array[3.80, 0.04]::numeric[], 'S2 : sac → 3,80 le kilo, coefficient 0,04');
  perform pg_temp.egal(pg_temp.ref(e || '/REF-SAB'), null::jsonb, 'S2 : « À négocier » sans résultat → pas de ligne');
  perform pg_temp.egal(pg_temp.ref(e || '/REF-REFU'), null::jsonb, 'S2 : « Refusé » → pas de ligne');
  perform pg_temp.egal(pg_temp.ref(e || '/REF-X'), null::jsonb, 'S2 : sans décision → pas de ligne');
  perform pg_temp.egal((select count(*)::int from public.v_prix_reference), 7, 'S2 : 7 articles ont un prix de référence (6 négociés, 1 accepté)');
  perform pg_temp.egal(pg_get_viewdef('public.v_prix_reference'::regclass) !~ 'v_td_|v_hausses|factures', true, 'S2 : elle ne lit que les deux tables');
end $$;

-- ------------------------------------------------------------------ S1 : avant tout nouvel achat, personne ne revient « à traiter »
do $$
declare r text;
begin
  foreach r in array array['CIM', 'GVL', 'TRE', 'CEN', 'RAP', 'SAC', 'END', 'SAB', 'REFU'] loop
    perform pg_temp.egal(pg_temp.a_traiter('espace-a/REF-' || r), false, 'S1 : ' || r || ', dernier achat AVANT le résultat (ou pas de résultat) : pas à traiter');
  end loop;
end $$;

-- ------------------------------------------------------------------ Les factures du scénario
do $$
declare v_j date := (select j from jour); e text := 'espace-a'; f uuid;
begin
  -- « À valider » (article retrouvé à blanc, par le SIREN lu).
  perform pg_temp.attente(e, 'A', 'FA-1042', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000), pg_temp.ligne('REF-SAB', 'Sable 0/4', 2, 212)));
  perform pg_temp.attente(e, 'A', 'FA-JOUR', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)));
  perform pg_temp.attente(e, 'A', 'FA-AVANT', v_j - 6, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)));
  perform pg_temp.attente(e, 'A', 'FA-FUTUR', v_j + 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)));
  perform pg_temp.attente(e, 'A', 'AV-1', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)), 'avoir');
  perform pg_temp.attente(e, 'A', 'FA-SANS-SIREN', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)), 'facture', true);
  perform pg_temp.attente(e, 'A', 'FA-INCONNU', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-JAMAIS', 'Article jamais acheté', 10, 1000)));
  f := pg_temp.attente(e, 'A', 'FA-TEST', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)));
  perform public.marquer_test_facture(f, true, current_setting('app.utilisateur'));
  f := pg_temp.attente(e, 'A', 'FA-REFUS', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000)));
  update public.factures set statut = 'refusee', motif_refus = 'Doublon essai', decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = f;
  perform pg_temp.attente(e, 'B', 'FA-END', v_j - 1, jsonb_build_array(pg_temp.ligne('REF-END', 'Enduit de façade', 10, 1060)));
  perform pg_temp.attente(e, 'C', 'FA-SAC', v_j - 4, jsonb_build_array(pg_temp.ligne('REF-SAC', 'Enduit en sac de 25 kg', 10, 975)));
  -- Acceptées (lien réel).
  perform pg_temp.achat(e, 'D', 'FA-7731', v_j - 7, jsonb_build_array(pg_temp.ligne('REF-TRE', 'Treillis soudé ST25', 20, 2000)));
  perform pg_temp.achat(e, 'C', 'GVL-3', v_j - 20, jsonb_build_array(pg_temp.ligne('REF-GVL', 'Gravillon 4/6', 10, 1020)));
  perform pg_temp.achat(e, 'B', 'CEN-3', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-CEN', 'Chaux au centime', 1000, 95004)));
  perform pg_temp.achat(e, 'B', 'RAP-3', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-RAP', 'Plâtre rapproché ensuite', 10, 1000)));
end $$;

-- ------------------------------------------------------------------ S3 : les lignes de facture au-dessus du prix de référence
do $$
declare v_j date := (select j from jour); e text := 'espace-a'; v jsonb; f uuid := pg_temp.id('espace-a/FA-1042');
begin
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_lignes_prix_reference'::regclass and a.attnum > 0),
    'ligne_id,facture_id,position,numero,date_facture,statut_facture,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,unite_prix,'
    || 'decision_id,resultat_id,genre,prix_reference,fixe_le,fixe_par,date_fin,prix_facture,quantite_facturee,ecart_unitaire,ecart_montant,ecart_pct', 'S3 : colonnes de v_lignes_prix_reference');
  -- FA-1042 « à valider » : le ciment sonne (95 → 100 : +5,00, +50,00, +5,26 %) ; le sable non.
  perform pg_temp.egal(pg_temp.nb_dep(f), 1, 'S3 : FA-1042, une seule ligne au-dessus');
  v := pg_temp.dep(f, 1);
  perform pg_temp.egal(pg_temp.chiffres(v), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26', 'S3 : FA-1042 ciment → négocié / 95,00 / 100,00 / 10 / +5,00 / +50,00 / 5,26');
  perform pg_temp.egal(array[v ->> 'statut_facture', v ->> 'numero', v ->> 'date_facture', v ->> 'fournisseur', v ->> 'designation', v ->> 'reference_fournisseur', v ->> 'unite_prix',
                             v ->> 'fixe_le', v ->> 'fixe_par', v ->> 'date_fin'],
                       array['a_valider', 'FA-1042', (v_j - 3)::text, 'Établissements Marchand Matériaux du Sud', 'Ciment CEM II 35 kg', 'REF-CIM', 'palette',
                             (v_j - 5)::text, 'achats-marqa@exemple.test', null], 'S3 : FA-1042 ciment, les textes');
  perform pg_temp.egal(array[(v ->> 'ligne_id')::uuid, (v ->> 'article_fournisseur_id')::uuid, (v ->> 'fournisseur_id')::uuid, (v ->> 'decision_id')::uuid, (v ->> 'resultat_id')::uuid],
                       array[pg_temp.lig(f, 1), pg_temp.id(e || '/REF-CIM'), pg_temp.id(e || '/FO_A'), pg_temp.dec(e || '/REF-CIM'), pg_temp.res(e || '/REF-CIM')],
                       'S3 : FA-1042 ciment, la ligne, l''article retrouvé à blanc (aucun lien écrit), le fournisseur, la décision, le résultat');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = f and article_fournisseur_id is not null), 0, 'S3 : la vue n''a relié aucune ligne (rien créé)');
  perform pg_temp.egal(pg_temp.dep(f, 2), null::jsonb, 'S3 : FA-1042 sable (pas de prix de référence) → rien');
  -- La date, prix NÉGOCIÉ : le jour même du résultat, ou avant → rien, même « à valider » (C1 ne vaut que pour un prix accepté). Datée dans le futur → rien.
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-JOUR')), 0, 'C1 : prix négocié, facture « à valider » datée du jour même du résultat → rien (à partir du lendemain)');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-AVANT')), 0, 'C1 : prix négocié, facture « à valider » datée avant le résultat → rien');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-FUTUR')), 0, 'S3 : facture datée dans le futur → rien');
  -- Avoir, refusée, de test, SIREN non lu, article inconnu → rien.
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/AV-1')), 0, 'S3 : un avoir → rien');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-REFUS')), 0, 'S3 : facture refusée → rien');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-TEST')), 0, 'S3 : facture de test au-dessus du prix → aucune ligne');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', pg_temp.lig(pg_temp.id(e || '/FA-TEST'), 1), 'achats-marqa@exemple.test'), 'pas_de_depassement');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-SANS-SIREN')), 0, 'S3 : SIREN non lu → rien avant l''acceptation');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-INCONNU')), 0, 'S3 : article jamais acheté → rien');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur where reference = 'REF-JAMAIS'), 0, 'S3 : la vue ne crée aucun article');
  -- Prix ACCEPTÉ dépassé : enduit 104 → 106 (+2,00, +20,00, +1,92 %).
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-END'), 1)), 'accepte|104.00|106.00|10.00|2.00|20.00|1.92', 'S3 : enduit accepté 104,00, facturé 106,00 → une ligne « accepte »');
  -- Coefficient : le sac à 97,50 € = 3,90 € le kilo contre 3,80 € : +0,10 × 250 kg = +25,00 (+2,63 %), unité du prix = le kilo.
  v := pg_temp.dep(pg_temp.id(e || '/FA-SAC'), 1);
  perform pg_temp.egal(pg_temp.chiffres(v), 'negocie|3.80|3.90|250.00|0.10|25.00|2.63', 'S3 : sac rapproché au kilo → 3,80 / 3,90 / 250 kg / +0,10 / +25,00 / 2,63');
  perform pg_temp.egal(v ->> 'unite_prix', 'kg', 'S3 : sac, l''unité du prix est celle de la référence');
  -- Facture ACCEPTÉE (lien réel) : treillis 98 → 100, 20 panneaux : +40,00.
  v := pg_temp.dep(pg_temp.id(e || '/FA-7731'), 1);
  perform pg_temp.egal(pg_temp.chiffres(v), 'negocie|98.00|100.00|20.00|2.00|40.00|2.04', 'S3 : FA-7731 acceptée, treillis → 98,00 / 100,00 / +40,00');
  perform pg_temp.egal(v ->> 'statut_facture', 'acceptee', 'S3 : FA-7731, statut acceptée');
  -- La date de fin ne joue pas : gravillon « jusqu'à J-9 », facture du J-20 (avant la fin) → une ligne ; la même règle après la fin (plus bas, GVL-4).
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/GVL-3'), 1)), 'negocie|99.00|102.00|10.00|3.00|30.00|3.03', 'S3 : gravillon, facture avant la date de fin → une ligne');
  -- Au centime : 95,004 € pour 95,00 € négociés → rien.
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/CEN-3')), 0, 'S3 : 95,004 € pour un négocié à 95,00 € → rien (au centime)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/RAP-3'), 1)), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26', 'S3 : article sans groupe → une ligne');
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference), 6, 'S3 : 6 lignes au-dessus dans l''espace (FA-1042, FA-END, FA-SAC, FA-7731, GVL-3, RAP-3)');
end $$;
-- Après la date de fin, la même alarme ; au centime près, 95,01 € sonne.
do $$
declare v_j date := (select j from jour); e text := 'espace-a'; v jsonb;
begin
  perform pg_temp.achat(e, 'C', 'GVL-4', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-GVL', 'Gravillon 4/6', 10, 1020)));
  v := pg_temp.dep(pg_temp.id(e || '/GVL-4'), 1);
  perform pg_temp.egal(pg_temp.chiffres(v), 'negocie|99.00|102.00|10.00|3.00|30.00|3.03', 'S3 : gravillon, facture APRÈS la date de fin → la même ligne (la date de fin ne joue pas)');
  perform pg_temp.egal(v ->> 'date_fin', (v_j - 9)::text, 'S3 : gravillon, la date de fin est rendue (information)');
  perform pg_temp.achat(e, 'B', 'CEN-4', v_j - 8, jsonb_build_array(pg_temp.ligne('REF-CEN', 'Chaux au centime', 1000, 95010)));
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/CEN-4'), 1)), 'negocie|95.00|95.01|1000.00|0.01|10.00|0.01', 'S3 : 95,01 € pour 95,00 € négociés → une ligne (+0,01 × 1 000 = +10,00)');
end $$;

-- ------------------------------------------------------------------ S1 : le retour « à traiter » (factures ACCEPTÉES seulement), sans date de fin, au centime
do $$
declare e text := 'espace-a';
begin
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-CIM'), false, 'S1 : ciment, la facture FA-1042 est « à valider » : pas encore à traiter (la facture, elle, sonne déjà)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-TRE'), true, 'S1 : treillis négocié 98,00, facture acceptée à 100,00 après le résultat → à traiter');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-GVL'), true, 'S1 : gravillon négocié 99,00 « jusqu''à J-9 », achat accepté du J-2 à 102,00 → à traiter (la date de fin ne joue pas)');
  perform pg_temp.egal((select prix_dernier <= prix_decision from public.v_hausses_etat where article_fournisseur_id = pg_temp.id(e || '/REF-GVL')), true,
                       'S1 : gravillon, 102 € n''est pas au-dessus des 103 € décidés : c''est la branche du prix NÉGOCIÉ qui le fait revenir');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-CEN'), true, 'S1 : 95,01 € au-dessus de 95,00 € → à traiter');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-RAP'), true, 'S1 : article sans groupe, 100 € au-dessus de 95 € → à traiter');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-SAB'), false, 'S1 : « À négocier » sans résultat, prix inchangé : pas à traiter (règle de 043 seule)');
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass) !~ 'date_fin', true, 'S1 : v_hausses_etat ne lit pas la date de fin');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_hausses_etat'::regclass and a.attnum > 0),
    'article_fournisseur_id,nb_dates,date_premier,date_dernier,prix_premier,prix_dernier,variation_pct,article_reference_id,coefficient,en_hausse,decision_id,decision,'
    || 'prix_decision,date_prix_decision,reference_decision,coefficient_decision,decide_par,decide_le,decide_par_ou,a_traiter', 'S1 : v_hausses_etat, mêmes colonnes dans le même ordre');
end $$;
-- Au centime : avec le SEUL achat à 95,004 € (essai annulé : on retire l'achat à 95,01 € en le rouvrant).
begin;
do $$ begin
  perform public.rouvrir_facture(pg_temp.id('espace-a/CEN-4'), 'Essai du centime', current_setting('app.utilisateur'));
  perform pg_temp.egal((select round(prix_dernier, 3) from public.v_hausses_etat where article_fournisseur_id = pg_temp.id('espace-a/REF-CEN')), 95.004, 'S1 : centime, le dernier prix accepté est 95,004 €');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/REF-CEN'), false, 'S1 : 95,004 € pour un négocié à 95,00 € → pas à traiter (au centime)');
end $$;
rollback;

-- ------------------------------------------------------------------ S4 : contester (la table, la garde, la fonction)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; f uuid := pg_temp.id('espace-a/FA-1042'); l1 uuid := pg_temp.lig(pg_temp.id('espace-a/FA-1042'), 1);
  c uuid; c2 uuid; v record; v_n int; l_nouvelle uuid; t uuid;
begin
  -- La garde : une insertion à la main est refusée.
  perform pg_temp.doit_echouer(format('insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, '
    'montant_demande, conteste_par) values (%L, %L, %L, %L, 95, 100, 10, 50, %L)', l1, f, pg_temp.id(e || '/REF-CIM'), pg_temp.res(e || '/REF-CIM'), q), 'contestation_par_bouton');
  -- Les refus, dans l'ordre.
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', l1, '  '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', gen_random_uuid(), q), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 106, %L)', pg_temp.lig(f, 2), q), 'pas_de_depassement');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 106, %L)', pg_temp.lig(pg_temp.id(e || '/FA-END'), 1), q), 'pas_negocie');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 99, %L)', l1, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, null, %L)', l1, q), 'prix_change');
  perform pg_temp.egal((select count(*)::int from public.contestations), 0, 'S4 : après les refus, rien d''écrit');
  -- La contestation : les chiffres COPIÉS, qui, par où, l'heure de la base, le journal.
  select count(*)::int into v_n from public.journal_modifications where table_nom = 'contestations';
  c := public.contester_prix_ligne(l1, 100, q);
  select * into v from public.contestations where id = c;
  perform pg_temp.egal(array[v.prix_negocie, v.prix_facture, v.quantite, v.montant_demande], array[95, 100, 10, 50]::numeric[], 'S4 : prix négocié, prix facturé, quantité, montant demandé (50,00)');
  perform pg_temp.egal(array[v.ligne_id, v.facture_id, v.article_fournisseur_id, v.resultat_decision_id], array[l1, f, pg_temp.id(e || '/REF-CIM'), pg_temp.res(e || '/REF-CIM')],
                       'S4 : la ligne, la facture, l''article, le prix négocié contre lequel on conteste');
  perform pg_temp.egal(array[v.conteste_par, v.par_ou], array[q, 'ecran'], 'S4 : qui, par où');
  perform pg_temp.egal(v.conteste_le > now() - interval '1 minute', true, 'S4 : l''heure vient de la base');
  perform pg_temp.egal((select (apres ->> 'montant_demande')::numeric from public.journal_modifications where table_nom = 'contestations' and enregistrement_id = c and action = 'creation'),
                       50::numeric, 'S4 : journal « creation », le montant demandé');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'contestations' and enregistrement_id = c and action = 'creation'), q, 'S4 : journal, qui');
  -- Double clic : le même identifiant, une seule ligne, rien au journal.
  select count(*)::int into v_n from public.journal_modifications where table_nom = 'contestations';
  c2 := public.contester_prix_ligne(l1, 100.00004, q);
  perform pg_temp.egal(c2, c, 'S4 : 2e appel → la même contestation');
  perform pg_temp.egal((select count(*)::int from public.contestations where facture_id = f), 1, 'S4 : une seule ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'contestations'), v_n, 'S4 : double clic, rien au journal');
  -- Rien ne se modifie, rien ne s'efface ; une 2e contestation de la même facture et du même article est refusée par l'index unique.
  perform pg_temp.doit_echouer(format('update public.contestations set montant_demande = 1 where id = %L', c), null);
  perform pg_temp.doit_echouer(format('update public.contestations set archive_le = now() where id = %L', c), null);
  perform pg_temp.doit_echouer(format('delete from public.contestations where id = %L', c), null);
  perform set_config('app.contestation_par_fonction', 'oui', false);
  perform pg_temp.doit_echouer(format('insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, '
    'montant_demande, conteste_par) values (%L, %L, %L, %L, 95, 100, 10, 50, %L)', l1, f, pg_temp.id(e || '/REF-CIM'), pg_temp.res(e || '/REF-CIM'), q), null);
  perform pg_temp.doit_echouer(format('insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, '
    'montant_demande, conteste_par) values (%L, %L, %L, %L, 95, 100, 10, 50, %L)', pg_temp.lig(f, 2), f, pg_temp.id(e || '/REF-SAB'), pg_temp.res(e || '/REF-CIM'), 'n8n'), null);
  perform set_config('app.contestation_par_fonction', '', false);
  -- La facture n'est jamais touchée.
  perform pg_temp.egal((select statut::text from public.factures where id = f), 'a_valider', 'S4 : le statut de la facture n''a pas bougé');
  -- Les lignes sont RELUES (nouveaux identifiants) : la contestation reste rattachée à la facture et à l'article ; un nouvel appel rend le même identifiant.
  perform pg_temp.relire(f, jsonb_build_array(pg_temp.ligne('REF-CIM', 'Ciment CEM II 35 kg', 10, 1000), pg_temp.ligne('REF-SAB', 'Sable 0/4', 2, 212)));
  l_nouvelle := pg_temp.lig(f, 1);
  perform pg_temp.egal(l_nouvelle <> l1, true, 'S4 : après la relecture, la ligne a un NOUVEL identifiant');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', l1, q), 'ligne_introuvable');
  perform pg_temp.egal(public.contester_prix_ligne(l_nouvelle, 100, q), c, 'S4 : lignes relues, un nouvel appel rend la MÊME contestation');
  perform pg_temp.egal((select count(*)::int from public.contestations where facture_id = f), 1, 'S4 : lignes relues, toujours une seule contestation');
  perform pg_temp.egal((select array[x.numero, x.designation, x.etat] from public.v_contestations x where x.facture_id = f and x.article_fournisseur_id = pg_temp.id(e || '/REF-CIM')),
                       array['FA-1042', 'Ciment CEM II 35 kg', 'contestee'], 'S4 : lignes relues, v_contestations rattache toujours la contestation à la facture et à l''article');
  perform pg_temp.egal((select ligne_id from public.contestations where id = c), l1, 'S4 : ligne_id garde la ligne du jour du geste (historique)');
  -- La 2e contestation du scénario : FA-7731 (acceptée), treillis, 40,00 demandés ; et une 3e (RAP-3) qui restera sans résultat.
  t := public.contester_prix_ligne(pg_temp.lig(pg_temp.id(e || '/FA-7731'), 1), 100, q);
  perform pg_temp.egal((select montant_demande from public.contestations where id = t), 40::numeric, 'S4 : FA-7731, montant demandé 40,00');
  perform pg_temp.egal((select statut::text from public.factures where id = pg_temp.id(e || '/FA-7731')), 'acceptee', 'S4 : contester une facture acceptée ne la touche pas');
  insert into p52 values ('C/FA-1042', c, null), ('C/FA-7731', t, null),
                         ('C/RAP-3', public.contester_prix_ligne(pg_temp.lig(pg_temp.id(e || '/RAP-3'), 1), 100, q), null);
end $$;

-- ------------------------------------------------------------------ S5 (1) et S7 : le résultat du treillis, puis les vues de lecture
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); v jsonb; r uuid;
begin
  r := public.noter_resultat_contestation(pg_temp.id('C/FA-7731'), 'avoir_obtenu', 40, null, q);
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_contestations'::regclass and a.attnum > 0),
    'contestation_id,ligne_id,facture_id,numero,date_facture,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,unite_prix,prix_negocie,negocie_le,'
    || 'prix_facture,quantite,ecart_unitaire,ecart_pct,montant_demande,conteste_par,conteste_le,depuis,jours_depuis,resultat_id,resultat,montant_obtenu,note,saisi_par,saisi_le,etat',
    'S7 : colonnes de v_contestations');
  select to_jsonb(x) into v from public.v_contestations x where x.contestation_id = pg_temp.id('C/FA-1042');
  perform pg_temp.egal(array[v ->> 'etat', v ->> 'numero', v ->> 'date_facture', v ->> 'fournisseur', v ->> 'designation', v ->> 'reference_fournisseur', v ->> 'unite_prix',
                             v ->> 'negocie_le', v ->> 'conteste_par', v ->> 'depuis', v ->> 'jours_depuis', v ->> 'resultat', v ->> 'montant_obtenu'],
                       array['contestee', 'FA-1042', (v_j - 3)::text, 'Établissements Marchand Matériaux du Sud', 'Ciment CEM II 35 kg', 'REF-CIM', 'palette',
                             (v_j - 5)::text, q, v_j::text, '0', null, null], 'S7 : FA-1042 → contestée, ses textes');
  perform pg_temp.egal(array[(v ->> 'prix_negocie')::numeric, (v ->> 'prix_facture')::numeric, (v ->> 'quantite')::numeric, (v ->> 'ecart_unitaire')::numeric, (v ->> 'ecart_pct')::numeric,
                             (v ->> 'montant_demande')::numeric], array[95, 100, 10, 5, 5.26, 50]::numeric[], 'S7 : FA-1042 → 95,00 / 100,00 / 10 / +5,00 / +5,26 % / 50,00 demandés');
  select to_jsonb(x) into v from public.v_contestations x where x.contestation_id = pg_temp.id('C/FA-7731');
  perform pg_temp.egal(array[v ->> 'etat', v ->> 'resultat', (v ->> 'montant_obtenu')::numeric::text, v ->> 'saisi_par', (v ->> 'resultat_id')],
                       array['avoir_obtenu', 'avoir_obtenu', '40', q, r::text], 'S7 : FA-7731 → avoir obtenu 40,00');
  perform pg_temp.egal((select count(*)::int from public.v_contestations), 3, 'S7 : 3 contestations');
  -- Le compteur : les contestations sans résultat (FA-1042 et RAP-3), les mêmes lignes que l'état « contestee ».
  perform pg_temp.egal((select array_agg(contestation_id order by contestation_id) from public.v_contestations_a_traiter),
                       (select array_agg(contestation_id order by contestation_id) from public.v_contestations where etat = 'contestee'), 'S7 : le compteur = les « contestee »');
  perform pg_temp.egal((select count(*)::int from public.v_contestations_a_traiter), 2, 'S7 : compteur 2 (FA-1042 et RAP-3)');
  perform pg_temp.egal(pg_get_viewdef('public.v_contestations_a_traiter'::regclass) !~ 'v_', true, 'S7 : le compteur ne lit que les tables (aucune vue)');
end $$;

-- ------------------------------------------------------------------ S5 (2) : le résultat d'une contestation (la table, la garde, la fonction, l'historique)
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; c uuid := pg_temp.id('C/FA-1042'); a uuid; b uuid; d uuid; v record; v_n int;
begin
  perform pg_temp.egal(public.liste_resultats_contestation(), array['avoir_obtenu', 'refuse'], 'S5 : liste_resultats_contestation()');
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, montant_obtenu, saisi_par) values (%L, ''avoir_obtenu'', 50, %L)', c, q),
                               'resultat_par_bouton');
  -- Les refus, dans l'ordre.
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''avoir_obtenu'', 50, null, %L)', c, ' '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''obtenu'', 50, null, %L)', c, q), 'resultat_inconnu');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, null, 50, null, %L)', c, q), 'resultat_inconnu');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''avoir_obtenu'', 50, null, %L)', gen_random_uuid(), q), 'contestation_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''avoir_obtenu'', null, null, %L)', c, q), 'montant_manquant');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''avoir_obtenu'', 0, null, %L)', c, q), 'montant_manquant');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''refuse'', 50, null, %L)', c, q), 'montant_inutile');
  perform pg_temp.egal((select count(*)::int from public.resultats_contestations where contestation_id = c), 0, 'S5 : après les refus, rien d''écrit');
  -- Avoir obtenu 50,00 ; double clic ; journal (la longueur de la note, la ligne entière au journal du socle).
  a := public.noter_resultat_contestation(c, 'avoir_obtenu', 50, 'Avoir promis au téléphone', q);
  select * into v from public.resultats_contestations where id = a;
  perform pg_temp.egal(array[v.resultat, v.montant_obtenu::text, v.note, v.saisi_par, v.par_ou], array['avoir_obtenu', '50', 'Avoir promis au téléphone', q, 'ecran'], 'S5 : avoir obtenu 50,00, qui, par où');
  select count(*)::int into v_n from public.journal_modifications where table_nom = 'resultats_contestations';
  perform pg_temp.egal(public.noter_resultat_contestation(c, 'avoir_obtenu', 50.001, 'Avoir promis au téléphone', q), a, 'S5 : double clic (montant au centime, même note) → le même résultat');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'resultats_contestations'), v_n, 'S5 : double clic, rien au journal');
  perform pg_temp.egal((select (apres ->> 'note_longueur')::int from public.journal_modifications where table_nom = 'resultats_contestations' and enregistrement_id = a and action = 'creation'),
                       25, 'S5 : journal « creation », la longueur de la note');
  perform pg_temp.egal((select apres ->> 'note' from public.journal_modifications where table_nom = 'resultats_contestations' and enregistrement_id = a and action = 'insert'),
                       'Avoir promis au téléphone', 'S5 : journal du socle, la ligne entière');
  perform pg_temp.egal((select etat from public.v_contestations where contestation_id = c), 'avoir_obtenu', 'S5 : FA-1042 → avoir obtenu');
  -- Rien ne se modifie à la main ; « Refusé » archive l'ancien (le lien « changer ») ; puis un avoir PLUS GRAND que l'écart, accepté.
  perform pg_temp.doit_echouer(format('update public.resultats_contestations set montant_obtenu = 1 where id = %L', a), null);
  perform pg_temp.doit_echouer(format('update public.resultats_contestations set archive_le = now() where id = %L', a), 'resultat_fige');
  perform pg_temp.doit_echouer(format('delete from public.resultats_contestations where id = %L', a), null);
  b := public.noter_resultat_contestation(c, 'refuse', null, '   ', q);
  perform pg_temp.egal((select array[(archive_le is not null)::text, archive_par] from public.resultats_contestations where id = a), array['true', q], 'S5 : l''ancien résultat est archivé, par la personne');
  perform pg_temp.egal((select array[remplace_id::text, note] from public.resultats_contestations where id = b), array[a::text, null], 'S5 : remplace_id, note blanche = vide');
  perform pg_temp.egal((select array[etat, montant_obtenu::text] from public.v_contestations where contestation_id = c), array['refusee', null], 'S5 : FA-1042 → refusée');
  d := public.noter_resultat_contestation(c, 'avoir_obtenu', 60, null, q);
  perform pg_temp.egal((select array[etat, montant_obtenu::text] from public.v_contestations where contestation_id = c), array['avoir_obtenu', '60'],
                       'S5 : un montant plus grand que l''écart (60,00 pour 50,00) est accepté');
  perform pg_temp.egal((select count(*)::int from public.v_resultats_contestations where contestation_id = c), 3, 'S5 : 3 lignes dans l''historique');
  perform pg_temp.egal((select count(*)::int from public.v_resultats_contestations where contestation_id = c and archive_le is not null), 2, 'S5 : 2 archivées, rien d''effacé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'resultats_contestations' and enregistrement_id in (a, b) and action = 'archiver'), 2,
                       'S5 : 2 archivages au journal');
  perform pg_temp.egal((select string_agg(x.attname, ',' order by x.attnum) from pg_attribute x where x.attrelid = 'public.v_resultats_contestations'::regclass and x.attnum > 0),
    'id,contestation_id,facture_id,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,resultat,montant_obtenu,note,montant_demande,saisi_par,saisi_le,'
    || 'par_ou,remplace_id,archive_le,archive_par', 'S7 : colonnes de v_resultats_contestations');
  -- Contraintes, même avec le réglage de la fonction (écrit à la main dans le test) : avoir sans montant, refusé avec un montant, résultat hors liste, robot.
  perform set_config('app.resultat_contestation_par_fonction', 'oui', false);
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, saisi_par) values (%L, ''avoir_obtenu'', %L)', pg_temp.id('C/RAP-3'), q), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, montant_obtenu, saisi_par) values (%L, ''refuse'', 5, %L)', pg_temp.id('C/RAP-3'), q), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, saisi_par) values (%L, ''autre'', %L)', pg_temp.id('C/RAP-3'), q), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, saisi_par) values (%L, ''refuse'', %L)', pg_temp.id('C/RAP-3'), 'n8n'), null);
  perform pg_temp.doit_echouer(format('insert into public.resultats_contestations (contestation_id, resultat, saisi_par) values (%L, ''refuse'', %L)', c, q), null); -- un 2e en cours
  perform set_config('app.resultat_contestation_par_fonction', '', false);
  -- Le prix négocié n'est pas touché : la négociation du ciment est toujours « Négociée » à 95,00 €, et la facture sonne toujours.
  perform pg_temp.egal(array[pg_temp.n(e || '/REF-CIM', 'etat'), pg_temp.n(e || '/REF-CIM', 'prix_obtenu')], array['negociee', '95'], 'S5 : après la contestation, le ciment est toujours négocié à 95,00 €');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-1042')), 1, 'S5 : après la contestation, la ligne est toujours au-dessus du prix négocié');
  -- Les totaux des négociations ne comptent pas les avoirs (un avoir n'est pas une économie).
  perform pg_temp.egal((select economies_an from public.v_negociations_totaux where total), (select sum(economies_an) from public.v_negociations where etat = 'negociee'),
                       'S5 : les économies obtenues ne comptent pas les avoirs');
end $$;

-- ------------------------------------------------------------------ S1 bis : la date de fin ne change plus l'état d'une négociation
do $$
declare e text := 'espace-a'; v_j date := (select j from jour); v_old uuid := pg_temp.dec('espace-a/REF-GVL'); v_eco numeric;
begin
  -- Gravillon négocié 99,00 € « jusqu'à J-9 » (date passée), décision en cours → « Négociée », date de fin rendue, pas de fin, économies comptées.
  perform pg_temp.egal(array[pg_temp.n(e || '/REF-GVL', 'etat'), pg_temp.n(e || '/REF-GVL', 'date_fin'), pg_temp.n(e || '/REF-GVL', 'fin_le'), pg_temp.n(e || '/REF-GVL', 'genre_en_jeu')],
                       array['negociee', (v_j - 9)::text, null, 'economies'], 'S1 bis : date de fin passée, décision en cours → négociée, fin_le vide');
  v_eco := pg_temp.n(e || '/REF-GVL', 'economies_an')::numeric;
  perform pg_temp.egal(v_eco > 0, true, 'S1 bis : les économies du gravillon restent comptées après la date de fin (trouvé ' || coalesce(v_eco::text, 'rien') || ')');
  perform pg_temp.egal(pg_temp.n(e || '/REF-GVL', 'en_jeu_an')::numeric, v_eco, 'S1 bis : « en jeu » = les économies');
  perform pg_temp.egal((select nb_negociees from public.v_negociations_totaux where total), (select count(*)::int from public.v_negociations where etat = 'negociee'),
                       'S1 bis : les totaux comptent la négociation dont la date est passée');
  perform pg_temp.egal((select economies_an >= v_eco from public.v_negociations_totaux where total), true, 'S1 bis : ses économies sont dans le total de l''espace');
  perform pg_temp.egal((select count(*)::int from public.v_negociations where etat = 'terminee'), 0, 'S1 bis : aucune négociation « terminée » par sa date');
  -- La décision est remplacée (le prix à 102 € est accepté) → « Terminée », fin_le = le jour de l'archivage ; le nouveau prix est la référence.
  perform pg_temp.decider(e || '/REF-GVL', 'acceptee');
  perform pg_temp.egal((select array[etat, fin_le::text, date_fin::text, economies_an::text, en_jeu_an::text] from public.v_negociations where decision_id = v_old),
                       array['terminee', v_j::text, (v_j - 9)::text, null, null], 'S1 bis : décision remplacée → terminée, fin_le = le jour de l''archivage (pas la date de fin)');
  perform pg_temp.egal(array[pg_temp.ref(e || '/REF-GVL') ->> 'genre', round((pg_temp.ref(e || '/REF-GVL') ->> 'prix_reference')::numeric, 2)::text], array['accepte', '102.00'],
                       'S1 : « accepter » fait du nouveau prix (102,00) la référence');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-GVL'), false, 'S1 : après l''acceptation, le gravillon n''est plus à traiter');
  perform pg_temp.egal(pg_get_viewdef('public.v_negociations'::regclass) !~ 'date_fin <|date_fin >', true, 'S1 bis : v_negociations ne compare plus la date de fin');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_negociations'::regclass and a.attnum > 0),
    'decision_id,article_fournisseur_id,fournisseur_id,fournisseur,designation,reference_fournisseur,unite_prix,decide_par,decide_le,decision_archivee_le,resultat_id,resultat,'
    || 'prix_obtenu,date_fin,note,saisi_par,saisi_le,etat,terminee_sans_resultat,fin_le,depuis,jours_depuis,en_retard,prix_avant,date_avant,prix_moyen_avant,mois_couverts_avant,'
    || 'quantite_periode,mois_couverts,quantite_an,surcout_an,surcout_an_moyen,economies_an,economies_an_moyen,en_jeu_an,en_jeu_an_moyen,genre_en_jeu,reference_decision_id',
    'S1 bis : v_negociations, mêmes colonnes dans le même ordre');
  -- Le compteur des négociations (048, non refait) dit toujours les mêmes lignes que l'état « a_negocier ».
  perform pg_temp.egal((select array_agg(decision_id order by decision_id) from public.v_negociations_a_traiter),
                       (select array_agg(decision_id order by decision_id) from public.v_negociations where etat = 'a_negocier'), 'S1 bis : v_negociations_a_traiter = les « a_negocier »');
end $$;

-- ------------------------------------------------------------------ S1 (ciment) et S3 : la facture acceptée (lien réel), puis « accepter » par decider_hausse (non refaite)
do $$
declare e text := 'espace-a'; f uuid := pg_temp.id('espace-a/FA-1042'); v_avant jsonb; v_apres jsonb; v_cles text[] := array['statut_facture'];
begin
  v_avant := pg_temp.dep(f, 1);
  perform pg_temp.accepter(e, 'A', f);
  v_apres := pg_temp.dep(f, 1);
  perform pg_temp.egal(v_apres - v_cles, v_avant - v_cles, 'S3 : facture acceptée (lien réel) → la même ligne qu''avant l''acceptation');
  perform pg_temp.egal(array[v_avant ->> 'statut_facture', v_apres ->> 'statut_facture'], array['a_valider', 'acceptee'], 'S3 : seul le statut de la facture change');
  perform pg_temp.egal((select article_fournisseur_id from public.lignes_facture where id = (v_apres ->> 'ligne_id')::uuid), pg_temp.id(e || '/REF-CIM'), 'S3 : l''acceptation a relié la ligne à l''article');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-CIM'), true, 'S1 : ciment négocié 95,00 à J-5, facture ACCEPTÉE du J-3 à 100,00 → à traiter');
  -- SIREN non lu : rien avant l'acceptation ; après (l'agence est choisie), la ligne sonne.
  perform pg_temp.accepter(e, 'A', pg_temp.id(e || '/FA-SANS-SIREN'));
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pg_temp.id(e || '/FA-SANS-SIREN'), 1)), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26', 'S3 : SIREN non lu, facture acceptée → la ligne sonne');
  -- decider_hausse (043, NON refaite) : l'article revenu « à traiter » est « en hausse », la décision passe ; 100,00 devient la référence.
  perform pg_temp.decider(e || '/REF-CIM', 'acceptee');
  perform pg_temp.egal((select array[decision, prix_decision::numeric(12,2)::text] from public.decisions_hausses where id = pg_temp.dec(e || '/REF-CIM')), array['acceptee', '100.00'],
                       'S1 : decider_hausse(acceptee) sur le ciment écrit une décision à 100,00 €');
  perform pg_temp.egal(array[pg_temp.ref(e || '/REF-CIM') ->> 'genre', round((pg_temp.ref(e || '/REF-CIM') ->> 'prix_reference')::numeric, 2)::text], array['accepte', '100.00'],
                       'S1 : le prix accepté (100,00) est le nouveau prix de référence');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-CIM'), false, 'S1 : après la décision, le ciment n''est plus à traiter');
  perform pg_temp.egal(pg_temp.nb_dep(f), 0, 'S3 : 100,00 n''est pas au-dessus de 100,00 : FA-1042 ne sonne plus');
  perform pg_temp.egal((select etat from public.v_contestations where contestation_id = pg_temp.id('C/FA-1042')), 'avoir_obtenu', 'S7 : la contestation de FA-1042 reste telle quelle');
  perform pg_temp.egal((select md5(p.prosrc) from pg_proc p where p.oid = 'public.decider_hausse(uuid, text, date, numeric, text, uuid)'::regprocedure),
                       split_part(split_part((select fonctions_avant from def_depart), '|', 1), ':', 2), 'S1 : decider_hausse n''a pas été refaite par 051');
end $$;

-- ------------------------------------------------------------------ S6 : « Accepter le nouveau prix » depuis une facture
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); f uuid := pg_temp.id('espace-a/FA-SAC'); l uuid := pg_temp.lig(pg_temp.id('espace-a/FA-SAC'), 1);
  v_old uuid := pg_temp.dec('espace-a/REF-SAC'); v_new uuid; d record; v_n int;
begin
  -- Les refus, dans l'ordre.
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 3.90, %L)', l, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 3.90, %L)', gen_random_uuid(), q), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 106, %L)', pg_temp.lig(pg_temp.id(e || '/FA-1042'), 2), q), 'pas_de_depassement');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 3.95, %L)', l, q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 97.50, %L)', l, q), 'prix_change');   -- le prix du SAC n'est pas le prix dans l'unité du prix
  perform pg_temp.egal(pg_temp.dec(e || '/REF-SAC'), v_old, 'S6 : après les refus, la décision n''a pas changé');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-SAC'), false, 'S6 : avant le geste, le sac n''est pas à traiter (facture « à valider »)');
  select count(*)::int into v_n from public.journal_modifications where table_nom = 'decisions_hausses';
  -- Le geste, sur une facture « à valider » : 3,90 € le kilo devient la référence.
  v_new := public.accepter_prix_ligne(l, 3.90, q);
  select * into d from public.decisions_hausses where id = v_new;
  perform pg_temp.egal(array[d.decision, d.prix_decision::numeric(12,4)::text, d.date_vue::text, d.coefficient_decision::text, d.decide_par, d.par_ou, d.remplace_id::text],
                       array['acceptee', '3.9000', (v_j - 4)::text, '0.04', q, 'ecran', v_old::text],
                       'S6 : nouvelle décision « acceptee » à 3,90 (unité de la décision), date vue = la date de la facture, coefficient gardé, remplace l''ancienne');
  perform pg_temp.egal(d.article_reference_id, pg_temp.id(e || '/GROUPE-SAC'), 'S6 : la référence de la décision est gardée');
  perform pg_temp.egal((select array[(archive_le is not null)::text, archive_par] from public.decisions_hausses where id = v_old), array['true', q], 'S6 : l''ancienne décision est archivée, par la personne');
  perform pg_temp.egal(pg_temp.dec(e || '/REF-SAC'), v_new, 'S6 : une seule décision en cours');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'decisions_hausses' and action in ('archiver', 'creation')
                         and enregistrement_id in (v_old, v_new) and id > (select coalesce(max(id), 0) from public.journal_modifications where table_nom = 'decisions_hausses' and action = 'creation'
                                                                             and enregistrement_id = v_old)), 2, 'S6 : deux lignes de journal (archiver, creation)');
  perform pg_temp.egal((select array[apres ->> 'decision', apres ->> 'facture_id', round((apres ->> 'prix_reference_avant')::numeric, 2)::text] from public.journal_modifications
                         where table_nom = 'decisions_hausses' and enregistrement_id = v_new and action = 'creation'), array['acceptee', f::text, '3.80'], 'S6 : journal « creation », la facture et le prix d''avant');
  perform pg_temp.egal((select apres ->> 'raison' from public.journal_modifications where table_nom = 'decisions_hausses' and enregistrement_id = v_old and action = 'archiver'),
                       'nouveau prix accepté depuis une facture', 'S6 : journal « archiver », la raison');
  perform pg_temp.egal(array[pg_temp.ref(e || '/REF-SAC') ->> 'genre', round((pg_temp.ref(e || '/REF-SAC') ->> 'prix_reference')::numeric, 2)::text, pg_temp.ref(e || '/REF-SAC') ->> 'fixe_le'],
                       array['accepte', '3.90', v_j::text], 'S6 : v_prix_reference du sac → 3,90 / accepté / aujourd''hui');
  perform pg_temp.egal((select array[etat, fin_le::text] from public.v_negociations where decision_id = v_old), array['terminee', v_j::text], 'S6 : la négociation du sac est terminée (décision remplacée), fin_le = aujourd''hui');
  perform pg_temp.egal(pg_temp.nb_dep(f), 0, 'S6 : la ligne n''est plus au-dessus du prix de référence');
  perform pg_temp.egal((select statut::text from public.factures where id = f), 'a_valider', 'S6 : la facture n''est pas touchée');
  -- Le piège de la facture « à valider » : le dernier prix ACCEPTÉ connu (4,00 € à J-50) est au-dessus de la décision à 3,90 €, mais il est plus ANCIEN qu'elle.
  perform pg_temp.egal((select array[(round(prix_dernier, 2) > 3.90)::text, (date_dernier < v_j - 4)::text] from public.v_hausses_etat where article_fournisseur_id = pg_temp.id(e || '/REF-SAC')),
                       array['true', 'true'], 'S6 : départ du piège : dernier prix accepté 4,00 € (J-50), plus ancien que la décision à 3,90 € (J-4)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-SAC'), false, 'S6 : AVANT l''acceptation de la facture, le sac n''est pas à traiter');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 3.90, %L)', l, q), 'pas_de_depassement');   -- 2e clic : la liste a changé
  perform pg_temp.accepter(e, 'C', f);
  perform pg_temp.egal((select array[round(prix_dernier, 2)::text, date_dernier::text] from public.v_hausses_etat where article_fournisseur_id = pg_temp.id(e || '/REF-SAC')),
                       array['3.90', (v_j - 4)::text], 'S6 : la facture acceptée, le dernier prix est 3,90 € le kilo');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-SAC'), false, 'S6 : APRÈS l''acceptation de la facture, le sac n''est toujours pas à traiter (3,90 n''est pas au-dessus de 3,90)');
  -- Prix ACCEPTÉ dépassé (enduit 104 → 106) : le geste marche aussi ; 106,00 devient la référence.
  v_old := pg_temp.dec(e || '/REF-END');
  v_new := public.accepter_prix_ligne(pg_temp.lig(pg_temp.id(e || '/FA-END'), 1), 106, q);
  perform pg_temp.egal(array[pg_temp.ref(e || '/REF-END') ->> 'genre', round((pg_temp.ref(e || '/REF-END') ->> 'prix_reference')::numeric, 2)::text, (pg_temp.ref(e || '/REF-END') ->> 'decision_id')],
                       array['accepte', '106.00', v_new::text], 'S6 : prix accepté dépassé → 106,00 devient la référence');
  perform pg_temp.egal((select remplace_id from public.decisions_hausses where id = v_new), v_old, 'S6 : enduit, la nouvelle décision remplace l''ancienne');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/FA-END')), 0, 'S6 : enduit, la facture ne sonne plus');
  -- Une contestation déjà notée reste telle quelle : le treillis (avoir obtenu) puis « accepter le nouveau prix » depuis la même facture.
  v_new := public.accepter_prix_ligne(pg_temp.lig(pg_temp.id(e || '/FA-7731'), 1), 100, q);
  perform pg_temp.egal((select array[etat, montant_obtenu::text, prix_negocie::text] from public.v_contestations where contestation_id = pg_temp.id('C/FA-7731')), array['avoir_obtenu', '40', '98'],
                       'S6 : la contestation du treillis reste telle quelle (avoir 40,00, prix négocié copié 98,00)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-TRE'), false, 'S6 : treillis, 100,00 accepté : plus à traiter');
  perform pg_temp.egal((select md5(p.prosrc) from pg_proc p where p.oid = 'public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid)'::regprocedure),
                       split_part(split_part((select fonctions_avant from def_depart), '|', 2), ':', 2), 'S6 : noter_resultat_decision n''a pas été refaite par 051');
end $$;
-- S3 et S7 : le rapprochement change APRÈS la négociation : les unités ne se comparent plus (plus de ligne) ; la règle de 043 fait revenir l'article ; la
-- contestation déjà notée reste « contestée ».
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; g uuid;
begin
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/RAP-3')), 1, 'S3 : départ, RAP-3 sonne');
  g := public.creer_article_reference('Groupe RAP', 'kg', q);
  perform public.valider_rapprochement(pg_temp.id(e || '/REF-RAP'), g, 2, q);
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/RAP-3')), 0, 'S3 : rapprochement changé depuis la décision → plus de ligne (unités non comparables)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-RAP'), true, 'S1 : rapprochement changé → à traiter (branche de 043)');
  perform pg_temp.egal((select etat from public.v_contestations where contestation_id = pg_temp.id('C/RAP-3')), 'contestee', 'S7 : sans résultat, la contestation reste « contestée »');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', pg_temp.lig(pg_temp.id(e || '/RAP-3'), 1), q), 'pas_de_depassement');
end $$;

-- ------------------------------------------------------------------ S8 (1) : isolement par espace
do $$
declare v_j date := (select j from jour); f uuid; c uuid;
begin
  perform pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contestations) + (select count(*)::int from public.v_prix_reference) + (select count(*)::int from public.v_lignes_prix_reference)
                       + (select count(*)::int from public.v_resultats_contestations) + (select count(*)::int from public.contestations), 0, 'S8 : espace-b ne voit rien de l''espace a');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', pg_temp.lig(pg_temp.id('espace-a/CEN-4'), 1), 'achats-marqb@exemple.test'), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.noter_resultat_contestation(%L, ''refuse'', null, null, %L)', pg_temp.id('C/RAP-3'), 'achats-marqb@exemple.test'), 'contestation_introuvable');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 95.01, %L)', pg_temp.lig(pg_temp.id('espace-a/CEN-4'), 1), 'achats-marqb@exemple.test'), 'ligne_introuvable');
  perform pg_temp.entrer('', 'achats-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contestations) + (select count(*)::int from public.v_prix_reference) + (select count(*)::int from public.v_lignes_prix_reference)
                       + (select count(*)::int from public.v_contestations_a_traiter), 0, 'S8 : sans espace, rien');
  perform pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_contestations where designation like '%MARQB%'), 0, 'S8 : espace-a ne voit rien de b');
end $$;
reset role;

-- ------------------------------------------------------------------ S8 (2) : droits
do $$
declare v_role text; v_f text; v_v text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.contestations', 'SELECT') and has_table_privilege('porte', 'public.contestations', 'INSERT'), true, 'S8 : la porte lit et ajoute une contestation');
  perform pg_temp.egal(has_any_column_privilege('porte', 'public.contestations', 'UPDATE') or has_table_privilege('porte', 'public.contestations', 'DELETE'), false,
                       'S8 : la porte ne modifie ni ne supprime une contestation (rien ne s''y archive)');
  perform pg_temp.egal(has_table_privilege('porte', 'public.resultats_contestations', 'SELECT') and has_table_privilege('porte', 'public.resultats_contestations', 'INSERT')
                       and has_column_privilege('porte', 'public.resultats_contestations', 'archive_le', 'UPDATE'), true, 'S8 : la porte lit, ajoute, archive un résultat');
  perform pg_temp.egal(has_column_privilege('porte', 'public.resultats_contestations', 'montant_obtenu', 'UPDATE') or has_table_privilege('porte', 'public.resultats_contestations', 'DELETE'),
                       false, 'S8 : la porte ne modifie rien d''autre et ne supprime pas');
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.contestations', 'SELECT') and has_table_privilege(v_role, 'public.resultats_contestations', 'SELECT'), true, 'S8 : ' || v_role || ' lit');
    perform pg_temp.egal(has_table_privilege(v_role, 'public.contestations', 'INSERT') or has_any_column_privilege(v_role, 'public.contestations', 'UPDATE')
                         or has_table_privilege(v_role, 'public.resultats_contestations', 'INSERT') or has_any_column_privilege(v_role, 'public.resultats_contestations', 'UPDATE'), false,
                         'S8 : ' || v_role || ' n''écrit pas');
  end loop;
  foreach v_f in array array['contester_prix_ligne(uuid, numeric, text, uuid)', 'noter_resultat_contestation(uuid, text, numeric, text, text, uuid)', 'accepter_prix_ligne(uuid, numeric, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || v_f, 'EXECUTE'), true, 'S8 : la porte appelle ' || v_f);
    perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.' || v_f, 'EXECUTE') or has_function_privilege('indicateurs', 'public.' || v_f, 'EXECUTE')
                         or has_function_privilege('public', 'public.' || v_f, 'EXECUTE'), false, 'S8 : ni n8n, ni indicateurs, ni public n''appellent ' || v_f);
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = ('public.' || v_f)::regprocedure), false, 'S8 : ' || v_f || ' ne passe pas outre la sécurité (pas de security definer)');
  end loop;
  foreach v_v in array array['v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations', 'v_hausses_etat', 'v_negociations'] loop
    foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_v, 'SELECT'), true, 'S8 : ' || v_role || ' lit ' || v_v);
    end loop;
    perform pg_temp.egal(has_table_privilege('public', 'public.' || v_v, 'SELECT') or has_table_privilege('porte', 'public.' || v_v, 'INSERT'), false, 'S8 : ' || v_v || ' ni public, ni écriture');
    perform pg_temp.egal((select c.reloptions::text from pg_class c where c.oid = ('public.' || v_v)::regclass) like '%security_invoker=true%', true, 'S8 : ' || v_v || ' lit avec les droits de celui qui demande');
  end loop;
  -- Le registre et le mode d'emploi (modèle) : les deux tables sont des sources, sans « + », chaque champ au cadenas.
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() x where x.nom_table in ('contestations', 'resultats_contestations') and x.nature = 'source'), 2, 'S8 : les deux tables au registre (sources)');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets() x where x.objet in ('contestations', 'resultats_contestations') and not x.creer and x.phrase_sans_creer is not null), 2,
                       'S8 : mode d''emploi, pas de « + », avec la phrase');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() x where x.objet in ('contestations', 'resultats_contestations') and x.modifiable = 'oui'), 0, 'S8 : mode d''emploi, aucun champ modifiable');
end $$;
-- indicateurs ne conteste pas (refus de droit).
set role indicateurs;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 95.01, %L)', pg_temp.lig(pg_temp.id('espace-a/CEN-4'), 1), 'achats-marqa@exemple.test'), null);
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 95.01, %L)', pg_temp.lig(pg_temp.id('espace-a/CEN-4'), 1), 'achats-marqa@exemple.test'), null);
  perform pg_temp.egal((select count(*)::int from public.v_contestations), 3, 'S8 : indicateurs lit les contestations');
end $$;
reset role;

-- ------------------------------------------------------------------ S8 (3) : 051 rejouée ; les retours arrière
\ir ../migrations/051_prix_reference.sql
\ir ../migrations/051_prix_reference.sql
create temp table compte_avant as select (select count(*) from public.contestations) as c, (select count(*) from public.resultats_contestations) as r,
                                         (select count(*) from public.decisions_hausses) as d;
grant select on compte_avant to public;
create or replace function pg_temp.etat_051() returns table(vues text, autres text, droits text, fonctions text) language sql as $$
  select (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
             and c.relname in ('v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter',
                               'v_resultats_contestations')),
         (select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
             and c.relname not in ('v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter',
                                   'v_resultats_contestations')),
         (select string_agg(relname || '=' || relacl::text, ',' order by relname) from pg_class
           where relnamespace = 'public'::regnamespace
             and relname in ('contestations', 'resultats_contestations', 'v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_lignes_prix_reference',
                             'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations')),
         (select string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne'))
$$;
do $$
declare x record;
begin
  select * into x from pg_temp.etat_051();
  perform pg_temp.egal(x.vues, (select vues_051 from def_depart), 'S8 : 051 rejouée deux fois, mêmes vues');
  perform pg_temp.egal(x.autres, (select autres_vues from def_depart), 'S8 : 051 rejouée, les autres vues intactes');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'S8 : 051 rejouée, mêmes droits');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'S8 : 051 rejouée, mêmes fonctions');
  perform pg_temp.egal((select array[(select count(*) from public.contestations), (select count(*) from public.resultats_contestations)]), (select array[c, r] from compte_avant),
                       'S8 : 051 rejouée n''écrit rien');
end $$;
-- 048-revenir, 044-revenir et 043-revenir REFUSENT tant que 051 est installée (rien n'est fait).
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/048-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '048-revenir : la migration 051 est installée%') as refuse_048 \gset
\if :refuse_048
\else
do $$ begin raise exception 'S8 : 048-revenir.sql aurait dû refuser (051 installée)'; end $$;
\endif
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/044-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '044-revenir : la migration 051 est installée%') as refuse_044 \gset
\if :refuse_044
\else
do $$ begin raise exception 'S8 : 044-revenir.sql aurait dû refuser (051 installée)'; end $$;
\endif
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/043-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '043-revenir : la migration 051 est installée%') as refuse_043 \gset
\if :refuse_043
\else
do $$ begin raise exception 'S8 : 043-revenir.sql aurait dû refuser (051 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal((select vues from pg_temp.etat_051()), (select vues_051 from def_depart), 'S8 : les trois retours arrière refusés, rien de retiré');
  perform pg_temp.egal(to_regclass('public.v_negociations') is not null and to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is not null, true,
                       'S8 : les vues et les fonctions de 043 et 048 sont toujours là');
end $$;
-- 051-revenir : remet les deux vues, retire les 5 vues et les 3 fonctions, garde les tables et leurs lignes.
\ir ../scripts/051-revenir.sql
create temp table apres_retour as
  select pg_get_viewdef('public.v_hausses_etat'::regclass) as etat, pg_get_viewdef('public.v_negociations'::regclass) as nego;
do $$ begin
  perform pg_temp.egal(to_regclass('public.v_prix_reference') is null and to_regclass('public.v_lignes_prix_reference') is null and to_regclass('public.v_contestations') is null
                       and to_regclass('public.v_contestations_a_traiter') is null and to_regclass('public.v_resultats_contestations') is null, true, 'S8 : 051-revenir retire les 5 vues');
  perform pg_temp.egal(to_regprocedure('public.contester_prix_ligne(uuid, numeric, text, uuid)') is null
                       and to_regprocedure('public.noter_resultat_contestation(uuid, text, numeric, text, text, uuid)') is null
                       and to_regprocedure('public.accepter_prix_ligne(uuid, numeric, text, uuid)') is null, true, 'S8 : 051-revenir retire les 3 fonctions');
  perform pg_temp.egal((select array[(select count(*) from public.contestations), (select count(*) from public.resultats_contestations), (select count(*) from public.decisions_hausses)]),
                       (select array[c, r, d] from compte_avant), 'S8 : les tables et leurs lignes restent (contestations, résultats, décisions)');
  perform pg_temp.egal(has_table_privilege('porte', 'public.contestations', 'INSERT') or has_table_privilege('porte', 'public.resultats_contestations', 'INSERT')
                       or has_column_privilege('porte', 'public.resultats_contestations', 'archive_le', 'UPDATE'), false, 'S8 : la porte n''écrit plus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.contestations', 'SELECT') and to_regprocedure('public.liste_resultats_contestation()') is not null, true,
                       'S8 : la porte lit encore ; la liste reste');
  perform pg_temp.egal((select etat ~ 'resultats_decisions' or nego ~ 'fixe_le' from apres_retour), false, 'S8 : v_hausses_etat ne lit plus les résultats');
  perform pg_temp.egal((select nego ~ 'date_fin >= ' from apres_retour), true, 'S8 : v_negociations relit la date de fin (texte de 048)');
  perform pg_temp.egal((select string_agg(p.proname || ':' || md5(p.prosrc), '|' order by p.proname) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.proname in ('decider_hausse', 'noter_resultat_decision')), (select fonctions_avant from def_depart),
                       'S8 : decider_hausse et noter_resultat_decision n''ont pas bougé');
  perform pg_temp.egal((select md5(string_agg(c.relname || ':' || pg_get_viewdef(c.oid), '|' order by c.relname)) from pg_class c
                         where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname not in ('v_hausses_etat', 'v_negociations')),
                       (select autres_vues from def_depart), 'S8 : les autres vues intactes');
end $$;
-- Rejoué : rien. Puis le rejeu de 043 à 049 (tout rejeu va jusqu'à la dernière migration d'AVANT 051) : les deux vues sont ÉGALES à celles du retour arrière.
\ir ../scripts/051-revenir.sql
do $$ begin
  perform pg_temp.egal((select array[pg_get_viewdef('public.v_hausses_etat'::regclass), pg_get_viewdef('public.v_negociations'::regclass)]), (select array[etat, nego] from apres_retour),
                       'S8 : 051-revenir rejoué, rien ne change');
end $$;
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/049_surcout_fournisseurs.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_hausses_etat'::regclass), (select etat from apres_retour), 'S8 : après 051-revenir, v_hausses_etat est ÉGALE à celle d''un rejeu de 043 puis 044');
  perform pg_temp.egal(pg_get_viewdef('public.v_negociations'::regclass), (select nego from apres_retour), 'S8 : après 051-revenir, v_negociations est ÉGALE à celle d''un rejeu de 048');
end $$;
-- Sans 051, le gravillon d'avant redevient ce que disait 048 ; puis 048-revenir passe de nouveau (essai annulé).
begin;
\ir ../scripts/049-revenir.sql
\ir ../scripts/048-revenir.sql
do $$ begin perform pg_temp.egal(to_regclass('public.v_negociations') is null, true, 'S8 : sans 051, 048-revenir passe'); end $$;
rollback;
-- 051 rejouée : tout revient.
\ir ../migrations/051_prix_reference.sql
do $$
declare x record;
begin
  select * into x from pg_temp.etat_051();
  perform pg_temp.egal(x.vues, (select vues_051 from def_depart), 'S8 : 051 rejouée, les vues reviennent');
  perform pg_temp.egal(x.autres, (select autres_vues from def_depart), 'S8 : 051 rejouée, les autres vues intactes');
  perform pg_temp.egal(x.droits, (select droits from def_depart), 'S8 : 051 rejouée, les droits reviennent');
  perform pg_temp.egal(x.fonctions, (select fonctions from def_depart), 'S8 : 051 rejouée, les fonctions reviennent');
  perform pg_temp.egal((select array[(select count(*) from public.contestations), (select count(*) from public.resultats_contestations)]), (select array[c, r] from compte_avant), 'S8 : mêmes lignes');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_contestations), 3, 'S8 : après le retour puis le rejeu, les 3 contestations se relisent');
  perform pg_temp.egal((select array[etat, montant_obtenu::text] from public.v_contestations where contestation_id = pg_temp.id('C/FA-1042')), array['avoir_obtenu', '60'], 'S8 : mêmes chiffres après le retour');
end $$;
reset role;

-- ------------------------------------------------------------------ S3 vitesse : le jeu à volume (espace-v), avec des prix de référence dépassés
-- Un résultat « obtenu » (90 % du prix) sur chaque décision « À négocier » du jeu à volume, noté « il y a 300 jours » (garde coupée le temps de l'écriture) ;
-- les décisions « Acceptée » sont reculées de même : les factures des 300 derniers jours au-dessus du prix de référence sonnent.
set role porte;
select pg_temp.entrer('espace-v', 'achats-marqv@exemple.test');
do $$
declare d record;
begin
  for d in select x.id, x.prix_decision from public.decisions_hausses x where x.decision = 'a_negocier' and x.archive_le is null loop
    perform public.noter_resultat_decision(d.id, 'obtenu', round(d.prix_decision * 0.9, 2), null, null, 'achats-marqv@exemple.test');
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
declare v_ms numeric; v_vue text; v_n int; v_refs int; v_f uuid; v_l record; v_t0 timestamptz; v_id uuid;
begin
  perform pg_temp.egal((select count(*) >= 300 from public.factures), true, 'S3 vitesse, départ : au moins 300 factures');
  select count(*)::int into v_refs from public.v_prix_reference;
  perform pg_temp.egal(v_refs >= 50, true, 'S3 vitesse, départ : au moins 50 prix de référence (trouvé ' || v_refs || ')');
  select count(*)::int into v_n from public.v_lignes_prix_reference;
  perform pg_temp.egal(v_n >= 30, true, 'S3 vitesse, départ : au moins 30 lignes au-dessus du prix de référence (trouvé ' || v_n || ')');
  -- La facture qui a le plus de lignes au-dessus : lue avec facture_id (comme l'écran et l'assistant).
  select x.facture_id into v_f from public.v_lignes_prix_reference x group by x.facture_id order by count(*) desc, x.facture_id limit 1;
  v_ms := pg_temp.duree(format('select * from public.v_lignes_prix_reference where facture_id = %L', v_f));
  raise notice 'S3 vitesse : v_lignes_prix_reference (une facture) lue en % ms (% prix de référence, % lignes au-dessus dans l''espace)', v_ms, v_refs, v_n;
  if v_ms >= 2000 then raise exception 'S3 vitesse : v_lignes_prix_reference avec facture_id trop lente (% ms, attendu < 2 000)', v_ms; end if;
  -- C2 : le coût de la sous-requête « jour même d'un prix accepté » quand elle se DÉCLENCHE (une fois par ligne de facture acceptée, datée du jour du prix
  -- accepté de son article, ET plus chère que lui : les autres conditions sont testées avant). Mesurée telle qu'elle est écrite dans la vue, sur le jeu à
  -- volume, pour l'article et le jour d'un prix accepté par decider_hausse (qui date le prix du dernier achat : ces lignes existent).
  declare v_art uuid; v_jour date; v_sql text;
  begin
    select p.article_fournisseur_id, p.date_reference, count(*)::int into v_art, v_jour, v_n
      from public.v_prix_reference p join public.v_td_prix_lignes t on t.article_fournisseur_id = p.article_fournisseur_id and t.date_prix = p.date_reference
     where p.genre = 'accepte' group by 1, 2 order by count(*) desc, 1 limit 1;
    perform pg_temp.egal(coalesce(v_n, 0) >= 1, true, 'C2 vitesse, départ : un article a au moins un achat accepté daté du jour de son prix accepté');
    v_sql := format('select min(round(case when t.prix_unite_reference > 0 then t.prix_unite_reference else t.prix_net end, 6)) from public.v_td_prix_lignes t '
                    || 'where t.article_fournisseur_id = %L and t.date_prix = %L', v_art, v_jour);
    v_ms := pg_temp.duree(v_sql);
    raise notice 'C2 vitesse : la sous-requête du jour même (un article, un jour) en % ms', v_ms;
    if v_ms >= 500 then raise exception 'C2 vitesse : la sous-requête du jour même est trop lente (% ms pour une ligne, attendu < 500)', v_ms; end if;
  end;
  -- Les vues relues souvent : le compteur « Hausses de prix » (v_hausses_a_traiter, relu à chaque page), l'état des hausses, les négociations, les contestations.
  foreach v_vue in array array['v_hausses_a_traiter', 'v_hausses_etat', 'v_negociations', 'v_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations'] loop
    v_ms := pg_temp.duree(format('select * from public.%I', v_vue));
    raise notice 'S3 vitesse : % lue en % ms', v_vue, v_ms;
    if v_ms >= 2000 then raise exception 'S3 vitesse : % trop lente (% ms, attendu < 2 000)', v_vue, v_ms; end if;
  end loop;
  -- Les écritures : contester la première ligne NÉGOCIÉE de la facture, noter son résultat, accepter le nouveau prix.
  select x.ligne_id, x.prix_facture, x.facture_id into v_l from public.v_lignes_prix_reference x where x.genre = 'negocie' order by x.facture_id, x.position limit 1;
  v_t0 := clock_timestamp();
  v_id := public.contester_prix_ligne(v_l.ligne_id, v_l.prix_facture, 'achats-marqv@exemple.test');
  v_ms := round((extract(epoch from clock_timestamp() - v_t0) * 1000)::numeric, 1);
  raise notice 'S3 vitesse : contester_prix_ligne en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'S3 vitesse : contester_prix_ligne trop lente (% ms, attendu < 2 000)', v_ms; end if;
  v_t0 := clock_timestamp();
  perform public.noter_resultat_contestation(v_id, 'refuse', null, 'Note banc', 'achats-marqv@exemple.test');
  v_ms := round((extract(epoch from clock_timestamp() - v_t0) * 1000)::numeric, 1);
  raise notice 'S3 vitesse : noter_resultat_contestation en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'S3 vitesse : noter_resultat_contestation trop lente (% ms, attendu < 2 000)', v_ms; end if;
  v_t0 := clock_timestamp();
  perform public.accepter_prix_ligne(v_l.ligne_id, v_l.prix_facture, 'achats-marqv@exemple.test');
  v_ms := round((extract(epoch from clock_timestamp() - v_t0) * 1000)::numeric, 1);
  raise notice 'S3 vitesse : accepter_prix_ligne en % ms', v_ms;
  if v_ms >= 2000 then raise exception 'S3 vitesse : accepter_prix_ligne trop lente (% ms, attendu < 2 000)', v_ms; end if;
  perform pg_temp.egal((select count(*)::int from public.v_contestations where etat = 'refusee'), 1, 'S3 vitesse : la contestation du banc est notée');
end $$;
reset role;

-- ------------------------------------------------------------------ S13 et S14 (corrections du 02/12/2026), dans l'espace a, sur deux articles nouveaux
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare e text := 'espace-a';
begin
  perform pg_temp.four(e, 'E', 'Fournisseur des corrections MARQE', '7520019');
  perform pg_temp.deux(e, 'E', 'REF-ACC', 'Article au prix accepté ensuite', 10, 970, 200, 10, 1050, 40);
  perform pg_temp.deux(e, 'E', 'REF-MUL', 'Article sur plusieurs lignes', 10, 970, 200, 10, 1050, 40);
  perform pg_temp.decider(e || '/REF-ACC', 'a_negocier');
  perform pg_temp.decider(e || '/REF-MUL', 'a_negocier');
  perform pg_temp.noter(e || '/REF-ACC', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-MUL', 'obtenu', 95);
end $$;
reset role;
-- Le temps simulé (S8 bis) : les deux prix ont été négociés il y a 10 jours.
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions r set saisi_le = ((now() at time zone 'Europe/Paris') - interval '10 days') at time zone 'Europe/Paris'
 where r.archive_le is null and r.decision_id in (select d.id from public.decisions_hausses d
        where d.archive_le is null and d.article_fournisseur_id in (select id from p52 where nom in ('espace-a/REF-ACC', 'espace-a/REF-MUL')));
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); f0 uuid; f1 uuid; f2 uuid; v_new uuid; v jsonb;
begin
  -- S13 : prix négocié 95 € ; FA0 du J-7 à 103 €, FA1 du J-6 à 100 €, FA2 du J-5 à 103 € (toutes « à valider ») ; « accepter le nouveau prix » cliqué AUJOURD'HUI sur FA1.
  f0 := pg_temp.attente(e, 'E', 'FA-ACC-0', v_j - 7, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Article au prix accepté ensuite', 10, 1030)));
  f1 := pg_temp.attente(e, 'E', 'FA-ACC-1', v_j - 6, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Article au prix accepté ensuite', 10, 1000)));
  f2 := pg_temp.attente(e, 'E', 'FA-ACC-2', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-ACC', 'Article au prix accepté ensuite', 10, 1030)));
  perform pg_temp.egal(array[pg_temp.nb_dep(f0), pg_temp.nb_dep(f1), pg_temp.nb_dep(f2)], array[1, 1, 1], 'S13 départ : les trois factures dépassent le prix négocié (95,00)');
  v_new := public.accepter_prix_ligne(pg_temp.lig(f1, 1), 100, q);
  v := pg_temp.ref(e || '/REF-ACC');
  perform pg_temp.egal(array[v ->> 'genre', round((v ->> 'prix_reference')::numeric, 2)::text, v ->> 'fixe_le', v ->> 'date_reference'],
                       array['accepte', '100.00', v_j::text, (v_j - 6)::text],
                       'S13 : prix accepté 100,00 ; fixe_le = le jour du clic (affiché) ; date_reference = la date du prix accepté (la facture, J-6)');
  perform pg_temp.egal(pg_temp.nb_dep(f1), 0, 'S13 : la facture du prix accepté ne sonne plus (100,00 n''est pas au-dessus de 100,00)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(f2, 1)), 'accepte|100.00|103.00|10.00|3.00|30.00|3.00',
                       'S13 : la facture du J-5 à 103,00, datée APRÈS le prix accepté mais AVANT le clic, GARDE son alarme (103 > 100)');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(f0, 1)), 'accepte|100.00|103.00|10.00|3.00|30.00|3.00',
                       'C1 : la facture « à valider » du J-7 à 103,00, datée AVANT le prix accepté (J-6), GARDE son alarme (103 > 100) : prix de référence du moment');
  -- Un prix NÉGOCIÉ : date_reference = le jour du résultat (le même que fixe_le), rien ne change pour lui.
  v := pg_temp.ref(e || '/REF-MUL');
  perform pg_temp.egal(array[v ->> 'genre', v ->> 'fixe_le', v ->> 'date_reference'], array['negocie', (v_j - 10)::text, (v_j - 10)::text], 'S13 : prix négocié, date_reference = le jour du résultat');
  -- La même condition aux deux endroits : la facture du J-5 acceptée, l'article revient « à traiter » dans « Hausses de prix » (règle de 043, prix accepté dépassé).
  perform pg_temp.accepter(e, 'E', f1);
  perform pg_temp.accepter(e, 'E', f2);
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-ACC'), true, 'S13 : la facture du J-5 acceptée, l''article est « à traiter » (103 > 100) : même condition que l''alarme');
  perform pg_temp.egal(pg_temp.nb_dep(f2), 1, 'S13 : acceptée, la facture du J-5 garde son alarme');
  -- C1 : la condition de date reste pour une facture ACCEPTÉE : la facture du J-7, une fois acceptée, est datée AVANT le prix accepté (J-6) → plus de ligne.
  perform pg_temp.egal(pg_temp.nb_dep(f0), 1, 'C1 : toujours « à valider », la facture du J-7 sonne encore');
  perform pg_temp.accepter(e, 'E', f0);
  perform pg_temp.egal(pg_temp.nb_dep(f0), 0, 'C1 : une fois ACCEPTÉE, la facture du J-7 (datée avant le prix accepté) ne sonne plus : la condition de date est gardée');
end $$;
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); f uuid; c uuid; c2 uuid; v record; x record; v_n int;
begin
  -- S14 : le même article sur TROIS lignes d'une facture : 10 à 100,00 (au-dessus), 5 à 102,00 (au-dessus), 4 à 95,00 (au prix négocié) ; plus une ligne d'un autre article.
  f := pg_temp.attente(e, 'E', 'FA-MUL', v_j - 3, jsonb_build_array(
         pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 10, 1000), pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 5, 510),
         pg_temp.ligne('REF-MUL', 'Article sur plusieurs lignes', 4, 380), pg_temp.ligne('REF-AUTRE', 'Autre article', 1, 50)));
  perform pg_temp.egal(pg_temp.nb_dep(f), 2, 'S14 : deux lignes du même article au-dessus du prix négocié (la 3e, à 95,00, ne dépasse pas)');
  perform pg_temp.egal((select count(distinct article_fournisseur_id)::int from public.v_lignes_prix_reference where facture_id = f), 1, 'S14 : un seul article → une seule alarme');
  select count(*)::int into v_n from public.contestations;
  c := public.contester_prix_ligne(pg_temp.lig(f, 1), 100, q);
  select * into v from public.contestations where id = c;
  perform pg_temp.egal(array[v.prix_negocie, v.prix_facture, v.quantite, v.montant_demande], array[95, 102, 15, 85]::numeric[],
                       'S14 : UNE contestation pour l''article : quantité 10 + 5 = 15, montant demandé 50,00 + 35,00 = 85,00, prix facturé = le plus haut (102,00)');
  perform pg_temp.egal(v.ligne_id, pg_temp.lig(f, 1), 'S14 : ligne_id garde la ligne du geste');
  perform pg_temp.egal((select (apres ->> 'montant_demande')::numeric from public.journal_modifications where table_nom = 'contestations' and enregistrement_id = c and action = 'creation'),
                       85::numeric, 'S14 : journal « creation », le montant demandé (la somme)');
  -- La 2e ligne du même article : la MÊME contestation, rien d'écrit ; le prix vu doit être celui de la ligne désignée.
  c2 := public.contester_prix_ligne(pg_temp.lig(f, 2), 102, q);
  perform pg_temp.egal(c2, c, 'S14 : contester depuis l''autre ligne du même article rend la MÊME contestation');
  perform pg_temp.egal((select count(*)::int from public.contestations), v_n + 1, 'S14 : une seule contestation écrite');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 100, %L)', pg_temp.lig(f, 2), q), 'prix_change');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 95, %L)', pg_temp.lig(f, 3), q), 'pas_de_depassement');
  select * into x from public.v_contestations where contestation_id = c;
  perform pg_temp.egal(array[x.prix_negocie, x.prix_facture, x.quantite, x.ecart_unitaire, x.montant_demande], array[95, 102, 15, 7, 85]::numeric[],
                       'S14 : v_contestations → 95,00 / 102,00 (le plus haut) / 15 / +7,00 / 85,00 demandés');
  perform pg_temp.egal(x.etat, 'contestee', 'S14 : contestée');
end $$;

-- ------------------------------------------------------------------ C1 et C2 (corrections du 02/12/2026, PR 3), dans l'espace a, sur trois articles nouveaux
-- REF-C1N : dernier achat accepté 105 € à J-15 ; négocié 95 € à J-10.
-- REF-C2A, REF-C2B et REF-C2R : dernier achat accepté 105 € à J-40 ; négocié 95 € à J-10.
do $$
declare e text := 'espace-a';
begin
  perform pg_temp.deux(e, 'E', 'REF-C1N', 'Article négocié, factures en attente', 10, 970, 200, 10, 1050, 15);
  perform pg_temp.deux(e, 'E', 'REF-C2A', 'Article accepté depuis une ligne', 10, 970, 200, 10, 1050, 40);
  perform pg_temp.deux(e, 'E', 'REF-C2B', 'Article accepté à la moyenne du jour', 10, 970, 200, 10, 1050, 40);
  perform pg_temp.deux(e, 'E', 'REF-C2R', 'Article à la moyenne presque ronde', 10, 970, 200, 10, 1050, 40);
  perform pg_temp.decider(e || '/REF-C1N', 'a_negocier');
  perform pg_temp.decider(e || '/REF-C2A', 'a_negocier');
  perform pg_temp.decider(e || '/REF-C2B', 'a_negocier');
  perform pg_temp.decider(e || '/REF-C2R', 'a_negocier');
  perform pg_temp.noter(e || '/REF-C1N', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-C2A', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-C2B', 'obtenu', 95);
  perform pg_temp.noter(e || '/REF-C2R', 'obtenu', 95);
end $$;
reset role;
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions r set saisi_le = ((now() at time zone 'Europe/Paris') - interval '10 days') at time zone 'Europe/Paris'
 where r.archive_le is null and r.decision_id in (select d.id from public.decisions_hausses d
        where d.archive_le is null and d.article_fournisseur_id in (select id from p52 where nom in ('espace-a/REF-C1N', 'espace-a/REF-C2A', 'espace-a/REF-C2B', 'espace-a/REF-C2R')));
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
-- C1 : prix NÉGOCIÉ → une facture « à valider » datée du jour même ou d'avant ne sonne pas et ne se conteste pas. Puis prix ACCEPTÉ → elle sonne quelle que
-- soit sa date, et « accepter le nouveau prix » depuis une facture plus ancienne que le prix accepté ne recule pas la date du prix.
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); p0 uuid; p1 uuid; pa uuid; v_new uuid; v jsonb; d record; v_n int;
begin
  p0 := pg_temp.attente(e, 'E', 'FA-C1N-0', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-C1N', 'Article négocié, factures en attente', 10, 1060)));
  p1 := pg_temp.attente(e, 'E', 'FA-C1N-1', v_j - 12, jsonb_build_array(pg_temp.ligne('REF-C1N', 'Article négocié, factures en attente', 10, 1050)));
  -- Négocié 95 € à J-10 ; facture « à valider » datée d'AVANT la négociation (J-12) à 105 € : aucune alarme, et on ne peut pas la contester.
  perform pg_temp.egal(pg_temp.nb_dep(p1), 0, 'C1 : prix négocié 95,00 à J-10, facture « à valider » datée du J-12 (avant la négociation) à 105,00 → aucune alarme');
  select count(*)::int into v_n from public.contestations;
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 105, %L)', pg_temp.lig(p1, 1), q), 'pas_de_depassement');
  perform pg_temp.doit_echouer(format('select public.accepter_prix_ligne(%L, 105, %L)', pg_temp.lig(p1, 1), q), 'pas_de_depassement');
  perform pg_temp.egal((select count(*)::int from public.contestations), v_n, 'C1 : rien d''écrit par le refus');
  perform pg_temp.egal(pg_temp.nb_dep(p0), 0, 'C1 : prix négocié à J-10, facture « à valider » datée du J-10 (le jour même) à 106,00 → rien (à partir du lendemain)');
  perform pg_temp.egal(pg_temp.nb_dep(pg_temp.id(e || '/ACH-REF-C1N-2')), 0, 'C1 : la vieille facture ACCEPTÉE du J-15 à 105,00 (avant la négociation) ne sonne pas');
  perform pg_temp.accepter(e, 'E', p0);
  perform pg_temp.egal(pg_temp.nb_dep(p0), 0, 'C2 : prix NÉGOCIÉ, facture ACCEPTÉE datée du jour même du résultat → rien (inchangé : à partir du lendemain)');
  -- Une facture « à valider » datée APRÈS la négociation (J-5) à 100 € sonne ; « accepter le nouveau prix » : 100 € devient le prix ACCEPTÉ, daté du J-5.
  pa := pg_temp.attente(e, 'E', 'FA-C1N-A', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-C1N', 'Article négocié, factures en attente', 10, 1000)));
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(pa, 1)), 'negocie|95.00|100.00|10.00|5.00|50.00|5.26', 'C1 : prix négocié, facture « à valider » datée APRÈS la négociation → alarme');
  v_new := public.accepter_prix_ligne(pg_temp.lig(pa, 1), 100, q);
  v := pg_temp.ref(e || '/REF-C1N');
  perform pg_temp.egal(array[v ->> 'genre', v ->> 'date_reference'], array['accepte', (v_j - 5)::text], 'C1 : prix accepté 100,00, daté de la facture (J-5)');
  -- Face au prix ACCEPTÉ, la facture « à valider » du J-12 à 105 € sonne, quelle que soit sa date (prix de référence du moment).
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(p1, 1)), 'accepte|100.00|105.00|10.00|5.00|50.00|5.00', 'C1 : prix ACCEPTÉ 100,00 daté du J-5, facture « à valider » du J-12 à 105,00 → alarme (quelle que soit sa date)');
  perform pg_temp.doit_echouer(format('select public.contester_prix_ligne(%L, 105, %L)', pg_temp.lig(p1, 1), q), 'pas_negocie');
  perform pg_temp.egal(pg_temp.nb_dep(p0), 0, 'C1 : la facture ACCEPTÉE du J-10 à 106,00, datée avant le prix accepté, ne sonne pas (condition de date gardée)');
  -- « Accepter le nouveau prix » (105,00) depuis la facture du J-12, plus ancienne que le prix accepté (J-5) : la date du prix n'est jamais reculée.
  v_new := public.accepter_prix_ligne(pg_temp.lig(p1, 1), 105, q);
  select * into d from public.decisions_hausses where id = v_new;
  perform pg_temp.egal(array[d.decision, d.prix_decision::numeric(12,2)::text, d.date_vue::text], array['acceptee', '105.00', (v_j - 5)::text],
                       'C1 : accepter depuis une facture du J-12 → décision à 105,00, date du prix = J-5 (celle du prix accepté remplacé), jamais plus tôt');
  perform pg_temp.egal((select array[apres ->> 'date_prix_decision', apres ->> 'date_facture'] from public.journal_modifications
                         where table_nom = 'decisions_hausses' and enregistrement_id = v_new and action = 'creation'), array[(v_j - 5)::text, (v_j - 12)::text],
                       'C1 : journal « creation », la date du prix (J-5) et la date de la facture (J-12)');
  perform pg_temp.egal(pg_temp.nb_dep(p1), 0, 'C1 : la facture du prix accepté ne sonne plus');
  perform pg_temp.egal(pg_temp.nb_dep(p0), 0, 'C1 : la facture ACCEPTÉE du J-10 à 106,00 ne se met PAS à sonner (106 > 105, mais datée avant la date du prix, qui n''a pas reculé au J-12)');
end $$;
-- C2, sens 1 : une facture avec 2 lignes du même article à 100,00 et 102,00 ; « accepter le nouveau prix » sur la ligne à 100,00 → la ligne à 102,00 GARDE
-- l'alarme, avant ET après l'acceptation de la facture ; une AUTRE facture acceptée du même jour, à 102,00, sonne aussi.
do $$
declare e text := 'espace-a'; q text := 'achats-marqa@exemple.test'; v_j date := (select j from jour); f uuid; g uuid; v_new uuid;
begin
  f := pg_temp.attente(e, 'E', 'FA-C2A', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-C2A', 'Article accepté depuis une ligne', 10, 1000),
                                                                     pg_temp.ligne('REF-C2A', 'Article accepté depuis une ligne', 5, 510)));
  perform pg_temp.egal(pg_temp.nb_dep(f), 2, 'C2 départ : les deux lignes (100,00 et 102,00) dépassent le prix négocié (95,00)');
  v_new := public.accepter_prix_ligne(pg_temp.lig(f, 1), 100, q);
  perform pg_temp.egal(array[pg_temp.ref(e || '/REF-C2A') ->> 'genre', round((pg_temp.ref(e || '/REF-C2A') ->> 'prix_reference')::numeric, 2)::text, pg_temp.ref(e || '/REF-C2A') ->> 'date_reference'],
                       array['accepte', '100.00', (v_j - 3)::text], 'C2 : prix accepté 100,00, daté de la facture (J-3)');
  perform pg_temp.egal(pg_temp.dep(f, 1), null::jsonb, 'C2 : la ligne à 100,00 ne sonne plus');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(f, 2)), 'accepte|100.00|102.00|5.00|2.00|10.00|2.00', 'C2 : facture « à valider », la ligne à 102,00 GARDE l''alarme (102 > 100)');
  perform pg_temp.accepter(e, 'E', f);
  perform pg_temp.egal(pg_temp.dep(f, 1), null::jsonb, 'C2 : facture acceptée, la ligne à 100,00 ne sonne pas');
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(f, 2)), 'accepte|100.00|102.00|5.00|2.00|10.00|2.00',
                       'C2 : facture ACCEPTÉE du même jour que le prix accepté, la ligne à 102,00 GARDE l''alarme (100,00 est le prix le plus bas du jour : c''est sûr)');
  g := pg_temp.achat(e, 'E', 'FA-C2A-BIS', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-C2A', 'Article accepté depuis une ligne', 4, 408)));
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(g, 1)), 'accepte|100.00|102.00|4.00|2.00|8.00|2.00', 'C2 : une AUTRE facture acceptée du même jour, à 102,00, sonne aussi');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-C2A'), true, 'C2 : la même condition dans « Hausses de prix » : l''article est « à traiter » (moyenne du jour au-dessus de 100,00)');
  -- Une ligne acceptée du même jour MOINS chère que le prix accepté : ce n'est plus sûr → plus d'alarme le jour même (cas non couvert, écrit dans A-FAIRE).
  perform pg_temp.achat(e, 'E', 'FA-C2A-TER', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-C2A', 'Article accepté depuis une ligne', 1, 98)));
  perform pg_temp.egal(array[pg_temp.nb_dep(f), pg_temp.nb_dep(g)], array[0, 0], 'C2 : une ligne du même jour à 98,00 (moins chère que le prix accepté) → plus sûr, rien ne sonne le jour même');
end $$;
-- C2, sens 2 (le piège) : les mêmes 2 lignes, facture ACCEPTÉE, puis decider_hausse(acceptee), qui écrit la MOYENNE du jour (100,67) : la ligne à 102,00,
-- qui est DANS cette moyenne, ne doit PAS sonner. Le lendemain, la règle habituelle joue.
do $$
declare e text := 'espace-a'; v_j date := (select j from jour); f uuid; g uuid; d record;
begin
  f := pg_temp.achat(e, 'E', 'FA-C2B', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-C2B', 'Article accepté à la moyenne du jour', 10, 1000),
                                                                   pg_temp.ligne('REF-C2B', 'Article accepté à la moyenne du jour', 5, 510)));
  perform pg_temp.egal(pg_temp.nb_dep(f), 2, 'C2 départ : facture acceptée, les deux lignes dépassent le prix négocié (95,00)');
  perform pg_temp.decider(e || '/REF-C2B', 'acceptee');
  select * into d from public.decisions_hausses where id = pg_temp.dec(e || '/REF-C2B');
  perform pg_temp.egal(array[d.decision, round(d.prix_decision, 2)::text, d.date_vue::text], array['acceptee', '100.67', (v_j - 3)::text],
                       'C2 : decider_hausse écrit la MOYENNE du jour (10 × 100 + 5 × 102) ÷ 15 = 100,67, datée du jour de la facture');
  perform pg_temp.egal(pg_temp.nb_dep(f), 0, 'C2 : après decider_hausse, la ligne à 102,00 du même jour ne sonne PAS (elle est dans la moyenne acceptée : fausse alarme évitée)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-C2B'), false, 'C2 : et l''article n''est pas « à traiter »');
  g := pg_temp.achat(e, 'E', 'FA-C2B-BIS', v_j - 2, jsonb_build_array(pg_temp.ligne('REF-C2B', 'Article accepté à la moyenne du jour', 10, 1020)));
  perform pg_temp.egal(pg_temp.chiffres(pg_temp.dep(g, 1)), 'accepte|100.67|102.00|10.00|1.33|13.33|1.32', 'C2 : le lendemain, une facture à 102,00 sonne (règle habituelle)');
end $$;
-- C2, le piège au centime (relecture du 02/12/2026) : facture ACCEPTÉE avec 199 unités à 100,00 et 1 unité à 100,50 ; decider_hausse(acceptee) écrit la
-- moyenne 100,0025, qui s'arrondit à 100,00 = le prix le plus bas du jour. La ligne à 100,50 est DANS la moyenne : elle ne doit PAS sonner.
do $$
declare e text := 'espace-a'; v_j date := (select j from jour); f uuid; d record;
begin
  f := pg_temp.achat(e, 'E', 'FA-C2R', v_j - 3, jsonb_build_array(pg_temp.ligne('REF-C2R', 'Article à la moyenne presque ronde', 199, 19900),
                                                                   pg_temp.ligne('REF-C2R', 'Article à la moyenne presque ronde', 1, 100.50)));
  perform pg_temp.egal(pg_temp.nb_dep(f), 2, 'C2 départ : facture acceptée, les deux lignes (100,00 et 100,50) dépassent le prix négocié (95,00)');
  perform pg_temp.decider(e || '/REF-C2R', 'acceptee');
  select * into d from public.decisions_hausses where id = pg_temp.dec(e || '/REF-C2R');
  perform pg_temp.egal(array[round(d.prix_decision, 4)::text, round(d.prix_decision, 2)::text, d.date_vue::text], array['100.0025', '100.00', (v_j - 3)::text],
                       'C2 : decider_hausse écrit la moyenne (199 × 100,00 + 100,50) ÷ 200 = 100,0025, qui s''arrondit à 100,00 (le prix le plus bas du jour)');
  perform pg_temp.egal(pg_temp.nb_dep(f), 0, 'C2 : la ligne à 100,50 du même jour ne sonne PAS après decider_hausse (comparaison à 6 décimales, pas au centime)');
  perform pg_temp.egal(pg_temp.a_traiter(e || '/REF-C2R'), false, 'C2 : et l''article n''est pas « à traiter »');
end $$;
reset role;
