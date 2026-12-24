-- 180 : L'ÉCRITURE À LA MAIN SUR LES BONS DE LIVRAISON (BL) SCANNÉS, INDICE DE CHANTIER (T57, 23/12/2026 ; suite de 139 et 157 ; écran : étapes « Bons de livraison » et « Chantiers »).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction, comptages avant et après identiques.
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 139, 157 et 158. MODIFIE DES DONNÉES EXISTANTES : NON (une table neuve, une vue, une fonction redéfinie, aucun « security definer »).
--
-- Un bon arrive en photo. Le chantier y est souvent écrit au stylo : pour tout le bon, ou un nom différent devant chaque ligne. La lecture automatique (139) le recopie DANS LE MÊME APPEL.
--   1. `achats_bl_ecritures_main` (source, AJOUT SEUL) : un texte écrit au stylo, et la ligne du bon qu'il vise (sa référence, sa désignation ; vides : tout le bon). Écrite par la
--      lecture automatique seule (rôle robot_lecture, voie robot:lecture). `sur` faux : l'IA hésite, le texte est montré et ne propose rien.
--   2. `v_bl_ecritures_main` : chaque texte et le chantier PROPOSÉ, par la règle qui existe déjà (proposition_chantier_lu, 158 : nom exact d'un chantier, ou écriture retenue chez ce
--      fournisseur ; jamais une ressemblance). Rien n'est affecté ici : seule une personne pose un chantier (affecter_facture). v_chantiers_lus_bons (136, 158), que lit la validation
--      automatique, n'est PAS touchée : un texte au stylo n'y entre jamais.
--   3. `noms_chantiers_lus_retenir()` (corps de 158, UN ajout marqué « 180 ») : quand la personne choisit pour un bon le chantier écrit au stylo sur son BL lié, le nom IMPRIMÉ de ce bon
--      (parfois le prénom de celui qui commande) n'est pas retenu comme une écriture de ce chantier.
-- Les BL déjà lus ne sont pas relus : rien n'est payé à l'installation.
-- APRÈS UN REJEU DE 007 : rejouer 139, 157, 158 puis 180. APRÈS UN REJEU DE 158 : rejouer 180 (sinon l'ajout du point 3 manque ; rien ne casse).
-- Retour arrière : scripts/180-revenir.sql, AVANT 157-revenir.sql, 139-revenir.sql, 158-revenir.sql et 136-revenir.sql. Rejouable. Prouvée par le test 180_bl_ecritures_main.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_recus') is null or to_regclass('public.achats_bl_liens') is null or to_regprocedure('public.proposition_chantier_lu(text, uuid)') is null then
    raise exception '180 demande les migrations 139 (lecture des BL), 157 (liens des BL) et 158 (noms de chantiers par fournisseur)';
  end if;
end $$;

-- Verrou du journal pris d'abord, comme 139 et 157.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table (AJOUT SEUL)
create table if not exists public.achats_bl_ecritures_main (
  id uuid primary key default gen_random_uuid(),
  bl_recu_id uuid not null,                                                       -- le BL scanné
  rang integer not null check (rang between 1 and 40),                            -- l'ordre de lecture sur le bon
  texte text not null check (char_length(texte) between 1 and 120 and texte !~ '[\x00-\x1f\x7f]'),   -- recopié tel qu'il est écrit
  sur boolean not null default true,                                              -- faux : l'IA hésite sur le texte
  ligne_reference text check (ligne_reference is null or (char_length(ligne_reference) between 1 and 80 and ligne_reference !~ '[\x00-\x1f\x7f]')),
  ligne_designation text check (ligne_designation is null or (char_length(ligne_designation) between 1 and 200 and ligne_designation !~ '[\x00-\x1f\x7f]')),
  lecture_ref text not null check (char_length(lecture_ref) between 1 and 120)    -- la lecture qui l'a rendu ('<bl_recu_id>/<essai>', comme 139)
);
select public.poser_socle('achats_bl_ecritures_main');
create unique index if not exists achats_bl_ecritures_main_un on public.achats_bl_ecritures_main (espace_id, bl_recu_id, rang);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_ecritures_main'::regclass and conname = 'achats_bl_ecritures_main_bl_fk') then
    alter table public.achats_bl_ecritures_main add constraint achats_bl_ecritures_main_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_ecritures_main_ajout_seul on public.achats_bl_ecritures_main;
create trigger achats_bl_ecritures_main_ajout_seul before update on public.achats_bl_ecritures_main for each row execute function public.ajout_seul();

create or replace function public.achats_bl_ecritures_main_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not (current_user = 'robot_lecture' and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture') then
    raise exception 'Écriture à la main des BL : réservée à la lecture automatique' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_ecritures_main_garde on public.achats_bl_ecritures_main;
create trigger achats_bl_ecritures_main_garde before insert on public.achats_bl_ecritures_main for each row execute function public.achats_bl_ecritures_main_garde();

-- ------------------------------------------------------------------ 2. La vue : le texte et le chantier proposé
-- Fournisseur : celui du SIREN lu sur le BL ; sans SIREN connu, seul le nom exact d'un chantier propose. « incertain » : l'IA hésite, rien n'est proposé.
create or replace view public.v_bl_ecritures_main with (security_invoker = true) as
select e.espace_id, e.bl_recu_id, e.rang, e.texte, e.sur, e.ligne_reference, e.ligne_designation,
       case when e.sur then p.chantier_id end as chantier_propose_id, case when e.sur then p.source end as source, case when e.sur then p.raison else 'incertain' end as raison
  from public.achats_bl_ecritures_main e
  left join lateral (select f.id from public.v_bl_recus r join public.fournisseurs f on f.siren = r.siren where r.bl_recu_id = e.bl_recu_id limit 1) fo on true
 cross join lateral public.proposition_chantier_lu(e.texte, fo.id) p;
comment on view public.v_bl_ecritures_main is 'Ce qui est écrit au stylo sur chaque BL scanné (pour tout le bon, ou devant une ligne) et le chantier proposé. Un indice : rien n''est enregistré, la personne choisit.';

-- ------------------------------------------------------------------ 3. La mémoire des noms imprimés (corps de 158 ; ajout marqué « 180 »)
create or replace function public.noms_chantiers_lus_retenir() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_texte text; v_cle text; v_fournisseur uuid;
begin
  select b.chantier_lu into v_texte from public.bons_chantiers_lus(new.facture_id) b where b.numero = new.bon_numero;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or public.nom_chantier_est_depot(v_cle) then
    return null;
  end if;
  v_fournisseur := public.fournisseur_facture_ia(new.facture_id);
  if v_fournisseur is null then   -- 158 : fournisseur inconnu : rien n'est retenu, et le choix du chantier réussit
    return null;
  end if;
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur DE CE FOURNISSEUR, 158) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.fournisseur_id = v_fournisseur and n.archive_le is null) then
    return null;
  end if;
  -- 180 : le chantier choisi est celui écrit au stylo, pour tout le bon, sur le BL lié à ce bon : le nom imprimé n'y est pour rien.
  -- (Vue ou droits retirés par un retour arrière : comme avant 180, le choix n'est jamais refusé.)
  if coalesce(has_table_privilege(to_regclass('public.v_bl_ecritures_main'), 'select'), false) and has_table_privilege('public.achats_bl_liens', 'select') then
    if exists (select 1 from (select distinct on (l.bl_recu_id) l.bl_recu_id, l.geste from public.achats_bl_liens l
                               where l.facture_id = new.facture_id and l.bon_numero = new.bon_numero order by l.bl_recu_id, l.ordre desc) d
                 join public.v_bl_ecritures_main e on e.bl_recu_id = d.bl_recu_id
                where d.geste = 'valide' and e.ligne_reference is null and e.ligne_designation is null and e.chantier_propose_id = new.chantier_id
                  and public.norme_nom_chantier(e.texte) is distinct from v_cle) then
      return null;
    end if;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id, fournisseur_id) values (left(v_texte, 200), v_cle, new.chantier_id, v_fournisseur)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;

