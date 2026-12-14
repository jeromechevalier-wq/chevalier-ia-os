-- 091-volume.sql : la MESURE DE VOLUME de la vue v_ecarts_lecture (critère RA18 de la PR R-A). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/091-volume.sql
-- Il génère, dans UNE transaction annulée à la fin (rollback : rien ne reste), 20 000 factures, un scan de lecture chacune, 10 lignes lues chacune (200 000 lignes) et des corrections (environ
-- 6 % des factures, 3 % des lignes), puis chronomètre les trois requêtes du service sur 3 mois : le taux par champ, le taux par fournisseur et champ, la liste de 200.
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », et toute base qui contient déjà des factures ; il faut être superutilisateur (pour couper les
-- déclencheurs le temps de la génération, `session_replication_role = replica`) ; la migration 091 doit être installée. Il n'écrit rien de durable.
-- Les mesures se font SOUS LE RÔLE `porte` (celui du vrai service, sécurité par ligne active) : en superutilisateur la sécurité par ligne est contournée, l'index (espace_id, …) ne sert plus et les temps
-- sont faux (environ 4,8 s au lieu de 0,1 s sur les mêmes données). Lecture du résultat : « duree_ms » ; bon si moins de 2000 ms. Sinon : écrire le chiffre dans la PR (d'abord un index, annoncé à Jérôme).
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.ecarts_lecture') is null then raise exception 'La migration 091 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true);
set local session_replication_role = replica;

-- 5 fournisseurs inventés, 20 000 factures réparties entre eux, un scan de lecture chacune (réparti sur les 3 derniers mois), 10 lignes chacune.
insert into public.fournisseurs (id, siren, nom, espace_id)
  select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, (array['910000009', '910000017', '910000025', '910000033', '910000041'])[g], 'Fournisseur ' || g, 'espace-volume' from generate_series(1, 5) g;
