-- 219 : CRÉER UN CHANTIER DEPUIS CHEZ NOUS (mode relié), côté base : les demandes, leurs événements, la vue d'état et les trois fonctions d'écriture.
-- Aucun appel vers l'extérieur ici. Brief CREATION-CHANTIER (specs privées).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 207 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après : `chantiers` identique, 0 ligne dans les deux tables neuves. Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - une demande n'est pas un chantier ; rien chez nous tant que la lecture de là-bas ne l'a pas retrouvé (le serveur n'appelle creation_tiers_enregistrer qu'alors) ;
--   - tout est en ajout seul, écrit seulement par les fonctions d'ici, par une personne à l'écran, sous le verrou des liens de chantiers ;
--   - un essai ne part qu'une fois (index unique) ; l'état n'est jamais écrit : v_creations_tiers est le seul endroit qui le calcule ;
--   - renvoi et abandon : deux vérifications vides après le dernier envoi, à 1 minute d'écart, et jamais si le logiciel avait dit oui.
--
-- APRÈS TOUT REJEU DE 007 : rejouer 187, 207 puis 219. Retour arrière : scripts/219-revenir.sql (avant 207-revenir ; les lignes restent).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.chantiers_tiers') is null or to_regclass('public.v_chantiers_tiers') is null or to_regprocedure('public.rentabilite_mode_au(date)') is null
     or to_regprocedure('public.geste_d_une_personne()') is null then
    raise exception '219 demande la migration 207';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les tables (ajout seul)
create table if not exists public.creations_tiers (
  id uuid primary key default gen_random_uuid(),       -- tiré par le navigateur ; c'est aussi l'identifiant externe donné au logiciel
  ordre bigint generated always as identity,
  quand timestamptz not null default clock_timestamp(),
  connecteur text not null,
  nom text not null,
  client text not null,
  date_debut date not null,
  date_fin date not null,
  adresse text,
  vendu_ht numeric(12,2),
  budget_ht numeric(12,2),
  qui text not null
);
create table if not exists public.creations_tiers_evenements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  creation_id uuid not null,
  type text not null,                                  -- parti | accepte | refuse | sans_reponse | verification_vide | abandonne | cree
  essai integer not null,                              -- le rang de l'envoi concerné
  chantier_ref text,                                   -- leur identifiant (accepte, cree)
  chantier_id uuid,                                    -- le nôtre (cree)
  quand timestamptz not null default clock_timestamp(),
  qui text not null
);

-- PAS DE JOURNAL AUTOMATIQUE (exception NOMMÉE à la règle 7, test 01) : des noms et des montants s'y verraient ; les tables sont leur propre histoire.
select public.poser_socle(t) from unnest(array['creations_tiers', 'creations_tiers_evenements']) t;
drop trigger if exists zz_socle_journal on public.creations_tiers;
drop trigger if exists zz_socle_journal on public.creations_tiers_evenements;

create unique index if not exists creations_tiers_evenements_parti_unique on public.creations_tiers_evenements (espace_id, creation_id, essai) where type = 'parti';
create index if not exists creations_tiers_evenements_idx on public.creations_tiers_evenements (espace_id, creation_id, ordre);
alter table public.creations_tiers_evenements drop constraint if exists creations_tiers_evenements_creation_fk;
alter table public.creations_tiers_evenements add constraint creations_tiers_evenements_creation_fk foreign key (espace_id, creation_id) references public.creations_tiers (espace_id, id);
alter table public.creations_tiers_evenements drop constraint if exists creations_tiers_evenements_chantier_fk;
alter table public.creations_tiers_evenements add constraint creations_tiers_evenements_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
select public.poser_contrainte_liste('creations_tiers', 'creations_tiers_qui_liste', 'public.est_personne_valide(qui)');
select public.poser_contrainte_liste('creations_tiers_evenements', 'creations_tiers_evenements_qui_liste', 'public.est_personne_valide(qui)');
select public.poser_contrainte_liste('creations_tiers_evenements', 'creations_tiers_evenements_type_liste',
  'type = any (array[''parti'', ''accepte'', ''refuse'', ''sans_reponse'', ''verification_vide'', ''abandonne'', ''ferme_main'', ''cree''])');