-- ------------------------------------------------------------------ 4. Registre, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_ecritures_main', 'source', null, null, false,
   'Ce qui est écrit au stylo sur chaque bon de livraison scanné, et la ligne du bon visée : un indice du chantier, jamais une affectation. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; un seul texte par BL et par rang (index).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_listes_socle('achats_bl_ecritures_main');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_ecritures_main');
select public.poser_id_fige('achats_bl_ecritures_main');
select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (qui archive ces lignes) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_ecritures_main' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_ecritures_main' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'L''écriture à la main d''un bon de livraison se lit toute seule, avec son numéro.'
 where objet = 'achats_bl_ecritures_main';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Ce qui a été lu ne change jamais : le chantier se choisit sur la facture.'
 where objet = 'achats_bl_ecritures_main' and champ in ('bl_recu_id', 'rang', 'texte', 'sur', 'ligne_reference', 'ligne_designation', 'lecture_ref');
select public.structure_fin();

-- ------------------------------------------------------------------ 5. DROITS (tout est retiré puis donné un par un)
revoke all on public.achats_bl_ecritures_main, public.v_bl_ecritures_main from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.achats_bl_ecritures_main, public.v_bl_ecritures_main to porte;
grant insert (bl_recu_id, rang, texte, sur, ligne_reference, ligne_designation, lecture_ref) on public.achats_bl_ecritures_main to robot_lecture;   -- ajoute, ne relit pas
revoke all on function public.achats_bl_ecritures_main_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.noms_chantiers_lus_retenir() from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.noms_chantiers_lus_retenir() to porte;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
