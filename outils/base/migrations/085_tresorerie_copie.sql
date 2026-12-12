-- 085 : Trésorerie, PR 8 : la COPIE DE NUIT, partie indépendante du client. PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et
-- une répétition à blanc ; l'espace concerné prévenu. Prérequis : 082, 083 et 084 (module Trésorerie, pont, sociétés). APRÈS UN REJEU DE 007, 082, 083 OU 084 : REJOUER 085 (ils redonnent
-- l'ancienne vue de la prévision, les anciennes règles de sécurité par ligne des quatre tables lues par la copie, et 007 les anciens droits). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--
-- Ce que fait ce fichier :
--   1. Une voie de plus : « robot:copie » (le robot qui vient chercher le fichier de la nuit). « Par où » et « qui » l'acceptent (listes fermées étendues puis REVALIDÉES, comme 083). Un acteur sans
--      personne : il ne décide rien.
--   2. Une table, tresorerie_copies : le JOURNAL des copies de nuit (ajout seul). Une ligne par résultat noté : le jour (Paris), l'heure, « réussie » ou « échouée », et un CODE d'une liste fermée
--      (jamais un texte libre, jamais un nom de fichier ni un contenu). Elle ne contient ni montant, ni nom.
--   3. La porte du robot, BORNÉE par la base : tresorerie_entrer_copie() exige rôle porte + « par où » robot:copie + personne robot:copie + espace posé, puis pose le drapeau app.tresorerie_copie.
--      tresorerie_acces_copie() le relit. Le robot LIT (jamais n'écrit) : les quatre tables que lit le fichier Excel (sociétés, lignes, échéances, soldes) lui sont ouvertes EN LECTURE SEULE (la règle
--      de lecture est élargie, la règle d'écriture ne change pas), la vue de la prévision lui répond. L'historique, les dépenses qui reviennent, le jour J et la liste des personnes lui restent fermés.
--      tresorerie_acces_ouvert() NE CHANGE PAS : aucune fonction d'écriture du module ne s'ouvre au robot.
--   4. tresorerie_noter_copie(réussie, code) : la SEULE écriture du robot (une ligne de tresorerie_copies, par cette fonction seule : un déclencheur de garde la verrouille).
--   4 bis. tresorerie_prendre_remise(maximum) : compte chaque remise du fichier au robot (une ligne « remise ») et REFUSE au-delà du maximum du jour (Paris).
--   5. La vue tresorerie_v_copie (une ligne : dernière copie réussie, dernier échec, durée depuis la dernière réussite) lue par l'écran (section « Sauvegarde »), par le robot et par la routine du
--      contrôle des 36 heures.
--
-- Refus (P0001, « detail ») : acces_refuse (voie, rôle ou personne non admis), copie_invalide (résultat ou code hors de la liste fermée), copie_limite (plus de remises du fichier aujourd'hui). Prouvée par le test 85_tresorerie_copie.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_entrer_pont()') is null or to_regclass('public.tresorerie_reglages') is null
     or not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tresorerie_pont_generer') then
    raise exception '085 demande les migrations 082, 083 et 084 (module Trésorerie)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La voie « robot:copie »
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie']::text[] $$;

create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:(courrier|lecture|routine|copie))$' $$;

-- Les listes fermées sont REVALIDÉES (009 remet l'ancienne liste à chaque rejeu complet ; même boucle que 083).
do $$
declare r record; v_n int := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in select c.relname::text as t, k.conname::text as nom
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
            order by 1, 2 loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.nom);
      v_n := v_n + 1;
    exception when check_violation then
      raise notice '085 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
  if v_n > 0 then raise notice '085 : % contrainte(s) de liste fermée revalidée(s).', v_n; end if;
end $$;

