-- 160 : UNE COPIE REJETÉE NE COMPTE PLUS (DBL1, 22/12/2026) : l'alerte « même numéro » et la clé du numéro suivent la fiche gardée.
-- PAS ENCORE INSTALLÉE. Installation : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (scripts/160-comptage.sql), dans chaque espace qui a les
-- Achats. Elle N'ÉCRIT DANS AUCUNE LIGNE existante : une vue, un garde-fou, des fonctions, un déclencheur et des droits. Aucune table, aucune colonne, aucun « security definer ».
-- Les fiches DÉJÀ rejetées avant 160 gardent leur clé : le rattrapage est à part (scripts/160-rattrapage.sql), avec l'accord écrit du propriétaire.
--
-- Décisions du propriétaire (22/12/2026) : une facture rejetée, quel que soit le motif, ne compte plus comme doublon ; sur la fiche rejetée, plus d'alerte de même numéro.
--
-- Ce que fait ce fichier :
--   1. v_factures_doublons_possibles (074) : même texte, mêmes 4 colonnes, DEUX conditions de plus : ni la fiche, ni l'autre n'est rejetée. v_factures_doublons_fournisseur et
--      avertissements_correction_facture la lisent : ils suivent sans être redéfinis. Ses droits ne bougent pas (« create or replace view » les garde).
--   2. factures_identite_garde (dernière définition : 143) : corps mot pour mot, un bloc « 160 : début / fin » : sous la marque app.cle_rendue = la facture, la clé du numéro d'une
--      facture REJETÉE peut passer d'une valeur à vide. Rien d'autre.
--   3. fiches_reclamant_cle(facture) : les fiches non rejetées qui RÉCLAMENT la clé de cette facture. RÈGLE RECOPIÉE de la vue de 074 (sans ses conditions de statut) :
--      une correction de cette règle se fait aux DEUX endroits (le test 160 compare les deux).
--   4. rendre_cle_facture_rejetee(facture, qui, qui_id) : la clé d'une rejetée passe à UNE fiche qui la réclame : l'original du rejet s'il la réclame, sinon une fiche dont
--      l'agence est choisie, sinon la plus ancienne, puis l'identifiant. La fiche est recalée par la règle qui existe (factures_recaler_cles « à valider »,
--      recaler_numero_facture_validee « agence choisie »), jamais par une troisième. TOUT OU RIEN (point de reprise) : si la fiche n'a pas reçu la clé, la rejetée garde la
--      sienne. Rend un mot : rendue, pas_reclamee, sans_cle, non_rejetee, cle_non_prise, erreur. Une ligne de journal par fiche (table « factures », action « modification »,
--      apres.quoi), au nom de la personne du rejet.
--   5. Le déclencheur zx_cle_numero (après l'ajout d'une décision) : « refuser » : point 4 ; « rejet_annule » : factures_recaler_cles (la fiche reprend sa clé si elle est libre,
--      sinon elle reste sans clé et c'est ELLE que la vue montre ; jamais reprise à la fiche gardée). Une erreur ici n'empêche JAMAIS le rejet ni son annulation, sauf
--      interblocage, annulation, délai ou verrou (rendus tels quels : l'appelant recommence). Les corps de 113 ne sont pas recopiés ; decider_facture est couvert aussi.
--      « rouverte » : rien à faire, rouvrir_facture (005) recale déjà la clé.
--   6. rattraper_cles_rejetees(essai) : le point 4 pour les fiches déjà rejetées, une par une dans l'ordre des identifiants. Réservée à l'installation : aucun rôle ne l'appelle.
--   7. Droits, un par un.
--
-- VERROUS : la facture rejetée est déjà verrouillée (factures_decisions_garde), puis les fiches candidates dans l'ordre de leur identifiant. Deux personnes qui rejettent au même
-- instant deux fiches du même doublon : un interblocage reste possible ; la base le détecte (40P01), il n'est jamais avalé.
--
-- REJEU : après tout rejeu de 004, 026, 074, 113 ou 143 (ils redéfinissent la vue, le garde-fou ou les fonctions du rejet), ou de 007 (qui redonne « exécuter » sur toutes les
-- fonctions) : rejouer 160, APRÈS 143. Rejouable. Retour arrière : scripts/160-revenir.sql, AVANT 143-revenir et 113-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.statut_de_facture(uuid)') is null or to_regclass('public.v_factures_doublons_possibles') is null then
    raise exception '160 demande la migration 004';
  end if;
  if to_regprocedure('public.cles_lues_facture(uuid)') is null or to_regprocedure('public.factures_recaler_cles(uuid)') is null
     or to_regprocedure('public.corriger_champ(uuid, text, text, text, text, uuid)') is null then
    raise exception '160 demande la migration 074';
  end if;
  if to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null or to_regprocedure('public.annuler_rejet_facture(uuid, text, text, uuid)') is null then
    raise exception '160 demande la migration 113';
  end if;
  if to_regprocedure('public.recaler_numero_facture_validee(uuid)') is null then
    raise exception '160 demande la migration 143';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La vue des doublons de même numéro (074 mot pour mot ; deux conditions « 160 »)
create or replace view public.v_factures_doublons_possibles with (security_invoker = true) as
select i.id as facture_id, k.siren as fournisseur_siren, k.numero_normalise, autre.id as autre_facture_id
from public.factures_identite i
cross join lateral public.cles_lues_facture(i.id) k
join public.factures_identite autre on autre.id <> i.id and autre.numero_normalise = k.numero_normalise
  and (autre.fournisseur_siren = k.siren or (i.fournisseur_id is not null and autre.fournisseur_id = i.fournisseur_id))
where (i.fournisseur_siren, i.numero_normalise) is distinct from (k.siren, k.numero_normalise)
  and public.statut_de_facture(autre.id) <> 'refusee'   -- 160 : une copie rejetée ne compte plus
  and public.statut_de_facture(i.id) <> 'refusee';      -- 160 : une fiche rejetée ne porte plus cette alerte

-- ------------------------------------------------------------------ 2. Le garde-fou de l'identité (corps de 143 mot pour mot ; seul le bloc « 160 » change)
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
        v_correction boolean;   -- 143
        v_cle_rendue boolean;   -- 160
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  -- 143 : début. La correction d'une facture dont l'agence est validée (marque posée par recaler_numero_facture_validee et changer_agence_facture, pour CETTE facture et
  -- cette transaction) : la clé du numéro, l'agence, le fournisseur et le SIREN de la fiche peuvent changer. Jamais le chantier par cette marque.
  v_correction := v_statut = 'acceptee' and coalesce(nullif(current_setting('app.correction_validee', true), ''), '') = old.id::text;
  -- 143 : fin.
  -- 160 : début. La clé du numéro d'une facture REJETÉE passe à la fiche gardée qui la réclame (marque posée par rendre_cle_facture_rejetee, pour CETTE facture et cette
  -- transaction) : UNE seule chose est permise, numero_normalise qui passe d'une valeur à vide ; ni SIREN, ni fournisseur, ni agence, ni chantier.
  v_cle_rendue := v_statut = 'refusee' and coalesce(nullif(current_setting('app.cle_rendue', true), ''), '') = old.id::text
                  and old.numero_normalise is not null and new.numero_normalise is null
                  and (new.fournisseur_siren, new.fournisseur_id, new.etablissement_id) is not distinct from (old.fournisseur_siren, old.fournisseur_id, old.etablissement_id);
  -- 160 : fin.
  if v_statut <> 'a_valider' then
    if ((new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
        is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id) and not v_correction and not v_cle_rendue)   -- 143 : « and not v_correction » ; 160 : « and not v_cle_rendue »
       or (new.chantier_id is distinct from old.chantier_id and not v_lien) then
      raise exception 'Facture déjà décidée : son identité (fournisseur, numéro, agence, chantier) ne change plus (la réouverture passe par rouvrir_facture)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif new.archive_le is distinct from old.archive_le then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 3. Qui réclame la clé de cette facture ?
-- Le premier tri (un scan de ce numéro, ou un numéro corrigé) évite de calculer les clés lues de toutes les fiches à chaque rejet ; la règle elle-même est celle de la vue.
-- L'espace est écrit dans la requête (REGLES.md, règle de 146) : le rattrapage est joué par un compte qui peut passer outre la sécurité par ligne.
create or replace function public.fiches_reclamant_cle(p_facture_id uuid) returns table(facture_id uuid)
language sql stable
set search_path = public, pg_temp as $$
  with r as materialized (
    select x.id, x.espace_id, x.fournisseur_siren, x.fournisseur_id, x.numero_normalise
      from public.factures_identite x where x.id = p_facture_id and x.numero_normalise is not null
  ), c as materialized (
    select i.id, i.fournisseur_siren, i.fournisseur_id, i.numero_normalise
      from r join public.factures_identite i on i.id <> r.id and i.espace_id = r.espace_id
     where exists (select 1 from public.factures_scans s where s.facture_id = i.id and s.numero_normalise = r.numero_normalise)
        or exists (select 1 from public.factures_corrections co where co.facture_id = i.id and co.champ = 'numero')
  )
  select i.id
    from r cross join c i cross join lateral public.cles_lues_facture(i.id) k
   where r.numero_normalise = k.numero_normalise
     and (r.fournisseur_siren = k.siren or (i.fournisseur_id is not null and r.fournisseur_id = i.fournisseur_id))
     and (i.fournisseur_siren, i.numero_normalise) is distinct from (k.siren, k.numero_normalise)
     and public.statut_de_facture(i.id) <> 'refusee'
$$;

-- ------------------------------------------------------------------ 4. La clé d'une facture rejetée passe à la fiche gardée
create or replace function public.rendre_cle_facture_rejetee(p_facture_id uuid, p_qui text, p_qui_id uuid default null) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_r public.factures_identite%rowtype;
  v_avant public.factures_identite%rowtype;
  v_apres public.factures_identite%rowtype;
  v_ids uuid[]; v_f uuid; v_original uuid;
  v_etat text; v_detail text;
begin
  select * into v_r from public.factures_identite where id = p_facture_id for update;
  if not found or public.statut_de_facture(p_facture_id) <> 'refusee' then return 'non_rejetee'; end if;
  if v_r.numero_normalise is null then return 'sans_cle'; end if;
  begin
    -- Les candidates, verrouillées dans l'ordre de leur identifiant, puis relues : l'une a pu changer pendant l'attente du verrou.
    select array_agg(x.facture_id order by x.facture_id) into v_ids from public.fiches_reclamant_cle(p_facture_id) x;
    if v_ids is null then return 'pas_reclamee'; end if;
    perform 1 from public.factures_identite i where i.id = any (v_ids) order by i.id for update;
    select d.original_id into v_original from public.factures_decisions d where d.facture_id = p_facture_id order by d.rang desc limit 1;
    select i.id into v_f
      from public.fiches_reclamant_cle(p_facture_id) x join public.factures_identite i on i.id = x.facture_id
     where i.id = any (v_ids)
     order by coalesce(i.id = v_original, false) desc, (public.statut_de_facture(i.id) = 'acceptee') desc, i.cree_le, i.id
     limit 1;
    if v_f is null then return 'pas_reclamee'; end if;
    select * into v_avant from public.factures_identite where id = v_f;

    perform set_config('app.cle_rendue', p_facture_id::text, true);
    update public.factures_identite set numero_normalise = null where id = p_facture_id;
    perform set_config('app.cle_rendue', '', true);
    if public.statut_de_facture(v_f) = 'acceptee' then
      perform public.recaler_numero_facture_validee(v_f);
    else
      perform public.factures_recaler_cles(v_f);
    end if;

    -- Les deux fonctions sortent SANS erreur quand la clé est prise ou quand rien ne change : on contrôle que la fiche a REÇU la clé, sinon tout est défait.
    select * into v_apres from public.factures_identite where id = v_f;
    if v_apres.numero_normalise is distinct from v_r.numero_normalise
       or (v_apres.fournisseur_siren, v_apres.numero_normalise) is not distinct from (v_avant.fournisseur_siren, v_avant.numero_normalise) then
      raise exception 'La fiche gardée n''a pas pris la clé' using errcode = 'P0001', detail = 'cle_non_prise';
    end if;

    perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
      jsonb_build_object('fournisseur_siren', v_r.fournisseur_siren, 'numero_normalise', v_r.numero_normalise),
      jsonb_build_object('quoi', 'clé du numéro rendue à la fiche gardée', 'fournisseur_siren', v_r.fournisseur_siren, 'numero_normalise', null, 'autre_facture_id', v_f));
    perform public.journaliser_modification('factures', v_f, 'modification', p_qui, p_qui_id,
      jsonb_build_object('fournisseur_siren', v_avant.fournisseur_siren, 'numero_normalise', v_avant.numero_normalise),
      jsonb_build_object('quoi', 'clé du numéro reçue d''une facture rejetée', 'fournisseur_siren', v_apres.fournisseur_siren, 'numero_normalise', v_apres.numero_normalise,
                         'autre_facture_id', p_facture_id));
    return 'rendue';
  exception when others then
    -- Point de reprise : la rejetée a de nouveau sa clé, la fiche gardée la sienne, la marque est effacée.
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    if v_etat = 'P0001' and v_detail = 'cle_non_prise' then return 'cle_non_prise'; end if;
    raise warning '160 : la clé du numéro n''a pas été rendue (%)', v_etat;
    return 'erreur';
  end;
