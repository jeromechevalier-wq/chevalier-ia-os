-- 199 : LE MONTANT PAYÉ NE CHANGE PLUS (T60, lot A). Quand une facture des Achats est payée dans la Trésorerie, le montant et le sens (facture ou avoir) du jour du paiement sont notés sur l'échéance.
-- Une correction faite ensuite dans les Achats ne change plus ce montant ; l'écran signale l'écart.
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu.
-- MODIFIE DES DONNÉES EXISTANTES : NON à l'installation (la routine remplit ensuite deux colonnes neuves, sans changer un montant affiché).
--
-- Ce que fait ce fichier :
--   1. Deux colonnes sur tresorerie_echeances : montant_regle et avoir_regle (posées ensemble, sur une échéance payée seulement).
--   2. La liste des actions de l'historique : celle de 101, plus « figer_montant ».
--   3. tresorerie_montant_du_jour : LA règle « montant et sens du jour », lue par tout ce qui note un montant payé.
--   4. tresorerie_garde (084) : le montant noté ne change pas tant que l'échéance reste payée ; la routine peut seulement le noter, et seulement celui de la facture.
--   5. tresorerie_regler, _remettre_a_payer, _decouper_interne (082), _defaire (083), _relier (101) : écrivent les deux colonnes.
--   6. La vue tresorerie_v_echeances (mêmes colonnes) lit le montant noté ; la vue neuve tresorerie_v_ecarts_payes dit les écarts.
--   7. La routine : tresorerie_pont_a_figer / tresorerie_pont_figer (les échéances payées avant ce fichier, ou payées sans montant connu).
-- Chaque corps repris est recopié mot pour mot de sa dernière définition ; les ajouts sont entre « 199 : début de la branche » et « 199 : fin de la branche ».
-- Prérequis : 082, 083, 084, 101, 122, 129. Refus ajouté (P0001, « detail ») : montant_regle_fige.
-- REJEU : rejouable. APRÈS un rejeu de 007, 082, 083, 084, 101, 122 ou 129 : rejouer 199.
-- Retour arrière : scripts/199-revenir.sql (rend la vue de 129, ferme la routine de figeage ; garde les colonnes et leurs valeurs).
-- Prouvée par tests/199_tresorerie_montant_paye_fige.sql (et 99b, tester-pont.mjs, tester-tresorerie-rejeu.mjs).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- ------------------------------------------------------------------ 0. Prérequis
do $$
begin
  if to_regprocedure('public.tresorerie_relier(uuid,uuid)') is null or to_regprocedure('public.tresorerie_entrer_pont()') is null
     or not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.tresorerie_lignes') and a.attname = 'personne_id' and not a.attisdropped)
     or position('salarie' in coalesce(pg_get_viewdef(to_regclass('public.tresorerie_v_echeances')), '')) = 0 then
    raise exception '199 demande les migrations 082, 083, 084, 101, 122 et 129 : installe-les d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les deux colonnes
alter table public.tresorerie_echeances add column if not exists montant_regle numeric(12,2);
alter table public.tresorerie_echeances add column if not exists avoir_regle boolean;
comment on column public.tresorerie_echeances.montant_regle is 'Le montant payé, noté au paiement d''une facture des Achats : il ne suit plus les corrections faites ensuite dans les Achats.';
comment on column public.tresorerie_echeances.avoir_regle is 'Au paiement, la pièce était un avoir (vrai) ou une facture (faux). Posé avec montant_regle.';
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_montant_regle_paire;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_montant_regle_paire check ((montant_regle is null) = (avoir_regle is null));
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_montant_regle_paye;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_montant_regle_paye check (regle_le is not null or montant_regle is null);

