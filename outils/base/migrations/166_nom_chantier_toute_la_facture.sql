-- 166 : CHOISIR LE CHANTIER DE « TOUTE LA FACTURE » RETIENT AUSSI LE NOM LU (décision du 23/12/2026 ; suite de 136 et 158 ; écran : étape « Chantiers » de la fiche d'une facture).
-- PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS 100, 136, 104 et 158 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après (aucune ligne de noms_chantiers_lus ne doit changer). L'ancien code marche avec elle ; le nouveau se replie seul sans elle. Rejouable.
-- Aucune table ni colonne, aucune ligne existante écrite (sauf deux phrases d'explication), aucune fonction « security definer », affecter_facture (100) n'est PAS touchée.
--
-- POURQUOI : avec 136 et 158, un nom n'est retenu que si la personne choisit le chantier en face d'un bon. Sur une facture d'un seul chantier, elle choisit sur « Toute la facture » : rien
-- n'était retenu.
--
-- CE QUE FAIT CE FICHIER :
--   1. nom_chantier_lu_facture(facture) : LE nom de chantier lu pour toute la facture, ou aucune ligne. endroit = « bons » : TOUS les bons lus portent le même nom (même clé
--      norme_nom_chantier) ; un nom différent, ou un seul bon sans nom : rien. endroit = « tete » : l'analyse n'a AUCUN bon et porte un nom de chantier en tête (clé « adresse_travaux » de
--      l'analyse, la seule clé de tête rangée aujourd'hui ; donnée par la règle de lecture de certains fournisseurs seulement). Des bons lus mais écartés (lecture qui ne colle pas) : rien.
--   2. La mémoire : quand UNE PERSONNE (écran ou son assistant) pose un CHANTIER sur toute la facture, ce nom est retenu pour le fournisseur de la facture, avec les règles de 158 : jamais
--      « dépôt », jamais pour « Aucun chantier » ni Stock, un nom déjà connu n'est pas remplacé, fournisseur inconnu : rien. Deux déclencheurs, une seule fonction, parce que ce choix s'écrit
--      à deux endroits : affectations_achats (affecter_facture) et factures_identite.chantier_id (relier, changer de chantier, accepter avec un chantier). Même porte pour l'écran et l'assistant.
--   3. v_chantiers_lus_factures (security_invoker) : pour une facture SANS bon qui porte un nom en tête, ce nom et le chantier proposé (même règle que les bons : proposition_chantier_lu).
--      LECTURE SEULE : rien n'est enregistré avant la validation d'une personne. Une facture à bons n'y est pas : ses bons ont déjà leur proposition (v_chantiers_lus_bons).
--   4. v_noms_chantiers_lus_fournisseurs (158) : mêmes colonnes ; « Proposé » compte aussi les factures sans bon.
--
-- EN-TÊTE DE MISE EN SERVICE : (1) après un rejeu de 007 : rejouer 136, 158 puis 166 ; après un rejeu de 158 : rejouer 166 (sinon « Proposé » ne compte que les bons ; rien ne casse).
--   (2) Retour arrière : scripts/166-revenir.sql, AVANT 158-revenir.sql et 136-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regclass('public.v_noms_chantiers_lus_fournisseurs') is null or to_regprocedure('public.proposition_chantier_lu(text, uuid)') is null
     or to_regprocedure('public.bons_de_facture(uuid)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null then
    raise exception '166 demande les migrations 100, 104, 136 et 158';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le nom de chantier lu pour toute la facture
-- Même scan affiché que bons_de_facture (100) et bons_chantiers_lus (136). Zéro ou UNE ligne ; le texte est celui du premier bon, tel qu'il est lu.
create or replace function public.nom_chantier_lu_facture(p_facture_id uuid)
returns table(chantier_lu text, endroit text)
language plpgsql   -- volatile (défaut), comme 136 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
declare v_extraction jsonb; v_bons jsonb;
begin
  select s0.extraction into v_extraction
    from public.factures_scans s0
    left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
   where s0.facture_id = p_facture_id
   order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
   limit 1;
  v_bons := case when jsonb_typeof(v_extraction -> 'bons') = 'array' then v_extraction -> 'bons' else '[]'::jsonb end;
  if jsonb_array_length(v_bons) > 0 then
    -- Tous les bons LUS comptent, même un bon sans ligne ou un numéro en double ; et la lecture doit être juste (bons_de_facture rend des bons).
    if (select count(*) = count(x.cle) and count(distinct x.cle) = 1
          from (select case when jsonb_typeof(e.v -> 'chantier') = 'string' then public.norme_nom_chantier(e.v ->> 'chantier') end as cle from jsonb_array_elements(v_bons) e(v)) x)
       and exists (select 1 from public.bons_de_facture(p_facture_id)) then
      chantier_lu := btrim(v_bons -> 0 ->> 'chantier'); endroit := 'bons';
      return next;
    end if;
  elsif jsonb_typeof(v_extraction -> 'adresse_travaux') = 'string' and public.norme_nom_chantier(v_extraction ->> 'adresse_travaux') is not null then
    chantier_lu := btrim(v_extraction ->> 'adresse_travaux'); endroit := 'tete';
    return next;
  end if;
end $$;

-- ------------------------------------------------------------------ 2. La mémoire (règles de 158, mot pour mot, pour le nom de toute la facture)
create or replace function public.noms_chantiers_lus_retenir_facture() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_facture uuid; v_texte text; v_cle text; v_fournisseur uuid;
begin
  -- Seulement le choix d'une personne, par l'écran ou son assistant. Un robot, une migration, n8n : rien, et leur écriture passe.
  if v_robot then return null; end if;
  if not public.est_personne_valide(public.utilisateur_courant()) or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    return null;
  end if;
  if tg_table_name = 'affectations_achats' then v_facture := new.facture_id; else v_facture := new.id; end if;
  select n.chantier_lu into v_texte from public.nom_chantier_lu_facture(v_facture) n;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or public.nom_chantier_est_depot(v_cle) then
    return null;
  end if;
  v_fournisseur := public.fournisseur_facture_ia(v_facture);
  if v_fournisseur is null then
    return null;
  end if;
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur de ce fournisseur) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.fournisseur_id = v_fournisseur and n.archive_le is null) then
    return null;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id, fournisseur_id) values (left(v_texte, 200), v_cle, new.chantier_id, v_fournisseur)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;
drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.affectations_achats;
create trigger zz_noms_chantiers_lus_retenir_facture after insert on public.affectations_achats for each row
  when (new.question = 'ou' and new.niveau = 'facture' and new.reponse = 'chantier' and new.chantier_id is not null and new.origine = 'personne')
  execute function public.noms_chantiers_lus_retenir_facture();
drop trigger if exists zz_noms_chantiers_lus_retenir_facture on public.factures_identite;
create trigger zz_noms_chantiers_lus_retenir_facture after update of chantier_id on public.factures_identite for each row
  when (new.chantier_id is not null and new.chantier_id is distinct from old.chantier_id)
  execute function public.noms_chantiers_lus_retenir_facture();

-- ------------------------------------------------------------------ 3. La proposition sur « Toute la facture » (facture sans bon, nom lu en tête)
-- « offset 0 » : le fournisseur n'est calculé que pour une facture qui porte un nom en tête, une fois.
create or replace view public.v_chantiers_lus_factures with (security_invoker = true) as
select i.espace_id, i.id as facture_id, t.chantier_lu, p.chantier_id as chantier_propose_id, p.source, p.raison
  from public.factures_identite i
 cross join lateral (select n.chantier_lu from public.nom_chantier_lu_facture(i.id) n where n.endroit = 'tete' offset 0) t
 cross join lateral (select public.fournisseur_facture_ia(i.id) as fournisseur_id where t.chantier_lu is not null offset 0) f
 cross join lateral public.proposition_chantier_lu(t.chantier_lu, f.fournisseur_id) p;
