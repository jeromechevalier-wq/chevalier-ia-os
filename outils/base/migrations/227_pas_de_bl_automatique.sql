-- 227 : « AUCUN BL » POSÉ SEUL (rapprochement des BL, PR 3b, 26/12/2026) : quand l'étoile d'une habitude (225) est pleine, le robot des règles choisit « Aucun BL », sans clic, sur les factures arrivées après ce réglage.
-- INSTALLÉE le 27/12/2026 dans les deux maisons qui ont Achats (sauvegarde, essai à blanc, une transaction, comptages avant et après : aucune donnée changée, tables neuves vides ; code publié). Installée APRÈS 225 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et
-- après (achats_bl_choix inchangée). Le code marche sans elle. Rejouable. Modifie des données existantes : NON (aucune table, aucune ligne). Aucune fonction « security definer ». Aucune IA.
--
-- APRÈS UN REJEU DE 222 : REJOUER 227 (222 remet le cadenas qui ne connaît pas la règle, et refuse de nouveau un numéro saisi à la main). Retour arrière : scripts/227-revenir.sql (aucune ligne effacée), AVANT 225-revenir.
--
-- OÙ LE ROBOT POSE : une ligne SANS numéro de bon lu, où personne n'a jamais répondu, dont l'article a une habitude en automatique mise AVANT l'arrivée de la facture ; facture à valider ou acceptée,
--   ni rouverte, ni archivée, ni de test. La ligne est faite (« Aucun BL »), marquée pose_par = 'regle'. Il n'apprend rien, ne compte aucune validation, ne change aucune habitude.
-- DÉFAIRE : la personne enlève le choix ; la ligne a une réponse, le robot n'y revient pas. Après une relecture (lignes neuves), il ne repose pas non plus cet ARTICLE sur cette facture.
-- RELECTURE : un choix de la règle ne la bloque jamais (222 ne regarde que les choix d'une personne) ; il se repose au passage suivant.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.habitudes_bl_de_facture(uuid)') is null or to_regclass('public.achats_bl_choix') is null then
    raise exception '227 demande la migration 225';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas des choix (222) : un choix de la règle ne s'écrit que par le robot des règles, sur une ligne, et c'est « Aucun BL »
create or replace function public.achats_bl_choix_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_par_fonction', true), '') <> 'oui' then
    raise exception 'Rapprochement des BL : un choix passe par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  if new.pose_par = 'regle' and not (coalesce(current_setting('app.bl_auto', true), '') = '1' and coalesce(public.utilisateur_courant(), '') = 'robot:regles'
       and coalesce(public.par_ou_courant(), '') = 'robot:regles' and new.endroit = 'ligne' and new.choix = 'pas_de_bl') then
    raise exception 'Rapprochement des BL : l''automatique ne pose que « Aucun BL », sur une ligne' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 1 bis. Un numéro de BL saisi à la main (222 n'acceptait qu'un numéro cité sur la facture ou reçu). Une personne seulement : choisir_bl le vérifie.
