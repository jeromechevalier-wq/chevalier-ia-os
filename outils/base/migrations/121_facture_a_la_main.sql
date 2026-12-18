-- 121 : LA FACTURE FOURNISSEUR « À LA MAIN » (spec facture-sans-pdf, brief A1a ; base seule : aucun écran, l'écran est A2).
-- PLAN : PAS ENCORE INSTALLÉE. À installer avec l'accord de Jérôme, dans chaque espace qui a les Achats : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après.
-- Aucune ligne existante n'est écrite ; aucune fonction installée n'est redéfinie (aucune fonction de la Trésorerie, aucun cadenas des scans, aucune vue existante) ; deux tables
-- neuves, deux vues neuves, des fonctions neuves. Rejouable.
--
-- Ce que fait ce fichier :
--   1. factures_a_la_main (SOURCE, ajout seul) : la marque « saisie à la main » d'une facture (une ligne par facture). L'état « à réclamer » n'est PAS rangé : il est CALCULÉ
--      (facture_est_a_reclamer = la facture est marquée ET aucun de ses scans n'a de fichier). Il tombe tout seul quand un PDF est rattaché.
--   2. factures_meme_refus (SOURCE, ajout seul) : « Non, ce sont deux factures » : le couple (saisie, facture arrivée) n'est plus reproposé.
--   3. factures_saisir_main(fournisseur, TTC, date, [identité d'un scan qui vient d'être inséré], [HT]) : crée (ou reprend) l'identité de la facture, pose les cases de l'état,
--      pose cinq corrections au plus (fournisseur = nom de la fiche, date, TTC et, SEULEMENT si le HT est donné, HT et TVA = TTC - HT calculée, jamais saisie) avec le motif
--      « information_du_fournisseur » (jamais « erreur_de_lecture » : une saisie à la main ne pollue pas les statistiques d'erreurs de l'IA), puis inscrit la marque.
--      Rend { ok, facture_id, avertissements } ; avertit sans bloquer : doublon_probable.
--   4. factures_refuser_meme(saisie, facture arrivée) : écrit le refus mémorisé.
--   5. v_factures_meme_possible : les couples (facture à réclamer M, facture arrivée A) à proposer : même fournisseur (celui de A = fournisseur_facture_ia(A)), même TTC au centime.
--      Calcul SIMPLE : une jointure par égalité. A : avec fichier, non rejetée, pas d'essai, pas saisie à la main, aucun refus mémorisé. M : à réclamer, non rejetée, pas d'essai.
--   6. v_factures_a_reclamer : une ligne par facture saisie à la main (a_reclamer vrai ou faux), pour que les listes l'ajoutent sans appel de fonction par ligne.
--   7. Droits : porte seule appelle les fonctions et lit les vues ; les rôles de robot sont refusés PAR LES FONCTIONS (voie et rôle), même s'ils gardent le droit d'exécuter après un rejeu de 007.
-- Hors périmètre : le geste « Oui, c'est la même facture » (A1b), l'écran (A2), toute écriture de Trésorerie.
-- Le pont Achats -> Trésorerie (083, inchangé) donne à une facture saisie à la main UNE ligne de Trésorerie au passage de la routine, avec une échéance SANS date.
--
-- Refus : errcode P0001 et un code dans « detail » (le serveur le traduit en français) : voie_refusee, qui_obligatoire, fournisseur_introuvable, montant_invalide,
-- montant_ht_invalide, montant_ht_superieur_ttc, date_obligatoire, date_invalide, facture_introuvable, deja_a_la_main, couple_inconnu ; et facture_main_hors_porte (écriture directe).
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 004, 036, 074, 104 et 113. Ne dépend ni de 083 ni de 120.
--   (2) Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 121 (ses « revoke » reprennent ce que 007 redonne). Tout rejeu va jusqu'à la DERNIÈRE migration.
--   (3) Retour arrière : scripts/121-revenir.sql (retire les droits de porte ; garde tables, lignes et cadenas).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.v_factures_test') is null or to_regclass('public.factures_rejets') is null
     or to_regprocedure('public.corriger_champ(uuid, text, text, text, text, uuid)') is null
     or to_regprocedure('public.assurer_cases_facture(uuid, text)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null
     or to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null
     or to_regprocedure('public.espace_modele()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '121 demande les migrations 004, 036, 050, 074, 104 et 113';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables (ajout seul, jamais d'effacement)
create table if not exists public.factures_a_la_main (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null
);
select public.poser_socle('factures_a_la_main');
alter table public.factures_a_la_main drop constraint if exists factures_a_la_main_facture_fk;
alter table public.factures_a_la_main add constraint factures_a_la_main_facture_fk
  foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
create unique index if not exists factures_a_la_main_une_par_facture on public.factures_a_la_main (espace_id, facture_id);

create table if not exists public.factures_meme_refus (
  id uuid primary key default gen_random_uuid(),
  manuelle_id uuid not null,
  autre_id uuid not null
);
select public.poser_socle('factures_meme_refus');
alter table public.factures_meme_refus drop constraint if exists factures_meme_refus_manuelle_fk;
alter table public.factures_meme_refus add constraint factures_meme_refus_manuelle_fk
  foreign key (espace_id, manuelle_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_refus drop constraint if exists factures_meme_refus_autre_fk;
alter table public.factures_meme_refus add constraint factures_meme_refus_autre_fk
  foreign key (espace_id, autre_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_refus drop constraint if exists factures_meme_refus_deux;
alter table public.factures_meme_refus add constraint factures_meme_refus_deux check (manuelle_id <> autre_id);
create unique index if not exists factures_meme_refus_un_par_couple on public.factures_meme_refus (espace_id, manuelle_id, autre_id);

drop trigger if exists factures_a_la_main_ajout_seul on public.factures_a_la_main;
create trigger factures_a_la_main_ajout_seul before update on public.factures_a_la_main for each row execute function public.ajout_seul();
drop trigger if exists factures_meme_refus_ajout_seul on public.factures_meme_refus;
create trigger factures_meme_refus_ajout_seul before update on public.factures_meme_refus for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. La voie et le rôle de l'appelant (liste POSITIVE, comme corriger_champ ; jamais un robot)
-- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits (même règle que le cadenas des contacts, 078). Le compte propriétaire (migration) n'en est pas un.
create or replace function public.facture_main_appelant_robot() returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
         or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
             and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                   and pg_has_role(current_user, r.oid, 'USAGE')))
$$;

create or replace function public.facture_main_voie_permise() returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(public.par_ou_courant(), '') = any (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) and not public.facture_main_appelant_robot()
$$;

-- Le cadenas des deux tables : elles ne s'écrivent QUE par les fonctions ci-dessous (marque posée par elles, jamais par un rôle de robot, même s'il la pose lui-même).
create or replace function public.facture_main_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.facture_main_porte', true), '') <> '1' or public.facture_main_appelant_robot() then
    raise exception 'Une facture saisie à la main et un refus de rapprochement s''écrivent par la fiche de la facture' using errcode = 'P0001', detail = 'facture_main_hors_porte';
  end if;
  return new;
end $$;
drop trigger if exists ab_factures_a_la_main_garde on public.factures_a_la_main;
create trigger ab_factures_a_la_main_garde before insert on public.factures_a_la_main for each row execute function public.facture_main_garde();
drop trigger if exists ab_factures_meme_refus_garde on public.factures_meme_refus;
create trigger ab_factures_meme_refus_garde before insert on public.factures_meme_refus for each row execute function public.facture_main_garde();

-- ------------------------------------------------------------------ 3. L'état « à réclamer » (calculé)
create or replace function public.facture_est_a_reclamer(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.factures_a_la_main m where m.facture_id = p_facture_id)
     and not exists (select 1 from public.factures_scans s where s.facture_id = p_facture_id and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null)
$$;

-- Une ligne par facture saisie à la main : a_reclamer vrai tant qu'aucun scan n'a de fichier (jointure : jamais un appel de fonction par ligne de liste).
create or replace view public.v_factures_a_reclamer with (security_invoker = true) as
select m.espace_id, m.facture_id, m.cree_le as saisie_le, m.cree_par as saisie_par,
       not exists (select 1 from public.factures_scans s where s.espace_id = m.espace_id and s.facture_id = m.facture_id
                    and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null) as a_reclamer
  from public.factures_a_la_main m;

-- ------------------------------------------------------------------ 4. Saisir une facture à la main
create or replace function public.factures_saisir_main(p_fournisseur_id uuid, p_montant_ttc numeric, p_date_facture date,
                                                       p_facture_id uuid default null, p_montant_ht numeric default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_nom text; v_siren text; v_id uuid; v_i public.factures_identite%rowtype;
  v_av text[] := array[]::text[];
  v_ids uuid[];
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une facture se saisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Cette saisie demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Le fournisseur : de cet espace (la sécurité par ligne cache les autres) et pas archivé.
  select f.nom, f.siren into v_nom, v_siren from public.fournisseurs f where f.id = p_fournisseur_id and f.archive_le is null;
  if not found then
    raise exception 'Fournisseur introuvable ou archivé' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if p_montant_ttc is null or p_montant_ttc <= 0 or p_montant_ttc >= 10000000000 or p_montant_ttc <> round(p_montant_ttc, 2) then
    raise exception 'Le montant doit être supérieur à zéro, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_invalide';
  end if;
  if p_montant_ht is not null and (p_montant_ht < 0 or p_montant_ht >= 10000000000 or p_montant_ht <> round(p_montant_ht, 2)) then
    raise exception 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_ht_invalide';
  end if;
  if p_montant_ht is not null and p_montant_ht > p_montant_ttc then
    raise exception 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises' using errcode = 'P0001', detail = 'montant_ht_superieur_ttc';
  end if;
  if p_date_facture is null then
    raise exception 'La date de la facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
  end if;
  if not isfinite(p_date_facture) or extract(year from p_date_facture) < 2000 or p_date_facture > current_date + 400 then
    raise exception 'Cette date ne paraît pas juste' using errcode = 'P0001', detail = 'date_invalide';
  end if;

  if p_facture_id is null then
    insert into public.factures_identite (fournisseur_id) values (p_fournisseur_id) returning id into v_id;
    perform public.assurer_cases_facture(v_id, 'arrivee');   -- les cases attendues de l'état (agence, chantier), comme une facture qui arrive
  else
    -- L'identité qu'un scan de PDF vient de créer, DANS CETTE TRANSACTION (le serveur insère le scan, puis appelle cette fonction) : jamais une facture déjà connue.
    select * into v_i from public.factures_identite i where i.id = p_facture_id for update;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if exists (select 1 from public.factures_a_la_main m where m.facture_id = p_facture_id) then
      raise exception 'Cette facture est déjà enregistrée à la main' using errcode = 'P0001', detail = 'deja_a_la_main';
    end if;
    if v_i.cree_le <> now() or v_i.fournisseur_id is not null or public.statut_de_facture(p_facture_id) <> 'a_valider' then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    v_id := p_facture_id;
    update public.factures_identite set fournisseur_id = p_fournisseur_id where id = v_id;
    perform public.assurer_cases_facture(v_id, 'arrivee');
  end if;

  -- Les valeurs saisies, par les fonctions de correction (la voie est celle de l'appelant ; motif : une information du fournisseur, jamais une erreur de lecture de l'IA).
  perform public.corriger_champ(v_id, 'fournisseur', left(v_nom, 200), 'information_du_fournisseur');
  perform public.corriger_champ(v_id, 'date_facture', to_char(p_date_facture, 'YYYY-MM-DD'), 'information_du_fournisseur');
  perform public.corriger_champ(v_id, 'montant_ttc', p_montant_ttc::text, 'information_du_fournisseur');
  if p_montant_ht is not null then
    perform public.corriger_champ(v_id, 'montant_ht', p_montant_ht::text, 'information_du_fournisseur');
    perform public.corriger_champ(v_id, 'montant_tva', (p_montant_ttc - p_montant_ht)::text, 'information_du_fournisseur');   -- calculée ici, jamais saisie
  end if;

  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_a_la_main (facture_id) values (v_id);
  perform set_config('app.facture_main_porte', '', true);

  -- Avertir sans bloquer : une autre facture du même fournisseur, du même TTC et de la même date (non rejetée, pas d'essai). Les identités du fournisseur d'abord (petit ensemble).
  v_ids := array(select i.id from public.factures_identite i
                  where i.id <> v_id
                    and (i.fournisseur_id = p_fournisseur_id
                         or i.etablissement_id in (select e.id from public.etablissements_fournisseur e where e.fournisseur_id = p_fournisseur_id)
                         or (v_siren is not null and i.fournisseur_siren = v_siren)));
  if exists (select 1 from public.factures f
              where f.id = any (v_ids) and f.montant_ttc = p_montant_ttc and f.date_facture = p_date_facture and f.statut <> 'refusee'
                and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)) then
    v_av := array_append(v_av, 'doublon_probable');
  end if;
  return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av));
end $$;

-- ------------------------------------------------------------------ 5. Les couples à proposer
-- Calculé UNE fois par fournisseur (pas une fois par saisie) : (1) les quelques factures à réclamer, (2) les identités de leurs fournisseurs (trois voies par index), écartées d'abord par les tables
-- légères (un scan avec fichier, pas saisie à la main, pas d'essai), (3) seulement ensuite la vue lourde factures, sur ces seules lignes et sur le même TTC.
create or replace view public.v_factures_meme_possible with (security_invoker = true) as
with m as materialized (
  select h.espace_id, h.facture_id, public.fournisseur_facture_ia(h.facture_id) as fournisseur_id
    from public.factures_a_la_main h
   where public.facture_est_a_reclamer(h.facture_id)
     and public.statut_de_facture(h.facture_id) <> 'refusee'
     and not exists (select 1 from public.v_factures_test t where t.facture_id = h.facture_id)
), fo as materialized (
  select x.espace_id, x.fournisseur_id, f.siren
    from (select distinct espace_id, fournisseur_id from m) x
    join public.fournisseurs f on f.espace_id = x.espace_id and f.id = x.fournisseur_id
), c as materialized (
  select u.espace_id, u.fournisseur_id, u.id
    from (select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and i.fournisseur_id = fo.fournisseur_id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.etablissements_fournisseur e on e.espace_id = fo.espace_id and e.fournisseur_id = fo.fournisseur_id
                                                       join public.factures_identite i on i.espace_id = e.espace_id and i.etablissement_id = e.id
          union
          select fo.espace_id, fo.fournisseur_id, i.id from fo join public.factures_identite i on i.espace_id = fo.espace_id and fo.siren is not null and i.fournisseur_siren = fo.siren) u
   where exists (select 1 from public.factures_scans s where s.espace_id = u.espace_id and s.facture_id = u.id and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null)
     and not exists (select 1 from public.factures_a_la_main h2 where h2.espace_id = u.espace_id and h2.facture_id = u.id)
     and not exists (select 1 from public.v_factures_test t where t.facture_id = u.id)
     and public.fournisseur_facture_ia(u.id) = u.fournisseur_id
) , l as materialized (
  -- la vue lourde factures, UNE fois, sur les seules lignes utiles (les saisies et leurs candidates) : jamais une fois par couple
  select f.id, f.montant_ttc, f.date_facture, f.numero, f.statut
    from public.factures f
   where f.id in (select facture_id from m union select id from c)
), ma as materialized (
  select m.espace_id, m.facture_id, m.fournisseur_id, l.montant_ttc, l.date_facture from m join l on l.id = m.facture_id where l.montant_ttc is not null
), ca as materialized (
  select c.espace_id, c.fournisseur_id, c.id, l.montant_ttc, l.date_facture, l.numero from c join l on l.id = c.id where l.statut <> 'refusee'
)
select ma.espace_id, ma.facture_id as manuelle_id, ca.id as autre_id, ma.fournisseur_id,
       fou.nom as fournisseur, ma.montant_ttc, ma.date_facture as date_manuelle, ca.date_facture as date_autre, ca.numero as numero_autre
  from ma
  join ca on ca.espace_id = ma.espace_id and ca.fournisseur_id = ma.fournisseur_id and ca.montant_ttc = ma.montant_ttc and ca.id <> ma.facture_id
  join public.fournisseurs fou on fou.espace_id = ma.espace_id and fou.id = ma.fournisseur_id
 where not exists (select 1 from public.factures_meme_refus r where r.espace_id = ma.espace_id and r.manuelle_id = ma.facture_id and r.autre_id = ca.id);

-- ------------------------------------------------------------------ 6. « Non, ce sont deux factures »
create or replace function public.factures_refuser_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.utilisateur_courant();
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if not exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_manuelle_id and p.autre_id = p_autre_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_refus (manuelle_id, autre_id) values (p_manuelle_id, p_autre_id)
    on conflict (espace_id, manuelle_id, autre_id) do nothing;   -- double clic : le second passage rend « ok » aussi
  perform set_config('app.facture_main_porte', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ 7. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_a_la_main, public.factures_meme_refus from public, porte, robot_reflets, indicateurs;
grant select, insert on public.factures_a_la_main, public.factures_meme_refus to porte;   -- écrites par les fonctions (droits de l'appelant) ; le cadenas refuse le reste
grant select on public.factures_a_la_main, public.factures_meme_refus to robot_reflets, indicateurs;
revoke all on public.v_factures_a_reclamer, public.v_factures_meme_possible from public, porte, robot_reflets, indicateurs;
grant select on public.v_factures_a_reclamer, public.v_factures_meme_possible to porte;   -- les robots n'ont pas les fonctions que ces vues appellent
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.factures_a_la_main, public.factures_meme_refus, public.v_factures_a_reclamer, public.v_factures_meme_possible from %I', r);
    end if;
  end loop;
  foreach f in array array['factures_saisir_main(uuid, numeric, date, uuid, numeric)', 'factures_refuser_meme(uuid, uuid)', 'facture_est_a_reclamer(uuid)',
                           'facture_main_voie_permise()', 'facture_main_appelant_robot()', 'facture_main_garde()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_a_la_main', 'source', null, null, false,
   'La marque « saisie à la main » d''une facture fournisseur (sans PDF d''abord, ou avec). L''étiquette « Facture à réclamer » est calculée : marque posée et aucun fichier rattaché.',
   'Une ligne par facture saisie à la main (la clé est la facture elle-même) ; écrite seulement par la fonction de saisie, en ajout seul.'),
  ('factures_meme_refus', 'source', null, null, false,
   'Les couples (facture saisie à la main, facture arrivée) que la personne a refusés : « Non, ce sont deux factures ». Ils ne sont plus reproposés.',
   'Un couple de deux factures, sans clé naturelle plus simple ; écrite seulement par la fonction du refus, en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('factures_a_la_main');
select public.poser_listes_socle('factures_meme_refus');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_a_la_main');
select public.poser_par_ou('factures_meme_refus');
select public.poser_id_fige('factures_a_la_main');
select public.poser_id_fige('factures_meme_refus');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Une facture saisie à la main s''enregistre par le bouton des factures fournisseur (ou par l''assistant).'
 where objet = 'factures_a_la_main';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Ce choix se fait dans la fenêtre « C''est la même facture ? » (ou par l''assistant).'
 where objet = 'factures_meme_refus';
create or replace function pg_temp.cas_121(p_objet text, p_champ text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, 'saisi', 'non', p_phrase, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_121('factures_a_la_main', c, 'Une facture saisie à la main ne se modifie pas ici : ses valeurs se corrigent sur la fiche de la facture.') from unnest(array['facture_id', 'archive_le']) c;
select pg_temp.cas_121('factures_meme_refus', c, 'Un refus de rapprochement ne se modifie pas : il est gardé tel quel.') from unnest(array['manuelle_id', 'autre_id', 'archive_le']) c;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
