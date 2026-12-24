-- 187 : LA RENTABILITÉ D'UN CHANTIER, LE SOCLE : LE VENDU D'UN CHANTIER AVEC SON HISTORIQUE, LE MODE DE L'ESPACE (autonome ou relié) ET LES QUATRE CHIFFRES (Vendu, Achats, Main-d'œuvre,
-- Marge). Aucun écran : il vient avec la tranche suivante.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 100, 103, 108 et 177 (garde en tête ; 177 donne geste_d_une_personne()) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1
-- -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après : `chantiers` inchangée (nombre de lignes et contenu), 0 ligne dans les deux tables neuves. Le code marche
-- sans elle. Rejouable.
-- Modifie des données existantes : NON. Elle ne fait qu'ajouter : aucune vue ni fonction existante n'est redéfinie ; chantiers.budget_ht (un budget d'ACHATS) n'est ni lu ni touché, le vendu
-- part de vide. Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - le vendu en cours d'un chantier = la dernière ligne (par `ordre`) de chantiers_vendus ; 0 = « non renseigné » (vide dans les vues) ; l'historique ne se modifie ni ne s'efface ;
--   - le mode = la dernière ligne (par `ordre`) de rentabilite_modes dont la date est arrivée (jour de Paris) ; aucune ligne = autonome. UNE règle : rentabilite_mode() ;
--   - les achats = v_td_chantiers.accepte_ht (103), LU TEL QUEL, jamais recalculé : le même chiffre que l'écran Chantiers ;
--   - la main-d'œuvre et les heures valent 0 : la livraison des heures les remplira.
-- CALCUL COMPLIQUÉ, à un seul endroit : rentabilite_factures_chantier() lit v_affectation_lignes (100, lente) pour les catégories, facture par facture, pour UN chantier seulement.
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS UN REJEU DE 100, 103 OU 108 : REJOUER 187 dans la même transaction. (187 ne donne aucun droit sur leurs vues : un rejeu simple ne casse rien, le test RC-B13 le prouve ; mais
--       103-revenir et 100-revenir retirent 187 d'abord, et rejouer 100, 103 et 108 ne la remet pas.)
--   (2) APRÈS TOUT REJEU DE 007 : REJOUER 187 : 007 redonne à porte, robot_reflets et indicateurs des droits sur toutes les tables (donc la modification des deux tables neuves, et leur lecture
--       aux robots) ; les « revoke » de la partie 6 les retirent.
--   (3) Retour arrière : scripts/187-revenir.sql (les lignes restent). Il passe AVANT ceux de 108, 103, 100 et 177 ; 103-revenir (donc 100-revenir) le joue tout seul.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or to_regprocedure('public.liste_categories_affectation()') is null
     or to_regclass('public.v_td_factures_chantiers') is null or to_regprocedure('public.repartition_rangee()') is null
     or to_regprocedure('public.geste_d_une_personne()') is null then
    raise exception '187 demande les migrations 100, 103, 108 et 177';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 104 et 177).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables (ajout seul)
create table if not exists public.chantiers_vendus (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  chantier_id uuid not null,
  montant_ht numeric(12,2) not null,
  depuis_le date not null default (now() at time zone 'Europe/Paris')::date,
  origine text not null default 'saisie'               -- saisie | reprise
);
select public.poser_socle('chantiers_vendus');
alter table public.chantiers_vendus drop constraint if exists chantiers_vendus_chantier_fk;
alter table public.chantiers_vendus add constraint chantiers_vendus_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
select public.poser_contrainte_liste('chantiers_vendus', 'chantiers_vendus_montant_regle', 'montant_ht >= 0 and montant_ht <> ''NaN''::numeric');
select public.poser_contrainte_liste('chantiers_vendus', 'chantiers_vendus_origine_liste', 'origine = any (array[''saisie'', ''reprise''])');
create index if not exists chantiers_vendus_chantier_idx on public.chantiers_vendus (espace_id, chantier_id, ordre desc);
drop trigger if exists chantiers_vendus_ajout_seul on public.chantiers_vendus;
create trigger chantiers_vendus_ajout_seul before update on public.chantiers_vendus for each row execute function public.ajout_seul();
comment on table public.chantiers_vendus is 'Le montant vendu hors taxes de chaque chantier et tout son historique. Ajout seul : la dernière ligne d''un chantier fait foi ; 0 = non renseigné.';
comment on column public.chantiers_vendus.ordre is 'Ordre sûr (identité de la base) : la dernière ligne d''un chantier fait foi.';
comment on column public.chantiers_vendus.chantier_id is 'Le chantier.';
comment on column public.chantiers_vendus.montant_ht is 'Le montant vendu hors taxes, en euros, au centime. 0 = non renseigné.';
comment on column public.chantiers_vendus.depuis_le is 'Le jour de la saisie (heure de Paris), posé par la base.';
comment on column public.chantiers_vendus.origine is 'saisie : tapé par une personne ; reprise : repris d''un ancien champ (prévu, aucun chemin ne l''écrit dans 187).';

create table if not exists public.rentabilite_modes (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  mode text not null,                                  -- autonome | relie
  depuis_le date not null
);
select public.poser_socle('rentabilite_modes');
select public.poser_contrainte_liste('rentabilite_modes', 'rentabilite_modes_mode_liste', 'mode = any (array[''autonome'', ''relie''])');
create index if not exists rentabilite_modes_ordre_idx on public.rentabilite_modes (espace_id, ordre desc);
drop trigger if exists rentabilite_modes_ajout_seul on public.rentabilite_modes;
create trigger rentabilite_modes_ajout_seul before update on public.rentabilite_modes for each row execute function public.ajout_seul();
comment on table public.rentabilite_modes is 'Le mode de la rentabilité dans l''espace : autonome (tout est saisi ici) ou relié (le vendu et les heures viennent du logiciel de chantier). Ajout seul : changer de mode = une ligne de plus.';
comment on column public.rentabilite_modes.ordre is 'Ordre sûr (identité de la base) : la dernière ligne dont la date est arrivée fait foi.';
comment on column public.rentabilite_modes.mode is 'autonome, ou relie (au logiciel de chantier).';
comment on column public.rentabilite_modes.depuis_le is 'La date à partir de laquelle ce mode vaut, choisie par la personne.';

-- Le cadenas : ces deux tables ne s'écrivent que par changer_vendu_chantier et regler_mode_rentabilite (propriétaire compris).
create or replace function public.rentabilite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.rentabilite_par_fonction', true), '') <> tg_table_name then
    raise exception '% ne s''écrit que par son bouton', tg_table_name using errcode = 'P0001', detail = 'rentabilite_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_rentabilite_garde on public.chantiers_vendus;
create trigger ab_rentabilite_garde before insert on public.chantiers_vendus for each row execute function public.rentabilite_garde();
drop trigger if exists ab_rentabilite_garde on public.rentabilite_modes;
create trigger ab_rentabilite_garde before insert on public.rentabilite_modes for each row execute function public.rentabilite_garde();

-- ------------------------------------------------------------------ 2. Le mode : une seule règle
-- Sans « set search_path » : elle est lue par v_rentabilite_chantiers.
create or replace function public.rentabilite_mode() returns text
language sql stable as $$
  select coalesce((select m.mode from public.rentabilite_modes m
                    where m.espace_id = public.espace_courant() and m.depuis_le <= (now() at time zone 'Europe/Paris')::date
                    order by m.ordre desc limit 1), 'autonome')
$$;

-- ------------------------------------------------------------------ 3. Les deux gestes. Ils rendent l'identifiant de la ligne ajoutée, ou « inchange » (rien d'écrit).
-- Un chantier terminé accepte un nouveau vendu (un avenant peut arriver après la fin) ; un chantier archivé, non.
create or replace function public.changer_vendu_chantier(p_chantier uuid, p_montant_ht numeric, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_archive boolean; v_avant numeric; v_id uuid;
begin
  if not public.geste_d_une_personne() or not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Le vendu d''un chantier se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  if public.rentabilite_mode() = 'relie' then
    raise exception 'Le vendu vient du logiciel de chantier' using errcode = 'P0001', detail = 'rentabilite_mode_relie';
  end if;
  select c.archive into v_archive from public.chantiers c where c.id = p_chantier and c.espace_id = v_espace;
  if not found then
    raise exception 'Chantier introuvable' using errcode = 'P0001', detail = 'chantier_introuvable';
  end if;
  if v_archive then
    raise exception 'Chantier archivé : lecture seule' using errcode = 'P0001', detail = 'chantier_archive';
  end if;
  if p_montant_ht is null or p_montant_ht = 'NaN'::numeric or p_montant_ht < 0 or p_montant_ht >= 10000000000 or p_montant_ht <> round(p_montant_ht, 2) then
    raise exception 'Le vendu est un nombre positif ou nul, au centime' using errcode = 'P0001', detail = 'vendu_invalide';
  end if;
  -- Deux personnes en même temps : deux lignes, l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('chantiers_vendus:' || v_espace || ':' || p_chantier::text, 0));
  select v.montant_ht into v_avant from public.chantiers_vendus v where v.espace_id = v_espace and v.chantier_id = p_chantier order by v.ordre desc limit 1;
  if p_montant_ht = coalesce(v_avant, 0) then return 'inchange'; end if;   -- jamais renseigné et 0 : la même chose
  perform set_config('app.rentabilite_par_fonction', 'chantiers_vendus', true);
  insert into public.chantiers_vendus (chantier_id, montant_ht, origine) values (p_chantier, p_montant_ht, 'saisie') returning id into v_id;
  perform set_config('app.rentabilite_par_fonction', '', true);
  perform public.journaliser_modification('chantiers_vendus', v_id, 'creation', btrim(p_qui), p_qui_id,
    case when v_avant is not null then jsonb_build_object('chantier_id', p_chantier, 'montant_ht', v_avant) end, jsonb_build_object('chantier_id', p_chantier, 'montant_ht', p_montant_ht));
  return v_id::text;
