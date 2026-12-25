-- 200 : « Reporter le paiement ici » (lot B). Une facture saisie à la main et la même facture reçue en PDF, reconnues comme la même dans les Achats (« Oui », 128),
-- ont chacune leur ligne en Trésorerie. Quand la ligne en trop (la facture reçue, rejetée « doublon ») est PAYÉE, l'écran l'annonce sur les deux lignes et un geste
-- (un clic) fait passer le paiement sur la ligne gardée, puis retire l'autre ligne (jamais supprimée).
-- AJOUTE : l'action d'historique « reporter », la vue tresorerie_v_meme_payee (lecture, porte seulement), la fonction tresorerie_reporter_paiement (porte seulement).
-- REPREND tresorerie_decouper_interne de la 199 (une seule ligne change : l'historique d'une part reprise porte aussi le montant payé pour « reporter »).
-- NE MODIFIE AUCUNE DONNÉE EXISTANTE ; ni colonne ni table neuve. Ne touche ni à tresorerie_relier, ni à tresorerie_garde, ni à « Défaire », ni à la routine.
-- PRÉREQUIS : 082, 083, 101, 113, 128, 199. REFUS du geste (P0001, detail) : acces_refuse, ligne_introuvable, meme_ligne, ligne_retiree, reporter_pas_achats,
-- reporter_pas_meme_facture, reporter_rien_a_reporter, reporter_deja_engagee, reporter_parts_invalides.
-- REJOUABLE. APRÈS un rejeu de 007, 082, 083, 084, 087, 101 ou 199 : rejouer 200 (ils reposent la liste des actions ou le découpage d'avant).
-- RETOUR ARRIÈRE : scripts/200-revenir.sql (pas une migration). TESTS : tests/200_tresorerie_reporter_paiement.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$
begin
  if to_regclass('public.factures_meme_confirmes') is null then
    raise exception '200 : la migration 128 (la même facture) doit être installée avant';
  end if;
  if not exists (select 1 from pg_attribute where attrelid = to_regclass('public.tresorerie_echeances') and attname = 'montant_regle' and not attisdropped)
     or to_regprocedure('public.tresorerie_montant_du_jour(uuid)') is null then
    raise exception '200 : la migration 199 (montant payé figé) doit être installée avant';
  end if;
  if to_regprocedure('public.tresorerie_relier(uuid,uuid)') is null then
    raise exception '200 : la migration 101 (doublons de la Trésorerie) doit être installée avant';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée des actions de l'historique : celle de la 199, plus « reporter »
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', ''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue'', ''fusionner_societes'', ''modifier_repetition'', ''generer_ligne'', ''reprise'', ''relier'', ''pas_doublon'', ''figer_montant'', ''reporter''])');

