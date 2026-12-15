-- 093 : les IBAN RECONNUS (simplification des factures, PR A2-1 : la base seulement ; aucun code JavaScript, aucun outil, aucun écran, aucun appel à une IA).
-- « Cet IBAN, pour ce fournisseur, a été reconnu par cette personne, ce jour-là, depuis l'écran. » Rangé A PART : jamais d'écriture dans factures.iban_normalise, extraction ni les scans (la valeur lue
-- n'est jamais écrasée) ; l'humain a le dernier mot (reconnaître et retirer ; aucune ligne ne s'efface).
-- PLAN : pas encore installée. Installation SEULE, par son fichier, sur une base à 087 au moins : sauvegarde avant, répétition à blanc, une transaction, accord de Jérôme, chaque espace.
-- Elle ne demande NI 088 NI 089 NI 090 NI 091 NI 092 (088 est absente de la production : jamais un rejeu complet). Elle dépend de : 004 (factures_identite, vue factures), 074 (v_factures_corrections_etat), 009 (par ou, id figé, listes),
-- 013 (mode d'emploi), 036 (v_factures_test), 050 (espaces) et des rôles robot_courrier (054) et robot_lecture (058). Aucun objet existant n'est modifié ; aucune ligne existante n'est lue ni réécrite.
--
-- Ce que fait ce fichier :
--   1. Une table, ibans_reconnus : la clé du fournisseur (un SIREN OU un numéro de TVA de l'UE, exactement l'un des deux), l'IBAN normalisé, la facture qui a servi. « Reconnu » = cree_le / cree_par
--      (posés par la base, jamais par l'appelant) ; « retiré » = archive_le / archive_par (le socle : les deux ou aucun, posés par la base) ; « par où » = par_ou (toujours « ecran »).
--   2. Un cadenas (déclencheur ba_) : aucune écriture directe, quel que soit l'appelant (y compris un rôle de robot, refusé par lui-même) ; l'identité d'une ligne ne change jamais ; seul le retrait
--      (archive_le / archive_par, de vide à rempli, une fois) passe ; aucune suppression (le socle).
--   3. Deux fonctions, le SEUL chemin d'écriture, pour UNE PERSONNE depuis l'ÉCRAN (la base refuse tout autre chemin, même quand les droits sont rendus) :
--        reconnaitre_iban(facture, SIREN, TVA UE, qui, qui_id) : la base LIT elle-même l'IBAN de la facture (aucun IBAN ne voyage) ; idempotente (déjà reconnu : rien d'écrit, « deja_reconnu »).
--        retirer_iban_reconnu(id, qui, qui_id) : pose archive_le / archive_par ; la ligne reste.
--      Refus (errcode P0001, code dans « detail », le service les traduit en français) : voie_refusee, personne_obligatoire, facture_introuvable, iban_non_reconnaissable, fournisseur_non_identifie,
--      cle_fournisseur_invalide, cle_fournisseur_differente, facture_refusee, facture_de_test, facture_avoir, introuvable, deja_retire ; et, pour une écriture hors des fonctions : iban_hors_fonction, cle_metier_figee, iban_retrait_seul.
--   4. Une vue de lecture, v_ibans_reconnus (security_invoker, un seul select) : les reconnaissances actives.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE : son fichier, jamais un rejeu complet (088 est absente de la production).
--   (2) Un rejeu de 007 redonne select, insert et update sur la table, select sur la vue et execute sur les fonctions à porte, robot_reflets (n8n) et indicateurs : REJOUER 093 ensuite (ses « revoke »
--       reprennent tout). Même sans cela, la base refuse l'écriture directe (cadenas) et tout chemin autre que l'écran (fonctions) : c'est la seule couche qui tient après un rejeu de 007.
--   (3) Limites connues, voulues : (a) une reconnaissance reste quand sa facture est archivée, ou refusée APRÈS coup : A2-2 doit IGNORER une reconnaissance dont la facture d'origine (facture_id de la vue) est refusée ou de test (décision prise seul, à confirmer) ; (b) un SIREN corrigé à la main APRÈS une reconnaissance : elle reste sous l'ancien
--       SIREN ; (c) la base compare le SIREN reçu au SIREN AFFICHÉ de la facture (074, correction à la main comprise : refus cle_fournisseur_differente) ; la clé « TVA de l'UE » n'est pas comparée (la base ne sait pas la lire), le serveur la calcule (A2-2) ; (d) la clé modulo 97 de l'IBAN
--       n'est pas vérifiée ici (le serveur le fait) : la base vérifie la forme seulement.
--   (4) Le journal automatique du socle (zz_socle_journal) recopie la ligne (IBAN compris) dans journal_modifications, lisible par n8n (le seul robot qui le lise) et par porte : « aucun droit pour n8n » ne vaut que
--       pour la table, la vue et les fonctions (décision prise seul, comme 091 et 092).
--   (5) Les fonctions et déclencheurs de ce fichier sont volatiles (défaut), jamais « stable ». Aucune fonction « security definer ».
-- Rejouable. Retour arrière : scripts/093-revenir.sql (aucune ligne n'est effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures') is null or to_regclass('public.v_factures_test') is null or to_regclass('public.v_factures_corrections_etat') is null
     or to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null
     or to_regprocedure('public.poser_listes_socle(text)') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null
     or to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.poser_liste_tables_journal()') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.par_ou_courant()') is null
     or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '093 demande les migrations 001, 004 (factures), 009, 012, 013, 036 (v_factures_test), 074 (v_factures_corrections_etat), 050 (espaces) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.ibans_reconnus (
  id uuid primary key default gen_random_uuid(),
  fournisseur_siren text,                                                               -- la clé du fournisseur : un SIREN OU un numéro de TVA de l'UE (exactement l'un des deux)
  fournisseur_tva_ue text,
  iban_normalise text not null,                                                         -- l'IBAN LU sur la facture, copié par la fonction (jamais donné par l'appelant)
  facture_id uuid not null                                                              -- la facture qui a servi à reconnaître
);
select public.poser_socle('ibans_reconnus');
select public.poser_listes_socle('ibans_reconnus');
select public.poser_par_ou('ibans_reconnus');
-- public.factures est une VUE : la clé étrangère vise la table d'identité des factures.
alter table public.ibans_reconnus drop constraint if exists ibans_reconnus_facture_fk;
alter table public.ibans_reconnus add constraint ibans_reconnus_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
comment on table public.ibans_reconnus is 'Les IBAN reconnus par une personne : « cet IBAN, pour ce fournisseur, est le bon ». Rangés à part : la valeur lue sur la facture n''est jamais écrasée. Écrite seulement par reconnaitre_iban et retirer_iban_reconnu (depuis l''écran) ; jamais effacée : un IBAN retiré garde sa ligne (archive_le).';
comment on column public.ibans_reconnus.fournisseur_siren is 'La clé du fournisseur quand il a un SIREN (9 chiffres). Exactement l''une des deux clés (SIREN ou numéro de TVA de l''UE) est remplie.';
comment on column public.ibans_reconnus.fournisseur_tva_ue is 'La clé du fournisseur quand il n''a pas de SIREN : son numéro de TVA de l''UE (2 lettres puis 2 à 12 lettres ou chiffres, sans espace). Exactement l''une des deux clés est remplie.';
comment on column public.ibans_reconnus.iban_normalise is 'L''IBAN reconnu, en majuscules et sans espace, copié depuis la facture par la base (jamais donné par l''appelant). Forme seulement : la clé modulo 97 est vérifiée par le serveur.';
comment on column public.ibans_reconnus.facture_id is 'La facture qui a servi à reconnaître cet IBAN (même espace).';

