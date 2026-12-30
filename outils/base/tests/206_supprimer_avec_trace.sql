-- 206 : SUPPRIMER UNE FACTURE OU UN BL, AVEC UNE TRACE. Données INVENTÉES seulement. Chaque message commence par SUP1 à SUP11.
-- 251 (décision du 29/12/2026) : une facture se rejette d'abord, puis se supprime ; elle revient rejetée. Les gestes et les attentes de ce fichier suivent (preuve de 251 : tests/251).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc

create or replace function pg_temp.statut_de(p text) returns text language sql as $$ select public.statut_de_facture(pg_temp.id(p))::text $$;
create or replace function pg_temp.rejeter(p_f uuid) returns void language sql as $$
  select public.rejeter_facture(p_f, 'erreur', 'Une phrase', null, public.statut_de_facture(p_f)::text, 'alice@exemple.test')
$$;
grant execute on function pg_temp.statut_de(text), pg_temp.rejeter(uuid) to public;
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');

do $$
declare r jsonb; v_f uuid; v_g uuid;
begin
  v_f := pg_temp.fa('F1', pg_temp.bons('101'));
  v_g := pg_temp.fa('F2', pg_temp.bons('102'));
  perform pg_temp.bl('b101', '101');
  perform pg_temp.lier('F1', '101', 'b101');
  -- SUP1 : la facture disparaît des vues, rien n'est effacé, la trace dit qui et pourquoi.
  perform pg_temp.rejeter(v_f);
  r := public.supprimer_facture(v_f, 'Essai', 'alice@exemple.test');
  perform pg_temp.egal(r ->> 'resultat', 'supprimee', 'SUP1 : supprimée');
  perform pg_temp.egal((select count(*)::int from public.factures where id = v_f), 0, 'SUP1 : hors de la vue factures');
  perform pg_temp.egal((select count(*)::int from public.factures_identite where id = v_f), 1, 'SUP1 : la fiche reste en base');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_f), 2, 'SUP1 : les lignes lues restent');
  perform pg_temp.egal((select supprime_par || '|' || raison || '|' || numero || '|' || rejet_pose::text from public.v_achats_supprimes where objet_id = v_f), 'alice@exemple.test|Essai|F1|false', 'SUP1 : la trace');
  perform pg_temp.egal(public.statut_de_facture(v_f)::text, 'refusee', 'SUP2 : rejetée, donc hors des totaux');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures where facture_id = v_f), 0, 'SUP2 : hors des chiffres');
  -- SUP3 : le BL qu'elle tenait redevient libre.
  perform pg_temp.egal(pg_temp.seul('b101'), 'recu_sans_cite:-', 'SUP3 : le BL redevient libre');
  -- SUP4 : ni deux fois, ni décidée, ni corrigée tant qu'elle est supprimée.
  perform pg_temp.doit_echouer(format('select public.supprimer_facture(%L, null, ''alice@exemple.test'')', v_f), 'deja_supprimee');
  perform pg_temp.doit_echouer(format('select public.annuler_rejet_facture(%L, ''Une phrase'', ''alice@exemple.test'')', v_f), 'facture_supprimee');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, ''numero'', ''F1-bis'', ''erreur_de_lecture'', ''alice@exemple.test'')', v_f), 'facture_supprimee');
  -- 251 : la fiche cachée ne garde plus sa clé : le même numéro renvoyé fait une facture neuve.
  perform pg_temp.egal((select numero_normalise is null from public.factures_identite where id = v_f), true, 'SUP4 : la fiche cachée ne garde pas la clé');

  -- SUP5 : remettre : elle revient rejetée (251) ; son rejet annulé, elle est à traiter comme avant et son lien avec le BL compte de nouveau.
  r := public.remettre_facture(v_f, 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'retour'), 'remise:rejetee', 'SUP5 : remise');
  perform pg_temp.egal(pg_temp.statut_de('F1'), 'refusee', 'SUP5 : elle revient rejetée');
  perform public.annuler_rejet_facture(v_f, 'Une phrase', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.statut_de('F1'), 'a_valider', 'SUP5 : à traiter comme avant');
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'lie:-:b101', 'SUP5 : le lien compte de nouveau');
  perform pg_temp.doit_echouer(format('select public.remettre_facture(%L, ''alice@exemple.test'')', v_f), 'pas_supprimee');

  -- SUP6 : une facture DÉJÀ rejetée reste rejetée quand on la remet.
  perform public.rejeter_facture(v_g, 'erreur', 'Une phrase', null, 'a_valider', 'alice@exemple.test');
  perform public.supprimer_facture(v_g, null, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.factures where id = v_g), 0, 'SUP6 : la rejetée supprimée est cachée elle aussi');
  perform pg_temp.egal((select rejet_pose from public.v_achats_supprimes where objet_id = v_g), false, 'SUP6 : aucun rejet de plus');
  r := public.remettre_facture(v_g, 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'retour') || ':' || pg_temp.statut_de('F2'), 'rejetee:refusee', 'SUP6 : le rejet d''avant reste');

  -- SUP7 : le BL supprimé disparaît, son lien est défait ; remis, il se valide de nouveau.
  r := public.supprimer_bl(pg_temp.id('b101'), 'Essai', 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'resultat') || ':' || (r ->> 'liens_defaits'), 'supprime:1', 'SUP7 : supprimé, un lien défait');
  perform pg_temp.egal((select count(*)::int from public.v_bl_recus where bl_recu_id = pg_temp.id('b101')), 0, 'SUP7 : hors des BL reçus');
  perform pg_temp.egal((select count(*)::int from public.v_bl_rapprochement where bl_recu_id = pg_temp.id('b101')), 0, 'SUP7 : hors du rapprochement');
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'cite_sans_recu:pas_encore_recu:-', 'SUP7 : le bon attend de nouveau');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus where id = pg_temp.id('b101')), 1, 'SUP7 : la ligne reste en base');
  perform pg_temp.doit_echouer(format('select public.supprimer_bl(%L, null, ''alice@exemple.test'')', pg_temp.id('b101')), 'deja_supprimee');
  perform public.remettre_bl(pg_temp.id('b101'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.bon('F1', '101'), 'propose:-:b101', 'SUP7 : remis, à valider de nouveau');
  perform pg_temp.egal((select count(*)::int from public.achats_suppressions), 6, 'SUP1 : six gestes gardés');
  perform pg_temp.egal((select count(*)::int from public.v_affectations_reparties_ecarts), 0, 'SUP2 : la répartition rangée suit');

  -- SUP8 : jamais n8n, jamais sans personne, jamais en écrivant la table.
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.supprimer_facture(%L, null, ''alice@exemple.test'')', v_f), 'voie_refusee');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.doit_echouer(format('select public.supprimer_facture(%L, null, ''n8n'')', v_f), 'personne_obligatoire');
  perform pg_temp.doit_echouer(format('insert into public.achats_suppressions (facture_id, geste) values (%L, ''supprimer'')', v_f), 'voie_refusee');
  -- SUP8 bis : une autre personne que celle de la séance ; les remises et les appels directs par n8n ; la marque posée à la main sous la voie n8n.
  perform pg_temp.doit_echouer(format('select public.supprimer_facture(%L, null, ''zoe@exemple.test'')', v_f), 'personne_obligatoire');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.remettre_facture(%L, ''alice@exemple.test'')', v_f), 'voie_refusee');
  perform pg_temp.doit_echouer(format('select public.remettre_bl(%L, ''alice@exemple.test'')', pg_temp.id('b101')), 'voie_refusee');
  perform pg_temp.doit_echouer(format('select public.suppression_ecrire(''facture'', %L, ''supprimer'', null, false, null, null, null, null, null, null)', v_f), 'voie_refusee');
  perform set_config('app.suppression_par_fonction', 'oui', false);
  perform pg_temp.doit_echouer(format('insert into public.achats_suppressions (facture_id, geste) values (%L, ''supprimer'')', v_f), 'voie_refusee');
  perform set_config('app.suppression_par_fonction', '', false);
  perform set_config('app.par_ou', 'ecran', false);
end $$;

-- SUP10 : « agence choisie » rejetée, supprimée, remise, puis son rejet annulé : même agence, même chantier ; agence désactivée entre-temps : elle revient « à traiter ».
do $$
declare v_h uuid; v_i uuid; v_ag uuid; v_ch uuid; r jsonb;
begin
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(pg_temp.siret157('7100001'), null, 'Fournisseur 1', 'Agence 206', 'Ville', 'alice@exemple.test') a;
  v_ch := public.creer_chantier('Chantier 206 bis', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, 'alice@exemple.test');
  v_h := pg_temp.fa('F3', null);
  v_i := pg_temp.fa('F4', null);
  perform public.decider_facture(v_h, 'accepter', v_ag, v_ch, null, null, 'alice@exemple.test');
  perform public.decider_facture(v_i, 'accepter', v_ag, v_ch, null, null, 'alice@exemple.test');
  perform public.affecter_facture(v_h, 'ou', 'facture', null, null, null, 'chantier', v_ch, null, null,
                                  (select e.ordre from public.v_affectation_endroits e where e.facture_id = v_h and e.question = 'ou' and e.niveau = 'facture' and e.bon_numero is null and e.ligne_id is null),
                                  v_ch, 'alice@exemple.test');
  perform pg_temp.egal((select count(*) > 0 from public.affectations_reparties where facture_id = v_h), true, 'SUP10 : affectée à son chantier, dans la répartition rangée');
  perform pg_temp.rejeter(v_h);
  perform public.supprimer_facture(v_h, null, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_td_factures where facture_id = v_h), 0, 'SUP10 : supprimée, hors des chiffres');
  perform pg_temp.egal((select count(*)::int from public.v_affectations_reparties_ecarts), 0, 'SUP10 : sans écart');
  perform public.remettre_facture(v_h, 'alice@exemple.test');
  r := public.annuler_rejet_facture(v_h, 'Une phrase', 'alice@exemple.test');
  perform pg_temp.egal((select count(*) > 0 from public.affectations_reparties where facture_id = v_h), true, 'SUP10 : remise, de retour dans la répartition');
  perform pg_temp.egal((r ->> 'retour') || ':' || pg_temp.statut_de('F3'), 'acceptee:acceptee', 'SUP10 : agence choisie retrouvée');
  perform pg_temp.egal((select etablissement_id = v_ag and chantier_id = v_ch from public.factures where id = v_h), true, 'SUP10 : même agence, même chantier');
  perform pg_temp.rejeter(v_i);
  perform public.supprimer_facture(v_i, null, 'alice@exemple.test');
  perform public.desactiver_agence(v_ag, 'alice@exemple.test');
  perform public.remettre_facture(v_i, 'alice@exemple.test');
  r := public.annuler_rejet_facture(v_i, 'Une phrase', 'alice@exemple.test');
  perform pg_temp.egal((r ->> 'retour') || ':' || pg_temp.statut_de('F4'), 'a_traiter:a_valider', 'SUP10 : agence désactivée : à traiter');