create or replace function public.bl_choix_numero(p_facture_id uuid, p_numero text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_cle text := public.cle_bl_comparee(p_numero); v_numero text;
begin
  select b.numero into v_numero from public.bons_de_facture(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  if v_numero is null then
    select b.numero into v_numero from public.bl_bons_en_vigueur(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  end if;
  if v_numero is null then
    select r.numero into v_numero from public.v_bl_recus r where public.cle_bl_comparee(r.numero) = v_cle order by (r.numero = p_numero) desc, r.recu_le limit 1;
  end if;
  if v_numero is null then
    -- 227 : un numéro saisi à la main, ni sur la facture ni reçu : accepté tel quel s'il a la forme d'un numéro (1 à 40 caractères : lettres, chiffres, espace - / . _ ; au moins un chiffre).
    v_numero := btrim(p_numero);
    if v_cle is null or v_numero !~ '^[[:alnum:]][[:alnum:] ./_-]{0,39}$' or v_numero !~ '[0-9]' then
      raise exception 'Ce numéro de bon de livraison n''est pas valable' using errcode = 'P0001', detail = 'bl_numero_invalide';
    end if;
  elsif char_length(v_numero) > 80 then
    raise exception 'Ce bon de livraison n''est ni sur la facture ni reçu' using errcode = 'P0001', detail = 'bl_inconnu';
  end if;
  return v_numero;
end $$;

-- ------------------------------------------------------------------ 1 ter. Le libellé « Aucun BL » dans la phrase de la vue de 222 (222 est installée : sa vue est redéfinie ici, mêmes colonnes)
create or replace view public.v_bl_factures_avancement with (security_invoker = true) as
select e.espace_id, e.facture_id,
       count(*)::integer as morceaux,
       (count(*) filter (where not e.fait))::integer as reste,
       count(e.montant_ht)::integer as montants,
       sum(e.montant_ht) as total_ht,
       sum(e.montant_ht) filter (where e.fait) as fait_ht
  from public.v_bl_endroits e
 group by e.espace_id, e.facture_id;
comment on view public.v_bl_factures_avancement is 'L''avancement des bons de livraison de chaque facture : morceaux, morceaux pas faits, montants HT total et fait.';

create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, case y.raison when 'tous_sans_bl' then 'Tous les bons de cette facture sont « Aucun BL ».' else public.bl_raison_texte(y.raison) end as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb
                                   then case when exists (select 1 from public.bons_de_facture(f.id)) then 'tous_sans_bl' else 'bons_non_surs' end
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id);

-- ------------------------------------------------------------------ 2. Les lignes d'UNE facture où poser
-- La règle avait posé « Aucun BL » pour cet article et une personne l'a enlevé : pas de nouvelle pose sur cette facture. La ligne est reconnue par son article (une relecture donne des identifiants neufs).
create or replace function public.pas_de_bl_auto_defait(p_facture_id uuid, p_cle text) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.choix, c.pose_par from public.achats_bl_choix c
                    where c.facture_id = p_facture_id and c.endroit = 'ligne' order by c.ligne_id, c.ordre desc) z
      join public.lignes_facture_lues o on o.id = z.ligne_id and o.facture_id = p_facture_id
      left join public.lignes_facture_detail d on d.id = z.ligne_id and d.facture_id = p_facture_id
     where z.pose_par = 'personne' and z.choix <> 'pas_de_bl'
       and exists (select 1 from public.achats_bl_choix r where r.facture_id = p_facture_id and r.ligne_id = z.ligne_id and r.pose_par = 'regle')
       and p_cle = public.cle_article_lu(public.fournisseur_lu_facture(p_facture_id), case when d.id is null then o.reference_fournisseur else d.reference_fournisseur end,
                                         case when d.id is null then o.designation else d.designation end))
$$;

-- « propose » (225) : ligne sans numéro lu, sans choix en vigueur, habitude non grise. Bons mal lus (la facture en cite, aucun n'est rattaché à une ligne) : rien n'est posé, la proposition reste à valider.
create or replace function public.pas_de_bl_auto_lignes(p_facture_id uuid) returns table(ligne_id uuid)
language sql
set search_path = public, pg_temp as $$
  select h.ligne_id
    from public.factures_identite i cross join lateral public.habitudes_bl_de_facture(i.id) h
   where i.id = p_facture_id and h.etat = 'propose' and h.mode_ia = 'auto' and h.auto_depuis <= i.cree_le
     and not exists (select 1 from public.achats_bl_choix c where c.facture_id = i.id and c.endroit = 'ligne' and c.ligne_id = h.ligne_id)   -- jamais là où quelqu'un a répondu
     and not public.pas_de_bl_auto_defait(i.id, h.cle)
     and (exists (select 1 from public.bons_de_facture(i.id))   -- des bons rattachés aux lignes ; sinon la lecture ne doit en avoir ni cité ni signalé aucun (même règle que « bons_non_surs », 222)
          or not exists (select 1 from public.factures f where f.id = i.id
                          and ((jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb) or coalesce(f.extraction -> 'avertissements' ? 'bl_a_verifier', false))))
$$;

-- ------------------------------------------------------------------ 3. UNE facture. Rend le nombre de lignes posées. Verrou de la fiche d'abord (le même que les gestes d'une personne), puis tout est relu.
create or replace function public.valider_pas_de_bl_auto_facture(p_facture_id uuid) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_i record; v_x record; v_nb integer := 0;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select i.id, i.archive_le into v_i from public.factures_identite i where i.id = p_facture_id for update skip locked;
  if not found or v_i.archive_le is not null or public.statut_de_facture(p_facture_id)::text not in ('a_valider', 'acceptee') or not public.assignations_ouvertes(p_facture_id)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'rouverte')
     or exists (select 1 from public.v_factures_test t where t.facture_id = p_facture_id) then
    return 0;
  end if;
  for v_x in select a.ligne_id from public.pas_de_bl_auto_lignes(p_facture_id) a loop
    perform set_config('app.bl_auto', '1', true);
    perform set_config('app.bl_par_fonction', 'oui', true);
    insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix, pose_par) values (p_facture_id, 'ligne', v_x.ligne_id, 'pas_de_bl', 'regle');
    perform set_config('app.bl_par_fonction', '', true);
    perform set_config('app.bl_auto', '', true);
    v_nb := v_nb + 1;
  end loop;
  return v_nb;