end $$;

-- Modèle : regler_lecture_factures_moteur (058). L'IDENTITÉ (l'administrateur seul) est contrôlée par le serveur, avant la base ; la base tient la voie de l'écran.
create or replace function public.regler_mode_rentabilite(p_mode text, p_depuis_le date, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text; v_r public.rentabilite_modes%rowtype; v_trouve boolean; v_id uuid;
begin
  if not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Mode de la rentabilité : l''identité de la personne (une adresse e-mail) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Le mode de la rentabilité se règle seulement depuis l''écran' using errcode = 'P0001', detail = 'reglage_par_ecran';
  end if;
  if p_mode is null or p_mode not in ('autonome', 'relie') then
    raise exception 'Mode inconnu : autonome ou relie' using errcode = 'P0001', detail = 'mode_inconnu';
  end if;
  if p_depuis_le is null or not isfinite(p_depuis_le) then
    raise exception 'La date du mode est obligatoire' using errcode = 'P0001', detail = 'date_mode_obligatoire';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('rentabilite_modes:' || v_espace, 0));
  select m.* into v_r from public.rentabilite_modes m where m.espace_id = v_espace order by m.ordre desc limit 1;
  v_trouve := found;
  if v_trouve and v_r.mode = p_mode and v_r.depuis_le = p_depuis_le then return 'inchange'; end if;
  perform set_config('app.rentabilite_par_fonction', 'rentabilite_modes', true);
  insert into public.rentabilite_modes (mode, depuis_le) values (p_mode, p_depuis_le) returning id into v_id;
  perform set_config('app.rentabilite_par_fonction', '', true);
  perform public.journaliser_modification('rentabilite_modes', v_id, 'creation', btrim(p_qui), p_qui_id,
    case when v_trouve then jsonb_build_object('mode', v_r.mode, 'depuis_le', v_r.depuis_le) end, jsonb_build_object('mode', p_mode, 'depuis_le', p_depuis_le));
  return v_id::text;