select public.poser_contrainte_liste('ibans_reconnus', 'ibans_reconnus_cle_liste',
  '(fournisseur_siren is null) <> (fournisseur_tva_ue is null) '
  || 'and (fournisseur_siren is null or fournisseur_siren ~ ''^[0-9]{9}$'') '
  || 'and (fournisseur_tva_ue is null or fournisseur_tva_ue ~ ''^[A-Z]{2}[A-Z0-9]{2,12}$'')');
select public.poser_contrainte_liste('ibans_reconnus', 'ibans_reconnus_iban_liste', 'iban_normalise ~ ''^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$''');
-- Une seule reconnaissance ACTIVE par (espace, fournisseur, IBAN) ; une expression, car deux clés vides ne se comparent pas.
create unique index if not exists ibans_reconnus_un_actif on public.ibans_reconnus (espace_id, (coalesce(fournisseur_siren, 'tva:' || fournisseur_tva_ue)), iban_normalise) where archive_le is null;
create index if not exists ibans_reconnus_facture_idx on public.ibans_reconnus (espace_id, facture_id);

-- ------------------------------------------------------------------ 2. Le cadenas (déclencheur « ba_ » : lu APRÈS le « par où » posé par le socle ; par_ou_courant() lit app.par_ou)
create or replace function public.ibans_reconnus_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant();
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits. Le compte propriétaire (la reprise de la migration) n'en est pas un, même superutilisateur (pour lui,
  -- pg_has_role répond toujours vrai) ou créateur des rôles (membre sans héritage, comme dans Cloud SQL).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.ibans_reconnus_fonction', true), '') = '1' and not v_robot;
