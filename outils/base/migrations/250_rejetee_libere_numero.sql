-- 250 : UNE FACTURE REJETÉE LIBÈRE TOUJOURS SON NUMÉRO, ET JAMAIS DEUX COPIES QUI COMPTENT APRÈS UN REJET.
-- PAS ENCORE INSTALLÉE. Aucune ligne existante n'est modifiée à l'installation. Aucune table, aucune colonne, aucune vue, aucun « security definer ». Rien n'est supprimé.
--
-- Le défaut : 160 ne faisait passer la clé du numéro d'une rejetée que si une autre fiche la RÉCLAMAIT au moment du rejet. Sinon la rejetée la gardait : une autre copie
-- arrivée après, ou corrigée après, ou lue sans SIREN (son fournisseur n'est posé qu'au comptage) ne pouvait pas compter (doublon_meme_numero).
--
-- « Supprimer » (206) n'est pas concerné, ni au rejet ni au rattrapage : la fiche cachée garde sa clé quand personne ne la réclame (comportement validé, inchangé).
--
-- Ce que fait ce fichier :
--   1. liberer_numero_rejetee(facture, qui, qui_id) : la clé du numéro d'une facture REJETÉE passe à vide (marque app.cle_rendue de 160), avec une ligne de journal. Le numéro
--      affiché ne change pas. Conséquence voulue : un nouveau dépôt de ce numéro fait une fiche neuve, il ne rejoint plus la rejetée.
--   2. factures_decisions_cle_numero (corps de 160, un bloc « 250 ») : au rejet, 160 d'abord (la clé passe à la fiche qui la réclame) ; si elle n'est passée à personne, elle est libérée.
--   3. factures_decisions_pas_deux_copies (déclencheur neuf, avant « accepter » et « rejet_annule ») : quand l'une des deux factures a déjà été rejetée, refus si une AUTRE facture
--      du même fournisseur, au même numéro affiché, compte déjà. Annuler le rejet : « rejet_annule_doublon », rien n'est écrit. Compter : « doublon_meme_numero » (phrase existante).
--      Exceptions : le couple déjà dit « ce sont deux factures différentes » (factures_meme_refus) ; l'annulation d'un « Oui, c'est la même facture » (la saisie à la main compte :
--      la reçue revient « à traiter » et ne peut pas compter). Deux factures jamais rejetées : règle inchangée (A21, « les deux comptent »).
--   4. liberer_numeros_rejetees(essai) : les factures rejetées avant 250. Aucun rôle ne l'appelle : scripts/250-rattrapage.sql, avec l'accord écrit du propriétaire.
--
-- REJEU : après un rejeu de 160 (il redéfinit la fonction du point 2) ou de 007 (droits) : rejouer 250. Retour arrière : scripts/250-revenir.sql, AVANT 160-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.rendre_cle_facture_rejetee(uuid, text, uuid)') is null then
    raise exception '250 demande la migration 160 (une copie rejetée ne compte plus)';
  end if;
  if to_regclass('public.factures_meme_refus') is null then
    raise exception '250 demande la migration 189 (facture saisie à la main)';
  end if;
  if to_regclass('public.v_achats_supprimes') is null then
    raise exception '250 demande la migration 206 (supprimer avec trace)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Libérer la clé d'une rejetée
create or replace function public.liberer_numero_rejetee(p_facture_id uuid, p_qui text, p_qui_id uuid default null) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.factures_identite%rowtype;
begin
  select * into v_r from public.factures_identite where id = p_facture_id for update;
  if not found or v_r.numero_normalise is null or public.statut_de_facture(p_facture_id) <> 'refusee' then return false; end if;
  perform set_config('app.cle_rendue', p_facture_id::text, true);
  update public.factures_identite set numero_normalise = null where id = p_facture_id;
  perform set_config('app.cle_rendue', '', true);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('fournisseur_siren', v_r.fournisseur_siren, 'numero_normalise', v_r.numero_normalise),
    jsonb_build_object('quoi', 'clé du numéro libérée par le rejet', 'fournisseur_siren', v_r.fournisseur_siren, 'numero_normalise', null));
  return true;
end $$;

-- ------------------------------------------------------------------ 2. Après une décision (corps de 160 ; seul le bloc « 250 » change)
create or replace function public.factures_decisions_cle_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.factures_identite%rowtype; v_apres public.factures_identite%rowtype; v_etat text;
begin
  begin
    if new.decision = 'refuser' then
      -- 250 : début. La clé n'est passée à personne (pas réclamée, pas prise, ou panne) : elle est libérée quand même.
      -- Sauf « Supprimer » (206, rejet au motif « Facture supprimée ») : la fiche cachée garde sa clé, le même document renvoyé la rejoint.
      if public.rendre_cle_facture_rejetee(new.facture_id, new.decide_par, new.decide_par_id) in ('pas_reclamee', 'cle_non_prise', 'erreur')
         and coalesce(new.motif_refus, '') not like 'Erreur : Facture supprimée%' then
        perform public.liberer_numero_rejetee(new.facture_id, new.decide_par, new.decide_par_id);
      end if;
      -- 250 : fin.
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
    raise warning '250 : la clé du numéro n''a pas été recalée après la décision (%)', v_etat;
  end;
  return null;
end $$;

