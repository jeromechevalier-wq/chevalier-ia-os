-- 80 : l'heure d'arrivée de chaque IBAN d'une facture (migration 080, « IBAN connu par l'historique »). Données INVENTÉES seulement.
--   - un 1er scan SANS IBAN puis un 2e scan AVEC un IBAN : la vue donne l'heure du 2e (celle du scan qui porte l'IBAN), pas celle de la facture ;
--   - deux IBAN sur la même facture : deux lignes (le code écarte la facture) ;
--   - chaque espace ne voit que ses scans ; lecture seule ; seul `porte` peut la lire.
\ir aides.inc
-- Les scans sont recopiés par le robot ; la vue est lue par la porte (seul rôle autorisé).
create temporary table t80 (f uuid) on commit preserve rows;
grant all on t80 to public;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_siren text := pg_temp.siren('8000001'); v_f uuid; v_f2 uuid;
begin
  insert into public.factures (fournisseur, numero, montant_ht, email_message_id, fichier_path, extraction)
  values ('Exemple Un', 'H-1', 100, '<h1@exemple.test>', 'h/1.pdf', jsonb_build_object('numero', 'H-1', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_f;
  insert into t80 values (v_f);
  perform pg_sleep(0.02);
  insert into public.factures (fournisseur, numero, montant_ht, email_message_id, fichier_path, extraction)
  values ('Exemple Un', 'H-1', 100, '<h2@exemple.test>', 'h/2.pdf',
          jsonb_build_object('numero', 'H-1', 'iban', 'FR76 3000 6000 0112 3456 7890 189', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_f2;
  perform pg_temp.egal(v_f2, v_f, 'le 2e scan rejoint la même facture');
end $$;
reset role;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := (select f from t80); v_cree timestamptz; v_iban_arrive timestamptz;
begin
  perform pg_temp.egal((select count(*)::int from public.v_factures_ibans_arrivee where facture_id = v_f), 1, 'le 1er scan (sans IBAN) ne fait aucune ligne : une seule ligne');
  select created_at into v_cree from public.factures where id = v_f;
  select premiere_arrivee_le into v_iban_arrive from public.v_factures_ibans_arrivee where facture_id = v_f and iban_normalise = 'FR7630006000011234567890189';
  if v_iban_arrive is null or v_iban_arrive <= v_cree then
    raise exception 'l''heure d''arrivée de l''IBAN doit être celle du 2e scan (après la création de la facture) : % / %', v_iban_arrive, v_cree;
  end if;
end $$;
reset role;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  -- Un 3e scan avec un AUTRE IBAN.
  insert into public.factures (fournisseur, numero, montant_ht, email_message_id, fichier_path, extraction)
  values ('Exemple Un', 'H-1', 100, '<h3@exemple.test>', 'h/3.pdf',
          jsonb_build_object('numero', 'H-1', 'iban', 'FR1420041010050500013M02606', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('8000001'))));
end $$;
reset role;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := (select f from t80);
begin
  perform pg_temp.egal((select count(*)::int from public.v_factures_ibans_arrivee where facture_id = v_f), 2, 'deux IBAN : deux lignes');
  perform pg_temp.egal((select nb_scans from public.v_factures_ibans_arrivee where facture_id = v_f and iban_normalise = 'FR7630006000011234567890189'), 1, 'un scan porte le 1er IBAN');
end $$;
-- Un autre espace ne voit rien.
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_factures_ibans_arrivee), 0, 'espace-b ne voit pas les scans de espace-a');
end $$;
reset role;
-- Droits : porte seulement, en lecture.
do $$
declare v_role text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_ibans_arrivee', 'SELECT'), true, '080 porte lit la vue');
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_factures_ibans_arrivee', 'INSERT') or has_table_privilege(v_role, 'public.v_factures_ibans_arrivee', 'UPDATE')
      or has_table_privilege(v_role, 'public.v_factures_ibans_arrivee', 'DELETE'), false, '080 aucune écriture pour ' || v_role);
  end loop;
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_factures_ibans_arrivee', 'SELECT'), false, '080 ' || v_role || ' ne lit pas la vue');
  end loop;
end $$;