begin
  if not v_fonction then
    raise exception 'ibans_reconnus : un IBAN se reconnaît depuis l''écran des factures (jamais par une écriture directe)' using errcode = 'P0001', detail = 'iban_hors_fonction';
  end if;
  if v_par_ou is null or v_par_ou <> 'ecran' then
    raise exception 'ibans_reconnus : un IBAN se reconnaît depuis l''écran seulement' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'ibans_reconnus : un IBAN est reconnu par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if tg_op = 'UPDATE' then
    -- L'identité d'une ligne ne change JAMAIS ; seul le retrait (de vide à rempli, une fois) passe.
    if new.fournisseur_siren is distinct from old.fournisseur_siren or new.fournisseur_tva_ue is distinct from old.fournisseur_tva_ue
       or new.iban_normalise is distinct from old.iban_normalise or new.facture_id is distinct from old.facture_id
       or new.cree_le is distinct from old.cree_le or new.cree_par is distinct from old.cree_par then
      raise exception 'ibans_reconnus : l''identité d''une reconnaissance ne change jamais' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
    if old.archive_le is not null or new.archive_le is null then
      raise exception 'ibans_reconnus : une reconnaissance se retire une fois, jamais se remet ni se modifie' using errcode = 'P0001', detail = 'iban_retrait_seul';
    end if;
  elsif new.archive_le is not null then
    raise exception 'ibans_reconnus : une reconnaissance ne naît pas retirée' using errcode = 'P0001', detail = 'iban_retrait_seul';
  end if;
  return new;
end $$;
drop trigger if exists ba_ibans_reconnus_garde on public.ibans_reconnus;
create trigger ba_ibans_reconnus_garde before insert or update on public.ibans_reconnus for each row execute function public.ibans_reconnus_garde();