-- ------------------------------------------------------------------ 3. Jamais deux copies qui comptent après un rejet
-- La base compare le numéro AFFICHÉ (une fiche sans clé, ou avec une ancienne clé, est vue aussi). L'espace est écrit dans chaque requête (REGLES.md, règle de 146).
create or replace function public.factures_decisions_pas_deux_copies() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_i public.factures_identite%rowtype; v_num text; v_siren text; v_rejetee boolean;
begin
  select * into v_i from public.factures_identite where id = new.facture_id and espace_id = new.espace_id;
  select k.numero_normalise into v_num from public.factures f cross join lateral public.cles_facture('{}'::jsonb, f.numero) k where f.id = new.facture_id;
  if v_num is null then return new; end if;
  v_siren := coalesce(v_i.fournisseur_siren, (select f.siren from public.fournisseurs f where f.id = v_i.fournisseur_id),
                      (select k.siren from public.cles_lues_facture(new.facture_id) k));
  perform pg_advisory_xact_lock(hashtextextended('facture-numero:' || new.espace_id || ':' || v_num, 0));
  v_rejetee := new.decision = 'rejet_annule'
               or exists (select 1 from public.factures_decisions d where d.facture_id = new.facture_id and d.decision = 'refuser');
  if exists (
       with c as materialized (   -- d'abord les fiches qui peuvent porter ce numéro, puis seulement leur numéro affiché
         select o.id from public.factures_identite o
          where o.espace_id = new.espace_id and o.id <> new.facture_id
            and (o.fournisseur_id = v_i.fournisseur_id or o.fournisseur_siren = v_siren)
            and (v_rejetee or exists (select 1 from public.factures_decisions d where d.facture_id = o.id and d.decision = 'refuser'))
            and (o.numero_normalise = v_num
                 or exists (select 1 from public.factures_scans s where s.facture_id = o.id and s.numero_normalise = v_num)
                 or exists (select 1 from public.factures_corrections co where co.facture_id = o.id and co.champ = 'numero'))
       )
       select 1 from c
         join public.factures f on f.id = c.id
        cross join lateral public.cles_facture('{}'::jsonb, f.numero) k
        where k.numero_normalise = v_num and public.statut_de_facture(c.id) = 'acceptee'
          -- « Oui, c'est la même facture » : annuler ce rejet à côté de la saisie à la main qui compte reste permis (elle revient à traiter, et ne peut pas compter).
          and not (new.decision = 'rejet_annule'
                   and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.id)
                   and c.id = (select d.original_id from public.factures_decisions d where d.facture_id = new.facture_id and d.decision = 'refuser' order by d.rang desc limit 1))
          and not exists (select 1 from public.factures_meme_refus r
                           where r.espace_id = new.espace_id
                             and ((r.manuelle_id = new.facture_id and r.autre_id = c.id) or (r.autre_id = new.facture_id and r.manuelle_id = c.id)))
     ) then
    if new.decision = 'rejet_annule' then
      raise exception 'Annulation refusée : une autre copie de cette facture (même fournisseur, même numéro) compte déjà. Ce rejet reste.'
        using errcode = 'P0001', detail = 'rejet_annule_doublon';
    end if;
    raise exception 'Une autre facture de ce fournisseur porte déjà ce numéro' using errcode = 'P0001', detail = 'doublon_meme_numero';
  end if;
  return new;
end $$;
drop trigger if exists zy_pas_deux_copies on public.factures_decisions;
create trigger zy_pas_deux_copies before insert on public.factures_decisions for each row
  when (new.decision in ('accepter', 'rejet_annule')) execute function public.factures_decisions_pas_deux_copies();

-- ------------------------------------------------------------------ 4. Les rejetées d'avant (jamais appelé par ce fichier)
create or replace function public.liberer_numeros_rejetees(p_essai boolean default true) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_courant(); v_id uuid; v_mot text; v_rendues integer := 0; v_liberees integer := 0; v_gardees integer := 0; v_detail text;
begin
  if v_espace is null then
    raise exception 'Rattrapage : aucun espace posé' using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  begin
    for v_id in select i.id from public.factures_identite i
                 where i.espace_id = v_espace and i.numero_normalise is not null and public.statut_de_facture(i.id) = 'refusee' order by i.id loop
      v_mot := public.rendre_cle_facture_rejetee(v_id, 'migration', null);
      if v_mot = 'rendue' then v_rendues := v_rendues + 1;
      -- Comme le déclencheur : une facture supprimée (206) n'est jamais libérée ; elle garde son numéro.
      elsif exists (select 1 from public.v_achats_supprimes z where z.facture_id = v_id)
            or coalesce((select d.motif_refus from public.factures_decisions d where d.facture_id = v_id order by d.rang desc limit 1), '') like 'Erreur : Facture supprimée%' then
        v_gardees := v_gardees + 1;
      elsif public.liberer_numero_rejetee(v_id, 'migration', null) then v_liberees := v_liberees + 1;
      end if;
    end loop;
    if coalesce(p_essai, true) then
      raise exception 'Essai : rien n''est gardé' using errcode = 'P0001', detail = 'essai_250';
    end if;
  exception when raise_exception then
    get stacked diagnostics v_detail = pg_exception_detail;
    if v_detail is distinct from 'essai_250' then raise; end if;
  end;
  return jsonb_build_object('essai', coalesce(p_essai, true), 'cles_rendues', v_rendues, 'numeros_liberes', v_liberees, 'supprimees_gardees', v_gardees);
end $$;

-- ------------------------------------------------------------------ 5. Droits (007 redonne « exécuter » à chaque rejeu)
do $$
declare f text;
begin
  foreach f in array array['liberer_numero_rejetee(uuid, text, uuid)', 'factures_decisions_cle_numero()', 'factures_decisions_pas_deux_copies()', 'liberer_numeros_rejetees(boolean)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  -- Appelée par le déclencheur, avec les droits de la personne qui rejette.
  grant execute on function public.liberer_numero_rejetee(uuid, text, uuid) to porte;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
