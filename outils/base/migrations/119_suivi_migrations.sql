-- 119 : la TABLE DE SUIVI DES MIGRATIONS (suivi_migrations) : une ligne par migration installée dans cette base (demande de Jérôme du 18/12/2026 :
-- « il nous faut une table de suivi pour savoir l'architecture de notre base précise »). Avant elle, rien ne disait quelles migrations étaient installées :
-- on a dû chercher 372 objets un par un dans les bases de deux espaces.
-- PLAN : à installer dans TOUS les espaces, après relecture (sauvegarde avant, répétition à blanc). Elle ne dépend d'AUCUNE autre migration (ni rôle, ni table) :
-- l'installateur (outils/base/installer.js) la joue d'abord sur une base neuve ou ancienne pour pouvoir y enregistrer les migrations suivantes.
-- AUCUNE DONNÉE MÉTIER, AUCUN CHANGEMENT DES TABLES, VUES OU FONCTIONS EXISTANTES : un schéma, une table, deux fonctions, deux déclencheurs.
--
-- DÉCISIONS (prises seul, à valider par Jérôme) :
--   1. SCHÉMA À PART « outillage » (et non « public ») : les règles du plan (espace_id partout, registre, journal, qui et quand) décrivent des données d'espace ;
--      cette table décrit la STRUCTURE DE LA BASE ENTIÈRE. Aucun rôle applicatif n'a l'usage de ce schéma : porte, robot_reflets, robot_courrier, robot_lecture, indicateurs
--      (et donc n8n) n'y voient rien, sans qu'il faille leur retirer quoi que ce soit un jour.
--   2. AUCUN rôle ne lit la table (la base n'a pas de rôle d'administration : le compte qui installe, propriétaire de la table, lit et écrit). Rien n'est accordé.
--   3. Pas de suppression : un déclencheur refuse DELETE et TRUNCATE, même au propriétaire (même esprit que la règle 6).
--   4. Une migration REJOUÉE met sa ligne à jour (nombre d'installations, date du rejeu, empreinte) ; la date de première installation est gardée. Une ligne de rattrapage
--      rejouée garde sa date VIDE (inconnue) : seule la date du rejeu est remplie.
--   5. date d'installation NULL = inconnue, permise SEULEMENT pour une ligne de « rattrapage » (migration installée avant la table : on n'invente jamais une date).
--   6. TROIS sources : « installateur » (installer.js, bases d'essai), « manuel » (installation à la main sur une vraie base : le fichier puis outillage.suivi_enregistrer(…, 'manuel')
--      dans la même transaction ; la commande exacte est imprimée par outils/base/commande-installation-manuelle.js) et « rattrapage » (installée avant la table, date inconnue).
--   7. GARDE DE DÉBUT : si des tables existent déjà dans « public », leur propriétaire doit être le compte qui joue 119 (sinon le schéma appartiendrait à un autre compte que celui des tables).
-- Rejouable (create … if not exists, create or replace). Retour arrière : scripts/119-revenir.sql (retire le schéma ; rien d'autre n'est touché).

do $$
declare v_autres text;
begin
  select string_agg(distinct pg_get_userbyid(c.relowner), ', ') into v_autres from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and pg_get_userbyid(c.relowner) <> current_user;
  if v_autres is not null then
    raise exception '119 doit être jouée par le compte qui possède les tables de la base (ici : %), pas par %', v_autres, current_user;
  end if;
end $$;

create schema if not exists outillage;
revoke all on schema outillage from public;

create table if not exists outillage.suivi_migrations (
  numero            integer     not null check (numero between 1 and 9999),
  fichier           text        not null check (fichier ~ '^[0-9]{3,4}_[a-z0-9_]+\.sql$'),
  empreinte_sha256  text        not null check (empreinte_sha256 ~ '^[0-9a-f]{64}$'),
  installe_le       timestamptz,
  installateur      text        not null check (installateur in ('installateur', 'manuel', 'rattrapage')),
  version_outil     text        check (version_outil is null or version_outil ~ '^[0-9a-zA-Z._+-]{1,64}$'),
  duree_ms          integer     check (duree_ms is null or duree_ms >= 0),
  nb_installations  integer     not null default 1 check (nb_installations >= 1),
  rejouee_le        timestamptz,
  note              text        check (note is null or length(note) <= 500),
  enregistre_le     timestamptz not null default clock_timestamp(),
  primary key (numero, fichier),
  check (fichier like (case when numero < 1000 then lpad(numero::text, 3, '0') else numero::text end) || '\_%'),
  check (installe_le is not null or installateur = 'rattrapage')
);
comment on table outillage.suivi_migrations is 'Une ligne par migration installée dans cette base : numéro, fichier, empreinte SHA-256 du fichier tel qu''installé, date (NULL = inconnue, rattrapage), installateur, version de l''outil, durée. Ne contient aucune donnée métier.';
comment on column outillage.suivi_migrations.installe_le is 'Date et heure de la première installation. NULL = inconnue (ligne de rattrapage) : jamais inventée.';
comment on column outillage.suivi_migrations.empreinte_sha256 is 'SHA-256 du contenu du fichier de migration au moment de l''enregistrement (pour un rattrapage : le fichier du dépôt ce jour-là, pas forcément celui qui a été joué).';

-- Aucun droit à personne d'autre que le propriétaire (et surtout pas aux rôles de l'application, s'ils existent).
revoke all on outillage.suivi_migrations from public;
do $$
declare v_role text;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('revoke all on schema outillage from %I', v_role);
      execute format('revoke all on outillage.suivi_migrations from %I', v_role);
    end if;
  end loop;
end $$;

-- Pas de suppression, pas de vidage : l'histoire de la structure ne s'efface pas.
create or replace function outillage.suivi_migrations_pas_de_suppression() returns trigger language plpgsql as $$
begin
  raise exception 'suivi_migrations : une ligne de suivi ne se supprime pas (ni vidage de la table)';
end $$;
revoke all on function outillage.suivi_migrations_pas_de_suppression() from public;
drop trigger if exists suivi_migrations_pas_de_suppression on outillage.suivi_migrations;
create trigger suivi_migrations_pas_de_suppression before delete on outillage.suivi_migrations
  for each row execute function outillage.suivi_migrations_pas_de_suppression();
drop trigger if exists suivi_migrations_pas_de_vidage on outillage.suivi_migrations;
create trigger suivi_migrations_pas_de_vidage before truncate on outillage.suivi_migrations
  for each statement execute function outillage.suivi_migrations_pas_de_suppression();

-- L'enregistrement (même transaction que la migration) : première installation ou rejeu. p_installateur : 'installateur' (installer.js) ou 'manuel' (installation à la main).
-- p_debut : l'heure de début de la migration (pour la durée) ; NULL = durée inconnue (installation à la main : une seule commande, pas d'horloge entre les deux).
create or replace function outillage.suivi_enregistrer(p_numero integer, p_fichier text, p_empreinte text, p_debut timestamptz,
                                                        p_version text default null, p_installateur text default 'installateur') returns void language plpgsql as $$
