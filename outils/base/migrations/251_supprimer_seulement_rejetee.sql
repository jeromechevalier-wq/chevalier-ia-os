-- 251 : ON NE SUPPRIME QU'UNE FACTURE REJETÉE, ET UNE FACTURE SUPPRIMÉE NE GARDE PLUS SON NUMÉRO (décision du propriétaire du 29/12/2026).
-- PAS ENCORE INSTALLÉE. Aucune ligne existante n'est modifiée à l'installation. Aucune table, aucune colonne, aucune vue, aucun « security definer ». Rien n'est jamais effacé.
--
-- Ce que fait ce fichier :
--   1. liberer_numero_facture(facture, qui, qui_id) : la suite de gestes de 250 (la saisie à la main d'un « Oui », puis la fiche qui réclame le numéro, sinon libéré), en un seul endroit.
--   2. factures_decisions_cle_numero (corps de 250) : l'exception « Facture supprimée » disparaît, tout rejet libère le numéro.
--   3. supprimer_facture (206) : refusée si la facture n'est pas rejetée (« rejeter_avant_supprimer ») ; elle ne rejette plus rien elle-même. Le numéro encore gardé (rejet d'avant 250) est libéré.
--   4. remettre_facture (206) : la facture revient REJETÉE, jamais comptée ni « à traiter », même si c'est l'ancienne suppression qui l'avait rejetée ; ensuite « Annuler le rejet » comme pour
--      toute rejetée. Refus (« remise_doublon ») si une autre copie du même numéro compte déjà : elle reste supprimée.
--   5. liberer_numeros_supprimees(essai) : les factures supprimées AVANT 251. Aucun rôle ne l'appelle, ce fichier non plus : scripts/251-rattrapage.sql, avec l'accord écrit du propriétaire.
--      Le rattrapage de 250 ne change pas (il garde le numéro des supprimées).
-- Les bons de livraison (supprimer_bl, remettre_bl) ne changent pas. Un avoir est une facture : même règle.
--
-- Installation : APRÈS 206 et 250. REJEU : après un rejeu de 160, 206, 250 ou 007 (droits) : rejouer 251. Retour arrière : scripts/251-revenir.sql, AVANT 250-revenir et 206-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.supprimer_facture(uuid, text, text, uuid)') is null then
    raise exception '251 demande la migration 206 (supprimer avec trace)';
  end if;
  if to_regprocedure('public.liberer_numero_rejetee(uuid, text, uuid)') is null or to_regprocedure('public.donner_numero_a_la_saisie(uuid, text, uuid)') is null then
    raise exception '251 demande la migration 250 (une facture rejetée libère son numéro)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le numéro d'une facture rejetée : rendu à qui le réclame, sinon libéré
-- Rend : rendue (passé à une autre fiche), liberee, ou rien_a_faire (pas rejetée, ou plus de numéro gardé).
create or replace function public.liberer_numero_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null) returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.donner_numero_a_la_saisie(p_facture_id, p_qui, p_qui_id) then return 'rendue'; end if;
  if public.rendre_cle_facture_rejetee(p_facture_id, p_qui, p_qui_id) = 'rendue' then return 'rendue'; end if;
  if public.liberer_numero_rejetee(p_facture_id, p_qui, p_qui_id) then return 'liberee'; end if;
  return 'rien_a_faire';
end $$;

-- ------------------------------------------------------------------ 2. Après une décision (corps de 250 ; seul le bloc « 251 » change)
create or replace function public.factures_decisions_cle_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.factures_identite%rowtype; v_apres public.factures_identite%rowtype; v_etat text;
begin
  begin
    if new.decision = 'refuser' then
      perform public.liberer_numero_facture(new.facture_id, new.decide_par, new.decide_par_id);   -- 251 : tout rejet, sans exception de motif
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
    raise warning '251 : la clé du numéro n''a pas été recalée après la décision (%)', v_etat;
  end;
  return null;
end $$;