-- ------------------------------------------------------------------ 2. Le journal des copies (ajout seul)
create table if not exists public.tresorerie_copies (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  jour date not null,
  quand timestamptz not null,
  reussie boolean not null,
  code text not null,
  genre text not null default 'resultat'
);
select public.poser_socle('tresorerie_copies', true, false);
comment on table public.tresorerie_copies is 'Le journal des copies de nuit de la trésorerie : une ligne par résultat noté (jour de Paris, heure, réussie ou échouée, code d''une liste fermée). Ajout seul ; ni montant, ni nom, ni contenu.';
comment on column public.tresorerie_copies.code is 'ok si la copie a réussi ; sinon la cause, d''une liste fermée : acces_refuse, dossier_introuvable, espace_plein, connexion, fichier_refuse, autre.';
create index if not exists tresorerie_copies_ordre_idx on public.tresorerie_copies (espace_id, ordre);
alter table public.tresorerie_copies add column if not exists genre text not null default 'resultat';
comment on column public.tresorerie_copies.genre is 'resultat : le résultat noté d''une copie ; remise : une REMISE du fichier au robot (code remise), comptée pour borner le nombre de remises par jour. Seules les lignes « resultat » comptent pour la dernière copie.';
select public.poser_listes_socle('tresorerie_copies');
select public.poser_contrainte_liste('tresorerie_copies', 'tresorerie_copies_code_liste',
  '(genre = ''remise'' and reussie and code = ''remise'') or (genre = ''resultat'' and ((reussie and code = ''ok'') or (not reussie and code = any (array[''acces_refuse'', ''dossier_introuvable'', ''espace_plein'', ''connexion'', ''fichier_refuse'', ''autre'']))))');
select public.poser_contrainte_liste('tresorerie_copies', 'tresorerie_copies_genre_liste', 'genre = any (array[''resultat'', ''remise''])');
drop trigger if exists tresorerie_copies_ajout_seul on public.tresorerie_copies;
create trigger tresorerie_copies_ajout_seul before update or delete on public.tresorerie_copies for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. La porte du robot de copie
-- tresorerie_acces_copie() : rôle porte, « par où » robot:copie, personne robot:copie, espace posé ET drapeau local posé par tresorerie_entrer_copie() : la voie seule, ou le drapeau seul, ne suffit pas.
create or replace function public.tresorerie_acces_copie() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'robot:copie' then return false; end if;
  if coalesce(public.espace_courant(), '') = '' or coalesce(public.utilisateur_courant(), '') <> 'robot:copie' then return false; end if;
  return coalesce(current_setting('app.tresorerie_copie', true), '') = '1';
end $$;

create or replace function public.tresorerie_entrer_copie() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text <> 'porte' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:copie'
     or coalesce(public.utilisateur_courant(), '') <> 'robot:copie' or coalesce(public.espace_courant(), '') = '' then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_copie', '1', true);
  return public.utilisateur_courant();
end $$;

-- La garde du journal : une ligne s'ajoute SEULEMENT par tresorerie_noter_copie() (drapeau posé par elle), par le robot de copie.
create or replace function public.tresorerie_copies_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.tresorerie_copie_ecrit', true), '') <> '1' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:copie' then
    raise exception 'Le journal des copies ne s''écrit que par la copie de nuit' using errcode = 'P0001', detail = 'tresorerie_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_tresorerie_copies_garde on public.tresorerie_copies;
create trigger ab_tresorerie_copies_garde before insert on public.tresorerie_copies for each row execute function public.tresorerie_copies_garde();

-- Règles de sécurité par ligne. Le journal des copies : lu par l'écran, par le robot et par la routine du contrôle ; écrit par le robot seul.
drop policy if exists tresorerie_acces_ouvert on public.tresorerie_copies;
create policy tresorerie_acces_ouvert on public.tresorerie_copies as restrictive for all to public
  using (public.tresorerie_acces_ecran() or public.tresorerie_acces_pont() or public.tresorerie_acces_copie())
  with check (public.tresorerie_acces_copie());
