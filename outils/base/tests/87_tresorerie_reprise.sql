-- 87 : Trésorerie, PR 10 : la reprise du classeur (migration 087). Données INVENTÉES seulement (espaces espace-a et espace-c, personnes alice@exemple.test dans la liste et bob@exemple.test hors liste,
-- « Société A », montants ronds 100 €). Chaque message d'erreur commence par le numéro du critère (T-PR10.S1…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date) : le test passe quel que soit le jour où on le lance.
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
-- Un lot de lignes (jsonb) : le même format que le programme de lecture du classeur. Les clés sont des empreintes inventées.
create or replace function pg_temp.ligne(p_cle text, p_societe text, p_sens text, p_numero text, p_montant bigint, p_etat text default 'a_payer', p_avoir boolean default false,
                                         p_echeance date default null, p_regle date default null, p_moyen text default null) returns jsonb language sql as $$
  select jsonb_build_object('cle', p_cle, 'societe', p_societe, 'sens', p_sens, 'numero', p_numero, 'date_piece', null, 'montant', p_montant, 'avoir', p_avoir, 'echeance', p_echeance,
                            'moyen', p_moyen, 'etat', p_etat, 'regle_le', p_regle, 'source', '2026-01')
$$;
create or replace function pg_temp.lot(p_lignes jsonb, p_empreinte text default null) returns jsonb language plpgsql as $$
declare v_l jsonb; v_payer bigint := 0; v_recevoir bigint := 0; v_deleg bigint := 0; v_signe int;
begin
  for v_l in select value from jsonb_array_elements(p_lignes) loop
    if v_l ->> 'etat' <> 'paye' then
      v_signe := (case when v_l ->> 'sens' = 'client' then 1 else -1 end) * (case when (v_l ->> 'avoir')::boolean then -1 else 1 end);
      if v_l ->> 'etat' = 'delegation' then v_deleg := v_deleg + (v_l ->> 'montant')::bigint;
      elsif v_signe > 0 then v_recevoir := v_recevoir + (v_l ->> 'montant')::bigint;
      else v_payer := v_payer + (v_l ->> 'montant')::bigint; end if;
    end if;
  end loop;
  return jsonb_build_object('version', 1, 'cree_le', pg_temp.aujourdhui(), 'empreinte', coalesce(p_empreinte, repeat('ab', 32)),
    'totaux', jsonb_build_object('nb', jsonb_array_length(p_lignes), 'nb_payees', (select count(*) from jsonb_array_elements(p_lignes) x where x ->> 'etat' = 'paye'),
                                 'nb_non_payees', (select count(*) from jsonb_array_elements(p_lignes) x where x ->> 'etat' <> 'paye'), 'a_payer', v_payer, 'a_recevoir', v_recevoir, 'delegation', v_deleg),
    'lignes', p_lignes);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-c', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t87 (cle text primary key, valeur jsonb);
grant select, insert, update on t87 to public;

-- Le lot d'essai : sept lignes (dont une payée, une avoir, une délégation, un client, une sans numéro) de trois sociétés.
-- 100 € = 10000 centimes. Les clés sont des empreintes inventées de 32 signes.
insert into t87 values ('lot', pg_temp.lot(jsonb_build_array(
  pg_temp.ligne(repeat('a1', 16), 'Société A', 'fournisseur', 'FA-1', 10000, 'a_payer', false, pg_temp.aujourdhui() - 20, null, 'virement'),
  pg_temp.ligne(repeat('a2', 16), 'Société A', 'fournisseur', 'FA-2', 20000, 'paye', false, pg_temp.aujourdhui() - 40, pg_temp.aujourdhui() - 30, 'cheque'),
  pg_temp.ligne(repeat('a3', 16), 'Société A', 'fournisseur', 'AV-1', 5000, 'a_payer', true, null),
  pg_temp.ligne(repeat('b1', 16), 'Société B', 'client', 'FC-1', 100000, 'a_payer', false, pg_temp.aujourdhui() + 10),
  pg_temp.ligne(repeat('b2', 16), 'Société B', 'client', 'AC-1', 4000, 'a_payer', true, pg_temp.aujourdhui() + 10),
  pg_temp.ligne(repeat('c1', 16), 'Société C', 'fournisseur', 'FC-9', 30000, 'delegation', false, pg_temp.aujourdhui() + 5),
  pg_temp.ligne(repeat('c2', 16), 'Société C', 'fournisseur', null, 700, 'a_payer', false, null)
)));