-- ------------------------------------------------------------------ 3. Supprimer : seulement une facture rejetée
create or replace function public.supprimer_facture(p_facture_id uuid, p_raison text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_raison text := nullif(btrim(coalesce(p_raison, '')), ''); v_f record;
begin
  perform public.suppression_exiger_personne(p_qui);
  if char_length(v_raison) > 200 then
    raise exception 'La raison fait 200 caractères au plus' using errcode = 'P0001', detail = 'phrase_invalide';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if exists (select 1 from public.v_achats_supprimes z where z.facture_id = p_facture_id) then
    raise exception 'Cette facture est déjà supprimée' using errcode = 'P0001', detail = 'deja_supprimee';
  end if;
  if public.statut_de_facture(p_facture_id) <> 'refusee' then
    raise exception 'Rejette d''abord cette facture, puis supprime-la' using errcode = 'P0001', detail = 'rejeter_avant_supprimer';
  end if;
  select f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document into v_f from public.factures f where f.id = p_facture_id;
  perform public.liberer_numero_facture(p_facture_id, p_qui, p_qui_id);   -- un rejet d'avant 250 gardait le numéro
  perform public.suppression_ecrire('facture', p_facture_id, 'supprimer', v_raison, false, v_f.fournisseur, v_f.numero, v_f.date_facture, v_f.montant_ttc, null, v_f.type_document);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', false), jsonb_build_object('supprimee', true, 'raison', v_raison));
  return jsonb_build_object('resultat', 'supprimee', 'suivis_en_cours', 0);
end $$;

-- ------------------------------------------------------------------ 4. Remettre : elle revient rejetée
-- Une AUTRE facture du même fournisseur, au même numéro affiché, compte-t-elle ? Même règle que factures_decisions_pas_deux_copies (250) pour une facture déjà rejetée : corriger aux DEUX endroits.
-- La facture doit être visible (son numéro affiché vient de la vue factures).
create or replace function public.facture_autre_copie_compte(p_facture_id uuid) returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_i public.factures_identite%rowtype; v_num text; v_siren text;
begin
  select * into v_i from public.factures_identite where id = p_facture_id;
  if not found then return false; end if;
  if exists (select 1 from public.factures_meme_confirmes c   -- « Oui, c'est la même facture » en vigueur, et l'autre compte
              where c.espace_id = v_i.espace_id and p_facture_id in (c.manuelle_id, c.autre_id)
                and not exists (select 1 from public.factures_meme_defaits x where x.espace_id = c.espace_id and x.confirmation_id = c.id)
                and public.statut_de_facture(case when c.manuelle_id = p_facture_id then c.autre_id else c.manuelle_id end) = 'acceptee') then
    return true;
  end if;
  select k.numero_normalise into v_num from public.factures f cross join lateral public.cles_facture('{}'::jsonb, f.numero) k where f.id = p_facture_id;
  if v_num is null then return false; end if;
  v_siren := coalesce(v_i.fournisseur_siren, (select f.siren from public.fournisseurs f where f.id = v_i.fournisseur_id),
                      (select k.siren from public.cles_lues_facture(p_facture_id) k));
  return exists (
    with c as materialized (
      select o.id from public.factures_identite o
       where o.espace_id = v_i.espace_id and o.id <> p_facture_id
         and (o.fournisseur_id = v_i.fournisseur_id or o.fournisseur_siren = v_siren)
         and (o.numero_normalise = v_num
              or exists (select 1 from public.factures_scans s where s.facture_id = o.id and s.numero_normalise = v_num)
              or exists (select 1 from public.factures_corrections co where co.facture_id = o.id and co.champ = 'numero'))
    )
    select 1 from c
      join public.factures f on f.id = c.id
     cross join lateral public.cles_facture('{}'::jsonb, f.numero) k
     where k.numero_normalise = v_num and public.statut_de_facture(c.id) = 'acceptee'
       and not exists (select 1 from public.factures_meme_refus r
                        where r.espace_id = v_i.espace_id
                          and ((r.manuelle_id = p_facture_id and r.autre_id = c.id) or (r.autre_id = p_facture_id and r.manuelle_id = c.id))));
end $$;

create or replace function public.remettre_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_s record;
begin
  perform public.suppression_exiger_personne(p_qui);
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_s from public.v_achats_supprimes z where z.facture_id = p_facture_id;
  if not found then
    raise exception 'Cette facture n''est pas supprimée' using errcode = 'P0001', detail = 'pas_supprimee';
  end if;
  perform public.suppression_ecrire('facture', p_facture_id, 'remettre', null, false, v_s.fournisseur, v_s.numero, v_s.date_piece, v_s.montant_ttc, null, v_s.type_document);
  -- Contrôle APRÈS l'ajout (elle est de nouveau visible) : un refus défait tout, elle reste supprimée.
  if public.facture_autre_copie_compte(p_facture_id) then
    raise exception 'Une autre copie de cette facture (même fournisseur, même numéro) compte déjà : celle-ci reste supprimée' using errcode = 'P0001', detail = 'remise_doublon';
  end if;
  perform public.liberer_numero_facture(p_facture_id, p_qui, p_qui_id);   -- supprimée avant 251 : elle gardait encore son numéro ; une rejetée ne le garde pas
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', true), jsonb_build_object('supprimee', false));
  return jsonb_build_object('resultat', 'remise', 'retour', 'rejetee');
end $$;

-- ------------------------------------------------------------------ 5. Les supprimées d'avant (jamais appelé par ce fichier)
-- Celles que le rattrapage de 250 laisse de côté : encore supprimées, ou rejetées par l'ancienne suppression.
create or replace function public.liberer_numeros_supprimees(p_essai boolean default true) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_courant(); v_id uuid; v_mot text; v_rendues integer := 0; v_liberees integer := 0; v_detail text;
begin
  if v_espace is null then
    raise exception 'Rattrapage : aucun espace posé' using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  begin
    for v_id in select i.id from public.factures_identite i
                 where i.espace_id = v_espace and i.numero_normalise is not null and public.statut_de_facture(i.id) = 'refusee'
                   and (exists (select 1 from public.v_achats_supprimes z where z.facture_id = i.id)
                        or coalesce((select d.motif_refus from public.factures_decisions d where d.facture_id = i.id order by d.rang desc limit 1), '') like 'Erreur : Facture supprimée%')
                 order by i.id loop
      v_mot := public.liberer_numero_facture(v_id, 'migration', null);
      if v_mot = 'rendue' then v_rendues := v_rendues + 1; elsif v_mot = 'liberee' then v_liberees := v_liberees + 1; end if;
    end loop;
    if coalesce(p_essai, true) then
      raise exception 'Essai : rien n''est gardé' using errcode = 'P0001', detail = 'essai_251';
    end if;
  exception when raise_exception then
    get stacked diagnostics v_detail = pg_exception_detail;
    if v_detail is distinct from 'essai_251' then raise; end if;
  end;
  return jsonb_build_object('essai', coalesce(p_essai, true), 'cles_rendues', v_rendues, 'numeros_liberes', v_liberees);
end $$;

-- ------------------------------------------------------------------ 6. Droits (007 redonne « exécuter » à chaque rejeu)
do $$
declare f text;
begin
  foreach f in array array['liberer_numero_facture(uuid, text, uuid)', 'factures_decisions_cle_numero()', 'supprimer_facture(uuid, text, text, uuid)', 'facture_autre_copie_compte(uuid)',
                           'remettre_facture(uuid, text, uuid)', 'liberer_numeros_supprimees(boolean)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  grant execute on function public.liberer_numero_facture(uuid, text, uuid), public.supprimer_facture(uuid, text, text, uuid), public.facture_autre_copie_compte(uuid),
                            public.remettre_facture(uuid, text, uuid) to porte;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