end $$;

-- ------------------------------------------------------------------ 5. Après une décision
create or replace function public.factures_decisions_cle_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.factures_identite%rowtype; v_apres public.factures_identite%rowtype; v_etat text;
begin
  begin
    if new.decision = 'refuser' then
      perform public.rendre_cle_facture_rejetee(new.facture_id, new.decide_par, new.decide_par_id);
    elsif new.decision = 'rejet_annule' then
      select * into v_avant from public.factures_identite where id = new.facture_id;
      perform public.factures_recaler_cles(new.facture_id);
      select * into v_apres from public.factures_identite where id = new.facture_id;
      if (v_apres.fournisseur_siren, v_apres.numero_normalise) is distinct from (v_avant.fournisseur_siren, v_avant.numero_normalise) then
        perform public.journaliser_modification('factures', new.facture_id, 'modification', new.decide_par, new.decide_par_id,
          jsonb_build_object('fournisseur_siren', v_avant.fournisseur_siren, 'numero_normalise', v_avant.numero_normalise),
          jsonb_build_object('quoi', 'clé du numéro reprise après l''annulation du rejet', 'fournisseur_siren', v_apres.fournisseur_siren, 'numero_normalise', v_apres.numero_normalise));
      end if;
    end if;
  exception when others then
    -- Le rejet (ou son annulation) est gardé, la clé reste où elle était. Un rôle qui n'a pas le droit d'appeler ces fonctions (robot) arrive ici aussi.
    get stacked diagnostics v_etat = returned_sqlstate;
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    raise warning '160 : la clé du numéro n''a pas été recalée après la décision (%)', v_etat;
  end;
  return null;