end $$;

-- ------------------------------------------------------------------ 4. Les vues
create or replace view public.v_chantiers_vendu with (security_invoker = true) as
select c.espace_id, c.id as chantier_id, nullif(d.montant_ht, 0) as vendu_ht, d.depuis_le as vendu_depuis_le, d.origine as vendu_origine, coalesce(n.nb, 0) as nb_changements
  from public.chantiers c
  left join lateral (select v.montant_ht, v.depuis_le, v.origine from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id order by v.ordre desc limit 1) d on true
  left join lateral (select count(*)::integer as nb from public.chantiers_vendus v where v.espace_id = c.espace_id and v.chantier_id = c.id) n on true;
comment on view public.v_chantiers_vendu is 'Le vendu en cours de chaque chantier (une rangée par chantier). vendu_ht est vide si rien n''est saisi ou si le dernier montant est 0 ; nb_changements : le nombre de lignes de l''historique.';

create or replace view public.v_chantiers_vendus_historique with (security_invoker = true) as
select v.espace_id, v.chantier_id, v.ordre, v.depuis_le, v.montant_ht, v.origine,
       not exists (select 1 from public.chantiers_vendus p where p.espace_id = v.espace_id and p.chantier_id = v.chantier_id and p.ordre > v.ordre) as en_cours
  from public.chantiers_vendus v
 order by v.chantier_id, v.ordre desc;
