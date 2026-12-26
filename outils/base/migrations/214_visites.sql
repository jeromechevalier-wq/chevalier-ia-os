-- 214 : le module « Visites », côté base (spec « Visites » du 25/12/2026, PR 1). Trois tables NEUVES, sans écran : les DEMANDES d'un client (crmsql_affaires : client, adresse, état ;
-- AUCUN lien avec les affaires de la prospection), les VISITES et les ÉLÉMENTS du compte rendu (texte, photo, localisation). Le module est éteint : le serveur refuse tant que
-- « visites » n'est pas listé dans les modules de la maison.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 129 (et 120) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après (fiches et étiquettes inchangées, 0 ligne dans les trois tables neuves). Rejouable.
-- Modifie des données existantes : NON.
--
-- LES RÈGLES (tenues ici, le service ne contrôle que la forme) :
--   - une demande appartient à UNE fiche « client particulier » (personne) ou « client entreprise » (organisation) ;
--   - la visite n'existe qu'au PREMIER envoi : visite_envoyer la crée (et sa demande, si elle est nouvelle) ; l'appareil choisit les identifiants, donc un renvoi n'écrit rien deux fois ;
--   - le numéro de visite est compté par la base, par demande, dans l'ordre de création ; changer de demande renumérote les deux ;
--   - jamais de vraie suppression : un élément retiré est archivé.
-- Rien ne s'écrit hors des fonctions ci-dessous (cadenas « app.visites_porte »). Droits : porte seul ; rien pour n8n, les indicateurs ni les robots.
-- PAS DE JOURNAL (modèle 211) : journal_modifications est lu par d'autres rôles (dont n8n) et y copierait les textes dictés, les adresses et les positions. Chaque ligne garde qui, quand, par où.
-- Une règle de sécurité par ligne RESTRICTIVE, « visites_voies » : rôle porte ET voie « écran » ou « assistant » ; n8n et les robots ne lisent rien, même après un rejeu de 007.
-- APRÈS TOUT REJEU DE 007 : rejouer 214 (007 redonne des droits sur toutes les tables).
-- Retour arrière : scripts/214-revenir.sql (retire les droits de porte ; tables et lignes restent). Prouvée par le test 214_visites.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.crmsql_personnes_etiquettes_un_actif') is null or to_regprocedure('public.crmsql_refuser(text, text, text)') is null then
    raise exception '214 demande les migrations 120 et 129';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les tables
create table if not exists public.crmsql_affaires (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid,
  organisation_id uuid,
  adresse text,
  etat text not null default 'en_cours'
);
create table if not exists public.visites (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null,
  numero integer not null,
  jour date not null default (now() at time zone 'Europe/Paris')::date,
  relue_le timestamptz
);
create table if not exists public.visites_elements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  visite_id uuid not null,
  genre text not null,
  texte text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  chemin text,
  type_mime text,
  taille_octets integer
);
select public.poser_socle(t, true, false) from unnest(array['crmsql_affaires', 'visites', 'visites_elements']) t;
drop trigger if exists zz_socle_journal on public.crmsql_affaires;
drop trigger if exists zz_socle_journal on public.visites;
drop trigger if exists zz_socle_journal on public.visites_elements;

alter table public.crmsql_affaires drop constraint if exists crmsql_affaires_personne_fk;
alter table public.crmsql_affaires add constraint crmsql_affaires_personne_fk foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
alter table public.crmsql_affaires drop constraint if exists crmsql_affaires_organisation_fk;
alter table public.crmsql_affaires add constraint crmsql_affaires_organisation_fk foreign key (espace_id, organisation_id) references public.crmsql_organisations (espace_id, id);
alter table public.visites drop constraint if exists visites_demande_fk;
alter table public.visites add constraint visites_demande_fk foreign key (espace_id, demande_id) references public.crmsql_affaires (espace_id, id);
alter table public.visites_elements drop constraint if exists visites_elements_visite_fk;
alter table public.visites_elements add constraint visites_elements_visite_fk foreign key (espace_id, visite_id) references public.visites (espace_id, id);

