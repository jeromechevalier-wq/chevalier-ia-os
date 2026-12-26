-- 222-volume.sql : la MESURE DE VITESSE de la somme « bons de livraison » par facture (critère 1.12). Même jeu que 157-volume.sql, plus 5 000 choix « Pas de BL ». À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/222-volume.sql
-- Tout se passe dans UNE transaction annulée à la fin (rollback : rien ne reste). Jeu inventé : 5 000 factures de 20 lignes, deux bons chacune (10 000 bons cités) ; 6 000 BL scannés et
-- lus (5 000 pour le premier bon, 1 000 que personne ne cite) ; 2 500 liens, plus 100 BL liés à une deuxième facture. Mesures SOUS LE RÔLE `porte` (sécurité par ligne active), meilleur
-- temps de 3 essais : v_bons_facture, v_bl_rapprochement et v_bl_facture en entier, puis pour UNE facture. Repère : 1 000 ms ; au-dessus, le dire dans la PR et PROPOSER une table rangée
-- (ce script mesure, il n'échoue pas). Garde-fous : base d'essai jetable et vide, superutilisateur ; 222 installée. Il n'écrit rien de durable.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.v_bl_factures_avancement') is null then raise exception 'La migration 222 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
create function pg_temp.i(p_type text, p_n int) returns uuid language sql immutable as $$ select (p_type || '0000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $$;

set local session_replication_role = replica;
insert into public.fournisseurs (id, siren, nom, espace_id) values (pg_temp.i('5', 1), '910000009', 'Fournisseur V', 'espace-volume');
insert into public.factures_identite (id, fournisseur_siren, numero_normalise, espace_id) select pg_temp.i('1', g), '910000009', 'N' || g, 'espace-volume' from generate_series(1, 5000) g;
insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, fournisseur_siren, numero_normalise, espace_id)
  select pg_temp.i('2', g), pg_temp.i('1', g), 'Fournisseur V', 'N' || g, current_date - (g % 300), 100, 20, 120,
         jsonb_build_object('lignes_lues', (select jsonb_agg(5) from generate_series(1, 20)), 'fournisseur', jsonb_build_object('siren', '910000009'),
                            'bons', jsonb_build_array(jsonb_build_object('numero', 'BL-' || (200000 + g), 'premiere_ligne', 1, 'derniere_ligne', 10), jsonb_build_object('numero', 'BL-' || (100000 + g), 'premiere_ligne', 11, 'derniere_ligne', 20))),
         'lecture:courrier', 'volume-' || g, '910000009', 'N' || g, 'espace-volume' from generate_series(1, 5000) g;
insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id)
  select pg_temp.i('1', g), pg_temp.i('2', g), p, 'Article ' || p, 1, 5, 5, 'lecture:courrier', 'volume-' || g || '-' || p, 'espace-volume' from generate_series(1, 5000) g, generate_series(1, 20) p;
insert into public.achats_bl_recus (id, source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le, espace_id)
  select pg_temp.i('3', g), 'courriel:courrier', pg_temp.i('6', g) || '/' || pg_temp.i('7', g), 'courrier', pg_temp.i('6', g), pg_temp.i('7', g), 'courrier/' || g, 'bl-' || g || '.pdf', 'application/pdf',
         now() - make_interval(mins => g), 'espace-volume' from generate_series(1, 6000) g;
insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, essai, modele, lecture_ref, espace_id)
  select pg_temp.i('3', g), 'ia', 'lecture', (case when g <= 5000 then 200000 + g else 900000 + g end)::text, 'Fournisseur V', '910000009', current_date - 400, 'lu', 1, 'exemple/modele', g || '/1', 'espace-volume'
    from generate_series(1, 6000) g;
insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste, cle_facture_vue, cle_bl_vue, espace_id, cree_par, par_ou)
  select pg_temp.i('1', g), 'BL-' || (200000 + g), pg_temp.i('3', g), 'valide', (200000 + g)::text, (200000 + g)::text, 'espace-volume', 'alice@exemple.test', 'ecran' from generate_series(1, 2500) g
  union all select pg_temp.i('1', 3000 + g), 'BL-' || (103000 + g), pg_temp.i('3', g), 'valide', (200000 + g)::text, (200000 + g)::text, 'espace-volume', 'alice@exemple.test', 'ecran' from generate_series(1, 100) g;
insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix, espace_id, cree_par, par_ou)
  select l.facture_id, 'ligne', l.id, 'pas_de_bl', 'espace-volume', 'alice@exemple.test', 'ecran' from public.lignes_facture_lues l where l.position = 1;
set local session_replication_role = origin;
analyze;

create temp table mesures_volume (requete text, duree_ms numeric, rangees bigint);
grant insert, select on mesures_volume to porte;
create function pg_temp.chrono(p_nom text, p_sql text) returns void language plpgsql as $f$
declare t0 timestamptz; m numeric := 1e9; d numeric; n bigint;
begin
  for i in 1..3 loop
    t0 := clock_timestamp();
    execute 'select count(*) + 0 * coalesce(sum(length(x::text)), 0) from (' || p_sql || ') x' into n;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    if d < m then m := d; end if;
  end loop;
  insert into mesures_volume values (p_nom, round(m, 1), n);
end $f$;
grant execute on function pg_temp.chrono(text, text) to porte;
set local role porte;
select pg_temp.chrono('v_bons_facture en entier (un choix par facture)', 'select * from public.v_bons_facture');
select pg_temp.chrono('v_bl_facture en entier (un choix par facture)', 'select * from public.v_bl_facture');
select pg_temp.chrono('v_bl_factures_avancement en entier', 'select * from public.v_bl_factures_avancement');
select pg_temp.chrono('v_bl_factures_avancement, une page de 1000', 'select * from public.v_bl_factures_avancement order by facture_id limit 1000');
select pg_temp.chrono('v_bl_factures_avancement, une facture', 'select * from public.v_bl_factures_avancement where facture_id = ''10000000-0000-4000-8000-000000000050''');
select pg_temp.chrono('v_bl_lignes, une facture', 'select * from public.v_bl_lignes where facture_id = ''10000000-0000-4000-8000-000000000050''');
reset role;
select * from mesures_volume;
rollback;