-- ------------------------------------------------------------------ T-PR10.S1 : l'essai à blanc n'écrit RIEN (il marche même en lecture seule) et dit ce qui serait fait
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
begin read only;
do $$
declare v jsonb;
begin
  v := public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), true);
  perform pg_temp.egal((v ->> 'a_blanc')::boolean, true, 'T-PR10.S1 : le résultat dit « à blanc »');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 7, 'T-PR10.S1 : sept lignes seraient reprises');
  perform pg_temp.egal((v ->> 'societes_creees')::int, 3, 'T-PR10.S1 : trois sociétés seraient créées (une seule fois chacune)');
  perform pg_temp.egal((v ->> 'deja')::int, 0, 'T-PR10.S1 : aucune déjà reprise');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'a_payer')::bigint, (10000 + 700 + 4000)::bigint, 'T-PR10.S1 : à payer = facture 100 + 7 + avoir client 40');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'a_recevoir')::bigint, (100000 + 5000)::bigint, 'T-PR10.S1 : à recevoir = facture client 1000 + avoir fournisseur 50');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'delegation')::bigint, 30000::bigint, 'T-PR10.S1 : la délégation est à part');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'nb_payees')::int, 1, 'T-PR10.S1 : une ligne payée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 0, 'T-PR10.S1 : aucune ligne écrite');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T-PR10.S1 : aucune société écrite');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T-PR10.S1 : aucun historique écrit');
end $$;
rollback;
reset role;