insert into public.factures_identite (id, fournisseur_id, fournisseur_siren, numero_normalise, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('00000000-0000-4000-8000-' || lpad((1 + g % 5)::text, 12, '0'))::uuid, (array['910000009', '910000017', '910000025', '910000033', '910000041'])[1 + g % 5], 'N' || g, 'espace-volume'
    from generate_series(1, 20000) g;
insert into public.factures_scans (id, facture_id, extraction, source_nom, source_ref, fournisseur_siren, numero_normalise, espace_id, cree_le)
  select ('20000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, jsonb_build_object('lecture', 'ia', 'regle_fournisseur', 'r' || (g % 5)),
         'lecture:courrier', 'volume-' || g, (array['910000009', '910000017', '910000025', '910000033', '910000041'])[1 + g % 5], 'N' || g, 'espace-volume', now() - ((g % 80) || ' days')::interval
    from generate_series(1, 20000) g;
insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id, cree_le)
  select ('10000000-0000-4000-8000-' || lpad(f::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad(f::text, 12, '0'))::uuid, p, 'Article ' || f || '-' || p, 1, 10, 10, 'lecture:courrier', 'volume-' || f || '-' || p, 'espace-volume', now() - ((f % 80) || ' days')::interval
    from generate_series(1, 20000) f, generate_series(1, 10) p;
-- Des corrections d'en-tête (6 % des factures) et de ligne (3 % des lignes), toutes en vigueur, « correction » avec valeur lue gardée (M16).
insert into public.factures_corrections (facture_id, champ, valeur, valeur_lue, genre, motif_type, regle_m16, cree_par, par_ou, espace_id, cree_le)
  select ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, (array['montant_ht', 'montant_tva', 'montant_ttc', 'numero', 'date_facture'])[1 + g % 5], '120.00', '100.00', 'correction', 'non_precise', true, 'alice@exemple.test', 'ecran', 'espace-volume', now() - ((g % 80) || ' days')::interval + interval '1 hour'
    from generate_series(1, 20000) g where g % 17 = 0;
insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, valeur_lue, genre, motif_type, regle_m16, cree_par, par_ou, espace_id, cree_le)
  select l.facture_id, l.id, (array['ligne_designation', 'ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht'])[1 + (l.position % 4)], '12', '10', 'correction', 'non_precise', true, 'alice@exemple.test', 'ecran', 'espace-volume', l.cree_le + interval '1 hour'
    from public.lignes_facture_lues l where l.position % 7 = 0 and (extract(day from l.cree_le)::int % 3) = 0;
analyze public.factures_identite, public.factures_scans, public.lignes_facture_lues, public.factures_corrections, public.fournisseurs;

select 'données' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes, (select count(*) from public.factures_corrections) as corrections,
       (select count(*) from public.v_ecarts_lecture) as ecarts_dans_la_vue;

-- Les trois requêtes du service (mêmes textes que functions/src/base/ecarts-lecture-declarations.js et ecarts-lecture.js), chronométrées une à une.
create temp table mesures_volume (requete text, duree_ms numeric, lignes integer);
grant insert, select on mesures_volume to porte;
set local session_replication_role = origin;
set local role porte;
do $$
declare t0 timestamptz; n integer; du timestamptz := now() - interval '3 months'; au timestamptz := now() + interval '1 day';
begin
  t0 := clock_timestamp();
  select count(*) into n from (select v.champ, count(*)::integer as nb_ecarts from public.v_ecarts_lecture v
     where v.type_lecture = 'facture_achat' and v.compte_dans_taux and v.lu_le >= du and v.lu_le < au group by v.champ) q;
  insert into mesures_volume values ('taux par champ : numérateur', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from (select count(distinct s.facture_id)::integer as nb_lus from public.factures_scans s
     where s.facture_id is not null and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
       and s.cree_le >= du and s.cree_le < au and not exists (select 1 from public.v_factures_test t where t.facture_id = s.facture_id)) q;
  insert into mesures_volume values ('taux par champ : factures lues', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from (select count(*)::integer as nb_lus from public.lignes_facture_lues l
     where l.archive_le is null and l.cree_le >= du and l.cree_le < au and not exists (select 1 from public.v_factures_test t where t.facture_id = l.facture_id)) q;
  insert into mesures_volume values ('taux par champ : lignes lues', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from (select v.entite_id, v.champ, count(*)::integer as nb_ecarts from public.v_ecarts_lecture v
     where v.type_lecture = 'facture_achat' and v.compte_dans_taux and v.lu_le >= du and v.lu_le < au group by v.entite_id, v.champ) q;
  insert into mesures_volume values ('taux par fournisseur et champ : numérateur', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from (select coalesce(i.fournisseur_id, (select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren limit 1))::text as entite_id, count(distinct s.facture_id)::integer as nb_lus
      from public.factures_scans s join public.factures_identite i on i.id = s.facture_id
     where s.facture_id is not null and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
       and s.cree_le >= du and s.cree_le < au and not exists (select 1 from public.v_factures_test t where t.facture_id = s.facture_id) group by 1) q;
  insert into mesures_volume values ('taux par fournisseur et champ : factures lues', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from (select v.* from public.v_ecarts_lecture v
     where v.type_lecture = 'facture_achat' and coalesce(v.lu_le, v.corrige_le) >= du and coalesce(v.lu_le, v.corrige_le) < au
       and (v.cause = 'ia_trompee') order by coalesce(v.lu_le, v.corrige_le) desc, v.ecart_id limit 200) q;
  insert into mesures_volume values ('liste de 200', extract(milliseconds from clock_timestamp() - t0), n);
end $$;
reset role;
select requete, round(duree_ms) as duree_ms, lignes, case when duree_ms < 2000 then 'ok (< 2 s)' else 'TROP LENT (>= 2 s) : voir l''en-tête' end as verdict from mesures_volume;
rollback;