-- ------------------------------------------------------------------ 3. Les deux fonctions (droits de l'appelant, jamais « security definer » ; rôle porte seulement)
-- Rend {"id": …, "deja_reconnu": vrai|faux}. La base LIT l'IBAN de la facture ; aucun IBAN n'est donné par l'appelant.
create or replace function public.reconnaitre_iban(p_facture_id uuid, p_fournisseur_siren text, p_fournisseur_tva_ue text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_siren text := nullif(btrim(coalesce(p_fournisseur_siren, '')), '');
  v_tva text := nullif(upper(regexp_replace(coalesce(p_fournisseur_tva_ue, ''), '\s', '', 'g')), '');
  v_f record; v_iban text; v_cle text; v_id uuid; v_espace text; v_affiche text;
begin
  if public.par_ou_courant() is distinct from 'ecran' then
    raise exception 'Un IBAN se reconnaît depuis l''écran des factures seulement' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'Un IBAN est reconnu par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if v_qui is distinct from public.utilisateur_courant() then
    raise exception 'La personne donnée n''est pas celle de la requête' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  select f.statut::text as statut, coalesce(f.type_document, 'facture') as type_document, f.iban_normalise into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_f.statut = 'refusee' then
    raise exception 'Une facture refusée ne sert pas à reconnaître un IBAN' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if exists (select 1 from public.v_factures_test t where t.facture_id = p_facture_id) then
    raise exception 'Une facture de test ne sert pas à reconnaître un IBAN' using errcode = 'P0001', detail = 'facture_de_test';
  end if;
  if v_f.type_document = 'avoir' then
    raise exception 'Un avoir ne sert pas à reconnaître un IBAN' using errcode = 'P0001', detail = 'facture_avoir';
  end if;
  v_iban := upper(regexp_replace(coalesce(v_f.iban_normalise, ''), '\s', '', 'g'));
  if v_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' then
    raise exception 'Cette facture n''a pas d''IBAN lisible à reconnaître' using errcode = 'P0001', detail = 'iban_non_reconnaissable';
  end if;
  if v_siren is null and v_tva is null then
    raise exception 'Le fournisseur de cette facture n''est pas identifié (ni SIREN ni numéro de TVA de l''UE)' using errcode = 'P0001', detail = 'fournisseur_non_identifie';
  end if;
  if (v_siren is not null and v_tva is not null) or (v_siren is not null and v_siren !~ '^[0-9]{9}$') or (v_tva is not null and v_tva !~ '^[A-Z]{2}[A-Z0-9]{2,12}$') then
    raise exception 'La clé du fournisseur est invalide (un SIREN de 9 chiffres, ou un numéro de TVA de l''UE, pas les deux)' using errcode = 'P0001', detail = 'cle_fournisseur_invalide';
  end if;
  -- Le SIREN reçu doit être celui AFFICHÉ de la facture (correction à la main comprise, 074). La clé « TVA de l'UE » n'est pas comparée : la base ne sait pas la lire (limite connue).
  if v_siren is not null then
    select e.fournisseur_siren_affiche into v_affiche from public.v_factures_corrections_etat e where e.facture_id = p_facture_id;
    if v_siren is distinct from v_affiche then
      raise exception 'Le SIREN donné n''est pas celui de cette facture' using errcode = 'P0001', detail = 'cle_fournisseur_differente';
    end if;
  end if;
  v_cle := coalesce(v_siren, 'tva:' || v_tva);
  -- Deux reconnaissances en même temps du même IBAN pour le même fournisseur passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('ibans_reconnus|' || v_espace || '|' || v_cle || '|' || v_iban, 0));
  select r.id into v_id from public.ibans_reconnus r
   where r.espace_id = v_espace and coalesce(r.fournisseur_siren, 'tva:' || r.fournisseur_tva_ue) = v_cle and r.iban_normalise = v_iban and r.archive_le is null;
  if found then
    return jsonb_build_object('id', v_id, 'deja_reconnu', true);   -- déjà reconnu : rien d'écrit
  end if;
  begin
    perform set_config('app.ibans_reconnus_fonction', '1', true);
    insert into public.ibans_reconnus (fournisseur_siren, fournisseur_tva_ue, iban_normalise, facture_id) values (v_siren, v_tva, v_iban, p_facture_id) returning id into v_id;
    perform set_config('app.ibans_reconnus_fonction', '', true);
  exception when others then
    perform set_config('app.ibans_reconnus_fonction', '', true);
    raise;
  end;
  perform public.journaliser_modification('ibans_reconnus', v_id, 'creation', v_qui, p_qui_id, null,
    jsonb_build_object('facture_id', p_facture_id, 'fournisseur_siren', v_siren, 'fournisseur_tva_ue', v_tva, 'iban_normalise', v_iban));
  return jsonb_build_object('id', v_id, 'deja_reconnu', false);
end $$;

-- Retirer : archive_le / archive_par (posés par la base) ; la ligne reste. Reconnaître à nouveau ensuite écrit une NOUVELLE ligne.
create or replace function public.retirer_iban_reconnu(p_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, '')); v_r public.ibans_reconnus%rowtype; v_espace text;
begin
  if public.par_ou_courant() is distinct from 'ecran' then
    raise exception 'Un IBAN reconnu se retire depuis l''écran des factures seulement' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'Un IBAN reconnu est retiré par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if v_qui is distinct from public.utilisateur_courant() then
    raise exception 'La personne donnée n''est pas celle de la requête' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  select r.* into v_r from public.ibans_reconnus r where r.id = p_id and r.espace_id = v_espace;
  if not found then
    raise exception 'Reconnaissance introuvable' using errcode = 'P0001', detail = 'introuvable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ibans_reconnus|' || v_espace || '|' || coalesce(v_r.fournisseur_siren, 'tva:' || v_r.fournisseur_tva_ue) || '|' || v_r.iban_normalise, 0));
  select r.* into v_r from public.ibans_reconnus r where r.id = p_id and r.espace_id = v_espace for update;
  if v_r.archive_le is not null then
    raise exception 'Cette reconnaissance est déjà retirée' using errcode = 'P0001', detail = 'deja_retire';
  end if;
  begin
    perform set_config('app.ibans_reconnus_fonction', '1', true);
    update public.ibans_reconnus set archive_le = now() where id = p_id;   -- le socle pose l'heure et la personne
    perform set_config('app.ibans_reconnus_fonction', '', true);
  exception when others then
    perform set_config('app.ibans_reconnus_fonction', '', true);
    raise;
  end;
  perform public.journaliser_modification('ibans_reconnus', p_id, 'desactivation', v_qui, p_qui_id, jsonb_build_object('archive_le', null), jsonb_build_object('archive_le', now()));
  return p_id;