comment on view public.v_chantiers_vendus_historique is 'Tous les montants vendus d''un chantier, le plus récent d''abord (ordre) ; en_cours : le dernier. La personne n''est pas rendue (elle reste dans la table et le journal).';

-- Le mode est lu UNE fois (sous-requête sans lien avec les rangées), et le filtre « ce chantier » descend dans v_td_chantiers et dans le compte des factures.
create or replace view public.v_rentabilite_chantiers with (security_invoker = true) as
select x.chantier_id, x.code, x.chantier, x.client, x.statut, x.statut_fr, x.archive, x.mode, x.vendu_ht, x.achats_ht, x.nb_factures_comptees, x.main_oeuvre_ht, x.heures,
       x.vendu_ht - x.achats_ht - x.main_oeuvre_ht as marge_ht,
       round(100 * (x.vendu_ht - x.achats_ht - x.main_oeuvre_ht) / x.vendu_ht, 1) as marge_pct,
       case when x.vendu_ht is null then 'vendu_absent' when x.achats_ht = 0 and x.main_oeuvre_ht = 0 then 'aucun_cout' else 'ok' end as marge_etat
  from (
    select t.chantier_id, c.code, t.chantier, t.client, t.statut, t.statut_fr, t.archive,
           (select public.rentabilite_mode()) as mode,
           v.vendu_ht,
           t.accepte_ht as achats_ht,                  -- lu tel quel, jamais recalculé
           coalesce(f.nb, 0) as nb_factures_comptees,
           0::numeric(12,2) as main_oeuvre_ht,         -- la livraison des heures les remplira
           0::numeric(12,2) as heures
      from public.v_td_chantiers t
      join public.chantiers c on c.id = t.chantier_id
      join public.v_chantiers_vendu v on v.chantier_id = t.chantier_id
      left join (select fc.chantier_id, count(distinct fc.facture_id)::integer as nb from public.v_td_factures_chantiers fc where fc.statut = 'acceptee' group by fc.chantier_id) f
        on f.chantier_id = t.chantier_id
  ) x;
comment on view public.v_rentabilite_chantiers is 'Les quatre chiffres de chaque chantier (archivés compris) : Vendu, Achats (v_td_chantiers.accepte_ht, tel quel), Main-d''œuvre (0 pour l''instant), Marge en euros et en %. marge_etat : vendu_absent, aucun_cout (la marge est rendue, l''écran décide de la montrer) ou ok.';