create or replace function public.creations_tiers_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.creation_tiers', true), '') <> '1' then
    raise exception '% ne s''écrit que par son bouton', tg_table_name using errcode = 'P0001', detail = 'tiers_par_fonction';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['creations_tiers', 'creations_tiers_evenements'] loop
    execute format('drop trigger if exists ab_creations_tiers_garde on public.%I', t);
    execute format('create trigger ab_creations_tiers_garde before insert on public.%I for each row execute function public.creations_tiers_garde()', t);
    execute format('drop trigger if exists %I on public.%I', t || '_ajout_seul', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.ajout_seul()', t || '_ajout_seul', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 2. La vue : le seul calcul de l'état
create or replace view public.v_creations_tiers with (security_invoker = true) as
select d.espace_id, d.id as creation_id, d.ordre, d.quand, d.connecteur, d.nom, d.client, d.date_debut, d.date_fin, d.adresse, d.vendu_ht, d.budget_ht, d.qui,
       case when c.chantier_id is not null then 'cree'
            when exists (select 1 from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type in ('abandonne', 'ferme_main')) then 'abandonne'
            when exists (select 1 from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type = 'refuse' and e.essai = p.essai) then 'refuse'
            else 'a_verifier' end as etat,
       p.essai as essais, p.quand as parti_le,
       a.chantier_ref as ref_annoncee, (a.chantier_ref is not null) as accepte,
       (select count(*)::integer from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type = 'verification_vide' and e.essai = p.essai) as nb_vides,
       c.chantier_id
  from public.creations_tiers d
  join lateral (select e.essai, e.quand from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type = 'parti' order by e.essai desc limit 1) p on true
  left join lateral (select e.chantier_ref from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type = 'accepte' order by e.ordre desc limit 1) a on true
  left join lateral (select e.chantier_id from public.creations_tiers_evenements e where e.espace_id = d.espace_id and e.creation_id = d.id and e.type = 'cree' order by e.ordre limit 1) c on true;
comment on view public.v_creations_tiers is 'Les demandes de création chez le logiciel de chantier et leur état calculé.';

-- ------------------------------------------------------------------ 3. Les gardes communes et les trois gestes
create or replace function public.creation_tiers_entrer(p_qui text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text;
begin
  if not public.geste_d_une_personne() or coalesce(current_setting('app.par_ou', true), '') <> 'ecran' or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Un chantier se crée par une personne, à l''écran' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('chantiers_correspondances:' || v_espace, 0));
  return v_espace;
end $$;

create or replace function public.creation_tiers_nom(p text) returns text
language sql immutable parallel safe as $$ select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))) $$;

