-- 092-volume.sql : la MESURE DE VOLUME des trois vues du registre des erreurs connues (critère RBS12 de la PR R-B1). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/092-volume.sql
-- Il génère, dans UNE transaction annulée à la fin (rien ne reste), le MÊME jeu de données que 091-volume.sql (20 000 factures, 200 000 lignes lues, environ 7 700 corrections), puis 40 erreurs connues,
-- leurs correctifs datés (et 10 réapparitions avec un second correctif), 2 000 rattachements dont 300 sur UNE seule erreur, et chronomètre cinq requêtes SOUS LE RÔLE `porte` (sécurité par ligne active,
-- comme le vrai service ; en superutilisateur la sécurité par ligne est contournée et les temps sont faux) :
--   (1) tout l'état : select * from v_erreurs_connues_etat ;  (2) les cas de l'erreur à 300 rattachements ;  (3) la lecture d'UN écart dans v_ecarts_lecture (ce que lit la garde d'un rattachement) ;
--   (4) le comptage d'alerte (statut = reapparue) ;  (5) l'ajout d'UN rattachement en entier (garde, ajout, constat de la réapparition) puis le constat seul.
-- Bon si chacune < 2 000 ms ; (3) et (5) < 500 ms. Sinon : NE PAS coder d'index ni de compteur : écrire le chiffre dans la PR et proposer à Jérôme. Le plan de (3) est écrit à la fin (le filtre doit être poussé
-- jusqu'à l'écart dans les deux branches de l'union). Le temps dépend du nombre de CORRECTIONS (4 chez le premier client le 14/12), pas du nombre de factures.
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », toute base qui contient déjà des factures, tout compte qui n'est pas superutilisateur (pour couper les
-- déclencheurs le temps de la génération, `session_replication_role = replica`) ; les migrations 091 et 092 doivent être installées. Il n'écrit rien de durable.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.ecarts_lecture') is null then raise exception 'La migration 091 n''est pas installée dans cette base.'; end if;
  if to_regclass('public.erreurs_connues') is null then raise exception 'La migration 092 n''est pas installée dans cette base.'; end if;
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


-- 40 erreurs (la première vise un champ de ligne et recevra 300 rattachements), un premier correctif daté chacune, 10 réapparitions (cycle 2) avec un second correctif daté du cycle 2.
-- Les déclencheurs sont coupés (replica) : le numéro et le cycle sont donnés ici, comme la base les poserait.
insert into public.erreurs_connues (numero, libelle, type_lecture, champ, espace_id)
  select g, 'Erreur d''essai ' || g, 'facture_achat', (array['ligne_montant_ht', 'montant_ht', 'montant_tva', 'montant_ttc', 'numero', 'date_facture', 'siren', 'ligne_designation'])[1 + (g - 1) % 8], 'espace-volume'
    from generate_series(1, 40) g;
insert into public.erreurs_connues_journal (erreur_id, geste, cycle, correctif_type, description, mis_en_ligne_le, espace_id)
  select e.id, 'correctif_note', 1, 'code', 'Correctif d''essai', current_date - (e.numero % 60), 'espace-volume' from public.erreurs_connues e order by e.numero;
insert into public.erreurs_connues_journal (erreur_id, geste, cycle, espace_id)
  select e.id, 'reapparue', 2, 'espace-volume' from public.erreurs_connues e where e.numero % 4 = 0 order by e.numero;
insert into public.erreurs_connues_journal (erreur_id, geste, cycle, correctif_type, description, mis_en_ligne_le, espace_id)
  select e.id, 'correctif_note', 2, 'regle_livre', 'Second correctif d''essai', current_date - greatest(0, (e.numero % 60) - 5), 'espace-volume' from public.erreurs_connues e where e.numero % 4 = 0 order by e.numero;
-- 2 000 rattachements : A = 300 corrections de ligne sur l'erreur numéro 1 ; B = toutes les corrections d'en-tête, réparties sur les erreurs du même champ ; C = les corrections de ligne suivantes, sur les autres erreurs de ligne.
insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire, espace_id)
  select e.id, 'factures_corrections', c.id, 'main', false, 'espace-volume'
    from (select id, row_number() over (order by id) as rn from public.factures_corrections where genre = 'correction' and champ = 'ligne_montant_ht') c, public.erreurs_connues e
   where c.rn <= 300 and e.numero = 1;
insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire, espace_id)
  select e.id, 'factures_corrections', c.id, 'main', false, 'espace-volume'
    from (select id, champ, row_number() over (partition by champ order by id) as rn from public.factures_corrections where genre = 'correction' and champ <> 'ligne_montant_ht') c
    join (select id, champ, row_number() over (partition by champ order by numero) as k, count(*) over (partition by champ) as kk from public.erreurs_connues) e on e.champ = c.champ and e.k = 1 + (c.rn % e.kk);
insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire, espace_id)
  select e.id, 'factures_corrections', c.id, 'main', false, 'espace-volume'
    from (select id, row_number() over (order by id) as rn from public.factures_corrections where genre = 'correction' and champ = 'ligne_montant_ht') c
    join (select id, row_number() over (order by numero) as k, count(*) over () as kk from public.erreurs_connues where champ = 'ligne_montant_ht' and numero <> 1) e on e.k = 1 + (c.rn % e.kk)
   where c.rn > 300 and c.rn <= 300 + (2000 - 300 - (select count(*) from public.factures_corrections where genre = 'correction' and champ <> 'ligne_montant_ht'));
analyze public.erreurs_connues, public.erreurs_connues_journal, public.erreurs_connues_ecarts, public.factures_corrections;

select 'données' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes, (select count(*) from public.factures_corrections) as corrections,
       (select count(*) from public.v_ecarts_lecture) as ecarts_dans_la_vue, (select count(*) from public.erreurs_connues) as erreurs, (select count(*) from public.erreurs_connues_journal) as gestes,
       (select count(*) from public.erreurs_connues_ecarts) as rattachements, (select max(n) from (select count(*) as n from public.erreurs_connues_ecarts group by erreur_id) q) as rattachements_de_la_plus_chargee;

create temp table mesures_volume (requete text, duree_ms numeric, lignes integer);
create temp table plans_volume (requete text, ligne text);
grant insert, select on mesures_volume, plans_volume to porte;
-- La cible de (3) et (5) : une correction de ligne PAS ENCORE rattachée, et l'erreur numéro 1 (champ de ligne, tous fournisseurs).
create temp table cible_volume as
  select c.id as ecart_id, (select e.id from public.erreurs_connues e where e.numero = 1) as erreur_id
    from public.factures_corrections c
   where c.genre = 'correction' and c.champ = 'ligne_montant_ht' and not exists (select 1 from public.erreurs_connues_ecarts r where r.ecart_id = c.id) limit 1;
create temp table cible_300 as select (select e.id from public.erreurs_connues e where e.numero = 1) as erreur_id;
grant select on cible_volume, cible_300 to porte;
set local session_replication_role = origin;
set local role porte;
do $$
declare t0 timestamptz; n bigint; r record; v_e uuid := (select erreur_id from cible_300); v_x uuid := (select ecart_id from cible_volume); v_cible uuid := (select erreur_id from cible_volume); q text;
begin
  t0 := clock_timestamp();
  select sum(nb_cas + nb_cas_apres_correctif + nb_recidives + cycle_courant) into n from public.v_erreurs_connues_etat;
  insert into mesures_volume values ('(1) tout l''état (40 erreurs)', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) + sum(est_retour::int) into n from public.v_erreurs_connues_cas where erreur_id = v_e;
  insert into mesures_volume values ('(2) les cas de l''erreur à 300 rattachements', extract(milliseconds from clock_timestamp() - t0), n);
  t0 := clock_timestamp();
  select count(*) into n from public.v_ecarts_lecture v where v.source_ecart = 'factures_corrections' and v.ecart_id = v_x;
  insert into mesures_volume values ('(3) la lecture d''UN écart (ce que lit la garde)', extract(milliseconds from clock_timestamp() - t0), n);
  q := format('select count(*) from public.v_ecarts_lecture v where v.source_ecart = ''factures_corrections'' and v.ecart_id = %L', v_x);
  for r in execute 'explain (analyze, costs off, timing off, summary off) ' || q loop insert into plans_volume values ('(3) plan', r."QUERY PLAN"); end loop;
  t0 := clock_timestamp();
  select count(*) into n from public.v_erreurs_connues_etat where statut = 'reapparue';
  insert into mesures_volume values ('(4) le comptage d''alerte (statut = reapparue)', extract(milliseconds from clock_timestamp() - t0), n);
  perform set_config('app.utilisateur', 'alice@exemple.test', true);
  perform set_config('app.par_ou', 'ecran', true);
  t0 := clock_timestamp();
  insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (v_cible, 'factures_corrections', v_x, 'main');
  insert into mesures_volume values ('(5) un rattachement en entier (garde, ajout, constat)', extract(milliseconds from clock_timestamp() - t0), 1);
  t0 := clock_timestamp();
  select (public.erreurs_constater_reapparition(v_e))::int into n;
  insert into mesures_volume values ('(5) le constat seul (erreur à 300 rattachements)', extract(milliseconds from clock_timestamp() - t0), n);
end $$;
reset role;
select requete, round(duree_ms, 1) as duree_ms, lignes, case when duree_ms < 2000 then 'ok (< 2 s)' else 'TROP LENT (>= 2 s) : voir l''en-tête' end as verdict from mesures_volume order by requete;
select ligne as plan_de_la_lecture_d_un_ecart from plans_volume order by ctid;
rollback;