-- ------------------------------------------------------------------ 2. La vue : la ligne gardée (la facture saisie) et la ligne payée en trop (la facture reçue)
-- Conduite par factures_meme_confirmes (quelques lignes), JAMAIS par la vue factures. Un couple : le « Oui » ET le rejet « doublon, original = la gardée » toujours en cours.
create or replace view public.tresorerie_v_meme_payee with (security_invoker = true) as
select lm.id as ligne_gardee_id,
       la.id as ligne_payee_id,
       pa.payee_le,
       (pm.nb_payees > 0) as deux_payees,
       (pm.nb_parts = 1 and pm.nb_payees = 0 and pm.nb_delegations = 0) as report_possible,
       pm.echeance as gardee_echeance,
       pa.montant as payee_montant,
       pa.moyen as payee_moyen
  from public.factures_meme_confirmes k
  join lateral (select d.decision, d.motif_type, d.original_id from public.factures_decisions d where d.facture_id = k.autre_id order by d.rang desc limit 1) d
    on d.decision = 'refuser' and d.motif_type = 'doublon' and d.original_id = k.manuelle_id
  join public.tresorerie_lignes lm on lm.facture_id = k.manuelle_id and lm.origine = 'achats' and lm.archive_le is null
  join public.tresorerie_lignes la on la.facture_id = k.autre_id and la.origine = 'achats' and la.archive_le is null
  join lateral (
        select max(e.regle_le) as payee_le,
               case when bool_and(coalesce(e.montant_regle, e.montant, f.montant_ttc) is not null) then sum(coalesce(e.montant_regle, e.montant, f.montant_ttc)) end as montant,
               (array_agg(e.moyen order by e.regle_le desc, e.rang desc))[1] as moyen
          from public.tresorerie_echeances e
          left join public.factures f on f.id = la.facture_id
         where e.ligne_id = la.id and e.remplacee_le is null and e.regle_le is not null
        having count(*) > 0) pa on true
  join lateral (
        select count(*) as nb_parts,
               count(*) filter (where e.regle_le is not null) as nb_payees,
               count(*) filter (where e.delegation) as nb_delegations,
               (array_agg(coalesce(e.date_saisie, e.date_lue) order by (e.regle_le is not null), e.rang))[1] as echeance
          from public.tresorerie_echeances e
         where e.ligne_id = lm.id and e.remplacee_le is null) pm on true;
comment on view public.tresorerie_v_meme_payee is 'La même facture sur deux lignes, dont celle en trop est payée : la ligne gardée, la ligne payée, la date, le montant et le moyen du paiement, si les deux sont payées, si le report est possible.';

-- ------------------------------------------------------------------ 3. Le découpage (copie de 199 ; la seule différence est marquée « 200 »)
create or replace function public.tresorerie_decouper_interne(p_ligne_id uuid, p_parts jsonb, p_action text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_l public.tresorerie_lignes%rowtype; v_part jsonb; v_rang integer; v_montant numeric; v_total numeric := 0; v_pieces numeric; v_deja numeric; v_moyen text;
        v_avant jsonb; v_apres jsonb := '[]'::jsonb; v_id uuid; v_av jsonb := '[]'::jsonb; v_date date;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if exists (select 1 from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.delegation) then
    perform public.tresorerie_refuser('delegation_active', 'Une part est payée par le client (délégation) : on ne découpe pas cette ligne');
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) = 0 then perform public.tresorerie_refuser('parts_invalides', 'Donne au moins une part'); end if;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    if jsonb_typeof(v_part) <> 'object' or jsonb_typeof(v_part -> 'montant') is distinct from 'number' or (v_part ->> 'montant')::numeric <= 0 then
      perform public.tresorerie_refuser('parts_invalides', 'Chaque part a un montant positif');
    end if;
    if v_part ->> 'date' is not null and (v_part ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' then perform public.tresorerie_refuser('parts_invalides', 'Une date de part n''est pas valide'); end if;
    v_total := v_total + (v_part ->> 'montant')::numeric;
  end loop;
  -- Le montant de la pièce (lu dans Achats pour une ligne d'Achats), moins ce qui est déjà réglé (ces parts-là restent).
  v_pieces := coalesce(v_l.montant_ttc, (select f.montant_ttc from public.factures f where f.id = v_l.facture_id));
  -- 199 : début de la branche
  select coalesce(sum(coalesce(e.montant_regle, e.montant, v_pieces)), 0) into v_deja from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is not null;
  -- 199 : fin de la branche
  select (array_agg(e.moyen order by e.rang) filter (where e.regle_le is null))[1] into v_moyen from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'rang', e.rang, 'montant', e.montant, 'date_saisie', e.date_saisie, 'date_lue', e.date_lue, 'moyen', e.moyen) order by e.rang), '[]'::jsonb)
    into v_avant from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is null;
  update public.tresorerie_echeances set remplacee_le = clock_timestamp() where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  select coalesce(max(e.rang), 0) into v_rang from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_rang := v_rang + 1;
    v_date := nullif(v_part ->> 'date', '')::date;
    v_montant := round((v_part ->> 'montant')::numeric, 2);
    insert into public.tresorerie_echeances (ligne_id, rang, montant, date_saisie, moyen) values (p_ligne_id, v_rang, v_montant, v_date, v_moyen) returning id into v_id;
  -- 199 : début de la branche
    -- « relier » et « reporter » : le montant payé sur la part reprise est écrit dans l'historique de la part neuve (le geste le pose juste après).
    v_apres := v_apres || jsonb_build_array(jsonb_build_object('id', v_id, 'rang', v_rang, 'montant', v_montant, 'date_saisie', v_date)
      || case when p_action in ('relier', 'reporter') then jsonb_strip_nulls(jsonb_build_object('montant_regle', v_part -> 'montant_regle', 'avoir_regle', v_part -> 'avoir_regle', 'ligne_source_id', v_part -> 'ligne_source_id')) else '{}'::jsonb end);   -- 200 : « reporter » aussi
  -- 199 : fin de la branche
  end loop;
  if v_pieces is not null and abs((v_total + v_deja) - v_pieces) > 0.005 then
    v_av := public.tresorerie_avertir(v_av, 'total_different', 'Le total des parts ne correspond pas au montant de la pièce');
  end if;
  perform public.tresorerie_historiser(p_action, p_ligne_id, null, null, null, null, v_avant, v_apres);
  return public.tresorerie_resultat(p_ligne_id, v_av) || jsonb_build_object('parts', v_apres);