-- ------------------------------------------------------------------ T-PR10.S2 : la reprise écrit les sociétés, les lignes, les échéances et l'historique
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; l record;
begin
  -- Une phrase qui ne porte pas le bon nombre de lignes (ici 6 au lieu de 7) : refus, et RIEN n'est resté d'écrit.
  perform pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false, 'REPRENDRE 6 LIGNES')$q$, 'confirmation_obligatoire');
  perform pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false)$q$, 'confirmation_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 0, 'T-PR10.S2 : une phrase fausse n''écrit aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T-PR10.S2 : une phrase fausse ne crée aucune société');
  v := public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false, 'REPRENDRE 7 LIGNES');
  insert into t87 values ('rep1', v);
  perform pg_temp.egal((v ->> 'nouvelles')::int, 7, 'T-PR10.S2 : sept lignes reprises');
  perform pg_temp.egal((v ->> 'lot'), repeat('ab', 6), 'T-PR10.S2 : le lot se nomme par les 12 premiers signes de son empreinte');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where origine = 'reprise'), 7, 'T-PR10.S2 : sept lignes d''origine « reprise »');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 3, 'T-PR10.S2 : trois sociétés');
  perform pg_temp.egal((select sens from public.tresorerie_societes where nom = 'Société B'), 'client', 'T-PR10.S2 : le sens de la société vient du lot');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances), 7, 'T-PR10.S2 : une échéance par ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'reprise'), 7, 'T-PR10.S2 : une ligne d''historique « reprise » par ligne reprise');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'creer_societe'), 3, 'T-PR10.S2 : une ligne d''historique par société créée');
  select * into l from public.tresorerie_lignes where cle_reprise = repeat('a1', 16);
  perform pg_temp.egal(l.montant_ttc, 100.00::numeric, 'T-PR10.S2 : le montant est repassé en euros');
  perform pg_temp.egal(l.numero, 'FA-1', 'T-PR10.S2 : le numéro');
  perform pg_temp.egal((select e.date_saisie from public.tresorerie_echeances e where e.ligne_id = l.id), pg_temp.aujourdhui() - 20, 'T-PR10.S2 : la date du classeur est une date SAISIE (jamais une date lue)');
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e where e.ligne_id = l.id), null::date, 'T-PR10.S2 : aucune date lue inventée');
  perform pg_temp.egal((select e.moyen from public.tresorerie_echeances e where e.ligne_id = l.id), 'virement', 'T-PR10.S2 : le moyen');
  perform pg_temp.egal((select e.regle_le from public.tresorerie_echeances e where e.ligne_id = l.id), null::date, 'T-PR10.S2 : non payée');
  -- La ligne payée : date de paiement du classeur, « case cochée » À CETTE DATE (jamais à l'instant de la reprise).
  select * into l from public.tresorerie_lignes where cle_reprise = repeat('a2', 16);
  perform pg_temp.egal((select e.regle_le from public.tresorerie_echeances e where e.ligne_id = l.id), pg_temp.aujourdhui() - 30, 'T-PR10.S2 : la date de paiement vient du classeur');
  perform pg_temp.egal((select (e.coche_le at time zone 'Europe/Paris')::date from public.tresorerie_echeances e where e.ligne_id = l.id), pg_temp.aujourdhui() - 30, 'T-PR10.S2 : la case est cochée à la date du paiement');
  perform pg_temp.egal((select e.coche_par from public.tresorerie_echeances e where e.ligne_id = l.id), 'alice@exemple.test', 'T-PR10.S2 : la personne qui a lancé la reprise est inscrite');
  perform pg_temp.egal((select e.moyen from public.tresorerie_echeances e where e.ligne_id = l.id), 'cheque', 'T-PR10.S2 : moyen de la ligne payée');
  -- Avoir, délégation, ligne sans numéro ni date.
  perform pg_temp.egal((select avoir from public.tresorerie_lignes where cle_reprise = repeat('a3', 16)), true, 'T-PR10.S2 : l''avoir');
  perform pg_temp.egal((select e.delegation from public.tresorerie_echeances e join public.tresorerie_lignes x on x.id = e.ligne_id where x.cle_reprise = repeat('c1', 16)), true, 'T-PR10.S2 : la délégation');
  perform pg_temp.egal((select numero from public.tresorerie_lignes where cle_reprise = repeat('c2', 16)), null::text, 'T-PR10.S2 : pas de numéro = « – » (rien d''inventé)');
  perform pg_temp.egal((select e.date_saisie from public.tresorerie_echeances e join public.tresorerie_lignes x on x.id = e.ligne_id where x.cle_reprise = repeat('c2', 16)), null::date, 'T-PR10.S2 : pas d''échéance = « Sans date »');
  -- L'historique dit qui, quand, par où, et de quel lot.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.action = 'reprise' and h.qui = 'alice@exemple.test' and h.par_ou = 'ecran' and h.apres ->> 'lot' = repeat('ab', 6)), 7, 'T-PR10.S2 : qui, par où, quel lot');
end $$;
-- Le solde calculé ne compte que les paiements cochés APRÈS le solde tapé : la ligne payée reprise (cochée dans le passé) n'y entre pas.
do $$
declare v jsonb;
begin
  v := public.tresorerie_saisir_solde(1000, pg_temp.aujourdhui());
  perform pg_temp.egal((select paye_depuis from public.tresorerie_v_prevision), 0::numeric, 'T-PR10.S2 : une ligne payée reprise ne bouge pas le solde calculé');
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), 1000::numeric, 'T-PR10.S2 : le solde calculé est le solde tapé');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S3 : on peut REJOUER sans doublon ; jamais d'écrasement ; les différences sont dites
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; v2 jsonb; lot2 jsonb; avant bigint;
begin
  select count(*) into avant from public.tresorerie_lignes;
  v := public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false, 'REPRENDRE 0 LIGNES');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 0, 'T-PR10.S3 : rien de nouveau');
  perform pg_temp.egal((v ->> 'deja')::int, 7, 'T-PR10.S3 : sept lignes déjà reprises');
  perform pg_temp.egal((v ->> 'societes_creees')::int, 0, 'T-PR10.S3 : aucune société de plus');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes), avant, 'T-PR10.S3 : aucune ligne de plus');
  perform pg_temp.egal(jsonb_array_length(v -> 'differences'), 0, 'T-PR10.S3 : aucune différence');
  -- Le classeur a changé (montant, échéance, état) ET une ligne est nouvelle : la reprise ajoute la nouvelle, note les trois différences, ne change rien d'existant.
  lot2 := pg_temp.lot(jsonb_build_array(
    pg_temp.ligne(repeat('a1', 16), 'Société A', 'fournisseur', 'FA-1', 12000, 'a_payer', false, pg_temp.aujourdhui() - 20, null, 'virement'),
    pg_temp.ligne(repeat('a3', 16), 'Société A', 'fournisseur', 'AV-1', 5000, 'a_payer', true, pg_temp.aujourdhui() + 3),
    pg_temp.ligne(repeat('b1', 16), 'Société B', 'client', 'FC-1', 100000, 'paye', false, pg_temp.aujourdhui() + 10, pg_temp.aujourdhui() - 1),
    pg_temp.ligne(repeat('d1', 16), 'Société D', 'fournisseur', 'FD-1', 6000, 'a_payer', false, null)), repeat('cd', 32));
  v2 := public.tresorerie_reprise_appliquer(lot2, false, 'REPRENDRE 1 LIGNES');
  perform pg_temp.egal((v2 ->> 'nouvelles')::int, 1, 'T-PR10.S3 : la nouvelle ligne est reprise');
  perform pg_temp.egal((v2 ->> 'deja')::int, 3, 'T-PR10.S3 : trois lignes déjà reprises');
  perform pg_temp.egal(jsonb_array_length(v2 -> 'differences'), 3, 'T-PR10.S3 : trois différences dites');
  perform pg_temp.egal((select champs -> 0 ->> 'champ' from jsonb_to_recordset(v2 -> 'differences') as d(cle text, champs jsonb) where cle = repeat('a1', 16)), 'montant', 'T-PR10.S3 : le montant diffère');
  perform pg_temp.egal((select champs -> 0 ->> 'champ' from jsonb_to_recordset(v2 -> 'differences') as d(cle text, champs jsonb) where cle = repeat('a3', 16)), 'echeance', 'T-PR10.S3 : l''échéance diffère');
  perform pg_temp.egal((select champs -> 0 ->> 'champ' from jsonb_to_recordset(v2 -> 'differences') as d(cle text, champs jsonb) where cle = repeat('b1', 16)), 'paiement', 'T-PR10.S3 : le paiement diffère');
  -- Lisible : la société, le numéro, ce qui est dans la base et ce qui est dans le fichier (jamais un simple nombre).
  perform pg_temp.egal((select d.societe || '|' || d.numero || '|' || (d.champs -> 0 ->> 'base') || '|' || (d.champs -> 0 ->> 'fichier') from jsonb_to_recordset(v2 -> 'differences') as d(cle text, societe text, numero text, champs jsonb) where d.cle = repeat('a1', 16)),
                       'Société A|FA-1|100.00|120.00', 'T-PR10.S3 : la différence dit société, numéro, valeur de la base et valeur du fichier');
  perform pg_temp.egal((select d.champs -> 0 ->> 'fichier' from jsonb_to_recordset(v2 -> 'differences') as d(cle text, champs jsonb) where d.cle = repeat('b1', 16)), 'payée', 'T-PR10.S3 : le paiement dit « payée » dans le fichier');
  perform pg_temp.egal((select montant_ttc from public.tresorerie_lignes where cle_reprise = repeat('a1', 16)), 100.00::numeric, 'T-PR10.S3 : le montant de la base n''est PAS écrasé');
  perform pg_temp.egal((select e.regle_le from public.tresorerie_echeances e join public.tresorerie_lignes x on x.id = e.ligne_id where x.cle_reprise = repeat('b1', 16)), null::date, 'T-PR10.S3 : l''état de la base n''est PAS écrasé');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes), avant + 1, 'T-PR10.S3 : une seule ligne de plus');
  insert into t87 values ('rep2', v2);
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S4 : une ligne déjà saisie à la main n'est jamais doublée ; une société existante est retrouvée ; une ligne n'est JAMAIS reprise dans le sens contraire de la fiche
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; vb jsonb; s uuid; n bigint; lot3 jsonb; lot4 jsonb;
begin
  s := (public.tresorerie_creer_societe('Société E', 'fournisseur') ->> 'id')::uuid;
  perform public.tresorerie_ajouter_ligne(s, 'FE-1', null, 150, false, pg_temp.aujourdhui() + 2, null, false);
  select count(*) into n from public.tresorerie_lignes;
  lot3 := pg_temp.lot(jsonb_build_array(
    pg_temp.ligne(repeat('e1', 16), 'société e', 'fournisseur', 'fe-1', 15000, 'a_payer'),                    -- la même facture, saisie à la main : présente
    pg_temp.ligne(repeat('e2', 16), 'Société E', 'client', 'FE-2', 2000, 'a_payer'),                           -- la fiche dit « fournisseur » : CONFLIT, jamais reprise à l'envers
    pg_temp.ligne(repeat('e3', 16), 'Société É', 'fournisseur', 'FE-3', 3000, 'a_payer'),                      -- même société (accent) et même sens : reprise
    pg_temp.ligne(repeat('e4', 16), 'Société E', 'fournisseur', 'fe-1', 15000, 'a_payer', true)), repeat('ef', 32));   -- un AVOIR de même numéro n'est pas la facture : reprise
  vb := public.tresorerie_reprise_appliquer(lot3, true);
  v := public.tresorerie_reprise_appliquer(lot3, false, 'REPRENDRE ' || (vb ->> 'nouvelles') || ' LIGNES');
  perform pg_temp.egal((v ->> 'nouvelles')::int, (vb ->> 'nouvelles')::int, 'T-PR10.S4 : l''aperçu à blanc annonce exactement ce que la reprise fait');
  perform pg_temp.egal((v ->> 'presentes')::int, 1, 'T-PR10.S4 : la facture déjà saisie à la main est reconnue (même numéro, majuscules ou non, même société sans l''accent ni la casse)');
  perform pg_temp.egal((v ->> 'conflits_sens')::int, 1, 'T-PR10.S4 : une ligne au sens contraire de la fiche est comptée en conflit');
  perform pg_temp.egal((v ->> 'societes_sens_different')::int, 1, 'T-PR10.S4 : et une société compte pour une');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 2, 'T-PR10.S4 : deux lignes sont reprises (la facture E3 et l''avoir E4), pas la ligne en conflit');
  perform pg_temp.egal((v ->> 'societes_creees')::int, 0, 'T-PR10.S4 : la société existante est retrouvée par son nom simplifié');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'a_payer')::bigint, 3000::bigint, 'T-PR10.S4 : le total n''compte que ce qui est écrit : E3 à payer 30 €');
  perform pg_temp.egal((v -> 'totaux_nouvelles' ->> 'a_recevoir')::bigint, 15000::bigint, 'T-PR10.S4 : l''avoir fournisseur E4 est à recevoir');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes), n + 2, 'T-PR10.S4 : deux lignes de plus, pas trois');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where cle_reprise = repeat('e2', 16)), 0, 'T-PR10.S4 : la ligne en conflit n''est PAS écrite (jamais à l''envers)');
  -- Le SIGNE de ce qui est écrit : la facture E3 est une dette (fournisseur, pas un avoir), l'avoir E4 un avoir ; la fiche garde son sens.
  perform pg_temp.egal((select x.avoir from public.tresorerie_lignes x where x.cle_reprise = repeat('e3', 16)), false, 'T-PR10.S4 : E3 n''est pas un avoir');
  perform pg_temp.egal((select x.avoir from public.tresorerie_lignes x where x.cle_reprise = repeat('e4', 16)), true, 'T-PR10.S4 : E4 est un avoir');
  perform pg_temp.egal((select so.sens from public.tresorerie_lignes x join public.tresorerie_societes so on so.id = x.societe_id where x.cle_reprise = repeat('e3', 16)), 'fournisseur', 'T-PR10.S4 : la ligne est rangée sous une société « fournisseur » (le sens du fichier)');
  perform pg_temp.egal((select sens from public.tresorerie_societes where id = s), 'fournisseur', 'T-PR10.S4 : la fiche de la société n''est pas changée');
  perform pg_temp.egal((select cle_reprise from public.tresorerie_lignes where numero = 'FE-1' and not avoir), null::text, 'T-PR10.S4 : la ligne saisie à la main ne reçoit pas de clé de reprise');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'details') d where d ->> 'genre' = 'conflit_sens' and d ->> 'societe' = 'Société E' and d ->> 'numero' = 'FE-2'), 1, 'T-PR10.S4 : le conflit est dit lisiblement (société, numéro)');
  -- Une société NOUVELLE classée dans les deux sens par le même fichier : la première ligne crée la société, la seconde est en conflit (à blanc comme pour de vrai).
  lot4 := pg_temp.lot(jsonb_build_array(
    pg_temp.ligne(repeat('f1', 16), 'Société F', 'fournisseur', 'F-1', 1000, 'a_payer'),
    pg_temp.ligne(repeat('f2', 16), 'Société F', 'client', 'F-2', 2000, 'a_payer')), repeat('f0', 32));
  vb := public.tresorerie_reprise_appliquer(lot4, true);
  perform pg_temp.egal((vb ->> 'nouvelles')::int, 1, 'T-PR10.S4 : une société dans deux sens : une seule ligne serait reprise');
  perform pg_temp.egal((vb ->> 'conflits_sens')::int, 1, 'T-PR10.S4 : l''autre est en conflit');
  perform pg_temp.egal((vb ->> 'societes_creees')::int, 1, 'T-PR10.S4 : la société n''est créée qu''une fois');
  v := public.tresorerie_reprise_appliquer(lot4, false, 'REPRENDRE 1 LIGNES');
  perform pg_temp.egal(v - 'lot' - 'a_blanc', vb - 'lot' - 'a_blanc', 'T-PR10.S4 : à blanc et pour de vrai donnent le même compte rendu');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where cle_reprise in (repeat('f1', 16), repeat('f2', 16))), 1, 'T-PR10.S4 : une seule des deux lignes est écrite');
  perform pg_temp.egal((select sens from public.tresorerie_societes where nom = 'Société F'), 'fournisseur', 'T-PR10.S4 : la société a le sens de la première ligne');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S5 : les refus (lot mal formé, totaux faux, personne ou voie non admise)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ok jsonb := (select valeur from t87 where cle = 'lot'); mauvais jsonb;
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', '[]'), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', (ok - 'empreinte')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes}', '[]')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{totaux,a_payer}', '1')::text), 'reprise_totaux');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,sens}', '"autre"')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,montant}', '1.5')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,cle}', '"xyz"')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,1,regle_le}', 'null')::text), 'reprise_invalide');   -- payée sans date
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,regle_le}', to_jsonb((pg_temp.aujourdhui())::text))::text), 'reprise_invalide');   -- non payée avec date de paiement
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,societe}', '" Société A"')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,moyen}', '"especes"')::text), 'reprise_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_reprise_appliquer(%L::jsonb, false)', jsonb_set(ok, '{lignes,0,echeance}', '"2026-02-30"')::text), null);   -- une date qui n'existe pas
end $$;
reset role;
-- Une personne hors de la liste, un autre espace sans liste, une autre voie, un autre rôle : refusés, rien d'écrit.
set role porte;
select pg_temp.devant('espace-a', 'bob@exemple.test');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false)$q$, 'acces_refuse');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), true)$q$, 'acces_refuse');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_annuler(repeat('ab', 6), 'essai')$q$, 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:routine');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false)$q$, 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false)$q$, 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'mcp');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_annuler(repeat('ab', 6), 'essai')$q$, 'acces_refuse');
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  -- Les autres rôles n'ont aucun droit sur les deux fonctions (même s'ils sont dans la liste).
  perform pg_temp.egal((select count(*)::int from information_schema.routine_privileges where routine_name in ('tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler')
                          and grantee not in ('porte') and grantee in ('PUBLIC', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture')), 0, 'T-PR10.S5 : aucun autre rôle n''a le droit d''exécuter la reprise');
  perform pg_temp.egal((select count(*)::int from information_schema.routine_privileges where routine_name in ('tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler') and grantee = 'porte'), 2, 'T-PR10.S5 : la porte peut');
end $$;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer($q$select public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), true)$q$, null);
reset role;

-- ------------------------------------------------------------------ T-PR10.S6 : l'espace est étanche (la même clé existe dans un autre espace sans conflit ; rien ne se mélange)
set role porte;
select pg_temp.devant('espace-c', 'alice@exemple.test');
do $$
declare v jsonb;
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 0, 'T-PR10.S6 : l''autre espace ne voit aucune ligne de la reprise');
  v := public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false, 'REPRENDRE 7 LIGNES');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 7, 'T-PR10.S6 : la même reprise se fait dans l''autre espace');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where cle_reprise = repeat('a1', 16)), 1, 'T-PR10.S6 : une seule ligne par clé dans l''espace');
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
-- Jamais écrite à la main, quel que soit le compte : la base refuse (erreur) ou ne touche aucune ligne (sécurité par ligne) ; dans les deux cas, aucune clé n'a changé.
do $$ begin
  begin update public.tresorerie_lignes set cle_reprise = repeat('9', 32); exception when others then null; end;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where cle_reprise = repeat('9', 32)), 0, 'T-PR10.S6 : la clé de reprise ne s''écrit pas à la main');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S7 : le retour : retire les lignes d'un lot que personne n'a touchées, garde les autres
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v jsonb; l uuid; e uuid;
begin
  -- Une personne marque payée une ligne reprise : elle est « touchée ».
  select x.id, y.id into l, e from public.tresorerie_lignes x join public.tresorerie_echeances y on y.ligne_id = x.id where x.cle_reprise = repeat('a1', 16);
  perform public.tresorerie_regler(e, pg_temp.aujourdhui(), 'virement');
  perform pg_temp.doit_echouer($q$select public.tresorerie_reprise_annuler(repeat('ab', 6), '   ')$q$, 'raison_obligatoire');
  perform pg_temp.doit_echouer($q$select public.tresorerie_reprise_annuler(repeat('ff', 6), 'essai')$q$, 'reprise_introuvable');
  perform pg_temp.doit_echouer($q$select public.tresorerie_reprise_annuler('pas un lot', 'essai')$q$, 'reprise_introuvable');
  v := public.tresorerie_reprise_annuler(repeat('ab', 6), 'Reprise faite avec le mauvais classeur');
  perform pg_temp.egal((v ->> 'retirees')::int, 6, 'T-PR10.S7 : six lignes retirées');
  perform pg_temp.egal((v ->> 'touchees')::int, 1, 'T-PR10.S7 : une ligne touchée par une personne est gardée');
  perform pg_temp.egal((v ->> 'deja_retirees')::int, 0, 'T-PR10.S7 : aucune déjà retirée');
  perform pg_temp.egal((select archive_le is null from public.tresorerie_lignes where id = l), true, 'T-PR10.S7 : la ligne touchée reste visible');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where origine = 'reprise' and archive_le is not null and commentaire_retrait = 'Reprise faite avec le mauvais classeur'), 6, 'T-PR10.S7 : la raison est écrite sur chaque ligne retirée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'retirer' and qui = 'alice@exemple.test' and avant ->> 'archive' = 'false' and apres ->> 'archive' = 'true'), 6, 'T-PR10.S7 : le retrait est dans l''historique (avant et après)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where origine = 'reprise' and cle_reprise is not null), 11, 'T-PR10.S7 : rien n''est supprimé (les lignes des autres reprises restent aussi)');
  -- Un second passage : tout est déjà retiré ou touché.
  v := public.tresorerie_reprise_annuler(repeat('ab', 6), 'Encore');
  perform pg_temp.egal((v ->> 'retirees')::int, 0, 'T-PR10.S7 : rien de plus à retirer');
  perform pg_temp.egal((v ->> 'deja_retirees')::int, 6, 'T-PR10.S7 : six déjà retirées');
  -- « Remettre la ligne » les rend, sans doublon : la clé est gardée.
  perform public.tresorerie_remettre_ligne((select id from public.tresorerie_lignes where cle_reprise = repeat('a3', 16)));
  perform pg_temp.egal((select archive_le is null from public.tresorerie_lignes where cle_reprise = repeat('a3', 16)), true, 'T-PR10.S7 : une ligne retirée se remet');
  -- Rejouer le lot après l'annulation ne recrée rien (les lignes retirées gardent leur clé : une personne les remet, la reprise ne les ressuscite pas).
  v := public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), false, 'REPRENDRE 0 LIGNES');
  perform pg_temp.egal((v ->> 'nouvelles')::int, 0, 'T-PR10.S7 : rejouer après le retour ne recrée rien');
  perform pg_temp.egal((v ->> 'deja')::int, 2, 'T-PR10.S7 : deux lignes en place (celle qu''une personne a touchée, celle qu''elle a remise)');
  perform pg_temp.egal((v ->> 'retirees_annulation')::int, 5, 'T-PR10.S7 : cinq lignes dites « retirées par une annulation », pas « déjà reprises »');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'details') d where d ->> 'genre' = 'retiree_annulation' and d ->> 'societe' is not null), 5, 'T-PR10.S7 : et listées lisiblement');
  perform pg_temp.egal((public.tresorerie_reprise_annuler(repeat('ab', 6), 'Encore') ->> 'retirees')::int, 0, 'T-PR10.S7 : le retour ne retire rien de plus');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S8 : les écritures directes sont refusées ; la contrainte de la clé ; les listes fermées
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname = 'tresorerie_lignes_cle_reprise_valide' and conrelid = 'public.tresorerie_lignes'::regclass), 1, 'T-PR10.S8 : la contrainte de la clé existe');
  perform pg_temp.egal((select count(*)::int from pg_indexes where indexname = 'tresorerie_lignes_cle_reprise_unique'), 1, 'T-PR10.S8 : l''index unique existe');
  perform pg_temp.egal((select pg_get_constraintdef(c.oid) like '%reprise%' from pg_constraint c where c.conname = 'tresorerie_historique_action_liste' limit 1), true, 'T-PR10.S8 : « reprise » est dans la liste des actions de l''historique');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer($q$update public.tresorerie_lignes set cle_reprise = repeat('7', 32) where cle_reprise = repeat('a1', 16)$q$, 'tresorerie_par_fonction');
