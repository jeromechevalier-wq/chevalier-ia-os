-- 178 : L'ÉTOILE D'UN LIEN SE RÈGLE LÀ OÙ L'ON CHOISIT (fiche d'une facture : cases « Agence » et « Chantiers »). Décisions du propriétaire du 23/12/2026 ; suite de 177.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 177 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages
-- avant et après (nombre de lignes de noms_chantiers_lus et de choix_ia_verdicts inchangé). Le code marche sans elle (la fiche garde alors le réglage par fournisseur). Rejouable.
-- Modifie des données existantes : NON (une colonne ajoutée, à 0). Aucune fonction « security definer ».
--
-- CE QUI CHANGE :
--   1. « auto » est ACCEPTÉ sur un lien : c'est le VŒU de la personne, retenu. LE MOTEUR QUI VALIDE SEUL N'EXISTE PAS : un lien « auto » propose comme un lien « manuel », rien n'est écrit sur
--      une facture sans le geste d'une personne, et l'écran le dit. Un lien ne passe JAMAIS en « auto » tout seul, et son choix ne change jamais tout seul (177).
--   2. LA SUITE de validations (validations_de_suite) : les endroits validés depuis le dernier « autre choix » de ce lien. À 3, l'écran demande « Toujours automatiquement ? » (le seuil est à
--      l'écran). Dire « je valide moi-même » (« Non », ou le menu de l'étoile) remet la suite à zéro (suite_depuis) : la question ne revient qu'après 3 nouvelles validations.
--   3. v_liens_ia_facture : pour UNE facture, chaque texte lu, son lien, son étoile et sa suite.
--   4. Le réglage par fournisseur (088) ne compte plus pour les cases « chantier » et « agence » : l'étoile est portée par le lien. Ses lignes restent (historique). ATTENTION : chez un
--      fournisseur réglé « sans IA », les propositions reviennent (en pointillés, rien n'est enregistré sans un geste). À compter avant d'installer : scripts/178-comptage.sql.
--
-- APRÈS TOUT REJEU DE 177 (donc aussi de 007, 136 ou 158) : REJOUER 178 DANS LA MÊME TRANSACTION. Retour arrière : scripts/178-revenir.sql, AVANT celui de 177.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.choix_ia_verdicts') is null or to_regprocedure('public.regler_mode_choix_ia(uuid, text, text)') is null or to_regprocedure('public.texte_agence_lu(uuid)') is null then
    raise exception '178 demande la migration 177';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La suite de validations
alter table public.noms_chantiers_lus add column if not exists suite_depuis bigint not null default 0;
comment on column public.noms_chantiers_lus.suite_depuis is 'Les validations d''avant ce numéro d''ordre (choix_ia_verdicts.ordre) ne comptent plus dans la suite : une personne a dit « je valide moi-même ».';
comment on column public.noms_chantiers_lus.mode_ia is 'L''étoile du lien : manuel (une personne valide la proposition, le départ), sans_ia (ce texte ne fait rien proposer), auto (vœu de la personne : validation automatique dès qu''elle existera ; d''ici là, comme manuel).';

create or replace function public.validations_de_suite(p_lien_id uuid) returns integer
language sql   -- volatile (défaut), comme 136
set search_path = public, pg_temp as $$
  with d as (select distinct on (v.facture_id, v.endroit) v.verdict, v.ordre from public.choix_ia_verdicts v where v.lien_id = p_lien_id order by v.facture_id, v.endroit, v.ordre desc)
  select count(*)::integer from d
   where d.verdict = 'valide' and d.ordre > greatest(coalesce((select n.suite_depuis from public.noms_chantiers_lus n where n.id = p_lien_id), 0),
                                                      coalesce((select max(x.ordre) from d x where x.verdict = 'autre'), 0))
$$;

-- ------------------------------------------------------------------ 2. L'étoile d'un lien (corps de 177 ; changements marqués « 178 »)
create or replace function public.regler_mode_choix_ia(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Le réglage d''un lien se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then
    raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide';
  end if;
  select n.mode_ia into v_mode from public.noms_chantiers_lus n where n.id = p_id and n.archive_le is null for update;
  if not found then
    raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable';
  end if;
  if v_mode is distinct from p_mode_vu then
    raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_mode <> p_mode or p_mode = 'manuel' then   -- 178 : redire « je valide moi-même » (« Non » à la question) remet la suite à zéro
    perform set_config('app.noms_chantiers_lus_porte', '1', true);
    update public.noms_chantiers_lus set mode_ia = p_mode,
           suite_depuis = case when p_mode = 'manuel' then coalesce((select max(v.ordre) from public.choix_ia_verdicts v where v.lien_id = p_id), 0) else suite_depuis end
     where id = p_id;
    perform set_config('app.noms_chantiers_lus_porte', '', true);
  end if;
  return p_id;
end $$;

-- ------------------------------------------------------------------ 3. Le réglage par fournisseur ne parle plus pour ces deux cases
create or replace function public.case_sans_ia(p_case text, p_fournisseur_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select p_case not in ('chantier', 'agence') and coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = p_case and r.cible_type = 'fournisseur'
                      and r.cible_cle = p_fournisseur_id::text order by r.ordre desc limit 1), 'manuel') = 'sans_ia'
$$;

-- ------------------------------------------------------------------ 4. Les liens d'UNE facture
-- Une ligne par texte lu : l'agence (endroit « facture »), le nom de chantier lu en tête (« facture »), et celui de chaque bon (« bon:<numéro> »). lien_id vide : ce texte n'a pas encore de
-- lien. retenable : un choix fait ici peut créer un lien (fournisseur reconnu ; « Dépôt … » n'est pas un chantier). Mêmes textes et même fournisseur que les déclencheurs de 177.
create or replace view public.v_liens_ia_facture with (security_invoker = true) as
select i.espace_id, i.id as facture_id, t.case_code, t.endroit, t.texte_lu, n.id as lien_id, coalesce(n.chantier_id, n.agence_id) as choix_id, n.mode_ia,
       case when n.id is null then 0 else public.validations_de_suite(n.id) end as validations_de_suite,
       coalesce(t.fournisseur_id is not null and t.cle is not null and not (t.case_code = 'chantier' and public.nom_chantier_est_depot(t.cle)), false) as retenable
  from public.factures_identite i
 cross join lateral (
    select 'agence'::text as case_code, 'facture'::text as endroit, a.texte as texte_lu, 'agence:' || public.norme_nom_chantier(a.texte) as cle, public.fournisseur_lu_facture(i.id) as fournisseur_id
      from public.texte_agence_lu(i.id) a
    union all
    select 'chantier', c.endroit, c.chantier_lu, public.norme_nom_chantier(c.chantier_lu), f.fournisseur_id
      from (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
     cross join lateral (select 'bon:' || b.numero as endroit, b.chantier_lu from public.bons_chantiers_lus(i.id) b
                         union all select 'facture', x.chantier_lu from public.nom_chantier_lu_facture(i.id) x where x.endroit = 'tete') c
 ) t
  left join public.noms_chantiers_lus n on n.case_code = t.case_code and n.cle = t.cle and n.fournisseur_id = t.fournisseur_id and n.archive_le is null;
comment on view public.v_liens_ia_facture is 'Pour une facture : chaque texte lu (agence, chantier en tête, chantier d''un bon), le lien retenu, son étoile et le nombre de validations de suite. À lire pour UNE facture.';

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage)
revoke all on public.v_liens_ia_facture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_liens_ia_facture to porte;
grant update (suite_depuis) on public.noms_chantiers_lus to porte;
do $$
declare f text;
begin
  foreach f in array array['validations_de_suite(uuid)', 'regler_mode_choix_ia(uuid, text, text)', 'case_sans_ia(text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main) values
  ('noms_chantiers_lus', 'suite_depuis', 'saisi', 'non', 'Écrit tout seul quand une personne choisit « je valide moi-même ».', true),
  ('noms_chantiers_lus', 'mode_ia', 'saisi', 'non', 'L''étoile d''un lien se change sur la fiche d''une facture ou dans Réglages › Achats.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
