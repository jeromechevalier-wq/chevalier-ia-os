-- 067 : la TRACE de la relève des boîtes du Courrier (PR 5, 07/12/2026). Installée nulle part (à installer APRÈS 066, avec l'accord de Jérôme).
-- Le robot ne déplace, ne supprime et ne marque rien dans la boîte : c'est ici qu'il note ce qu'il a déjà vu. UNE table, courrier_uids, en AJOUT SEUL :
--   « essai » : écrite AVANT de télécharger un e-mail (3 essais sans suite = la lecture est tombée : l'e-mail est abandonné, déposé « non lu ») ;
--   « echec » : un échec attrapé (réessayé sans limite, de plus en plus espacé) ;
--   « vu »    : écrite après un dépôt réussi (ou « déjà déposé »).
-- Changer de boîte (autre adresse) = ajouter une boîte avec un NOUVEAU code : la trace est rangée par boîte.
-- Aucun contenu d'e-mail : seulement la boîte et les numéros IMAP. DROITS : robot_courrier lit et ajoute ; porte lit ; n8n et Pilotage : rien.
-- Rejouable. Prouvée par le test 68_courrier_uids.sql (et le test 56). Retour arrière : scripts/067-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.courrier_boites') is null or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '067 demande les migrations 054 et 055 (Courrier)';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

create table if not exists public.courrier_uids (
  id uuid primary key default gen_random_uuid(),
  boite_id uuid not null,
  uidvalidity bigint not null check (uidvalidity >= 0),
  uid bigint not null check (uid >= 0),
  etat text not null check (etat in ('essai', 'echec', 'vu'))
);
select public.poser_socle('courrier_uids');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.courrier_uids'::regclass and conname = 'courrier_uids_boite_fk') then
    alter table public.courrier_uids add constraint courrier_uids_boite_fk
      foreign key (espace_id, boite_id) references public.courrier_boites (espace_id, id);
  end if;
end $$;
create index if not exists courrier_uids_boite_idx on public.courrier_uids (espace_id, boite_id, uidvalidity, uid);
drop trigger if exists courrier_uids_ajout_seul on public.courrier_uids;
create trigger courrier_uids_ajout_seul before update on public.courrier_uids for each row execute function public.ajout_seul();

revoke all on public.courrier_uids from public, porte, robot_reflets, indicateurs, robot_courrier;
grant select, insert on public.courrier_uids to robot_courrier;
-- porte : lecture seule, comme toutes les tables du socle (aucun contenu d'e-mail ; absente des lectures permises à l'écran).
grant select on public.courrier_uids to porte;

select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('courrier_uids', 'source', null, null, false,
   'La trace de la relève des boîtes du Courrier : les numéros d''e-mails essayés et vus (aucun contenu). Écrite par le robot seul. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; un e-mail a une ligne par essai puis une ligne « vu ».')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('courrier_uids');
select public.poser_liste_tables_journal();
select public.poser_par_ou('courrier_uids');
select public.poser_id_fige('courrier_uids');
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