select pg_temp.doit_echouer($q$insert into public.tresorerie_historique (action, qui, quand) values ('reprise', 'alice@exemple.test', now())$q$, 'tresorerie_par_fonction');
reset role;
-- La clé est réservée à l'origine « reprise » (propriétaire de la base, pour passer le cadenas : la contrainte parle seule).
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  begin update public.tresorerie_lignes set origine = 'saisie' where cle_reprise = repeat('a1', 16); exception when others then null; end;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select origine from public.tresorerie_lignes where cle_reprise = repeat('a1', 16)), 'reprise', 'T-PR10.S8 : une ligne qui porte une clé de reprise reste d''origine « reprise »');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR10.S9 : le retour arrière retire les deux fonctions et ne perd aucune donnée ; la migration se rejoue
select pg_temp.entrer('espace-a', 'migration');
create temp table t87_gardees (lignes bigint, cles bigint, histo bigint);
grant select, insert on t87_gardees to public;
insert into t87_gardees select (select count(*) from public.tresorerie_lignes), (select count(*) from public.tresorerie_lignes where cle_reprise is not null), (select count(*) from public.tresorerie_historique);
\ir ../scripts/087-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_proc where proname in ('tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler') and pronamespace = 'public'::regnamespace), 0, 'T-PR10.S9 : les deux fonctions de la reprise sont retirées');
  -- Le retour arrière GARDE le nom sans accents : la 101 et les trois index du répertoire cœur (120) s'en servent.
  perform pg_temp.egal((select count(*)::int from pg_proc where proname = 'tresorerie_reprise_nom' and pronamespace = 'public'::regnamespace), 1, 'T-PR10.S9 : tresorerie_reprise_nom est gardée');
  perform pg_temp.egal((select count(*)::int from pg_class where relname in ('crmsql_organisations_nom_idx', 'crmsql_personnes_nom_idx', 'crmsql_etiquettes_nom_un') and relnamespace = 'public'::regnamespace), 3, 'T-PR10.S9 : les trois index du répertoire existent toujours');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes), (select lignes from t87_gardees), 'T-PR10.S9 : aucune ligne perdue');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes where cle_reprise is not null), (select cles from t87_gardees), 'T-PR10.S9 : aucune clé perdue');
  perform pg_temp.egal((select count(*) from public.tresorerie_historique), (select histo from t87_gardees), 'T-PR10.S9 : aucun historique perdu');
end $$;
\ir ../migrations/087_tresorerie_reprise.sql
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_proc where proname in ('tresorerie_reprise_appliquer', 'tresorerie_reprise_annuler', 'tresorerie_reprise_nom') and pronamespace = 'public'::regnamespace), 3, 'T-PR10.S9 : la migration se rejoue');
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes where cle_reprise is not null), (select cles from t87_gardees), 'T-PR10.S9 : le rejeu ne touche aucune donnée');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((public.tresorerie_reprise_appliquer((select valeur from t87 where cle = 'lot'), true) ->> 'deja')::int, 2, 'T-PR10.S9 : après le rejeu, la reprise connaît toujours ses clés');
end $$;
reset role;