end $$;

-- ------------------------------------------------------------------ 4. La passe de la routine (comme 197) : les factures des 60 derniers jours arrivées depuis qu'une étoile de leur fournisseur est
-- automatique ; les plus récentes d'abord, p_max au plus, 5 secondes au plus (limite : vrai). Rend { cases, factures, erreurs, limite }. Aucune étoile automatique : aucune facture lue.
create or replace function public.valider_pas_de_bl_auto(p_max integer default 100) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_depuis timestamptz; v_f record; v_nb integer; v_cases integer := 0; v_factures integer := 0; v_erreurs integer := 0; v_etat text; v_retenues integer := 0; v_limite boolean := false;
  v_max integer := greatest(1, least(coalesce(p_max, 100), 500));
  v_fin timestamptz := clock_timestamp() + interval '5 seconds';   -- le serveur coupe un ordre à 10 s : on s'arrête avant, le passage suivant continue
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select min(n.auto_depuis) into v_depuis from public.carnet_pas_de_bl n where n.mode_ia = 'auto' and n.archive_le is null;
  if v_depuis is null then return jsonb_build_object('cases', 0, 'factures', 0, 'erreurs', 0); end if;
  for v_f in
    select i.id, i.cree_le, i.four
      from (select i0.id, i0.cree_le, public.statut_de_facture(i0.id)::text as statut, public.fournisseur_lu_facture(i0.id) as four
              from public.factures_identite i0 where i0.archive_le is null and i0.cree_le >= greatest(v_depuis, now() - interval '60 days') offset 0) i
     where i.statut in ('a_valider', 'acceptee')
       and exists (select 1 from public.carnet_pas_de_bl n where n.fournisseur_id = i.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= i.cree_le)
     order by i.cree_le desc, i.id
  loop
    exit when v_retenues >= v_max;
    if clock_timestamp() >= v_fin then v_limite := true; exit; end if;
    continue when not public.assignations_ouvertes(v_f.id) or exists (select 1 from public.factures_decisions d where d.facture_id = v_f.id and d.decision = 'rouverte');
    -- D'abord vite (une ligne d'un article en automatique, sans réponse), puis le calcul complet : une facture sans rien à poser ne prend pas une place parmi les p_max.
    continue when not exists (
      select 1 from public.lignes_facture_detail d
        join public.carnet_pas_de_bl n on n.fournisseur_id = v_f.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= v_f.cree_le
             and n.cle = public.cle_article_lu(v_f.four, d.reference_fournisseur, d.designation)
       where d.facture_id = v_f.id and not d.ligne_vide
         and not exists (select 1 from public.achats_bl_choix c where c.facture_id = v_f.id and c.endroit = 'ligne' and c.ligne_id = d.id));
    continue when not exists (select 1 from public.pas_de_bl_auto_lignes(v_f.id));
    v_retenues := v_retenues + 1;
    begin
      v_nb := public.valider_pas_de_bl_auto_facture(v_f.id);
      if v_nb > 0 then v_cases := v_cases + v_nb; v_factures := v_factures + 1; end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;   -- rendus tels quels : le passage suivant recommence
      v_erreurs := v_erreurs + 1;
    end;
    perform set_config('app.bl_par_fonction', '', true);
    perform set_config('app.bl_auto', '', true);
  end loop;
  return jsonb_build_object('cases', v_cases, 'factures', v_factures, 'erreurs', v_erreurs, 'limite', v_limite);
end $$;

-- ------------------------------------------------------------------ 5. Le repère de l'écran : la vue n'existe qu'avec 227 (le menu de l'étoile dit alors la phrase ordinaire)
create or replace view public.v_bl_auto with (security_invoker = true) as
select public.espace_courant() as espace_id, true as installee;
comment on view public.v_bl_auto is 'Une ligne quand la pose automatique de « Aucun BL » est installée (227) : l''écran le lit pour le dire.';

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage)
revoke all on public.v_bl_auto from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_bl_auto to porte;
do $$
declare f text;
begin
  foreach f in array array['pas_de_bl_auto_defait(uuid, text)', 'pas_de_bl_auto_lignes(uuid)', 'valider_pas_de_bl_auto_facture(uuid)', 'valider_pas_de_bl_auto(integer)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