declare v_maintenant timestamptz := clock_timestamp(); v_duree integer := case when p_debut is null then null else greatest(0, round(extract(epoch from (v_maintenant - p_debut)) * 1000))::integer end;
begin
  if p_installateur not in ('installateur', 'manuel') then
    raise exception 'suivi_enregistrer : source « % » inconnue (installateur ou manuel ; le rattrapage a sa propre fonction)', p_installateur;
  end if;
  insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur, version_outil, duree_ms)
  values (p_numero, p_fichier, p_empreinte, v_maintenant, p_installateur, p_version, v_duree)
  on conflict (numero, fichier) do update
     set empreinte_sha256 = excluded.empreinte_sha256, version_outil = excluded.version_outil, duree_ms = excluded.duree_ms,
         nb_installations = outillage.suivi_migrations.nb_installations + 1, rejouee_le = v_maintenant;
  -- La date de première installation et la source d'origine ne changent JAMAIS au rejeu (une ligne de rattrapage garde sa date vide : on n'invente rien).
end $$;

-- Le rattrapage (migration installée AVANT la table) : date inconnue (NULL), jamais d'écrasement d'une ligne qui existe.
create or replace function outillage.suivi_rattraper(p_numero integer, p_fichier text, p_empreinte text, p_note text default null) returns boolean language plpgsql as $$
declare v_n integer;
begin
  insert into outillage.suivi_migrations (numero, fichier, empreinte_sha256, installe_le, installateur, note)
  values (p_numero, p_fichier, p_empreinte, null, 'rattrapage', p_note)
  on conflict (numero, fichier) do nothing;
  get diagnostics v_n = row_count;
  return v_n = 1;
end $$;
revoke all on function outillage.suivi_enregistrer(integer, text, text, timestamptz, text, text) from public;
revoke all on function outillage.suivi_rattraper(integer, text, text, text) from public;
