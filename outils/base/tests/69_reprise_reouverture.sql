-- 69 : REPRISE APRÈS RÉOUVERTURE (migration 068, v_reprise_reouverture). Données INVENTÉES.
--   R1 facture jamais rouverte : aucune ligne ; R2 rouverte après acceptation : agence et chantier d'avant, la base reste à vide ;
--   R3 deux réouvertures : la dernière compte ; R4 refusée puis rouverte : ni agence ni chantier ; R5 espaces et droits ; R6 retour arrière et rejeu.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
select set_config('app.par_ou', 'ecran', false);

do $$
declare p record; v_ch2 uuid; r record; v_qui text := 'alice-marqr@exemple.test';
begin
  perform pg_temp.entrer('espace-r68', v_qui);
  select * into p from pg_temp.peupler('espace-r68', 'MARQR', '6806801');
  v_ch2 := public.creer_chantier('Chantier deux', null, 'Client R', 'Adresse R', 1000, 'en_cours', null, null, v_qui);

  -- État de départ : on repart d'une facture « à valider ».
  if (select statut from public.factures where id = p.facture_id) <> 'a_valider' then
    perform public.rouvrir_facture(p.facture_id, 'départ du test', v_qui);
  end if;
  perform public.decider_facture(p.facture_id, 'accepter', p.agence_id, p.chantier_id, null, null, v_qui, null);
  perform public.rouvrir_facture(p.facture_id, 'première réouverture', v_qui);
  select * into r from public.v_reprise_reouverture where facture_id = p.facture_id;
  perform pg_temp.egal(r.chantier_id, p.chantier_id, 'R2 chantier d''avant');
  perform pg_temp.egal(r.etablissement_id, p.agence_id, 'R2 agence d''avant');
  perform pg_temp.egal((select chantier_id from public.factures where id = p.facture_id), null::uuid, 'R2 la base reste à vide');

  perform public.decider_facture(p.facture_id, 'accepter', p.agence_id, v_ch2, null, null, v_qui, null);
  perform public.rouvrir_facture(p.facture_id, 'seconde réouverture', v_qui);
  perform pg_temp.egal((select count(*) from public.v_reprise_reouverture where facture_id = p.facture_id), 1::bigint, 'R3 une seule ligne');
  perform pg_temp.egal((select chantier_id from public.v_reprise_reouverture where facture_id = p.facture_id), v_ch2, 'R3 la dernière compte');

  perform public.decider_facture(p.facture_id, 'refuser', null, null, 'refus du test', null, v_qui, null);
  perform public.rouvrir_facture(p.facture_id, 'après refus', v_qui);
  select * into r from public.v_reprise_reouverture where facture_id = p.facture_id;
  perform pg_temp.egal(r.chantier_id, null::uuid, 'R4 refusée : pas de chantier');
  perform pg_temp.egal(r.etablissement_id, null::uuid, 'R4 refusée : pas d''agence');

  perform pg_temp.egal((select count(*) from public.v_reprise_reouverture where facture_id = gen_random_uuid()), 0::bigint, 'R1 jamais rouverte : rien');
  perform pg_temp.entrer('espace-r68-autre', v_qui);
  set role porte;
  perform pg_temp.egal((select count(*) from public.v_reprise_reouverture where facture_id = p.facture_id), 0::bigint, 'R5 un autre espace ne voit rien');
  perform pg_temp.entrer('espace-r68', v_qui);
  perform pg_temp.egal((select count(*) from public.v_reprise_reouverture where facture_id = p.facture_id), 1::bigint, 'R5 la porte lit son espace');
  reset role;
end $$;
select pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_reprise_reouverture', 'select') or has_table_privilege('indicateurs', 'public.v_reprise_reouverture', 'select'), false, 'R5 ni n8n ni le Pilotage');

\ir ../scripts/068-revenir.sql
\ir ../scripts/068-revenir.sql
\ir ../migrations/069_reprise_reouverture.sql
select pg_temp.egal(to_regclass('public.v_reprise_reouverture') is not null, true, 'R6 rejouée');