end $$;

-- SUP9 : un autre espace ne voit ni ne supprime rien ; n8n n'a aucun droit sur les fonctions.
reset role;
select pg_temp.devant('espace-b');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_suppressions), 0, 'SUP9 : rien de l''autre espace');
  perform pg_temp.doit_echouer(format('select public.supprimer_facture(%L, null, ''bob@exemple.test'')', pg_temp.id('F1')), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.supprimer_bl(%L, null, ''bob@exemple.test'')', pg_temp.id('b101')), 'bl_inconnu');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select bool_or(has_function_privilege(r, f, 'execute'))
      from unnest(array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r
      cross join unnest(array['public.supprimer_facture(uuid, text, text, uuid)', 'public.remettre_facture(uuid, text, uuid)', 'public.supprimer_bl(uuid, text, text, uuid)',
                              'public.remettre_bl(uuid, text, uuid)', 'public.suppression_ecrire(text, uuid, text, text, boolean, text, text, date, numeric, text, text)']) f), false, 'SUP9 : aucun robot ne supprime ni ne remet');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.achats_suppressions', 'insert, update, delete'), false, 'SUP9 : n8n n''écrit pas la trace');
  perform pg_temp.egal(has_table_privilege('porte', 'public.achats_suppressions', 'update'), false, 'SUP9 : la trace ne se modifie pas');
  perform pg_temp.egal(has_table_privilege('porte', 'public.achats_suppressions', 'delete'), false, 'SUP9 : la trace ne s''efface pas');
