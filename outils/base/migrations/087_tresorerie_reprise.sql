-- 087 : Trésorerie, PR 10 : la REPRISE DU CLASSEUR (le tableau Excel que le client tient aujourd'hui). PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une
-- sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu. Prérequis : 082 à 085 (module Trésorerie). APRÈS UN REJEU DE 082, 083 OU 084 : REJOUER 087 (ils reposent la liste des actions
-- de l'historique sans « reprise »). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--
-- Ce que fait ce fichier :
--   1. Une colonne sur tresorerie_lignes : cle_reprise (la clé stable d'une ligne reprise du classeur : société + numéro, ou société + montant + date). Index unique par espace : c'est ce qui
--      permet de REJOUER la reprise (le jour J) sans créer de doublon. Réservée à l'origine « reprise » (la valeur existait déjà dans la liste fermée des origines depuis 082).
--   2. La liste des actions de l'historique : « reprise » de plus.
--   3. tresorerie_reprise_nom (le nom simplifié sans accents) et tresorerie_reprise_appliquer(lot, à_blanc) : la reprise d'un LOT (un fichier de lignes propres fabriqué par le programme de lecture du classeur). UNE transaction, un verrou par espace
--      (deux reprises ne se croisent pas : l'état est relu APRÈS le verrou). Pour chaque ligne : déjà reprise (même clé) = on n'y touche JAMAIS, on note seulement ce qui diffère ; déjà
--      présente (même société et même numéro, saisie à la main ou ailleurs) = on n'y touche pas non plus ; sinon la société est retrouvée par son nom simplifié (ou créée) et la ligne, son échéance
--      et sa ligne d'historique sont écrites. Une ligne payée reçoit la date du classeur comme date de paiement et une « case cochée » à cette date (jamais à l'instant de la reprise : le solde
--      calculé de la Prévision ne compte que les paiements cochés APRÈS le solde tapé). À BLANC : fait exactement les mêmes choix, n'écrit RIEN (marche en lecture seule) et dit ce qui serait fait.
--   4. tresorerie_reprise_annuler(lot, raison) : le retour. Retire (jamais ne supprime : « Remettre la ligne » les rend) les lignes d'un lot que personne n'a touchées depuis ; les lignes déjà
--      modifiées par une personne sont gardées et comptées. Les sociétés créées par la reprise restent (elles se réunissent ou se renomment dans l'écran « Sociétés »).
--   Elles sont ouvertes au rôle de la porte seulement ; la base vérifie la voie « écran » et la liste des personnes (tresorerie_entrer). Le SERVEUR réserve en plus ces gestes à la personne qui
--   administre l'espace.
--
-- Refus (P0001, « detail ») : ceux de 082 à 085, plus confirmation_obligatoire (la phrase ne porte pas le bon nombre de lignes), reprise_invalide (lot mal formé), reprise_totaux (les totaux écrits ne sont pas ceux des lignes), reprise_introuvable (annulation d'un lot
-- inconnu), raison_obligatoire. Prouvée par le test 87_tresorerie_reprise.sql. Retour arrière : scripts/087-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_entrer_copie()') is null or to_regclass('public.tresorerie_copies') is null
     or not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tresorerie_pont_generer') then
    raise exception '087 demande les migrations 082 à 085 (module Trésorerie)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La clé de reprise
alter table public.tresorerie_lignes add column if not exists cle_reprise text;
comment on column public.tresorerie_lignes.cle_reprise is 'Clé stable d''une ligne reprise du classeur (origine « reprise ») : sert à rejouer la reprise sans doublon. Jamais écrite par une personne.';
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_cle_reprise_valide;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_cle_reprise_valide check (cle_reprise is null or (origine = 'reprise' and cle_reprise ~ '^[0-9a-f]{16,64}$'));
create unique index if not exists tresorerie_lignes_cle_reprise_unique on public.tresorerie_lignes (espace_id, cle_reprise) where cle_reprise is not null;

-- ------------------------------------------------------------------ 2. La liste des actions de l'historique
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue'', '
  '''fusionner_societes'', ''modifier_repetition'', ''generer_ligne'', ''reprise''])');

-- ------------------------------------------------------------------ 3 bis. Le nom simplifié d'une société, ACCENTS RETIRÉS (tresorerie_nom_simple de 082 les perd : « Société » et « Societe » ne se retrouveraient pas)
create or replace function public.tresorerie_reprise_nom(p text) returns text
language sql immutable
set search_path = public, pg_temp as $$ select public.tresorerie_nom_simple(translate(translate(coalesce(p, ''), 'ÀÂÄÁÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÝŸÇÑŒÆ', 'AAAAAAEEEEIIIIOOOOOUUUUYYCNOA'), 'àâäáãåéèêëíìîïóòôöõúùûüýÿçñœæ', 'aaaaaaeeeeiiiiooooouuuuyycnoa')) $$;

-- ------------------------------------------------------------------ 3. La reprise d'un lot
-- p_confirmation : la phrase recopiée par la personne ; la BASE la compare à « REPRENDRE <n> LIGNES », n = le nombre de lignes RÉELLEMENT écrites (pas celui du fichier). Écart = refus et
-- TOUT est défait (la fonction est une seule instruction : une erreur annule ses écritures). À blanc : jamais de phrase, rien n'est écrit.
drop function if exists public.tresorerie_reprise_appliquer(jsonb, boolean);   -- l'ancienne forme à deux paramètres (jamais installée en production)
create or replace function public.tresorerie_reprise_appliquer(p_lot jsonb, p_a_blanc boolean default false, p_confirmation text default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.tresorerie_entrer();
  v_espace text := public.espace_courant();
  v_empreinte text;
  v_lot text;
  v_l jsonb;
  v_cle text;
  v_nom text;
  v_simple text;
  v_numero text;
  v_sens text;
  v_etat text;
  v_regle date;
  v_avoir boolean;
  v_moyen text;
  v_centimes bigint;
  v_signe integer;
  v_ex record;
  v_ech record;
  v_champs jsonb;
  v_soc uuid;
  v_soc_sens text;
  v_lid uuid;
  v_eid uuid;
  v_nouvelles integer := 0; v_deja integer := 0; v_presentes integer := 0; v_creees integer := 0; v_conflits integer := 0;
  v_retirees_annul integer := 0; v_retirees_main integer := 0;
  v_a_payer bigint := 0; v_a_recevoir bigint := 0; v_deleg bigint := 0; v_payees integer := 0;
  v_t_payer bigint := 0; v_t_recevoir bigint := 0; v_t_deleg bigint := 0;
  v_diff jsonb := '[]'::jsonb; v_details jsonb := '[]'::jsonb;
  v_nouveaux_sens jsonb := '{}'::jsonb;      -- nom simplifié → sens, pour les sociétés que CE lot crée (à blanc comme pour de vrai : mêmes choix)
  v_soc_conflits text[] := array[]::text[];  -- les sociétés (noms simplifiés) dont le sens du fichier n'est pas celui de la fiche
  v_n integer;
begin
  -- Verrou par espace : deux reprises (ou une reprise et une annulation) ne se croisent pas. TOUT ce qui suit est relu après lui.
  perform pg_advisory_xact_lock(hashtextextended('tresorerie_reprise:' || coalesce(v_espace, ''), 0));

  -- 1. La forme du lot (le serveur la contrôle déjà : la base ne croit personne).
  if p_lot is null or jsonb_typeof(p_lot) <> 'object' or jsonb_typeof(p_lot -> 'lignes') <> 'array' or jsonb_typeof(p_lot -> 'totaux') <> 'object'
     or coalesce(p_lot ->> 'empreinte', '') !~ '^[0-9a-f]{64}$' then
    perform public.tresorerie_refuser('reprise_invalide', 'Le fichier de reprise n''est pas valide');
  end if;
  v_n := jsonb_array_length(p_lot -> 'lignes');
  if v_n < 1 or v_n > 5000 then perform public.tresorerie_refuser('reprise_invalide', 'Le fichier de reprise n''est pas valide'); end if;
  v_empreinte := p_lot ->> 'empreinte';
  v_lot := substr(v_empreinte, 1, 12);
  for v_l in select value from jsonb_array_elements(p_lot -> 'lignes') loop
    if jsonb_typeof(v_l) <> 'object'
       or coalesce(v_l ->> 'cle', '') !~ '^[0-9a-f]{16,64}$'
       or jsonb_typeof(v_l -> 'societe') <> 'string' or char_length(btrim(v_l ->> 'societe')) not between 1 and 200 or (v_l ->> 'societe') <> btrim(v_l ->> 'societe')
       or coalesce(v_l ->> 'sens', '') not in ('client', 'fournisseur')
       or coalesce(v_l ->> 'etat', '') not in ('a_payer', 'paye', 'delegation')
       or jsonb_typeof(v_l -> 'montant') <> 'number' or coalesce(v_l ->> 'montant', '') !~ '^[0-9]{1,12}$'
       or jsonb_typeof(v_l -> 'avoir') <> 'boolean'
       or coalesce(jsonb_typeof(v_l -> 'numero'), 'absent') not in ('string', 'null')
       or (jsonb_typeof(v_l -> 'moyen') = 'string' and (v_l ->> 'moyen') not in ('virement', 'prelevement', 'cb', 'cheque', 'traite'))
       or coalesce(jsonb_typeof(v_l -> 'moyen'), 'absent') not in ('string', 'null')
       or (jsonb_typeof(v_l -> 'date_piece') = 'string' and (v_l ->> 'date_piece') !~ '^\d{4}-\d{2}-\d{2}$')
       or (jsonb_typeof(v_l -> 'echeance') = 'string' and (v_l ->> 'echeance') !~ '^\d{4}-\d{2}-\d{2}$')
       or (jsonb_typeof(v_l -> 'regle_le') = 'string' and (v_l ->> 'regle_le') !~ '^\d{4}-\d{2}-\d{2}$')
       or ((v_l ->> 'etat') = 'paye') <> coalesce(jsonb_typeof(v_l -> 'regle_le') = 'string', false) then
      perform public.tresorerie_refuser('reprise_invalide', 'Le fichier de reprise n''est pas valide');
    end if;
    -- Les totaux : recalculés des lignes (client + facture = à recevoir ; avoir inverse ; délégation à part ; les lignes payées hors totaux).
    if (v_l ->> 'etat') <> 'paye' then
      v_centimes := (v_l ->> 'montant')::bigint;
      v_signe := (case when v_l ->> 'sens' = 'client' then 1 else -1 end) * (case when (v_l ->> 'avoir')::boolean then -1 else 1 end);
      if v_l ->> 'etat' = 'delegation' then v_t_deleg := v_t_deleg + v_centimes;
      elsif v_signe > 0 then v_t_recevoir := v_t_recevoir + v_centimes;
      else v_t_payer := v_t_payer + v_centimes; end if;
    end if;
  end loop;
  if (p_lot -> 'totaux' ->> 'a_payer') is distinct from v_t_payer::text or (p_lot -> 'totaux' ->> 'a_recevoir') is distinct from v_t_recevoir::text
     or (p_lot -> 'totaux' ->> 'delegation') is distinct from v_t_deleg::text or (p_lot -> 'totaux' ->> 'nb') is distinct from v_n::text then
    perform public.tresorerie_refuser('reprise_totaux', 'Les totaux du fichier ne sont pas ceux de ses lignes');
  end if;

  -- 2. Les lignes, dans l'ordre du fichier. Une ligne est : déjà reprise (rien), retirée par une annulation (rien), déjà présente (rien), en conflit de sens (rien : jamais à l'envers) ou NOUVELLE.
  for v_l in select value from jsonb_array_elements(p_lot -> 'lignes') loop
    v_cle := v_l ->> 'cle';
    v_nom := v_l ->> 'societe';
    v_simple := public.tresorerie_reprise_nom(v_nom);
    v_numero := nullif(btrim(coalesce(v_l ->> 'numero', '')), '');
    v_sens := v_l ->> 'sens';
    v_etat := v_l ->> 'etat';
    v_avoir := (v_l ->> 'avoir')::boolean;
    v_moyen := nullif(v_l ->> 'moyen', '');
    v_regle := nullif(v_l ->> 'regle_le', '')::date;
    v_centimes := (v_l ->> 'montant')::bigint;

    -- Déjà reprise (même clé) : on n'y touche JAMAIS (rejouer la reprise ne met rien à jour) ; on dit seulement ce qui diffère.
    select l.id, l.montant_ttc, l.archive_le, l.numero, s.nom as societe into v_ex
      from public.tresorerie_lignes l join public.tresorerie_societes s on s.id = l.societe_id where l.cle_reprise = v_cle;
    if found then
      if v_ex.archive_le is not null then
        -- Retirée : par une ANNULATION de reprise (c'est dit à part : « Remettre la ligne » la rend) ou par une personne.
        if exists (select 1 from public.tresorerie_historique h where h.ligne_id = v_ex.id and h.action = 'retirer' and h.apres ? 'reprise_annulee') then v_retirees_annul := v_retirees_annul + 1;
        else v_retirees_main := v_retirees_main + 1; end if;
        if jsonb_array_length(v_details) < 200 then
          v_details := v_details || jsonb_build_object('genre', case when exists (select 1 from public.tresorerie_historique h where h.ligne_id = v_ex.id and h.action = 'retirer' and h.apres ? 'reprise_annulee') then 'retiree_annulation' else 'retiree_a_la_main' end,
                                                       'societe', v_ex.societe, 'numero', v_ex.numero);
        end if;
        continue;
      end if;
      v_deja := v_deja + 1;
      v_champs := '[]'::jsonb;
      if v_ex.montant_ttc is distinct from (v_centimes::numeric / 100) then
        v_champs := v_champs || jsonb_build_object('champ', 'montant', 'base', to_char(v_ex.montant_ttc, 'FM999999999990.00'), 'fichier', to_char(v_centimes::numeric / 100, 'FM999999999990.00'));
      end if;
      select count(*)::int as n, min(e.date_saisie) as echeance, bool_or(e.regle_le is not null) as payee into v_ech from public.tresorerie_echeances e where e.ligne_id = v_ex.id and e.remplacee_le is null;
      if v_ech.n = 1 and v_ech.echeance is distinct from nullif(v_l ->> 'echeance', '')::date then
        v_champs := v_champs || jsonb_build_object('champ', 'echeance', 'base', coalesce(v_ech.echeance::text, ''), 'fichier', coalesce(v_l ->> 'echeance', ''));
      end if;
      if coalesce(v_ech.payee, false) is distinct from (v_etat = 'paye') then
        v_champs := v_champs || jsonb_build_object('champ', 'paiement', 'base', case when coalesce(v_ech.payee, false) then 'payée' else 'à payer' end, 'fichier', case when v_etat = 'paye' then 'payée' else 'à payer' end);
      end if;
      if jsonb_array_length(v_champs) > 0 and jsonb_array_length(v_diff) < 200 then
        v_diff := v_diff || jsonb_build_object('cle', v_cle, 'societe', v_ex.societe, 'numero', v_ex.numero, 'champs', v_champs);
      end if;
      continue;
    end if;

    -- Déjà présente sous une autre forme (même société, même numéro, même sens facture/avoir : saisie à la main) : on n'y touche pas non plus.
    if v_numero is not null and exists (select 1 from public.tresorerie_lignes l join public.tresorerie_societes s on s.id = l.societe_id
                                         where l.archive_le is null and public.tresorerie_reprise_nom(s.nom) = v_simple and lower(btrim(l.numero)) = lower(v_numero) and l.avoir = v_avoir) then
      v_presentes := v_presentes + 1;
      if jsonb_array_length(v_details) < 200 then v_details := v_details || jsonb_build_object('genre', 'presente', 'societe', v_nom, 'numero', v_numero); end if;
      continue;
    end if;

    -- La société : retrouvée par son nom simplifié, ou créée. Le SENS de la fiche fait foi (il fixe le signe de la ligne) : un fichier qui dit l'inverse n'est JAMAIS repris à l'envers.
    v_soc := null; v_soc_sens := null;
    select s.id, s.sens into v_soc, v_soc_sens from public.tresorerie_societes s where s.archive_le is null and public.tresorerie_reprise_nom(s.nom) = v_simple order by s.cree_le, s.id limit 1;
    if v_soc is null and v_nouveaux_sens ? v_simple then v_soc_sens := v_nouveaux_sens ->> v_simple; end if;   -- créée plus haut dans ce lot (à blanc : seulement notée)
    if v_soc_sens is not null and v_soc_sens is distinct from v_sens then
      v_conflits := v_conflits + 1;
      if not (v_simple = any (v_soc_conflits)) then v_soc_conflits := v_soc_conflits || v_simple; end if;
      if jsonb_array_length(v_details) < 200 then v_details := v_details || jsonb_build_object('genre', 'conflit_sens', 'societe', v_nom, 'numero', v_numero, 'sens_fiche', v_soc_sens, 'sens_fichier', v_sens); end if;
      continue;
    end if;
    if v_soc is null and not (v_nouveaux_sens ? v_simple) then
      v_creees := v_creees + 1;
      v_nouveaux_sens := v_nouveaux_sens || jsonb_build_object(v_simple, v_sens);
      if not p_a_blanc then
        insert into public.tresorerie_societes (nom, sens, famille, salaires) values (v_nom, v_sens, 'normal', false) returning id into v_soc;
        perform public.tresorerie_historiser('creer_societe', null, null, v_soc, null, null, null, jsonb_build_object('nom', v_nom, 'sens', v_sens, 'origine', 'reprise', 'lot', v_lot));
      end if;
    end if;

    v_nouvelles := v_nouvelles + 1;
    if v_etat = 'paye' then v_payees := v_payees + 1;
    else
      v_signe := (case when v_sens = 'client' then 1 else -1 end) * (case when v_avoir then -1 else 1 end);
      if v_etat = 'delegation' then v_deleg := v_deleg + v_centimes;
      elsif v_signe > 0 then v_a_recevoir := v_a_recevoir + v_centimes;
      else v_a_payer := v_a_payer + v_centimes; end if;
    end if;
    if p_a_blanc then continue; end if;

    insert into public.tresorerie_lignes (societe_id, numero, date_piece, montant_ttc, avoir, origine, cle_reprise)
    values (v_soc, v_numero, nullif(v_l ->> 'date_piece', '')::date, v_centimes::numeric / 100, v_avoir, 'reprise', v_cle) returning id into v_lid;
    insert into public.tresorerie_echeances (ligne_id, rang, date_saisie, moyen, regle_le, coche_le, coche_par, delegation)
    values (v_lid, 1, nullif(v_l ->> 'echeance', '')::date, v_moyen, v_regle,
            case when v_regle is null then null else least(clock_timestamp(), ((v_regle + time '12:00') at time zone 'Europe/Paris')) end,
            case when v_regle is null then null else v_qui end,
            v_etat = 'delegation')
    returning id into v_eid;
    perform public.tresorerie_historiser('reprise', v_lid, v_eid, v_soc, null, null, null,
      jsonb_build_object('lot', v_lot, 'cle', v_cle, 'source', v_l ->> 'source', 'etat', v_etat, 'montant_ttc', v_centimes::numeric / 100, 'avoir', v_avoir, 'numero', v_numero,
                         'date_piece', v_l ->> 'date_piece', 'date_echeance', v_l ->> 'echeance', 'regle_le', v_l ->> 'regle_le', 'moyen', v_moyen));
  end loop;

  -- 3. La phrase de confirmation porte le nombre de lignes RÉELLEMENT écrites : si elle n'est pas la bonne, le refus défait tout ce qui vient d'être écrit.
  if not coalesce(p_a_blanc, false) and p_confirmation is distinct from ('REPRENDRE ' || v_nouvelles || ' LIGNES') then
    perform public.tresorerie_refuser('confirmation_obligatoire', 'La phrase de confirmation n''est pas la bonne');
  end if;

  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'a_blanc', coalesce(p_a_blanc, false), 'lot', v_lot, 'nb', v_n, 'nouvelles', v_nouvelles, 'deja', v_deja, 'presentes', v_presentes,
    'societes_creees', v_creees, 'conflits_sens', v_conflits, 'societes_sens_different', cardinality(v_soc_conflits),
    'retirees_annulation', v_retirees_annul, 'retirees_a_la_main', v_retirees_main,
    'totaux_nouvelles', jsonb_build_object('a_payer', v_a_payer, 'a_recevoir', v_a_recevoir, 'delegation', v_deleg, 'nb_payees', v_payees),
    'differences', v_diff, 'details', v_details);
end $$;

-- ------------------------------------------------------------------ 4. Le retour : retirer les lignes d'un lot que personne n'a touchées
create or replace function public.tresorerie_reprise_annuler(p_lot text, p_raison text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.tresorerie_entrer();
  v_espace text := public.espace_courant();
  v_raison text := btrim(coalesce(p_raison, ''));
  v_l public.tresorerie_lignes%rowtype;
  v_retirees integer := 0; v_touchees integer := 0; v_deja integer := 0;
begin
  if v_raison = '' then perform public.tresorerie_refuser('raison_obligatoire', 'Dis pourquoi tu annules cette reprise'); end if;
  if char_length(v_raison) > 500 then v_raison := substr(v_raison, 1, 500); end if;
  if coalesce(p_lot, '') !~ '^[0-9a-f]{12}$' then perform public.tresorerie_refuser('reprise_introuvable', 'Cette reprise est introuvable'); end if;
  perform pg_advisory_xact_lock(hashtextextended('tresorerie_reprise:' || coalesce(v_espace, ''), 0));
  if not exists (select 1 from public.tresorerie_historique h where h.action = 'reprise' and h.apres ->> 'lot' = p_lot) then
    perform public.tresorerie_refuser('reprise_introuvable', 'Cette reprise est introuvable');
  end if;
  for v_l in select l.* from public.tresorerie_lignes l
              where exists (select 1 from public.tresorerie_historique h where h.ligne_id = l.id and h.action = 'reprise' and h.apres ->> 'lot' = p_lot)
              order by l.cree_le, l.id for update loop
    if v_l.archive_le is not null then v_deja := v_deja + 1; continue; end if;
    -- Une ligne qu'une personne a touchée depuis (date changée, payée, corrigée, retirée puis remise…) est GARDÉE : on ne défait jamais le travail de quelqu'un.
    if exists (select 1 from public.tresorerie_historique h where h.ligne_id = v_l.id and h.action <> 'reprise') then v_touchees := v_touchees + 1; continue; end if;
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison, retrait_auto = false, pont_fige = true where id = v_l.id;
    perform public.tresorerie_historiser('retirer', v_l.id, null, null, null, null,
      jsonb_build_object('archive', false, 'commentaire_retrait', v_l.commentaire_retrait, 'retrait_auto', v_l.retrait_auto, 'pont_fige', v_l.pont_fige),
      jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', false, 'pont_fige', true, 'reprise_annulee', p_lot));
    v_retirees := v_retirees + 1;
  end loop;
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'lot', p_lot, 'retirees', v_retirees, 'touchees', v_touchees, 'deja_retirees', v_deja);
end $$;

-- ------------------------------------------------------------------ 5. Droits (comme 084 §8 : retirer tout, donner à porte seulement)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre et mode d'emploi (la colonne neuve passe à « non » comme toutes celles du module)
select public.structure_debut();
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données.'
 where objet like 'tresorerie\_%';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet like 'tresorerie\_%' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