end $$;

-- ------------------------------------------------------------------ 4. Le geste « Reporter le paiement ici »
create or replace function public.tresorerie_reporter_paiement(p_ligne_gardee uuid, p_ligne_payee uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer();
        v_m public.tresorerie_lignes%rowtype; v_a public.tresorerie_lignes%rowtype;
        v_em public.tresorerie_echeances%rowtype; v_ea public.tresorerie_echeances%rowtype;
        v_nb_m integer; v_nb_a integer; v_parts jsonb; v_r jsonb; v_i integer := 0; v_id uuid; v_detail text;
        v_montant numeric; v_avoir boolean; v_avant jsonb; v_apres jsonb; v_av jsonb := '[]'::jsonb; v_urgent boolean;
        v_raison constant text := 'Doublon : paiement reporté sur la facture gardée';
begin
  if p_ligne_gardee = p_ligne_payee then perform public.tresorerie_refuser('meme_ligne', 'Ce sont deux fois la même ligne'); end if;
  -- Les deux lignes, puis leurs parts actives, verrouillées dans l'ordre des identifiants (deux gestes croisés ne s'attendent pas l'un l'autre).
  perform 1 from public.tresorerie_lignes l where l.id in (p_ligne_gardee, p_ligne_payee) order by l.id for update;
  perform 1 from public.tresorerie_echeances e where e.ligne_id in (p_ligne_gardee, p_ligne_payee) and e.remplacee_le is null order by e.id for update;
  select * into v_m from public.tresorerie_lignes where id = p_ligne_gardee;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  select * into v_a from public.tresorerie_lignes where id = p_ligne_payee;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_m.archive_le is not null or v_a.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_m.origine <> 'achats' or v_m.facture_id is null or v_a.origine <> 'achats' or v_a.facture_id is null then
    perform public.tresorerie_refuser('reporter_pas_achats', 'Les deux lignes doivent venir des Achats');
  end if;
  if not exists (select 1 from public.factures_meme_confirmes k
                   join lateral (select d.decision, d.motif_type, d.original_id from public.factures_decisions d where d.facture_id = k.autre_id order by d.rang desc limit 1) d
                     on d.decision = 'refuser' and d.motif_type = 'doublon' and d.original_id = k.manuelle_id
                  where k.manuelle_id = v_m.facture_id and k.autre_id = v_a.facture_id) then
    perform public.tresorerie_refuser('reporter_pas_meme_facture', 'Ces deux lignes ne sont pas reconnues comme la même facture');
  end if;
  select count(*)::int into v_nb_a from public.tresorerie_echeances e where e.ligne_id = v_a.id and e.remplacee_le is null;
  if not exists (select 1 from public.tresorerie_echeances e where e.ligne_id = v_a.id and e.remplacee_le is null and e.regle_le is not null) then
    perform public.tresorerie_refuser('reporter_rien_a_reporter', 'La ligne en trop n''a aucun paiement');
  end if;
  select count(*)::int into v_nb_m from public.tresorerie_echeances e where e.ligne_id = v_m.id and e.remplacee_le is null;
  if v_nb_m > 1 or exists (select 1 from public.tresorerie_echeances e where e.ligne_id = v_m.id and e.remplacee_le is null and (e.regle_le is not null or e.delegation)) then
    perform public.tresorerie_refuser('reporter_deja_engagee', 'La ligne gardée a déjà un paiement, une délégation ou plusieurs parts');
  end if;
  if v_nb_m <> 1 then perform public.tresorerie_refuser('reporter_parts_invalides', 'Les parts ne peuvent pas être recopiées'); end if;
  select * into v_em from public.tresorerie_echeances where ligne_id = v_m.id and remplacee_le is null;
  v_urgent := v_m.urgent or v_a.urgent;

  if v_nb_a = 1 then
    -- a. Une seule part : le paiement est copié sur place.
    select * into v_ea from public.tresorerie_echeances where ligne_id = v_a.id and remplacee_le is null;
    v_montant := v_ea.montant_regle; v_avoir := v_ea.avoir_regle;
    if v_montant is null or v_avoir is null then
      select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(v_ea.id) j;
    end if;
    if v_montant is null then v_avoir := null; end if;
    v_avant := jsonb_build_object('date_saisie', v_em.date_saisie, 'regle_le', v_em.regle_le, 'coche_le', v_em.coche_le, 'coche_par', v_em.coche_par, 'moyen', v_em.moyen,
      'delegation', v_em.delegation, 'delegation_payee_le', v_em.delegation_payee_le, 'montant_regle', v_em.montant_regle, 'avoir_regle', v_em.avoir_regle,
      'urgent', v_m.urgent, 'pont_fige', v_m.pont_fige);
    update public.tresorerie_echeances
       set regle_le = v_ea.regle_le, coche_le = v_ea.coche_le, coche_par = v_ea.coche_par, moyen = coalesce(v_ea.moyen, moyen),
           delegation = v_ea.delegation, delegation_payee_le = v_ea.delegation_payee_le, montant_regle = v_montant, avoir_regle = v_avoir,
           date_saisie = coalesce(v_ea.date_saisie, date_saisie)
     where id = v_em.id;
    v_apres := jsonb_build_object('date_saisie', coalesce(v_ea.date_saisie, v_em.date_saisie), 'regle_le', v_ea.regle_le, 'coche_le', v_ea.coche_le, 'coche_par', v_ea.coche_par,
      'moyen', coalesce(v_ea.moyen, v_em.moyen), 'delegation', v_ea.delegation, 'delegation_payee_le', v_ea.delegation_payee_le, 'montant_regle', v_montant, 'avoir_regle', v_avoir,
      'urgent', v_urgent, 'pont_fige', true, 'ligne_source_id', v_a.id);
    perform public.tresorerie_historiser('reporter', v_m.id, v_em.id, null, null, null, v_avant, v_apres);
  else
    -- b. La ligne payée est en plusieurs parts : la ligne gardée est découpée de la même façon (aide interne, qui écrit elle-même la ligne d'historique « reporter »),
    -- puis chaque part neuve prend, dans l'ordre des rangs, le paiement de la part correspondante.
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('montant', coalesce(e.montant, e.montant_regle), 'date', coalesce(e.date_saisie, e.date_lue)::text,
             'montant_regle', e.montant_regle, 'avoir_regle', e.avoir_regle, 'ligne_source_id', v_a.id)) order by e.rang)
      into v_parts from public.tresorerie_echeances e where e.ligne_id = v_a.id and e.remplacee_le is null;
    begin
      v_r := public.tresorerie_decouper_interne(v_m.id, v_parts, 'reporter');
    exception when sqlstate 'P0001' then
      get stacked diagnostics v_detail = pg_exception_detail;
      if v_detail = 'parts_invalides' then
        perform public.tresorerie_refuser('reporter_parts_invalides', 'Les parts ne peuvent pas être recopiées');
      end if;
      raise;
    end;
    for v_ea in select e.* from public.tresorerie_echeances e where e.ligne_id = v_a.id and e.remplacee_le is null order by e.rang loop
      v_id := (v_r -> 'parts' -> v_i ->> 'id')::uuid;
      v_i := v_i + 1;
      v_montant := v_ea.montant_regle; v_avoir := v_ea.avoir_regle;
      if v_ea.regle_le is not null and (v_montant is null or v_avoir is null) then
        select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(v_ea.id) j;
      end if;
      if v_montant is null then v_avoir := null; end if;
      update public.tresorerie_echeances
         set regle_le = v_ea.regle_le, coche_le = v_ea.coche_le, coche_par = v_ea.coche_par, moyen = coalesce(v_ea.moyen, moyen),
             delegation = v_ea.delegation, delegation_payee_le = v_ea.delegation_payee_le, montant_regle = v_montant, avoir_regle = v_avoir
       where id = v_id;
    end loop;
    v_av := coalesce(v_r -> 'avertissements', '[]'::jsonb);
  end if;

  -- La ligne gardée : urgente si l'une des deux l'était ; figée (une personne a décidé) ; « à confirmer » si les parts ne tombent pas juste.
  update public.tresorerie_lignes
     set urgent = v_urgent, pont_fige = true,
         a_confirmer = a_confirmer or exists (select 1 from jsonb_array_elements(v_av) x where x ->> 'code' = 'total_different')
   where id = v_m.id;
  -- La ligne en trop : RETIRÉE en direct (comme « relier ») ; ses échéances ne sont pas touchées, « Remettre » la rend telle quelle.
  update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison, retrait_auto = false, pont_fige = true where id = v_a.id;
  perform public.tresorerie_historiser('reporter', v_a.id, null, null, null, null,
    jsonb_build_object('archive', false, 'commentaire_retrait', v_a.commentaire_retrait, 'retrait_auto', v_a.retrait_auto, 'pont_fige', v_a.pont_fige),
    jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', false, 'pont_fige', true, 'reportee_sur_id', v_m.id));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_m.id, v_av) || jsonb_build_object('retiree', v_a.id);
end $$;

-- ------------------------------------------------------------------ 5. Droits (comme 082 §6 : retirer tout, donner à porte seulement)
do $$
declare r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  execute 'revoke all on function public.tresorerie_reporter_paiement(uuid,uuid) from public';
  execute 'revoke all on public.tresorerie_v_meme_payee from public';
  foreach r in array v_roles || array['porte'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.tresorerie_reporter_paiement(uuid,uuid) from %I', r);
      execute format('revoke all on public.tresorerie_v_meme_payee from %I', r);
    end if;
  end loop;
  grant execute on function public.tresorerie_reporter_paiement(uuid, uuid) to porte;
  grant select on public.tresorerie_v_meme_payee to porte;
  -- La fonction reprise garde ses droits (celui de porte n'est ni donné ni retiré ici) ; public et les robots n'en ont jamais.
  execute 'revoke all on function public.tresorerie_decouper_interne(uuid,jsonb,text) from public';
  foreach r in array v_roles loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function public.tresorerie_decouper_interne(uuid,jsonb,text) from %I', r); end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet = 'tresorerie_echeances' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