-- Les quatre tables que lit le fichier : la règle de LECTURE s'élargit au robot de copie, la règle d'ÉCRITURE reste celle de 083 et 084 (l'écran, et la routine bornée).
do $$
declare t text;
begin
  foreach t in array array['tresorerie_societes', 'tresorerie_soldes'] loop
    execute format('drop policy if exists tresorerie_acces_ouvert on public.%I', t);
    execute format('create policy tresorerie_acces_ouvert on public.%I as restrictive for all to public using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie()) with check (public.tresorerie_acces_ecran())', t);
  end loop;
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_lignes;
  create policy tresorerie_acces_ouvert on public.tresorerie_lignes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_echeances;
  create policy tresorerie_acces_ouvert on public.tresorerie_echeances as restrictive for all to public
    using (public.tresorerie_acces_ecran() or public.tresorerie_acces_copie() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
end $$;

-- La vue de la prévision : la même qu'en 082, seule la dernière ligne change (« ouvert à l'écran ou à la routine, OU au robot de copie »).
create or replace view public.tresorerie_v_prevision with (security_invoker = true) as
with dernier as (
  select s.montant, s.date_solde, s.saisi_le from public.tresorerie_soldes s order by s.ordre desc limit 1
), du_mois as (
  select (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date as fin
), calcul as (
  select d.montant as solde_saisi, d.date_solde, d.saisi_le,
         case when d.saisi_le is null then null
              else coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe < 0), 0) end as paye_depuis,
         case when d.saisi_le is null then null
              else coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe > 0), 0) end as recu_depuis,
         coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe < 0 and (e.date_echeance is null or e.date_echeance <= m.fin)), 0) as a_payer_fin_mois,
         (select count(*) from public.tresorerie_v_echeances e where e.sans_date_a_payer) as nb_sans_date,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance is not null and e.date_echeance <= m.fin), 0) as a_recevoir_fin_mois,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance < public.tresorerie_aujourdhui()), 0) as dont_en_retard
    from (select 1) un left join dernier d on true
)
select c.solde_saisi, c.date_solde, c.saisi_le, c.paye_depuis, c.recu_depuis,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis end as solde_calcule,
       c.a_payer_fin_mois, c.nb_sans_date, c.a_recevoir_fin_mois, c.dont_en_retard,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis - c.a_payer_fin_mois + c.a_recevoir_fin_mois end as va_rester
  from calcul c
 where public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie();

