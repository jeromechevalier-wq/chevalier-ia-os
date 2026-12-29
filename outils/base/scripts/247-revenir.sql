-- RETOUR ARRIÈRE de la migration 247 (pas une migration). Compte propriétaire, en une transaction (psql -X -1 -v ON_ERROR_STOP=1 -f …).
-- REFUSE tant qu'un regroupement par règle n'est pas défait (scripts/247-revenir-regroupement.sql).
-- article_pour_ligne redevient celle de 073, mot pour mot ; les vues de prix reprennent leur texte d'avant ; la liste des fiches reprend le texte de 244.
-- La table des règles, la colonne regle_id et leurs lignes restent, sans effet (rejouer 247 les remet en service).
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    if exists (select 1 from public.achats_regroupements_fiches j where j.espace_id = v_e and j.regle_id is not null and j.defait_le is null) then
      raise exception '247-revenir : un regroupement par règle de l''espace % n''est pas défait (scripts/247-revenir-regroupement.sql)', v_e
        using errcode = 'P0001', detail = 'regroupements_a_defaire';
    end if;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

create or replace function public.article_pour_ligne(p_four uuid, p_ref_fournisseur text, p_designation text, p_unite text,
                                                     p_designation_normalisee text, p_unite_normalisee text, p_qui text, p_qui_id uuid)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_ref text := public.reference_utile(p_four, p_ref_fournisseur, p_designation_normalisee); v_art uuid;
  v_ref_ecrite text;
begin
  v_ref_ecrite := case when v_ref is not null then p_ref_fournisseur end;
  if v_ref is not null then
    select a.id into v_art from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = v_ref;
  else
    select a.id into v_art from public.articles_fournisseur a
      where a.fournisseur_id = p_four and a.reference_normalisee is null
        and a.designation_normalisee = p_designation_normalisee and a.unite_normalisee = p_unite_normalisee;
  end if;
  if v_art is not null then return v_art; end if;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite)
  values (p_four, v_ref_ecrite, p_designation, p_unite)
  on conflict do nothing
  returning id into v_art;
  if v_art is not null then
    perform public.journaliser_modification('articles_fournisseur', v_art, 'creation', p_qui, p_qui_id, null,
      jsonb_build_object('fournisseur_id', p_four, 'reference', v_ref_ecrite, 'designation', p_designation, 'unite', p_unite));
    return v_art;
  end if;
  if v_ref is not null then   -- filet : une autre transaction l'a créé entre-temps
    select a.id into v_art from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = v_ref;
  else
    select a.id into v_art from public.articles_fournisseur a
      where a.fournisseur_id = p_four and a.reference_normalisee is null
        and a.designation_normalisee = p_designation_normalisee and a.unite_normalisee = p_unite_normalisee;
  end if;
  return v_art;
end $$;

do $$
declare v_vue text; v_def text;
  c_avant constant text := 'COALESCE(l.article_fournisseur_id, ab.id) AS article_fournisseur_id';
  c_apres constant text := 'COALESCE(l.article_fournisseur_id, fiche_de_regle(fs.id, l.designation_normalisee, l.unite_normalisee), ab.id) AS article_fournisseur_id';
begin
  perform set_config('search_path', 'public, pg_temp', true);
  foreach v_vue in array array['v_lignes_prix_reference', 'v_avoirs_envisageables'] loop
    if to_regclass('public.' || v_vue) is null then continue; end if;
    v_def := pg_get_viewdef(('public.' || v_vue)::regclass);
    if strpos(v_def, c_apres) = 0 then continue; end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v_vue, replace(v_def, c_apres, c_avant));
  end loop;
end $$;

create or replace view public.v_articles_rejetes_seulement with (security_invoker = true) as
with dernieres as (
  select distinct on (d.facture_id) d.facture_id, d.decision from public.factures_decisions d order by d.facture_id, d.rang desc)
select a.article_fournisseur_id
  from public.lignes_facture_articles a
  join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
  left join dernieres x on x.facture_id = l.facture_id
 where a.archive_le is null
 group by a.article_fournisseur_id
having bool_and(x.decision is not distinct from 'refuser')
union
select f.id
  from public.articles_fournisseur f
 where exists (select 1 from public.achats_regroupements_fiches j where j.fiche_origine_id = f.id or j.fiche_id = f.id)
   and not exists (select 1 from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
                    where a.article_fournisseur_id = f.id and a.archive_le is null);
comment on view public.v_articles_rejetes_seulement is 'Les articles cachés de la liste : toutes leurs lignes sont sur des factures rejetées, ou un regroupement les a vidés. Rien n''est effacé.';

drop function if exists public.defaire_regroupement_regle(uuid, text, boolean);
drop function if exists public.regrouper_par_regle(uuid, text);
drop function if exists public.retirer_regle_fiche(uuid, text);
drop function if exists public.poser_regle_fiche(uuid, text, text[], text[], text, text, text);
drop function if exists public.fiche_de_regle(uuid, text, text);
drop function if exists public.regle_fiche_pour(uuid, text, text);