alter table public.crmsql_affaires drop constraint if exists crmsql_affaires_un_client;
alter table public.crmsql_affaires add constraint crmsql_affaires_un_client check ((personne_id is null) <> (organisation_id is null));
alter table public.crmsql_affaires drop constraint if exists crmsql_affaires_adresse_longueur;
alter table public.crmsql_affaires add constraint crmsql_affaires_adresse_longueur check (adresse is null or char_length(adresse) between 1 and 500);
select public.poser_contrainte_liste('crmsql_affaires', 'crmsql_affaires_etat_liste', 'etat = any (array[''en_cours'', ''acceptee'', ''sans_suite''])');
select public.poser_contrainte_liste('visites', 'visites_numero_regle', 'numero > 0');
select public.poser_contrainte_liste('visites_elements', 'visites_elements_genre_liste', 'genre = any (array[''texte'', ''photo'', ''localisation''])');
select public.poser_contrainte_liste('visites_elements', 'visites_elements_type_liste', 'type_mime is null or type_mime = any (array[''image/jpeg'', ''image/png'', ''image/webp''])');
alter table public.visites_elements drop constraint if exists visites_elements_forme;
alter table public.visites_elements add constraint visites_elements_forme check (
  case genre
    when 'texte' then texte is not null and char_length(texte) between 1 and 5000 and num_nonnulls(latitude, longitude, chemin, type_mime, taille_octets) = 0
    when 'localisation' then coalesce(latitude between -90 and 90 and longitude between -180 and 180, false) and num_nonnulls(texte, chemin, type_mime, taille_octets) = 0
    when 'photo' then num_nonnulls(chemin, type_mime, taille_octets) = 3 and num_nonnulls(texte, latitude, longitude) = 0 and taille_octets between 1 and 5242880
    else false end);
create index if not exists crmsql_affaires_personne_idx on public.crmsql_affaires (espace_id, personne_id);
create index if not exists crmsql_affaires_organisation_idx on public.crmsql_affaires (espace_id, organisation_id);
create index if not exists visites_demande_idx on public.visites (espace_id, demande_id);
create index if not exists visites_jour_idx on public.visites (espace_id, jour);
create index if not exists visites_elements_visite_idx on public.visites_elements (espace_id, visite_id, ordre);

-- ------------------------------------------------------------------ 2. Le cadenas (modèle : crmsql_garde, 120)
create or replace function public.visites_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier', 'robot_tiers'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier', 'robot_tiers'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
begin
  if v_robot or coalesce(current_setting('app.visites_porte', true), '') <> '1' then
    raise exception 'Une visite se saisit par l''écran « Visites »' using errcode = 'P0001', detail = 'visite_par_ecran';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['crmsql_affaires', 'visites', 'visites_elements'] loop
    execute format('drop trigger if exists ab_visites_garde on public.%I', t);
    execute format('create trigger ab_visites_garde before insert or update on public.%I for each row execute function public.visites_garde()', t);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['crmsql_affaires', 'visites', 'visites_elements'] loop
    execute format('drop policy if exists visites_voies on public.%I', t);
    execute format($p$create policy visites_voies on public.%I as restrictive for all to public
      using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'))
      with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'))$p$, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Les fonctions (droits de l'appelant)
-- Un verrou court par espace : numéros de visite et renvois d'un même élément passent l'un après l'autre. Pose aussi la marque du cadenas.
create or replace function public.visites_ouvrir_ecriture(p_qui text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire();
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    perform public.crmsql_refuser('L''identité de la personne (qui) est obligatoire', 'qui_obligatoire');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('visites:' || v_espace, 0));
  perform set_config('app.visites_porte', '1', true);
  return v_espace;
end $$;

