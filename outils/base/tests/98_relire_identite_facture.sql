-- 98 : « Relire le nom et le SIRET » (migration 098, ex-077). La base n'accepte qu'une chose : remplir le SIREN qui manque, sur une facture « À valider » jamais corrigée.
-- Données INVENTÉES seulement. Exemples à 100 €.
\ir aides.inc
set lock_timeout = '20s';

-- Une facture reçue par le robot : sans SIREN (ou avec celui donné), nom éventuellement vide.
create or replace function pg_temp.recue(p_numero text, p_nom text, p_siren text default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values (p_nom, p_numero, date '2026-11-02', 100, 20, 120, 'f/' || gen_random_uuid() || '.pdf',
          jsonb_build_object('numero', p_numero, 'iban', null, 'fournisseur', jsonb_build_object('nom', p_nom, 'siren', p_siren, 'siret', null, 'adresse', '1 rue Inventée')))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- La copie que fait le serveur, avec un « fournisseur » complété et, pour les essais de refus, un montant ou un nom changé.
create or replace function pg_temp.relire(p_f uuid, p_fournisseur jsonb, p_nom text default null, p_ht numeric default null) returns void language plpgsql as $$
begin
  insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture,
                                     montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'relecture:identite', p_f || '/' || s.id, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path,
         coalesce(p_nom, nullif(btrim(s.fournisseur), ''), p_fournisseur ->> 'nom'), s.numero, s.date_facture, coalesce(p_ht, s.montant_ht), s.montant_tva, s.montant_ttc, s.type_document,
         s.extraction || jsonb_build_object('fournisseur', (s.extraction -> 'fournisseur') || p_fournisseur, 'relecture_identite', jsonb_build_object('scan', s.id)), s.extraction_erreur
    from public.factures_scans s where s.facture_id = p_f order by s.rang desc limit 1;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table t77 (nom text primary key, id uuid);
create temp table s77 as select pg_temp.siren('5521005') as siren, pg_temp.siren('7328293') as autre;
insert into t77 values ('ok', pg_temp.recue('R-1', 'Fournisseur Exemple')), ('sans_nom', pg_temp.recue('R-2', null)),
  ('deja', pg_temp.recue('R-3', 'Fournisseur Exemple', (select siren from s77))), ('corrigee', pg_temp.recue('R-4', 'Fournisseur Exemple')),
  ('refus', pg_temp.recue('R-5', 'Fournisseur Exemple')), ('doublon', pg_temp.recue('R-3', 'Fournisseur Exemple'));
update public.factures set montant_tva = 21 where id = (select id from t77 where nom = 'corrigee');   -- une correction à la main (ancien chemin)
grant select on t77, s77 to public;

-- 1. La porte (une personne) ne peut pas écrire ce scan elle-même.
set role porte;
select pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', (select id from t77 where nom = 'ok'), jsonb_build_object('siren', (select siren from s77))), null);
reset role;

set role robot_lecture;
select pg_temp.entrer('espace-a', 'robot:lecture');
do $$
declare v_ok uuid := (select id from t77 where nom = 'ok'); v_r uuid := (select id from t77 where nom = 'refus');
        v_s text := (select siren from s77); v_a text := (select autre from s77); v_bon jsonb;
begin
  v_bon := jsonb_build_object('siren', v_s, 'siret', v_s || '00013');
  perform pg_temp.egal(public.relecture_identite(), true, 'le repère lu par le serveur');
  -- Refus : montant changé, nom remplacé, clé fausse, SIRET d'une autre entreprise, adresse changée, pas de SIREN.
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L, null, 999)', v_r, v_bon), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L, %L)', v_r, v_bon, 'Un Autre Nom'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_r, v_bon || jsonb_build_object('nom', 'Un Autre Nom')), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_r, jsonb_build_object('siren', '123456789')), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_r, jsonb_build_object('siren', v_s, 'siret', v_a || '00013')), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_r, v_bon || jsonb_build_object('adresse', 'Ailleurs')), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_r, jsonb_build_object('siret', null)), 'relecture_refusee');
  -- Refus : la facture a déjà un SIREN ; elle a été corrigée à la main.
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', (select id from t77 where nom = 'deja'), jsonb_build_object('siren', v_a)), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', (select id from t77 where nom = 'corrigee'), v_bon), 'relecture_refusee');
  -- Accepté : le SIREN et le SIRET sont remplis ; la fiche prend la référence.
  perform pg_temp.relire(v_ok, v_bon);
  perform pg_temp.egal((select i.fournisseur_siren from public.factures_identite i where i.id = v_ok), v_s, 'la fiche a son SIREN');
  -- Une seconde fois : refusé (le SIREN est là).
  perform pg_temp.doit_echouer(format('select pg_temp.relire(%L, %L)', v_ok, v_bon), 'relecture_refusee');
  -- Accepté : le nom manquant est rempli avec le SIREN.
  perform pg_temp.relire((select id from t77 where nom = 'sans_nom'), v_bon || jsonb_build_object('nom', 'Fournisseur Exemple'));
  perform pg_temp.egal((select s.fournisseur from public.factures_scans s where s.facture_id = (select id from t77 where nom = 'sans_nom') order by s.rang desc limit 1), 'Fournisseur Exemple'::text, 'le nom manquant est rempli');
  -- Doublon possible (même SIREN et même numéro qu'une autre facture) : le scan s'ajoute, la fiche garde ses références (pas de fusion).
  perform pg_temp.relire((select id from t77 where nom = 'doublon'), v_bon);
  perform pg_temp.egal((select i.fournisseur_siren from public.factures_identite i where i.id = (select id from t77 where nom = 'doublon')), null::text, 'doublon : pas de fusion');
end $$;
reset role;