-- ------------------------------------------------------------------ 5. Les factures d'UN chantier, avec leurs catégories (le seul endroit qui lit v_affectation_lignes)
-- « offset 0 » dans la partie latérale : la vue lente est lue facture par facture, pour les seules factures de ce chantier, jamais pour tout l'espace.
create or replace function public.rentabilite_factures_chantier(p_chantier uuid)
returns table(facture_id uuid, numero text, fournisseur_affiche text, date_facture date, date_ref date, type_document text, montant_ht numeric, compte boolean, categories text[], sous_traitance_ht numeric)
language sql stable
set search_path = public, pg_temp as $$
  with f as materialized (
    select t.facture_id, t.numero, t.fournisseur_affiche, t.date_facture, t.date_ref, t.type_document, t.montant_ht, t.statut
      from public.v_td_factures_chantiers t where t.chantier_id = p_chantier and t.statut in ('a_valider', 'acceptee')
  )
  select f.facture_id, f.numero::text, f.fournisseur_affiche::text, f.date_facture::date, f.date_ref::date, f.type_document::text, f.montant_ht, f.statut = 'acceptee',
         coalesce((select array_agg(l.code order by l.rang) from unnest(public.liste_categories_affectation()) with ordinality l(code, rang) where l.code = any (a.codes)), array[]::text[]),
         (case when f.type_document = 'avoir' then -1 else 1 end) * coalesce(a.sous_traitance, 0)
    from f
    left join lateral (
      select array_agg(distinct p.categorie) filter (where p.categorie_utile and p.categorie is not null) as codes,
             sum(p.part_montant_ht) filter (where p.categorie_utile and p.categorie = 'sous_traitants') as sous_traitance
        from public.v_affectation_lignes p where p.facture_id = f.facture_id and p.chantier_id = p_chantier
      offset 0) a on true
   order by f.date_ref desc nulls last, f.numero, f.facture_id
$$;

-- Le repère : 187 est installée (lu par scripts/103-revenir.sql).
create or replace function public.rentabilite_socle() returns integer language sql immutable parallel safe as $$ select 187 $$;

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage)
revoke all on public.chantiers_vendus, public.rentabilite_modes, public.v_chantiers_vendu, public.v_chantiers_vendus_historique, public.v_rentabilite_chantiers
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.chantiers_vendus, public.rentabilite_modes to porte;
grant select on public.v_chantiers_vendu, public.v_chantiers_vendus_historique, public.v_rentabilite_chantiers to porte;
do $$
declare f text;
begin
  foreach f in array array['rentabilite_garde()', 'rentabilite_mode()', 'changer_vendu_chantier(uuid, numeric, text, uuid)', 'regler_mode_rentabilite(text, date, text, uuid)',
                           'rentabilite_factures_chantier(uuid)', 'rentabilite_socle()'] loop
    execute format('revoke all on function public.%s from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('chantiers_vendus', 'source', null, null, false,
   'Le montant vendu hors taxes de chaque chantier, avec tout son historique : chaque changement ajoute une ligne, la dernière fait foi.',
   'Un historique en ajout seul : plusieurs lignes par chantier (la dernière fait foi), donc pas de clé unique.'),
  ('rentabilite_modes', 'source', null, null, false,
   'Le mode de la rentabilité dans l''espace (autonome, ou relié au logiciel de chantier) et la date à partir de laquelle il vaut : chaque changement ajoute une ligne.',
   'Un historique en ajout seul : plusieurs lignes par espace (la dernière dont la date est arrivée fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('chantiers_vendus');
select public.poser_listes_socle('rentabilite_modes');
select public.poser_liste_tables_journal();
select public.poser_par_ou('chantiers_vendus');
select public.poser_par_ou('rentabilite_modes');
select public.poser_id_fige('chantiers_vendus');
select public.poser_id_fige('rentabilite_modes');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Le vendu se change par le bouton « Modifier le vendu ».'
 where objet = 'chantiers_vendus' and espace_id = public.espace_courant();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Seul l''administrateur de l''appli change le mode.'
 where objet = 'rentabilite_modes' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'chantiers_vendus' as o, unnest(array['chantier_id', 'montant_ht', 'depuis_le', 'origine']) as c, 'Le vendu se change par le bouton « Modifier le vendu ».' as p
        union all select 'rentabilite_modes', unnest(array['mode', 'depuis_le']), 'Seul l''administrateur de l''appli change le mode.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