-- La fiche est-elle un client (type « client particulier » ou « client entreprise »), non archivée ?
create or replace function public.visites_exiger_client(p_genre text, p_id uuid) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_ok boolean := false;
begin
  if p_genre = 'personne' then
    select true into v_ok from public.crmsql_personnes p
      join public.crmsql_personnes_etiquettes l on l.espace_id = p.espace_id and l.personne_id = p.id and l.actif
      join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id and e.code = 'client_particulier'
     where p.espace_id = v_espace and p.id = p_id and p.archive_le is null;
  elsif p_genre = 'organisation' then
    select true into v_ok from public.crmsql_organisations o
      join public.crmsql_organisations_etiquettes l on l.espace_id = o.espace_id and l.organisation_id = o.id and l.actif
      join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id and e.code = 'client_entreprise'
     where o.espace_id = v_espace and o.id = p_id and o.archive_le is null;
  end if;
  if not coalesce(v_ok, false) then
    perform public.crmsql_refuser('Client introuvable', 'client_introuvable');
  end if;
end $$;

-- La demande p_demande de CE client : rendue si elle existe et est en cours, créée avec cet identifiant sinon. INTERNE (la marque du cadenas est posée par l'appelant).
create or replace function public.visites_demande_du_client(p_demande uuid, p_genre text, p_client uuid, p_adresse text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); d public.crmsql_affaires%rowtype; v_adresse text := nullif(btrim(coalesce(p_adresse, '')), '');
begin
  if p_demande is null then
    perform public.crmsql_refuser('Demande introuvable', 'demande_introuvable');
  end if;
  perform public.visites_exiger_client(p_genre, p_client);
  if char_length(coalesce(v_adresse, '')) > 500 then
    perform public.crmsql_refuser('L''adresse est trop longue', 'texte_trop_long');
  end if;
  select * into d from public.crmsql_affaires a where a.espace_id = v_espace and a.id = p_demande;
  if found then
    if d.archive_le is not null or coalesce(d.personne_id, d.organisation_id) <> p_client or (d.personne_id is null) <> (p_genre = 'organisation') then
      perform public.crmsql_refuser('Demande introuvable', 'demande_introuvable');
    end if;
    if d.etat <> 'en_cours' then
      perform public.crmsql_refuser('Cette demande n''est plus en cours', 'demande_close');
    end if;
    return d.id;
  end if;
  insert into public.crmsql_affaires (id, personne_id, organisation_id, adresse)
  values (p_demande, case when p_genre = 'personne' then p_client end, case when p_genre = 'organisation' then p_client end, v_adresse);
  return p_demande;
end $$;

-- UN envoi du compte rendu : un texte, une photo ou une localisation. La visite est créée au premier. Rend { deja, visite_id, demande_id, numero }.
-- deja = true : cet élément (même identifiant) était déjà rangé, rien n'est écrit.
create or replace function public.visite_envoyer(p_visite uuid, p_client_genre text, p_client_id uuid, p_demande uuid, p_adresse text,
                                                 p_element uuid, p_genre text, p_texte text, p_latitude numeric, p_longitude numeric,
                                                 p_chemin text, p_type_mime text, p_taille integer, p_qui text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v public.visites%rowtype; v_el public.visites_elements%rowtype; v_demande uuid; v_texte text := nullif(btrim(coalesce(p_texte, '')), '');
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  if p_visite is null or p_element is null or p_genre is null or p_genre not in ('texte', 'photo', 'localisation') then
    perform public.crmsql_refuser('Envoi illisible', 'envoi_invalide');
  end if;
  select * into v_el from public.visites_elements x where x.espace_id = v_espace and x.id = p_element;
  if found then
    if v_el.visite_id <> p_visite then
      perform public.crmsql_refuser('Envoi illisible', 'envoi_invalide');
    end if;
    select * into v from public.visites x where x.espace_id = v_espace and x.id = p_visite;
    perform set_config('app.visites_porte', '', true);
    return jsonb_build_object('deja', true, 'visite_id', v.id, 'demande_id', v.demande_id, 'numero', v.numero);
  end if;
  if p_genre = 'texte' and (v_texte is null or char_length(v_texte) > 5000) then
    perform public.crmsql_refuser('Le texte est vide ou trop long', case when v_texte is null then 'texte_obligatoire' else 'texte_trop_long' end);
  end if;
  if p_genre = 'localisation' and not coalesce(p_latitude between -90 and 90 and p_longitude between -180 and 180, false) then
    perform public.crmsql_refuser('Position illisible', 'envoi_invalide');
  end if;
  -- Le chemin du fichier est celui de CET espace, de CETTE visite et de CET élément : aucun autre fichier ne peut être désigné.
  if p_genre = 'photo' and coalesce(p_chemin, '') !~ ('^visites/' || v_espace || '/' || p_visite::text || '/' || p_element::text || '\.(jpg|png|webp)$') then
    perform public.crmsql_refuser('Fichier illisible', 'envoi_invalide');
  end if;
  select * into v from public.visites x where x.espace_id = v_espace and x.id = p_visite;
  if not found then
    v_demande := public.visites_demande_du_client(p_demande, p_client_genre, p_client_id, p_adresse);
    insert into public.visites (id, demande_id, numero)
    values (p_visite, v_demande, (select coalesce(max(x.numero), 0) + 1 from public.visites x where x.espace_id = v_espace and x.demande_id = v_demande and x.archive_le is null))
    returning * into v;
  elsif v.archive_le is not null then
    perform public.crmsql_refuser('Visite introuvable', 'visite_introuvable');
  end if;
  insert into public.visites_elements (id, visite_id, genre, texte, latitude, longitude, chemin, type_mime, taille_octets)
  values (p_element, v.id, p_genre,
          case when p_genre = 'texte' then v_texte end,
          case when p_genre = 'localisation' then p_latitude end, case when p_genre = 'localisation' then p_longitude end,
          case when p_genre = 'photo' then p_chemin end, case when p_genre = 'photo' then p_type_mime end, case when p_genre = 'photo' then p_taille end);
  perform set_config('app.visites_porte', '', true);
  return jsonb_build_object('deja', false, 'visite_id', v.id, 'demande_id', v.demande_id, 'numero', v.numero);
end $$;

create or replace function public.visite_corriger_texte(p_element uuid, p_texte text, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v_texte text := nullif(btrim(coalesce(p_texte, '')), '');
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  if v_texte is null then perform public.crmsql_refuser('Le texte est vide', 'texte_obligatoire'); end if;
  if char_length(v_texte) > 5000 then perform public.crmsql_refuser('Le texte est trop long', 'texte_trop_long'); end if;
  update public.visites_elements set texte = v_texte where espace_id = v_espace and id = p_element and genre = 'texte' and archive_le is null;
  if not found then perform public.crmsql_refuser('Élément introuvable', 'element_introuvable'); end if;
  perform set_config('app.visites_porte', '', true);
  return p_element;
end $$;

-- Retirer = cacher (jamais effacé). Déjà retiré : rien.
create or replace function public.visite_retirer_element(p_element uuid, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text;
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  update public.visites_elements set archive_le = now() where espace_id = v_espace and id = p_element and archive_le is null;
  if not found and not exists (select 1 from public.visites_elements x where x.espace_id = v_espace and x.id = p_element) then
    perform public.crmsql_refuser('Élément introuvable', 'element_introuvable');
  end if;
  perform set_config('app.visites_porte', '', true);
  return p_element;
end $$;

create or replace function public.visite_marquer_relue(p_visite uuid, p_relue boolean, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text;
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  update public.visites set relue_le = case when coalesce(p_relue, true) then coalesce(relue_le, now()) end where espace_id = v_espace and id = p_visite and archive_le is null;
  if not found then perform public.crmsql_refuser('Visite introuvable', 'visite_introuvable'); end if;
  perform set_config('app.visites_porte', '', true);
  return p_visite;
end $$;

-- L'adresse (p_adresse) et / ou l'état (p_etat) d'une demande : un paramètre nul ne change rien ; une adresse vide l'efface.
create or replace function public.visite_modifier_demande(p_demande uuid, p_adresse text, p_etat text, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text;
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  if char_length(btrim(coalesce(p_adresse, ''))) > 500 then perform public.crmsql_refuser('L''adresse est trop longue', 'texte_trop_long'); end if;
  if p_etat is not null and p_etat not in ('en_cours', 'acceptee', 'sans_suite') then perform public.crmsql_refuser('État inconnu', 'envoi_invalide'); end if;
  update public.crmsql_affaires set adresse = case when p_adresse is null then adresse else nullif(btrim(p_adresse), '') end, etat = coalesce(p_etat, etat)
   where espace_id = v_espace and id = p_demande and archive_le is null;
  if not found then perform public.crmsql_refuser('Demande introuvable', 'demande_introuvable'); end if;
  perform set_config('app.visites_porte', '', true);
  return p_demande;
end $$;

-- « Changer de client » et « Changer de demande » : la visite passe sur la demande donnée (créée si elle est nouvelle) ; les deux demandes sont renumérotées.
create or replace function public.visite_changer_demande(p_visite uuid, p_client_genre text, p_client_id uuid, p_demande uuid, p_adresse text, p_qui text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v_avant uuid; v_apres uuid;
begin
  v_espace := public.visites_ouvrir_ecriture(p_qui);
  select x.demande_id into v_avant from public.visites x where x.espace_id = v_espace and x.id = p_visite and x.archive_le is null;
  if not found then perform public.crmsql_refuser('Visite introuvable', 'visite_introuvable'); end if;
  v_apres := public.visites_demande_du_client(p_demande, p_client_genre, p_client_id, p_adresse);
  if v_apres <> v_avant then
    update public.visites set demande_id = v_apres where espace_id = v_espace and id = p_visite;
    update public.visites x set numero = n.rang
      from (select y.id, row_number() over (partition by y.demande_id order by y.cree_le, y.id)::integer as rang from public.visites y
             where y.espace_id = v_espace and y.demande_id in (v_avant, v_apres) and y.archive_le is null) n
     where x.espace_id = v_espace and x.id = n.id and x.numero <> n.rang;
  end if;
  perform set_config('app.visites_porte', '', true);
  return p_visite;
end $$;

-- ------------------------------------------------------------------ 4. Les vues (le contrat de lecture)
create or replace view public.v_visites_demandes with (security_invoker = true) as
select d.espace_id, d.id as demande_id, case when d.personne_id is null then 'organisation' else 'personne' end as client_genre,
       coalesce(d.personne_id, d.organisation_id) as client_id, coalesce(p.nom, o.nom) as client_nom, d.adresse, d.etat,
       (select count(*)::integer from public.visites v where v.espace_id = d.espace_id and v.demande_id = d.id and v.archive_le is null) as nb_visites
  from public.crmsql_affaires d
  left join public.crmsql_personnes p on p.espace_id = d.espace_id and p.id = d.personne_id
  left join public.crmsql_organisations o on o.espace_id = d.espace_id and o.id = d.organisation_id
 where d.archive_le is null;
comment on view public.v_visites_demandes is 'Les demandes des clients visités : client, adresse, état, nombre de visites.';

create or replace view public.v_visites with (security_invoker = true) as
select v.espace_id, v.id as visite_id, v.jour, v.cree_le, v.cree_par as faite_par, v.numero, case when v.relue_le is null then 'a_relire' else 'relue' end as etat,
       d.demande_id, d.client_genre, d.client_id, d.client_nom, d.adresse, d.etat as demande_etat,
       coalesce(n.nb_textes, 0) as nb_textes, coalesce(n.nb_photos, 0) as nb_photos, coalesce(n.nb_localisations, 0) as nb_localisations
  from public.visites v
  join public.v_visites_demandes d on d.espace_id = v.espace_id and d.demande_id = v.demande_id
  left join lateral (select count(*) filter (where e.genre = 'texte')::integer as nb_textes, count(*) filter (where e.genre = 'photo')::integer as nb_photos,
                            count(*) filter (where e.genre = 'localisation')::integer as nb_localisations
                       from public.visites_elements e where e.espace_id = v.espace_id and e.visite_id = v.id and e.archive_le is null) n on true
 where v.archive_le is null;
comment on view public.v_visites is 'La liste des visites : date, client, adresse, numéro, qui l''a faite, contenu, à relire ou relue.';

comment on table public.crmsql_affaires is 'Les demandes d''un client (à l''écran : « Demande ») : client, adresse, état. Sans lien avec les affaires de la prospection.';
comment on column public.crmsql_affaires.personne_id is 'La fiche « client particulier » (vide pour une entreprise).';
comment on column public.crmsql_affaires.organisation_id is 'La fiche « client entreprise » (vide pour un particulier).';
comment on column public.crmsql_affaires.adresse is 'L''adresse des travaux, facultative.';
comment on column public.crmsql_affaires.etat is 'en_cours, acceptee ou sans_suite.';
comment on table public.visites is 'Les visites chez un client, rattachées à une demande.';
comment on column public.visites.demande_id is 'La demande visitée.';
comment on column public.visites.numero is 'Le numéro de la visite dans sa demande, compté par la base.';
comment on column public.visites.jour is 'Le jour de la visite (heure de Paris).';
comment on column public.visites.relue_le is 'Quand le compte rendu a été relu (vide : à relire).';
comment on table public.visites_elements is 'Les éléments du compte rendu, dans l''ordre : textes, photos, localisations. Un élément retiré est archivé.';
comment on column public.visites_elements.ordre is 'L''ordre d''arrivée dans le compte rendu.';
comment on column public.visites_elements.visite_id is 'La visite.';
comment on column public.visites_elements.genre is 'texte, photo ou localisation.';
comment on column public.visites_elements.texte is 'Le texte tapé ou dicté.';
comment on column public.visites_elements.latitude is 'La position (latitude).';
comment on column public.visites_elements.longitude is 'La position (longitude).';
comment on column public.visites_elements.chemin is 'Où la photo est rangée dans le stockage de l''espace.';
comment on column public.visites_elements.type_mime is 'Le format de la photo.';
comment on column public.visites_elements.taille_octets is 'Le poids de la photo.';

-- ------------------------------------------------------------------ 5. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('crmsql_affaires', 'source', null, null, false,
   'Les demandes des clients visités (client, adresse, état). Sans lien avec les affaires de la prospection.',
   'Un client peut avoir plusieurs demandes, parfois à la même adresse : aucune clé naturelle.'),
  ('visites', 'source', null, null, false, 'Les visites chez un client, rattachées à une demande.',
   'L''identifiant est choisi par l''appareil ; le numéro est recompté quand une visite change de demande.'),
  ('visites_elements', 'source', null, null, false, 'Les éléments du compte rendu d''une visite : textes, photos, localisations.',
   'L''identifiant est choisi par l''appareil (un renvoi n''écrit rien deux fois) ; aucune clé naturelle.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle(t), public.poser_par_ou(t), public.poser_id_fige(t) from unnest(array['crmsql_affaires', 'visites', 'visites_elements']) t;
select public.poser_liste_tables_journal();
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Une visite se saisit par l''écran « Visites ».'
 where objet in ('crmsql_affaires', 'visites', 'visites_elements') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select c.relname::text, a.attname::text, 'saisi', 'non', 'Une visite se modifie par l''écran « Visites ».', true
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'public'::regnamespace and c.relname in ('crmsql_affaires', 'visites', 'visites_elements')
   and a.attname not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_par', 'par_ou')
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage) : porte seul, rien pour n8n ni les robots
revoke all on public.crmsql_affaires, public.visites, public.visites_elements, public.v_visites, public.v_visites_demandes
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
grant select, insert, update on public.crmsql_affaires, public.visites, public.visites_elements to porte;
grant select on public.v_visites, public.v_visites_demandes to porte;
do $$
declare f text;
begin
  foreach f in array array['visites_garde()', 'visites_ouvrir_ecriture(text)', 'visites_exiger_client(text, uuid)', 'visites_demande_du_client(uuid, text, uuid, text)',
                           'visite_envoyer(uuid, text, uuid, uuid, text, uuid, text, text, numeric, numeric, text, text, integer, text)',
                           'visite_corriger_texte(uuid, text, text)', 'visite_retirer_element(uuid, text)', 'visite_marquer_relue(uuid, boolean, text)',
                           'visite_modifier_demande(uuid, text, text, text)', 'visite_changer_demande(uuid, text, uuid, uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