end $$;

-- SUP11 : le retour arrière se joue : les supprimées réapparaissent, la trace reste, la porte n'a plus les gestes ; rejouer 206 remet tout.
set role porte;
do $$ begin
  perform pg_temp.devant('espace-a', 'ecran');
  perform pg_temp.rejeter(pg_temp.fa('F9', null));
  perform public.supprimer_facture(pg_temp.id('F9'), null, 'alice@exemple.test');
end $$;
reset role;
create temp table sup11 as select (select count(*) from public.v_achats_supprimes) as supprimes, (select count(*) from public.achats_suppressions) as trace, (select count(*) from public.factures) as visibles;
\ir ../scripts/206-revenir.sql
do $$ begin
  perform pg_temp.egal((select supprimes > 0 from sup11), true, 'SUP11 : il y avait des pièces supprimées');
  perform pg_temp.egal((select count(*)::int from public.v_achats_supprimes), 0, 'SUP11 : plus rien de caché');
  perform pg_temp.egal((select count(*) > visibles from public.factures, sup11 group by visibles), true, 'SUP11 : les supprimées réapparaissent');
  perform pg_temp.egal((select count(*) from public.achats_suppressions) = (select trace from sup11), true, 'SUP11 : la trace reste');
  perform pg_temp.egal(has_function_privilege('porte', 'public.supprimer_facture(uuid, text, text, uuid)', 'execute'), false, 'SUP11 : la porte n''a plus le geste');
end $$;
\ir ../migrations/206_supprimer_avec_trace.sql
do $$ begin
  perform pg_temp.egal((select count(*) from public.v_achats_supprimes) = (select supprimes from sup11), true, 'SUP11 : rejouer 206 remet les supprimées');
  perform pg_temp.egal(has_function_privilege('porte', 'public.supprimer_facture(uuid, text, text, uuid)', 'execute'), true, 'SUP11 : et le geste');
end $$;
\ir ../migrations/251_supprimer_seulement_rejetee.sql