-- ------------------------------------------------------------------ 2. La liste des actions de l'historique (celle de 101, plus figer_montant)
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue'', '
  '''fusionner_societes'', ''modifier_repetition'', ''generer_ligne'', ''reprise'', ''relier'', ''pas_doublon'', ''figer_montant''])');

-- ------------------------------------------------------------------ 3. Le montant et le sens « du jour » d'une échéance d'une ligne d'Achats
-- Tels que la vue les rend pour une échéance non figée. Ligne qui ne vient pas des Achats, ou montant inconnu : les deux sont nuls (jamais l'un sans l'autre).
create or replace function public.tresorerie_montant_du_jour(p_echeance_id uuid)
returns table (montant numeric, avoir boolean)
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))::numeric,
         case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null else coalesce(f.type_document = 'avoir', false) end
    from public.tresorerie_echeances e
    join public.tresorerie_lignes l on l.id = e.ligne_id
    left join public.factures f on f.id = l.facture_id
   where e.id = p_echeance_id and l.origine = 'achats' and l.facture_id is not null
$$;

-- ------------------------------------------------------------------ 4. Le cadenas (084) : le montant noté ne change pas ; la routine peut le noter une fois
create or replace function public.tresorerie_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'];
  v_robot boolean := current_user::text = any (v_roles)
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (v_roles) and pg_has_role(current_user, r.oid, 'USAGE')));
  v_pont boolean := coalesce(current_setting('app.par_ou', true), '') = 'robot:routine';
  v_socle text[] := array['modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou'];
  v_ok boolean := false;
begin
  if v_robot or coalesce(current_setting('app.tresorerie_porte', true), '') <> '1' then
    raise exception 'La trésorerie ne s''écrit que par ses boutons' using errcode = 'P0001', detail = 'tresorerie_par_fonction';
  end if;
  -- 199 : début de la branche
  -- Pour toute voie : tant que l'échéance reste payée, le montant payé déjà noté ne change pas.
  if tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
    if old.regle_le is not null and new.regle_le is not null
       and ((old.montant_regle is not null and new.montant_regle is distinct from old.montant_regle) or (old.avoir_regle is not null and new.avoir_regle is distinct from old.avoir_regle)) then
      raise exception 'Le montant payé ne change pas' using errcode = 'P0001', detail = 'montant_regle_fige';
    end if;
  end if;
  -- 199 : fin de la branche
  if v_pont then
    if tg_table_name = 'tresorerie_lignes' and tg_op = 'INSERT' then
      v_ok := (new.origine = 'achats' and new.facture_id is not null and new.societe_id is null and new.repetition_id is null and new.numero is null and new.date_piece is null
               and new.montant_ttc is null and not new.avoir and not new.urgent and not new.a_confirmer and new.commentaire_retrait is null
               and not new.retrait_auto and not new.pont_fige and new.archive_le is null)
              or (new.origine = 'repetition' and new.facture_id is null and new.societe_id is not null and new.repetition_id is not null and new.numero is null and new.date_piece is null
                  and new.montant_ttc is not null and not new.urgent and new.a_confirmer and new.commentaire_retrait is null
                  and not new.retrait_auto and not new.pont_fige and new.archive_le is null);
    elsif tg_table_name = 'tresorerie_lignes' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['commentaire_retrait', 'retrait_auto'])) = (to_jsonb(old) - (v_socle || array['commentaire_retrait', 'retrait_auto']));
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'INSERT' then
      v_ok := (new.rang = 1 and new.montant is null and new.date_saisie is null and new.moyen is null and new.regle_le is null and new.coche_le is null and new.coche_par is null
               and not new.delegation and new.delegation_payee_le is null and new.remplacee_le is null)
              or (new.rang = 1 and new.montant is null and new.date_saisie is not null and new.date_lue is null and new.regle_le is null and new.coche_le is null and new.coche_par is null
                  and not new.delegation and new.delegation_payee_le is null and new.remplacee_le is null);
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
  -- 199 : début de la branche
      v_ok := (to_jsonb(new) - (v_socle || array['date_lue', 'montant_regle', 'avoir_regle'])) = (to_jsonb(old) - (v_socle || array['date_lue', 'montant_regle', 'avoir_regle']));
      -- La routine ne pose le montant payé qu'une fois, sur une échéance payée et active d'une ligne d'Achats, et SEULEMENT le montant et le sens de la facture.
      if v_ok and (new.montant_regle is distinct from old.montant_regle or new.avoir_regle is distinct from old.avoir_regle) then
        v_ok := old.montant_regle is null and old.avoir_regle is null and old.regle_le is not null and old.remplacee_le is null and new.montant_regle is not null
                and exists (select 1 from public.tresorerie_lignes l where l.id = old.ligne_id and l.origine = 'achats')
                and exists (select 1 from public.tresorerie_montant_du_jour(new.id) j where j.montant = new.montant_regle and j.avoir = new.avoir_regle);
      end if;
  -- 199 : fin de la branche
    elsif tg_table_name = 'tresorerie_repetitions' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['prochaine_le', 'montant_prochain'])) = (to_jsonb(old) - (v_socle || array['prochaine_le', 'montant_prochain']));
    elsif tg_table_name = 'tresorerie_historique' and tg_op = 'INSERT' then
  -- 199 : début de la branche
      v_ok := new.action = any (array['creer_ligne', 'retrait_auto', 'remise_auto', 'date_lue', 'generer_ligne', 'figer_montant']);
  -- 199 : fin de la branche
    end if;
    if not v_ok then
      raise exception 'La routine du pont ne peut pas écrire cela' using errcode = 'P0001', detail = 'pont_borne';
    end if;
  end if;
  if tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
    if old.date_lue is not null and new.date_lue is distinct from old.date_lue then
      raise exception 'La date lue sur la facture ne s''écrase pas : la nouvelle date s''écrit à côté' using errcode = 'P0001', detail = 'date_lue_figee';
    end if;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 5. Les fonctions d'écriture : la coche, « Remettre à payer », le découpage (082)
create or replace function public.tresorerie_regler(p_echeance_id uuid, p_date date default null, p_moyen text default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype; v_date date := coalesce(p_date, public.tresorerie_aujourdhui()); v_moyen text;
-- 199 : début de la branche
        v_montant numeric; v_avoir boolean; v_apres public.tresorerie_echeances%rowtype;
-- 199 : fin de la branche
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_e.delegation then perform public.tresorerie_refuser('delegation_active', 'Cette échéance est payée par le client : retire d''abord cette marque'); end if;
  if p_moyen is not null and p_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  v_moyen := coalesce(p_moyen, v_e.moyen);
  if v_e.regle_le is null then
    update public.tresorerie_echeances set regle_le = v_date, coche_le = clock_timestamp(), coche_par = v_qui, moyen = v_moyen where id = p_echeance_id;
  -- 199 : début de la branche
    -- Première coche d'une facture des Achats : le montant et le sens du jour sont notés (rien si le montant n'est pas connu).
    select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(p_echeance_id) j;
    if v_montant is not null then
      update public.tresorerie_echeances set montant_regle = v_montant, avoir_regle = v_avoir where id = p_echeance_id;
    end if;
  -- 199 : fin de la branche
  else
    -- Déjà réglée : on corrige seulement la date (et le moyen) ; l'instant de la case ne bouge pas.
    update public.tresorerie_echeances set regle_le = v_date, moyen = v_moyen where id = p_echeance_id;
  end if;
  -- 199 : début de la branche
  select * into v_apres from public.tresorerie_echeances where id = p_echeance_id;
  perform public.tresorerie_historiser('regler', v_e.ligne_id, p_echeance_id, null, null, null,
    jsonb_build_object('regle_le', v_e.regle_le, 'coche_le', v_e.coche_le, 'coche_par', v_e.coche_par, 'moyen', v_e.moyen)
      || jsonb_strip_nulls(jsonb_build_object('montant_regle', v_e.montant_regle, 'avoir_regle', v_e.avoir_regle)),
    jsonb_build_object('regle_le', v_date, 'moyen', v_moyen)
      || jsonb_strip_nulls(jsonb_build_object('montant_regle', v_apres.montant_regle, 'avoir_regle', v_apres.avoir_regle)));
  -- 199 : fin de la branche
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_remettre_a_payer(p_echeance_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype;
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_e.regle_le is not null then
  -- 199 : début de la branche
    update public.tresorerie_echeances set regle_le = null, coche_le = null, coche_par = null, montant_regle = null, avoir_regle = null where id = p_echeance_id;
  -- 199 : fin de la branche
    perform public.tresorerie_historiser('remettre_a_payer', v_e.ligne_id, p_echeance_id, null, null, null,
  -- 199 : début de la branche
      jsonb_build_object('regle_le', v_e.regle_le, 'coche_le', v_e.coche_le, 'coche_par', v_e.coche_par, 'moyen', v_e.moyen)
        || jsonb_strip_nulls(jsonb_build_object('montant_regle', v_e.montant_regle, 'avoir_regle', v_e.avoir_regle)),
  -- 199 : fin de la branche
      jsonb_build_object('regle_le', null, 'coche_le', null));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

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
    -- « relier » : le montant payé sur la part reprise est écrit dans l'historique de la part neuve (tresorerie_relier le pose juste après).
    v_apres := v_apres || jsonb_build_array(jsonb_build_object('id', v_id, 'rang', v_rang, 'montant', v_montant, 'date_saisie', v_date)
      || case when p_action = 'relier' then jsonb_strip_nulls(jsonb_build_object('montant_regle', v_part -> 'montant_regle', 'avoir_regle', v_part -> 'avoir_regle')) else '{}'::jsonb end);
  -- 199 : fin de la branche
  end loop;
  if v_pieces is not null and abs((v_total + v_deja) - v_pieces) > 0.005 then
    v_av := public.tresorerie_avertir(v_av, 'total_different', 'Le total des parts ne correspond pas au montant de la pièce');
  end if;
  perform public.tresorerie_historiser(p_action, p_ligne_id, null, null, null, null, v_avant, v_apres);
  return public.tresorerie_resultat(p_ligne_id, v_av) || jsonb_build_object('parts', v_apres);
end $$;

-- ------------------------------------------------------------------ 6. « Défaire » (083) : le montant payé suit l'état de l'échéance
create or replace function public.tresorerie_defaire(p_historique_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_h public.tresorerie_historique%rowtype; v_a jsonb; v_e jsonb; v_hid uuid; v_apres jsonb;
-- 199 : début de la branche
        v_montant numeric; v_avoir boolean;
-- 199 : fin de la branche
begin
  select * into v_h from public.tresorerie_historique where id = p_historique_id;
  if not found or v_h.ligne_id is null or v_h.action <> all (array['changer_date', 'regler', 'remettre_a_payer', 'urgent', 'delegation', 'corriger', 'retirer', 'remettre']) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement ne peut pas être défait');
  end if;
  -- Verrou de la ligne AVANT les deux contrôles : deux « Défaire » du même changement ne passent pas tous les deux.
  perform 1 from public.tresorerie_lignes where id = v_h.ligne_id for update;
  if exists (select 1 from public.tresorerie_historique d where d.annule_id = v_h.id) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement est déjà défait');
  end if;
  if exists (select 1 from public.tresorerie_historique x
              where x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre and x.action not in ('defaire', 'date_lue', 'figer_montant') /* 199 */ and not exists (select 1 from public.tresorerie_historique d where d.annule_id = x.id)) then
    perform public.tresorerie_refuser('defaire_impossible', 'Seul le dernier changement de la ligne peut être défait');
  end if;
  v_a := v_h.avant;
  if v_h.action = 'changer_date' then
    update public.tresorerie_echeances set date_saisie = (v_a ->> 'date_saisie')::date where id = v_h.echeance_id;
  elsif v_h.action in ('regler', 'remettre_a_payer') then
  -- 199 : début de la branche
    if (v_a ->> 'regle_le') is null then
      -- (1) L'échéance redevient à payer : plus de montant payé.
      update public.tresorerie_echeances set regle_le = null, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen',
             montant_regle = null, avoir_regle = null
       where id = v_h.echeance_id;
    elsif exists (select 1 from public.tresorerie_echeances e where e.id = v_h.echeance_id and e.regle_le is not null) then
      -- (2) Elle reste payée (on défait une correction de date ou de moyen) : le montant payé n'est pas touché.
      update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen'
       where id = v_h.echeance_id;
    else
      -- (3) Elle redevient payée (on défait un « Remettre à payer ») : le montant d'avant, sinon celui du jour.
      v_montant := (v_a ->> 'montant_regle')::numeric; v_avoir := (v_a ->> 'avoir_regle')::boolean;
      if v_montant is null or v_avoir is null then
        select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(v_h.echeance_id) j;
      end if;
      update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen',
             montant_regle = v_montant, avoir_regle = case when v_montant is null then null else v_avoir end
       where id = v_h.echeance_id;
    end if;
  -- 199 : fin de la branche
  elsif v_h.action = 'urgent' then
    update public.tresorerie_lignes set urgent = (v_a ->> 'urgent')::boolean where id = v_h.ligne_id;
  elsif v_h.action = 'delegation' then
    update public.tresorerie_echeances set delegation = (v_a ->> 'delegation')::boolean, delegation_payee_le = (v_a ->> 'delegation_payee_le')::date where id = v_h.echeance_id;
  elsif v_h.action = 'corriger' then
    update public.tresorerie_lignes set numero = v_a -> 'ligne' ->> 'numero', date_piece = (v_a -> 'ligne' ->> 'date_piece')::date,
           montant_ttc = (v_a -> 'ligne' ->> 'montant_ttc')::numeric, societe_id = (v_a -> 'ligne' ->> 'societe_id')::uuid, avoir = (v_a -> 'ligne' ->> 'avoir')::boolean,
           urgent = (v_a -> 'ligne' ->> 'urgent')::boolean, a_confirmer = (v_a -> 'ligne' ->> 'a_confirmer')::boolean
     where id = v_h.ligne_id;
    for v_e in select * from jsonb_array_elements(v_a -> 'echeances') loop
      update public.tresorerie_echeances set date_saisie = (v_e ->> 'date_saisie')::date, moyen = v_e ->> 'moyen' where id = (v_e ->> 'id')::uuid;
    end loop;
  elsif v_h.action = 'retirer' then
    -- Si la ligne était DÉJÀ retirée avant (par la routine, que la personne avait adoptée), « Défaire » rend l'état d'avant : toujours retirée (jamais visible par erreur).
    if coalesce((v_a ->> 'archive')::boolean, false) then
      update public.tresorerie_lignes set commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = coalesce((v_a ->> 'retrait_auto')::boolean, false),
             pont_fige = coalesce((v_a ->> 'pont_fige')::boolean, false) where id = v_h.ligne_id;
    else
      update public.tresorerie_lignes set archive_le = null, commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
    end if;
  elsif v_h.action = 'remettre' then
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_a ->> 'commentaire_retrait', retrait_auto = false, pont_fige = true where id = v_h.ligne_id;
  end if;
  -- L'« après » de « Défaire » est l'état RELU de la ligne (jamais une copie de l'« avant » de l'action défaite).
  if v_h.action in ('retirer', 'remettre') then
    select jsonb_build_object('archive', l.archive_le is not null, 'commentaire_retrait', l.commentaire_retrait, 'retrait_auto', l.retrait_auto, 'pont_fige', l.pont_fige)
      into v_apres from public.tresorerie_lignes l where l.id = v_h.ligne_id;
  else
    v_apres := v_h.avant;
  end if;
  v_hid := public.tresorerie_historiser('defaire', v_h.ligne_id, v_h.echeance_id, v_h.societe_id, null, null, v_h.apres, v_apres, v_h.id);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_hid, '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 7. « C'est la même (relier) » (101) : le montant payé sur la ligne saisie suit le paiement
create or replace function public.tresorerie_relier(p_ligne_achats uuid, p_ligne_autre uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.tresorerie_entrer();
  v_a public.tresorerie_lignes%rowtype;
  v_b public.tresorerie_lignes%rowtype;
  v_ea public.tresorerie_echeances%rowtype;
  v_eb public.tresorerie_echeances%rowtype;
  v_nb_a integer;
  v_nb_b integer;
  v_parts jsonb;
  v_r jsonb;
  v_av jsonb := '[]'::jsonb;
  v_i integer := 0;
  v_id uuid;
  v_raison text := 'Reliée à la facture reçue par les Achats';
  v_detail text;
-- 199 : début de la branche
  v_montant numeric;
-- 199 : fin de la branche
begin
  if p_ligne_achats is null or p_ligne_autre is null then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if p_ligne_achats = p_ligne_autre then perform public.tresorerie_refuser('meme_ligne', 'Choisis deux lignes différentes'); end if;
  -- Les deux lignes verrouillées dans l'ordre des identifiants (comme tresorerie_fusionner_societes) : deux gestes croisés ne s'attendent pas l'un l'autre.
  perform 1 from public.tresorerie_lignes where id in (p_ligne_achats, p_ligne_autre) order by id for update;
  -- Puis leurs parts actives (même ordre), AVANT tout contrôle et toute lecture : un paiement noté en même temps attend la fin du geste.
  perform 1 from public.tresorerie_echeances where ligne_id in (p_ligne_achats, p_ligne_autre) and remplacee_le is null order by id for update;
  select * into v_a from public.tresorerie_lignes where id = p_ligne_achats;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  select * into v_b from public.tresorerie_lignes where id = p_ligne_autre;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_a.archive_le is not null or v_b.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_a.origine <> 'achats' or v_a.facture_id is null then
    perform public.tresorerie_refuser('relier_pas_achats', 'La première ligne doit être une facture reçue par les Achats');
  end if;
  -- Le montant de la facture n'a pas été lu : la ligne gardée n'aurait aucun montant.
  if (select f.montant_ttc from public.factures f where f.id = v_a.facture_id) is null then
    perform public.tresorerie_refuser('relier_montant_non_lu', 'La facture n''a pas pu être lue : complète-la dans les Achats, puis relie.');
  end if;
  if v_b.facture_id is not null or v_b.origine = 'achats' then
    perform public.tresorerie_refuser('relier_autre_invalide', 'La seconde ligne doit être une ligne saisie, reprise ou une dépense qui revient');
  end if;
  if not public.tresorerie_meme_societe(p_ligne_achats, p_ligne_autre) then
    perform public.tresorerie_refuser('relier_autre_societe', 'Les deux lignes ne sont pas de la même société');
  end if;
  -- La ligne des Achats déjà « engagée » (une part payée, une délégation, ou déjà découpée) : on ne mélange pas deux paiements.
  select count(*) into v_nb_a from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null;
  if v_nb_a <> 1 or exists (select 1 from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null
                                                                   and (e.regle_le is not null or e.delegation or e.delegation_payee_le is not null)) then
    perform public.tresorerie_refuser('relier_deja_engagee', 'La facture des Achats a déjà un paiement noté : la liaison est refusée. Retire à la main la ligne en trop.');
  end if;
  select count(*) into v_nb_b from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
  if v_nb_b = 0 then
    perform public.tresorerie_refuser('relier_sans_echeance', 'La ligne saisie n''a aucune part à reprendre : la liaison est refusée.');
  end if;

  if v_nb_b = 1 then
    -- a. Une seule part : l'échéance de la ligne des Achats prend SUR PLACE le paiement et la date de l'autre ligne (la date lue sur la facture est gardée).
    select * into v_ea from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null for update;
    select * into v_eb from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
    -- Une date ou un moyen absents de la ligne saisie ne vident pas ceux de la ligne des Achats.
  -- 199 : début de la branche
    v_montant := case when v_eb.regle_le is not null then coalesce(v_eb.montant, v_b.montant_ttc) end;
    update public.tresorerie_echeances
       set date_saisie = coalesce(v_eb.date_saisie, v_ea.date_saisie), regle_le = v_eb.regle_le, coche_le = v_eb.coche_le, coche_par = v_eb.coche_par,
           moyen = coalesce(v_eb.moyen, v_ea.moyen), delegation = v_eb.delegation, delegation_payee_le = v_eb.delegation_payee_le,
           montant_regle = v_montant, avoir_regle = case when v_montant is not null then v_b.avoir end
     where id = v_ea.id;
  -- 199 : fin de la branche
    perform public.tresorerie_historiser('relier', p_ligne_achats, v_ea.id, null, null, null,
      jsonb_build_object('date_saisie', v_ea.date_saisie, 'regle_le', v_ea.regle_le, 'coche_le', v_ea.coche_le, 'coche_par', v_ea.coche_par, 'moyen', v_ea.moyen,
                         'delegation', v_ea.delegation, 'delegation_payee_le', v_ea.delegation_payee_le, 'urgent', v_a.urgent, 'pont_fige', v_a.pont_fige),
      jsonb_build_object('date_saisie', coalesce(v_eb.date_saisie, v_ea.date_saisie), 'regle_le', v_eb.regle_le, 'coche_le', v_eb.coche_le, 'coche_par', v_eb.coche_par, 'moyen', coalesce(v_eb.moyen, v_ea.moyen),
                         'delegation', coalesce(v_eb.delegation, false), 'delegation_payee_le', v_eb.delegation_payee_le, 'urgent', v_a.urgent or v_b.urgent, 'pont_fige', true,
  -- 199 : début de la branche
                         'ligne_reliee_id', p_ligne_autre)
        || jsonb_strip_nulls(jsonb_build_object('montant_regle', v_montant, 'avoir_regle', case when v_montant is not null then v_b.avoir end)));
  -- 199 : fin de la branche
  else
    -- b. L'autre ligne est découpée : la ligne des Achats est découpée de la même façon (aide interne, qui écrit elle-même la ligne d'historique « relier »),
    -- puis chaque part neuve prend, dans l'ordre des rangs, le paiement de la part correspondante.
  -- 199 : début de la branche
    select jsonb_agg(jsonb_build_object('montant', e.montant, 'date', coalesce(e.date_saisie, e.date_lue)::text)
             || case when e.regle_le is not null and coalesce(e.montant, v_b.montant_ttc) is not null
                     then jsonb_build_object('montant_regle', coalesce(e.montant, v_b.montant_ttc), 'avoir_regle', v_b.avoir) else '{}'::jsonb end order by e.rang) into v_parts
  -- 199 : fin de la branche
      from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
    begin
      v_r := public.tresorerie_decouper_interne(p_ligne_achats, v_parts, 'relier');
    exception when sqlstate 'P0001' then
      -- Les parts de la ligne saisie ne se recopient pas (une part sans montant, par exemple) : une phrase propre à « relier », pas celle du découpage.
      get stacked diagnostics v_detail = pg_exception_detail;
      if v_detail = 'parts_invalides' then
        perform public.tresorerie_refuser('relier_parts_invalides', 'Les parts de la ligne saisie ne peuvent pas être recopiées : corrige-les (un montant pour chaque part), puis relie.');
      end if;
      raise;
    end;
    for v_eb in select e.* from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null order by e.rang loop
      v_id := (v_r -> 'parts' -> v_i ->> 'id')::uuid;
      v_i := v_i + 1;
  -- 199 : début de la branche
      v_montant := case when v_eb.regle_le is not null then coalesce(v_eb.montant, v_b.montant_ttc) end;
      update public.tresorerie_echeances
         set regle_le = v_eb.regle_le, coche_le = v_eb.coche_le, coche_par = v_eb.coche_par, moyen = v_eb.moyen,
             delegation = v_eb.delegation, delegation_payee_le = v_eb.delegation_payee_le,
             montant_regle = v_montant, avoir_regle = case when v_montant is not null then v_b.avoir end
       where id = v_id;
  -- 199 : fin de la branche
    end loop;
    v_av := coalesce(v_r -> 'avertissements', '[]'::jsonb);
  end if;

  -- La ligne gardée : urgente si l'une des deux l'était ; figée (une personne a décidé) ; « à confirmer » si les parts ne tombent pas juste.
  update public.tresorerie_lignes
     set urgent = v_a.urgent or v_b.urgent, pont_fige = true,
         a_confirmer = a_confirmer or exists (select 1 from jsonb_array_elements(v_av) x where x ->> 'code' = 'total_different')
   where id = p_ligne_achats;
  -- L'autre ligne : RETIRÉE en direct (même écriture que tresorerie_retirer_ligne, sans l'appeler : elle entrerait et sortirait).
  update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison, retrait_auto = false, pont_fige = true where id = p_ligne_autre;
  perform public.tresorerie_historiser('relier', p_ligne_autre, null, null, null, null,
    jsonb_build_object('archive', false, 'commentaire_retrait', v_b.commentaire_retrait, 'retrait_auto', v_b.retrait_auto, 'pont_fige', v_b.pont_fige),
    jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', false, 'pont_fige', true, 'reliee_a_id', p_ligne_achats));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_achats, v_av) || jsonb_build_object('retiree', p_ligne_autre);
end $$;


-- ------------------------------------------------------------------ 8. La vue des échéances : texte de la 129 ; montant, avoir, montant_signe et sans_montant lisent le montant noté
do $$ begin perform set_config('app.v199_colonnes', (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.tresorerie_v_echeances'::regclass and a.attnum > 0 and not a.attisdropped), false); end $$;
create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur, fo.nom, p.nom, o.nom) as nom,
           coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end) as sens,
           case when l.sens is not null then 'normal'
                else case when l.societe_id is null then 'normal' else s.famille end end as famille,
           case when l.sens is not null then et.salarie
                else case when l.societe_id is null then false else s.salaires end end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
  -- 199 : début de la branche
           v.montant as montant,
           v.avoir as avoir,
           case when v.montant is null then null
                else v.montant
                     * (case when (coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end)) = 'client' then 1 else -1 end)
                     * (case when v.avoir then -1 else 1 end) end as montant_signe,
  -- 199 : fin de la branche
           e.date_lue, e.date_saisie, coalesce(e.date_saisie, e.date_lue) as date_echeance,
           (coalesce(e.date_saisie, e.date_lue) is null) as sans_date,
           date_trunc('month', coalesce(e.date_saisie, e.date_lue)::timestamp)::date as mois_echeance,
           date_trunc('month', e.regle_le::timestamp)::date as mois_reglement,
           e.regle_le, e.coche_le, e.moyen, (e.regle_le is not null) as est_regle,
           e.delegation, e.delegation_payee_le, (e.regle_le is not null or e.delegation_payee_le is not null) as est_solde,
           l.urgent, l.a_confirmer, e.rang, count(*) over (partition by e.ligne_id) as nb_parts,
  -- 199 : début de la branche
           (v.montant is null) as sans_montant
  -- 199 : fin de la branche
      from public.tresorerie_echeances e
      join public.tresorerie_lignes l on l.id = e.ligne_id
      left join public.tresorerie_societes s on s.id = l.societe_id
      left join public.factures f on f.id = l.facture_id
  -- 199 : début de la branche
      -- Payée et montant noté : ce montant et ce sens ; sinon l'expression de la 129, mot pour mot.
      cross join lateral (
        select case when e.regle_le is not null and e.montant_regle is not null then e.montant_regle
                    else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) end as montant,
               case when e.regle_le is not null and e.montant_regle is not null then e.avoir_regle
                    else case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end end as avoir
      ) v
  -- 199 : fin de la branche
      left join public.fournisseurs fo on fo.espace_id = l.espace_id and fo.id = l.fournisseur_id
      left join public.crmsql_personnes p on p.espace_id = l.espace_id and p.id = l.personne_id
      left join public.crmsql_organisations o on o.espace_id = l.espace_id and o.id = l.organisation_id
      left join lateral (
        select coalesce(bool_or(c.code = 'salarie'), false) as salarie
          from (select pe.espace_id, pe.etiquette_id from public.crmsql_personnes_etiquettes pe
                 where l.personne_id is not null and pe.espace_id = l.espace_id and pe.personne_id = l.personne_id and pe.actif
                union all
                select oe.espace_id, oe.etiquette_id from public.crmsql_organisations_etiquettes oe
                 where l.organisation_id is not null and oe.espace_id = l.espace_id and oe.organisation_id = l.organisation_id and oe.actif) lien
          join public.crmsql_etiquettes c on c.espace_id = lien.espace_id and c.id = lien.etiquette_id
      ) et on true
     where e.remplacee_le is null and l.archive_le is null
  ) x;

do $$
begin
  if current_setting('app.v199_colonnes') is distinct from (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.tresorerie_v_echeances'::regclass and a.attnum > 0 and not a.attisdropped) then
    raise exception '199 : les colonnes de tresorerie_v_echeances ont changé : tout est à annuler';
  end if;
end $$;

-- ------------------------------------------------------------------ 9. Les écarts : une ligne des Achats payée dont la facture ne dit plus la même chose
-- Une ligne par ligne d'Achats non retirée qui a au moins une part active payée ET notée, quand le total (parts notées + les autres parts) diffère de la facture,
-- ou quand la pièce est devenue un avoir (ou l'inverse), ou quand la facture n'a plus de montant. On filtre d'abord les lignes, puis on lit les factures (vue lourde).
create or replace view public.tresorerie_v_ecarts_payes with (security_invoker = true) as
-- Une SEULE lecture des parts (une relecture par ligne coûte cher avec la sécurité par ligne) : on regroupe d'abord, on ne garde que les lignes qui ont une part payée et notée, puis on lit les factures.
with parts as (
  select e.ligne_id, count(*)::int as nb_parts,
         sum(e.montant_regle) filter (where e.regle_le is not null) as montant_paye,
         coalesce(sum(e.montant) filter (where e.regle_le is null or e.montant_regle is null), 0) as autres_connues,
         count(*) filter (where (e.regle_le is null or e.montant_regle is null) and e.montant is null) as autres_sans_montant,
         bool_or(e.avoir_regle) filter (where e.regle_le is not null and e.montant_regle is not null) as paye_en_avoir,
         bool_or(not e.avoir_regle) filter (where e.regle_le is not null and e.montant_regle is not null) as paye_en_facture
    from public.tresorerie_echeances e
   where e.remplacee_le is null
   group by e.ligne_id
  having count(*) filter (where e.regle_le is not null and e.montant_regle is not null) > 0
), totaux as (
  select l.id as ligne_id, l.facture_id, p.nb_parts, p.montant_paye,
         case when p.autres_sans_montant > 0 and f.montant_ttc is null then null
              else p.montant_paye + p.autres_connues + p.autres_sans_montant * coalesce(f.montant_ttc, 0) end as total_ligne,
         f.montant_ttc as montant_facture,
         coalesce(case when coalesce(f.type_document = 'avoir', false) then p.paye_en_facture else p.paye_en_avoir end, false) as sens_change
    from parts p
    join public.tresorerie_lignes l on l.id = p.ligne_id and l.origine = 'achats' and l.facture_id is not null and l.archive_le is null
    left join public.factures f on f.id = l.facture_id
)
select t.ligne_id, t.facture_id, t.nb_parts, t.montant_paye, t.total_ligne, t.montant_facture, t.total_ligne - t.montant_facture as ecart, t.sens_change
  from totaux t
 where t.montant_facture is null or t.sens_change or abs(t.total_ligne - t.montant_facture) > 0.005;

-- ------------------------------------------------------------------ 10. La routine : les échéances payées dont le montant n'est pas encore noté (modèle : pont_a_dater / pont_dater, 083)
create or replace function public.tresorerie_pont_a_figer(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont();
begin
  return query
    select l.id, to_char(l.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.tresorerie_lignes l
     where l.origine = 'achats' and l.facture_id is not null and l.archive_le is null
       and (p_apres_le is null or (l.cree_le, l.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
       -- « un montant est sans doute connu » : sans lire la vue factures ; pont_figer revérifie sur la vue.
       and exists (select 1 from public.tresorerie_echeances e where e.ligne_id = l.id and e.remplacee_le is null and e.regle_le is not null and e.montant_regle is null
                    and (e.montant is not null
                         or exists (select 1 from public.factures_scans s where s.facture_id = l.facture_id and s.montant_ttc is not null)
                         or exists (select 1 from public.factures_corrections c where c.facture_id = l.facture_id and c.champ = 'montant_ttc' and c.valeur is not null)))
     order by l.cree_le, l.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

-- Note le montant payé des échéances d'une ligne. « corrigee_apres » : après la coche, la facture a reçu une correction du montant TTC ou du type, un nouveau scan, ou une décision
-- alors qu'elle a plusieurs scans (la décision peut changer le scan affiché). Dans le doute : vrai.
create or replace function public.tresorerie_pont_figer(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_l public.tresorerie_lignes%rowtype; v_e public.tresorerie_echeances%rowtype;
        v_montant numeric; v_avoir boolean; v_coche timestamptz; v_corrigee boolean; v_nb integer := 0; v_corrigees integer := 0;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found or v_l.origine <> 'achats' or v_l.facture_id is null or v_l.archive_le is not null then
    perform public.tresorerie_sortir();
    return jsonb_build_object('ok', true, 'fait', false, 'nb', 0, 'corrigees_apres', 0);
  end if;
  for v_e in select * from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is not null and e.montant_regle is null order by e.rang for update loop
    select j.montant, j.avoir into v_montant, v_avoir from public.tresorerie_montant_du_jour(v_e.id) j;
    continue when v_montant is null;
    v_coche := coalesce(v_e.coche_le, v_e.regle_le::timestamptz);
    v_corrigee :=
      exists (select 1 from public.factures_corrections c where c.facture_id = v_l.facture_id and c.ligne_id is null and c.champ in ('montant_ttc', 'type_document')
                 and coalesce(c.corrige_le, c.cree_le) > v_coche)
      or exists (select 1 from public.factures_scans s where s.facture_id = v_l.facture_id and coalesce(s.copie_le, s.cree_le) > v_coche)
      or (exists (select 1 from public.factures_decisions d where d.facture_id = v_l.facture_id and d.decide_le > v_coche)
          and (select count(*) from public.factures_scans s where s.facture_id = v_l.facture_id) > 1);
    update public.tresorerie_echeances set montant_regle = v_montant, avoir_regle = v_avoir where id = v_e.id;
    perform public.tresorerie_historiser('figer_montant', p_ligne_id, v_e.id, null, null, null, jsonb_build_object('montant_regle', null),
      jsonb_build_object('montant_regle', v_montant, 'avoir_regle', v_avoir, 'corrigee_apres', v_corrigee));
    v_nb := v_nb + 1;
    if v_corrigee then v_corrigees := v_corrigees + 1; end if;
  end loop;
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', v_nb > 0, 'nb', v_nb, 'corrigees_apres', v_corrigees, 'id', p_ligne_id);
end $$;

-- ------------------------------------------------------------------ 11. Droits (comme 082 §6 : retirer tout, donner à porte seulement)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  -- Les objets NEUFS : porte seulement.
  foreach f in array array['public.tresorerie_montant_du_jour(uuid)', 'public.tresorerie_pont_a_figer(timestamptz,uuid,integer)', 'public.tresorerie_pont_figer(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
  execute 'revoke all on public.tresorerie_v_ecarts_payes from public';
  foreach r in array v_roles || array['porte'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.tresorerie_v_ecarts_payes from %I', r); end if;
  end loop;
  grant select on public.tresorerie_v_ecarts_payes to porte;
  -- Les fonctions reprises gardent leurs droits (le droit de porte n'est ni donné ni retiré ici) ; public et les robots n'en ont jamais.
  foreach f in array array['public.tresorerie_garde()', 'public.tresorerie_regler(uuid,date,text)', 'public.tresorerie_remettre_a_payer(uuid)',
                           'public.tresorerie_decouper_interne(uuid,jsonb,text)', 'public.tresorerie_defaire(uuid)', 'public.tresorerie_relier(uuid,uuid)'] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ 12. Mode d'emploi (les colonnes neuves passent à « non » comme toutes celles du module), puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet = 'tresorerie_echeances' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