comment on view public.v_chantiers_lus_factures is 'Le chantier lu en tête d''une facture sans bon de livraison, et le chantier proposé pour toute la facture (nom exact d''un chantier, ou écriture retenue chez ce fournisseur). Rien n''est enregistré : la personne valide.';

-- ------------------------------------------------------------------ 4. La table des Réglages (corps de 158 ; ajout marqué « 166 »)
create or replace view public.v_noms_chantiers_lus_fournisseurs with (security_invoker = true) as
with retenues as (select distinct n0.fournisseur_id, n0.cle from public.noms_chantiers_lus n0 where n0.archive_le is null and n0.fournisseur_id is not null),
portes as (   -- comme 136 : aucune facture lue si aucune écriture n'est retenue ; et seuls les bons des fournisseurs qui en ont une sont lus
  select f.fournisseur_id, k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
   cross join lateral (select b.chantier_lu from public.bons_chantiers_lus(i.id) b
                       union all select t.chantier_lu from public.nom_chantier_lu_facture(i.id) t where t.endroit = 'tete') lu   -- 166 : et le nom lu en tête
   cross join lateral (select public.norme_nom_chantier(lu.chantier_lu) as cle) k
   where exists (select 1 from retenues) and f.fournisseur_id in (select r.fournisseur_id from retenues r)
     and (f.fournisseur_id, k.cle) in (select r.fournisseur_id, r.cle from retenues r)
   group by 1, 2
)
select n.espace_id, n.id, n.ecrit, n.chantier_id, ch.nom as chantier_nom,
       (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) as chantier_ferme,
       n.cree_le as retenu_le, coalesce(p.nb, 0) as nb_proposes, n.fournisseur_id, fo.nom as fournisseur_nom
  from public.noms_chantiers_lus n
  join public.chantiers ch on ch.id = n.chantier_id
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join portes p on p.fournisseur_id = n.fournisseur_id and p.cle = n.cle
 where n.archive_le is null;
comment on view public.v_noms_chantiers_lus_fournisseurs is 'Réglages › Achats › « Noms de chantiers lus » : les écritures retenues en vigueur, leur fournisseur, leur chantier, et le nombre de bons (ou de factures sans bon) de ce fournisseur qui portent cette écriture.';

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage, comme 158)
revoke all on public.v_chantiers_lus_factures, public.v_noms_chantiers_lus_fournisseurs from public, porte, robot_reflets, indicateurs;
grant select on public.v_chantiers_lus_factures, public.v_noms_chantiers_lus_fournisseurs to porte;
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.v_chantiers_lus_factures, public.v_noms_chantiers_lus_fournisseurs from %I', r);
    end if;
  end loop;
  foreach f in array array['nom_chantier_lu_facture(uuid)', 'noms_chantiers_lus_retenir_facture()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre et mode d'emploi (deux phrases), puis la copie dans chaque espace (050)
select public.structure_debut();
update public.registre_tables
   set explication = 'Les noms de chantiers lus sur les factures et retenus, fournisseur par fournisseur : une écriture désigne un chantier chez un fournisseur. Retenue toute seule quand une personne choisit le chantier d''un bon, ou de toute la facture si elle ne porte qu''un seul nom ; supprimée (archivée) depuis les Réglages.'
 where nom_table = 'noms_chantiers_lus' and espace_id = public.espace_courant();
select public.remplir_mode_emploi();
update public.mode_emploi_objets
   set phrase_sans_creer = 'Une écriture se retient toute seule quand un chantier est choisi sur un bon de livraison ou sur toute la facture : elle ne s''ajoute pas à la main.'
 where objet = 'noms_chantiers_lus' and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