end $$;
drop trigger if exists zx_cle_numero on public.factures_decisions;
create trigger zx_cle_numero after insert on public.factures_decisions for each row
  when (new.decision in ('refuser', 'rejet_annule')) execute function public.factures_decisions_cle_numero();

-- ------------------------------------------------------------------ 6. Le rattrapage (jamais appelé par ce fichier : scripts/160-rattrapage.sql, avec l'accord écrit du propriétaire)
-- L'essai FAIT le travail puis le défait (point de reprise) : ses nombres sont ceux de l'écriture. Réponse : des nombres seulement.
create or replace function public.rattraper_cles_rejetees(p_essai boolean default true) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_courant(); v_id uuid; v_mot text; v_vues integer := 0; v_rendues integer := 0; v_non_prises integer := 0; v_erreurs integer := 0; v_detail text;
begin
  if v_espace is null then
    raise exception 'Rattrapage : aucun espace posé' using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  begin
    for v_id in select i.id from public.factures_identite i
                 where i.espace_id = v_espace   -- l'espace, explicitement (règle de 146)
                   and i.numero_normalise is not null and public.statut_de_facture(i.id) = 'refusee' order by i.id loop
      v_mot := public.rendre_cle_facture_rejetee(v_id, 'migration', null);
      if v_mot in ('rendue', 'cle_non_prise', 'erreur') then v_vues := v_vues + 1; end if;
      if v_mot = 'rendue' then v_rendues := v_rendues + 1;
      elsif v_mot = 'cle_non_prise' then v_non_prises := v_non_prises + 1;
      elsif v_mot = 'erreur' then v_erreurs := v_erreurs + 1;
      end if;
    end loop;
    if coalesce(p_essai, true) then
      raise exception 'Essai : rien n''est gardé' using errcode = 'P0001', detail = 'essai_160';
    end if;
  exception when raise_exception then
    get stacked diagnostics v_detail = pg_exception_detail;
    if v_detail is distinct from 'essai_160' then raise; end if;
  end;
  return jsonb_build_object('essai', coalesce(p_essai, true), 'rejetees_avec_cle_reclamee', v_vues, 'cles_rendues', v_rendues,
                            'laissees', jsonb_build_object('cle_non_prise', v_non_prises, 'erreur', v_erreurs));
end $$;

-- ------------------------------------------------------------------ 7. Droits (posés un par un : 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu)
do $$
declare f text;
begin
  foreach f in array array['fiches_reclamant_cle(uuid)', 'rendre_cle_facture_rejetee(uuid, text, uuid)', 'factures_decisions_cle_numero()', 'rattraper_cles_rejetees(boolean)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  -- Appelées par le déclencheur, avec les droits de la personne qui rejette.
  grant execute on function public.fiches_reclamant_cle(uuid), public.rendre_cle_facture_rejetee(uuid, text, uuid) to porte;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