-- Ajoute UN événement (interne : toujours sous les gardes de l'appelant).
create or replace function public.creation_tiers_ajouter(p_id uuid, p_type text, p_essai integer, p_ref text, p_chantier uuid, p_qui text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform set_config('app.creation_tiers', '1', true);
  insert into public.creations_tiers_evenements (creation_id, type, essai, chantier_ref, chantier_id, qui) values (p_id, p_type, p_essai, p_ref, p_chantier, btrim(p_qui));
  perform set_config('app.creation_tiers', '', true);
end $$;

-- Note la demande et SON envoi, AVANT l'appel. p_champs : nom, client, date_debut, date_fin, adresse, vendu_ht, budget_ht. p_renvoi : nouvel essai de la même demande.
-- Rend le rang de l'essai.
create or replace function public.creation_tiers_partir(p_id uuid, p_connecteur text, p_champs jsonb, p_homonyme_vu boolean, p_renvoi boolean, p_qui text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.creation_tiers_entrer(p_qui); v record; v_nom text; v_client text; v_adresse text; v_debut date; v_fin date; v_vendu numeric; v_budget numeric; v_essai integer := 1;
begin
  if p_id is null then raise exception 'Demande invalide' using errcode = 'P0001', detail = 'demande_invalide'; end if;
  if public.rentabilite_mode_au((now() at time zone 'Europe/Paris')::date) <> 'relie' then
    raise exception 'Les chantiers ne viennent pas d''un logiciel de chantier' using errcode = 'P0001', detail = 'creation_mode';
  end if;
  if exists (select 1 from public.tiers_echanges d where d.espace_id = v_espace and d.moment = 'debut' and d.genre in ('copie_nuit', 'mise_a_jour')
               and d.quand > clock_timestamp() - interval '10 minutes'
               and not exists (select 1 from public.tiers_echanges f where f.espace_id = d.espace_id and f.echange_id = d.echange_id and f.moment = 'fin')) then
    raise exception 'Une copie est en cours : réessaie dans quelques minutes' using errcode = 'P0001', detail = 'copie_en_cours';
  end if;

  select * into v from public.v_creations_tiers c where c.espace_id = v_espace and c.creation_id = p_id;
  if found then
    if not coalesce(p_renvoi, false) then
      raise exception 'Cette demande est déjà partie' using errcode = 'P0001', detail = 'creation_deja_partie';
    end if;
    -- Relu en base, sous le verrou.
    if v.etat <> 'a_verifier' or v.accepte or v.nb_vides < 2 then
      raise exception 'Cette demande ne peut pas être renvoyée' using errcode = 'P0001', detail = 'creation_renvoi_refuse';
    end if;
    v_essai := v.essais + 1;
  else
    if coalesce(p_renvoi, false) then raise exception 'Demande introuvable' using errcode = 'P0001', detail = 'creation_introuvable'; end if;
    v_nom := nullif(btrim(coalesce(p_champs ->> 'nom', '')), '');
    v_client := nullif(btrim(coalesce(p_champs ->> 'client', '')), '');
    v_adresse := nullif(btrim(coalesce(p_champs ->> 'adresse', '')), '');
    begin
      v_debut := (p_champs ->> 'date_debut')::date;
      v_fin := (p_champs ->> 'date_fin')::date;
      v_vendu := (p_champs ->> 'vendu_ht')::numeric;
      v_budget := (p_champs ->> 'budget_ht')::numeric;
    exception when others then
      raise exception 'Une date ou un montant est illisible' using errcode = 'P0001', detail = 'creation_champs';
    end;
    if v_nom is null or v_client is null or v_debut is null or v_fin is null then
      raise exception 'Il faut un nom, un client et les deux dates' using errcode = 'P0001', detail = 'creation_champs';
    end if;
    if v_fin < v_debut then raise exception 'La fin ne peut pas être avant le début' using errcode = 'P0001', detail = 'creation_dates'; end if;
    if coalesce(v_vendu, 0) < 0 or coalesce(v_budget, 0) < 0 or coalesce(v_vendu, 0) >= 10000000000 or coalesce(v_budget, 0) >= 10000000000 then
      raise exception 'Montant invalide' using errcode = 'P0001', detail = 'creation_champs';
    end if;
    if char_length(v_nom) > 200 or char_length(v_client) > 200 or char_length(coalesce(v_adresse, '')) > 500 then
      raise exception 'Texte trop long' using errcode = 'P0001', detail = 'creation_champs';
    end if;
    if exists (select 1 from public.v_creations_tiers c where c.espace_id = v_espace and c.etat = 'a_verifier' and public.creation_tiers_nom(c.nom) = public.creation_tiers_nom(v_nom)) then
      raise exception 'Une demande de ce nom est déjà à vérifier' using errcode = 'P0001', detail = 'creation_deja_demandee';
    end if;
    if not coalesce(p_homonyme_vu, false) and (
         exists (select 1 from public.v_creations_tiers c where c.espace_id = v_espace and c.etat = 'cree' and public.creation_tiers_nom(c.nom) = public.creation_tiers_nom(v_nom))
         or exists (select 1 from public.chantiers c where c.espace_id = v_espace and public.creation_tiers_nom(c.nom) = public.creation_tiers_nom(v_nom))
         or exists (select 1 from public.v_chantiers_tiers t where t.espace_id = v_espace and t.etat = 'present' and public.creation_tiers_nom(t.nom) = public.creation_tiers_nom(v_nom))) then
      raise exception 'Un chantier de ce nom existe déjà' using errcode = 'P0001', detail = 'creation_homonyme';
    end if;
    perform set_config('app.creation_tiers', '1', true);
    insert into public.creations_tiers (id, connecteur, nom, client, date_debut, date_fin, adresse, vendu_ht, budget_ht, qui)
    values (p_id, p_connecteur, v_nom, v_client, v_debut, v_fin, v_adresse, v_vendu, v_budget, btrim(p_qui));
    perform set_config('app.creation_tiers', '', true);
  end if;
  perform public.creation_tiers_ajouter(p_id, 'parti', v_essai, null, null, p_qui);
  return v_essai;
end $$;

-- La suite d'un envoi. Rend 'ok', ou 'trop_tot' (fermeture à la main : 5 minutes après l'envoi ; une vérification vide ne compte qu'à 1 minute au moins du dernier envoi et de la précédente).
create or replace function public.creation_tiers_noter(p_id uuid, p_type text, p_ref text, p_qui text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.creation_tiers_entrer(p_qui); v record; v_dernier timestamptz;
begin
  if p_type is null or p_type not in ('accepte', 'refuse', 'sans_reponse', 'verification_vide', 'abandonne', 'ferme_main') then
    raise exception 'Demande invalide' using errcode = 'P0001', detail = 'demande_invalide';
  end if;
  select * into v from public.v_creations_tiers c where c.espace_id = v_espace and c.creation_id = p_id;
  if not found then raise exception 'Rien n''est parti pour cette demande' using errcode = 'P0001', detail = 'creation_pas_partie'; end if;
  if v.etat <> 'a_verifier' then raise exception 'Cette demande est close' using errcode = 'P0001', detail = 'creation_close'; end if;
  if p_type = 'accepte' and nullif(btrim(coalesce(p_ref, '')), '') is null then
    raise exception 'Demande invalide' using errcode = 'P0001', detail = 'demande_invalide';
  end if;
  if p_type = 'refuse' and v.accepte then
    raise exception 'Le logiciel avait dit oui' using errcode = 'P0001', detail = 'creation_renvoi_refuse';
  end if;
  if p_type = 'verification_vide' then
    select max(e.quand) into v_dernier from public.creations_tiers_evenements e
     where e.espace_id = v_espace and e.creation_id = p_id and e.essai = v.essais and e.type in ('parti', 'verification_vide');
    if clock_timestamp() - v_dernier < interval '1 minute' then return 'trop_tot'; end if;
  end if;
  -- Fermeture à la main : rien ne part ; pas pendant que l'envoi peut encore répondre.
  if p_type = 'ferme_main' and clock_timestamp() - v.parti_le < interval '5 minutes' then return 'trop_tot'; end if;
  if p_type = 'abandonne' and (v.accepte or v.nb_vides < 2) then
    raise exception 'Cette demande ne peut pas être abandonnée' using errcode = 'P0001', detail = 'creation_renvoi_refuse';
  end if;
  perform public.creation_tiers_ajouter(p_id, p_type, v.essais, case when p_type = 'accepte' then btrim(p_ref) end, null, p_qui);
  return 'ok';
end $$;

-- Le chantier retrouvé là-bas (le serveur vient de ranger sa ligne miroir) : on le rattache, ou on le crée ici. Rend notre identifiant. Rejouable.
create or replace function public.creation_tiers_enregistrer(p_id uuid, p_chantier_ref text, p_qui text, p_qui_id uuid default null) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.creation_tiers_entrer(p_qui); v record; v_c public.chantiers_tiers%rowtype; v_lien record; v_id uuid; v_ligne uuid; v_archive boolean;
begin
  select * into v from public.v_creations_tiers c where c.espace_id = v_espace and c.creation_id = p_id;
  if not found then raise exception 'Rien n''est parti pour cette demande' using errcode = 'P0001', detail = 'creation_pas_partie'; end if;
  if v.etat = 'cree' then return v.chantier_id; end if;
  if v.etat <> 'a_verifier' then raise exception 'Cette demande est close' using errcode = 'P0001', detail = 'creation_close'; end if;
  if v.accepte and v.ref_annoncee <> p_chantier_ref then
    raise exception 'Ce n''est pas le chantier annoncé par le logiciel' using errcode = 'P0001', detail = 'creation_identifiant';
  end if;
  select * into v_c from public.chantiers_tiers c where c.espace_id = v_espace and c.chantier_ref = p_chantier_ref order by c.version desc limit 1;
  if not found then raise exception 'Chantier du logiciel de chantier introuvable' using errcode = 'P0001', detail = 'chantier_tiers_introuvable'; end if;
  if v_c.etat = 'retire' then raise exception 'Ce chantier n''est plus dans le logiciel de chantier' using errcode = 'P0001', detail = 'chantier_tiers_retire'; end if;
  select l.chantier_id, l.geste into v_lien from public.chantiers_correspondances l
   where l.espace_id = v_espace and l.chantier_ref = p_chantier_ref order by l.ordre desc limit 1;
  if found and v_lien.geste <> 'delie' then
    -- Déjà ramené par la copie et relié à la main : la demande s'y rattache, jamais un second chantier.
    v_id := v_lien.chantier_id;
    select c.archive into v_archive from public.chantiers c where c.id = v_id and c.espace_id = v_espace;
    if v_archive then raise exception 'Chantier archivé : lecture seule' using errcode = 'P0001', detail = 'chantier_archive'; end if;
  else
    perform set_config('app.tiers_creer', '1', true);
    v_id := public.creer_chantier(v.nom, null, v.client, v.adresse, v.budget_ht,
      case v_c.statut when 'archive' then 'termine' when 'inconnu' then null else v_c.statut end, v.date_debut, v.date_fin, btrim(p_qui), p_qui_id);
    perform set_config('app.tiers_creer', '', true);
    perform set_config('app.tiers_lien', '1', true);
    insert into public.chantiers_correspondances (chantier_ref, chantier_id, geste, qui) values (p_chantier_ref, v_id, 'cree_ici', btrim(p_qui)) returning id into v_ligne;
    perform set_config('app.tiers_lien', '', true);
    perform public.journaliser_modification('chantiers_correspondances', v_ligne, 'creation', btrim(p_qui), p_qui_id, null,
      jsonb_build_object('chantier_ref', p_chantier_ref, 'chantier_id', v_id, 'geste', 'cree_ici'));
  end if;
  perform public.creation_tiers_ajouter(p_id, 'cree', v.essais, p_chantier_ref, v_id, p_qui);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 4. Les droits : l'écran (porte) seul
do $$
declare t text; f text;
begin
  foreach t in array array['creations_tiers', 'creations_tiers_evenements', 'v_creations_tiers'] loop
    execute format('revoke all on public.%I from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers', t);
    execute format('grant select on public.%I to porte', t);
  end loop;
  grant insert on public.creations_tiers, public.creations_tiers_evenements to porte;
  foreach f in array array['creations_tiers_garde()', 'creation_tiers_entrer(text)', 'creation_tiers_nom(text)', 'creation_tiers_ajouter(uuid, text, integer, text, uuid, text)',
                           'creation_tiers_partir(uuid, text, jsonb, boolean, boolean, text)', 'creation_tiers_noter(uuid, text, text, text)', 'creation_tiers_enregistrer(uuid, text, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. Registre et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('creations_tiers', 'source', null, null, false, 'Les demandes de création d''un chantier chez le logiciel de chantier.', 'Une demande par ligne, en ajout seul : deux demandes peuvent porter le même nom.'),
  ('creations_tiers_evenements', 'source', null, null, false, 'Ce qui est arrivé à chaque demande : partie, acceptée, refusée, vérifiée, créée.', 'Un historique en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t) from unnest(array['creations_tiers', 'creations_tiers_evenements']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules quand un chantier est créé chez le logiciel de chantier.'
 where objet in ('creations_tiers', 'creations_tiers_evenements') and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