-- ------------------------------------------------------------------ 4. Noter le résultat d'une copie (la SEULE écriture du robot)
create or replace function public.tresorerie_noter_copie(p_reussie boolean, p_code text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_copie(); v_id uuid; v_jour date := public.tresorerie_aujourdhui();
begin
  if p_reussie is null or p_code is null
     or (p_reussie and p_code <> 'ok')
     or (not p_reussie and p_code <> all (array['acces_refuse', 'dossier_introuvable', 'espace_plein', 'connexion', 'fichier_refuse', 'autre'])) then
    raise exception 'Résultat de copie invalide.' using errcode = 'P0001', detail = 'copie_invalide';
  end if;
  perform set_config('app.tresorerie_copie_ecrit', '1', true);
  insert into public.tresorerie_copies (jour, quand, reussie, code, genre) values (v_jour, now(), p_reussie, p_code, 'resultat') returning id into v_id;
  perform set_config('app.tresorerie_copie_ecrit', '', true);
  return jsonb_build_object('id', v_id, 'jour', v_jour::text, 'reussie', p_reussie);
end $$;

-- 4 bis. Prendre UNE REMISE du fichier (borne du nombre de remises par jour de Paris) : le robot l'appelle AVANT de lire le fichier, dans sa propre transaction (elle reste comptée même si la lecture échoue :
-- prudence). Au-delà du maximum donné : refus « copie_limite » (rien n'est écrit). Écriture bornée comme tresorerie_noter_copie : une ligne « remise », par cette fonction seule.
create or replace function public.tresorerie_prendre_remise(p_max integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_copie(); v_jour date := public.tresorerie_aujourdhui(); v_n integer;
begin
  if p_max is null or p_max < 1 or p_max > 100 then
    raise exception 'Résultat de copie invalide.' using errcode = 'P0001', detail = 'copie_invalide';
  end if;
  select count(*)::integer into v_n from public.tresorerie_copies c where c.genre = 'remise' and c.jour = v_jour;
  if v_n >= p_max then
    raise exception 'Trop de remises du fichier aujourd''hui.' using errcode = 'P0001', detail = 'copie_limite';
  end if;
  perform set_config('app.tresorerie_copie_ecrit', '1', true);
  insert into public.tresorerie_copies (jour, quand, reussie, code, genre) values (v_jour, now(), true, 'remise', 'remise');
  perform set_config('app.tresorerie_copie_ecrit', '', true);
  return jsonb_build_object('n', v_n + 1, 'max', p_max, 'jour', v_jour::text);
end $$;

-- ------------------------------------------------------------------ 5. La vue de la dernière copie (security_invoker)
-- Une ligne si l'accès est ouvert (l'écran : personne listée ; la routine du contrôle ; le robot de copie), aucune sinon. Les dates sont rendues en TEXTE, heure de Paris.
create or replace view public.tresorerie_v_copie with (security_invoker = true) as
with r as (select c.* from public.tresorerie_copies c where c.genre = 'resultat' and c.reussie order by c.ordre desc limit 1),
     e as (select c.* from public.tresorerie_copies c where c.genre = 'resultat' and not c.reussie order by c.ordre desc limit 1)
select r.jour::text as derniere_jour,
       to_char(r.quand at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI') as derniere_quand,
       e.jour::text as echec_jour,
       to_char(e.quand at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI') as echec_quand,
       e.code as echec_code,
       (e.ordre is not null and (r.ordre is null or e.ordre > r.ordre)) as echec_apres_reussie,
       case when r.quand is null then null else floor(extract(epoch from (now() - r.quand)))::bigint end as secondes_depuis_reussie,
       (select count(*) from public.tresorerie_copies c where c.genre = 'resultat') as nb_copies,
       (select floor(extract(epoch from (now() - min(c.quand))))::bigint from public.tresorerie_copies c where c.genre = 'resultat') as secondes_depuis_premiere
  from (select 1) un left join r on true left join e on true
 where public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie();

-- ------------------------------------------------------------------ 6. Droits (comme 083 §11 : retirer tout, donner à porte seulement ; 007 redonne tout à chaque rejeu)
do $$
declare t text; f text; r text; v_donnees text[] := array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_reglages'];
        v_ajout text[] := array['tresorerie_soldes', 'tresorerie_historique', 'tresorerie_copies'];
        v_vues text[] := array['tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines', 'tresorerie_v_dates_lues', 'tresorerie_v_copie'];
        v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  foreach t in array array['tresorerie_acces'] || v_donnees || v_ajout || v_vues loop
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['porte'] || v_roles loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.%I from %I', t, r); end if;
    end loop;
  end loop;
  grant select on public.tresorerie_acces to porte;
  foreach t in array v_donnees loop execute format('grant select, insert, update on public.%I to porte', t); end loop;
  foreach t in array v_ajout loop execute format('grant select, insert on public.%I to porte', t); end loop;
  foreach t in array v_vues loop execute format('grant select on public.%I to porte', t); end loop;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('tresorerie_copies', 'source', null, null, false,
   'Le journal des copies de nuit de la trésorerie : le jour, l''heure, réussie ou échouée, et la cause (une liste fermée). Ajout seul, écrit par la copie de nuit seule ; ni montant, ni nom, ni contenu.',
   'Ajout seul : aucune ligne ne se modifie ; la dernière copie se lit par son ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_par_ou('tresorerie_copies');
select public.poser_id_fige('tresorerie_copies');

-- Les droits d'abord (remplir_mode_emploi lit ceux de la porte pour décider « modifiable »), puis toutes les colonnes hors socle passent à « non ».
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données.'
 where objet like 'tresorerie\_%';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet like 'tresorerie\_%' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