end $$;

-- ------------------------------------------------------------------ 4. La vue de lecture (un seul select : les reconnaissances actives)
create or replace view public.v_ibans_reconnus with (security_invoker = true) as
select r.espace_id, r.id, r.fournisseur_siren, r.fournisseur_tva_ue, r.iban_normalise, r.facture_id, r.cree_le, r.cree_par, r.par_ou
  from public.ibans_reconnus r
 where r.archive_le is null;
comment on view public.v_ibans_reconnus is 'Les IBAN reconnus encore valables (non retirés). cree_par est l''adresse de la personne (la base ne connaît pas son nom) ; par_ou est le chemin (l''écran).';

-- ------------------------------------------------------------------ 5. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.ibans_reconnus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert, update on public.ibans_reconnus to porte;   -- les fonctions (droits de l'appelant) écrivent ; le cadenas refuse tout le reste ; jamais de delete
revoke all on public.v_ibans_reconnus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_ibans_reconnus to porte;
-- Les fonctions : toutes retirées à tout le monde (007 rend « execute » à porte, n8n et indicateurs), puis les deux fonctions d'écriture sont rendues à porte.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
              and (p.proname like 'ibans\_reconnus\_%' or p.proname in ('reconnaitre_iban', 'retirer_iban_reconnu')) loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
grant execute on function public.reconnaitre_iban(uuid, text, text, text, uuid) to porte;
grant execute on function public.retirer_iban_reconnu(uuid, text, uuid) to porte;

-- ------------------------------------------------------------------ 6. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('ibans_reconnus', 'source', null, null, false,
   'Les IBAN reconnus par une personne : « cet IBAN, pour ce fournisseur, est le bon ». Une ligne par reconnaissance ; un IBAN retiré garde sa ligne (archive_le) ; écrite seulement depuis l''écran.',
   'Plusieurs lignes par IBAN sont normales (retiré puis reconnu à nouveau) ; l''unicité des reconnaissances ACTIVES est portée par un index partiel sur (espace, clé du fournisseur, IBAN).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_id_fige('ibans_reconnus');
select public.remplir_mode_emploi();
-- Rien de cette table ne se saisit dans un tableau de données : un IBAN se reconnaît depuis l'écran de la facture.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Un IBAN se reconnaît depuis l''écran de la facture, pas dans un tableau de données.'
 where objet = 'ibans_reconnus';
-- Ce que le cadenas refuse, le mode d'emploi le dit (le test 14 compare les deux) : ces colonnes ne se modifient jamais à la main (la reconnaissance se fait, ou se retire, depuis l'écran).
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'ibans_reconnus', c, 'saisi', 'non', 'Un IBAN se reconnaît (ou se retire) depuis l''écran de la facture ; cette valeur ne se modifie jamais à la main.', true
  from unnest(array['fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
